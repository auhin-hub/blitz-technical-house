/** Springs & dampers (MASTER_BUILD_PLAN §6.5) — tyre-in-series, MR, roll. */
import { describe, it, expect } from 'vitest';
import { springsCompute, mrFromGeometry, type SpringSide, type SpringsMaster } from './springs';
import { rollStiffness } from './sprung';
import { loadTransfer } from './vd-loadtransfer';

// mass 264, ff 0.5, unsprung 16 → sprung corner = 264·0.5/2 − 16 = 50 kg (F=R here).
const s: SpringSide = { targetFreq: 2.5, unsprung: 16, motionRatio: 0.7, chosenSpringRate: 28.72035, bump: 30, droop: 25, dampingRatio: 0.65 };
const m: SpringsMaster = { mass: 264, ff: 0.5, kt: 100, cogHeight: 300, trackFront: 1200, trackRear: 1200, rcFront: 0, rcRear: 0, unsprungCog: 228 };
const out = springsCompute(s, { ...s }, m);

describe('Springs · rates with tyre in series', () => {
  it('ride rate, wheel rate (tyre in series), spring rate', () => {
    expect(out.f_sprungCorner as number).toBeCloseTo(50, 6);
    expect(out.f_rideRate as number).toBeCloseTo(12.337, 2);   // (2πf)²·m → N/mm
    expect(out.f_wheelRate as number).toBeCloseTo(14.073, 2);  // Kr·Kt/(Kt−Kr), stiffer than Kr
    expect(out.f_springRate as number).toBeCloseTo(28.720, 2);  // Kw/MR²
    expect(out.f_springTravel as number).toBeCloseTo(38.5, 3);
  });
  it('wheel rate exceeds ride rate (the tyre-in-series fix)', () => {
    expect(out.f_wheelRate as number).toBeGreaterThan(out.f_rideRate as number);
  });
  it('damping from the wheel rate', () => {
    expect(out.f_critDamping as number).toBeCloseTo(1677.67, 1); // 2√(Kw·m)
    expect(out.f_damperRate as number).toBeCloseTo(1090.49, 1);  // ζ·Cc
  });
  it('re-check frequency round-trips to the target', () => {
    expect(out.f_recheckFreq as number).toBeCloseTo(2.5, 3);
  });
});

describe('Springs · roll', () => {
  it("roll stiffness from the ride rate: the book's worked car (RCVD p.589)", () => {
    // 384.4 lb/in and a 5 ft track give 57,660 lb·ft/rad.
    const lbPerIn = 175.1268, lbFt = 1.3558179;
    expect((rollStiffness(384.4 * lbPerIn, 5 * 304.8) * 180) / Math.PI / lbFt).toBeCloseTo(57660, -1);
  });
  it('roll stiffness with the tyre, and the roll gradient it gives', () => {
    expect(out.rollStiffFront as number).toBeCloseTo(155.04, 1);  // ½·12,337·1.44 → N·m/deg
    expect(out.f_rollSprings as number).toBeCloseTo(176.83, 1);   // ½·14,073·1.44, before the tyre
    // sprung = 264 − 4·16 = 200 kg; its CG (264·300 − 64·228)/200 = 323.04 mm
    expect(out.sprungMass as number).toBeCloseTo(200, 6);
    expect(out.rollLever as number).toBeCloseTo(323.04, 2);
    expect(out.rollGradient as number).toBeCloseTo(2.044, 2);     // 200·9.81·0.323/310.1
    // The dampers see everything except the tyres' share.
    expect(out.rollGradientDampers as number).toBeCloseTo((out.rollGradient as number) * 12.337 / 14.073, 3);
  });
  it('agrees with the load-transfer tool on the same car', () => {
    const lt = loadTransfer(
      { ay: 1, rcFront: 0, rcRear: 0, kRollFront: out.rollStiffFront as number, kRollRear: out.rollStiffRear as number, unsprungCog: 228 },
      { mass: 264, ff: 0.5, cogHeight: 300, trackFront: 1200, trackRear: 1200, unsprungCorner: 16 });
    expect(lt.rollGradient).toBeCloseTo(out.rollGradient as number, 6);
  });
  it('raising the roll centres shortens the lever and stiffens the gradient', () => {
    const withRc = springsCompute(s, { ...s }, { ...m, rcFront: 30, rcRear: 45 });
    expect(withRc.rollLever as number).toBeCloseTo(285.54, 2);   // 323.04 − (30+15·0.5)
    expect(withRc.rollGradient as number).toBeCloseTo(1.807, 2);
    expect(withRc.rollGradient as number).toBeLessThan(out.rollGradient as number);
  });
});

describe('Springs · rocker ratio', () => {
  it('ratio = L_d·cosθ_d / (L_p·cosθ_p)', () => {
    expect(mrFromGeometry(50, 10, 60, 20)).toBeCloseTo(0.87334, 4);
  });
});
