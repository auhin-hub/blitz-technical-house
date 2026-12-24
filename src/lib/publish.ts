/**
 * "Contribute": publishing a tool's results for the whole team.
 *
 * It used to publish whatever was on screen, including the example numbers of a
 * tool nobody had filled in (audit 2026-12-24: that is how an untouched
 * Powertrain page could hand the lap sim a 32 kW engine). Every Contribute button
 * now goes through here and asks before publishing something that looks wrong.
 */
import { saveToolOutputs, isOffline, OFFLINE_WRITE, type ToolOutput } from './store';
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
  if (o.doc?.loadFailed) { say("Not contributed: this tool's saved inputs did not load. Reload the page first.", 'var(--heritage)'); return false; }
  if (isOffline()) { say(OFFLINE_WRITE, 'var(--amber-text)'); return false; }
  const ask = publishQuestion(o.outputs, !!o.doc?.neverSaved);
  if (ask && !window.confirm(ask)) { say('Not contributed.', 'var(--ink-3)'); return false; }
  say('Saving…', 'var(--ink-3)');
  const err = await saveToolOutputs(o.tool, o.outputs);
  say(err ? 'Failed: ' + err : 'Contributed ✓', err ? 'var(--heritage)' : 'var(--state-linked)');
  // Other tools on this same page shouldn't have to wait for the round trip.
  if (!err) window.dispatchEvent(new CustomEvent<string[]>(PUBLISHED, { detail: o.outputs.map((x) => x.key) }));
  return !err;
}

/** Round for publishing; anything that is not a finite number is published as blank. */
export const outNum = (v: unknown, digits = 3): number | null => {
  const n = typeof v === 'number' ? v : v === null || v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? +n.toFixed(digits) : null;
};
