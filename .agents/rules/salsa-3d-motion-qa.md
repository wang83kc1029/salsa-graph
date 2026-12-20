---
description: Strict biomechanical, physical, anti-flicker IK, collision-safety, and NY On2 Salsa dance technique QA rules for inspecting, editing, and verifying 3D motion trajectories in salsa-graph.
---

# Salsa On2 3D Motion & Biomechanics QA Rules (`salsa-graph`)

Whenever you **analyze, design, modify, or debug** any 3D dance motion, footwork, hand trajectory, arm IK, pose layout, or move definition in `web/template.html` or `data/*.yaml`, you MUST enforce every physical invariant, dance-technique requirement, quantitative gate, and verification step below. **Never rely on intuition alone — always simulate numerically across all variants AND visually inspect rendered multi-angle frames before claiming success.**

---

## 1. Rig Dimensions & Coordinate Reference (`web/template.html`)

Use the exact constants of the 3D rig so every calculation matches what renders on screen:

- **World Axes**:
  - `+X` = slot axis (`L` starts at `x = 0`, `F` starts at `x = +d0`; e.g. `open = 0.66m`, `shadow_rev = 0.56m`, `hammerlock = 0.40m`).
  - `+Y` = vertical (`y = 0` is the dance floor).
  - `+Z` = lateral (`L.right = +Z`, `F.right = -Z` when facing each other along the slot).
- **Half-Bar Normalized Time `u ∈ [0, 1]`** (`1-2-3-[4]` or `5-6-7-[8]`):
  - `u ≈ 0.24–0.25`: Beat 1 / 5 landing
  - `u ≈ 0.48–0.50`: Beat 2 / 6 break / prep landing
  - `u ≈ 0.62–0.75`: Beat 3 / 7 landing / peak spin
  - `u ≈ 0.86–1.00`: Beat 4 / 8 weight-transfer pause & poise (NEVER a 4th/8th step!)
- **Body & Limb Geometry**:
  - `pelvisY ≈ 0.92m`, `chestY ≈ 1.37m`, `headCenterY = 1.62m`, `headR = 0.115m` (`headTop = 1.735m`).
  - `shoulderHalfWidth = 0.19m`, `torsoR = 0.105m` (chest clearance radius ~`0.135m`).
  - `upperArm = 0.325m`, `forearm = 0.315m`, `maxArmReach = 0.640m`, `clampHandReach maxR = 0.630m`.
  - Segment radii: `upperArm = 0.036m`, `forearm = 0.031m`, `hand = 0.038m`, `shoe = 0.036m`.
  - `LEG_SEG = 0.425m` × 2 (`0.850m` total).
- **Shoe & Ball-of-Foot Geometry**:
  - Shoe segment MUST start directly at `leg.end` (the ankle) and end at `toe = leg.end + fwdFoot * 0.11m` (`r = 0.036m`).
  - **NEVER add a negative rear offset behind `leg.end`** (e.g. `leg.end - fwd * 0.035`): the round capsule endcap (`lineCap = 'round'`, `r = 3.6 cm`) ALREADY forms the natural rounded heel; shifting backward creates a ~7 cm protruding ski-tail heel!
  - **Ball of foot (腳球)** sits at `BALL_OFF = 0.075m` ahead of `leg.end` along `fwdFoot`.

---

## 2. Hard Quantitative Safety & Collision Gates (Mandatory Pass Criteria)

Every edited move AND **every valid `(startSt, endSt)` variant** of that move (plus sanity-check neighbors like Left Turns) MUST be sampled at `N = 100` (`Δu = 0.01`, `u = 0.00..1.00`) and pass ALL gates:

