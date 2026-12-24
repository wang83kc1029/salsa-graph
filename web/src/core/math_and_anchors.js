// ============================================================
// 2. 3D VECTOR MATH, ANALYTICAL 2-BONE IK, ANCHORS & ANATOMY
// ============================================================
const V = {
  add: (a, b) => [a[0]+b[0], a[1]+b[1], a[2]+b[2]],
  sub: (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]],
  mul: (a, s) => [a[0]*s, a[1]*s, a[2]*s],
  dot: (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2],
  cross: (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1e-6; return [a[0]/l, a[1]/l, a[2]/l]; },
  lerp: (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t],
};
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const smoothstep = (t) => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c); };
const smoother = (t) => { const c = clamp(t, 0, 1); return c * c * c * (c * (c * 6 - 15) + 10); };
const DEG = Math.PI / 180;

function dancerBasis(pos, yaw) {
  const fwd = [Math.cos(yaw), 0, Math.sin(yaw)];
  const right = [-Math.sin(yaw), 0, Math.cos(yaw)];
  const up = [0, 1, 0];
  return { pos, yaw, fwd, right, up };
}
function localToWorld(b, f, u, r) {
  return [b.pos[0] + b.fwd[0]*f + b.right[0]*r, b.pos[1] + u, b.pos[2] + b.fwd[2]*f + b.right[2]*r];
}

const LOCAL_ANCHORS = {
  L_shoulder_front: [ 0.11, 1.37, -0.19], L_shoulder_back: [-0.11, 1.37, -0.19],
  R_shoulder_front: [ 0.11, 1.37,  0.19], R_shoulder_back: [-0.11, 1.37,  0.19],
  L_upper_back:     [-0.13, 1.30, -0.11], R_upper_back:    [-0.13, 1.30,  0.11], C_upper_back: [-0.14, 1.30, 0.00],
  L_lower_back:     [-0.13, 1.03, -0.10], R_lower_back:    [-0.13, 1.03,  0.10], C_lower_back: [-0.14, 1.03, 0.00],
  L_waist_front:    [ 0.11, 1.04, -0.16], L_waist_back:    [-0.06, 1.07, -0.18],
  R_waist_front:    [ 0.11, 1.04,  0.16], R_waist_back:    [-0.05, 1.08,  0.18],
  neck_back:        [-0.11, 1.49,  0.00], head_above:      [ 0.03, 1.88,  0.00],
};

function anchorWorld(anchor, L, F, ownerRole, sideSign) {
  if (anchor === 'free_low') {
    const isL = ownerRole === 'L';
    return localToWorld(isL ? L : F, isL ? 0.28 : 0.26, isL ? 1.00 : 0.99, sideSign * (isL ? 0.26 : 0.24));
  }
  if (anchor === 'free_mid')  return localToWorld(ownerRole==='L'?L:F, 0.22, 1.15, sideSign*0.24);
  if (anchor === 'free_high') return localToWorld(ownerRole==='L'?L:F, 0.14, 1.54, sideSign*0.25);
  if (anchor.startsWith('between_')) {
    const mid = V.lerp(L.pos, F.pos, 0.5);
    const y = anchor === 'between_low' ? 0.96 : (anchor === 'between_high' ? 1.42 : 1.18);
    return [mid[0], y, mid[2]];
  }
  const dotIdx = anchor.indexOf('.');
  if (dotIdx > 0) {
    const who = anchor.slice(0, dotIdx);
    const part = anchor.slice(dotIdx + 1);
    const basis = who === 'L' ? L : F;
    const loc = LOCAL_ANCHORS[part];
    if (loc) return localToWorld(basis, loc[0], loc[1], loc[2]);
  }
  return localToWorld(ownerRole==='L'?L:F, 0.2, 1.1, sideSign*0.2);
}

function solve2BoneIK(root, target, l1, l2, poleDir, maxRatio = 0.992) {
  const toT = V.sub(target, root);
  let d = V.len(toT);
  const maxReach = (l1 + l2) * maxRatio;
  const minReach = Math.abs(l1 - l2) + 0.04;
  const dir = V.norm(toT);
  const clampedD = clamp(d, minReach, maxReach);
  const effTarget = d > maxReach ? V.add(root, V.mul(dir, maxReach)) : target;
  const cosA = clamp((l1*l1 + clampedD*clampedD - l2*l2) / (2 * l1 * clampedD), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA*cosA));
  let bend = V.sub(poleDir, V.mul(dir, V.dot(poleDir, dir)));
  if (V.len(bend) < 1e-4) bend = V.cross(dir, [0, 1, 0]);
  bend = V.norm(bend);
  const mid = V.add(root, V.add(V.mul(dir, l1 * cosA), V.mul(bend, l1 * sinA)));
  return { mid, end: effTarget };
}

