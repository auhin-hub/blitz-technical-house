/**
 * Client-side data access for the shared stores (browser islands only).
 * Thin wrappers over Supabase so every calculator reads/writes the Master and
 * its own shared tool state the same way. RLS means an un-authed call returns
 * nothing rather than leaking data.
 */
import { supabase } from './supabase';
import type { SpecRow } from './master';
import { cacheMaster, readCachedMaster, looksOffline, sinceLabel, keepCopy, readCopy } from './offline';
import { readToolRow, mutateToolRow, isOffline } from './team-doc';
import { sessionUserId, sendLeaving, leavingUserId } from './leaving';

export { isOffline };

/** Columns we need; `text_value` only exists from migration 0008 onwards. */
const MASTER_COLS = 'key,label,symbol,unit,value,text_value,source,confidence,frozen,frozen_gate,updated_at';
const MASTER_COLS_LEGACY = 'key,label,symbol,unit,value,source,confidence,frozen,frozen_gate,updated_at';

/**
 * The last load error, if any. A schema lag (e.g. migration 0008 not run) used to
 * blank the whole Master silently; now we retry without the new column and record
 * the problem so the UI can say so instead of showing "—" everywhere.
 */
export let masterLoadError: string | null = null;

/** Load the whole Master, keyed by parameter key. Empty object if not signed in. */
export async function loadMaster(): Promise<Record<string, SpecRow>> {
  masterLoadError = null;
  const out: Record<string, SpecRow> = {};
  const offlineCopy = () => {
    const cached = readCachedMaster<Record<string, SpecRow>>();
    if (!cached) return null;
    masterLoadError = `Offline — showing the car numbers as cached ${sinceLabel(cached.at)}. Values may have moved; saving is disabled until you reconnect.`;
    return { ...cached.rows };
  };
  // The browser already knows there is no network: don't make the page wait for a timeout.
  if (isOffline()) { const copy = offlineCopy(); if (copy) return copy; }
  let { data, error } = await supabase
    .from('vehicle_spec').select(MASTER_COLS).order('display_order', { ascending: true });

  // Unknown column (PostgREST 42703) ⇒ migration 0008 hasn't been run. Degrade
  // loudly but keep the site usable with the legacy columns.
  if (error && /text_value|42703|column/i.test(error.message)) {
    const legacy = await supabase
      .from('vehicle_spec').select(MASTER_COLS_LEGACY).order('display_order', { ascending: true });
    if (!legacy.error && legacy.data) {
      masterLoadError = 'Vehicle Spec loaded without text keys — run migration 0008 (vehicle_spec.text_value).';
      data = legacy.data as any; error = null;
    }
  }
  if (error || !data) {
    // Offline (or the project is paused): fall back to the last Master this
    // browser loaded, and say how old it is — a stale shared number is only
    // acceptable when the page admits it (feature review Tier 2 #5).
    const copy = looksOffline(error?.message) ? offlineCopy() : null;
    if (copy) return copy;
    masterLoadError = error ? error.message : 'Vehicle Spec unavailable (not signed in?).';
    if (error) console.error('[loadMaster]', error.message);
    return out;
  }
  // Signed out, row-level security answers with an empty list and no error. That is
  // not "the Master is empty": caching it would replace the good offline copy.
  if (!data.length) { masterLoadError = 'Vehicle Spec unavailable (not signed in?).'; return out; }
  for (const r of data as any[]) out[r.key] = r as SpecRow;
  cacheMaster(out);
  return out;
}

/** The message every write path shows instead of a raw fetch failure. */
export const OFFLINE_WRITE = 'Offline — not saved. Shared values are never queued: reconnect and make the change again, so you are editing the live number.';

/**
 * Update one Master value; null clears it. Returns an error message, or null on
 * success. `leaving` sends it in a form that survives the page closing.
 */
export async function setMasterValue(key: string, value: number | null, leaving = false): Promise<string | null> {
  return patchMaster(key, { value }, leaving);
}

async function patchMaster(key: string, patch: Record<string, unknown>, leaving: boolean): Promise<string | null> {
  if (leaving) {
    const sent = sendLeaving('PATCH', `vehicle_spec?key=eq.${encodeURIComponent(key)}`, { ...patch, updated_by: leavingUserId() });
    if (sent) { const res = await sent; return res.ok ? null : `HTTP ${res.status}`; }
  }
  const { error } = await supabase
    .from('vehicle_spec')
    .update({ ...patch, updated_by: await sessionUserId() })
    .eq('key', key);
  return error ? error.message : null;
}

