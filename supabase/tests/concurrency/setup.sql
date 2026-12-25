-- Concurrency test fixtures (run as superuser before the parallel sessions).

create table test_support.ctl (done boolean not null);
insert into test_support.ctl values (false);
grant select on test_support.ctl to authenticated;

-- Pushes `n` transactions of two rows: one on 40 keys shared by both pushers
-- (conflicts) and one on a key of its own (never rewritten, so a row skipped
-- by the cursor cannot be hidden by a later version). Each transaction
-- sleeps after push_records and before COMMIT, holding its server_seq
-- uncommitted: without the per-user lock another session's later sequence
-- would commit first and a concurrent pull would move its cursor past this one.
create procedure test_support.push_many(node text, n int)
language plpgsql
as $$
begin
  for i in 1 .. n loop
    perform public.push_records(jsonb_build_array(
      test_support.row('stress', ('70000000-0000-4000-8000-' || lpad((i % 40)::text, 12, '0'))::uuid,
                       test_support.hlc(i, 0, node), i),
      test_support.row('stress_own', md5(node || i)::uuid, test_support.hlc(i, 0, node), i)));
    perform pg_sleep(random() * 0.004);
    commit;
  end loop;
end;
$$;

grant execute on procedure test_support.push_many(text, int) to authenticated;

-- The stress test pushes far faster than any client: lift the rate limit for it only.
update public.sync_limits set max_calls_per_minute = 1000000;
