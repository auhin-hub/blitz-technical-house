/**
 * Cooling — will the engine stay cool? (BRIEF §E2)
 *
 * Started as a port of `reference/Cooling Cacl.html`. The dyno, pump and gearing
 * parts still are that port, checked against the original source in cooling.test.ts.
 * The radiator itself was corrected on 2026-12-25; TOOL_SPECS §4 lists what was wrong
 * with the original and what changed. Every formula here has a source:
 *
 *  - heat into the coolant   Q = P · (1/η − 1) · f. Heywood, Internal Combustion Engine
 *                            Fundamentals, Table 12.1 (petrol engine, full power): 25–28 %
 *                            of the fuel energy reaches the crank, 17–26 % the coolant.
 *  - air side                louvred-fin j-factor of Chang & Wang, Int. J. Heat Mass
 *                            Transfer 40 (1997) 533–544, for 100 < Re_Lp < 3000.
 *  - coolant side            flat tubes: Gnielinski when turbulent, Nu = 7.54 when laminar
 *                            (Incropera & DeWitt, Table 8.1 and eq. 8.21/8.62).
 *  - radiator                cross-flow, both fluids unmixed, effectiveness–NTU
 *                            (Kays & London; Incropera & DeWitt, eq. 11.32).
 *  - air through the core    velocity ratio R_v = V_face / V_car (Milliken & Milliken,
 *                            RCVD §15.9).
 *
 * The temperature that counts is the HOTTEST coolant: what leaves the engine and enters
 * the radiator. The radiator outlet is 10–15 °C cooler and says nothing about boiling.
 */

export interface DynoRow { rpm: number; power: number; torque: number | null; }   // power: kW, torque: N·m
export interface PumpRow { rpm: number; lpm: number; }

/** Standard KTM 390 pump estimate (original `pumpData` / `loadKTMPump`). */
export const KTM_PUMP: PumpRow[] = [
  { rpm: 1000, lpm: 5.0 }, { rpm: 2000, lpm: 10.0 }, { rpm: 3000, lpm: 14.5 },
  { rpm: 4000, lpm: 18.5 }, { rpm: 5000, lpm: 22.0 }, { rpm: 6000, lpm: 26.0 },
  { rpm: 7000, lpm: 29.5 }, { rpm: 8000, lpm: 33.0 }, { rpm: 9000, lpm: 36.0 },
  { rpm: 10000, lpm: 38.5 }, { rpm: 11000, lpm: 40.5 }, { rpm: 11500, lpm: 41.5 },
];

/** Original `loadSample`: a typical KTM 390 RC dyno curve, 13 points, 2000–11500 rpm. */
export const SAMPLE_DYNO: DynoRow[] = [
  { rpm: 2000, power: 4.2, torque: 20.0 }, { rpm: 3000, power: 7.8, torque: 24.8 },
  { rpm: 4000, power: 12.1, torque: 28.9 }, { rpm: 5000, power: 16.5, torque: 31.5 },
  { rpm: 6000, power: 20.8, torque: 33.1 }, { rpm: 7000, power: 24.9, torque: 33.9 },
  { rpm: 8000, power: 28.2, torque: 33.7 }, { rpm: 9000, power: 31.2, torque: 33.1 },
  { rpm: 9500, power: 32.0, torque: 32.2 }, { rpm: 10000, power: 31.5, torque: 30.1 },
  { rpm: 10500, power: 30.8, torque: 28.0 }, { rpm: 11000, power: 29.5, torque: 25.6 },
  { rpm: 11500, power: 27.2, torque: 22.6 },
];

/** KTM 390 RC stock gear ratios (original defaults). */
export const KTM_GEARS = [2.846, 2.000, 1.550, 1.286, 1.095, 0.960];

// ---- interpolation / pump -------------------------------------------------------
export function lerp(x: number, xs: number[], ys: number[]): number {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  for (let i = 0; i < xs.length - 1; i++) {
    if (x >= xs[i] && x <= xs[i + 1]) {
      const t = (x - xs[i]) / (xs[i + 1] - xs[i]);
      return ys[i] + t * (ys[i + 1] - ys[i]);
    }
  }
  return ys[ys.length - 1];
}

