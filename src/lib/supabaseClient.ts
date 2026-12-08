import { createClient } from '@supabase/supabase-js';

// Safe environment variable accessor for both Vite browser runtime (import.meta.env) and Node/test runner
const metaEnv = typeof import.meta !== 'undefined' ? (import.meta as any).env : undefined;
const nodeEnv = typeof globalThis !== 'undefined' ? (globalThis as any).process?.env : undefined;

const supabaseUrl = metaEnv?.VITE_SUPABASE_URL || nodeEnv?.VITE_SUPABASE_URL || 'https://syuqjwowzhcrifmcsjaq.supabase.co';
const supabaseAnonKey = metaEnv?.VITE_SUPABASE_ANON_KEY || nodeEnv?.VITE_SUPABASE_ANON_KEY || 'sb_publishable_mEXyLF1dt52F-dLi-yZyMw_HRHNJeh5';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
  },
});
