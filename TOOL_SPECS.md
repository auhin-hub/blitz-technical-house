# MIST Blitz FS Workspace — Per-Tool Build Spec

Companion to `BRIEF.md`. Extracted directly from the actual workbook formulas
(`MIST_Blitz_FS_Master_Workbook.xlsx` + the seven `team_files/*.xlsx`). This is
the build list for the calculators: port **these** formulas; do not invent or
"improve" them without Tahmid's sign-off. The exact Excel formula is given so
nothing is lost in translation.

**Convention (from the workbook colour legend):** input = member-typed; linked =
read from the shared Master store (read-only in the tool); computed = formula
output (read-only). In the UI, show these three states distinctly (the brief's
blue / green / black legend).

**Note on the live-link mechanism.** The workbooks use Google Sheets IMPORTRANGE
to pull from a shared Master. The website replaces that with the Supabase
**Vehicle Spec (Master) store** — same concept (one shared source of truth),
but with real logins, freeze/lock, and change logging. Each tool's `FromMaster`
list below = the parameters it reads from the store; its `ToMaster` list = the
results it writes back.

---

## 0. Vehicle Spec (Master) store — the shared schema

The canonical parameters every tool reads from / writes to. Seed values shown are
the current workbook values (treat as defaults, editable). Mass, mass fraction,
CoG and axle loads are themselves computed in the Master from the **MassBudget**
(build MassBudget as a sub-tool of Vehicle Spec; everything else flows from it).

| Key | Parameter | Symbol | Unit | Seed | Source |
|---|---|---|---|---|---|
| mass_total | Total mass (with driver) | m | kg | 264 | MassBudget |
| mass_frac_front | Front mass fraction | — | - | 0.4569 | MassBudget |
| cog_height | CoG height | h | mm | 263.4 | MassBudget |
| wheelbase | Wheelbase | L | mm | 1550 | input |
| track_front | Front track | — | mm | 1200 | input |
| track_rear | Rear track | — | mm | 1180 | input |
| ride_height | Ride height | — | mm | 40 | input |
| mu_lat_peak | Peak lateral μ | — | - | 1.5 | Tyre |
| corner_stiffness | Cornering stiffness | Cα | N/deg | 1100 | Tyre |
| rolling_radius | Loaded rolling radius | — | mm | 228 | Tyre |
| accel_lat_target | Target lateral accel | — | g | 1.5 | target |
| motion_ratio | Motion ratio (wheel→spring) | MR | - | 0.7 | VD |
| axle_load_front | Front axle static load | — | N | 1183.2 | =mass·g·ff |
| axle_load_rear | Rear axle static load | — | N | 1406.6 | =mass·g·(1−ff) |

Each parameter row also carries: **frozen** flag + the **gate** that froze it +
**confidence** (Live/Est) + **source**. Freezing is enforced per BRIEF §E5.

---

## 1. Aero  (`Blitz_Aero_WorkingFile.xlsx`)
**Reads:** ride_height, cog_height, mass_total, accel_lat_target.
**Inputs:** Cl·A = 0.8 m², Cd·A = 0.6 m², air density ρ = 1.18 kg/m³,
aero balance front = 0.45.
**Computes** (per speed row, speeds 40/60/80/100/120 km/h; `v = kmh/3.6`):
- Downforce N = `0.5*ρ*v²*ClA` → `=0.5*B8*(A/3.6)^2*B6`
- Drag N = `0.5*ρ*v²*CdA` → `=0.5*B8*(A/3.6)^2*B7`
- % of weight = `Downforce/(mass_total*9.81)`
- L/D = `ClA/CdA`
**Chart:** downforce & drag vs speed (line), + downforce-%-of-weight.
**Writes:** Cl·A, Cd·A. (Aero balance now comes from §1d, where it is computed.)

**Source for §1b–§1d:** the Aero team's request,
`reference/requests/Aero_Calculator_Requirements.docx` (equations only, no worked
examples — the tests in `aero-request.test.ts` use hand values + physical identities).
Its §1 (downforce, drag, L/D) is the sheet above; Cl·A is kept as one product.

