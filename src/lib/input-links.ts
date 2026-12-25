/**
 * Inputs that are really somebody else's number (the golden rule: no private
 * copies of a shared number). One list, used by every page and by Sensitivity, so
 * a tool and the "what if" about that tool can't read different values.
 *
 * `linked`: while the shared value exists the box mirrors it, read-only, and is not
 *   saved with the tool. With nothing shared yet the box is a normal local input.
 * `follow`: the shared value is a single number but front and rear may differ
 *   (Vehicle Spec has one unsprung mass, the car has four). The box follows it until
 *   somebody types their own, and then says so.
 */
export interface InputLink {
  key: string;                       // Vehicle Spec key, or a contributed result's key
  from: 'spec' | 'result';
  /** Shown as "Linked from …". */
  where: string;
  mode?: 'follow';
}
type Links = Record<string, InputLink>;

const spec = (key: string, mode?: 'follow'): InputLink => ({ key, from: 'spec', where: `Vehicle Spec · ${key}`, mode });
const result = (key: string, where: string, mode?: 'follow'): InputLink => ({ key, from: 'result', where, mode });

export const INPUT_LINKS: Record<string, Links> = {
  springs: {
    f_targetFreq: spec('ride_freq_front'), r_targetFreq: spec('ride_freq_rear'),
    f_unsprung: spec('unsprung_corner', 'follow'), r_unsprung: spec('unsprung_corner', 'follow'),
    f_motionRatio: spec('motion_ratio', 'follow'), r_motionRatio: spec('motion_ratio', 'follow'),
    f_rcHeight: result('rc_height_static', 'Suspension geometry · static roll centre'), r_rcHeight: spec('rear_rc_height'),
  },
  balance: {
    ksF: result('roll_stiff_springs_front', 'Springs · roll stiffness at the wheels'),
    ksR: result('roll_stiff_springs_rear', 'Springs · roll stiffness at the wheels'),
    targetFrac: spec('tlltd_front'),
  },
  vd_loadtransfer: {
    rcFront: result('rc_height_static', 'Suspension geometry · static roll centre'), rcRear: spec('rear_rc_height'),
    kRollFront: result('roll_stiff_front', 'Balance · axle roll stiffness'), kRollRear: result('roll_stiff_rear', 'Balance · axle roll stiffness'),
    unsprungCog: spec('rolling_radius', 'follow'),
  },
  vd_steering: { kingpinDist: result('kingpin_distance', 'Suspension geometry · steering axes at the ground') },
  vd_steereffort: { scrubRadius: result('scrub_radius', 'Suspension geometry · scrub radius') },
  gg: {
    muY: spec('mu_lat_peak'), muX: spec('mu_long_peak'), clA: result('cl_a', 'Aerodynamics · Cl·A'),
  },
  ev_grip: { mu: spec('mu_lat_peak') },
  lapsim: {
    muLat: spec('mu_lat_peak'), muLong: spec('mu_long_peak'),
    clA: result('cl_a', 'Aerodynamics · Cl·A'), cdA: result('cd_a', 'Aerodynamics · Cd·A'),
    power: result('engine_peak_power', 'Powertrain · engine peak power'),
  },
  pt_cooling: {
    endShare: result('lap_power_share', 'Lap sim · average engine power'), endSpeed: result('lap_avg_speed', 'Lap sim · average speed'),
  },
  pt_gearspeed: { final: result('final_drive', 'Drivetrain & traction · final drive') },
  pt_restrictor: { dia: spec('restrictor_dia') },
  ms_cog: { wheelbase: spec('wheelbase'), wheelRadius: spec('rolling_radius', 'follow') },
  ms_quarter: { tyreRate: spec('tyre_vert_stiffness'), mUnsprung: spec('unsprung_corner', 'follow') },
};

export const linksOf = (tool: string): Links => INPUT_LINKS[tool] ?? {};
export const hasResultLinks = (tool: string): boolean => Object.values(linksOf(tool)).some((l) => l.from === 'result');

/**
 * A tool's inputs with every shared value in place, the way its page computes them.
 * `shared` holds Vehicle Spec values and contributed results by key (NaN = not set).
 */
export function withLinks(tool: string, inputs: Record<string, number>, shared: Record<string, number>): Record<string, number> {
  const out = { ...inputs };
  for (const [input, l] of Object.entries(linksOf(tool))) {
    const v = shared[l.key];
    if (!Number.isFinite(v)) continue;
    if (l.mode === 'follow' && inputs[input] !== undefined) continue;     // the team typed its own
    out[input] = v;
  }
  return out;
}