/**
 * Read a tool's shared inputs for DISPLAY (another tool's numbers on this page).
 * To edit a tool's inputs use teamDoc(): it knows a failed load from an empty one
 * and never saves over a teammate.
 */
export async function loadToolState(
  tool: string,
  defaults: Record<string, number>,
): Promise<Record<string, number>> {
  return { ...defaults, ...(await loadToolJson<Record<string, number>>(tool, {})) };
}

/** The signed-in member's id — used to tell my writes from theirs. */
export const currentUserId = sessionUserId;

/** Change a FROZEN parameter through the enforced, change-logged path (BRIEF §E5). */
export async function editFrozenParam(key: string, value: number, reason: string): Promise<string | null> {
  const { error } = await supabase.rpc('edit_param', { p_key: key, p_value: value, p_reason: reason });
  return error ? error.message : null;
}

/** Set a text "selected" Master key (0008); blank clears it. Returns an error message, or null. */
export async function setMasterText(key: string, text: string, leaving = false): Promise<string | null> {
  return patchMaster(key, { text_value: text.trim() === '' ? null : text }, leaving);
}

/** Change a FROZEN text key through the enforced, change-logged path (0008). */
export async function editFrozenText(key: string, text: string, reason: string): Promise<string | null> {
  const { error } = await supabase.rpc('edit_param_text', { p_key: key, p_text: text, p_reason: reason });
  return error ? error.message : null;
}

/**
 * The one sanctioned way for a TOOL to write a Master value (handoff ground rule).
 * Unfrozen → ordinary update. Frozen → the change-logged edit_param() path, which
 * needs a reason; `askReason` supplies it (the caller can show the coupling
 * knock-ons first). Returns null on success, an error/skip message otherwise.
 */
export async function writeMaster(
  key: string,
  value: number,
  askReason?: (key: string) => string | null,
): Promise<string | null> {
  const { data, error } = await supabase
    .from('vehicle_spec').select('frozen').eq('key', key).maybeSingle();
  if (error) return error.message;
  if (!data) return `unknown parameter "${key}"`;
  if (!data.frozen) return setMasterValue(key, value);
  if (!askReason) return `"${key}" is frozen — edit it in Vehicle Spec with a reason.`;
  const reason = askReason(key);
  if (!reason || !reason.trim()) return `"${key}" is frozen — change cancelled (a reason is required).`;
  return editFrozenParam(key, value, reason.trim());
}

/** Freeze / unfreeze a parameter at a gate (logged by trigger). */
export async function setFrozen(key: string, frozen: boolean, gate: string | null): Promise<string | null> {
  const { error } = await supabase
    .from('vehicle_spec')
    .update({ frozen, frozen_gate: frozen ? gate : null })
    .eq('key', key);
  return error ? error.message : null;
}

export interface Gate {
  id: string; name: string; status: 'open' | 'in_review' | 'signed_off';
  signed_off_by: string | null; signed_off_email: string | null;
  signed_off_at: string | null; notes: string | null; display_order: number;
}

export async function loadGates(): Promise<Gate[]> {
  const { data, error } = await supabase.from('gates').select('*').order('display_order', { ascending: true });
  return error || !data ? [] : (data as Gate[]);
}

export async function setGateStatus(id: string, status: Gate['status']): Promise<string | null> {
  const { data: u } = await supabase.auth.getUser();
  const patch: Record<string, unknown> = { status };
  if (status === 'signed_off') {
    patch.signed_off_by = u.user?.id ?? null;
    patch.signed_off_email = u.user?.email ?? null;
    patch.signed_off_at = new Date().toISOString();
  } else {
    patch.signed_off_by = null; patch.signed_off_email = null; patch.signed_off_at = null;
  }
  const { data, error } = await supabase.from('gates').update(patch).eq('id', id).select('id');
  if (error) return error.message;
  return data?.length ? null : 'permission denied';   // a refused update matches no rows
}

export interface ChangeLogRow {
  id: number; param_key: string | null; field: string;
  old_value: string | null; new_value: string | null; reason: string | null;
  actor_email: string | null; changed_at: string;
}

/** The log, newest first; one parameter's history when `key` is given. */
export async function loadChangeLog(limit = 200, key?: string): Promise<ChangeLogRow[]> {
  let q = supabase.from('change_log').select('*');
  if (key) q = q.eq('param_key', key);
  const { data, error } = await q.order('changed_at', { ascending: false }).limit(limit);
  return error || !data ? [] : (data as ChangeLogRow[]);
}

