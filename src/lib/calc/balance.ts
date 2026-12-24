/**
 * Balance (MASTER_BUILD_PLAN §6.7) — where the car pushes or gets loose.
 *
 * Steady-state bicycle model (Milliken RCVD / Gillespie):
 *   Understeer gradient  K = Wf/Cαf − Wr/Cαr        (deg/g)
 *   Static margin        SM = Cαr/(Cαf+Cαr) − a/L   (a/L = 1 − ff)
 *   Characteristic speed (K>0) = √(57.3·L·g / K)    (understeer)
 *   Critical speed       (K<0) = √(−57.3·L·g / K)   (oversteer)
 *   Yaw-rate gain(V)     = (V/L) / (1 + (K/57.3)·V²/(g·L))
 * K>0 understeer · K≈0 neutral · K<0 oversteer.
 *
 * Plus roll-stiffness distribution: front roll-rate fraction (springs + ARBs,
 * with the tyres in series) vs the target TLLTD — the balance knob.
 */
import type { Out } from './engine';
import { inSeries } from './sprung';
const G = 9.81;

export interface BalanceMaster { mass: number; ff: number; wheelbase: number; } // wheelbase mm
export interface BalanceInput { caF: number; caR: number; }                      // axle cornering stiffness, N/deg

export function understeer(inp: BalanceInput, m: BalanceMaster): Out {
  const W = m.mass * G;
  const Wf = W * m.ff, Wr = W * (1 - m.ff);
  const L = m.wheelbase / 1000; // m
  const K = Wf / inp.caF - Wr / inp.caR;                 // deg/g
  const SM = inp.caR / (inp.caF + inp.caR) - (1 - m.ff); // fraction of wheelbase
  // No K (a missing mass, wheelbase or stiffness) is not the same as K ≈ 0.
  const balance = !Number.isFinite(K) ? '—' : K > 0.02 ? 'understeer' : K < -0.02 ? 'oversteer' : 'neutral';
  const charSpeed = K > 0 ? Math.sqrt((57.3 * L * G) / K) * 3.6 : NaN;    // km/h
  const critSpeed = K < 0 ? Math.sqrt((-57.3 * L * G) / K) * 3.6 : NaN;   // km/h
  return { K, SM, balance, charSpeed, critSpeed };
}

/** Steady-state yaw-rate gain (1/s per rad steer) vs speed, for the chart. */
export function yawGainCurve(K: number, wheelbaseMm: number, speedsKmh: number[]) {
  const L = wheelbaseMm / 1000;
  return speedsKmh.map((kmh) => {
    const V = kmh / 3.6;
    const gain = (V / L) / (1 + (K / 57.3) * (V * V) / (G * L));
    return { kmh, gain };
  });
}

export interface RollDist { kTotalFront: number; kTotalRear: number; frontFraction: number; }

/**
 * Whole-axle roll stiffness and its front share. The spring and the bar act side by
 * side at the wheel, and the tyre is in series with the pair (RCVD p.592):
 *   K_axle = (K_spring + K_bar) in series with K_tyre,   K_tyre = ½·kt·t²
 * Spring and bar values are "at the wheel" (½·Kw·t²), before the tyre.
 */
export function rollDistribution(kSpringF: number, kSpringR: number, arbF: number, arbR: number, kTyreF: number, kTyreR: number): RollDist {
  const kTotalFront = inSeries(kSpringF + arbF, kTyreF);
  const kTotalRear = inSeries(kSpringR + arbR, kTyreR);
  const total = kTotalFront + kTotalRear;
  return { kTotalFront, kTotalRear, frontFraction: total > 0 ? kTotalFront / total : NaN };
}

/**
 * Front ARB rate (at the wheel) that gives a target front share of roll stiffness:
 * the axle rate wanted, with the tyre taken back out of the series (RCVD p.592),
 * minus what the springs already give. Negative = the springs alone are too stiff.
 */
export function arbForTarget(targetFrac: number, kSpringF: number, kSpringR: number, arbR: number, kTyreF: number, kTyreR: number): number {
  const rear = inSeries(kSpringR + arbR, kTyreR);
  const wanted = (targetFrac / (1 - targetFrac)) * rear;
  if (!(wanted < kTyreF)) return NaN;      // softer than the tyre alone, or not reachable
  return 1 / (1 / wanted - 1 / kTyreF) - kSpringF;
}
