/**
 * "Contribute": publishing a tool's results for the whole team.
 *
 * It used to publish whatever was on screen, including the example numbers of a
 * tool nobody had filled in (audit 2026-12-24: that is how an untouched
 * Powertrain page could hand the lap sim a 32 kW engine). Every Contribute button
 * now goes through here and asks before publishing something that looks wrong.
 */
import { saveToolOutputs, loadToolOutputsMap, isOffline, OFFLINE_WRITE, type ToolOutput, type OutputsMap } from './store';
import { subscribeLive } from './realtime';
import type { TeamDoc } from './team-doc';

/** Fired on `window` after a successful Contribute, with the keys as `detail`. */
export const PUBLISHED = 'blitz:published';

/** What to ask before publishing, or null when there is nothing to ask. Pure, for tests. */
export function publishQuestion(outputs: Pick<ToolOutput, 'label' | 'value'>[], untouchedExamples: boolean): string | null {
  const blank = outputs.filter((o) => o.value === null || !Number.isFinite(o.value));
  const asks: string[] = [];
  if (untouchedExamples) asks.push('Nobody has entered real numbers in this tool yet: these results come from the example values.');
  if (blank.length) {
    asks.push(`${blank.length === outputs.length ? 'Every result is' : 'These results are'} blank and will replace whatever is published now: ${blank.map((o) => o.label).join(', ')}.`);
  }
  return asks.length ? `${asks.join('\n\n')}\n\nPublish to the whole team anyway?` : null;
}

export async function publishOutputs(o: {
  tool: string;
  outputs: ToolOutput[];
  status?: HTMLElement | null;
  doc?: Pick<TeamDoc<unknown>, 'loadFailed' | 'neverSaved'>;
}): Promise<boolean> {
  const say = (text: string, colour: string) => { if (o.status) { o.status.textContent = text; o.status.style.color = colour; } };
  if (o.doc?.loadFailed) { say("Not saved to the car: this tool's saved inputs did not load. Reload the page first.", 'var(--heritage)'); return false; }
  if (isOffline()) { say(OFFLINE_WRITE, 'var(--amber-text)'); return false; }
  const ask = publishQuestion(o.outputs, !!o.doc?.neverSaved);
  if (ask && !window.confirm(ask)) { say('Not saved to the car.', 'var(--ink-3)'); return false; }
  say('Saving…', 'var(--ink-3)');
  const err = await saveToolOutputs(o.tool, o.outputs);
  say(err ? 'Failed: ' + err : 'Saved to car ✓', err ? 'var(--heritage)' : 'var(--state-linked)');
  // Other tools on this same page shouldn't have to wait for the round trip.
  if (!err) window.dispatchEvent(new CustomEvent<string[]>(PUBLISHED, { detail: o.outputs.map((x) => x.key) }));
  return !err;
}

/**
 * The results on this page that are not what the team sees: something here (or an
 * input it reads) changed after the last Contribute. A blank here is not compared.
 */
export function unpublished(here: Pick<ToolOutput, 'key' | 'label' | 'value'>[], published: OutputsMap): string[] {
  return here.filter((o) => {
    const p = published[o.key]?.value;
    if (o.value === null || p === null || p === undefined) return false;
    return Math.abs(o.value - Number(p)) > 1e-6 * Math.max(1, Math.abs(o.value));
  }).map((o) => o.label);
}

// One copy of what is published for the whole page, however many tools are on it.
let published: OutputsMap = {};
const checks: (() => void)[] = [];
let watching = false;
function watchPublished(check: () => void): void {
  checks.push(check);
  if (watching) return;
  watching = true;
  const pull = async () => { published = await loadToolOutputsMap(); checks.forEach((c) => c()); };
  window.addEventListener(PUBLISHED, () => void pull());
  subscribeLive({ name: 'published', tables: ['tool_outputs'], onChange: () => void pull() });
  void pull();
}

/**
 * A Contribute button. While the page shows something else than what is published,
 * a note under it says so; call `check` whenever the results change.
 */
export function contributeButton(o: {
  tool: string;
  button: HTMLElement | null;
  status?: HTMLElement | null;
  doc?: Pick<TeamDoc<unknown>, 'loadFailed' | 'neverSaved'>;
  outputs: () => ToolOutput[];
}): { check: () => void } {
  if (!o.button) return { check: () => {} };
  o.button.addEventListener('click', () => void publishOutputs({ tool: o.tool, outputs: o.outputs(), status: o.status, doc: o.doc }));
  let note: HTMLElement | null = null;
  const check = () => {
    // Example numbers nobody has entered are not "changes waiting to be published".
    const differs = o.doc?.neverSaved || o.doc?.loadFailed ? [] : unpublished(o.outputs(), published);
    if (!differs.length) { note?.remove(); note = null; return; }
    if (!note) {
      note = document.createElement('p');
      note.className = 'publish-note';
      (o.button!.closest('p') ?? o.button!).after(note);
    }
    const text = `The team still sees older numbers for: ${differs.join(', ')}. Press Save to car again to update them.`;
    if (note.textContent !== text) note.textContent = text;
  };
  watchPublished(check);
  return { check };
}

/** Round for publishing; anything that is not a finite number is published as blank. */
export const outNum = (v: unknown, digits = 3): number | null => {
  const n = typeof v === 'number' ? v : v === null || v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? +n.toFixed(digits) : null;
};
