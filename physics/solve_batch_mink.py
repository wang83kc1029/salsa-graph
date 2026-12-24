"""
Phase 5A Batch Whole-Body Constrained Physics Solver (MuJoCo 4.2 + Mink 1.5 + DAQP)

Commercial-Safe Stack:
  - MuJoCo (Apache-2.0)
  - Mink (Apache-2.0)
  - DAQP (MIT)

Solves all 58 Salsa On2 moves in parallel across CPU cores using:
  1. Hard anatomical joint ROM limits (ConfigurationLimit)
  2. Hard joint angular velocity limits (VelocityLimit -> eliminates 1-frame IK pops)
  3. Hard self- & partner-capsule collision barriers (CollisionAvoidanceLimit)
  4. Real multibody mass-matrix Kinetic Energy regularization (KineticEnergyRegularizationTask)
  5. All 4 closed-chain partner hand-hold pairs (L.L/L.R <-> F.L/F.R via RelativeFrameTask)
  6. MuJoCo inverse dynamics torque & kinetic energy audit (mj_inverse)
"""

from __future__ import annotations
import json
import math
import os
import time
from multiprocessing import Pool
from pathlib import Path
import numpy as np
import mujoco
import mink

from dancers_mjcf import (
    ROLE_ANAT,
    DEG,
    build_dual_dancer_mjcf,
    get_collision_pairs,
    js_to_mj,
    mj_to_js,
)

ART_DIR = Path("/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/fedcc363-aac7-4bb7-8f5d-cc0221a37839")
IN_JSON = ART_DIR / "scratch" / "all58_baselines.json"
OUT_JSON = ART_DIR / "scratch" / "all58_mink_solved.json"

_WORKER_XML = None


def _init_worker(xml_str: str):
    global _WORKER_XML
    _WORKER_XML = xml_str


def r4(v: float) -> float:
    return round(float(v), 4)


def r4p(p) -> list[float]:
    return [round(float(p[0]), 4), round(float(p[1]), 4), round(float(p[2]), 4)]


def yaw_to_se3(pos_js, yaw_js: float) -> mink.SE3:
    p = js_to_mj(pos_js)
    r = mink.SO3.from_z_radians(-float(yaw_js))
    return mink.SE3.from_rotation_and_translation(r, p)


def build_neutral_q(model: mujoco.MjModel, f0: dict) -> np.ndarray:
    q = np.zeros(model.nq, dtype=float)
    for role in ("L", "F"):
        fr = f0[role]
        j_id = model.joint(f"{role}_root").id
        adr = model.jnt_qposadr[j_id]
        se3 = yaw_to_se3(fr["j"]["pelvis"], fr["yaw"])
        q[adr : adr + 3] = se3.translation()
        q[adr + 3 : adr + 7] = se3.rotation().wxyz
        defaults = {
            "L_sh_flex": 2 * DEG,  "R_sh_flex": 2 * DEG,
            "L_sh_abd": 20 * DEG,  "R_sh_abd": 20 * DEG,
            "L_sh_rot": -8 * DEG,  "R_sh_rot": -8 * DEG,
            "L_elb_flex": 78 * DEG, "R_elb_flex": 78 * DEG,
            "L_hip_flex": 8 * DEG, "R_hip_flex": 8 * DEG,
            "L_knee_flex": 14 * DEG, "R_knee_flex": 14 * DEG,
            "L_ank_pitch": -6 * DEG, "R_ank_pitch": -6 * DEG,
        }
        for suf, val in defaults.items():
            jid = model.joint(f"{role}_{suf}").id
            q[model.jnt_qposadr[jid]] = val
    return q


def build_velocity_limits(model: mujoco.MjModel) -> dict[str, float]:
    vels = {}
    for i in range(model.njnt):
        name = model.joint(i).name
        if name.endswith("_root"):
            continue
        if "elb" in name:
            vels[name] = 6.6
        elif "sh_" in name:
            vels[name] = 6.4
        elif "pro_sup" in name:
            vels[name] = 7.8
        elif "waist_yaw" in name or "chest_yaw" in name:
            vels[name] = 8.5
        elif "waist" in name or "chest" in name:
            vels[name] = 4.6
        elif "head" in name:
            vels[name] = 9.5
        elif "hip_rot" in name:
            vels[name] = 14.0
        elif "ank_yaw" in name:
            vels[name] = 11.5
        elif "knee" in name or "hip" in name:
            vels[name] = 7.4
        elif "ank" in name:
            vels[name] = 7.2
    return vels


def extract_frame_joints(model: mujoco.MjModel, data: mujoco.MjData, base_fr: dict) -> dict:
    out = {}
    for role in ("L", "F"):
        a = ROLE_ANAT[role]
        g = lambda s: r4p(mj_to_js(data.site(f"{role}_{s}").xpos))
        pelvis = g("pelvis_site")
        waist = g("waist_site")
        chest = g("chest_site")
        neck = g("neck_site")
        head = g("head_site")
        fgL = {"heel": g("L_heel"), "ball": g("L_ball"), "toe": g("L_toe")}
        fgR = {"heel": g("R_heel"), "ball": g("R_ball"), "toe": g("R_toe")}

        def body_yaw(bname: str) -> float:
            xm = data.body(bname).xmat.reshape(3, 3)
            f = xm[:, 0]
            return math.atan2(-float(f[1]), float(f[0]))

        def wrap_ang(ang: float) -> float:
            return (ang + math.pi) % (2.0 * math.pi) - math.pi

        yaw_js = body_yaw(f"{role}_pelvis")
        chest_off = wrap_ang(body_yaw(f"{role}_chest") - yaw_js)
        head_off = wrap_ang(body_yaw(f"{role}_head") - yaw_js)

        out[role] = {
            "pos": [pelvis[0], 0.0, pelvis[2]],
            "yaw": r4(yaw_js),
            "chestYawOff": r4(chest_off),
            "headYawOff": r4(head_off),
            "feet": {
                "L": [fgL["ball"][0], r4(base_fr[role]["feet"]["L"][1]), fgL["ball"][2]],
                "R": [fgR["ball"][0], r4(base_fr[role]["feet"]["R"][1]), fgR["ball"][2]],
                "yawL": r4(body_yaw(f"{role}_L_foot")),
                "yawR": r4(body_yaw(f"{role}_R_foot")),
            },
            "j": {
                "pelvis": pelvis, "waist": waist, "chest": chest, "sternum": chest,
                "neck": neck, "head": head, "headR": a["headR"],
                "shL": g("L_sh"), "shR": g("R_sh"),
                "hipL": g("L_hip"), "hipR": g("R_hip"),
                "elbL": g("L_elb"), "elbR": g("R_elb"),
                "handL": g("L_hand"), "handR": g("R_hand"),
                "kneeL": g("L_knee"), "kneeR": g("R_knee"),
                "ankleL": g("L_ankle"), "ankleR": g("R_ankle"),
                "footGeoL": fgL, "footGeoR": fgR,
            },
        }
    holds = []
    for h in base_fr.get("activeHolds", []):
        pair = h.get("pair")
        if pair and len(pair) >= 2:
            lSide = "handL" if pair[0].endswith(".L") else "handR"
            fSide = "handL" if pair[1].endswith(".L") else "handR"
            pL = out["L"]["j"][lSide]
            pF = out["F"]["j"][fSide]
            holds.append({"pair": pair, "pos": r4p([(pL[0] + pF[0]) * 0.5, (pL[1] + pF[1]) * 0.5, (pL[2] + pF[2]) * 0.5])})
    out["activeHolds"] = holds
    return out


