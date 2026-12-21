// ============================================================
// 3. SHARED BIOMECHANICAL HAND CLAMPING & SPIN/PIZZA POLE HELPERS
// ============================================================
// Deduplicated C2 elastic tendon-limit reach clamps, clavicle/protraction
// shoulder estimators, torso-clearance guards, and partner-safe elbow poles.

function softLimitScalar(len, maxR, margin = 0.032) {
  const rSoft = maxR - margin;
  if (len <= rSoft) return len;
  return rSoft + margin * Math.tanh((len - rSoft) / margin);
}

function softLimVec(d, len, maxR, margin = 0.030) {
  const rSoft = maxR - margin;
  if (len <= rSoft) return d;
  const eff = rSoft + (maxR - rSoft) * Math.tanh((len - rSoft) / (maxR - rSoft));
  return V.mul(d, eff / len);
}

function computeLeaderHeadTop(dipL, feetL) {
  return 1.630 + 0.112 + dipL * 0.72 + Math.max(feetL.heelLiftL || 0, feetL.heelLiftR || 0) * 1.15;
}

function clampHandPairClavicle(L, F, dipL, dipF, rawPt, lSide, fSide, maxR = 0.628, minY = 0, softMargin = 0.030) {
  const elev = smoothstep(clamp((rawPt[1] - 1.38) / 0.38, 0, 1));
  const shL = localToWorld(L, 0, 1.380 + 0.034 * elev + dipL * 0.85, lSide * (0.198 - 0.012 * elev));
  const shF = localToWorld(F, 0.022 * elev, 1.358 + 0.034 * elev + dipF * 0.85, fSide * (0.168 - 0.012 * elev));
  let p = [rawPt[0], Math.max(rawPt[1], minY), rawPt[2]];
  for (let it = 0; it < 4; it++) {
    if (minY > 0 && p[1] < minY) p = [p[0], minY, p[2]];
    const dL = V.sub(p, shL), lenL = V.len(dL);
    if (lenL > maxR - 0.030) p = V.add(shL, softLimVec(dL, lenL, maxR, softMargin));
    const dF = V.sub(p, shF), lenF = V.len(dF);
    if (lenF > maxR - 0.030) p = V.add(shF, softLimVec(dF, lenF, maxR, softMargin));
  }
  return p;
}

function clampHandThreeLRT(L, F, dipL, dipF, rawPt, fSide, maxR = 0.622, softMargin = 0.032) {
  const shLL = localToWorld(L, 0, 1.380 + dipL * 0.85, -0.198);
  const shLR = localToWorld(L, 0, 1.380 + dipL * 0.85,  0.198);
  const shF  = localToWorld(F, 0, 1.358 + dipF * 0.85, fSide * 0.168);
  let p = [rawPt[0], rawPt[1], rawPt[2]];
  for (let it = 0; it < 4; it++) {
    for (const sh of [shLL, shLR, shF]) {
      const d = V.sub(p, sh), len = V.len(d);
      if (len > maxR - 0.030) p = V.add(sh, softLimVec(d, len, maxR, softMargin));
    }
  }
  return p;
}

function clampHandSingleClavicle(L, F, dipL, dipF, rawPt, who, sideSign, maxR = 0.618, softMargin = 0.030) {
  const elev = smoothstep(clamp((rawPt[1] - 1.38) / 0.38, 0, 1));
  const sh = who === 'L'
    ? localToWorld(L, 0, 1.380 + 0.034 * elev + dipL * 0.85, sideSign * (0.198 - 0.012 * elev))
    : localToWorld(F, 0.022 * elev, 1.358 + 0.034 * elev + dipF * 0.85, sideSign * (0.168 - 0.012 * elev));
  const d = V.sub(rawPt, sh), len = V.len(d);
  return len > maxR - 0.030 ? V.add(sh, softLimVec(d, len, maxR, softMargin)) : rawPt;
}

