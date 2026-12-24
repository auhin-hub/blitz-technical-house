import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeyedSaver } from './keyed-saver';
import { numVal, setNum, toNum } from './fields';

vi.mock('./store', () => ({ saveToolOutputs: vi.fn(), isOffline: () => false, OFFLINE_WRITE: '' }));
import { publishQuestion, outNum } from './publish';

describe('KeyedSaver', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('saves both rows when two are edited in quick succession', () => {
    const sent: [string, number][] = [];
    const s = new KeyedSaver<number>((k, v) => { sent.push([k, v]); });
    s.touch('mass_total', 270); vi.advanceTimersByTime(100); s.touch('wheelbase', 1560);
    vi.runAllTimers();
    expect(sent).toEqual([['mass_total', 270], ['wheelbase', 1560]]);
  });

  it('sends one row once, with the last value typed', () => {
    const sent: [string, number][] = [];
    const s = new KeyedSaver<number>((k, v) => { sent.push([k, v]); });
    s.touch('mass_total', 2); s.touch('mass_total', 27); s.touch('mass_total', 270);
    vi.runAllTimers();
    expect(sent).toEqual([['mass_total', 270]]);
  });

  it('flushes what is waiting when the page is leaving', () => {
    const sent: [string, number, boolean][] = [];
    const s = new KeyedSaver<number>((k, v, leaving) => { sent.push([k, v, leaving]); });
    s.touch('a', 1); s.touch('b', 2); s.flush(true); vi.runAllTimers();
    expect(sent).toEqual([['a', 1, true], ['b', 2, true]]);
  });
});

describe('number boxes', () => {
  const box = (value: string) => ({ value }) as HTMLInputElement;
  it('reads a blank box as "no number", not zero', () => {
    expect(numVal(box(''))).toBeNaN();
    expect(numVal(box('  '))).toBeNaN();
    expect(numVal(null)).toBeNaN();
    expect(numVal(box('0'))).toBe(0);
    expect(numVal(box('1.5'))).toBe(1.5);
  });
  it('round-trips a blank through JSON', () => {
    const saved = JSON.parse(JSON.stringify({ a: numVal(box('')), b: 0 }));
    const a = box('9'), b = box('9'), c = box('9');
    setNum(a, saved.a); setNum(b, saved.b); setNum(c, saved.c);
    expect([a.value, b.value, c.value]).toEqual(['', '0', '9']);   // c was never saved: default stays
  });
  it('reads a blank shared value as NaN', () => {
    expect(toNum(null)).toBeNaN(); expect(toNum(undefined)).toBeNaN(); expect(toNum('')).toBeNaN();
    expect(toNum('0.5')).toBe(0.5); expect(toNum(0)).toBe(0);
  });
});

describe('publishing results', () => {
  const ok = [{ label: 'Peak power', value: 41 }];
  it('publishes real numbers without asking', () => { expect(publishQuestion(ok, false)).toBeNull(); });
  it('asks before publishing untouched example values', () => { expect(publishQuestion(ok, true)).toMatch(/example values/); });
  it('asks before blanking a published result, and names it', () => {
    expect(publishQuestion([...ok, { label: 'Final drive', value: null }], false)).toMatch(/Final drive/);
  });
  it('turns anything that is not a number into a blank', () => {
    expect([outNum(NaN), outNum(Infinity), outNum(''), outNum(undefined), outNum('Front'), outNum(1.23456, 2)]).toEqual([null, null, null, null, null, 1.23]);
  });
});
