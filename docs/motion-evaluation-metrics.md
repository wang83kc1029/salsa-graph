# Salsa On2 3D Motion Evaluation Metrics Specification

> **Purpose**: This specification is the canonical engineering definition for the `salsa-graph` 7-axis 3D dance motion evaluation tool. Every threshold, coordinate frame, biomechanical rule, and severity tier below is designed to align quantitative diagnostics with real human perception of Salsa On2 partnerwork.

---

## 1. Architecture & Evaluation Pipeline

### 1.1 Sampling & Per-Role Decomposition
- **Evaluation Engine**: Runs directly on headless [`web/src/core/`](../web/src/core/) + [`web/src/moves/`](../web/src/moves/) (`evaluateStandardMove3D` / full-bar evaluators → `computePhase3Dynamics` → `buildDancerGeometry`).
- **Canonical Bar-Beat Timeline (`t ∈ [0, 8]`)**:
  - Every move starts/ends on the upbeat midpoint between beats (`t = 0` = `8& / pre-1`, `t = 4` = `4& / pre-5`, `t = 8` = next `8& / pre-1`), so half-bar `123` spans **`t ∈ [0, 4]`** (`t = 4u`), half-bar `567` spans **`t ∈ [4, 8]`** (`t = 4 + 4u`), and full-bar `123567` spans **`t ∈ [0, 8]`** (`t = 8u`).
  - Musical beats **`1, 2, 3, (4), 5, 6, 7, (8)`** land precisely at **`t = 0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5`** (`t = k - 0.5`).
- **Temporal Resolution**: Every move is evaluated at **$N = 100$ uniform steps** ($\Delta u = 0.01$; $\Delta t = 0.04$ beat for 4-beat half-bars and $\Delta t = 0.08$ beat for 8-beat full-bars, ~60 FPS equivalent, preventing fast 1-frame IK pops from slipping between frames).
- **Per-Role Isolation**: All axes are evaluated independently for **Leader (`L`)** and **Follower (`F`)** at each frame, recording for every frame and axis:
  1. `sev ∈ [0, 100]` — Peak anomaly severity across all sub-checks in that axis (`0` = completely clean, `100` = severe failure).
  2. `pid ∈ [0..77]` — Exact culprit body-part / joint ID that triggered the peak.
  3. `val` — Physical measurement at the culprit (cm, degrees, reach ratio, cm/beat, G, °/s², or fold intensity %).
- **Waveform Pooling**: For UI waveforms (41 bins across $u \in [0, 1]$), each bin takes the **max severity** within its local window (`[k-0.5, k+0.5]`) and preserves the exact `pid` and `val` of that peak frame so spikes are never diluted by averaging.

### 1.2 Severity Tiers (Per-Frame Anomaly Scale `0–100`)

Every individual sub-check maps its physical measurement through a clamped linear ramp:

$$\text{ramp}(x, g, b) = 100 \cdot \operatorname{clamp}_{[0,1]}\!\left(\frac{x - g}{b - g}\right)$$

where $g$ (`good`) is the anatomical comfort boundary (`sev = 0`) and $b$ (`bad`) is the severe violation boundary (`sev = 100`). Some minor/grazing failure modes intentionally apply a severity cap ($\times c$, e.g. $0.50\text{–}0.60$) so they never drown out true structural failures.

| Tier | Anomaly Score (`sev`) | Meaning & Action Priority |
|---|---:|---|
| 🟢 **正常 (Pass)** | `0 – 4` | Within normal anatomical ROM & safe physical clearance. |
| 🟡 **輕微偵測 (Minor)** | `5 – 34` | Measurable near-limit or light graze (e.g., passing foot brush, acceptable fast smooth elbow arc); acceptable edge, low priority. |
| 🟠 **中等異常 (Medium)** | `35 – 69` | Noticeable visual imperfection (e.g., waist-side arm graze, mild inward shoulder squeeze, moderate ankle twist); should be tuned during polish. |
| 🔴 **高異常 (Severe)** | `70 – 100` | Obvious physical impossibility or severe clipping (e.g., arm slicing head/neck/belly, thigh/shin tangling, behind-back elbow hyper-fold, severe balance loss, true 1-frame IK teleport); **must fix**. |

