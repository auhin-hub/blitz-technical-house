/** Component Readiness logic (Handoff v2 P4). */
import { describe, it, expect } from 'vitest';
import { prereqStatus, componentReadiness, blockingSummary, unfrozenUpstream, boardTeam, type Component, type MasterCell } from './readiness';

const master: Record<string, MasterCell> = {
  rolling_radius: { value: 228, frozen: true },          // green
  cog_height: { value: 300, frozen: false },             // amber (set, unfrozen)
  wheelbase: { value: null, frozen: false },             // grey (unset)
  engine_selected: { value: null, text_value: 'KTM 390', frozen: true }, // green (text, frozen)
};
const outputs = { rc_height_static: { value: 48 }, brake_torque_front: { value: null } };

it('resolves status by freeze mechanic', () => {
  const mk = (source_type: any, source_key: string): any => ({ label: '', bin: 'blocking', source_type, source_key, produced_by_team: 'VD' });
  expect(prereqStatus(mk('master', 'rolling_radius'), master, outputs)).toBe('green');
  expect(prereqStatus(mk('master', 'cog_height'), master, outputs)).toBe('amber');
  expect(prereqStatus(mk('master', 'wheelbase'), master, outputs)).toBe('grey');
  expect(prereqStatus(mk('procurement', 'engine_selected'), master, outputs)).toBe('green');
  expect(prereqStatus(mk('tool_output', 'rc_height_static'), master, outputs)).toBe('green');
  expect(prereqStatus(mk('tool_output', 'brake_torque_front'), master, outputs)).toBe('grey');
});

it('a contributed output on unfrozen upstream is amber, not green (P2.4)', () => {
  const mk = (source_key: string): any => ({ label: '', bin: 'blocking', source_type: 'tool_output', source_key, produced_by_team: 'VD' });
  // brake_torque_front is contributed, but its CoG upstream is set-and-unfrozen.
  const outs = { brake_torque_front: { value: 120 } };
  const up = { brake_torque_front: ['rolling_radius', 'cog_height'] };
  expect(prereqStatus(mk('brake_torque_front'), master, outs, up)).toBe('amber');
  expect(unfrozenUpstream('brake_torque_front', master, up)).toEqual(['cog_height']);
  // An unset upstream key counts as not frozen too.
  expect(unfrozenUpstream('brake_torque_front', master, { brake_torque_front: ['wheelbase'] })).toEqual(['wheelbase']);
  // All upstream frozen ⇒ genuinely green.
  expect(prereqStatus(mk('brake_torque_front'), master, outs, { brake_torque_front: ['rolling_radius'] })).toBe('green');
  // No declared upstream ⇒ unchanged behaviour (green once contributed).
  expect(prereqStatus(mk('brake_torque_front'), master, outs, {})).toBe('green');
  // Still grey when nothing was contributed, whatever the upstream says.
  expect(prereqStatus(mk('rc_migration'), master, outs, { rc_migration: ['rolling_radius'] })).toBe('grey');
});

const comp: Component = {
  name: 'Front Upright', owner_team: 'VD', subassembly: 'Corner',
  prereqs: [
    { label: 'RC frozen', bin: 'blocking', source_type: 'tool_output', source_key: 'rc_height_static', produced_by_team: 'VD' },
    { label: 'Rolling radius', bin: 'blocking', source_type: 'master', source_key: 'rolling_radius', produced_by_team: 'Tyre' },
    { label: 'Brake torque', bin: 'blocking', source_type: 'tool_output', source_key: 'brake_torque_front', produced_by_team: 'Brake' },
    { label: 'CoG (nice to have)', bin: 'soft', source_type: 'master', source_key: 'cog_height', produced_by_team: 'VD' },
  ],
};

it('component is not ready while a blocking item is pending; names the owner', () => {
  const r = componentReadiness(comp, master, outputs);
  expect(r.ready).toBe(false);
  expect(r.blockingTotal).toBe(3);
  expect(r.blockingGreen).toBe(2);
  expect(r.pending).toEqual([{ label: 'Brake torque', team: 'Brake', source_key: 'brake_torque_front', status: 'grey' }]);
});

