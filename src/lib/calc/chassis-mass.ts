/**
 * Chassis — component-mass tracker (CAD vs measured). Ported from the
 * ComponentMass sheet (TOOL_SPECS §2b):
 *   CAD total D = unit · qty
 *   Δ        F = measured − CAD total
 *   TOTAL row = sums. Feeds the MassBudget (chassis mass as built).
 * No part weighs nothing, so a blank or 0 means "not filled in yet": the row shows
 * "—" and stays out of the totals. (It used to count as a real 0 kg, so weighing
 * the first part showed every other part as missing its full CAD mass.) The total
 * Δ covers the parts that have both numbers.
 */
import type { Out } from './engine';
type Flat = Record<string, number>;

export const MASS_COMPONENTS = [
  { key: 'frontUpperArm', label: 'Front upper arm' },
  { key: 'frontLowerArm', label: 'Front lower arm' },
  { key: 'rearUpperArm', label: 'Rear upper arm' },
  { key: 'rearLowerArm', label: 'Rear lower arm' },
  { key: 'pushrod', label: 'Pushrod ×corner' },
  { key: 'bellCrank', label: 'Bell crank' },
  { key: 'damper', label: 'Damper' },
  { key: 'upright', label: 'Upright / knuckle' },
  { key: 'wheelHub', label: 'Wheel hub' },
  { key: 'wheel', label: 'Wheel' },
  { key: 'tyre', label: 'Tyre' },
  { key: 'brakeRotor', label: 'Brake rotor' },
  { key: 'brakeCaliper', label: 'Brake caliper' },
  { key: 'fasteners', label: 'Fasteners / misc' },
];

const filled = (v: number): number => (v > 0 ? v : NaN);
const sum = (xs: number[]): number => {
  const known = xs.filter(Number.isFinite);
  return known.length ? known.reduce((a, b) => a + b, 0) : NaN;
};

export function massCompute(inp: Flat): Out {
  const out: Out = {};
  const cads: number[] = [], weighed: number[] = [], deltas: number[] = [];
  for (const c of MASS_COMPONENTS) {
    const cad = filled(inp[`unit_${c.key}`]) * filled(inp[`qty_${c.key}`]);
    const meas = filled(inp[`meas_${c.key}`]);
    const delta = meas - cad;
    out[`cad_${c.key}`] = cad;
    out[`delta_${c.key}`] = delta;
    cads.push(cad); weighed.push(meas); deltas.push(delta);
  }
  out.totalCad = sum(cads);
  out.totalMeas = sum(weighed);
  out.totalDelta = sum(deltas);
  out.weighed = `${weighed.filter(Number.isFinite).length} of ${MASS_COMPONENTS.length} weighed`;
  return out;
}
