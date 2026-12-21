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
- **Body & Limb Geometry (`getRoleAnat` — Winter / de Leva 1996 L/F Proportions)**:
  - **Leader (`L`)**: `hipY = 0.925m`, `waistY = 1.135m`, `chestY = 1.365m`, `shY = 1.380m`, `neckY = 1.480m`, `headY = 1.630m`, `headR = 0.112m`, `shHalf = 0.198m`, `hipHalf = 0.106m`, `torsoR = 0.102m`, `waistR = 0.086m`, `upperArm = 0.328m`, `forearm = 0.316m`, `legSeg = 0.443m`, `ankleY = 0.052m`.
  - **Follower (`F`)**: `hipY = 0.916m`, `waistY = 1.118m`, `chestY = 1.348m`, `shY = 1.358m`, `neckY = 1.458m`, `headY = 1.598m`, `headR = 0.108m`, `shHalf = 0.168m`, `hipHalf = 0.114m`, `torsoR = 0.086m`, `waistR = 0.070m`, `upperArm = 0.325m`, `forearm = 0.315m`, `legSeg = 0.438m`, `ankleY = 0.052m`.
  - Note: Macro reach-clamping inside `evaluateStandardMove3D` uses `BASE_HIP_Y = 0.925m`, `LEG_SEG = 0.468m`, `clampHandReach maxR = 0.630m` with smooth `tanh` soft-limit (`rSoft = maxR - 0.032`); `buildDancerGeometry` computes tilted-hip dip + relevé rise (`1.15× spinHL`) with `safeLegReach = anat.legSeg * 2 * 0.9945` and leg `solve2BoneIK` `maxRatio = 0.997` (standing Cuban leg straightens cleanly to `~168°` with `0.00 mm` ankle float while unweighted/stepping leg flexes to `~128°–148°`).
  - Segment radii: `upperArm = 0.035m`, `forearm = 0.030m`, `hand = 0.037m`, `clavicle = 0.042m`, `ankle = 0.028m`, articulated Latin shoe `0.024 / 0.026 / 0.024 / 0.022m`.
- **Articulated Foot & Ball-of-Foot Geometry (Phase 2)**:
  - True anatomical ankle hovers at `ankleY = 0.052m + baseGroundY + effHeelLift`.
  - 4-segment articulated Latin shoe: `ankle → heel` (`y >= 0.020m`, directly under `leg.end` with **ZERO negative rear offset** behind `leg.end` — NEVER add a rear ski-tail offset!), `ankle → ball`, `heel → ball` (`BALL_OFF = 0.075m` ahead of `leg.end`), `ball → toe` (`0.125m` ahead of `leg.end`).
  - Unweighted trailing feet peel the heel (`peelHL`: `2.4 cm F / 1.6 cm L`), free feet during partner spin relevé softly release onto ball (`freeSpinPeel`), airborne feet softly point the toe (`airW`), and 360° spins rise onto demi-pointe relevé (`1.45× spinHL`) with `0.00 cm` ball-of-foot drift.

---

## 2. Hard Quantitative Safety & Collision Gates (Mandatory Pass Criteria)

Every edited move AND **every valid `(startSt, endSt)` variant** of that move (plus sanity-check neighbors like Left Turns) MUST be sampled at `N = 100` (`Δu = 0.01`, `u = 0.00..1.00`) and pass ALL gates:

