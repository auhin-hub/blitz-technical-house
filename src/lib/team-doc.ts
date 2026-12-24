/**
 * A shared document on a page: one `tool_state` row the whole team edits.
 *
 *   const doc = teamDoc<Saved>({ tool: 'budget', status: el, read: () => ({ rows, log }) });
 *   const saved = await doc.load();      // null = nothing saved yet, or load failed
 *   ...                                  // on every edit:
 *   doc.save();
 *
 * The rules are in doc-sync.ts (tested); this file is the wiring: Supabase, the
 * status line, the "someone else changed this" bar, and the last-chance save when
 * the page is closed. There is deliberately no unversioned save any more.
 */
import { supabase } from './supabase';
import { DocSync, STATE_CONFLICT, type DocIo, type DocStatus, type LoadResult, type StateVersion, type WriteResult } from './doc-sync';
import { sendLeaving, leavingUserId, sessionUserId, onLeaving, warnBeforeLeaving, fitsKeepalive } from './leaving';
import { subscribeLive } from './realtime';
import { esc } from './html';
import { keepCopy, readCopy, looksOffline, sinceLabel } from './offline';
import { isViewOnly, VIEW_ONLY_NOTE } from './roles';

export const isOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * Read a row with its version. A failed read is an `error`, never "no data".
 * With no network it is the copy this browser last loaded, marked `cachedAt`. That
 * is safe to edit on: it carries its version, so a later save of it is refused if
 * a teammate has saved since.
 */
export async function readToolRow<T>(tool: string): Promise<LoadResult<T>> {
  const offlineCopy = (why: string): LoadResult<T> => {
    const c = readCopy<{ data: T | null; version: StateVersion }>(`tool:${tool}`);
    return c ? { ...c.value, error: null, cachedAt: c.at } : { data: null, version: null, error: why };
  };
  if (isOffline()) return offlineCopy('no connection, and this has not been opened on this device before');
  const { data, error } = await supabase.from('tool_state').select('data,updated_at').eq('tool', tool).maybeSingle();
  if (error) return looksOffline(error.message) ? offlineCopy(error.message) : { data: null, version: null, error: error.message };
  const row = { data: ((data as any)?.data ?? null) as T | null, version: ((data as any)?.updated_at ?? null) as StateVersion };
  if (row.version) keepCopy(`tool:${tool}`, row);
  return { ...row, error: null };
}

/** PostgREST answers with a code; a request that never got an answer has none. */
const lostRequest = (e: { code?: string }) => !e.code;

/**
 * Write a row only if it is still the version we read. `unsure` = an earlier write
 * of ours was cut off, so a row last written by us also counts as "ours".
 */
export async function writeToolRow(tool: string, data: unknown, expected: StateVersion, unsure = false): Promise<WriteResult> {
  const updated_by = await sessionUserId();
  if (expected === null) {
    // We believe no row exists. A unique violation means one appeared meanwhile.
    const { data: ins, error } = await supabase.from('tool_state').insert({ tool, data, updated_by }).select('updated_at').maybeSingle();
    if (!error) return { error: null, version: (ins as any)?.updated_at ?? null };
    if (error.code !== '23505') return { error: error.message, version: null, lost: lostRequest(error) };
    if (!unsure || !updated_by) return { error: STATE_CONFLICT, version: null };
  }
  let q = supabase.from('tool_state').update({ data, updated_by }).eq('tool', tool);
  if (expected === null) q = q.eq('updated_by', updated_by!);
  else if (unsure && updated_by) q = q.or(`updated_at.eq."${expected}",updated_by.eq.${updated_by}`);
  else q = q.eq('updated_at', expected);
  const { data: rows, error } = await q.select('updated_at');
  if (error) return { error: error.message, version: expected, lost: lostRequest(error) };
  if (!rows?.length) return { error: STATE_CONFLICT, version: expected };
  return { error: null, version: (rows[0] as any).updated_at ?? null };
}

