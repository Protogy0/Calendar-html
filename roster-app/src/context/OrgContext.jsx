// Loads the signed-in user's organisation and its setup data (houses, wings,
// roles, shift templates, requirements, staff). Assignments are loaded per week
// by the roster page, since they grow without bound.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase, isDemo } from '../lib/supabase';
import { getDb } from '../lib/db';
import { useAuth } from './AuthContext';

const OrgContext = createContext(null);
const SETUP_TABLES = ['houses', 'wings', 'roles', 'shift_templates', 'requirements', 'staff'];
const EMPTY = Object.fromEntries(SETUP_TABLES.map(t => [t, []]));

export function OrgProvider({ children }) {
  const { user } = useAuth();
  const [membership, setMembership] = useState(undefined); // undefined = loading, null = none
  const [data, setData] = useState(EMPTY);
  const [error, setError] = useState(null);

  const loadMembership = useCallback(async () => {
    if (isDemo) {
      setMembership({ org_id: 'demo-org', role: 'admin', house_id: null, organisation: { name: 'Demo Care Group' } });
      return;
    }
    const { data: rows, error: err } = await supabase
      .from('members')
      .select('org_id, role, house_id, organisation:organisations(name)')
      .eq('user_id', user.id)
      .limit(1);
    if (err) { setError(err.message); setMembership(null); return; }
    setMembership(rows[0] ?? null);
  }, [user]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (user) loadMembership();
  }, [user, loadMembership]);

  const orgId = membership?.org_id;
  const db = useMemo(() => (orgId ? getDb(orgId) : null), [orgId]);

  const reload = useCallback(async (only) => {
    if (!db) return;
    const tables = only ? [].concat(only) : SETUP_TABLES;
    try {
      const results = await Promise.all(tables.map(t => db.list(t)));
      setData(prev => ({ ...prev, ...Object.fromEntries(tables.map((t, i) => [t, results[i]])) }));
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, [db]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reload();
  }, [reload]);

  const createOrganisation = async name => {
    const { error: err } = await supabase.rpc('create_organisation', { p_name: name });
    if (err) throw new Error(err.message);
    await loadMembership();
  };

  const canEdit = membership?.role === 'admin' || membership?.role === 'manager';

  const value = { membership, orgId, db, ...data, reload, error, createOrganisation, canEdit };
  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useOrg() {
  return useContext(OrgContext);
}
