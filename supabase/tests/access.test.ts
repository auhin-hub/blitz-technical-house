/**
 * The access rules, checked in a real Postgres (PGlite, in memory): every migration
 * is run in order, then the rules are tried as a visitor, a viewer, a member and a lead.
 * Row-level security is the only thing protecting the team's data, and a policy
 * that is wrong looks exactly like one that is right (that is how gate sign-off
 * stayed open to everybody).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';

const FILES = import.meta.glob('../migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const names = Object.keys(FILES).sort();
const sqlOf = (n: string) => FILES[names.find((x) => x.includes(`/${n}_`))!];

const LEAD = '11111111-1111-1111-1111-111111111111';
const ANA = '22222222-2222-2222-2222-222222222222';
const BEN = '33333333-3333-3333-3333-333333333333';
const VIC = '55555555-5555-5555-5555-555555555555';   // the viewer

/** The parts of Supabase the migrations lean on. */
const SUPABASE = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text);
  alter table storage.objects enable row level security;
  create publication supabase_realtime;
  grant usage on schema public, auth, storage to anon, authenticated, service_role;
  grant all on storage.objects to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`;

let db: PGlite;

/** Run SQL as somebody signed in to the site (null = a visitor with the public key). */
async function as<T = Record<string, any>>(who: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    const claims = who ? JSON.stringify({ sub: who, email: `${who.slice(0, 4)}@team.test`, role: 'authenticated' }) : '';
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
    await tx.exec(`set local role ${who ? 'authenticated' : 'anon'}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
const admin = async <T = Record<string, any>>(sql: string) => (await db.query<T>(sql)).rows;
const spec = async (key: string) => (await admin(`select * from vehicle_spec where key = '${key}'`))[0];
const log = (key: string) => admin(`select field, old_value, new_value, reason, actor_email from change_log where param_key = '${key}' order by id`);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE);
  for (const n of names) await db.exec(FILES[n]);
  await db.exec(`insert into auth.users (id, email) values ('${LEAD}', 'lead@team.test'), ('${ANA}', 'ana@team.test'), ('${BEN}', 'ben@team.test'), ('${VIC}', 'vic@team.test')`);
  for (const [id, role] of [[LEAD, 'lead'], [ANA, 'member'], [BEN, 'member'], [VIC, 'viewer']]) await db.exec(`insert into members (user_id, role) values ('${id}', '${role}')`);
}, 60_000);

describe('visitors (the public key alone)', () => {
  it('see nothing and change nothing', async () => {
    for (const t of ['vehicle_spec', 'tool_state', 'tool_outputs', 'gates', 'members', 'change_log', 'spec_snapshots', 'resources', 'taskmap_activities']) {
      expect(await as(null, `select * from ${t} limit 1`), t).toEqual([]);
    }
    await expect(as(null, `select edit_param('mass_total', 1, 'x')`)).rejects.toThrow(/permission denied/);
    await expect(as(null, `insert into tool_state (tool, data) values ('x', '{}')`)).rejects.toThrow(/row-level security/);
  });
});

describe('viewers', () => {
  // One write per table the site saves to. A new table belongs in this list and in 0017.
  const WRITES: Record<string, string[]> = {
    vehicle_spec: [`update vehicle_spec set value = 1 where key = 'mass_total'`, `insert into vehicle_spec (key, label) values ('mine', 'x')`,
      `select edit_param('mass_total', 1, 'x')`, `select edit_param_text('mass_total', 'x', 'x')`],
    tool_state: [`insert into tool_state (tool, data) values ('x', '{}')`, `update tool_state set data = '{}'`],
    tool_outputs: [`insert into tool_outputs (tool, key, label, value) values ('t', 'k', 'l', 1) on conflict (tool, key) do update set value = 1`],
    gates: [`update gates set status = 'signed_off'`],
    tyre_results: [`insert into tyre_results (tyre_label, author) values ('A', '${VIC}')`, `delete from tyre_results`],
    resource_folders: [`insert into resource_folders (name) values ('x')`, `delete from resource_folders`],
    resources: [`delete from resources`],
    spec_snapshots: [`insert into spec_snapshots (label, payload) values ('x', '{}')`],
    taskmap_buckets: [`update taskmap_buckets set name = name`],
    taskmap_phases: [`update taskmap_phases set gate_key = null`],
    taskmap_loops: [`delete from taskmap_loops`],
    taskmap_activities: [`update taskmap_activities set title = title`, `delete from taskmap_activities`],
    taskmap_dependencies: [`delete from taskmap_dependencies`],
  };
  it('read the workspace', async () => {
    expect((await as(VIC, `select * from vehicle_spec`)).length).toBeGreaterThan(20);
    expect((await as(VIC, `select * from gates`))).toHaveLength(10);
  });
  it('change nothing, in any table, and are told why', async () => {
    for (const sql of Object.values(WRITES).flat()) await expect(as(VIC, sql), sql).rejects.toThrow(/^View only/);
    await expect(as(VIC, `insert into storage.objects (bucket_id, name) values ('resources', 'v.pdf')`)).rejects.toThrow(/row-level security/);
    await expect(as(VIC, `insert into storage.objects (bucket_id, name) values ('tyre', 'v.png')`)).rejects.toThrow(/row-level security/);
    expect(await as(VIC, `update members set role = 'member' where user_id = '${VIC}' returning role`)).toEqual([]);
    await expect(as(VIC, `insert into members (user_id, role) values ('${VIC}', 'member')`)).rejects.toThrow(/duplicate key/);
  });
  it('the guard sits on every table a member can write to', async () => {
    const open = await admin<{ t: string }>(`select distinct tablename as t from pg_policies where schemaname = 'public' and cmd <> 'SELECT' and tablename <> 'members' order by 1`);
    const guarded = await admin<{ t: string }>(`select tgrelid::regclass::text as t from pg_trigger where tgname = 'trg_guard_viewer' order by 1`);
    expect(guarded.map((r) => r.t).sort()).toEqual(open.map((r) => r.t).sort());
    expect(Object.keys(WRITES).sort()).toEqual(guarded.map((r) => r.t).sort());
  });
  it('become editors as soon as a lead makes them a member', async () => {
    await as(LEAD, `update members set role = 'member' where user_id = '${VIC}'`);
    await as(VIC, `insert into tool_state (tool, data) values ('vic', '{}')`);
    await as(LEAD, `update members set role = 'viewer' where user_id = '${VIC}'`);
    await expect(as(VIC, `delete from tool_state where tool = 'vic'`)).rejects.toThrow(/^View only/);
    await db.exec(`delete from tool_state where tool = 'vic'`);                            // the SQL editor is not held back
  });
  it('0017 can be run again and reports all true', async () => {
    const results = await db.exec(sqlOf('0017'));
    const check = results[results.length - 1].rows as { rule: string; ok: boolean }[];
    expect(check).toHaveLength(3);
    expect(check.filter((r) => !r.ok)).toEqual([]);
  });
});

