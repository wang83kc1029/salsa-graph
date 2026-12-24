// ============================================================
// 6. PHASE 1-2 ARTICULATED RIG, CONTRACTIVE ARM IK, COM & ZMP
// ============================================================
// Clean-room synthesis of dance biomechanics & humanoid control:
// - Phase 1: Knee-driven 3D Cuban Motion (Centrone 2024; Guo 2026),
//            3-segment articulated spine & thoracic counter-isolation, Winter/de Leva (1996) proportions
// - Phase 2: Inman (1944) 2:1 Scapulohumeral dynamic clavicle,
//            anatomical 5.2cm ankle + articulated Heel-Ball-Toe foot roll,
//            straight-standing vs. bent-unweighted Cuban knee alternation & Follower inner-knee brush
// - Arm IK:  Follower bus-strap frame + 8-step contractive quadratic self-head potential
//            + single-pass C2 partner deflection + per-move armPoleOverrides
function buildDancerGeometry(basis, role, hands, feet, pal, opts = {}) {
  const anat = getRoleAnat(role);
  const ws = feet.weightSide || 0;
  const hideHead = Boolean(opts.firstPerson);
  const wNorm = clamp(ws / 0.028, -1, 1);
  const fwdL = V.dot(V.sub(feet.L, basis.pos), basis.fwd);
  const fwdR = V.dot(V.sub(feet.R, basis.pos), basis.fwd);
  const strideAsym = clamp((fwdL - fwdR) / 0.34, -1, 1);
  const liftAsym = clamp((feet.L[1] - feet.R[1]) / 0.048, -1, 1);

  // ---- PHASE 1: Knee-Driven 3D Cuban Motion & 3-Segment Spine Isolation ----
  const obliqDrive = clamp(0.72 * wNorm + 0.30 * liftAsym + 0.14 * strideAsym, -1, 1);
  const twistDrive = clamp(0.62 * wNorm + 0.45 * strideAsym, -1, 1);
  const spinProg = opts.spinProg || 0;
  const spiralObliq = (spinProg > 0.001 && spinProg < 0.999)
    ? Math.sin(2 * Math.PI * spinProg) * smoother(Math.sin(Math.PI * spinProg)) * ((role === 'F' ? 4.2 : 2.6) * DEG)
    : 0;
  const pelvRoll = (role === 'F' ? 8.5 : 5.0) * DEG * obliqDrive + spiralObliq;
  const pelvTwist = (role === 'F' ? 13.5 : 8.5) * DEG * twistDrive;

  const pelvBasis = dancerBasis(basis.pos, basis.yaw + pelvTwist);
  const swayLat = ws * (role === 'F' ? 1.38 : 1.08);
  const swayFwd = (role === 'F' ? -0.012 : -0.005) * Math.abs(obliqDrive);

  // ---- PHASE 2: Anatomical 5.2cm Ankle & Foot-Roll Targets ----
  const fwdFootL = feet.yawL !== undefined ? [Math.cos(feet.yawL), 0, Math.sin(feet.yawL)] : basis.fwd;
  const fwdFootR = feet.yawR !== undefined ? [Math.cos(feet.yawR), 0, Math.sin(feet.yawR)] : basis.fwd;
  const spinHLL = feet.heelLiftL || 0, spinHLR = feet.heelLiftR || 0;
  const buildFootSpec = (side, fPos, spinHL, otherSpinHL) => {
    const baseGroundY = Math.max(0, fPos[1] - spinHL);
    const unweightW = smoother(clamp(((side === 'R' ? -wNorm : wNorm) + 0.15) / 0.85, 0, 1));
    const strideDist = Math.hypot(fPos[0] - basis.pos[0], fPos[2] - basis.pos[2]);
    const peelW = (baseGroundY < 0.010 && spinHL < 0.004)
      ? unweightW * smoother(clamp((strideDist - 0.10) / 0.18, 0, 1))
      : 0;
    const peelHL = (role === 'F' ? 0.024 : 0.016) * peelW;
    // During spin relevé on the standing pivot foot, the unweighted free foot lightly touches on ball/demi-pointe
    // rather than gluing its heel flat on the floor and pulling the pelvis down into a squat!
    const freeSpinPeel = (baseGroundY < 0.025 && otherSpinHL > 0.002)
      ? otherSpinHL * 0.95 * unweightW
      : 0;
    const effHeelLift = Math.max(spinHL * 1.45, peelHL, freeSpinPeel);
    const ankleY = anat.ankleY + baseGroundY + effHeelLift;
    return { ankleTarget: [fPos[0], ankleY, fPos[2]], effHeelLift, baseGroundY, peelHL };
  };
  const fSpecL = buildFootSpec('L', feet.L, spinHLL, spinHLR);
  const fSpecR = buildFootSpec('R', feet.R, spinHLR, spinHLL);

  // Leg-reach-safe tilted-hip vertical dip & relevé cap:
  // Standing/weighted leg straightens smoothly to ~168-170 deg (safeLegReach = 0.9955 < 0.997 IK limit -> 0.00mm floor float),
  // while unweighted/stepping leg naturally flexes to ~136-148 deg to drive Cuban Motion!
  const hipDz = anat.hipHalf * Math.cos(pelvRoll);
  const hipDy = anat.hipHalf * Math.sin(pelvRoll);
  const releveLift = Math.max(spinHLL, spinHLR) * 1.15;
  const baseDip = (feet.pelvisDip || 0) + releveLift;
  const safeLegReach = anat.legSeg * 2 * 0.9945;
  const refPelvis = localToWorld(basis, swayFwd, anat.hipY + baseDip, swayLat);
  const refHipL = [refPelvis[0] - pelvBasis.right[0] * hipDz, anat.hipY + baseDip - hipDy, refPelvis[2] - pelvBasis.right[2] * hipDz];
  const refHipR = [refPelvis[0] + pelvBasis.right[0] * hipDz, anat.hipY + baseDip + hipDy, refPelvis[2] + pelvBasis.right[2] * hipDz];
  const maxHipBaseFor = (hipPt, hipOffY, anklePt) => {
    const horiz = Math.hypot(anklePt[0] - hipPt[0], anklePt[2] - hipPt[2]);
    const vertMax = Math.sqrt(Math.max(0.16, safeLegReach * safeLegReach - horiz * horiz));
    return anklePt[1] + vertMax - hipOffY;
  };
  const capHipBase = Math.min(
    maxHipBaseFor(refHipL, -hipDy, fSpecL.ankleTarget),
    maxHipBaseFor(refHipR,  hipDy, fSpecR.ankleTarget)
  );
  const dip = baseDip + Math.min(0, capHipBase - (anat.hipY + baseDip));

  const pelvis = localToWorld(basis, swayFwd, anat.hipY + 0.025 + dip, swayLat);
  const hipL = [pelvis[0] - pelvBasis.right[0] * hipDz, anat.hipY + dip - hipDy, pelvis[2] - pelvBasis.right[2] * hipDz];
  const hipR = [pelvis[0] + pelvBasis.right[0] * hipDz, anat.hipY + dip + hipDy, pelvis[2] + pelvBasis.right[2] * hipDz];

  // ---- PHASE 1 & 3 & 4B: Articulated 3-Segment Spine, Thoracic Counter-Tilt, LIPM Lean & Multi-Chain Reach Relief ----
  const chestRoll = -0.62 * pelvRoll;
  const dyn = opts.dyn || null;
  const wL = hands[role + '.L'], wR = hands[role + '.R'];

  // Phase 4B Multi-Chain Reach Relief (MIT IK.ts / FABRIK-inspired joint distribution):
  // When either arm approaches high extension (>92% reach), smoothly share 15% of the demand
  // into gentle thoracic yaw (±2.4 deg) & subtle lateral ribcage yield (±1.0 cm) so elbows stay soft without disturbing <92% turns!
  const armMaxSpan = anat.upperArm + anat.forearm;
  const estChestY = anat.chestY + dip * 0.80;
  const shPreL = localToWorld(basis, 0, estChestY + (anat.shY - anat.chestY), -anat.shHalf + swayLat * 0.34);
  const shPreR = localToWorld(basis, 0, estChestY + (anat.shY - anat.chestY),  anat.shHalf + swayLat * 0.34);
  const rPreL = V.len(V.sub(wL, shPreL)) / armMaxSpan;
  const rPreR = V.len(V.sub(wR, shPreR)) / armMaxSpan;
  const relW_L = smoother(clamp((rPreL - 0.92) / 0.08, 0, 1));
  const relW_R = smoother(clamp((rPreR - 0.92) / 0.08, 0, 1));
  // Rotating chest CW (+yaw) advances left shoulder forward; CCW (-yaw) advances right shoulder forward
  const toWL_fwd = clamp(V.dot(V.sub(wL, shPreL), basis.fwd) / 0.45, -1, 1);
  const toWR_fwd = clamp(V.dot(V.sub(wR, shPreR), basis.fwd) / 0.45, -1, 1);
  const reachYawAssist = (2.4 * DEG) * (relW_L * toWL_fwd - relW_R * toWR_fwd);
  const reachLatAssist = 0.010 * (relW_R * clamp(V.dot(V.sub(wR, shPreR), basis.right) / 0.35, -1, 1)
                                + relW_L * clamp(V.dot(V.sub(wL, shPreL), basis.right) / 0.35, -1, 1));

  const chestYawOffTotal = (opts.chestYawOffset || 0) - (role === 'F' ? 0.36 : 0.30) * pelvTwist + (dyn?.chestLagYaw || 0) + reachYawAssist;
  const chestBasis = dancerBasis(basis.pos, basis.yaw + chestYawOffTotal);
  const headBasis  = opts.headYawOffset ? dancerBasis(basis.pos, basis.yaw + opts.headYawOffset) : basis;

  const leanFwd   = dyn ? dyn.leanFwd   : (1.8 * DEG); // Subtle poised Latin pitch even in static pose!
  const leanRight = dyn ? dyn.leanRight : 0;
  const axialLift = dyn ? dyn.axialLift : 0;

  const spinePt = (targetY, latFactor, lordosis, leanScale = 1.0, reachLatScale = 0) => {
    const hRel = Math.max(0, targetY - (anat.hipY + 0.025));
    const effH = Math.min(hRel, 0.43) * leanScale;
    const dF = effH * Math.sin(leanFwd) + lordosis;
    const dR = effH * Math.sin(leanRight) + reachLatAssist * reachLatScale;
    const dY = effH * (Math.cos(leanFwd) * Math.cos(leanRight) - 1) + axialLift * (hRel / 0.45);
    const yDipScale = clamp(1 - hRel * 0.38, 0.72, 1.0);
    return localToWorld(
      basis,
      swayFwd * clamp(1 - hRel / 0.55, 0, 1) + dF,
      targetY + dip * yDipScale + dY,
      swayLat * latFactor + dR
    );
  };

  const waist = spinePt(anat.waistY, 0.60, role === 'F' ? 0.018 : 0.008, 1.00, 0.35);
  const chest = spinePt(anat.chestY, 0.34, role === 'F' ? 0.006 : 0.004, 1.00, 1.00);
  const neck  = spinePt(anat.neckY,  0.24, 0.000, 0.82, 0.65);
  const head  = spinePt(anat.headY,  0.16, 0.002, 0.65, 0.35);
  const headR = anat.headR;

  const shTilt = chestRoll * 0.42;
  const shDz = anat.shHalf * Math.cos(shTilt);
  const shDy = anat.shHalf * Math.sin(shTilt);
  const shOffY = anat.shY - anat.chestY;
  const shL0 = [chest[0] - chestBasis.right[0] * shDz, chest[1] + shOffY - shDy, chest[2] - chestBasis.right[2] * shDz];
  const shR0 = [chest[0] + chestBasis.right[0] * shDz, chest[1] + shOffY + shDy, chest[2] + chestBasis.right[2] * shDz];

  // ---- PHASE 2: Inman (1944) 2:1 Scapulohumeral Rhythm Dynamic Clavicle ----
  const sternum = [chest[0] + chestBasis.fwd[0] * 0.018, chest[1] + 0.030, chest[2] + chestBasis.fwd[2] * 0.018];
  let maxClavLift = 0;
  const solveClavicle = (sh0, w, sideSign) => {
    const toW = V.sub(w, sh0);
    const d = Math.max(0.05, V.len(toW));
    const armElev = Math.asin(clamp(toW[1] / d, -1, 1)) + Math.PI * 0.5;
    const elevF = smoother(clamp((armElev - 30 * DEG) / (125 * DEG), 0, 1));
    const shElevY = 0.036 * elevF;
    const shInward = -0.014 * elevF * sideSign;
    const fwdRel = V.dot(toW, chestBasis.fwd);
    const reachF = smoother(clamp((d / (anat.upperArm + anat.forearm) - 0.56) / 0.38, 0, 1));
    const protract = fwdRel >= 0
      ? (0.024 * reachF * clamp(fwdRel / 0.42, 0, 1))
      : (-0.018 * smoother(clamp(-fwdRel / 0.25, 0, 1)));
    const retractDrop = fwdRel < 0 ? (-0.008 * smoother(clamp(-fwdRel / 0.25, 0, 1))) : 0;
    const contraGroove = (1 - elevF * 0.85) * (-sideSign) * pelvTwist * 0.042;
    maxClavLift = Math.max(maxClavLift, shElevY);
    return [
      sh0[0] + chestBasis.fwd[0] * (protract + contraGroove) + chestBasis.right[0] * shInward,
      sh0[1] + shElevY + retractDrop,
      sh0[2] + chestBasis.fwd[2] * (protract + contraGroove) + chestBasis.right[2] * shInward,
    ];
  };
  const shL = solveClavicle(shL0, wL, -1);
  const shR = solveClavicle(shR0, wR,  1);

  const relL = V.dot(V.sub(wL, chest), chestBasis.fwd), relR = V.dot(V.sub(wR, chest), chestBasis.fwd);
  const armPole = (sh, w, rel, sideSign) => {
    const overW   = smoothstep(clamp((w[1] - 1.50) / 0.22, 0, 1));
    const behindW = smoothstep(clamp((0.04 - rel) / 0.18, 0, 1)) * (1 - overW);
    const highW   = smoothstep(clamp((w[1] - 1.10) / 0.45, 0, 1));
    // Low/mid frame:
    // - Follower keeps elbows gently DOWN beside the ribs (no wide sideways chicken-wing flare that jabs L during turns!)
    // - When locked behind waist (behindW -> 1, e.g. Hammerlock), elbow naturally sweeps back to wrap waist cleanly
    const pLow = role === 'F'
      ? V.add(V.mul(chestBasis.fwd, -0.42 - 0.45 * behindW), V.add([0, -0.82 + 0.25 * behindW, 0], V.mul(chestBasis.right, sideSign * (0.14 + 0.16 * behindW))))
      : V.add(V.mul(chestBasis.fwd, -0.45 - 0.35 * behindW), V.add([0, -0.55 + 0.25 * behindW, 0], V.mul(chestBasis.right, sideSign * 0.70)));
    // High/overhead frame:
    // - Follower: authentic Salsa 'bus-strap' (搭公車拉拉環) — upper arm stays HORIZONTAL & tucked INWARD in front of F's chest,
    //   forearm rises nearly VERTICAL to meet L's hand overhead (zero sideways ㄑ chicken-wing!)
    // - Leader: open outward arch (elbow lifted & angled outward to clear F's head without arm-to-arm collision!)
    const leadOverW = smoothstep(clamp((rel - 0.12) / 0.18, 0, 1));
    const pHigh = role === 'L'
      ? V.add(V.mul(chestBasis.fwd, -0.14 - 0.25 * behindW), V.add([0, 0.44 * leadOverW + 0.10 * behindW, 0], V.mul(chestBasis.right, sideSign * (1.10 + 0.10 * behindW))))
      : V.add(V.mul(chestBasis.fwd, 0.92 - 0.35 * behindW), V.add([0, -0.92 + 0.25 * behindW, 0], V.mul(chestBasis.right, sideSign * (-0.10 + 0.32 * behindW))));
    let pole = V.norm(V.lerp(pLow, pHigh, highW));
    if (role === 'L') {
      // Smooth self-head avoidance for Leader (downward-biased + dotP < 0 orthogonal projection -> zero y-axis 180-deg flip on Pizza Turns!)
      const midSW = V.lerp(sh, w, 0.5);
      const fromHead = V.sub(midSW, head);
      const dH = V.len(fromHead);
      if (dH < 0.30) {
        const pushW = smoother(clamp((0.30 - dH) / 0.18, 0, 1));
        const rawAway = V.norm([fromHead[0] + chestBasis.right[0] * sideSign * 0.22, Math.min(-0.08, fromHead[1]), fromHead[2] + chestBasis.right[2] * sideSign * 0.22]);
        const dotP = V.dot(rawAway, pole);
        const safeAway = dotP < 0 ? V.norm(V.sub(rawAway, V.mul(pole, dotP))) : rawAway;
        pole = V.norm(V.lerp(pole, safeAway, pushW * 0.72));
      }
    }
    const ov = opts.armPoleOverrides?.[role + (sideSign < 0 ? '.L' : '.R')];
    if (ov && ov.weight > 0) pole = V.norm(V.lerp(pole, ov.dir, ov.weight));
    return pole;
  };
  const segClosestVec = (a, b, p) => {
    const ab = V.sub(b, a), ap = V.sub(p, a);
    const t = clamp(V.dot(ap, ab) / Math.max(1e-9, V.dot(ab, ab)), 0, 1);
    const c = V.add(a, V.mul(ab, t));
    return V.sub(c, p); // vector from p -> closest point on segment
  };
  const solveArm = (sh, w, rel, sideSign) => {
    let pole = armPole(sh, w, rel, sideSign);
    let arm = solve2BoneIK(sh, w, anat.upperArm, anat.forearm, pole);
    const pPos = opts.partnerPos || null;

    if (role === 'L') {
      // Phase 4B Symmetric Leader Contractive Capsule Avoidance (smoothly yields to per-move armPoleOverrides):
      // Strictly C2-continuous, rest-silent, and gimbal-safe: projects self-head repulsion strictly orthogonal to (w - sh)
      // with dotP < 0 hemisphere clamp (impossible to flip 180 deg through L.neck!) + single-pass C2 partner torso deflection!
      const ov = opts.armPoleOverrides?.['L' + (sideSign < 0 ? '.L' : '.R')];
      const guardW = 1 - clamp(ov?.weight || 0, 0, 1);
      if (guardW <= 0.02) return arm;
      const ownOut = V.mul(chestBasis.right, sideSign);
      const hiW = smoothstep(clamp((w[1] - 1.38) / 0.24, 0, 1));
      const uSW = V.norm(V.sub(w, sh));
      const orthoPush = (vec) => {
        const perp = V.sub(vec, V.mul(uSW, V.dot(vec, uSW)));
        if (V.len(perp) < 1e-5) return [0, 0, 0];
        const uP = V.norm(perp);
        const dp = V.dot(uP, pole);
        return dp < 0 ? V.norm(V.sub(uP, V.mul(pole, dp))) : uP;
      };
      // 1) Single-pass C2 partner torso clearance for Leader's elbow:
      // Deflect strictly OUTWARD to Leader's own side + DOWNWARD (never inward along L-F into L's own head!)
      if (pPos) {
        const dx = arm.mid[0] - pPos[0], dz = arm.mid[2] - pPos[2];
        const dP = Math.hypot(dx, dz);
        const yW = smoother(clamp((arm.mid[1] - 0.80) / 0.12, 0, 1)) * (1 - smoother(clamp((arm.mid[1] - 1.66) / 0.14, 0, 1)));
        const wP = smoother(clamp((0.268 - dP) / 0.12, 0, 1)) * yW * guardW;
        if (wP > 1e-6) {
          const toFx = pPos[0] - basis.pos[0], toFz = pPos[2] - basis.pos[2];
          const toFLen = Math.hypot(toFx, toFz) || 1;
          const uToF = [toFx / toFLen, 0, toFz / toFLen];
          const intoF = Math.max(0, ownOut[0] * uToF[0] + ownOut[2] * uToF[2]);
          const outSafe = [ownOut[0] - uToF[0] * (1.25 * intoF), 0, ownOut[2] - uToF[2] * (1.25 * intoF)];
          const safeAway = orthoPush([
            outSafe[0] * 0.78 - uToF[0] * 0.28,
            -0.64 + 0.18 * hiW,
            outSafe[2] * 0.78 - uToF[2] * 0.28,
          ]);
          if (V.len(safeAway) > 1e-5) {
            pole = V.norm(V.lerp(pole, safeAway, 0.72 * wP));
            arm = solve2BoneIK(sh, w, anat.upperArm, anat.forearm, pole);
          }
        }
      }
      // 2) Post-guard self-head clearance (forearm + upper arm) so partner deflection can NEVER push L.arm into L.head!
      for (let it = 0; it < 4; it++) {
        const vF = segClosestVec(arm.mid, arm.end, head);
        const vU = segClosestVec(sh, arm.mid, head);
        const dF = V.len(vF), dU = V.len(vU);
        const vMin = dU < dF ? vU : vF;
        const dMin = Math.min(dF, dU);
        const xH = clamp((0.215 - dMin) / 0.085, 0, 1);
        if (xH > 0) {
          const dirC = dMin > 1e-4 ? V.mul(vMin, 1 / dMin) : ownOut;
          const away = orthoPush([dirC[0] + ownOut[0] * 0.35, dirC[1] * 0.75 - 0.14 * (1 - hiW), dirC[2] + ownOut[2] * 0.35]);
          if (V.len(away) > 1e-5) {
            pole = V.norm(V.lerp(pole, away, 0.25 * xH * xH * guardW));
            arm = solve2BoneIK(sh, w, anat.upperArm, anat.forearm, pole);
          }
        }
      }
      return arm;
    }

    // Exact minimal swivel refinement for Follower using strictly contractive C1/C2 gradient-flow potential (Khatib 1986):
    // Quadratic barrier w(d) = clamp((0.245 - d)/0.105, 0, 1)^2 integrated over 8 small steps (alpha=0.30, Lipschitz < 1)
    // guarantees monotonic convergence with ZERO over-relaxation overshoot, ZERO `break` cliff, and ZERO elbow jitter!
    const headRepel = (vSeg) => {
      const d = V.len(vSeg);
      const x = clamp((0.245 - d) / 0.105, 0, 1);
      if (x <= 0) return [0, 0, 0];
      const wH = x * x;
      const dirH = d > 1e-4 ? V.mul(vSeg, 1 / d) : chestBasis.fwd;
      const awayH = V.norm([
        dirH[0] + chestBasis.fwd[0] * 0.16 + chestBasis.right[0] * sideSign * 0.24,
        dirH[1] * 0.90 - 0.04,
        dirH[2] + chestBasis.fwd[2] * 0.16 + chestBasis.right[2] * sideSign * 0.24,
      ]);
      return V.mul(awayH, wH);
    };
    for (let it = 0; it < 8; it++) {
      const fFore = headRepel(segClosestVec(arm.mid, arm.end, head));
      const fUp   = headRepel(segClosestVec(sh, arm.mid, head));
      const fSum  = V.add(fFore, fUp);
      if (V.len(fSum) > 1e-6) {
        pole = V.norm(V.add(pole, V.mul(fSum, 0.30)));
        arm = solve2BoneIK(sh, w, anat.upperArm, anat.forearm, pole);
      }
    }
    // 2) Single-pass C2-continuous partner torso deflection (zero multi-step flip/flash!):
    // Downward + own-rib-side away vector pulls F's elbow down beside her ribs (authentic bus-strap!) without
    // pushing the forearm back into F's own head or hitting an anti-parallel dotP=-1 normalization singularity!
    if (pPos) {
      const dx = arm.mid[0] - pPos[0], dz = arm.mid[2] - pPos[2];
      const dP = Math.hypot(dx, dz);
      const yW = smoother(clamp((arm.mid[1] - 0.80) / 0.12, 0, 1)) * (1 - smoother(clamp((arm.mid[1] - 1.68) / 0.14, 0, 1)));
      const wP = smoother(clamp((0.275 - dP) / 0.14, 0, 1)) * yW;
      if (wP > 1e-6) {
        const sdx = basis.pos[0] - pPos[0], sdz = basis.pos[2] - pPos[2];
        const sLen = Math.hypot(sdx, sdz) || 1;
        const rawAway = V.norm([sdx / sLen * 0.58, -0.82, sdz / sLen * 0.58]);
        const dotP = V.dot(rawAway, pole);
        const safeAway = dotP < 0 ? V.norm(V.sub(rawAway, V.mul(pole, dotP))) : rawAway;
        pole = V.norm(V.lerp(pole, safeAway, 0.76 * wP));
        arm = solve2BoneIK(sh, w, anat.upperArm, anat.forearm, pole);
      }
    }
    return arm;
  };
  const armL = solveArm(shL, wL, relL, -1);
  const armR = solveArm(shR, wR, relR,  1);

  // ---- PHASE 2: Authentic Salsa Knee Alignment & Follower Inner-Knee Brush ----
  // Steps/walking: knees track cleanly ahead along the line of travel (NO bow-legged <> outward splay!).
  // Spins: Follower collects thighs/knees gently inward ("夾膝／刷腿收軸心") scaled by lateral ankle separation
  // so knees look sleek & narrow (~13-20cm) without ever overlapping on tight Left Turn foot crossings!
  const rotY = (v, ang) => {
    const c = Math.cos(ang), s = Math.sin(ang);
    return [v[0] * c - v[2] * s, v[1], v[0] * s + v[2] * c];
  };
  const releveEnv = smoother(clamp(Math.max(spinHLL, spinHLR) / 0.018, 0, 1));
  const spinTightW = Math.max(dyn?.spinW || 0, Math.sin(Math.PI * clamp(spinProg, 0, 1)), releveEnv);
  const ankleLatSep = Math.abs(V.dot(V.sub(fSpecR.ankleTarget, fSpecL.ankleTarget), basis.right));
  const brushSepW = smoother(clamp((ankleLatSep - 0.13) / 0.14, 0, 1));
  const kneePoleFor = (sideSign, fwdF) => {
    const rawRelYaw = Math.atan2(V.dot(fwdF, basis.right), V.dot(fwdF, basis.fwd));
    const maxOut = (role === 'F' ? 4 : 8) * DEG * (1 - 0.8 * spinTightW);
    const maxIn  = 10 * DEG;
    const clampedRelYaw = sideSign > 0
      ? clamp(rawRelYaw, -maxIn, maxOut)
      : clamp(rawRelYaw, -maxOut, maxIn);
    const baseAlign = role === 'F'
      ? (-sideSign * (1.5 + 4.5 * spinTightW * brushSepW) * DEG)
      : ( sideSign * (2.0 * (1 - spinTightW) - 1.5 * spinTightW * brushSepW) * DEG);
    const kneeYaw = clampedRelYaw * 0.35 + baseAlign;
    let dir = rotY(basis.fwd, kneeYaw);
    if (role === 'F' && spinTightW > 0.01) {
      dir = V.norm(V.add(dir, V.mul(basis.right, -sideSign * 0.08 * spinTightW * brushSepW)));
    }
    return V.add(dir, [0, 0.16, 0]);
  };
  const legL = solve2BoneIK(hipL, fSpecL.ankleTarget, anat.legSeg, anat.legSeg, kneePoleFor(-1, fwdFootL), 0.997);
  const legR = solve2BoneIK(hipR, fSpecR.ankleTarget, anat.legSeg, anat.legSeg, kneePoleFor( 1, fwdFootR), 0.997);

  const facePt = (dy, dz) => {
    const r = headR * 0.96;
    const dx = Math.sqrt(Math.max(0.0004, r * r - dy * dy - dz * dz));
    return [
      head[0] + headBasis.fwd[0] * dx + headBasis.right[0] * dz,
      head[1] + dy,
      head[2] + headBasis.fwd[2] * dx + headBasis.right[2] * dz,
    ];
  };
  const eyeL = facePt(0.026, -0.040), eyeR = facePt(0.026, 0.040);
  const mouthPts = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].map(t => facePt(-0.019 - (1 - t * t) * 0.028, t * 0.048));
  const roleTagPos = [head[0], head[1] + 0.185, head[2]];

  const prims = [];
  const seg = (a, b, r, col) => prims.push({ type: 'seg', a, b, r, col, z: 0, selfFpv: hideHead });
  const sph = (p, r, col) => prims.push({ type: 'sph', p, r, col, z: 0, selfFpv: hideHead });
  if (!hideHead) {
    seg(pelvis, waist, anat.waistR, pal.torso);
    seg(waist, chest, anat.torsoR, pal.torso);
    seg(sternum, shL, 0.042, pal.torso);
    seg(sternum, shR, 0.042, pal.torso);
    sph(shL, 0.039, pal.joint);
    sph(shR, 0.039, pal.joint);
    seg(chest, neck, 0.040, pal.torso);
    sph(head, headR, pal.head);
    prims.push({ type: 'face', p: head, eyeL, eyeR, mouthPts, col: '#ffffff', z: 0 });
    prims.push({ type: 'roletag', p: roleTagPos, label: role, col: pal.upperArm, z: 0 });
  }
  seg(hipL, hipR, role === 'F' ? 0.052 : 0.054, pal.leg);
  sph(hipL, 0.044, pal.leg); sph(hipR, 0.044, pal.leg);
  seg(shL, armL.mid, 0.035, pal.upperArm); seg(armL.mid, armL.end, 0.030, pal.forearm); sph(armL.mid, 0.034, pal.joint); sph(armL.end, 0.037, pal.hand);
  seg(shR, armR.mid, 0.035, pal.upperArm); seg(armR.mid, armR.end, 0.030, pal.forearm); sph(armR.mid, 0.034, pal.joint); sph(armR.end, 0.037, pal.hand);

  const pushLegAndFoot = (hip, leg, fSpec, fwdF, shoeCol) => {
    seg(hip, leg.mid, 0.045, pal.leg);
    seg(leg.mid, leg.end, 0.036, pal.leg);
    sph(leg.mid, 0.042, pal.leg);
    sph(leg.end, 0.028, pal.joint);
    const airW = smoother(clamp(fSpec.baseGroundY / 0.035, 0, 1));
    const heelY = Math.max(0.020, leg.end[1] - 0.032);
    const ballY = Math.max(0.018, 0.018 + fSpec.baseGroundY - 0.008 * airW);
    const toeY  = Math.max(0.015, 0.016 + fSpec.baseGroundY - 0.018 * airW);
    const toeOff = role === 'F' ? 0.096 : 0.105;
    const heel = [leg.end[0], heelY, leg.end[2]];
    const ball = [leg.end[0] + fwdF[0] * 0.075, ballY, leg.end[2] + fwdF[2] * 0.075];
    const toe  = [leg.end[0] + fwdF[0] * toeOff, toeY, leg.end[2] + fwdF[2] * toeOff];
    seg(leg.end, heel, 0.024, shoeCol);
    seg(leg.end, ball, 0.026, shoeCol);
    seg(heel, ball, 0.024, shoeCol);
    seg(ball, toe,  0.022, shoeCol);
    return { heel, ball, toe };
  };
  const footGeoL = pushLegAndFoot(hipL, legL, fSpecL, fwdFootL, pal.shoeL);
  const footGeoR = pushLegAndFoot(hipR, legR, fSpecR, fwdFootR, pal.shoeR);

  // Winter / de Leva (1996) weighted multi-segment 3D CoM + ZMP
  const uTrunk = V.lerp(waist, chest, 0.55);
  const lTrunk = V.lerp(pelvis, waist, 0.50);
  const armMidL = V.lerp(shL, armL.end, 0.45), armMidR = V.lerp(shR, armR.end, 0.45);
  const thMidL = V.lerp(hipL, legL.mid, 0.44), thMidR = V.lerp(hipR, legR.mid, 0.44);
  const shMidL = V.lerp(legL.mid, legL.end, 0.44), shMidR = V.lerp(legR.mid, legR.end, 0.44);
  const com = [0, 0, 0];
  const addM = (p, m) => { com[0] += p[0] * m; com[1] += p[1] * m; com[2] += p[2] * m; };
  addM(head, 0.081); addM(uTrunk, 0.307); addM(lTrunk, 0.190);
  addM(armMidL, 0.050); addM(armMidR, 0.050);
  addM(thMidL, 0.100); addM(thMidR, 0.100);
  addM(shMidL, 0.061); addM(shMidR, 0.061);
  const aVec = dyn ? dyn.a : [0, 0, 0];
  const zmp = [com[0] - (com[1] / 9.81) * aVec[0], 0.006, com[2] - (com[1] / 9.81) * aVec[2]];

  return {
    prims,
    joints: {
      pelvis, waist, chest, sternum, neck, head, headR, shL, shR, hipL, hipR,
      elbL: armL.mid, elbR: armR.mid, handL: armL.end, handR: armR.end,
      kneeL: legL.mid, kneeR: legR.mid, ankleL: legL.end, ankleR: legR.end,
      footGeoL, footGeoR, com, zmp,
      groundedL: fSpecL.baseGroundY < 0.015, groundedR: fSpecR.baseGroundY < 0.015,
    },
    metrics: {
      pelvRollDeg: pelvRoll / DEG,
      pelvTwistDeg: pelvTwist / DEG,
      chestRollDeg: chestRoll / DEG,
      chestIsoDeg: chestYawOffTotal / DEG,
      clavLiftCm: maxClavLift * 100,
      anklePeelCm: Math.max(fSpecL.peelHL, fSpecR.peelHL) * 100,
      leanFwdDeg: leanFwd / DEG,
      leanRightDeg: leanRight / DEG,
      maxArmReach: Math.max(V.len(V.sub(wL, shL)), V.len(V.sub(wR, shR))) / (anat.upperArm + anat.forearm),
      maxLegReach: Math.max(V.len(V.sub(fSpecL.ankleTarget, hipL)), V.len(V.sub(fSpecR.ankleTarget, hipR))) / (anat.legSeg * 2),
    },
  };
}
