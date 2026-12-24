import { createClient } from '@supabase/supabase-js';

/**
 * Supabase client (browser).
 *
 * The anon key is public by design (BRIEF §J) — it ships in the built site and
 * the real security boundary is row-level security on every table, not key
 * secrecy. NEVER put the service_role key here; it must never reach the client.
 */
export const SUPABASE_URL = 'https://sfunpylcbaorbmgvlxpz.supabase.co';
export const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNmdW5weWxjYmFvcmJtZ3ZseHB6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE1MjE0OTMsImV4cCI6MjEwNzA5NzQ5M30.oT8cjjppR8AA5kuCamLKZM1cAr03GKdgLfVZzhN_tTc';

/** Where the sign-in is kept in this browser (supabase-js's own default name). */
export const SESSION_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

interface StoredSession { expires_at?: number; user?: { email?: string } }
/** The sign-in this browser holds, whether or not the server could confirm it. */
export function storedSession(): StoredSession | null {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as StoredSession | null; } catch { return null; }
}

/**
 * A sign-in token lasts an hour, then the client renews it. With no network it
 * kept trying for about 30 seconds on every load and then reported "signed out",
 * which locked members out of a site that works offline. So while the browser is
 * offline the client is told the stored token is still good. It gives nobody
 * access: requests cannot leave the device, and the real expiry is read again as
 * soon as the network is back.
 */
const sessionStore = {
  getItem(key: string): string | null {
    const raw = localStorage.getItem(key);
    if (!raw || navigator.onLine !== false) return raw;
    try {
      const s = JSON.parse(raw) as StoredSession;
      return typeof s?.expires_at === 'number' ? JSON.stringify({ ...s, expires_at: Math.floor(Date.now() / 1000) + 3600 }) : raw;
    } catch { return raw; }
  },
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
  removeItem: (key: string) => localStorage.removeItem(key),
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storageKey: SESSION_KEY,
    storage: typeof localStorage === 'undefined' ? undefined : sessionStore,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true, // completes the magic-link return
  },
});

/** Base-aware absolute URL for a site path — used for auth redirects. */
export function siteUrl(path = ''): string {
  const base = import.meta.env.BASE_URL.replace(/\/+$/, '');
  const clean = path.replace(/^\/+/, '');
  return `${window.location.origin}${base}/${clean}`;
}