/** Pump flow (L/min) at an engine rpm, linear interpolation on the pump curve. No curve, no flow (NaN). */
export function getPumpFlow(pump: PumpRow[], rpm: number): number {
  if (!pump.length) return NaN;
  return lerp(rpm, pump.map((d) => d.rpm), pump.map((d) => d.lpm));
}

// ---- drivetrain -------------------------------------------------------------------
/** v (km/h) = rpm / (gear · primary · final) · π·D_tyre · 60/1000, final = rear / front sprocket. */
export function calcSpeed(rpm: number, gearRatio: number, primRed: number, sprF: number, sprR: number, tyreDiaMm: number): number {
  const finalDrive = sprR / sprF;
  const totalRatio = gearRatio * primRed * finalDrive;
  const tyreCircM = Math.PI * (tyreDiaMm / 1000);  // metres
  const speedMs = (rpm / totalRatio) * tyreCircM / 60;
  return speedMs * 3.6;  // km/h
}

/** Only gear ratios above zero count (so a blank gear drops out). */
export const getGearRatios = (g: number[]): number[] => g.filter((v) => v > 0);

export interface Drive { gears: number[]; primRed: number; sprF: number; sprR: number; tyreDia: number; }

export function getGearSpeeds(rpm: number, d: Drive): { gear: number; ratio: number; speed: number }[] {
  return d.gears.map((gr, i) => ({ gear: i + 1, ratio: gr, speed: calcSpeed(rpm, gr, d.primRed, d.sprF, d.sprR, d.tyreDia) }));
}

// ---- radiator -----------------------------------------------------------------------
/** The core as measured. All lengths in mm, tubes running across the width. */
export interface Core {
  W: number; H: number; D: number;          // core width, height, depth
  tp: number; th: number; nt: number;       // tube pitch, tube height (outside), number of tubes
  ng: number; fp: number;                   // fin rows between the tubes, fin pitch
  Lp: number; La: number; Ll: number;       // louvre pitch, angle (deg), length
  tf: number; tw: number;                   // fin thickness, tube wall
}

const CFM = 0.000471947;       // m³/s
const K_AL = 205;              // W/m·K, aluminium (original tool's value)
/** Water near 95 °C (Incropera & DeWitt, Table A.6). The rules allow plain water only. */
const WATER = { rho: 961.5, cp: 4212, mu: 2.97e-4, k: 0.677, Pr: 1.85 };

/** Dry air at 1 atm: ideal gas and Sutherland's law. */
export function airAt(tC: number): { rho: number; mu: number; cp: number; Pr: number } {
  const T = tC + 273.15;
  return { rho: 101325 / (287.05 * T), mu: 1.458e-6 * T ** 1.5 / (T + 110.4), cp: 1007, Pr: 0.706 };
}

/** Areas of the core, m². Fins are spaced along the tubes, one zig-zag in every gap between them. */
export function coreAreas(c: Core): { face: number; free: number; fin: number; tube: number; air: number } {
  const gap = (c.tp - c.th) / 1000, W = c.W / 1000, D = c.D / 1000;
  const fin = c.ng * (c.W / c.fp) * 2 * gap * D;
  const tube = c.nt * 2 * D * W;
  return { face: c.W * c.H / 1e6, free: c.ng * gap * W * (1 - c.tf / c.fp), fin, tube, air: fin + tube };
}

/** Chang & Wang (1997) Colburn j-factor of a louvred fin. `Re` is on the louvre pitch. */
export function louvreJ(Re: number, c: Core): number {
  const Fl = c.tp - c.th, r = (x: number) => x / c.Lp;
  return Re ** -0.49 * (c.La / 90) ** 0.27 * r(c.fp) ** -0.14 * r(Fl) ** -0.29 * r(c.D) ** -0.23
    * r(c.Ll) ** 0.68 * r(c.tp) ** -0.28 * r(c.tf) ** -0.05;
}

