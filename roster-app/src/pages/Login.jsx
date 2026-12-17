import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase, isDemo } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { Button, Field, inputClass, ErrorNote } from '../components/ui';

export default function Login() {
  const { user } = useAuth();
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  if (isDemo || user) return <Navigate to="/roster" replace />;

  const submit = async e => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const { data, error: err } = mode === 'signin'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password, options: { data: { full_name: fullName.trim() } } });
    setBusy(false);
    if (err) setError(err.message);
    else if (mode === 'signup' && !data.session) setNotice('Check your email to confirm your account, then sign in.');
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-9 w-9" />
          <div>
            <h1 className="font-semibold">Roster</h1>
            <p className="text-xs text-slate-500">{mode === 'signin' ? 'Sign in to your account' : 'Create an account'}</p>
          </div>
        </div>
        <ErrorNote>{error}</ErrorNote>
        {notice && <div className="mb-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">{notice}</div>}
        <div className="space-y-3">
          {mode === 'signup' && (
            <Field label="Full name">
              <input className={inputClass} value={fullName} onChange={e => setFullName(e.target.value)} required />
            </Field>
          )}
          <Field label="Email">
            <input type="email" className={inputClass} value={email} onChange={e => setEmail(e.target.value)} required autoFocus />
          </Field>
          <Field label="Password">
            <input type="password" className={inputClass} value={password} onChange={e => setPassword(e.target.value)} required minLength={6} />
          </Field>
        </div>
        <Button className="mt-5 w-full" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
        </Button>
        <button
          type="button"
          onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}
          className="mt-3 w-full text-center text-sm text-indigo-600 hover:underline"
        >
          {mode === 'signin' ? 'New here? Create an account' : 'Already have an account? Sign in'}
        </button>
      </form>
    </div>
  );
}
