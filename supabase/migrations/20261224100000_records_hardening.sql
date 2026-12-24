-- Hardening of the sync storage before 1.0 (docs/SECURITY.md).
--
--   1. Deleting an account deletes its rows: user_id now refers to auth.users.
--   2. push_records refuses a record larger than 4 MiB and a collection name
--      the client could never have written.
--   3. The 30 days of history are enforced by the push itself (the caller's own
--      expired rows), so retention does not depend on a scheduled job.
--
-- Idempotent: safe to re-run. Nothing already stored is rewritten or refused.

-- ---------------------------------------------------------------------------
-- 1. Account deletion
-- ---------------------------------------------------------------------------

-- NOT VALID: new rows are checked, rows already there are not scanned. The
-- cascade applies to all of them. (Photos are objects of the Storage service
-- and are removed through its API, not by this constraint.)
alter table public.records drop constraint if exists records_user_fk;
alter table public.records
  add constraint records_user_fk foreign key (user_id) references auth.users (id) on delete cascade not valid;

alter table public.record_history drop constraint if exists record_history_user_fk;
alter table public.record_history
  add constraint record_history_user_fk foreign key (user_id) references auth.users (id) on delete cascade not valid;

-- The caller's expired history, found without reading anyone else's.
create index if not exists record_history_user_recorded_at_idx on public.record_history (user_id, recorded_at);

-- ---------------------------------------------------------------------------
-- 2-3. push_records
-- ---------------------------------------------------------------------------

-- batch: JSON array (at most 500 items) of
--   {"collection": text, "id": uuid, "hlc": "wall(15):counter(6):node",
--    "deleted": boolean, "data": json}
-- where data is required and non-null unless deleted, and null when deleted.
-- collection matches [a-z][a-z0-9_]{0,63} and data is at most 4 MiB as text.
-- Any other key (user_id included) is ignored: the owner is always auth.uid().
-- A malformed batch raises 22023 and writes nothing.
--
-- Returns {"results": [...], "serverTime": epoch ms}; one result per input row,
-- in order: {"collection", "id", "hlc", "status"} with status applied |
-- duplicate | superseded | rejected-future; superseded also carries "winner":
-- {"collection", "id", "hlc", "deleted", "data"}.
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

-- create or replace keeps the privileges; stated again so this file alone shows them.
revoke all on function public.push_records(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.push_records(jsonb) to authenticated;
