-- push_records and pull_records refuse malformed input with 22023 and write nothing.

set role authenticated;
select test_support.act_as('11111111-1111-4111-8111-111111111111');

do $$
declare
  ok   constant jsonb := test_support.row('meals', 'a0000000-0000-4000-8000-000000000001', test_support.hlc(1000, 0, 'phone'), 1);
  bad  jsonb[] := array[
    '{"not": "an array"}'::jsonb,
    '[1]',
    jsonb_build_array(ok - 'collection'),
    jsonb_build_array(ok || '{"collection": ""}'),
    jsonb_build_array(ok || jsonb_build_object('collection', repeat('x', 65))),
    jsonb_build_array(ok || '{"collection": 5}'),
    jsonb_build_array(ok || '{"id": "not-a-uuid"}'),
    jsonb_build_array(ok || '{"id": "{a0000000-0000-4000-8000-000000000001}"}'),
    jsonb_build_array(ok || '{"hlc": "1000:000000:phone"}'),
    jsonb_build_array(ok || '{"hlc": "000000000001000:0:phone"}'),
    jsonb_build_array(ok || '{"hlc": "000000000001000:000000:Phone"}'),
    jsonb_build_array(ok || '{"hlc": "000000000001000:000000:"}'),
    jsonb_build_array(ok || jsonb_build_object('hlc', '000000000001000:000000:' || repeat('n', 65))),
    jsonb_build_array(ok || '{"deleted": "false"}'),
    jsonb_build_array(ok - 'deleted'),
    jsonb_build_array(ok - 'data'),
    jsonb_build_array(ok || '{"data": null}'),
    jsonb_build_array(ok || '{"deleted": true}'),
    -- a valid row before an invalid one: nothing is written
    jsonb_build_array(ok, ok || '{"id": "nope"}')];
  b    jsonb;
begin
  foreach b in array bad loop
    perform test_support.check_error(format('select public.push_records(%L::jsonb)', b), '22023', 'rejects ' || b::text);
  end loop;
  perform test_support.check_error('select public.push_records(null)', '22023', 'rejects a null batch');
  perform test_support.check_error(
    format('select public.push_records(%L::jsonb)',
      (select jsonb_agg(test_support.row('meals', gen_random_uuid(), test_support.hlc(1000, 0, 'phone'), 1))
         from generate_series(1, 501))),
    '22023', 'rejects a batch over 500 rows');
  perform test_support.check_eq((select count(*) from public.records), 0::bigint, 'nothing written by rejected batches');

  perform test_support.check_eq(
    jsonb_array_length(public.push_records(
      (select jsonb_agg(test_support.row('meals', gen_random_uuid(), test_support.hlc(1000, 0, 'phone'), 1))
         from generate_series(1, 500))) -> 'results'),
    500, 'accepts a batch of exactly 500 rows');

  perform test_support.check_eq(public.push_records(jsonb_build_array(
      ok || '{"id": "A0000000-0000-4000-8000-0000000000FF"}')) -> 'results' -> 0 ->> 'id',
    'a0000000-0000-4000-8000-0000000000ff', 'upper-case UUIDs are normalized');

  perform test_support.check_error('select public.pull_records(-1, 10)', '22023', 'rejects a negative cursor');
  perform test_support.check_error('select public.pull_records(null, 10)', '22023', 'rejects a null cursor');
  perform test_support.check_error('select public.pull_records(0, 0)', '22023', 'rejects lim 0');
  perform test_support.check_error('select public.pull_records(0, 1001)', '22023', 'rejects lim over 1000');
end $$;

-- Without a JWT subject both functions refuse to run.
select test_support.act_as(null);
select test_support.check_error('select public.push_records(''[]'')', '42501', 'push without a user is refused');
select test_support.check_error('select public.pull_records(0, 10)', '42501', 'pull without a user is refused');
