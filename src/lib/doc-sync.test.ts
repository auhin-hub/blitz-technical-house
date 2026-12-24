import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocSync, STATE_CONFLICT, sameStamp, type DocIo, type StateVersion } from './doc-sync';

/** A pretend server holding one row, with the same version check as the real one. */
function server(initial: { data: string; version: string } | null) {
  let n = 0;
  const s = {
    row: initial as { data: string; version: string } | null,
    loadError: null as string | null,
    writeError: null as string | null,
    offline: false,
    writes: [] as { data: string; expected: StateVersion; leaving: boolean; unsure: boolean }[],
    hold: null as Promise<void> | null,
    teammateSaves(data: string) { s.row = { data, version: `team-${++n}` }; return s.row.version; },
  };
  const io: DocIo<string> = {
    isOffline: () => s.offline,
    async load() {
      if (s.loadError) return { data: null, version: null, error: s.loadError };
      return { data: s.row?.data ?? null, version: s.row?.version ?? null, error: null };
    },
    async write(data, expected, opts) {
      s.writes.push({ data, expected, ...opts });
      if (s.hold) await s.hold;
      if (s.writeError) return { error: s.writeError, version: expected };
      if ((s.row?.version ?? null) !== expected) return { error: STATE_CONFLICT, version: expected };
      s.row = { data, version: `mine-${++n}` };
      return { error: null, version: s.row.version };
    },
  };
  return { s, io };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('saving a shared document', () => {
  it('never saves over data it failed to load', async () => {
    const { s, io } = server({ data: 'the team rows', version: 'v1' });
    s.loadError = 'service unavailable';
    const doc = new DocSync({ io, read: () => 'example rows' });
    expect(await doc.load()).toBeNull();
    expect(doc.loadFailed).toBe(true);
    s.loadError = null;                        // the network comes back
    doc.touch(); await vi.runAllTimersAsync();
    expect(s.writes).toHaveLength(0);
    expect(s.row!.data).toBe('the team rows');
    expect(doc.status.phase).toBe('load-failed');
  });

  it('treats "nothing saved yet" as a normal first save', async () => {
    const { s, io } = server(null);
    const doc = new DocSync({ io, read: () => 'first' });
    await doc.load();
    expect(doc.neverSaved).toBe(true);
    doc.touch(); await vi.runAllTimersAsync();
    expect(s.row!.data).toBe('first');
    expect(doc.neverSaved).toBe(false);
  });

  it('stops instead of overwriting a teammate, and can then keep mine', async () => {
    const { s, io } = server({ data: 'old', version: 'v1' });
    const doc = new DocSync({ io, read: () => 'my edit' });
    await doc.load();
    s.teammateSaves('their edit');
    doc.touch(); await vi.runAllTimersAsync();
    expect(doc.status.phase).toBe('conflict');
    expect(s.row!.data).toBe('their edit');
    doc.touch(); await vi.runAllTimersAsync();       // typing on does not sneak it through
    expect(s.row!.data).toBe('their edit');
    await doc.keepMine();
    expect(s.row!.data).toBe('my edit');
    expect(doc.status.phase).toBe('saved');
  });

  it('sends an edit made just before leaving', async () => {
    const { s, io } = server({ data: 'old', version: 'v1' });
    const doc = new DocSync({ io, read: () => 'last edit' });
    await doc.load();
    doc.touch();
    await doc.flush(true);                            // before the typing pause is over
    expect(s.writes).toEqual([{ data: 'last edit', expected: 'v1', leaving: true, unsure: false }]);
    await vi.runAllTimersAsync();
    expect(s.writes).toHaveLength(1);
  });

  it('does not race itself when a save is slower than the typing', async () => {
    const { s, io } = server({ data: 'old', version: 'v1' });
    let text = 'a', release = () => {};
    s.hold = new Promise((r) => { release = r; });
    const doc = new DocSync({ io, read: () => text });
    await doc.load();
    doc.touch(); await vi.advanceTimersByTimeAsync(700);
    text = 'ab'; doc.touch(); await vi.advanceTimersByTimeAsync(700);
    expect(s.writes).toHaveLength(1);                 // the second waits its turn
    s.hold = null; release(); await vi.runAllTimersAsync();
    expect(s.row!.data).toBe('ab');
    expect(doc.status.phase).toBe('saved');
    expect(doc.dirty).toBe(false);
  });

  it('flags the overlap when leaving with a save still in the air', async () => {
    const { s, io } = server({ data: 'old', version: 'v1' });
    let text = 'a', release = () => {};
    s.hold = new Promise((r) => { release = r; });
    const doc = new DocSync({ io, read: () => text });
    await doc.load();
    doc.touch(); await vi.advanceTimersByTimeAsync(700);
    text = 'ab'; doc.touch();
    const bye = doc.flush(true);
    expect(s.writes[1]).toMatchObject({ data: 'ab', leaving: true, unsure: true });
    release(); await bye;
  });

  it('keeps the edit when a save fails, and retries it', async () => {
    const { s, io } = server({ data: 'old', version: 'v1' });
    const doc = new DocSync({ io, read: () => 'new' });
    await doc.load();
    s.writeError = 'timeout';
    doc.touch(); await vi.runAllTimersAsync();
    expect(doc.status).toEqual({ phase: 'save-failed', message: 'timeout' });
    expect(doc.dirty).toBe(true);
    s.writeError = null;
    await doc.retry();
    expect(s.row!.data).toBe('new');
  });

  it('does not call its own cut-off save a conflict', async () => {
    const { s, io } = server({ data: 'old', version: 'v1' });
    const doc = new DocSync({ io, read: () => 'new' });
    await doc.load();
    const write = io.write;
    io.write = async () => { throw new Error('Failed to fetch'); };
    doc.touch(); await vi.runAllTimersAsync();
    expect(doc.status.phase).toBe('save-failed');
    io.write = write;
    await doc.retry();
    expect(s.writes[0].unsure).toBe(true);
    s.writes.length = 0; doc.touch(); await vi.runAllTimersAsync();
    expect(s.writes[0].unsure).toBe(false);          // an answered save settles it
  });

  it('holds the edit while offline and never pretends it saved', async () => {
    const { s, io } = server({ data: 'old', version: 'v1' });
    const doc = new DocSync({ io, read: () => 'new' });
    await doc.load();
    s.offline = true;
    doc.touch(); await vi.runAllTimersAsync();
    expect(doc.status.phase).toBe('offline');
    expect(s.writes).toHaveLength(0);
    s.offline = false;
    await doc.retry();
    expect(s.row!.data).toBe('new');
  });
});

describe('live updates', () => {
  it('ignores the echo of our own save', async () => {
    const { s, io } = server({ data: 'old', version: 'v1' });
    const doc = new DocSync({ io, read: () => 'new' });
    await doc.load();
    doc.touch(); await vi.runAllTimersAsync();
    await doc.remote(s.row!.version);
    expect(doc.status.phase).toBe('saved');
  });

  it('offers a newer version, or a choice when I have unsaved edits', async () => {
    const { s, io } = server({ data: 'old', version: 'v1' });
    const doc = new DocSync({ io, read: () => 'new' });
    await doc.load();
    await doc.remote(s.teammateSaves('theirs'));
    expect(doc.status.phase).toBe('newer');
    await doc.load();
    doc.touch();
    await doc.remote(s.teammateSaves('theirs again'));
    expect(doc.status.phase).toBe('conflict');
  });
});

describe('sameStamp', () => {
  it('ignores trailing zeros only', () => {
    expect(sameStamp('2026-12-24T08:15:00.120000+00:00', '2026-12-24T08:15:00.12+00:00')).toBe(true);
    expect(sameStamp('2026-12-24T08:15:00.000+00:00', '2026-12-24T08:15:00+00:00')).toBe(true);
    expect(sameStamp('2026-12-24T08:15:00.12+00:00', '2026-12-24T08:15:00.13+00:00')).toBe(false);
    expect(sameStamp('2026-12-24T08:15:10+00:00', '2026-12-24T08:15:1+00:00')).toBe(false);
    expect(sameStamp(null, 'x')).toBe(false);
  });
});