| Metric | Pass Gate | Target | Failure Meaning / Common Trap |
| :--- | :--- | :--- | :--- |
| **Body-to-Body Distance** (`L.pos ↔ F.pos` XZ) | **`>= 38.0 cm`** (`>= 36.0 cm` floor for close wrap; `< 30 cm` = FAIL) | `40–46 cm` | Leader surging forward (`extraApproachL` / `isFRTLeader` `C3` surge) on close-ending moves (`d1 < 0.52m`, e.g. Hammerlock) while Follower closes in. |
| **Arm-to-Head Clearance** (all 8 arm segs → `F.head` & `L.head`) | **`>= 14.6 cm`** (`11.5cm skull + 3.1cm forearm`) | `>= 15.0 cm` | `clampHandReach` dragging an overhead hand across Follower's skull when `L ↔ F > 50 cm`, or pelvis relevé lifting skull into arm reach limit. |
| **F Elbow → L Torso / Head** (`FL`, `FR` → `L`) | **`>= 18.0 cm`** (`>= 16.5 cm` only if hand rests on `L` shoulder e.g. `F.R@L.Rsh`; `< 14.5 cm` = FAIL) | `20–26 cm` | Sideways `ㄑ`-shaped chicken-wing elbow flare, or self-head avoidance pushing F's elbow straight forward into Leader's chest. |
| **Dual-Hand Separation** (`L.R ↔ L.L` on crossed/dual turns) | **`>= 14.0 cm`** while both hands lead/cross | `>= 18.0 cm` | Lifting both crossed hands over head simultaneously instead of staggering R-R first, L-L second. |
| **Hold-Orb Lock** (`max(dist(orb, handL), dist(orb, handF))`) | **`< 2.0 cm`** | `0.0 cm` | Floating connection orb or detaching hands mid-transition. |
| **Arm Reach Ratio** (`dist(sh, hand) / 0.640`) | **`<= 0.99`** | `<= 0.95` | Hyper-extended straight arm hits 2-bone IK singularity and loses soft-elbow frame. |
| **Leg Reach Ratio** (`dist(hip, ankle) / 0.850`) | **`<= 0.98`** | `<= 0.95` | Locked straight knees or detached feet. |
| **Combo Seam Continuity** (`carry` handoff `u=1 → u=0`) | **`0.00 cm`** position jump | `0.00 cm` | `endSnap` mismatching actual `u = 1.00` feet/pelvis. |

---

## 3. Anti-Flicker, Anti-Jump & IK Continuity Rules (零閃爍 / 零跳針)

Every 2-bone IK solver (`solve2BoneIK`) can snap 180° in a single frame if its pole vector passes through zero, crosses collinearity with the limb axis, or hits a discontinuous branch. Enforce ALL of the following:

1. **Mandatory Frame-to-Frame Speed Audit (`Δu = 0.01`)**:
   - Compute `spd(u) = |p(u) - p(u - 0.01)| / 0.01` for all 4 elbows (`FL, FR, LL, LR`), all 4 hands, and both ankles.
   - **Hard Gate**: Any elbow spike `> 25 m/u` (single-frame jump `> 25 cm`) is a **FAIL** unless justified by an intentional fast release; normal turns must stay **`< 20 m/u`**, and waist-wraps (e.g. Hammerlock `F.L`) must stay **`< 12 m/u`**.
   - Whenever any spike is detected, print a per-frame trace (`Δu = 0.01`) around the spike window to find the exact discontinuity before patching.
2. **Strictly Non-Singular Pole Vectors (No Zero-Crossings!)**:
   - Never write a pole component that changes sign across `behindW ∈ [0, 1]` or `highW ∈ [0, 1]` (e.g. `fwd = 0.10 - 0.72 * behindW` crosses `0` at `behindW = 0.14` and aligns collinearly with a downward arm, causing a 180° flip!).
   - Keep Follower's `pLow` strictly negative in `fwd` (`-0.42 - 0.45 * behindW`) and strictly same-sign in `right` (`sideSign * (0.14 + 0.16 * behindW)`).
