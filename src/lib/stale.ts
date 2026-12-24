/**
 * "Out of date": a contributed result whose inputs have moved since it was
 * contributed. The number on screen is then a result of a car that no longer
 * exists, and nothing used to say so.
 *
 * It compares times, not values: Vehicle Spec's `updated_at` moves only when the
 * value does (migration 0016), and contributing again always renews a result's
 * own time. What each result is made of is listed in config.ts (TOOL_OUTPUT_KEYS).
 */
import { TOOL_OUTPUT_KEYS } from './config';

export interface StampedOutput { value: number | null; updatedAt?: string | null }
export interface StampedSpec { label?: string | null; updated_at?: string | null }

const INFO = new Map(TOOL_OUTPUT_KEYS.map((o) => [o.key, o]));
const time = (s: string | null | undefined): number => (s ? Date.parse(s) : NaN);

/** Names of the inputs that changed after `key` was contributed; empty = up to date, or not known. */
export function movedSince(key: string, outputs: Record<string, StampedOutput>, spec: Record<string, StampedSpec>): string[] {
  const out = outputs[key], info = INFO.get(key);
  const at = time(out?.updatedAt);
  if (!info || !out || out.value === null || !Number.isFinite(at)) return [];
  return [
    ...(info.upstream ?? []).filter((k) => time(spec[k]?.updated_at) > at).map((k) => spec[k].label ?? k),
    ...(info.results ?? []).filter((k) => time(outputs[k]?.updatedAt) > at).map((k) => INFO.get(k)?.label ?? k),
  ];
}

/** One sentence for a page: "Total mass and Front track changed after this was contributed". */
export function movedText(moved: string[]): string {
  const names = moved.length > 3 ? [...moved.slice(0, 2), `${moved.length - 2} more inputs`] : moved;
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? '';
  return `${list} changed after this was contributed`;
}
