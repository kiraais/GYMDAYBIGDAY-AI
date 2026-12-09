-- Apply after migration 06.
begin;

alter table public.profiles add column if not exists avatar_path text
  check (avatar_path is null or (
    split_part(avatar_path, '/', 1) = user_id::text and
    avatar_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.]webp$'
  ));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-pictures', 'profile-pictures', false, 524288, array['image/webp'])
on conflict (id) do nothing;

create policy profile_picture_read on storage.objects for select to authenticated
using (bucket_id = 'profile-pictures' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy profile_picture_upload on storage.objects for insert to authenticated
with check (bucket_id = 'profile-pictures' and (storage.foldername(name))[1] = (select auth.uid())::text
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.]webp$');

create policy profile_picture_update on storage.objects for update to authenticated
using (bucket_id = 'profile-pictures' and (storage.foldername(name))[1] = (select auth.uid())::text)
with check (bucket_id = 'profile-pictures' and (storage.foldername(name))[1] = (select auth.uid())::text
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.]webp$');

create policy profile_picture_remove on storage.objects for delete to authenticated
using (bucket_id = 'profile-pictures' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