3. **Single-Pass Partner Deflection Only (No Multi-Iteration Opposing Loops!)**:
   - Never run a multi-iteration `for` loop that repeatedly adds an opposing partner-repulsion vector into `pole`. When `|push| ≈ |pole|`, iterative loops create a **hysteresis cliff** (frame `k` flips to `+X`, frame `k+1` fails to flip and snaps back `50 cm` to `-X`).
   - Separate `solveArm` into:
     1. **Self-head clearance** (minimal C2-smooth swivel, up to 4 iterations, smooth onset `dMin < 0.214m`).
     2. **Single-pass partner-torso deflection** (`dP < 0.27m`, downward-dominant away vector).
4. **Zero-Threshold Continuous Orthogonal Projection (No `dotP < -0.15` Step Jumps!)**:
   - Never guard orthogonal projection with a non-zero threshold like `dotP < -0.15 ? sub(v, mul(pole, dotP)) : v` — that creates an instant jump of `0.15` when `dotP` crosses `-0.15`!
   - Always project at **`dotP < 0`**:
     ```js
     const safeAway = dotP < 0 ? V.norm(V.sub(rawAway, V.mul(pole, dotP))) : rawAway;
     ```
     At `dotP = 0`, `mul(pole, 0)` is identically `0`, guaranteeing C0/C2 continuity and mathematically preventing `pole` from ever canceling to zero or flipping 180°.
5. **Never Use Pure Radial Centerline Repulsion**:
   - Never repel an elbow along `normalize([elb.x - L.x, 0, elb.z - L.z])` alone — crossing Leader's centerline flips the vector 180°. Always derive the horizontal away vector from the stable body-to-body axis `normalize(F.pos - L.pos)` blended with a strong downward bias (`[sdx/sLen * 0.58, -0.82, sdz/sLen * 0.58]`) so the elbow tucks down beside Follower's ribs instead of flaring or flipping.
6. **Smooth Unimodal Kinematics**:
   - Use C2-smooth envelopes (`smoother`, `smoothstep`, `sin^p`, Catmull-Rom `evalSplineKeys`).
   - A 360° turn's angular velocity `d(yaw)/du` MUST be **unimodal (single bell peak around Beat 3, `u ≈ 0.68–0.72`)** — NEVER a double-peaked "spin → stall → spin" profile.

---

## 4. Authentic Salsa On2 (Eddie Torres / NY On2) Biomechanics & Technique

Every move MUST obey real human biomechanics and NY On2 partnerwork principles:

### 4.1 Footwork, Strides & Weight Transfer
1. **Strictly 3 Steps per Half-Bar (`1-2-3-[4]` / `5-6-7-[8]`)**:
   - Beat 4 and Beat 8 NEVER take a 4th/8th step. Standing feet remain pinned while the pelvis glides smoothly into balance and the unweighted foot settles into poise.
