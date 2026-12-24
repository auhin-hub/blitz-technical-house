/**
 * Linked-cell decoration (MASTER_BUILD_PLAN / handoff P1.4). Every green
 * "linked" cell reflects its Master state so a member can see, at a glance,
 * whether the number they're relying on is real and locked:
 *   - not set in Vehicle Spec → "—" with a solid amber border
 *   - set but not frozen      → value with a dashed amber border ("may change")
 *   - frozen                  → normal green, no warning
 * Pure DOM; call it with the raw rows from loadMaster (which carry frozen state).
 */
import type { SpecRow } from './master';
import { fmt, masterLoadError, loadMaster, loadToolOutputsMap } from './store';
import { linksOf, hasResultLinks } from './input-links';
import { toNum } from './fields';
import { subscribeLive, liveToast, describeBurst } from './realtime';
import { PUBLISHED } from './publish';
import { movedSince, movedText, type StampedOutput } from './stale';

/**
 * If the Master failed to load (or loaded degraded — e.g. migration 0008 not run),
 * say so at the top of the page. Silently showing "—" everywhere used to look like
 * the whole site was broken (audit P0.1).
 */
export function showMasterAlert(): void {
  const existing = document.getElementById('master-alert');
  if (!masterLoadError) { existing?.remove(); return; }
  const host = document.querySelector('main') ?? document.body;
  const el = existing ?? document.createElement('div');
  el.id = 'master-alert';
  el.setAttribute('role', 'status');
  el.style.cssText = 'border:1px solid var(--amber);border-left:3px solid var(--amber);background:var(--surface-2);'
    + 'border-radius:var(--radius);padding:0.6rem 0.8rem;margin-bottom:1rem;font-size:var(--fs-300);color:var(--amber-text);';
  el.textContent = `Vehicle Spec: ${masterLoadError}`;
  if (!existing) host.prepend(el);
}

export function decorateLinkedCells(
  scope: ParentNode,
  rows: Record<string, SpecRow>,
  digits = 3,
): void {
  showMasterAlert();
  scope.querySelectorAll<HTMLElement>('[data-master]').forEach((el) => {
    const k = el.dataset.master!;
    const row = rows[k];
    el.classList.remove('linked-unset', 'linked-unfrozen');
    const val = row?.value;
    if (row == null || val === null || val === undefined) {
      el.textContent = '—';
      el.classList.add('linked-unset');
      el.title = 'Not set in Vehicle Spec yet.';
      return;
    }
    el.textContent = fmt(Number(val), digits);
    if (!row.frozen) {
      el.classList.add('linked-unfrozen');
      el.title = 'Value not frozen in Vehicle Spec — may still change.';
    } else {
      el.title = row.frozen_gate ? `Frozen at ${row.frozen_gate}.` : 'Frozen.';
    }
  });
}

// Contributed results whose own inputs moved since, as of the last load: key → what moved.
let outOfDate: Record<string, string[]> = {};
export function noteOutOfDate(rows: Record<string, SpecRow>, outs: Record<string, StampedOutput>): void {
  outOfDate = Object.fromEntries(Object.keys(outs).map((k) => [k, movedSince(k, outs, rows)] as const).filter(([, moved]) => moved.length));
}

/** Say next to a linked result that it is out of date, or take that note away again. */
export function markOutOfDate(el: HTMLElement, key: string): void {
  const moved = outOfDate[key];
  el.classList.toggle('linked-stale', !!moved);
  const next = el.nextElementSibling;
  let note = next?.classList.contains('stale-note') ? (next as HTMLElement) : null;
  if (!moved) { note?.remove(); return; }
  if (!note) { note = document.createElement('span'); note.className = 'stale-note'; el.after(note); }
  note.textContent = 'out of date';
  note.title = `${movedText(moved)}. Open the tool it comes from and contribute again.`;
}

/** Vehicle Spec values and contributed results in one flat map; anything unset is NaN. */
export async function loadShared(tool: string): Promise<{ rows: Record<string, SpecRow>; shared: Record<string, number> }> {
  const [rows, outs] = await Promise.all([loadMaster(), hasResultLinks(tool) ? loadToolOutputsMap() : Promise.resolve({})]);
  noteOutOfDate(rows, outs);
  const shared: Record<string, number> = {};
  for (const [k, v] of Object.entries(rows)) shared[k] = toNum(v.value);
  for (const [k, v] of Object.entries(outs)) shared[k] = toNum((v as { value: number | null }).value);
  return { rows, shared };
}

/**
 * Keep a page's shared numbers fresh while it is open: a teammate's Vehicle Spec
 * edit, a re-contributed result, or coming back online. (mountCalculator does this
 * for its own tools; this is for the pages with their own layout.) If the numbers
 * cannot be read, the page keeps the ones it has.
 */
