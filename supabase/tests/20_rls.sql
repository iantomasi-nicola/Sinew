-- Isolation between two users and privileges of the API roles.

set role authenticated;

-- User A writes a record, then replaces it (so A also has history).
select test_support.act_as('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select public.push_records(jsonb_build_array(
  test_support.row('meals', 'f0000000-0000-4000-8000-000000000001', test_support.hlc(1000, 0, 'a'), 1)));
select public.push_records(jsonb_build_array(
  test_support.row('meals', 'f0000000-0000-4000-8000-000000000001', test_support.hlc(1001, 0, 'a'), 2)));

-- User B sees nothing of A.
select test_support.act_as('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
do $$
begin
  perform test_support.check_eq((select count(*) from public.records), 0::bigint, 'B reads no records of A');
  perform test_support.check_eq((select count(*) from public.record_history), 0::bigint, 'B reads no history of A');
  perform test_support.check_eq(public.pull_records(0, 1000) -> 'rows', '[]'::jsonb, 'B pulls no rows of A');
end $$;

-- B pushes the same key with a higher HLC and a forged user_id: it lands in
-- B's own row, A's row is untouched, and B gets no information about A.
do $$
declare
  res jsonb := public.push_records(jsonb_build_array(
    test_support.row('meals', 'f0000000-0000-4000-8000-000000000001', test_support.hlc(9000, 0, 'b'), 99)
      || '{"user_id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}'));
begin
  perform test_support.check_eq(test_support.status(res, 1), 'applied', 'B push is applied to B, not superseded by A');
  perform test_support.check_eq((select count(*) from public.records), 1::bigint, 'B now has one record');
  -- And the duplicate of A's exact version is new for B too.
  res := public.push_records(jsonb_build_array(
    test_support.row('snacks', 'f0000000-0000-4000-8000-000000000002', test_support.hlc(1001, 0, 'a'), 2)
      || '{"user_id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}'));
  perform test_support.check_eq(test_support.status(res, 1), 'applied', 'B push with forged user_id is applied to B');
end $$;

-- B cannot write tables directly, not even its own rows.
do $$
begin
  perform test_support.check_error(
    $q$insert into public.records (user_id, collection, id, data, hlc, deleted, server_seq)
       values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'meals', gen_random_uuid(), '{}', '000000000001000:000000:b', false, 1000000)$q$,
    '42501', 'authenticated cannot insert into records');
  perform test_support.check_error($q$update public.records set data = '{"v": 0}'$q$, '42501', 'authenticated cannot update records');
  perform test_support.check_error($q$delete from public.records$q$, '42501', 'authenticated cannot delete records');
  perform test_support.check_error($q$delete from public.record_history$q$, '42501', 'authenticated cannot delete history');
  perform test_support.check_error(
    $q$insert into public.record_history (user_id, collection, id, hlc, deleted, reason)
       values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'meals', gen_random_uuid(), '000000000001000:000000:b', true, 'replaced')$q$,
    '42501', 'authenticated cannot insert into history');
  perform test_support.check_error($q$select nextval('public.records_server_seq')$q$, '42501', 'authenticated cannot use the sequence');
  perform test_support.check_error($q$select public.purge_record_history()$q$, '42501', 'authenticated cannot purge history');
end $$;

-- anon: no functions, no tables.
set role anon;
select test_support.act_as('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select test_support.check_error('select public.push_records(''[]'')', '42501', 'anon cannot push');
select test_support.check_error('select public.pull_records(0, 10)', '42501', 'anon cannot pull');
select test_support.check_error('select count(*) from public.records', '42501', 'anon cannot read records');
select test_support.check_error('select count(*) from public.record_history', '42501', 'anon cannot read history');

-- service_role (bypasses RLS on Supabase) still cannot write records directly.
set role service_role;
select test_support.check_error(
  $q$insert into public.records (user_id, collection, id, data, hlc, deleted, server_seq)
     values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'meals', gen_random_uuid(), '{}', '000000000001000:000000:s', false, 1000000)$q$,
  '42501', 'service_role cannot insert into records');
select test_support.check_error($q$delete from public.records$q$, '42501', 'service_role cannot delete records');

-- A's data is exactly what A wrote.
reset role;
do $$
begin
  perform test_support.check_eq(
    (select data ->> 'v' from public.records
      where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and id = 'f0000000-0000-4000-8000-000000000001'),
    '2', 'A record untouched by B');
  perform test_support.check_eq(
    (select count(*) from public.records where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1::bigint,
    'A has only its own record');
  perform test_support.check_eq(
    (select count(*) from public.records where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 2::bigint,
    'forged user_id rows belong to B');
end $$;

-- A still sees its own data and history.
set role authenticated;
select test_support.act_as('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select test_support.check_eq(jsonb_array_length(public.pull_records(0, 1000) -> 'rows'), 1, 'A pulls its one record');
select test_support.check_eq((select count(*) from public.record_history), 1::bigint, 'A reads its own history');
