/**
 * Saving while the page goes away.
 *
 * The browser cancels ordinary requests when a tab closes or navigates, which is
 * how an edit made half a second before clicking a link used to vanish. A
 * `keepalive` request outlives the page, but only if it is sent immediately:
 * there is no time to ask for the session or a fresh token. So we keep the
 * signed-in session at hand and talk to the REST endpoint directly, for this one
 * case. Everything else still goes through supabase-js.
 */
import type { Session } from '@supabase/supabase-js';
import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase';

let session: Session | null = null;
supabase.auth.onAuthStateChange((_event, s) => { session = s; });

/** Browsers cap keepalive bodies at 64 KiB for the whole page; stay clear of it. */
export const KEEPALIVE_LIMIT = 60_000;
export const fitsKeepalive = (body: string): boolean => new Blob([body]).size <= KEEPALIVE_LIMIT;

/** The signed-in member's id, without a network call. */
export async function sessionUserId(): Promise<string | null> {
  if (session) return session.user.id;
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

/** Fire a REST request that survives the page. Null when signed out or too large. */
export function sendLeaving(method: 'PATCH' | 'POST', path: string, payload: unknown, upsert = false): Promise<Response> | null {
  const body = JSON.stringify(payload);
  if (!session || !fitsKeepalive(body)) return null;
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method, body, keepalive: true,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      Prefer: `return=representation${upsert ? ',resolution=merge-duplicates' : ''}`,
    },
  });
}

/** The id to stamp on a leaving write (synchronous by necessity). */
export const leavingUserId = (): string | null => session?.user.id ?? null;

/**
 * Run `fn` when the page is being hidden or closed. On phones a tab is usually
 * hidden and then killed without any further event, so hiding counts too.
 */
export function onLeaving(fn: () => void): void {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') fn(); });
  window.addEventListener('pagehide', fn);
}

/** Ask "leave site?" while `unsafe()` is true (an edit that cannot be sent in time). */
export function warnBeforeLeaving(unsafe: () => boolean): void {
  window.addEventListener('beforeunload', (e) => { if (unsafe()) { e.preventDefault(); e.returnValue = ''; } });
}