| Metric | Pass Gate | Target | Failure Meaning / Common Trap |
| :--- | :--- | :--- | :--- |
| **Body-to-Body Distance** (`L.pos ↔ F.pos` XZ) | **`>= 38.0 cm`** (`>= 36.0 cm` floor for close wrap; `< 30 cm` = FAIL) | `40–46 cm` | Leader surging forward (`extraApproachL` / `isFRTLeader` `C3` surge) on close-ending moves (`d1 < 0.52m`, e.g. Hammerlock) while Follower closes in. |
| **Arm-to-Head Clearance** (all 8 arm segs → `F.head` & `L.head`) | **`>= 14.6 cm`** (`skull + forearm`) | `>= 15.0 cm` | `clampHandReach` dragging an overhead hand across Follower's skull when `L ↔ F > 50 cm`, low left-turn halo `earDip`, or excessive spin `axialLift`. |
| **F Elbow → L Torso / Head** (`FL`, `FR` → `L`) | **`>= 18.0 cm`** (`>= 16.5 cm` only if hand rests on `L` shoulder e.g. `F.R@L.Rsh`; `< 14.5 cm` = FAIL) | `20–26 cm` | Sideways `ㄑ`-shaped chicken-wing elbow flare, or unbalanced `awayH` pushing F's elbow straight forward into Leader's chest. |
| **Dual-Hand Separation** (`L.R ↔ L.L` on crossed/dual turns) | **`>= 14.0 cm`** while both hands lead/cross | `>= 18.0 cm` | Lifting both crossed hands over head simultaneously instead of staggering R-R first, L-L second. |
| **Hold-Orb Lock** (`max(dist(orb, handL), dist(orb, handF))`) | **`< 2.0 cm`** | `0.0 cm` | Switching `activeHolds = tEnd.activeHolds` prematurely (`u > 0.88`) before descending hands reach `tEnd.hands` (floating 50 cm orb bug!). |
| **Arm Reach Ratio** (`dist(sh, hand) / (upperArm + forearm)`) | **`<= 0.99`** | `<= 0.95` | Hyper-extended straight arm hits 2-bone IK singularity and loses soft-elbow frame. |
| **Leg Reach Ratio** (`dist(hip, ankle) / (legSeg * 2)`) | **`<= 0.995`** (`< 0.997` IK limit -> `0.00 mm` floor float) | Standing `~168°`, Stepping `~128°–148°` | Over-long `legSeg = 0.452m` or low `0.974` cap forces a constant `136°–153°` squatting crouch; exceeding `0.997` detaches ankles from floor. |
| **Combo Seam Continuity** (`carry` handoff `u=1 → u=0`) | **`0.00 cm`** position jump | `0.00 cm` | `endSnap` mismatching actual `u = 1.00` feet/pelvis, or Phase 3 acceleration/spring/hand-filter failing to taper to `0` via `edgeW` at `u = 0, 1`. |
| **Leader Upright Stance & Beat 3 Diagonal** (`pelvis` vs. ankles on F-turns) | **Overhang `<= 1.5 cm`** (`bothTilt <= 1.5°`); **`PA2.x - PB1.x >= +16 cm`** on open F-turns | `<= 0 cm` overhang, `+17–19 cm` diagonal | Shoving pelvis `+18 cm` ahead of BOTH planted ankles (`C3 + 0.18*fwd`) or planting Beat 3 `L` beside/behind Beat 2 `R` (`d <= 0 cm`), causing `+12°` both-legs forward lean. |

---

## 3. Anti-Flicker, Anti-Jump & IK Continuity Rules (零閃爍 / 零跳針 / 零抖動)

Every 2-bone IK solver (`solve2BoneIK`) can snap 180° or chatter frame-to-frame if its pole vector passes through zero, crosses collinearity with the limb axis, switches branches discontinuously, or over-relaxes an iterative repulsion loop. Enforce ALL of the following:

1. **Mandatory Frame-to-Frame Speed & Acceleration Audit (`Δu = 0.01`)**:
   - Compute `spd(u) = |p(u) - p(u - 0.01)| / 0.01` AND 2nd-difference acceleration `acc(u) = |p(u + 0.01) - 2p(u) + p(u - 0.01)| / 0.01²` for all 4 elbows (`FL, FR, LL, LR`), all 4 hands, and both ankles.
   - **Hard Gate**: Any elbow spike `> 25 m/u` (single-frame jump `> 25 cm`) is a **FAIL** unless justified by an intentional fast release; standard turns must stay **`< 20 m/u`** (with smooth single-bell `F.R` descent `<= 4.0 m/u` and `elb_acc < 250 m/u²` on `f_rt_R[RR → RR]`), and waist-wraps (e.g. Hammerlock `F.L`) must stay **`< 12 m/u`**.
   - Whenever any spike or oscillation is detected, print a per-frame trace (`Δu = 0.01`) around the spike window to find the exact discontinuity before patching.