**§1b Performance impact** (request §4) — inside the downforce tool, so Cl·A, Cd·A
and ρ keep one home. Reads `mass_total`, `mu_lat_peak`; input corner radius R
(skidpad centreline ≈ 9.125 m).
- `V0 = √(μt·g·R)`; `V = √[μt·m·g / (m/R − μt·½ρ·ClA)]`; `t = 2πR/V`;
  `ΔV% = (V−V0)/V0·100`; `ay = V²/R` (÷ g). If `m/R ≤ μt·½ρ·ClA` the model has no
  speed limit — shown as "downforce-limited", never a number.
- Per speed row: drag power `P = ½ρ·CdA·V³` (kW).

**§1c CFD mesh y+** (request §3) — standalone. Inputs ρ, U, L, μ_air, target y+.
- `Re = ρUL/μ`; `Cf = 0.058·Re^−0.2`; `τw = Cf·½ρU²`; `u* = √(τw/ρ)`;
  `y = y+·μ/(ρ·u*)` (first cell centre); `Δ1 = 2y` (first layer); `δ = 0.37·L·Re^−1/5`.

**§1d Aero balance / CoP / axle loads** (request §2) — replaces the earlier
front/rear Cl·A balance (two elements on the axles reproduce it). Reads
`wheelbase`, `mass_total`, `mass_frac_front`. Inputs per element (front wing,
floor/diffuser, rear wing, other): Cl·Aᵢ, xᵢ (mm from the front axle, +rearward);
plus speed, ρ, drag centre height. Cd·A is **linked** from the Downforce tool's
contributed `cd_a` (engine `data-output` link), not re-typed — axle loads show
"—" until it has been contributed.
- `Fᵢ = ½ρV²·ClAᵢ`; `Nf,aero = ΣFᵢ(l−xᵢ)/l`; `Nr,aero = ΣFᵢxᵢ/l`;
  `%front = Nf,aero/(Nf,aero+Nr,aero)·100`; `x_cp = Σ(Fᵢxᵢ)/ΣFᵢ`;
  `Nf = m·g·ff + Nf,aero − F_drag·h_drag/l`; `Nr = m·g·(1−ff) + Nr,aero + F_drag·h_drag/l`.
- The drag couple also shifts the share the tyres see:
  `%front at the tyres = (Nf,aero − F_drag·h_drag/l)/ΣFᵢ·100`, typically some 20 points lower.
**Writes:** `aero_balance_front` (wings alone) and `aero_balance_tyres` (with the drag; the one
for balance and the setup sheet).

## 2. Chassis  (`Blitz_Chassis_WorkingFile.xlsx`)
**Reads:** mass_total, cog_height, wheelbase, track_front, track_rear,
axle_load_front, axle_load_rear.
Two parts.
**(a) Tube / FoS calc.** Inputs: design member force = 1455 N (from LoadCases),
tube OD = 25 mm, wall = 2 mm, yield = 435 MPa.
- Section area = `π/4*(OD²−(OD−2·wall)²)`
- Axial stress = `force/area`
- Factor of safety = `yield/stress` (target ≥ 1.5)
- Torsional stiffness: target 1600 N·m/deg; measured value now computed by the
  twist-test tool (c/d below) rather than typed here.
**(b) ComponentMass tracker** (CAD vs measured, per component): rows for
front/rear upper & lower arms, pushrod, bell crank, damper, upright, hub, wheel,
tyre, rotor, caliper, fasteners. Per row: CAD total = `unit·qty`, Δ = `meas−CAD`;
TOTAL = sums. **Web:** a part not filled in stays out of the totals (it used to count as 0 kg).
**Writes:** chassis mass (as built) → MassBudget; torsional stiffness (measured).

**Source for (c)–(d):** the Chassis team's request,
`reference/requests/FSAE_Chassis_Calculator_Requirements.pdf` (not the workbook).
Its worked examples are the unit-test expectations in `chassis-stiffness.test.ts`.