### 1.3 Move-Level Score Aggregation (`0–100`, higher is better)
For each axis $k$, combining Leader and Follower per-frame maxima $s_k(i) = \max(s_{k,L}(i), s_{k,F}(i))$:

$$\text{score}_k = \max\!\left(0,\; 100 - \bigl(0.72 \cdot \max_i s_k(i) + 0.28 \cdot \overline{\text{top6}}(s_k)\bigr)\right)$$

Overall move score penalizes both average weakness and any single catastrophic axis:

$$w_{\text{avg}} = 0.15\,\text{handSelf} + 0.17\,\text{footSelf} + 0.13\,\text{handNat} + 0.14\,\text{footNat} + 0.16\,\text{partnerClip} + 0.13\,\text{jit} + 0.12\,\text{balance}$$

$$\text{overall} = 0.62 \cdot w_{\text{avg}} + 0.38 \cdot \min_k(\text{score}_k)$$

---

## 2. The 6 Evaluation Axes & Severity Calibration Tables

### Axis 1 · 🟣 `handSelf` — 手自穿模（Self Upper-Body Clipping）
Measures whether a dancer's own upper arms, elbows, or forearms penetrate their own head, neck, chest, waist, or opposite forearm.

**Anatomical Separation**: Slicing through the **head, neck, or upper chest** is catastrophic (up to `100`), whereas tucking/grazing the **lower waist** (`elb.y < chest.y - 0.10 m`) is capped at medium severity (`58–60`) because waist-side grazing is visually less severe than head/neck bisection.

| Sub-Check | Geometry (cm) | Ramp (`good → bad`, cap) | 🟡 輕微 (`5–34`) | 🟠 中等 (`35–69`) | 🔴 高異常 (`70–100`) |
|---|---|---|---|---|---|
| Arm vs own head (`pid 1,2`) | `min(segPt(sh→elb, head), segPt(elb→hand, head))` | `14.5 → 4.5` | `11.1 – 14.0 cm` | `7.6 – 11.0 cm` | `< 7.5 cm` (`≤4.5` = 100) |
| Upper arm vs own neck/upper chest (`pid 57,58`) | `min(segPt(sh→elb, neck), segSeg(sh→elb, chest→neck))` | `12.0 → 3.5` | `9.1 – 11.6 cm` | `6.1 – 9.0 cm` | `< 6.0 cm` (`≤3.5` = 100) |
| Forearm vs own chest/neck (`pid 3,4`) | `min(segPt(elb→hand, chest), segPt(elb→hand, neck))` | `10.5 → 3.5` | `8.1 – 10.2 cm` | `5.7 – 8.0 cm` | `< 5.6 cm` (`≤3.5` = 100) |
| Own forearm vs own forearm (`pid 5`) | `segSeg(elbL→handL, elbR→handR)` | `6.5 → 1.0` | `4.6 – 6.2 cm` | `2.7 – 4.5 cm` | `< 2.6 cm` (`≤1.0` = 100) |
| Elbow vs own torso — upper (`pid 6,7`) | `segPt(pelvis→chest, elb)` when `elb.y ≥ chest.y - 0.10` | `9.5 → 1.5` | `6.8 – 9.1 cm` | `4.0 – 6.7 cm` | `< 3.9 cm` (`≤1.5` = 100) |
| Elbow vs own torso — waist (`pid 6,7`) | `segPt(pelvis→chest, elb)` when `elb.y < chest.y - 0.10` | `9.5 → 1.5` (**cap 58**) | `4.8 – 8.8 cm` | `< 4.8 cm` (max `58`) | *(never ≥70 alone)* |
| Forearm vs own waist (`pid 64,65`) | `segPt(elb→hand, waist)` | `9.5 → 2.0` (**cap 60**) | `5.3 – 8.9 cm` | `< 5.3 cm` (max `60`) | *(never ≥70 alone)* |