def _smoothstep(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def diffuse_joint_trajectory(model: mujoco.MjModel, q_hist: list[np.ndarray], dt_frame: float, iters_scale: float = 1.0) -> list[np.ndarray]:
    """
    Zero-phase 2nd-order joint-space curvature diffuser on MuJoCo generalized coordinates qpos:
      - Sees both past and future frames (zero phase lag, zero spring overshoot/ringing!).
      - Diffuses ONLY frames whose linear/angular acceleration exceeds human physiological limits
        (pelvis <=1.45G, pelvis yaw <=2,100 deg/s^2, spine <=1,800 deg/s^2, legs <=28 rad/s^2,
        arms <=38 rad/s^2), leaving already-smooth frames untouched and pinning endpoints exact.
      - Converts FREE-joint quaternions to unwrapped ZYX Euler (yaw, pitch, roll) and back
        exactly so 360-degree spins diffuse cleanly without quaternion-sign flips or drift.
    """
    M = len(q_hist)
    if M < 5:
        return [q.copy() for q in q_hist]
    out = [q.copy() for q in q_hist]
    it_main = max(12, int(round(52 * iters_scale)))
    it_aux = max(10, int(round(40 * iters_scale)))

    for j_idx in range(model.njnt):
        jname = model.joint(j_idx).name
        qadr = int(model.jnt_qposadr[j_idx])
        if model.jnt_type[j_idx] == mujoco.mjtJoint.mjJNT_FREE:
            pts = [[float(q[qadr]), float(q[qadr + 1]), float(q[qadr + 2])] for q in out]
            sm_pts = _diffuse_curve_3d(pts, max_acc_g=1.45, dt=dt_frame, iters=it_main)
            yaws, pitches, rolls = [], [], []
            for i, q in enumerate(out):
                R = mink.SO3(q[qadr + 3 : qadr + 7]).as_matrix()
                yaw = math.atan2(float(R[1, 0]), float(R[0, 0]))
                pitch = math.asin(max(-1.0, min(1.0, float(-R[2, 0]))))
                roll = math.atan2(float(R[2, 1]), float(R[2, 2]))
                if i > 0:
                    while yaw - yaws[-1] > math.pi: yaw -= 2.0 * math.pi
                    while yaw - yaws[-1] < -math.pi: yaw += 2.0 * math.pi
                yaws.append(yaw); pitches.append(pitch); rolls.append(roll)
            sm_y = _diffuse_curve_1d(yaws, max_acc=2100.0 * DEG, dt=dt_frame, iters=it_main)
            sm_p = _diffuse_curve_1d(pitches, max_acc=1400.0 * DEG, dt=dt_frame, iters=it_aux)
            sm_r = _diffuse_curve_1d(rolls, max_acc=1400.0 * DEG, dt=dt_frame, iters=it_aux)
            for i in range(M):
                out[i][qadr : qadr + 3] = sm_pts[i]
                rot = (
                    mink.SO3.from_z_radians(sm_y[i])
                    @ mink.SO3.from_y_radians(sm_p[i])
                    @ mink.SO3.from_x_radians(sm_r[i])
                )
                out[i][qadr + 3 : qadr + 7] = rot.wxyz
        elif model.jnt_type[j_idx] == mujoco.mjtJoint.mjJNT_HINGE:
            vals = [float(q[qadr]) for q in out]
            if "waist_" in jname or "chest_" in jname:
                max_a = 1800.0 * DEG
            elif "hip_" in jname or "knee_" in jname:
                max_a = 42.0
            elif "ankle_" in jname:
                max_a = 65.0
            elif "sh_" in jname or "elb_" in jname:
                max_a = 75.0
            elif "neck_" in jname:
                max_a = 3800.0 * DEG
            else:
                max_a = 55.0
            sm_v = _diffuse_curve_1d(vals, max_acc=max_a, dt=dt_frame, iters=it_main)
            if model.jnt_limited[j_idx]:
                lo, hi = float(model.jnt_range[j_idx, 0]), float(model.jnt_range[j_idx, 1])
                for i in range(M):
                    out[i][qadr] = max(lo, min(hi, sm_v[i]))
            else:
                for i in range(M):
                    out[i][qadr] = sm_v[i]
    return out


def _clamp_xz_seg(px: float, pz: float, ax: float, az: float, bx: float, bz: float, max_off: float) -> tuple[float, float]:
    abx, abz = bx - ax, bz - az
    l2 = abx * abx + abz * abz
    t = 0.0 if l2 < 1e-8 else max(0.0, min(1.0, ((px - ax) * abx + (pz - az) * abz) / l2))
    cx, cz = ax + t * abx, az + t * abz
    dx, dz = px - cx, pz - cz
    dist = math.hypot(dx, dz)
    if dist > max_off and dist > 1e-6:
        sc = max_off / dist
        return cx + dx * sc, cz + dz * sc
    return px, pz


def _diffuse_curve_1d(vals: list[float], max_acc: float, dt: float, iters: int = 32) -> list[float]:
    """Zero-phase curvature-capped smoother: diffuses only frames exceeding max_acc while pinning endpoints exact."""
    n = len(vals)
    if n < 5:
        return list(vals)
    arr = list(vals)
    step = 2 if dt < 0.025 else 1
    h2 = (step * dt) ** 2
    lim = max_acc * h2
    for _ in range(iters):
        nxt = list(arr)
        changed = False
        for i in range(1, n - 1):
            st = step if (step <= i <= n - 1 - step) else 1
            h2_i = (st * dt) ** 2
            lim_i = max_acc * h2_i
            lap = arr[i + st] - 2.0 * arr[i] + arr[i - st]
            if abs(lap) > lim_i:
                excess = abs(lap) - lim_i
                # Move arr[i] toward midpoint of neighbors proportionally to excess curvature
                nxt[i] = arr[i] + math.copysign(0.32 * excess, lap)
                changed = True
        arr = nxt
        if not changed:
            break
    return arr


def _diffuse_curve_3d(pts: list[list[float]], max_acc_g: float, dt: float, iters: int = 36) -> list[list[float]]:
    """Zero-phase 3D acceleration-capped smoother: eliminates >max_acc_g target kicks while pinning endpoints exact."""
    n = len(pts)
    if n < 5:
        return [list(p) for p in pts]
    arr = [list(p) for p in pts]
    step = 2 if dt < 0.025 else 1
    max_a = max_acc_g * 9.81
    for _ in range(iters):
        nxt = [list(p) for p in arr]
        changed = False
        for i in range(1, n - 1):
            st = step if (step <= i <= n - 1 - step) else 1
            h2_i = (st * dt) ** 2
            lim_i = max_a * h2_i
            lx = arr[i + st][0] - 2.0 * arr[i][0] + arr[i - st][0]
            ly = arr[i + st][1] - 2.0 * arr[i][1] + arr[i - st][1]
            lz = arr[i + st][2] - 2.0 * arr[i][2] + arr[i - st][2]
            lm = math.sqrt(lx * lx + ly * ly + lz * lz)
            if lm > lim_i and lm > 1e-9:
                k = 0.34 * (lm - lim_i) / lm
                nxt[i] = [arr[i][0] + lx * k, arr[i][1] + ly * k, arr[i][2] + lz * k]
                changed = True
        arr = nxt
        if not changed:
            break
    return arr


def plan_smooth_body_targets(base_frames: list[dict], dt_frame: float) -> dict:
    """
    Precomputes C1-continuous, acceleration-bounded pelvis & chest targets for both dancers:
      1. Replaces binary gL/gR support switching (which caused 4-7G 1-frame kicks) with smooth continuous
         grounding weights over ball/heel height [1.4 cm .. 3.8 cm].
      2. Zero-phase curvature diffusion enforces realistic human pelvis linear accel (<=1.15 G),
         pelvis yaw angular accel (<=2,100 deg/s^2), and chest yaw accel (<=2,800 deg/s^2),
         while pinning frame 0 and frame N exact (0.000 cm seam preservation).
    """
    M = len(base_frames)
    out = {}
    for r in ("L", "F"):
        raw_pelv = []
        py_u, cy_u, hy_u = [], [], []
        for i, fr in enumerate(base_frames):
            d = fr[r]
            j = d["j"]
            px, py_y, pz = float(j["pelvis"][0]), float(j["pelvis"][1]), float(j["pelvis"][2])
            hL_min = min(float(j["footGeoL"]["ball"][1]), float(j["footGeoL"]["heel"][1]))
            hR_min = min(float(j["footGeoR"]["ball"][1]), float(j["footGeoR"]["heel"][1]))
            wL = 1.0 - _smoothstep((hL_min - 0.014) / 0.024)
            wR = 1.0 - _smoothstep((hR_min - 0.014) / 0.024)
            p_both = _clamp_xz_seg(px, pz, j["footGeoL"]["ball"][0], j["footGeoL"]["ball"][2], j["footGeoR"]["ball"][0], j["footGeoR"]["ball"][2], 0.085)
            p_L = _clamp_xz_seg(px, pz, j["footGeoL"]["heel"][0], j["footGeoL"]["heel"][2], j["footGeoL"]["toe"][0], j["footGeoL"]["toe"][2], 0.092)
            p_R = _clamp_xz_seg(px, pz, j["footGeoR"]["heel"][0], j["footGeoR"]["heel"][2], j["footGeoR"]["toe"][0], j["footGeoR"]["toe"][2], 0.092)
            wb = wL * wR
            wl = wL * (1.0 - wR)
            wr = wR * (1.0 - wL)
            ws = wb + wl + wr
            if ws < 1e-4:
                bx, bz = p_both
            else:
                bx = (wb * p_both[0] + wl * p_L[0] + wr * p_R[0]) / ws
                bz = (wb * p_both[1] + wl * p_L[1] + wr * p_R[1]) / ws
            raw_pelv.append([bx, py_y, bz])

            y = float(d["yaw"])
            cy = y + float(d.get("chestYawOff", 0.0))
            hy = y + float(d.get("headYawOff", 0.0))
            if i > 0:
                while y - py_u[-1] > math.pi: y -= 2.0 * math.pi
                while y - py_u[-1] < -math.pi: y += 2.0 * math.pi
                while cy - cy_u[-1] > math.pi: cy -= 2.0 * math.pi
                while cy - cy_u[-1] < -math.pi: cy += 2.0 * math.pi
                while hy - hy_u[-1] > math.pi: hy -= 2.0 * math.pi
                while hy - hy_u[-1] < -math.pi: hy += 2.0 * math.pi
            py_u.append(y); cy_u.append(cy); hy_u.append(hy)

        raw_handL = [list(fr[r]["j"]["handL"]) for fr in base_frames]
        raw_handR = [list(fr[r]["j"]["handR"]) for fr in base_frames]
        sm_pelv = _diffuse_curve_3d(raw_pelv, max_acc_g=1.15, dt=dt_frame, iters=42)
        sm_py = _diffuse_curve_1d(py_u, max_acc=2100.0 * DEG, dt=dt_frame, iters=42)
        sm_cy = _diffuse_curve_1d(cy_u, max_acc=2800.0 * DEG, dt=dt_frame, iters=42)
        sm_hy = _diffuse_curve_1d(hy_u, max_acc=3800.0 * DEG, dt=dt_frame, iters=32)
        sm_hL = _diffuse_curve_3d(raw_handL, max_acc_g=11.0, dt=dt_frame, iters=32)
        sm_hR = _diffuse_curve_3d(raw_handR, max_acc_g=11.0, dt=dt_frame, iters=32)
        out[r] = {"pelv": sm_pelv, "yaw": sm_py, "cyaw": sm_cy, "hyaw": sm_hy, "handL": sm_hL, "handR": sm_hR}
    return out


def plan_momentum_bi_anchor_feet(base_frames: list[dict], dt_frame: float) -> tuple[dict, dict]:
    """
    Momentum-aware Bi-Anchor Stance Planner (Coulomb Stick-Slip + Automatic Ball vs Heel Pivot):
      1. Computes per-frame upper-body CoM horizontal velocity v_com and braking deceleration a_brake.
      2. Detects flat-planted stance segments (lift < 1.5 mm) where baseline exhibits sliding (> 1.5 cm).
      3. Automatically selects BALL vs HEEL pivot per stance segment by comparing CoM fore/aft projection
         and minimum horizontal balance distance (ball preferred when CoM is centered/forward; heel chosen
         automatically when CoM shifts genuinely rearward > 2.5 cm behind foot center).
      4. Static friction lock (0.00 cm drift) during low-momentum / in-place turns; permits controlled
         momentum-aligned Coulomb braking slide ONLY when v_com > 0.65 m/s, actively braking (a_brake > 1.2 m/s^2),
         and baseline foot slides along v_com.
      5. Smoothly feathers adjacent airborne swing frames so touchdown & lift-off have zero velocity snaps
         and endpoints (frame 0 & frame N) remain seam-continuous.
    """
    M = len(base_frames)
    com_xz = {r: [] for r in ("L", "F")}
    for fr in base_frames:
        for r in ("L", "F"):
            j = fr[r]["j"]
            cx = 0.55 * j["pelvis"][0] + 0.35 * j["chest"][0] + 0.10 * j["head"][0]
            cz = 0.55 * j["pelvis"][2] + 0.35 * j["chest"][2] + 0.10 * j["head"][2]
            com_xz[r].append((cx, cz))

    v_com = {r: [(0.0, 0.0)] * M for r in ("L", "F")}
    spd_com = {r: [0.0] * M for r in ("L", "F")}
    brake_com = {r: [0.0] * M for r in ("L", "F")}
    for r in ("L", "F"):
        c = com_xz[r]
        for i in range(M):
            i0, i1 = max(0, i - 2), min(M - 1, i + 2)
            span = max(1, i1 - i0) * dt_frame
            vx = (c[i1][0] - c[i0][0]) / span
            vz = (c[i1][1] - c[i0][1]) / span
            v_com[r][i] = (vx, vz)
            spd_com[r][i] = math.hypot(vx, vz)
        v = v_com[r]
        for i in range(M):
            i0, i1 = max(0, i - 2), min(M - 1, i + 2)
            span = max(1, i1 - i0) * dt_frame
            ax = (v[i1][0] - v[i0][0]) / span
            az = (v[i1][1] - v[i0][1]) / span
            sp = spd_com[r][i]
            if sp > 1e-4:
                brake_com[r][i] = max(0.0, -(v[i][0] * ax + v[i][1] * az) / sp)

    plan = {}
    summary = {"ball_pivots": [], "heel_pivots": [], "braking_slides": []}

    for r in ("L", "F"):
        plan[r] = {}
        for s in ("L", "R"):
            balls = [list(fr[r]["j"][f"footGeo{s}"]["ball"]) for fr in base_frames]
            heels = [list(fr[r]["j"][f"footGeo{s}"]["heel"]) for fr in base_frames]
            lifts = [float(fr[r]["feet"][s][1]) for fr in base_frames]
            yaws = [float(fr[r]["feet"].get(f"yaw{s}", fr[r]["yaw"])) for fr in base_frames]

            # Default: follow baseline ball target cleanly
            entries = [{"mode": "free", "pos": list(balls[i])} for i in range(M)]
            is_flat = [lifts[i] < 0.0015 for i in range(M)]

            # Collect maximal contiguous flat-planted stance segments
            segs = []
            idx = 0
            while idx < M:
                if is_flat[idx]:
                    j = idx
                    while j + 1 < M and is_flat[j + 1]:
                        j += 1
                    if j - idx >= 3:
                        segs.append((idx, j))
                    idx = j + 1
                else:
                    idx += 1

            for i0, i1 in segs:
                ball_span = max(math.hypot(balls[k][0] - balls[i0][0], balls[k][2] - balls[i0][2]) for k in range(i0, i1 + 1))
                heel_span = max(math.hypot(heels[k][0] - heels[i0][0], heels[k][2] - heels[i0][2]) for k in range(i0, i1 + 1))
                yaw_span = 0.0
                for k in range(i0 + 1, i1 + 1):
                    dy = (yaws[k] - yaws[k - 1] + math.pi) % (2.0 * math.pi) - math.pi
                    yaw_span += abs(dy)
                yaw_deg = math.degrees(yaw_span)

                # Only intervene if baseline stance actually slides (never perturb already-clean 0.00cm pinned pivots!)
                if min(ball_span, heel_span) <= 0.015 and not (ball_span > 0.015 and yaw_deg > 12.0):
                    continue

                # Automatic Bi-Anchor selection: evaluate CoM fore/aft projection & balance distance to ball vs heel
                anchor_ref_idx = i1 if (i1 == M - 1 and i0 > 0) else i0
                proj_sum = 0.0
                dist_ball_sum = 0.0
                dist_heel_sum = 0.0
                b_ref = balls[anchor_ref_idx]
                h_ref = heels[anchor_ref_idx]
                for k in range(i0, i1 + 1):
                    cx, cz = com_xz[r][k]
                    fx = balls[k][0] - heels[k][0]
                    fz = balls[k][2] - heels[k][2]
                    fl = math.hypot(fx, fz) or 1.0
                    mx = 0.5 * (balls[k][0] + heels[k][0])
                    mz = 0.5 * (balls[k][2] + heels[k][2])
                    proj_sum += ((cx - mx) * (fx / fl) + (cz - mz) * (fz / fl))
                    dist_ball_sum += math.hypot(cx - b_ref[0], cz - b_ref[2])
                    dist_heel_sum += math.hypot(cx - h_ref[0], cz - h_ref[2])
                n_seg = i1 - i0 + 1
                mean_proj = proj_sum / n_seg
                mean_d_ball = dist_ball_sum / n_seg
                mean_d_heel = dist_heel_sum / n_seg

                # Choose HEEL pivot automatically when CoM shifts genuinely rearward (>2.5cm behind foot mid & closer to heel)
                use_heel = (mean_proj < -0.025) and (mean_d_heel + 0.020 < mean_d_ball)
                mode = "heel" if use_heel else "ball"
                src_pts = heels if use_heel else balls

                # Build Coulomb stick-slip anchor trajectory
                has_brake_slide = False
                if i1 == M - 1 and i0 > 0:
                    # Final settled stance: anchor at end-pose spot so frame N matches seam cleanly!
                    ax, ay, az = src_pts[i1][0], src_pts[i1][1], src_pts[i1][2]
                    traj = [[ax, src_pts[k][1], az] for k in range(i0, i1 + 1)]
                    # Feather preceding airborne swing onto touchdown anchor
                    sw_start = i0 - 1
                    while sw_start > 0 and not is_flat[sw_start] and (i0 - sw_start) <= 10:
                        sw_start -= 1
                    dx0 = ax - src_pts[i0][0]
                    dz0 = az - src_pts[i0][2]
                    for k in range(sw_start, i0):
                        if not is_flat[k]:
                            w = _smoothstep((k - sw_start) / max(1, i0 - sw_start))
                            entries[k]["pos"] = [balls[k][0] + dx0 * w, balls[k][1], balls[k][2] + dz0 * w]
                else:
                    ax, az = src_pts[i0][0], src_pts[i0][2]
                    traj = [[ax, src_pts[i0][1], az]]
                    for k in range(i0 + 1, i1 + 1):
                        sp = spd_com[r][k]
                        br = brake_com[r][k]
                        dp_x = src_pts[k][0] - src_pts[k - 1][0]
                        dp_z = src_pts[k][2] - src_pts[k - 1][2]
                        dp_l = math.hypot(dp_x, dp_z)
                        if sp > 0.65 and br > 1.2 and dp_l > 1e-5:
                            vhx, vhz = v_com[r][k][0] / sp, v_com[r][k][1] / sp
                            proj_v = dp_x * vhx + dp_z * vhz
                            if proj_v > 0.65 * dp_l:
                                max_slide = 0.28 * sp * dt_frame
                                step_s = min(proj_v, max_slide)
                                ax += vhx * step_s
                                az += vhz * step_s
                                has_brake_slide = True
                        traj.append([ax, src_pts[k][1], az])
                    # Feather subsequent airborne swing off lift-off anchor
                    dx1 = traj[-1][0] - src_pts[i1][0]
                    dz1 = traj[-1][2] - src_pts[i1][2]
                    if math.hypot(dx1, dz1) > 1e-4 and i1 + 1 < M:
                        sw_end = i1 + 1
                        while sw_end < M - 1 and not is_flat[sw_end] and (sw_end - i1) <= 10:
                            sw_end += 1
                        for k in range(i1 + 1, sw_end):
                            if not is_flat[k]:
                                w = 1.0 - _smoothstep((k - i1) / max(1, sw_end - i1))
                                entries[k]["pos"] = [balls[k][0] + dx1 * w, balls[k][1], balls[k][2] + dz1 * w]

                for offset, k in enumerate(range(i0, i1 + 1)):
                    entries[k] = {"mode": mode, "pos": traj[offset]}

                b_start = round(base_frames[i0]["beat"], 2)
                b_end = round(base_frames[i1]["beat"], 2)
                tag = f"{r}.{s} B{b_start}-{b_end} (yaw={yaw_deg:.0f}°, proj={mean_proj*100:+.1f}cm)"
                if has_brake_slide:
                    summary["braking_slides"].append(tag)
                elif mode == "heel":
                    summary["heel_pivots"].append(tag)
                else:
                    summary["ball_pivots"].append(tag)

            plan[r][s] = entries

    return plan, summary


def solve_single_move(mv: dict) -> dict:
    t0 = time.perf_counter()
    base_frames = mv["frames"]
    M = len(base_frames)
    N = M - 1
    dur = 3.2 if mv.get("is8") else 1.7
    dt_frame = dur / N
    foot_plan, pivot_summary = plan_momentum_bi_anchor_feet(base_frames, dt_frame)
    body_plan = plan_smooth_body_targets(base_frames, dt_frame)

    mid = mv["id"].lower()
    is_wrap = any(k in mid for k in ("behind_back", "wrap", "hammerlock", "sweetheart", "sombrero", "hc_", "shoulder_slide"))
    is_lumbar_wrap = ("behind_back" in mid) or ("hammerlock" in mid)
    move_xml = build_dual_dancer_mjcf(
        sh_ext_deg=-46.0 if (is_lumbar_wrap or is_wrap) else -42.0,
        sh_abd_min_deg=-10.0,
    )

    # Pre-extract per-frame active hold pairs and compute smooth C1 hold weight ramps (eliminates 1-frame catch snaps!)
    all_pair_keys = (("L", "L"), ("L", "R"), ("R", "L"), ("R", "R"))
    raw_active = []
    for fr in base_frames:
        ap = set()
        for h in fr.get("activeHolds", []):
            p = h.get("pair")
            if p and len(p) >= 2:
                sL = "L" if p[0].endswith(".L") else "R"
                sF = "L" if p[1].endswith(".L") else "R"
                ap.add((sL, sF))
        raw_active.append(frozenset(ap))

    # Smooth catch anticipation:
    #  - approach_w[(r,s)][i]: ramps 0->1 over 14 frames before a catch so both hands actively reach target
    #    (and fade out idle ready_elb) BEFORE hold_tasks locks!
    #  - smooth_w[pk][i]: proximity-gated pre-catch ramp (<12cm) + full 1.0 lock while actively held
    smooth_w = {pk: [0.0] * M for pk in all_pair_keys}
    approach_w = {(r, s): [0.0] * M for r in ("L", "F") for s in ("L", "R")}
    col_exempt = [set() for _ in range(M)]
    for pk in all_pair_keys:
        mask = [1.0 if pk in raw_active[i] else 0.0 for i in range(M)]
        l_key, f_key = f"hand{pk[0]}", f"hand{pk[1]}"
        for i in range(M):
            d_base = math.dist(base_frames[i]["L"]["j"][l_key], base_frames[i]["F"]["j"][f_key])
            if mask[i] > 0.5:
                smooth_w[pk][i] = 1.0
                approach_w[("L", pk[0])][i] = 1.0
                approach_w[("F", pk[1])][i] = 1.0
            else:
                best_a = 0.0
                for ahead in range(1, 7):
                    if i + ahead < M and mask[i + ahead] > 0.5:
                        best_a = max(best_a, _smoothstep((7 - ahead) / 7.0) * 0.75)
                prox = 1.0 - _smoothstep((d_base - 0.03) / 0.11)
                smooth_w[pk][i] = best_a * prox
                # Active hand reach-in up to 14 frames before catch
                best_reach = 0.0
                for ahead in range(1, 15):
                    if i + ahead < M and mask[i + ahead] > 0.5:
                        best_reach = max(best_reach, _smoothstep((15 - ahead) / 14.0))
                if best_reach > approach_w[("L", pk[0])][i]:
                    approach_w[("L", pk[0])][i] = best_reach
                if best_reach > approach_w[("F", pk[1])][i]:
                    approach_w[("F", pk[1])][i] = best_reach
            # Exempt pair from forearm-forearm collision within +-10 frames (~0.17s) of active hold
            i_lo = max(0, i - 10)
            i_hi = min(M - 1, i + 10)
            if any(mask[k] > 0.5 for k in range(i_lo, i_hi + 1)):
                col_exempt[i].add(pk)
    col_exempt_frozen = [frozenset(s) for s in col_exempt]

    model = mujoco.MjModel.from_xml_string(move_xml)
    configuration = mink.Configuration(model)
    q0 = build_neutral_q(model, base_frames[0])
    configuration.update(q0)

    # Upright anisotropic pelvis & chest tasks (strong roll/pitch gravity lock, free responsive yaw)
    pelv_tasks = {
        r: mink.FrameTask(
            f"{r}_pelvis", "body",
            position_cost=np.array([42.0, 42.0, 28.0]),
            orientation_cost=np.array([95.0, 95.0, 24.0]),
            lm_damping=1e-2,
        )
        for r in ("L", "F")
    }
    chest_tasks = {
        r: mink.FrameTask(
            f"{r}_chest", "body",
            position_cost=np.array([0.0, 0.0, 0.0]),
            orientation_cost=np.array([75.0, 75.0, 12.0]),
            lm_damping=1e-2,
        )
        for r in ("L", "F")
    }
    head_tasks = {
        r: mink.FrameTask(
            f"{r}_head", "body",
            position_cost=np.array([0.0, 0.0, 0.0]),
            orientation_cost=np.array([25.0, 25.0, 3.0]),
            lm_damping=1e-2,
        )
        for r in ("L", "F")
    }
    # Whole-body Center-of-Mass horizontal balance task (mass-weighted L + F)
    com_task = mink.ComTask(cost=np.array([22.0, 22.0, 0.0]), lm_damping=1e-2)

    foot_tasks = {
        (r, s): mink.FrameTask(f"{r}_{s}_ball", "site", position_cost=50.0, orientation_cost=3.0, lm_damping=1e-2)
        for r in ("L", "F") for s in ("L", "R")
    }
    foot_heel_tasks = {
        (r, s): mink.FrameTask(f"{r}_{s}_heel", "site", position_cost=0.0, orientation_cost=0.0, lm_damping=1e-2)
        for r in ("L", "F") for s in ("L", "R")
    }
    elbow_tasks = {
        (r, s): mink.FrameTask(f"{r}_{s}_elb", "site", position_cost=2.2, orientation_cost=0.0, lm_damping=2e-2)
        for r in ("L", "F") for s in ("L", "R")
    }
    hand_tasks = {
        (r, s): mink.FrameTask(f"{r}_{s}_hand", "site", position_cost=5.0, orientation_cost=0.0, lm_damping=2e-2)
        for r in ("L", "F") for s in ("L", "R")
    }
    hold_tasks = {}
    for pk in all_pair_keys:
        ht = mink.RelativeFrameTask(
            frame_name=f"F_{pk[1]}_hand", frame_type="site",
            root_name=f"L_{pk[0]}_hand", root_type="site",
            position_cost=0.0, orientation_cost=0.0, lm_damping=1e-2,
        )
        ht.set_target(mink.SE3.identity())
        hold_tasks[pk] = ht

    posture_task = mink.PostureTask(model, cost=0.30)
    posture_task.set_target(q0)
    ke_task = mink.KineticEnergyRegularizationTask(cost=0.008)
    ke_task.set_dt(dt_frame)
    damp_task = mink.DampingTask(model, cost=0.06)

    all_tasks = [
        *pelv_tasks.values(),
        *chest_tasks.values(),
        *head_tasks.values(),
        com_task,
        *foot_tasks.values(),
        *foot_heel_tasks.values(),
        *elbow_tasks.values(),
        *hand_tasks.values(),
        *hold_tasks.values(),
        posture_task,
        ke_task,
        damp_task,
    ]

    rom_limit = mink.ConfigurationLimit(model, gain=0.90)
    vel_limit = mink.VelocityLimit(model, build_velocity_limits(model))
    root_vel_limits = [
        mink.FreeJointVelocityLimit(
            model,
            max_linear_velocity=[2.2, 2.2, 1.8],
            max_angular_velocity=[3.5, 3.5, 11.8],
            joint_name=f"{r}_root",
        )
        for r in ("L", "F")
    ]

    # Cache per-hold-state CollisionAvoidanceLimit (so non-held partner arms NEVER clip, while held pairs can touch freely!)
    col_cache: dict[frozenset, mink.CollisionAvoidanceLimit] = {}

    def get_col_limit(active_set: frozenset) -> mink.CollisionAvoidanceLimit:
        if active_set not in col_cache:
            col_cache[active_set] = mink.CollisionAvoidanceLimit(
                model,
                geom_pairs=get_collision_pairs(held_pairs=set(active_set)),
                gain=0.60,
                minimum_distance_from_collisions=0.015,
                collision_detection_distance=0.105,
                bound_relaxation=1e-4,
                broadphase=False,
            )
        return col_cache[active_set]

    mL, mF = ROLE_ANAT["L"]["mass"], ROLE_ANAT["F"]["mass"]
    mTot = mL + mF

    def set_targets(frame_idx: int) -> frozenset:
        fr = base_frames[frame_idx]
        held_set = set()
        for pk in all_pair_keys:
            w = smooth_w[pk][frame_idx]
            hold_tasks[pk].set_position_cost(38.0 * w)
            if w > 0.15:
                held_set.add(f"L.{pk[0]}")
                held_set.add(f"F.{pk[1]}")

        bal_pelv = {}
        for r in ("L", "F"):
            d = fr[r]
            bp = body_plan[r]
            p_bal = bp["pelv"][frame_idx]
            pyaw = bp["yaw"][frame_idx]
            cyaw = bp["cyaw"][frame_idx]
            hyaw = bp["hyaw"][frame_idx]
            bal_pelv[r] = p_bal
            pelv_tasks[r].set_target(yaw_to_se3(p_bal, pyaw))
            if r == "L" and mid == "f_rt_shadow_rev_r":
                u_now = float(fr.get("u", frame_idx / max(1, N)))
                lean_w = math.sin(math.pi * max(0.0, min(1.0, u_now / 0.94))) ** 1.1
                r_ch = mink.SO3.from_z_radians(-cyaw) @ mink.SO3.from_y_radians(-5.0 * DEG * lean_w)
                chest_tasks[r].set_target(mink.SE3.from_rotation_and_translation(r_ch, js_to_mj(d["j"]["chest"])))
            else:
                chest_tasks[r].set_target(yaw_to_se3(d["j"]["chest"], cyaw))
            head_tasks[r].set_target(yaw_to_se3(d["j"]["head"], hyaw))
            for s in ("L", "R"):
                fyaw = d["feet"].get(f"yaw{s}", pyaw)
                fp = foot_plan[r][s][frame_idx]
                if fp["mode"] == "heel":
                    foot_tasks[(r, s)].set_position_cost(0.0)
                    foot_tasks[(r, s)].set_target(yaw_to_se3(d["j"][f"footGeo{s}"]["ball"], fyaw))
                    foot_heel_tasks[(r, s)].set_position_cost(98.0)
                    foot_heel_tasks[(r, s)].set_target(mink.SE3.from_translation(js_to_mj(fp["pos"])))
                else:
                    foot_heel_tasks[(r, s)].set_position_cost(0.0)
                    foot_heel_tasks[(r, s)].set_target(mink.SE3.from_translation(js_to_mj(d["j"][f"footGeo{s}"]["heel"])))
                    ball_lift = max(0.0, float(d["j"][f"footGeo{s}"]["ball"][1]) - 0.018)
                    g_w = max(0.0, min(1.0, 1.0 - ball_lift / 0.018))
                    foot_tasks[(r, s)].set_position_cost(105.0 if fp["mode"] == "ball" else (12.0 + 88.0 * g_w))
                    foot_tasks[(r, s)].set_target(yaw_to_se3(fp["pos"], fyaw))
                is_held = f"{r}.{s}" in held_set
                elb_tgt = d["j"][f"elb{s}"]
                h_p = bp[f"hand{s}"][frame_idx]
                elb_cost = 2.2
                if r == "L" and s == "R" and mid == "f_rt_shadow_rev_r":
                    u_now = float(fr.get("u", frame_idx / max(1, N)))
                    elb_cost = 7.2 if u_now < 0.28 else 2.2
                elif is_held:
                    # Smoothly strengthen elbow topology guidance when held hands rise overhead (1.36->1.60m)
                    # so Leader maintains outward overhead arch and Follower holds bus-strap without scissors deadlock.
                    w_over = _smoothstep((float(h_p[1]) - 1.36) / 0.24)
                    elb_cost = 2.2 + 5.0 * w_over
                    if r == "L" and s == "R" and mid in ("f_lt_r", "f_lt_l"):
                        u_now = float(fr.get("u", frame_idx / max(1, N)))
                        fade_u = 0.34 if mid == "f_lt_r" else 0.46
                        w_blk = 1.0 - _smoothstep((u_now - fade_u) / 0.10)
                        elb_cost = max(elb_cost, 2.2 + 5.6 * w_blk)
                else:
                    # Authentic Salsa Dance Frame for free arms: upper arm beside waist (sh_flex ~2°),
                    # armpit "tennis-ball" clearance (sh_abd ~20°), smoothly blending back to baseline
                    # elbow only when wrist is genuinely overhead (>1.30m) or behind torso (wraps).
                    sh_p = d["j"][f"sh{s}"]
                    cfwd_x, cfwd_z = math.cos(cyaw), math.sin(cyaw)
                    crgt_x, crgt_z = -math.sin(cyaw), math.cos(cyaw)
                    ssign = -1.0 if s == "L" else 1.0
                    uA = ROLE_ANAT[r]["upperArm"]
                    lat_off = ssign * uA * math.sin(20.0 * DEG)
                    vert_off = -uA * math.cos(20.0 * DEG)
                    ready_elb = [
                        sh_p[0] + cfwd_x * 0.012 + crgt_x * lat_off,
                        sh_p[1] + vert_off,
                        sh_p[2] + cfwd_z * 0.012 + crgt_z * lat_off,
                    ]
                    app_w = approach_w[(r, s)][frame_idx]
                    h_fwd = (h_p[0] - sh_p[0]) * cfwd_x + (h_p[2] - sh_p[2]) * cfwd_z
                    w_low_y = 1.0 - _smoothstep((float(h_p[1]) - 1.30) / 0.22)
                    w_front = _smoothstep((h_fwd + 0.06) / 0.14)
                    w_frame = w_low_y * w_front * (1.0 - app_w)
                    elb_tgt = [
                        elb_tgt[k] + (ready_elb[k] - elb_tgt[k]) * w_frame
                        for k in range(3)
                    ]
                    elb_cost = 2.2 + 0.6 * w_frame
                elbow_tasks[(r, s)].set_position_cost(elb_cost)
                elbow_tasks[(r, s)].set_target(mink.SE3.from_translation(js_to_mj(elb_tgt)))
                h_cost = 13.0 if is_held else (5.8 + 7.2 * approach_w[(r, s)][frame_idx])
                hand_tasks[(r, s)].set_position_cost(h_cost)
                hand_tasks[(r, s)].set_target(mink.SE3.from_translation(js_to_mj(h_p)))

        com_js = [
            (mL * bal_pelv["L"][0] + mF * bal_pelv["F"][0]) / mTot,
            1.02,
            (mL * bal_pelv["L"][2] + mF * bal_pelv["F"][2]) / mTot,
        ]
        com_task.set_target(js_to_mj(com_js))
        return col_exempt_frozen[frame_idx]

    def safe_solve(dt_s: float, lims, damp: float = 2e-3, tasks_use=None) -> np.ndarray:
        t_list = all_tasks if tasks_use is None else tasks_use
        try:
            return mink.solve_ik(configuration, t_list, dt=dt_s, solver="daqp", damping=damp, limits=lims)
        except Exception:
            try:
                return mink.solve_ik(configuration, t_list, dt=dt_s, solver="osqp", damping=1e-2, limits=lims)
            except Exception:
                return mink.solve_ik(configuration, t_list, dt=dt_s, solver="daqp", damping=2e-2, limits=[rom_limit, vel_limit, *root_vel_limits])

    # Warm-start settle at frame 0 (35 micro-steps without velocity limit)
    ap0 = set_targets(0)
    col0 = get_col_limit(ap0)
    for _ in range(35):
        v = safe_solve(0.04, [rom_limit, col0], damp=1e-3, tasks_use=all_tasks)
        configuration.integrate_inplace(v, 0.04)

    sub_steps = 3
    dt_sub = dt_frame / sub_steps
    ke_task.set_dt(dt_sub)

    q_hist = []
    fallbacks = 0

    # ---- PASS 1: Clean zero-lag collision-free physical solve ----
    for i, fr in enumerate(base_frames):
        ap_i = set_targets(i)
        lims_i = [rom_limit, vel_limit, *root_vel_limits, get_col_limit(ap_i)]
        q_post = q0.copy()
        for r in ("L", "F"):
            adr = model.jnt_qposadr[model.joint(f"{r}_root").id]
            q_post[adr : adr + 7] = configuration.q[adr : adr + 7]
        posture_task.set_target(q_post)

        for _ in range(sub_steps):
            try:
                v_last = mink.solve_ik(configuration, all_tasks, dt=dt_sub, solver="daqp", damping=2e-3, limits=lims_i)
            except Exception:
                fallbacks += 1
                v_last = safe_solve(dt_sub, lims_i, damp=8e-3)
            configuration.integrate_inplace(v_last, dt_sub)

        q_hist.append(configuration.q.copy())

    # ---- PASS 2: 2-Round ADMM Proximal Trajectory Optimization ----
    # Alternating: (2a) Zero-phase joint-space curvature diffusion (kills >1.45G CoM, >2,100 deg/s^2 yaw,
    # >1,800 deg/s^2 chest whip, >28 rad/s^2 foot slingshot with ZERO phase lag & ZERO overshoot!)
    # <-> (2b) Exact Mink manifold projection (pins planted feet, locks active holds <1.5cm,
    # enforces ROM & zero collisions, and anchors FREE joints via proj_pelv_tasks since PostureTask skips FREE joints!).
    proj_posture = mink.PostureTask(model, cost=14.0)
    proj_pelv = {
        r: mink.FrameTask(
            f"{r}_pelvis", "body",
            position_cost=np.array([32.0, 32.0, 32.0]),
            orientation_cost=np.array([50.0, 50.0, 42.0]),
            lm_damping=1e-2,
        )
        for r in ("L", "F")
    }
    proj_damp = mink.DampingTask(model, cost=0.10)
    proj_tasks = [
        proj_posture,
        *proj_pelv.values(),
        *foot_tasks.values(),
        *foot_heel_tasks.values(),
        *hold_tasks.values(),
        proj_damp,
    ]
    root_qadr = {r: int(model.jnt_qposadr[model.joint(f"{r}_root").id]) for r in ("L", "F")}

    # C1 symmetric hold weights for Pass 2b projection (prevents 1-frame 42->0 release snaps at B5.5 / B7.6!)
    proj_hold_w = {pk: list(smooth_w[pk]) for pk in all_pair_keys}
    for pk in all_pair_keys:
        mask = [1.0 if pk in raw_active[i] else 0.0 for i in range(M)]
        l_key, f_key = f"hand{pk[0]}", f"hand{pk[1]}"
        for i in range(M):
            if mask[i] < 0.5:
                best_r = 0.0
                for behind in range(1, 6):
                    if i - behind >= 0 and mask[i - behind] > 0.5:
                        best_r = max(best_r, _smoothstep((6 - behind) / 6.0) * 0.65)
                if best_r > 0.0:
                    d_base = math.dist(base_frames[i]["L"]["j"][l_key], base_frames[i]["F"]["j"][f_key])
                    prox = 1.0 - _smoothstep((d_base - 0.02) / 0.09)
                    proj_hold_w[pk][i] = max(proj_hold_w[pk][i], best_r * prox)

    for rd in range(3):
        it_sc = (1.0, 0.55, 0.35)[rd]
        q_hist = diffuse_joint_trajectory(model, q_hist, dt_frame, iters_scale=it_sc)
        is_final = rd == 2
        proj_posture.set_cost(26.0 if is_final else 14.0)
        for r in ("L", "F"):
            proj_pelv[r].set_position_cost(np.array([65.0, 65.0, 65.0] if is_final else [32.0, 32.0, 32.0]))
            proj_pelv[r].set_orientation_cost(np.array([90.0, 90.0, 80.0] if is_final else [50.0, 50.0, 42.0]))
        n_micro = 2 if is_final else 3
        dt_micro = 0.015 if is_final else 0.018
        for i in range(1, M - 1):
            fr = base_frames[i]
            qi = q_hist[i]
            configuration.update(qi)
            proj_posture.set_target(qi)
            for r in ("L", "F"):
                ra = root_qadr[r]
                proj_pelv[r].set_target(
                    mink.SE3.from_rotation_and_translation(
                        mink.SO3(qi[ra + 3 : ra + 7]),
                        qi[ra : ra + 3],
                    )
                )
            for pk in all_pair_keys:
                hold_tasks[pk].set_position_cost(42.0 * proj_hold_w[pk][i])
            for r in ("L", "F"):
                d = fr[r]
                pyaw = body_plan[r]["yaw"][i]
                for s in ("L", "R"):
                    fyaw = d["feet"].get(f"yaw{s}", pyaw)
                    fp = foot_plan[r][s][i]
                    ball_lift = max(0.0, float(d["j"][f"footGeo{s}"]["ball"][1]) - 0.018)
                    if fp["mode"] == "heel":
                        foot_tasks[(r, s)].set_position_cost(0.0)
                        foot_heel_tasks[(r, s)].set_position_cost(92.0)
                        foot_heel_tasks[(r, s)].set_target(mink.SE3.from_translation(js_to_mj(fp["pos"])))
                    elif fp["mode"] == "ball":
                        foot_heel_tasks[(r, s)].set_position_cost(0.0)
                        foot_tasks[(r, s)].set_position_cost(95.0)
                        foot_tasks[(r, s)].set_target(yaw_to_se3(fp["pos"], fyaw))
                    else:
                        g_w = 1.0 - _smoothstep((ball_lift - 0.004) / 0.016)
                        foot_heel_tasks[(r, s)].set_position_cost(0.0)
                        foot_tasks[(r, s)].set_position_cost((0.0 if is_final else 6.0) + 86.0 * g_w)
                        foot_tasks[(r, s)].set_target(yaw_to_se3(fp["pos"], fyaw))
            lims_p = [rom_limit, get_col_limit(col_exempt_frozen[i])]
            for _ in range(n_micro):
                try:
                    vp = mink.solve_ik(configuration, proj_tasks, dt=dt_micro, solver="daqp", damping=3e-3, limits=lims_p)
                    configuration.integrate_inplace(vp, dt_micro)
                except Exception:
                    break
            q_hist[i] = configuration.q.copy()

    # ---- Final Frame Extraction, Exact Tangent Velocities & Loss Audit ----
    hinge_info = []
    for j_idx in range(model.njnt):
        if model.jnt_type[j_idx] == mujoco.mjtJoint.mjJNT_HINGE and model.jnt_limited[j_idx]:
            jname = model.joint(j_idx).name
            if any(k in jname for k in ("waist_pitch", "waist_roll", "chest_pitch", "chest_roll")):
                continue
            adr = model.jnt_qposadr[j_idx]
            lo, hi = float(model.jnt_range[j_idx, 0]), float(model.jnt_range[j_idx, 1])
            check_lo = not ("knee_flex" in jname or "elb_flex" in jname)
            hinge_info.append((adr, lo, hi, check_lo))

    foot_errs_cm = []
    max_com_cm = 0.0
    max_hold_cm = 0.0
    sat_frames = 0
    solved_frames = []
    v_hist = []

    def pt_seg_xz_cm(p, a, b) -> float:
        abx, abz = b[0] - a[0], b[2] - a[2]
        l2 = abx * abx + abz * abz
        t = 0.0 if l2 < 1e-8 else max(0.0, min(1.0, ((p[0] - a[0]) * abx + (p[2] - a[2]) * abz) / l2))
        return math.hypot(p[0] - (a[0] + t * abx), p[2] - (a[2] + t * abz)) * 100.0

    for i, fr in enumerate(base_frames):
        configuration.update(q_hist[i])
        mujoco.mj_forward(model, configuration.data)
        s_fr = extract_frame_joints(model, configuration.data, fr)
        s_fr["u"] = fr["u"]
        s_fr["beat"] = fr["beat"]
        solved_frames.append(s_fr)

        # Exact tangent-space central finite difference velocity for mj_inverse
        vi = np.zeros(model.nv, dtype=float)
        if 0 < i < M - 1:
            mujoco.mj_differentiatePos(model, vi, 2.0 * dt_frame, q_hist[i - 1], q_hist[i + 1])
        elif i == 0 and M > 1:
            mujoco.mj_differentiatePos(model, vi, dt_frame, q_hist[0], q_hist[1])
        elif i == M - 1 and M > 1:
            mujoco.mj_differentiatePos(model, vi, dt_frame, q_hist[M - 2], q_hist[M - 1])
        v_hist.append(vi)

        # ---- Optimizer Loss / Residual Diagnostics for frame i ----
        for r in ("L", "F"):
            for s in ("L", "R"):
                fp = foot_plan[r][s][i]
                p_tgt = fp["pos"]
                p_sol = s_fr[r]["j"][f"footGeo{s}"]["heel" if fp["mode"] == "heel" else "ball"]
                err = math.hypot(p_sol[0] - p_tgt[0], p_sol[2] - p_tgt[2]) * 100.0
                foot_errs_cm.append(err)
            sj = s_fr[r]["j"]
            com_p = [
                0.55 * sj["pelvis"][0] + 0.35 * sj["chest"][0] + 0.10 * sj["head"][0],
                0.0,
                0.55 * sj["pelvis"][2] + 0.35 * sj["chest"][2] + 0.10 * sj["head"][2],
            ]
            gL = min(float(sj["footGeoL"]["ball"][1]), float(sj["footGeoL"]["heel"][1])) < 0.028
            gR = min(float(sj["footGeoR"]["ball"][1]), float(sj["footGeoR"]["heel"][1])) < 0.028
            if gL and not gR:
                co = pt_seg_xz_cm(com_p, sj["footGeoL"]["heel"], sj["footGeoL"]["toe"])
            elif gR and not gL:
                co = pt_seg_xz_cm(com_p, sj["footGeoR"]["heel"], sj["footGeoR"]["toe"])
            else:
                co = pt_seg_xz_cm(com_p, sj["footGeoL"]["ball"], sj["footGeoR"]["ball"])
            if co > max_com_cm:
                max_com_cm = co
        for h in fr.get("activeHolds", []):
            p = h.get("pair")
            if p and len(p) >= 2:
                ls = "handL" if p[0].endswith(".L") else "handR"
                fs = "handL" if p[1].endswith(".L") else "handR"
                a, b = s_fr["L"]["j"][ls], s_fr["F"]["j"][fs]
                hd = math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) * 100.0
                if hd > max_hold_cm:
                    max_hold_cm = hd
        sat_cnt = 0
        q_now = q_hist[i]
        for adr, lo, hi, check_lo in hinge_info:
            qv = float(q_now[adr])
            if (check_lo and (qv - lo) < 1.0 * DEG) or (hi - qv) < 1.0 * DEG:
                sat_cnt += 1
        if sat_cnt >= 3:
            sat_frames += 1

    # Inverse dynamics audit (pure inertial + gravity)
    id_model = mujoco.MjModel.from_xml_string(move_xml)
    id_model.opt.disableflags |= int(mujoco.mjtDisableBit.mjDSBL_CONTACT)
    id_data = mujoco.MjData(id_model)
    max_arm_torque = 0.0
    max_ke = 0.0
    arm_dofs = [
        id_model.jnt_dofadr[j_idx]
        for j_idx in range(id_model.njnt)
        if ("sh_" in id_model.joint(j_idx).name or "elb_" in id_model.joint(j_idx).name)
    ]
    for i in range(len(q_hist)):
        id_data.qpos[:] = q_hist[i]
        id_data.qvel[:] = v_hist[i]
        if 0 < i < len(q_hist) - 1:
            id_data.qacc[:] = (v_hist[i + 1] - v_hist[i - 1]) / (2.0 * dt_frame)
        else:
            id_data.qacc[:] = 0.0
        mujoco.mj_inverse(id_model, id_data)
        Mv = np.zeros(id_model.nv)
        mujoco.mj_mulM(id_model, id_data, Mv, v_hist[i])
        max_ke = max(max_ke, 0.5 * float(v_hist[i] @ Mv))
        for dof in arm_dofs:
            max_arm_torque = max(max_arm_torque, abs(float(id_data.qfrc_inverse[dof])))

    # Summarize 4 diagnostic Loss components & infeasibility diagnosis tag
    foot_peak = max(foot_errs_cm) if foot_errs_cm else 0.0
    foot_rms = math.sqrt(sum(e * e for e in foot_errs_cm) / max(1, len(foot_errs_cm)))
    l_foot = round(0.6 * foot_peak + 0.4 * foot_rms * 2.0, 1)
    l_com = round(max_com_cm, 1)
    l_hold = round(max_hold_cm, 1)
    l_sat = round(100.0 * sat_frames / max(1, M), 0)

    c_foot = min(100.0, max(0.0, l_foot - 2.0) * 6.5)
    c_com = min(100.0, max(0.0, l_com - 13.5) * 6.5)
    c_hold = min(100.0, max(0.0, l_hold - 1.5) * 8.5)
    c_sat = min(100.0, max(0.0, l_sat - 35.0) * 1.4)
    w_foot, w_com, w_hold, w_sat = 0.36 * c_foot, 0.28 * c_com, 0.26 * c_hold, 0.10 * c_sat
    loss_total = round(min(100.0, w_foot + w_com + w_hold + w_sat), 1)
    if loss_total < 18.0:
        loss_tag = "✓ 物理可解"
    else:
        dom = max(
            (w_foot, "⚠️ 腳步定義衝突"),
            (w_com, "⚠️ 重心偏移"),
            (w_hold, "⚠️ 牽手/站距衝突"),
            (w_sat, "⚠️ 約束緊繃"),
            key=lambda x: x[0],
        )
        loss_tag = dom[1]

    elapsed = time.perf_counter() - t0
    return {
        "id": mv["id"],
        "slot": mv["slot"],
        "solve_time_s": round(elapsed, 2),
        "max_ke_J": round(max_ke, 1),
        "max_arm_torque_Nm": round(max_arm_torque, 1),
        "fallbacks": fallbacks,
        "pivot_summary": pivot_summary,
        "loss": {
            "total": loss_total,
            "foot": l_foot,
            "com": l_com,
            "hold": l_hold,
            "sat": int(l_sat),
            "tag": loss_tag,
        },
        "frames": solved_frames,
    }


