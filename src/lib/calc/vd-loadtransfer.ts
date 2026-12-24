/**
 * Lateral load-transfer calculator (handoff P2.5). Steady-state, per axle, the
 * standard geometric + elastic + unsprung decomposition (RCVD Fig 18.9, p.681–683):
 *   geometric : ΔW_geo  = W_sprung,axle · ay · z_RC / t
 *   elastic   : M_roll  = W_sprung · ay · (h_sprung − h_rollaxis);
 *               ΔW_el   = M_roll · (K_axle/ΣK) / t
 *   unsprung  : ΔW_u    = W_unsprung,axle · ay · h_unsprung / t
 *   ΔW_axle   = geo + elastic + unsprung;  per-corner = static ± ΔW_axle
 * Achieved TLLTD_front = ΔW_front / (ΔW_front + ΔW_rear). ay in g; lengths mm→m.
 * K_axle is the whole axle: springs + anti-roll bar, with the tyres in series.
 *
 * h_sprung is the height of the sprung mass alone (sprung.ts), not of the whole
 * car. The small extra moment from the body leaning outwards is left out, as RCVD
 * allows: on a stiff FS car it is 1–2 % of the elastic part.
 */
import { sprungBody } from './sprung';
const G = 9.81;

export interface LtMaster {
  mass: number; ff: number; cogHeight: number; trackFront: number; trackRear: number;
  unsprungCorner: number;
  /** Rear corner, when it differs from the front. */
  unsprungCornerRear?: number;
}
export interface LtInput { ay: number; rcFront: number; rcRear: number; kRollFront: number; kRollRear: number; unsprungCog: number; }

export function loadTransfer(i: LtInput, m: LtMaster) {
  const W = m.mass * G;
  const tf = m.trackFront / 1000, tr = m.trackRear / 1000;
  const rcF = i.rcFront / 1000, rcR = i.rcRear / 1000, hU = i.unsprungCog / 1000;
  const uF = m.unsprungCorner, uR = m.unsprungCornerRear ?? m.unsprungCorner;

  const body = sprungBody({ mass: m.mass, ff: m.ff, cogHeight: m.cogHeight, unsprungF: uF, unsprungR: uR,
    unsprungCog: i.unsprungCog, rcFront: i.rcFront, rcRear: i.rcRear });
  const Ws = body.mass * G;                          // sprung weight
  const Ktot = i.kRollFront + i.kRollRear;

  const geoF = (Ws * body.frontShare * i.ay * rcF) / tf;
  const geoR = (Ws * (1 - body.frontShare) * i.ay * rcR) / tr;
  const momentPerG = Ws * (body.lever / 1000);       // N·m at 1 g
  const elF = Ktot > 0 ? (momentPerG * i.ay * (i.kRollFront / Ktot)) / tf : NaN;
  const elR = Ktot > 0 ? (momentPerG * i.ay * (i.kRollRear / Ktot)) / tr : NaN;
  const unF = (2 * uF * G * i.ay * hU) / tf, unR = (2 * uR * G * i.ay * hU) / tr;

  const dWFront = geoF + elF + unF, dWRear = geoR + elR + unR;
  const tlltdFront = dWFront + dWRear > 0 ? dWFront / (dWFront + dWRear) : NaN;
  const Wf = W * m.ff, Wr = W * (1 - m.ff);
  return {
    dWFront, dWRear, tlltdFront,
    frontOuter: Wf / 2 + dWFront, frontInner: Wf / 2 - dWFront,
    rearOuter: Wr / 2 + dWRear, rearInner: Wr / 2 - dWRear,
    geoFront: geoF, elasticFront: elF, unsprungFront: unF,
    geoRear: geoR, elasticRear: elR, unsprungRear: unR,
    sprungCog: body.cogHeight, rollLever: body.lever,
    /** Body roll per g with everything in it: springs, bars and tyres. */
    rollGradient: Ktot > 0 ? momentPerG / Ktot : NaN,
  };
}