---

### Axis 2 · 🔴 `footSelf` — 腳自穿模（Self Lower-Body Clipping & Leg Tangling）
Measures self leg penetration and left-right leg tangling.

**Anatomical Separation**: **Thigh penetration**, **upper/mid-shin penetration** (`knee → 72% toward ankle`), and **true left-right leg crossing** (`latRL < -5 cm` in the pelvis right-axis frame) score up to `100`. Passing **foot-to-foot** or **lower-ankle** grazes *without* leg crossing (`latRL ≥ -2.5 cm`) are capped at `42–50` so normal Cuban-motion passing steps are flagged only as minor (`15–35`).

| Sub-Check | Geometry | Ramp (`good → bad`, cap) | 🟡 輕微 (`5–34`) | 🟠 中等 (`35–69`) | 🔴 高異常 (`70–100`) |
|---|---|---|---|---|---|
| Thigh vs thigh (`pid 59`) | `segSeg(hipL→kneeL, hipR→kneeR)` | `9.0 → 2.5 cm` | `6.8 – 8.7 cm` | `4.5 – 6.7 cm` | `< 4.4 cm` (`≤2.5` = 100) |
| Mid/upper shin vs shin (`pid 8`) | `segSeg(kneeL→72%ankL, kneeR→72%ankR)` | `7.5 → 1.5 cm` | `5.5 – 7.2 cm` | `3.4 – 5.4 cm` | `< 3.3 cm` (`≤1.5` = 100) |
| Right ankle crossing left (`pid 12`) | `latRL = dot(ankR - ankL, hipRightHat)` | `-5.0 → -30.0 cm` | `-6.3 ~ -13.5 cm` | `-13.6 ~ -22.4 cm` | `< -22.5 cm` (`≤-30` = 100) |
| Full shin while crossing (`pid 8`) | `segSeg(kneeL→ankL, kneeR→ankR)` if `latRL < -2.5` | `6.0 → 1.2 cm` | `4.4 – 5.8 cm` | `2.7 – 4.3 cm` | `< 2.6 cm` (`≤1.2` = 100) |
| Foot vs foot, non-crossing (`pid 9`) | `segSeg(heelL→toeL, heelR→toeR)` | `3.6 → 0.4 cm` (**cap 35**) | `0.5 – 3.1 cm` | `≤ 0.4 cm` (max `35`) | *(never ≥70)* |
| Shin vs foot, non-crossing (`pid 10,11`) | `segSeg(knee→ank, oppHeel→oppToe)` | `4.5 → 0.8 cm` (**cap 38**) | `1.1 – 4.0 cm` | `≤ 1.0 cm` (max `38`) | *(never ≥70)* |
| Lower-ankle shin graze (`pid 8`) | `segSeg(kneeL→ankL, kneeR→ankR)` if `latRL ≥ -2.5` | `6.5 → 0.8 cm` (**cap 42**) | `1.9 – 5.8 cm` | `< 1.9 cm` (max `42`) | *(never ≥70)* |

---

### Axis 3 · 🔵 `handNat` — 手不自然（Upper-Limb Ergonomics, Facing-Aware Shoulder/Elbow ROM & Hold Integrity）
Evaluated in the dancer's **live torso-facing coordinate frame** (`fwdC` aligned with shoulder-line normal & pelvis yaw, `shRgt` pointing left→right shoulder, `up = +Y`). Exact anatomical rig arm lengths: `0.640 m` (F), `0.644 m` (L).

