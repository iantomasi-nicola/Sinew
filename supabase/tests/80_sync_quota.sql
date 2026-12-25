-- Row quota and push rate limit of push_records (SNW-2001).
insert into auth.users (id) values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222'), ('33333333-3333-4333-8333-333333333333') on conflict do nothing;
update public.sync_limits set max_rows = 10, max_calls_per_minute = 1000;

set role authenticated;
select test_support.act_as('11111111-1111-4111-8111-111111111111');

-- Quota: 10 rows fit; the 11th key is refused as a whole batch (nothing written), with a stable token.
do $$
declare r jsonb; msg text; hint text; st text;
begin
  for i in 1..10 loop
    r := public.push_records(jsonb_build_array(test_support.row('q', ('a0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
                              test_support.hlc(test_support.now_ms(), i, 'n'), i)));
    perform test_support.check_eq(test_support.status(r, 1), 'applied', 'row ' || i);
  end loop;
end $$;
-- reset the rate window so the quota is what is tested next
reset role;
delete from public.push_rate;
set role authenticated;
select test_support.act_as('11111111-1111-4111-8111-111111111111');

do $$
declare msg text; hint text; st text; r jsonb;
begin
  begin
    perform public.push_records(jsonb_build_array(
      test_support.row('q', 'a0000000-0000-4000-8000-0000000000ff', test_support.hlc(test_support.now_ms(), 1, 'n'), 1),
      test_support.row('q', 'a0000000-0000-4000-8000-000000000001', test_support.hlc(test_support.now_ms() + 5, 1, 'n'), 2)));
    raise exception 'FAIL: quota not enforced';
  exception when others then
    get stacked diagnostics msg = message_text, hint = pg_exception_hint, st = returned_sqlstate;
    if st = 'P0001' then raise; end if;
    perform test_support.check_eq(st, 'PT413', 'quota sqlstate');
    perform test_support.check_eq(hint, 'quota-rows', 'quota hint');
    perform test_support.check(msg like '%quota-rows%' and msg like '%10%', 'message says what and how much: ' || msg);
  end;
  -- the refused batch wrote nothing, not even its legitimate update
  perform test_support.check_eq((select count(*) from public.records), 10::bigint, 'still 10 rows');
  perform test_support.check_eq((select data from public.records where id = 'a0000000-0000-4000-8000-000000000001'), '{"v": 1}'::jsonb, 'update not applied');
  -- updating or deleting existing keys always passes at the limit
  r := public.push_records(jsonb_build_array(
    test_support.row('q', 'a0000000-0000-4000-8000-000000000001', test_support.hlc(test_support.now_ms() + 5, 1, 'n'), 2),
    test_support.row('q', 'a0000000-0000-4000-8000-000000000002', test_support.hlc(test_support.now_ms() + 5, 2, 'n'), null)));
  perform test_support.check_eq(test_support.status(r, 1), 'applied', 'update at the limit');
  perform test_support.check_eq(test_support.status(r, 2), 'applied', 'tombstone at the limit');
end $$;

-- Another account is not affected by the first one's quota.
select test_support.act_as('22222222-2222-4222-8222-222222222222');
select test_support.check_eq(test_support.status(public.push_records(jsonb_build_array(
  test_support.row('q', 'b0000000-0000-4000-8000-000000000001', test_support.hlc(test_support.now_ms(), 1, 'n'), 1))), 1), 'applied', 'other account');

reset role;
update public.sync_limits set max_calls_per_minute = 5;
set role authenticated;
-- Rate: the 5th call of the minute passes, the 6th is refused with PT429; refused calls are not counted.
reset role;
delete from public.push_rate;
set role authenticated;
select test_support.act_as('33333333-3333-4333-8333-333333333333');
do $$
declare msg text; hint text; det text; st text;
begin
  for i in 1..5 loop
    perform public.push_records('[]'::jsonb);
  end loop;
  begin
    perform public.push_records('[]'::jsonb);
    raise exception 'FAIL: rate limit not enforced';
  exception when others then
    get stacked diagnostics msg = message_text, hint = pg_exception_hint, det = pg_exception_detail, st = returned_sqlstate;
    if st = 'P0001' then raise; end if;
    perform test_support.check_eq(st, 'PT429', 'rate sqlstate');
    perform test_support.check_eq(hint, 'rate-limited', 'rate hint');
    perform test_support.check_eq(det, 'retry-after=60', 'rate detail');
    perform test_support.check(msg like '%wait a minute%', 'message is readable: ' || msg);
  end;
end $$;
-- the next minute opens again
reset role;
select test_support.check_eq((select calls from public.push_rate where user_id = '33333333-3333-4333-8333-333333333333'), 5, 'refused call not counted');
update public.push_rate set window_start = window_start - interval '2 minutes';
set role authenticated;
select test_support.act_as('33333333-3333-4333-8333-333333333333');
select public.push_records('[]'::jsonb);

-- Nobody reads or writes the limit tables directly.
select test_support.check_error('select * from public.sync_limits', '42501', 'sync_limits closed');
select test_support.check_error('update public.sync_limits set max_rows = 1000000000', '42501', 'sync_limits not writable');
select test_support.check_error('select * from public.push_rate', '42501', 'push_rate closed');
select test_support.check_error('insert into public.push_rate values (gen_random_uuid(), now(), 0)', '42501', 'push_rate not writable');
reset role;

-- Deleting the account removes its counters.
delete from auth.users where id = '33333333-3333-4333-8333-333333333333';
select test_support.check_eq((select count(*) from public.push_rate where user_id = '33333333-3333-4333-8333-333333333333'), 0::bigint, 'counters cascade');