**(c) Impact forces** (request §2–5). Reads `mass_total` (car + driver) from
Master — the request's "enter mass once" is satisfied by the Master, not a
page-local field (golden rule). Inputs: deceleration n (g) — front 20, rear 10,
side 10 — labelled as design assumptions.
- `F = m · n · 9.81` (N; also shown in kN). Example: 300 kg × 20 g = 58,860 N.

**(d) Torsional stiffness → relative stiffness** (request §6–7). One tool, so
K chassis flows from the twist test into the relative calc without retyping.
Inputs: F (N), d (m), δ1, δ2 (mm), Kf, Kr (N·m/deg, total roll stiffness).
- `T = F·d`; `θ = arctan((δ1+δ2)/1000 / d)` — δ converted mm → m (the request's
  example does this implicitly); `K = T/θ` in N·m/rad, ÷ 57.2958 → N·m/deg.
  Example: 1000 N, 0.6 m, 0.8 + 0.8 mm → 600 N·m, 0.1528°, ≈ 3,927 N·m/deg.
- `1/K_sus = 1/Kf + 1/Kr`; `1/K_vehicle = 1/Kf + 1/Kr + 1/K_chassis`;
  `K_relative = K_chassis / K_sus × 100 %`.
  Example: 1600, 133.07, 221.37 → 83.11, 79.01, 1,925.15 %.
**Writes:** K chassis (N·m/deg) → `torsional_stiffness` (replaces the typed
"measured" input previously on the tube tool).

## 3. DAQ / Telemetry  (`Blitz_DAQ_Telemetry_WorkingFile.xlsx`)
**Reads:** mass_total, accel_lat_target.
**Inputs (per channel):** sample rate (Hz) × bytes — damper pos ×4 (500/8),
IMU (200/12), wheel speed ×4 (200/8), steering (100/2), brake pressure (200/4),
throttle (100/2), pushrod load ×4 (500/8), tyre temp/press (10/8), GPS (20/16);
CAN capacity = 500000 bit/s.
**Computes:** bus load per channel = `rate*bytes*8`; total bus load = `SUM`;
bus utilisation = `total/capacity` (keep < 60–70%).
**Chart:** bus load per channel (bar) + utilisation gauge/meter vs 60–70% band.
**Writes:** logged channels confirmed; bus utilisation (%).

