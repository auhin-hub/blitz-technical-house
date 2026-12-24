/**
 * The rules for saving a shared document (one `tool_state` row), with no DOM and
 * no network in here so they can be tested.
 *
 * Every list and calculator used to carry its own load-then-upsert, and all of
 * them shared four ways to lose a teammate's work (audit 2026-12-24):
 *
 *   1. a load that FAILED looked the same as "nothing saved yet", so the page
 *      showed its example rows and the next keystroke saved those over the team's;
 *   2. the last person to save won, silently;
 *   3. an edit made just before leaving the page was never sent;
 *   4. a save slower than the typing pause raced the next one.
 *
 * So: nothing is written until a load has succeeded, every write names the
 * version it is based on, writes never overlap, and `flush(true)` is the last
 * chance to send when the page is going away.
 */

/** A save that lost a race: somebody else wrote the row after we read it. */
export const STATE_CONFLICT = 'STATE_CONFLICT';

/** `updated_at` as last seen; null = no row exists yet. */
export type StateVersion = string | null;

export interface WriteOpts {
  /** The page is going away: the request has to outlive it. */
  leaving: boolean;
  /**
   * One of our own writes is still in the air, or was cut off without an answer, so
   * the row may already be on a version of ours that we never heard about.
   */
  unsure: boolean;
}

export interface WriteResult {
  error: string | null;
  version: StateVersion;
  /** The request died without an answer: it may or may not have landed. */
  lost?: boolean;
}

export interface LoadResult<T> {
  data: T | null;
  version: StateVersion;
  error: string | null;
  /** Set when there was no network and this is the copy kept on this device. */
  cachedAt?: string;
}

export interface DocIo<T> {
  load(): Promise<LoadResult<T>>;
  write(data: T, expected: StateVersion, opts: WriteOpts): Promise<WriteResult>;
  isOffline(): boolean;
}

export type DocPhase =
  | 'loading' | 'clean' | 'cached' | 'dirty' | 'saving' | 'saved'
  | 'load-failed' | 'save-failed' | 'offline' | 'conflict' | 'newer';

export interface DocStatus { phase: DocPhase; message?: string }

export interface DocSyncOptions<T> {
  io: DocIo<T>;
  /** The document as it stands on the page right now. */
  read: () => T;
  onStatus?: (s: DocStatus) => void;
  /** Typing pause before a save, ms. */
  wait?: number;
}

/** Timestamps from REST and from Realtime can differ in trailing zeros only. */
export const sameStamp = (a: StateVersion, b: StateVersion): boolean => {
  const norm = (s: StateVersion) => (s === null ? null : s.replace(/(\.\d*?)0+(?=[+Z-]|$)/, '$1').replace(/\.(?=[+Z-]|$)/, ''));
  return norm(a) === norm(b);
};

export class DocSync<T> {
  version: StateVersion = null;
  /** Edits on the page that the server has not confirmed. */
  dirty = false;
  status: DocStatus = { phase: 'loading' };

  private loaded = false;
  private conflicted = false;
  private touched = false;
  private lost = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inflight: Promise<void> | null = null;
  /** Versions THIS tab wrote, so the echo of our own save is not "someone else". */
  private mine: string[] = [];
  private readonly wait: number;

  constructor(private readonly o: DocSyncOptions<T>) { this.wait = o.wait ?? 600; }

  get loadFailed(): boolean { return this.status.phase === 'load-failed'; }
  /** The document as it stands on the page. */
  current(): T { return this.o.read(); }
  /** Loaded fine, nobody has ever saved it, and nobody has typed in it here either. */
  get neverSaved(): boolean { return this.loaded && this.version === null && !this.touched; }

  private set(phase: DocPhase, message?: string): void {
    this.status = { phase, message };
    this.o.onStatus?.(this.status);
  }

