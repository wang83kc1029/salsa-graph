"""
Original Commercial-Safe Dual-Dancer Anatomical MJCF Builder (Apache-2.0 / Clean-Room)

Constructs a MuJoCo XML model for Leader (L) and Follower (F) directly from
`web/src/core/math_and_anchors.js` (`getRoleAnat`) bone lengths and Winter/de Leva
human anthropometric segment mass ratios.

Coordinate Convention:
  - MuJoCo World: +X forward (yaw=0), +Y left, -Y right, +Z up (gravity = [0, 0, -9.81])
  - JS Rig World: +X forward (yaw=0), +Y up, +Z right
  - Proper right-handed bijection:
      js_to_mj([x, y, z]) = [x, -z, y]
      mj_to_js([X, Y, Z]) = [X, Z, -Y]
"""

from __future__ import annotations
import math
import numpy as np

DEG = math.pi / 180.0

ROLE_ANAT = {
    "F": dict(
        mass=56.0,
        hipY=0.916, waistY=1.118, chestY=1.348, shY=1.358, neckY=1.458, headY=1.598,
        headR=0.108, shHalf=0.168, hipHalf=0.114,
        torsoR=0.086, waistR=0.070, pelvisR=0.094,
        upperArm=0.325, forearm=0.315, legSeg=0.438, ankleY=0.052,
    ),
    "L": dict(
        mass=72.0,
        hipY=0.925, waistY=1.135, chestY=1.365, shY=1.380, neckY=1.480, headY=1.630,
        headR=0.112, shHalf=0.198, hipHalf=0.106,
        torsoR=0.102, waistR=0.086, pelvisR=0.096,
        upperArm=0.328, forearm=0.316, legSeg=0.443, ankleY=0.052,
    ),
}


def js_to_mj(p) -> np.ndarray:
    return np.array([float(p[0]), -float(p[2]), float(p[1])], dtype=float)


def mj_to_js(p) -> list[float]:
    return [float(p[0]), float(p[2]), -float(p[1])]