## 4. Electronics  (`Blitz_Electronics_WorkingFile.xlsx`)
**Reads:** mass_total.
Two parts.
**(a) Power budget.** Loads (A): ECU+sensors 3, fuel pump 5, fan 8,
DAQ+telemetry 2, dash+lights 2, ignition/coils 6; stator output = 22.1 A;
main fuse = 150 A; battery mass = 4 kg.
- Total current = `SUM(loads)`
- Margin = `stator − total` (keep positive)
**(b) Wiring / harness connection list** — table, one row per wire (Sl, src comp,
source name, connector, pins, dst comp, destination name, pin#, colour) + a
colour-code guide. This is a data table, not a calc; make it an editable grid.
**Chart:** current draw by load (bar) with stator line + margin highlighted.
**Writes:** battery mass → MassBudget; total current draw → ECS.

## 5. Ergonomics  (`Blitz_Ergonomics_WorkingFile.xlsx`)
**Workbook (original):** driver height 5th %ile 1600 mm / 95th %ile 1870 mm;
driver mass 75 kg; driver CoG height 300 mm; seat-back angle 45°; pedal-box adj
range 275 mm; steering reach 360 mm; helmet-to-roll-hoop 60 mm; wheelbase from
Master. **Web:** the old "Driver fit" calculator (CalcTool `fit`, tool `erg_fit`)
is RETIRED — its inputs are superseded by the studio + roster, and its three
ToMaster contributions now come from the studio's **Contribute selected driver to
Master** button (tool `erg_studio`): `driver_mass` (kg, roster mass in race gear),
`driver_cog_height` (mm above ground, the CoG estimate below) and
`seat_back_angle` (deg, the cockpit's seat-back-from-vertical setting). Any saved
`erg_fit` row is simply no longer read.
**Checklist (Y/N):** 95th-%ile fits with helmet; 5th-%ile reaches controls;
egress < 5 s; clear view; belts anchored per rules. Render as a checklist.

**§5b Cockpit packaging studio** (team request, not a workbook port). Side view,
mm, x rearward from the front axle, z up from ground (`src/lib/ergo/`).
- **Rulebook selector:** FSAE 2027 V1.0, FS Rules 2026 v1.0 (FS UK), FSAE Japan
  2026 (FSAE base + JSAE Local Rules 4th ed. — no cockpit-geometry overrides),
  FS China 2026 (CSAE English edition). Values + rule
  numbers in `rules.ts`; anything not confirmed from the source is listed as
  unverified and shown on the page. Rulebook PDFs are © their publishers and are
  not stored in the repo.
- **Percy** placed per the rulebook: lower 200 mm circle on the seat bottom at
  ≥ 915 mm from the rearmost pedal face (pedals forward, seat rearmost); middle
  circle on the seat back, 490 mm on; 300 mm head circle 280 mm on, at the
  rulebook gap (25 mm; FSC 25.4 mm) from the head restraint.
- **Checks:** helmet ≥ 50 mm from main–front hoop line and from the
  main hoop–rear brace line (or not behind the main hoop if braced forward);
  upright vs reclined (template back line ≤ 30° from vertical); lap belt 45–65°
  upright / 60–80° reclined, and 0–75/76 mm forward of the seat junction
  (upright, "should"); shoulder belt +10° to −20°; front hoop top ≥ wheel top and
  wheel ≤ 250 mm rearward of the front hoop. Each driver: helmet clearance, belts,
  head restraint ≤ 25 mm from the helmet, reaches pedals and wheel.
- **Drivers** drawn as the rulebook's figure scaled to their measurements (hip /
  shoulder 200 mm circles, 300 mm helmet), legs and arms as two-link chains to the
  heel/pedal and the wheel (9-and-3 = wheel centre in side view).
- **Joint angles** hip / knee / ankle / elbow; no comfort range assumed — team
  enters a target band.
- **Driver CoG (estimate)** — `cog.ts`. Dempster segment parameters as tabulated
  in Winter, *Biomechanics and Motor Control of Human Movement*, Table 4.1. Mass
  fractions (one segment): hand 0.006, forearm 0.016, upper arm 0.028, foot 0.0145,
  leg/shank 0.0465, thigh 0.100, head+neck 0.081, trunk 0.497; CoM from the proximal
  end: hand 0.506, forearm 0.430, upper arm 0.436, foot 0.50, leg 0.433, thigh 0.433,
  trunk 0.50 (hip → shoulder), head+neck at the head-circle centre. Arms and legs
  are doubled (side view) so the fractions sum to 1.000. Total mass = roster *mass
  in race gear*. Wrist = fist centre − ½ hand, hand length = 0.108·stature
  (Drillis & Contini). Segment end points are the studio's posed joints (foot =
  ankle → toe). Shown as a marker on the drawing and as x / z in the checks area;
  labelled an estimate everywhere.
- **Sightline (information only)** — `sightline.ts`. New roster measurement
  *Sitting eye height* (seat → eye); estimate = sitting height − 0.064·stature
  (Drillis & Contini: eye 0.936·H standing), flagged as estimated. Eye point = on
  the posed neck/head line from the shoulder at (eye height − sitting shoulder
  height), then moved `EYE_FORWARD_OF_HEAD_CENTRE_MM` = **80 mm** toward the front
  — that constant is an ASSUMED approximation (not from a source) and is labelled
  so in the UI. New cockpit point *Nose / bodywork top* (default x 250, z 400: an
  example, replace with CAD). The sightline is the line from the eye that just
  clears the highest-slope obstruction among steering-wheel top, front-hoop top and
  nose top; reported: which part blocks, angle below horizontal, and where it meets
  the ground (mm ahead of the front axle). **No pass/fail**: FSAE / FS rules have
  no side-view visibility requirement and none is invented.
