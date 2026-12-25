# MIST Blitz FS Workspace — Guidebook

How to use the team's engineering workspace, and how to maintain it.

**Live site:** https://auhin-hub.github.io/blitz-technical-house/
**For:** Blitz members (Part 1 and 2) and whoever maintains the site (Part 3).

For the formulas behind each tool, see [WORKSPACE_REFERENCE.md](WORKSPACE_REFERENCE.md).

---

## Part 1 — Using the site

### 1.1 Signing in
- Access is by **invitation**. A lead adds your email; you cannot register yourself.
- Enter your email → **Send magic link** → click the link in the email, on the same device.
  Check spam, and wait a minute: the free mailer only sends a few emails per hour.
- After signing in you land on the page you wanted.

### 1.2 Finding things
- **Teams** in the menu, or the line of teams on the Home page, opens a team's page with all its tools.
  On a phone, tap the "all tools" button there to switch tool. **About** beside a page's title explains it. **Programme** has Progress
  (gates, tasks, readiness), the team list, the change log and the design report. **Resources** has documents and the tyre page.
- `Ctrl`/`⌘`+`K` or `/` searches every page, tool and Vehicle Spec parameter.
- On a phone, use the ☰ menu. The browser's **Install** option puts the site on your home screen.

### 1.3 The colours
- **Blue** boxes are yours to fill in.
- **Green** boxes come from Vehicle Spec or from another tool. Change them at their source.
- **Black** numbers are results.
- **"—"** means a number is missing. Look for an empty box or an unset Vehicle Spec value.

### 1.4 Everything is shared
What you type is saved for the **whole team** a moment later ("Saved ✓"), and teammates see it on
their open page within seconds. There is no private copy.

- To try something out without changing it for others, use **Coupling & sensitivity**. It saves nothing.
- If a teammate saved the same tool first, the page asks: **Load theirs** or **Keep mine**.
- A page that says **"Example numbers"** has not been filled in yet. Its numbers are not our car's.

### 1.5 Vehicle Spec
The one list of the car's numbers: mass, CoG, wheelbase, tracks, tyre values, targets.
- Change a value and every tool that uses it follows.
- An underlined value is outside the usual range. Check for a typing mistake; it is not blocked.
- **Freeze** locks a value at a gate. Only a lead can freeze, or change a frozen value, and has to
  give a reason.
- Every change is in the **Change Log**.

### 1.6 Save to car
Your inputs save by themselves. A tool's **results** stay on its page until somebody presses **Save to
car**. Then other tools, the Home page and the report can read them.
- **"The team still sees older numbers for …"** means the page has changed since. Press Save to
  car again if the new numbers are meant.
- **"Out of date"** beside a result elsewhere means that something it was worked out from has changed.
  Open the tool, check, press Save to car again.
- The suspension tools form a chain. After a change, press Save to car in this order:
  **Geometry → Springs → Balance → Load transfer**.

### 1.7 A few tools to know
- **Suspension geometry** has a **front** and a **rear** corner. Save to car sends the front one; the rear
  roll-centre height has its own button that writes it to Vehicle Spec.
- **Mass budget:** the Driver and Battery rows fill themselves from Ergonomics and Electronics. Type a
  number to override one, and use ↺ to go back.
- **Cost report** starts empty. Load the parts list with **↑ CSV**, once, for everybody.
- **Tyre:** reads your `.tir` file and offers its values for Vehicle Spec. Rig grip is not track grip.
  Keep shared results anonymous, and cite the TTC and Calspan.
- **DAQ log interpretation** compares a logged run with the design values.
- **Setup sheet** collects the current setup for the track, and prints.

### 1.8 Progress: gates, tasks and readiness
Programme → **Progress** is one page with three tabs.
- **Gates:** G0–G9. The next one to sign off is open. Leads sign them off.
- **Task Map:** who waits on whom. Set a status, and it shows what can start now.
- **Design Readiness:** which parts can be designed now, and what the others wait for. It opens on your own
  team; tap a part to see its numbers. Amber = there, but it can still move, or is out of date. Green =
  there, and what it stands on is frozen. **GO** = everything under *Needed first* is green.
- **Design report:** one printable document of everything, with a list of what is still open.

### 1.9 Backups
- **Snapshots** (button under the gates) hold Vehicle Spec, every tool's inputs, the results, and the
  gates, tasks and lists. You can compare one with today and restore single values or one tool.
