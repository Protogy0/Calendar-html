// One small data API with two backends: Supabase, or browser storage in demo mode.
// Rows use the database's snake_case column names (see supabase/schema.sql).
//
//   list(table, { eq, in, gte, lte })   rows of a table or the roster_board view
//   insert(table, row | rows)            returns inserted rows
//   update(table, match, changes)        match = id string or { col: value }
//   remove(table, match)
//   rpc(name, args)                      generate_slots, add_person
import { supabase, isDemo } from './supabase';
import { seedDemo, DEMO_ORG } from './demoData';
import { planSlots } from './roster';

const STORE_KEY = 'roster-demo-v3';
const NO_ORG_COLUMN = new Set(['profiles']);

// ─── Demo backend ────────────────────────────────────────────────────────────

// Falls back to memory when browser storage is blocked (some embedded previews).
let memoryState = null;

function loadDemo() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* storage unavailable */ }
  if (memoryState) return structuredClone(memoryState);
  const seeded = seedDemo();
  saveDemo(seeded);
  return seeded;
}

function saveDemo(state) {
  memoryState = structuredClone(state);
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch { /* storage unavailable */ }
}

export function resetDemo() {
  memoryState = null;
  try {
    localStorage.removeItem(STORE_KEY);
  } catch { /* storage unavailable */ }
}

const toMatch = m => (typeof m === 'string' ? { id: m } : m);
const isMatch = (row, m) => Object.entries(m).every(([k, v]) => row[k] === v);

function filterRows(rows, { eq = {}, in: inF = {}, gte = {}, lte = {} } = {}) {
  return rows.filter(r =>
    Object.entries(eq).every(([k, v]) => r[k] === v) &&
    Object.entries(inF).every(([k, v]) => v.includes(r[k])) &&
    Object.entries(gte).every(([k, v]) => r[k] >= v) &&
    Object.entries(lte).every(([k, v]) => r[k] <= v));
}

// Foreign keys as in schema.sql: cascade, set null, or restrict (refuse while in use).
const CASCADES = {
  houses: [['wings', 'house_id'], ['house_members', 'house_id'], ['staffing_requirements', 'house_id'], ['shift_slots', 'house_id'], ['shift_assignments', 'house_id']],
  wings: [['staffing_requirements', 'wing_id'], ['shift_slots', 'wing_id']],
  roles: [['staff_roles', 'role_id'], ['staffing_requirements', 'role_id', 'restrict'], ['shift_slots', 'role_id', 'restrict']],
  shift_templates: [['staffing_requirements', 'shift_template_id', 'restrict'], ['shift_slots', 'shift_template_id', 'restrict']],
  staffing_requirements: [['shift_slots', 'requirement_id', 'null']],
  shift_slots: [['shift_assignments', 'slot_id']],
  profiles: [['org_members', 'user_id'], ['house_members', 'user_id'], ['staff_roles', 'user_id'], ['shift_assignments', 'user_id']],
};

function demoDelete(state, table, rows) {
  const ids = new Set(rows.map(r => r.id).filter(Boolean));
  for (const [child, col, mode] of CASCADES[table] ?? []) {
    const hit = state[child].filter(r => ids.has(r[col]));
    if (!hit.length) continue;
    if (mode === 'restrict') throw new Error(IN_USE);
    if (mode === 'null') state[child] = state[child].map(r => (ids.has(r[col]) ? { ...r, [col]: null } : r));
    else demoDelete(state, child, hit);
  }
  const doomed = new Set(rows);
  state[table] = state[table].filter(r => !doomed.has(r));
}

const IN_USE = 'This is still used by coverage or by slots on the roster. Remove those first.';
const CLASH = 'That person is already booked on an overlapping shift, or someone already fills this seat.';

function checkDemoRules(state, table, row) {
  if (table === 'shift_assignments' && row.status !== 'cancelled') {
    const live = state.shift_assignments.filter(a => a.id !== row.id && a.status !== 'cancelled');
    if (live.some(a => a.slot_id === row.slot_id)) throw new Error(CLASH);
    const slots = new Map(state.shift_slots.map(s => [s.id, s]));
    const mine = slots.get(row.slot_id);
    for (const a of live) {
      if (a.user_id !== row.user_id) continue;
      const other = slots.get(a.slot_id);
      if (other && Date.parse(other.starts_at) < Date.parse(mine.ends_at) && Date.parse(mine.starts_at) < Date.parse(other.ends_at)) {
        throw new Error(CLASH);
      }
    }
  }
  const uniques = {
    houses: ['org_id', 'name'], wings: ['house_id', 'name'], roles: ['org_id', 'name'], shift_templates: ['org_id', 'name'],
    org_members: ['org_id', 'user_id'], house_members: ['house_id', 'user_id'], staff_roles: ['user_id', 'role_id'],
  }[table];
  if (uniques && state[table].some(r => r !== row && r.id !== row.id && uniques.every(k => r[k] === row[k]))) {
    throw new Error('That already exists.');
  }
}

function rosterBoard(state) {
  const by = t => new Map(state[t].map(r => [r.id, r]));
  const wings = by('wings'); const roles = by('roles'); const tpls = by('shift_templates'); const people = by('profiles');
  const live = new Map(state.shift_assignments.filter(a => a.status !== 'cancelled').map(a => [a.slot_id, a]));
  return state.shift_slots.filter(s => !s.cancelled).map(s => {
    const a = live.get(s.id);
    return {
      slot_id: s.id, org_id: s.org_id, house_id: s.house_id, wing_id: s.wing_id, wing_name: wings.get(s.wing_id)?.name ?? null,
      role_id: s.role_id, role_name: roles.get(s.role_id)?.name, shift_template_id: s.shift_template_id,
      shift_name: tpls.get(s.shift_template_id)?.name ?? null, shift_date: s.shift_date, starts_at: s.starts_at, ends_at: s.ends_at,
      seat_no: s.seat_no, assignment_id: a?.id ?? null, user_id: a?.user_id ?? null,
      full_name: a ? people.get(a.user_id)?.full_name ?? null : null, status: a?.status ?? null, is_empty: !a,
    };
  });
}

