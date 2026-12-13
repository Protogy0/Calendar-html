import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Copy, Plus, X, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useOrg } from '../context/OrgContext';
import { Button, PageHeader, EmptyState, ErrorNote, RoleDot, inlineSelectClass } from '../components/ui';
import AssignModal from '../components/AssignModal';
import {
  DAY_NAMES, startOfWeek, weekDates, addDays, formatDayLabel, formatWeekRange, toISODate,
  buildGrid, planCopyWeek, shortTime, staffName,
} from '../lib/roster';

export default function Roster() {
  const org = useOrg();
  const { db, houses, wings, roles, shift_templates: templates, requirements, staff, canEdit } = org;

  const [weekStart, setWeekStart] = useState(() => startOfWeek());
  const [houseFilter, setHouseFilter] = useState('all');
  const [gapsOnly, setGapsOnly] = useState(false);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [slot, setSlot] = useState(null);

  const dates = useMemo(() => weekDates(weekStart), [weekStart]);
  const today = toISODate(new Date());

  // Load one day either side so overnight shifts are caught by the clash check.
  const loadWeek = useCallback(async () => {
    if (!db) return;
    try {
      const rows = await db.list('assignments', { gte: { date: addDays(weekStart, -1) }, lte: { date: addDays(weekStart, 7) } });
      setAssignments(rows);
      setError(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [db, weekStart]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadWeek();
  }, [loadWeek]);

  const weekAssignments = useMemo(
    () => assignments.filter(a => a.date >= dates[0] && a.date <= dates[6]),
    [assignments, dates]);

  const visibleHouses = houseFilter === 'all' ? houses : houses.filter(h => h.id === houseFilter);
  const grid = useMemo(() => buildGrid({
    houses: visibleHouses, wings, roles, templates, requirements, assignments: weekAssignments, dates,
  }), [visibleHouses, wings, roles, templates, requirements, weekAssignments, dates]);

  const staffById = useMemo(() => new Map(staff.map(s => [s.id, s])), [staff]);

  const assign = async person => {
    const { wing, template, date } = slot;
    try {
      const [row] = await db.insert('assignments', { wing_id: wing.id, shift_template_id: template.id, date, staff_id: person.id });
      setAssignments(prev => [...prev, row]);
      setSlot(null);
    } catch (e) {
      setError(e.message);
      setSlot(null);
    }
  };

  const unassign = async a => {
    setAssignments(prev => prev.filter(x => x.id !== a.id));
    try {
      await db.remove('assignments', a.id);
    } catch (e) {
      setError(e.message);
      loadWeek();
    }
  };

  const copyLastWeek = async () => {
    setNotice(null);
    try {
      const previous = await db.list('assignments', { gte: { date: addDays(weekStart, -7) }, lte: { date: addDays(weekStart, -1) } });
      const plan = planCopyWeek({ previous, current: weekAssignments, requirements });
      if (plan.length) await db.insert('assignments', plan);
      setNotice(plan.length
        ? `Copied ${plan.length} shift${plan.length === 1 ? '' : 's'} from last week.`
        : 'Nothing to copy: last week had no shifts that fit this week’s empty slots.');
      loadWeek();
    } catch (e) {
      setError(e.message);
    }
  };

  const setupMissing = !houses.length ? 'houses' : !templates.length ? 'shifts' : !requirements.length ? 'coverage' : null;
  const { totals } = grid;
  const pct = totals.required ? Math.round((totals.filled / totals.required) * 100) : 0;

  return (
    <div>
      <PageHeader
        title="Roster"
        description={formatWeekRange(weekStart)}
        actions={
          <>
            <div className="flex items-center rounded-lg border border-slate-300 bg-white">
              <button onClick={() => setWeekStart(addDays(weekStart, -7))} className="rounded-l-lg px-2 py-2 text-slate-600 hover:bg-slate-50" aria-label="Previous week">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button onClick={() => setWeekStart(startOfWeek())} className="border-x border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                This week
              </button>
              <button onClick={() => setWeekStart(addDays(weekStart, 7))} className="rounded-r-lg px-2 py-2 text-slate-600 hover:bg-slate-50" aria-label="Next week">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <select className={inlineSelectClass} value={houseFilter} onChange={e => setHouseFilter(e.target.value)} aria-label="House">
              <option value="all">All houses</option>
              {houses.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
            <label className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700">
              <input type="checkbox" checked={gapsOnly} onChange={e => setGapsOnly(e.target.checked)} />
              Gaps only
            </label>
            {canEdit && (
              <Button variant="secondary" onClick={copyLastWeek} title="Fill empty slots with last week's people">
                <Copy className="h-4 w-4" /> Copy last week
              </Button>
            )}
          </>
        }
      />

      <ErrorNote>{error || org.error}</ErrorNote>
      {notice && <div className="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">{notice}</div>}

      {setupMissing ? (
        <SetupPrompt missing={setupMissing} />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <SummaryPill tone={totals.empty ? 'red' : 'green'}>
              {totals.empty
                ? <><AlertTriangle className="h-4 w-4" /> {totals.empty} empty slot{totals.empty === 1 ? '' : 's'} this week</>
                : <><CheckCircle2 className="h-4 w-4" /> Every slot is filled</>}
            </SummaryPill>
            <span className="text-sm text-slate-500">{totals.filled} of {totals.required} filled ({pct}%)</span>
            <Legend />
          </div>

          <div className="overflow-auto rounded-xl border border-slate-200 bg-white" style={{ maxHeight: 'calc(100vh - 220px)' }}>
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th className="sticky left-0 top-0 z-30 min-w-52 border-b border-r border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Shift
                  </th>
                  {dates.map((d, i) => {
                    const t = grid.dayTotals[i];
                    return (
                      <th key={d} className={`sticky top-0 z-20 min-w-36 border-b border-slate-200 px-2 py-2 text-left font-normal ${d === today ? 'bg-indigo-50' : 'bg-slate-50'}`}>
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className={`text-xs font-semibold uppercase tracking-wide ${d === today ? 'text-indigo-700' : 'text-slate-500'}`}>{DAY_NAMES[i]}</div>
                            <div className="text-sm font-medium text-slate-800">{formatDayLabel(d)}</div>
                          </div>
                          {t.required > 0 && (t.empty
                            ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">{t.empty} empty</span>
                            : <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">Full</span>)}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {loading && (
                  <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-400">Loading roster…</td></tr>
                )}
                {!loading && grid.houses.map(({ house, wings: wingRows, empty }) => {
                  if (gapsOnly && !empty) return null;
                  return (
                    <HouseBlock
                      key={house.id}
                      house={house}
                      empty={empty}
                      wingRows={wingRows}
                      gapsOnly={gapsOnly}
                      staffById={staffById}
                      today={today}
                      canEdit={canEdit}
                      onOpen={setSlot}
                      onRemove={unassign}
                    />
                  );
                })}
                {!loading && gapsOnly && totals.empty === 0 && (
                  <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-500">No gaps this week.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {slot && (
        <AssignModal
          slot={slot}
          staff={staff}
          roles={roles}
          houses={houses}
          templates={templates}
          wings={wings}
          assignments={assignments}
          weekAssignments={weekAssignments}
          onAssign={assign}
          onClose={() => setSlot(null)}
        />
      )}
    </div>
  );
}

function HouseBlock({ house, empty, wingRows, gapsOnly, staffById, today, canEdit, onOpen, onRemove }) {
  return (
    <>
      <tr>
        <td colSpan={8} className="border-b border-slate-200 bg-slate-800 px-3 py-2 text-white">
          <div className="sticky left-3 inline-flex items-center gap-3">
            <span className="font-semibold">{house.name}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${empty ? 'bg-red-500 text-white' : 'bg-emerald-500 text-white'}`}>
              {empty ? `${empty} empty` : 'All filled'}
            </span>
          </div>
        </td>
      </tr>
      {wingRows.length === 0 && (
        <tr><td colSpan={8} className="border-b border-slate-200 px-3 py-3 text-slate-500">No wings yet. <Link to="/houses" className="text-indigo-600 hover:underline">Add one</Link>.</td></tr>
      )}
      {wingRows.map(({ wing, rows, empty: wingEmpty }) => {
        if (gapsOnly && !wingEmpty) return null;
        return (
          <WingBlock key={wing.id} {...{ house, wing, rows, wingEmpty, gapsOnly, staffById, today, canEdit, onOpen, onRemove }} />
        );
      })}
    </>
  );
}

function WingBlock({ house, wing, rows, wingEmpty, gapsOnly, staffById, today, canEdit, onOpen, onRemove }) {
  return (
    <>
      <tr>
        <td colSpan={8} className="border-b border-slate-200 bg-slate-100 px-3 py-1.5">
          <div className="sticky left-3 inline-block">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">{wing.name}</span>
            {wingEmpty > 0 && <span className="ml-2 text-xs font-medium text-red-600">{wingEmpty} empty</span>}
          </div>
        </td>
      </tr>
      {rows.length === 0 && (
        <tr><td colSpan={8} className="border-b border-slate-200 px-3 py-3 text-slate-500">No shifts allocated to this wing. <Link to="/coverage" className="text-indigo-600 hover:underline">Set coverage</Link>.</td></tr>
      )}
      {rows.map(row => {
        const rowEmpty = row.cells.reduce((n, c) => n + c.empty, 0);
        if (gapsOnly && !rowEmpty) return null;
        return (
          <tr key={row.requirement.id} className="align-top">
            <td className="sticky left-0 z-10 border-b border-r border-slate-200 bg-white px-3 py-2">
              <div className="flex items-center gap-2">
                <RoleDot color={row.role?.color} />
                <span className="font-medium text-slate-800">{row.template.name}</span>
                <span className="text-slate-500">{shortTime(row.template.start_time)}–{shortTime(row.template.end_time)}</span>
              </div>
              <div className="mt-0.5 pl-4.5 text-xs text-slate-500">{row.role?.name} · needs {row.requirement.required_count}</div>
            </td>
            {row.cells.map(cell => (
              <Cell
                key={cell.date}
                cell={cell}
                isToday={cell.date === today}
                staffById={staffById}
                canEdit={canEdit}
                roleColor={row.role?.color}
                onOpen={() => onOpen({ house, wing, template: row.template, role: row.role, date: cell.date, cell })}
                onRemove={onRemove}
              />
            ))}
          </tr>
        );
      })}
    </>
  );
}

function Cell({ cell, isToday, staffById, canEdit, roleColor, onOpen, onRemove }) {
  if (!cell.active) {
    return (
      <td className="off-day border-b border-slate-200 px-2 py-2 text-center text-xs text-slate-400">
        {cell.assigned.length ? cell.assigned.map(a => staffName(staffById.get(a.staff_id))).join(', ') : 'Not needed'}
      </td>
    );
  }
  const over = cell.assigned.length - cell.required;
  const tone = cell.empty ? 'bg-red-50/60' : over > 0 ? 'bg-amber-50' : 'bg-emerald-50/50';
  return (
    <td className={`border-b border-slate-200 px-1.5 py-1.5 ${tone} ${isToday ? 'ring-1 ring-inset ring-indigo-200' : ''}`}>
      <div className="space-y-1">
        {cell.assigned.map(a => {
          const s = staffById.get(a.staff_id);
          return (
            <div key={a.id} className="group flex items-center justify-between gap-1 rounded-md border border-slate-200 border-l-4 bg-white px-2 py-1 text-xs shadow-sm" style={{ borderLeftColor: roleColor }}>
              <span className="truncate font-medium text-slate-700" title={staffName(s)}>
                {s ? `${s.first_name} ${s.last_name[0]}.` : 'Removed staff'}
              </span>
              {canEdit && (
                <button onClick={() => onRemove(a)} className="rounded text-slate-300 opacity-0 hover:text-red-600 group-hover:opacity-100 focus:opacity-100" aria-label={`Remove ${staffName(s)}`}>
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}
        {Array.from({ length: cell.empty }, (_, i) => (
          <button
            key={i}
            onClick={canEdit ? onOpen : undefined}
            disabled={!canEdit}
            className="flex w-full items-center gap-1 rounded-md border-2 border-dashed border-red-300 bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-600 hover:border-red-400 hover:bg-red-100 disabled:cursor-default"
          >
            <Plus className="h-3.5 w-3.5" /> Empty
          </button>
        ))}
        {over > 0 && <div className="text-[11px] font-medium text-amber-700">{over} over what is needed</div>}
        {cell.empty === 0 && canEdit && (
          <button onClick={onOpen} className="w-full rounded px-2 text-left text-[11px] text-slate-400 hover:text-indigo-600">
            + add extra
          </button>
        )}
      </div>
    </td>
  );
}

function SummaryPill({ tone, children }) {
  const tones = { red: 'bg-red-100 text-red-800', green: 'bg-emerald-100 text-emerald-800' };
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${tones[tone]}`}>{children}</span>;
}

function Legend() {
  return (
    <div className="ml-auto hidden items-center gap-4 text-xs text-slate-500 md:flex">
      <span className="flex items-center gap-1.5"><span className="h-3 w-5 rounded border-2 border-dashed border-red-300 bg-red-50" /> Empty slot</span>
      <span className="flex items-center gap-1.5"><span className="h-3 w-5 rounded bg-emerald-100" /> Filled</span>
      <span className="flex items-center gap-1.5"><span className="h-3 w-5 rounded bg-amber-100" /> Over</span>
      <span className="flex items-center gap-1.5"><span className="off-day h-3 w-5 rounded border border-slate-200" /> Not needed</span>
    </div>
  );
}

function SetupPrompt({ missing }) {
  const steps = {
    houses: ['Add your first house and its wings', '/houses', 'Go to Houses & wings'],
    shifts: ['Create shift templates, like AM 7–3 for carers', '/shifts', 'Go to Shift templates'],
    coverage: ['Say which shifts each wing needs, and how many people', '/coverage', 'Go to Coverage'],
  };
  const [text, to, label] = steps[missing];
  return (
    <EmptyState title="Finish setting up to see the roster">
      <p>{text}.</p>
      <Link to={to} className="mt-3 inline-block font-medium text-indigo-600 hover:underline">{label} →</Link>
    </EmptyState>
  );
}