| Sub-Check | Definition | Ramp (`good → bad`) | 🟡 輕微 (`5–34`) | 🟠 中等 (`35–69`) | 🔴 高異常 (`70–100`) |
|---|---|---|---|---|---|
| **Behind-back elbow hyper-fold** (`pid 62,63`) | Facing-aware: when upper arm hangs down/back (`u_up < -0.12`, `u_fwd < 0.45`), forearm folds **backward & upward** (`-f_fwd`, `f_up > 0`) behind the torso — violating the one-way elbow hinge. | `foldMetric`: `0.16 → 0.52` (wrap: `0.28 → 0.52`) | 強度 `5–34%` | 強度 `35–69%` | 強度 `≥ 70%` (`100%` = dislocated mantis fold) |
| **Shoulder inward adduction into torso** (`pid 60,61`) | Upper arm angles inward (`-u_out`) beyond ribcage clearance `0.18 + 0.85·max(0, u_fwd) + 0.90·max(0, u_up - 0.55)`. | `excessInw`: `0.04 → 0.52` | 內折約 `14°–22°` | 內折約 `23°–34°` | 內折 `≥ 35°–50°` (cutting into ribcage/neck) |
| **Shoulder backward extension** (`pid 47,48`) | `atan2(-u_fwd, hypot(|u_up|, max(0, u_out)))` (AAOS baseline `45°` open, `58°` wrap/hammerlock). | `45° → 84°` (wrap: `58° → 84°`) | `47°–58°` (wrap `60°–66°`) | `59°–72°` (wrap `67°–76°`) | `> 72°` (wrap `> 76°`) |
| **Hold orb gap** (`pid 15,16`) | Distance between live `sc.activeHolds` orb & held hands (`cm`). | `2.2 → 16.0 cm` | `2.9 – 6.9 cm` | `7.0 – 11.8 cm` | `> 11.9 cm` (`≥16` = 100) |
| **Arm over-extension** (`pid 13,14`) | `dist(sh, hand) / armLen`. | `0.985 → 1.12` | `0.992 – 1.031` | `1.032 – 1.079` | `> 1.080` (`≥1.12` = 100) |
| **Elbow acute crush** (`pid 17,18`) | 3D interior angle `∠sh–elb–hand`. | `26° → 10°` | `20.5° – 25.2°` | `15.0° – 20.4°` | `< 14.9°` (`≤10°` = 100) |

---

### Axis 4 · 🟠 `footNat` — 腳不自然（Lower-Limb Joint ROM & Footwork Physics）
Evaluated in the dancer's pelvis frame (`pFwd`, `hipRgt`, `up`). Exact rig leg lengths: `2 × 0.438 m` (F), `2 × 0.443 m` (L).

| Sub-Check | Definition | Ramp (`good → bad`) | 🟡 輕微 (`5–34`) | 🟠 中等 (`35–69`) | 🔴 高異常 (`70–100`) |
|---|---|---|---|---|---|
| **Planted foot skating** (`pid 19,20`) | 3-tier physical check (`lift < 0.2 mm`): `min(slip_ball, slip_heel)` (both valid ball & heel pivots = `0`); up to `75%` Coulomb relief for momentum-aligned braking slides (`v_CoM > 0.65 m/s`, `a_brake > 1.2 m/s²`, `cos > 0.70`, `v_foot ≤ 0.55 v_CoM`); full penalty on unphysical skating. | `8 → 42 cm/beat` | `10 – 19 cm/拍` | `20 – 31 cm/拍` | `≥ 32 cm/拍` (`≥42` = 100) |
| **Foot-vs-pelvis yaw twist** (`pid 21,22`) | `|wrapDeg(footYaw - pelvisYaw)|`. | `58° → 130°` | `62° – 82°` | `83° – 107°` | `≥ 108°` (`≥130°` = 100) |
| **Ankle shin-to-sole 3D angle** (`pid 55,56`) | `∠((knee - ankle), (toe - heel))` (`90°` = flat standing). | `<66° → 44°` or `>138° → 162°` | `59°–65°` / `140°–146°` | `51°–58°` / `147°–154°` | `< 51°` or `> 155°` |
| **Hip-thigh ROM** (`pid 49–54`) | Back extension / inward adduction / outward abduction in pelvis frame. | Back `25°→50°`<br>Inw `22°→45°`<br>Out `32°→58°` | Back `26°–33°`<br>Inw `23°–29°`<br>Out `33°–40°` | Back `34°–42°`<br>Inw `30°–37°`<br>Out `41°–49°` | Back `> 42°`<br>Inw `> 38°`<br>Out `> 50°` |
| **Over-stride** (`pid 23`) | `distXZ(ankleL, ankleR)`. | `58 → 90 cm` | `60 – 68 cm` | `69 – 80 cm` | `> 80 cm` (`≥90` = 100) |
| **Leg over-extension** (`pid 24,25`) | `dist(hip, ankle) / (2 · legSeg)`. | `0.994 → 1.045` | `0.997 – 1.011` | `1.012 – 1.029` | `> 1.030` (`≥1.045` = 100) |
| **Knee hyper-crouch** (`pid 26,27`) | 3D interior angle `∠hip–knee–ankle`. | `108° → 70°` | `95° – 106°` | `82° – 94°` | `< 81°` (`≤70°` = 100) |

