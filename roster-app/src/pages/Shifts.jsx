import { useState } from 'react';
import { Plus, Pencil, Zap } from 'lucide-react';
import { useOrg } from '../context/OrgContext';
import { Button, Card, Field, Modal, PageHeader, ErrorNote, ConfirmDelete, RoleDot, inputClass } from '../components/ui';
import { hhmm, shortTime, shiftMinutes, toMinutes, isOvernight } from '../lib/roster';

const COLOURS = ['#7c3aed', '#0891b2', '#059669', '#d97706', '#dc2626', '#db2777', '#4f46e5', '#65a30d', '#f59e0b', '#3b82f6'];
const PRESET = [
  ['7-3', '07:00', '15:00', '#f59e0b'],
  ['3-10', '15:00', '22:00', '#3b82f6'],
  ['10-7', '22:00', '07:00', '#6366f1'],
];

export default function Shifts() {
  const { db, roles, shift_templates: templates, staff_roles, reload, isAdmin } = useOrg();
  const [editRole, setEditRole] = useState(null);
  const [editTpl, setEditTpl] = useState(null);
  const [error, setError] = useState(null);

  const run = async (fn, tables) => {
    try {
      await fn();
      setError(null);
      await reload(tables);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  };

  const missingPresets = PRESET.filter(([name]) => !templates.some(t => t.name === name));
  const sortedTemplates = [...templates].sort((a, b) => toMinutes(a.start_time) - toMinutes(b.start_time) || a.name.localeCompare(b.name));
  const sortedRoles = [...roles].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Shifts & roles"
        description={`Shift times and job roles are set once for the whole organisation and reused by every house.${isAdmin ? '' : ' Only organisation admins can change them.'}`}
      />
      <ErrorNote>{error}</ErrorNote>

      <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
        <Card>
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="font-semibold">Shift templates</h2>
            {isAdmin && (
              <Button size="sm" variant="secondary" onClick={() => setEditTpl({ name: '', start_time: '07:00', end_time: '15:00', break_minutes: 0, colour: COLOURS[templates.length % COLOURS.length] })}>
                <Plus className="h-3.5 w-3.5" /> Add shift
              </Button>
            )}
          </div>
          <ul className="divide-y divide-slate-100">
            {sortedTemplates.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-500">No shifts yet.</li>}
            {sortedTemplates.map(t => (
              <li key={t.id} className={`flex items-center gap-3 px-4 py-2.5 text-sm ${t.active === false ? 'opacity-50' : ''}`}>
                <RoleDot color={t.colour ?? '#94a3b8'} className="h-3 w-3" />
                <span className="w-16 font-semibold">{t.name}</span>
                <span className="flex-1 text-slate-600">
                  {hhmm(t.start_time)} – {hhmm(t.end_time)}
                  <span className="ml-2 text-xs text-slate-400">
                    {(shiftMinutes(t) - (t.break_minutes ?? 0)) / 60}h paid{t.break_minutes ? `, ${t.break_minutes} min break` : ''}{isOvernight(t) ? ', overnight' : ''}
                  </span>
                </span>
                {isAdmin && (
                  <span className="inline-flex items-center">
                    <button onClick={() => setEditTpl(t)} className="rounded p-1 text-slate-400 hover:text-slate-600" aria-label="Edit shift">
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <ConfirmDelete onConfirm={() => run(() => db.remove('shift_templates', t.id), 'shift_templates')} />
                  </span>
                )}
              </li>
            ))}
          </ul>
          {isAdmin && missingPresets.length > 0 && (
            <div className="border-t border-slate-100 px-4 py-3">
              <Button size="sm" variant="ghost" onClick={() => run(() => db.insert('shift_templates', missingPresets.map(([name, s, e, colour]) => ({
                name, start_time: s, end_time: e, colour, break_minutes: 0,
              }))), 'shift_templates')}>
                <Zap className="h-3.5 w-3.5" /> Add {missingPresets.map(p => p[0]).join(', ')}
              </Button>
            </div>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="font-semibold">Roles</h2>
            {isAdmin && (
              <Button size="sm" variant="secondary" onClick={() => setEditRole({ name: '', colour: COLOURS[roles.length % COLOURS.length] })}>
                <Plus className="h-3.5 w-3.5" /> Add role
              </Button>
            )}
          </div>
          <ul className="divide-y divide-slate-100">
            {sortedRoles.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-500">No roles yet. Add RN, Carer and so on.</li>}
            {sortedRoles.map(r => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <RoleDot color={r.colour ?? '#94a3b8'} className="h-3 w-3" />
                <span className="flex-1 font-medium">{r.name}</span>
                <span className="text-xs text-slate-400">{staff_roles.filter(s => s.role_id === r.id).length} people</span>
                {isAdmin && (
                  <span className="inline-flex items-center">
                    <button onClick={() => setEditRole(r)} className="rounded p-1 text-slate-400 hover:text-slate-600" aria-label="Edit role">
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <ConfirmDelete onConfirm={() => run(() => db.remove('roles', r.id), ['roles', 'staff_roles'])} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {editRole && (
        <Modal title={editRole.id ? 'Edit role' : 'New role'} onClose={() => setEditRole(null)}>
          <RoleForm
            role={editRole}
            onCancel={() => setEditRole(null)}
            onSave={async r => {
              const fields = { name: r.name.trim(), colour: r.colour };
              if (await run(() => (r.id ? db.update('roles', r.id, fields) : db.insert('roles', fields)), 'roles')) setEditRole(null);
            }}
          />
        </Modal>
      )}
      {editTpl && (
        <Modal title={editTpl.id ? 'Edit shift' : 'New shift'} onClose={() => setEditTpl(null)}>
          <TemplateForm
            tpl={editTpl}
            onCancel={() => setEditTpl(null)}
            onSave={async t => {
              const fields = {
                name: t.name.trim(), start_time: t.start_time, end_time: t.end_time,
                break_minutes: Number(t.break_minutes) || 0, colour: t.colour, active: t.active !== false,
              };
              if (await run(() => (t.id ? db.update('shift_templates', t.id, fields) : db.insert('shift_templates', fields)), 'shift_templates')) setEditTpl(null);
            }}
          />
        </Modal>
      )}
    </div>
  );
}

function ColourPicker({ value, onChange }) {
  return (
    <div className="flex flex-wrap gap-2">
      {COLOURS.map(c => (
        <button type="button" key={c} onClick={() => onChange(c)}
          className={`h-7 w-7 rounded-full ring-offset-2 ${value === c ? 'ring-2 ring-slate-800' : ''}`}
          style={{ background: c }} aria-label={c} />
      ))}
    </div>
  );
}

function RoleForm({ role, onSave, onCancel }) {
  const [r, setR] = useState(role);
  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); onSave(r); }}>
      <Field label="Role name"><input className={inputClass} value={r.name} onChange={e => setR({ ...r, name: e.target.value })} required autoFocus /></Field>
      <Field label="Colour"><ColourPicker value={r.colour} onChange={colour => setR({ ...r, colour })} /></Field>
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button>Save</Button>
      </div>
    </form>
  );
}

function TemplateForm({ tpl, onSave, onCancel }) {
  const [t, setT] = useState({ ...tpl, start_time: hhmm(tpl.start_time), end_time: hhmm(tpl.end_time) });
  const set = k => e => setT({ ...t, [k]: e.target.value });
  const overnight = t.start_time && t.end_time && isOvernight(t);
  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); onSave(t); }}>
      <Field label="Shift name" hint={`For example ${shortTime(t.start_time || '07:00')}-${shortTime(t.end_time || '15:00')}, AM or Night.`}>
        <input className={inputClass} value={t.name} onChange={set('name')} required autoFocus />
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Starts"><input type="time" className={inputClass} value={t.start_time} onChange={set('start_time')} required /></Field>
        <Field label="Ends" hint={overnight ? 'Ends the next morning.' : undefined}>
          <input type="time" className={inputClass} value={t.end_time} onChange={set('end_time')} required />
        </Field>
        <Field label="Break (min)"><input type="number" min="0" className={inputClass} value={t.break_minutes ?? 0} onChange={set('break_minutes')} /></Field>
      </div>
      <Field label="Colour"><ColourPicker value={t.colour} onChange={colour => setT({ ...t, colour })} /></Field>
      {t.id && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={t.active !== false} onChange={e => setT({ ...t, active: e.target.checked })} />
          Active (offered when setting coverage)
        </label>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button>Save</Button>
      </div>
    </form>
  );
}
