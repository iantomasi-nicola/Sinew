-- Per-account limits on sync writes (SNW-2001).
--
--   * public.sync_limits: one row of tunables (no grants: only the owner role changes them).
--   * Rows: at most max_rows records per account (default 200 000). Only new keys count.
--   * Rate: at most max_calls_per_minute push_records calls per account per minute (default 120).
--   * Photos have their own quota since 20261224120000 (500 MB per account).
--
-- Refusals carry a stable token in `hint` for the client: 'quota-rows' (SQLSTATE PT413 -> HTTP 413)
-- and 'rate-limited' (SQLSTATE PT429 -> HTTP 429, detail 'retry-after=60'). Nothing is written when refused.
-- Idempotent: safe to re-run.

create table if not exists public.sync_limits (
  id                    boolean primary key default true check (id),
  max_rows              int not null default 200000 check (max_rows > 0),
  max_calls_per_minute  int not null default 120 check (max_calls_per_minute > 0)
);
insert into public.sync_limits (id) values (true) on conflict do nothing;
alter table public.sync_limits enable row level security;
revoke all on table public.sync_limits from public, anon, authenticated, service_role;

create table if not exists public.push_rate (
  user_id      uuid        not null references auth.users (id) on delete cascade,
  window_start timestamptz not null,
  calls        int         not null,
  primary key (user_id, window_start)
);
alter table public.push_rate enable row level security;
revoke all on table public.push_rate from public, anon, authenticated, service_role;

