# MIST Blitz FS Workspace

The engineering workspace of the MIST Blitz Formula Student team: every subteam's
calculators in the browser, on one shared set of car numbers.

**Live:** https://auhin-hub.github.io/blitz-technical-house/ (members sign in with an
email link; accounts are by invitation)

## What it does

- **Vehicle Spec** holds the car's numbers once. Every tool reads them from there, and
  a change reaches a teammate's open page within seconds.
- **Team pages** (Vehicle Dynamics, Chassis, Aerodynamics, Powertrain, Electronics,
  Ergonomics, Business) hold the calculators. A result one team contributes is the
  input another team reads.
- **Programme pages** track gates, tasks, component readiness and every change, with a
  printable design report and restorable snapshots.

## Documents

| Read | For |
|---|---|
| [GUIDEBOOK.md](GUIDEBOOK.md) | using the site, and maintaining it |
| [WORKSPACE_REFERENCE.md](WORKSPACE_REFERENCE.md) | every tool with its formulas, inputs and where its results go |
| [TOOL_SPECS.md](TOOL_SPECS.md) | the original workbook specs and the teams' requests |
| [supabase/README.md](supabase/README.md) | the database: setup, migrations, inviting members |
| [CLAUDE.md](CLAUDE.md), [BRIEF.md](BRIEF.md) | the project's ground rules |
| [docs/MASTER_BUILD_PLAN.md](docs/MASTER_BUILD_PLAN.md) | the build plan the code comments cite by section |
| [docs/archive/](docs/archive/) | finished plans and older audits, for history only |

## Run it locally

Needs Node 26 (see `.nvmrc`; 22.23 or newer also works).

```bash
npm install
npm run dev      # http://localhost:4321/blitz-technical-house/
npm run check    # types
npm test         # formulas, stores and database rules
npm run build
```

On Windows PowerShell, use `npm.cmd` if `npm` is blocked by the execution policy.

The local site talks to the **live** database, so what you type while signed in is
saved for the whole team.

## Change it

1. Work on a branch and open a pull request. GitHub runs the type check, the tests and
   the build on it.
2. Merging to `main` publishes the site, if the same checks pass.
3. A new file in `supabase/migrations/` has to be run by hand in the Supabase SQL
   editor, once, in number order.

## Ground rules

- **Never invent a formula.** Port it from the workbook, a team's written request or a
  cited source, and add a test with a value worked out by hand.
- **No private copies of a shared number.** Read it from Vehicle Spec or from the tool
  that contributes it.
- **A blank shows "—"**, never 0.
- **This repository and the site's files are public.** Keep out raw TTC data (`.mat`),
  full `.tir` sets, rulebook PDFs, other teams' reports and our own parts list. Those
  belong in the site's private storage, behind the login.
- The Supabase key in the code is the public one. The `service_role` key must never
  appear here.
