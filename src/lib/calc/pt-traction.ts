/**
 * Powertrain — Drivetrain & traction. Ported from the Powertrain Calculations
 * sheet (TOOL_SPECS §6):
 *   wheel torque (1st) B15 = τ·primary·1st·final·η
 *   tractive force     B16 = wheelTorque / (rollingRadius/1000)
 *   traction limit     B17 = μ · rearAxleLoad       (car standing still)
 * The workbook's single μ is read as the LONGITUDINAL peak (mu_long_peak): this
 * is a drive-force limit, not a cornering one (audit P1.4). While that key is
 * unset it falls back to mu_lat_peak — the isotropic friction-circle assumption,
 * which is what the workbook did implicitly.
 *   grip-limited?      B18 = IF(tractive>limit, "traction limited", "power limited")
 *   launch accel       B19 = MIN(tractive, limit) / (mass·9.81)
 *
 * One correction to the workbook: B18 and B19 used the standing-still limit, but
 * accelerating moves weight onto the driven rear wheels. The limit while
 * launching (Gillespie, Fundamentals of Vehicle Dynamics, ch. 2, rear drive) is
 *   μ · rearAxleLoad / (1 − μ·h/L)
 * and never more than what lifts the front wheels, frontAxleLoad · L/h.
 * Without a CoG height or wheelbase there is no launch figure to give.
 */
import type { Out } from './engine';
type Flat = Record<string, number>;

export function tractionCompute(inp: Flat, m: Flat): Out {
  const wheelTorque = inp.peakTorque * inp.primary * inp.firstGear * inp.finalDrive * inp.drivelineEff;
  const tractiveForce = wheelTorque / (m.rolling_radius / 1000);
  const muLong = Number.isFinite(m.mu_long_peak) ? m.mu_long_peak : m.mu_lat_peak;
  const tractionLimit = muLong * m.axle_load_rear;
  const W = m.mass_total * 9.81;
  const hL = m.cog_height / m.wheelbase;
  const wheelie = (W - m.axle_load_rear) / hL;
  const launchLimit = muLong * hL < 1 ? Math.min(tractionLimit / (1 - muLong * hL), wheelie) : wheelie;
  const launchAccel = Math.min(tractiveForce, launchLimit) / W;
  // Either side missing means there is no verdict to give.
  const gripLimited = !Number.isFinite(tractiveForce - launchLimit) ? '—'
    : tractiveForce > launchLimit ? 'Yes — traction limited' : 'No — power limited';
  return {
    wheelTorque, tractiveForce, tractionLimit, launchLimit, launchAccel, gripLimited,
    enginePeakPower: inp.peakPower, finalDrive: inp.finalDrive,
  };
}
