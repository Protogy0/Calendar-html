# Roster Manager

A roster app for organisations with several houses. Each house has wings; each wing needs
a set number of people on each shift. The weekly roster shows every slot, and any slot no
one is filling shows up as a red **Empty** box, so gaps are visible at a glance.

Same stack as `aged-care-cms`: React 19 + Vite, React Router, Tailwind, Supabase.

## Try it without a database

```bash
cd roster-app
npm install
npm run dev
```

With no Supabase settings the app runs in **demo mode**: a sample company (2 houses,
4 wings, 3 roles, ~40 staff, this week partly rostered) kept in your browser's storage.
"Reset sample data" in the sidebar starts over.

## Connect Supabase

1. Create a Supabase project.
2. In the SQL editor, run `supabase/schema.sql`.
3. Copy `.env.example` to `.env` and fill in the project URL and anon key.
4. `npm run dev`, create an account, then name your company. You become its admin.

## How it fits together

| Screen | What it does |
| --- | --- |
| **Houses & wings** | Sites in the company and the areas inside each one. |
| **Shift templates** | Roles (RN, Carer…) and the shifts each works, e.g. AM 7–15, PM 15–22, Night 22–7. One click adds 7–3, 3–10 and 10–7 to a role. |
| **Coverage** | For each wing, how many people each shift needs and on which days. These numbers are the roster's slots. |
| **Staff** | People, with a role and home house. |
| **Roster** | Weekly grid: houses → wings → shifts down the side, Monday–Sunday across. Click an empty slot to fill it; the picker shows matching-role staff first, home house first, fewest hours first, and blocks anyone already on an overlapping shift (overnight shifts included). Filter by house, show gaps only, or copy last week into this week's empty slots. |

Empty slots are never stored: a slot is empty when coverage asks for N people and fewer
than N are assigned.

## Access

Row level security in `schema.sql` keeps each company's data to its members:

- **admin**: everything in the company, including adding members.
- **manager**: edits setup and the roster; if `members.house_id` is set, roster and
  coverage changes are limited to that house.
- **staff**: read only.

Members are added in Supabase for now (`insert into members (org_id, user_id, role, house_id) …`).

## Scripts

`npm run dev`, `npm run build`, `npm run lint`, `npm test` (roster logic unit tests).
