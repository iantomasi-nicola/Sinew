-- Security posture of the whole schema, limits of a push, retention and account deletion.

\set a 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
\set b 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

-- ------------------------------------------------ posture: holds for every table and function, present and future
do $$
declare
  bad text;
begin
  select string_agg(c.relname, ', ') into bad from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity;
  perform test_support.check(bad is null, 'row level security is on for every public table, missing: ' || coalesce(bad, ''));

  select string_agg(c.relname, ', ') into bad from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
     and has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger');
  perform test_support.check(bad is null, 'anon has no privilege on any table or view: ' || coalesce(bad, ''));

  select string_agg(c.relname, ', ') into bad from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
     and has_table_privilege('authenticated', c.oid, 'insert, update, delete, truncate, references, trigger');
  perform test_support.check(bad is null, 'authenticated never writes a table directly: ' || coalesce(bad, ''));

  select string_agg(p.proname, ', ') into bad from pg_proc p
   where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute');
  perform test_support.check(bad is null, 'anon executes no function: ' || coalesce(bad, ''));

  select string_agg(p.proname, ', ') into bad from pg_proc p
   where p.pronamespace = 'public'::regnamespace and not (coalesce(p.proconfig, '{}') @> array['search_path=""']);
  perform test_support.check(bad is null, 'every function pins an empty search_path, missing: ' || coalesce(bad, ''));

  select string_agg(policyname, ', ') into bad from pg_policies
   where schemaname in ('public', 'storage') and (roles && array['anon', 'public']::name[]);
  perform test_support.check(bad is null, 'no policy is open to anon or public: ' || coalesce(bad, ''));

  select string_agg(policyname, ', ') into bad from pg_policies
   where schemaname in ('public', 'storage') and coalesce(qual, with_check) !~ 'auth\.uid\(\)';
  perform test_support.check(bad is null, 'every policy names the caller: ' || coalesce(bad, ''));

  select string_agg(id, ', ') into bad from storage.buckets where public or file_size_limit is null or allowed_mime_types is null;
  perform test_support.check(bad is null, 'every bucket is private with size and type limits: ' || coalesce(bad, ''));
end $$;

-- Re-applying the migration changes nothing (idempotent).
\ir ../migrations/20261224100000_records_hardening.sql
\ir ../migrations/20261224100000_records_hardening.sql

-- ------------------------------------------------ limits of a push
set role authenticated;
select test_support.act_as(:'a');
do $$
declare
  id constant uuid := 'f0000000-0000-4000-8000-000000000001';
  base jsonb := test_support.row('meals', id, test_support.hlc(1000, 0, 'a'), 1);
  name text;
begin
  -- The largest record the app can hold (1 048 576 characters of three bytes each) still fits.
  perform test_support.check_eq(test_support.status(public.push_records(jsonb_build_array(
    base || jsonb_build_object('data', jsonb_build_object('t', repeat('€', 1048566))))), 1), 'applied', 'the largest record of the app is accepted');
  perform test_support.check_error(
    format('select public.push_records(jsonb_build_array(%L::jsonb || jsonb_build_object(''data'', jsonb_build_object(''t'', repeat(''x'', 4194304)))))', base),
    '22023', 'a record over 4 MiB is refused');
  foreach name in array array['Meals', '1meals', 'meals-x', 'meals"', 'me als', '__proto__', E'meals\n'] loop
    perform test_support.check_error(format('select public.push_records(jsonb_build_array(%L::jsonb))', base || jsonb_build_object('collection', name)),
      '22023', 'collection name refused: ' || name);
  end loop;
end $$;

-- ------------------------------------------------ retention: a push drops the caller's expired history, nobody else's
select public.push_records(jsonb_build_array(test_support.row('goals', 'f0000000-0000-4000-8000-000000000002', test_support.hlc(1000, 0, 'a'), 1)));
select public.push_records(jsonb_build_array(test_support.row('goals', 'f0000000-0000-4000-8000-000000000002', test_support.hlc(1001, 0, 'a'), 2)));
select test_support.act_as(:'b');
select public.push_records(jsonb_build_array(test_support.row('goals', 'f0000000-0000-4000-8000-000000000002', test_support.hlc(1000, 0, 'b'), 1)));
select public.push_records(jsonb_build_array(test_support.row('goals', 'f0000000-0000-4000-8000-000000000002', test_support.hlc(1001, 0, 'b'), 2)));
reset role;
select test_support.check_eq((select count(*) from public.record_history), 2::bigint, 'one replaced version each');
update public.record_history set recorded_at = now() - interval '31 days';

set role authenticated;
select test_support.act_as(:'a');
select public.push_records(jsonb_build_array(test_support.row('goals', 'f0000000-0000-4000-8000-000000000002', test_support.hlc(1002, 0, 'a'), 3)));
reset role;
select test_support.check_eq((select array_agg(hlc) from public.record_history where user_id = :'a'),
  array[test_support.hlc(1001, 0, 'a')], 'the expired version of A is gone, the new one is kept');
select test_support.check_eq((select count(*) from public.record_history where user_id = :'b'), 1::bigint, 'the history of B is untouched by a push of A');

-- ------------------------------------------------ cross-user attempts
set role authenticated;
select test_support.act_as(:'b');
do $$
begin
  perform test_support.check_eq((select count(*) from public.records where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 0::bigint, 'B reads nothing of A by user_id');
  perform test_support.check_eq(
    (select count(*) from jsonb_array_elements(public.pull_records(0, 1000) -> 'rows') r where r ->> 'hlc' like '%:a'), 0::bigint, 'B pulls nothing written by A');
  perform test_support.check_error($q$truncate public.records$q$, '42501', 'B cannot truncate');
  perform test_support.check_error($q$alter table public.records disable row level security$q$, '42501', 'B cannot switch RLS off');
  perform test_support.check_error($q$delete from auth.users$q$, '42501', 'B cannot delete accounts');
end $$;
-- A signed-in role without a subject (a broken token) is nobody.
select test_support.act_as(null);
select test_support.check_eq((select count(*) from public.records), 0::bigint, 'no subject, no rows');
select test_support.check_error('select public.push_records(''[]'')', '42501', 'no subject, no push');
select test_support.check_error('select public.pull_records(0, 10)', '42501', 'no subject, no pull');

-- ------------------------------------------------ account deletion
reset role;
delete from auth.users where id = :'a';
select test_support.check_eq((select count(*) from public.records where user_id = :'a'), 0::bigint, 'records of a deleted account are deleted');
select test_support.check_eq((select count(*) from public.record_history where user_id = :'a'), 0::bigint, 'and so is their history');
select test_support.check_eq((select count(*) from public.records where user_id = :'b'), 1::bigint, 'the records of B stay');
-- A token that outlives its account writes nothing.
set role authenticated;
select test_support.act_as(:'a');
select test_support.check_error(
  $q$select public.push_records(jsonb_build_array(test_support.row('meals', 'f0000000-0000-4000-8000-000000000009', test_support.hlc(1000, 0, 'a'), 1)))$q$,
  '23503', 'a deleted account cannot push');