---

### Axis 5 · 🟢 `partnerClip` — 雙人碰撞（Inter-Dancer Physical Capsule Collision）
Calibrated to **actual human limb/torso capsule contact radii** so visible empty air between partners yields `0` rather than false alarms. Held hand pairs (`sc.activeHolds`) **plus a `±8`-frame (~0.25-beat) catch/release handoff window** are excluded from partner forearm-to-forearm clipping so intentional catches never false-trigger.

| Sub-Check | Physical Radius Basis | Ramp (`good → bad`) | 🟡 輕微 (`5–34`) | 🟠 中等 (`35–69`) | 🔴 高異常 (`70–100`) |
|---|---|---|---|---|---|
| **Arm vs partner head** (`pid 28,29`) | Skull ~10cm + arm ~3.5cm = `13.5 cm` | `13.5 → 4.5 cm` | `10.4 – 13.0 cm` | `7.2 – 10.3 cm` | `< 7.2 cm` (`≤4.5` = 100) |
| **Forearm vs partner chest/neck/waist** (`pid 30,31`) | Torso depth ~9.5cm + forearm ~3cm = `12.5 cm` | `12.5 → 3.5 cm` | `9.4 – 12.0 cm` | `6.2 – 9.3 cm` | `< 6.2 cm` (`≤3.5` = 100) |
| **Arm vs partner wide 3D belly/flank** (`pid 68,69`) | Oriented 3D torso ellipsoid (`eR × 10 cm`, `10.0 = skin`) | `11.8 → 5.2 cm` | `9.6 – 11.5 cm` | `7.2 – 9.5 cm` | `< 7.2 cm` (`≤5.2` = 100) |
| **Elbow vs partner torso** (`pid 32,33`) | Front chest half-depth ~9.5cm + elbow ~3.5cm = `13.0 cm` | `13.0 → 4.0 cm` | `9.9 – 12.5 cm` | `6.8 – 9.8 cm` | `< 6.7 cm` (`≤4.0` = 100) |
| **Body-to-body spacing** (`pid 34`) | Open social `35 cm` / close wrap `32 cm` vs torso contact `21 cm` | Open `35.0 → 21.0 cm`<br>Wrap `32.0 → 21.0 cm` | Open `30.2 – 34.3`<br>Wrap `28.2 – 31.4` | Open `25.2 – 30.1`<br>Wrap `24.3 – 28.1` | Open `< 25.2 cm`<br>Wrap `< 24.3 cm` |
| **Partner thigh/shin collision** (`pid 35`) | Two shins (`~2.7 cm` radius each → `5.4 cm` touch) | `6.8 → 2.0 cm` | `5.2 – 6.5 cm` | `3.5 – 5.1 cm` | `< 3.5 cm` (`≤2.0` = 100) |
| **Partner foot/shoe collision** (`pid 35`) | Two shoes (`~1.5 cm` radius each → `3.0 cm` touch) | `4.8 → 1.0 cm` (**cap 65**) | `2.8 – 4.5 cm` | `≤ 2.7 cm` (max `65`) | *(never ≥70)* |
| **Non-held forearm vs partner forearm** (`pid 36`) | Two forearms (`~2.2 cm` radius each; `±8` frame catch/release exempt) | `5.2 → 1.0 cm` | `3.8 – 5.0 cm` | `2.3 – 3.7 cm` | `< 2.3 cm` (`≤1.0` = 100) |

