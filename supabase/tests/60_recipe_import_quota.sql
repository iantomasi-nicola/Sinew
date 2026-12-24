-- consume_recipe_import_quota: 20 per user per hour, per user, only for signed-in callers, table closed.

-- Not signed in: the function refuses.
set role authenticated;
select test_support.act_as(null);
select test_support.check_error('select public.consume_recipe_import_quota()', '42501', 'no user, no quota');
reset role;

set role anon;
select test_support.check_error('select public.consume_recipe_import_quota()', '42501', 'anon cannot even call it');
reset role;

-- A user gets 20 hits, the 21st is refused and not recorded.
set role authenticated;
select test_support.act_as('11111111-1111-4111-8111-111111111111');
do $$
begin
  for i in 1..20 loop
    perform test_support.check(public.consume_recipe_import_quota(), 'hit ' || i || ' allowed');
  end loop;
end;
$$;
select test_support.check_eq(public.consume_recipe_import_quota(), false, '21st hit refused');
select test_support.check_eq(public.consume_recipe_import_quota(), false, 'still refused');

-- Another user is not affected.
select test_support.act_as('22222222-2222-4222-8222-222222222222');
select test_support.check_eq(public.consume_recipe_import_quota(), true, 'the other user has their own quota');

-- Nobody reads or writes the table directly.
select test_support.check_error('select count(*) from public.recipe_import_hits', '42501', 'table not readable');
select test_support.check_error('insert into public.recipe_import_hits (user_id) values (gen_random_uuid())', '42501', 'table not writable');
reset role;

select test_support.check_eq((select count(*) from public.recipe_import_hits), 21::bigint, 'only allowed hits are recorded (20 + 1)');

-- After the window the hits expire and the quota opens again.
update public.recipe_import_hits set at = now() - interval '61 minutes' where user_id = '11111111-1111-4111-8111-111111111111';
set role authenticated;
select test_support.act_as('11111111-1111-4111-8111-111111111111');
select test_support.check_eq(public.consume_recipe_import_quota(), true, 'quota reopens after the hour');
reset role;
select test_support.check_eq((select count(*) from public.recipe_import_hits where user_id = '11111111-1111-4111-8111-111111111111'), 1::bigint, 'expired hits were removed');
