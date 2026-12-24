// ============================================================
// MOVE FAMILY: FOLLOWER RIGHT & LEFT TURNS (HALO, HAMMERLOCK, TURN-AWAY)
// ============================================================

function evaluateFollowerTurnHands(ctx) {
  const { style, startSt, endSt, u, baseYawF, L, F, feetL, feetF, tStart, tEnd, hands } = ctx;
  let { activeHolds, contacts, armPoleOverrides } = ctx;

  if (style.startsWith('f_right_turn') || style.startsWith('f_left_turn')) {
    const dipLNow = computeDancerDip(L, feetL), dipFNow = computeDancerDip(F, feetF);
    const wsLNow = feetL.weightSide || 0, wsFNow = feetF.weightSide || 0;
    const fHeadCenter = localToWorld(F, 0, 1.62 + dipFNow * 0.75, wsFNow * 0.25);
    const fHeadTop = fHeadCenter[1] + 0.115;
    const softLimit = softLimitScalar;
    const clampHandReach = (pt, lSide, fSide, maxR = 0.630, minY = -99) => {
      const shL = localToWorld(L, 0, 1.37 + dipLNow * 0.85, lSide * 0.19 + wsLNow * 0.45);
      const shF = localToWorld(F, 0, 1.37 + dipFNow * 0.85, fSide * 0.19 + wsFNow * 0.45);
      let p = [pt[0], Math.max(pt[1], minY), pt[2]];
      const rSoft = maxR - 0.032;
      for (let it = 0; it < 4; it++) {
        if (p[1] < minY) p[1] = minY;
        const dL = V.sub(p, shL), lenL = V.len(dL);
        if (lenL > rSoft) {
          const effL = softLimit(lenL, maxR, 0.032);
          if (minY > 0 && p[1] >= minY) {
            const dy = p[1] - shL[1];
            const maxH = Math.sqrt(Math.max(0.01, effL * effL - dy * dy));
            const curH = Math.hypot(dL[0], dL[2]);
            if (curH > maxH) {
              const scH = maxH / curH;
              p = [shL[0] + dL[0] * scH, p[1], shL[2] + dL[2] * scH];
            }
          } else {
            p = V.add(shL, V.mul(dL, effL / lenL));
          }
        }
        const dF = V.sub(p, shF), lenF = V.len(dF);
        if (lenF > rSoft) p = V.add(shF, V.mul(dF, softLimit(lenF, maxR, 0.032) / lenF));
      }
      return p;
    };
    const bF0 = dancerBasis(F.pos, baseYawF);
    const isFLTStyle = style.startsWith('f_left_turn');
    const turnSign = isFLTStyle ? -1 : 1;
    // Smooth C2 soft-asymptote cap so halo naturally peels off at F's exit ear (~272 deg: F's stationary left ear = L's right
    // on CW Right Turns, or -272 deg: F's stationary right ear = L's left on CCW Left Turns) instead of circling back across F's forehead!
    const softCapAngle = (ang, cap = 272 * DEG, knee = 228 * DEG) => {
      const s = Math.sign(ang), a = Math.abs(ang);
      if (a <= knee) return ang;
      const span = cap - knee;
      return s * (knee + span * Math.tanh((a - knee) / span));
    };
    // Hand leads ahead of F's nose tracing a compact crown halo directly over F's spin axis:
    // For Right Turn: compact dinner-plate halo centered slightly forward over forehead/crown (+4cm fwd, +13cm above skull)
    // so Leader's forearm NEVER clips F's head and both elbows stay softly bent!
    const leadEnv = isFLTStyle
      ? Math.sin(Math.PI * smoother(clamp((u - 0.50) / 0.38, 0, 1)))
      : (Math.sin(Math.PI * smoother(clamp((u - 0.42) / 0.48, 0, 1))) ** 1.2);
    const fYawRel = F.yaw - baseYawF;
    const haloTheta = fYawRel + turnSign * (isFLTStyle ? 72 : 42) * DEG * leadEnv;
    const evalHaloPoint = (fSide, capEarExit = true) => {
      const rawTh = isFLTStyle ? haloTheta : (fYawRel + (fSide > 0 ? 42 : 12) * DEG * leadEnv);
      const th = capEarExit ? softCapAngle(rawTh, 272 * DEG, 228 * DEG) : rawTh;
      const c = Math.cos(th), sT = Math.sin(th);
      if (isFLTStyle) {
        const rFwd = c >= 0 ? 0.148 : 0.100;
        const rSide = 0.168;
        const y = fHeadTop + 0.058 + 0.052 * Math.max(0, -c) + 0.018 * Math.max(0, 1 - Math.abs(c));
        return {
          pt: localToWorld(bF0, 0.012 + rFwd * c, y, rSide * sT),
          minY: fHeadTop + 0.052 + 0.040 * Math.max(0, -c),
        };
      }
      // Authentic compact bus-strap halo right over F's forehead/crown perimeter
      const rFwd = c >= 0 ? 0.145 : 0.095;
      const rSide = 0.165;
      // Front half (c>0): compact bus-strap height (+5.5cm above skull -> ~1.78m) so upper arm stays horizontal & forearm vertical;
      // Back half (c<0): rises smoothly over crown (+10cm -> ~1.83m) so bus-strap forearm clears brow/skull 360° without clamping L!
      const y = fHeadTop + 0.055 + 0.048 * Math.max(0, -c) + 0.018 * Math.max(0, 1 - Math.abs(c));
      return {
        pt: localToWorld(bF0, 0.015 + rFwd * c, y, rSide * sT),
        minY: fHeadTop + 0.050 + 0.038 * Math.max(0, -c),
      };
    };
    const evalFRTLeadArc = (startPt, endPt, lSide, fSide, uOverride = u, earExit = true) => {
      const halo = evalHaloPoint(fSide, earExit);
      const startedHigh = hasHighSide(startSt.hand_high || 'none', lSide < 0 ? 'L' : 'R');
      // Continuous C1 prep arc (Beat 1 gentle circular lift -> Beat 2 2-o'clock shoulder-to-forehead prep, zero stop!)
      const cueY = startedHigh ? Math.max(1.48, startPt[1]) : 1.40;
      const shCuePt = clampHandReach(V.mul(V.add(localToWorld(L, 0.28, cueY, lSide * 0.14), localToWorld(F, 0.24, cueY, fSide * 0.14)), 0.5), lSide, fSide);
      const prep2Y = startedHigh ? Math.max(1.56, startPt[1]) : 1.56;
      const prep2Pt = clampHandReach(localToWorld(bF0, 0.19, prep2Y, 0.09 + fSide * 0.04), lSide, fSide);
      const prepArc = evalSplineKeys(uOverride, [
        [0.00, startPt],
        [0.25, shCuePt],
        [0.48, prep2Pt],
        [0.64, halo.pt],
      ], 0.42);
      // Smooth C2 blend onto crown halo (u=0.34..0.58) and authentic early ear-side Flash & Hogan Minimum-Jerk descent:
      // Peels smoothly down from F's stationary left ear (-bF0.right = Leader's right side) over u=0.62..0.99!
      const inT = clamp((uOverride - 0.34) / 0.24, 0, 1);
      const outT = earExit ? clamp((uOverride - 0.62) / 0.37, 0, 1) : clamp((uOverride - 0.76) / 0.24, 0, 1);
      const wIn = smoother(inT);
      // Human-paced zero-endpoint-velocity bell curve (60% quintic minimum-jerk + 40% raised-cosine)
      const wOut = earExit
        ? (0.60 * smoother(outT) + 0.40 * (0.5 - 0.5 * Math.cos(Math.PI * outT)))
        : (0.5 * smoother(outT) + 0.5 * smoothstep(outT));
      const sideLiftIn = 0.05 * (Math.sin(Math.PI * inT) ** 2) * fSide;
      const upLiftIn = 0.025 * (Math.sin(Math.PI * inT) ** 2);
      // Ear-side peel clearance along -bF0.right (F's stationary left ear = Leader's right side) + slight forward clear into the slot!
      const isCrossLL = lSide < 0 && fSide < 0;
      const outBell = Math.sin(Math.PI * outT) ** 2;
      const sideClearOut = earExit
        ? ((isCrossLL ? 0.095 : (lSide < 0 ? -0.075 : -0.11)) * outBell)
        : (0.05 * outBell * fSide);
      const fwdClearOut = earExit ? ((isCrossLL ? 0.135 : (lSide < 0 ? 0.098 : 0.065)) * outBell) : 0;
      const upLiftOut = (earExit ? (isCrossLL ? 0.145 : (lSide < 0 ? 0.082 : 0.032)) : 0.018) * outBell;
      let raw = V.lerp(prepArc, halo.pt, wIn);
      raw = [raw[0] + bF0.right[0] * (sideLiftIn + (isCrossLL ? 0.055 * Math.sin(Math.PI * inT) ** 2 : 0)), raw[1] + upLiftIn + (isCrossLL ? 0.045 * Math.sin(Math.PI * inT) ** 2 : 0), raw[2] + bF0.right[2] * (sideLiftIn + (isCrossLL ? 0.055 * Math.sin(Math.PI * inT) ** 2 : 0))];
      raw = V.lerp(raw, endPt, wOut);
      raw = [
        raw[0] + bF0.right[0] * sideClearOut + bF0.fwd[0] * fwdClearOut,
        raw[1] + upLiftOut,
        raw[2] + bF0.right[2] * sideClearOut + bF0.fwd[2] * fwdClearOut,
      ];
      // Release skull ceiling smoothly once hand peels out beside F's ear (prevents late stall-then-plunge!)
      const minYW = earExit ? (wIn * Math.pow(1 - wOut, 3)) : (wIn * (1 - wOut));
      const minY = raw[1] + Math.max(0, (halo.minY + (isCrossLL ? 0.062 : 0)) - raw[1]) * (minYW * minYW);
      return clampHandReach(raw, lSide, fSide, 0.630, minY);
    };
    const evalOffHandRelease = (lKey, fKey, lSide, fSide, wasHeld) => {
      // Professional On2 ready-frame poise: Follower's free hand rests lightly in front of sternum/lower chest so her elbow drops straight down beside ribs (never wings into Leader!)
      const freeL = isFLTStyle
        ? anchorWorld('free_low', L, F, 'L', lSide)
        : localToWorld(L, 0.16, 1.06, lSide * 0.18);
      const freeF = isFLTStyle
        ? localToWorld(F, 0.25, 1.22, fSide * 0.07)
        : localToWorld(F, 0.26, 1.24, fSide * 0.06);
      if (wasHeld) {
        if (u < 0.26) {
          const rp = smoother(clamp((u - 0.04) / 0.22, 0, 1));
          hands[lKey] = V.lerp(tStart.hands[lKey], freeL, rp);
          hands[fKey] = V.lerp(tStart.hands[fKey], freeF, rp);
        } else if (u < 0.82) {
          hands[lKey] = freeL; hands[fKey] = freeF;
        } else {
          const cp = smoother((u - 0.82) / 0.18);
          hands[lKey] = V.lerp(freeL, tEnd.hands[lKey], cp);
          hands[fKey] = V.lerp(freeF, tEnd.hands[fKey], cp);
        }
      } else {
        const poiseW = Math.sin(Math.PI * smoothstep(clamp((u - 0.04) / 0.92, 0, 1))) ** 1.15;
        const baseL = V.lerp(tStart.hands[lKey], tEnd.hands[lKey], smoother(clamp((u - 0.65) / 0.35, 0, 1)));
        const baseF = V.lerp(tStart.hands[fKey], tEnd.hands[fKey], smoother(clamp((u - 0.65) / 0.35, 0, 1)));
        hands[lKey] = V.lerp(baseL, freeL, poiseW * 0.90);
        hands[fKey] = V.lerp(baseF, freeF, poiseW);
      }
    };

    // Staggered dual-halo helper for crossed-hand CW Follower Right Turns (R-R circles overhead FIRST, L-L circles overhead SECOND):
    // Because F.R and F.L shoulders are 180° out of phase during a CW 360° turn:
    //   - R-R sweeps CW over crown on u≈0.42..0.74 to F's stationary left ear (~280°) and descends on Leader's RIGHT (+Z) side!
    //   - L-L stays LOW in front underneath R-R on u≈0..0.58 (as F.L swings across front), then ascends on Leader's LEFT (-Z) side
    //     and sweeps CW over crown on u≈0.62..0.92 (as F.L swings -Z -> back -> F's left ear), landing cleanly ON TOP!
    // Result: two-blade alternating crown sweep on opposite sides of F's head -> zero arm tangling, zero head clip!
    const evalCrownPt = (theta, yOff = 0.060) => {
      const c = Math.cos(theta), sT = Math.sin(theta);
      const rFwd = c >= 0 ? 0.148 : 0.098;
      const rSide = 0.168;
      const y = fHeadTop + yOff + 0.045 * Math.max(0, -c) + 0.018 * Math.max(0, 1 - Math.abs(c));
      return localToWorld(bF0, 0.015 + rFwd * c, y, rSide * sT);
    };
    const evalRRFirstSweep = (startPt, endPt, uCur = u) => {
      const cuePt = clampHandReach(localToWorld(bF0, 0.22, 1.40, 0.10), 1, 1);
      const prepPt = clampHandReach(localToWorld(bF0, 0.18, 1.56, 0.20), 1, 1);
      const s1 = clamp((uCur - 0.39) / 0.35, 0, 1);
      const p1 = 0.60 * smoother(s1) + 0.40 * (0.5 - 0.5 * Math.cos(Math.PI * s1));
      const halo1 = evalCrownPt((35 + 245 * p1) * DEG, 0.068);
      const preArc = evalSplineKeys(uCur, [
        [0.00, startPt],
        [0.24, cuePt],
        [0.44, prepPt],
        [0.58, halo1],
      ], 0.42);
      const inT = clamp((uCur - 0.38) / 0.18, 0, 1);
      const outT = clamp((uCur - 0.64) / 0.33, 0, 1);
      const wIn = smoother(inT);
      const wOut = 0.60 * smoother(outT) + 0.40 * (0.5 - 0.5 * Math.cos(Math.PI * outT));
      const inA = Math.sin(Math.PI * inT) ** 2;
      const outA = Math.sin(Math.PI * outT) ** 2;
      let raw = V.lerp(preArc, halo1, wIn);
      raw = [raw[0] + bF0.right[0] * (0.06 * inA), raw[1] + 0.015 * inA, raw[2] + bF0.right[2] * (0.06 * inA)];
      raw = V.lerp(raw, endPt, wOut);
      // Descend clearly along Leader's RIGHT (+Z = -bF0.right, F's stationary left ear!) so descending R-R stays wide of ascending L-L on -Z!
      raw = [raw[0] - bF0.right[0] * (0.14 * outA), raw[1] + 0.028 * outA, raw[2] - bF0.right[2] * (0.14 * outA)];
      const haloW = wIn * Math.pow(1 - wOut, 2);
      const minY = raw[1] + Math.max(0, (fHeadTop + 0.064) - raw[1]) * (haloW * haloW);
      return clampHandReach(raw, 1, 1, 0.630, minY);
    };
    const evalLLSecondSweep = (lowStartPt, endPt, uStartLow, uCur = u) => {
      // Glide low across front -> swing cleanly out to Leader's LEFT (-Z = +bF0.right) -> rise & circle CW over crown -> peel down past F's left ear!
      const entryLeftLow = clampHandReach(localToWorld(bF0, 0.16, 1.24, 0.18), -1, -1);
      const entryLeftHigh = clampHandReach(localToWorld(bF0, 0.08, 1.66, 0.20), -1, -1);
      const s2 = clamp((uCur - 0.60) / 0.32, 0, 1);
      const p2 = smoother(s2);
      // Keep L-L crown halo right over F's crown perimeter, peeling smoothly down past F's stationary left ear (~290 deg)!
      const th2 = (82 + 208 * p2) * DEG;
      const c2 = Math.cos(th2), sT2 = Math.sin(th2);
      const rFwd2 = c2 >= 0 ? 0.140 : 0.092;
      const halo2 = localToWorld(bF0, 0.010 + rFwd2 * c2, fHeadTop + 0.085 + 0.032 * Math.max(0, -c2), 0.168 * sT2);
      const preArc = evalSplineKeys(uCur, [
        [uStartLow, lowStartPt],
        [Math.max(uStartLow + 0.12, 0.52), entryLeftLow],
        [0.62, entryLeftHigh],
        [0.72, halo2],
      ], 0.40);
      const inT = clamp((uCur - 0.56) / 0.16, 0, 1);
      const outT = clamp((uCur - 0.76) / 0.23, 0, 1);
      const wIn = smoother(inT);
      const wOut = smoother(outT);
      const inA = Math.sin(Math.PI * inT) ** 2;
      const outA = Math.sin(Math.PI * outT) ** 2;
      let raw = V.lerp(preArc, halo2, wIn);
      // Ascend clearly along Leader's LEFT (-Z = +bF0.right) side, opposite from descending R-R on +Z!
      raw = [raw[0] + bF0.right[0] * (0.07 * inA), raw[1] + 0.05 * inA, raw[2] + bF0.right[2] * (0.07 * inA)];
      raw = V.lerp(raw, endPt, wOut);
      raw = [
        raw[0] - bF0.right[0] * (0.095 * outA) + bF0.fwd[0] * (0.04 * outA),
        raw[1] + 0.055 * outA,
        raw[2] - bF0.right[2] * (0.095 * outA) + bF0.fwd[2] * (0.04 * outA),
      ];
      const haloW = wIn * (1 - wOut);
      const minY = raw[1] + Math.max(0, (fHeadTop + 0.082) - raw[1]) * (haloW * haloW);
      return clampHandReach(raw, -1, -1, 0.630, minY);
    };

    const sh = startSt.hands, eh = endSt.hands;
    if (style === 'f_right_turn_hammerlock') {
      const rrPos = evalRRFirstSweep(tStart.hands['L.R'], tEnd.hands['L.R'], u);
      // Authentic Hammerlock wrap: Leader keeps L-L comfortably near F's waist & guides smoothly around F's -Z hip side into F.R_waist_back (never pulls F's elbow through L's torso!)
      const llPrep = localToWorld(bF0, 0.16, 1.02, 0.08);
      const llWrap = localToWorld(bF0, 0.02, 1.02, 0.24);
      const llBack = localToWorld(F, -0.14, 1.04, 0.15);
      const llRaw = evalSplineKeys(u, [
        [0.00, tStart.hands['L.L']],
        [0.44, llPrep],
        [0.64, llWrap],
        [0.94, llBack],
        [1.00, llBack],
      ], 0.40);
      const llPos = clampHandReach(llRaw, -1, -1);
      hands['L.R'] = rrPos; hands['F.R'] = rrPos; hands['L.L'] = llPos; hands['F.L'] = llPos;
      activeHolds = [
        { pair: ['L.R', 'F.R'], pos: rrPos, place: u > 0.86 ? 'between_high' : 'F.head_above', grip: 'handshake' },
        { pair: ['L.L', 'F.L'], pos: llPos, place: 'F.R_waist_back', grip: 'L_under_F' },
      ];
      contacts = [];
    } else if (style === 'f_right_turn_R') {
      const isRRStart = sh === 'RR';
      const isCrossedToLL = sh === 'RR/LL' && eh === 'LL';
      const isCrossedToLLRR = sh === 'RR/LL' && eh === 'LL/RR';
      if (isCrossedToLL) {
        // Staggered R-then-L handover: R-R circles CW over F's crown FIRST (u=0.32..0.68) & releases on +Z right side;
        // L-L stays low underneath R-R through Beat 2, then circles CW over F's crown SECOND from -Z left side (u=0.60..0.92) -> LL!
        const freeLR = localToWorld(L, 0.16, 1.06, 0.18), freeFR = localToWorld(F, 0.15, 1.06, 0.15);
        const rrDescTarget = localToWorld(bF0, 0.22, 1.18, -0.18);
        const rrLeadPt = evalRRFirstSweep(tStart.hands['L.R'], rrDescTarget, u);
        const llPos = evalLLSecondSweep(tStart.hands['L.L'], tEnd.hands['L.L'], 0.00, u);
        hands['L.L'] = llPos; hands['F.L'] = llPos;
        if (u < 0.68) {
          hands['L.R'] = rrLeadPt; hands['F.R'] = rrLeadPt;
          activeHolds = [
            { pair: ['L.R', 'F.R'], pos: rrLeadPt, place: u > 0.38 ? 'F.head_above' : 'between_high', grip: 'handshake' },
            { pair: ['L.L', 'F.L'], pos: llPos, place: u > 0.62 ? 'F.head_above' : 'between_low', grip: 'L_under_F' },
          ];
        } else {
          // R-R has cleared over the crown onto +Z right side -> smooth release to ready-frame!
          const relStartPt = evalRRFirstSweep(tStart.hands['L.R'], rrDescTarget, 0.68);
          const rp = smoother(clamp((u - 0.68) / 0.22, 0, 1));
          const finP = smoother(clamp((u - 0.84) / 0.16, 0, 1));
          hands['L.R'] = V.lerp(V.lerp(relStartPt, freeLR, rp), tEnd.hands['L.R'], finP);
          hands['F.R'] = V.lerp(V.lerp(relStartPt, freeFR, rp), tEnd.hands['F.R'], finP);
          activeHolds = [{ pair: ['L.L', 'F.L'], pos: llPos, place: u > 0.88 ? 'between_high' : 'F.head_above', grip: 'L_under_F' }];
        }
      } else if (isCrossedToLLRR) {
        // Staggered dual-halo RR/LL -> LL/RR (both hands stay connected: R-R circles CW over crown FIRST -> low R-R; L-L follows SECOND -> top L-L!)
        const rrPos = evalRRFirstSweep(tStart.hands['L.R'], tEnd.hands['L.R'], u);
        const llPos = evalLLSecondSweep(tStart.hands['L.L'], tEnd.hands['L.L'], 0.00, u);
        hands['L.R'] = rrPos; hands['F.R'] = rrPos;
        hands['L.L'] = llPos; hands['F.L'] = llPos;
        activeHolds = [
          { pair: ['L.L', 'F.L'], pos: llPos, place: u > 0.60 && u < 0.90 ? 'F.head_above' : 'between_mid', grip: 'L_under_F' },
          { pair: ['L.R', 'F.R'], pos: rrPos, place: u > 0.38 && u < 0.72 ? 'F.head_above' : 'between_low', grip: 'handshake' },
        ];
      } else if (isRRStart || sh === 'RR/LL') {
        // Right-hand handshake lead (L.R-F.R) -> RR (normal or R high); if starting RR/LL, release L-L on Beat 1
        const rrPos = evalFRTLeadArc(tStart.hands['L.R'], tEnd.hands['L.R'], 1, 1);
        hands['L.R'] = rrPos; hands['F.R'] = rrPos;
        evalOffHandRelease('L.L', 'F.L', -1, -1, sh === 'RR/LL');
        activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: u > 0.86 ? 'between_mid' : 'F.head_above', grip: 'handshake' }];
      } else {
        // RL / LR+RL: L.R-F.L leads high on Beat 1; L.L-F.R releases on Beat 1 if parallel!
        const rlPos = evalFRTLeadArc(tStart.hands['L.R'], tEnd.hands['L.R'], 1, -1);
        hands['L.R'] = rlPos; hands['F.L'] = rlPos;
        evalOffHandRelease('L.L', 'F.R', -1, 1, sh === 'LR+RL');
        activeHolds = [{ pair: ['L.R', 'F.L'], pos: rlPos, place: u > 0.86 ? 'between_mid' : 'F.head_above', grip: 'L_under_F' }];
        if (eh === 'LR+RL' && u > 0.97) activeHolds.unshift({ pair: ['L.L', 'F.R'], pos: V.lerp(hands['L.L'], hands['F.R'], 0.5), place: 'between_mid', grip: 'L_under_F' });
      }
      contacts = [];
    } else if (style === 'f_right_turn_L') {
      if (sh === 'LL') {
        // Single L-L lead -> LL (normal or L high) or catch R-R into LL/RR
        const llPos = evalFRTLeadArc(tStart.hands['L.L'], tEnd.hands['L.L'], -1, -1);
        hands['L.L'] = llPos; hands['F.L'] = llPos;
        evalOffHandRelease('L.R', 'F.R', 1, 1, false);
        activeHolds = [{ pair: ['L.L', 'F.L'], pos: llPos, place: u > 0.86 ? 'between_mid' : 'F.head_above', grip: 'L_under_F' }];
        if (eh === 'LL/RR' && u > 0.97) activeHolds.push({ pair: ['L.R', 'F.R'], pos: V.lerp(hands['L.R'], hands['F.R'], 0.5), place: 'between_low', grip: 'handshake' });
      } else {
        // LR / LR+RL: L.L-F.R leads high on Beat 1; L.R-F.L releases on Beat 1 if parallel!
        const lrPos = evalFRTLeadArc(tStart.hands['L.L'], tEnd.hands['L.L'], -1, 1);
        hands['L.L'] = lrPos; hands['F.R'] = lrPos;
        evalOffHandRelease('L.R', 'F.L', 1, -1, sh === 'LR+RL');
        activeHolds = [{ pair: ['L.L', 'F.R'], pos: lrPos, place: u > 0.86 ? 'between_mid' : 'F.head_above', grip: 'L_under_F' }];
        if (eh === 'LR+RL' && u > 0.97) activeHolds.push({ pair: ['L.R', 'F.L'], pos: V.lerp(hands['L.R'], hands['F.L'], 0.5), place: 'between_mid', grip: 'L_under_F' });
      }
      contacts = [];
    } else if (style === 'f_right_turn_LR_l_turn_away') {
      // Phase 1 (u=0..0.60): compact ergonomic F crown halo while F turns first ~180° CW
      // Phase 2 (u=0.60..0.88): L pivots -180° CCW pulling L.L-F.R cleanly around L's own left-ear/crown -> behind L.Rsh (smooth C1 blend!)
      // Phase 3 (u=0.88..1.00): release L.L outward to free_low while F.R lands softly on L.Rsh (F.R@L.Rsh)
      const lHeadTop = 1.63 + dipLNow * 0.75 + 0.112;
      // Pass over F-facing right-front crown of L so F.R clears L.head/neck, then arch L.L HIGH over crown -> down L's left ear!
      const lTop = localToWorld(L, 0.04, lHeadTop + 0.165, 0.14);
      const lRSh = localToWorld(L, -0.11, 1.37, 0.19);
      const relPt = clampHandReach(localToWorld(L, -0.04, lHeadTop + 0.145, 0.15), -1, 1);
      const fHaloPt = evalFRTLeadArc(tStart.hands['L.L'], lTop, -1, 1, u, false);
      evalOffHandRelease('L.R', 'F.L', 1, -1, sh === 'LR+RL');
      // Tuck L's idle right arm cleanly beside L's ribs with F-avoiding spin pole so L.elbR stays >=19cm clear of F!
      hands['L.R'] = evalLSpinFreeHand(L, hands['L.R'], tEnd.hands['L.R'], u, 1, 0.34, 0.96);
      const wPull = smoother(clamp((u - 0.54) / 0.18, 0, 1));
      const relT = clamp((u - 0.80) / 0.20, 0, 1);
      const pullSpline = evalSplineKeys(u, [
        [0.52, fHaloPt],
        [0.70, lTop],
        [0.82, relPt],
        [1.00, relPt],
      ], 0.44);
      const lrRaw = V.lerp(fHaloPt, pullSpline, wPull);
      const crownKeepW = wPull * (1 - smoother(clamp((u - 0.78) / 0.10, 0, 1)));
      const minPullY = lrRaw[1] + Math.max(0, (lHeadTop + 0.145) - lrRaw[1]) * crownKeepW;
      const lrHeldPos = clampHandReach(lrRaw, -1, 1, 0.630, minPullY);
      if (u < 0.80) {
        hands['L.L'] = lrHeldPos; hands['F.R'] = lrHeldPos;
        activeHolds = [{ pair: ['L.L', 'F.R'], pos: lrHeldPos, place: u < 0.68 ? 'F.head_above' : 'L.head_above', grip: 'L_under_F' }];
        contacts = [];
      } else {
        // Arch L.L smoothly over L's crown -> down L's left ear while F.R lands gently onto L.Rsh on L's right!
        const lCrownArch = localToWorld(L, 0.08, lHeadTop + 0.175, -0.06);
        const lLeftEar = localToWorld(L, 0.14, lHeadTop - 0.08, -0.30);
        hands['L.L'] = evalSplineKeys(relT, [[0, lrHeldPos], [0.34, lCrownArch], [0.68, lLeftEar], [1, tEnd.hands['L.L']]], 0.42);
        const fLandMid = localToWorld(L, -0.10, lHeadTop - 0.02, 0.24);
        hands['F.R'] = evalSplineKeys(relT, [[0, lrHeldPos], [0.46, fLandMid], [1, lRSh]], 0.42);
        activeHolds = [];
        contacts = relT > 0.50 ? [{ hand: 'F.R', target: 'L.R_shoulder_back', pos: hands['F.R'] }] : [];
      }
      // Overhead scapular-plane pole for L.L + F-deflecting spin-free pole for L.R
      const wLLPole = smoother(clamp((u - 0.50) / 0.14, 0, 1)) * (1 - smoother(clamp((u - 0.94) / 0.06, 0, 1)));
      const wLRFree = smoother(clamp((u - 0.36) / 0.18, 0, 1)) * (1 - smoother(clamp((u - 0.92) / 0.08, 0, 1)));
      const pLL = computeLeaderOverheadPizzaPole(L, F, dipLNow, -1, hands['L.L'], wLLPole);
      const pLR = computeLeaderSpinFreePole(L, F, dipLNow, 1, hands['L.R'], wLRFree);
      if (pLL) armPoleOverrides = { ...(armPoleOverrides || {}), 'L.L': pLL };
      if (pLR) armPoleOverrides = { ...(armPoleOverrides || {}), 'L.R': pLR };
    } else if (style === 'f_right_turn_RR_crossed') {
      // Staggered R-then-L Early Catch into Crossed LL/RR:
      // 1) R-R circles CW OVER F's head FIRST (u=0.32..0.72), then descends smoothly along +Z right side to LOW R-R!
      // 2) Meanwhile L-L catches early UNDERNEATH R-R in front (u=0.10..0.42, y≈1.08m), then rises on -Z left side
      //    and circles CW OVER F's head SECOND (u=0.60..0.92), landing cleanly ON TOP into Crossed LL/RR!
      const rrPos = evalRRFirstSweep(tStart.hands['L.R'], tEnd.hands['L.R'], u);
      hands['L.R'] = rrPos; hands['F.R'] = rrPos;
      const earlyMeet = clampHandReach(localToWorld(bF0, 0.24, 1.08, 0.06), -1, -1);
      if (u < 0.42) {
        const p = smoother(clamp((u - 0.08) / 0.34, 0, 1));
        hands['L.L'] = V.lerp(tStart.hands['L.L'], earlyMeet, p);
        hands['F.L'] = V.lerp(tStart.hands['F.L'], earlyMeet, p);
        activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: u > 0.34 ? 'F.head_above' : 'between_mid', grip: 'handshake' }];
      } else {
        const llPos = evalLLSecondSweep(earlyMeet, tEnd.hands['L.L'], 0.42, u);
        hands['L.L'] = llPos; hands['F.L'] = llPos;
        activeHolds = [
          { pair: ['L.R', 'F.R'], pos: rrPos, place: u < 0.72 ? 'F.head_above' : 'between_low', grip: 'handshake' },
          { pair: ['L.L', 'F.L'], pos: llPos, place: u > 0.58 && u < 0.90 ? 'F.head_above' : 'between_mid', grip: 'L_under_F' },
        ];
      }
      contacts = [];
    } else if (style === 'f_left_turn_L') {
      // Beat 1-2 (u=0..0.49): L.L-F.R stays naturally at chest/mid height (no premature raise!); both angle +20° CW parallel as L.R blocks F.L at chest height
      // Beat 2.5->3 (u=0.45..0.62): L.R rebounds & releases while L.L-F.R lifts cleanly outside F's right ear onto F's crown halo, then peels down past F's stationary right ear (+bF0.right = L's left) via Minimum-Jerk!
      const halo = evalHaloPoint(1, true);
      const lrStartedHigh = hasHighSide(startSt.hand_high || 'none', 'L');
      const lrPrepPt = lrStartedHigh
        ? tStart.hands['L.L']
        : clampHandReach(V.mul(V.add(localToWorld(L, 0.28, 1.20, -0.17), localToWorld(F, 0.26, 1.20, 0.17)), 0.5), -1, 1);
      const prepPos = V.lerp(tStart.hands['L.L'], lrPrepPt, smoother(clamp(u / 0.38, 0, 1)));
      const inT = clamp((u - 0.36) / 0.26, 0, 1);
      const outT = clamp((u - 0.68) / 0.31, 0, 1);
      const wIn = smoother(inT);
      const wOut = 0.60 * smoother(outT) + 0.40 * (0.5 - 0.5 * Math.cos(Math.PI * outT));
      const inA = Math.sin(Math.PI * inT) ** 2;
      const outA = Math.sin(Math.PI * outT) ** 2;
      let lrRaw = V.lerp(prepPos, halo.pt, wIn);
      // Lift cleanly upward & slightly outside F's right ear (+bF0.right) to clear BOTH F.head and L.neck!
      lrRaw = [
        lrRaw[0] + bF0.right[0] * (0.055 * inA),
        lrRaw[1] + 0.122 * inA,
        lrRaw[2] + bF0.right[2] * (0.055 * inA),
      ];
      lrRaw = V.lerp(lrRaw, tEnd.hands['L.L'], wOut);
      // Mirror ear-side exit along +bF0.right (F's stationary right ear = Leader's left side!)
      lrRaw = [lrRaw[0] + bF0.right[0] * (0.105 * outA) + bF0.fwd[0] * (0.055 * outA), lrRaw[1] + 0.042 * outA, lrRaw[2] + bF0.right[2] * (0.105 * outA) + bF0.fwd[2] * (0.055 * outA)];
      const haloW = wIn * Math.pow(1 - wOut, 3);
      const lrMinY = lrRaw[1] + Math.max(0, (halo.minY + 0.036) - lrRaw[1]) * (haloW * haloW);
      const lrPos = clampHandReach(lrRaw, -1, 1, 0.630, lrMinY);
      hands['L.L'] = lrPos; hands['F.R'] = lrPos;
      const prepCueRL = clampHandReach(localToWorld(L, 0.34, 1.28, 0.24), 1, -1);
      const checkComp = clampHandReach(localToWorld(L, 0.34, 1.12, 0.26), 1, -1);
      const checkRebound = clampHandReach(localToWorld(L, 0.37, 1.14, 0.26), 1, -1);
      const freeLR = anchorWorld('free_low', L, F, 'L', 1), freeFL = localToWorld(F, 0.25, 1.22, -0.07);
      if (u < 0.49) {
        const rlPos = clampHandReach(evalSplineKeys(u, [
          [0.00, tStart.hands['L.R']],
          [0.18, prepCueRL],
          [0.38, checkComp],
          [0.49, checkComp],
        ], 0.40), 1, -1);
        hands['L.R'] = rlPos; hands['F.L'] = rlPos;
        activeHolds = [
          { pair: ['L.L', 'F.R'], pos: lrPos, place: lrStartedHigh ? 'between_high' : 'between_mid', grip: 'L_under_F' },
          { pair: ['L.R', 'F.L'], pos: rlPos, place: 'between_mid', grip: 'L_under_F' },
        ];
      } else if (u < 0.55) {
        const rlPos = clampHandReach(V.lerp(checkComp, checkRebound, smoothstep((u - 0.49) / 0.06)), 1, -1);
        hands['L.R'] = rlPos; hands['F.L'] = rlPos;
        activeHolds = [
          { pair: ['L.L', 'F.R'], pos: lrPos, place: 'F.head_above', grip: 'L_under_F' },
          { pair: ['L.R', 'F.L'], pos: rlPos, place: 'between_mid', grip: 'L_under_F' },
        ];
      } else if (u < 0.82) {
        const rpL = smoother(clamp((u - 0.55) / 0.20, 0, 1));
        const rpF = smoother(clamp((u - 0.55) / 0.11, 0, 1));
        hands['L.R'] = V.lerp(checkRebound, freeLR, rpL);
        hands['F.L'] = V.lerp(checkRebound, freeFL, rpF);
        activeHolds = [{ pair: ['L.L', 'F.R'], pos: lrPos, place: 'F.head_above', grip: 'L_under_F' }];
      } else {
        const cp = smoother((u - 0.82) / 0.18);
        hands['L.R'] = V.lerp(freeLR, tEnd.hands['L.R'], cp);
        hands['F.L'] = V.lerp(freeFL, tEnd.hands['F.L'], cp);
        activeHolds = [{ pair: ['L.L', 'F.R'], pos: lrPos, place: lrPos[1] > 1.55 ? 'F.head_above' : 'between_mid', grip: 'L_under_F' }];
        const endRL = tEnd.activeHolds.find(h => h.pair[0] === 'L.R' && h.pair[1] === 'F.L');
        if (endRL && V.len(V.sub(hands['L.R'], hands['F.L'])) < 0.030) {
          activeHolds.push({ pair: ['L.R', 'F.L'], pos: V.lerp(hands['L.R'], hands['F.L'], 0.5), place: endRL.place || 'between_mid', grip: endRL.grip || 'L_under_F' });
        }
      }
      // Keep L's right upper arm neatly beside waist (~18° armpit space) with forearm pointing straight forward during Beat 1-2 block
      const wBlkPoleL = smoother(clamp(u / 0.08, 0, 1)) * (1 - smoother(clamp((u - 0.48) / 0.10, 0, 1)));
      if (wBlkPoleL > 0.01) {
        const dirBlkL = V.norm(V.add(V.mul(L.fwd, -0.15), V.add([0, -0.96, 0], V.mul(L.right, 0.22))));
        armPoleOverrides = { ...(armPoleOverrides || {}), 'L.R': { dir: dirBlkL, weight: wBlkPoleL * 0.92 } };
      }
      contacts = [];
    } else if (style === 'f_left_turn_R') {
      // Beat 1 (u=0..0.18): clear gentle lift cue (y=1.35m) on L's right-shoulder lane to signal Left Turn;
      // Beat 2 (u=0.18..0.36): lower to waist-chest check (y=1.12m, fwd=0.34, r=0.26) with upper arm beside waist & forearm pointing straight forward to block oncoming F;
      // Beat 2&->3 (u=0.36..0.62): realistic 0.44s elastic rebound lift -> L.R-F.L clears F's head smoothly onto F's crown halo, then peels down past F's stationary right ear!
      const prepCuePt    = clampHandReach(localToWorld(L, 0.34, 1.35, 0.25), 1, -1);
      const checkBlockPt = clampHandReach(localToWorld(L, 0.34, 1.12, 0.26), 1, -1);
      const halo = evalHaloPoint(-1, true);
      const prepPos = evalSplineKeys(clamp(u, 0, 0.40), [
        [0.00, tStart.hands['L.R']],
        [0.18, prepCuePt],
        [0.35, checkBlockPt],
        [0.40, checkBlockPt],
      ], 0.40);
      const inT = clamp((u - 0.36) / 0.26, 0, 1);
      const outT = clamp((u - 0.68) / 0.31, 0, 1);
      const wIn = smoother(inT);
      const wOut = 0.60 * smoother(outT) + 0.40 * (0.5 - 0.5 * Math.cos(Math.PI * outT));
      const inA = Math.sin(Math.PI * inT) ** 2;
      const outA = Math.sin(Math.PI * outT) ** 2;
      let rlRaw = V.lerp(prepPos, halo.pt, wIn);
      rlRaw = [rlRaw[0] - bF0.right[0] * (0.08 * inA), rlRaw[1] + 0.085 * inA, rlRaw[2] - bF0.right[2] * (0.08 * inA)];
      rlRaw = V.lerp(rlRaw, tEnd.hands['L.R'], wOut);
      rlRaw = [rlRaw[0] + bF0.right[0] * (0.06 * outA) + bF0.fwd[0] * (0.055 * outA), rlRaw[1] + 0.042 * outA, rlRaw[2] + bF0.right[2] * (0.06 * outA) + bF0.fwd[2] * (0.055 * outA)];
      const haloW = wIn * Math.pow(1 - wOut, 3);
      const rlMinY = rlRaw[1] + Math.max(0, halo.minY - rlRaw[1]) * (haloW * haloW);
      const rlPos = clampHandReach(rlRaw, 1, -1, 0.630, rlMinY);
      hands['L.R'] = rlPos; hands['F.L'] = rlPos;
      // Keep L's right upper arm neatly beside waist (~18° armpit space, zero chicken wing) with forearm pointing straight forward during Beat 1-2 cue & block
      const wBlkPole = smoother(clamp(u / 0.08, 0, 1)) * (1 - smoother(clamp((u - 0.34) / 0.10, 0, 1)));
      if (wBlkPole > 0.01) {
        const dirBlk = V.norm(V.add(V.mul(L.fwd, -0.15), V.add([0, -0.96, 0], V.mul(L.right, 0.22))));
        armPoleOverrides = { ...(armPoleOverrides || {}), 'L.R': { dir: dirBlk, weight: wBlkPole * 0.92 } };
      }
      let lrHoldActive = null;
      if (sh === 'LR+RL') {
        const freeLL = anchorWorld('free_low', L, F, 'L', -1), freeFR = localToWorld(F, 0.25, 1.22, 0.07);
        const lrHoldPt = clampHandReach(V.mul(V.add(localToWorld(L, 0.28, 1.14, -0.17), localToWorld(F, 0.26, 1.14, 0.17)), 0.5), -1, 1);
        if (u < 0.52) {
          const lrPos = clampHandReach(V.lerp(tStart.hands['L.L'], lrHoldPt, smoothstep(clamp(u / 0.48, 0, 1))), -1, 1);
          hands['L.L'] = lrPos; hands['F.R'] = lrPos;
          lrHoldActive = { pair: ['L.L', 'F.R'], pos: lrPos, place: 'between_mid', grip: 'L_under_F' };
        } else if (u < 0.82) {
          const rpL = smoother(clamp((u - 0.52) / 0.20, 0, 1));
          const rpF = smoother(clamp((u - 0.52) / 0.11, 0, 1));
          hands['L.L'] = V.lerp(lrHoldPt, freeLL, rpL);
          hands['F.R'] = V.lerp(lrHoldPt, freeFR, rpF);
        } else {
          const cp = smoother((u - 0.82) / 0.18);
          hands['L.L'] = V.lerp(freeLL, tEnd.hands['L.L'], cp);
          hands['F.R'] = V.lerp(freeFR, tEnd.hands['F.R'], cp);
        }
      } else {
        evalOffHandRelease('L.L', 'F.R', -1, 1, false);
      }
      activeHolds = [{ pair: ['L.R', 'F.L'], pos: rlPos, place: rlPos[1] > 1.55 ? 'F.head_above' : 'between_mid', grip: 'L_under_F' }];
      if (lrHoldActive) {
        activeHolds.push(lrHoldActive);
      } else if (u >= 0.82) {
        const endLR = tEnd.activeHolds.find(h => h.pair[0] === 'L.L' && h.pair[1] === 'F.R');
        if (endLR && V.len(V.sub(hands['L.L'], hands['F.R'])) < 0.030) {
          activeHolds.push({ pair: ['L.L', 'F.R'], pos: V.lerp(hands['L.L'], hands['F.R'], 0.5), place: endLR.place || 'between_mid', grip: endLR.grip || 'L_under_F' });
        }
      }
      contacts = [];
    }
  } else if (style === 'f_rt_shadow_rev_R') {
    // Bar 4 (123): From Reverse Shadow (RR@L.Rsh), L dances compact backward 123 basic while lifting R-R smoothly from L's right shoulder
    // up onto F's crown perimeter (centered over F's head -> zero skull clip & zero C0 jump!) and releasing cleanly on Beat 3 into hands-free Reverse Shadow!
    const dipLNow = computeDancerDip(L, feetL), dipFNow = computeDancerDip(F, feetF);
    const fHeadTop = 1.598 + dipFNow * 0.75 + 0.108;
    const bF0 = dancerBasis(F.pos, baseYawF);
    const clampSR = (rawPt, minY = -99) => clampHandPairClavicle(L, F, dipLNow, dipFNow, rawPt, 1, 1, 0.625, minY);
    const prepPt = clampSR(localToWorld(L, -0.04, fHeadTop - 0.04, 0.34));
    const haloAt = (sp) => {
      const ang = (-40 + 155 * smoother(clamp(sp, 0, 1))) * DEG;
      const c = Math.cos(ang), sT = Math.sin(ang);
      return [
        F.pos[0] + bF0.fwd[0] * (0.150 * c) + bF0.right[0] * (0.205 * sT),
        fHeadTop + 0.115 + 0.020 * Math.max(0, -c),
        F.pos[2] + bF0.fwd[2] * (0.150 * c) + bF0.right[2] * (0.205 * sT),
      ];
    };
    const haloStart = haloAt(0);
    const haloMid = haloAt(0.5);
    const haloEnd = haloAt(1.0);
    const evalHoldAt = (uu) => {
      const preArc = evalSplineKeys(uu, [
        [0.00, tStart.hands['L.R']],
        [0.24, prepPt],
        [0.40, haloStart],
      ], 0.42);
      const wIn = smoother(clamp((uu - 0.22) / 0.18, 0, 1));
      const haloLive = haloAt(clamp((uu - 0.28) / 0.36, 0, 1));
      const raw = V.lerp(preArc, haloLive, wIn);
      const minY = raw[1] + Math.max(0, (fHeadTop + 0.105) - raw[1]) * (wIn * wIn);
      return clampSR(raw, minY);
    };
    hands['L.L'] = tEnd.hands['L.L'];
    hands['F.L'] = tEnd.hands['F.L'];
    if (u < 0.62) {
      const rrHoldPt = evalHoldAt(u);
      hands['L.R'] = rrHoldPt; hands['F.R'] = rrHoldPt;
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrHoldPt, place: u > 0.22 ? 'F.head_above' : 'L.R_shoulder_back', grip: 'handshake' }];
    } else {
      // Smooth C1 Beat 3 release: peel cleanly off F's right side (+bF0.right) away from both F.head and L.neck!
      const rp = smoother(clamp((u - 0.62) / 0.36, 0, 1));
      const rel0 = evalHoldAt(0.62);
      const lOut = localToWorld(L, -0.02, fHeadTop + 0.02, 0.42);
      const fOut = localToWorld(bF0, 0.12, 1.46, 0.36);
      hands['L.R'] = evalSplineKeys(rp, [[0, rel0], [0.46, lOut], [1.0, tEnd.hands['L.R']]], 0.42);
      hands['F.R'] = evalSplineKeys(rp, [[0, rel0], [0.46, fOut], [1.0, tEnd.hands['F.R']]], 0.42);
      activeHolds = [];
    }
    const wSR = smoother(clamp((u - 0.20) / 0.14, 0, 1)) * (1 - smoother(clamp((u - 0.58) / 0.34, 0, 1)));
    const wLRDown = smoother(clamp((u - 0.54) / 0.16, 0, 1)) * (1 - smoother(clamp((u - 0.90) / 0.10, 0, 1)));
    if (wSR > 0.02) {
      armPoleOverrides = {
        ...(armPoleOverrides || {}),
        'F.R': { dir: V.norm(V.add(V.mul(F.fwd, 0.72), V.add([0, -0.64, 0], V.mul(F.right, 0.14)))), weight: wSR * 0.82 },
      };
    }
    const wLROut = 1 - smoother(clamp((u - 0.36) / 0.22, 0, 1));
    const pLRRel = computeLeaderSpinFreePole(L, F, dipLNow, 1, hands['L.R'], wLRDown * 0.85);
    if (wLROut > 0.02) {
      const outDir = V.norm(V.add(V.mul(L.right, 0.92), V.add([0, -0.24, 0], V.mul(L.fwd, 0.26))));
      const dir = pLRRel ? V.norm(V.add(V.mul(outDir, wLROut), V.mul(pLRRel.dir, pLRRel.weight))) : outDir;
      armPoleOverrides = { ...(armPoleOverrides || {}), 'L.R': { dir, weight: Math.max(wLROut * 0.88, pLRRel ? pLRRel.weight : 0) } };
    } else if (pLRRel) {
      armPoleOverrides = { ...(armPoleOverrides || {}), 'L.R': pLRRel };
    }
    contacts = [];
  } else {
    return false;
  }

  ctx.activeHolds = activeHolds;
  ctx.contacts = contacts;
  ctx.armPoleOverrides = armPoleOverrides;
  return true;
}
