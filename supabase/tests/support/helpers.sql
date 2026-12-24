-- Test only: assertion helpers (plain SQL, pgTAP is not available locally).

create schema test_support;
grant usage on schema test_support to anon, authenticated, service_role;

create function test_support.check(ok boolean, what text) returns void
language plpgsql
as $$
begin
  if ok is not true then
    raise exception 'FAIL: %', what;
  end if;
end;
$$;

create function test_support.check_eq(actual anyelement, expected anyelement, what text) returns void
language plpgsql
as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', what, expected, actual;
  end if;
end;
$$;

-- Runs `stmt` with the caller's rights and checks it fails with `sqlstate`.
create function test_support.check_error(stmt text, sqlstate_expected text, what text) returns void
language plpgsql
as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlstate <> sqlstate_expected then
      raise exception 'FAIL: % (expected SQLSTATE %, got % %)', what, sqlstate_expected, sqlstate, sqlerrm;
    end if;
    return;
  end;
  raise exception 'FAIL: % (expected SQLSTATE %, statement succeeded)', what, sqlstate_expected;
end;
$$;

-- A push row with the given fields; data is {"v": v}, or a tombstone when v is null.
create function test_support.row(collection text, id uuid, hlc text, v int) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('collection', collection, 'id', id, 'hlc', hlc, 'deleted', v is null,
                            'data', case when v is null then null else jsonb_build_object('v', v) end)
$$;

-- HLC text for a wall time in ms, a counter and a node.
create function test_support.hlc(wall bigint, counter int, node text) returns text
language sql immutable
as $$
  select lpad(wall::text, 15, '0') || ':' || lpad(counter::text, 6, '0') || ':' || node
$$;

create function test_support.now_ms() returns bigint
language sql volatile
as $$
  select floor(extract(epoch from clock_timestamp()) * 1000)::bigint
$$;

-- Status of the n-th (1-based) result of a push_records response.
create function test_support.status(response jsonb, n int) returns text
language sql immutable
as $$
  select response -> 'results' -> (n - 1) ->> 'status'
$$;

-- Acts as the given user for the rest of the session, like a PostgREST request.
create function test_support.act_as(uid uuid) returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), false);
end;
$$;

grant execute on all functions in schema test_support to anon, authenticated, service_role;

-- The accounts the tests act as: records belong to an existing user.
insert into auth.users (id) values
  ('11111111-1111-4111-8111-111111111111'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