describe('gates', () => {
  it('a member cannot sign one off, a lead can', async () => {
    expect(await as(ANA, `update gates set status = 'signed_off' where id = 'G3' returning id`)).toEqual([]);
    expect((await admin(`select status from gates where id = 'G3'`))[0].status).toBe('open');
    expect(await as(LEAD, `update gates set status = 'signed_off' where id = 'G3' returning id`)).toHaveLength(1);
  });
});

describe('leads', () => {
  it('a member cannot promote anybody, including themselves', async () => {
    expect(await as(ANA, `update members set role = 'lead' where user_id = '${ANA}' returning role`)).toEqual([]);
    await expect(as(ANA, `insert into members (user_id, role) values (gen_random_uuid(), 'lead')`)).rejects.toThrow(/row-level security/);
  });
  it('the only lead cannot step down or be removed; one of two can', async () => {
    await expect(as(LEAD, `update members set role = 'member' where user_id = '${LEAD}'`)).rejects.toThrow(/only team lead/);
    await expect(as(LEAD, `delete from members where user_id = '${LEAD}'`)).rejects.toThrow(/only team lead/);
    await as(LEAD, `update members set team = 'VD' where user_id = '${LEAD}'`);
    await as(LEAD, `update members set role = 'lead' where user_id = '${BEN}'`);
    await as(BEN, `update members set role = 'member' where user_id = '${BEN}'`);
    expect((await admin(`select role from members where user_id = '${BEN}'`))[0].role).toBe('member');
  });
  it('an account can still be deleted from the dashboard', async () => {
    await db.exec(`insert into auth.users (id, email) values ('44444444-4444-4444-4444-444444444444', 'gone@team.test'); insert into members (user_id) values ('44444444-4444-4444-4444-444444444444'); delete from auth.users where email = 'gone@team.test'`);
    expect(await admin(`select 1 from members where email = 'gone@team.test'`)).toEqual([]);
  });
});