- One is taken **automatically each week**, when somebody opens Home. Home shows when the last one was.
- Take one yourself at every gate, and download it: that file is the only copy outside the database.
- Uploaded files (documents, plots, `.tir`) are not in snapshots.

### 1.10 Without a signal
After one visit with a connection, the whole site opens offline with the last numbers your device
loaded, and says how old they are. Tool inputs are kept and saved when you reconnect, as long as you
leave the page open. Vehicle Spec cannot be changed offline.

---

## Part 2 — Limits to know

- **The free database pauses after about a week without use.** Whoever owns the Supabase project un-pauses it in its
  dashboard with one click.
- **The pages are public files; the data is not.** Without a sign-in the database returns nothing, but
  anything written into the site's code or the repository can be read by anyone.
- **The models are design-stage models.** Geometry is a front-view model (3D stays in ADAMS), and the lap
  sim is a point mass. Use them to compare choices.
- **The Excel workbooks remain** as the origin of the formulas. Where the site differs on purpose, the
  reference lists it in Part 8.

---

## Part 3 — Maintaining it

### 3.1 How it is put together

```
src/
  pages/             one file per page
  components/        CalcTool (a calculator from a list of inputs and outputs), CockpitShell, …
  layouts/Base.astro shell, menu, sign-in gate
  styles/            design tokens and components
  lib/
    config.ts        teams, tools, menus, contributed results and what they depend on
    input-links.ts   which boxes are really somebody else's number
    master.ts        the Vehicle Spec parameters
    store.ts         all database access
    team-doc.ts      saving a tool's inputs, conflicts, offline
    publish.ts       Save to car ("contribute" in the code)
    stale.ts         when a result is out of date
    snapshots.ts     backups
    calc/            one pure function per tool, with tests beside it
public/              files served as they are: icons, templates, cost tables, sw.js
supabase/migrations/ the database, in number order
```

Astro (static), TypeScript, no UI framework. Build links with `url()` from `config.ts`, never by hand.

### 3.2 Add or change a calculator
1. **Find the source**: the workbook, a team's written request, or a cited book. Never invent a formula.
2. Write `compute(inputs, master) → results` in `src/lib/calc/`, with the source in a comment and a test
   against a number worked out by hand. Return `NaN` when something is missing; the page shows "—".
3. Put a `<CalcTool>` on the team's page and start it with `mountCalculator`.
4. An input that already exists somewhere is a link: add it to `input-links.ts`.
5. A result that others need goes in `toMaster`, **and** in `TOOL_OUTPUT_KEYS` with everything it depends on
   (`upstream` = Vehicle Spec keys, `results` = other contributed results). That list drives "out of date"
   and the readiness colours.
6. Add it to the team's list in `config.ts` and to `WORKSPACE_REFERENCE.md`.

**Add a Vehicle Spec parameter:** a row in `PARAM_SEED` (`master.ts`) and a new migration that inserts it.

### 3.3 Database
See [supabase/README.md](supabase/README.md) for setup and for what each migration does. In short:
- Run each new migration once, by hand, in number order. **Never re-run an old one.** If that happened, run
  `0016` again: it ends with a table where every line should say `true`.
- Rules (who may freeze, sign off, edit) are enforced in the database, and tested by `npm test`.

### 3.4 Everyday admin
- **Invite a member:** Supabase → Authentication → Users → Invite user. They appear under
  Programme → Team & roles after their first sign-in, where a lead sets their role.
- **Someone leaves:** delete the user there.
- **Appoint a lead first.** While nobody is one, everyone has lead rights.
- **Emails don't arrive:** Supabase's built-in mailer is limited to a few per hour. For a whole team, set
  up your own mail service under Authentication → Emails → SMTP settings.
- **New season:** new cost tables go in `public/data/cost-tables.json`; rulebook values are in
  `src/lib/ergo/rules.ts`.

### 3.5 Run, check, deploy
- **Node 26** (`.nvmrc`). `npm install`, `npm run dev`, then `npm run check`, `npm test` and
  `npm run build` before committing. The local site uses the **live** database.
- Open a pull request: GitHub runs the same checks. Merging to `main` publishes, only if they pass.
- If the live site looks old, start **one** new "Run workflow" on `main`. Re-running an old run publishes
  the old version.
- Pages needs a **public repository** on the free plan. Never commit raw TTC data, full `.tir` sets,
  rulebook PDFs, other teams' reports or our parts list.

### 3.6 Ideas not built
- Custom domain (paths are ready for it).
- Private per-member scenarios.
- An Excel export of Vehicle Spec (CSV and JSON exist).
