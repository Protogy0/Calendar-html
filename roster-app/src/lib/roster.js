// Pure roster helpers: dates, shift times, slot generation and the weekly grid model.
// No React or Supabase in here so it can be unit tested with `node --test`.
//
// The grid reads rows shaped like the `roster_board` view: one row per slot (seat),
// with the person in it if there is one and `is_empty` when there is not.

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const ALL_ISO_DAYS = [1, 2, 3, 4, 5, 6, 7]; // ISO weekdays, 1 = Monday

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
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return toISODate(d);
}

export function weekDates(weekStartIso) {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStartIso, i));
}

// ISO weekday: 1 = Monday … 7 = Sunday
export function isoDow(iso) {
  return ((parseISODate(iso).getDay() + 6) % 7) + 1;
}

export function formatDayLabel(iso) {
  return parseISODate(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function formatWeekRange(weekStartIso) {
  const opts = { day: 'numeric', month: 'short' };
  const start = parseISODate(weekStartIso).toLocaleDateString(undefined, opts);
  const end = parseISODate(addDays(weekStartIso, 6)).toLocaleDateString(undefined, { ...opts, year: 'numeric' });
  return `${start} – ${end}`;
}

// ─── Shift times ─────────────────────────────────────────────────────────────

export function toMinutes(t) {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + (m || 0);
}

// "07:00:00" → "7", "15:30" → "15:30": the compact "7-3" style people use
export function shortTime(t) {
  const mins = toMinutes(t);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}:${String(m).padStart(2, '0')}` : `${h}`;
}

export function hhmm(t) {
  return String(t).slice(0, 5);
}

export function isOvernight(tpl) {
  return toMinutes(tpl.end_time) <= toMinutes(tpl.start_time);
}

export function shiftMinutes(tpl) {
  const s = toMinutes(tpl.start_time);
  let e = toMinutes(tpl.end_time);
  if (e <= s) e += 24 * 60;
  return e - s;
}

// Local start and end of a template on a date, as ISO timestamps.
export function slotTimes(dateIso, tpl) {
  const start = parseISODate(dateIso);
  start.setMinutes(toMinutes(tpl.start_time));
  const end = new Date(start.getTime() + shiftMinutes(tpl) * 60000);
  return { starts_at: start.toISOString(), ends_at: end.toISOString() };
}

export function overlaps(a, b) {
  return Date.parse(a.starts_at) < Date.parse(b.ends_at) && Date.parse(b.starts_at) < Date.parse(a.ends_at);
}

// ─── Slot generation (mirrors generate_slots() in schema.sql, for demo mode) ──

export function planSlots({ requirements, templates, houseId, from, to, existing }) {
  const tplById = new Map(templates.map(t => [t.id, t]));
  const seen = new Set(existing.map(slotKey));
  const out = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    for (const q of requirements) {
      if (q.house_id !== houseId) continue;
      if (!(q.days_of_week ?? ALL_ISO_DAYS).includes(isoDow(date))) continue;
      if (q.effective_from && date < q.effective_from) continue;
      if (q.effective_to && date > q.effective_to) continue;
      const tpl = tplById.get(q.shift_template_id);
      if (!tpl) continue;
      for (let seat = 1; seat <= q.headcount; seat++) {
        const slot = {
          org_id: q.org_id, house_id: q.house_id, wing_id: q.wing_id ?? null, role_id: q.role_id,
          shift_template_id: q.shift_template_id, requirement_id: q.id, shift_date: date,
          ...slotTimes(date, tpl), seat_no: seat, cancelled: false,
        };
        const k = slotKey(slot);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(slot);
      }
    }
  }
  return out;
}

function slotKey(s) {
  return [s.house_id, s.wing_id ?? '', s.role_id, s.shift_template_id ?? '', s.shift_date, s.seat_no].join('|');
}

// ─── Grid model ──────────────────────────────────────────────────────────────

const HOUSE_WIDE = '__house__';

/**
 * Build the weekly grid from roster_board rows.
 * houses → wings (plus "Whole house" for slots without a wing) → rows (role + shift) → 7 cells.
 * Each cell: { date, seats: [boardRow], required, filled, empty }.
 */
export function buildGrid({ houses, wings, roles, templates, board, dates }) {
  const tplById = new Map(templates.map(t => [t.id, t]));
  const roleById = new Map(roles.map(r => [r.id, r]));
  const dateIdx = new Map(dates.map((d, i) => [d, i]));
  const dayTotals = dates.map(() => ({ required: 0, filled: 0, empty: 0 }));

  // house → wingKey → rowKey → { role, template, cells }
  const tree = new Map();
  for (const s of board) {
    const i = dateIdx.get(s.shift_date);
    if (i === undefined) continue;
    const wingKey = s.wing_id ?? HOUSE_WIDE;
    const rowKey = `${s.role_id}|${s.shift_template_id ?? ''}`;
    if (!tree.has(s.house_id)) tree.set(s.house_id, new Map());
    const wingMap = tree.get(s.house_id);
    if (!wingMap.has(wingKey)) wingMap.set(wingKey, new Map());
    const rows = wingMap.get(wingKey);
    if (!rows.has(rowKey)) {
      rows.set(rowKey, {
        key: rowKey,
        role: roleById.get(s.role_id) ?? { id: s.role_id, name: s.role_name },
        template: s.shift_template_id ? tplById.get(s.shift_template_id) ?? { id: s.shift_template_id, name: s.shift_name } : null,
        cells: dates.map(date => ({ date, seats: [], required: 0, filled: 0, empty: 0 })),
      });
    }
    const cell = rows.get(rowKey).cells[i];
    cell.seats.push(s);
    cell.required++;
    if (s.is_empty) cell.empty++;
    else cell.filled++;
    dayTotals[i].required++;
    if (s.is_empty) dayTotals[i].empty++;
    else dayTotals[i].filled++;
  }

  const rowStart = r => (r.template?.start_time ? toMinutes(r.template.start_time) : 24 * 60);
  const sortRows = list => list
    .map(r => ({ ...r, cells: r.cells.map(c => ({ ...c, seats: c.seats.sort((a, b) => a.seat_no - b.seat_no) })) }))
    .sort((a, b) => rowStart(a) - rowStart(b) || String(a.role.name).localeCompare(String(b.role.name)));
  const sum = (rows, k) => rows.reduce((n, r) => n + r.cells.reduce((m, c) => m + c[k], 0), 0);

  const houseRows = [...houses]
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))
    .map(house => {
      const wingMap = tree.get(house.id) ?? new Map();
      const groups = wings
        .filter(w => w.house_id === house.id)
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name))
        .map(w => ({ wing: w, rows: sortRows([...(wingMap.get(w.id)?.values() ?? [])]) }));
      if (wingMap.has(HOUSE_WIDE)) {
        groups.push({ wing: { id: HOUSE_WIDE, name: 'Whole house' }, rows: sortRows([...wingMap.get(HOUSE_WIDE).values()]) });
      }
      const wingRows = groups.map(g => ({ ...g, empty: sum(g.rows, 'empty'), required: sum(g.rows, 'required') }));
      return {
        house,
        wings: wingRows,
        empty: wingRows.reduce((n, w) => n + w.empty, 0),
        required: wingRows.reduce((n, w) => n + w.required, 0),
      };
    });

  const totals = dayTotals.reduce(
    (t, d) => ({ required: t.required + d.required, filled: t.filled + d.filled, empty: t.empty + d.empty }),
    { required: 0, filled: 0, empty: 0 });
  return { houses: houseRows, dayTotals, totals };
}

/** Why `userId` cannot take `slot`, or null if they are free. */
export function staffConflict({ userId, slot, board, houses = [] }) {
  const houseName = new Map(houses.map(h => [h.id, h.name]));
  for (const s of board) {
    if (s.user_id !== userId || s.slot_id === slot.slot_id) continue;
    if (overlaps(s, slot)) {
      const where = [houseName.get(s.house_id), s.wing_name].filter(Boolean).join(', ');
      return `Already on ${s.shift_name ?? 'a shift'} ${s.shift_date === slot.shift_date ? 'that day' : `on ${formatDayLabel(s.shift_date)}`}${where ? ` in ${where}` : ''}`;
    }
  }
  return null;
}

// Rostered hours per person across the given board rows.
export function hoursByUser(board) {
  const out = new Map();
  for (const s of board) {
    if (!s.user_id) continue;
    out.set(s.user_id, (out.get(s.user_id) ?? 0) + (Date.parse(s.ends_at) - Date.parse(s.starts_at)) / 3600000);
  }
  return out;
}

/**
 * Copy last week's people into this week's empty slots.
 * Matches the same house, wing, role and shift seven days later, keeps the seat
 * when it is free, and skips anyone who would be double booked.
 * Returns [{ slot_id, user_id }].
 */
export function planCopyWeek({ previous, current }) {
  const key = s => [s.house_id, s.wing_id ?? '', s.role_id, s.shift_template_id ?? '', s.shift_date].join('|');
  const openByKey = new Map();
  for (const s of current) {
    if (!s.is_empty) continue;
    if (!openByKey.has(key(s))) openByKey.set(key(s), []);
    openByKey.get(key(s)).push(s);
  }
  const booked = current.filter(s => !s.is_empty);
  const out = [];
  for (const p of [...previous].sort((a, b) => a.seat_no - b.seat_no)) {
    if (p.is_empty || !p.user_id) continue;
    const open = openByKey.get(key({ ...p, shift_date: addDays(p.shift_date, 7) }));
    if (!open?.length) continue;
    const idx = Math.max(0, open.findIndex(s => s.seat_no === p.seat_no));
    const target = open[idx];
    if (booked.some(b => b.user_id === p.user_id && overlaps(b, target))) continue;
    open.splice(idx, 1);
    booked.push({ ...target, user_id: p.user_id });
    out.push({ slot_id: target.slot_id, user_id: p.user_id });
  }
  return out;
}

export function initials(name) {
  return String(name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
}

// "Priya Sharma" → "Priya S."
export function shortName(name) {
  const parts = String(name ?? '').trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts.at(-1)[0]}.` : parts[0] || 'Unknown';
}

export function shiftLabel(tpl) {
  return tpl ? `${shortTime(tpl.start_time)}–${shortTime(tpl.end_time)}` : '';
}