describe('Vehicle Spec', () => {
  it('logs an ordinary edit: who, old, new', async () => {
    await as(ANA, `update vehicle_spec set value = 270 where key = 'mass_total'`);
    expect(await log('mass_total')).toEqual([{ field: 'value', old_value: null, new_value: '270', reason: null, actor_email: '2222@team.test' }]);
  });
  it('joins one person\'s typing into one row, and starts a new one for the next person', async () => {
    await as(ANA, `update vehicle_spec set value = 27 where key = 'mass_total'`);
    await as(ANA, `update vehicle_spec set value = 272 where key = 'mass_total'`);
    expect(await log('mass_total')).toHaveLength(1);
    await as(BEN, `update vehicle_spec set value = 265 where key = 'mass_total'`);
    expect((await log('mass_total')).map((r) => [r.old_value, r.new_value])).toEqual([[null, '272'], ['272', '265']]);
    await as(BEN, `update vehicle_spec set value = 272 where key = 'mass_total'`);        // put back
    expect(await log('mass_total')).toHaveLength(1);
  });
  it('computes the derived rows without logging them', async () => {
    await as(ANA, `update vehicle_spec set value = 0.5 where key = 'mass_frac_front'`);
    expect(Number((await spec('axle_load_front')).value)).toBeCloseTo(272 * 9.81 * 0.5, 6);
    expect(await log('axle_load_front')).toEqual([]);
  });
  it('moves updated_at only when the value moves', async () => {
    const before = (await spec('wheelbase')).updated_at, weight = (await spec('weight')).updated_at;
    await as(LEAD, `update vehicle_spec set frozen = true, frozen_gate = 'G3' where key = 'wheelbase'`);
    expect((await spec('wheelbase')).updated_at).toEqual(before);
    await as(ANA, `update vehicle_spec set value = 1210 where key = 'track_front'`);
    expect((await spec('weight')).updated_at).toEqual(weight);                            // same weight: not touched
    await as(LEAD, `select edit_param('wheelbase', 1555, 'longer')`);
    expect((await spec('wheelbase')).updated_at).not.toEqual(before);
  });
  it('a frozen value changes only through a lead with a reason, and is logged once', async () => {
    await expect(as(ANA, `update vehicle_spec set value = 1 where key = 'wheelbase'`)).rejects.toThrow(/frozen/);
    await expect(as(LEAD, `update vehicle_spec set value = 1 where key = 'wheelbase'`)).rejects.toThrow(/frozen/);
    await expect(as(ANA, `select edit_param('wheelbase', 1560, 'because')`)).rejects.toThrow(/Only a team lead/);
    await expect(as(LEAD, `select edit_param('wheelbase', 1560, ' ')`)).rejects.toThrow(/reason is required/);
    await as(LEAD, `select edit_param('wheelbase', 1560, 'packaging')`);
    expect((await log('wheelbase')).filter((r) => r.field === 'value').map((r) => [r.new_value, r.reason])).toEqual([['1555', 'longer'], ['1560', 'packaging']]);
    await expect(as(ANA, `update vehicle_spec set frozen = false where key = 'wheelbase'`)).rejects.toThrow(/Only a team lead/);
    await expect(as(ANA, `update vehicle_spec set unit = 'm' where key = 'wheelbase'`)).rejects.toThrow(/cannot be changed/);
    await expect(as(ANA, `update vehicle_spec set key = 'mine' where key = 'track_rear'`)).rejects.toThrow(/cannot be changed/);
  });
  it('the edit permission does not leak into the rest of the request', async () => {
    await expect(db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: LEAD })]);
      await tx.exec(`set local role authenticated; select edit_param('wheelbase', 1561, 'ok'); update vehicle_spec set value = 2 where key = 'wheelbase'`);
    })).rejects.toThrow(/frozen/);
  });
});

describe('change log', () => {
  it('cannot be written, edited or cleared from the site', async () => {
    await expect(as(LEAD, `insert into change_log (param_key, field, new_value, changed_by) values ('mass_total', 'value', '1', '${LEAD}')`)).rejects.toThrow(/row-level security/);
    expect(await as(LEAD, `delete from change_log returning id`)).toEqual([]);
    expect(await as(LEAD, `update change_log set reason = 'x' returning id`)).toEqual([]);
    await expect(as(LEAD, `select write_change('mass_total', 'value', '1', '2')`)).rejects.toThrow(/permission denied/);
  });
});

describe('resources', () => {
  it('a folder goes only with its creator or a lead; a file only once its entry is gone', async () => {
    const [f] = await as(ANA, `insert into resource_folders (name) values ('Ana notes') returning id`);
    expect(await as(BEN, `delete from resource_folders where id = $1 returning id`, [f.id])).toEqual([]);
    await as(ANA, `insert into resources (folder_id, title, kind, path) values ($1, 'a', 'file', 'a.pdf')`, [f.id]);
    await as(ANA, `insert into storage.objects (bucket_id, name) values ('resources', 'a.pdf')`);
    expect(await as(BEN, `delete from storage.objects where name = 'a.pdf' returning name`)).toEqual([]);
    expect(await as(ANA, `delete from resource_folders where id = $1 returning id`, [f.id])).toHaveLength(1);
    expect(await as(BEN, `delete from storage.objects where name = 'a.pdf' returning name`)).toHaveLength(1);
  });
});

describe('running a migration again', () => {
  it('0007 refuses, and leaves the values alone', async () => {
    await expect(db.exec(sqlOf('0007'))).rejects.toThrow(/already been run/);
    await db.exec('rollback').catch(() => {});
    expect(Number((await spec('mass_total')).value)).toBe(272);
  });
  it('0016 puts the rules back after an old one was re-run', async () => {
    await db.exec(sqlOf('0001')); await db.exec(sqlOf('0004'));
    expect(await as(ANA, `update gates set name = name where id = 'G1' returning id`)).toHaveLength(1);   // the hole is open again
    const results = await db.exec(sqlOf('0016'));
    const check = results[results.length - 1].rows as { rule: string; ok: boolean }[];
    expect(check.length).toBeGreaterThanOrEqual(5);
    expect(check.filter((r) => !r.ok)).toEqual([]);
    expect(await as(ANA, `update gates set name = name where id = 'G1' returning id`)).toEqual([]);
    await expect(as(ANA, `select edit_param('wheelbase', 1, 'x')`)).rejects.toThrow(/Only a team lead/);
    expect(Number((await spec('mass_total')).value)).toBe(272);
  });
});