function resolveStateRel(st) {
  const posDef = GRAPH_DATA.positions[st.position] || GRAPH_DATA.positions.open;
  const sdef = GRAPH_DATA.stance_preps[st.stance_prep] || GRAPH_DATA.stance_preps.neutral;
  const hhKey = `${st.hands}|${st.hand_high || 'none'}`;
  const handSpec = sdef.hand_high_specific_rel?.[hhKey] || sdef.hand_specific_rel?.[st.hands] || {};
  return { ...posDef.rel, ...(sdef.rel_override || {}), ...handSpec };
}

function stateDistance(st) {
  const handDist = GRAPH_DATA.hands[st.hands]?.distance_m;
  if (handDist) return handDist;
  return GRAPH_DATA.positions[st.position]?.distance_m || 0.66;
}

function computeHandTargets(handId, L, F, handHigh = 'none', position = null) {
  const hdef = GRAPH_DATA.hands[handId] || Object.values(GRAPH_DATA.hands)[0];
  const slots = hdef.slots;
  const holds = hdef.holds || [];
  const crossing = hdef.crossing || 'none';
  const isLHigh = hasHighSide(handHigh, 'L');
  const isRHigh = hasHighSide(handHigh, 'R');
  const hands = {};
  const activeHolds = [];
  const contacts = [];
  const pairSet = new Set();

  for (const h of holds) {
    const [a, b] = h.pair;
    pairSet.add(a); pairSet.add(b);
    const hasLR = (a === 'L.R' || b === 'L.R');
    const hasLL = (a === 'L.L' || b === 'L.L');
    const raised = h.place.startsWith('between_') && ((hasLL && isLHigh) || (hasLR && isRHigh));
    const effPlace = raised ? 'between_high' : h.place;
    let pt = anchorWorld(effPlace, L, F, 'L', 0);
    if (position === 'open_slot' && handId === 'RR' && !raised) {
      // Relaxed Open Slot R-R handshake: L's right upper arm hangs naturally down with forearm perpendicular forward onto the slot in front of F
      pt = localToWorld(L, 0.27, 1.07, 0.27);
    } else if (position === 'side_L' && handId === 'LL+RR@F.Rsh') {
      // Sweetheart Neck Wrap: L.L-F.L at chest height in front; L.R-F.R draped around F's nape to front of F's right shoulder (clamped to mutual reach!)
      pt = hasLR ? localToWorld(F, 0.16, 1.27, 0.16) : localToWorld(F, 0.26, 1.18, -0.22);
      const shL = localToWorld(L, 0, 1.38, hasLR ? 0.195 : -0.195);
      const shF = localToWorld(F, 0, 1.36, hasLR ? 0.168 : -0.168);
      for (let it = 0; it < 3; it++) {
        const dL = V.sub(pt, shL), lenL = V.len(dL);
        if (lenL > 0.615) pt = V.add(shL, V.mul(dL, 0.615 / lenL));
        const dF = V.sub(pt, shF), lenF = V.len(dF);
        if (lenF > 0.615) pt = V.add(shF, V.mul(dF, 0.615 / lenF));
      }
    } else if (position === 'shadow_rev' && handId === 'RR@L.Rsh') {
      // Reverse Shadow R-R at L's right shoulder (L holding F.R cleanly outside-back of L's right shoulder!)
      pt = localToWorld(L, -0.10, 1.38, 0.21);
    } else if (effPlace.startsWith('between_')) {
      let lateral = 0;
      if ((a === 'L.L' && b === 'F.R') || (a === 'F.R' && b === 'L.L')) lateral = -0.15;
      else if ((a === 'L.R' && b === 'F.L') || (a === 'F.L' && b === 'L.R')) lateral = 0.15;
      else if (hasLR && !hasLL) lateral = 0.04;
      else if (hasLL && !hasLR) lateral = -0.04;
      pt = V.add(pt, V.mul(L.right, lateral));
      if (crossing === 'L_R_over_L_L') pt[1] += hasLR ? 0.08 : -0.06;
      else if (crossing === 'L_L_over_L_R') pt[1] += hasLL ? 0.08 : -0.06;
    }
    hands[a] = pt; hands[b] = pt;
    activeHolds.push({ pair: [a, b], pos: pt, place: effPlace, grip: h.grip });
  }
  for (const key of ['L.L', 'L.R', 'F.L', 'F.R']) {
    if (pairSet.has(key)) continue;
    const owner = key[0], side = key[2] === 'L' ? -1 : 1;
    const target = slots[key] || 'free_low';
    const pt = anchorWorld(target, L, F, owner, side);
    hands[key] = pt;
    if (!target.startsWith('free_')) contacts.push({ hand: key, target, pos: pt });
  }
  return { hands, activeHolds, contacts };
}

