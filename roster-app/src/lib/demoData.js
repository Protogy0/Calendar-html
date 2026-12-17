// Sample organisation used in demo mode (no Supabase settings).
// Shaped exactly like the tables in supabase/schema.sql.
import { startOfWeek, addDays, planSlots, overlaps } from './roster';

export const DEMO_ORG = 'demo-org';
export const DEMO_USER = 'demo-user';

export function seedDemo() {
  let n = 0;
  const id = p => `${p}-${++n}`;
  const now = new Date().toISOString();
  const row = r => ({ org_id: DEMO_ORG, created_at: now, ...r });

  const organisations = [{ id: DEMO_ORG, name: 'Demo Care Group', timezone: 'Australia/Sydney', created_at: now }];

  const houses = [
    row({ id: id('house'), name: 'Banksia House', address: '4 Banksia Rd', timezone: null, active: true }),
    row({ id: id('house'), name: 'Oak House', address: '12 Oak St', timezone: null, active: true }),
  ];
  const [banksia, oak] = houses;
  const wings = [
    row({ id: id('wing'), house_id: oak.id, name: 'East Wing', sort_order: 0, active: true }),
    row({ id: id('wing'), house_id: oak.id, name: 'West Wing', sort_order: 1, active: true }),
    row({ id: id('wing'), house_id: banksia.id, name: 'North Wing', sort_order: 0, active: true }),
    row({ id: id('wing'), house_id: banksia.id, name: 'Memory Care', sort_order: 1, active: true }),
  ];
  const roles = [
    row({ id: id('role'), name: 'Registered Nurse', colour: '#7c3aed' }),
    row({ id: id('role'), name: 'Enrolled Nurse', colour: '#0891b2' }),
    row({ id: id('role'), name: 'Carer', colour: '#059669' }),
  ];
  const [rn, en, carer] = roles;

  const tpl = (name, s, e, colour) => row({ id: id('tpl'), name, start_time: `${s}:00`, end_time: `${e}:00`, break_minutes: 30, colour, active: true });
  const shift_templates = [tpl('7-3', '07:00', '15:00', '#f59e0b'), tpl('3-10', '15:00', '22:00', '#3b82f6'), tpl('10-7', '22:00', '07:00', '#6366f1')];
  const [am, pm, night] = shift_templates;

  const weekStart = startOfWeek();
  const effective_from = addDays(weekStart, -28);
  const req = (house, wing, role, t, headcount, days = [1, 2, 3, 4, 5, 6, 7]) => row({
    id: id('req'), house_id: house.id, wing_id: wing?.id ?? null, role_id: role.id, shift_template_id: t.id,
    days_of_week: days, headcount, effective_from, effective_to: null,
  });
  const staffing_requirements = [];
  for (const w of wings) {
    const h = houses.find(x => x.id === w.house_id);
    staffing_requirements.push(req(h, w, carer, am, 2), req(h, w, carer, pm, 2), req(h, w, carer, night, 1));
  }
  for (const h of houses) {
    staffing_requirements.push(req(h, null, rn, am, 1), req(h, null, rn, pm, 1), req(h, null, rn, night, 1));
  }
  staffing_requirements.push(req(oak, wings[1], en, am, 1, [1, 2, 3, 4, 5]), req(banksia, wings[3], en, am, 1, [1, 2, 3, 4, 5]));

  // People: [name, role, house, access]
  const people = [
    ['Demo Admin', null, null, null],
    ['Grace Okafor', rn, oak, 'manager'], ['Liam Walsh', rn, banksia, 'manager'],
    ['Priya Sharma', rn, oak], ['Tom Nguyen', rn, oak], ['Hannah Lee', rn, oak], ['Joel Park', rn, oak],
    ['Sofia Greco', rn, banksia], ['Max Fischer', rn, banksia], ['Ana Silva', rn, banksia],
    ['Mei Chen', en, oak], ['Ruby Ward', en, oak], ['Daniel Costa', en, banksia], ['Ivy Nash', en, banksia],
    ...['Aisha Khan', 'Ben Taylor', 'Chloe Martin', 'Dev Patel', 'Ella Brown', 'Finn Murphy', 'Mohammed Ali',
      'Oscar Hughes', 'Paula Reyes', 'Quinn Baker', 'Rosa Diaz', 'Sam Cooper', 'Tara Singh', 'Umar Farooq']
      .map(name => [name, carer, oak]),
    ...['Gita Rai', 'Harry Smith', 'Isla Wilson', 'Jack Moore', 'Kiri Tane', 'Lucy Evans', 'Nina Rossi',
      'Vera Novak', 'Will Turner', 'Xin Zhao', 'Yasmin Haddad', 'Zac Bell', 'Amara Obi', 'Leo King']
      .map(name => [name, carer, banksia]),
  ];
  const profiles = []; const org_members = []; const staff_roles = []; const house_members = [];
  people.forEach(([full_name, role, house, access], i) => {
    const uid = i === 0 ? DEMO_USER : id('user');
    const email = `${full_name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`;
    // The demo admin and the house managers have logins; everyone else is rostered without one.
    profiles.push({ id: uid, auth_user_id: i === 0 || access ? uid : null, full_name, email, phone: null, created_at: now });
    org_members.push({ org_id: DEMO_ORG, user_id: uid, role: i === 0 ? 'owner' : 'member', active: true, created_at: now });
    if (role) staff_roles.push({ org_id: DEMO_ORG, user_id: uid, role_id: role.id });
    if (house) house_members.push({ org_id: DEMO_ORG, house_id: house.id, user_id: uid, access: access ?? 'staff', created_at: now });
  });
  // A float carer who works both houses and can step up as an EN
  const float = profiles.find(p => p.full_name === 'Sam Cooper');
  house_members.push({ org_id: DEMO_ORG, house_id: banksia.id, user_id: float.id, access: 'staff', created_at: now });
  staff_roles.push({ org_id: DEMO_ORG, user_id: float.id, role_id: en.id });

  // Slots for this week and next. Fill about four in five seats of this week; next week starts empty.
  const shift_slots = [];
  for (const h of houses) {
    shift_slots.push(...planSlots({
      requirements: staffing_requirements, templates: shift_templates, houseId: h.id,
      from: weekStart, to: addDays(weekStart, 13), existing: shift_slots,
    }).map(s => ({ id: id('slot'), created_at: now, notes: null, ...s })));
  }
  const shift_assignments = [];
  const taken = [];
  let seed = 11;
  const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const canWork = new Map(); // `${house}|${role}` → user ids
  for (const hm of house_members) {
    for (const sr of staff_roles.filter(x => x.user_id === hm.user_id)) {
      const k = `${hm.house_id}|${sr.role_id}`;
      if (!canWork.has(k)) canWork.set(k, []);
      canWork.get(k).push(hm.user_id);
    }
  }
  const nextWeek = addDays(weekStart, 7);
  for (const s of shift_slots) {
    if (s.shift_date >= nextWeek || rand() < 0.2) continue;
    const pool = (canWork.get(`${s.house_id}|${s.role_id}`) ?? []).filter(uid =>
      !taken.some(t => t.user_id === uid && (t.shift_date === s.shift_date || overlaps(t, s))));
    if (!pool.length) continue;
    const uid = pool[Math.floor(rand() * pool.length)];
    taken.push({ user_id: uid, shift_date: s.shift_date, starts_at: s.starts_at, ends_at: s.ends_at });
    shift_assignments.push({
      id: id('asg'), org_id: DEMO_ORG, house_id: s.house_id, slot_id: s.id, user_id: uid,
      status: 'assigned', assigned_by: DEMO_USER, created_at: now,
    });
  }

  return {
    organisations, profiles, org_members, houses, wings, house_members, roles, staff_roles,
    shift_templates, staffing_requirements, shift_slots, shift_assignments,
  };
}
