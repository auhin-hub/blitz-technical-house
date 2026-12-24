import { describe, it, expect, vi } from 'vitest';
vi.mock('./supabase', () => ({ supabase: { auth: { onAuthStateChange: () => {} } } }));
import { movedSince, movedText } from './stale';
import { TOOL_OUTPUT_KEYS } from './config';
import { INPUT_LINKS } from './input-links';
import { PARAM_SEED } from './master';
import { unpublished } from './publish';
import { backupDue, sameData } from './snapshots';
import { toolName } from './tool-names';

const T = (min: number) => new Date(Date.UTC(2026, 0, 1, 12, min)).toISOString();
const spec = (over: Record<string, number> = {}) => Object.fromEntries(
  ['mass_total', 'mass_frac_front', 'unsprung_corner', 'motion_ratio', 'tyre_vert_stiffness', 'ride_freq_front'].map((k) => [k, { label: `L:${k}`, updated_at: T(over[k] ?? 0) }]));

describe('out-of-date results', () => {
  it('is quiet when nothing moved since the contribution', () => {
    expect(movedSince('spring_rate_front', { spring_rate_front: { value: 35, updatedAt: T(5) } }, spec())).toEqual([]);
  });
  it('names the Vehicle Spec value that moved', () => {
    expect(movedSince('spring_rate_front', { spring_rate_front: { value: 35, updatedAt: T(5) } }, spec({ mass_total: 9 }))).toEqual(['L:mass_total']);
  });
  it('names another tool\'s result that was contributed again', () => {
    const outs = { roll_stiff_front: { value: 300, updatedAt: T(5) }, roll_stiff_springs_front: { value: 290, updatedAt: T(6) } };
    expect(movedSince('roll_stiff_front', outs, spec())).toEqual(['Front roll stiffness from springs, at the wheels']);
  });
  it('says nothing when it cannot know: never contributed, blank, no time, unknown key', () => {
    const moved = spec({ mass_total: 9 });
    expect(movedSince('spring_rate_front', {}, moved)).toEqual([]);
    expect(movedSince('spring_rate_front', { spring_rate_front: { value: null, updatedAt: T(1) } }, moved)).toEqual([]);
    expect(movedSince('spring_rate_front', { spring_rate_front: { value: 35 } }, moved)).toEqual([]);
    expect(movedSince('not_a_result', { not_a_result: { value: 1, updatedAt: T(1) } }, moved)).toEqual([]);
  });
  it('reads as a sentence', () => {
    expect(movedText(['Total mass'])).toBe('Total mass changed after this was contributed');
    expect(movedText(['A', 'B'])).toBe('A and B changed after this was contributed');
    expect(movedText(['A', 'B', 'C', 'D', 'E'])).toBe('A, B and 3 more inputs changed after this was contributed');
  });

  it('every listed dependency exists, and none is itself', () => {
    const results = new Set(TOOL_OUTPUT_KEYS.map((o) => o.key)), params = new Set(PARAM_SEED.map((p) => p.key));
    for (const o of TOOL_OUTPUT_KEYS) {
      for (const k of o.upstream ?? []) expect(params.has(k), `${o.key} ← ${k}`).toBe(true);
      for (const k of o.results ?? []) { expect(results.has(k), `${o.key} ← ${k}`).toBe(true); expect(k).not.toBe(o.key); }
    }
  });
  it('a result a tool reads through a link is listed on something that tool contributes', () => {
    const made: Record<string, string[]> = {
      springs: ['roll_gradient', 'roll_gradient_dampers'], balance: ['roll_stiff_front', 'roll_stiff_rear', 'arb_front_needed'],
      vd_loadtransfer: ['tlltd_achieved'], lapsim: ['lap_time_s'],
    };
    for (const [tool, keys] of Object.entries(made)) {
      const listed = new Set(TOOL_OUTPUT_KEYS.filter((o) => keys.includes(o.key)).flatMap((o) => o.results ?? []));
      for (const l of Object.values(INPUT_LINKS[tool]).filter((x) => x.from === 'result')) expect(listed.has(l.key), `${tool} reads ${l.key}`).toBe(true);
    }
  });
});

describe('contribute again?', () => {
  const pub = { a: { value: 1.5, unit: '', label: '' }, b: { value: 2, unit: '', label: '' } };
  it('lists what differs from the published numbers', () => {
    expect(unpublished([{ key: 'a', label: 'A', value: 1.6 }, { key: 'b', label: 'B', value: 2 }], pub)).toEqual(['A']);
  });
  it('ignores blanks here and results never published', () => {
    expect(unpublished([{ key: 'a', label: 'A', value: null }, { key: 'c', label: 'C', value: 3 }], pub)).toEqual([]);
  });
});

describe('backups', () => {
  const now = Date.UTC(2026, 11, 24);
  it('is due after seven days, or when there is none', () => {
    expect(backupDue(null, now)).toBe(true);
    expect(backupDue('2026-12-17T00:00:00Z', now)).toBe(true);
    expect(backupDue('2026-12-17T00:00:01Z', now)).toBe(false);
  });
  it('compares saved inputs by content, not by key order', () => {
    expect(sameData({ a: 1, b: { c: [1, { d: null }] } }, { b: { c: [1, { d: null }] }, a: 1 })).toBe(true);
    expect(sameData({ a: 1 }, { a: 1, b: null })).toBe(false);
    expect(sameData([1, 2], [2, 1])).toBe(false);
    expect(sameData({ a: null }, { a: 0 })).toBe(false);
    expect(sameData([], {})).toBe(false);
  });
  it('names every saved row', () => {
    expect(toolName('springs')).toBe('Springs & dampers');
    expect(toolName('springs__iters')).toBe('Springs & dampers (saved iterations)');
    expect(toolName('something_new')).toBe('something_new');
  });
});