- **CAD:** SolidWorks STL (binary/ASCII), read in the browser only, projected to a
  side-view silhouette with axis / unit / origin mapping. Export DXF (R12) + CSV.

**§5c Driver roster** — name + 11 measurements (ISO-7250-style landmarks: stature,
mass, sitting height ± helmet, sitting shoulder height, thigh, lower leg, ankle
height, foot, upper arm, elbow-to-grip) + per-driver seat insert / pedal shift /
head-restraint shift. Missing values estimated from stature (Drillis & Contini
1966 via Winter; sitting height 0.52·H) and flagged. Stored in `tool_state`
(`erg_drivers`) behind the login; the studio state is `erg_studio`.

## 6. Powertrain  (`Blitz_Powertrain_WorkingFile.xlsx`)
**Reads:** mass_total, axle_load_rear, mu_lat_peak, rolling_radius, cog_height, wheelbase.
**Inputs:** engine peak torque 35.3 N·m, peak power 32 kW, peak-power rpm 9500,
primary reduction 3, 1st gear 2.5, final drive 3, driveline eff 0.9.
**Computes:**
- Wheel torque (1st) = `τ·primary·1st·final·η` → `=B5*B8*B9*B10*B11`
- Tractive force = `wheel_torque/(rolling_radius/1000)`
- Traction limit, standing still = `μ·rear_axle_load`
- Traction limit while launching = `μ·rear_axle_load/(1 − μ·h/L)`, at most `front_axle_load·L/h` (corrected 28 Dec 2026:
  the workbook left out the weight that moves to the rear). The two lines below use this one.
- Grip-limited? = `IF(tractive>limit,"traction limited","power limited")`
- Launch accel = `MIN(tractive,limit)/(mass_total*9.81)` (g)
**Chart:** tractive force vs traction limit (bar/line); optional gearing trace.
**Writes:** engine peak power; final drive ratio; max torque per wheel.

## 7. Vehicle Dynamics  (`Blitz_Vehicle_Dynamics_WorkingFile.xlsx`)
The richest tool; 6 sub-sheets. **Reads:** mass_total, mass_frac_front,
cog_height, wheelbase, track_front, track_rear, mu_lat_peak, corner_stiffness,
motion_ratio.

**7a. Setup** — kinematic targets (static/dynamic camber F/R, roll-centre heights,
bump steer, caster, toe F/R) + platform values pulled from Master. Mostly an
input/target sheet. **Web:** now the *Targets* section at the bottom of the
Suspension geometry page (`geometry#setup`); tool-state key `vd_setup` unchanged.

**7b. Brakes** (front/rear columns):
- Pushrod force = `pedal·ratio`
- MC area = `π·d²/4`; line pressure = `force/(area·circuits)`
- Caliper piston area = `π·d²/4`; clamp = `P·area·pistons`
- Friction force = `clamp·2·μpad`
- Effective radius = `(2/3)·((Ro³−Ri³)/(Ro²−Ri²))`
- Brake torque/wheel = `friction·eff_radius`; achieved front bias = `Tf/(Tf+Tr)`
- **Olley optimum bias** = `ff + μ·h/L` (uses Master ff, h, L, μ)
- Decel sweep 0.4→1.4 g: optimum front bias = `ff + g·h/L` per row.
**Chart:** achieved vs Olley-optimum front bias across the decel sweep (line).

**7c. SuspensionGeom** — RC height, VSAL, scrub, KPI, caster, trail, arm lengths,
ball-joint heights; caster/KPI in rad; + a **hardpoint coordinate table** (x,y,z
per point, one corner) to **freeze at G3**. Table + a few derived angles.

