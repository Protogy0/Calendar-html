import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Copy, Plus, X, AlertTriangle, CheckCircle2, Wand2 } from 'lucide-react';
import { useOrg } from '../context/OrgContext';
import { Button, PageHeader, EmptyState, ErrorNote, RoleDot, inlineSelectClass } from '../components/ui';
import AssignModal from '../components/AssignModal';
import {
  DAY_NAMES, startOfWeek, weekDates, addDays, formatDayLabel, formatWeekRange, toISODate,
  buildGrid, planCopyWeek, shiftLabel, shortName,
} from '../lib/roster';

export default function Roster() {
  const org = useOrg();
  const { db, houses, wings, roles, shift_templates: templates, staffing_requirements: reqs, people, canManageHouse, managesAny, userId } = org;

  const [weekStart, setWeekStart] = useState(() => startOfWeek());
  const [houseFilter, setHouseFilter] = useState('all');
  const [gapsOnly, setGapsOnly] = useState(false);
  const [board, setBoard] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [target, setTarget] = useState(null);

  const dates = useMemo(() => weekDates(weekStart), [weekStart]);
  const weekEnd = dates[6];
  const today = toISODate(new Date());

  // One day either side too, so overnight shifts are caught by the clash check.
  const loadWeek = useCallback(async () => {
    if (!db) return;
    try {
      setBoard(await db.list('roster_board', { gte: { shift_date: addDays(weekStart, -1) }, lte: { shift_date: addDays(weekStart, 7) } }));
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

  const weekBoard = useMemo(() => board.filter(s => s.shift_date >= weekStart && s.shift_date <= weekEnd), [board, weekStart, weekEnd]);
  const visibleHouses = useMemo(() => (houseFilter === 'all' ? houses : houses.filter(h => h.id === houseFilter)), [houses, houseFilter]);
  const grid = useMemo(() => buildGrid({ houses: visibleHouses, wings, roles, templates, board: weekBoard, dates }),
    [visibleHouses, wings, roles, templates, weekBoard, dates]);

  const housesWithReqs = new Set(reqs.map(q => q.house_id));
  const generatable = visibleHouses.filter(h => housesWithReqs.has(h.id) && canManageHouse(h.id));

  const generate = async (list = generatable) => {
    setBusy(true);
    setNotice(null);
    try {
      let made = 0;
      for (const h of list) made += await db.rpc('generate_slots', { p_house: h.id, p_from: weekStart, p_to: weekEnd });
      setNotice(made ? `Created ${made} slot${made === 1 ? '' : 's'} from coverage.` : 'This week already has every slot coverage asks for.');
      await loadWeek();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const assign = async person => {
    try {
      await db.insert('shift_assignments', { slot_id: target.slot.slot_id, user_id: person.user_id, assigned_by: userId });
      setTarget(null);
      await loadWeek();
    } catch (e) {
      setError(e.message);
      setTarget(null);
    }
  };

  // Assignments are cancelled rather than deleted so the history stays.
  const unassign = async seat => {
    setBoard(prev => prev.map(s => (s.slot_id === seat.slot_id ? { ...s, user_id: null, full_name: null, assignment_id: null, is_empty: true } : s)));
    try {
      await db.update('shift_assignments', seat.assignment_id, { status: 'cancelled' });
    } catch (e) {
      setError(e.message);
    }
    loadWeek();
  };

  const copyLastWeek = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const previous = await db.list('roster_board', { gte: { shift_date: addDays(weekStart, -7) }, lte: { shift_date: addDays(weekStart, -1) } });
      const allowed = new Set(houses.filter(h => canManageHouse(h.id)).map(h => h.id));
      const plan = planCopyWeek({
        previous: previous.filter(s => allowed.has(s.house_id)),
        current: board.filter(s => allowed.has(s.house_id)),
      });
      let copied = 0; let skipped = 0;
      for (const p of plan) {
        try {
          await db.insert('shift_assignments', { ...p, assigned_by: userId });
          copied++;
        } catch {
          skipped++;
        }
      }
      setNotice(plan.length
        ? `Copied ${copied} shift${copied === 1 ? '' : 's'} from last week${skipped ? `; ${skipped} skipped because of clashes` : ''}.`
        : weekBoard.length
          ? 'Nothing to copy: last week had nobody who fits this week’s empty slots.'
          : 'Generate this week’s slots first, then copy last week into them.');
      await loadWeek();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const setupMissing = !houses.length ? 'houses' : !templates.length || !roles.length ? 'shifts' : !reqs.length ? 'coverage' : null;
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
            {managesAny && (
              <>
                <Button variant="secondary" disabled={busy || !generatable.length} onClick={() => generate()} title="Create this week's slots from coverage. Safe to press again.">
                  <Wand2 className="h-4 w-4" /> Generate week
                </Button>
                <Button variant="secondary" disabled={busy} onClick={copyLastWeek} title="Fill empty slots with last week's people">
                  <Copy className="h-4 w-4" /> Copy last week
                </Button>
              </>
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
            {totals.required > 0 ? (
              <>
                <SummaryPill tone={totals.empty ? 'red' : 'green'}>
                  {totals.empty
                    ? <><AlertTriangle className="h-4 w-4" /> {totals.empty} empty slot{totals.empty === 1 ? '' : 's'} this week</>
                    : <><CheckCircle2 className="h-4 w-4" /> Every slot is filled</>}
                </SummaryPill>
                <span className="text-sm text-slate-500">{totals.filled} of {totals.required} filled ({pct}%)</span>
              </>
            ) : !loading && (
              <span className="text-sm text-slate-500">No slots for this week yet.</span>
            )}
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
                {loading && <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-400">Loading roster…</td></tr>}
                {!loading && grid.houses.map(h => {
                  if (gapsOnly && !h.empty) return null;
                  const editable = canManageHouse(h.house.id);
                  return (
                    <HouseBlock
                      key={h.house.id}
                      {...h}
                      gapsOnly={gapsOnly}
                      today={today}
                      editable={editable}
                      canGenerate={editable && housesWithReqs.has(h.house.id)}
                      busy={busy}
                      onGenerate={() => generate([h.house])}
                      onOpen={setTarget}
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

      {target && (
        <AssignModal
          target={target}
          people={people}
          roles={roles}
          houses={houses}
          board={board}
          weekBoard={weekBoard}
          onAssign={assign}
          onClose={() => setTarget(null)}
        />
      )}
    </div>
  );
}

function HouseBlock({ house, wings: wingRows, empty, required, gapsOnly, today, editable, canGenerate, busy, onGenerate, onOpen, onRemove }) {
  return (
    <>
      <tr>
        <td colSpan={8} className="border-b border-slate-200 bg-slate-800 px-3 py-2 text-white">
          <div className="sticky left-3 inline-flex items-center gap-3">
            <span className="font-semibold">{house.name}</span>
            {required > 0 && (
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold text-white ${empty ? 'bg-red-500' : 'bg-emerald-500'}`}>
                {empty ? `${empty} empty` : 'All filled'}
              </span>
            )}
          </div>
        </td>
      </tr>
      {required === 0 && (
        <tr>
          <td colSpan={8} className="border-b border-slate-200 px-3 py-4 text-slate-500">
            <div className="sticky left-3 inline-flex items-center gap-3">
              No slots for this week yet.
              {canGenerate ? (
                <Button size="sm" disabled={busy} onClick={onGenerate}><Wand2 className="h-3.5 w-3.5" /> Generate from coverage</Button>
              ) : editable ? (
                <Link to="/coverage" className="text-indigo-600 hover:underline">Set coverage first</Link>
              ) : null}
            </div>
          </td>
        </tr>
      )}
      {wingRows.map(({ wing, rows, empty: wingEmpty }) => {
        if (!rows.length || (gapsOnly && !wingEmpty)) return null;
        return (
          <WingBlock key={wing.id} {...{ house, wing, rows, wingEmpty, gapsOnly, today, editable, onOpen, onRemove }} />
        );
      })}
    </>
  );
}

function WingBlock({ house, wing, rows, wingEmpty, gapsOnly, today, editable, onOpen, onRemove }) {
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
      {rows.map(row => {
        const rowEmpty = row.cells.reduce((n, c) => n + c.empty, 0);
        if (gapsOnly && !rowEmpty) return null;
        return (
          <tr key={row.key} className="align-top">
            <td className="sticky left-0 z-10 border-b border-r border-slate-200 bg-white px-3 py-2">
              <div className="flex items-center gap-2">
                <RoleDot color={row.role?.colour ?? '#94a3b8'} />
                <span className="font-medium text-slate-800">{row.role?.name}</span>
              </div>
              <div className="mt-0.5 pl-4.5 text-xs text-slate-500">
                {row.template ? <><span className="font-medium text-slate-700">{row.template.name}</span> · {shiftLabel(row.template)}</> : 'One-off shift'}
              </div>
            </td>
            {row.cells.map(cell => (
              <Cell
                key={cell.date}
                cell={cell}
                isToday={cell.date === today}
                editable={editable}
                roleColour={row.role?.colour}
                onOpen={slot => onOpen({ house, wing, template: row.template, role: row.role, slot, cell })}
                onRemove={onRemove}
              />
            ))}
          </tr>
        );
      })}
    </>
  );
}

function Cell({ cell, isToday, editable, roleColour, onOpen, onRemove }) {
  if (!cell.required) {
    return <td className="off-day border-b border-slate-200 px-2 py-2 text-center text-xs text-slate-400">Not needed</td>;
  }
  const tone = cell.empty ? 'bg-red-50/60' : 'bg-emerald-50/50';
  return (
    <td className={`border-b border-slate-200 px-1.5 py-1.5 ${tone} ${isToday ? 'ring-1 ring-inset ring-indigo-200' : ''}`}>
      <div className="space-y-1">
        {cell.seats.map(seat => (seat.is_empty ? (
          <button
            key={seat.slot_id}
            onClick={editable ? () => onOpen(seat) : undefined}
            disabled={!editable}
            className="flex w-full items-center gap-1 rounded-md border-2 border-dashed border-red-300 bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-600 hover:border-red-400 hover:bg-red-100 disabled:cursor-default"
          >
            <Plus className="h-3.5 w-3.5" /> Empty
          </button>
        ) : (
          <div key={seat.slot_id} className="group flex items-center justify-between gap-1 rounded-md border border-l-4 border-slate-200 bg-white px-2 py-1 text-xs shadow-sm" style={{ borderLeftColor: roleColour ?? '#94a3b8' }}>
            <span className="truncate font-medium text-slate-700" title={seat.full_name ?? ''}>{shortName(seat.full_name)}</span>
            {editable && (
              <button onClick={() => onRemove(seat)} className="rounded text-slate-300 opacity-0 hover:text-red-600 focus:opacity-100 group-hover:opacity-100" aria-label={`Remove ${seat.full_name}`}>
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )))}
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
      <span className="flex items-center gap-1.5"><span className="off-day h-3 w-5 rounded border border-slate-200" /> Not needed</span>
    </div>
  );
}

function SetupPrompt({ missing }) {
  const steps = {
    houses: ['Add your first house and its wings', '/houses', 'Go to Houses & wings'],
    shifts: ['Create shift times like 7-3, 3-10 and 10-7, and roles like RN and Carer', '/shifts', 'Go to Shifts & roles'],
    coverage: ['Say how many of each role each wing needs on each shift', '/coverage', 'Go to Coverage'],
  };
  const [text, to, label] = steps[missing];
  return (
    <EmptyState title="Finish setting up to see the roster">
      <p>{text}.</p>
      <Link to={to} className="mt-3 inline-block font-medium text-indigo-600 hover:underline">{label} →</Link>
    </EmptyState>
  );
}
