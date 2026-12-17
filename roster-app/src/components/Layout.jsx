import { Outlet, NavLink } from 'react-router-dom';
import { CalendarRange, Building2, Clock, LayoutGrid, Users, Menu, LogOut, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { supabase, isDemo } from '../lib/supabase';
import { resetDemo } from '../lib/db';
import { useAuth } from '../context/AuthContext';
import { useOrg } from '../context/OrgContext';
import Onboarding from '../pages/Onboarding';

const nav = [
  { to: '/roster', icon: CalendarRange, label: 'Roster' },
  { to: '/houses', icon: Building2, label: 'Houses & wings' },
  { to: '/shifts', icon: Clock, label: 'Shifts & roles' },
  { to: '/coverage', icon: LayoutGrid, label: 'Coverage' },
  { to: '/staff', icon: Users, label: 'Staff' },
];

export default function Layout() {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const { membership } = useOrg();

  if (membership === undefined) {
    return <div className="flex h-screen items-center justify-center text-sm text-slate-400">Loading…</div>;
  }
  if (membership === null) return <Onboarding />;

  const onReset = () => {
    resetDemo();
    window.location.reload();
  };

  return (
    <div className="flex h-screen overflow-hidden">
      {open && <div className="fixed inset-0 z-20 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />}

      <aside className={`fixed inset-y-0 left-0 z-30 flex w-60 flex-col bg-slate-900 text-white transition-transform lg:relative lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center gap-3 border-b border-slate-800 px-5 py-5">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-8 w-8" />
          <div className="min-w-0">
            <div className="font-semibold leading-tight">Roster</div>
            <div className="truncate text-xs text-slate-400">{membership.organisation?.name}</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {nav.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}`}
            >
              <Icon className="h-4.5 w-4.5 shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-slate-800 px-4 py-4 text-xs">
          {isDemo ? (
            <>
              <div className="mb-2 text-slate-400">Demo mode: data stays in this browser.</div>
              <button onClick={onReset} className="flex items-center gap-2 font-medium text-slate-300 hover:text-white">
                <RotateCcw className="h-3.5 w-3.5" /> Reset sample data
              </button>
            </>
          ) : (
            <>
              <div className="mb-2 truncate text-slate-400">{user?.email} · {membership.role}</div>
              <button onClick={() => supabase.auth.signOut()} className="flex items-center gap-2 font-medium text-slate-300 hover:text-white">
                <LogOut className="h-3.5 w-3.5" /> Sign out
              </button>
            </>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
          <button onClick={() => setOpen(true)} className="rounded p-1 text-slate-500" aria-label="Menu">
            <Menu className="h-6 w-6" />
          </button>
          <span className="font-semibold">Roster</span>
        </header>
        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