function clampHandPairSimple(shL, shF, rawPt, maxR = 0.625, softMargin = 0) {
  let p = [rawPt[0], rawPt[1], rawPt[2]];
  for (let it = 0; it < 4; it++) {
    const dL = V.sub(p, shL), lenL = V.len(dL);
    if (softMargin > 0) {
      if (lenL > maxR - softMargin) p = V.add(shL, softLimVec(dL, lenL, maxR, softMargin));
    } else if (lenL > maxR) {
      p = V.add(shL, V.mul(dL, maxR / lenL));
    }
    const dF = V.sub(p, shF), lenF = V.len(dF);
    if (softMargin > 0) {
      if (lenF > maxR - softMargin) p = V.add(shF, softLimVec(dF, lenF, maxR, softMargin));
    } else if (lenF > maxR) {
      p = V.add(shF, V.mul(dF, maxR / lenF));
    }
  }
  return p;
}

function clampHandSingleSimple(sh, rawPt, maxR = 0.616, softMargin = 0.032) {
  const d = V.sub(rawPt, sh), len = V.len(d);
  return len > maxR - softMargin ? V.add(sh, softLimVec(d, len, maxR, softMargin)) : rawPt;
}

function pushOutTorsoXZ(basis, pt, minRad = 0.185) {
  const dx = pt[0] - basis.pos[0], dz = pt[2] - basis.pos[2];
  const r = Math.hypot(dx, dz);
  if (r >= minRad || r < 1e-4) return pt;
  const sc = minRad / r;
  return [basis.pos[0] + dx * sc, pt[1], basis.pos[2] + dz * sc];
}

// C-infinity anatomical overhead Pizza elbow pole for Leader (CW/CCW 180°/360°):
// NEVER uses a pure downward (y<0) pole overhead (which projects 2-bone IK inward through L's neck/head!) and NEVER flips sign!
// Uses compact scapular-plane framing (no wide sideways chicken-wing!) + smooth C2 deflection away from F's ENTIRE torso & head
// so L's elbow clears L.head/L.neck (>=16cm) AND F.torso/F.head (>=18cm) at just-over-head Pizza height!
function computeLeaderOverheadPizzaPole(L, F, dipL, lSide, handPt, wScale = 1) {
  const engageW = smoothstep(clamp((handPt[1] - 1.14) / 0.24, 0, 1)) * wScale;
  if (engageW <= 0.01) return null;
  const highY = smoothstep(clamp((handPt[1] - 1.48) / 0.26, 0, 1));
  const ownOut = [L.right[0] * lSide, 0, L.right[2] * lSide];
  const toF = V.norm([F.pos[0] - L.pos[0], 0, F.pos[2] - L.pos[2]]);
  const sideF = [-toF[2], 0, toF[0]]; // Slot-right (+Z)
  const shEst = localToWorld(L, 0, 1.40 + dipL * 0.85, lSide * 0.19);
  const dShToF = Math.hypot(shEst[0] - F.pos[0], shEst[2] - F.pos[2]);
  const nearF = smoothstep(clamp((0.52 - dShToF) / 0.22, 0, 1));
  // Whip-free compact scapular-plane arc: 0.88*ownOut + fwdW*L.fwd, smooth -0.62 -> +0.34 Y (avoids both +Y gimbal lock & horizontal F.hd jab!)
  const fwdW = 0.30 - (lSide > 0 ? 0.18 * nearF * highY : 0);
  let dx = ownOut[0] * 0.88 + L.fwd[0] * fwdW;
  let dz = ownOut[2] * 0.88 + L.fwd[2] * fwdW;
  let dy = (-0.62 + 0.96 * highY) * (1 - 0.14 * nearF * highY);
  const dToF = dx * toF[0] + dz * toF[2];
  if (nearF > 0.001 && dToF > 0) {
    const cut = 0.66 * nearF * dToF;
    dx -= toF[0] * cut;
    dz -= toF[2] * cut;
  }
  let dir = V.norm([dx, dy, dz]);
  // Strictly < 1.0 C2 repulsion from Follower's upper chest-to-head segment (clears BOTH F.chest & F.head without collapsing horizontal component!)
  const fLow  = [F.pos[0], 1.24, F.pos[2]];
  const fHigh = [F.pos[0], 1.60, F.pos[2]];
  const midSW = V.lerp(shEst, handPt, 0.44);
  const segF  = V.sub(fHigh, fLow);
  const tF    = clamp(V.dot(V.sub(midSW, fLow), segF) / Math.max(1e-9, V.dot(segF, segF)), 0, 1);
  const nearFBody = V.add(fLow, V.mul(segF, tF));
  const toFb  = V.sub(nearFBody, midSW);
  const dMidF = V.len(toFb);
  const avoidF = smoothstep(clamp((0.54 - dMidF) / 0.22, 0, 1));
  if (avoidF > 0.001 && dMidF > 1e-4) {
    const uFb = V.mul(toFb, 1 / dMidF);
    const intoF = V.dot(dir, uFb);
    if (intoF > 0) {
      dir = V.norm(V.sub(dir, V.mul(uFb, intoF * 0.76 * avoidF)));
    }
  }
  return { dir, weight: Math.min(1.0, engageW) };
}

