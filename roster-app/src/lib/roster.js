// Pure roster helpers: dates, shift times and the weekly grid model.
// No React or Supabase in here so it can be unit tested with `node --test`.

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// ─── Dates (local time, ISO yyyy-mm-dd strings) ──────────────────────────────

export function toISODate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseISODate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso, n) {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

// Monday of the week that contains `date`.
export function startOfWeek(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (d.getDay() + 6) % 7; // Sunday → 6, Monday → 0
  d.setDate(d.getDate() - offset);
  return toISODate(d);
}

export function weekDates(weekStartIso) {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStartIso, i));
}

// 0 = Monday … 6 = Sunday
export function dayIndex(iso) {
  return (parseISODate(iso).getDay() + 6) % 7;
}

export function formatDayLabel(iso) {
  const d = parseISODate(iso);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function formatWeekRange(weekStartIso) {
  const start = parseISODate(weekStartIso);
  const end = parseISODate(addDays(weekStartIso, 6));
  const opts = { day: 'numeric', month: 'short' };
  return `${start.toLocaleDateString(undefined, opts)} – ${end.toLocaleDateString(undefined, { ...opts, year: 'numeric' })}`;
}

// ─── Shift times ─────────────────────────────────────────────────────────────

// "07:00" or "07:00:00" → minutes after midnight
export function toMinutes(t) {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + (m || 0);
}

// "07:00:00" → "7", "15:30" → "15:30" (compact, like the "7-3" people say)
export function shortTime(t) {
  const mins = toMinutes(t);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}:${String(m).padStart(2, '0')}` : `${h}`;
}

export function hhmm(t) {
  return String(t).slice(0, 5);
}

// Minutes of work in a shift; an end before the start means it runs overnight.
export function shiftMinutes(tpl) {
  const s = toMinutes(tpl.start_time);
  let e = toMinutes(tpl.end_time);
  if (e <= s) e += 24 * 60;
  return e - s;
}

// [start, end) in minutes since the Monday 00:00 of an arbitrary reference,
// so two shifts on different dates can be compared.
function absoluteRange(dateIso, tpl) {
  const dayStart = parseISODate(dateIso).getTime() / 60000;
  const s = dayStart + toMinutes(tpl.start_time);
  return [s, s + shiftMinutes(tpl)];
}

export function shiftsOverlap(dateA, tplA, dateB, tplB) {
  const [a1, a2] = absoluteRange(dateA, tplA);
  const [b1, b2] = absoluteRange(dateB, tplB);
  return a1 < b2 && b1 < a2;
}

// ─── Grid model ──────────────────────────────────────────────────────────────

const bySort = (a, b) =>
  (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.name).localeCompare(String(b.name));

/**
 * Build the weekly grid.
 * Returns { houses: [{ house, wings: [{ wing, rows: [{ requirement, template, role, cells }] }], empty }],
 *           dayTotals: [{ required, filled, empty }], totals: { required, filled, empty } }
 * Each cell: { date, active, required, assigned: [assignment], empty }
 */
export function buildGrid({ houses, wings, roles, templates, requirements, assignments, dates }) {
  const templateById = new Map(templates.map(t => [t.id, t]));
  const roleById = new Map(roles.map(r => [r.id, r]));
  const assignIndex = new Map();
  for (const a of assignments) {
    const key = `${a.wing_id}|${a.shift_template_id}|${a.date}`;
    if (!assignIndex.has(key)) assignIndex.set(key, []);
    assignIndex.get(key).push(a);
  }

  const dayTotals = dates.map(() => ({ required: 0, filled: 0, empty: 0 }));
  const totals = { required: 0, filled: 0, empty: 0 };

  const houseRows = [...houses].sort(bySort).map(house => {
    let houseEmpty = 0;
    const wingRows = wings
      .filter(w => w.house_id === house.id)
      .sort(bySort)
      .map(wing => {
        let wingEmpty = 0;
        const rows = requirements
          .filter(r => r.wing_id === wing.id && templateById.has(r.shift_template_id))
          .map(r => ({ requirement: r, template: templateById.get(r.shift_template_id) }))
          .sort((a, b) =>
            toMinutes(a.template.start_time) - toMinutes(b.template.start_time) ||
            bySort(a.template, b.template))
          .map(({ requirement, template }) => {
            const days = requirement.days_of_week ?? [0, 1, 2, 3, 4, 5, 6];
            const cells = dates.map((date, i) => {
              const active = days.includes(dayIndex(date));
              const assigned = assignIndex.get(`${wing.id}|${template.id}|${date}`) ?? [];
              const required = active ? requirement.required_count : 0;
              const empty = Math.max(0, required - assigned.length);
              dayTotals[i].required += required;
              dayTotals[i].filled += Math.min(required, assigned.length);
              dayTotals[i].empty += empty;
              wingEmpty += empty;
              return { date, active, required, assigned, empty };
            });
            return { requirement, template, role: roleById.get(template.role_id), cells };
          });
        houseEmpty += wingEmpty;
        return { wing, rows, empty: wingEmpty };
      });
    return { house, wings: wingRows, empty: houseEmpty };
  });

  for (const d of dayTotals) {
    totals.required += d.required;
    totals.filled += d.filled;
    totals.empty += d.empty;
  }
  return { houses: houseRows, dayTotals, totals };
}

/**
 * For the assign picker: what stops or warns against putting `staffId` on this slot.
 * Returns null when they are free, otherwise a short reason.
 */
export function staffConflict({ staffId, date, template, assignments, templates, wings }) {
  const templateById = new Map(templates.map(t => [t.id, t]));
  const wingById = new Map(wings.map(w => [w.id, w]));
  for (const a of assignments) {
    if (a.staff_id !== staffId) continue;
    // only neighbouring days can overlap (overnight shifts)
    const diff = Math.abs(parseISODate(a.date) - parseISODate(date)) / 86400000;
    if (diff > 1) continue;
    const other = templateById.get(a.shift_template_id);
    if (!other) continue;
    if (shiftsOverlap(date, template, a.date, other)) {
      const where = wingById.get(a.wing_id)?.name ?? 'another wing';
      return `Already on ${other.name} (${shortTime(other.start_time)}–${shortTime(other.end_time)}) in ${where}`;
    }
  }
  return null;
}

// Hours already rostered for each staff member across the given assignments.
export function hoursByStaff(assignments, templates) {
  const templateById = new Map(templates.map(t => [t.id, t]));
  const out = new Map();
  for (const a of assignments) {
    const t = templateById.get(a.shift_template_id);
    if (!t) continue;
    out.set(a.staff_id, (out.get(a.staff_id) ?? 0) + shiftMinutes(t) / 60);
  }
  return out;
}

/**
 * Copy a previous week's assignments forward by 7 days.
 * Skips anything that would duplicate an existing assignment, land on a day
 * the requirement does not run, or overfill a slot.
 */
export function planCopyWeek({ previous, current, requirements }) {
  const reqKey = new Map(requirements.map(r => [`${r.wing_id}|${r.shift_template_id}`, r]));
  const counts = new Map();
  const taken = new Set();
  for (const a of current) {
    const k = `${a.wing_id}|${a.shift_template_id}|${a.date}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
    taken.add(`${a.shift_template_id}|${a.date}|${a.staff_id}`);
  }
  const out = [];
  for (const a of previous) {
    const req = reqKey.get(`${a.wing_id}|${a.shift_template_id}`);
    if (!req) continue;
    const date = addDays(a.date, 7);
    if (!(req.days_of_week ?? [0, 1, 2, 3, 4, 5, 6]).includes(dayIndex(date))) continue;
    const k = `${a.wing_id}|${a.shift_template_id}|${date}`;
    const t = `${a.shift_template_id}|${date}|${a.staff_id}`;
    if (taken.has(t) || (counts.get(k) ?? 0) >= req.required_count) continue;
    counts.set(k, (counts.get(k) ?? 0) + 1);
    taken.add(t);
    out.push({ wing_id: a.wing_id, shift_template_id: a.shift_template_id, date, staff_id: a.staff_id });
  }
  return out;
}

export function staffName(s) {
  return s ? `${s.first_name} ${s.last_name}` : 'Unknown';
}

export function initials(s) {
  return s ? `${s.first_name?.[0] ?? ''}${s.last_name?.[0] ?? ''}`.toUpperCase() : '?';
}