**7d. SpringsDampers** (ride-frequency method, F/R):
- Sprung corner mass = `m·ff/2 − unsprung` (rear: `m·(1−ff)/2 − unsprung`)
- Wheel rate = `(2π·f)²·m_sprung /1000` (N/mm)
- Spring rate = `wheel_rate/MR²`
- Re-check freq with chosen rate = `√(k·MR²/m·1000)/(2π)`
- Spring travel = `(bump+droop)·MR`
- Critical damping = `2·√(k·m)`; damper rate = `ζ·Cc`
**Web, on purpose different from the sheet** (`springs.ts`, `sprung.ts`; RCVD p.589, 592, 681–683):
- The value above is the *ride* rate Kr. The wheel rate takes the tyre out of the series:
  `Kw = Kr·Kt/(Kt − Kr)`, and `spring rate = Kw/MR²`.
- Roll gradient `= m_s·g·(h_s − h_RA)/ΣKφ`, with the sprung mass's own CG height and the roll axis, and
  `Kφ = ½·Kr·t²` because the tyres squash in roll too.
- The rocker formula gives damper travel per *pushrod* travel; `MR = rocker ratio × pushrod share`.
**Chart:** optional wheel-rate / frequency readout; mainly a sizing table.

**7e. SuspensionLoads** (F/R):
- Static corner vertical = `m·9.81·ff/2` (rear uses `1−ff`)
- Max vertical case = `static·DMF + downforce`
- Pushrod force = `vertical/sin(θ)`
- % anti-dive/anti-squat = `share·tan(θ_svsa)·L/h`

**7f. Steering** (Ackermann + rack&pinion):
- Ackermann split δin−δout = `DEGREES(ATAN(L/(R−t/2)) − ATAN(L/(R+t/2)))` where
  R = turning radius (mm). (Earlier drafts wrote `L` in the denominator; the code
  and the pinned workbook value 7.41° both use R — audit P3-2.) **Web:** t is the distance between
  the steering axes at the ground (the sheet's unused "kingpin-to-kingpin distance", linked from
  Geometry); the front track is only used while that is blank.
- Rack & pinion geometry: module = `d/N`, circular pitch = `π·m`, base dia =
  `PCD·cos20°`, addendum `0.8m`, dedendum `1.0m`, tooth thk `1.5708m`,
  rack travel/rev = `π·d`.

**Writes (ToMaster):** measured roll gradient; understeer gradient; front/rear
brake-torque target; achieved brake bias; spring rate F/R.

---

## Cooling  (BRIEF §E2 — native, started from `reference/Cooling Cacl.html`)
Two Powertrain rail tools:
- **Cooling — dyno & pump data** (`#cooling-data`, tool_state `cool_data`): dyno table (rpm, kW, N·m optional), CSV
  paste (`parseDynoCsv` = original `parseCsv` rules), KTM 390 RC sample (13 points), pump curve (KTM 390 default).
- **Cooling — radiator analysis** (`#cooling`, tool `pt_cooling`): core geometry, air/fan/limits, engine heat, gearing,
  fin detail → the hottest coolant temperature for an average endurance lap and for full power held; what the radiator
  can shed vs car speed; hottest coolant vs rpm per gear; gear table.

