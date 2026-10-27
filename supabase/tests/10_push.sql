-- push_records: statuses, idempotence, order independence, history.
-- User 1 throughout; isolation between users is in 20_rls.sql.

set role authenticated;
select test_support.act_as('11111111-1111-4111-8111-111111111111');

-- applied: a new key is stored with a server_seq.
do $$
declare
  k   constant uuid := 'a0000000-0000-4000-8000-000000000001';
  res jsonb := public.push_records(jsonb_build_array(test_support.row('meals', k, test_support.hlc(1000, 0, 'phone'), 1)));
begin
  perform test_support.check_eq(test_support.status(res, 1), 'applied', 'new key is applied');
  perform test_support.check_eq(res -> 'results' -> 0 ->> 'id', k::text, 'result echoes the id');
  perform test_support.check_eq((select data ->> 'v' from public.records where id = k), '1', 'applied row is stored');
  perform test_support.check((select server_seq from public.records where id = k) > 0, 'applied row has a server_seq');
end $$;

-- duplicate: the same version again changes nothing.
do $$
declare
  k      constant uuid := 'a0000000-0000-4000-8000-000000000001';
  before bigint := (select server_seq from public.records where id = k);
  res    jsonb := public.push_records(jsonb_build_array(test_support.row('meals', k, test_support.hlc(1000, 0, 'phone'), 1)));
begin
  perform test_support.check_eq(test_support.status(res, 1), 'duplicate', 'same version is a duplicate');
  perform test_support.check_eq((select server_seq from public.records where id = k), before, 'duplicate keeps server_seq');
  perform test_support.check_eq((select count(*) from public.record_history where id = k), 0::bigint, 'duplicate is not history');
end $$;

-- superseded: an older version loses, gets the winner back and goes to history.
do $$
declare
  k      constant uuid := 'a0000000-0000-4000-8000-000000000001';
  before bigint := (select server_seq from public.records where id = k);
  res    jsonb := public.push_records(jsonb_build_array(test_support.row('meals', k, test_support.hlc(999, 5, 'tablet'), 7)));
begin
  perform test_support.check_eq(test_support.status(res, 1), 'superseded', 'older version is superseded');
  perform test_support.check_eq(res -> 'results' -> 0 -> 'winner',
    jsonb_build_object('collection', 'meals', 'id', k, 'hlc', test_support.hlc(1000, 0, 'phone'),
                       'deleted', false, 'data', '{"v": 1}'::jsonb),
    'superseded result carries the winner');
  perform test_support.check_eq((select data ->> 'v' from public.records where id = k), '1', 'winner unchanged');
  perform test_support.check_eq((select server_seq from public.records where id = k), before, 'loser does not move server_seq');
  perform test_support.check_eq(
    (select reason || ' ' || (data ->> 'v') from public.record_history where id = k and hlc = test_support.hlc(999, 5, 'tablet')),
    'superseded 7', 'loser kept in history');
end $$;

-- A newer version replaces the current one, which goes to history.
do $$
declare
  k      constant uuid := 'a0000000-0000-4000-8000-000000000001';
  before bigint := (select server_seq from public.records where id = k);
  res    jsonb := public.push_records(jsonb_build_array(test_support.row('meals', k, test_support.hlc(1000, 1, 'phone'), 2)));
begin
  perform test_support.check_eq(test_support.status(res, 1), 'applied', 'newer version is applied');
  perform test_support.check_eq((select data ->> 'v' from public.records where id = k), '2', 'newer version stored');
  perform test_support.check((select server_seq from public.records where id = k) > before, 'replacement moves to a new server_seq');
  perform test_support.check_eq(
    (select reason || ' ' || (data ->> 'v') from public.record_history where id = k and hlc = test_support.hlc(1000, 0, 'phone')),
    'replaced 1', 'replaced version kept in history');
end $$;

-- rejected-future: more than 60 s ahead is refused and leaves no trace;
-- inside the window it is accepted.
do $$
declare
  far  constant uuid := 'a0000000-0000-4000-8000-000000000002';
  near constant uuid := 'a0000000-0000-4000-8000-000000000003';
  res  jsonb := public.push_records(jsonb_build_array(
    test_support.row('meals', far, test_support.hlc(test_support.now_ms() + 120000, 0, 'phone'), 1),
    test_support.row('meals', near, test_support.hlc(test_support.now_ms() + 50000, 0, 'phone'), 1)));
begin
  perform test_support.check_eq(test_support.status(res, 1), 'rejected-future', 'stamp 120 s ahead is rejected');
  perform test_support.check_eq(test_support.status(res, 2), 'applied', 'stamp 50 s ahead is accepted');
  perform test_support.check(not exists (select 1 from public.records where id = far), 'rejected row not stored');
  perform test_support.check(not exists (select 1 from public.record_history where id = far), 'rejected row not in history');
  perform test_support.check(abs((res ->> 'serverTime')::bigint - test_support.now_ms()) < 5000, 'serverTime is epoch ms');
