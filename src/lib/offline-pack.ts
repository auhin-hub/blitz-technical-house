/**
 * Fill this device's offline copies while there is a connection.
 *
 * The service worker keeps every page, but a tool nobody had opened here would
 * still come up with its example inputs in the paddock. So once an hour at most,
 * when the page is idle, fetch the team's saved inputs in one request and keep
 * them. Read-only, best effort, and signing out clears it (offline.ts).
 */
import { supabase } from './supabase';
import { keepCopy, readCopy, readCachedMaster } from './offline';
import { loadMaster, loadToolOutputsMap } from './store';

const EVERY_MS = 60 * 60 * 1000;
const MAX_CHARS = 300_000;            // one oversized row must not fill the browser's 5 MB

async function fill(): Promise<void> {
  const { data, error } = await supabase.from('tool_state').select('tool,data,updated_at');
  if (error || !data) return;
  for (const r of data as { tool: string; data: unknown; updated_at: string }[]) {
    if (JSON.stringify(r.data).length < MAX_CHARS) keepCopy(`tool:${r.tool}`, { data: r.data, version: r.updated_at });
  }
  await loadToolOutputsMap();
  if (!readCachedMaster()) await loadMaster();
  keepCopy('pack', data.length);
}

export function keepOfflineCopies(): void {
  const last = readCopy('pack');
  if (last && Date.now() - Date.parse(last.at) < EVERY_MS) return;
  if (!navigator.onLine || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const go = () => void fill().catch(() => {});
  if ('requestIdleCallback' in window) window.requestIdleCallback(go, { timeout: 10_000 }); else setTimeout(go, 4000);
}