def _dancer_xml(role: str, init_x: float, init_y: float, sh_ext_deg: float = -42.0, sh_abd_min_deg: float = -10.0) -> str:
    a = ROLE_ANAT[role]
    M = a["mass"]
    pelv_z = a["hipY"] + 0.025
    d_waist = a["waistY"] - pelv_z
    d_chest = a["chestY"] - a["waistY"]
    d_sh = a["shY"] - a["chestY"]
    d_neck = a["neckY"] - a["chestY"]
    d_head = a["headY"] - a["neckY"]
    hip_dz = a["hipY"] - pelv_z  # -0.025

    uA = a["upperArm"]
    fA = a["forearm"]
    lS = a["legSeg"]

    def arm_xml(side: str) -> str:
        # Right-hand rule on hanging arm v=[0,0,-1]:
        #   (+X) x (-Z) = +Y (Left outward)
        #   (-X) x (-Z) = -Y (Right outward)
        is_L = side == "L"
        y_off = a["shHalf"] if is_L else -a["shHalf"]
        abd_axis = "1 0 0" if is_L else "-1 0 0"
        rot_axis = "0 0 1" if is_L else "0 0 -1"
        p = f"{role}_{side}"
        return f"""
          <body name="{p}_uarm" pos="0 {y_off:.4f} {d_sh:.4f}">
            <inertial pos="0 0 {-uA*0.44:.4f}" mass="{M*0.028:.3f}" diaginertia="0.015 0.015 0.004"/>
            <site name="{p}_sh" pos="0 0 0" size="0.015"/>
            <joint name="{p}_sh_flex" type="hinge" axis="0 -1 0" range="{sh_ext_deg*DEG:.4f} {175*DEG:.4f}" damping="1.5"/>
            <joint name="{p}_sh_abd"  type="hinge" axis="{abd_axis}" range="{sh_abd_min_deg*DEG:.4f} {165*DEG:.4f}" damping="1.5"/>
            <joint name="{p}_sh_rot"  type="hinge" axis="{rot_axis}" range="{-95*DEG:.4f} {95*DEG:.4f}" damping="1.2"/>
            <geom name="{p}_uarm_col" type="capsule" fromto="0 0 -0.04 0 0 {-uA:.4f}" size="0.038" rgba="0.5 0.8 1 0.8"/>
            <body name="{p}_farm" pos="0 0 {-uA:.4f}">
              <inertial pos="0 0 {-fA*0.43:.4f}" mass="{M*0.022:.3f}" diaginertia="0.012 0.012 0.003"/>
              <site name="{p}_elb" pos="0 0 0" size="0.015"/>
              <!-- 1-DOF anatomical elbow hinge: strictly positive flexion [8°, 148°] (AAOS normal ROM) -> forbids backward fold & crunch -->
              <joint name="{p}_elb_flex" type="hinge" axis="0 -1 0" range="{8*DEG:.4f} {148*DEG:.4f}" damping="1.0"/>
              <joint name="{p}_pro_sup"  type="hinge" axis="0 0 1"  range="{-85*DEG:.4f} {85*DEG:.4f}" damping="0.5"/>
              <geom name="{p}_farm_col" type="capsule" fromto="0 0 -0.02 0 0 {-fA:.4f}" size="0.035" rgba="0.6 0.85 1 0.8"/>
              <site name="{p}_hand" pos="0 0 {-fA:.4f}" size="0.020"/>
            </body>
          </body>"""

    def leg_xml(side: str) -> str:
        is_L = side == "L"
        y_off = a["hipHalf"] if is_L else -a["hipHalf"]
        abd_axis = "1 0 0" if is_L else "-1 0 0"
        p = f"{role}_{side}"
        return f"""
        <body name="{p}_thigh" pos="0 {y_off:.4f} {hip_dz:.4f}">
          <inertial pos="0 0 {-lS*0.43:.4f}" mass="{M*0.105:.3f}" diaginertia="0.12 0.12 0.03"/>
          <site name="{p}_hip" pos="0 0 0" size="0.015"/>
          <joint name="{p}_hip_flex" type="hinge" axis="0 -1 0" range="{-24*DEG:.4f} {110*DEG:.4f}" damping="2.0"/>
          <joint name="{p}_hip_abd"  type="hinge" axis="{abd_axis}" range="{-12*DEG:.4f} {38*DEG:.4f}" damping="2.0"/>
          <joint name="{p}_hip_rot"  type="hinge" axis="0 0 1"  range="{-44*DEG:.4f} {44*DEG:.4f}" damping="1.5"/>
          <geom name="{p}_thigh_col" type="capsule" fromto="0 0 -0.05 0 0 {-lS:.4f}" size="0.042" rgba="0.4 0.7 0.9 0.8"/>
          <body name="{p}_shin" pos="0 0 {-lS:.4f}">
            <inertial pos="0 0 {-lS*0.44:.4f}" mass="{M*0.047:.3f}" diaginertia="0.06 0.06 0.015"/>
            <site name="{p}_knee" pos="0 0 0" size="0.015"/>
            <joint name="{p}_knee_flex" type="hinge" axis="0 1 0" range="{4*DEG:.4f} {125*DEG:.4f}" damping="1.5"/>
            <geom name="{p}_shin_col" type="capsule" fromto="0 0 -0.02 0 0 {-lS*0.95:.4f}" size="0.027" rgba="0.4 0.7 0.9 0.8"/>
            <body name="{p}_foot" pos="0 0 {-lS:.4f}">
              <inertial pos="0.04 0 -0.02" mass="{M*0.014:.3f}" diaginertia="0.004 0.006 0.005"/>
              <site name="{p}_ankle" pos="0 0 0" size="0.015"/>
              <joint name="{p}_ank_pitch" type="hinge" axis="0 1 0" range="{-24*DEG:.4f} {34*DEG:.4f}" damping="0.8"/>
              <joint name="{p}_ank_yaw"   type="hinge" axis="0 0 1" range="{-28*DEG:.4f} {28*DEG:.4f}" damping="0.8"/>
              <geom name="{p}_foot_col" type="capsule" fromto="-0.020 0 -0.025 {0.096 if role == 'F' else 0.105:.3f} 0 -0.025" size="0.015" rgba="0.9 0.8 0.4 0.8"/>
              <site name="{p}_heel" pos="-0.020 0 {-a['ankleY']:.4f}" size="0.012"/>
              <site name="{p}_ball" pos="0.075 0 {-a['ankleY']:.4f}" size="0.012"/>
              <site name="{p}_toe"  pos="{0.096 if role == 'F' else 0.105:.3f} 0 {-a['ankleY']:.4f}" size="0.012"/>
            </body>
          </body>
        </body>"""

    return f"""
    <body name="{role}_pelvis" pos="{init_x:.4f} {init_y:.4f} {pelv_z:.4f}">
      <inertial pos="0 0 0" mass="{M*0.142:.3f}" diaginertia="0.10 0.08 0.10"/>
      <freejoint name="{role}_root"/>
      <site name="{role}_pelvis_site" pos="0 0 0" size="0.015"/>
      <geom name="{role}_pelvis_col" type="capsule" fromto="0 {-a['hipHalf']*0.65:.4f} 0 0 {a['hipHalf']*0.65:.4f} 0" size="{a['pelvisR']:.4f}" rgba="0.3 0.5 0.8 0.5"/>
      <body name="{role}_waist" pos="0 0 {d_waist:.4f}">
        <inertial pos="0 0 {d_chest*0.35:.4f}" mass="{M*0.135:.3f}" diaginertia="0.12 0.10 0.09"/>
        <site name="{role}_waist_site" pos="0 0 0" size="0.015"/>
        <joint name="{role}_waist_yaw"   type="hinge" axis="0 0 1" range="{-28*DEG:.4f} {28*DEG:.4f}" damping="3.5"/>
        <joint name="{role}_waist_pitch" type="hinge" axis="0 1 0" range="{-7*DEG:.4f} {9*DEG:.4f}" damping="5.0"/>
        <joint name="{role}_waist_roll"  type="hinge" axis="1 0 0" range="{-7*DEG:.4f} {7*DEG:.4f}" damping="5.0"/>
        <!-- Wide horizontal anatomical belly/flank capsule (~25-26 cm wide x 16-17 cm deep) -->
        <geom name="{role}_waist_col" type="capsule" fromto="0 {-0.045:.4f} 0.03 0 {0.045:.4f} 0.03" size="{a['waistR']+0.008:.4f}" rgba="0.3 0.6 0.8 0.5"/>
        <body name="{role}_chest" pos="0 0 {d_chest:.4f}">
          <inertial pos="0 0 0.02" mass="{M*0.216:.3f}" diaginertia="0.22 0.18 0.15"/>
          <site name="{role}_chest_site" pos="0 0 0" size="0.015"/>
          <site name="{role}_neck_site"  pos="0 0 {d_neck:.4f}" size="0.015"/>
          <joint name="{role}_chest_yaw"   type="hinge" axis="0 0 1" range="{-28*DEG:.4f} {28*DEG:.4f}" damping="3.5"/>
          <joint name="{role}_chest_pitch" type="hinge" axis="0 1 0" range="{-6*DEG:.4f} {8*DEG:.4f}" damping="5.0"/>
          <joint name="{role}_chest_roll"  type="hinge" axis="1 0 0" range="{-7*DEG:.4f} {7*DEG:.4f}" damping="5.0"/>
          <!-- Wide ribcage capsule staying 3-5 cm inside shoulder sockets so resting upper arms never collide -->
          <geom name="{role}_chest_col" type="capsule" fromto="0 {-a['shHalf']*0.22:.4f} 0.03 0 {a['shHalf']*0.22:.4f} 0.03" size="{a['torsoR']-0.004:.4f}" rgba="0.3 0.65 0.9 0.5"/>
          <geom name="{role}_neck_col"  type="capsule" fromto="0 0 {d_neck-0.02:.4f} 0 0 {d_neck+0.05:.4f}" size="0.076" rgba="0.3 0.65 0.9 0.5"/>
          <body name="{role}_head" pos="0 0 {d_neck + d_head:.4f}">
            <inertial pos="0 0 0" mass="{M*0.081:.3f}" diaginertia="0.025 0.025 0.020"/>
            <joint name="{role}_head_yaw" type="hinge" axis="0 0 1" range="{-72*DEG:.4f} {72*DEG:.4f}" damping="0.8"/>
            <site name="{role}_head_site" pos="0 0 0" size="0.015"/>
            <geom name="{role}_head_col" type="sphere" pos="0 0 0" size="{a['headR']+0.024:.4f}" rgba="0.8 0.5 0.7 0.7"/>
          </body>
          {arm_xml('L')}
          {arm_xml('R')}
        </body>
      </body>
      {leg_xml('L')}
      {leg_xml('R')}
    </body>"""


