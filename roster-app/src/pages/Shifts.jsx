import { useState } from 'react';
import { Plus, Pencil, Zap } from 'lucide-react';
import { useOrg } from '../context/OrgContext';
import { Button, Card, Field, Modal, PageHeader, EmptyState, ErrorNote, ConfirmDelete, RoleDot, inputClass } from '../components/ui';
import { hhmm, shortTime, shiftMinutes, toMinutes } from '../lib/roster';

const COLORS = ['#7c3aed', '#0891b2', '#059669', '#d97706', '#dc2626', '#db2777', '#4f46e5', '#65a30d'];
const PRESET = [
  ['AM', '07:00', '15:00'],
  ['PM', '15:00', '22:00'],
  ['Night', '22:00', '07:00'],
];

export default function Shifts() {
  const { db, roles, shift_templates: templates, reload, canEdit } = useOrg();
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

  const addPreset = role => run(() => db.insert('shift_templates', PRESET.map(([name, s, e], i) => ({
    role_id: role.id, name, start_time: s, end_time: e, sort_order: i,
  }))), 'shift_templates');

  const sortedRoles = [...roles].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Shift templates"
        description="Create roles, then the shifts each role works. These are reused across every house and wing."
        actions={canEdit && (
          <Button variant="secondary" onClick={() => setEditRole({ name: '', color: COLORS[roles.length % COLORS.length] })}>
            <Plus className="h-4 w-4" /> Add role
          </Button>
        )}
      />
      <ErrorNote>{error}</ErrorNote>
      {!roles.length && <EmptyState title="No roles yet">Add a role such as Registered Nurse or Carer, then give it shifts.</EmptyState>}

      <div className="space-y-4">
        {sortedRoles.map(role => {
          const list = templates
            .filter(t => t.role_id === role.id)
            .sort((a, b) => toMinutes(a.start_time) - toMinutes(b.start_time) || a.sort_order - b.sort_order);
          return (
            <Card key={role.id}>
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <div className="flex items-center gap-2">
                  <RoleDot color={role.color} className="h-3 w-3" />
                  <h2 className="font-semibold">{role.name}</h2>
                  <span className="text-xs text-slate-400">{list.length} shift{list.length === 1 ? '' : 's'}</span>
                </div>
                {canEdit && (
                  <div className="flex items-center gap-1">
                    <button onClick={() => setEditRole(role)} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Edit role">
                      <Pencil className="h-4 w-4" />
                    </button>
                    <ConfirmDelete onConfirm={() => run(() => db.remove('roles', role.id), ['roles', 'shift_templates', 'requirements', 'staff'])} />
                  </div>
                )}
              </div>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  {list.map(t => (
                    <tr key={t.id}>
                      <td className="w-40 px-4 py-2 font-medium">{t.name}</td>
                      <td className="px-4 py-2 text-slate-600">
                        {hhmm(t.start_time)} – {hhmm(t.end_time)}
                        <span className="ml-2 text-xs text-slate-400">({shortTime(t.start_time)}-{shortTime(t.end_time)}, {shiftMinutes(t) / 60}h{toMinutes(t.end_time) <= toMinutes(t.start_time) ? ', overnight' : ''})</span>
                      </td>
                      <td className="px-4 py-2 text-right">
                        {canEdit && (
                          <span className="inline-flex items-center">
                            <button onClick={() => setEditTpl(t)} className="rounded p-1 text-slate-400 hover:text-slate-600" aria-label="Edit shift">
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <ConfirmDelete onConfirm={() => run(() => db.remove('shift_templates', t.id), ['shift_templates', 'requirements'])} />
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {canEdit && (
                <div className="flex flex-wrap gap-2 px-4 py-3">
                  <Button size="sm" variant="secondary" onClick={() => setEditTpl({ role_id: role.id, name: '', start_time: '07:00', end_time: '15:00', sort_order: list.length })}>
                    <Plus className="h-3.5 w-3.5" /> Add shift
                  </Button>
                  {list.length === 0 && (
                    <Button size="sm" variant="ghost" onClick={() => addPreset(role)}>
                      <Zap className="h-3.5 w-3.5" /> Add 7–3, 3–10 and 10–7
                    </Button>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {editRole && (
        <Modal title={editRole.id ? 'Edit role' : 'New role'} onClose={() => setEditRole(null)}>
          <RoleForm
            role={editRole}
            onCancel={() => setEditRole(null)}
            onSave={async r => {
              const fields = { name: r.name, color: r.color };
              if (await run(() => (r.id ? db.update('roles', r.id, fields) : db.insert('roles', fields)), 'roles')) setEditRole(null);
            }}
          />
        </Modal>
      )}
      {editTpl && (
        <Modal title={editTpl.id ? 'Edit shift' : 'New shift'} onClose={() => setEditTpl(null)}>
          <TemplateForm
            tpl={editTpl}
            roles={sortedRoles}
            onCancel={() => setEditTpl(null)}
            onSave={async t => {
              const fields = { role_id: t.role_id, name: t.name, start_time: t.start_time, end_time: t.end_time, sort_order: Number(t.sort_order) || 0 };
              if (await run(() => (t.id ? db.update('shift_templates', t.id, fields) : db.insert('shift_templates', fields)), 'shift_templates')) setEditTpl(null);
            }}
          />
        </Modal>
      )}
    </div>
  );
}

function RoleForm({ role, onSave, onCancel }) {
  const [r, setR] = useState(role);
  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); onSave(r); }}>
      <Field label="Role name"><input className={inputClass} value={r.name} onChange={e => setR({ ...r, name: e.target.value })} required autoFocus /></Field>
      <Field label="Colour">
        <div className="flex flex-wrap gap-2">
          {COLORS.map(c => (
            <button type="button" key={c} onClick={() => setR({ ...r, color: c })}
              className={`h-7 w-7 rounded-full ring-offset-2 ${r.color === c ? 'ring-2 ring-slate-800' : ''}`}
              style={{ background: c }} aria-label={c} />
          ))}
        </div>
      </Field>
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button>Save</Button>
      </div>
    </form>
  );
}

function TemplateForm({ tpl, roles, onSave, onCancel }) {
  const [t, setT] = useState({ ...tpl, start_time: hhmm(tpl.start_time), end_time: hhmm(tpl.end_time) });
  const set = k => e => setT({ ...t, [k]: e.target.value });
  const overnight = t.start_time && t.end_time && toMinutes(t.end_time) <= toMinutes(t.start_time);
  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); onSave(t); }}>
      <Field label="Role">
        <select className={inputClass} value={t.role_id} onChange={set('role_id')}>
          {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </Field>
      <Field label="Shift name" hint="For example AM, PM or Night.">
        <input className={inputClass} value={t.name} onChange={set('name')} required autoFocus />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Starts"><input type="time" className={inputClass} value={t.start_time} onChange={set('start_time')} required /></Field>
        <Field label="Ends" hint={overnight ? 'Runs overnight into the next day.' : undefined}>
          <input type="time" className={inputClass} value={t.end_time} onChange={set('end_time')} required />
        </Field>
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button>Save</Button>
      </div>
    </form>
  );
}