const demo = {
  async list(table, filters) {
    const state = loadDemo();
    return filterRows(table === 'roster_board' ? rosterBoard(state) : state[table], filters);
  },
  async insert(table, rows) {
    const state = loadDemo();
    const slots = new Map(state.shift_slots.map(s => [s.id, s]));
    const list = (Array.isArray(rows) ? rows : [rows]).map(r => {
      const row = { created_at: new Date().toISOString(), ...r };
      if (!['org_members', 'house_members', 'staff_roles'].includes(table)) row.id ??= crypto.randomUUID();
      if (!NO_ORG_COLUMN.has(table)) row.org_id ??= DEMO_ORG;
      if (table === 'shift_assignments') {
        const s = slots.get(row.slot_id);
        Object.assign(row, { org_id: s.org_id, house_id: s.house_id, status: row.status ?? 'assigned' });
      }
      return row;
    });
    for (const r of list) { checkDemoRules(state, table, r); state[table].push(r); }
    saveDemo(state);
    return list;
  },
  async update(table, match, changes) {
    const state = loadDemo();
    const m = toMatch(match);
    state[table] = state[table].map(r => {
      if (!isMatch(r, m)) return r;
      const next = { ...r, ...changes };
      checkDemoRules(state, table, next);
      return next;
    });
    saveDemo(state);
  },
  async remove(table, match) {
    const state = loadDemo();
    const m = toMatch(match);
    demoDelete(state, table, state[table].filter(r => isMatch(r, m)));
    saveDemo(state);
  },
  async rpc(name, args) {
    const state = loadDemo();
    if (name === 'generate_slots') {
      const slots = planSlots({
        requirements: state.staffing_requirements, templates: state.shift_templates,
        houseId: args.p_house, from: args.p_from, to: args.p_to, existing: state.shift_slots,
      }).map(s => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...s }));
      state.shift_slots.push(...slots);
      saveDemo(state);
      return slots.length;
    }
    if (name === 'add_person') {
      const email = args.p_email?.trim().toLowerCase() || null;
      if (email && state.profiles.some(p => p.email === email &&
        state.org_members.some(m => m.user_id === p.id && m.active))) {
        throw new Error(`${args.p_email} is already in this organisation`);
      }
      const pid = crypto.randomUUID();
      const now = new Date().toISOString();
      state.profiles.push({ id: pid, auth_user_id: null, full_name: args.p_full_name.trim(), email, phone: args.p_phone || null, created_at: now });
      state.org_members.push({ org_id: DEMO_ORG, user_id: pid, role: args.p_org_role ?? 'member', active: true, created_at: now });
      if (args.p_house) state.house_members.push({ org_id: DEMO_ORG, house_id: args.p_house, user_id: pid, access: 'staff', created_at: now });
      for (const role_id of args.p_role_ids ?? []) state.staff_roles.push({ org_id: DEMO_ORG, user_id: pid, role_id });
      saveDemo(state);
      return pid;
    }
    throw new Error(`${name} is not available in demo mode`);
  },
};

// ─── Supabase backend ────────────────────────────────────────────────────────

function friendly(error) {
  if (error?.code === '23P01') return new Error(CLASH);
  if (error?.code === '23505') return new Error('That already exists.');
  if (error?.code === '23503') return new Error(IN_USE);
  if (error?.code === '42501') return new Error('You do not have permission to change that.');
  return new Error(error?.message ?? 'Something went wrong');
}

function applyMatch(q, match) {
  for (const [k, v] of Object.entries(toMatch(match))) q = q.eq(k, v);
  return q;
}

function makeRemote(orgId) {
  return {
    async list(table, { eq = {}, in: inF = {}, gte = {}, lte = {} } = {}) {
      let q = supabase.from(table).select('*');
      if (!NO_ORG_COLUMN.has(table)) q = q.eq('org_id', orgId);
      for (const [k, v] of Object.entries(eq)) q = q.eq(k, v);
      for (const [k, v] of Object.entries(inF)) q = q.in(k, v);
      for (const [k, v] of Object.entries(gte)) q = q.gte(k, v);
      for (const [k, v] of Object.entries(lte)) q = q.lte(k, v);
      const { data, error } = await q.limit(20000);
      if (error) throw friendly(error);
      return data;
    },
    async insert(table, rows) {
      const list = (Array.isArray(rows) ? rows : [rows]).map(r => (NO_ORG_COLUMN.has(table) ? r : { org_id: orgId, ...r }));
      const { data, error } = await supabase.from(table).insert(list).select();
      if (error) throw friendly(error);
      return data;
    },
    async update(table, match, changes) {
      const { error } = await applyMatch(supabase.from(table).update(changes), match);
      if (error) throw friendly(error);
    },
    async remove(table, match) {
      const { error } = await applyMatch(supabase.from(table).delete(), match);
      if (error) throw friendly(error);
    },
    async rpc(name, args) {
      const { data, error } = await supabase.rpc(name, args);
      if (error) throw friendly(error);
      return data;
    },
  };
}

export function getDb(orgId) {
  return isDemo ? demo : makeRemote(orgId);
}