def build_dual_dancer_mjcf(sh_ext_deg: float = -42.0, sh_abd_min_deg: float = -10.0) -> str:
    return f"""<mujoco model="salsa_on2_dual_dancers">
  <compiler angle="radian" coordinate="local"/>
  <option timestep="0.005" gravity="0 0 -9.81"/>
  <default>
    <geom contype="1" conaffinity="1"/>
  </default>
  <worldbody>
    <geom name="floor" type="plane" size="4 4 0.05" rgba="0.1 0.15 0.2 1"/>
    {_dancer_xml('L', -0.40, 0.0, sh_ext_deg=sh_ext_deg, sh_abd_min_deg=sh_abd_min_deg)}
    {_dancer_xml('F',  0.40, 0.0, sh_ext_deg=sh_ext_deg, sh_abd_min_deg=sh_abd_min_deg)}
  </worldbody>
</mujoco>
"""


def get_collision_pairs(held_pairs: set[tuple[str, str]] | None = None) -> list[tuple[list[str], list[str]]]:
    """Self-collision & partner-collision capsule pairs aligned with docs/motion-evaluation-metrics.md."""
    held = held_pairs or set()
    pairs = []
    for r in ("L", "F"):
        torso = [f"{r}_head_col", f"{r}_neck_col", f"{r}_chest_col", f"{r}_waist_col", f"{r}_pelvis_col"]
        # Own arms vs own head/neck/chest/waist/pelvis
        pairs.append(([f"{r}_L_uarm_col", f"{r}_L_farm_col"], torso))
        pairs.append(([f"{r}_R_uarm_col", f"{r}_R_farm_col"], torso))
        # Own forearms vs each other
        pairs.append(([f"{r}_L_farm_col"], [f"{r}_R_farm_col"]))
        # Own legs vs each other: thigh/mid-shin + slim shin-to-opposite-foot + shoe-to-shoe
        pairs.append(([f"{r}_L_thigh_col", f"{r}_L_shin_col"], [f"{r}_R_thigh_col", f"{r}_R_shin_col"]))
        pairs.append(([f"{r}_L_shin_col"], [f"{r}_R_foot_col"]))
        pairs.append(([f"{r}_R_shin_col"], [f"{r}_L_foot_col"]))
        pairs.append(([f"{r}_L_foot_col"], [f"{r}_R_foot_col"]))
    # Partner collisions: torsos, arms vs partner torso, non-held partner arms vs arms, legs vs partner legs
    l_torso = ["L_head_col", "L_neck_col", "L_chest_col", "L_waist_col", "L_pelvis_col"]
    f_torso = ["F_head_col", "F_neck_col", "F_chest_col", "F_waist_col", "F_pelvis_col"]
    pairs.append((["L_chest_col", "L_pelvis_col"], ["F_chest_col", "F_pelvis_col"]))
    pairs.append((["L_L_uarm_col", "L_L_farm_col", "L_R_uarm_col", "L_R_farm_col"], f_torso))
    pairs.append((["F_L_uarm_col", "F_L_farm_col", "F_R_uarm_col", "F_R_farm_col"], l_torso))
    # Partner arm-vs-arm: upper arms never clip; forearms avoid clipping whenever that (sL, sF) pair is not held
    for sL in ("L", "R"):
        for sF in ("L", "R"):
            if (sL, sF) not in held:
                pairs.append(([f"L_{sL}_uarm_col", f"L_{sL}_farm_col"], [f"F_{sF}_uarm_col", f"F_{sF}_farm_col"]))
            else:
                pairs.append(([f"L_{sL}_uarm_col"], [f"F_{sF}_uarm_col"]))
    pairs.append((["L_L_thigh_col", "L_L_shin_col", "L_R_thigh_col", "L_R_shin_col"],
                  ["F_L_thigh_col", "F_L_shin_col", "F_R_thigh_col", "F_R_shin_col"]))
    return pairs


if __name__ == "__main__":
    import mujoco
    xml = build_dual_dancer_mjcf()
    model = mujoco.MjModel.from_xml_string(xml)
    data = mujoco.MjData(model)
    mujoco.mj_forward(model, data)
    print(f"Compiled Dual-Dancer MJCF OK: nq={model.nq}, nv={model.nv}, nbody={model.nbody}, ngeom={model.ngeom}, nsite={model.nsite}")
    for role in ("L", "F"):
        pelv = mj_to_js(data.site(f"{role}_pelvis_site").xpos)
        head = mj_to_js(data.site(f"{role}_head_site").xpos)
        shL = mj_to_js(data.site(f"{role}_L_sh").xpos)
        hndL = mj_to_js(data.site(f"{role}_L_hand").xpos)
        ankL = mj_to_js(data.site(f"{role}_L_ankle").xpos)
        toeL = mj_to_js(data.site(f"{role}_L_toe").xpos)
        print(f"  {role}: pelvisY={pelv[1]:.3f} headY={head[1]:.3f} armLen={np.linalg.norm(np.array(shL)-np.array(hndL)):.3f} ankY={ankL[1]:.3f} toeY={toeL[1]:.3f}")