2. **Strictly Non-Singular Pole Vectors (No Zero-Crossings!)**:
   - Never write a pole component that changes sign across `behindW ∈ [0, 1]` or `highW ∈ [0, 1]` collinearly with the arm axis.
   - Keep Follower's `pLow` strictly negative in `fwd` (`-0.42 - 0.45 * behindW`) and strictly same-sign in `right` (`sideSign * (0.14 + 0.16 * behindW)`).
   - For **Leader (`role === 'L'`)**, scale `pHigh.y` smoothly by forward reach `leadOverW = smoothstep(clamp((rel - 0.12) / 0.18, 0, 1))` (`y = 0.44 * leadOverW + 0.10 * behindW`) and keep Leader self-head avoidance downward-biased (`Math.min(-0.08, fromHead[1])`) with `dotP < 0` orthogonal projection so Leader's elbow NEVER flips 180° when passing beside his own head on Pizza Turns while preserving the open upward arch when leading Follower!
3. **Strictly Contractive Gradient-Flow `solveArm` + Single-Pass Partner Deflection (No `break` Cliffs or Over-Relaxation!)**:
   - Never use `vMin = dFore <= dUp ? vFore : vUp` (discontinuous branch switch!) or a high-gain `if (dMin >= 0.217) break;` loop (fold-bifurcation iteration jitter causing `> 2,000 m/u²` elbow oscillation!).
   - Never run a multi-iteration opposing partner-repulsion loop.
   - Separate `solveArm` into:
     1. **Contractive 8-step smooth gradient-flow self-head potential** (Khatib 1986): quadratic barrier `w(d) = clamp((0.245 - d) / 0.105, 0, 1)^2` summed across BOTH forearm & upper-arm (`fSum = fFore + fUp`) integrated over `8` fixed small steps (`alpha = 0.30`, Lipschitz `< 1` -> strictly monotonic convergence with zero overshoot or chatter).
     2. **Single-pass C2 partner-torso deflection** (`dP < 0.275m`, smooth vertical window `yW`, weight `0.76 * wP`, downward-dominant away vector `[sdx/sLen * 0.58, -0.82, sdz/sLen * 0.58]`, `dotP < 0` projection).
   - Always preserve existing per-move `armPoleOverrides` cleanly.
4. **Zero-Threshold Continuous Orthogonal Projection (No `dotP < -0.15` Step Jumps!)**:
   - Never guard orthogonal projection with a non-zero threshold like `dotP < -0.15 ? sub(v, mul(pole, dotP)) : v` — that creates an instant jump of `0.15` when `dotP` crosses `-0.15`!
   - Always project at **`dotP < 0`**:
     ```js
     const safeAway = dotP < 0 ? V.norm(V.sub(rawAway, V.mul(pole, dotP))) : rawAway;
     ```
     At `dotP = 0`, `mul(pole, 0)` is identically `0`, guaranteeing C0/C2 continuity and mathematically preventing `pole` from ever canceling to zero or flipping 180°.
5. **Never Use Pure Radial Centerline Repulsion**:
   - Never repel an elbow along `normalize([elb.x - L.x, 0, elb.z - L.z])` alone — crossing Leader's centerline flips the vector 180°. Always derive the horizontal away vector from the stable body-to-body axis `normalize(F.pos - L.pos)` blended with a strong downward bias (`[sdx/sLen * 0.58, -0.82, sdz/sLen * 0.58]`) so the elbow tucks down beside Follower's ribs instead of flaring or flipping.
