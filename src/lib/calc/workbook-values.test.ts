/**
 * Unit tests: every pure compute() vs the workbook's own computed values
 * (captured from the real .xlsx). This is the "numbers match the Excel Master"
 * gate from MASTER_BUILD_PLAN §10 — if a refactor breaks a formula, this fails.
 */
import { describe, it, expect } from 'vitest';
import { brakesCompute } from './vd-brakes';
import { loadsCompute } from './vd-loads';
import { steeringCompute } from './vd-steering';
import { tractionCompute } from './pt-traction';
import { aeroCompute } from './aero';
import { tubeCompute } from './chassis-tube';
import { massCompute } from './chassis-mass';
import { powerCompute } from './elec-power';

// Workbook Master values used by the VD/PT sheets (the current-car leftovers the
// sheets were built with — exact, so outputs reproduce the workbook).
const FF = 0.456867057673509;
const H = 263.409090909091;
const L = 1550;
const MU = 1.5;
const MASS = 264;

describe('VD · Brakes (Brakes sheet)', () => {
  const front = { pedalForce: 400, pedalRatio: 5, mcBore: 15.875, circuits: 2, caliperBore: 25, pistons: 2, padMu: 0.45, rotorOd: 180, padDepth: 27 };
  const rear = { ...front, pistons: 1 };
  const inp: Record<string, number> = {};
  for (const [k, v] of Object.entries(front)) inp[`f_${k}`] = v;
  for (const [k, v] of Object.entries(rear)) inp[`r_${k}`] = v;
  const out = brakesCompute(inp, { mass_frac_front: FF, cog_height: H, wheelbase: L, mu_lat_peak: MU });

  it('front chain', () => {
    expect(out.f_pushrodForce).toBeCloseTo(2000, 6);
    expect(out.f_linePressureKpa).toBeCloseTo(5052.2246, 3);
    expect(out.f_clamp).toBeCloseTo(4960.0099, 3);
    expect(out.f_friction).toBeCloseTo(4464.0089, 3);
    expect(out.f_effRadius).toBeCloseTo(0.0772941, 6);
    expect(out.f_brakeTorque).toBeCloseTo(345.0416, 3);
  });
  it('rear torque + bias + Olley', () => {
    expect(out.r_brakeTorque).toBeCloseTo(172.5208, 3);
    expect(out.achievedFrontBias).toBeCloseTo(0.6666667, 6);
    expect(out.olleyOptimum).toBeCloseTo(0.7117791, 6);
  });
});

describe('VD · Suspension loads (SuspensionLoads sheet)', () => {
  const inp: Record<string, number> = {
    f_dmf: 3, f_downforce: 50, f_pushrodAngle: 45, f_svsaAngle: 8, f_share: 0.65,
    r_dmf: 3, r_downforce: 50, r_pushrodAngle: 45, r_svsaAngle: 6, r_share: 1,
  };
  const out = loadsCompute(inp, { mass_total: MASS, mass_frac_front: FF, wheelbase: L, cog_height: H });
  it('front/rear', () => {
    expect(out.f_staticCorner).toBeCloseTo(591.6063, 3);
    expect(out.f_maxVertical).toBeCloseTo(1824.8189, 3);
    expect(out.f_pushrodForce).toBeCloseTo(2580.6836, 3);
    expect(out.f_antiPct).toBeCloseTo(0.5375475, 6);
    expect(out.r_staticCorner).toBeCloseTo(703.3137, 3);
    expect(out.r_antiPct).toBeCloseTo(0.6184736, 6);
  });
});

describe('VD · Steering (Steering sheet)', () => {
  const out = steeringCompute(
    { turningRadius: 3.5, pinionPitchDia: 50, teeth: 18, kingpinDist: NaN, steeringArm: 90,   // blank → the sheet's own track
      rackTravel: 120, swTurns: 1.5 },
    { wheelbase: L, track_front: 1200 },
  );
  it('ackermann + gear geometry', () => {
    expect(out.ackermannSplit).toBeCloseTo(7.4146978, 5);
    expect(out.module).toBeCloseTo(2.7777778, 6);
    expect(out.circularPitch).toBeCloseTo(8.7266463, 5);
    expect(out.baseDia).toBeCloseTo(46.9846310, 5);
    expect(out.rackTravelPerRev).toBeCloseTo(157.0796327, 5);
  });
});

