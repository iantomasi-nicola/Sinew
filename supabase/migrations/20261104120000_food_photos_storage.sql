-- Food thumbnails taken by the user (ADR 0009, SNW-491).
--
-- One private Storage bucket, one folder per user: the object name is
-- `<auth.uid()>/<Food.photo.path>`, e.g. `<user_id>/<foodId>.webp`.
--
-- What each layer guarantees:
--   * RLS (below): who can see, write and delete which object. Only the
--     `authenticated` role, only in this bucket, only when the FIRST path
--     segment is the caller's own uid. `anon` has no policy, so no access.
--   * The bucket (below): size cap and MIME allowlist. They are enforced by the
--     Storage service on upload, NOT by RLS: a client talking SQL directly to
--     storage.objects would bypass them, but cannot: PostgREST does not expose
--     the storage schema and only the Storage service writes there.
--
-- Idempotent: safe to re-run (bucket upsert, policies dropped then recreated).
-- Row level security on storage.objects is already enabled by Supabase; this
-- file does not alter that table (the migration role does not own it).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('food-photos', 'food-photos', false, 262144, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set name               = excluded.name,
      public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists food_photos_select_own on storage.objects;
drop policy if exists food_photos_insert_own on storage.objects;
drop policy if exists food_photos_update_own on storage.objects;
drop policy if exists food_photos_delete_own on storage.objects;

-- storage.foldername('<uid>/a.webp') = {<uid>}; a file at the root has no
-- folder, so [1] is null and the comparison is never true.
-- Select also covers listing: the Storage service lists with a SELECT on
-- storage.objects, so another user's folder shows no rows.
create policy food_photos_select_own on storage.objects
  for select to authenticated
  using (bucket_id = 'food-photos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy food_photos_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'food-photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Both clauses: the row must be mine before AND after (no moving an object
-- into someone else's folder, no taking over another bucket).
create policy food_photos_update_own on storage.objects
  for update to authenticated
  using (bucket_id = 'food-photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'food-photos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy food_photos_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'food-photos' and (storage.foldername(name))[1] = auth.uid()::text);
