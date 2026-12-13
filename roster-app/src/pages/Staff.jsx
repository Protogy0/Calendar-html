import { useState } from 'react';
import { Plus, Pencil, Search } from 'lucide-react';
import { useOrg } from '../context/OrgContext';
import { Button, Card, Field, Modal, PageHeader, EmptyState, ErrorNote, RoleDot, inputClass, inlineSelectClass } from '../components/ui';

export default function Staff() {
  const org = useOrg();
  const { db, people, roles, houses, reload, isAdmin, canManageHouse, managesAny, orgId } = org;
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [houseFilter, setHouseFilter] = useState('all');
  const [error, setError] = useState(null);

  const roleById = new Map(roles.map(r => [r.id, r]));
  const houseById = new Map(houses.map(h => [h.id, h]));

  const list = people
    .filter(p => roleFilter === 'all' || p.role_ids.includes(roleFilter))
    .filter(p => houseFilter === 'all' || p.houses.some(h => h.house_id === houseFilter))
    .filter(p => !query || p.full_name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (a.active === b.active ? 0 : a.active ? -1 : 1) || a.full_name.localeCompare(b.full_name));

  const run = async fn => {
    try {
      await fn();
      setError(null);
      await reload(['org_members', 'staff_roles', 'house_members']);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  };

  const saveEdit = async ({ person, details, roleIds, access, orgRole, active }) => {
    const ok = await run(async () => {
      if (isAdmin && !person.has_login) {
        const changes = {
          full_name: details.full_name.trim(),
          email: details.email.trim().toLowerCase() || null,
          phone: details.phone.trim() || null,
        };
        if (changes.full_name !== person.full_name || changes.email !== person.email || changes.phone !== person.phone) {
          await db.update('profiles', person.user_id, changes);
        }
      }
      if (isAdmin) {
        const add = roleIds.filter(r => !person.role_ids.includes(r));
        const drop = person.role_ids.filter(r => !roleIds.includes(r));
        if (add.length) await db.insert('staff_roles', add.map(role_id => ({ user_id: person.user_id, role_id })));
        for (const role_id of drop) await db.remove('staff_roles', { user_id: person.user_id, role_id });
        if (person.role !== 'owner' && (orgRole !== person.role || active !== person.active)) {
          await db.update('org_members', { org_id: orgId, user_id: person.user_id }, { role: orgRole, active });
        }
      }
      for (const h of houses) {
        if (!canManageHouse(h.id)) continue;
        const was = person.houses.find(x => x.house_id === h.id)?.access ?? '';
        const now = access[h.id] ?? '';
        if (was === now) continue;
        const match = { house_id: h.id, user_id: person.user_id };
        if (!now) await db.remove('house_members', match);
        else if (!was) await db.insert('house_members', { ...match, access: now });
        else await db.update('house_members', match, { access: now });
      }
    });
    if (ok) setEditing(null);
  };

  const addPerson = async f => {
    const ok = await run(() => db.rpc('add_person', {
      p_org: orgId, p_full_name: f.name.trim(), p_email: f.email.trim() || null, p_phone: f.phone.trim() || null,
      p_house: f.house || null, p_role_ids: f.roleIds, p_org_role: f.orgRole,
    }));
    if (ok) setAdding(false);
  };

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Staff"
        description={`${people.filter(p => p.active).length} active people. Roles say which slots someone can fill; houses say where they work or manage.`}
        actions={managesAny && <Button onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add person</Button>}
      />
      <ErrorNote>{error}</ErrorNote>
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input className={`${inputClass} pl-9`} placeholder="Search by name" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <select className={inlineSelectClass} value={roleFilter} onChange={e => setRoleFilter(e.target.value)} aria-label="Role">
          <option value="all">All roles</option>
          {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <select className={inlineSelectClass} value={houseFilter} onChange={e => setHouseFilter(e.target.value)} aria-label="House">
          <option value="all">All houses</option>
          {houses.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
        </select>
      </div>

      {!people.length ? (
        <EmptyState title="No people yet">Add the people you roster.</EmptyState>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2 font-semibold">Name</th>
                <th className="px-4 py-2 font-semibold">Roles</th>
                <th className="px-4 py-2 font-semibold">Houses</th>
                <th className="px-4 py-2 font-semibold">Access</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map(p => (
                <tr key={p.user_id} className={p.active ? '' : 'text-slate-400'}>
                  <td className="px-4 py-2 font-medium">
                    {p.full_name}
                    {!p.active && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs">Inactive</span>}
                    {!p.has_login && <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-xs font-normal text-amber-700" title="Rostered without an account. They can sign up later with the same email.">No login</span>}
                    {p.email && <div className="text-xs font-normal text-slate-400">{p.email}</div>}
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex flex-wrap gap-1.5">
                      {p.role_ids.length === 0 && <span className="text-slate-400">None</span>}
                      {p.role_ids.map(id => (
                        <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-xs">
                          <RoleDot color={roleById.get(id)?.colour ?? '#94a3b8'} />{roleById.get(id)?.name}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-2 text-slate-600">
                    {p.houses.length === 0 ? <span className="text-slate-400">None</span> : p.houses.map(h => (
                      <div key={h.house_id}>
                        {houseById.get(h.house_id)?.name}
                        {h.access === 'manager' && <span className="ml-1.5 rounded bg-indigo-50 px-1.5 py-0.5 text-xs font-medium text-indigo-700">Manager</span>}
                      </div>
                    ))}
                  </td>
                  <td className="px-4 py-2 capitalize text-slate-500">{p.role}</td>
                  <td className="px-4 py-2 text-right">
                    {(isAdmin || managesAny) && (
                      <button onClick={() => setEditing(p)} className="rounded p-1 text-slate-400 hover:text-slate-600" aria-label={`Edit ${p.full_name}`}>
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {list.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">No one matches.</td></tr>}
            </tbody>
          </table>
        </Card>
      )}

      {editing && (
        <Modal title={editing.full_name} subtitle="Roles, houses and access" onClose={() => setEditing(null)}>
          <EditPerson person={editing} roles={roles} houses={houses} isAdmin={isAdmin} canManageHouse={canManageHouse}
            onCancel={() => setEditing(null)} onSave={saveEdit} />
        </Modal>
      )}
      {adding && (
        <Modal title="Add a person" onClose={() => setAdding(false)}>
          <AddPerson roles={roles} houses={houses.filter(h => canManageHouse(h.id))} isAdmin={isAdmin}
            onCancel={() => setAdding(false)} onSave={addPerson} />
        </Modal>
      )}
    </div>
  );
}

function EditPerson({ person, roles, houses, isAdmin, canManageHouse, onSave, onCancel }) {
  const [details, setDetails] = useState({ full_name: person.full_name, email: person.email ?? '', phone: person.phone ?? '' });
  const [roleIds, setRoleIds] = useState(person.role_ids);
  const [access, setAccess] = useState(Object.fromEntries(person.houses.map(h => [h.house_id, h.access])));
  const [orgRole, setOrgRole] = useState(person.role);
  const [active, setActive] = useState(person.active);
  const toggleRole = id => setRoleIds(r => (r.includes(id) ? r.filter(x => x !== id) : [...r, id]));

  return (
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); onSave({ person, details, roleIds, access, orgRole, active }); }}>
      {isAdmin && !person.has_login ? (
        <div className="space-y-3">
          <Field label="Full name"><input className={inputClass} value={details.full_name} onChange={e => setDetails({ ...details, full_name: e.target.value })} required /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Email" hint="If they sign up with this email, their account is linked to this person.">
              <input type="email" className={inputClass} value={details.email} onChange={e => setDetails({ ...details, email: e.target.value })} />
            </Field>
            <Field label="Phone"><input className={inputClass} value={details.phone} onChange={e => setDetails({ ...details, phone: e.target.value })} /></Field>
          </div>
        </div>
      ) : person.has_login && (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">{person.full_name} has a login, so they keep their own name and contact details up to date.</p>
      )}
      <Field label="Roles they can work" hint={isAdmin ? undefined : 'Only organisation admins can change roles.'}>
        <div className="flex flex-wrap gap-2">
          {roles.map(r => (
            <label key={r.id} className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${roleIds.includes(r.id) ? 'border-indigo-300 bg-indigo-50' : 'border-slate-200'}`}>
              <input type="checkbox" disabled={!isAdmin} checked={roleIds.includes(r.id)} onChange={() => toggleRole(r.id)} />
              <RoleDot color={r.colour ?? '#94a3b8'} /> {r.name}
            </label>
          ))}
        </div>
      </Field>
      <Field label="Houses">
        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {houses.map(h => (
            <div key={h.id} className="flex items-center justify-between px-3 py-2 text-sm">
              <span>{h.name}</span>
              <select className={inlineSelectClass} disabled={!canManageHouse(h.id)} value={access[h.id] ?? ''} onChange={e => setAccess({ ...access, [h.id]: e.target.value })}>
                <option value="">Not in this house</option>
                <option value="staff">Works here</option>
                {(isAdmin || access[h.id] === 'manager') && <option value="manager">Manages this house</option>}
              </select>
            </div>
          ))}
        </div>
      </Field>
      {isAdmin && person.role !== 'owner' && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Organisation access">
            <select className={inputClass} value={orgRole} onChange={e => setOrgRole(e.target.value)}>
              <option value="member">Member</option>
              <option value="admin">Admin (every house)</option>
            </select>
          </Field>
          <label className="mt-6 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Active
          </label>
        </div>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button>Save</Button>
      </div>
    </form>
  );
}

function AddPerson({ roles, houses, isAdmin, onSave, onCancel }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', house: isAdmin ? '' : houses[0]?.id ?? '', roleIds: [], orgRole: 'member' });
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const toggleRole = id => setF({ ...f, roleIds: f.roleIds.includes(id) ? f.roleIds.filter(x => x !== id) : [...f.roleIds, id] });
  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); onSave(f); }}>
      <Field label="Full name"><input className={inputClass} value={f.name} onChange={set('name')} required autoFocus /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Email (optional)" hint="No login needed. If they sign up later with this email, it links to them.">
          <input type="email" className={inputClass} value={f.email} onChange={set('email')} />
        </Field>
        <Field label="Phone (optional)"><input className={inputClass} value={f.phone} onChange={set('phone')} /></Field>
      </div>
      <Field label="Roles they can work">
        <div className="flex flex-wrap gap-2">
          {roles.map(r => (
            <label key={r.id} className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${f.roleIds.includes(r.id) ? 'border-indigo-300 bg-indigo-50' : 'border-slate-200'}`}>
              <input type="checkbox" checked={f.roleIds.includes(r.id)} onChange={() => toggleRole(r.id)} />
              <RoleDot color={r.colour ?? '#94a3b8'} /> {r.name}
            </label>
          ))}
        </div>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Works in">
          <select className={inputClass} value={f.house} onChange={set('house')} required={!isAdmin}>
            {isAdmin && <option value="">No house yet</option>}
            {houses.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
        </Field>
        {isAdmin && (
          <Field label="Organisation access">
            <select className={inputClass} value={f.orgRole} onChange={set('orgRole')}>
              <option value="member">Member (houses decide what they see)</option>
              <option value="admin">Admin (every house)</option>
            </select>
          </Field>
        )}
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button>Add</Button>
      </div>
    </form>
  );
}
