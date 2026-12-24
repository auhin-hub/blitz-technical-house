/**
 * The sprung mass as the roll calculations need it (RCVD Fig 18.9, p.681–683).
 *
 * The wheels, uprights and brakes sit lower than the body, so the sprung mass on
 * its own has a HIGHER centre of gravity than the whole car. Rolling it about the
 * roll axis with the whole-car height reads the load transfer and the roll angle
 * a few percent low, which both Load transfer and Springs used to do.
 *
 *   m_s   = m − Σ unsprung
 *   split = (m·ff − unsprung,front) / m_s
 *   h_s   = (m·h − Σ unsprung·h_u) / m_s
 *   h_RA  = z_RCf + (z_RCr − z_RCf)·(1 − split)      roll-axis height under that CG
 *   lever = h_s − h_RA
 *
 * Masses in kg, unsprung per corner, heights in mm.
 */
export interface SprungInput {
  mass: number; ff: number; cogHeight: number;
  unsprungF: number; unsprungR: number;
  /** CG height of the unsprung mass; the wheel centre, so the loaded radius. */
  unsprungCog: number;
  rcFront: number; rcRear: number;
}
export interface SprungBody { mass: number; frontShare: number; cogHeight: number; rollAxis: number; lever: number; }

export function sprungBody(i: SprungInput): SprungBody {
  const unsprung = 2 * (i.unsprungF + i.unsprungR);
  const mass = i.mass - unsprung;
  const frontShare = (i.mass * i.ff - 2 * i.unsprungF) / mass;
  const cogHeight = (i.mass * i.cogHeight - unsprung * i.unsprungCog) / mass;
  const rollAxis = i.rcFront + (i.rcRear - i.rcFront) * (1 - frontShare);
  return { mass, frontShare, cogHeight, rollAxis, lever: cogHeight - rollAxis };
}

/** Roll stiffness of one axle from a vertical rate per wheel: K = ½·k·t² (RCVD p.589). k in N/m, t in mm → N·m/deg. */
export const rollStiffness = (k: number, trackMm: number): number =>
  (0.5 * k * (trackMm / 1000) ** 2 * Math.PI) / 180;

/** Two springs in series; `Infinity` is a rigid one. */
export const inSeries = (a: number, b: number): number => 1 / (1 / a + 1 / b);