**Physics** (`src/lib/calc/cooling.ts`, checked in `cooling.test.ts`). Interpolation, pump, gearing and CSV are still the
original's code, compared with its source text. The radiator was corrected on 2026-12-25 at the owner's request ("as
technically accurate as possible"):

| Step | Formula | Source |
|---|---|---|
| Heat into the coolant | `Q = P·(1/η − 1)·f`; defaults η 26 %, f 35 % → 1.0 kW per kW | Heywood, *ICE Fundamentals*, Table 12.1: 25–28 % of the fuel to the crank, 17–26 % to the coolant |
| Air at the core | `V_face = R_v·V_car`; or the fan's flow ÷ core area if that is more | RCVD §15.9 (velocity ratio) |
| Areas | fins `ng·(W/fp)·2·gap·D`, tubes `nt·2·W·D`, free flow `ng·gap·W·(1 − t_f/fp)` | geometry |
| Air side | `j = Re^−0.49 (θ/90)^0.27 (Fp/Lp)^−0.14 (Fl/Lp)^−0.29 (Td/Lp)^−0.23 (Ll/Lp)^0.68 (Tp/Lp)^−0.28 (δ/Lp)^−0.05`, `h = j·ρ·V_c·cp/Pr^⅔`, Re on louvre pitch and the narrowest passage | Chang & Wang, IJHMT 40 (1997) 533–544; 100 < Re < 3000, ±15 % on 89 % of the data |
| Fins | `tanh(mL)/mL`, `m = √(2h/k·t)`, L = half the gap | standard |
| Coolant side | flat tubes, `Dh = 2ab/(a+b)`; Nu 7.54 below Re 2300, Gnielinski above 4000, blended between; water at 95 °C | Incropera & DeWitt |
| Radiator | `ε = 1 − exp[(NTU^0.22/C)(exp(−C·NTU^0.78) − 1)]`, cross-flow, both unmixed | Kays & London; Incropera & DeWitt |
| Hottest coolant | `T_hot = T_air + Q/(ε·C_min)`, radiator in = engine out | heat balance |
| Average lap | `Q = share of peak power × Q_peak` at the lap's average speed, pump flow at mid rpm | Lap sim: `lap_power_share`, `lap_avg_speed` |

**What was wrong in the original, and is different now**
1. It judged the radiator **outlet**, the coolest water in the loop, against the limit. The engine outlet is 10–15 °C hotter.
2. The limit in the headline was a fixed 110 °C; it now is the limit typed on the page.
3. "Sustained endurance" was a fixed 20 kW. It now comes from the Lap sim (or two boxes); blank shows "—".
4. Fins were counted across the core's depth instead of along the tubes: 8.7 m² of surface instead of 2.3 m² for the
   default core. The air channel's hydraulic diameter used the depth too. The two errors partly cancelled at high speed.
5. No louvre correlation (a constant Nu of 4.44, or a smooth-duct j). The optional Ismael et al. (2016) wave-pitch factor
   is gone: Chang & Wang already contains the louvre pitch.
6. The "ram blockage" default of 0.85 is out of reach. A Politecnico di Torino FS car (thesis 38079, 2025) gets 0.46 in CFD
   at 60 km/h **with** its fan running (0.154 kg/s through 140 × 125 mm). The default is now 0.3, to be measured.
7. Fan flow was added on top of ram air. They act in series through one core, so the larger one counts.
8. A fan that cools the water below its own trigger switches off again: the water then sits at the trigger.
9. Heat rejected vs speed used 20 L/min whatever the pump curve said.
10. Blank boxes quietly became example values (sprockets, tyre, limit, trigger). They are asked for by name now.

- **Links** (golden rule): tyre Ø = 2 × Vehicle Spec `rolling_radius`, final drive = contributed `final_drive`, lap average =
  contributed `lap_power_share` + `lap_avg_speed`; each falls back to the tool's own box. `engine_peak_power` is only
  compared with the dyno peak. Own inputs: gear ratios, primary reduction, everything about the radiator.
- **ToMaster** (`pt_cooling`): `coolant_margin_endurance`, `coolant_margin` (full power held, top gear), `heat_rejection_kw`
  (what the core can shed at the limit in that case), `radiator_area` (W·H).
- **Not modelled:** heat radiated by the block, an oil cooler, the thermostat, and the larger coolant share at part throttle
  (Heywood §12.3).

## Declutter (what moved / was removed — owner-approved)
- **Removed:** Points predictor (`/points`, `calc/points.ts`) and Season Gantt
  (`/gantt`, `calc/gantt.ts`). Database tables untouched.
- **Validation** → a *Validation* section of the Design report (`report#validation`,
  same `VALIDATION_ROWS` table and status logic). `/validation` is a redirect page.
  Removed from the Programme menu; the Readiness page still reads the same keys.
- **Snapshots** → off the Programme menu; reached by the *Snapshots* button
  on the Gates tab. The page is unchanged.
- **Progress** = Gates, Task Map and Design Readiness behind one menu entry, with shared tabs
  (`PROGRESS_TABS` in config.ts, `ProgressHead.astro`). Three pages, so `/gates`, `/taskmap` and
  `/readiness` all still open.
- **Steering:** the VD rail has ONE *Steering* entry holding three calculators —
  Steering (`vd_steering`), Steering effort (`vd_steereffort`) and the R&P gear
  sweep (no saved state). Tool keys unchanged, so saved data survives.
- **Load transfer** (`vd_loadtransfer`) → section of the Balance page
  (`balance#loadtransfer`); it writes `tlltd_achieved`. `tlltd_front` in Vehicle Spec is the target.
- **Setup / kinematics** (`vd_setup`) → *Targets* section of Suspension geometry.
- **Event predictors** (`/events`, redirects) → *Acceleration (75 m)* is a section of the Lap-time
  simulator (`lapsim#accel`, tool `ev_accel`) and *Grip budget* a section of the g–g diagram (`gg#grip`,
  tool `ev_grip`). The skidpad estimate was dropped: §1b does it, with aero.
- **VD page:** the cards for Geometry, Springs, Brakes and Balance only linked to those pages; the strip
  and the workflow map already do.
- **Cost report:** no longer ships the team's parts list in the public files. It starts empty and is
  loaded once as CSV.
- **Rare tools** (`rare: true` in `config.ts`): Acceleration (75 m), Grip budget, Intake restrictor,
  Gear speed, Battery sizing, Wire voltage drop, Bolted joint, Tube buckling. Hidden
  from the main list; found by search (hint "rarely used"); on a team page they
  sit under *More tools* at the end of the tool list.
- **Kept as-is:** Design Readiness, Coupling & sensitivity, Budget, DAQ log interpretation.

## People: Team & roles + Readiness assignment
- **Team & roles** (Programme menu → `gates#members`): the existing Members panel (`members` table,
  migration 0011) with a **name** column leads can edit, and a lead-facing guide to inviting someone
  (sign-up is invite-only: Supabase dashboard → Authentication → Users → *Invite user*; they appear
  in the table after their first sign-in). Roles: lead / member / viewer — enforced by RLS.
- **Design Readiness — assignment:** each component may name one **assignee** (sign-in e-mail, lower-case,
  stored in the component in tool_state `readiness`; no migration). Picked from the roster on the card or
  when adding a component; filter *Assigned to: everyone / me / unassigned / a person*. CSV gains an optional
  `assignee_email` column (older CSVs still import). Someone assigned who later leaves the roster still shows,
  marked "(not in roster)". The board shows one team at a time (the member's own team first, `boardTeam`),
  each component folded; picking a person searches all teams. The bins read *Needed first* / *Can come later*
  on screen and stay `blocking` / `soft` in the data and CSV. Logic in `readiness.ts` (`assigneeKey`, `assigneeLabel`, `matchesAssignee`), tested.

## Build notes
- **Navigation grouping (BRIEF §D):** tools are grouped under discipline pages,
  not shown as one flat list. Vehicle Dynamics page = SuspensionGeom (+ Setup
  targets) + SpringsDampers + SuspensionLoads + Steering + Brakes + Balance (+ Load
  transfer) (§7). Powertrain page =
  Drivetrain & traction (§6) + Cooling Dyno Analyzer (re-skinned). Electronics =
  Power budget + Wiring + DAQ/Telemetry (§3, §4). Chassis = §2. Aerodynamics =
  §1. Ergonomics = §5.
- Every tool: shared inputs come from the Vehicle Spec store (read-only, shown as
  "linked"); internal inputs are editable; outputs recompute live; a
  "Download original workbook (.xlsx)" button sits on each tool page.
- ToMaster values write back to the store (with the freeze/log rules).
- Charts use Chart.js (as the Cooling tool already does).
- Keep units exactly as in the workbook; show them next to every field.
- The Master-level sheets not owned by a subteam (LoadTransfer, Springs,
  LoadCases, LapSim, Targets, Validation, DecisionMatrix, Procurement, TestLog,
  Setup, Units, Nomenclature) live under Vehicle Spec / governance tabs — port
  from the master workbook when those tabs are built (read the file; don't guess).
