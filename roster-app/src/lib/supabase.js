import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

// With no Supabase settings the app runs in demo mode on browser storage.
export const isDemo = !url || !key || url.includes('your-project-id');

export const supabase = isDemo ? null : createClient(url, key);
