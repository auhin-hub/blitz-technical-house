# MIST Blitz FS Workspace — Complete Reference

> **What this file is.** One description of the whole workspace: its pages, the shared
> numbers, and **every calculator with its formulas, inputs and where its results go**.
> It is written so it can be pasted into a Claude chat to produce guides and practice
> walkthroughs: "set these goals → type this into tool A → its result feeds tool B".
>
> **For the assistant reading this:** the formulas were checked against the site's code
> on 2026-12-24. If the code and this file ever disagree, the code is right. Never
> invent a formula that isn't here; if something isn't covered, say so.

---

## Part 0 — The idea in five lines

- The site re-creates the team's Excel workbooks as calculators in the browser, behind
  a login.
- There is **one shared set of car numbers** (the workbooks' **Master**), edited on the **Vehicle
  Spec** page. **Golden rule: no private copies of a shared number.**
- Tools **read** shared numbers (green), take their own **inputs** (blue, saved for the
  whole team), and **compute** results (black).
- **Save to car** publishes a tool's results, so the next tool can read them. The code
  and the tables below call this **contribute**.
- The Vehicle Dynamics tools have a recommended order, the 9 stages of Part 3. That is
  the natural spine of any guide.

---

## Part 1 — The website

### 1.1 How it is built
- **Astro** static pages on **GitHub Pages**, with small vanilla scripts per calculator
  and **Chart.js** charts.
- **Supabase** behind it: sign-in by email link (invitation only), a Postgres database,
  private file storage and live updates.
- **Row-level security** protects the data: without a sign-in the database returns
  nothing. The pages themselves are public files, so nothing private may be in them.

### 1.2 Field colours
- **Blue = input**: typed here, saved for the whole team.
- **Green = linked**: read from Vehicle Spec or from another tool's contributed result.
  Change it at its source.
- **Black = computed**.
- Empty or impossible values show **"—"**, never 0.
- Some boxes **follow** a shared number until somebody types their own, then offer the
  shared one back (example: the rear unsprung mass follows the single value in Vehicle
  Spec).

### 1.3 Pages

| Menu | Pages |
|---|---|
| **Home** `/` | the teams, the car right now (each number links to the tool that sets it), recent changes, last backup, g–g |
| **Teams** | one page per team, below |
| **Vehicle Spec** `/vehicle-spec` | the Master: edit, freeze at a gate, range hints |
| **Programme** | Progress, one menu entry with three tabs: Gates `/gates`, Task Map `/taskmap`, Design Readiness `/readiness` · Team & roles `/gates#members` · Change Log `/change-log` · Design report `/report` · Snapshots `/snapshots` (from the Gates tab) |
| **Resources** | Resources `/resources` · Tyre `/tyre` |

| Team | On the team page | On their own page |
|---|---|---|
| **Vehicle Dynamics** `/vehicle-dynamics` | Suspension loads · Steering (geometry, effort, rack & pinion sweep) | Suspension geometry `/geometry` · Springs & dampers `/springs` · Brakes `/brakes` · Balance and load transfer `/balance` · Mass budget `/massbudget` · g–g diagram `/gg` · Lap-time simulator `/lapsim` · Coupling & sensitivity `/sensitivity` · Measurement `/measurement` · Setup sheet `/setup-sheet` · Tyre `/tyre` |
| **Chassis** `/chassis` | Impact forces · Torsional & relative stiffness · Tube stress · Component-mass tracker · *Tube buckling · Bolted joint* | |
| **Aerodynamics** `/aerodynamics` | Downforce, drag & performance · Aero balance / CoP / axle loads · CFD mesh y+ | |
| **Powertrain** `/powertrain` | Drivetrain & traction · Cooling: dyno & pump data · Cooling: radiator analysis · *Gear speed · Intake restrictor* | |
| **Electronics** `/electronics` | Power budget · Wiring list · DAQ & telemetry · *Battery sizing · Wire voltage drop* | DAQ log interpretation `/daq` |
| **Ergonomics** `/ergonomics` | Cockpit packaging studio · Driver roster · Egress & fit checklist | |
| **Business** `/business` | | Cost report `/cost` · Budget `/budget` |

Every page starts the same way: title, one line, then the tool. **About** beside the
title holds the longer explanation, what the colours mean and the original workbook. A
team page lists all its tools in one place: at the side on a computer, behind the
"all tools" button on a phone. Vehicle Dynamics opens on its design sequence.

Tools in *italics* are rarely used: they sit under "More tools" and in the search. Two
more of that kind are sections of bigger pages: **Acceleration (75 m)** at
`/lapsim#accel` and **Grip budget** at `/gg#grip`.

`Ctrl`/`⌘`+`K` or `/` searches every page, tool and Vehicle Spec parameter.
Old addresses still work: `/validation` → `/report#validation`, `/events` →
`/lapsim#accel`.

---

## Part 2 — The shared numbers

### 2.1 Where things are stored

| Table | Holds |
|---|---|
| `vehicle_spec` | the Master: one row per parameter, with its freeze state |
| `tool_state` | each tool's own inputs, one JSON record per tool, saved as you type |
| `tool_outputs` | contributed results |
| `change_log` | every Vehicle Spec change: who, old → new, when, why |
| `spec_snapshots` | saved states of all of the above, to compare and restore |

### 2.2 What every calculator does
1. Reads its shared values and the team's saved inputs.
2. Runs one pure function: inputs + shared values → results.
3. Shows the results and charts, and saves the inputs a moment after you stop typing.
4. **Save to car** writes its results to `tool_outputs`. It asks first when the numbers
   are still the page's examples, or when a blank would replace a published value.
5. After that, it says when **the team still sees older numbers** than the page shows.
6. A contributed result is marked **out of date** wherever it is shown (Home, report,
   setup sheet, readiness) once a number it was worked out from has changed since.

Mass budget and the Tyre page's `.tir` reader write into Vehicle Spec itself.

### 2.3 Vehicle Spec parameters
Shipped blank; the team fills in the real car. "Typical" is for orientation, not a target.

| key | parameter | unit | comes from | typical |
|---|---|---|---|---|
| `mass_total` | Total mass with driver (m) | kg | Mass budget | 230–300 |
| `mass_frac_front` | Front mass fraction (ff) | – | Mass budget | 0.45–0.50 |
| `cog_height` | CoG height (h) | mm | Mass budget | 250–320 |
| `yaw_inertia` | Yaw inertia (Izz) | kg·m² | Mass budget | — |
| `unsprung_corner` | Unsprung mass per corner | kg | VD | 8–14 |
| `wheelbase` | Wheelbase (L) | mm | typed | 1530–1600 (≥ 1525 rule) |
| `track_front`, `track_rear` | Tracks (tf, tr) | mm | typed | 1200–1300, 1180–1280 |
| `avg_track` | Average track | mm | (tf + tr)/2 | — |
| `ride_height` | Ride height | mm | typed | 30–50 |
| `mu_lat_peak` | Peak lateral μ | – | Tyre | 1.4–1.7 (belt ≠ track) |
| `mu_long_peak` | Peak longitudinal μ | – | Tyre | 1.4–1.7 (belt ≠ track) |
| `corner_stiffness` | Cornering stiffness, one tyre (Cα) | N/deg | Tyre | — |
| `slip_peak` | Peak slip angle | deg | Tyre | 6–10 |
| `rolling_radius` | Loaded rolling radius (Re) | mm | Tyre | 220–235 (13") |
| `tyre_vert_stiffness` | Tyre vertical stiffness (Kt) | N/mm | Tyre | 90–130 |
| `accel_lat_target`, `accel_brake_target` | Target lateral, braking g | g | target | 1.4–1.8, 1.3–1.8 |
| `roll_grad_target` | Roll gradient target | deg/g | target | 1.0–1.5 |
| `ride_freq_front`, `ride_freq_rear` | Ride frequencies | Hz | target | 2.3–2.9, 2.5–3.1 |
| `tlltd_front` | **Target** front share of lateral load transfer | – | VD | 0.45–0.55 |
| `motion_ratio` | Motion ratio, spring travel ÷ wheel travel (MR) | – | VD | — |
| `rear_rc_height` | Rear roll-centre height | mm | Geometry (rear corner) | 40–60 |
| `restrictor_dia` | Intake restrictor Ø | mm | rules | 20 petrol / 19 E85 |
| `weight`, `axle_load_front`, `axle_load_rear` | W = m·g, W·ff, W·(1 − ff) | N | computed | — |
| `engine_selected`, `wheel_selected`, `damper_selected`, `diff_selected` | Chosen parts | text | typed | — |

While `mu_long_peak` is blank, traction and brakes use `mu_lat_peak`.

### 2.4 Contributed results (tool → key)
- **Downforce, drag & performance:** `cl_a`, `cd_a`
- **Aero balance:** `aero_balance_front` (wings alone), `aero_balance_tyres` (with the drag)
- **Drivetrain & traction:** `engine_peak_power`, `final_drive`, `max_wheel_torque`
- **Cooling analysis:** `coolant_margin_endurance`, `coolant_margin`, `heat_rejection_kw`,
  `radiator_area`
- **Power budget:** `battery_mass`, `total_current_draw` · **DAQ:** `bus_utilisation`
- **Cockpit studio:** `driver_mass`, `driver_cog_height`, `seat_back_angle`
- **Twist test:** `torsional_stiffness` · **Component-mass tracker:** `chassis_mass_built`
- **Geometry (front corner):** `rc_height_static`, `rc_migration`, `camber_gain_bump`,
  `scrub_radius`, `kingpin_distance`
- **Springs:** `spring_rate_front/rear`, `roll_stiff_springs_front/rear`,
  `roll_gradient`, `roll_gradient_dampers`
- **Balance:** `understeer_gradient`, `static_margin`, `roll_stiff_front/rear`,
  `arb_front_needed` · **Load transfer:** `tlltd_achieved`
- **Brakes:** `brake_torque_front/rear`, `achieved_front_bias`
- **Suspension loads:** `pushrod_force_front/rear`, `anti_pct_front/rear`
- **Steering:** `ackermann_split`, `steering_wheel_torque`, `rack_force`
- **Lap sim:** `lap_time_s`, `lap_avg_speed`, `lap_power_share`, `endurance_fuel_l`

### 2.5 Which boxes are linked
Once the shared value exists, these boxes show it instead of taking a typed number.
*Follow* = a typed number wins.

| Tool | Box ← source |
|---|---|
| Springs | target frequencies ← `ride_freq_*`; unsprung mass, motion ratio ← Vehicle Spec (*follow*); front RC ← `rc_height_static`; rear RC ← `rear_rc_height` |
| Balance | spring roll stiffness ← `roll_stiff_springs_*`; target share ← `tlltd_front` |
| Load transfer | RC heights as in Springs; axle roll stiffness ← `roll_stiff_front/rear`; unsprung CG height ← `rolling_radius` (*follow*) |
| Steering, effort | kingpin distance ← `kingpin_distance`; scrub ← `scrub_radius` |
| g–g, grip budget | μ ← `mu_lat_peak`, `mu_long_peak`; Cl·A ← `cl_a` |
| Lap sim | μ, Cl·A, Cd·A ← `cd_a`, power ← `engine_peak_power` |
| Aero balance | Cd·A ← `cd_a` |
| Gear speed, Cooling | final drive ← `final_drive`; Cooling's tyre Ø = 2 × `rolling_radius`; its average lap ← `lap_power_share`, `lap_avg_speed` |
| Restrictor | Ø ← `restrictor_dia` |
| Measurement | wheelbase, wheel radius (*follow*), tyre rate, unsprung mass (*follow*) |
| Mass budget | blank Driver row ← `driver_mass`, `driver_cog_height`; blank Battery row ← `battery_mass` |

---

## Part 3 — The recommended order

| # | Stage | Gate | Tool | Needs first | Produces |
|---|---|---|---|---|---|
| 1 | Set performance targets | G0 | Lap sim `/lapsim`, then Vehicle Spec | nothing | target g, ride frequencies, roll gradient |
| 2 | Fix mass targets | G0 | Mass budget `/massbudget` | targets | mass, front fraction, CoG height, yaw inertia |
| 3 | Choose the tyre | G1 | Tyre `/tyre` | mass | μ, Cα, radius, vertical stiffness |
| 4 | Set the footprint | G2 | Vehicle Spec | tyre | tracks and wheelbase, then freeze |
| 5 | Design the kinematics | G3 | Geometry `/geometry` | footprint | hardpoints, RC heights, camber, scrub |
| 6 | Size springs & bars | G5 | Springs `/springs`, then Balance `/balance` | kinematics, motion ratio | spring and bar rates, roll gradient, load-transfer share |
| 7 | Choose dampers | G5 | Springs `/springs` | springs | damper rates |
| 8 | Instrument it | G5 | DAQ `/electronics#daq` | architecture | channel plan |
| 9 | Validate & correlate | G8 | Validation `/report#validation`, `/gg`, `/daq`, `/measurement` | the built car | measured values, next iteration |

**The chain that has to be contributed in order:** Geometry (front corner) → write the
rear roll-centre height to Vehicle Spec → **Springs → Balance → Load transfer**. Each
reads what the one before it contributed.

Other chains:
- Mass budget → everything (loads, brakes, springs, balance, traction, g–g, aero).
- Tyre → traction, brakes, balance, g–g, lap sim.
- Aero `cl_a`, `cd_a` and Drivetrain `engine_peak_power` → lap sim.
- Drivetrain `final_drive` → gear speed and cooling. Lap sim (average power and speed) → cooling.
- Cockpit studio and Power budget → the Driver and Battery rows of the mass budget.

---

## Part 4 — Every calculator

> `g = 9.81 m/s²`, `v[m/s] = km/h ÷ 3.6`. **Reads** = shared values. Numbers in brackets
> are the page's example values, not the car's. **→** = contributed.

### 4.1 Downforce, drag & performance (`/aerodynamics#aero`, `aero`)
- **Reads** `mass_total`, `mu_lat_peak`. **Inputs** Cl·A (0.8 m²), Cd·A (0.6 m²),
  ρ (1.18 kg/m³), corner radius R (9.125 m, skidpad centreline).
- At 40/60/80/100/120 km/h: `q = ½ρv²`; `downforce = q·ClA`; `drag = q·CdA`;
  `% of weight = downforce/(m·g)·100`; `drag power = q·CdA·v` (W); `L/D = ClA/CdA`.
- Corner of radius R: `V0 = √(μ·g·R)` without aero;
  `V = √[μ·m·g/(m/R − μ·½ρ·ClA)]` with aero; `lap = 2πR/V`; `ay = V²/R`.
  If `m/R ≤ μ·½ρ·ClA` the page says "downforce-limited" instead of a number.
- This is also the skidpad calculator.

### 4.2 Aero balance / CoP / axle loads (`/aerodynamics#aerobalance`, `aero_balance_elements`)
- **Reads** `wheelbase` (l), `mass_total`, `mass_frac_front`, `cd_a`. **Inputs** speed
  (80 km/h), ρ (1.18), drag centre height (400 mm); per element (front wing, floor, rear
  wing, other): Cl·Aᵢ and position xᵢ in mm behind the front axle.
- `Fᵢ = q·ClAᵢ`; `Nr,aero = ΣFᵢxᵢ/l`; `Nf,aero = ΣFᵢ − Nr,aero`;
  `front share, wings alone = Nf,aero/ΣFᵢ`; `x_cp = ΣFᵢxᵢ/ΣFᵢ`.
- The drag acts up high and lifts the nose: `ΔN = F_drag·h_drag/l`;
  **front share at the tyres** `= (Nf,aero − ΔN)/ΣFᵢ`. Use this one for balance and setup;
  wings alone is for placing the wings.
- Axle loads: `Nf = m·g·ff + Nf,aero − ΔN`; `Nr = m·g·(1 − ff) + Nr,aero + ΔN`.

### 4.3 CFD mesh y+ (`/aerodynamics#mesh`)
- **Inputs** ρ (1.225), U (20 m/s), L (2.9 m), μ_air (1.789e-5 Pa·s), target y+ (1).
- `Re = ρUL/μ`; `Cf = 0.058·Re^−0.2`; `τw = Cf·½ρU²`; `u* = √(τw/ρ)`;
  `y = y⁺μ/(ρu*)`; first layer `= 2y`; `δ = 0.37·L·Re^−0.2`.

### 4.4 Drivetrain & traction (`/powertrain#traction`, `pt_traction`)
- **Reads** `rolling_radius`, `axle_load_rear`, `mu_long_peak` (else `mu_lat_peak`),
  `mass_total`. **Inputs** peak torque (35.3 N·m), peak power (32 kW), its rpm (9500),
  primary (3), 1st gear (2.5), final drive (3), efficiency (0.9).
- `drive torque = torque·primary·1st·final·η`, both rear wheels together;
  `tractive force = drive torque/(Re/1000)`; `traction limit = μ·rear axle load` (static);
  `launch = min(tractive, limit)/(m·g)` in g.

### 4.5 Cooling (`/powertrain#cooling-data`, `/powertrain#cooling`, `cool_data`, `pt_cooling`)
- **Data tool:** dyno table (rpm, kW, N·m; CSV) and pump curve. **Analysis tool:** the core's
  measurements, outside and limit temperature, fan, engine heat, gears.
- Method: heat into the coolant `P·(1/η − 1)·f` (about 1 kW per kW of engine power); radiator by
  the **NTU-effectiveness method** with a louvred-fin correlation; the coolant settles where heat in
  = heat out: `T_hot = T_air + Q/(ε·C_min)`. The fan works around its trigger temperature.
- `T_hot` is the **hottest** coolant, leaving the engine. Two cases: an **average endurance lap**
  (engine power and speed from the Lap sim), which has to stay below the limit with margin, and
  **full power held**, which shows the reserve.
- **Air speed at the core ÷ car speed** decides most of the result and is the least certain input:
  0.2–0.45 is usual behind a duct. Measure it.
- Sources and what changed from the original tool: TOOL_SPECS, *Cooling*.

### 4.6 Gear speed · Intake restrictor (`/powertrain`, `pt_gearspeed`, `pt_restrictor`)
- `wheel rpm = rpm/(primary·gear·final)`; `speed = wheel rpm·2π·(Re/1000)/60·3.6`.
- Choked flow (γ = 1.4, R = 287): `ṁ = Cd·A·p0·√(γ/(R·T0)·(2/(γ+1))^((γ+1)/(γ−1)))`;
  `power ceiling = ṁ/AFR·LHV·thermal efficiency`. Inputs Ø (20 mm), Cd (0.95), 101.3 kPa,
  298 K, AFR (14.7), LHV (44 MJ/kg), efficiency (0.3).

### 4.7 Power budget (`/electronics#power`, `elec_power`)
- **Inputs** in A: ECU + sensors (3), fuel pump (5), fan (8), DAQ (2), dash + lights (2),
  ignition (6), stator output (22.1), main fuse (150); battery mass (4 kg).
- `total = Σ loads`; `margin = stator − total`, keep it positive.

### 4.8 DAQ & telemetry (`/electronics#daq`)
- An editable channel plan (CSV): sensor, quantity, rate, bytes, what it validates.
- `bus load = Σ rate·bytes·8·quantity` (bit/s); `utilisation = load/capacity·100`, keep it
  under 60–70 %.

### 4.9 Battery sizing · Wire voltage drop · Wiring list (`/electronics`)
- `Ah = load·(min/60)/(DoD/100)`; `Wh = Ah·V`.
- `R = 1.724e-8·2·length/area`; `drop = I·R`; keep it under 3 % of the system voltage.
- The wiring list is an editable table with a colour key, not a calculation.

### 4.10 Impact forces · Tube stress (`/chassis#impact`, `/chassis#tube`)
- `F = m·n·g` with n front (20), rear (10), side (10): design assumptions, not rules.
- `area = π/4·(OD² − (OD − 2·wall)²)`; `stress = force/area`; `FoS = yield/stress`,
  target ≥ 1.5. Inputs force (1455 N), OD (25 mm), wall (2 mm), yield (435 MPa).

### 4.11 Torsional & relative stiffness (`/chassis#stiffness`, `chassis_stiffness`)
- Twist test: `T = F·d`; `θ = atan((δ1 + δ2)/1000/d)`; `K = T/θ` (N·m/deg).
- `1/K_sus = 1/Kf + 1/Kr`; `1/K_vehicle = 1/Kf + 1/Kr + 1/K_chassis`;
  `K_relative = K_chassis/K_sus·100 %`.

### 4.12 Component-mass tracker (`/chassis#mass`, `chassis_mass`)
- 14 corner parts: `CAD total = unit·quantity`; `Δ = weighed − CAD total`. A part not weighed
  yet stays out of the totals, and the page counts how many are done.
- It covers corner parts, not the frame, so it is not linked to a mass budget row.

### 4.13 Tube buckling · Bolted joint (`/chassis`)
- `I = π/64·(OD⁴ − ID⁴)`; `Pcr = π²EI/(KL)²`.
- `proof load = At·proof strength`; `clamp = 0.75·proof load`; `torque = K·d·clamp`.

### 4.14 Ergonomics (`/ergonomics`, `erg_studio`, `erg_drivers`)
- **Cockpit studio:** side view with the rulebook template (Percy) and the team's drivers,
  against FSAE, FS UK, FS Japan or FS China rules. Checks helmet clearance, belt angles,
  head restraint and reach; imports STL, exports DXF.
- **Driver CoG** is an estimate from body-segment tables (Winter, Table 4.1).
- **Roster:** 11 measurements per driver; missing ones are estimated from height and marked.
- **Checklist:** fit and egress under 5 s, ticked by hand.

### 4.15 Mass budget (`/massbudget`)
- Per component: mass, x (mm behind the front axle), y (mm right of centre), z (mm above
  ground), sprung or unsprung, and optionally its own yaw inertia.
- `m = Σmᵢ`; `x_cg = Σmᵢxᵢ/m` (same for y, z); `ff = 1 − x_cg/L`;
  `Izz = Σ[Izzᵢ + mᵢ((xᵢ − x_cg)² + (yᵢ − y_cg)²)]` with lengths in m.
- **Save to car** writes `mass_total`, `mass_frac_front`, `cog_height` and `yaw_inertia` into
  Vehicle Spec, and first lists rows with no mass or no position.

### 4.16 Tyre (`/tyre`)
- Reads a Pacejka `.tir` in the browser and offers its values for Vehicle Spec:
  `μy = PDY1 + PDY2·dfz`, `dfz = (Fz − FNOMIN)/FNOMIN`;
  `Kyα = PKY1·FNOMIN·sin(2·atan(Fz/(PKY2·FNOMIN)))`; vertical stiffness; radius (unloaded, or
  0.97 × that).
- Also: toolset download, shared fit results, reference table.
- **Rig grip is not track grip.** Keep that caveat wherever tyre numbers are used.

### 4.17 Suspension geometry (`/geometry`, `geometry`)
- **Front and rear corner**, chosen with a switch. Inputs per corner: x, y, z of lower inner
  pivot, upper inner pivot, lower ball joint, upper ball joint, wheel centre, contact patch.
- Front-view model: the lower arm rotates about its inner pivot; the upper ball joint follows
  from the arm and upright lengths; the wheel moves with the upright.
  `IC` = where the two arm lines meet; `RC` = where the line contact patch → IC crosses the
  centreline; camber = upright rotation; plus KPI, caster, trail, scrub and VSAL.
- **Generate from targets** builds hardpoints from RC height, VSAL, scrub, KPI, caster, trail
  and arm lengths (ported from `Suspension_Geometry.xlsx`).
- `% anti = share·tan(θ_svsa)·L/h·100`.
- **Save to car** always sends the **front** corner. The rear RC height goes to Vehicle Spec
  with its own button. Full 3D kinematics stays in ADAMS.
- The page also holds the kinematic target sheet (`/geometry#setup`).

### 4.18 Springs & dampers (`/springs`, `springs`)
- **Reads** mass, ff, h, tracks, `tyre_vert_stiffness` (Kt), `rolling_radius`. **Inputs** per
  axle: target frequency (2.6 / 2.8 Hz), unsprung mass (12 kg), motion ratio (0.9), chosen
  spring, bump and droop travel, damping ratio (0.65), RC height (30 / 45 mm).
- Per corner: `m_s = m·ff/2 − unsprung`; ride rate `Kr = (2πf)²·m_s`; wheel rate with the tyre
  in series `Kw = Kr·Kt/(Kt − Kr)`; spring rate `Ks = Kw/MR²`; spring travel
  `= (bump + droop)·MR`; `Cc = 2√(Kw·m_s)`; damper rate `= ζ·Cc`.
- Chosen spring: `Kw' = Ks·MR²`, `Kr' = Kw'·Kt/(Kw' + Kt)`, `f' = √(Kr'/m_s)/2π`.
- **Motion ratio from the rocker:** `rocker ratio = L_d·cosθ_d/(L_p·cosθ_p)` is damper travel
  per **pushrod** travel. `MR = rocker ratio × pushrod travel per wheel travel` (about 0.6–0.8).
- **Roll:** the tyres squash too, so the car rolls on its ride rate: `Kφ = ½·Kr·t²` per axle.
  The sprung mass has its own, higher CG:
  `h_s = (m·h − Σunsprung·h_u)/m_s`; roll axis under it
  `h_RA = z_f + (z_r − z_f)·(1 − front share of the sprung mass)`;
  **`roll gradient = m_s·g·(h_s − h_RA)/ΣKφ`** in deg/g, without anti-roll bars.
- `roll_gradient_dampers` is the part a log can see, without the tyre squash.
- `roll_stiff_springs` = `½·Kw·t²`, at the wheel and before the tyre: what Balance needs.

### 4.19 Balance (`/balance`, `balance`)
- **Reads** mass, ff, L, `corner_stiffness`, `tyre_vert_stiffness`, tracks. **Inputs** axle
  cornering stiffness (starts at 2 × Cα), spring roll stiffness, bar stiffness, target share.
- `K = Wf/Cαf − Wr/Cαr` (deg/g): above 0 understeer, below 0 oversteer;
  `static margin = Cαr/(Cαf + Cαr) − (1 − ff)`;
  characteristic speed `√(57.3·L·g/K)`, critical speed `√(−57.3·L·g/K)`;
  yaw gain `(V/L)/(1 + (K/57.3)·V²/(gL))`.
- Axle roll stiffness: spring and bar side by side, then the tyre in series:
  `K_axle = 1/(1/(K_spring + K_bar) + 1/K_tyre)`, `K_tyre = ½·Kt·t²`.
  The front bar needed for the target share follows by solving that backwards.
- With equal axle stiffnesses K only reflects weight distribution, so enter the axles' real
  stiffnesses to judge balance.

### 4.20 Load transfer (`/balance#loadtransfer`, `vd_loadtransfer`)
- Per axle, at lateral `ay`: geometric `W_s,axle·ay·z_RC/t`; elastic
  `W_s·ay·(h_s − h_RA)·(K_axle/ΣK)/t`; unsprung `W_u,axle·ay·h_u/t`. Their sum is the axle's
  transfer.
- `achieved front share = ΔW_front/(ΔW_front + ΔW_rear)` → `tlltd_achieved`, compared with the
  target `tlltd_front`.

### 4.21 Brakes (`/brakes`, `brakes`): Sizing · Bias sweep · Advanced
- **Reads** ff, h, L, μ (longitudinal, else lateral), Re, m. **Inputs** per axle: pedal force
  (400 N) and ratio (5), master cylinder bore (15.875 mm), circuits (2), caliper bore (25 mm),
  pistons (2 / 1), pad μ (0.45), rotor OD (180 mm), pad depth (27 mm); target decel.
- `pushrod = pedal·ratio`; `p = pushrod/(A_mc·circuits)`; `clamp = p·A_caliper·pistons`;
  `friction = 2·clamp·μ_pad`; `r_eff = ⅔·(Ro³ − Ri³)/(Ro² − Ri²)`;
  `torque per wheel = friction·r_eff`; `achieved bias = Tf/(Tf + Tr)`.
- Ideal bias at decel a: `ff + a·h/L` (Olley optimum: a = μ). Required torque per front wheel
  `= W·a·bias·Re/2`; the page also suggests a master cylinder bore.
- **Advanced** (needs the team's own longitudinal tyre fit): Magic Formula
  `Fx = D·sin(C·atan(Bκ − E(Bκ − atan Bκ)))`; the front locks at
  `a = μ·ff/(bias − μ·h/L)`, the rear at `a = μ(1 − ff)/((1 − bias) + μ·h/L)`; one-stop rotor
  heating `ΔT = ½m(v1² − v2²)/(rotors·mass·cp)`.

### 4.22 Suspension loads (`/vehicle-dynamics#loads`, `vd_loads`)
- **Inputs** per axle: dynamic factor (3), downforce (50 N), pushrod angle to horizontal (45°),
  side-view swing-arm angle (8° / 6°), anti share (0.65 / 1).
- `static corner = m·g·ff/2` (rear 1 − ff); `max vertical = static·factor + downforce`;
  `pushrod force = max vertical/sin(angle)`; `% anti = share·tan(θ)·L/h·100`.

### 4.23 Steering (`/vehicle-dynamics#steering`, `vd_steering`, `vd_steereffort`)
- **Ackermann split** `= atan(L/(R − t/2)) − atan(L/(R + t/2))`, where t is the **distance between
  the steering axes at the ground** (kingpin distance), or the front track while that is blank.
- **Pinion:** `module = d/N`; pitch `π·m`; base Ø `d·cos20°`; addendum `0.8m`; dedendum `m`;
  tooth `1.5708m`; rack travel per turn `π·d`. The sweep repeats this for 15–25 teeth.
- **Effort** per front tyre at peak grip: `Fy = μ·(front axle load/2)`;
  `M = Fy·(Re·sin(caster) + pneumatic trail) + scrub·Fx`; `rack force = 2M/arm`;
  `wheel torque = 2M/(ratio·efficiency)`.

### 4.24 g–g diagram and grip budget (`/gg`, `gg`, `ev_grip`)
- `k(v) = (W + ½ρv²·ClA)/W`; ellipse `(ax/μx)² + (ay/μy)² = 1` scaled by k, cut at the launch g
  and the braking g (0 = limited by grip only).
- **Grip budget:** `used = √(ax² + ay²)`; `% of circle = used/μ·100`; `margin = μ − used`. No aero.

### 4.25 Lap-time simulator and 75 m (`/lapsim`, `lapsim`, `ev_accel`)
- A track of straights and corners (CSV). Corner speed is grip-limited with aero; then a forward
  pass (the lower of launch g, grip and `P/(m·v)`, minus drag) and a backward braking pass.
- Results: lap time, top, minimum and average speed, endurance time and fuel.
- A point mass on steady grip: good for comparing choices, not for predicting a stopwatch time.
- **75 m estimate:** `t = √(2·75/a)`; `trap speed = a·t`, at one constant acceleration.

### 4.26 Measurement (`/measurement`)
- **CoG tilt test:** `h = ΔW·L/(W·tanθ) + wheel radius`.
- **Corner weights:** front %, left %, cross % `= (FR + RL)/total`.
- **Quarter car:** `k = ks·kt/(ks + kt)`; ride `√(k/m_s)/2π`; wheel hop `√((ks + kt)/m_u)/2π`.
- **Yaw inertia, trifilar pendulum:** `Izz = m·g·r²·T²/(4π²·wire length)`.

### 4.27 DAQ log interpretation (`/daq`)
Reads a CSV log (template on the page) and compares it with the design values:
- **Understeer gradient:** slope of (road-wheel steer − Ackermann angle) against lateral g.
- **Roll gradient:** slope of the front roll angle against lateral g; wheel travel = damper
  travel ÷ motion ratio. Compared with `roll_gradient_dampers`.
- **Brake bias:** the sensors read pressure, so it is converted to **torque** with the brake
  hardware before it is compared.
- Drive slip, tyre temperature spread, damper speed histogram.

### 4.28 Cost report and Budget (`/cost`, `/budget`)
- **Cost:** FSAE-J parts list and per-part analysis (materials, processes, fasteners, tooling) on
  the bundled 2026 tables. It starts empty: load the parts list with **↑ CSV**. The list lives
  behind the login and is not in the public files.
- **Budget:** planned against actual per team; amber from 90 %, red from 100 %.

---

## Part 5 — The coupling map (handbook Table H-1)

"If you change X → direct effect → knock-ons." Read before committing a change. On the site it is at the bottom of Coupling & sensitivity.
When a **frozen** Master value is edited, the matching knock-on note is shown in
the change-reason prompt.

| Change | Direct effect | Knock-ons |
|---|---|---|
| Lower CoG height | Less lateral & longitudinal load transfer | More total grip; less dive/squat/roll — usually all-positive. |
| Wider track | Less lateral load transfer | More grip; but more drag, worse packaging, line changes. |
| Longer wheelbase | Less longitudinal transfer; more stable | Heavier; larger turning radius; packaging/line changes. |
| Lighter unsprung mass | Better bump following; less yaw inertia | Steadier contact-patch load → more grip AND quicker direction change (two gains). |
| Stiffer front ARB | More front roll stiffness | Higher front TLLTD → more understeer; lazier yaw. |
| Stiffer rear ARB | More rear roll stiffness | Higher rear TLLTD → more oversteer; watch snap. |
| Stiffer springs (both) | Less roll & ride motion | LESS mechanical grip on bumps; harsher ride. |
| Higher roll centre | More geometric transfer; less roll | Jacking risk, harshness, mid-corner shift if RC migrates. |
| More static negative camber | Better grip in hard corners | Worse braking/traction grip, inner-edge overheating, wear. |
| More caster | More self-centring & corner camber | Heavier steering, fatigue; more dynamic camber. |
| More front Ackermann | Less inside-tyre scrub at low speed | Can be wrong at high load — tie to tyre data. |
| More rebound damping | Better settle control | Car can jack down over bumps → lost travel/grip. |
| Higher tyre pressure | Sharper response, less rolling drag | Smaller patch, centre overheats, peak grip can drop. |
| More front brake bias | Later front lock-up margin | Rear can lock first if over-shifted. |
| More downforce | More grip at speed | More drag; balance shifts with speed; needs stiffer springs. |

**Per-parameter knock-on prompts** (shown when editing a frozen Master key) exist
for: `cog_height, track_front, track_rear, wheelbase, mass_total,
mass_frac_front, unsprung_corner, mu_lat_peak, tlltd_front, ride_freq_front,
ride_freq_rear, motion_ratio, rolling_radius, corner_stiffness`.

---

## Part 6 — Validation, gates and change control

### 6.1 Validation (`/report#validation`)

| Metric | Target | Compare | Achieved |
|---|---|---|---|
| Roll gradient | `roll_grad_target` | ≈ | `roll_gradient` |
| Front TLLTD | `tlltd_front` | ≈ | `tlltd_achieved` |
| Understeer gradient | 0 | ≥ | `understeer_gradient` |
| Camber gain per 10 mm bump | 0.5 deg | ≤ | `camber_gain_bump` |
| RC migration over travel | 60 mm | ≤ | `rc_migration` |
| Torsional stiffness | 1600 N·m/deg | ≥ | `torsional_stiffness` |
| CAN bus utilisation | 70 % | ≤ | `bus_utilisation` |

Spring rates, brake bias and static RC height are listed without a target.

### 6.2 Gates and freezing
- Gates **G0–G9**: open, in review or signed off. Signing off is for **leads**.
- A parameter can be **frozen at a gate**. After that only a lead can change it, and only with a
  reason. The page first shows what else the change moves (Part 5).
- **Every** Vehicle Spec change is written to the **Change Log** by the database.

### 6.3 Roles
Lead, member or viewer, set on **Programme → Team & roles**. Leads sign off gates, freeze, and edit frozen
values; everything else is open to members. A **viewer** reads everything and changes nothing
(migration `0017`): numbers typed into a tool stay on their own screen. While nobody is a lead, everyone has lead rights.

---

## Part 7 — Platform features

- **Live updates.** A changed shared number reaches open pages within seconds; the page recomputes
  and names the number that moved.
- **Two people in one tool.** The second save is stopped, and the page offers "Load theirs" or
  "Keep mine". Nothing is overwritten silently.
- **Offline.** After one visit the whole site opens without a signal, on the numbers this device last
  loaded, with their age. Tool inputs are held and saved on reconnect. Vehicle Spec changes are
  refused offline.
- **Snapshots** (`/snapshots`). A copy of Vehicle Spec, contributed results, every tool's inputs, and
  the gates, task map, tyre results and resource lists. Compare one with today; restore single
  values or a tool's inputs. **One is taken automatically each week** when somebody opens Home.
  Uploaded files are not in it.
- **Design report** (`/report`). One printable document: car, results per team, validation, gates,
  what is still open, change history.
- **Coupling & sensitivity** (`/sensitivity`). Change one parameter in thought and see which results
  move, with the real formulas and the team's inputs. Covers brakes, loads, steering, steering
  effort, traction, aero, springs and load transfer. Writes nothing.
- **Design Readiness** (`/readiness`). One team at a time, each component folded: which numbers it
  needs, who owns it and whether they exist. Adding, CSV and reset are under *Edit the board*. A result stays amber while the parameters behind it are unfrozen or it is out of date.
- **Range hints.** A value outside the typical range is underlined with a note, never blocked.

### 7.1 Task Map (`/taskmap`)

The car programme as a directed graph: **13 buckets** (subteams) × **10 phases**,
**109 activities**, **385 hand-offs**, seeded from the authored programme map
(`public/data/taskmap-seed.json`, migration 0013 for the tables).

Each activity carries live state — status (not started / in progress / blocked /
done), percent, an assignee from the member roster, notes, and an optional deep
link to the workspace tool it is done in — which is what lets the graph answer
questions a plan on a wall cannot:

- **Unblocked now**: not done, and every forward hand-off it needs is delivered.
- **Blocked by**: the named upstream activities and the specific hand-off missing.
- **Bottlenecks**: how much unfinished programme each activity is holding up.
- **Progress** per phase and per subteam, with the phase strip optionally showing
  a real gate's sign-off state (lead-only phase → gate mapping).

Two edge kinds, and the distinction matters:
- a normal edge is a prerequisite;
- an **`is_feedback`** edge is a deliberate loop-back (test data informing next
  year's concept, FEA sending a part back to detail design). The map exists to
  show these, so they are **never** prerequisites — otherwise the graph deadlocks.

**Co-design pairs.** Four pairs in the seeded programme each hand something to the
other: aero targets ↔ mass budget, nose cone ↔ impact-attenuator envelope,
logger inputs ↔ channel list, purchase requests ↔ approvals. Both directions are
real, so neither can go first; they are reported as "settle these together" and
excluded from blocking. A forward cycle **longer** than a pair is a genuine
planning bug and is flagged as one.

Views: Map (phase columns × subteam lanes with drawn hand-offs, filters, and
direct-or-full-chain highlighting) · Start now · Loops · Hand-off matrix ·
Register (+CSV) · Manage (seed fill/reset, add activity, add hand-off, phase →
gate). Live via Realtime; deep-linkable as `/taskmap#VD7`.

Graph logic lives in `src/lib/calc/taskmap.ts` (pure, 19 tests, including
integrity tests against the shipped seed) and data access in
`src/lib/taskmap-store.ts`.

---

## Part 8 — Conventions

- Lengths are in **mm**, rates in **N/mm** on the page, SI inside the formulas.
- Angles are typed in degrees.
- Non-finite or missing shows "—".
- Where a formula differs from the original workbook, the reason is in the comment at the top of its
  file in `src/lib/calc/`. The differences: tyre in series and sprung-mass CG in the roll gradient;
  kingpin distance instead of the track for Ackermann; longitudinal μ for traction and brakes;
  drag included in the aero share at the tyres; the radiator model in Cooling.

---

## Part 9 — Building guides and practice walkthroughs from this file

1. **Pick a spine.** Part 3's order, or one team's tools.
2. **Set goal numbers first**, from the typical column: say 250 kg, ff 0.47, CoG 300 mm, μ 1.5, ride
   2.6 / 2.8 Hz, roll gradient 1.2 deg/g.
3. **One tool at a time:** where to go, which shared values must exist already, what to type, the
   formula, and the result to expect. Say when to press **Save to car**.
4. **Follow the real data flow** (Parts 2.5 and 3). The next tool is one that reads what was just
   contributed.
5. **Make it checkable.** Work out the expected answer, then say what it means.
6. **Teach the couplings** with Part 5.
7. **Stay honest.** Only formulas and keys from this file; keep the tyre caveat; don't practise on the
   live site without a snapshot, because inputs are shared with the whole team.

### Worked example
> **Goal:** mild understeer on a 250 kg, 47 % front car with a 1550 mm wheelbase.
> 1. **Mass budget:** enter masses and positions until the total is about 250 kg, front fraction 0.47,
>    CoG 300 mm, then contribute.
> 2. **Vehicle Spec:** wheelbase 1550 mm; cornering stiffness 1100 N/deg (one tyre).
> 3. **Balance:** both axles start at 2200 N/deg.
>    `K = 250·9.81·0.47/2200 − 250·9.81·0.53/2200 = 0.524 − 0.591 ≈ −0.067 deg/g`: slight oversteer.
> 4. K rises when the rear axle is stiffer in cornering or the front axle softer (more front roll
>    stiffness does the second). With 2100 front and 2300 rear:
>    `K = 0.549 − 0.565 ≈ −0.016`, about neutral. With 2000 and 2300: `K = 0.576 − 0.565 ≈ +0.011`.
