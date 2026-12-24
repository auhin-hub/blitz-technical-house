/** What each `tool_state` row is, in words (Snapshots lists them by name). */
const NAMES: Record<string, string> = {
  aero: 'Aerodynamics: downforce & drag', aero_balance_elements: 'Aerodynamics: balance', aero_mesh: 'Aerodynamics: CFD mesh',
  balance: 'Balance', brakes: 'Brakes', budget: 'Budget', cost: 'Cost report',
  chassis_impact: 'Chassis: impact forces', chassis_stiffness: 'Chassis: torsional stiffness', chassis_tube: 'Chassis: tube stress',
  chassis_mass: 'Chassis: mass tracker', chassis_buckling: 'Chassis: tube buckling', chassis_bolt: 'Chassis: bolted joint',
  cool_data: 'Cooling: dyno & pump data', pt_cooling: 'Cooling: radiator analysis',
  daq: 'DAQ channel plan', elec_power: 'Electronics: power budget', elec_wiring: 'Electronics: wiring list',
  elec_battery: 'Electronics: battery sizing', elec_wiredrop: 'Electronics: wire voltage drop',
  erg_studio: 'Ergonomics: cockpit studio', erg_drivers: 'Ergonomics: driver roster', erg_checklist: 'Ergonomics: fit checklist',
  ev_accel: 'Acceleration (75 m)', ev_grip: 'Grip budget', ev_skidpad: 'Skidpad (tool removed)',
  geometry: 'Suspension geometry', vd_setup: 'Suspension geometry: targets', gg: 'g–g diagram', lapsim: 'Lap-time simulator', massbudget: 'Mass budget',
  ms_cog: 'Measurement: CoG tilt test', ms_corner: 'Measurement: corner weights', ms_quarter: 'Measurement: quarter car', ms_trifilar: 'Measurement: trifilar',
  pt_traction: 'Powertrain: drivetrain & traction', pt_gearspeed: 'Powertrain: gear speed', pt_restrictor: 'Powertrain: restrictor',
  readiness: 'Design Readiness', setup_sheet: 'Setup sheet', springs: 'Springs & dampers',
  vd_loads: 'Suspension loads', vd_loadtransfer: 'Load transfer', vd_steering: 'Steering', vd_steereffort: 'Steering effort',
  vehicle_spec_master: 'Vehicle Spec',
};

export function toolName(tool: string): string {
  const [base, extra] = tool.split('__');
  const name = NAMES[base] ?? base;
  return extra === 'presets' ? `${name} (saved presets)` : extra === 'iters' ? `${name} (saved iterations)` : name;
}
