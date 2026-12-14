insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 1048576, array['image/jpeg']);

-- Paths: <uid>/report/<uuid>.jpg and <uid>/trip/<uuid>.jpg
create policy photos_insert_own_folder on storage.objects
  for insert to authenticated
  with check (bucket_id = 'photos'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select public.can_contribute()));

-- Read: owner, or a report photo that is public (non-sensitive) or the caller is a researcher.
-- Trip pitch photos are owner-only. The subquery is inside a definer helper so anon RLS on reports does not hide it.
create policy photos_select_visible on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'photos' and public.photo_visible(name));
-- no update/delete policy at P0 (no upsert; unique names)
