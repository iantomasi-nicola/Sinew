-- purge_record_history removes history older than the retention (30 days).

set role authenticated;
select test_support.act_as('11111111-1111-4111-8111-111111111111');
select public.push_records(jsonb_build_array(
  test_support.row('meals', '80000000-0000-4000-8000-000000000001', test_support.hlc(1000, 0, 'pc'), 1)));
select public.push_records(jsonb_build_array(
  test_support.row('meals', '80000000-0000-4000-8000-000000000001', test_support.hlc(1001, 0, 'pc'), 2)));
select public.push_records(jsonb_build_array(
  test_support.row('meals', '80000000-0000-4000-8000-000000000001', test_support.hlc(1002, 0, 'pc'), 3)));

-- Age one history row past the retention (test setup as the table owner).
reset role;
update public.record_history set recorded_at = now() - interval '31 days'
 where hlc = test_support.hlc(1000, 0, 'pc');

set role service_role;
select test_support.check_eq(public.purge_record_history(), 1::bigint, 'one expired row purged');
select test_support.check_eq(public.purge_record_history(), 0::bigint, 'purge is idempotent');
select test_support.check_error('select public.purge_record_history(interval ''-1 day'')', '22023', 'negative retention refused');

reset role;
select test_support.check_eq(
  (select array_agg(hlc order by hlc) from public.record_history),
  array[test_support.hlc(1001, 0, 'pc')], 'recent history kept');
select test_support.check_eq((select count(*) from public.records), 1::bigint, 'records untouched by the purge');