it('freezing/contributing the last blocking item flips it ready', () => {
  const r = componentReadiness(comp, master, { ...outputs, brake_torque_front: { value: 120 } });
  expect(r.ready).toBe(true);
});

it('blockingSummary ranks the gating key', () => {
  const s = blockingSummary([comp], master, outputs);
  expect(s[0]).toEqual({ source_key: 'brake_torque_front', team: 'Brake', count: 1 });
});

// ---- people / assignment ----------------------------------------------------------
import { assigneeKey, assigneeLabel, matchesAssignee } from './readiness';

it('assignee keys are trimmed, lower-case e-mails; blank means unassigned', () => {
  expect(assigneeKey('  Rafi@Example.COM ')).toBe('rafi@example.com');
  expect(assigneeKey('')).toBeUndefined();
  expect(assigneeKey(null)).toBeUndefined();
});

it('an assignee shows by roster name, else by e-mail local part', () => {
  const people = [{ email: 'Rafi@example.com', full_name: 'Rafi Ahmed' }, { email: 'nadia@example.com', full_name: null }];
  expect(assigneeLabel('rafi@example.com', people)).toBe('Rafi Ahmed');
  expect(assigneeLabel('nadia@example.com', people)).toBe('nadia');
  expect(assigneeLabel('gone@example.com', people)).toBe('gone');   // left the roster: still readable
  expect(assigneeLabel(undefined, people)).toBe('Unassigned');
});

it('assignee filter: everyone / me / unassigned / one person', () => {
  const a: Component = { name: 'Upright', owner_team: 'VD', subassembly: '', prereqs: [], assignee: 'rafi@example.com' };
  const b: Component = { name: 'Seat', owner_team: 'Ergonomics', subassembly: '', prereqs: [] };
  expect([a, b].filter((c) => matchesAssignee(c, '', 'rafi@example.com'))).toHaveLength(2);
  expect([a, b].filter((c) => matchesAssignee(c, '__me', 'rafi@example.com'))).toEqual([a]);
  expect([a, b].filter((c) => matchesAssignee(c, '__me', undefined))).toEqual([]);   // signed-out / unknown: nothing is "mine"
  expect([a, b].filter((c) => matchesAssignee(c, '__none', 'rafi@example.com'))).toEqual([b]);
  expect([a, b].filter((c) => matchesAssignee(c, 'rafi@example.com', undefined))).toEqual([a]);
});

it('a component with no blocking prerequisites listed is not "ready"', () => {
  const r = componentReadiness({ ...comp, prereqs: comp.prereqs.filter((p) => p.bin !== 'blocking') }, master, outputs);
  expect(r).toMatchObject({ ready: false, blockingTotal: 0 });
});

describe('out-of-date results', () => {
  it('turns a green result amber: its frozen inputs were changed after it was contributed', () => {
    const p = { label: 'Spring rate', bin: 'blocking' as const, source_type: 'tool_output' as const, source_key: 'spring_rate_front', produced_by_team: 'VD' };
    const master = { mass_total: { value: 280, frozen: true } }, up = { spring_rate_front: ['mass_total'] };
    expect(prereqStatus(p, master, { spring_rate_front: { value: 35 } }, up)).toBe('green');
    expect(prereqStatus(p, master, { spring_rate_front: { value: 35, outOfDate: true } }, up)).toBe('amber');
  });
});

it('opens the board on my own team: the roster team is free text', () => {
  const teams = ['VD', 'Chassis', 'Aero', 'Ergonomics', 'Powertrain', 'ECS', 'Brake'];
  expect(boardTeam('Vehicle Dynamics', teams)).toBe('VD');
  expect(boardTeam(' aero ', teams)).toBe('Aero');
  expect(boardTeam('Brakes', teams)).toBe('Brake');
  expect(boardTeam('Business', teams)).toBeUndefined();
  expect(boardTeam('', teams)).toBeUndefined();
  expect(boardTeam(null, teams)).toBeUndefined();
});