/** Nusselt number inside the flat tubes; blended between laminar and turbulent (Re 2300–4000). */
export function tubeNu(Re: number): number {
  const turb = (re: number) => {
    const f8 = (0.790 * Math.log(re) - 1.64) ** -2 / 8;
    return f8 * (re - 1000) * WATER.Pr / (1 + 12.7 * Math.sqrt(f8) * (WATER.Pr ** (2 / 3) - 1));
  };
  if (Re <= 2300) return 7.54;
  if (Re >= 4000) return turb(Re);
  return 7.54 + (Re - 2300) / 1700 * (turb(4000) - 7.54);
}

/** Cross-flow effectiveness, both fluids unmixed. */
export const crossFlowEps = (NTU: number, Cr: number): number =>
  Cr < 1e-9 ? 1 - Math.exp(-NTU) : 1 - Math.exp((NTU ** 0.22 / Cr) * (Math.exp(-Cr * NTU ** 0.78) - 1));

export interface RadPoint {
  /** Heat rejected per °C between the hottest coolant and the outside air, W/K. */
  perDeg: number;
  UA: number; NTU: number; eps: number; Re: number; ha: number; hc: number; finEff: number;
  Ca: number; Cc: number; faceV: number; pumpLPM: number;
}

/** The radiator at one airflow and one coolant flow. `faceV` = air speed onto the core, m/s. */
export function radiator(c: Core, tAmb: number, faceV: number, pumpLPM: number): RadPoint {
  const a = coreAreas(c), air = airAt(tAmb);
  const mc = WATER.rho * pumpLPM / 60000, Cc = mc * WATER.cp;
  const none = { perDeg: 0, UA: 0, NTU: 0, eps: 0, Re: 0, ha: 0, hc: 0, finEff: 1, Ca: 0, Cc, faceV, pumpLPM };
  if (faceV <= 0 || pumpLPM <= 0) return none;

  // Air side. The louvre Reynolds number uses the speed in the narrowest passage.
  const Ca = air.rho * faceV * a.face * air.cp, Vc = faceV * a.face / a.free;
  const Re = air.rho * Vc * (c.Lp / 1000) / air.mu;
  const ha = louvreJ(Re, c) * air.rho * Vc * air.cp / air.Pr ** (2 / 3);
  const mL = Math.sqrt(2 * ha / (K_AL * c.tf / 1000)) * (c.tp - c.th) / 2000;     // each fin is fed from both ends
  const finEff = Math.tanh(mL) / mL;
  const Rair = 1 / ((1 - a.fin / a.air * (1 - finEff)) * ha * a.air);

  // Coolant side: flat tubes, all in parallel.
  const h = (c.th - 2 * c.tw) / 1000, w = (c.D - 2 * c.tw) / 1000, Dh = 2 * h * w / (h + w);
  const ReC = mc * Dh / (c.nt * h * w * WATER.mu), hc = tubeNu(ReC) * WATER.k / Dh;
  const Rcool = 1 / (hc * a.tube), Rwall = c.tw / 1000 / (K_AL * a.tube);

  const UA = 1 / (Rair + Rwall + Rcool), Cmin = Math.min(Ca, Cc), Cr = Cmin / Math.max(Ca, Cc), NTU = UA / Cmin;
  const eps = crossFlowEps(NTU, Cr);
  return { perDeg: eps * Cmin, UA, NTU, eps, Re, ha, hc, finEff, Ca, Cc, faceV, pumpLPM };
}

export type FanState = 'off' | 'cycling' | 'on';
export interface Steady extends RadPoint {
  /** Hottest coolant: engine out = radiator in, °C. Infinite when no air reaches the core. */
  Thot: number;
  /** Radiator out, back to the engine, °C. */
  Tout: number;
  Q: number; fan: FanState;
}

export interface Air { tAmb: number; ratio: number; fanCfm: number; fanTrig: number; }

/**
 * Where the coolant settles if this heat, speed and rpm were held.
 *
 * Fan: off below its trigger. When the fan alone could pull the coolant back under the
 * trigger it switches on and off around it, so the coolant sits AT the trigger.
 * Fan and ram air do not add up (they are in series through one core): the larger counts.
 */
