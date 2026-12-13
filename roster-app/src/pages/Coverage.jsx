import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Minus, Plus } from 'lucide-react';
import { useOrg } from '../context/OrgContext';
import { Button, Card, Modal, PageHeader, EmptyState, ErrorNote, RoleDot } from '../components/ui';
import { DAY_NAMES, shortTime, toMinutes } from '../lib/roster';

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

function daysLabel(days) {
  const d = [...days].sort();
  if (d.length === 7) return 'Every day';
  if (d.join() === '0,1,2,3,4') return 'Mon–Fri';
  if (d.join() === '5,6') return 'Weekends';
  return d.map(i => DAY_NAMES[i]).join(' ');
}

export default function Coverage() {
  const { db, houses, wings, roles, shift_templates: templates, requirements, reload, canEdit } = useOrg();
  const [error, setError] = useState(null);
  const [daysFor, setDaysFor] = useState(null);

  const roleById = new Map(roles.map(r => [r.id, r]));
  const cols = [...templates].sort((a, b) =>
    (roleById.get(a.role_id)?.name ?? '').localeCompare(roleById.get(b.role_id)?.name ?? '') ||
    toMinutes(a.start_time) - toMinutes(b.start_time));
  const reqFor = (wingId, tplId) => requirements.find(r => r.wing_id === wingId && r.shift_template_id === tplId);

  const run = async fn => {
    try {
      await fn();
      setError(null);
    } catch (e) {
      setError(e.message);
    }
    await reload('requirements');
  };

  const setCount = (wing, tpl, count) => run(async () => {
    const req = reqFor(wing.id, tpl.id);
    if (count <= 0) { if (req) await db.remove('requirements', req.id); return; }
    if (req) await db.update('requirements', req.id, { required_count: count });
    else await db.insert('requirements', { wing_id: wing.id, shift_template_id: tpl.id, required_count: count, days_of_week: ALL_DAYS });
  });

  if (!houses.length || !templates.length) {
    return (
      <div className="max-w-3xl">
        <PageHeader title="Coverage" />
        <EmptyState title="Set up houses and shifts first">
          Coverage says how many people each wing needs on each shift. Add <Link className="text-indigo-600 hover:underline" to="/houses">houses and wings</Link> and <Link className="text-indigo-600 hover:underline" to="/shifts">shift templates</Link> first.
        </EmptyState>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Coverage"
        description="How many people each wing needs on each shift. These numbers become the slots on the roster; anything left unfilled shows as empty."
      />
      <ErrorNote>{error}</ErrorNote>
      <div className="space-y-5">
        {[...houses].sort((a, b) => a.sort_order - b.sort_order).map(h => {
          const hw = wings.filter(w => w.house_id === h.id).sort((a, b) => a.sort_order - b.sort_order);
          return (
            <Card key={h.id} className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50">
                    <th className="min-w-40 px-4 py-2 text-left font-semibold">{h.name}</th>
                    {cols.map(t => (
                      <th key={t.id} className="min-w-28 px-2 py-2 text-center font-normal">
                        <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-700">
                          <RoleDot color={roleById.get(t.role_id)?.color} /> {t.name}
                        </div>
                        <div className="text-xs text-slate-400">{roleById.get(t.role_id)?.name} · {shortTime(t.start_time)}–{shortTime(t.end_time)}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {hw.length === 0 && (
                    <tr><td colSpan={cols.length + 1} className="px-4 py-3 text-slate-400">No wings in this house.</td></tr>
                  )}
                  {hw.map(w => (
                    <tr key={w.id}>
                      <td className="px-4 py-2 font-medium text-slate-700">{w.name}</td>
                      {cols.map(t => {
                        const req = reqFor(w.id, t.id);
                        const count = req?.required_count ?? 0;
                        return (
                          <td key={t.id} className={`px-2 py-2 text-center ${count ? 'bg-indigo-50/50' : ''}`}>
                            <div className="inline-flex items-center gap-1">
                              <button disabled={!canEdit || !count} onClick={() => setCount(w, t, count - 1)} className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-30" aria-label="Fewer">
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className={`w-6 text-center font-semibold ${count ? 'text-slate-900' : 'text-slate-300'}`}>{count || '–'}</span>
                              <button disabled={!canEdit} onClick={() => setCount(w, t, count + 1)} className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-30" aria-label="More">
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            {req && (
                              <button disabled={!canEdit} onClick={() => setDaysFor(req)} className="block w-full text-[11px] text-slate-500 hover:text-indigo-600">
                                {daysLabel(req.days_of_week ?? ALL_DAYS)}
                              </button>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          );
        })}
      </div>

      {daysFor && (
        <DaysModal
          req={daysFor}
          onClose={() => setDaysFor(null)}
          onSave={async days => {
            await run(() => db.update('requirements', daysFor.id, { days_of_week: days }));
            setDaysFor(null);
          }}
        />
      )}
    </div>
  );
}

function DaysModal({ req, onSave, onClose }) {
  const [days, setDays] = useState(req.days_of_week ?? ALL_DAYS);
  const toggle = i => setDays(d => (d.includes(i) ? d.filter(x => x !== i) : [...d, i].sort()));
  return (
    <Modal title="Days this shift is needed" onClose={onClose} width="max-w-sm">
      <div className="grid grid-cols-7 gap-1.5">
        {DAY_NAMES.map((n, i) => (
          <button key={n} type="button" onClick={() => toggle(i)}
            className={`rounded-lg py-2 text-xs font-semibold ${days.includes(i) ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
            {n}
          </button>
        ))}
      </div>
      <div className="mt-3 flex gap-2 text-xs">
        <button className="text-indigo-600 hover:underline" onClick={() => setDays(ALL_DAYS)}>Every day</button>
        <button className="text-indigo-600 hover:underline" onClick={() => setDays([0, 1, 2, 3, 4])}>Mon–Fri</button>
        <button className="text-indigo-600 hover:underline" onClick={() => setDays([5, 6])}>Weekends</button>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button disabled={!days.length} onClick={() => onSave(days)}>Save</Button>
      </div>
    </Modal>
  );
}
