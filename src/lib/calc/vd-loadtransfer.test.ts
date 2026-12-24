/** Lateral load transfer (handoff P2.5) vs hand-computed values. */
import { it, expect } from 'vitest';
import { loadTransfer } from './vd-loadtransfer';

const M = { mass: 250, ff: 0.5, cogHeight: 300, trackFront: 1200, trackRear: 1200, unsprungCorner: 10 };

it('balanced car → TLLTD ≈ 0.5', () => {
  const r = loadTransfer({ ay: 1.5, rcFront: 40, rcRear: 40, kRollFront: 400, kRollRear: 400, unsprungCog: 228 }, M);
  expect(r.tlltdFront).toBeCloseTo(0.5, 6);
  // sprung 210 kg, its CG at (250·300 − 40·228)/210 = 313.7 mm, lever 273.7 mm:
  // 105·g·1.5·0.04/1.2 + 210·g·1.5·0.2737/2/1.2 + 20·g·1.5·0.228/1.2
  expect(r.sprungCog).toBeCloseTo(313.71, 2);
  expect(r.dWFront).toBeCloseTo(459.82, 1);
});

it('stiffer front roll stiffness raises front TLLTD', () => {
  const r = loadTransfer({ ay: 1.5, rcFront: 40, rcRear: 40, kRollFront: 600, kRollRear: 400, unsprungCog: 228 }, M);
  expect(r.tlltdFront).toBeGreaterThan(0.5);
  expect(r.tlltdFront).toBeCloseTo(0.5766, 3);
});

it('per-corner loads sum to the axle weight', () => {
  const r = loadTransfer({ ay: 1.2, rcFront: 35, rcRear: 45, kRollFront: 450, kRollRear: 350, unsprungCog: 228 }, M);
  const W = 250 * 9.81;
  expect(r.frontOuter + r.frontInner).toBeCloseTo(W * 0.5, 4); // 2·(Wf/2)
  expect(r.rearOuter + r.rearInner).toBeCloseTo(W * 0.5, 4);
});

// Milliken's own worked car, RCVD p.683, fed in with his units: lb as the force unit,
// ft as the length unit, so the answers come out in lb per g like the printed ones.
it("reproduces the book's worked example (RCVD p.683)", () => {
  const g = 9.81;
  const car = { mass: 3500 / g, ff: 4.94 / 9.5, cogHeight: 1500, trackFront: 5000, trackRear: 5000, unsprungCorner: 100 / g, unsprungCornerRear: 150 / g };
  const r = loadTransfer({ ay: 1, rcFront: 250, rcRear: 625, kRollFront: 67600, kRollRear: 36100, unsprungCog: 1000 }, car);
  expect(r.sprungCog / 1000).toBeCloseTo(1.583, 3);       // h_s
  expect(r.rollLever / 1000).toBeCloseTo(1.16, 2);        // h_2
  // The book keeps the extra moment of the body leaning out; put it back to compare.
  const lean = 103700 / (103700 - 3000 * (r.rollLever / 1000));
  expect(r.geoFront + r.elasticFront * lean + r.unsprungFront).toBeCloseTo(590.8, 0);
  expect(r.geoRear + r.elasticRear * lean + r.unsprungRear).toBeCloseTo(483.4, 0);
});

it('without roll stiffness there is no split to report', () => {
  expect(loadTransfer({ ay: 1.5, rcFront: 40, rcRear: 40, kRollFront: NaN, kRollRear: 400, unsprungCog: 228 }, M).tlltdFront).toBeNaN();
});