/** The same write, in a form that survives the page closing. */
async function writeToolRowLeaving(tool: string, data: unknown, expected: StateVersion, unsure: boolean): Promise<WriteResult> {
  const updated_by = leavingUserId();
  const q = encodeURIComponent;
  const match = expected === null ? '' : unsure && updated_by
    ? `&or=(updated_at.eq.${q(`"${expected}"`)},updated_by.eq.${q(updated_by)})`
    : `&updated_at=eq.${q(expected)}`;
  // If our first-ever save was cut off it may or may not have created the row, and an
  // insert could be refused: upsert, so the newer text wins over our own older one.
  const sent = expected === null
    ? sendLeaving('POST', `tool_state?select=updated_at${unsure ? '&on_conflict=tool' : ''}`, { tool, data, updated_by }, unsure)
    : sendLeaving('PATCH', `tool_state?tool=eq.${q(tool)}${match}&select=updated_at`, { data, updated_by });
  if (!sent) return writeToolRow(tool, data, expected, unsure);      // too big or signed out: best effort
  const res = await sent;
  if (res.status === 409) return { error: STATE_CONFLICT, version: expected };
  if (!res.ok) return { error: `HTTP ${res.status}`, version: expected };
  const rows = await res.json().catch(() => []);
  if (!rows.length) return { error: STATE_CONFLICT, version: expected };
  return { error: null, version: rows[0].updated_at ?? null };
}

/**
 * Change part of a shared row (add one preset, delete one iteration): read, apply,
 * write, and start over if somebody else got in between. A failed read is an
 * error, so it can never turn into "the list was empty".
 */
export async function mutateToolRow<T>(tool: string, change: (current: T | null) => T): Promise<string | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const cur = await readToolRow<T>(tool);
    if (cur.error) return cur.error;
    const res = await writeToolRow(tool, change(cur.data), cur.version);
    if (res.error !== STATE_CONFLICT) return res.error;
  }
  return 'several people are saving this at once, try again';
}

export interface TeamDocOptions<T> {
  tool: string;
  /** Snapshot of the document as it stands on the page. */
  read: () => T;
  /** The "Saving…" line. The conflict bar goes just above it. */
  status?: HTMLElement | null;
  /** Take over a newer version in place. Without it "Load theirs" reloads the page. */
  apply?: (data: T) => void;
  wait?: number;
  savedText?: string;
  /** The tool, when it starts with example inputs: it says so until the team saves its own. */
  examplesIn?: ParentNode;
}

export interface TeamDoc<T> {
  load(): Promise<T | null>;
  save(): void;
  readonly loadFailed: boolean;
  readonly neverSaved: boolean;
}

const OFFLINE_TEXT = 'Offline: not saved yet. Keep this page open and it will save when you reconnect.';
const docs = new Map<string, DocSync<any>>();
/** The database refused a save because this account is a viewer: stop trying on this page. */
let viewOnly = false;
let wired = false;

/** One set of page-level listeners and one live channel, however many documents. */
function wirePage(): void {
  if (wired) return;
  wired = true;
  onLeaving(() => { for (const d of docs.values()) void d.flush(true); });
  warnBeforeLeaving(() => [...docs.values()].some((d) => d.dirty && (
    ['conflict', 'save-failed', 'offline'].includes(d.status.phase) || isOffline() || !fitsKeepalive(JSON.stringify(d.current())))));
  window.addEventListener('online', () => { for (const d of docs.values()) void d.reconnect(); });
  subscribeLive({
    name: 'team-docs', tables: ['tool_state'],
    onChange: (events) => {
      for (const e of events) {
        const tool = (e.row?.tool ?? e.old?.tool) as string | undefined;
        if (tool && e.row) void docs.get(tool)?.remote((e.row.updated_at as string) ?? null);
      }
    },
  });
}

