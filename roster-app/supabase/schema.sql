-- Roster Manager — Supabase Schema
-- Stored-slot model from the data model proposal, with one change agreed on 2026-12-13:
-- profiles no longer require a login (auth_user_id is optional).
-- Run once in: Supabase Dashboard → SQL Editor → New Query

create extension if not exists btree_gist;

-- ─── TYPES ────────────────────────────────────────────────────────────────────
create type public.org_role        as enum ('owner', 'admin', 'member');
create type public.house_access    as enum ('manager', 'staff');
create type public.assignment_status as enum ('assigned', 'confirmed', 'completed', 'no_show', 'cancelled');

-- ─── ORGANISATIONS ────────────────────────────────────────────────────────────
create table public.organisations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  timezone    text not null default 'Australia/Sydney',
  created_at  timestamptz default now()
);

-- ─── PROFILES (one per person, with or without a login) ───────────────────────
-- A person can be rostered without an account. When they later sign up and
-- confirm the same email, app-functions.sql links the account to this row.
create table public.profiles (
  id            uuid primary key default gen_random_uuid(),
  auth_user_id  uuid unique references auth.users(id) on delete set null,  -- null = no login
  full_name     text not null,
  email         text,
  phone         text,
  created_at    timestamptz default now()
);
create index on public.profiles (lower(email));

-- The profile of whoever is signed in (null if they have none yet)
create or replace function public.my_profile_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.profiles where auth_user_id = (select auth.uid());
$$;

