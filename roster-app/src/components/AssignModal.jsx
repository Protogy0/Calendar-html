import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Modal, inputClass, RoleDot } from './ui';
import { formatDayLabel, parseISODate, shiftLabel, staffConflict, hoursByUser, initials } from '../lib/roster';

export default function AssignModal({ target, people, roles, houses, board, weekBoard, onAssign, onClose }) {
  const { house, wing, template, role, slot, cell } = target;
  const [query, setQuery] = useState('');
  const [allRoles, setAllRoles] = useState(false);
  const [busy, setBusy] = useState(false);

  const roleById = useMemo(() => new Map(roles.map(r => [r.id, r])), [roles]);
  const hours = useMemo(() => hoursByUser(weekBoard), [weekBoard]);
  const inCell = new Set(cell.seats.map(s => s.user_id).filter(Boolean));

  const candidates = people
    .filter(p => p.active && !inCell.has(p.user_id))
    .filter(p => allRoles || p.role_ids.includes(slot.role_id))
    .filter(p => !query || p.full_name.toLowerCase().includes(query.toLowerCase()))
    .map(p => ({
      p,
      conflict: staffConflict({ userId: p.user_id, slot, board, houses }),
      here: p.houses.some(h => h.house_id === house.id),
      canRole: p.role_ids.includes(slot.role_id),
      hours: hours.get(p.user_id) ?? 0,
    }))
    .sort((a, b) =>
      (a.conflict ? 1 : 0) - (b.conflict ? 1 : 0) ||
      (a.canRole ? 0 : 1) - (b.canRole ? 0 : 1) ||
      (a.here ? 0 : 1) - (b.here ? 0 : 1) ||
      a.hours - b.hours ||
      a.p.full_name.localeCompare(b.p.full_name));

  const pick = async p => {
    setBusy(true);
    try {
      await onAssign(p);
    } finally {
      setBusy(false);
    }
  };

  const weekday = parseISODate(slot.shift_date).toLocaleDateString(undefined, { weekday: 'long' });
  const houseName = new Map(houses.map(h => [h.id, h.name]));

  return (
    <Modal
      title={`Fill ${template?.name ?? 'shift'} · ${role?.name ?? ''}`}
      subtitle={`${house.name} › ${wing.name} · ${weekday} ${formatDayLabel(slot.shift_date)}${template ? ` · ${shiftLabel(template)}` : ''} · ${cell.empty} of ${cell.required} still empty`}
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
          Showing people who can work as <RoleDot color={role?.colour ?? '#94a3b8'} /> {role?.name}. People in this house and with fewer hours come first.
        </p>
      )}
      <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
        {candidates.length === 0 && (
          <li className="px-4 py-6 text-center text-sm text-slate-500">
            No one matches. Give people the {role?.name} role on the Staff page, or tick All roles.
          </li>
        )}
        {candidates.map(({ p, conflict, here, canRole, hours: h }) => {
          const firstRole = roleById.get(p.role_ids[0]);
          const elsewhere = p.houses.map(x => houseName.get(x.house_id)).filter(Boolean).join(', ');
          return (
            <li key={p.user_id}>
              <button
                disabled={!!conflict || busy}
                onClick={() => pick(p)}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white" style={{ background: (canRole ? role?.colour : firstRole?.colour) ?? '#94a3b8' }}>
                  {initials(p.full_name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-800">{p.full_name}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {conflict ?? [
                      canRole ? null : `Not set up as ${role?.name}`,
                      here ? 'Works in this house' : elsewhere ? `Usually ${elsewhere}` : 'No house yet',
                    ].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-slate-400">{h ? `${Math.round(h * 10) / 10}h this week` : 'No shifts yet'}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
