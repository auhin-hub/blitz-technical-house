/** Missing data must read "—", never a verdict or a silent 0 (audit 2026-12-24). */
import { describe, it, expect } from 'vitest';
import { understeer } from './balance';
import { tractionCompute } from './pt-traction';
import { powerCompute } from './elec-power';
import { massCompute } from './chassis-mass';
import { aeroBalanceCompute } from './aero-balance';
import { aeroFactor } from './gg';
import { simulateLap, SEED_TRACK } from './lapsim';

describe('no data, no verdict', () => {
  it('Balance does not call an unknown car neutral', () => {
    expect(understeer({ caF: 2200, caR: 2200 }, { mass: NaN, ff: 0.5, wheelbase: 1550 }).balance).toBe('—');
  });
  it('Traction does not call an unknown car power limited', () => {
    const inp = { peakTorque: 50, primary: 2, firstGear: 2.7, finalDrive: 3, drivelineEff: 0.9, peakPower: 60 };
    expect(tractionCompute(inp, { rolling_radius: 228, axle_load_rear: NaN, mu_long_peak: 1.5, mass_total: NaN }).gripLimited).toBe('—');
    expect(tractionCompute({ ...inp, peakTorque: NaN }, { rolling_radius: 228, axle_load_rear: 1300, mu_long_peak: 1.5, mass_total: 264 }).gripLimited).toBe('—');
  });
});

describe('no data, no zero total', () => {
  it('power budget: nothing filled in → no total; one load → that load', () => {
    expect(powerCompute({ stator: 22 }).total).toBeNaN();
    expect(powerCompute({ stator: 22, fan: 8 })).toMatchObject({ total: 8, margin: 14 });
  });
  it('component masses: an unweighed part is not a part that weighs 0 kg', () => {
    const o = massCompute({ unit_wheel: 3, qty_wheel: 4, meas_wheel: 12.4, unit_tyre: 4, qty_tyre: 4, meas_tyre: 0 });
    expect(o.totalCad).toBeCloseTo(28, 6);
    expect(o.totalMeas).toBeCloseTo(12.4, 6);
    expect(o.delta_tyre).toBeNaN();
    expect(o.totalDelta).toBeCloseTo(0.4, 6);      // was −15.6: the tyres counted as missing
    expect(o.weighed).toBe('1 of 14 weighed');
    expect(massCompute({}).totalMeas).toBeNaN();
  });
  it('aero: no elements → no Cl·A; an element without a position → no balance', () => {
    const m = { wheelbase: 1550, mass_total: 264, mass_frac_front: 0.48, cd_a: 1 };
    expect(aeroBalanceCompute({ speed: 80, rho: 1.18, hDrag: 300 }, m).sumClA).toBeNaN();
    const o = aeroBalanceCompute({ speed: 80, rho: 1.18, hDrag: 300, cla_fw: 1.2, cla_rw: 1.4, x_rw: 1700 }, m);
    expect(o.sumClA).toBeCloseTo(2.6, 6);
    expect(o.pctFront).toBeNaN();
  });
  it('downforce on an unknown mass is not "no effect"', () => {
    expect(aeroFactor(NaN, 1.18, 0.8, 100)).toBeNaN();
    expect(aeroFactor(NaN, 1.18, 0, 100)).toBe(1);
  });
  it('a lap without a mass has no time', () => {
    const p = { mass: NaN, muLat: 1.5, muLong: 1.5, launchG: 0.8, brakeG: 1.4, clA: 1, cdA: 1, rho: 1.18, power: 40000 };
    expect(simulateLap(p, SEED_TRACK).lapTime).toBeNaN();
  });
});