-- ─── ORG MEMBERS (who belongs to which organisation) ─────────────────────────
create table public.org_members (
  org_id      uuid not null references public.organisations(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  role        public.org_role not null default 'member',
  active      boolean not null default true,
  created_at  timestamptz default now(),
  primary key (org_id, user_id)
);
create index on public.org_members (user_id);

-- ─── HOUSES ───────────────────────────────────────────────────────────────────
create table public.houses (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  name        text not null,
  address     text,
  timezone    text,                         -- null = use the organisation's
  active      boolean not null default true,
  created_at  timestamptz default now(),
  unique (org_id, name)
);
create index on public.houses (org_id);

-- ─── WINGS ────────────────────────────────────────────────────────────────────
create table public.wings (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  house_id    uuid not null references public.houses(id) on delete cascade,
  name        text not null,
  sort_order  int not null default 0,
  active      boolean not null default true,
  created_at  timestamptz default now(),
  unique (house_id, name)
);
create index on public.wings (house_id);

-- ─── HOUSE MEMBERS (managers and staff per house) ────────────────────────────
create table public.house_members (
  house_id    uuid not null references public.houses(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  org_id      uuid not null references public.organisations(id) on delete cascade,
  access      public.house_access not null default 'staff',
  created_at  timestamptz default now(),
  primary key (house_id, user_id)
);
create index on public.house_members (user_id);

-- ─── ROLES (job roles: RN, EN, AIN, Cook …) ───────────────────────────────────
create table public.roles (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  name        text not null,
  colour      text,
  created_at  timestamptz default now(),
  unique (org_id, name)
);

-- ─── STAFF ROLES (which roles a person can work) ─────────────────────────────
create table public.staff_roles (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  role_id     uuid not null references public.roles(id) on delete cascade,
  org_id      uuid not null references public.organisations(id) on delete cascade,
  primary key (user_id, role_id)
);

-- ─── SHIFT TEMPLATES (7-3, 3-10, 10-7 …) ─────────────────────────────────────
create table public.shift_templates (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organisations(id) on delete cascade,
  name           text not null,             -- 'AM 7-3'
  start_time     time not null,             -- 07:00
  end_time       time not null,             -- 15:00 (earlier than start = ends next day)
  break_minutes  int  not null default 0,
  colour         text,
  active         boolean not null default true,
  created_at     timestamptz default now(),
  unique (org_id, name)
);

-- ─── STAFFING REQUIREMENTS (the weekly pattern) ──────────────────────────────
-- "Wing A needs 2 AINs on the 7-3, Monday to Friday"
create table public.staffing_requirements (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organisations(id) on delete cascade,
  house_id           uuid not null references public.houses(id) on delete cascade,
  wing_id            uuid references public.wings(id) on delete cascade,  -- null = whole house
  role_id            uuid not null references public.roles(id),
  shift_template_id  uuid not null references public.shift_templates(id),
  days_of_week       smallint[] not null default '{1,2,3,4,5,6,7}',       -- ISO: 1 = Mon
  headcount          smallint not null default 1 check (headcount > 0),
  effective_from     date not null default current_date,
  effective_to       date,
  created_at         timestamptz default now()
);
create index on public.staffing_requirements (house_id);

-- ─── SHIFT SLOTS (one row = one seat to fill on one date) ────────────────────
create table public.shift_slots (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organisations(id) on delete cascade,
  house_id           uuid not null references public.houses(id) on delete cascade,
  wing_id            uuid references public.wings(id) on delete cascade,
  role_id            uuid not null references public.roles(id),
  shift_template_id  uuid references public.shift_templates(id),           -- null = one-off shift
  requirement_id     uuid references public.staffing_requirements(id) on delete set null,
  shift_date         date not null,
  starts_at          timestamptz not null,
  ends_at            timestamptz not null check (ends_at > starts_at),
  seat_no            smallint not null default 1,                          -- 1..headcount
  cancelled          boolean not null default false,
  notes              text,
  created_at         timestamptz default now(),
  unique nulls not distinct (house_id, wing_id, role_id, shift_template_id, shift_date, seat_no)
);
create index on public.shift_slots (house_id, shift_date);

-- ─── SHIFT ASSIGNMENTS (who fills a slot) ────────────────────────────────────
create table public.shift_assignments (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organisations(id) on delete cascade,
  house_id     uuid not null references public.houses(id) on delete cascade,
  slot_id      uuid not null references public.shift_slots(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  status       public.assignment_status not null default 'assigned',
  period       tstzrange not null,          -- copied from the slot by trigger
  assigned_by  uuid references public.profiles(id),
  created_at   timestamptz default now(),
  -- one live person per slot
  constraint one_person_per_slot exclude using gist (slot_id with =) where (status <> 'cancelled'),
  -- nobody is booked on two overlapping shifts, in any house
  constraint no_double_booking  exclude using gist (user_id with =, period with &&) where (status <> 'cancelled')
);
create index on public.shift_assignments (user_id);

create or replace function public.fill_assignment_from_slot()
returns trigger language plpgsql as $$
begin
  select s.org_id, s.house_id, tstzrange(s.starts_at, s.ends_at)
    into new.org_id, new.house_id, new.period
    from public.shift_slots s where s.id = new.slot_id;
  return new;
end $$;

create trigger shift_assignments_fill
  before insert or update of slot_id on public.shift_assignments
  for each row execute function public.fill_assignment_from_slot();
-- ─── ACCESS HELPERS ───────────────────────────────────────────────────────────
-- security definer so policies can read membership without recursing into RLS
create or replace function public.is_org_admin(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.org_members m
                 where m.org_id = p_org and m.user_id = (select public.my_profile_id())
                   and m.active and m.role in ('owner', 'admin'));
$$;

create or replace function public.is_org_member(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.org_members m
                 where m.org_id = p_org and m.user_id = (select public.my_profile_id()) and m.active);
$$;

create or replace function public.can_view_house(p_house uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.house_members hm
                 join public.org_members m on m.org_id = hm.org_id and m.user_id = hm.user_id and m.active
                 where hm.house_id = p_house and hm.user_id = (select public.my_profile_id()))
      or exists (select 1 from public.houses h where h.id = p_house and public.is_org_admin(h.org_id));
$$;

create or replace function public.can_manage_house(p_house uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.house_members hm
                 join public.org_members m on m.org_id = hm.org_id and m.user_id = hm.user_id and m.active
                 where hm.house_id = p_house and hm.user_id = (select public.my_profile_id())
                   and hm.access = 'manager')
      or exists (select 1 from public.houses h where h.id = p_house and public.is_org_admin(h.org_id));
$$;

-- ─── ROW LEVEL SECURITY ───────────────────────────────────────────────────────
alter table public.organisations         enable row level security;
alter table public.profiles              enable row level security;
alter table public.org_members           enable row level security;
alter table public.houses                enable row level security;
alter table public.wings                 enable row level security;
alter table public.house_members         enable row level security;
alter table public.roles                 enable row level security;
alter table public.staff_roles           enable row level security;
alter table public.shift_templates       enable row level security;
alter table public.staffing_requirements enable row level security;
alter table public.shift_slots           enable row level security;
alter table public.shift_assignments     enable row level security;

-- organisations: members read, admins edit (creation goes through an RPC, see notes)
create policy "members read org" on public.organisations for select to authenticated
  using (public.is_org_member(id));
create policy "admins edit org" on public.organisations for update to authenticated
  using (public.is_org_admin(id)) with check (public.is_org_admin(id));

-- profiles: you, plus anyone in an organisation you belong to
create policy "read colleagues" on public.profiles for select to authenticated
  using (auth_user_id = (select auth.uid())
         or exists (select 1 from public.org_members m
                    where m.user_id = profiles.id and public.is_org_member(m.org_id)));
create policy "edit own profile" on public.profiles for update to authenticated
  using (auth_user_id = (select auth.uid())) with check (auth_user_id = (select auth.uid()));
-- admins keep the details of people without a login up to date
create policy "admins edit people without logins" on public.profiles for update to authenticated
  using (auth_user_id is null and exists (select 1 from public.org_members m
                                          where m.user_id = profiles.id and public.is_org_admin(m.org_id)))
  with check (auth_user_id is null);
-- new profiles are made by handle_new_user, create_organisation and add_person (app-functions.sql)

-- org_members: members read the list, admins change it
create policy "members read members" on public.org_members for select to authenticated
  using (public.is_org_member(org_id));
create policy "admins manage members" on public.org_members for all to authenticated
  using (public.is_org_admin(org_id)) with check (public.is_org_admin(org_id));

-- houses: people in the house (or admins) read, admins create and edit
create policy "read my houses" on public.houses for select to authenticated
  using (public.can_view_house(id));
create policy "admins manage houses" on public.houses for all to authenticated
  using (public.is_org_admin(org_id)) with check (public.is_org_admin(org_id));

-- wings: read with the house, house managers edit
create policy "read wings" on public.wings for select to authenticated
  using (public.can_view_house(house_id));
create policy "managers manage wings" on public.wings for all to authenticated
  using (public.can_manage_house(house_id)) with check (public.can_manage_house(house_id));

-- house_members: read with the house; managers add staff, only admins add managers
create policy "read house members" on public.house_members for select to authenticated
  using (public.can_view_house(house_id));
create policy "managers manage staff" on public.house_members for all to authenticated
  using (public.can_manage_house(house_id) and (access = 'staff' or public.is_org_admin(org_id)))
  with check (public.can_manage_house(house_id) and (access = 'staff' or public.is_org_admin(org_id)));

-- roles, shift templates: whole org reads, admins edit
create policy "members read roles" on public.roles for select to authenticated
  using (public.is_org_member(org_id));
create policy "admins manage roles" on public.roles for all to authenticated
  using (public.is_org_admin(org_id)) with check (public.is_org_admin(org_id));
create policy "members read templates" on public.shift_templates for select to authenticated
  using (public.is_org_member(org_id));
create policy "admins manage templates" on public.shift_templates for all to authenticated
  using (public.is_org_admin(org_id)) with check (public.is_org_admin(org_id));

-- staff_roles: org reads, admins edit
create policy "members read staff roles" on public.staff_roles for select to authenticated
  using (public.is_org_member(org_id));
create policy "admins manage staff roles" on public.staff_roles for all to authenticated
  using (public.is_org_admin(org_id)) with check (public.is_org_admin(org_id));

-- requirements, slots, assignments: read with the house, house managers edit
create policy "read requirements" on public.staffing_requirements for select to authenticated
  using (public.can_view_house(house_id));
create policy "managers manage requirements" on public.staffing_requirements for all to authenticated
  using (public.can_manage_house(house_id)) with check (public.can_manage_house(house_id));

create policy "read slots" on public.shift_slots for select to authenticated
  using (public.can_view_house(house_id));
create policy "managers manage slots" on public.shift_slots for all to authenticated
  using (public.can_manage_house(house_id)) with check (public.can_manage_house(house_id));

create policy "read assignments" on public.shift_assignments for select to authenticated
  using (public.can_view_house(house_id) or user_id = (select public.my_profile_id()));
create policy "managers manage assignments" on public.shift_assignments for all to authenticated
  using (public.can_manage_house(house_id)) with check (public.can_manage_house(house_id));
-- ─── ROSTER BOARD (what the grid reads) ──────────────────────────────────────
create or replace view public.roster_board with (security_invoker = true) as
select s.id as slot_id, s.org_id, s.house_id, s.wing_id, w.name as wing_name,
       s.role_id, r.name as role_name, s.shift_template_id, t.name as shift_name,
       s.shift_date, s.starts_at, s.ends_at, s.seat_no,
       a.id as assignment_id, a.user_id, p.full_name, a.status,
       (a.id is null) as is_empty
from public.shift_slots s
join public.roles r on r.id = s.role_id
left join public.wings w on w.id = s.wing_id
left join public.shift_templates t on t.id = s.shift_template_id
left join public.shift_assignments a on a.slot_id = s.id and a.status <> 'cancelled'
left join public.profiles p on p.id = a.user_id
where not s.cancelled;

-- ─── GENERATE SLOTS FROM REQUIREMENTS ────────────────────────────────────────
-- select public.generate_slots('<house id>', '2027-01-04', '2027-01-17');
-- Safe to re-run: existing slots are kept.
create or replace function public.generate_slots(p_house uuid, p_from date, p_to date)
returns int language plpgsql security invoker as $$
declare n int;
begin
  if not public.can_manage_house(p_house) then
    raise exception 'not allowed';
  end if;
  insert into public.shift_slots (org_id, house_id, wing_id, role_id, shift_template_id,
                                  requirement_id, shift_date, starts_at, ends_at, seat_no)
  select q.org_id, q.house_id, q.wing_id, q.role_id, q.shift_template_id, q.id, d::date,
         (d::date + t.start_time) at time zone tz.zone,
         (d::date + t.end_time + case when t.end_time <= t.start_time then interval '1 day' else interval '0' end)
           at time zone tz.zone,
         seat
  from public.staffing_requirements q
  join public.shift_templates t on t.id = q.shift_template_id
  join public.houses h on h.id = q.house_id
  join public.organisations o on o.id = h.org_id
  cross join lateral (select coalesce(h.timezone, o.timezone) as zone) tz
  cross join generate_series(p_from, p_to, interval '1 day') d
  cross join generate_series(1, q.headcount) seat
  where q.house_id = p_house
    and extract(isodow from d)::smallint = any (q.days_of_week)
    and d::date >= q.effective_from
    and (q.effective_to is null or d::date <= q.effective_to)
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