export function steady(c: Core, air: Air, Q: number, vKmh: number, pumpLPM: number): Steady {
  const ram = Math.max(0, vKmh / 3.6) * air.ratio, fanV = air.fanCfm * CFM / coreAreas(c).face;
  const at = (faceV: number) => { const r = radiator(c, air.tAmb, faceV, pumpLPM); return { r, T: air.tAmb + (Q > 0 ? Q / r.perDeg : 0) }; };
  const off = at(ram), on = fanV > ram ? at(fanV) : off;
  const fan: FanState = !(off.T > air.fanTrig) ? 'off' : on.T < air.fanTrig ? 'cycling' : 'on';
  const { r } = fan === 'off' ? off : on;
  const Thot = fan === 'off' ? off.T : Math.max(on.T, air.fanTrig);
  return { ...r, Thot, Tout: Thot - Q / r.Cc, Q, fan };
}

/** Most heat the core can shed with the hottest coolant at `tLimit`, W. The fan helps when it moves more air than the car's speed does. */
export function capacity(c: Core, air: Air, tLimit: number, vKmh: number, pumpLPM: number): number {
  const v = Math.max(Math.max(0, vKmh / 3.6) * air.ratio, air.fanCfm * CFM / coreAreas(c).face);
  return radiator(c, air.tAmb, v, pumpLPM).perDeg * (tLimit - air.tAmb);
}

// ---- dyno CSV (original parseCsv) ------------------------------------------------------
/**
 * One row per line: "RPM, Power_kW, Torque_Nm" (torque optional). Same acceptance rule as the
 * original: ≥ 2 comma-separated fields whose first two pass `!isNaN(string)`. Returns null when no
 * valid row exists, else the rows sorted by rpm.
 */
export function parseDynoCsv(text: string): DynoRow[] | null {
  const lines = text.trim().split('\n');
  const out: DynoRow[] = [];
  lines.forEach((l) => {
    const p = l.split(',').map((s) => s.trim());
    if (p.length >= 2 && !isNaN(p[0] as unknown as number) && !isNaN(p[1] as unknown as number))
      out.push({ rpm: +p[0], power: +p[1], torque: p[2] ? +p[2] : null });
  });
  if (!out.length) return null;
  return out.sort((a, b) => a.rpm - b.rpm);
}

// ---- the analysis ------------------------------------------------------------------------------
/** Flat numeric inputs, one per field on the page. NaN = left blank. */
export interface CoolingInputs {
  coreW: number; coreH: number; coreD: number; tubePitch: number; tubeHeight: number; nTubes: number;
  finGaps: number; finPitch: number;
  louvrePitch: number; louvreAngle: number; louvreLen: number; finThick: number; tubeWall: number;
  maxSafeT: number; tAmb: number; airRatio: number;
  sprF: number; sprR: number; tyreDia: number; primRed: number;
  g1: number; g2: number; g3: number; g4: number; g5: number; g6: number;
  fanCfm: number; fanTrig: number;
  eta: number; fc: number;                  // percent
  endShare: number; endSpeed: number;       // percent of peak power, km/h
}

export const DEFAULT_INPUTS: CoolingInputs = {
  coreW: 280, coreH: 150, coreD: 30, tubePitch: 8, tubeHeight: 1, nTubes: 19, finGaps: 20, finPitch: 1.2,
  louvrePitch: 1.2, louvreAngle: 27, louvreLen: 6, finThick: 0.08, tubeWall: 0.25,
  maxSafeT: 110, tAmb: 40, airRatio: 0.3,
  sprF: 14, sprR: 42, tyreDia: 520, primRed: 3.071,
  g1: 2.846, g2: 2.000, g3: 1.550, g4: 1.286, g5: 1.095, g6: 0.960,
  fanCfm: 150, fanTrig: 96,
  eta: 26, fc: 35,
  endShare: NaN, endSpeed: NaN,
};

