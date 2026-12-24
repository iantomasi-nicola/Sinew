-- Photo storage: room, usage and account deletion (ADR 0009, SNW-2113).
--
--   1. A quota per account and a ceiling for the whole project, so uploads stop
--      before the 1 GB of the Free plan is gone. Enforced by RLS on INSERT.
--   2. photo_storage_status(): what the caller has stored and how much room is
--      left. The app uses it to skip what is already there and to warn in time.
--   3. An account cannot be deleted while its photos are still stored.
--
-- Idempotent: safe to re-run. No stored object is touched.

-- ---------------------------------------------------------------------------
-- 1. Room
-- ---------------------------------------------------------------------------

-- Security definer: the caller sees only its own rows of storage.objects, the
-- project total needs them all. An object whose size is not known yet counts as
-- the largest one the bucket accepts. Not callable by clients.
create or replace function public.photo_storage_totals(
  out used_bytes bigint, out quota_bytes bigint, out project_full boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce(sum(o.size) filter (where o.bucket_id = 'food-photos' and o.owner_folder = (select auth.uid())::text), 0)::bigint,
    500000000::bigint,
    coalesce(sum(o.size), 0) >= 950000000
  from (
    select bucket_id,
           (storage.foldername(name))[1] as owner_folder,
           case when metadata ->> 'size' ~ '^[0-9]{1,15}$' then (metadata ->> 'size')::bigint else 262144 end as size
    from storage.objects
  ) o
$$;

-- The size of an upload is not known when the Storage service checks the
-- policy, so one upload may pass the limit by at most one object (256 KB).
create or replace function public.photo_storage_has_room() returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select used_bytes < quota_bytes and not project_full from public.photo_storage_totals()
$$;

drop policy if exists food_photos_insert_own on storage.objects;
create policy food_photos_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'food-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (select public.photo_storage_has_room())
  );

-- ---------------------------------------------------------------------------
-- 2. What the caller has stored
-- ---------------------------------------------------------------------------

-- {"usedBytes", "quotaBytes", "projectFull", "paths": [...]}; a path is
-- relative to the caller's folder, as the records hold it.
create or replace function public.photo_storage_status() returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'usedBytes', t.used_bytes,
      'quotaBytes', t.quota_bytes,
      'projectFull', t.project_full,
      'paths', coalesce((
        select jsonb_agg(substr(o.name, length(caller::text) + 2) order by o.name)
        from storage.objects o
        where o.bucket_id = 'food-photos' and (storage.foldername(o.name))[1] = caller::text
      ), '[]'::jsonb))
    from public.photo_storage_totals() t
  );
end;
$$;

revoke all on function public.photo_storage_totals() from public, anon, authenticated, service_role;
revoke all on function public.photo_storage_has_room() from public, anon, authenticated, service_role;
revoke all on function public.photo_storage_status() from public, anon, authenticated, service_role;
grant execute on function public.photo_storage_has_room() to authenticated;
grant execute on function public.photo_storage_status() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Account deletion
-- ---------------------------------------------------------------------------

-- Deleting rows of storage.objects with SQL would leave the files behind, out
-- of reach: only the Storage API deletes a file. So SQL does not pretend to
-- cascade: it refuses to delete the account until its folder is empty
-- (procedure in docs/PRODUCTION.md).
create or replace function public.photo_storage_guard_account() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from storage.objects o
    where o.bucket_id = 'food-photos' and (storage.foldername(o.name))[1] = old.id::text
  ) then
    raise exception 'delete the photos of this account first: Storage > food-photos > %', old.id
      using errcode = '23503';
  end if;
  return old;
end;
$$;

revoke all on function public.photo_storage_guard_account() from public, anon, authenticated, service_role;

drop trigger if exists photo_storage_guard_account on auth.users;
create trigger photo_storage_guard_account
  before delete on auth.users
  for each row execute function public.photo_storage_guard_account();