// Compact Salsa spin free-arm elbow pole for Leader (keeps idle elbow down beside L's own ribs, >=15cm from own chest & >=20cm from F's torso!):
function computeLeaderSpinFreePole(L, F, dipL, lSide, handPt, wScale = 1) {
  if (wScale <= 0.01) return null;
  const ownOut = [L.right[0] * lSide, 0, L.right[2] * lSide];
  const toF = V.norm([F.pos[0] - L.pos[0], 0, F.pos[2] - L.pos[2]]);
  const shEst = localToWorld(L, 0, 1.38 + dipL * 0.85, lSide * 0.19);
  const dShToF = Math.hypot(shEst[0] - F.pos[0], shEst[2] - F.pos[2]);
  const nearF = smoothstep(clamp((0.56 - dShToF) / 0.26, 0, 1));
  // Downward + gently outward (keeps forearm >=15.5cm clear of L's chest) while smoothly deflecting away from F when that shoulder passes F!
  let dx = ownOut[0] * 0.44 - L.fwd[0] * 0.04;
  let dy = -0.89;
  let dz = ownOut[2] * 0.44 - L.fwd[2] * 0.04;
  const dToF = dx * toF[0] + dz * toF[2];
  if (nearF > 0.001 && dToF > 0) {
    const cut = 0.78 * nearF * dToF;
    dx -= toF[0] * cut;
    dz -= toF[2] * cut;
  }
  if (nearF > 0.05) {
    dx -= toF[0] * (0.06 * nearF);
    dz -= toF[2] * (0.06 * nearF);
  }
  return { dir: V.norm([dx, dy, dz]), weight: Math.min(1.0, wScale) };
}

// Compact Salsa spin free-hand trajectory for Leader (conserves angular momentum by tucking free hand near front-side waist clear of L's chest, F's torso & F's raised arm!):
function evalLSpinFreeHand(L, startPt, endPt, u, lSide, tStartU = 0.22, tEndU = 0.96) {
  const tuckPt = localToWorld(L, 0.27, 0.99, lSide * 0.225);
  const wIn  = smoother(clamp((u - tStartU) / 0.22, 0, 1));
  const wOut = smoother(clamp((u - (tEndU - 0.20)) / 0.20, 0, 1));
  const wTuck = wIn * (1 - wOut);
  const basePt = V.lerp(startPt, endPt, smoother(clamp(u / 0.94, 0, 1)));
  return V.lerp(basePt, tuckPt, wTuck);
}

// Follower overhead supportive elbow pole when holding Leader's Pizza hand:
// Smoothly opens F's elbow OUTWARD to F's own side (+1.00*fSide*F.right) & slightly back/level (never anti-parallel to pLow/pHigh -> zero flip!)
// so F's forearm frames an open doorway over L's forehead (>=18cm clear of L.head & F.head with smooth ElbS <= 12 m/u)!
function computeFollowerPizzaSupportPole(F, fSide, handPt, wScale = 1) {
  const elevW = smoothstep(clamp((handPt[1] - 1.24) / 0.44, 0, 1)) * wScale;
  if (elevW <= 0.01) return null;
  const dir = V.norm([
    F.right[0] * (fSide * 1.00) - F.fwd[0] * 0.24,
    0.14,
    F.right[2] * (fSide * 1.00) - F.fwd[2] * 0.24,
  ]);
  return { dir, weight: Math.min(0.92, elevW) };
}