function evalTrackKeys(t, keys) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i], [t1, v1] = keys[i + 1];
    if (t <= t1) return v0 + (v1 - v0) * smoothstep((t - t0) / Math.max(1e-4, t1 - t0));
  }
  return keys[keys.length - 1][1];
}

// C1-continuous Catmull-Rom spline over arbitrary (t, value) knots (works for scalars or 3D vectors)
// Eliminates stop-and-go robotic pauses between beats while keeping exact passage through every knot.
function evalSplineKeys(t, keys, tension = 0.42) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0][1];
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0;
  while (i < n - 2 && t > keys[i + 1][0]) i++;
  const [t0, p0] = keys[i], [t1, p1] = keys[i + 1];
  const dt = Math.max(1e-5, t1 - t0);
  const s = clamp((t - t0) / dt, 0, 1);
  const isVec = Array.isArray(p0);
  const sub = (a, b) => isVec ? V.sub(a, b) : (a - b);
  const mul = (a, k) => isVec ? V.mul(a, k) : (a * k);
  const add = (a, b) => isVec ? V.add(a, b) : (a + b);

  // Compute finite-difference slopes (in value-per-t), then scale by dt for Hermite segment
  const slopeAt = (idx) => {
    if (idx === 0) return mul(sub(keys[1][1], keys[0][1]), (tension * 0.65) / Math.max(1e-5, keys[1][0] - keys[0][0]));
    if (idx === n - 1) return mul(sub(keys[n - 1][1], keys[n - 2][1]), (tension * 0.65) / Math.max(1e-5, keys[n - 1][0] - keys[n - 2][0]));
    const span = Math.max(1e-5, keys[idx + 1][0] - keys[idx - 1][0]);
    return mul(sub(keys[idx + 1][1], keys[idx - 1][1]), (2 * tension) / span);
  };
  const m0 = mul(slopeAt(i), dt);
  const m1 = mul(slopeAt(i + 1), dt);
  const s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;
  return add(add(mul(p0, h00), mul(m0, h10)), add(mul(p1, h01), mul(m1, h11)));
}

// Authentic Eddie Torres On2 (ET2) split-stance rest feet at half-bar boundaries:
// - pre_1 (beat=1, end of 8): L weighted on R (+0.08), L resting fwd (+0.24); F weighted on L (-0.08), R resting back (-0.24)

function evalArc(kfs, t) {
  if (t <= kfs[0][0]) return kfs[0][1];
  for (let i = 0; i < kfs.length - 1; i++) {
    const [t0, p0] = kfs[i], [t1, p1] = kfs[i + 1];
    if (t <= t1) return V.lerp(p0, p1, smoother((t - t0) / Math.max(1e-5, t1 - t0)));
  }
  return kfs[kfs.length - 1][1];
}

const LEG_SEG = 0.468;
const BASE_HIP_Y = 0.925;

function computeDancerDip(basis, feet) {
  const releveLift = Math.max(feet.heelLiftL || 0, feet.heelLiftR || 0) * 1.15;
  const baseDip = (feet.pelvisDip || 0) + releveLift, ws = feet.weightSide || 0;
  const safeLegReach = LEG_SEG * 2 * 0.991;
  const refHipL = localToWorld(basis, 0, BASE_HIP_Y + baseDip, -0.11 + ws);
  const refHipR = localToWorld(basis, 0, BASE_HIP_Y + baseDip,  0.11 + ws);
  const maxAllowedHipY = (hip, foot) => {
    const horiz = Math.hypot(foot[0] - hip[0], foot[2] - hip[2]);
    const vertMax = Math.sqrt(Math.max(0.16, safeLegReach * safeLegReach - horiz * horiz));
    return foot[1] + vertMax;
  };
  const capHipY = Math.min(maxAllowedHipY(refHipL, feet.L), maxAllowedHipY(refHipR, feet.R));
  return baseDip + Math.min(0, capHipY - (BASE_HIP_Y + baseDip));
}

function shortestAngle(a) {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

function getRoleAnat(role) {
  if (role === 'F') {
    return {
      hipY: 0.916, waistY: 1.118, chestY: 1.348, shY: 1.358, neckY: 1.458, headY: 1.598, headR: 0.108,
      shHalf: 0.168, hipHalf: 0.114, torsoR: 0.086, waistR: 0.070, pelvisR: 0.094,
      upperArm: 0.325, forearm: 0.315, legSeg: 0.438, ankleY: 0.052,
    };
  }
  return {
    hipY: 0.925, waistY: 1.135, chestY: 1.365, shY: 1.380, neckY: 1.480, headY: 1.630, headR: 0.112,
    shHalf: 0.198, hipHalf: 0.106, torsoR: 0.102, waistR: 0.086, pelvisR: 0.096,
    upperArm: 0.328, forearm: 0.316, legSeg: 0.443, ankleY: 0.052,
  };
}