2. **Basic-Sized Beat 1 & Beat 2 Prep (Follower Right Turn)**:
   - **Beat 1 (Right foot `PA1`)**: Basic-sized forward stride (`~32 cm` in open; `<= 40 cm` in close-ending turns). Anchor `PA1` directly on the Beat 3 pivot spot (`PA1 === PA2`) so Beat 3 has **zero forward step**.
   - **Beat 2 (Left foot `PB1`)**: Basic-sized forward stride (**`+16 cm` ahead of Beat 1 right foot**, NEVER shrunk beside the right foot!), angled toward **2 o'clock diagonal** (`+38° CW`, `localToWorld(bEnd, 0.24, 0, 0.07)`).
   - **Cooperative Closing on Close-Ending Moves (`d0 - d1 > 0.12m`, e.g. Hammerlock)**:
     - Never dump all `26 cm` of closing distance onto Follower's Beat 1 (causes a `58 cm` lunge and makes Beat 2 land beside Beat 1) OR onto Beat 3 (causes a forward lunge during the spin).
     - Share closing via `closeShift`: Leader holds ground on Beats 1–2 (giving Follower room for her 2 o'clock prep) and closes smoothly on Beat 2&–3 (`+18 cm`) into Hammerlock, while Follower closes only `~8 cm` on Beat 1.
3. **True Ball-of-Foot (腳球) Pivot with Relevé — NEVER a Heel Pivot!**:
   - All in-place 360° spins (`isFRTPivot`, `isFLTPivot`) MUST pivot around the **fixed world ball-of-foot point `ballA`** (`BALL_OFF = 0.075m` ahead of `PA2` along `y1`):
     ```js
     const ballA = [PA2[0] + Math.cos(y1) * BALL_OFF, 0, PA2[2] + Math.sin(y1) * BALL_OFF];
     posA = [ballA[0] - Math.cos(yawA) * BALL_OFF, 0, ballA[2] - Math.sin(yawA) * BALL_OFF];
     ```
   - **Hard Gate**: Ball-of-foot horizontal drift across `u = 0.25..1.00` MUST be **`0.00 cm`**!
   - **Relevé Heel Lift**: Lift the ankle/heel smoothly by `~2.4 cm` (`heelLiftA = 0.024 * spinReleveEnv`) during the spin while pitching the shoe so the forefoot stays glued to the floor (`toeY = Math.max(0, leg.end[1] - heelLift)`). Keep pelvis relevé rise gentle (`+4 mm`) so the skull doesn't rise into Leader's reach ceiling.
   - **Compact Free-Foot Collection**: Unweighted left foot lifts slightly (`~3.2 cm`) and orbits tightly beside `ballA` (`radius ~10.5 cm`, slightly back `-0.04`) during the spin to minimize rotational inertia — never swinging wide!
4. **Beat 4 Finishing Poise (Preparing the Next Half-Bar)**:
   - After a 360° Right Turn on `1-2-3`, Follower's next step (Beat 5) is **left foot back-left**.
   - Therefore at Beat 4 (`u = 1.00`), Follower's unweighted left foot MUST finish **behind & left of her standing right foot** (`localToWorld(bEnd, -0.06, 0, -0.12)`, `14 cm` behind `PA2`) — NEVER landing in front of her right foot!
   - Follower's pelvis (`CEnd`) MUST settle **slightly behind her standing right foot** (`localToWorld(bEnd, 0.02, 0, 0.01)`, `~6 cm` behind `PA2`) so her center of gravity is poised to glide back-left on Beat 5.
5. **Spotting (留頭 / 甩頭) & Body Isolation**:
   - On 360°+ turns, Follower spots Leader: head lags torso up to `~-65°` through the first half, whips crisply through `+65° → 0°` on the back half (`u ≈ 0.65–0.76`) to re-acquire Leader. Never leave `fHeadYawOff = 0` on a spin.

### 4.2 Arm Frame, Elbow Discipline & Overhead Lead Mechanics
1. **Follower "Bus-Strap" (搭公車拉拉環) Frame — ZERO `ㄑ` Chicken-Wing Flare!**:
   - When Follower's arm rises to meet Leader's overhead hand (`pHigh`), her **upper arm MUST stay roughly horizontal and tucked inward in front of her chest** (`fwd: +0.92, y: -0.92, right: -0.10 * sideSign`), while her **forearm rises nearly vertically** like holding a bus strap overhead.
   - Follower's **free/unconnected hand** stays compactly tucked near her ribs (`(0.26, 1.24, ±0.06)`), never sticking out sideways toward Leader.
   - **Never let Follower's elbow flare sideways (`ㄑ`)** into Leader's torso or face during turns.
2. **Overhead Halo Lead (手過頭帶動旋轉)**:
   - **Beat 1–2 J-Lead / Prep Cue**: Raise hand smoothly to shoulder/forehead cue height on Beat 1–2 (`u = 0.25–0.48`) before sweeping over the crown.
   - **Compact Crown Halo**: Circle tightly over Follower's own crown (`rFwd = 0.145 / 0.095m`, `rSide = 0.165m`, `y >= fHeadTop + 0.055m`, extra `+0.048m` rear-occiput clearance). Lead Follower's yaw slightly (`+42°` for `F.R`, `+12°` for `F.L` so `F.L` elbow never flares into Leader). Never draw a giant wide lasso out in front of Follower.
   - **Leader Soft-Elbow Arch**: Leader's `pHigh` opens gently outward (`right: +1.10 * sideSign, y: +0.48`) and Leader gently angles his leading shoulder (`±14°–18°`) so his arm reaches comfortably over Follower's crown without straight-arm saturation.
3. **Crossed / Dual-Hand Turns — Staggered Dual-Halo ("R-R 先過頭，L-L 後過頭")**:
   - On crossed two-hand Right Turns (`RR/LL → LL`, `Early Catch: RR → LL/RR`), **NEVER sweep both hands over the head simultaneously**.
   - **Staggered Phase Order**:
     1. Right hand (`R-R`) circles CW over Follower's head **FIRST** (`u ≈ 0.36–0.72`) while Left hand (`L-L`) stays **LOW underneath** (`y ≈ 1.04–1.18m`, waist/chest level).
     2. As `R-R` descends past the back of the head, `L-L` rises behind it and circles CW over Follower's head **SECOND** (`u ≈ 0.62–0.92`).
     3. Leader smoothly alternates shoulder lead (`-16°` for `R-R` → `+16°` for `L-L`).
4. **Waist-Wrap & Hammerlock Hand Paths**:
   - Never hold the wrapping hand (`L-L`) stationary at Leader's belly and then jump it behind Follower's back. Use a smooth 4-key spline (`start → llPrep → llWrap → llBack`) guiding the hand cleanly around Follower's hip side into her lower back so the elbow wraps smoothly with zero jump.

---

## 5. Mandatory Verification & Delivery SOP

Before declaring ANY motion or animation task complete, execute ALL steps in order:

1. **Rebuild & Validate Schema**:
   - Run `python3 scripts/build_web.py` and confirm `VALIDATION PASSED ✓`.
2. **Run Automated 100-Frame Multi-Variant Audit (Node VM)**:
   - Evaluate `web/template.html` + `web/graph-data.json` across `u = 0.00..1.00` (`N = 100`) for **ALL real `(startSt, endSt)` variants** (using exact hand/position IDs from `web/graph-data.json`, never guessed hand names!).
   - Verify every single number in Section 2 & Section 3 (`B1_st`, `B2_fwd`, `BallDrift`, `HeelLift`, `B4_L_bk`, `B4_Cg_bk`, `MinBody`, `MinHead`, `MinFElbToL`, `MinHandSep`, `MaxOrbGap`, `MaxElbSpd`).
   - **Zero-Exception Policy**: Do not skip a failing variant; fix the root cause and re-run the entire table until 100% pass.
3. **Visual Multi-Angle Inspection (Python Playwright)**:
   - Use **Python Playwright** (`playwright.sync_api` — Node Playwright is not installed in this environment).
   - Confirm `JS errors: []` and zero unexpected HUD warning badges.
   - Capture contact sheets across **Iso 3/4**, **Top 俯視**, and **Side 側面** at key beats (`u = 0.24, 0.48, 0.58–0.78, 1.00`) and **visually inspect them with `view_file`** to catch aesthetic bugs that numbers alone miss (e.g., heel protrusions, awkward silhouettes, hand crossing readability, foot orientation, spotting look).
4. **Keep Comparison Artifacts & Telemetry Synced**:
   - If a Before/After HTML comparison artifact is open for the user, sync every motion/IK/footwork/shoe change into its `AFTER` branch AND verify that its HUD telemetry formulas match the updated physics (e.g., spin-axis distance measured to the grounded **ball of foot**, not the orbiting heel!).
