import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  startOfWeek, weekDates, dayIndex, addDays, shiftMinutes, shiftsOverlap,
  buildGrid, staffConflict, planCopyWeek, shortTime, hoursByStaff,
} from './roster.js';

const AM = { id: 'am', name: 'AM', role_id: 'carer', start_time: '07:00:00', end_time: '15:00:00' };
const PM = { id: 'pm', name: 'PM', role_id: 'carer', start_time: '15:00', end_time: '22:00' };
const NIGHT = { id: 'nt', name: 'Night', role_id: 'carer', start_time: '22:00', end_time: '07:00' };

test('week starts on Monday', () => {
  assert.equal(startOfWeek(new Date(2026, 11, 13)), '2026-12-07'); // Sunday
  assert.equal(startOfWeek(new Date(2026, 11, 7)), '2026-12-07');  // Monday
  assert.deepEqual(weekDates('2026-12-07').at(-1), '2026-12-13');
  assert.equal(dayIndex('2026-12-07'), 0);
  assert.equal(dayIndex('2026-12-13'), 6);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('shift lengths and short labels', () => {
  assert.equal(shiftMinutes(AM), 480);
  assert.equal(shiftMinutes(NIGHT), 540);
  assert.equal(shortTime('07:00:00'), '7');
  assert.equal(shortTime('15:30'), '15:30');
});

test('overlap detects overnight shifts and allows back-to-back', () => {
  assert.equal(shiftsOverlap('2026-12-07', AM, '2026-12-07', PM), false);
  assert.equal(shiftsOverlap('2026-12-07', NIGHT, '2026-12-08', AM), false);
  assert.equal(shiftsOverlap('2026-12-07', NIGHT, '2026-12-08', { ...AM, start_time: '06:00' }), true);
  assert.equal(shiftsOverlap('2026-12-07', AM, '2026-12-07', { ...PM, start_time: '14:00' }), true);
});

const base = {
  houses: [{ id: 'h1', name: 'Oak House' }],
  wings: [{ id: 'w1', house_id: 'h1', name: 'East' }],
  roles: [{ id: 'carer', name: 'Carer' }],
  templates: [PM, AM],
  requirements: [
    { id: 'r1', wing_id: 'w1', shift_template_id: 'am', required_count: 2, days_of_week: [0, 1, 2, 3, 4, 5, 6] },
    { id: 'r2', wing_id: 'w1', shift_template_id: 'pm', required_count: 1, days_of_week: [0, 1, 2, 3, 4] },
  ],
  dates: weekDates('2026-12-07'),
};

test('grid counts empty slots per cell, day and week', () => {
  const assignments = [
    { id: 'a1', wing_id: 'w1', shift_template_id: 'am', date: '2026-12-07', staff_id: 's1' },
    { id: 'a2', wing_id: 'w1', shift_template_id: 'am', date: '2026-12-07', staff_id: 's2' },
    { id: 'a3', wing_id: 'w1', shift_template_id: 'pm', date: '2026-12-08', staff_id: 's1' },
  ];
  const g = buildGrid({ ...base, assignments });
  const rows = g.houses[0].wings[0].rows;
  assert.deepEqual(rows.map(r => r.template.id), ['am', 'pm']); // sorted by start time
  assert.equal(rows[0].cells[0].empty, 0);
  assert.equal(rows[0].cells[1].empty, 2);
  assert.equal(rows[1].cells[5].active, false); // PM not required on Saturday
  assert.equal(rows[1].cells[5].empty, 0);
  // week: AM 14 required, PM 5 required = 19; filled 3
  assert.equal(g.totals.required, 19);
  assert.equal(g.totals.filled, 3);
  assert.equal(g.totals.empty, 16);
  assert.equal(g.houses[0].empty, 16);
  assert.equal(g.dayTotals[0].empty, 1);
});

test('conflict check flags overlapping shifts only', () => {
  const assignments = [{ wing_id: 'w1', shift_template_id: 'nt', date: '2026-12-07', staff_id: 's1' }];
  const templates = [AM, PM, NIGHT];
  const wings = base.wings;
  assert.equal(staffConflict({ staffId: 's1', date: '2026-12-08', template: AM, assignments, templates, wings }), null);
  assert.match(
    staffConflict({ staffId: 's1', date: '2026-12-07', template: { ...PM, end_time: '23:00' }, assignments, templates, wings }),
    /Night/);
  assert.equal(staffConflict({ staffId: 's2', date: '2026-12-07', template: PM, assignments, templates, wings }), null);
});

test('hours by staff', () => {
  const h = hoursByStaff([
    { staff_id: 's1', shift_template_id: 'am' },
    { staff_id: 's1', shift_template_id: 'nt' },
  ], [AM, NIGHT]);
  assert.equal(h.get('s1'), 17);
});

test('copy week skips duplicates, inactive days and full slots', () => {
  const previous = [
    { wing_id: 'w1', shift_template_id: 'am', date: '2026-11-30', staff_id: 's1' },
    { wing_id: 'w1', shift_template_id: 'am', date: '2026-11-30', staff_id: 's2' },
    { wing_id: 'w1', shift_template_id: 'am', date: '2026-11-30', staff_id: 's3' }, // would overfill
    { wing_id: 'w1', shift_template_id: 'pm', date: '2026-12-05', staff_id: 's1' }, // Saturday, PM inactive
    { wing_id: 'w1', shift_template_id: 'pm', date: '2026-12-01', staff_id: 's4' }, // already there
  ];
  const current = [{ wing_id: 'w1', shift_template_id: 'pm', date: '2026-12-08', staff_id: 's4' }];
  const plan = planCopyWeek({ previous, current, requirements: base.requirements });
  assert.deepEqual(plan.map(p => `${p.shift_template_id}|${p.date}|${p.staff_id}`), [
    'am|2026-12-07|s1',
    'am|2026-12-07|s2',
  ]);
});
