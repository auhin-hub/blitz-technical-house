/**
 * Generic calculator engine (browser). Wires any tool built with the CalcTool
 * component: loads the Master (green/linked, with SSR seed fallback), loads and
 * applies the tool's shared inputs, computes via a pure function, renders
 * outputs, draws charts, saves inputs for the team, and contributes ToMaster.
 *
 * Every tool's maths lives in a pure `compute(inputs, master) -> outputs` in its
 * own lib/calc module, so the formulas stay auditable against the workbook. The
 * engine only moves numbers between the DOM and that function.
 *
 * It is also where shared state stays honest while the page is open (feature
 * review Tier 1 #1/#2): a Master change elsewhere re-reads, re-decorates and
 * recomputes with a visible note, and two members editing the same tool's inputs
 * get an explicit choice instead of a silent last-write-wins (team-doc.ts).
 */
import Chart from 'chart.js/auto';
import { loadMaster, loadToolOutputsMap, fmt } from '../store';
import { teamDoc } from '../team-doc';
import { contributeButton, outNum, PUBLISHED } from '../publish';
import { numVal, setNum, toNum } from '../fields';
import { decorateLinkedCells, applyInputLinks, isShared, noteOutOfDate, markOutOfDate } from '../linked';
import { linksOf } from '../input-links';
import { subscribeLive, liveToast, describeBurst } from '../realtime';
import { mountIterations } from '../iterations';
import { applyChartDefaults, palette, watchTheme } from '../chart-theme';

export type Flat = Record<string, number>;
/** Outputs may be numbers (formatted) or strings (shown as-is, e.g. verdicts). */
export type Out = Record<string, number | string>;
export type Pal = ReturnType<typeof palette>;

export interface ChartSpec {
  canvasId: string;
  build: (ctx: { out: Out; inp: Flat; master: Flat; pal: Pal }) => any | null;
}

export interface CalcSpec {
  tool: string;
  /** Id of the tool's <section> — all DOM queries are scoped to it, so many
   *  calculators can live on one discipline page without colliding. */
  root: string;
  compute: (inp: Flat, master: Flat) => Out;
  /** Per-output-key decimal places; otherwise defaultDigits. */
  digits?: Record<string, number>;
  defaultDigits?: number;
  charts?: ChartSpec[];
  /** ToMaster contributions: value pulled from the output key named in `from`. */
  toMaster?: { key: string; label: string; unit: string; from: string }[];
}

/** Returned so a tool with non-scalar inputs (tables) can ask for a recompute when they change. */
export interface CalcHandle { recompute: () => void; }