export function watchShared(tool: string, scope: ParentNode, refresh: (shared: Record<string, number>) => void): void {
  const links = Object.values(linksOf(tool));
  const shown = new Set(links.filter((l) => l.from === 'spec').map((l) => l.key));
  scope.querySelectorAll<HTMLElement>('[data-master]').forEach((el) => shown.add(el.dataset.master!));
  const results = new Set(links.filter((l) => l.from === 'result').map((l) => l.key));
  const pull = async () => {
    const { rows, shared } = await loadShared(tool);
    if (!Object.keys(rows).length) { showMasterAlert(); return; }
    decorateLinkedCells(scope, rows);
    refresh(shared);
  };
  window.addEventListener('online', () => void pull());
  if (results.size) window.addEventListener(PUBLISHED, (e) => { if ((e as CustomEvent<string[]>).detail.some((k) => results.has(k))) void pull(); });
  subscribeLive({
    name: `shared-${tool}`,
    tables: results.size ? ['vehicle_spec', 'tool_outputs'] : ['vehicle_spec'],
    onChange: async (events) => {
      const key = (e: { row: Record<string, any> | null; old: Record<string, any> | null }) => (e.row?.key ?? e.old?.key) as string;
      const spec = events.filter((e) => e.table === 'vehicle_spec');
      const outs = events.filter((e) => e.table === 'tool_outputs' && results.has(key(e)));
      if (!spec.length && !outs.length) return;
      await pull();
      const seen = spec.filter((e) => shown.has(key(e)));
      if (seen.length) liveToast(`Vehicle Spec changed (${describeBurst(seen)}) — recalculated.`);
      else if (outs.length) liveToast('A linked tool result was re-contributed — recalculated.');
    },
  });
}

/** Is this box showing somebody else's number (so: don't save it as ours)? */
export const isShared = (el: HTMLElement): boolean => el.dataset.shared === '1';

/**
 * Put shared numbers into a tool's boxes (which ones: input-links.ts). Call it after
 * the saved inputs are in place, and again whenever a shared number moves. `saved` is
 * the tool's saved state: a "follow" box with its own saved number keeps it.
 */
export function applyInputLinks(tool: string, scope: ParentNode, shared: Record<string, number>, saved?: Record<string, unknown> | null): void {
  for (const [input, link] of Object.entries(linksOf(tool))) {
    const el = scope.querySelector<HTMLInputElement>(`[data-in="${input}"]`);
    if (!el) continue;
    const v = shared[link.key];
    const has = Number.isFinite(v);
    if (link.mode === 'follow') { follow(el, input, link.where, v, saved); continue; }
    if (has) el.value = String(v);
    el.readOnly = has;
    el.classList.toggle('field-linked', has);
    if (has) { el.dataset.shared = '1'; el.title = `Linked from ${link.where}. Set it there, not here.`; }
    else { delete el.dataset.shared; el.title = `Not shared yet (${link.where}), so this is a local value.`; }
    if (link.from === 'result') markOutOfDate(el, link.key);
  }
}

function follow(el: HTMLInputElement, input: string, where: string, v: number, saved?: Record<string, unknown> | null): void {
  // First call decides: a number saved with the tool is the team's own.
  if (!el.dataset.follow) {
    el.dataset.follow = saved && saved[input] !== undefined ? 'own' : 'yes';
    el.addEventListener('input', () => { el.dataset.follow = 'own'; delete el.dataset.shared; el.classList.remove('field-linked'); note(); });
  }
  const note = () => {
    const shared = Number(el.dataset.sharedValue);
    const differs = el.dataset.follow === 'own' && el.dataset.sharedValue !== '' && Number.isFinite(shared) && Number(el.value) !== shared;
    let b = el.parentElement?.querySelector<HTMLButtonElement>(':scope > .follow-note') ?? null;
    if (!differs) { b?.remove(); return; }
    if (!b) {
      b = document.createElement('button');
      b.type = 'button'; b.className = 'follow-note';
      b.addEventListener('click', () => {
        el.value = el.dataset.sharedValue!;
        el.dispatchEvent(new Event('input', { bubbles: true }));      // recompute and save…
        el.dataset.follow = 'yes'; el.dataset.shared = '1'; el.classList.add('field-linked');
        note();
      });
      el.after(b);
    }
    b.textContent = `Spec: ${fmt(shared, 3)} ↺`;
    b.title = `${where} is ${fmt(shared, 3)}. Click to use it here again.`;
    b.setAttribute('aria-label', `Use the shared value ${fmt(shared, 3)} for ${el.getAttribute('aria-label') ?? 'this input'}`);
  };
  el.dataset.sharedValue = Number.isFinite(v) ? String(v) : '';
  const following = el.dataset.follow === 'yes' && Number.isFinite(v);
  if (following) { el.value = String(v); el.dataset.shared = '1'; el.title = `Follows ${where}. Type to use a different number in this tool.`; }
  else { delete el.dataset.shared; el.title = ''; }
  el.classList.toggle('field-linked', following);
  note();
}
