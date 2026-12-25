/**
 * Spec snapshots (feature review Tier 2 #4).
 *
 * A snapshot is the whole shared state at one moment: every Master row (value,
 * text, frozen flag and gate), every contributed result, what the team has entered
 * in every tool, and the gates, Task Map and library lists. Three jobs:
 *   1. a backup, because the free tier has no automatic ones (BRIEF §J). One is
 *      taken by itself each week, by whoever opens the home page first;
 *   2. a gate baseline — "this is the car we signed off at G3";
 *   3. a diff, so you can see what has moved since then.
 *
 * Restoring is deliberately narrow: it walks the differences and writes each one
 * through the normal freeze-aware path, so a restore shows up in the Change Log
 * key by key with a reason, exactly like any other edit. There is no silent
 * bulk overwrite. A tool's inputs are restored one tool at a time, and the state
 * they replace is kept as a snapshot of its own first.
 */
import { supabase } from './supabase';
import { loadMaster, editFrozenParam, editFrozenText, isOffline } from './store';
import { mutateToolRow } from './team-doc';
import { toolName } from './tool-names';
import type { SpecRow } from './master';

export interface SnapshotSpecRow {
  key: string; label: string | null; unit: string | null;
  value: number | null; text_value: string | null;
  frozen: boolean; frozen_gate: string | null; source: string | null;
}
export interface SnapshotOutputRow { tool: string; key: string; label: string | null; value: number | null; unit: string | null; }
export interface SnapshotToolRow { tool: string; data: unknown; }
export interface SnapshotPayload {
  spec: SnapshotSpecRow[];
  outputs: SnapshotOutputRow[];
  /** What the team entered in each tool. Missing in snapshots from before 24 December 2026. */
  tools?: SnapshotToolRow[];
  /** Other shared tables, whole. Kept in the JSON download; not restored from the page. */
  tables?: Record<string, unknown[]>;
  version: 1;
}
const OTHER_TABLES = ['gates', 'taskmap_activities', 'taskmap_dependencies', 'taskmap_buckets', 'taskmap_phases', 'taskmap_loops', 'tyre_results', 'resource_folders', 'resources'];

export interface SnapshotMeta {
  id: string; label: string; note: string | null; gate: string | null;
  taken_at: string; actor_email: string | null;
}
export interface Snapshot extends SnapshotMeta { payload: SnapshotPayload; }

/**
 * Capture the current shared state (no write). A backup with a hole in it is worse
 * than none, so a part that cannot be read is an error, not an empty list.
 */
export async function captureState(): Promise<{ payload: SnapshotPayload | null; error: string | null }> {
  const fail = (error: string) => ({ payload: null, error });
  if (isOffline()) return fail('No connection: a snapshot needs the live data.');
  const [rows, outs, tools, ...rest] = await Promise.all([
    loadMaster(),
    supabase.from('tool_outputs').select('tool,key,label,value,unit'),
    supabase.from('tool_state').select('tool,data').order('tool'),
    ...OTHER_TABLES.map((t) => supabase.from(t).select('*')),
  ]);
  if (!Object.keys(rows).length) return fail('Nothing to snapshot — Vehicle Spec did not load.');
  if (outs.error) return fail(`The saved tool results did not load: ${outs.error.message}`);
  if (tools.error) return fail(`The tools' saved inputs did not load: ${tools.error.message}`);
  const spec: SnapshotSpecRow[] = Object.values(rows).map((r: SpecRow & any) => ({
    key: r.key, label: r.label ?? null, unit: r.unit ?? null,
    value: r.value === undefined ? null : (r.value as number | null),
    text_value: (r as any).text_value ?? null,
    frozen: !!r.frozen, frozen_gate: r.frozen_gate ?? null, source: (r as any).source ?? null,
  }));
  const outputs: SnapshotOutputRow[] = ((outs.data ?? []) as any[]).map((o) => ({
    tool: o.tool, key: o.key, label: o.label ?? null,
    value: o.value === null || o.value === undefined ? null : Number(o.value), unit: o.unit ?? null,
  }));
  const tables: Record<string, unknown[]> = {};
  // A table whose migration was never run is simply not there; the rest still counts.
  OTHER_TABLES.forEach((t, i) => { if (!rest[i].error) tables[t] = rest[i].data ?? []; });
  return { payload: { spec, outputs, tools: (tools.data ?? []) as SnapshotToolRow[], tables, version: 1 }, error: null };
}

