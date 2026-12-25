-- Daily purge of the sync history (SNW-2110, SNW-2002).
--
-- push_records already deletes the caller's expired history, but someone who stopped writing keeps theirs. This
-- schedules public.purge_record_history('30 days') once a day with pg_cron, where it is available (Supabase: enable the
-- extension once in the dashboard, Database > Extensions; the migration enables it itself when the project allows it).
-- Where pg_cron is missing (a throwaway Postgres, a project without it) the migration only says so and changes nothing:
-- the purge then still happens at every push of each account.
-- The job is registered by name: cron.schedule with an existing name replaces it, so re-running is safe.
-- The job runs as the role that applies migrations (the owner of the function); clients and service_role are not involved.

do $$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is null
     and exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
  end if;

  if to_regprocedure('cron.schedule(text,text,text)') is null then
    raise notice 'pg_cron is not available: record_history is purged only by the pushes of each account (docs/PRODUCTION.md, before production)';
  else
    perform cron.schedule('sinew-purge-record-history', '17 3 * * *', $job$select public.purge_record_history(interval '30 days')$job$);
  end if;
end;
$$;
