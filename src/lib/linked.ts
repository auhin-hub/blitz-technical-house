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

/** Vehicle Spec values and contributed results in one flat map; anything unset is NaN. */
export async function loadShared(tool: string): Promise<{ rows: Record<string, SpecRow>; shared: Record<string, number> }> {
  const [rows, outs] = await Promise.all([loadMaster(), hasResultLinks(tool) ? loadToolOutputsMap() : Promise.resolve({})]);
  const shared: Record<string, number> = {};
  for (const [k, v] of Object.entries(rows)) shared[k] = toNum(v.value);
  for (const [k, v] of Object.entries(outs)) shared[k] = toNum((v as { value: number | null }).value);
  return { rows, shared };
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