6. **Smooth Unimodal Kinematics & Elastic Tendon Limits**:
   - Use C2-smooth envelopes (`smoother`, raised-cosine bell blends, `sin^p`, Catmull-Rom `evalSplineKeys`), C2 `tanh` elastic tendon-limit compression (`softLimit` at `rSoft = maxR - 0.032`) in `clampHandReach`, and the zero-phase 5-pt binomial musculoskeletal inertial hand filter (`hM = 0.015/0.009`) in `computePhase3Dynamics`.
   - A 360° turn's angular velocity `d(yaw)/du` MUST be **unimodal (single bell peak around Beat 3, `u ≈ 0.68–0.72`)** — NEVER a double-peaked "spin → stall → spin" profile.

---

## 4. Authentic Salsa On2 (Eddie Torres / NY On2) Biomechanics & Technique

Every move MUST obey real human biomechanics and NY On2 partnerwork principles (and preserve dedicated choreography in `IMG_0868`, `IMG_1021`, `IMG_2071`, and `Rev. Shadow`):

### 4.1 Footwork, Strides & Weight Transfer (`data/primitives.yaml`, `evaluatePinnedFootwork`)
1. **Strictly 3 Steps per Half-Bar (`1-2-3-[4]` / `5-6-7-[8]`)**:
   - Beat 4 and Beat 8 NEVER take a 4th/8th step. Standing feet remain pinned while the pelvis glides smoothly into balance and the unweighted foot settles into poise.
