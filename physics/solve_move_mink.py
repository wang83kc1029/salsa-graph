"""
Phase 5A PoC: Whole-Body Constrained Physics Solver (MuJoCo 4.2 + Mink 1.5 + DAQP)

Commercial-Safe Stack:
  - MuJoCo (Apache-2.0)
  - Mink (Apache-2.0)
  - DAQP (MIT)

Takes high-level motion intent (foot targets, pelvis/chest/head headings, hand targets,
active partner holds) from `rev_shadow_baseline.json` and solves a physically legal,
collision-free, ROM-respecting, smooth whole-body trajectory with:
  1. Hard anatomical joint ROM limits (ConfigurationLimit)
  2. Hard joint angular velocity limits (VelocityLimit -> prevents 1-frame IK pops)
  3. Hard self- & partner-capsule collision barriers (CollisionAvoidanceLimit)
  4. Real multibody mass-matrix Kinetic Energy regularization (KineticEnergyRegularizationTask)
  5. Closed-chain partner hand-hold coupling (RelativeFrameTask when held)
  6. MuJoCo inverse dynamics torque & energy audit (`mj_inverse`)
"""

from __future__ import annotations
import json
import math
import time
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
BASE_JSON = ART_DIR / "scratch" / "rev_shadow_baseline.json"
OUT_JSON = ART_DIR / "scratch" / "rev_shadow_mink_solved.json"


def yaw_to_se3(pos_js, yaw_js: float) -> mink.SE3:
    """Convert JS world position + yaw (around +Y) to MuJoCo SE3 (yaw around +Z is -yaw_js)."""
    p = js_to_mj(pos_js)
    r = mink.SO3.from_z_radians(-float(yaw_js))
    return mink.SE3.from_rotation_and_translation(r, p)


def build_neutral_q(model: mujoco.MjModel, f0: dict) -> np.ndarray:
    """Construct natural athletic Salsa rest posture q0 anchored at frame 0."""
    q = np.zeros(model.nq, dtype=float)
    for role in ("L", "F"):
        fr = f0[role]
        # Freejoint: [x, y, z, qw, qx, qy, qz]
        j_id = model.joint(f"{role}_root").id
        adr = model.jnt_qposadr[j_id]
        se3 = yaw_to_se3(fr["j"]["pelvis"], fr["yaw"])
        q[adr : adr + 3] = se3.translation()
        q[adr + 3 : adr + 7] = se3.rotation().wxyz
        # Athletic Salsa default joint angles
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
    """Anatomical joint velocity limits (rad/s) to eliminate 1-frame IK flips."""
    vels = {}
    for i in range(model.njnt):
        name = model.joint(i).name
        if name.endswith("_root"):
            continue
        if "elb" in name:
            vels[name] = 6.2
        elif "sh_" in name:
            vels[name] = 5.6
        elif "pro_sup" in name:
            vels[name] = 7.0
        elif "waist" in name or "chest" in name:
            vels[name] = 4.2
        elif "head" in name:
            vels[name] = 6.5
        elif "knee" in name or "hip" in name:
            vels[name] = 6.8
        elif "ank" in name:
            vels[name] = 6.5
    return vels


