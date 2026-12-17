import { useState } from 'react';
import { Plus, Pencil } from 'lucide-react';
import { useOrg } from '../context/OrgContext';
import { Button, Card, Field, Modal, PageHeader, EmptyState, ErrorNote, ConfirmDelete, inputClass } from '../components/ui';

export default function Houses() {
  const { db, houses, wings, people, reload, isAdmin, canManageHouse } = useOrg();
  const [editing, setEditing] = useState(null); // { table, row }
  const [error, setError] = useState(null);

  const run = async (fn, tables) => {
    try {
      await fn();
      setError(null);
      await reload(tables);
    } catch (e) {
      setError(e.message);
    }
  };

  const sorted = [...houses].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Houses & wings"
        description="Each house is a site of your organisation. Wings are the areas inside a house that get rostered."
        actions={isAdmin && (
          <Button onClick={() => setEditing({ table: 'houses', row: { name: '', address: '', timezone: '' } })}>
            <Plus className="h-4 w-4" /> Add house
          </Button>
        )}
      />
      <ErrorNote>{error}</ErrorNote>
      {!houses.length && <EmptyState title="No houses yet">Add your first house to start building the roster.</EmptyState>}
      <div className="grid gap-4 md:grid-cols-2">
        {sorted.map(h => {
          const hw = wings.filter(w => w.house_id === h.id).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
          const canEdit = canManageHouse(h.id);
          const team = people.filter(p => p.houses.some(x => x.house_id === h.id));
          const managers = team.filter(p => p.houses.some(x => x.house_id === h.id && x.access === 'manager'));
          return (
            <Card key={h.id} className="p-4">
              <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold text-slate-900">{h.name}</h2>
                  {h.address && <p className="text-xs text-slate-500">{h.address}</p>}
                  <p className="mt-1 text-xs text-slate-500">
                    {team.length} people · {managers.length ? `Managed by ${managers.map(m => m.full_name).join(', ')}` : 'No house manager yet'}
                  </p>
                </div>
                {isAdmin && (
                  <div className="flex items-center">
                    <button onClick={() => setEditing({ table: 'houses', row: h })} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Edit house">
                      <Pencil className="h-4 w-4" />
                    </button>
                    <ConfirmDelete onConfirm={() => run(() => db.remove('houses', h.id), ['houses', 'wings', 'staffing_requirements', 'house_members'])} />
                  </div>
                )}
              </div>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {hw.length === 0 && <li className="px-3 py-2 text-sm text-slate-400">No wings yet</li>}
                {hw.map(w => (
                  <li key={w.id} className="flex items-center justify-between px-3 py-1.5 text-sm">
                    <span>{w.name}</span>
                    {canEdit && (
                      <span className="flex items-center">
                        <button onClick={() => setEditing({ table: 'wings', row: w })} className="rounded p-1 text-slate-400 hover:text-slate-600" aria-label="Rename wing">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <ConfirmDelete onConfirm={() => run(() => db.remove('wings', w.id), ['wings', 'staffing_requirements'])} />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {canEdit && <AddWing onAdd={name => run(() => db.insert('wings', { house_id: h.id, name, sort_order: hw.length }), 'wings')} />}
            </Card>
          );
        })}
      </div>

      {editing && (
        <EditModal
          editing={editing}
          onClose={() => setEditing(null)}
          onSave={async row => {
            const { id, ...rest } = row;
            const fields = editing.table === 'houses'
              ? { name: rest.name, address: rest.address || null, timezone: rest.timezone || null }
              : { name: rest.name, sort_order: Number(rest.sort_order) || 0 };
            await run(() => (id ? db.update(editing.table, id, fields) : db.insert(editing.table, fields)), editing.table);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function AddWing({ onAdd }) {
  const [name, setName] = useState('');
  return (
    <form
      className="mt-3 flex gap-2"
      onSubmit={e => {
        e.preventDefault();
        if (!name.trim()) return;
        onAdd(name.trim());
        setName('');
      }}
    >
      <input className={inputClass} placeholder="New wing name" value={name} onChange={e => setName(e.target.value)} />
      <Button variant="secondary" disabled={!name.trim()}>Add</Button>
    </form>
  );
}

function EditModal({ editing, onClose, onSave }) {
  const [row, setRow] = useState(editing.row);
  const isHouse = editing.table === 'houses';
  const set = k => e => setRow({ ...row, [k]: e.target.value });
  return (
    <Modal title={`${row.id ? 'Edit' : 'New'} ${isHouse ? 'house' : 'wing'}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); onSave(row); }}>
        <Field label="Name"><input className={inputClass} value={row.name} onChange={set('name')} required autoFocus /></Field>
        {isHouse && <Field label="Address"><input className={inputClass} value={row.address ?? ''} onChange={set('address')} /></Field>}
        {isHouse && (
          <Field label="Time zone" hint="Leave empty to use the organisation's. Example: Australia/Perth.">
            <input className={inputClass} value={row.timezone ?? ''} onChange={set('timezone')} placeholder="Organisation default" />
          </Field>
        )}
        {!isHouse && (
          <Field label="Display order" hint="Lower numbers show first on the roster.">
            <input type="number" className={inputClass} value={row.sort_order ?? 0} onChange={set('sort_order')} />
          </Field>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
