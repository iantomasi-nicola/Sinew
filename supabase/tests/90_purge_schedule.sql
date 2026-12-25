-- The migration 20261225110000_purge_schedule.sql: without pg_cron it changes nothing; with it, one daily job by name that really purges.
-- :migrations is passed by run.sh.

-- 1. No pg_cron here (plain Postgres): the migration is a no-op and does not fail.
select test_support.check(to_regprocedure('cron.schedule(text,text,text)') is null, 'test database has no pg_cron');
\i :migrations/20261225110000_purge_schedule.sql

-- 2. A stand-in with the same signature and the same "same name replaces" behaviour as pg_cron.
create schema cron;
create table cron.job (jobname text primary key, schedule text not null, command text not null);
create function cron.schedule(job_name text, schedule text, command text) returns bigint
language sql as $$
  insert into cron.job values (job_name, schedule, command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command
  returning 1::bigint
$$;

\i :migrations/20261225110000_purge_schedule.sql
\i :migrations/20261225110000_purge_schedule.sql
select test_support.check_eq((select count(*) from cron.job), 1::bigint, 'running it again leaves one job');
select test_support.check_eq((select schedule from cron.job where jobname = 'sinew-purge-record-history'), '17 3 * * *', 'daily, at 03:17 UTC');

-- 3. What the job runs purges history older than 30 days and only that.
select test_support.act_as('11111111-1111-4111-8111-111111111111');
set role authenticated;
select public.push_records(jsonb_build_array(test_support.row('meals', '80000000-0000-4000-8000-000000000001', test_support.hlc(1000, 0, 'pc'), 1)));
select public.push_records(jsonb_build_array(test_support.row('meals', '80000000-0000-4000-8000-000000000001', test_support.hlc(1001, 0, 'pc'), 2)));
select public.push_records(jsonb_build_array(test_support.row('meals', '80000000-0000-4000-8000-000000000001', test_support.hlc(1002, 0, 'pc'), 3)));
reset role;
update public.record_history set recorded_at = now() - interval '31 days' where hlc = test_support.hlc(1000, 0, 'pc');
update public.record_history set recorded_at = now() - interval '29 days' where hlc = test_support.hlc(1001, 0, 'pc');

select command as job_command from cron.job where jobname = 'sinew-purge-record-history' \gset
select test_support.check_eq((select count(*) from public.record_history), 2::bigint, 'two history rows before');
:job_command;
select test_support.check_eq((select array_agg(hlc) from public.record_history), array[test_support.hlc(1001, 0, 'pc')], 'only the row older than 30 days went');
select test_support.check_eq((select count(*) from public.records), 1::bigint, 'records untouched');

-- 4. The job's owner may run it, a client may not.
set role authenticated;
select test_support.check_error('select public.purge_record_history()', '42501', 'a client cannot purge');
reset role;