/** Take and store a snapshot. Returns its id, or an error message. */
export async function takeSnapshot(label: string, note?: string, gate?: string): Promise<{ id: string | null; error: string | null }> {
  const { payload, error: failed } = await captureState();
  if (!payload) return { id: null, error: failed };
  const { data, error } = await supabase
    .from('spec_snapshots')
    .insert({ label, note: note ?? null, gate: gate ?? null, payload })
    .select('id')
    .maybeSingle();
  return { id: (data as any)?.id ?? null, error: error ? error.message : null };
}

export const WEEKLY_LABEL = 'Weekly backup (automatic)';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** Is it time for a backup? `last` = when the newest snapshot of any kind was taken. */
export const backupDue = (last: string | null, now = Date.now()): boolean => !last || now - Date.parse(last) >= WEEK_MS;

/**
 * Take the weekly backup if none was taken in the last seven days. There is no
 * server to run a timer on, so the first member to open the home page does it.
 * A failed check never counts as "there is none", or a bad connection would fill
 * the list. Returns when the newest snapshot was taken.
 */
export async function weeklyBackup(): Promise<{ last: string | null; error: string | null }> {
  if (isOffline()) return { last: null, error: 'offline' };
  const { data, error } = await supabase
    .from('spec_snapshots').select('taken_at').order('taken_at', { ascending: false }).limit(1);
  if (error) return { last: null, error: error.message };
  const last = ((data?.[0] as { taken_at?: string } | undefined)?.taken_at) ?? null;
  if (!backupDue(last)) return { last, error: null };
  const res = await takeSnapshot(WEEKLY_LABEL);
  return res.error ? { last, error: res.error } : { last: new Date().toISOString(), error: null };
}

/** Snapshot list, newest first (metadata only — payloads can be large). */
export async function loadSnapshots(limit = 50): Promise<SnapshotMeta[]> {
  const { data, error } = await supabase
    .from('spec_snapshots').select('id,label,note,gate,taken_at,actor_email')
    .order('taken_at', { ascending: false }).limit(limit);
  return error || !data ? [] : (data as SnapshotMeta[]);
}

export async function loadSnapshot(id: string): Promise<Snapshot | null> {
  const { data, error } = await supabase
    .from('spec_snapshots').select('id,label,note,gate,taken_at,actor_email,payload')
    .eq('id', id).maybeSingle();
  return error || !data ? null : (data as Snapshot);
}

/** Lead-only (RLS enforces it). */
export async function deleteSnapshot(id: string): Promise<string | null> {
  const { error } = await supabase.from('spec_snapshots').delete().eq('id', id);
  return error ? error.message : null;
}

export type DiffKind = 'changed' | 'added' | 'removed' | 'froze' | 'thawed';
export interface DiffRow {
  key: string; label: string; kind: DiffKind;
  then: number | string | null; now: number | string | null;
  frozenNow: boolean;
}

/**
 * What has moved since a snapshot. `added` = a key that exists now but not then;
 * `removed` = the other way round (a key retired from the seed).
 */
export async function diffAgainstNow(snap: SnapshotPayload): Promise<DiffRow[]> {
  const nowRows = await loadMaster();
  const then = new Map(snap.spec.map((r) => [r.key, r]));
  const out: DiffRow[] = [];

  for (const [key, r] of Object.entries(nowRows)) {
    const t = then.get(key);
    const label = (r as any).label ?? key;
    const nowVal = (r as any).text_value ?? (r.value ?? null);
    if (!t) { out.push({ key, label, kind: 'added', then: null, now: nowVal, frozenNow: !!r.frozen }); continue; }
    const thenVal = t.text_value ?? (t.value ?? null);
    const valueMoved = String(thenVal ?? '') !== String(nowVal ?? '');
    if (valueMoved) out.push({ key, label, kind: 'changed', then: thenVal, now: nowVal, frozenNow: !!r.frozen });
    else if (t.frozen !== !!r.frozen) {
      out.push({ key, label, kind: r.frozen ? 'froze' : 'thawed', then: thenVal, now: nowVal, frozenNow: !!r.frozen });
    }
  }
  for (const [key, t] of then) {
    if (!nowRows[key]) out.push({ key, label: t.label ?? key, kind: 'removed', then: t.text_value ?? (t.value ?? null), now: null, frozenNow: false });
  }
  return out.sort((a, b) => a.key.localeCompare(b.key));
}

