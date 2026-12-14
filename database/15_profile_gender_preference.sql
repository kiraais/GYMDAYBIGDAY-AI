begin;
alter table public.profiles drop constraint profiles_gender_check,
  add constraint profiles_gender_check check (gender in ('male', 'female', 'prefer-not-to-disclose'));
commit;