create or replace function public.push_records(batch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_batch      constant int    := 500;
  max_future_ms  constant bigint := 60000;
  -- The app stores at most 1 MiB of UTF-16 units per record (MAX_RECORD_DATA_LENGTH),
  -- about 3 MiB of UTF-8 plus the spaces jsonb prints: it never reaches this.
  max_data_bytes constant int    := 4194304;
  retention      constant interval := interval '30 days';
  name_pattern   constant text   := '^[a-z][a-z0-9_]{0,63}$';
  hlc_pattern    constant text   := '^[0-9]{15}:[0-9]{6}:[0-9a-z-]{1,64}$';
  uuid_pattern   constant text   := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  uid            uuid := auth.uid();
  server_ms      bigint;
  lim            public.sync_limits%rowtype;
  win_start      timestamptz := date_trunc('minute', clock_timestamp());
  n_calls        int;
  used_rows      int;
  new_rows       int;
  item           jsonb;
  pos            int := 0;
  r_collection   text;
  r_id           uuid;
  r_hlc          text collate "C";
  r_deleted      boolean;
  r_data         jsonb;
  cur            public.records%rowtype;
  results        jsonb := '[]'::jsonb;
  head           jsonb;
begin
  if uid is null then
    raise exception 'push_records: not authenticated' using errcode = '42501';
  end if;
  if batch is null or jsonb_typeof(batch) <> 'array' then
    raise exception 'push_records: batch must be a JSON array' using errcode = '22023';
  end if;
  if jsonb_array_length(batch) > max_batch then
    raise exception 'push_records: batch has % rows, the limit is %', jsonb_array_length(batch), max_batch
      using errcode = '22023';
  end if;

  select * into lim from public.sync_limits where id;

  -- Rate limit: calls per user per minute (fixed window). A refused call is rolled back
  -- with the rest of its transaction, so it does not count against the window.
  insert into public.push_rate as pr (user_id, window_start, calls) values (uid, win_start, 1)
  on conflict (user_id, window_start) do update set calls = pr.calls + 1
  returning pr.calls into n_calls;
  if n_calls > lim.max_calls_per_minute then
    raise exception 'sinew: rate-limited: too many sync pushes, wait a minute and retry (limit % per minute)', lim.max_calls_per_minute
      using errcode = 'PT429', hint = 'rate-limited', detail = 'retry-after=60';
  end if;
  delete from public.push_rate where user_id = uid and push_rate.window_start < win_start - interval '1 hour';

  -- Validate everything before writing anything.
  for item in select value from jsonb_array_elements(batch) loop
    pos := pos + 1;
    if jsonb_typeof(item) <> 'object' then
      raise exception 'push_records: row %: not an object', pos using errcode = '22023';
    end if;
    if jsonb_typeof(item -> 'collection') is distinct from 'string'
       or (item ->> 'collection') !~ name_pattern then
      raise exception 'push_records: row %: collection must match [a-z][a-z0-9_]{0,63}', pos using errcode = '22023';
    end if;
    if jsonb_typeof(item -> 'id') is distinct from 'string' or (item ->> 'id') !~ uuid_pattern then
      raise exception 'push_records: row %: id must be a UUID', pos using errcode = '22023';
    end if;
    if jsonb_typeof(item -> 'hlc') is distinct from 'string' or (item ->> 'hlc') !~ hlc_pattern then
      raise exception 'push_records: row %: hlc must match wall(15):counter(6):node', pos using errcode = '22023';
    end if;
    if jsonb_typeof(item -> 'deleted') is distinct from 'boolean' then
      raise exception 'push_records: row %: deleted must be a boolean', pos using errcode = '22023';
    end if;
    if (item ->> 'deleted')::boolean then
      if coalesce(jsonb_typeof(item -> 'data'), 'null') <> 'null' then
        raise exception 'push_records: row %: a deleted record carries no data', pos using errcode = '22023';
      end if;
    elsif coalesce(jsonb_typeof(item -> 'data'), 'null') = 'null' then
      raise exception 'push_records: row %: data is required unless deleted', pos using errcode = '22023';
    elsif octet_length((item -> 'data')::text) > max_data_bytes then
      raise exception 'push_records: row %: data is larger than % bytes', pos, max_data_bytes using errcode = '22023';
    end if;
  end loop;

  -- Serialize this user's pushes before any server_seq is assigned, so that
  -- commits happen in sequence order (ADR 0002 [R1]).
  perform pg_advisory_xact_lock(hashtextextended('sinew.records:' || uid::text, 0));

  -- Read the clock after the lock: now() is the transaction start and would
  -- lag by however long this push waited.
  server_ms := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;

  -- Row quota: only keys the account does not hold yet grow it (updates and tombstones of
  -- existing keys always pass, so a full account can still delete). Counted after the lock,
  -- so two concurrent pushes of one user cannot both squeeze under the limit.
  select count(*)::int into used_rows
    from (select 1 from public.records where user_id = uid limit lim.max_rows + 1) s;
  if used_rows + jsonb_array_length(batch) > lim.max_rows then
    select count(*)::int into new_rows from (
      select distinct b.value ->> 'collection' as c, (b.value ->> 'id')::uuid as i
        from jsonb_array_elements(batch) b
       where not exists (select 1 from public.records r
                          where r.user_id = uid and r.collection = b.value ->> 'collection' and r.id = (b.value ->> 'id')::uuid)
    ) n;
    if used_rows + new_rows > lim.max_rows then
      raise exception 'sinew: quota-rows: this account holds % records and the limit is %; delete data or export a backup', used_rows, lim.max_rows
        using errcode = 'PT413', hint = 'quota-rows', detail = format('used=%s;limit=%s', used_rows, lim.max_rows);
    end if;
  end if;

  for item in select value from jsonb_array_elements(batch) loop
    r_collection := item ->> 'collection';
    r_id         := (item ->> 'id')::uuid;
    r_hlc        := item ->> 'hlc';
    r_deleted    := (item ->> 'deleted')::boolean;
    r_data       := case when r_deleted then null else item -> 'data' end;
    head         := jsonb_build_object('collection', r_collection, 'id', r_id, 'hlc', r_hlc);

    if substr(r_hlc, 1, 15)::bigint > server_ms + max_future_ms then
      results := results || jsonb_build_array(head || '{"status": "rejected-future"}');
      continue;
    end if;

    select * into cur from public.records
     where user_id = uid and collection = r_collection and id = r_id;

    if found and cur.hlc = r_hlc then
      results := results || jsonb_build_array(head || '{"status": "duplicate"}');
    elsif not found or r_hlc > cur.hlc then
      if found then
        insert into public.record_history (user_id, collection, id, hlc, data, deleted, reason)
        values (uid, cur.collection, cur.id, cur.hlc, cur.data, cur.deleted, 'replaced')
        on conflict do nothing;
      end if;
      insert into public.records as t (user_id, collection, id, data, hlc, deleted, server_seq)
      values (uid, r_collection, r_id, r_data, r_hlc, r_deleted, nextval('public.records_server_seq'))
      on conflict (user_id, collection, id) do update
        set data = excluded.data, hlc = excluded.hlc, deleted = excluded.deleted,
            server_seq = excluded.server_seq;
      results := results || jsonb_build_array(head || '{"status": "applied"}');
    else
      insert into public.record_history (user_id, collection, id, hlc, data, deleted, reason)
      values (uid, r_collection, r_id, r_hlc, r_data, r_deleted, 'superseded')
      on conflict do nothing;
      results := results || jsonb_build_array(head || jsonb_build_object(
        'status', 'superseded',
        'winner', jsonb_build_object('collection', cur.collection, 'id', cur.id, 'hlc', cur.hlc,
                                     'deleted', cur.deleted, 'data', cur.data)));
    end if;
  end loop;

  delete from public.record_history
   where user_id = uid and recorded_at < now() - retention;

  return jsonb_build_object('results', results, 'serverTime', server_ms);
end;
$$;

revoke all on function public.push_records(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.push_records(jsonb) to authenticated;
