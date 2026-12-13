import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Minus, Plus } from 'lucide-react';
import { useOrg } from '../context/OrgContext';
import { Button, Card, Modal, PageHeader, EmptyState, ErrorNote, RoleDot, inlineSelectClass } from '../components/ui';
import { ALL_ISO_DAYS, DAY_NAMES, shiftLabel, toMinutes, toISODate } from '../lib/roster';

function daysLabel(days) {
  const d = [...days].sort((a, b) => a - b).join();
  if (d === '1,2,3,4,5,6,7') return 'Every day';
  if (d === '1,2,3,4,5') return 'Mon–Fri';
  if (d === '6,7') return 'Weekends';
  return days.map(i => DAY_NAMES[i - 1]).join(' ');
}

const WHOLE = '';

export default function Coverage() {
  const { db, houses, wings, roles, shift_templates, staffing_requirements: reqs, reload, canManageHouse } = useOrg();
  const [error, setError] = useState(null);
  const [daysFor, setDaysFor] = useState(null);
  const [extraRows, setExtraRows] = useState([]); // rows added but not yet given a headcount

  const today = toISODate(new Date());
  const templates = shift_templates.filter(t => t.active !== false)
    .sort((a, b) => toMinutes(a.start_time) - toMinutes(b.start_time) || a.name.localeCompare(b.name));
  const current = reqs.filter(q => !q.effective_to || q.effective_to >= today);
  const reqFor = (houseId, wingId, roleId, tplId) => current.find(q =>
    q.house_id === houseId && (q.wing_id ?? WHOLE) === wingId && q.role_id === roleId && q.shift_template_id === tplId);

  const run = async fn => {
    try {
      await fn();
      setError(null);
    } catch (e) {
      setError(e.message);
    }
    await reload('staffing_requirements');
  };

  const setCount = (houseId, wingId, roleId, tpl, count) => run(async () => {
    const q = reqFor(houseId, wingId, roleId, tpl.id);
    if (count <= 0) { if (q) await db.remove('staffing_requirements', q.id); return; }
    if (q) await db.update('staffing_requirements', q.id, { headcount: count });
    else {
      await db.insert('staffing_requirements', {
        house_id: houseId, wing_id: wingId || null, role_id: roleId, shift_template_id: tpl.id,
        headcount: count, days_of_week: ALL_ISO_DAYS, effective_from: today,
      });
    }
  });

  if (!houses.length || !templates.length || !roles.length) {
    return (
      <div className="max-w-3xl">
        <PageHeader title="Coverage" />
        <EmptyState title="Set up houses, shifts and roles first">
          Coverage says how many of each role each wing needs on each shift. Add <Link className="text-indigo-600 hover:underline" to="/houses">houses and wings</Link> and <Link className="text-indigo-600 hover:underline" to="/shifts">shifts and roles</Link> first.
        </EmptyState>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Coverage"
        description="How many of each role each wing needs on each shift. Generating a week on the roster turns these numbers into slots; changes apply to weeks you generate afterwards."
      />
      <ErrorNote>{error}</ErrorNote>
      <div className="space-y-5">
        {[...houses].sort((a, b) => a.name.localeCompare(b.name)).map(h => {
          const editable = canManageHouse(h.id);
          const hw = wings.filter(w => w.house_id === h.id).sort((a, b) => a.sort_order - b.sort_order);
          const areas = [...hw.map(w => ({ id: w.id, name: w.name })), { id: WHOLE, name: 'Whole house' }];
          const keys = new Set([
            ...current.filter(q => q.house_id === h.id).map(q => `${q.wing_id ?? WHOLE}|${q.role_id}`),
            ...extraRows.filter(r => r.house === h.id).map(r => `${r.wing}|${r.role}`),
          ]);
          const rows = areas.flatMap(a => roles
            .filter(r => keys.has(`${a.id}|${r.id}`))
            .sort((x, y) => x.name.localeCompare(y.name))
            .map(r => ({ area: a, role: r })));
          return (
            <Card key={h.id} className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50">
                    <th className="min-w-56 px-4 py-2 text-left font-semibold">{h.name}</th>
                    {templates.map(t => (
                      <th key={t.id} className="min-w-28 px-2 py-2 text-center font-normal">
                        <div className="text-xs font-semibold text-slate-700">{t.name}</div>
                        <div className="text-xs text-slate-400">{shiftLabel(t)}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.length === 0 && (
                    <tr><td colSpan={templates.length + 1} className="px-4 py-3 text-slate-400">Nothing needed yet. Add a wing and role below.</td></tr>
                  )}
                  {rows.map(({ area, role }) => (
                    <tr key={`${area.id}|${role.id}`}>
                      <td className="px-4 py-2">
                        <div className="font-medium text-slate-700">{area.name}</div>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500"><RoleDot color={role.colour ?? '#94a3b8'} />{role.name}</div>
                      </td>
                      {templates.map(t => {
                        const q = reqFor(h.id, area.id, role.id, t.id);
                        const count = q?.headcount ?? 0;
                        return (
                          <td key={t.id} className={`px-2 py-2 text-center ${count ? 'bg-indigo-50/50' : ''}`}>
                            <div className="inline-flex items-center gap-1">
                              <button disabled={!editable || !count} onClick={() => setCount(h.id, area.id, role.id, t, count - 1)} className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-30" aria-label="Fewer">
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className={`w-6 text-center font-semibold ${count ? 'text-slate-900' : 'text-slate-300'}`}>{count || '–'}</span>
                              <button disabled={!editable} onClick={() => setCount(h.id, area.id, role.id, t, count + 1)} className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-30" aria-label="More">
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            {q && (
                              <button disabled={!editable} onClick={() => setDaysFor(q)} className="block w-full text-[11px] text-slate-500 hover:text-indigo-600">
                                {daysLabel(q.days_of_week ?? ALL_ISO_DAYS)}
                              </button>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              {editable && (
                <AddRow
                  areas={areas}
                  roles={roles}
                  onAdd={(wing, role) => setExtraRows(prev => [...prev, { house: h.id, wing, role }])}
                />
              )}
            </Card>
          );
        })}
      </div>

      {daysFor && (
        <DaysModal
          req={daysFor}
          onClose={() => setDaysFor(null)}
          onSave={async days => {
            await run(() => db.update('staffing_requirements', daysFor.id, { days_of_week: days }));
            setDaysFor(null);
          }}
        />
      )}
    </div>
  );
}

function AddRow({ areas, roles, onAdd }) {
  const [wing, setWing] = useState(areas[0]?.id ?? WHOLE);
  const [role, setRole] = useState(roles[0]?.id ?? '');
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-3 text-sm">
      <span className="text-slate-500">Add a row:</span>
      <select className={inlineSelectClass} value={wing} onChange={e => setWing(e.target.value)} aria-label="Wing">
        {areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
      <select className={inlineSelectClass} value={role} onChange={e => setRole(e.target.value)} aria-label="Role">
        {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
      <Button size="sm" variant="secondary" onClick={() => onAdd(wing, role)}>Add</Button>
    </div>
  );
}

function DaysModal({ req, onSave, onClose }) {
  const [days, setDays] = useState(req.days_of_week ?? ALL_ISO_DAYS);
  const toggle = i => setDays(d => (d.includes(i) ? d.filter(x => x !== i) : [...d, i].sort((a, b) => a - b)));
  return (
    <Modal title="Days this shift is needed" onClose={onClose} width="max-w-sm">
      <div className="grid grid-cols-7 gap-1.5">
        {DAY_NAMES.map((n, i) => (
          <button key={n} type="button" onClick={() => toggle(i + 1)}
            className={`rounded-lg py-2 text-xs font-semibold ${days.includes(i + 1) ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
            {n}
          </button>
        ))}
      </div>
      <div className="mt-3 flex gap-3 text-xs">
        <button className="text-indigo-600 hover:underline" onClick={() => setDays(ALL_ISO_DAYS)}>Every day</button>
        <button className="text-indigo-600 hover:underline" onClick={() => setDays([1, 2, 3, 4, 5])}>Mon–Fri</button>
        <button className="text-indigo-600 hover:underline" onClick={() => setDays([6, 7])}>Weekends</button>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button disabled={!days.length} onClick={() => onSave(days)}>Save</Button>
      </div>
    </Modal>
  );
}
