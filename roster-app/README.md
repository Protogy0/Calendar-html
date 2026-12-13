# Roster Manager

A roster app for organisations with several houses. Each house has wings; each wing needs
a set number of people in each role on each shift. The weekly roster shows every slot, and any slot no
one is filling shows up as a red **Empty** box, so gaps are visible at a glance.

Same stack as `aged-care-cms`: React 19 + Vite, React Router, Tailwind, Supabase.

## Try it without a database

```bash
cd roster-app
npm install
npm run dev
```

With no Supabase settings the app runs in **demo mode**: a sample organisation (2 houses,
4 wings, 3 roles, ~40 people, this week mostly rostered, next week's slots generated but
empty) kept in your browser's storage. "Reset sample data" in the sidebar starts over.

## Connect Supabase

1. Create a Supabase project.
2. In the SQL editor, run `supabase/schema.sql`, then `supabase/app-functions.sql`.
   Keep "Confirm email" on under Authentication → Providers → Email.
3. Copy `.env.example` to `.env` and fill in the project URL and anon key.
4. `npm run dev`, create an account, then name your organisation. You become its owner.

## How it fits together

The data model is the approved stored-slot design: every seat on every shift is a row in
`shift_slots`, and a slot with no live `shift_assignments` row is empty. The grid reads the
`roster_board` view.

| Screen | What it does |
| --- | --- |
| **Houses & wings** | Sites in the organisation and the wings inside each one. Admins add houses; house managers edit wings. |
| **Shifts & roles** | Organisation-wide shift times (one click adds 7-3, 3-10 and 10-7) and job roles. Admins only. |
| **Coverage** | `staffing_requirements`: per house, how many of each role each wing (or the whole house) needs on each shift, and on which days. |
| **Staff** | People in the organisation, with or without a login, the roles each can work (`staff_roles`) and the houses they work in or manage (`house_members`). |
| **Roster** | Weekly grid: house → wing → role + shift down the side, Monday–Sunday across. Red dashed **Empty** boxes are slots with nobody in them. **Generate week** calls `generate_slots` to create the week's slots from coverage (safe to press again). Click an empty slot to fill it: the picker lists people with the right role first, then people in that house, then fewest hours, and blocks anyone on an overlapping shift. **Copy last week** puts last week's people into the matching empty slots. Removing someone cancels the assignment rather than deleting it. |

## Access

Row level security in `schema.sql`:

- **Owner / admin**: every house in the organisation, plus roles, shift times and people.
- **House manager** (`house_members.access = 'manager'`): edits wings, coverage, slots and assignments in their houses, and adds staff to them.
- **Staff**: reads the roster of the houses they work in.

People do not need a login to be rostered. **Staff → Add person** (admins, or a house
manager for their own house) adds someone by name, with an optional email. If they later
sign up and confirm that email, their account is linked to the same person
(`profiles.auth_user_id`), so they see the shifts already given to them. Linking waits for
the confirmed email, so keep email confirmation on in Supabase Auth.

## Scripts

`npm run dev`, `npm run build`, `npm run lint`, `npm test` (roster logic unit tests).