---

### Axis 6 · 🟡 `jit` — 閃爍跳針（Temporal Discontinuity, IK Pops & Single-Frame Teleports）
Measured at $\Delta u = 0.01$ (`speedScale = 1.0` for 4-beat moves, `0.65` for 8-beat full-bar moves).

**Velocity-Aware Smooth-Curve Relief**: The raw 2nd-order midpoint deviation $\text{snap}_i = \|\vec{p}_i - \frac{1}{2}(\vec{p}_{i-1}+\vec{p}_{i+1})\|$ is non-zero even on smooth fast arcs. When a joint is already moving steadily in roughly the same direction ($\|\vec{v}_1\| > 4\text{ cm}$, $\|\vec{v}_2\| > 4\text{ cm}$, and $\cos\theta(\vec{v}_1, \vec{v}_2) > 0.35$), a `×0.72` smooth-curve relief is applied so fast continuous turns stay minor/moderate, while abrupt direction flips or sudden 1-frame IK teleports receive full penalty.

| Sub-Check | Definition (`Δu = 0.01`, cm) | Ramp (`good → bad`) | 🟡 輕微 (`5–34`) | 🟠 中等 (`35–69`) | 🔴 高異常 (`70–100`) |
|---|---|---|---|---|---|
| **Elbow snap / IK flip** (`pid 37,38`) | Effective 2nd-order midpoint deviation `effSnap` | `2.5 → 14.0 cm` | `3.1 – 6.4 cm` | `6.5 – 10.5 cm` | `> 10.5 cm` (`≥14.0` = 100) |
| **Hand snap / jitter** (`pid 39,40`) | `1.1 × effSnap` on wrist/hand | `2.2 → 11.5 cm` | `2.7 – 5.4 cm` | `5.5 – 8.7 cm` | `> 8.7 cm` (`≥11.5` = 100) |
| **Knee snap / flip** (`pid 45,46`) | Effective 2nd-order midpoint deviation `effSnap` | `2.8 → 12.5 cm` | `3.3 – 6.1 cm` | `6.2 – 9.6 cm` | `> 9.6 cm` (`≥12.5` = 100) |
| **Hand 1-frame teleport** (`pid 41,42`) | Single-step displacement `dist(p_i, p_{i-1})` | `11.0 → 26.0 cm` | `11.8 – 16.1 cm` | `16.2 – 21.5 cm` | `> 21.5 cm` (`≥26.0` = 100) |
| **Ankle 1-frame teleport** (`pid 43,44`) | Single-step displacement `dist(p_i, p_{i-1})` | `10.0 → 24.0 cm` | `10.7 – 14.8 cm` | `14.9 – 19.8 cm` | `> 19.8 cm` (`≥24.0` = 100) |

---

### Axis 7 · 🟩 `balance` — 重心失衡（Center-of-Mass Overhang & Torso Tilt）
Evaluates whether the dancer's upper-body mass stays balanced over the active support base and maintains an upright Salsa torso axis (no leaning, slouching, or falling off the support foot during spins).

| Sub-Check | Definition | Ramp (`good → bad`) | 🟡 輕微 (`5–34`) | 🟠 中等 (`35–69`) | 🔴 高異常 (`70–100`) |
|---|---|---|---|---|---|
| **Torso pitch/roll tilt** (`pid 70`) | Angle between `(chest - pelvis)` and vertical `+Y` | `8.5° → 18.0°` | `9.0° – 11.7°` | `11.8° – 15.0°` | `> 15.1°` (`≥18.0°` = 100) |
| **CoM horizontal overhang** (`pid 71`) | XZ distance from upper CoM (`0.55 pelvis + 0.35 chest + 0.10 head`) to active support segment (`ballL↔ballR` dual / `heel↔toe` single) | Dual `11.5 → 24.5 cm`<br>Single `14.5 → 27.5 cm` | Dual `12.2 – 15.9`<br>Single `15.2 – 18.9` | Dual `16.0 – 20.4`<br>Single `19.0 – 23.4` | Dual `> 20.5 cm`<br>Single `> 23.5 cm` |