export function teamDoc<T>(o: TeamDocOptions<T>): TeamDoc<T> {
  const io: DocIo<T> = {
    load: () => readToolRow<T>(o.tool),
    write: (data, expected, w) => (w.leaving ? writeToolRowLeaving : writeToolRow)(o.tool, data, expected, w.unsure),
    isOffline,
  };
  const say = (text: string, colour: string) => { if (o.status) { o.status.textContent = text; o.status.style.color = colour; } };
  let bar: HTMLElement | null = null;
  const closeBar = () => { bar?.remove(); bar = null; };

  function showBar(text: string, buttons: { label: string; run: () => void }[]): void {
    closeBar();
    bar = document.createElement('div');
    bar.setAttribute('data-conflict', '');
    bar.setAttribute('role', 'alert');
    bar.className = 'doc-bar';
    bar.innerHTML = `<span style="flex:1 1 16rem;">${esc(text)}</span>`;
    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn btn-ghost'; btn.textContent = b.label;
      btn.addEventListener('click', b.run);
      bar.appendChild(btn);
    }
    const host = o.status?.parentElement;
    if (host) host.insertBefore(bar, o.status!); else document.querySelector('main')?.prepend(bar);
  }

  const takeTheirs = async () => {
    sync.discard();
    if (!o.apply) { location.reload(); return; }
    const data = await sync.load();
    if (data) { o.apply(data); say('Loaded the newer version ✓', 'var(--state-linked)'); }
  };

  // Every calculator opens with example inputs filled in. Until somebody saves real
  // ones, nothing on screen describes the team's car, so say that above the numbers.
  let example: HTMLElement | null = null;
  const showExample = (on: boolean) => {
    if (!on) { example?.remove(); example = null; return; }
    const body = o.examplesIn?.querySelector('.ct-body, [data-example-here]');
    if (example || !body) return;
    example = document.createElement('p');
    example.className = 'example-note';
    example.textContent = "Example numbers: nobody has entered the team's own here yet. The first change you make is saved for everyone.";
    body.before(example);
  };

  const show = (s: DocStatus): void => {
    if (s.phase === 'dirty') showExample(false);
    switch (s.phase) {
      case 'loading': break;
      case 'clean': closeBar(); say('', ''); break;
      case 'cached':
        say(`Offline: these are the numbers this device loaded ${sinceLabel(s.message ?? '')}. Changes save when you reconnect.`, 'var(--amber-text)');
        break;
      case 'dirty': say('Not saved yet…', 'var(--ink-3)'); break;
      case 'saving': say('Saving…', 'var(--ink-3)'); break;
      case 'saved': closeBar(); say(o.savedText ?? 'Saved ✓', 'var(--state-linked)'); break;
      case 'offline': say(OFFLINE_TEXT, 'var(--amber-text)'); break;
      case 'save-failed':
        if (isViewOnly(s.message)) {             // not a fault: nothing to retry, nothing to lose
          viewOnly = true; sync.discard(); closeBar(); say(VIEW_ONLY_NOTE, 'var(--ink-3)');
          break;
        }
        say(`Save failed: ${s.message}`, 'var(--heritage)');
        showBar('Your last change did not save. It is still on this page.', [{ label: 'Try again', run: () => void sync.retry() }]);
        break;
      case 'load-failed':
        say(`Could not load: ${s.message}`, 'var(--heritage)');
        showBar("The team's saved data could not be loaded, so what you see here is only the example set. Saving is off to protect the real data.",
          [{ label: 'Try again', run: () => location.reload() }]);
        break;
      case 'conflict':
        say('Not saved: someone else changed this', 'var(--amber-text)');
        showBar('Another member changed this while you were editing.', [
          { label: 'Load theirs', run: () => void takeTheirs() },
          { label: 'Keep mine', run: () => void sync.keepMine() },
        ]);
        break;
      case 'newer':
        showBar('Another member saved a newer version.', [{ label: 'Load it', run: () => void takeTheirs() }]);
        break;
    }
  };

  const sync = new DocSync<T>({ io, read: o.read, wait: o.wait, onStatus: show });
  docs.set(o.tool, sync);
  wirePage();
  return {
    load: async () => { const data = await sync.load(); showExample(sync.neverSaved); return data; },
    save: () => { if (viewOnly) say(VIEW_ONLY_NOTE, 'var(--ink-3)'); else sync.touch(); },
    get loadFailed() { return sync.loadFailed; },
    get neverSaved() { return sync.neverSaved; },
  };
}
