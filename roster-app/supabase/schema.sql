-- Roster Manager — Supabase schema
-- Run once in: Supabase Dashboard → SQL Editor → New query → paste → Run.
--
-- Model
--   organisations  a company (tenant). Every other row belongs to one.
--   members        which auth users belong to which organisation, and as what
--                  (admin = whole company, manager = optionally one house, staff = read only).
--   houses         sites of the company.
--   wings          areas inside a house.
--   roles          staff roles, e.g. RN, EN, Carer.
--   shift_templates  a reusable shift for one role, e.g. "AM 07:00–15:00 · Carer".
--   requirements   allocates a shift template to a wing: how many people, on which weekdays.
--   staff          people who can be rostered.
--   assignments    one staff member filling one slot of a requirement on one date.
--
-- Empty slots are never stored: a slot is empty when a requirement asks for N people
-- and fewer than N assignments exist for that wing, template and date.

create extension if not exists pgcrypto;

-- ─── TABLES ───────────────────────────────────────────────────────────────────

create table public.organisations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  created_at  timestamptz not null default now()
);

create table public.members (
  org_id      uuid not null references public.organisations(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        text not null default 'manager' check (role in ('admin', 'manager', 'staff')),
  house_id    uuid,  -- managers limited to one house; null = all houses
  created_at  timestamptz not null default now(),
  primary key (org_id, user_id)
);

create table public.houses (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  name        text not null,
  address     text,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);

alter table public.members
  add constraint members_house_fk foreign key (house_id) references public.houses(id) on delete set null;

create table public.wings (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  house_id    uuid not null references public.houses(id) on delete cascade,
  name        text not null,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);

create table public.roles (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  name        text not null,
  color       text not null default '#6366f1',
  created_at  timestamptz not null default now()
);

create table public.shift_templates (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  role_id     uuid not null references public.roles(id) on delete cascade,
  name        text not null,            -- e.g. "AM", "PM", "Night"
  start_time  time not null,            -- 07:00
  end_time    time not null,            -- 15:00 (may be earlier than start for overnight)
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);

create table public.requirements (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organisations(id) on delete cascade,
  wing_id            uuid not null references public.wings(id) on delete cascade,
  shift_template_id  uuid not null references public.shift_templates(id) on delete cascade,
  required_count     int not null default 1 check (required_count between 1 and 50),
  days_of_week       int[] not null default '{0,1,2,3,4,5,6}',  -- 0 = Monday … 6 = Sunday
  created_at         timestamptz not null default now(),
  unique (wing_id, shift_template_id)
);

create table public.staff (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organisations(id) on delete cascade,
  first_name     text not null,
  last_name      text not null,
  role_id        uuid references public.roles(id) on delete set null,
  home_house_id  uuid references public.houses(id) on delete set null,
  email          text,
  phone          text,
  active         boolean not null default true,
  created_at     timestamptz not null default now()
);

create table public.assignments (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organisations(id) on delete cascade,
  wing_id            uuid not null references public.wings(id) on delete cascade,
  shift_template_id  uuid not null references public.shift_templates(id) on delete cascade,
  date               date not null,
  staff_id           uuid not null references public.staff(id) on delete cascade,
  created_at         timestamptz not null default now(),
  -- a person can hold a given shift once per day, anywhere in the company
  unique (shift_template_id, date, staff_id)
);

create index on public.houses (org_id);
create index on public.wings (house_id);
create index on public.shift_templates (org_id);
create index on public.requirements (wing_id);
create index on public.staff (org_id);
create index on public.assignments (org_id, date);
create index on public.assignments (staff_id, date);

-- ─── ACCESS HELPERS ───────────────────────────────────────────────────────────

create or replace function public.is_member(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where org_id = p_org and user_id = auth.uid());
$$;

-- admin of the org, or a manager whose house matches (or who has no house limit)
create or replace function public.can_manage(p_org uuid, p_house uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from members m
    where m.org_id = p_org and m.user_id = auth.uid()
      and (m.role = 'admin'
           or (m.role = 'manager' and (m.house_id is null or p_house is null or m.house_id = p_house)))
  );
$$;

create or replace function public.is_admin(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where org_id = p_org and user_id = auth.uid() and role = 'admin');
$$;

create or replace function public.house_of_wing(p_wing uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select house_id from wings where id = p_wing;
$$;

-- Called from the app after sign-up: creates a company and makes the caller its admin.
create or replace function public.create_organisation(p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into organisations (name) values (p_name) returning id into v_org;
  insert into members (org_id, user_id, role) values (v_org, auth.uid(), 'admin');
  return v_org;
end $$;

-- ─── ROW LEVEL SECURITY ───────────────────────────────────────────────────────

alter table public.organisations   enable row level security;
alter table public.members         enable row level security;
alter table public.houses          enable row level security;
alter table public.wings           enable row level security;
alter table public.roles           enable row level security;
alter table public.shift_templates enable row level security;
alter table public.requirements    enable row level security;
alter table public.staff           enable row level security;
alter table public.assignments     enable row level security;

create policy "members read org"   on public.organisations for select using (public.is_member(id));
create policy "admins update org"  on public.organisations for update using (public.is_admin(id));

create policy "read own org members" on public.members for select using (public.is_member(org_id));
create policy "admins manage members" on public.members for all
  using (public.is_admin(org_id)) with check (public.is_admin(org_id));

-- Company-wide setup tables: any member reads, admins and managers write.
create policy "read"  on public.roles for select using (public.is_member(org_id));
create policy "write" on public.roles for all using (public.can_manage(org_id)) with check (public.can_manage(org_id));
create policy "read"  on public.shift_templates for select using (public.is_member(org_id));
create policy "write" on public.shift_templates for all using (public.can_manage(org_id)) with check (public.can_manage(org_id));
create policy "read"  on public.staff for select using (public.is_member(org_id));
create policy "write" on public.staff for all using (public.can_manage(org_id)) with check (public.can_manage(org_id));
create policy "read"  on public.houses for select using (public.is_member(org_id));
create policy "write" on public.houses for all using (public.can_manage(org_id, id)) with check (public.can_manage(org_id));

-- House-scoped tables: managers limited to a house can only change that house.
create policy "read"  on public.wings for select using (public.is_member(org_id));
create policy "write" on public.wings for all
  using (public.can_manage(org_id, house_id)) with check (public.can_manage(org_id, house_id));
create policy "read"  on public.requirements for select using (public.is_member(org_id));
create policy "write" on public.requirements for all
  using (public.can_manage(org_id, public.house_of_wing(wing_id)))
  with check (public.can_manage(org_id, public.house_of_wing(wing_id)));
create policy "read"  on public.assignments for select using (public.is_member(org_id));
create policy "write" on public.assignments for all
  using (public.can_manage(org_id, public.house_of_wing(wing_id)))
  with check (public.can_manage(org_id, public.house_of_wing(wing_id)));

grant execute on function public.create_organisation(text) to authenticated;
