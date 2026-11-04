-- food-photos bucket: configuration and per-user isolation of storage.objects.
-- Size and MIME limits are enforced by the Storage service, not by RLS: here we
-- only check that the bucket row carries them. RLS is what is exercised below.

\set a 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
\set b 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

-- ---------------------------------------------------------------- bucket
do $$
declare
  bkt storage.buckets;
begin
  select * into bkt from storage.buckets where id = 'food-photos';
  perform test_support.check(bkt.id is not null, 'bucket food-photos exists');
  perform test_support.check_eq(bkt.public, false, 'bucket is private');
  perform test_support.check_eq(bkt.file_size_limit, 262144::bigint, 'size limit is 256 KB');
  perform test_support.check_eq(
    (select array_agg(m order by m) from unnest(bkt.allowed_mime_types) m),
    array['image/jpeg', 'image/webp'], 'only WebP and JPEG are allowed');
  perform test_support.check(
    (select relrowsecurity from pg_class where oid = 'storage.objects'::regclass), 'RLS is enabled on storage.objects');
  perform test_support.check_eq(
    (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'food_photos_%'),
    4::bigint, 'four food_photos policies');
  perform test_support.check_eq(
    (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
       and policyname like 'food_photos_%' and roles <> array['authenticated']::name[]),
    0::bigint, 'every food_photos policy is for authenticated only');
end $$;

-- Re-applying the migration changes nothing (idempotent).
\ir ../migrations/20261104120000_food_photos_storage.sql
select test_support.check_eq((select count(*) from storage.buckets where id = 'food-photos'), 1::bigint, 'one bucket after re-apply');
select test_support.check_eq(
  (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'food_photos_%'),
  4::bigint, 'still four policies after re-apply');

-- Fixtures written by the service (service_role bypasses RLS): two photos for B,
-- one for A, plus an object of A in another bucket.
insert into storage.buckets (id, name) values ('other', 'other');
set role service_role;
insert into storage.objects (bucket_id, name, owner, metadata) values
  ('food-photos', :'a' || '/f1.webp', :'a', '{"size": 20000}'),
  ('food-photos', :'b' || '/f1.webp', :'b', '{"size": 21000}'),
  ('food-photos', :'b' || '/f2.webp', :'b', '{"size": 22000}'),
  ('other',       :'a' || '/f1.webp', :'a', '{"size": 1}');
reset role;

-- ---------------------------------------------------------------- user A
set role authenticated;
select test_support.act_as(:'a');

