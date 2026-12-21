// ============================================================
// PHASE 4A: CRITICALLY DAMPED SPRING INERTIALIZATION (MIT)
// ============================================================
// Inspired by Daniel Holden's Inertialization ("Motion Matching and The Road to
// Next-Gen Animation", orangeduck/Motion-Matching, MIT License).
//
// Purpose:
//   Provides C0/C1-continuous velocity & angular momentum carryover across Combo
//   step boundaries (u=1^- of step k -> u=0^+ of step k+1) in closed analytic form:
//     y = 4 * ln(2) / halflife
//     x(dt) = exp(-y * dt) * (x0 + (v0 + x0 * y) * dt)
//
// Invariants:
//   - Zero DOM dependencies (runs identically in browser & Node headless QA).
//   - Stateless analytic evaluation in dt = u * durSec (scrub-safe & FPS-invariant).
//   - Grounded feet (feetL / feetF) are NEVER offset -> 0.00 cm ball-of-foot drift.
//   - Active hold pairs share identical midpoint offset -> 0.00 cm hold-orb gap.
//   - Inactive (no-op) on single-move previews & step 0 of a combo.

const INERTIAL_LN2_4 = 4.0 * Math.LN2;
const INERTIAL_SEAM_CACHE = new Map();

function inertialWrapAngle(a) {
  let d = a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Closed-form critically damped spring damper (Holden 2018, MIT)
function decaySpringScalar(x0, v0, dt, halflife) {
  if (dt < 0 || halflife <= 1e-5) return 0;
  const y = INERTIAL_LN2_4 / halflife;
  const j1 = v0 + x0 * y;
  const eydt = Math.exp(-y * dt);
  return eydt * (x0 + j1 * dt);
}

function decaySpringVec3(x0, v0, dt, halflife) {
  if (dt < 0 || halflife <= 1e-5) return [0, 0, 0];
  const y = INERTIAL_LN2_4 / halflife;
  const eydt = Math.exp(-y * dt);
  return [
    eydt * (x0[0] + (v0[0] + x0[0] * y) * dt),
    eydt * (x0[1] + (v0[1] + x0[1] * y) * dt),
    eydt * (x0[2] + (v0[2] + x0[2] * y) * dt),
  ];
}

function softCapVec3(v, maxLen) {
  const len = V.len(v);
  if (len <= 1e-6 || maxLen <= 1e-6) return v;
  const eff = maxLen * Math.tanh(len / maxLen);
  return V.mul(v, eff / len);
}

// Compute exact seam discontinuity (x0, v0) between end of prev step (u=1^-) and start of next step (u=0^+)
function computeComboSeamOffset(evalPrev, evalNext, durPrevSec = 1.333, durNextSec = 1.333, cacheKey = null) {
  if (cacheKey && INERTIAL_SEAM_CACHE.has(cacheKey)) {
    return INERTIAL_SEAM_CACHE.get(cacheKey);
  }
  const du = 0.02;
  const p1 = evalPrev(1.0);
  const p0 = evalPrev(1.0 - du);
  const n0 = evalNext(0.0);
  const n1 = evalNext(du);

  const dtPrev = Math.max(0.01, du * durPrevSec);
  const dtNext = Math.max(0.01, du * durNextSec);

  const velVec = (a, b, dt) => [(b[0] - a[0]) / dt, (b[1] - a[1]) / dt, (b[2] - a[2]) / dt];
  const velAng = (a, b, dt) => inertialWrapAngle(b - a) / dt;

  const seamVec = (prevA, prevB, nextA, nextB, maxVel = 2.4) => {
    const x0 = V.sub(prevB, nextA);
    const vPrev = velVec(prevA, prevB, dtPrev);
    const vNext = velVec(nextA, nextB, dtNext);
    const v0 = softCapVec3(V.sub(vPrev, vNext), maxVel);
    return { x0, v0 };
  };
  const seamAng = (prevA, prevB, nextA, nextB, maxVel = 5.0) => {
    const x0 = inertialWrapAngle(prevB - nextA);
    const vPrev = velAng(prevA, prevB, dtPrev);
    const vNext = velAng(nextA, nextB, dtNext);
    const vRaw = vPrev - vNext;
    const v0 = maxVel * Math.tanh(vRaw / maxVel);
    return { x0, v0 };
  };

  // Pelvis XZ only (Y=0 on floor), yaw, upper-body offsets, and all 4 hands
  const Lpos = seamVec(p0.L.pos, p1.L.pos, n0.L.pos, n1.L.pos, 1.2);
  Lpos.x0[1] = 0; Lpos.v0[1] = 0;
  const Fpos = seamVec(p0.F.pos, p1.F.pos, n0.F.pos, n1.F.pos, 1.2);
  Fpos.x0[1] = 0; Fpos.v0[1] = 0;

  const seam = {
    Lpos,
    Fpos,
    Lyaw: seamAng(p0.L.yaw, p1.L.yaw, n0.L.yaw, n1.L.yaw, 4.2),
    Fyaw: seamAng(p0.F.yaw, p1.F.yaw, n0.F.yaw, n1.F.yaw, 4.2),
    lChestYaw: seamAng(p0.lChestYawOff || 0, p1.lChestYawOff || 0, n0.lChestYawOff || 0, n1.lChestYawOff || 0, 3.5),
    fChestYaw: seamAng(p0.fChestYawOff || 0, p1.fChestYawOff || 0, n0.fChestYawOff || 0, n1.fChestYawOff || 0, 3.5),
    lHeadYaw:  seamAng(p0.lHeadYawOff || 0,  p1.lHeadYawOff || 0,  n0.lHeadYawOff || 0,  n1.lHeadYawOff || 0,  4.0),
    fHeadYaw:  seamAng(p0.fHeadYawOff || 0,  p1.fHeadYawOff || 0,  n0.fHeadYawOff || 0,  n1.fHeadYawOff || 0,  4.0),
    hands: {
      'L.L': seamVec(p0.hands['L.L'], p1.hands['L.L'], n0.hands['L.L'], n1.hands['L.L'], 2.6),
      'L.R': seamVec(p0.hands['L.R'], p1.hands['L.R'], n0.hands['L.R'], n1.hands['L.R'], 2.6),
      'F.L': seamVec(p0.hands['F.L'], p1.hands['F.L'], n0.hands['F.L'], n1.hands['F.L'], 2.6),
      'F.R': seamVec(p0.hands['F.R'], p1.hands['F.R'], n0.hands['F.R'], n1.hands['F.R'], 2.6),
    },
  };

  if (cacheKey) {
    if (INERTIAL_SEAM_CACHE.size > 64) INERTIAL_SEAM_CACHE.clear();
    INERTIAL_SEAM_CACHE.set(cacheKey, seam);
  }
  return seam;
}

// Apply closed-form critically damped spring offset to a scene snapshot at normalized progress u ∈ [0, 1]
function applySceneInertialization(sc, seam, u, durNextSec = 1.333) {
  if (!seam || !sc) return sc;
  const dt = clamp(u, 0, 1) * Math.max(0.25, durNextSec);
  // Negligible residual after ~0.55s -> zero runtime cost in second half of every move!
  if (dt > 0.58) return sc;

  // Smooth fade-out envelope near u -> 0.55 so offset is strictly zero well before next seam
  const tailFade = 1 - smoother(clamp((dt - 0.38) / 0.18, 0, 1));
  if (tailFade <= 1e-4) return sc;

  const hlBody = 0.140;
  const hlYaw  = 0.135;
  const hlHand = 0.135;

  // Pelvis XZ momentum carryover (soft-capped <= 3.0cm so grounded legs stay <= 0.99 LegR!)
  const dLPos = V.mul(softCapVec3(decaySpringVec3(seam.Lpos.x0, seam.Lpos.v0, dt, hlBody), 0.030), tailFade);
  const dFPos = V.mul(softCapVec3(decaySpringVec3(seam.Fpos.x0, seam.Fpos.v0, dt, hlBody), 0.030), tailFade);
  dLPos[1] = 0; dFPos[1] = 0;

  const dLYaw = clamp(decaySpringScalar(seam.Lyaw.x0, seam.Lyaw.v0, dt, hlYaw), -0.18, 0.18) * tailFade;
  const dFYaw = clamp(decaySpringScalar(seam.Fyaw.x0, seam.Fyaw.v0, dt, hlYaw), -0.18, 0.18) * tailFade;

  const L = dancerBasis(V.add(sc.L.pos, dLPos), sc.L.yaw + dLYaw);
  const F = dancerBasis(V.add(sc.F.pos, dFPos), sc.F.yaw + dFYaw);

  // Hand momentum carryover (soft-capped <= 6.0cm)
  const hands = {};
  for (const k of ['L.L', 'L.R', 'F.L', 'F.R']) {
    const off = V.mul(softCapVec3(decaySpringVec3(seam.hands[k].x0, seam.hands[k].v0, dt, hlHand), 0.060), tailFade);
    hands[k] = V.add(sc.hands[k], off);
  }

  // Keep active hold pairs strictly locked together (< 0.5cm orb gap!) and update orb anchors to live hands
  const activeHolds = (sc.activeHolds || []).map(h => {
    const a = h.pair?.[0], b = h.pair?.[1];
    if (a && b && hands[a] && hands[b]) {
      const mid = V.lerp(hands[a], hands[b], 0.5);
      hands[a] = mid;
      hands[b] = mid;
      return { ...h, pos: mid };
    }
    return h;
  });

  // Update contact anchors if any
  const contacts = (sc.contacts || []).map(c => (
    c.hand && hands[c.hand] ? { ...c, pos: hands[c.hand] } : c
  ));

  return {
    ...sc,
    L,
    F,
    hands,
    activeHolds,
    contacts,
    lChestYawOff: (sc.lChestYawOff || 0) + clamp(decaySpringScalar(seam.lChestYaw.x0, seam.lChestYaw.v0, dt, hlYaw), -0.16, 0.16) * tailFade,
    fChestYawOff: (sc.fChestYawOff || 0) + clamp(decaySpringScalar(seam.fChestYaw.x0, seam.fChestYaw.v0, dt, hlYaw), -0.16, 0.16) * tailFade,
    lHeadYawOff:  (sc.lHeadYawOff || 0)  + clamp(decaySpringScalar(seam.lHeadYaw.x0,  seam.lHeadYaw.v0,  dt, hlYaw), -0.20, 0.20) * tailFade,
    fHeadYawOff:  (sc.fHeadYawOff || 0)  + clamp(decaySpringScalar(seam.fHeadYaw.x0,  seam.fHeadYaw.v0,  dt, hlYaw), -0.20, 0.20) * tailFade,
  };
}

// Helper for Combo mode (both browser renderer & Node QA): build an evaluator for combo step `idx`
function buildComboStepEvaluator(comboId, stepIdx) {
  const c = GRAPH_DATA.combos[comboId];
  if (!c || stepIdx < 0 || stepIdx >= c.steps.length) return null;
  const step = c.steps[stepIdx];
  const m = GRAPH_DATA.moves[step.move];
  if (!m) return null;
  const carry = stepIdx > 0 ? getComboStepCarry(comboId, stepIdx) : null;
  let flipped = false;
  for (let i = 0; i < stepIdx; i++) {
    const pm = GRAPH_DATA.moves[c.steps[i].move];
    if (pm?.motion?.travel === 'cbl_right' || pm?.motion?.travel === 'cbl_left_apache') flipped = !flipped;
  }
  const tr = {
    moveId: step.move,
    startSt: step.resolved_in,
    endSt: step.resolved_out,
    midSt: step.resolved_mid || m?.mid_state || null,
    leader567: step.leader_567 || (m?.mid_state ? (m.leader_567_default || 'basic') : null),
    isNodePreview: false,
  };
  const beats = m.motion?.full_bar ? 8 : 4;
  const evalFn = (u) => {
    const style = m.motion?.style || 'basic';
    if (style === 'open_slot_to_side_L_wrap_8beat') {
      return evaluateFullBarOpenSlotToSideLWrap(u, tr.startSt, tr.endSt, flipped, tr, carry);
    }
    if (style === 'outside_turn_side_L_LL') {
      return evaluateSideLOutsideTurnLL(u, tr.startSt, tr.endSt, flipped, tr, carry);
    }
    if (m.mid_state && m.motion?.full_bar) {
      return evaluateFullBarInsideTurn(u, m, tr.startSt, tr.endSt, flipped, tr, carry);
    }
    return evaluateStandardMove3D(m, tr.startSt, tr.endSt, flipped, u, carry, tr, null);
  };
  return { evalFn, beats, tr };
}