/** Latest contributed outputs, keyed by their key (for the Dashboard). */
export type OutputsMap = Record<string, { value: number | null; unit: string | null; label: string | null; updatedAt?: string | null }>;
export async function loadToolOutputsMap(): Promise<OutputsMap> {
  if (isOffline()) return readCopy<OutputsMap>('outputs')?.value ?? {};
  const { data, error } = await supabase
    .from('tool_outputs').select('key,value,unit,label,updated_at').order('updated_at', { ascending: true });
  if (error && looksOffline(error.message)) return readCopy<OutputsMap>('outputs')?.value ?? {};
  const out: OutputsMap = {};
  if (!error && data) for (const r of data as any[]) out[r.key] = { value: r.value, unit: r.unit, label: r.label, updatedAt: r.updated_at };
  if (Object.keys(out).length) keepCopy('outputs', out);
  return out;
}

export interface ToolOutput { key: string; label: string; value: number | null; unit: string; }

/** Upsert the ToMaster outputs a tool contributes. */
export async function saveToolOutputs(tool: string, outputs: ToolOutput[]): Promise<string | null> {
  const uid = await sessionUserId();
  const rows = outputs.map((o) => ({
    tool, key: o.key, label: o.label, unit: o.unit,
    value: o.value, updated_by: uid,
  }));
  const { error } = await supabase.from('tool_outputs').upsert(rows, { onConflict: 'tool,key' });
  return error ? error.message : null;
}

// ---- Tyre results library (BRIEF §E4) --------------------------------------
export interface TyreResult {
  id: string;
  tyre_label: string; run: string | null; scope: string | null;
  r_squared: number | null; rms: number | null; lmux: number | null; lmuy: number | null;
  tir_link: string | null; plot_path: string | null; notes: string | null;
  author: string | null; author_email: string | null; created_at: string;
}

export async function loadTyreResults(): Promise<TyreResult[]> {
  const { data, error } = await supabase
    .from('tyre_results').select('*').order('created_at', { ascending: false });
  return error || !data ? [] : (data as TyreResult[]);
}

export async function addTyreResult(rec: Partial<TyreResult>): Promise<string | null> {
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from('tyre_results').insert({
    ...rec, author: u.user?.id ?? null, author_email: u.user?.email ?? null,
  });
  return error ? error.message : null;
}

/** Upload a fit plot to the private `tyre` bucket; returns its object path. */
export async function uploadTyrePlot(file: File): Promise<{ path: string | null; error: string | null }> {
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `plots/${crypto.randomUUID()}-${safe}`;
  const { error } = await supabase.storage.from('tyre').upload(path, file, { upsert: false });
  return { path: error ? null : path, error: error ? error.message : null };
}

/** Short-lived signed URL for a private object. */
export async function signedUrl(bucket: string, path: string, seconds = 300): Promise<string | null> {
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, seconds);
  return data?.signedUrl ?? null;
}

/** Upload a Pacejka .tir to the private `tyre` bucket (handoff P2.2). */
export async function uploadTir(file: File): Promise<{ path: string | null; error: string | null }> {
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `tir/${crypto.randomUUID()}-${safe}`;
  const { error } = await supabase.storage.from('tyre').upload(path, file, { upsert: false });
  return { path: error ? null : path, error: error ? error.message : null };
}

/** List shared .tir files for download. */
export async function listTir(): Promise<{ name: string; path: string }[]> {
  const { data, error } = await supabase.storage.from('tyre').list('tir', { limit: 100 });
  if (error || !data) return [];
  return data.filter((o) => o.name && o.name !== '.emptyFolderPlaceholder').map((o) => ({ name: o.name, path: `tir/${o.name}` }));
}

// ---- Resources (BRIEF §E6) -------------------------------------------------
export interface ResourceFolder { id: string; name: string; created_at: string; }
export interface ResourceItem {
  id: string; folder_id: string; title: string; kind: 'file' | 'link';
  path: string | null; url: string | null; notes: string | null;
  uploaded_email: string | null; created_at: string;
}