-- Reads and lists only its own folder.
do $$
begin
  perform test_support.check_eq(
    (select array_agg(name order by name) from storage.objects where bucket_id = 'food-photos'),
    array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/f1.webp'], 'A lists only its own photo');
  perform test_support.check_eq(
    (select count(*) from storage.objects where bucket_id = 'food-photos' and name like 'bbbbbbbb-%'),
    0::bigint, 'A lists nothing of the folder of B');
  perform test_support.check_eq(
    (select count(*) from storage.objects where bucket_id = 'food-photos' and (storage.foldername(name))[1] = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
    0::bigint, 'A reads nothing by the folder of B');
  perform test_support.check_eq(
    (select count(*) from storage.objects where name = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/f1.webp'),
    0::bigint, 'A cannot read the object of B by exact name');
  -- Another bucket is closed to A even in its own folder.
  perform test_support.check_eq((select count(*) from storage.objects where bucket_id = 'other'), 0::bigint, 'A reads nothing in another bucket');
end $$;

-- Writes in its own folder: insert, overwrite (update), delete.
do $$
begin
  insert into storage.objects (bucket_id, name, owner, metadata)
    values ('food-photos', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/f2.webp', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '{"size": 1}');
  perform test_support.check_eq((select count(*) from storage.objects where bucket_id = 'food-photos'), 2::bigint, 'A inserted in its folder');

  update storage.objects set metadata = '{"size": 2}' where name = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/f2.webp';
  perform test_support.check_eq(
    (select metadata ->> 'size' from storage.objects where name = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/f2.webp'),
    '2', 'A overwrote its photo');

  delete from storage.objects where name = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/f2.webp';
  perform test_support.check_eq((select count(*) from storage.objects where bucket_id = 'food-photos'), 1::bigint, 'A deleted its photo');
end $$;

-- Writes outside its folder are refused.
do $$
begin
  perform test_support.check_error(
    $q$insert into storage.objects (bucket_id, name) values ('food-photos', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/evil.webp')$q$,
    '42501', 'A cannot write into the folder of B');
  perform test_support.check_error(
    $q$insert into storage.objects (bucket_id, name) values ('food-photos', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/f1.webp')$q$,
    '42501', 'A cannot overwrite-by-insert the object of B');
  perform test_support.check_error(
    $q$insert into storage.objects (bucket_id, name) values ('food-photos', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc/x.webp')$q$,
    '42501', 'first folder different from the uid is refused');
  perform test_support.check_error(
    $q$insert into storage.objects (bucket_id, name) values ('food-photos', 'x.webp')$q$,
    '42501', 'file at the bucket root is refused');
  perform test_support.check_error(
    $q$insert into storage.objects (bucket_id, name) values ('food-photos', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$q$,
    '42501', 'object named exactly like the uid (no folder) is refused');
  perform test_support.check_error(
    $q$insert into storage.objects (bucket_id, name) values ('food-photos', 'x/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/f.webp')$q$,
    '42501', 'the uid must be the FIRST segment, not a later one');
  perform test_support.check_error(
    $q$insert into storage.objects (bucket_id, name) values ('food-photos', 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA/f.webp')$q$,
    '42501', 'the folder must equal the uid exactly (case)');
  perform test_support.check_error(
    $q$insert into storage.objects (bucket_id, name) values ('other', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/f2.webp')$q$,
    '42501', 'A cannot write into another bucket, even in its own folder');
  -- Moving own object into B's folder, or into another bucket, is refused (WITH CHECK).
  perform test_support.check_error(
    $q$update storage.objects set name = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/moved.webp' where name = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/f1.webp'$q$,
    '42501', 'A cannot move its object into the folder of B');
  perform test_support.check_error(
    $q$update storage.objects set bucket_id = 'other' where name = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/f1.webp'$q$,
    '42501', 'A cannot move its object into another bucket');
end $$;

-- Updates and deletes of B's objects touch no row.
do $$
declare
  n bigint;
begin
  update storage.objects set metadata = '{"size": 0}' where name like 'bbbbbbbb-%';
  get diagnostics n = row_count;
  perform test_support.check_eq(n, 0::bigint, 'A updates no object of B');
  delete from storage.objects where name like 'bbbbbbbb-%';
  get diagnostics n = row_count;
  perform test_support.check_eq(n, 0::bigint, 'A deletes no object of B');
  delete from storage.objects where bucket_id = 'other';
  get diagnostics n = row_count;
  perform test_support.check_eq(n, 0::bigint, 'A deletes nothing in another bucket');
end $$;

-- ---------------------------------------------------------------- anon
set role anon;
select test_support.act_as(:'a');   -- even with a JWT subject set, the role decides
do $$
declare
  n bigint;
begin
  perform test_support.check_eq((select count(*) from storage.objects), 0::bigint, 'anon lists nothing');
  perform test_support.check_error(
    $q$insert into storage.objects (bucket_id, name) values ('food-photos', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/anon.webp')$q$,
    '42501', 'anon cannot write');
  update storage.objects set metadata = '{"size": 0}';
  get diagnostics n = row_count;
  perform test_support.check_eq(n, 0::bigint, 'anon updates nothing');
  delete from storage.objects;
  get diagnostics n = row_count;
  perform test_support.check_eq(n, 0::bigint, 'anon deletes nothing');
end $$;

-- ---------------------------------------------------------------- user B
set role authenticated;
select test_support.act_as(:'b');
select test_support.check_eq(
  (select array_agg(name order by name) from storage.objects where bucket_id = 'food-photos'),
  array['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/f1.webp', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/f2.webp'],
  'B sees exactly its two photos');
select test_support.check_eq((select count(*) from storage.objects where name like 'aaaaaaaa-%'), 0::bigint, 'B sees nothing of A');

-- B is symmetric: writes and deletes its own.
insert into storage.objects (bucket_id, name) values ('food-photos', :'b' || '/f3.webp');
delete from storage.objects where name = :'b' || '/f3.webp';
select test_support.check_eq((select count(*) from storage.objects where bucket_id = 'food-photos'), 2::bigint, 'B writes and deletes its own');

-- No user at all (JWT without subject): nothing visible, nothing writable.
select test_support.act_as(null);
select test_support.check_eq((select count(*) from storage.objects), 0::bigint, 'no uid: nothing visible');
select test_support.check_error(
  $q$insert into storage.objects (bucket_id, name) values ('food-photos', '/f.webp')$q$, '42501', 'no uid: cannot write');

-- ---------------------------------------------------------------- final state
reset role;
do $$
begin
  perform test_support.check_eq((select count(*) from storage.objects), 4::bigint, 'service view: nothing was lost or added by the attempts');
  perform test_support.check_eq(
    (select metadata ->> 'size' from storage.objects where name = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/f1.webp'),
    '21000', 'photo of B untouched');
  perform test_support.check_eq(
    (select metadata ->> 'size' from storage.objects where bucket_id = 'food-photos' and name = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/f1.webp'),
    '20000', 'photo of A untouched');
end $$;