2. **Basic-Sized Beat 1 & Beat 2 Prep (Follower Right Turn) + Leader Compact 1–2 & Forward-Left Beat 3**:
   - **Follower Beat 1 (Right foot `PA1`)**: Basic-sized forward stride (`~32 cm` in open; `<= 40 cm` in close-ending turns). Anchor `PA1` directly on the Beat 3 pivot spot (`PA1 === PA2`) so Beat 3 has **zero forward step**.
   - **Follower Beat 2 (Left foot `PB1`)**: Basic-sized forward stride (**`+16 cm` ahead of Beat 1 right foot**, NEVER shrunk beside the right foot!), angled toward **2 o'clock diagonal** (`+38° CW`, `localToWorld(bEnd, 0.24, 0, 0.07)`).
   - **Leader Compact 1–2 + Forward-Left Beat 3 (Open Follower Right & Left Turns)**:
     - Take compact Beats 1–2 back steps in slot frame `b0` (`et2_f_right_turn_123`: `L_stride: [0.025, -0.06, 0.13]`, `et2_f_left_turn_123`: `L_stride: [0.00, -0.10, 0.07]`) with `extraApproachL = 0` so Beat 2 right foot never drifts forward/sideways.
     - On Beat 3 (`PA2`), step Leader's left foot **genuinely FORWARD** into the **front-left diagonal** of Beat 2's right foot (`PA2.x - PB1.x = +17–19 cm`, matching Basic's `+16 cm` diagonal — NEVER side-by-side or behind `PB1`!).
     - Place `C3 = V.lerp(PB1, PA2, 0.89)` strictly over/behind `PA2` (`computeSettlePelvis` threshold `d > 0.30`) with monotonic `pelvisKeys` — **ZERO fake `+0.18 * fwd` pelvis overhang** (upright vertical standing left leg `~ -1°`, natural trailing right leg, zero Beat 4 backward recoil).
   - **Cooperative Closing on Close-Ending Moves (`d0 - d1 > 0.12m`, e.g. Hammerlock)**:
     - Never dump all `26 cm` of closing distance onto Follower's Beat 1 OR onto Beat 3. Share closing via `closeShift`: Leader holds ground on Beats 1–2 and closes smoothly on Beat 2&–3 (`+18 cm`), while Follower closes `~8 cm` on Beat 1.
3. **True Ball-of-Foot (腳球) Pivot with Tall Relevé — NEVER a Heel Pivot or Squatting Spin!**:
   - All in-place 360° spins (`isFRTPivot`, `isFLTPivot`) MUST pivot around the **fixed world ball-of-foot point `ballA`** (`BALL_OFF = 0.075m` ahead of `PA2` along `y1`):
     ```js
     const ballA = [PA2[0] + Math.cos(y1) * BALL_OFF, 0, PA2[2] + Math.sin(y1) * BALL_OFF];
     posA = [ballA[0] - Math.cos(yawA) * BALL_OFF, 0, ballA[2] - Math.sin(yawA) * BALL_OFF];
     ```
   - **Hard Gate**: Ball-of-foot horizontal drift across `u = 0.25..1.00` MUST be **`0.00 cm`**!
   - **Tall Relevé Extension**: Lift ankle smoothly (`heelLiftA = 0.024 * spinReleveEnv`, rendered at `1.45×` in Phase 2 ankle articulation) paired with matching pelvis relevé lift (`1.15× spinHL`, also reflected in `computeDancerDip` so `fHeadTop` tracks F's true head height!) and `freeSpinPeel` on the unweighted free foot so the standing pivot leg straightens tall (`~165°–168°`) instead of squatting to `136°`.
   - **Compact Free-Foot Collection & Inner-Knee Brush (夾膝／刷腿收軸心)**: Unweighted left foot lifts slightly (`~3.2 cm`) and orbits tightly beside `ballA`, while Follower's knees track straight/gently collected inward (`kneeDist ~15–21 cm < 22.8 cm` hips, scaled by lateral ankle separation `brushSepW` so knees never splay bow-legged `<>` or overlap on Left Turns).
4. **Beat 4 Finishing Poise (Preparing the Next Half-Bar)**:
   - After a 360° Right Turn on `1-2-3`, Follower's unweighted left foot MUST finish **behind & left of her standing right foot** (`frtPoiseB = localToWorld(bEnd, -0.06, 0, -0.12)`), and her pelvis (`CEnd`) settles slightly behind `PA2` (`localToWorld(bEnd, 0.02, 0, 0.01)`), ready for Beat 5 back-left.
5. **Spotting (留頭 / 甩頭) & Body Isolation**:
   - All 360° turns MUST spot the partner via `evalSpotOffset`:
     - Follower Right Turn (`isFRTPivot`) & Follower Left Turn (`isFLTPivot`): `fHeadYawOff` up to `±65°`, `fChestYawOff` up to `±12°`.
     - Leader 360° Right/Left Turns (`Math.abs(turns.L_deg) === 360`): `lHeadYawOff` up to `±60°`, `lChestYawOff` up to `±9°`.
   - Always expose `spinProgF` / `spinProgL` so Guo (2026) biphasic spiral obliquity engages smoothly.

### 4.2 Arm Frame, Elbow Discipline & Overhead Lead Mechanics (`evaluateStandardMove3D`, `buildDancerGeometry`)
1. **Follower "Bus-Strap" (搭公車拉拉環) Frame — ZERO `ㄑ` Chicken-Wing Flare!**:
   - Overhead (`pHigh`), Follower's upper arm stays roughly horizontal and tucked inward in front of her chest (`fwd: +0.92, y: -0.92, right: -0.10 * sideSign`) while her forearm rises nearly vertically.
   - Free hand stays compact in Follower's own frame (`(0.26, 1.24, ±0.06)` on Right Turns; swift Beat 2.5 release to `(0.25, 1.22, ±0.07)` on Left Turns so the free arm never drags through her turning torso at 180°).
2. **Overhead Halo Lead & Early Ear-Side Minimum-Jerk Descent (Right & Left Turns)**:
   - Compact crown halo centered over Follower's spin axis (`rFwd = 0.145/0.095m`, `rSide = 0.165m`, `y >= fHeadTop + 0.055m`, `+0.048m` rear-occiput clearance). Never use a deep `-11.5 cm` `earDip` on Left Turns that pulls Leader's forearm across Follower's skull.
   - **Early Ear-Side Peel-Off (`softCapAngle`)**: Smoothly soft-cap the halo angle around **`~272°`** (`knee = 228°`) so CW Right Turns peel cleanly off at **Follower's stationary left ear (`-bF0.right` = Leader's right side)** — and CCW Left Turns mirror cleanly at **`-272°` (Follower's stationary right ear = Leader's left side)** — rather than dragging back across Follower's forehead to `360°`! (Pass `earExit = false` for `f_right_turn_LR_l_turn_away` so its `u = 0.64` pull over L's head stays preserved.)
   - **Human-Paced Bell Descent**: Blend descent over a spacious window (`u = 0.62–0.99` on Right Turns / `0.68–0.99` on Left Turns) using `60% smoother + 40% raised-cosine` with early skull-ceiling release (`minYW = wIn * (1 - wOut)^3`), cutting peak descent velocity from `5.63 → ~3.5 m/u`.
   - Always anchor `activeHolds` to live hand coordinates (`lrPos / rlPos` + post-filter live midpoint in `computePhase3Dynamics`), only appending a secondary re-catch orb once the hands converge (`< 3.0 cm`).