  /** Read the team's copy. Null means "nothing saved yet" OR "failed": check loadFailed. */
  async load(): Promise<T | null> {
    this.set('loading');
    const r = await this.fetch();
    if (r.error) { this.loaded = false; this.set('load-failed', r.error); return null; }
    this.version = r.version;
    this.loaded = true;
    this.conflicted = false;
    this.dirty = false;
    if (r.cachedAt) this.set('cached', r.cachedAt); else this.set('clean');
    return r.data;
  }

  private async fetch(): Promise<LoadResult<T>> {
    try { return await this.o.io.load(); } catch (e) { return { data: null, version: null, error: (e as Error).message || 'network error' }; }
  }

  /** The document changed on the page: save it after a pause. */
  touch(): void {
    // Saving on top of data we never managed to read is exactly how the team's
    // rows got replaced by example rows. Refuse, and keep saying why.
    if (!this.loaded) { if (this.loadFailed) this.set('load-failed', this.status.message); return; }
    this.dirty = true;
    this.touched = true;
    if (this.conflicted) { this.set('conflict'); return; }
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, this.wait);
    if (this.status.phase !== 'saving') this.set('dirty');
  }

  /** Send unsaved edits now. `leaving` = the page is going away. */
  async flush(leaving = false): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.loaded || !this.dirty || this.conflicted) return;
    if (this.o.io.isOffline()) { this.set('offline'); return; }
    if (this.inflight && !leaving) return;      // its completion re-checks `dirty`

    const overlapping = !!this.inflight;
    const run = this.send(leaving, overlapping || this.lost);
    if (!overlapping) {
      this.inflight = run.finally(() => { this.inflight = null; });
      await this.inflight;
      // Typed while that save was in the air: send the newer state too.
      if (this.dirty && !this.timer && this.status.phase === 'saved') await this.flush();
    } else await run;
  }

  private async send(leaving: boolean, unsure: boolean): Promise<void> {
    this.dirty = false;                          // an edit from here on sets it again
    this.set('saving');
    let r: WriteResult;
    try { r = await this.o.io.write(this.o.read(), this.version, { leaving, unsure }); }
    catch (e) { r = { error: (e as Error).message || 'network error', version: this.version, lost: true }; }
    this.lost = !!r.lost;

    if (r.error === STATE_CONFLICT) { this.dirty = true; this.conflicted = true; this.set('conflict'); return; }
    if (r.error) { this.dirty = true; this.set('save-failed', r.error); return; }
    if (r.version) { this.version = r.version; this.mine.push(r.version); if (this.mine.length > 50) this.mine.shift(); }
    this.set('saved');
  }

  /** Realtime says the row now carries this version. */
  async remote(stamp: StateVersion): Promise<void> {
    if (!this.loaded || stamp === null) return;
    if (this.inflight) await this.inflight;      // it may be the echo of the save in the air
    if (sameStamp(stamp, this.version) || this.mine.some((m) => sameStamp(m, stamp))) return;
    if (this.dirty) { this.conflicted = true; this.set('conflict'); } else this.set('newer');
  }

  /** "Keep mine": knowingly write over the newer version. */
  async keepMine(): Promise<void> {
    const r = await this.fetch();
    if (r.error) { this.set('save-failed', r.error); return; }
    this.version = r.version;
    this.conflicted = false;
    this.dirty = true;
    await this.flush();
  }

  /** Back online: send what is waiting, or find out whether the team has moved on. */
  async reconnect(): Promise<void> {
    if (this.dirty) { await this.flush(); return; }
    if (!this.loaded) return;                    // the "could not load" bar has its own button
    const r = await this.fetch();
    if (r.error || r.cachedAt) return;           // still no real answer
    if (this.dirty) { await this.flush(); return; }
    await this.remote(r.version);
    if (this.status.phase === 'cached') this.set('clean');
  }

  /** Try again after a failed or offline save. */
  async retry(): Promise<void> { if (this.dirty) await this.flush(); }

  /** Forget unsaved edits (about to load the other version). */
  discard(): void { if (this.timer) clearTimeout(this.timer); this.timer = null; this.dirty = false; this.conflicted = false; }
}
