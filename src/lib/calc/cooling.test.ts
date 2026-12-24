/**
 * Cooling. Two kinds of checks:
 *
 *  - what is still a port of the original tool (interpolation, pump, gearing, CSV) is compared
 *    with the ORIGINAL JavaScript, cut out of `reference/Cooling Cacl.html` and executed;
 *  - the radiator, which was corrected, is compared with values worked out separately from the
 *    published equations, plus the physical rules any radiator has to obey.
 */
import { describe, it, expect } from 'vitest';
import {
  lerp, getPumpFlow, calcSpeed, getGearSpeeds, parseDynoCsv, runCooling, resolveInputs, coreAreas, airAt, louvreJ, tubeNu,
  crossFlowEps, radiator, steady, capacity, KTM_PUMP, SAMPLE_DYNO, DEFAULT_INPUTS, KTM_GEARS, type Air, type CoolingInputs,
} from './cooling';

const REF = import.meta.glob('../../../reference/*.html', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const SRC = Object.entries(REF).find(([k]) => k.includes('Cooling'))?.[1] ?? '';
const between = (from: string, to: string): string => {
  const a = SRC.indexOf(from), b = SRC.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`marker not found in reference html: ${from} … ${to}`);
  return SRC.slice(a, b);
};

describe('the ported parts == the original JavaScript', () => {
  const PHYSICS = between('function lerp(', '// ── Run analysis');
  const PUMPFN = between('function getPumpFlow(', '// ── Tabs');
  const GEARFN = between('function getGearRatios()', 'function updateSpeedPreview');
  const CSVFN = between('function parseCsv(){', 'function loadSample');

  it('interpolation and pump flow', () => {
    const o = new Function('pumpData', PUMPFN + PHYSICS + 'return { lerp, getPumpFlow };')(KTM_PUMP);
    const xs = KTM_PUMP.map((d) => d.rpm), ys = KTM_PUMP.map((d) => d.lpm);
    for (const x of [0, 500, 1000, 1500, 4321, 9999.5, 11500, 20000]) {
      expect(lerp(x, xs, ys)).toBe(o.lerp(x, xs, ys));
      expect(getPumpFlow(KTM_PUMP, x)).toBe(o.getPumpFlow(x));
    }
    expect(getPumpFlow([], 5000)).toBeNaN();               // the original quietly assumed 20 L/min
  });

  it('road speed per gear', () => {
    const i = DEFAULT_INPUTS;
    const dom: Record<string, number> = {
      'p-sprF': i.sprF, 'p-sprR': i.sprR, 'p-tyreDia': i.tyreDia, 'p-primRed': i.primRed,
      'gr-1': i.g1, 'gr-2': i.g2, 'gr-3': i.g3, 'gr-4': i.g4, 'gr-5': i.g5, 'gr-6': i.g6,
    };
    const o = new Function('document', 'dynoData', GEARFN + 'return { calcSpeed, getGearSpeeds };')({ getElementById: (id: string) => ({ value: String(dom[id]) }) }, []);
    for (const [rpm, gr] of [[3000, 2.846], [9500, 1.55], [11500, 0.96], [0, 1]] as const)
      expect(calcSpeed(rpm, gr, 3.071, 14, 42, 520)).toBe(o.calcSpeed(rpm, gr, 3.071, 14, 42, 520));
    const d = resolveInputs(DEFAULT_INPUTS).drive;
    for (const rpm of [2000, 9500, 11500]) expect(getGearSpeeds(rpm, d)).toEqual(o.getGearSpeeds(rpm));
    expect(d.gears).toEqual(KTM_GEARS);
  });

  it('CSV rows', () => {
    const run = (text: string) => new Function('document', 'alert', 'switchTab', 'renderTable',
      'let dynoData=[];' + CSVFN + 'parseCsv(); return dynoData;')(
      { getElementById: () => ({ value: text }) }, () => { throw new Error('alert'); }, () => {}, () => {});
    const cases = [
      '5000, 16.5, 31.5\n7000, 24.9, 33.9\n9000, 31.2, 33.1\n11000, 29.5, 25.6',
      '9000,31\n3000,8\n6000,21.2,33',                    // unsorted, torque optional
      'rpm,power\n4000,10\n\n5000,14, ',                  // header + blank line + blank torque
      '4000,10,abc\n6000,20,0',                           // non-numeric torque; torque "0" is truthy as a string
    ];
    for (const c of cases) expect(parseDynoCsv(c)).toEqual(run(c));
    expect(parseDynoCsv('nothing,useful')).toBeNull();
  });
});

const core = resolveInputs(DEFAULT_INPUTS).core;
const air: Air = { tAmb: 40, ratio: 0.3, fanCfm: 150, fanTrig: 96 };

