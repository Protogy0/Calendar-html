import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Modal, inputClass, RoleDot } from './ui';
import { formatDayLabel, parseISODate, shortTime, staffConflict, hoursByStaff, staffName, initials } from '../lib/roster';

export default function AssignModal({ slot, staff, roles, houses, templates, wings, assignments, weekAssignments, onAssign, onClose }) {
  const { house, wing, template, role, date, cell } = slot;
  const [query, setQuery] = useState('');
  const [allRoles, setAllRoles] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const roleById = useMemo(() => new Map(roles.map(r => [r.id, r])), [roles]);
  const houseById = useMemo(() => new Map(houses.map(h => [h.id, h])), [houses]);
  const hours = useMemo(() => hoursByStaff(weekAssignments, templates), [weekAssignments, templates]);
  const inCell = new Set(cell.assigned.map(a => a.staff_id));

  const candidates = staff
    .filter(s => s.active !== false && !inCell.has(s.id))
    .filter(s => allRoles || s.role_id === template.role_id)
    .filter(s => !query || staffName(s).toLowerCase().includes(query.toLowerCase()))
    .map(s => ({
      s,
      conflict: staffConflict({ staffId: s.id, date, template, assignments, templates, wings }),
      home: s.home_house_id === house.id,
      hours: hours.get(s.id) ?? 0,
    }))
    .sort((a, b) =>
      (a.conflict ? 1 : 0) - (b.conflict ? 1 : 0) ||
      (a.s.role_id === template.role_id ? 0 : 1) - (b.s.role_id === template.role_id ? 0 : 1) ||
      (a.home ? 0 : 1) - (b.home ? 0 : 1) ||
      a.hours - b.hours ||
      staffName(a.s).localeCompare(staffName(b.s)));

  const pick = async s => {
    setBusyId(s.id);
    try {
      await onAssign(s);
    } finally {
      setBusyId(null);
    }
  };

  const weekday = parseISODate(date).toLocaleDateString(undefined, { weekday: 'long' });

  return (
    <Modal
      title={`Fill ${template.name} · ${shortTime(template.start_time)}–${shortTime(template.end_time)}`}
      subtitle={`${house.name} › ${wing.name} · ${weekday} ${formatDayLabel(date)} · ${cell.empty} of ${cell.required} still empty`}
      onClose={onClose}
    >
      <div className="mb-3 flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input className={`${inputClass} pl-9`} placeholder="Search staff" value={query} onChange={e => setQuery(e.target.value)} autoFocus />
        </div>
        <label className="flex shrink-0 items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={allRoles} onChange={e => setAllRoles(e.target.checked)} />
          All roles
        </label>
      </div>
      {!allRoles && (
        <p className="mb-2 flex items-center gap-1.5 text-xs text-slate-500">
          Showing <RoleDot color={role?.color} /> {role?.name ?? 'matching'} staff, free people first.
        </p>
      )}
      <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
        {candidates.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-500">No staff match.</li>}
        {candidates.map(({ s, conflict, home, hours: h }) => {
          const r = roleById.get(s.role_id);
          return (
            <li key={s.id}>
              <button
                disabled={!!conflict || busyId}
                onClick={() => pick(s)}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white" style={{ background: r?.color ?? '#94a3b8' }}>
                  {initials(s)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-800">{staffName(s)}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {conflict ?? `${r?.name ?? 'No role'} · ${home ? 'Home house' : (houseById.get(s.home_house_id)?.name ?? 'No home house')}`}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-slate-400">{h ? `${h}h this week` : 'No shifts yet'}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
