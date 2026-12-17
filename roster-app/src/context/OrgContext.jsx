// Loads the signed-in user's organisation, what they may do in it, and its setup
// data. Slots and assignments are loaded per week by the roster page.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase, isDemo } from '../lib/supabase';
import { getDb } from '../lib/db';
import { DEMO_ORG } from '../lib/demoData';
import { useAuth } from './AuthContext';

const OrgContext = createContext(null);
const SETUP_TABLES = ['houses', 'wings', 'roles', 'shift_templates', 'staffing_requirements', 'org_members', 'house_members', 'staff_roles'];
const EMPTY = Object.fromEntries([...SETUP_TABLES, 'profiles'].map(t => [t, []]));

export function OrgProvider({ children }) {
  const { user } = useAuth();
  const [membership, setMembership] = useState(undefined); // undefined = loading, null = none
  const [data, setData] = useState(EMPTY);
  const [error, setError] = useState(null);

  const loadMembership = useCallback(async () => {
    if (isDemo) {
      setMembership({ org_id: DEMO_ORG, role: 'owner', organisation: { name: 'Demo Care Group' } });
      return;
    }
    const { data: rows, error: err } = await supabase
      .from('org_members')
      .select('org_id, role, organisation:organisations(name, timezone)')
      .eq('user_id', user.id)
      .eq('active', true)
      .order('created_at')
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

  const reload = useCallback(async only => {
    if (!db) return;
    const tables = only ? [].concat(only) : SETUP_TABLES;
    try {
      const results = await Promise.all(tables.map(t => db.list(t)));
      const next = Object.fromEntries(tables.map((t, i) => [t, results[i]]));
      if (next.org_members) {
        next.profiles = await db.list('profiles', { in: { id: next.org_members.map(m => m.user_id) } });
      }
      setData(prev => ({ ...prev, ...next }));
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

  const isAdmin = membership?.role === 'owner' || membership?.role === 'admin';
  // Membership rows point at profiles, which are not the same ids as logins.
  const myProfileId = data.profiles.find(p => p.auth_user_id === user?.id)?.id ?? null;
  const myHouseAccess = useMemo(() => new Map(
    data.house_members.filter(m => m.user_id === myProfileId).map(m => [m.house_id, m.access])), [data.house_members, myProfileId]);
  const canManageHouse = useCallback(houseId => isAdmin || myHouseAccess.get(houseId) === 'manager', [isAdmin, myHouseAccess]);
  const managesAny = isAdmin || [...myHouseAccess.values()].includes('manager');

  // People in the organisation with their roles and houses, for pickers and the staff page
  const people = useMemo(() => {
    const prof = new Map(data.profiles.map(p => [p.id, p]));
    return data.org_members.map(m => ({
      ...m,
      full_name: prof.get(m.user_id)?.full_name ?? 'Unknown',
      email: prof.get(m.user_id)?.email ?? null,
      phone: prof.get(m.user_id)?.phone ?? null,
      has_login: !!prof.get(m.user_id)?.auth_user_id,
      role_ids: data.staff_roles.filter(r => r.user_id === m.user_id).map(r => r.role_id),
      houses: data.house_members.filter(h => h.user_id === m.user_id),
    })).sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [data]);

  const value = {
    membership, orgId, db, ...data, people, reload, error, createOrganisation,
    isAdmin, canManageHouse, managesAny, userId: myProfileId,
  };
  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useOrg() {
  return useContext(OrgContext);
}
