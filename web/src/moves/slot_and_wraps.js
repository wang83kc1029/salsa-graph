// ============================================================
// MOVE FAMILIES: CBL, INSIDE/OUTSIDE TURNS, HAIR COMBS, WRAPS & BASIC
// ============================================================

function evaluateSlotAndWrapHands(ctx) {
  const { style, startSt, endSt, u, m, s, handBlend, dirSign, baseYawL, baseYawF, L, F, feetL, feetF, tStart, tEnd, fHead, hands } = ctx;
  let { activeHolds, contacts, armPoleOverrides } = ctx;
  const dipLNow = computeDancerDip(L, feetL);
  const dipFNow = computeDancerDip(F, feetF);
  const lHeadTopNow = 1.630 + dipLNow * 0.75 + 0.112;
  const fHeadTopNow = 1.598 + dipFNow * 0.75 + 0.108;

  // Shared biomechanically safe Hair Comb trajectory builder (clears skull >=16cm, respects clavicle reach <=0.96 -> 0.0cm orb!):
  // Returns { heldPt, combHand, partnerHand, isHeld } for a comb over `targetRole` ('F' or 'L') on `combSide` (-1 left / +1 right).
  const evalHairCombPair = (targetRole, combSide, lSide, fSide, startHeld, endComb, endPartner, relT = 0.44, prog = m) => {
    const B = targetRole === 'F' ? F : L;
    const headTop = targetRole === 'F' ? fHeadTopNow : lHeadTopNow;
    const liftEntry = clampHandPairClavicle(L, F, dipLNow, dipFNow, localToWorld(B, 0.24, headTop - 0.06, combSide * 0.22), lSide, fSide, 0.620);
    const crownPt   = clampHandPairClavicle(L, F, dipLNow, dipFNow, localToWorld(B, 0.08, headTop + 0.135, combSide * 0.175), lSide, fSide, 0.622, headTop + 0.115);
    const earSide   = localToWorld(B, -0.06, headTop + 0.04, combSide * 0.26);
    const napeSide  = localToWorld(B, -0.14, 1.44, combSide * 0.26);
    const sideDrop  = localToWorld(B,  0.04, 1.28, combSide * 0.27);
    const combPt = evalSplineKeys(prog, [
      [0.00, startHeld],
      [0.20, liftEntry],
      [relT, crownPt],
      [relT + 0.16, earSide],
      [relT + 0.32, napeSide],
      [relT + 0.44, sideDrop],
      [1.00, endComb],
    ], 0.42);
    if (prog < relT) {
      const held = clampHandPairClavicle(L, F, dipLNow, dipFNow, combPt, lSide, fSide, 0.622);
      return { combHand: held, partnerHand: held, isHeld: true, crownW: smoother(clamp((prog - 0.12) / 0.22, 0, 1)) };
    }
    const p = smoother(clamp((prog - relT) / (1 - relT), 0, 1));
    const rel0 = clampHandPairClavicle(L, F, dipLNow, dipFNow, crownPt, lSide, fSide, 0.622);
    const crossSide = V.dot(V.sub(endPartner, B.pos), B.right) * combSide < -0.02;
    const distLF = Math.hypot(L.pos[0] - F.pos[0], L.pos[2] - F.pos[2]);
    const fwdOut = targetRole === 'F' ? Math.min(0.28, Math.max(0.14, distLF * 0.42)) : 0.32;
    const tgtSign = Math.sign(V.dot(V.sub(endPartner, B.pos), B.right)) || combSide;
    const otherB = targetRole === 'F' ? L : F;
    const rawPOut = crossSide
      ? localToWorld(B, fwdOut, 1.44, tgtSign * 0.24)
      : [
          V.lerp(rel0, endPartner, 0.48)[0] + B.fwd[0] * 0.14 + B.right[0] * (combSide * 0.08),
          Math.max(V.lerp(rel0, endPartner, 0.48)[1], 1.40),
          V.lerp(rel0, endPartner, 0.48)[2] + B.fwd[2] * 0.14 + B.right[2] * (combSide * 0.08),
        ];
    const pOut = pushOutTorsoXZ(otherB, pushOutTorsoXZ(B, rawPOut, 0.26), 0.26);
    const partnerPt = evalSplineKeys(p, [[0, rel0], [0.46, pOut], [1, endPartner]], 0.42);
    return { combHand: combPt, partnerHand: partnerPt, isHeld: false, crownW: 1 - smoother(clamp((prog - relT) / 0.34, 0, 1)) };
  };

  // Shared C2 biomechanically safe traveling overhead halo (used by Outside Turn, Inside Turn, Apache):
  // Lifts smoothly from lateral ear-side up to crown (fHeadTopNow + 0.168m), tracks F's live forehead/temple,
  // peels off laterally away from both heads, and clamps via clavicle reach with continuous minY (ZERO jump cliff!).
  const guardBothHeads = (pt, minR = 0.210) => {
    let p = [pt[0], pt[1], pt[2]];
    const heads = [
      [F.pos[0], 1.598 + dipFNow * 0.75, F.pos[2]],
      [L.pos[0], 1.630 + dipLNow * 0.75, L.pos[2]],
    ];
    for (const h of heads) {
      const d = V.sub(p, h), len = V.len(d);
      if (len < minR && len > 1e-4) {
        const push = V.mul(d, minR / len);
        p = [h[0] + push[0], Math.max(p[1], h[1] + push[1]), h[2] + push[2]];
      }
    }
    return p;
  };
  const evalTravelingHalo = (lSide, fSide, startPt, endPt, prog, turnSign, opts = {}) => {
    const tRise = opts.tRise ?? 0.30;
    const tDrop = opts.tDrop ?? 0.72;
    const yTop  = Math.max(fHeadTopNow + (opts.headClear ?? 0.148), 1.852);
    const sideSign = opts.sideSign ?? (fSide >= 0 ? 1 : -1);
    const fCrownLive = () => {
      const fHalo = localToWorld(F, 0.145, yTop, sideSign * 0.115);
      const lBias = [L.pos[0], yTop + 0.02, L.pos[2]];
      return V.lerp(fHalo, lBias, 0.16);
    };
    const crownNow = fCrownLive();
    const earUp = localToWorld(F, 0.24, yTop - 0.20, sideSign * 0.18);
    const earDn = localToWorld(F, 0.25, yTop - 0.24, sideSign * 0.18);
    let rawPt;
    if (prog < tRise) {
      const p = smoother(clamp(prog / tRise, 0, 1));
      rawPt = evalSplineKeys(p, [[0, startPt], [0.50, earUp], [1, crownNow]], 0.42);
    } else if (prog < tDrop) {
      rawPt = crownNow;
    } else {
      const p = smoother(clamp((prog - tDrop) / (1 - tDrop), 0, 1));
      rawPt = evalSplineKeys(p, [[0, crownNow], [0.46, earDn], [1, endPt]], 0.42);
    }
    const haloW = smoothstep(clamp((prog - tRise * 0.35) / (tRise * 0.55), 0, 1)) * (1 - smoothstep(clamp((prog - tDrop) / ((1 - tDrop) * 0.80), 0, 1)));
    const safePt = guardBothHeads(rawPt, 0.215);
    const minY = Math.min(safePt[1], fHeadTopNow + 0.125) * haloW;
    const pos = clampHandPairClavicle(L, F, dipLNow, dipFNow, safePt, lSide, fSide, 0.628, minY);
    return { pos, haloW };
  };

  const applyFollowerBusStrap = (fSide, w) => {
    if (w <= 0.02) return;
    const key = fSide < 0 ? 'F.L' : 'F.R';
    armPoleOverrides = {
      ...(armPoleOverrides || {}),
      [key]: { dir: V.add(V.mul(F.fwd, 0.96), V.add([0, -0.34, 0], V.mul(F.right, fSide * 0.18))), weight: w * 0.82 },
    };
  };

  if (style === 'outside_turn_LR') {
    const h = evalTravelingHalo(-1, 1, tStart.hands['L.L'], tEnd.hands['L.L'], u, 1, { tRise: 0.30, tDrop: 0.72 });
    hands['L.L'] = h.pos; hands['F.R'] = h.pos;
    const cp = smoother(clamp((u - 0.58) / 0.40, 0, 1));
    hands['L.R'] = V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], cp);
    hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], cp);
    activeHolds = [{ pair: ['L.L', 'F.R'], pos: h.pos, place: h.haloW > 0.3 ? 'F.head_above' : 'between_mid', grip: 'L_under_F' }, ...(u > 0.80 ? tEnd.activeHolds : [])];
    contacts = [];
    applyFollowerBusStrap(1, h.haloW);
  } else if (style === 'outside_turn_high_RR') {
    const rrTarget = endSt.hands === 'RR' ? tEnd.hands['L.R'] : V.lerp(tEnd.hands['L.R'], tEnd.hands['F.R'], 0.5);
    const h = evalTravelingHalo(1, 1, tStart.hands['L.R'], rrTarget, u, 1, { tRise: 0.30, tDrop: 0.72 });
    if (endSt.hands === 'RR') {
      hands['L.R'] = h.pos; hands['F.R'] = h.pos;
    } else {
      const rp = smoother(clamp((u - 0.72) / 0.28, 0, 1));
      hands['L.R'] = V.lerp(h.pos, tEnd.hands['L.R'], rp);
      hands['F.R'] = V.lerp(h.pos, tEnd.hands['F.R'], rp);
    }
    const cp = smoother(clamp((u - 0.60) / 0.38, 0, 1));
    hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], cp);
    hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], cp);
    activeHolds = u > 0.78 ? tEnd.activeHolds : [{ pair: ['L.R', 'F.R'], pos: h.pos, place: h.haloW > 0.3 ? 'F.head_above' : 'between_mid', grip: 'handshake' }];
    contacts = [];
    applyFollowerBusStrap(1, h.haloW);
  } else if (style === 'outside_turn_high_RL' || style === 'apache_outside_turn_RL') {
    const h = evalTravelingHalo(1, -1, tStart.hands['L.R'], tEnd.hands['L.R'], u, 1, { tRise: 0.30, tDrop: 0.72 });
    hands['L.R'] = h.pos; hands['F.L'] = h.pos;
    const freeLL = anchorWorld('free_low', L, F, 'L', -1), freeFR = anchorWorld('free_low', L, F, 'F', 1);
    if (u < 0.26) {
      const lrPos = clampHandPairClavicle(L, F, dipLNow, dipFNow, tStart.hands['L.L'], -1, 1, 0.625);
      hands['L.L'] = lrPos; hands['F.R'] = lrPos;
      activeHolds = [{ pair: ['L.R', 'F.L'], pos: h.pos, place: 'F.head_above', grip: 'L_under_F' }, { pair: ['L.L', 'F.R'], pos: lrPos, place: 'between_mid', grip: 'L_under_F' }];
    } else if (u < 0.66) {
      const rp = smoother((u - 0.26) / 0.40);
      hands['L.L'] = V.lerp(tStart.hands['L.L'], freeLL, rp); hands['F.R'] = V.lerp(tStart.hands['F.R'], freeFR, rp);
      activeHolds = [{ pair: ['L.R', 'F.L'], pos: h.pos, place: 'F.head_above', grip: 'L_under_F' }];
    } else {
      const cp = smoother((u - 0.66) / 0.34);
      hands['L.L'] = V.lerp(freeLL, tEnd.hands['L.L'], cp); hands['F.R'] = V.lerp(freeFR, tEnd.hands['F.R'], cp);
      activeHolds = [{ pair: ['L.R', 'F.L'], pos: h.pos, place: 'between_mid', grip: 'L_under_F' }, ...(u > 0.80 ? tEnd.activeHolds : [])];
    }
    contacts = [];
    applyFollowerBusStrap(-1, h.haloW);
  } else if (style === 'f_hair_comb_closed') {
    const lrPos = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], s);
    hands['L.L'] = lrPos;
    hands['F.R'] = startSt.hands === 'RL' ? V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], s) : lrPos;
    const hc = evalHairCombPair('F', -1, 1, -1, tStart.hands['F.L'], tEnd.hands['F.L'], tEnd.hands['L.R'], 0.44, m);
    hands['F.L'] = hc.combHand;
    hands['L.R'] = hc.partnerHand;
    activeHolds = hc.isHeld
      ? [...(startSt.hands !== 'RL' ? [{ pair: ['L.L', 'F.R'], pos: lrPos, place: 'between_mid', grip: 'L_under_F' }] : []), { pair: ['L.R', 'F.L'], pos: hands['L.R'], place: 'F.head_above', grip: 'L_under_F' }]
      : [...(startSt.hands !== 'RL' ? [{ pair: ['L.L', 'F.R'], pos: lrPos, place: 'between_mid', grip: 'L_under_F' }] : []), ...tEnd.activeHolds];
    contacts = !hc.isHeld && m > 0.74 ? tEnd.contacts : [];
  } else if (style === 'f_hair_comb_RL_open') {
    const lrPos = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], s);
    hands['L.L'] = lrPos;
    hands['F.R'] = startSt.hands === 'RL' ? V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], s) : lrPos;
    const hc = evalHairCombPair('F', -1, 1, -1, tStart.hands['F.L'], tEnd.hands['F.L'], tEnd.hands['L.R'], 0.44, m);
    hands['F.L'] = hc.combHand;
    hands['L.R'] = hc.partnerHand;
    activeHolds = hc.isHeld
      ? [...(startSt.hands !== 'RL' ? [{ pair: ['L.L', 'F.R'], pos: lrPos, place: 'between_mid', grip: 'L_under_F' }] : []), { pair: ['L.R', 'F.L'], pos: hands['L.R'], place: 'F.head_above', grip: 'L_under_F' }]
      : [...(startSt.hands !== 'RL' ? [{ pair: ['L.L', 'F.R'], pos: lrPos, place: 'between_mid', grip: 'L_under_F' }] : []), ...tEnd.activeHolds];
    contacts = [];
  } else if (style === 'f_hair_comb_RR_open') {
    const hc = evalHairCombPair('F', 1, 1, 1, tStart.hands['F.R'], tEnd.hands['F.R'], tEnd.hands['L.R'], 0.44, m);
    hands['F.R'] = hc.combHand;
    hands['L.R'] = hc.partnerHand;
    const cp = smoother(clamp((m - 0.46) / 0.54, 0, 1));
    hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], cp);
    hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], cp);
    activeHolds = hc.isHeld
      ? [{ pair: ['L.R', 'F.R'], pos: hands['L.R'], place: 'F.head_above', grip: 'handshake' }]
      : tEnd.activeHolds;
    contacts = [];
  } else if (style === 'f_hair_comb_hammerlock') {
    const llPos = clampHandPairClavicle(L, F, dipLNow, dipFNow, localToWorld(F, -0.14, 1.04, 0.15), -1, -1, 0.625);
    hands['L.L'] = llPos; hands['F.L'] = llPos;
    const hc = evalHairCombPair('F', 1, 1, 1, tStart.hands['F.R'], tEnd.hands['F.R'], tEnd.hands['L.R'], 0.44, m);
    hands['F.R'] = hc.combHand;
    hands['L.R'] = hc.partnerHand;
    activeHolds = [{ pair: ['L.L', 'F.L'], pos: llPos, place: 'F.R_waist_back', grip: 'L_under_F' }];
    if (hc.isHeld) activeHolds.push({ pair: ['L.R', 'F.R'], pos: hands['L.R'], place: 'F.head_above', grip: 'handshake' });
    contacts = !hc.isHeld && m > 0.72 ? [{ hand: 'L.R', target: 'F.L_shoulder_front', pos: hands['L.R'] }] : [];
  } else if (style === 'inside_turn_closed') {
    const endTarget = endSt.hands === 'RL' ? V.lerp(tEnd.hands['L.L'], tEnd.hands['F.R'], 0.5) : tEnd.hands['L.L'];
    const h = evalTravelingHalo(-1, 1, tStart.hands['L.L'], endTarget, u, -1, { tRise: 0.34, tDrop: 0.76 });
    if (endSt.hands === 'RL') {
      const relP = smoother(clamp((u - 0.74) / 0.26, 0, 1));
      hands['L.L'] = V.lerp(h.pos, tEnd.hands['L.L'], relP);
      hands['F.R'] = V.lerp(h.pos, tEnd.hands['F.R'], relP);
    } else {
      hands['L.L'] = h.pos; hands['F.R'] = h.pos;
    }
    const fBack = localToWorld(F, -0.10, 1.30, -0.14);
    const lRSh  = localToWorld(L,  0.07, 1.35,  0.23);
    if (u < 0.22) {
      const p0 = smoother(clamp(u / 0.14, 0, 1));
      hands['L.R'] = V.lerp(tStart.hands['L.R'], fBack, p0);
      hands['F.L'] = V.lerp(tStart.hands['F.L'], lRSh, p0);
      contacts = [{ hand: 'L.R', target: 'F.L_upper_back', pos: hands['L.R'] }];
    } else {
      const rp = smoother(clamp((u - 0.22) / 0.48, 0, 1));
      hands['L.R'] = V.lerp(fBack, tEnd.hands['L.R'], rp);
      hands['F.L'] = V.lerp(lRSh, tEnd.hands['F.L'], rp);
      contacts = [];
    }
    activeHolds = [{ pair: ['L.L', 'F.R'], pos: h.pos, place: h.haloW > 0.3 ? 'F.head_above' : 'between_mid', grip: 'L_under_F' }, ...(u > 0.80 ? tEnd.activeHolds : [])];
    applyFollowerBusStrap(1, h.haloW);
  } else if (style === 'inside_turn_shoulder_lead') {
    const fRSh = localToWorld(F, 0.12, 1.36, 0.21), fBack = localToWorld(F, -0.10, 1.30, -0.14), lRSh = localToWorld(L, 0.08, 1.35, 0.24);
    const fLL = anchorWorld('free_mid', L, F, 'L', -1), fLR = anchorWorld('free_mid', L, F, 'L', 1), fFL = anchorWorld('free_mid', L, F, 'F', -1), fFR = anchorWorld('free_mid', L, F, 'F', 1);
    if (m < 0.24) {
      const tp = smoother(clamp(m / 0.18, 0, 1));
      hands['L.L'] = clampHandSingleClavicle(L, F, dipLNow, dipFNow, V.lerp(tStart.hands['L.L'], fRSh, tp), 'L', -1, 0.625);
      hands['L.R'] = clampHandSingleClavicle(L, F, dipLNow, dipFNow, V.lerp(tStart.hands['L.R'], fBack, tp), 'L', 1, 0.625);
      hands['F.L'] = clampHandSingleClavicle(L, F, dipLNow, dipFNow, V.lerp(tStart.hands['F.L'], lRSh, tp), 'F', -1, 0.625);
      hands['F.R'] = V.lerp(tStart.hands['F.R'], fFR, tp);
      activeHolds = []; contacts = [{ hand: 'L.R', target: 'F.L_upper_back', pos: hands['L.R'] }, ...(m > 0.10 ? [{ hand: 'L.L', target: 'F.R_shoulder_front', pos: hands['L.L'] }] : [])];
    } else if (m < 0.66) {
      const rp = smoother((m - 0.24) / 0.42);
      hands['L.L'] = V.lerp(clampHandSingleClavicle(L, F, dipLNow, dipFNow, fRSh, 'L', -1, 0.625), fLL, rp);
      hands['L.R'] = V.lerp(clampHandSingleClavicle(L, F, dipLNow, dipFNow, fBack, 'L', 1, 0.625), fLR, rp);
      hands['F.L'] = V.lerp(clampHandSingleClavicle(L, F, dipLNow, dipFNow, lRSh, 'F', -1, 0.625), fFL, rp);
      hands['F.R'] = fFR;
      activeHolds = []; contacts = [];
    } else {
      const cp = smoother((m - 0.66) / 0.34);
      hands['L.L'] = V.lerp(fLL, tEnd.hands['L.L'], cp); hands['L.R'] = V.lerp(fLR, tEnd.hands['L.R'], cp);
      hands['F.L'] = V.lerp(fFL, tEnd.hands['F.L'], cp); hands['F.R'] = V.lerp(fFR, tEnd.hands['F.R'], cp);
      activeHolds = cp > 0.65 ? tEnd.activeHolds : []; contacts = [];
    }
  } else if (style === 'inside_turn_hammerlock') {
    const up = smoother(clamp((m - 0.14) / 0.80, 0, 1));
    const midOut = pushOutTorsoXZ(F, V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], 0.50), 0.28);
    const llRaw = evalSplineKeys(up, [[0, tStart.hands['L.L']], [0.46, [midOut[0], 1.06, midOut[2]]], [1, tEnd.hands['L.L']]], 0.42);
    const llPos = clampHandPairClavicle(L, F, dipLNow, dipFNow, llRaw, -1, -1, 0.625);
    hands['L.L'] = llPos; hands['F.L'] = llPos;
    const shTouch = clampHandSingleClavicle(L, F, dipLNow, dipFNow, localToWorld(F, 0.14, 1.35, -0.20), 'L', 1, 0.620);
    if (m < 0.28) {
      hands['L.R'] = V.lerp(tStart.hands['L.R'], shTouch, smoother(clamp(m / 0.16, 0, 1)));
      contacts = [{ hand: 'L.R', target: 'F.L_shoulder_front', pos: hands['L.R'] }];
    } else {
      hands['L.R'] = V.lerp(shTouch, tEnd.hands['L.R'], smoother(clamp((m - 0.28) / 0.56, 0, 1)));
      contacts = [];
    }
    hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], s);
    activeHolds = [{ pair: ['L.L', 'F.L'], pos: llPos, place: up < 0.5 ? 'F.R_waist_back' : 'between_low', grip: 'L_under_F' }];
  } else if (style === 'inside_turn_waist_RR') {
    const waistMid = pushOutTorsoXZ(F, V.mul(V.add(localToWorld(L, 0.28, 0.98, 0.10), localToWorld(F, 0.28, 0.98, 0.10)), 0.5), 0.26);
    const rrRaw = V.lerp(V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], s), waistMid, Math.sin(Math.PI * smoother(clamp((m - 0.06) / 0.84, 0, 1))) * 0.72);
    const rrPos = clampHandPairClavicle(L, F, dipLNow, dipFNow, rrRaw, 1, 1, 0.625);
    if (endSt.hands === 'RR') { hands['L.R'] = rrPos; hands['F.R'] = rrPos; }
    else {
      const rp = smoother(clamp((m - 0.72) / 0.28, 0, 1));
      hands['L.R'] = V.lerp(rrPos, tEnd.hands['L.R'], rp);
      hands['F.R'] = V.lerp(rrPos, tEnd.hands['F.R'], rp);
    }
    const cp = smoother(clamp((m - 0.60) / 0.38, 0, 1));
    hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], cp); hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], cp);
    activeHolds = m > 0.80 ? tEnd.activeHolds : [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_low', grip: 'handshake' }];
    contacts = [];
  } else if (style === 'inside_turn_high_RR') {
    const endTarget = endSt.hands === 'RR' ? tEnd.hands['L.R'] : V.lerp(tEnd.hands['L.R'], tEnd.hands['F.R'], 0.5);
    const h = evalTravelingHalo(1, 1, tStart.hands['L.R'], endTarget, u, -1, { tRise: 0.34, tDrop: 0.76 });
    if (endSt.hands === 'RR') { hands['L.R'] = h.pos; hands['F.R'] = h.pos; }
    else {
      const relP = smoother(clamp((u - 0.74) / 0.26, 0, 1));
      hands['L.R'] = V.lerp(h.pos, tEnd.hands['L.R'], relP);
      hands['F.R'] = V.lerp(h.pos, tEnd.hands['F.R'], relP);
    }
    const cp = smoother(clamp((u - 0.62) / 0.34, 0, 1));
    hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], cp); hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], cp);
    activeHolds = [{ pair: ['L.R', 'F.R'], pos: h.pos, place: h.haloW > 0.3 ? 'F.head_above' : 'between_low', grip: 'handshake' }, ...(u > 0.80 ? tEnd.activeHolds : [])];
    contacts = [];
    applyFollowerBusStrap(1, h.haloW);
  } else if (style === 'l_hair_comb_closed') {
    const hc = evalHairCombPair('L', -1, -1, -1, tStart.hands['L.L'], tEnd.hands['L.L'], tEnd.hands['F.L'], 0.44, m);
    hands['L.L'] = hc.combHand; hands['F.L'] = hc.partnerHand;
    hands['L.R'] = V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], smoother(clamp((m - 0.22) / 0.50, 0, 1)));
    hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], smoother(clamp((m - 0.15) / 0.80, 0, 1)));
    activeHolds = hc.isHeld ? [{ pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'L.head_above', grip: 'L_under_F' }] : tEnd.activeHolds;
    contacts = m > 0.42 ? tEnd.contacts : [];
    const pLL = computeLeaderOverheadPizzaPole(L, F, dipLNow, -1, hands['L.L'], hc.crownW);
    if (pLL) armPoleOverrides = { ...(armPoleOverrides || {}), 'L.L': pLL };
  } else if (style === 'l_hair_comb_crossed_closed') {
    const hc = evalHairCombPair('L', -1, -1, -1, tStart.hands['L.L'], tEnd.hands['L.L'], tEnd.hands['F.L'], 0.44, m);
    hands['L.L'] = hc.combHand; hands['F.L'] = hc.partnerHand;
    if (m < 0.18) {
      hands['L.R'] = tStart.hands['L.R']; hands['F.R'] = tStart.hands['L.R'];
    } else {
      hands['L.R'] = V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], smoother(clamp((m - 0.18) / 0.44, 0, 1)));
      hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], smoother(clamp((m - 0.18) / 0.64, 0, 1)));
    }
    activeHolds = hc.isHeld
      ? [{ pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'L.head_above', grip: 'L_under_F' }, ...(m < 0.18 ? [{ pair: ['L.R', 'F.R'], pos: hands['L.R'], place: 'between_low', grip: 'handshake' }] : [])]
      : tEnd.activeHolds;
    contacts = m > 0.42 ? tEnd.contacts : [];
    const pLL = computeLeaderOverheadPizzaPole(L, F, dipLNow, -1, hands['L.L'], hc.crownW);
    if (pLL) armPoleOverrides = { ...(armPoleOverrides || {}), 'L.L': pLL };
  } else if (style === 'l_hair_comb_keep_RR') {
    const rrPos = clampHandPairClavicle(L, F, dipLNow, dipFNow, V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], s), 1, 1, 0.625);
    hands['L.R'] = rrPos; hands['F.R'] = rrPos;
    const hc = evalHairCombPair('L', -1, -1, -1, tStart.hands['L.L'], tEnd.hands['L.L'], tEnd.hands['F.L'], 0.44, m);
    hands['L.L'] = hc.combHand; hands['F.L'] = hc.partnerHand;
    activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_low', grip: 'handshake' }];
    if (hc.isHeld) activeHolds.push({ pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'L.head_above', grip: 'L_under_F' });
    contacts = [];
    const pLL = computeLeaderOverheadPizzaPole(L, F, dipLNow, -1, hands['L.L'], hc.crownW);
    if (pLL) armPoleOverrides = { ...(armPoleOverrides || {}), 'L.L': pLL };
  } else if (style === 'l_hair_comb_crossed_switch') {
    const rrPos = clampHandPairClavicle(L, F, dipLNow, dipFNow, V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], s), 1, 1, 0.625);
    hands['L.R'] = rrPos; hands['F.R'] = rrPos;
    const hc = evalHairCombPair('L', -1, -1, -1, tStart.hands['L.L'], tEnd.hands['L.L'], tEnd.hands['F.L'], 0.42, m);
    hands['L.L'] = hc.combHand;
    hands['F.L'] = hc.partnerHand;
    activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_mid', grip: 'handshake' }];
    if (hc.isHeld) activeHolds.push({ pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'L.head_above', grip: 'L_under_F' });
    else activeHolds.push({ pair: ['L.L', 'F.L'], pos: V.lerp(hands['L.L'], hands['F.L'], 0.5), place: 'between_low', grip: 'L_under_F' });
    contacts = [];
    const pLL = computeLeaderOverheadPizzaPole(L, F, dipLNow, -1, hands['L.L'], hc.crownW);
    if (pLL) armPoleOverrides = { ...(armPoleOverrides || {}), 'L.L': pLL };
  } else if (style === 'l_hair_comb_slide_to_RR') {
    const catchPt = clampHandPairClavicle(L, F, dipLNow, dipFNow, localToWorld(L, 0.24, 1.18, 0.18), 1, 1, 0.620);
    hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], s);
    const hc = evalHairCombPair('L', -1, -1, 1, tStart.hands['L.L'], tEnd.hands['L.L'], catchPt, 0.44, m);
    hands['L.L'] = hc.combHand;
    if (m < 0.44) {
      hands['F.R'] = hc.partnerHand;
      hands['L.R'] = V.lerp(tStart.hands['L.R'], catchPt, smoother(m / 0.44) * 0.55);
      activeHolds = [{ pair: ['L.L', 'F.R'], pos: hands['F.R'], place: 'L.head_above', grip: 'L_under_F' }];
      contacts = [];
    } else if (m < 0.80) {
      const sp = smoother((m - 0.44) / 0.36);
      const slideSh = localToWorld(L, 0.08, 1.42, 0.24);
      hands['F.R'] = evalSplineKeys(sp, [[0, hc.partnerHand], [0.48, slideSh], [1, catchPt]], 0.42);
      hands['L.R'] = V.lerp(V.lerp(tStart.hands['L.R'], catchPt, 0.55), catchPt, sp);
      activeHolds = [];
      contacts = (m > 0.54 && m < 0.74) ? [{ hand: 'F.R', target: 'L.R_shoulder_front', pos: hands['F.R'] }] : [];
    } else {
      const rrPos = clampHandPairClavicle(L, F, dipLNow, dipFNow, V.lerp(catchPt, tEnd.hands['L.R'], smoother((m - 0.80) / 0.20)), 1, 1, 0.625);
      hands['L.R'] = rrPos; hands['F.R'] = rrPos;
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_mid', grip: 'handshake' }];
      contacts = [];
    }
    const pLL = computeLeaderOverheadPizzaPole(L, F, dipLNow, -1, hands['L.L'], hc.crownW);
    if (pLL) armPoleOverrides = { ...(armPoleOverrides || {}), 'L.L': pLL };
  } else if (style === 'l_hair_comb_slide_to_LL') {
    const catchPt = clampHandPairClavicle(L, F, dipLNow, dipFNow, localToWorld(L, 0.24, 1.18, -0.18), -1, -1, 0.620);
    hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], s);
    const hc = evalHairCombPair('L', 1, 1, -1, tStart.hands['L.R'], tEnd.hands['L.R'], catchPt, 0.44, m);
    hands['L.R'] = hc.combHand;
    if (m < 0.44) {
      hands['F.L'] = hc.partnerHand;
      hands['L.L'] = V.lerp(tStart.hands['L.L'], catchPt, smoother(m / 0.44) * 0.55);
      activeHolds = [{ pair: ['L.R', 'F.L'], pos: hands['F.L'], place: 'L.head_above', grip: 'L_under_F' }];
      contacts = [];
    } else if (m < 0.80) {
      const sp = smoother((m - 0.44) / 0.36);
      const slideSh = localToWorld(L, 0.08, 1.42, -0.24);
      hands['F.L'] = evalSplineKeys(sp, [[0, hc.partnerHand], [0.48, slideSh], [1, catchPt]], 0.42);
      hands['L.L'] = V.lerp(V.lerp(tStart.hands['L.L'], catchPt, 0.55), catchPt, sp);
      activeHolds = [];
      contacts = (m > 0.54 && m < 0.74) ? [{ hand: 'F.L', target: 'L.L_shoulder_front', pos: hands['F.L'] }] : [];
    } else {
      const llPos = clampHandPairClavicle(L, F, dipLNow, dipFNow, V.lerp(catchPt, tEnd.hands['L.L'], smoother((m - 0.80) / 0.20)), -1, -1, 0.625);
      hands['L.L'] = llPos; hands['F.L'] = llPos;
      activeHolds = [{ pair: ['L.L', 'F.L'], pos: llPos, place: 'between_mid', grip: 'L_under_F' }];
      contacts = [];
    }
    const pLR = computeLeaderOverheadPizzaPole(L, F, dipLNow, 1, hands['L.R'], hc.crownW);
    if (pLR) armPoleOverrides = { ...(armPoleOverrides || {}), 'L.R': pLR };
  } else if (style === 'l_shoulder_slide_R_turn_back') {
    const shPt = localToWorld(L, -0.11, 1.37, 0.19);
    const backCatch = clampHandPairClavicle(L, F, dipLNow, dipFNow, V.mul(V.add(localToWorld(L, -0.22, 1.04, 0.22), localToWorld(F, 0.28, 1.04, 0.18)), 0.5), 1, 1, 0.625);
    if (m < 0.16) {
      const p = smoother(m / 0.16);
      hands['F.R'] = V.lerp(shPt, backCatch, p);
      hands['L.R'] = V.lerp(tStart.hands['L.R'], backCatch, p);
      hands['L.L'] = tStart.hands['L.L'];
      hands['F.L'] = tStart.hands['F.L'];
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: V.lerp(hands['L.R'], hands['F.R'], 0.5), place: 'between_mid', grip: 'handshake' }];
      contacts = p <= 0.75 ? [{ hand: 'F.R', target: 'L.R_shoulder_back', pos: hands['F.R'] }] : [];
    } else if (m < 0.56) {
      hands['L.R'] = backCatch; hands['F.R'] = backCatch;
      hands['L.L'] = tStart.hands['L.L']; hands['F.L'] = tStart.hands['F.L'];
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: backCatch, place: 'between_mid', grip: 'handshake' }];
      contacts = [];
    } else {
      const p = smoother((m - 0.56) / 0.44);
      const rrPos = clampHandPairClavicle(L, F, dipLNow, dipFNow, V.lerp(backCatch, tEnd.hands['L.R'], p), 1, 1, 0.625);
      hands['L.R'] = rrPos; hands['F.R'] = rrPos;
      const cp = smoother(clamp((m - 0.74) / 0.26, 0, 1));
      hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], cp);
      hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], cp);
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_mid', grip: 'handshake' }, ...tEnd.activeHolds];
      contacts = [];
    }
  } else if (style === 'sombrero') {
    // Dual Sombrero Hair Comb: R-R clears over F's right crown while L-L clears over L's left crown (clamped <=0.622 -> 0cm orb & >=16cm skull!)
    const hcF = evalHairCombPair('F',  1,  1,  1, tStart.hands['L.R'], tEnd.hands['F.R'], tEnd.hands['L.R'], 0.46, m);
    const hcL = evalHairCombPair('L', -1, -1, -1, tStart.hands['L.L'], tEnd.hands['L.L'], tEnd.hands['F.L'], 0.46, m);
    hands['F.R'] = hcF.combHand; hands['L.R'] = hcF.partnerHand;
    hands['L.L'] = hcL.combHand; hands['F.L'] = hcL.partnerHand;
    activeHolds = hcF.isHeld
      ? [{ pair: ['L.R', 'F.R'], pos: hands['L.R'], place: 'F.head_above', grip: 'handshake' }, { pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'L.head_above', grip: 'L_under_F' }]
      : tEnd.activeHolds;
    contacts = !hcF.isHeld && m > 0.72 ? tEnd.contacts : [];
    const pLL = computeLeaderOverheadPizzaPole(L, F, dipLNow, -1, hands['L.L'], hcL.crownW);
    if (pLL) armPoleOverrides = { ...(armPoleOverrides || {}), 'L.L': pLL };
  } else if (style === 'hand_switch') {
    if (endSt.hands === 'RR/LL') {
      const p1 = smoother(clamp(m / 0.45, 0, 1)), p2 = smoother(clamp((m - 0.35) / 0.50, 0, 1));
      hands['L.R'] = V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], p1); hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], p1);
      hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], p2); hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], p2);
      activeHolds = [];
      if (p1 > 0.75) activeHolds.push({ pair: ['L.R', 'F.R'], pos: hands['L.R'], place: 'between_mid', grip: 'handshake' });
      if (p2 > 0.75) activeHolds.push({ pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'between_low', grip: 'L_under_F' });
      contacts = [];
    }
  } else if (style === 'cbl_to_closed' || style === 'rev_cbl_to_closed') {
    const lrPt = clampHandPairClavicle(L, F, dipLNow, dipFNow, V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], s), -1, 1, 0.625);
    hands['L.L'] = lrPt; hands['F.R'] = lrPt;
    hands['L.R'] = clampHandSingleClavicle(L, F, dipLNow, dipFNow, localToWorld(F, -0.09, 1.30, -0.14), 'L', 1, 0.625);
    hands['F.L'] = clampHandSingleClavicle(L, F, dipLNow, dipFNow, localToWorld(L,  0.08, 1.35,  0.23), 'F', -1, 0.625);
    contacts = [{ hand: 'L.R', target: 'F.L_upper_back', pos: hands['L.R'] }];
    activeHolds = [{ pair: ['L.L', 'F.R'], pos: lrPt, place: 'between_mid', grip: 'L_under_F' }];
  } else if (style === 'cbl_to_open' || style === 'rev_cbl_to_open') {
    if (startSt.position === 'closed') {
      const hadLR = startSt.hands === 'LR+L.R@F.back+F.L@L.Rsh';
      if (!hadLR || endSt.hands === 'RL') {
        const dp = smoother(clamp((m - 0.55) / 0.40, 0, 1));
        hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], dp);
        hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], dp);
      } else {
        const lrPt = clampHandPairClavicle(L, F, dipLNow, dipFNow, V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], s), -1, 1, 0.625);
        hands['L.L'] = lrPt; hands['F.R'] = lrPt;
      }
      const fBack = clampHandSingleClavicle(L, F, dipLNow, dipFNow, localToWorld(F, -0.09, 1.30, -0.14), 'L', 1, 0.625);
      const lRSh  = clampHandSingleClavicle(L, F, dipLNow, dipFNow, localToWorld(L,  0.08, 1.35,  0.23), 'F', -1, 0.625);
      if (m < 0.44) {
        hands['L.R'] = fBack; hands['F.L'] = lRSh;
        contacts = [{ hand: 'L.R', target: 'F.L_upper_back', pos: hands['L.R'] }];
        activeHolds = hadLR ? [{ pair: ['L.L', 'F.R'], pos: hands['L.L'], place: 'between_mid', grip: 'L_under_F' }] : [];
      } else {
        const rp = smoother(clamp((m - 0.44) / 0.50, 0, 1));
        hands['L.R'] = V.lerp(fBack, tEnd.hands['L.R'], rp);
        hands['F.L'] = V.lerp(lRSh, tEnd.hands['F.L'], rp);
        contacts = [];
        activeHolds = m > 0.80 ? tEnd.activeHolds : (hadLR ? [{ pair: ['L.L', 'F.R'], pos: hands['L.L'], place: 'between_mid', grip: 'L_under_F' }] : []);
      }
    } else {
      const switchBlend = smoother(clamp((m - 0.45) / 0.52, 0, 1));
      for (const k of ['L.L', 'L.R', 'F.L', 'F.R']) {
        hands[k] = V.lerp(tStart.hands[k], tEnd.hands[k], startSt.hands === endSt.hands ? s : switchBlend);
      }
      activeHolds = (startSt.hands === endSt.hands || switchBlend < 0.55) ? tStart.activeHolds : tEnd.activeHolds;
      contacts = [];
    }
  } else if (style === 'inside_turn_crossed_LL_RR_to_RR_LL') {
    const hLL = evalTravelingHalo(-1, -1, tStart.hands['L.L'], tEnd.hands['L.L'], m, -1, { tRise: 0.22, tDrop: 0.58 });
    const hRR = evalTravelingHalo( 1,  1, tStart.hands['L.R'], tEnd.hands['L.R'], m, -1, { tRise: 0.50, tDrop: 0.86, headClear: 0.165 });
    hands['L.L'] = hLL.pos; hands['F.L'] = hLL.pos;
    hands['L.R'] = hRR.pos; hands['F.R'] = hRR.pos;
    activeHolds = [
      { pair: ['L.L', 'F.L'], pos: hLL.pos, place: hLL.haloW > 0.3 ? 'F.head_above' : 'between_low', grip: 'L_under_F' },
      { pair: ['L.R', 'F.R'], pos: hRR.pos, place: hRR.haloW > 0.3 ? 'F.head_above' : 'between_mid', grip: 'handshake' },
    ];
    contacts = [];
    applyFollowerBusStrap(-1, hLL.haloW);
    applyFollowerBusStrap( 1, hRR.haloW);
  } else if (style === 'cbl_side_R_to_open') {
    const fBack = clampHandSingleClavicle(L, F, dipLNow, dipFNow, localToWorld(F, -0.09, 1.30, -0.14), 'L', 1, 0.625);
    const lRSh  = clampHandSingleClavicle(L, F, dipLNow, dipFNow, localToWorld(L,  0.08, 1.35,  0.23), 'F', -1, 0.625);
    if (m < 0.44) {
      hands['L.R'] = fBack;
      hands['F.L'] = lRSh;
      const pPrep = smoother(m / 0.44) * 0.45;
      hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], pPrep);
      hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], pPrep);
      contacts = [{ hand: 'L.R', target: 'F.L_upper_back', pos: hands['L.R'] }];
      activeHolds = [];
    } else {
      const p = smoother((m - 0.44) / 0.56);
      hands['L.R'] = V.lerp(fBack, tEnd.hands['L.R'], p);
      hands['F.L'] = V.lerp(lRSh, tEnd.hands['F.L'], p);
      const lrPos = V.lerp(V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], 0.45), tEnd.hands['L.L'], p);
      hands['L.L'] = lrPos;
      hands['F.R'] = V.lerp(V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], 0.45), tEnd.hands['F.R'], p);
      contacts = [];
      activeHolds = p > 0.60 ? tEnd.activeHolds : [];
    }
  } else if (style === 'hc_f_double_to_closed') {
    const hcL = evalHairCombPair('F', -1, -1, -1, tStart.hands['F.L'], tEnd.hands['F.L'], tEnd.hands['L.L'], 0.44, u);
    const hcR = evalHairCombPair('F',  1,  1,  1, tStart.hands['F.R'], tEnd.hands['F.R'], tEnd.hands['L.R'], 0.44, u);
    hands['F.L'] = hcL.combHand; hands['L.L'] = hcL.partnerHand;
    hands['F.R'] = hcR.combHand; hands['L.R'] = hcR.partnerHand;
    activeHolds = hcL.isHeld
      ? [{ pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'F.head_above', grip: 'L_under_F' }, { pair: ['L.R', 'F.R'], pos: hands['L.R'], place: 'F.head_above', grip: 'handshake' }]
      : tEnd.activeHolds;
    contacts = !hcL.isHeld && u > 0.72 ? tEnd.contacts : [];
  } else if (style === 'outside_turn_RR_catch_LL_touch_go') {
    const yRR = Math.max(fHeadTopNow + 0.145, 1.85);
    const yLL = yRR + 0.035;
    const crownRR = V.lerp(localToWorld(F, 0.145, yRR,  0.115), [L.pos[0], yRR + 0.02, L.pos[2]], 0.16);
    const crownLL = V.lerp(localToWorld(F, 0.145, yLL, -0.115), [L.pos[0], yLL + 0.02, L.pos[2]], 0.16);
    const clampOT = (rawPt, lSide, fSide) => {
      const safe = guardBothHeads(rawPt, 0.215);
      return clampHandPairClavicle(L, F, dipLNow, dipFNow, safe, lSide, fSide, 0.628, Math.min(safe[1], fHeadTopNow + 0.125));
    };

    const earUpR = localToWorld(F, 0.24, yRR - 0.18, 0.18);
    const earDnR = localToWorld(F, 0.25, yRR - 0.22, 0.18);
    let rrRaw;
    if (u < 0.28) {
      rrRaw = evalSplineKeys(smoother(u / 0.28), [[0, tStart.hands['L.R']], [0.50, earUpR], [1, crownRR]], 0.42);
    } else if (u < 0.72) {
      rrRaw = crownRR;
    } else {
      rrRaw = evalSplineKeys(smoother((u - 0.72) / 0.28), [[0, crownRR], [0.46, earDnR], [1, tEnd.hands['L.R']]], 0.42);
    }
    const rrPos = clampOT(rrRaw, 1, 1);
    hands['L.R'] = rrPos; hands['F.R'] = rrPos;

    const llCrown = clampOT(crownLL, -1, -1);
    const earDnL = localToWorld(F, 0.25, yLL - 0.24, -0.18);
    if (u < 0.30) {
      const p = smoother(u / 0.30);
      hands['L.L'] = guardBothHeads(V.lerp(tStart.hands['L.L'], llCrown, p), 0.205);
      hands['F.L'] = guardBothHeads(V.lerp(tStart.hands['F.L'], llCrown, p), 0.205);
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: u > 0.14 ? 'F.head_above' : 'between_high', grip: 'handshake' }];
      if (u > 0.26) activeHolds.push({ pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'F.head_above', grip: 'L_under_F' });
    } else if (u < 0.44) {
      hands['L.L'] = llCrown; hands['F.L'] = llCrown;
      activeHolds = [
        { pair: ['L.R', 'F.R'], pos: rrPos, place: 'F.head_above', grip: 'handshake' },
        { pair: ['L.L', 'F.L'], pos: llCrown, place: 'F.head_above', grip: 'L_under_F' },
      ];
    } else if (u < 0.60) {
      const tp = (u - 0.44) / 0.16;
      const sep = Math.sin(Math.PI * tp);
      hands['L.L'] = clampOT([llCrown[0] - L.right[0] * 0.14 * sep, llCrown[1] - 0.03 * sep, llCrown[2] - L.right[2] * 0.14 * sep], -1, -1);
      hands['F.L'] = clampOT([llCrown[0] + F.fwd[0] * 0.12 * sep, llCrown[1] - 0.02 * sep, llCrown[2] + F.fwd[2] * 0.12 * sep], -1, -1);
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'F.head_above', grip: 'handshake' }];
    } else if (u < 0.74) {
      hands['L.L'] = llCrown; hands['F.L'] = llCrown;
      activeHolds = [
        { pair: ['L.R', 'F.R'], pos: rrPos, place: 'F.head_above', grip: 'handshake' },
        { pair: ['L.L', 'F.L'], pos: llCrown, place: 'F.head_above', grip: 'L_under_F' },
      ];
    } else {
      const p = smoother((u - 0.74) / 0.26);
      const llPos = clampOT(evalSplineKeys(p, [[0, crownLL], [0.46, earDnL], [1, tEnd.hands['L.L']]], 0.42), -1, -1);
      hands['L.L'] = llPos; hands['F.L'] = llPos;
      activeHolds = p > 0.60 ? tEnd.activeHolds : [
        { pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_low', grip: 'handshake' },
        { pair: ['L.L', 'F.L'], pos: llPos, place: 'between_mid', grip: 'L_under_F' },
      ];
    }
    contacts = [];
    const wOT = smoothstep(clamp((u - 0.14) / 0.12, 0, 1)) * (1 - smoothstep(clamp((u - 0.72) / 0.18, 0, 1)));
    applyFollowerBusStrap( 1, wOT);
    applyFollowerBusStrap(-1, wOT * 0.85);
  } else if (style === 'basic_crossed_hand_flick_567') {
    // Bar 2 (567) Stylized LL/RR Basic:
    // Beat 5 (u=0.04..0.56): L.R flicks F.R down toward L's lower-left -> F.R sweeps graceful vertical semicircle out right -> over F's head -> forward down to reconnect!
    // Beat 6 (u=0.28..0.84): Mirror 1 beat later! L.L flicks F.L down toward L's lower-right -> F.L sweeps out left -> over F's head -> forward down to reconnect!
    // Beat 7 (u=0.84..1.00): Both hands cleanly back in LL/RR while L settles into cbl_prep!
    const dipLNow = computeDancerDip(L, feetL), dipFNow = computeDancerDip(F, feetF);
    const clampFL = (rawPt, lSide, fSide, maxR = 0.615) => {
      const shL = localToWorld(L, 0, 1.37 + dipLNow * 0.85, lSide * 0.19);
      const shF = localToWorld(F, 0, 1.37 + dipFNow * 0.85, fSide * 0.19);
      let p = [rawPt[0], rawPt[1], rawPt[2]];
      for (let it = 0; it < 4; it++) {
        const dL = V.sub(p, shL), lenL = V.len(dL);
        if (lenL > maxR) p = V.add(shL, V.mul(dL, maxR / lenL));
        const dF = V.sub(p, shF), lenF = V.len(dF);
        if (lenF > maxR) p = V.add(shF, V.mul(dF, maxR / lenF));
      }
      return p;
    };
    const flickR_toss = clampFL(localToWorld(L, 0.32, 0.90, -0.18), 1, 1); // L's lower-left = F's right side!
    const fR_outSide  = localToWorld(F, 0.12, 1.28,  0.38);
    const fR_overHead = localToWorld(F, 0.10, 1.84,  0.16);
    const fR_frontDn  = localToWorld(F, 0.32, 1.40,  0.08);
    const lR_wait     = localToWorld(L, 0.32, 0.98,  0.16);

    const flickL_toss = clampFL(localToWorld(L, 0.32, 0.98,  0.18), -1, -1); // L's lower-right = F's left side!
    const fL_outSide  = localToWorld(F, 0.12, 1.28, -0.38);
    const fL_overHead = localToWorld(F, 0.10, 1.84, -0.16);
    const fL_frontDn  = localToWorld(F, 0.32, 1.44, -0.08);
    const lL_wait     = localToWorld(L, 0.32, 1.18, -0.16);

    let rrHeld = true, llHeld = true;
    // --- Right Hand (Beat 5 flick + vertical overhead semicircle) ---
    if (u < 0.04) {
      hands['L.R'] = tStart.hands['L.R']; hands['F.R'] = tStart.hands['F.R'];
    } else if (u < 0.18) {
      const p = smoothstep((u - 0.04) / 0.14);
      const pt = clampFL(V.lerp(tStart.hands['L.R'], flickR_toss, p), 1, 1);
      hands['L.R'] = pt; hands['F.R'] = pt;
    } else if (u < 0.56) {
      rrHeld = false;
      const lrP = smoothstep(clamp((u - 0.18) / 0.24, 0, 1));
      hands['L.R'] = u < 0.42 ? V.lerp(flickR_toss, lR_wait, lrP) : V.lerp(lR_wait, tEnd.hands['L.R'], smoothstep((u - 0.42) / 0.14));
      hands['F.R'] = evalArc([[0.18, flickR_toss], [0.29, fR_outSide], [0.40, fR_overHead], [0.49, fR_frontDn], [0.56, tEnd.hands['F.R']]], u);
    } else {
      hands['L.R'] = tEnd.hands['L.R']; hands['F.R'] = tEnd.hands['F.R'];
    }

    // --- Left Hand (Beat 6 mirrored flick + vertical overhead semicircle, 1 beat later!) ---
    if (u < 0.28) {
      hands['L.L'] = tStart.hands['L.L']; hands['F.L'] = tStart.hands['F.L'];
    } else if (u < 0.42) {
      const p = smoothstep((u - 0.28) / 0.14);
      const pt = clampFL(V.lerp(tStart.hands['L.L'], flickL_toss, p), -1, -1);
      hands['L.L'] = pt; hands['F.L'] = pt;
    } else if (u < 0.84) {
      llHeld = false;
      const llP = smoothstep(clamp((u - 0.42) / 0.24, 0, 1));
      hands['L.L'] = u < 0.68 ? V.lerp(flickL_toss, lL_wait, llP) : V.lerp(lL_wait, tEnd.hands['L.L'], smoothstep((u - 0.68) / 0.16));
      hands['F.L'] = evalArc([[0.42, flickL_toss], [0.54, fL_outSide], [0.66, fL_overHead], [0.76, fL_frontDn], [0.84, tEnd.hands['F.L']]], u);
    } else {
      hands['L.L'] = tEnd.hands['L.L']; hands['F.L'] = tEnd.hands['F.L'];
    }

    activeHolds = [];
    if (llHeld) activeHolds.push({ pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'between_mid', grip: 'L_under_F' });
    if (rrHeld) activeHolds.push({ pair: ['L.R', 'F.R'], pos: hands['L.R'], place: 'between_low', grip: 'handshake' });
    contacts = [];
  } else if (style === 'basic_R_ccw_circle_free_to_both') {
    // Bar 2 (123) Stylized Basic from Free -> Both Hands (LR+RL, R high):
    // L.R enters OUTSIDE F.L (3 o'clock) -> rises straight to 12 o'clock pointing skyward on Beat 1 (u≈0.14)
    // -> circles CCW INSIDE F.L (9 o'clock, u≈0.26) -> drops to 6 o'clock directly underneath to catch F.L on Beat 2 (u≈0.38)
    // -> sweeps F.L OUTWARD (3 o'clock, u≈0.50) and lifts HIGH overhead on Beat 3 (u≈0.65) while L.L catches F.R low -> LR+RL (R high)!
    const dipLNow = computeDancerDip(L, feetL), dipFNow = computeDancerDip(F, feetF);
    const shLR = localToWorld(L, 0, 1.37 + dipLNow * 0.85,  0.19);
    const shFL = localToWorld(F, 0, 1.37 + dipFNow * 0.85, -0.19);
    const clampRL = (rawPt, maxR = 0.625) => clampHandPairSimple(shLR, shFL, rawPt, maxR, 0);
    const pOut3    = localToWorld(L, 0.28, 1.32, 0.34); // Outside F.L (3 o'clock)
    const pTop12   = localToWorld(L, 0.20, 1.82, 0.22); // Beat 1: 12 o'clock pointing straight up to the sky!
    const pIn9     = localToWorld(L, 0.30, 1.24, 0.04); // CCW inside F.L (9 o'clock)
    const catch6   = clampRL(V.lerp(localToWorld(L, 0.30, 1.02, 0.18), localToWorld(F, 0.28, 1.02, -0.18), 0.5)); // Beat 2: 6 o'clock bottom catch!
    const fLWait   = localToWorld(F, 0.28, 1.18, -0.18); // F.L poised forward at chest height before Beat 2 scoop
    const pSweep3  = clampRL(localToWorld(L, 0.32, 1.26, 0.34)); // Outward sweep carrying F.L out to 3 o'clock
    const pLiftTop = clampRL(V.lerp(localToWorld(L, 0.26, 1.58, 0.20), localToWorld(F, 0.24, 1.58, -0.20), 0.5)); // Beat 3: lifted high!

    // --- Right-to-Left (L.R & F.L): CCW circle -> Beat 2 bottom catch -> outward lift high ---
    let rlHeld = false;
    if (u < 0.38) {
      hands['L.R'] = evalSplineKeys(u, [
        [0.00, tStart.hands['L.R']],
        [0.06, pOut3],
        [0.14, pTop12],
        [0.26, pIn9],
        [0.38, catch6],
      ], 0.42);
      hands['F.L'] = evalSplineKeys(u, [
        [0.00, tStart.hands['F.L']],
        [0.14, fLWait],
        [0.26, fLWait],
        [0.38, catch6],
      ], 0.40);
    } else {
      rlHeld = true;
      const rlPos = clampRL(evalSplineKeys(u, [
        [0.38, catch6],
        [0.50, pSweep3],
        [0.65, pLiftTop],
        [0.86, tEnd.hands['L.R']],
        [1.00, tEnd.hands['L.R']],
      ], 0.42));
      hands['L.R'] = rlPos;
      hands['F.L'] = rlPos;
    }

    // --- Left-to-Right (L.L & F.R): catches cleanly at waist height on Beat 3 -> Beat 4 ---
    const llP = smoother(clamp((u - 0.50) / 0.36, 0, 1));
    hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], llP);
    hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], llP);
    const lrHeld = llP > 0.94;

    // Soft downward-forward elbow on Beat 1 12-o'clock peak so L's right forearm points straight up to the sky!
    const wSky = smoothstep(clamp((u - 0.04) / 0.08, 0, 1)) * (1 - smoothstep(clamp((u - 0.16) / 0.10, 0, 1)));
    if (wSky > 0.02) {
      armPoleOverrides = { ...(armPoleOverrides || {}), 'L.R': { dir: V.add(V.mul(L.fwd, 0.72), V.add([0, -0.65, 0], V.mul(L.right, 0.32))), weight: wSky } };
    }

    activeHolds = [];
    if (lrHeld) activeHolds.push({ pair: ['L.L', 'F.R'], pos: V.lerp(hands['L.L'], hands['F.R'], 0.5), place: 'between_mid', grip: 'L_under_F' });
    if (rlHeld) activeHolds.push({ pair: ['L.R', 'F.L'], pos: hands['L.R'], place: u > 0.54 ? 'between_high' : 'between_low', grip: 'L_under_F' });
    contacts = [];
  } else if (style === 'basic' && startSt.position === 'open_slot') {
    const rrBase = V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], handBlend);
    const llBase = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], handBlend);
    const flBase = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], handBlend);
    if (startSt.beat === 1) {
      // Open Slot Basic 123: from L's relaxed forearm-forward RR hold, Beat 1-2 sweeps a circular arc
      // up in front of F's face onto F's crown while F steps forward (CBL intent) and L.L checks F.L at waist height;
      // Beat 3 L.L naturally releases and R-R lowers smoothly back down!
      const arcFrontUp   = localToWorld(F, 0.34, 1.50, 0.08);
      const arcUpperArc  = localToWorld(F, 0.24, Math.max(fHeadTopNow + 0.13, 1.83), 0.08);
      const fArchPeak    = localToWorld(F, 0.12, Math.max(fHeadTopNow + 0.17, 1.875), 0.08);
      const arcFrontDown = localToWorld(F, 0.28, 1.48, 0.08);
      const rrRaw = evalSplineKeys(u, [
        [0.000, rrBase],
        [0.140, arcFrontUp],
        [0.280, arcUpperArc],
        [0.410, fArchPeak],
        [0.620, arcFrontDown],
        [0.860, rrBase],
        [1.000, rrBase],
      ], 0.42);
      const rrPos = clampHandPairClavicle(L, F, dipLNow, dipFNow, guardBothHeads(rrRaw, 0.215), 1, 1, 0.628);
      hands['L.R'] = rrPos;
      hands['F.R'] = rrPos;

      const checkPt = V.lerp(localToWorld(F, 0.22, 1.04, -0.18), localToWorld(L, 0.22, 1.04, -0.02), 0.38);
      const checkW = clamp(evalSplineKeys(u, [
        [0.000, 0.00],
        [0.160, 0.08],
        [0.320, 0.92],
        [0.400, 1.00],
        [0.480, 0.94],
        [0.640, 0.22],
        [0.800, 0.00],
        [1.000, 0.00],
      ], 0.42), 0, 1);
      hands['L.L'] = V.lerp(llBase, checkPt, checkW);
      hands['F.L'] = V.lerp(flBase, checkPt, checkW);
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: rrPos[1] > 1.55 ? 'F.head_above' : 'between_mid', grip: 'handshake' }];
      if (checkW > 0.72) activeHolds.push({ pair: ['L.L', 'F.L'], pos: checkPt, place: 'between_low', grip: 'L_under_F' });
      contacts = [];
    } else {
      // Open Slot Basic 567: L side-steps left while F breaks back; R-R stays connected and stretches taut
      // like a gently dipping suspension-bridge cable on Beat 6, then relaxes cleanly on Beat 7!
      const shLR = localToWorld(L, 0.02, 1.37, 0.19);
      const shFR = localToWorld(F, 0.02, 1.35, 0.18);
      const midSh = V.lerp(shLR, shFR, 0.50);
      const cableSagPt = [midSh[0], 1.02, midSh[2] + 0.03 * dirSign];
      const stretchW = clamp(evalSplineKeys(u, [
        [0.000, 0.00],
        [0.160, 0.14],
        [0.375, 1.00],
        [0.460, 0.94],
        [0.640, 0.26],
        [0.840, 0.00],
        [1.000, 0.00],
      ], 0.42), 0, 1);
      const rrPos = V.lerp(rrBase, cableSagPt, stretchW * 0.95);
      hands['L.R'] = rrPos;
      hands['F.R'] = rrPos;
      hands['L.L'] = V.lerp(llBase, localToWorld(L, 0.10, 0.94, -0.28), stretchW * 0.65);
      hands['F.L'] = V.lerp(flBase, localToWorld(F, 0.14, 0.96, -0.28), stretchW * 0.65);
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: stretchW > 0.45 ? 'between_low' : 'between_mid', grip: 'handshake' }];
      contacts = [];
    }
  }

  ctx.activeHolds = activeHolds;
  ctx.contacts = contacts;
  ctx.armPoleOverrides = armPoleOverrides;
  return true;
}
