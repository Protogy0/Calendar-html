import { useState } from 'react';
import { Plus, Pencil, Search } from 'lucide-react';
import { useOrg } from '../context/OrgContext';
import { Button, Card, Field, Modal, PageHeader, EmptyState, ErrorNote, ConfirmDelete, RoleDot, inputClass, inlineSelectClass } from '../components/ui';
import { staffName } from '../lib/roster';

export default function Staff() {
  const { db, staff, roles, houses, reload, canEdit } = useOrg();
  const [editing, setEditing] = useState(null);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [houseFilter, setHouseFilter] = useState('all');
  const [error, setError] = useState(null);

  const roleById = new Map(roles.map(r => [r.id, r]));
  const houseById = new Map(houses.map(h => [h.id, h]));

  const list = staff
    .filter(s => roleFilter === 'all' || s.role_id === roleFilter)
    .filter(s => houseFilter === 'all' || s.home_house_id === houseFilter)
    .filter(s => !query || `${staffName(s)} ${s.email ?? ''}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (a.active === b.active ? 0 : a.active ? -1 : 1) || a.last_name.localeCompare(b.last_name));

  const run = async fn => {
    try {
      await fn();
      setError(null);
      await reload('staff');
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  };

  const blank = { first_name: '', last_name: '', role_id: roles[0]?.id ?? '', home_house_id: houses[0]?.id ?? '', email: '', phone: '', active: true };

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Staff"
        description={`${staff.filter(s => s.active).length} active staff`}
        actions={canEdit && <Button onClick={() => setEditing(blank)}><Plus className="h-4 w-4" /> Add staff</Button>}
      />
      <ErrorNote>{error}</ErrorNote>
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input className={`${inputClass} pl-9`} placeholder="Search name or email" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <select className={inlineSelectClass} value={roleFilter} onChange={e => setRoleFilter(e.target.value)} aria-label="Role">
          <option value="all">All roles</option>
          {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <select className={inlineSelectClass} value={houseFilter} onChange={e => setHouseFilter(e.target.value)} aria-label="Home house">
          <option value="all">All houses</option>
          {houses.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
        </select>
      </div>

      {!staff.length ? (
        <EmptyState title="No staff yet">Add the people you roster. Give each a role so the roster can suggest the right people for each shift.</EmptyState>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2 font-semibold">Name</th>
                <th className="px-4 py-2 font-semibold">Role</th>
                <th className="px-4 py-2 font-semibold">Home house</th>
                <th className="px-4 py-2 font-semibold">Contact</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map(s => {
                const r = roleById.get(s.role_id);
                return (
                  <tr key={s.id} className={s.active ? '' : 'text-slate-400'}>
                    <td className="px-4 py-2 font-medium">
                      {staffName(s)}
                      {!s.active && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs">Inactive</span>}
                    </td>
                    <td className="px-4 py-2"><span className="flex items-center gap-2"><RoleDot color={r?.color ?? '#cbd5e1'} />{r?.name ?? 'No role'}</span></td>
                    <td className="px-4 py-2">{houseById.get(s.home_house_id)?.name ?? '—'}</td>
                    <td className="px-4 py-2 text-slate-500">{[s.email, s.phone].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="px-4 py-2 text-right">
                      {canEdit && (
                        <span className="inline-flex items-center">
                          <button onClick={() => setEditing(s)} className="rounded p-1 text-slate-400 hover:text-slate-600" aria-label="Edit">
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <ConfirmDelete onConfirm={() => run(() => db.remove('staff', s.id))} />
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {list.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">No staff match.</td></tr>}
            </tbody>
          </table>
        </Card>
      )}

      {editing && (
        <Modal title={editing.id ? 'Edit staff member' : 'New staff member'} onClose={() => setEditing(null)}>
          <StaffForm
            person={editing}
            roles={roles}
            houses={houses}
            onCancel={() => setEditing(null)}
            onSave={async p => {
              const fields = {
                first_name: p.first_name.trim(), last_name: p.last_name.trim(),
                role_id: p.role_id || null, home_house_id: p.home_house_id || null,
                email: p.email || null, phone: p.phone || null, active: p.active,
              };
              if (await run(() => (p.id ? db.update('staff', p.id, fields) : db.insert('staff', fields)))) setEditing(null);
            }}
          />
        </Modal>
      )}
    </div>
  );
}

function StaffForm({ person, roles, houses, onSave, onCancel }) {
  const [p, setP] = useState(person);
  const set = k => e => setP({ ...p, [k]: e.target.value });
  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); onSave(p); }}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="First name"><input className={inputClass} value={p.first_name} onChange={set('first_name')} required autoFocus /></Field>
        <Field label="Last name"><input className={inputClass} value={p.last_name} onChange={set('last_name')} required /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Role">
          <select className={inputClass} value={p.role_id ?? ''} onChange={set('role_id')}>
            <option value="">No role</option>
            {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </Field>
        <Field label="Home house">
          <select className={inputClass} value={p.home_house_id ?? ''} onChange={set('home_house_id')}>
            <option value="">None</option>
            {houses.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Email"><input type="email" className={inputClass} value={p.email ?? ''} onChange={set('email')} /></Field>
        <Field label="Phone"><input className={inputClass} value={p.phone ?? ''} onChange={set('phone')} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={p.active} onChange={e => setP({ ...p, active: e.target.checked })} />
        Active (can be rostered)
      </label>
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button>Save</Button>
      </div>
    </form>
  );
}