end $$;

-- A repeated batch is idempotent: all duplicates, state unchanged.
do $$
declare
  batch jsonb := jsonb_build_array(
    test_support.row('workouts', 'b0000000-0000-4000-8000-000000000001', test_support.hlc(2000, 0, 'pc'), 1),
    test_support.row('workouts', 'b0000000-0000-4000-8000-000000000002', test_support.hlc(2000, 1, 'pc'), 2),
    test_support.row('workouts', 'b0000000-0000-4000-8000-000000000003', test_support.hlc(2000, 2, 'pc'), null));
  snapshot jsonb;
  res      jsonb;
begin
  res := public.push_records(batch);
  perform test_support.check_eq(
    (select jsonb_agg(r ->> 'status') from jsonb_array_elements(res -> 'results') r),
    '["applied", "applied", "applied"]'::jsonb, 'first batch applied');
  snapshot := (select jsonb_agg(to_jsonb(r) order by id) from public.records r where collection = 'workouts');
  res := public.push_records(batch);
  perform test_support.check_eq(
    (select jsonb_agg(r ->> 'status') from jsonb_array_elements(res -> 'results') r),
    '["duplicate", "duplicate", "duplicate"]'::jsonb, 'repeated batch is all duplicates');
  perform test_support.check_eq((select jsonb_agg(to_jsonb(r) order by id) from public.records r where collection = 'workouts'),
    snapshot, 'repeated batch leaves records unchanged');
  perform test_support.check_eq(
    (select deleted::text || coalesce(data::text, 'null') from public.records where id = 'b0000000-0000-4000-8000-000000000003'),
    'truenull', 'tombstone stored without data');
end $$;

-- The winner depends on the HLC, not on arrival order: every permutation of
-- three versions of a key ends on the highest one with the others in history.
do $$
declare
  versions text[] := array[test_support.hlc(3000, 0, 'a'), test_support.hlc(3000, 0, 'b'), test_support.hlc(3001, 0, 'a')];
  perms    int[][] := array[[1,2,3],[1,3,2],[2,1,3],[2,3,1],[3,1,2],[3,2,1]];
  p        int;
  i        int;
  k        uuid;
begin
  for p in 1 .. 6 loop
    k := ('c0000000-0000-4000-8000-00000000000' || p)::uuid;
    for i in 1 .. 3 loop
      perform public.push_records(jsonb_build_array(test_support.row('plans', k, versions[perms[p][i]], perms[p][i])));
    end loop;
    perform test_support.check_eq((select hlc from public.records where id = k), versions[3],
      format('permutation %s ends on the highest HLC', p));
    perform test_support.check_eq((select count(*) from public.record_history where id = k), 2::bigint,
      format('permutation %s keeps both losers in history', p));
  end loop;
end $$;

-- HLC order is byte order, as encodeHlc in the client. The test database uses
-- a collation that ignores punctuation (like Supabase's en_US): there
-- 'a-c' sorts after 'ab', in byte order before. Node 'ab' must win.
do $$
declare
  k   constant uuid := 'd0000000-0000-4000-8000-000000000001';
  res jsonb;
begin
  perform test_support.check('a-c' > 'ab', 'precondition: database collation is not byte order');
  perform public.push_records(jsonb_build_array(test_support.row('pantry', k, test_support.hlc(4000, 0, 'ab'), 1)));
  res := public.push_records(jsonb_build_array(test_support.row('pantry', k, test_support.hlc(4000, 0, 'a-c'), 2)));
  perform test_support.check_eq(test_support.status(res, 1), 'superseded', 'node a-c loses to ab in byte order');
end $$;

-- Two versions of one key in the same batch: processed in order.
do $$
declare
  k   constant uuid := 'e0000000-0000-4000-8000-000000000001';
  res jsonb := public.push_records(jsonb_build_array(
    test_support.row('meals', k, test_support.hlc(5000, 1, 'phone'), 2),
    test_support.row('meals', k, test_support.hlc(5000, 0, 'phone'), 1)));
begin
  perform test_support.check_eq(test_support.status(res, 1), 'applied', 'first of the pair applied');
  perform test_support.check_eq(test_support.status(res, 2), 'superseded', 'older of the pair superseded');
  perform test_support.check_eq(res -> 'results' -> 1 -> 'winner' ->> 'hlc', test_support.hlc(5000, 1, 'phone'),
    'winner is the version from the same batch');
end $$;

-- An empty batch is a no-op.
do $$
begin
  perform test_support.check_eq(public.push_records('[]') -> 'results', '[]'::jsonb, 'empty batch returns no results');
end $$;