---

### Axis 8 · 🩷 `accel` — 加速異常（Newtonian Force, Momentum & Acceleration Realism）
Evaluates whether whole-body and limb momentum changes obey realistic human forces, rotational torque limits ($\tau_z = I_{zz}\alpha_z$), and ground reaction friction over a matched physical time window (`~33 ms`: `step=2` on 4-beat `1.7s` moves, `step=1` on 8-beat `3.2s` moves), cleanly separated from single-frame IK snaps (`6. 閃爍跳針`).

| Sub-Check | Definition | Ramp (`good → bad`) | 🟡 輕微 (`5–34`) | 🟠 中等 (`35–69`) | 🔴 高異常 (`70–100`) |
|---|---|---|---|---|---|
| **Pelvis rotational accel** (`pid 72`) | Unwrapped pelvis yaw 2nd derivative $|\alpha_{\text{pelv}}|$ ($\propto$ floor+hand torque) | `2500 → 10000 °/s²` | `2875 – 5050 °/s²` | `5125 – 7675 °/s²` | `> 7750 °/s²` (`≥10000` = 100) |
| **Pelvis spin overspeed** (`pid 73`) | Peak unwrapped pelvis yaw angular speed $|\omega_{\text{pelv}}|$ (capped at `65`) | `700 → 1050 °/s` (`×0.65`) | `727 – 883 °/s` | `888 – 1050 °/s` | *(capped at 65)* |
| **Chest torsional accel** (`pid 74`) | World chest yaw (from 3D `shL→shR`) 2nd derivative $|\alpha_{\text{chest}}|$ | `3500 → 12000 °/s²` | `3925 – 6390 °/s²` | `6475 – 9365 °/s²` | `> 9450 °/s²` (`≥12000` = 100) |
| **CoM linear force** (`pid 75`) | Upper-body 3D CoM acceleration $|\vec{a}_{\text{CoM}}| / g$ (equivalent GRF/partner force) | `1.5 → 6.0 G` | `1.7 – 3.0 G` | `3.1 – 4.6 G` | `> 4.7 G` (`≥6.0 G` = 100) |
| **Airborne impulse violation** (`pid 76`) | Horizontal CoM acceleration when BOTH feet are off the floor (`!gndL && !gndR`) | `0.45 → 2.2 G` | `0.54 – 1.05 G` | `1.06 – 1.66 G` | `> 1.68 G` |
| **Hand whip acceleration** (`pid 77`) | Max L/R hand 3D acceleration $|\vec{a}_{\text{hand}}| / g$ | `8.5 → 22.0 G` | `9.2 – 13.1 G` | `13.2 – 17.8 G` | `> 18.0 G` |
| **Foot/ankle whip acceleration** (`pid 78`) | Max L/R ankle 3D acceleration $|\vec{a}_{\text{ankle}}| / g$ | `7.5 → 18.0 G` | `8.0 – 11.1 G` | `11.2 – 14.7 G` | `> 14.9 G` |

---

## 3. Canonical Culprit Body-Part Registry (`PART_DEFS`, 79 IDs)

