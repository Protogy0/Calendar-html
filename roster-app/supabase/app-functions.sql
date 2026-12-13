-- Roster Manager: functions the app needs on top of schema.sql
-- Run after schema.sql, in the Supabase SQL editor.

-- ─── PROFILE FOR EVERY NEW ACCOUNT ───────────────────────────────────────────
-- Uses the "full_name" sign-up field, or the part of the email before the @.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ─── CREATE AN ORGANISATION ──────────────────────────────────────────────────
-- RLS stops a user inserting into an org they are not in yet, so sign-up
-- creates the org and its owner row together here.
create or replace function public.create_organisation(p_name text, p_timezone text default 'Australia/Sydney')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_org uuid;
begin
  if v_uid is null then raise exception 'Sign in first'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Give the organisation a name'; end if;
  insert into public.profiles (id, full_name)
  select u.id, split_part(u.email, '@', 1) from auth.users u where u.id = v_uid
  on conflict (id) do nothing;
  insert into public.organisations (name, timezone) values (trim(p_name), p_timezone) returning id into v_org;
  insert into public.org_members (org_id, user_id, role) values (v_org, v_uid, 'owner');
  return v_org;
end $$;

-- ─── ADD A PERSON BY EMAIL ───────────────────────────────────────────────────
-- Admins add someone who already has an account. Returns their user id.
create or replace function public.add_person_by_email(p_org uuid, p_email text, p_role public.org_role default 'member')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  if not public.is_org_admin(p_org) then raise exception 'Only organisation admins can add people'; end if;
  if p_role = 'owner' then raise exception 'Owners cannot be added this way'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then
    raise exception 'No account uses %. Ask them to sign up first, then add them again.', p_email;
  end if;
  insert into public.profiles (id, full_name) values (v_user, split_part(p_email, '@', 1))
  on conflict (id) do nothing;
  insert into public.org_members (org_id, user_id, role) values (p_org, v_user, p_role)
  on conflict (org_id, user_id) do update set active = true, role = excluded.role;
  return v_user;
end $$;

revoke execute on function public.create_organisation(text, text) from anon;
revoke execute on function public.add_person_by_email(uuid, text, public.org_role) from anon;
