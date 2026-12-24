/** MassBudget maths vs hand-computed values (MASTER_BUILD_PLAN §6.2). */
import { describe, it, expect } from 'vitest';
import { massBudget, massBudgetGaps, withShared, type MbRow } from './massbudget';

describe('MassBudget · CG / Izz / front fraction', () => {
  // 120 kg at the front axle (x=0), 80 kg at the rear axle (x=1500), L=1500.
  const rows: MbRow[] = [
    { mass: 120, x: 0, y: 0, z: 250, unsprung: false, subsystem: 'Front' },
    { mass: 80, x: 1500, y: 0, z: 350, unsprung: true, subsystem: 'Rear' },
  ];
  const r = massBudget(rows, 1500);

  it('totals + CG', () => {
    expect(r.total).toBeCloseTo(200, 6);
    expect(r.xCg).toBeCloseTo(600, 6);       // (0·120 + 1500·80)/200
    expect(r.yCg).toBeCloseTo(0, 6);
    expect(r.zCg).toBeCloseTo(290, 6);       // (250·120 + 350·80)/200
  });
  it('front fraction = 1 − x_cg/L', () => {
    expect(r.frontFraction).toBeCloseTo(0.6, 6); // 1 − 600/1500; = 120/200 front mass
  });
  it('yaw inertia (mm→m)', () => {
    // 120·(0.6²) + 80·(0.9²) = 43.2 + 64.8
    expect(r.izz).toBeCloseTo(108, 6);
  });
  it('sprung / unsprung split + subsystem sums', () => {
    expect(r.sprung).toBeCloseTo(120, 6);
    expect(r.unsprung).toBeCloseTo(80, 6);
    expect(r.bySubsystem.Front).toBeCloseTo(120, 6);
    expect(r.bySubsystem.Rear).toBeCloseTo(80, 6);
  });
  it('parallel-axis local_Izz adds to the point-mass term', () => {
    // Same two masses + 5 and 3 kg·m² of local inertia → 108 + 8.
    const withLocal = massBudget([
      { ...rows[0], localIzz: 5 },
      { ...rows[1], localIzz: 3 },
    ], 1500);
    expect(withLocal.izz).toBeCloseTo(116, 6);
  });
  it('empty budget is safe', () => {
    const e = massBudget([], 1500);
    expect(e.total).toBe(0);
    expect(Number.isNaN(e.frontFraction)).toBe(true);
  });
});

describe('massBudgetGaps', () => {
  const row = (name: string, mass: number | null, x: number | null = 1, y: number | null = 0, z: number | null = 1) => ({ name, mass, x, y, z });
  it('is silent when every row is filled in, and ignores empty rows', () => {
    expect(massBudgetGaps([row('Engine', 60), row('', null, null, null, null)])).toBeNull();
  });
  it('names the rows with no mass', () => { expect(massBudgetGaps([row('Engine', 60), row('Driver', null)])).toMatch(/1 of 2 rows have no mass.*Driver/); });
  it('names the rows with a mass but no position', () => { expect(massBudgetGaps([row('Engine', 60, 1100, 0, null)])).toMatch(/no full position.*Engine/); });
});

describe('rows another tool owns', () => {
  const row = (name: string, mass: number | null, z: number | null = null) => ({ name, mass, z });
  const shared = { driver_mass: 72, driver_cog_height: 404, battery_mass: null };
  it('fills the blank boxes of the Driver row only', () => {
    expect(withShared([row('Driver', null), row('Engine', null)], shared)).toEqual([row('Driver', 72, 404), row('Engine', null)]);
  });
  it('a typed number wins, box by box', () => {
    expect(withShared([row(' driver ', 68)], shared)).toEqual([row(' driver ', 68, 404)]);
  });
  it('nothing contributed leaves the row blank', () => {
    expect(withShared([row('Battery', null)], shared)).toEqual([row('Battery', null)]);
    expect(withShared([row('Driver', null)], {})).toEqual([row('Driver', null)]);
  });
});
