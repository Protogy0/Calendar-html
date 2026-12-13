import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useOrg } from '../context/OrgContext';
import { Button, Field, inputClass, ErrorNote } from '../components/ui';

export default function Onboarding() {
  const { createOrganisation, error: loadError } = useOrg();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async e => {
    e.preventDefault();
    setBusy(true);
    try {
      await createOrganisation(name.trim());
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-lg font-semibold">Set up your organisation</h1>
        <p className="mb-4 mt-1 text-sm text-slate-500">
          You are not part of an organisation yet. Create one and you become its owner. To join an
          existing one instead, ask its admin to add you by your email.
        </p>
        <ErrorNote>{error || loadError}</ErrorNote>
        <Field label="Organisation name">
          <input className={inputClass} value={name} onChange={e => setName(e.target.value)} required autoFocus />
        </Field>
        <div className="mt-5 flex items-center justify-between">
          <button type="button" onClick={() => supabase.auth.signOut()} className="text-sm text-slate-500 hover:text-slate-700">
            Sign out
          </button>
          <Button disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create organisation'}</Button>
        </div>
      </form>
    </div>
  );
}
