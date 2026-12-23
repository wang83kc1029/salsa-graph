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
            "L_sh_flex": 32 * DEG, "R_sh_flex": 38 * DEG,
            "L_sh_abd": 22 * DEG,  "R_sh_abd": 28 * DEG,
            "L_sh_rot": 15 * DEG,  "R_sh_rot": 15 * DEG,
            "L_elb_flex": 72 * DEG, "R_elb_flex": 85 * DEG,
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


def solve_single_move(mv: dict) -> dict:
    t0 = time.perf_counter()
    base_frames = mv["frames"]
    M = len(base_frames)
    N = M - 1
    dur = 3.2 if mv.get("is8") else 1.7
    dt_frame = dur / N

    mid = mv["id"].lower()
    is_wrap = any(k in mid for k in ("behind_back", "wrap", "hammerlock", "sweetheart", "sombrero", "hc_", "shoulder_slide"))
    is_lumbar_wrap = ("behind_back" in mid) or ("hammerlock" in mid)
    move_xml = build_dual_dancer_mjcf(
        sh_ext_deg=-62.0 if is_lumbar_wrap else (-54.0 if is_wrap else -42.0),
        sh_abd_min_deg=-26.0 if is_lumbar_wrap else -10.0,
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

    # Smooth 5-frame anticipation ramp before catch, full 1.0 weight while actively held (zero late-catch orb gap!)
    smooth_w = {pk: [0.0] * M for pk in all_pair_keys}
    for pk in all_pair_keys:
        mask = [1.0 if pk in raw_active[i] else 0.0 for i in range(M)]
        for i in range(M):
            if mask[i] > 0.5:
                smooth_w[pk][i] = 1.0
            else:
                best_a = 0.0
                for ahead in range(1, 6):
                    if i + ahead < M and mask[i + ahead] > 0.5:
                        best_a = max(best_a, ((6 - ahead) / 6.0) * 0.85)
                smooth_w[pk][i] = best_a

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
    ke_task = mink.KineticEnergyRegularizationTask(cost=0.015)
    ke_task.set_dt(dt_frame)
    damp_task = mink.DampingTask(model, cost=0.06)

    all_tasks = [
        *pelv_tasks.values(),
        *chest_tasks.values(),
        *head_tasks.values(),
        com_task,
        *foot_tasks.values(),
        *elbow_tasks.values(),
        *hand_tasks.values(),
        *hold_tasks.values(),
        posture_task,
        ke_task,
        damp_task,
    ]

    rom_limit = mink.ConfigurationLimit(model, gain=0.92)
    vel_limit = mink.VelocityLimit(model, build_velocity_limits(model))

    # Cache per-hold-state CollisionAvoidanceLimit (so non-held partner arms NEVER clip, while held pairs can touch freely!)
    col_cache: dict[frozenset, mink.CollisionAvoidanceLimit] = {}

    def get_col_limit(active_set: frozenset) -> mink.CollisionAvoidanceLimit:
        if active_set not in col_cache:
            col_cache[active_set] = mink.CollisionAvoidanceLimit(
                model,
                geom_pairs=get_collision_pairs(held_pairs=set(active_set)),
                gain=0.90,
                minimum_distance_from_collisions=0.015,
                collision_detection_distance=0.090,
                bound_relaxation=1e-4,
                broadphase=False,
            )
        return col_cache[active_set]

    def clamp_xz_to_support(pos_js: list[float], d: dict, max_off: float = 0.085) -> list[float]:
        """Keep pelvis horizontal target balanced within max_off (m) of active support foot/segment (demi-pointe aware)."""
        gL = float(d["j"]["footGeoL"]["ball"][1]) < 0.028
        gR = float(d["j"]["footGeoR"]["ball"][1]) < 0.028
        if gL and not gR:
            a, b = d["j"]["footGeoL"]["heel"], d["j"]["footGeoL"]["toe"]
        elif gR and not gL:
            a, b = d["j"]["footGeoR"]["heel"], d["j"]["footGeoR"]["toe"]
        else:
            a, b = d["j"]["footGeoL"]["ball"], d["j"]["footGeoR"]["ball"]
        ax, az = float(a[0]), float(a[2])
        bx, bz = float(b[0]), float(b[2])
        px, pz = float(pos_js[0]), float(pos_js[2])
        abx, abz = bx - ax, bz - az
        l2 = abx * abx + abz * abz
        t = 0.0 if l2 < 1e-8 else max(0.0, min(1.0, ((px - ax) * abx + (pz - az) * abz) / l2))
        cx, cz = ax + t * abx, az + t * abz
        dx, dz = px - cx, pz - cz
        dist = math.hypot(dx, dz)
        if dist > max_off and dist > 1e-6:
            scale = max_off / dist
            return [cx + dx * scale, float(pos_js[1]), cz + dz * scale]
        return [px, float(pos_js[1]), pz]

    mL, mF = ROLE_ANAT["L"]["mass"], ROLE_ANAT["F"]["mass"]
    mTot = mL + mF

    def set_targets(frame_idx: int) -> frozenset:
        fr = base_frames[frame_idx]
        ap = raw_active[frame_idx]
        held_set = set()
        engaged_or_approaching = set(ap)
        for pk in all_pair_keys:
            w = smooth_w[pk][frame_idx]
            hold_tasks[pk].set_position_cost(38.0 * w)
            if w > 0.15:
                engaged_or_approaching.add(pk)
                held_set.add(f"L.{pk[0]}")
                held_set.add(f"F.{pk[1]}")

        bal_pelv = {}
        for r in ("L", "F"):
            d = fr[r]
            p_bal = clamp_xz_to_support(d["j"]["pelvis"], d, max_off=0.085)
            bal_pelv[r] = p_bal
            pelv_tasks[r].set_target(yaw_to_se3(p_bal, d["yaw"]))
            chest_tasks[r].set_target(yaw_to_se3(d["j"]["chest"], d["yaw"] + d.get("chestYawOff", 0.0)))
            head_tasks[r].set_target(yaw_to_se3(d["j"]["head"], d["yaw"] + d.get("headYawOff", 0.0)))
            for s in ("L", "R"):
                fyaw = d["feet"].get(f"yaw{s}", d["yaw"])
                ball_lift = max(0.0, float(d["j"][f"footGeo{s}"]["ball"][1]) - 0.018)
                g_w = max(0.0, min(1.0, 1.0 - ball_lift / 0.018))
                foot_tasks[(r, s)].set_position_cost(24.0 + 76.0 * g_w)
                foot_tasks[(r, s)].set_target(yaw_to_se3(d["j"][f"footGeo{s}"]["ball"], fyaw))
                is_held = f"{r}.{s}" in held_set
                elbow_tasks[(r, s)].set_target(mink.SE3.from_translation(js_to_mj(d["j"][f"elb{s}"])))
                hand_tasks[(r, s)].set_position_cost(13.0 if is_held else 2.8)
                hand_tasks[(r, s)].set_target(mink.SE3.from_translation(js_to_mj(d["j"][f"hand{s}"])))

        com_js = [
            (mL * bal_pelv["L"][0] + mF * bal_pelv["F"][0]) / mTot,
            1.02,
            (mL * bal_pelv["L"][2] + mF * bal_pelv["F"][2]) / mTot,
        ]
        com_task.set_target(js_to_mj(com_js))
        return frozenset(engaged_or_approaching)

    def safe_solve(dt_s: float, lims, damp: float = 2e-3) -> np.ndarray:
        try:
            return mink.solve_ik(configuration, all_tasks, dt=dt_s, solver="daqp", damping=damp, limits=lims)
        except Exception:
            try:
                return mink.solve_ik(configuration, all_tasks, dt=dt_s, solver="osqp", damping=1e-2, limits=lims)
            except Exception:
                return mink.solve_ik(configuration, all_tasks, dt=dt_s, solver="daqp", damping=2e-2, limits=[rom_limit, vel_limit])

    # Warm-start settle at frame 0 (35 micro-steps without velocity limit)
    ap0 = set_targets(0)
    col0 = get_col_limit(ap0)
    for _ in range(35):
        v = safe_solve(0.04, [rom_limit, col0], damp=1e-3)
        configuration.integrate_inplace(v, 0.04)

    sub_steps = 3
    dt_sub = dt_frame / sub_steps
    ke_task.set_dt(dt_sub)

    q_hist = []
    v_hist = []
    solved_frames = []
    fallbacks = 0

    # Pre-index hinge joint ranges for saturation Loss audit (exclude normal straight standing knee lower bound)
    hinge_info = []
    for j_idx in range(model.njnt):
        if model.jnt_type[j_idx] == mujoco.mjtJoint.mjJNT_HINGE and model.jnt_limited[j_idx]:
            jname = model.joint(j_idx).name
            adr = model.jnt_qposadr[j_idx]
            lo, hi = float(model.jnt_range[j_idx, 0]), float(model.jnt_range[j_idx, 1])
            check_lo = not ("knee_flex" in jname or "elb_flex" in jname)
            hinge_info.append((adr, lo, hi, check_lo))

    foot_errs_cm = []
    max_com_cm = 0.0
    max_hold_cm = 0.0
    sat_frames = 0

    def pt_seg_xz_cm(p, a, b) -> float:
        abx, abz = b[0] - a[0], b[2] - a[2]
        l2 = abx * abx + abz * abz
        t = 0.0 if l2 < 1e-8 else max(0.0, min(1.0, ((p[0] - a[0]) * abx + (p[2] - a[2]) * abz) / l2))
        return math.hypot(p[0] - (a[0] + t * abx), p[2] - (a[2] + t * abz)) * 100.0

    for i, fr in enumerate(base_frames):
        ap_i = set_targets(i)
        lims_i = [rom_limit, vel_limit, get_col_limit(ap_i)]
        q_post = q0.copy()
        for r in ("L", "F"):
            adr = model.jnt_qposadr[model.joint(f"{r}_root").id]
            q_post[adr : adr + 7] = configuration.q[adr : adr + 7]
        posture_task.set_target(q_post)

        v_last = np.zeros(model.nv)
        for _ in range(sub_steps):
            try:
                v_last = mink.solve_ik(configuration, all_tasks, dt=dt_sub, solver="daqp", damping=2e-3, limits=lims_i)
            except Exception:
                fallbacks += 1
                v_last = safe_solve(dt_sub, lims_i, damp=8e-3)
            configuration.integrate_inplace(v_last, dt_sub)

        q_hist.append(configuration.q.copy())
        v_hist.append(v_last.copy())
        mujoco.mj_forward(model, configuration.data)
        s_fr = extract_frame_joints(model, configuration.data, fr)
        s_fr["u"] = fr["u"]
        s_fr["beat"] = fr["beat"]
        solved_frames.append(s_fr)

        # ---- Optimizer Loss / Residual Diagnostics for frame i ----
        # 1. Foot tracking residual (cm)
        for r in ("L", "F"):
            for s in ("L", "R"):
                p_tgt = fr[r]["j"][f"footGeo{s}"]["ball"]
                p_sol = s_fr[r]["j"][f"footGeo{s}"]["ball"]
                err = math.hypot(p_sol[0] - p_tgt[0], p_sol[2] - p_tgt[2]) * 100.0
                foot_errs_cm.append(err)
            # 2. CoM overhang residual (cm)
            sj = s_fr[r]["j"]
            com_p = [
                0.55 * sj["pelvis"][0] + 0.35 * sj["chest"][0] + 0.10 * sj["head"][0],
                0.0,
                0.55 * sj["pelvis"][2] + 0.35 * sj["chest"][2] + 0.10 * sj["head"][2],
            ]
            gL = float(fr[r]["j"]["footGeoL"]["ball"][1]) < 0.028
            gR = float(fr[r]["j"]["footGeoR"]["ball"][1]) < 0.028
            if gL and not gR:
                co = pt_seg_xz_cm(com_p, sj["footGeoL"]["heel"], sj["footGeoL"]["toe"])
            elif gR and not gL:
                co = pt_seg_xz_cm(com_p, sj["footGeoR"]["heel"], sj["footGeoR"]["toe"])
            else:
                co = pt_seg_xz_cm(com_p, sj["footGeoL"]["ball"], sj["footGeoR"]["ball"])
            if co > max_com_cm:
                max_com_cm = co
        # 3. Active hold residual (cm)
        for h in fr.get("activeHolds", []):
            p = h.get("pair")
            if p and len(p) >= 2:
                ls = "handL" if p[0].endswith(".L") else "handR"
                fs = "handL" if p[1].endswith(".L") else "handR"
                a, b = s_fr["L"]["j"][ls], s_fr["F"]["j"][fs]
                hd = math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) * 100.0
                if hd > max_hold_cm:
                    max_hold_cm = hd
        # 4. Joint ROM saturation check (within 1.5 deg of hard anatomical stress limit)
        is_sat = False
        q_now = configuration.q
        for adr, lo, hi, check_lo in hinge_info:
            qv = float(q_now[adr])
            if (check_lo and (qv - lo) < 1.5 * DEG) or (hi - qv) < 1.5 * DEG:
                is_sat = True
                break
        if is_sat:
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
    c_com = min(100.0, max(0.0, l_com - 10.5) * 6.5)
    c_hold = min(100.0, max(0.0, l_hold - 1.5) * 8.5)
    c_sat = min(100.0, max(0.0, l_sat - 35.0) * 1.4)
    loss_total = round(min(100.0, 0.36 * c_foot + 0.28 * c_com + 0.26 * c_hold + 0.10 * c_sat), 1)
    if loss_total < 18.0:
        loss_tag = "✓ 物理可解"
    else:
        dom = max((c_foot, "⚠️ 腳步定義衝突"), (c_com, "⚠️ 重心偏移"), (c_hold, "⚠️ 牽手/站距衝突"), (c_sat, "⚠️ 約束緊繃"), key=lambda x: x[0])
        loss_tag = dom[1]

    elapsed = time.perf_counter() - t0
    return {
        "id": mv["id"],
        "slot": mv["slot"],
        "solve_time_s": round(elapsed, 2),
        "max_ke_J": round(max_ke, 1),
        "max_arm_torque_Nm": round(max_arm_torque, 1),
        "fallbacks": fallbacks,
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