describe('the radiator, against hand-worked values', () => {
  it('areas: fins are spaced along the tubes', () => {
    // 20 rows × 280/1.2 fins × 2 sides × 7 mm × 30 mm; 19 tubes × 2 × 280 × 30 mm; gaps minus the fins' own thickness
    const a = coreAreas(core);
    expect(a.face).toBeCloseTo(0.042, 9);
    expect(a.fin).toBeCloseTo(1.96, 9);
    expect(a.tube).toBeCloseTo(0.3192, 9);
    expect(a.free).toBeCloseTo(20 * 0.007 * 0.28 * (1 - 0.08 / 1.2), 9);
    // Real louvred cores have 1000–2000 m² of surface per m³. (The original tool had 6900.)
    const perVolume = a.air / (0.28 * 0.15 * 0.03);
    expect(perVolume).toBeGreaterThan(1000); expect(perVolume).toBeLessThan(2000);
  });
  it('air at 40 °C', () => {
    expect(airAt(40).rho).toBeCloseTo(1.127, 3);
    expect(airAt(40).mu / airAt(40).rho).toBeCloseTo(1.692e-5, 8);
  });
  it('Chang & Wang j-factor, tube-side Nusselt number, cross-flow effectiveness', () => {
    expect(louvreJ(500, core)).toBeCloseTo(0.019774, 6);
    expect(tubeNu(1000)).toBe(7.54);
    expect(tubeNu(10000)).toBeCloseTo(46.668, 2);
    expect(tubeNu(3150)).toBeCloseTo((7.54 + tubeNu(4000)) / 2, 9);
    expect(crossFlowEps(1, 0)).toBeCloseTo(1 - Math.exp(-1), 12);
    expect(crossFlowEps(1, 1)).toBeCloseTo(1 - Math.exp(Math.exp(-1) - 1), 12);
  });
  it('one whole operating point: 8 m/s of 40 °C air, 37 L/min of coolant', () => {
    const r = radiator(core, 40, 8, 37);
    expect(r.Re).toBeCloseTo(651.2, 1);
    expect(r.ha).toBeCloseTo(228.4, 1);
    expect(r.finEff).toBeCloseTo(0.8999, 4);
    expect(r.hc).toBeCloseTo(23394, 0);
    expect(r.UA).toBeCloseTo(446.52, 2);
    expect(r.eps).toBeCloseTo(0.65878, 5);
    expect(r.perDeg).toBeCloseTo(251.256, 3);
  });
  it('the example heat split lies inside Heywood, Table 12.1', () => {
    const { eta, fc } = DEFAULT_INPUTS;
    expect(eta).toBeGreaterThanOrEqual(25); expect(eta).toBeLessThanOrEqual(28);
    const coolantShareOfFuel = (100 - eta) * fc / 100;
    expect(coolantShareOfFuel).toBeGreaterThanOrEqual(17); expect(coolantShareOfFuel).toBeLessThanOrEqual(26);
    expect(resolveInputs(DEFAULT_INPUTS).heatRatio).toBeCloseTo((1 / 0.26 - 1) * 0.35, 12);
  });
});

describe('where the coolant settles', () => {
  it('heat out = heat in, and the return is cooler by Q / (m·cp)', () => {
    const s = steady(core, air, 11000, 90, 30);
    expect(s.perDeg * (s.Thot - 40)).toBeCloseTo(11000, 6);
    expect(s.Thot - s.Tout).toBeCloseTo(11000 / (961.5 * 30 / 60000 * 4212), 9);
  });
  it('fan: off while cool, on and off at its trigger, always on when that is not enough', () => {
    const cool = steady(core, air, 5000, 80, 30), mid = steady(core, { ...air, fanCfm: 600 }, 9000, 15, 30), hot = steady(core, air, 20000, 10, 30);
    expect(cool.fan).toBe('off'); expect(cool.Thot).toBeLessThan(96);
    expect(mid.fan).toBe('cycling'); expect(mid.Thot).toBe(96);
    expect(hot.fan).toBe('on'); expect(hot.Thot).toBeGreaterThan(96);
  });
  it('fan and ram air do not add up: past the fan\'s own airflow it changes nothing', () => {
    const noFan = { ...air, fanCfm: 0 };                         // 150 CFM = 1.69 m/s at this core = 20 km/h
    expect(steady(core, air, 20000, 60, 30).Thot).toBeCloseTo(steady(core, noFan, 20000, 60, 30).Thot, 9);
    expect(steady(core, air, 9000, 10, 30).Thot).toBeLessThan(steady(core, noFan, 9000, 10, 30).Thot);
  });
  it('no air at all: no answer to give, not a number', () => {
    expect(steady(core, { ...air, fanCfm: 0 }, 5000, 0, 30).Thot).toBe(Infinity);
    expect(capacity(core, { ...air, fanCfm: 0 }, 110, 0, 30)).toBe(0);
  });
  it('capacity is the heat that puts the coolant exactly at the limit', () => {
    const q = capacity(core, air, 110, 70, 30);
    expect(steady(core, air, q, 70, 30).Thot).toBeCloseTo(110, 9);
  });
  it('more air, more coolant flow, a deeper or bigger core and a cooler day all help', () => {
    const cap = (o: { c?: object; t?: number; v?: number; f?: number }) => capacity({ ...core, ...o.c }, { ...air, tAmb: o.t ?? 40 }, 110, o.v ?? 60, o.f ?? 30);
    const base = cap({});
    for (const better of [{ v: 80 }, { f: 36 }, { c: { D: 40 } }, { c: { W: 340 } }, { c: { H: 190, nt: 24, ng: 25 } }, { t: 30 }]) expect(cap(better)).toBeGreaterThan(base);
  });
});