/** Same content, whatever order the keys come in. */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && sameData((a as any)[k], (b as any)[k]));
}

export interface ToolDiff { tool: string; name: string; gone: boolean; }
/** Tools whose saved inputs are not what they were. `null` = this snapshot is too old to hold them. */
export async function toolsMovedSince(snap: SnapshotPayload): Promise<{ moved: ToolDiff[] | null; error: string | null }> {
  if (!snap.tools) return { moved: null, error: null };
  const { data, error } = await supabase.from('tool_state').select('tool,data');
  if (error) return { moved: [], error: error.message };
  const now = new Map((data as SnapshotToolRow[]).map((r) => [r.tool, r.data]));
  const moved = snap.tools.filter((t) => !now.has(t.tool) || !sameData(now.get(t.tool), t.data))
    .map((t) => ({ tool: t.tool, name: toolName(t.tool), gone: !now.has(t.tool) }));
  return { moved: moved.sort((a, b) => a.name.localeCompare(b.name)), error: null };
}

/** Put one tool's inputs back as they were. What they are now is snapshotted first. */
export async function restoreTool(snap: Snapshot, tool: string): Promise<string | null> {
  const row = snap.payload.tools?.find((t) => t.tool === tool);
  if (!row) return 'this snapshot does not hold that tool';
  const before = await takeSnapshot(`Before restoring ${toolName(tool)}`, `Restored from "${snap.label}"`);
  if (before.error) return `nothing was changed, because today's state could not be saved first (${before.error})`;
  return mutateToolRow<unknown>(tool, () => row.data);
}

/**
 * Write a snapshot's values back, key by key, through the freeze-aware path so
 * every one lands in the Change Log with a reason. Only `changed` rows are
 * touched — never freeze flags, and never keys the snapshot does not know.
 * Returns per-key errors (empty means all applied).
 */
export async function restoreSnapshot(
  snap: Snapshot,
  keys?: string[],
): Promise<{ applied: number; errors: { key: string; error: string }[] }> {
  const diff = (await diffAgainstNow(snap.payload)).filter((d) => d.kind === 'changed');
  const wanted = keys ? diff.filter((d) => keys.includes(d.key)) : diff;
  const reason = `Restored from snapshot "${snap.label}" (${new Date(snap.taken_at).toLocaleString()})`;
  const errors: { key: string; error: string }[] = [];
  let applied = 0;

  // Always go through the change-logged RPC path (edit_param / edit_param_text),
  // frozen or not: it records every value change in the Change Log (a reason is
  // only *required* when the key is frozen). So a restore is always auditable —
  // which is what the page promises (audit P1-9).
  for (const d of wanted) {
    const t = snap.payload.spec.find((r) => r.key === d.key)!;
    let err: string | null = null;
    if (t.text_value != null) {
      err = await editFrozenText(d.key, t.text_value, reason);
    } else if (t.value != null && Number.isFinite(Number(t.value))) {
      err = await editFrozenParam(d.key, Number(t.value), reason);
    } else {
      continue;   // the snapshot had no value for this key; leave the live one alone
    }
    if (err) errors.push({ key: d.key, error: err }); else applied++;
  }
  return { applied, errors };
}

/** A snapshot as CSV, for the Excel archive. */
export function snapshotCsv(snap: Snapshot): string {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = ['section,key,label,unit,value,text_value,frozen,frozen_gate,source'];
  for (const r of snap.payload.spec) {
    lines.push(['spec', r.key, r.label, r.unit, r.value, r.text_value, r.frozen, r.frozen_gate, r.source].map(esc).join(','));
  }
  for (const o of snap.payload.outputs) {
    lines.push(['output', o.key, o.label, o.unit, o.value, '', '', '', o.tool].map(esc).join(','));
  }
  return lines.join('\r\n');
}
