/**
 * Springs & dampers (MASTER_BUILD_PLAN §6.5). The important correction vs the
 * old tool: the wheel rate is the ride rate with the TYRE IN SERIES —
 *   Kr = (2πf)²·m_sprung        (ride-rate target, N/m)
 *   Kw = Kr·Kt / (Kt − Kr)      (wheel rate, with the tyre spring in series)
 *   Ks = Kw / MR²               (spring rate)
 * Omitting the tyre (the old bug) overstates softness. All rates are kept in SI
 * (N/m) internally and converted to N/mm for display.
 *
 * Sources: §6.5 + the VD SpringsDampers sheet (verified), with the tyre-in-series
 * fix and MR-from-rocker-geometry from the FRS 2.0 method.
 */
import type { Out } from './engine';
import { sprungBody, rollStiffness } from './sprung';
const TWO_PI = 2 * Math.PI;

export interface SpringsMaster {
  mass: number; ff: number; kt: number; cogHeight: number; trackFront: number; trackRear: number;
  /** Roll-centre heights (mm) — the roll moment acts on the lever above the roll
   *  axis, not the full CoG height. */
  rcFront: number; rcRear: number;
  /** CG height of the unsprung mass (mm): the wheel centre, i.e. the loaded radius. */
  unsprungCog: number;
}
export interface SpringSide {
  targetFreq: number; unsprung: number; motionRatio: number;
  chosenSpringRate: number; bump: number; droop: number; dampingRatio: number;
}

/**
 * Rocker ratio from 3D rocker geometry (FRS 2.0): L_d·cosθ_d / (L_p·cosθ_p).
 * That is damper travel per PUSHROD travel. The pushrod itself moves less than the
 * wheel (a share of about 0.6–0.8), so MR = rocker ratio × pushrod share.
 */
export function mrFromGeometry(Ldamper: number, thDamper: number, Lpushrod: number, thPushrod: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  return (Ldamper * Math.cos(rad(thDamper))) / (Lpushrod * Math.cos(rad(thPushrod)));
}

function side(s: SpringSide, sprungCorner: number, ktNmm: number) {
  const Kt = ktNmm * 1000;                                  // N/mm → N/m
  const Kr = (TWO_PI * s.targetFreq) ** 2 * sprungCorner;   // ride rate (N/m)
  const Kw = Kt > Kr ? (Kr * Kt) / (Kt - Kr) : NaN;         // wheel rate w/ tyre in series
  const Ks = Kw / s.motionRatio ** 2;                        // spring rate (N/m)
  // Re-check ride frequency with the chosen spring (spring via MR, in series with tyre).
  let recheckFreq = NaN;
  if (s.chosenSpringRate > 0 && sprungCorner > 0) {
    const KwChosen = s.chosenSpringRate * 1000 * s.motionRatio ** 2;  // N/m at the wheel
    const KrChosen = (KwChosen * Kt) / (KwChosen + Kt);               // in series with tyre
    recheckFreq = Math.sqrt(KrChosen / sprungCorner) / TWO_PI;
  }
  const springTravel = (s.bump + s.droop) * s.motionRatio;
  const critDamping = 2 * Math.sqrt(Kw * sprungCorner);     // N·s/m at the wheel
  const damperRate = s.dampingRatio * critDamping;
  return {
    sprungCorner, rideRate: Kr / 1000, wheelRate: Kw / 1000, springRate: Ks / 1000,
    recheckFreq, springTravel, critDamping, damperRate, _Kw: Kw, _Kr: Kr,
  };
}

export function springsCompute(front: SpringSide, rear: SpringSide, m: SpringsMaster): Out {
  const frontSprung = (m.mass * m.ff) / 2 - front.unsprung;
  const rearSprung = (m.mass * (1 - m.ff)) / 2 - rear.unsprung;
  const f = side(front, frontSprung, m.kt);
  const r = side(rear, rearSprung, m.kt);

  const out: Out = {};
  for (const [p, o] of [['f', f], ['r', r]] as const) {
    out[`${p}_sprungCorner`] = o.sprungCorner;
    out[`${p}_rideRate`] = o.rideRate;
    out[`${p}_wheelRate`] = o.wheelRate;
    out[`${p}_springRate`] = o.springRate;
    out[`${p}_recheckFreq`] = o.recheckFreq;
    out[`${p}_springTravel`] = o.springTravel;
    out[`${p}_critDamping`] = o.critDamping;
    out[`${p}_damperRate`] = o.damperRate;
  }

  // Roll stiffness and roll gradient (springs only; ARBs come in §6.7).
  //
  // In roll the tyres squash too, so the car rolls on its RIDE rate, spring and
  // tyre in series: Kφ = ½·Kr·t² (RCVD p.589, worked example 57,660 lb·ft/rad).
  // Using the wheel rate left the tyre out and read the roll gradient about a
  // fifth too low. The wheel-rate value is still what an anti-roll bar adds to,
  // before the tyre comes in series (RCVD p.592), so Balance gets that one.
  const kF = rollStiffness(f._Kr, m.trackFront), kR = rollStiffness(r._Kr, m.trackRear);     // N·m/deg
  const kSpringF = rollStiffness(f._Kw, m.trackFront), kSpringR = rollStiffness(r._Kw, m.trackRear);
  out.rollStiffFront = kF;
  out.rollStiffRear = kR;
  out.f_rollSprings = kSpringF;
  out.r_rollSprings = kSpringR;
  // Roll moment = SPRUNG weight × its own lever above the roll axis (sprung.ts).
  const body = sprungBody({ mass: m.mass, ff: m.ff, cogHeight: m.cogHeight, unsprungF: front.unsprung, unsprungR: rear.unsprung,
    unsprungCog: m.unsprungCog, rcFront: m.rcFront, rcRear: m.rcRear });
  out.sprungMass = body.mass;
  out.rollLever = body.lever;                                 // mm
  out.rollGradient = kF + kR > 0 ? (body.mass * 9.81 * (body.lever / 1000)) / (kF + kR) : NaN;  // deg/g
  // The dampers don't see the tyre squash. This is the part a log can check: the
  // front axle's roll between body and wheels (series springs share one moment).
  out.rollGradientDampers = (out.rollGradient as number) * (kF / kSpringF);
  return out;
}

/** Damper catalog (representative lengths/travel, mm) — verify against datasheets. */
export const DAMPER_PRESETS: Record<string, { eye: number; travel: number }> = {
  'FOX DHX2 (eye 190 / travel 50)': { eye: 190, travel: 50 },
  'Öhlins TTX25 (eye 200 / travel 57)': { eye: 200, travel: 57 },
};
