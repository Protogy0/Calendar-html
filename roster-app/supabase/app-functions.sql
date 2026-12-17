-- Roster Manager: functions the app needs on top of schema.sql
-- Run after schema.sql, in the Supabase SQL editor.

-- ─── LINK OR CREATE A PROFILE WHEN AN EMAIL IS CONFIRMED ─────────────────────
-- If a manager already added this person by email (no login yet), the account is
-- linked to that profile so they see their existing shifts. Otherwise a new profile
-- is made from the "full_name" sign-up field. Waiting for the confirmed email stops
-- someone claiming a staff member's profile with an address they do not own.
create or replace function public.handle_confirmed_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_profile uuid;
begin
  if new.email_confirmed_at is null then return new; end if;
  if exists (select 1 from public.profiles where auth_user_id = new.id) then return new; end if;

  select id into v_profile from public.profiles
   where auth_user_id is null and lower(email) = lower(new.email)
   order by created_at limit 1;

  if v_profile is not null then
    update public.profiles set auth_user_id = new.id where id = v_profile;
  else
    insert into public.profiles (auth_user_id, full_name, email)
    values (new.id, coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)), new.email);
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed
  after insert or update of email_confirmed_at on auth.users
  for each row execute function public.handle_confirmed_user();

-- ─── CREATE AN ORGANISATION ──────────────────────────────────────────────────
-- RLS stops a user inserting into an org they are not in yet, so sign-up
-- creates the org and its owner row together here.
create or replace function public.create_organisation(p_name text, p_timezone text default 'Australia/Sydney')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_profile uuid := public.my_profile_id();
  v_org uuid;
begin
  if (select auth.uid()) is null then raise exception 'Sign in first'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Give the organisation a name'; end if;
  if v_profile is null then
    insert into public.profiles (auth_user_id, full_name, email)
    select u.id, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), split_part(u.email, '@', 1)), u.email
      from auth.users u where u.id = (select auth.uid())
    returning id into v_profile;
  end if;
  insert into public.organisations (name, timezone) values (trim(p_name), p_timezone) returning id into v_org;
  insert into public.org_members (org_id, user_id, role) values (v_org, v_profile, 'owner');
  return v_org;
end $$;

-- ─── ADD A PERSON ────────────────────────────────────────────────────────────
-- Admins can add anyone; a house manager can add staff to a house they manage.
-- No login is needed. If the email belongs to someone who already has a profile
-- (for example from another organisation), that profile is reused.
-- Returns the person's profile id.
create or replace function public.add_person(
  p_org        uuid,
  p_full_name  text,
  p_email      text default null,
  p_phone      text default null,
  p_house      uuid default null,
  p_role_ids   uuid[] default '{}',
  p_org_role   public.org_role default 'member'
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_admin   boolean := public.is_org_admin(p_org);
  v_profile uuid;
  v_email   text := nullif(lower(trim(coalesce(p_email, ''))), '');
begin
  if p_house is not null and not exists (select 1 from public.houses where id = p_house and org_id = p_org) then
    raise exception 'That house is not in this organisation';
  end if;
  if not (v_admin or (p_house is not null and public.can_manage_house(p_house))) then
    raise exception 'Only organisation admins, or managers adding staff to their own house, can add people';
  end if;
  if p_org_role = 'owner' or (p_org_role = 'admin' and not v_admin) then
    raise exception 'Not allowed to give that access';
  end if;
  if coalesce(trim(p_full_name), '') = '' and v_email is null then
    raise exception 'Give a name';
  end if;
  if exists (select 1 from unnest(p_role_ids) r
             where not exists (select 1 from public.roles where id = r and org_id = p_org)) then
    raise exception 'Unknown role';
  end if;

  if v_email is not null then
    select id into v_profile from public.profiles where lower(email) = v_email order by auth_user_id nulls last limit 1;
    if v_profile is null then
      -- signed up and confirmed but no profile yet
      insert into public.profiles (auth_user_id, full_name, email)
      select u.id, coalesce(nullif(trim(p_full_name), ''), split_part(u.email, '@', 1)), u.email
        from auth.users u where lower(u.email) = v_email and u.email_confirmed_at is not null
      on conflict (auth_user_id) do nothing
      returning id into v_profile;
    end if;
    if exists (select 1 from public.org_members where org_id = p_org and user_id = v_profile and active) then
      raise exception '% is already in this organisation', p_email;
    end if;
  end if;

  if v_profile is null then
    insert into public.profiles (full_name, email, phone)
    values (trim(p_full_name), v_email, nullif(trim(coalesce(p_phone, '')), ''))
    returning id into v_profile;
  end if;

  insert into public.org_members (org_id, user_id, role) values (p_org, v_profile, p_org_role)
  on conflict (org_id, user_id) do update set active = true, role = excluded.role;
  if p_house is not null then
    insert into public.house_members (house_id, user_id, org_id, access) values (p_house, v_profile, p_org, 'staff')
    on conflict (house_id, user_id) do nothing;
  end if;
  insert into public.staff_roles (user_id, role_id, org_id)
  select v_profile, r, p_org from unnest(p_role_ids) r
  on conflict do nothing;
  return v_profile;
end $$;

revoke execute on function public.create_organisation(text, text) from anon;
revoke execute on function public.add_person(uuid, text, text, text, uuid, uuid[], public.org_role) from anon;