describe('the analysis', () => {
  const run = (i: Partial<CoolingInputs> = {}, links = {}) => runCooling({ ...DEFAULT_INPUTS, ...i }, SAMPLE_DYNO, KTM_PUMP, links);
  const ok = (i: Partial<CoolingInputs> = {}, links = {}) => { const r = run(i, links); expect(r.error).toBeUndefined(); return r.result!; };

  it('heat at full power: 32 kW × (1/0.26 − 1) × 0.35 = 31.9 kW', () => {
    const r = ok();
    expect(r.Ppeak).toBe(32000); expect(r.peakRPM).toBe(9500);
    expect(r.Qpeak).toBeCloseTo(31876.92, 2);
    expect(r.top.speed).toBeCloseTo(9500 / (0.96 * 3.071 * 3) * Math.PI * 0.52 * 60 / 1000, 9);
  });
  it('the margin is taken from the hottest coolant and the chosen limit', () => {
    const r = ok({ maxSafeT: 104 });
    expect(r.marginPeak).toBeCloseTo(104 - r.top.at.Thot, 12);
    expect(r.top.at.Thot).toBeGreaterThan(r.top.at.Tout + 5);
  });
  it('an average lap: a share of peak power at the lap\'s average speed', () => {
    const r = ok({ endShare: 35, endSpeed: 55 });
    expect(r.Qend).toBeCloseTo(0.35 * r.Qpeak, 6);
    expect(r.endurance!.faceV).toBeCloseTo(55 / 3.6 * 0.3, 9);
    expect(r.marginEnd).toBeCloseTo(110 - r.endurance!.Thot, 12);
    expect(r.endurance!.Thot).toBeLessThan(r.top.at.Thot);
  });
  it('until the lap is known there is no endurance answer', () => {
    for (const i of [{}, { endShare: 35 }, { endSpeed: 55 }, { endShare: 0, endSpeed: 55 }]) {
      const r = ok(i);
      expect(r.endurance).toBeNull(); expect(r.marginEnd).toBeNaN();
    }
  });
  it('a blank box is asked for by name, never replaced by an example value', () => {
    expect(run({ coreW: NaN, finPitch: NaN }).error).toBe('Fill in: core width, fin pitch.');
    expect(run({ sprF: NaN }).error).toMatch(/final drive/);
    expect(run({ eta: NaN }).error).toMatch(/engine efficiency/);
    expect(run({ tAmb: NaN }).error).toMatch(/outside temperature/);
    expect(run({ fanCfm: 0 }).error).toBeUndefined();                              // no fan is an answer
  });
  it('impossible cores are refused in words', () => {
    expect(run({ tubePitch: 1 }).error).toMatch(/tube pitch/);
    expect(run({ tubeWall: 0.5 }).error).toMatch(/two tube walls/);
    expect(run({ tAmb: 120 }).error).toMatch(/above the outside/);
    expect(run({ g1: 0, g2: 0, g3: 0, g4: 0, g5: 0, g6: NaN }).error).toMatch(/gear/);
    expect(runCooling(DEFAULT_INPUTS, [SAMPLE_DYNO[0]], KTM_PUMP).error).toMatch(/2 dyno/);
    expect(runCooling(DEFAULT_INPUTS, SAMPLE_DYNO, []).error).toMatch(/pump curve/);
  });
  it('a higher gear is faster, so never hotter at the same rpm', () => {
    const r = ok();
    for (let g = 1; g < r.ThotByGear.length; g++) r.ThotByGear[g].forEach((T, i) => expect(T).toBeLessThanOrEqual(r.ThotByGear[g - 1][i] + 1e-9));
  });
  it('uses the shared rolling radius and final drive when they are set', () => {
    const r = ok({}, { rollingRadius: 255, finalDrive: 3.4 });
    expect(r.top.speed).toBeCloseTo(calcSpeed(9500, 0.96, 3.071, 1, 3.4, 510), 9);
    expect(r.resolved.tyreSource).toBe('Vehicle Spec rolling radius'); expect(r.resolved.finalDriveSource).toBe('Drivetrain & traction');
    const own = ok({}, { rollingRadius: NaN });
    expect(own.resolved.tyreSource).toBe('own input'); expect(own.resolved.finalDriveRatio).toBeCloseTo(3, 12);
  });
});