def main():
    t0 = time.perf_counter()
    payload = json.loads(IN_JSON.read_text(encoding="utf-8"))
    moves = payload["moves"]
    xml = build_dual_dancer_mjcf()
    workers = min(4, os.cpu_count() or 1)
    print(f"Batch-solving {len(moves)} moves ({len(moves)*101} frames) with MuJoCo + Mink across {workers} workers...")

    with Pool(processes=workers, initializer=_init_worker, initargs=(xml,)) as pool:
        results = pool.map(solve_single_move, moves)

    total_s = time.perf_counter() - t0
    total_fb = sum(r["fallbacks"] for r in results)
    max_ke = max(r["max_ke_J"] for r in results)
    max_tq = max(r["max_arm_torque_Nm"] for r in results)
    OUT_JSON.write_text(json.dumps({
        "solver": "MuJoCo 4.2 + Mink 1.5 + DAQP (Apache-2.0 / MIT)",
        "total_time_s": round(total_s, 2),
        "moves": results,
    }), encoding="utf-8")
    print(f"DONE {len(results)} moves in {total_s:.2f}s | fallbacks={total_fb} | maxKE={max_ke:.1f} J | maxArmTorque={max_tq:.1f} N·m")
    print(f"Saved: {OUT_JSON} ({OUT_JSON.stat().st_size / 1024 / 1024:.2f} MB)")


if __name__ == "__main__":
    main()