export async function loadFolders(): Promise<ResourceFolder[]> {
  const { data, error } = await supabase.from('resource_folders').select('*').order('name');
  return error || !data ? [] : (data as ResourceFolder[]);
}
export async function createFolder(name: string): Promise<string | null> {
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from('resource_folders').insert({ name, created_email: u.user?.email ?? null });
  return error ? error.message : null;
}
/** Delete a folder with its entries and their files. */
export async function deleteFolder(id: string): Promise<string | null> {
  const files = (await loadResources(id)).map((r) => r.path);
  const { data, error } = await supabase.from('resource_folders').delete().eq('id', id).select('id');
  if (error) return error.message;
  // Row-level security refuses a delete by matching no rows, not with an error.
  if (!data?.length) return 'only a lead, or whoever made the folder, can delete it';
  await removeFiles(files);
  return null;
}
/** The entries are gone, so nothing points at these any more. Best effort (0016 allows it). */
async function removeFiles(paths: (string | null)[]): Promise<void> {
  const real = paths.filter((p): p is string => !!p);
  if (!real.length) return;
  const { error } = await supabase.storage.from('resources').remove(real);
  if (error) console.warn('[resources] file not removed from storage:', error.message);
}
export async function loadResources(folderId: string): Promise<ResourceItem[]> {
  const { data, error } = await supabase.from('resources').select('*').eq('folder_id', folderId).order('created_at', { ascending: false });
  return error || !data ? [] : (data as ResourceItem[]);
}
export async function addResource(rec: Partial<ResourceItem>): Promise<string | null> {
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from('resources').insert({ ...rec, uploaded_email: u.user?.email ?? null });
  return error ? error.message : null;
}
export async function deleteResource(id: string): Promise<string | null> {
  const { data, error } = await supabase.from('resources').delete().eq('id', id).select('path');
  if (error) return error.message;
  if (!data?.length) return 'it was not deleted (already gone, or not allowed)';
  await removeFiles(data.map((r) => (r as { path: string | null }).path));
  return null;
}
export async function uploadResourceFile(file: File): Promise<{ path: string | null; error: string | null }> {
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${crypto.randomUUID()}-${safe}`;
  const { error } = await supabase.storage.from('resources').upload(path, file, { upsert: false });
  return { path: error ? null : path, error: error ? error.message : null };
}

// ---- Generic JSON tool state (read-only) -----------------------------------
/**
 * Read any tool's saved JSON for DISPLAY. A failed read gives the fallback, which
 * is fine for showing a number and never for editing: editors use teamDoc().
 */
export async function loadToolJson<T>(tool: string, fallback: T): Promise<T> {
  const { data, error } = await readToolRow<T>(tool);
  if (error) console.error(`[loadToolJson] ${tool}:`, error);
  return data ?? fallback;
}

/* ---- Named presets (handoff P1.5) --------------------------------------
 * Team-shared, labelled input sets stored alongside a tool's state under a
 * separate `${tool}__presets` key: { presets: { [name]: payload } }. Reused by
 * every list tool and by the Vehicle-Spec "previous-year baseline" (P1.3).
 * Adding or deleting one re-reads the list first and refuses if that read fails:
 * a hiccup used to look like "no presets yet" and saving then wiped them all. */
type PresetRow<T> = { presets?: Record<string, T> };

/** All presets, or the reason they could not be read. */
export async function loadPresetList<T = unknown>(tool: string): Promise<{ presets: Record<string, T>; error: string | null }> {
  const { data, error } = await readToolRow<PresetRow<T>>(`${tool}__presets`);
  return { presets: data?.presets ?? {}, error };
}
export async function saveNamedPreset<T = unknown>(tool: string, name: string, payload: T): Promise<string | null> {
  return mutateToolRow<PresetRow<T>>(`${tool}__presets`, (cur) => ({ ...cur, presets: { ...cur?.presets, [name]: payload } }));
}
export async function deletePreset(tool: string, name: string): Promise<string | null> {
  return mutateToolRow<PresetRow<unknown>>(`${tool}__presets`, (cur) => {
    const { [name]: _gone, ...rest } = cur?.presets ?? {};
    return { ...cur, presets: rest };
  });
}

/** Format a number for display: trim noise, keep sensible precision. */
export function fmt(v: number | null | undefined, digits = 3): string {
  // Non-finite (NaN or ±Infinity, e.g. a divide-by-zero) renders as "—", never
  // the literal "Infinity" (audit P2-1 — the never-a-silent-0/garbage rule).
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (Number.isInteger(v)) return String(v);
  return String(parseFloat(v.toFixed(digits)));
}

/** Debounce a function (for redraws; saving goes through teamDoc / KeyedSaver). */
export function debounce<T extends (...a: any[]) => void>(fn: T, ms = 500): T {
  let t: ReturnType<typeof setTimeout>;
  return ((...args: any[]) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  }) as T;
}