export async function mountCalculator(spec: CalcSpec): Promise<CalcHandle | undefined> {
  const scope = document.getElementById(spec.root);
  if (!scope) return undefined;
  applyChartDefaults();
  const inputs = Array.from(scope.querySelectorAll<HTMLInputElement>('[data-in]'));
  const saveStatus = scope.querySelector<HTMLElement>('[data-save-status]');

  // Master: start from the SSR seed on each linked cell, then overlay live values.
  const master: Flat = {};
  scope.querySelectorAll<HTMLElement>('[data-master]').forEach((el) => {
    master[el.dataset.master!] = toNum(el.dataset.seed);
  });
  // Contributed results (tool_outputs) linked the same way — `data-output="cd_a"`
  // — so a tool can read another tool's published number instead of keeping a
  // private copy of it (golden rule). They join `master` under their own key.
  const outputCells = Array.from(scope.querySelectorAll<HTMLElement>('[data-output]'));
  const watchedOutputs = new Set(outputCells.map((el) => el.dataset.output!));
  for (const k of watchedOutputs) master[k] = NaN;
  const links = Object.values(linksOf(spec.tool));
  const linkedSpec = links.filter((l) => l.from === 'spec').map((l) => l.key);
  const linkedResults = links.filter((l) => l.from === 'result').map((l) => l.key);
  for (const k of linkedResults) watchedOutputs.add(k);
  /** Everything the linked inputs may read, by key. */
  const shared: Flat = {};
  async function refreshMaster(): Promise<void> {
    const loaded = await loadMaster();
    if (Object.keys(loaded).length) {
      scope!.querySelectorAll<HTMLElement>('[data-master]').forEach((el) => {
        const k = el.dataset.master!;
        // A blank Master value must stay "no number": Number(null) is 0, and a tool
        // that computes on a silent zero looks like it worked (audit 2026-12-24).
        if (loaded[k]) master[k] = toNum(loaded[k].value);
      });
      for (const k of linkedSpec) shared[k] = toNum(loaded[k]?.value);
    }
    // Decorate each linked cell by its Master state (not set / unfrozen / frozen).
    decorateLinkedCells(scope!, loaded);
    if (watchedOutputs.size) {
      const outs = await loadToolOutputsMap();
      noteOutOfDate(loaded, outs);
      for (const k of linkedResults) shared[k] = toNum(outs[k]?.value);
      for (const el of outputCells) {
        const k = el.dataset.output!;
        const v = outs[k]?.value;
        const has = v !== null && v !== undefined && Number.isFinite(Number(v));
        master[k] = has ? Number(v) : NaN;
        el.textContent = has ? fmt(Number(v), 4) : '—';
        el.classList.toggle('linked-unset', !has);
        el.title = has
          ? `Result saved to the car (${k}).`
          : `Not saved to the car yet — ${el.dataset.outputHint ?? 'press Save to car in the tool that produces it'}.`;
        markOutOfDate(el, k);
      }
    }
  }
  await refreshMaster();

  const readInp = (): Flat => {
    const inp: Flat = {};
    for (const i of inputs) inp[i.dataset.in!] = numVal(i);
    return inp;
  };
  /** What this tool saves: its own numbers, not the ones it mirrors. */
  const readOwn = (): Flat => {
    const inp: Flat = {};
    for (const i of inputs) if (!isShared(i)) inp[i.dataset.in!] = numVal(i);
    return inp;
  };

  // The team's shared inputs: load them, and save them back as they are edited.
  // An input the saved copy doesn't mention keeps its default; one saved as blank
  // stays blank.
  const applyState = (state: Record<string, number | null>) => {
    for (const i of inputs) setNum(i, state[i.dataset.in!]);
  };
  const doc = teamDoc<Record<string, number | null>>({
    tool: spec.tool,
    status: saveStatus,
    examplesIn: inputs.length ? scope : undefined,
    read: readOwn,
    apply: (state) => { applyState(state); applyInputLinks(spec.tool, scope!, shared); recompute(); },
  });
  const saved = await doc.load();
  if (saved) applyState(saved);
  applyInputLinks(spec.tool, scope, shared, saved);

  const charts = new Map<string, Chart>();
  let lastOut: Out = {};
  let checkPublished = () => {};

  function recompute(): Out {
    const inp = readInp();
    const out = spec.compute(inp, master);
    lastOut = out;
    for (const [k, v] of Object.entries(out)) {
      const el = scope!.querySelector(`[data-out="${k}"]`);
      if (el) el.textContent = typeof v === 'number' ? fmt(v, spec.digits?.[k] ?? spec.defaultDigits ?? 3) : v;
    }
    if (spec.charts) {
      const pal = palette();
      for (const cs of spec.charts) {
        const cfg = cs.build({ out, inp, master, pal });
        if (!cfg) continue;
        const existing = charts.get(cs.canvasId);
        // Chart.js can't change a chart's type in place: swapping data into an
        // existing chart keeps its old type (e.g. an empty 'line' placeholder would
        // draw later 'bar' data as a line). Rebuild when the type changes.
        if (existing && (existing.config as { type?: string }).type !== cfg.type) {
          existing.destroy();
          charts.delete(cs.canvasId);
        }
        const current = charts.get(cs.canvasId);
        if (current) {
          current.data = cfg.data;
          if (cfg.options) current.options = cfg.options;
          current.update();
        } else {
          const cv = document.getElementById(cs.canvasId) as HTMLCanvasElement | null;
          if (cv) charts.set(cs.canvasId, new Chart(cv, cfg));
        }
      }
    }
    checkPublished();
    return out;
  }

  // Back online: the Master may have moved while we were away. (The inputs' own
  // unsaved edits are retried by the team document.)
  const resync = async () => { await refreshMaster(); applyInputLinks(spec.tool, scope!, shared); recompute(); };
  window.addEventListener('online', resync);
  // Another tool on this page just published something this one reads.
  window.addEventListener(PUBLISHED, (e) => { if ((e as CustomEvent<string[]>).detail.some((k) => watchedOutputs.has(k))) void resync(); });

  inputs.forEach((i) => i.addEventListener('input', () => { recompute(); doc.save(); }));

  if (spec.toMaster) {
    checkPublished = contributeButton({
      tool: spec.tool, doc,
      button: scope.querySelector<HTMLButtonElement>('[data-contribute]'),
      status: scope.querySelector<HTMLElement>('[data-contribute-status]'),
      outputs: () => spec.toMaster!.map((m) => ({ key: m.key, label: m.label, unit: m.unit, value: outNum(lastOut[m.from], 4) })),
    }).check;
  }

  recompute();
  watchTheme(() => { applyChartDefaults(); recompute(); });

  // Per-tool iteration manager: save/compare/finalise setups. Scoped to this
  // section, so each calculator on a discipline page gets its own set. Finalising
  // clicks this tool's Contribute button, if it has one, to share the chosen setup.
  mountIterations({ tool: spec.tool, scope });

  // Live shared state. A Master move recomputes this tool with a visible note.
  // (A teammate's edit to the same inputs is handled by the team document.)
  // Freshness only: if Realtime is unavailable nothing changes except
  // that you need a reload to see their work.
  const watched = new Set(Array.from(scope.querySelectorAll<HTMLElement>('[data-master]')).map((el) => el.dataset.master!).concat(linkedSpec));
  subscribeLive({
    name: `tool-${spec.tool}`,
    tables: watchedOutputs.size ? ['vehicle_spec', 'tool_outputs'] : ['vehicle_spec'],
    onChange: async (events) => {
      const mine = events.filter((e) => e.table === 'vehicle_spec' && watched.has((e.row?.key ?? e.old?.key) as string));
      const outs = events.filter((e) => e.table === 'tool_outputs' && watchedOutputs.has((e.row?.key ?? e.old?.key) as string));
      if (mine.length || outs.length) {
        await resync();
        liveToast(mine.length
          ? `Vehicle Spec changed (${describeBurst(mine)}) — recalculated.`
          : 'A linked tool result changed — recalculated.');
      }
    },
  });

  return { recompute: () => { recompute(); } };
}
