begin;

create function public.gdbd_provision_confirmed_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email_confirmed_at is not null then
    insert into public.profiles (user_id, display_name)
    values (new.id, 'Member')
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.gdbd_provision_confirmed_profile() from public, anon, authenticated;

create trigger gdbd_provision_confirmed_profile
after insert or update of email_confirmed_at on auth.users
for each row execute function public.gdbd_provision_confirmed_profile();

commit;
