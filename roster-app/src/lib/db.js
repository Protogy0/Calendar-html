// One small data API with two backends: Supabase, or browser storage in demo mode.
// Rows use the same snake_case column names as the database.
import { supabase, isDemo } from './supabase';
import { seedDemo } from './demoData';

const TABLES = ['houses', 'wings', 'roles', 'shift_templates', 'requirements', 'staff', 'assignments'];
const STORE_KEY = 'roster-demo-v1';

// ─── Demo backend ────────────────────────────────────────────────────────────

function loadDemo() {
  const raw = localStorage.getItem(STORE_KEY);
  if (raw) return JSON.parse(raw);
  const seeded = seedDemo();
  localStorage.setItem(STORE_KEY, JSON.stringify(seeded));
  return seeded;
}

function saveDemo(state) {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
}

export function resetDemo() {
  localStorage.removeItem(STORE_KEY);
}

// Mirrors the database's foreign keys so deletes behave the same in demo mode.
const CASCADES = {
  houses: [['wings', 'house_id'], ['staff', 'home_house_id', 'null']],
  wings: [['requirements', 'wing_id'], ['assignments', 'wing_id']],
  roles: [['shift_templates', 'role_id'], ['staff', 'role_id', 'null']],
  shift_templates: [['requirements', 'shift_template_id'], ['assignments', 'shift_template_id']],
  staff: [['assignments', 'staff_id']],
};

function demoDelete(state, table, ids) {
  const idSet = new Set(ids);
  state[table] = state[table].filter(r => !idSet.has(r.id));
  for (const [child, col, mode] of CASCADES[table] ?? []) {
    if (mode === 'null') {
      state[child] = state[child].map(r => (idSet.has(r[col]) ? { ...r, [col]: null } : r));
    } else {
      const doomed = state[child].filter(r => idSet.has(r[col])).map(r => r.id);
      if (doomed.length) demoDelete(state, child, doomed);
    }
  }
}

function matches(row, { eq = {}, gte = {}, lte = {} }) {
  return Object.entries(eq).every(([k, v]) => row[k] === v)
    && Object.entries(gte).every(([k, v]) => row[k] >= v)
    && Object.entries(lte).every(([k, v]) => row[k] <= v);
}

function checkUnique(state, table, row) {
  if (table === 'assignments' && state.assignments.some(a =>
    a.id !== row.id && a.shift_template_id === row.shift_template_id &&
    a.date === row.date && a.staff_id === row.staff_id)) {
    throw new Error('That person already has this shift on that day.');
  }
  if (table === 'requirements' && state.requirements.some(r =>
    r.id !== row.id && r.wing_id === row.wing_id && r.shift_template_id === row.shift_template_id)) {
    throw new Error('This shift is already allocated to that wing.');
  }
}

const demo = {
  async list(table, filters = {}) {
    return loadDemo()[table].filter(r => matches(r, filters));
  },
  async insert(table, rows) {
    const state = loadDemo();
    const list = (Array.isArray(rows) ? rows : [rows]).map(r => ({
      id: crypto.randomUUID(), created_at: new Date().toISOString(), ...r,
    }));
    for (const r of list) { checkUnique(state, table, r); state[table].push(r); }
    saveDemo(state);
    return list;
  },
  async update(table, id, changes) {
    const state = loadDemo();
    const next = state[table].map(r => (r.id === id ? { ...r, ...changes } : r));
    const row = next.find(r => r.id === id);
    if (row) checkUnique(state, table, row);
    state[table] = next;
    saveDemo(state);
  },
  async remove(table, id) {
    const state = loadDemo();
    demoDelete(state, table, [id]);
    saveDemo(state);
  },
};

// ─── Supabase backend ────────────────────────────────────────────────────────

function friendly(error) {
  if (error?.code === '23505') {
    return new Error('That already exists (for example, the same person on the same shift that day).');
  }
  return new Error(error?.message ?? 'Something went wrong');
}

function makeRemote(orgId) {
  return {
    async list(table, { eq = {}, gte = {}, lte = {} } = {}) {
      let q = supabase.from(table).select('*').eq('org_id', orgId);
      for (const [k, v] of Object.entries(eq)) q = q.eq(k, v);
      for (const [k, v] of Object.entries(gte)) q = q.gte(k, v);
      for (const [k, v] of Object.entries(lte)) q = q.lte(k, v);
      const { data, error } = await q.limit(10000);
      if (error) throw friendly(error);
      return data;
    },
    async insert(table, rows) {
      const list = (Array.isArray(rows) ? rows : [rows]).map(r => ({ ...r, org_id: orgId }));
      const { data, error } = await supabase.from(table).insert(list).select();
      if (error) throw friendly(error);
      return data;
    },
    async update(table, id, changes) {
      const { error } = await supabase.from(table).update(changes).eq('id', id);
      if (error) throw friendly(error);
    },
    async remove(table, id) {
      const { error } = await supabase.from(table).delete().eq('id', id);
      if (error) throw friendly(error);
    },
  };
}

export function getDb(orgId) {
  return isDemo ? demo : makeRemote(orgId);
}

export { TABLES };