describe('Powertrain · Drivetrain & traction (Powertrain sheet)', () => {
  const out = tractionCompute(
    { peakTorque: 35.3, peakPower: 32, peakRpm: 9500, primary: 3, firstGear: 2.5, finalDrive: 3, drivelineEff: 0.9 },
    { rolling_radius: 228, axle_load_rear: 1406.62741935484, mu_lat_peak: MU, mass_total: MASS, cog_height: 263.409090909091, wheelbase: 1550 },
  );
  it('torque/force/limit/accel/verdict', () => {
    expect(out.wheelTorque).toBeCloseTo(714.825, 3);
    expect(out.tractiveForce).toBeCloseTo(3135.1974, 3);
    expect(out.tractionLimit).toBeCloseTo(2109.9411, 3);
    expect(out.gripLimited).toBe('Yes — traction limited');
  });
  it('launch: the weight that moves to the rear counts (the workbook gave 0.8147 g without it)', () => {
    const a = out.launchAccel as number;
    // At that g the rear axle carries W·(1−ff + a·h/L), and μ times that load is exactly the force needed.
    const W = MASS * 9.81;
    expect(MU * (1406.62741935484 + W * a * (263.409090909091 / 1550))).toBeCloseTo(W * a, 6);
    expect(a).toBeCloseTo(1.0935, 3);
  });
  it('launch: the front wheels lift before a very grippy, tall car spins its tyres', () => {
    const o = tractionCompute(
      { peakTorque: 200, peakPower: 32, peakRpm: 9500, primary: 3, firstGear: 2.5, finalDrive: 3, drivelineEff: 0.9 },
      { rolling_radius: 228, axle_load_rear: 0.6 * 1000 * 9.81, mu_lat_peak: 1.8, mass_total: 1000, cog_height: 600, wheelbase: 1500 },
    );
    expect(o.launchAccel).toBeCloseTo(0.4 / 0.4, 6); // ff·L/h
  });
  it('launch: no CoG height, no figure', () => {
    const o = tractionCompute(
      { peakTorque: 35.3, peakPower: 32, peakRpm: 9500, primary: 3, firstGear: 2.5, finalDrive: 3, drivelineEff: 0.9 },
      { rolling_radius: 228, axle_load_rear: 1406.6, mu_lat_peak: MU, mass_total: MASS, cog_height: NaN, wheelbase: 1550 },
    );
    expect(o.launchAccel).toBeNaN();
    expect(o.gripLimited).toBe('—');
  });
  it('a set mu_long_peak takes over the traction limit (P1.4)', () => {
    const o = tractionCompute(
      { peakTorque: 35.3, peakPower: 32, peakRpm: 9500, primary: 3, firstGear: 2.5, finalDrive: 3, drivelineEff: 0.9 },
      { rolling_radius: 228, axle_load_rear: 1406.62741935484, mu_lat_peak: MU, mu_long_peak: 1.2, mass_total: MASS },
    );
    expect(o.tractionLimit).toBeCloseTo(1.2 * 1406.62741935484, 6);   // not the lateral μ
  });
});

describe('Aerodynamics · downforce/drag (Aero sheet)', () => {
  const out = aeroCompute({ clA: 0.8, cdA: 0.6, rho: 1.18, radius: 9.125 }, { mass_total: MASS });
  it('40 and 120 km/h + L/D', () => {
    expect(out.df_40).toBeCloseTo(58.2716, 3);
    expect(out.drag_40).toBeCloseTo(43.7037, 3);
    expect(out.pct_40).toBeCloseTo(2.2500079, 5);  // percent (workbook fraction ×100)
    expect(out.df_120).toBeCloseTo(524.4444, 3);
    expect(out.ld).toBeCloseTo(1.3333333, 6);
  });
});

describe('Chassis · tube stress & FoS (Chassis sheet)', () => {
  const out = tubeCompute({ memberForce: 1455, tubeOd: 25, tubeWall: 2, yield: 435 });
  it('area/stress/FoS', () => {
    expect(out.sectionArea).toBeCloseTo(144.5132621, 5);
    expect(out.axialStress).toBeCloseTo(10.0682801, 5);
    expect(out.fos).toBeCloseTo(43.2049959, 5);
  });
});

describe('Chassis · component-mass tracker (ComponentMass sheet)', () => {
  // The sheet shipped empty; assert the formula CAD=unit·qty, Δ=meas−CAD, totals.
  const out = massCompute({ unit_frontUpperArm: 0.5, qty_frontUpperArm: 2, meas_frontUpperArm: 1.1 });
  it('cad/delta/totals', () => {
    expect(out.cad_frontUpperArm).toBeCloseTo(1.0, 6);
    expect(out.delta_frontUpperArm).toBeCloseTo(0.1, 6);
    expect(out.totalCad).toBeCloseTo(1.0, 6);
    expect(out.totalMeas).toBeCloseTo(1.1, 6);
    expect(out.totalDelta).toBeCloseTo(0.1, 6);
  });
});

describe('Electronics · power budget (Electronics sheet)', () => {
  const out = powerCompute({ ecuSensors: 3, fuelPump: 5, fan: 8, daqTelemetry: 2, dashLights: 2, ignitionCoils: 6, stator: 22.1, mainFuse: 150, batteryMass: 4 });
  it('total + margin', () => {
    expect(out.total).toBeCloseTo(26, 6);
    expect(out.margin).toBeCloseTo(-3.9, 6);
  });
});