3. **Crossed / Dual-Hand Turns — Staggered Dual-Halo ("R-R 先過頭，L-L 後過頭")**:
   - On crossed two-hand Right Turns (`RR/LL → LL`, `Early Catch: RR → LL/RR`, and `IMG_1021` `RR/LL → LL/RR`): `R-R` circles CW over Follower's head **FIRST** (`u ≈ 0.36–0.72` to `~280°` left-ear exit) while `L-L` stays **LOW underneath**, then `L-L` circles over head **SECOND** (`u ≈ 0.60–0.92` to `~290°` left-ear exit).
4. **Waist-Wrap & Hammerlock Hand Paths**:
   - Always use a smooth 4-key spline (`start → llPrep → llWrap → llBack`) guiding `L-L` cleanly around Follower's hip side into her lower back (`ElbSpd < 12 m/u`).

---

## 5. Phase 1–3 Humanoid Biomechanics & Robotics Dynamics Invariants

See [`docs/biomechanics-modeling-guide.md`](../../docs/biomechanics-modeling-guide.md) for full literature citations and derivations. Every modification MUST preserve these Phase 1–3 laws:

1. **Phase 1 — Knee-Driven 3D Cuban Motion & 3-Segment Spine Isolation**:
   - Alternating **straight standing leg (`~168°`)** vs. **bent unweighted/stepping leg (`~128°–148°`)** via calibrated `legSeg = 0.438 F / 0.443 L`, `safeLegReach = anat.legSeg * 2 * 0.9945`, and leg `solve2BoneIK(..., 0.997)`.
   - `pelvRoll = (F ? 8.5° : 5.0°) * obliqDrive + spiralObliq`, `pelvTwist = (F ? 13.5° : 8.5°) * twistDrive`.
   - 3-segment spine (`pelvis → waist → chest → neck → head`) with lumbar lordosis, thoracic counter-tilt (`chestRoll = -0.62 * pelvRoll`), and ribcage rotational attenuation (`-0.36 F / -0.30 L * pelvTwist`).
2. **Phase 2 — 2:1 Scapulohumeral Clavicle, Articulated Foot & Graceful Knee Alignment**:
   - `solveClavicle` (`sternum → shL/shR`): `+3.6 cm` elevation & `-1.4 cm` inward arc above `30°`, `+2.4 cm` forward protraction, `-1.8 cm / -0.8 cm` Hammerlock behind-back retraction, subtle contralateral Cuban shoulder ripple (`0.042 * pelvTwist`).
   - Anatomical `ankleY = 0.052m`, Heel-Ball-Toe foot roll, straight midline knee tracking (NEVER bow-legged `±14°` outward splay!), and Follower **inner-knee brush** during spins scaled by lateral ankle separation (`brushSepW`).
