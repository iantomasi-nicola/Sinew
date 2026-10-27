-- Sync storage and protocol (ADR 0002, ARCHITECTURE §2.3-2.4).
--
-- One record = one row, identified by (user_id, collection, id). Clients never
-- write tables directly: every write goes through push_records, which holds a
-- per-user advisory lock while it assigns server_seq, so a user's commits
-- happen in sequence order and the pull cursor never skips a row.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create sequence public.records_server_seq as bigint;

create table public.records (
  user_id    uuid    not null,
  collection text    not null check (char_length(collection) between 1 and 64),
  id         uuid    not null,
  data       jsonb,
  -- Byte order must match the client's HLC order: the database default
  -- collation (en_US on Supabase) ignores punctuation and would reorder nodes.
  hlc        text    collate "C" not null,
  deleted    boolean not null,
  server_seq bigint  not null unique,
  primary key (user_id, collection, id),
  check (deleted = (data is null))
);

alter sequence public.records_server_seq owned by public.records.server_seq;

create index records_user_seq_idx on public.records (user_id, server_seq);

-- Versions that lost a conflict ('superseded') or were overwritten by a newer
-- one ('replaced'). Kept 30 days so the app can show "conflict resolved, see
-- previous version".
create table public.record_history (
  user_id     uuid        not null,
  collection  text        not null,
  id          uuid        not null,
  hlc         text        collate "C" not null,
  data        jsonb,
  deleted     boolean     not null,
  reason      text        not null check (reason in ('superseded', 'replaced')),
  recorded_at timestamptz not null default now(),
  primary key (user_id, collection, id, hlc)
);

create index record_history_recorded_at_idx on public.record_history (recorded_at);

-- ---------------------------------------------------------------------------
-- Row level security and privileges
-- ---------------------------------------------------------------------------

alter table public.records enable row level security;
alter table public.record_history enable row level security;

create policy records_select_own on public.records
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy record_history_select_own on public.record_history
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Supabase grants everything on public to the API roles by default. Take it
-- back: clients may only read their own rows; writes go through functions.
revoke all on table public.records, public.record_history from public, anon, authenticated, service_role;
revoke all on sequence public.records_server_seq from public, anon, authenticated, service_role;
grant select on table public.records, public.record_history to authenticated;

-- ---------------------------------------------------------------------------
-- push_records
-- ---------------------------------------------------------------------------

-- batch: JSON array (at most 500 items) of
--   {"collection": text, "id": uuid, "hlc": "wall(15):counter(6):node",
--    "deleted": boolean, "data": json}
-- where data is required and non-null unless deleted, and null when deleted.
-- Any other key (user_id included) is ignored: the owner is always auth.uid().
-- A malformed batch raises 22023 and writes nothing.
--
-- Returns {"results": [...], "serverTime": epoch ms}; one result per input row,
-- in order: {"collection", "id", "hlc", "status"} with status applied |
-- duplicate | superseded | rejected-future; superseded also carries "winner":
-- {"collection", "id", "hlc", "deleted", "data"}.
create function public.push_records(batch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_batch      constant int    := 500;
  max_future_ms  constant bigint := 60000;
  hlc_pattern    constant text   := '^[0-9]{15}:[0-9]{6}:[0-9a-z-]{1,64}$';
  uuid_pattern   constant text   := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  uid            uuid := auth.uid();
  server_ms      bigint;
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

  -- Validate everything before writing anything.
  for item in select value from jsonb_array_elements(batch) loop
    pos := pos + 1;
    if jsonb_typeof(item) <> 'object' then
      raise exception 'push_records: row %: not an object', pos using errcode = '22023';
    end if;
    if jsonb_typeof(item -> 'collection') is distinct from 'string'
       or char_length(item ->> 'collection') not between 1 and 64 then
      raise exception 'push_records: row %: collection must be a string of 1-64 characters', pos using errcode = '22023';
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
    end if;
  end loop;

  -- Serialize this user's pushes before any server_seq is assigned, so that
  -- commits happen in sequence order (ADR 0002 [R1]).
  perform pg_advisory_xact_lock(hashtextextended('sinew.records:' || uid::text, 0));

  -- Read the clock after the lock: now() is the transaction start and would
  -- lag by however long this push waited.
  server_ms := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;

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

  return jsonb_build_object('results', results, 'serverTime', server_ms);
end;
$$;

-- ---------------------------------------------------------------------------
-- pull_records
-- ---------------------------------------------------------------------------

-- Rows of the caller with server_seq > cursor, in server_seq order, at most
-- lim (1-1000). Returns {"rows": [{"collection", "id", "hlc", "deleted",
-- "data", "serverSeq"}], "nextCursor", "hasMore", "serverTime"}.
-- Runs with the caller's rights: RLS applies on top of the explicit filter.
create function public.pull_records(cursor bigint, lim int)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid       uuid := auth.uid();
  page      jsonb;
  last_seq  bigint;
  more      boolean;
begin
  if uid is null then
    raise exception 'pull_records: not authenticated' using errcode = '42501';
  end if;
  if pull_records.cursor is null or pull_records.cursor < 0 then
    raise exception 'pull_records: cursor must be >= 0' using errcode = '22023';
  end if;
  if lim is null or lim not between 1 and 1000 then
    raise exception 'pull_records: lim must be between 1 and 1000' using errcode = '22023';
  end if;

  -- One extra row tells whether another page follows.
  with page_rows as (
    select r.collection, r.id, r.hlc, r.deleted, r.data, r.server_seq
      from public.records r
     where r.user_id = uid and r.server_seq > pull_records.cursor
     order by r.server_seq
     limit lim + 1
  ), numbered as (
    select p.*, row_number() over (order by p.server_seq) as n from page_rows p
  )
  select coalesce(jsonb_agg(jsonb_build_object('collection', collection, 'id', id, 'hlc', hlc,
                                               'deleted', deleted, 'data', data, 'serverSeq', server_seq)
                            order by server_seq) filter (where n <= lim), '[]'::jsonb),
         max(server_seq) filter (where n <= lim),
         count(*) > lim
    into page, last_seq, more
    from numbered;

  return jsonb_build_object(
    'rows', page,
    'nextCursor', coalesce(last_seq, pull_records.cursor),
    'hasMore', more,
    'serverTime', floor(extract(epoch from clock_timestamp()) * 1000)::bigint);
end;
$$;

-- ---------------------------------------------------------------------------
-- Retention
-- ---------------------------------------------------------------------------

-- Deletes history older than `older_than` (30 days by default) and returns
-- how many rows went. Maintenance only: not callable by clients.
create function public.purge_record_history(older_than interval default interval '30 days')
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed bigint;
begin
  if older_than is null or older_than < interval '0' then
    raise exception 'purge_record_history: older_than must be >= 0' using errcode = '22023';
  end if;
  delete from public.record_history where recorded_at < now() - older_than;
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.push_records(jsonb) from public, anon, authenticated, service_role;
revoke all on function public.pull_records(bigint, int) from public, anon, authenticated, service_role;
revoke all on function public.purge_record_history(interval) from public, anon, authenticated, service_role;
grant execute on function public.push_records(jsonb) to authenticated;
grant execute on function public.pull_records(bigint, int) to authenticated;
grant execute on function public.purge_record_history(interval) to service_role;
