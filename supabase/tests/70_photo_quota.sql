-- Photo storage: quota per account, ceiling of the project, usage and the guard
-- on account deletion (20261224120000_photo_storage_quota.sql).

\set a 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
\set b 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

insert into auth.users (id) values (:'a'), (:'b') on conflict do nothing;
insert into storage.buckets (id, name) values ('other', 'other');

-- The migration is idempotent.
\ir ../migrations/20261224120000_photo_storage_quota.sql
select test_support.check_eq(
  (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'food_photos_%'),
  4::bigint, 'still four policies after re-apply');

insert into storage.objects (bucket_id, name, metadata) values
  ('food-photos', :'a' || '/foods/x.webp', '{"size": 20000}'),
  ('food-photos', :'a' || '/progress/y.webp', '{"size": 30000}'),
  ('food-photos', :'b' || '/foods/z.webp', '{"size": 70000}'),
  ('other', :'a' || '/w.bin', '{"size": 5}');

-- ---------------------------------------------------------------- usage
set role authenticated;
select test_support.act_as(:'a');
select test_support.check_eq(public.photo_storage_status(),
  '{"usedBytes": 50000, "quotaBytes": 500000000, "projectFull": false, "paths": ["foods/x.webp", "progress/y.webp"]}'::jsonb,
  'A sees its own photos and their size, nothing of B or of another bucket');
select test_support.act_as(:'b');
select test_support.check_eq(public.photo_storage_status() -> 'paths', '["foods/z.webp"]'::jsonb, 'B sees only its own');
select test_support.act_as(null);
select test_support.check_error('select public.photo_storage_status()', '42501', 'no user: refused');
select test_support.check_error('select * from public.photo_storage_totals()', '42501', 'the project totals are not callable');
set role anon;
select test_support.check_error('select public.photo_storage_status()', '42501', 'anon: refused');
select test_support.check_error('select public.photo_storage_has_room()', '42501', 'anon: refused (room)');
reset role;

-- ---------------------------------------------------------------- quota of an account
-- 50 000 already there: up to one byte below the quota there is room.
insert into storage.objects (bucket_id, name, metadata) values
  ('food-photos', :'a' || '/foods/big.webp', jsonb_build_object('size', 500000000 - 50001));
set role authenticated;
select test_support.act_as(:'a');
insert into storage.objects (bucket_id, name, metadata) values ('food-photos', :'a' || '/foods/last.webp', '{"size": 100}');
select test_support.check_error(
  $q$insert into storage.objects (bucket_id, name) values ('food-photos', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/foods/over.webp')$q$,
  '42501', 'over the quota nothing more is accepted');
select test_support.act_as(:'b');
insert into storage.objects (bucket_id, name, metadata) values ('food-photos', :'b' || '/foods/z2.webp', '{"size": 100}');
-- Being over never blocks reading or deleting, and deleting makes room again.
select test_support.act_as(:'a');
select test_support.check_eq((select count(*) from storage.objects), 4::bigint, 'A still reads its photos');
delete from storage.objects where name = :'a' || '/foods/big.webp';
insert into storage.objects (bucket_id, name, metadata) values ('food-photos', :'a' || '/foods/again.webp', '{"size": 100}');
reset role;

-- ---------------------------------------------------------------- ceiling of the project
-- Any bucket counts: the 1 GB of the plan is shared.
insert into storage.objects (bucket_id, name, metadata) values ('other', 'huge.bin', '{"size": 950000000}');
set role authenticated;
select test_support.act_as(:'b');
select test_support.check_eq(public.photo_storage_status() -> 'projectFull', 'true'::jsonb, 'the project is full');
select test_support.check_error(
  $q$insert into storage.objects (bucket_id, name) values ('food-photos', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/foods/full.webp')$q$,
  '42501', 'a full project accepts no upload');
reset role;

-- An unknown size counts as the largest object.
delete from storage.objects;
insert into storage.objects (bucket_id, name) values ('food-photos', :'a' || '/foods/n.webp');
set role authenticated;
select test_support.act_as(:'a');
select test_support.check_eq(public.photo_storage_status() -> 'usedBytes', '262144'::jsonb, 'unknown size counts as 256 KB');
reset role;

-- ---------------------------------------------------------------- account deletion
select test_support.check_error(
  $q$delete from auth.users where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$q$, '23503', 'an account with photos cannot be deleted');
delete from auth.users where id = :'b';
select test_support.check_eq((select count(*) from auth.users where id = :'b'), 0::bigint, 'an account without photos can');
delete from storage.objects;
delete from auth.users where id = :'a';
select test_support.check_eq((select count(*) from auth.users where id = :'a'), 0::bigint, 'once the folder is empty the account goes');