def extract_frame_joints(model: mujoco.MjModel, data: mujoco.MjData, base_fr: dict) -> dict:
    """Extract JS-coordinate joint dictionary matching `eval_motion_metrics.js` schema 1:1."""
    out = {}
    for role in ("L", "F"):
        a = ROLE_ANAT[role]
        g = lambda s: mj_to_js(data.site(f"{role}_{s}").xpos)
        pelvis = g("pelvis_site")
        waist = g("waist_site")
        chest = g("chest_site")
        neck = g("neck_site")
        head = g("head_site")
        # Foot geometry from MuJoCo sites
        fgL = {"heel": g("L_heel"), "ball": g("L_ball"), "toe": g("L_toe")}
        fgR = {"heel": g("R_heel"), "ball": g("R_ball"), "toe": g("R_toe")}
        def body_yaw(bname: str) -> float:
            xm = data.body(bname).xmat.reshape(3, 3)
            f = xm[:, 0]
            return math.atan2(-float(f[1]), float(f[0]))

        def wrap_ang(a: float) -> float:
            return (a + math.pi) % (2.0 * math.pi) - math.pi

        yaw_js = body_yaw(f"{role}_pelvis")
        chest_off = wrap_ang(body_yaw(f"{role}_chest") - yaw_js)
        head_off = wrap_ang(body_yaw(f"{role}_head") - yaw_js)

        out[role] = {
            "pos": [pelvis[0], 0.0, pelvis[2]],
            "yaw": yaw_js,
            "chestYawOff": chest_off,
            "headYawOff": head_off,
            "feet": {
                "L": [fgL["ball"][0], float(base_fr[role]["feet"]["L"][1]), fgL["ball"][2]],
                "R": [fgR["ball"][0], float(base_fr[role]["feet"]["R"][1]), fgR["ball"][2]],
                "yawL": body_yaw(f"{role}_L_foot"),
                "yawR": body_yaw(f"{role}_R_foot"),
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
    # Update activeHolds live orb midpoint between solved held hands
    holds = []
    for h in base_fr.get("activeHolds", []):
        pair = h.get("pair")
        if pair and len(pair) >= 2:
            lSide = "handL" if pair[0].endswith(".L") else "handR"
            fSide = "handL" if pair[1].endswith(".L") else "handR"
            pL = out["L"]["j"][lSide]
            pF = out["F"]["j"][fSide]
            holds.append({"pair": pair, "pos": [(pL[0]+pF[0])*0.5, (pL[1]+pF[1])*0.5, (pL[2]+pF[2])*0.5]})
    out["activeHolds"] = holds
    return out


def solve_move():
    t0 = time.perf_counter()
    payload = json.loads(BASE_JSON.read_text(encoding="utf-8"))
    base_frames = payload["frames"]
    N = len(base_frames) - 1  # 100
    dur = 1.7  # 4-beat half-bar duration (s)
    dt_frame = dur / N  # 0.017 s

    xml = build_dual_dancer_mjcf()
    model = mujoco.MjModel.from_xml_string(xml)
    configuration = mink.Configuration(model)
    q0 = build_neutral_q(model, base_frames[0])
    configuration.update(q0)

    # ---- Tasks ----
    pelv_tasks = {
        r: mink.FrameTask(f"{r}_pelvis", "body", position_cost=16.0, orientation_cost=16.0, lm_damping=1e-2)
        for r in ("L", "F")
    }
    chest_tasks = {
        r: mink.FrameTask(f"{r}_chest", "body", position_cost=0.0, orientation_cost=7.0, lm_damping=1e-2)
        for r in ("L", "F")
    }
    head_tasks = {
        r: mink.FrameTask(f"{r}_head", "body", position_cost=0.0, orientation_cost=2.0, lm_damping=1e-2)
        for r in ("L", "F")
    }
    foot_tasks = {
        (r, s): mink.FrameTask(f"{r}_{s}_ball", "site", position_cost=45.0, orientation_cost=3.0, lm_damping=1e-2)
        for r in ("L", "F") for s in ("L", "R")
    }
    hand_tasks = {
        (r, s): mink.FrameTask(f"{r}_{s}_hand", "site", position_cost=5.0, orientation_cost=0.0, lm_damping=2e-2)
        for r in ("L", "F") for s in ("L", "R")
    }
    # Closed-chain partner hold coupling task (L.R <-> F.R when active)
    hold_rr_task = mink.RelativeFrameTask(
        frame_name="F_R_hand", frame_type="site",
        root_name="L_R_hand", root_type="site",
        position_cost=0.0, orientation_cost=0.0, lm_damping=1e-2,
    )
    hold_rr_task.set_target(mink.SE3.identity())

    posture_task = mink.PostureTask(model, cost=0.35)
    posture_task.set_target(q0)
    ke_task = mink.KineticEnergyRegularizationTask(cost=0.012)
    ke_task.set_dt(dt_frame)
    damp_task = mink.DampingTask(model, cost=0.05)

    all_tasks = [
        *pelv_tasks.values(),
        *chest_tasks.values(),
        *head_tasks.values(),
        *foot_tasks.values(),
        *hand_tasks.values(),
        hold_rr_task,
        posture_task,
        ke_task,
        damp_task,
    ]

    # ---- Hard Limits ----
    rom_limit = mink.ConfigurationLimit(model, gain=0.92)
    vel_limit = mink.VelocityLimit(model, build_velocity_limits(model))
    col_limit = mink.CollisionAvoidanceLimit(
        model,
        geom_pairs=get_collision_pairs(),
        gain=0.90,
        minimum_distance_from_collisions=0.015,
        collision_detection_distance=0.090,
        bound_relaxation=1e-4,
        broadphase=False,
    )
    limits = [rom_limit, vel_limit, col_limit]

    # Helper to set frame targets from a baseline frame
    def set_targets_for_frame(fr: dict):
        held_set = set()
        for h in fr.get("activeHolds", []):
            if h.get("pair") and len(h["pair"]) >= 2:
                held_set.add(h["pair"][0])
                held_set.add(h["pair"][1])
        rr_held = ("L.R" in held_set and "F.R" in held_set)
        hold_rr_task.set_position_cost(24.0 if rr_held else 0.0)

        for r in ("L", "F"):
            d = fr[r]
            pelv_tasks[r].set_target(yaw_to_se3(d["j"]["pelvis"], d["yaw"]))
            chest_tasks[r].set_target(yaw_to_se3(d["j"]["chest"], d["yaw"] + d["chestYawOff"]))
            head_tasks[r].set_target(yaw_to_se3(d["j"]["head"], d["yaw"] + d["headYawOff"]))
            for s in ("L", "R"):
                fyaw = d["feet"].get(f"yaw{s}", d["yaw"])
                lift = float(d["feet"][s][1])
                # Smooth C1 ramp (no touchdown step-jump) so swing foot tracks smoothly into grounded pin
                g_w = max(0.0, min(1.0, 1.0 - lift / 0.016))
                foot_tasks[(r, s)].set_position_cost(30.0 + 42.0 * g_w)
                foot_tasks[(r, s)].set_target(yaw_to_se3(d["j"][f"footGeo{s}"]["ball"], fyaw))
                is_held = f"{r}.{s}" in held_set
                hand_tasks[(r, s)].set_position_cost(10.0 if is_held else 2.8)
                hand_tasks[(r, s)].set_target(mink.SE3.from_translation(js_to_mj(d["j"][f"hand{s}"])))

    # Warm-start settle at frame 0 (25 micro-steps without velocity limit so initial pose matches frame 0 cleanly)
    set_targets_for_frame(base_frames[0])
    for _ in range(30):
        v = mink.solve_ik(configuration, all_tasks, dt=0.04, solver="daqp", damping=1e-3, limits=[rom_limit, col_limit])
        configuration.integrate_inplace(v, 0.04)

    # Solve forward across all 101 frames with 3 physics sub-steps per frame
    sub_steps = 3
    dt_sub = dt_frame / sub_steps
    ke_task.set_dt(dt_sub)

    q_hist = []
    v_hist = []
    solved_frames = []

    for i, fr in enumerate(base_frames):
        set_targets_for_frame(fr)
        # Keep posture target centered around current pelvis freejoint so posture_task only regularizes internal joints
        q_post = q0.copy()
        for r in ("L", "F"):
            adr = model.jnt_qposadr[model.joint(f"{r}_root").id]
            q_post[adr : adr + 7] = configuration.q[adr : adr + 7]
        posture_task.set_target(q_post)

        v_last = np.zeros(model.nv)
        for _ in range(sub_steps):
            v_last = mink.solve_ik(
                configuration, all_tasks, dt=dt_sub, solver="daqp", damping=2e-3, limits=limits
            )
            configuration.integrate_inplace(v_last, dt_sub)

        q_hist.append(configuration.q.copy())
        v_hist.append(v_last.copy())
        mujoco.mj_forward(model, configuration.data)
        s_fr = extract_frame_joints(model, configuration.data, fr)
        s_fr["u"] = fr["u"]
        s_fr["beat"] = fr["beat"]
        solved_frames.append(s_fr)

    # ---- MuJoCo Inverse Dynamics Audit (pure inertial + gravity torques & kinetic energy) ----
    id_model = mujoco.MjModel.from_xml_string(xml)
    id_model.opt.disableflags |= int(mujoco.mjtDisableBit.mjDSBL_CONTACT)
    id_data = mujoco.MjData(id_model)
    max_arm_torque = 0.0
    max_ke = 0.0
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
        ke = 0.5 * float(v_hist[i] @ Mv)
        max_ke = max(max_ke, ke)
        for j_idx in range(id_model.njnt):
            jn = id_model.joint(j_idx).name
            if "sh_" in jn or "elb_" in jn:
                dof = id_model.jnt_dofadr[j_idx]
                max_arm_torque = max(max_arm_torque, abs(float(id_data.qfrc_inverse[dof])))

    elapsed = time.perf_counter() - t0
    OUT_JSON.write_text(json.dumps({
        "spec": payload["spec"],
        "solver": "MuJoCo 4.2 + Mink 1.5 + DAQP (Apache-2.0 / MIT)",
        "solve_time_s": round(elapsed, 3),
        "max_kinetic_energy_J": round(max_ke, 2),
        "max_arm_torque_Nm": round(max_arm_torque, 2),
        "frames": solved_frames,
    }), encoding="utf-8")
    print(f"Solved 101 frames in {elapsed:.2f}s | maxKE={max_ke:.1f} J | maxArmTorque={max_arm_torque:.1f} N·m")
    print(f"Saved: {OUT_JSON}")


if __name__ == "__main__":
    solve_move()