/** Shared numbers from the rest of the site. They win over this tool's own boxes; NaN / undefined = not set. */
export interface CoolingLinks { rollingRadius?: number; finalDrive?: number; }

const set = (v: number | undefined): v is number => v !== undefined && Number.isFinite(v) && v > 0;

export interface Resolved {
  core: Core; air: Air; limit: number; drive: Drive;
  /** kW into the coolant per kW at the crank. */
  heatRatio: number;
  tyreSource: 'Vehicle Spec rolling radius' | 'own input';
  finalDriveSource: 'Drivetrain & traction' | 'sprockets';
  finalDriveRatio: number;
  /** Lap average: share of peak power (0–1) and km/h. The boxes mirror the Lap sim (input-links.ts). */
  endShare: number; endSpeed: number;
}

export function resolveInputs(inp: CoolingInputs, links: CoolingLinks = {}): Resolved {
  const useRr = set(links.rollingRadius), useFd = set(links.finalDrive);
  // Final drive = rear / front sprockets; a linked ratio is passed as 1 : ratio (same quotient).
  const sprF = useFd ? 1 : inp.sprF, sprR = useFd ? links.finalDrive! : inp.sprR;
  return {
    core: {
      W: inp.coreW, H: inp.coreH, D: inp.coreD, tp: inp.tubePitch, th: inp.tubeHeight, nt: inp.nTubes, ng: inp.finGaps, fp: inp.finPitch,
      Lp: inp.louvrePitch, La: inp.louvreAngle, Ll: inp.louvreLen, tf: inp.finThick, tw: inp.tubeWall,
    },
    air: { tAmb: inp.tAmb, ratio: inp.airRatio, fanCfm: inp.fanCfm, fanTrig: inp.fanTrig },
    limit: inp.maxSafeT,
    drive: {
      gears: getGearRatios([inp.g1, inp.g2, inp.g3, inp.g4, inp.g5, inp.g6]), primRed: inp.primRed,
      sprF, sprR, tyreDia: useRr ? 2 * links.rollingRadius! : inp.tyreDia,
    },
    heatRatio: (100 / inp.eta - 1) * inp.fc / 100,
    tyreSource: useRr ? 'Vehicle Spec rolling radius' : 'own input',
    finalDriveSource: useFd ? 'Drivetrain & traction' : 'sprockets',
    finalDriveRatio: sprR / sprF,
    endShare: inp.endShare / 100, endSpeed: inp.endSpeed,
  };
}

/** The first thing that stops the analysis, in words, or null. */
export function inputProblem(r: Resolved, dyno: DynoRow[], pump: PumpRow[]): string | null {
  if (dyno.length < 2) return 'Enter at least 2 dyno data points in "Cooling — dyno & pump data" (or load the sample) to run the analysis.';
  if (!pump.length) return 'Enter the pump curve in "Cooling — dyno & pump data" (or reset it to the KTM 390 one).';
  if (!r.drive.gears.length) return 'Enter at least one gear ratio above zero.';
  const c = r.core;
  const need: [number, string][] = [
    [c.W, 'core width'], [c.H, 'core height'], [c.D, 'core depth'], [c.tp, 'tube pitch'], [c.th, 'tube height'], [c.nt, 'number of tubes'],
    [c.ng, 'fin rows'], [c.fp, 'fin pitch'], [c.Lp, 'louvre pitch'], [c.La, 'louvre angle'], [c.Ll, 'louvre length'], [c.tf, 'fin thickness'], [c.tw, 'tube wall'],
    [r.limit, 'highest safe coolant temperature'], [r.air.fanTrig, 'fan trigger temperature'], [r.heatRatio, 'engine efficiency and heat to coolant'],
    [r.drive.primRed, 'primary reduction'], [r.finalDriveRatio, 'final drive'], [r.drive.tyreDia, 'tyre diameter'],
  ];
  const missing = need.filter(([v]) => !(v > 0)).map(([, n]) => n);
  if (!Number.isFinite(r.air.tAmb)) missing.push('outside temperature');
  if (!(r.air.ratio >= 0)) missing.push('air speed ratio');
  if (!(r.air.fanCfm >= 0)) missing.push('fan airflow (0 = no fan)');
  if (missing.length) return `Fill in: ${missing.join(', ')}.`;
  if (c.tp <= c.th) return 'The tube pitch must be larger than the tube height (the fins sit in between).';
  if (c.th <= 2 * c.tw) return 'The tube height must be more than two tube walls, or no coolant fits inside.';
  if (c.fp <= c.tf) return 'The fin pitch must be larger than the fin thickness.';
  if (r.limit <= r.air.tAmb) return 'The highest safe coolant temperature must be above the outside temperature.';
  return null;
}