3. **Phase 3 — Centroidal Dynamics, Musculoskeletal Inertial Filter & ZMP**:
   - Always use **5-point Savitzky-Golay** low-pass velocity & quadratic acceleration (`h = 0.052` half-bar / `0.030` full-bar, `aCap = 3.6 m/s²`, C2 boundary taper `edgeW` over `0.08`) — NEVER raw 3-point finite differences!
   - **Zero-Phase 5-Point Binomial Musculoskeletal Inertial Hand Filter** (`[1, 4, 6, 4, 1]/16` at `hM = 0.015 / 0.009`, tapered by `edgeW` & continuity guard `contW`, always re-anchoring `activeHolds3` & `contacts3` to filtered live hands -> `0.00 cm` orb gap).
   - **Vertical Spin-Axis Alignment & Cervical Stabilization**: Pull fast spins upright (`spinVertF = 1 - 0.90 * spinW`), keep `axialLift = 0.002 * spinW`, and stabilize upper cervical spine (`waist/chest 1.00`, `neck 0.82`, `head 0.65`).
   - **Chest-Level Partner Spring-Damper Only**: Fade `baseBreath` smoothly to `0` above `y = 1.38–1.54 m` (`lowW`) and shift connected `hands` equally (`0.00 cm` orb drift).
   - **Permanently-Free-Hand-Only Lag & Horizontal Spin Tuck**: Cache `heldAnySet` across the move; ONLY apply lag/tuck to hands never held (`!heldAnySet.has(k)`), and tuck horizontally at live hand height `pt[1]` (never yanking low hands upward).
   - **Static Pose & Leader POV Compatibility**: Bypass finite differences when `!sc.tr` (maintaining subtle `+1.8°` Latin poise and Cuban hip weight), keep `firstPerson` / `hideHead` / `selfFpv` alpha fade intact, and anchor `Leader POV` eye to `gL.joints.head`.
   - **Winter / de Leva (1996) 3D CoM & ZMP**: Compute multi-segment weighted 3D CoM and floor ZMP (`com - (com.y / 9.81) * a`), visualized via optional `#btn-zmp-toggle` (OFF by default).
4. **Commercial-Safe Phase 4 Data Governance**:
   - If calibrating against real MoCap datasets in the future, ONLY `CC BY 4.0`, `Apache 2.0`, `MIT`, `BSD`, `CC0`, or **CMU MoCap (commercial-permitted)** data may be used. Strictly forbid `CC BY-NC`, `NC-ND`, `CC BY-SA`, academic-only datasets, or copyrighted videos/audio.

---

## 6. Mandatory Verification & Delivery SOP

Before declaring ANY motion or animation task complete, execute ALL steps in order:

1. **Rebuild & Validate Schema**:
   - Run `python3 scripts/build_web.py` and confirm `VALIDATION PASSED ✓`.
2. **Run Automated 100-Frame Multi-Variant Audit (Node VM)**:
   - Evaluate `web/template.html` + `web/graph-data.json` across `u = 0.00..1.00` (`N = 100`) for **ALL real `(startSt, endSt)` variants** (using `getMoveEndHandOptions` + `checkMovePrecondition`, never guessed hand names!).
   - Audit **true clamped `arm.end`** positions for Hold-Orb Lock and Head Clearance on both baseline and updated code.
   - Verify every single gate in Section 2 & Section 3 with **zero regressions**.
3. **Visual Multi-Angle Inspection (Python Playwright)**:
   - Use **Python Playwright** (`playwright.sync_api` — Node Playwright is not installed in this environment).
   - Confirm `JS errors: []` and zero unexpected HUD warning badges across main app (`web/index.html`, including Iso, Top, Front, Leader POV, and ZMP toggle) AND any comparison artifacts.
   - Capture multi-angle frames (`Iso 3/4`, `Top`, `Side/Front`) at key beats (`u = 0.24, 0.48, 0.58–0.78, 1.00`) and **visually inspect them with `view_file`** to catch silhouette, foot, shoe, elbow, or spotting issues that numbers alone miss.
4. **Keep Comparison Artifacts & Telemetry Synced**:
   - Whenever updating `web/template.html`, keep any Before/After comparison HTML artifact's `AFTER` engine directly extracted from the latest `web/template.html` and verify its HUD telemetry formulas match the updated physics (e.g., ball-of-foot drift measured on grounded `footGeo.ball`, orb gap measured against clamped `arm.end`).