| Axis | IDs | Labels & Units |
|---|---|---|
| *(Clean)* | `0` | `正常無異常` |
| **1. `handSelf`** | `1–7`, `57–58`, `64–67` | 左/右臂穿自己頭 (`cm`), 左/右大臂穿自己頸/胸 (`cm`), 左/右前臂穿自己胸/頸 (`cm`), 左/右臂穿過自己腰腹 (`cm`, 寬體 3D 橢圓), 左/右前臂擦碰自己腰側 (`cm`), 自己左右前臂互穿 (`cm`), 左/右手肘穿自己軀幹 (`cm`) |
| **2. `footSelf`** | `8–12`, `59` | 自己左右大腿穿模 (`cm`), 自己左右小腿穿模 (`cm`), 自己左右腳掌穿模 (`cm`), 左小腿↔右腳掌 / 右小腿↔左腳掌穿模 (`cm`), 右腳反穿左腳打結 (`-cm`) |
| **3. `handNat`** | `13–18`, `47–48`, `60–63` | 左/右臂超伸拉扯 (`ratio`), 左/右手牽手光球脫離 (`cm`), 左/右手肘極端死折 (`°`), 左/右肩過度後伸反折 (`°`), 左/右肩向內折入軀幹 (`°`), 左/右臂朝背後反折 (`%`) |
| **4. `footNat`** | `19–27`, `49–56` | 左/右腳踩地滑步 (`cm/拍`), 左/右腳踝過度扭轉 (`°`), 雙腳跨步過大 (`cm`), 左/右腿過度拉直 (`ratio`), 左/右膝蓋過度下蹲 (`°`), 左/右髖後伸/內拉/側劈 (`°`), 左/右腳踝小腿腳掌過折 (`°`) |
| **5. `partnerClip`** | `28–36`, `68–69` | 左/右臂掃到舞伴頭 (`cm`), 左/右前臂穿舞伴胸/頸 (`cm`), 左/右臂穿過舞伴腰腹 (`cm`, 寬體 3D 橢圓), 左/右手肘頂舞伴軀幹 (`cm`), 男女軀幹過近對撞 (`cm`), 腿/腳與舞伴碰撞 (`cm`), 非牽手手臂與舞伴互穿 (`cm`) |
| **6. `jit`** | `37–46` | 左/右手肘翻轉跳針 (`cm`), 左/右手掌抖動/跳針 (`cm`), 左/右手掌單幀瞬移 (`cm`), 左/右腳踝單幀瞬移 (`cm`), 左/右膝蓋翻轉跳針 (`cm`) |
| **7. `balance`** | `70–71` | 軀幹過度歪斜/前傾 (`°`), 重心偏離支撐腳失衡 (`cm`) |
| **8. `accel`** | `72–78` | 骨盆旋轉急衝/急煞 (`°/s²`), 旋轉速度過快 (`°/s`), 胸口扭轉急抽 (`°/s²`), 質心受力急推/急煞 (`G`), 雙腳離地憑空加速 (`G`), 手掌甩鞭過猛 (`G`), 腳步急甩受力異常 (`G`) |

---

## 4. Planned Integration as a Dedicated Repo Evaluation Tool

To promote this specification from an ad-hoc audit script into a permanent first-class developer tool inside `salsa-graph`:

1. **Shared Headless Evaluator Module (`scripts/eval_motion_metrics.js`)**:
   - Imports `web/src/manifest.json` headless core + moves directly (zero browser/DOM dependency).
   - Exposes `evaluateMoveMetrics(moveId, startSt, endSt, opts)` returning per-role 100-frame diagnostics, 41-bin waveforms with `PART_DEFS`, 6-axis scores, and `overall`.
   - CLI modes: `--move <id>`, `--family <fam>`, `--scope all`, `--diff <git-ref>` (Before vs After regression report), and `--json <out>` for CI or dashboard generation.
2. **Interactive QA Dashboard Generator (`scripts/build_qa_dashboard.py`)**:
   - Consumes the JSON output to build the standalone side-by-side 3D + dual-waveform + hover-to-isolate HTML inspector.
3. **Calibration Discipline**:
   - Any future threshold change must be documented in Section 2 of this file AND verified against both clean benchmark moves (`hand_switch`, `l_rt_pizza_Lsh_to_free`, `f_rt_R`) and known failure moves (`f_rt_shadow_rev_R`, `f_lt_open_slot_to_side_L_wrap`) to guarantee zero regression.
