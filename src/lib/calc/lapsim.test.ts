/** Quasi-steady lap sim (handoff P2.6) — behavioural checks. */
import { it, expect } from 'vitest';
import { simulateLap, cornerSpeed, SEED_TRACK, type LapParams } from './lapsim';

const base: LapParams = { mass: 250, muLat: 1.5, muLong: 1.4, launchG: 0.8, brakeG: 1.4, clA: 0, cdA: 0.9, rho: 1.18, power: 32000 };

it('returns a plausible lap time on the seed track', () => {
  const r = simulateLap(base, SEED_TRACK);
  expect(r.lapTime).toBeGreaterThan(5);
  expect(r.lapTime).toBeLessThan(60);
  expect(r.topSpeed).toBeGreaterThan(r.minSpeed);
});

it('more lateral grip → faster lap', () => {
  const slow = simulateLap({ ...base, muLat: 1.2 }, SEED_TRACK).lapTime;
  const fast = simulateLap({ ...base, muLat: 1.8 }, SEED_TRACK).lapTime;
  expect(fast).toBeLessThan(slow);
});

it('downforce raises corner speed', () => {
  expect(cornerSpeed({ ...base, clA: 3 }, 20)).toBeGreaterThan(cornerSpeed({ ...base, clA: 0 }, 20));
});

it('corner speed with no aero = sqrt(mu*g*R)', () => {
  expect(cornerSpeed({ ...base, clA: 0 }, 20)).toBeCloseTo(Math.sqrt(1.5 * 9.81 * 20), 3);
});

it('average engine power on a steady circle is drag × speed', () => {
  const v = cornerSpeed(base, 15), r = simulateLap(base, [{ kind: 'corner', length: 94, radius: 15 }]);
  expect(r.avgPower).toBeCloseTo(0.5 * base.rho * v ** 3 * base.cdA, 3);
});

it('over a lap the engine delivers what drag and braking take out', () => {
  // Energy check on the real profile: work done = drag loss + kinetic energy thrown away under braking.
  const r = simulateLap(base, SEED_TRACK), ds = 2;
  let drag = 0, braked = 0;
  r.v.forEach((v, i) => {
    const n = r.v[(i + 1) % r.v.length], d = 0.5 * base.rho * ((v + n) / 2) ** 2 * base.cdA * ds, dE = base.mass * (n * n - v * v) / 2;
    drag += d; if (dE + d < 0) braked -= dE + d;
  });
  expect(r.avgPower * r.lapTime / (drag + braked)).toBeCloseTo(1, 1);
  expect(r.avgPower).toBeGreaterThan(0.1 * base.power); expect(r.avgPower).toBeLessThan(base.power);
});
