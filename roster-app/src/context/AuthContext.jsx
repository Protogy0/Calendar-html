import { createContext, useContext, useEffect, useState } from 'react';
import { supabase, isDemo } from '../lib/supabase';

const AuthContext = createContext(null);
const DEMO_USER = { id: 'demo-user', email: 'demo@roster.local' }; // matches demoData DEMO_USER

export function AuthProvider({ children }) {
  const [user, setUser] = useState(isDemo ? DEMO_USER : null);
  const [loading, setLoading] = useState(!isDemo);

  useEffect(() => {
    if (isDemo) return;
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => setUser(session?.user ?? null),
    );
    return () => subscription.unsubscribe();
  }, []);

  return <AuthContext.Provider value={{ user, loading }}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext);
}
