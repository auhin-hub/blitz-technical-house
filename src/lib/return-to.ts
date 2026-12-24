/**
 * "Sign in, then carry on where you were."
 *
 * A link someone shares in the group chat used to end at Home, because the login
 * page had no idea what had been asked for. The magic link opens in a new tab, so
 * the page is kept in localStorage (sessionStorage is per tab), for one hour.
 * Opening the e-mail on another device simply lands on Home, as before.
 */
import { siteUrl } from './supabase';

const KEY = 'blitz-return-to';
const MAX_AGE_MS = 60 * 60 * 1000;

/** The stored page, if it is recent and really one of ours. */
export function usablePath(raw: string | null, base: string, now: number): string | null {
  try {
    const { path, at } = JSON.parse(raw ?? 'null') as { path: string; at: number };
    if (typeof path !== 'string' || !(now - at >= 0 && now - at < MAX_AGE_MS)) return null;
    if (!path.startsWith(`${base}/`) || path.startsWith('//') || /[\\\u0000-\u001f]/.test(path)) return null;
    if (/^\/(login|auth)(\/|$|\?|#)/.test(path.slice(base.length))) return null;
    return path;
  } catch { return null; }
}

const base = () => import.meta.env.BASE_URL.replace(/\/+$/, '');

export function rememberPage(): void {
  const { pathname, search, hash } = window.location;
  try { localStorage.setItem(KEY, JSON.stringify({ path: pathname + search + hash, at: Date.now() })); } catch { /* private mode: Home it is */ }
}

export function forgetPage(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

/** Where to go after signing in. Reading it uses it up. */
export function returnUrl(): string {
  let path: string | null = null;
  try { path = usablePath(localStorage.getItem(KEY), base(), Date.now()); } catch { /* ignore */ }
  forgetPage();
  return path ? window.location.origin + path : siteUrl('');
}
