/**
 * Cooling — browser wiring (islands on /powertrain: #cooling-data, #cooling).
 *
 * Maths lives in cooling.ts. Here:
 *  - the dyno + pump tables are team-shared in tool_state `cool_data` (last save wins),
 *  - the scalar inputs go through the standard calculator engine (tool `pt_cooling`),
 *    which also does the green links (rolling_radius via data-master; final_drive and
 *    engine_peak_power via data-output) and Contribute → tool_outputs,
 *  - the gear table and the charts are drawn here.
 */
import Chart from 'chart.js/auto';
import { mountCalculator, type CalcHandle, type Out, type Flat } from './engine';
import { fmt } from '../store';
import { teamDoc } from '../team-doc';
import { esc } from '../html';
import { palette, applyChartDefaults, watchTheme } from '../chart-theme';
import {
  runCooling, parseDynoCsv, coreAreas, DEFAULT_INPUTS, KTM_PUMP, SAMPLE_DYNO,
  type CoolingInputs, type CoolingResult, type DynoRow, type PumpRow, type Steady,
} from './cooling';

const TOOL_DATA = 'cool_data';
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const num = (v: unknown): number | null => (v === '' || v === null || v === undefined ? null : (Number.isFinite(Number(v)) ? Number(v) : null));
const finite = (v: number): number | null => (Number.isFinite(v) ? v : null);

/** Saved rows can only be {rpm, power, torque?} / {rpm, lpm} numbers. */
function cleanDyno(raw: unknown): DynoRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((r) => r && Number.isFinite(Number(r.rpm)) && Number.isFinite(Number(r.power)))
    .map((r) => ({ rpm: Number(r.rpm), power: Number(r.power), torque: num(r.torque) }));
}
function cleanPump(raw: unknown): PumpRow[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.filter((r) => r && Number.isFinite(Number(r.rpm)) && Number.isFinite(Number(r.lpm))).map((r) => ({ rpm: Number(r.rpm), lpm: Number(r.lpm) }));
}