export interface GearRow { gear: number; ratio: number; speed: number; at: Steady; }

export interface CoolingResult {
  resolved: Resolved;
  hasTorque: boolean;
  Ppeak: number; peakRPM: number; Qpeak: number;        // W, rpm, W
  /** Full power held at peak rpm, per gear; the last one is the top gear. */
  gears: GearRow[]; top: GearRow;
  /** Heat the radiator can shed at the limit temperature in that same case, W. */
  capTop: number;
  /** A whole lap on average. Null until the lap's power share and speed are known. */
  endurance: Steady | null; Qend: number;
  /** °C left below the limit; negative = too hot. */
  marginPeak: number; marginEnd: number;
  rpmRange: number[]; ThotByGear: number[][];
  vRange: number[]; capV: number[];
}

export type CoolingRun = { error: string; result?: undefined } | { error?: undefined; result: CoolingResult };

export function runCooling(inp: CoolingInputs, dyno: DynoRow[], pump: PumpRow[], links: CoolingLinks = {}): CoolingRun {
  const resolved = resolveInputs(inp, links);
  const error = inputProblem(resolved, dyno, pump);
  if (error) return { error };
  const { core, air, limit, drive, heatRatio, endShare, endSpeed } = resolved;

  const rpms = dyno.map((d) => d.rpm), powers = dyno.map((d) => d.power * 1000);
  const Ppeak = Math.max(...powers), peakRPM = rpms[powers.indexOf(Ppeak)], Qpeak = Ppeak * heatRatio;
  const flowPeak = getPumpFlow(pump, peakRPM);
  const speedOf = (rpm: number, gear: number) => calcSpeed(rpm, gear, drive.primRed, drive.sprF, drive.sprR, drive.tyreDia);

  const gears: GearRow[] = drive.gears.map((ratio, i) => {
    const speed = speedOf(peakRPM, ratio);
    return { gear: i + 1, ratio, speed, at: steady(core, air, Qpeak, speed, flowPeak) };
  });
  const top = gears[gears.length - 1];

  const rpmRange: number[] = [];
  for (let r = rpms[0]; r <= rpms[rpms.length - 1]; r += 100) rpmRange.push(r);
  const ThotByGear = drive.gears.map((g) => rpmRange.map((r) => steady(core, air, lerp(r, rpms, powers) * heatRatio, speedOf(r, g), getPumpFlow(pump, r)).Thot));

  const vRange: number[] = [];
  for (let v = 0; v <= 120; v += 5) vRange.push(v);

  // The lap average uses the pump flow in the middle of the rev range.
  const hasEnd = set(endShare) && set(endSpeed);
  const Qend = hasEnd ? Ppeak * endShare * heatRatio : NaN;
  const endurance = hasEnd ? steady(core, air, Qend, endSpeed, getPumpFlow(pump, (rpms[0] + rpms[rpms.length - 1]) / 2)) : null;

  return {
    result: {
      resolved, hasTorque: dyno.some((d) => d.torque !== null), Ppeak, peakRPM, Qpeak,
      gears, top, capTop: capacity(core, air, limit, top.speed, flowPeak),
      endurance, Qend, marginPeak: limit - top.at.Thot, marginEnd: endurance ? limit - endurance.Thot : NaN,
      rpmRange, ThotByGear, vRange, capV: vRange.map((v) => capacity(core, air, limit, v, flowPeak)),
    },
  };
}
