import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  startOfWeek, weekDates, isoDow, addDays, shiftMinutes, slotTimes, overlaps,
  planSlots, buildGrid, staffConflict, planCopyWeek, shortTime, hoursByUser, shortName, initials,
} from './roster.js';

const AM = { id: 'am', name: '7-3', start_time: '07:00:00', end_time: '15:00:00' };
const PM = { id: 'pm', name: '3-10', start_time: '15:00', end_time: '22:00' };
const NIGHT = { id: 'nt', name: '10-7', start_time: '22:00', end_time: '07:00' };
const templates = [PM, AM, NIGHT];

test('week starts on Monday and ISO weekdays', () => {
  assert.equal(startOfWeek(new Date(2026, 11, 13)), '2026-12-07'); // Sunday
  assert.equal(startOfWeek(new Date(2026, 11, 7)), '2026-12-07');
  assert.equal(weekDates('2026-12-07').at(-1), '2026-12-13');
  assert.equal(isoDow('2026-12-07'), 1);
  assert.equal(isoDow('2026-12-13'), 7);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('shift times, overnight and overlap', () => {
  assert.equal(shiftMinutes(NIGHT), 540);
  assert.equal(shortTime('07:00:00'), '7');
  assert.equal(shortTime('15:30'), '15:30');
  const night = slotTimes('2026-12-07', NIGHT);
  assert.equal(Date.parse(night.ends_at) - Date.parse(night.starts_at), 9 * 3600000);
  const nextAm = slotTimes('2026-12-08', AM);
  assert.equal(overlaps(night, nextAm), false); // 10-7 then 7-3 is allowed
  assert.equal(overlaps(slotTimes('2026-12-07', AM), slotTimes('2026-12-07', PM)), false);
  assert.equal(overlaps(night, slotTimes('2026-12-08', { start_time: '06:00', end_time: '14:00' })), true);
});

const reqs = [
  { id: 'q1', org_id: 'o', house_id: 'h1', wing_id: 'w1', role_id: 'carer', shift_template_id: 'am', headcount: 2, days_of_week: [1, 2, 3, 4, 5, 6, 7] },
  { id: 'q2', org_id: 'o', house_id: 'h1', wing_id: 'w1', role_id: 'carer', shift_template_id: 'pm', headcount: 1, days_of_week: [1, 2, 3, 4, 5] },
  { id: 'q3', org_id: 'o', house_id: 'h1', wing_id: null, role_id: 'cook', shift_template_id: 'am', headcount: 1, days_of_week: [1] },
  { id: 'q4', org_id: 'o', house_id: 'h2', wing_id: 'w9', role_id: 'carer', shift_template_id: 'am', headcount: 1 },
];

test('slot generation: one per seat per day, safe to re-run', () => {
  const first = planSlots({ requirements: reqs, templates, houseId: 'h1', from: '2026-12-07', to: '2026-12-13', existing: [] });
  assert.equal(first.length, 14 + 5 + 1);
  assert.deepEqual(first.filter(s => s.shift_date === '2026-12-07' && s.shift_template_id === 'am' && s.role_id === 'carer').map(s => s.seat_no), [1, 2]);
  const again = planSlots({ requirements: reqs, templates, houseId: 'h1', from: '2026-12-07', to: '2026-12-13', existing: first });
  assert.equal(again.length, 0);
  const limited = planSlots({ requirements: [{ ...reqs[0], effective_from: '2026-12-10' }], templates, houseId: 'h1', from: '2026-12-07', to: '2026-12-13', existing: [] });
  assert.equal(limited.length, 8);
});

// Turn generated slots into roster_board-shaped rows
function board(slots, filled = {}) {
  return slots.map((s, i) => {
    const user = filled[`${s.shift_template_id}|${s.role_id}|${s.shift_date}|${s.seat_no}`];
    return {
      ...s, slot_id: `s${i}`, shift_name: templates.find(t => t.id === s.shift_template_id)?.name,
      wing_name: s.wing_id, user_id: user ?? null, full_name: user ? `Person ${user}` : null, is_empty: !user,
    };
  });
}

const base = {
  houses: [{ id: 'h1', name: 'Oak House' }],
  wings: [{ id: 'w1', house_id: 'h1', name: 'East' }],
  roles: [{ id: 'carer', name: 'Carer' }, { id: 'cook', name: 'Cook' }],
  templates,
  dates: weekDates('2026-12-07'),
};

test('grid groups by house, wing, role+shift and counts empty seats', () => {
  const slots = planSlots({ requirements: reqs, templates, houseId: 'h1', from: '2026-12-07', to: '2026-12-13', existing: [] });
  const rows = board(slots, { 'am|carer|2026-12-07|1': 'u1', 'am|carer|2026-12-07|2': 'u2', 'pm|carer|2026-12-08|1': 'u1' });
  const g = buildGrid({ ...base, board: rows });
  const [east, whole] = g.houses[0].wings;
  assert.equal(east.wing.name, 'East');
  assert.equal(whole.wing.name, 'Whole house');
  assert.deepEqual(east.rows.map(r => r.template.id), ['am', 'pm']);
  assert.equal(east.rows[0].cells[0].empty, 0);
  assert.equal(east.rows[0].cells[1].empty, 2);
  assert.equal(east.rows[1].cells[5].required, 0); // no PM on Saturday
  assert.equal(g.totals.required, 20);
  assert.equal(g.totals.filled, 3);
  assert.equal(g.totals.empty, 17);
  assert.equal(g.dayTotals[0].empty, 2); // PM + cook on Monday
  assert.equal(g.houses[0].empty, 17);
});

test('conflict check and hours', () => {
  const night = { slot_id: 'n', user_id: 'u1', house_id: 'h1', wing_name: 'East', shift_name: '10-7', shift_date: '2026-12-07', ...slotTimes('2026-12-07', NIGHT) };
  const nextAm = { slot_id: 'a', shift_date: '2026-12-08', ...slotTimes('2026-12-08', AM) };
  const late = { slot_id: 'b', shift_date: '2026-12-07', ...slotTimes('2026-12-07', { start_time: '16:00', end_time: '23:00' }) };
  assert.equal(staffConflict({ userId: 'u1', slot: nextAm, board: [night] }), null);
  assert.match(staffConflict({ userId: 'u1', slot: late, board: [night], houses: base.houses }), /10-7 that day in Oak House, East/);
  assert.equal(staffConflict({ userId: 'u2', slot: late, board: [night] }), null);
  assert.equal(hoursByUser([night, { ...nextAm, user_id: 'u1' }]).get('u1'), 17);
});

test('copy week fills matching empty seats and skips clashes', () => {
  const prevSlots = planSlots({ requirements: reqs, templates, houseId: 'h1', from: '2026-11-30', to: '2026-12-06', existing: [] });
  const curSlots = planSlots({ requirements: reqs, templates, houseId: 'h1', from: '2026-12-07', to: '2026-12-13', existing: [] });
  const previous = board(prevSlots, { 'am|carer|2026-11-30|1': 'u1', 'am|carer|2026-11-30|2': 'u2', 'pm|carer|2026-12-01|1': 'u3' });
  const current = board(curSlots, { 'am|carer|2026-12-07|2': 'u9', 'am|cook|2026-12-07|1': 'u2' }).map(s => ({ ...s, slot_id: `c${s.slot_id}` }));
  const plan = planCopyWeek({ previous, current });
  const bySlot = new Map(current.map(s => [s.slot_id, s]));
  const desc = plan.map(p => { const s = bySlot.get(p.slot_id); return `${p.user_id}:${s.shift_template_id}|${s.shift_date}|${s.seat_no}`; });
  // u1 keeps seat 1; u2's seat 2 is taken and u2 is on the cook 7-3 that morning; u3 copies
  assert.deepEqual(desc.sort(), ['u1:am|2026-12-07|1', 'u3:pm|2026-12-08|1']);
});

test('names', () => {
  assert.equal(shortName('Priya Sharma'), 'Priya S.');
  assert.equal(shortName('Cher'), 'Cher');
  assert.equal(initials('Priya van Sharma'), 'PV');
});