export async function mountCooling(): Promise<void> {
  const data = $('#cooling-data'), main = $('#cooling');
  if (!data || !main) return;
  applyChartDefaults();

  // ---- shared tables -------------------------------------------------------------------
  const doc = teamDoc<{ dyno?: unknown; pump?: unknown }>({
    tool: TOOL_DATA, status: $('[data-cool-data-status]', data), wait: 700, savedText: 'Saved for the team ✓', read: () => ({ dyno, pump }),
  });
  const saved = await doc.load();
  let dyno: DynoRow[] = cleanDyno(saved?.dyno);
  let pump: PumpRow[] = cleanPump(saved?.pump) ?? clone(KTM_PUMP);
  let handle: CalcHandle | undefined;

  const dataStatus = $('[data-cool-data-status]', data)!;
  const persist = doc.save;
  const changed = () => { drawCurves(); handle?.recompute(); persist(); };

  // ---- dyno table ------------------------------------------------------------------------
  const dBody = $('#cd-body', data)!, pBody = $('#cp-body', data)!;
  const cell = (v: number | string | null, attrs: string, label: string) =>
    `<td class="ct-num"><input type="number" class="field field-input" ${attrs} value="${v ?? ''}" aria-label="${esc(label)}" /></td>`;
  function renderDyno(): void {
    dBody.innerHTML = dyno.length ? dyno.map((r, i) => `<tr>
      <td class="ct-unit">${i + 1}</td>
      ${cell(r.rpm, `data-d="${i}.rpm"`, `Row ${i + 1} rpm`)}
      ${cell(r.power, `data-d="${i}.power" step="0.1"`, `Row ${i + 1} power kW`)}
      ${cell(r.torque, `data-d="${i}.torque" step="0.1" placeholder="—"`, `Row ${i + 1} torque N·m`)}
      <td><button type="button" class="cool-del" data-ddel="${i}" aria-label="Delete row ${i + 1}">×</button></td></tr>`).join('')
      : '<tr><td colspan="5" class="ct-unit">No dyno data yet — add rows, paste a CSV, or load the sample.</td></tr>';
  }
  function renderPump(): void {
    pBody.innerHTML = pump.length ? pump.map((r, i) => `<tr>
      <td class="ct-unit">${i + 1}</td>
      ${cell(r.rpm, `data-p="${i}.rpm"`, `Pump row ${i + 1} rpm`)}
      ${cell(r.lpm, `data-p="${i}.lpm" step="0.5"`, `Pump row ${i + 1} flow L/min`)}
      <td><button type="button" class="cool-del" data-pdel="${i}" aria-label="Delete pump row ${i + 1}">×</button></td></tr>`).join('')
      : '<tr><td colspan="4" class="ct-unit">No pump curve yet — add rows or reset to the KTM 390 one.</td></tr>';
  }
  dBody.addEventListener('input', (ev) => {
    const el = ev.target as HTMLInputElement; if (!el.dataset.d) return;
    const [i, f] = el.dataset.d.split('.'); const row = dyno[+i]; if (!row) return;
    if (f === 'torque') row.torque = el.value === '' ? null : Number(el.value); else (row as any)[f] = Number(el.value);
    changed();
  });
  dBody.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-ddel]'); if (!b) return;
    dyno.splice(+b.dataset.ddel!, 1); renderDyno(); changed();
  });
  pBody.addEventListener('input', (ev) => {
    const el = ev.target as HTMLInputElement; if (!el.dataset.p) return;
    const [i, f] = el.dataset.p.split('.'); const row = pump[+i]; if (!row) return;
    (row as any)[f] = Number(el.value); changed();
  });
  pBody.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-pdel]'); if (!b) return;
    pump.splice(+b.dataset.pdel!, 1); renderPump(); changed();
  });

  const val = (id: string) => ($(`#${id}`, data) as HTMLInputElement);
  $('#cd-add', data)!.addEventListener('click', () => {
    const rpm = Number(val('cd-rpm').value), power = Number(val('cd-pow').value), trq = val('cd-trq').value;
    if (!rpm || !power) { dataStatus.textContent = 'rpm and power are required.'; dataStatus.style.color = 'var(--heritage)'; return; }
    dyno.push({ rpm, power, torque: trq ? Number(trq) : null });
    dyno.sort((a, b) => a.rpm - b.rpm);
    for (const id of ['cd-rpm', 'cd-pow', 'cd-trq']) val(id).value = '';
    val('cd-rpm').focus(); renderDyno(); changed();
  });
  $('#cd-sort', data)!.addEventListener('click', () => { dyno.sort((a, b) => a.rpm - b.rpm); renderDyno(); changed(); });
  $('#cd-clear', data)!.addEventListener('click', () => {
    if (dyno.length && !confirm('Clear the whole dyno table for the team?')) return;
    dyno = []; renderDyno(); changed();
  });
  $('#cd-sample', data)!.addEventListener('click', () => {
    if (dyno.length && !confirm('Replace the dyno table with the KTM 390 RC sample?')) return;
    dyno = clone(SAMPLE_DYNO); renderDyno(); selectTab('manual'); changed();
  });
  $('#cd-parse', data)!.addEventListener('click', () => {
    const msg = $('#cd-csv-msg', data)!;
    const rows = parseDynoCsv(($('#cd-csv', data) as HTMLTextAreaElement).value);
    if (!rows) { msg.textContent = 'No valid data. Format: rpm, power_kW, torque_Nm'; msg.style.color = 'var(--heritage)'; return; }
    if (dyno.length && !confirm('Replace the dyno table with the pasted data?')) return;
    msg.textContent = `${rows.length} rows loaded.`; msg.style.color = 'var(--state-linked)';
    dyno = rows; renderDyno(); selectTab('manual'); changed();
  });

  // ---- pump table buttons ------------------------------------------------------------------
  $('#cp-add', data)!.addEventListener('click', () => {
    const rpm = Number(val('cp-rpm').value), lpm = Number(val('cp-lpm').value);
    if (!rpm || !lpm) { dataStatus.textContent = 'rpm and flow are required.'; dataStatus.style.color = 'var(--heritage)'; return; }
    pump.push({ rpm, lpm }); pump.sort((a, b) => a.rpm - b.rpm);
    val('cp-rpm').value = ''; val('cp-lpm').value = ''; val('cp-rpm').focus(); renderPump(); changed();
  });
  $('#cp-sort', data)!.addEventListener('click', () => { pump.sort((a, b) => a.rpm - b.rpm); renderPump(); changed(); });
  $('#cp-reset', data)!.addEventListener('click', () => { pump = clone(KTM_PUMP); renderPump(); changed(); });
  $('#cp-clear', data)!.addEventListener('click', () => {
    if (pump.length && !confirm('Clear the pump curve for the team?')) return;
    pump = []; renderPump(); changed();
  });

  // ---- entry tabs ------------------------------------------------------------------------------
  const tabs = Array.from(data.querySelectorAll<HTMLButtonElement>('[data-cool-tab]'));
  function selectTab(id: string): void {
    tabs.forEach((t) => t.setAttribute('aria-selected', String(t.dataset.coolTab === id)));
    data!.querySelectorAll<HTMLElement>('[data-cool-panel]').forEach((p) => { p.hidden = p.dataset.coolPanel !== id; });
  }
  tabs.forEach((t) => t.addEventListener('click', () => selectTab(t.dataset.coolTab!)));

  // ---- curve charts (dyno + pump) ------------------------------------------------------------------
  let dynoChart: Chart | null = null, pumpChart: Chart | null = null;
  function drawCurves(): void {
    const p = palette();
    const hasTorque = dyno.some((d) => d.torque !== null);
    const dcfg: any = {
      type: 'line',
      data: { labels: dyno.map((d) => d.rpm), datasets: [
        { label: 'Power (kW)', data: dyno.map((d) => d.power), borderColor: p.maroon, backgroundColor: p.maroon, pointRadius: 4, tension: 0.35, yAxisID: 'y' },
        ...(hasTorque ? [{ label: 'Torque (N·m)', data: dyno.map((d) => d.torque), borderColor: p.amber, backgroundColor: p.amber, borderDash: [5, 3], pointRadius: 3, tension: 0.35, yAxisID: 'y2' }] : []),
      ] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: true, labels: { usePointStyle: true } } },
        scales: { x: { title: { display: true, text: 'engine rpm' } }, y: { title: { display: true, text: 'power (kW)' } },
          ...(hasTorque ? { y2: { position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'torque (N·m)' } } } : {}) } },
    };
    const pcfg: any = {
      type: 'line',
      data: { labels: pump.map((d) => d.rpm), datasets: [{ label: 'Pump flow (L/min)', data: pump.map((d) => d.lpm), borderColor: p.sky, backgroundColor: p.sky, pointRadius: 4, tension: 0.35 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { x: { title: { display: true, text: 'engine rpm' } }, y: { min: 0, title: { display: true, text: 'flow (L/min)' } } } },
    };
    const upd = (chart: Chart | null, id: string, cfg: any): Chart | null => {
      if (chart) { chart.destroy(); }   // series count can change (torque present or not) — rebuild
      const cv = document.getElementById(id) as HTMLCanvasElement | null;
      return cv ? new Chart(cv, cfg) : null;
    };
    dynoChart = upd(dynoChart, 'ch-dyno', dcfg);
    pumpChart = upd(pumpChart, 'ch-pump', pcfg);
  }

  // ---- analysis (engine) --------------------------------------------------------------------------------
  let last: CoolingResult | null = null;
  const msg = $('[data-cool-msg]', main)!;
  const gearBody = $('[data-cool-gears]', main)!;
  const GREEN = 'cool-pass', AMBER = 'cool-warn', RED = 'cool-fail';
  /** Above this the number means nothing: water has boiled off long before. */
  const T_SHOWN = 150;
  const hot = (T: number): string => (T === Infinity ? 'no airflow' : T > T_SHOWN ? `over ${T_SHOWN} °C` : `${fmt(T, 0)} °C`);
  const fanText = (s: Steady, cfm: number): string => (cfm <= 0 ? 'none' : s.fan === 'off' ? 'off' : s.fan === 'cycling' ? 'on/off' : 'on');
  const marginText = (m: number): string => (m >= 0 ? `${fmt(m, 0)} °C below the limit` : m < -40 ? 'far over the limit' : `${fmt(-m, 0)} °C over the limit`);

  function renderGears(r: CoolingResult | null): void {
    gearBody.innerHTML = !r ? '' : r.gears.map((g) => {
      const m = r.resolved.limit - g.at.Thot;
      return `<tr><td><strong>${g.gear}</strong></td><td class="ct-num mono">${fmt(g.speed, 0)}</td>
        <td class="ct-num mono">${hot(g.at.Thot)}</td><td>${fanText(g.at, r.resolved.air.fanCfm)}</td>
        <td class="ct-num mono ${m >= 10 ? GREEN : m >= 0 ? AMBER : RED}">${m >= 0 ? `${fmt(m, 0)} °C` : 'too hot'}</td></tr>`;
    }).join('');
  }

  const dash = '—';
  const OUT_KEYS = ['endT', 'peakT', 'cap', 'qPeak', 'heatRatio', 'faceV', 'pumpLPM', 'dT', 'UA', 'epsPct', 'ntu', 'ha', 'hc', 'finEff', 'Re', 'coreArea', 'airArea'];
  const NOTE_KEYS = ['endNote', 'peakNote', 'capNote', 'qNote', 'usedNote'];
  const emptyOut = (): Out => ({
    ...Object.fromEntries(OUT_KEYS.map((k) => [k, dash])), ...Object.fromEntries(NOTE_KEYS.map((k) => [k, ''])),
    marginPeak: NaN, marginEnd: NaN,
  });

  function compute(inp: Flat, master: Flat): Out {
    const run = runCooling({ ...DEFAULT_INPUTS, ...inp } as CoolingInputs, dyno, pump, { rollingRadius: master.rolling_radius, finalDrive: master.final_drive });
    last = run.result ?? null;
    renderGears(last);
    msg.textContent = run.error ?? '';
    if (!run.result) return emptyOut();
    const r = run.result, R = r.resolved, t = r.top.at, a = coreAreas(R.core), e = r.endurance;
    const dynoPeak = r.Ppeak / 1000, engine = master.engine_peak_power;
    const ratioLow = 17 / 28, ratioHigh = 26 / 25;            // Heywood, Table 12.1: coolant ÷ crank share
    return {
      endT: e ? hot(e.Thot) : dash,
      endNote: e ? `${marginText(r.marginEnd)} · ${fmt(r.Qend / 1000, 1)} kW of heat at ${fmt(R.endSpeed, 0)} km/h · fan ${fanText(e, R.air.fanCfm)}`
        : 'Press Save to car in the Lap sim, or fill in the lap average under "Heat from the engine".',
      peakT: hot(t.Thot), peakNote: `${marginText(r.marginPeak)} · ${fmt(r.top.speed, 0)} km/h`,
      cap: r.capTop / 1000, capNote: `coolant at ${fmt(R.limit, 0)} °C, ${fmt(r.top.speed, 0)} km/h`,
      qPeak: r.Qpeak / 1000,
      qNote: R.heatRatio < ratioLow || R.heatRatio > ratioHigh
        ? `Unusual: petrol engines put ${ratioLow.toFixed(1)}–${ratioHigh.toFixed(1)} kW into the coolant per kW of power, this is ${fmt(R.heatRatio, 2)}`
        : `into the coolant, at ${fmt(dynoPeak, 1)} kW of power`,
      usedNote: `Using a tyre of ${fmt(R.drive.tyreDia, 0)} mm (${R.tyreSource}) and a final drive of ${fmt(R.finalDriveRatio, 2)} (${R.finalDriveSource}). Dyno peak ${fmt(dynoPeak, 1)} kW${
        Number.isFinite(engine) && engine > 0 ? `, ${fmt(Math.abs(dynoPeak / engine - 1) * 100, 0)} % ${dynoPeak >= engine ? 'above' : 'below'} the engine peak power.` : '.'}`,
      heatRatio: R.heatRatio, faceV: t.faceV, pumpLPM: t.pumpLPM, dT: t.Q / t.Cc, UA: t.UA, epsPct: t.eps * 100, ntu: t.NTU,
      ha: t.ha, hc: t.hc, finEff: t.finEff * 100, Re: t.Re, coreArea: a.face, airArea: a.air,
      marginPeak: r.marginPeak, marginEnd: r.marginEnd,
    };
  }

  // Chart specs. `last` is set by compute() just before the engine builds the charts.
  const lineBase = { pointRadius: 0, tension: 0.35 };
  const gearStyles: number[][] = [[4, 3], [8, 3], [2, 2], [10, 2, 2, 2], [6, 6], []];
  const commonOpts = (xTitle: string, yTitle: string, y: Record<string, unknown> = {}) => ({
    responsive: true, maintainAspectRatio: false,
    plugins: { legend: { display: true, labels: { usePointStyle: true, boxWidth: 12 } } },
    scales: { x: { title: { display: true, text: xTitle } }, y: { title: { display: true, text: yTitle }, ...y } },
  });
  const noData = (): any => ({ type: 'line', data: { labels: [], datasets: [] }, options: { responsive: true, maintainAspectRatio: false } });
  const stateColour = () => getComputedStyle(document.documentElement).getPropertyValue('--state-linked').trim() || '#2f7d4f';

  const charts = [
    { canvasId: 'ch-qrad', build: ({ pal }: { pal: ReturnType<typeof palette> }) => {
      const r = last; if (!r) return noData();
      const level = (label: string, w: number, colour: string, dashes: number[]) =>
        ({ label, type: 'line', data: r.vRange.map(() => w / 1000), borderColor: colour, backgroundColor: colour, borderWidth: 2, borderDash: dashes, ...lineBase });
      return { type: 'bar', data: { labels: r.vRange.map((v) => `${v}`), datasets: [
        { label: 'Radiator can shed', data: r.capV.map((q) => finite(q / 1000)), backgroundColor: pal.sky, borderColor: pal.sky, borderWidth: 1 },
        level('Engine, full power', r.Qpeak, pal.maroon, [6, 4]),
        ...(r.endurance ? [level('Engine, average lap', r.Qend, pal.amber, [3, 3])] : []),
      ] }, options: commonOpts('car speed (km/h)', 'heat (kW)', { min: 0 }) };
    } },
    { canvasId: 'ch-gears', build: ({ pal }: { pal: ReturnType<typeof palette> }) => {
      const r = last; if (!r) return noData();
      const { limit, air } = r.resolved;
      const colours = [pal.maroon, pal.amber, pal.sky, stateColour(), pal.ink, pal.ink3];
      const shown = r.ThotByGear.map((g) => g.map((T) => (T <= T_SHOWN ? T : null)));
      const datasets: any[] = shown.map((data, gi) => ({
        label: `Gear ${gi + 1}`, data, borderColor: colours[gi % 6], backgroundColor: colours[gi % 6],
        borderWidth: gi === shown.length - 1 ? 2.5 : 1.5, borderDash: gi === shown.length - 1 ? [] : gearStyles[gi % 6], ...lineBase,
      }));
      datasets.push({ label: `Limit ${limit} °C`, data: r.rpmRange.map(() => limit), borderColor: pal.ink, backgroundColor: pal.ink, borderWidth: 1.5, borderDash: [6, 4], ...lineBase });
      return { type: 'line', data: { labels: r.rpmRange, datasets },
        options: commonOpts('engine rpm', 'hottest coolant (°C)', { min: Math.floor(air.tAmb / 10) * 10, max: Math.max(T_SHOWN, limit + 10) }) };
    } },
  ];

  renderDyno(); renderPump(); selectTab('manual'); drawCurves();
  watchTheme(() => { applyChartDefaults(); drawCurves(); });

  handle = await mountCalculator({
    root: 'cooling', tool: 'pt_cooling', compute, defaultDigits: 1,
    digits: { Re: 0, UA: 0, coreArea: 4, airArea: 2, ntu: 2, heatRatio: 2, ha: 0, hc: 0, finEff: 0, epsPct: 0 },
    charts,
    toMaster: [
      { key: 'coolant_margin_endurance', label: 'Coolant margin, average endurance lap', unit: '°C', from: 'marginEnd' },
      { key: 'coolant_margin', label: 'Coolant margin, full power held in top gear', unit: '°C', from: 'marginPeak' },
      { key: 'heat_rejection_kw', label: 'Heat the radiator can shed at the coolant limit (top gear)', unit: 'kW', from: 'cap' },
      { key: 'radiator_area', label: 'Radiator core frontal area', unit: 'm²', from: 'coreArea' },
    ],
  });
}

function $(sel: string, root: ParentNode = document): HTMLElement | null { return root.querySelector<HTMLElement>(sel); }
