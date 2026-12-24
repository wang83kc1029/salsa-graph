// ============================================================
// MOVE FAMILY: LEADER RIGHT & LEFT TURNS (BEHIND-THE-BACK & PIZZA)
// ============================================================
// Handles all Leader Right/Left Turn hand trajectories & partner-safe elbow poles:
// - Behind-the-Back (RL, LR->RR, 270° Open Slot IMG_0868, RR)
// - Overhead Pizza (RR, LR, Double Pizza RR/LL & LL/RR, IMG_1021, IMG_2071, l_lt_crossed)
// - Shoulder Slides (pizza_slide, IMG_3255) & Rev. Shadow 180° Exit

function evaluateLeaderTurnHands(ctx) {
  const { style, startSt, endSt, u, baseYawL, L, F, feetL, feetF, tStart, tEnd, hands } = ctx;
  let { activeHolds, contacts, armPoleOverrides } = ctx;

  if (style.startsWith('l_right_turn_')) {
    const dipL_lrt = computeDancerDip(L, feetL), dipF_lrt = computeDancerDip(F, feetF);
    const lHeadTop_lrt = computeLeaderHeadTop(dipL_lrt, feetL);
    const bL0_lrt = dancerBasis(L.pos, baseYawL);
    const clampLRT = (rawPt, lSide, fSide, maxR = 0.628, minY = 0) => clampHandPairClavicle(L, F, dipL_lrt, dipF_lrt, rawPt, lSide, fSide, maxR, minY, 0.032);
    const clampThreeLRT = (rawPt, fSide, maxR = 0.622) => clampHandThreeLRT(L, F, dipL_lrt, dipF_lrt, rawPt, fSide, maxR, 0.032);
    const clampSingleLRT = (rawPt, who, sideSign, maxR = 0.618) => clampHandSingleClavicle(L, F, dipL_lrt, dipF_lrt, rawPt, who, sideSign, maxR, 0.032);
    const pushOutTorsoL = (pt, minRad = 0.185) => pushOutTorsoXZ(L, pt, minRad);
    // Overhead Pizza Crown Halo helper for Leader CW 360° turns:
    // Leader steps smoothly under his raised Pizza hand (BodyDist ~43cm), keeping the hand tightly centered over his crown
    // (R ~10cm, y = lHeadTop + 0.162m) with a flip-free upward-outward-forward pole -> >=18cm clear of L.head & L.neck at all 360°!
    const applyLPizzaPole = (lSide, fSide, handPt, wScale = 1) => {
      const ovL = computeLeaderOverheadPizzaPole(L, F, dipL_lrt, lSide, handPt, wScale);
      if (ovL) {
        const keyL = lSide < 0 ? 'L.L' : 'L.R';
        armPoleOverrides = { ...(armPoleOverrides || {}), [keyL]: ovL };
      }
      if (fSide) {
        const ovF = computeFollowerPizzaSupportPole(F, fSide, handPt, wScale);
        if (ovF) {
          const keyF = fSide < 0 ? 'F.L' : 'F.R';
          armPoleOverrides = { ...(armPoleOverrides || {}), [keyF]: ovF };
        }
      }
    };
    const applyLSpinFreePole = (lSide, handPt, wScale = 1) => {
      const ov = computeLeaderSpinFreePole(L, F, dipL_lrt, lSide, handPt, wScale);
      if (ov) {
        const keyL = lSide < 0 ? 'L.L' : 'L.R';
        armPoleOverrides = { ...(armPoleOverrides || {}), [keyL]: ov };
      }
    };
    // Authentic Salsa On2 Pizza Hand Arc:
    // Low chest prep (Beat 5) -> own-ear level (Beat 6, yaw=45°) -> brief just-over-skull crown pass (+8.4cm above skull, u≈0.52..0.73)
    // -> early exiting-ear peel-off (yaw≈255°..315°, u≈0.74..0.82) -> smooth Minimum-Jerk chest descent to Beat 8!
    const evalLPizzaArc = (startPt, endPt, lSide, fSide, prepLat = null, extraY = 0, corrMag = 0.038, exitLat = null, earlyExit = 0) => {
      const fCorr  = -fSide * corrMag; // Tightly centered over L's crown on F's shoulder side
      const pLat   = prepLat !== null ? prepLat : (lSide * 0.14);
      const outLat = exitLat !== null ? exitLat : pLat;
      const topY   = lHeadTop_lrt + 0.092 + extraY;
      const earInY = lHeadTop_lrt - 0.040 + extraY;
      const earOutY= lHeadTop_lrt - 0.115 + extraY;
      const chestIn  = clampLRT(localToWorld(bL0_lrt, 0.27, 1.46 + extraY * 0.5, 0.60 * pLat + 0.40 * fCorr), lSide, fSide);
      const earIn    = clampLRT(localToWorld(bL0_lrt, 0.19, earInY,              pLat), lSide, fSide);
      const crownIn  = clampLRT(localToWorld(bL0_lrt, 0.045, topY - 0.004,       0.16 * pLat + 0.84 * fCorr), lSide, fSide);
      const crownMid = clampLRT(localToWorld(bL0_lrt, 0.025, topY,               fCorr), lSide, fSide);
      const crownOut = clampLRT(localToWorld(bL0_lrt, 0.055, topY - 0.010,       0.58 * fCorr + 0.42 * outLat), lSide, fSide);
      const earOut   = clampLRT(localToWorld(bL0_lrt, 0.21,  earOutY,            0.22 * fCorr + 0.78 * outLat), lSide, fSide);
      const chestOut = clampLRT(localToWorld(bL0_lrt, 0.29,  1.32,               0.15 * fCorr + 0.85 * outLat), lSide, fSide);
      const raw = evalSplineKeys(u, [
        [0.00, startPt],
        [0.26, chestIn],
        [0.44, earIn],
        [0.55, crownIn],
        [0.65 - earlyExit * 0.5, crownMid],
        [0.76 - earlyExit, crownOut],
        [0.84 - earlyExit, earOut],
        [0.92 - earlyExit * 0.5, chestOut],
        [1.00, endPt],
      ], 0.42);
      const highEnv = smoothstep(clamp((u - 0.49) / 0.08, 0, 1)) * (1 - smoothstep(clamp((u - (0.74 - earlyExit)) / 0.08, 0, 1)));
      const minY = highEnv > 0.01 ? (raw[1] + Math.max(0, (lHeadTop_lrt + 0.084 + extraY) - raw[1]) * (highEnv * highEnv)) : 0;
      return clampLRT(raw, lSide, fSide, 0.628, minY);
    };

    if (style === 'l_right_turn_behind_back') {
      // Authentic Behind-the-Back RL -> RL (or RL -> LR+RL) synced to CW spin chirality (Beat 6 +45° at u=0.44, 180° at u=0.67):
      // 1) Beat 5-6 (u=0..0.44): L.R guides F.L cleanly in front of waist to front-left hip (leftFront), handing smoothly to L.L;
      // 2) Beat 6-7 (u=0.44..0.67): L.L wraps F.L around L's left hip -> lower back (backMid), handing smoothly back to L.R;
      // 3) Beat 7-8 (u=0.67..1.00): L.R unfolds F.L cleanly around L's right hip -> tEnd while L.L glides free (or catches F.R for LR+RL)!
      const leftFront = clampThreeLRT(localToWorld(L,  0.28, 1.04, -0.14), -1);
      const leftHip   = clampLRT(localToWorld(L,  0.04, 1.04, -0.23), -1, -1);
      const backL     = clampLRT(localToWorld(L, -0.17, 1.03, -0.16), -1, -1);
      const backMid   = clampThreeLRT(localToWorld(L, -0.19, 1.03,  0.00), -1);
      const backR     = clampLRT(localToWorld(L, -0.16, 1.03,  0.17),  1, -1);
      const rightHip  = clampLRT(localToWorld(L,  0.10, 1.08,  0.24),  1, -1);
      const freeLL    = anchorWorld('free_low', L, F, 'L', -1);
      const flRaw = evalSplineKeys(u, [
        [0.00, tStart.hands['F.L']],
        [0.24, localToWorld(L, 0.29, 1.08, 0.02)],
        [0.44, leftFront],
        [0.54, leftHip],
        [0.60, backL],
        [0.67, backMid],
        [0.76, backR],
        [0.86, rightHip],
        [1.00, tEnd.hands['F.L']],
      ], 0.40);
      const flPos = (u < 0.44 || u >= 0.67) ? clampLRT(flRaw, 1, -1) : clampLRT(flRaw, -1, -1);
      hands['F.L'] = flPos;
      hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], smoother(clamp((u - 0.56) / 0.44, 0, 1)));
      if (u < 0.44) {
        hands['L.R'] = flPos;
        hands['L.L'] = clampSingleLRT(evalSplineKeys(u, [
          [0.00, tStart.hands['L.L']],
          [0.24, localToWorld(L, 0.22, 1.04, -0.22)],
          [0.44, leftFront],
        ], 0.40), 'L', -1);
        activeHolds = [{ pair: ['L.R', 'F.L'], pos: flPos, place: 'between_mid', grip: 'L_under_F' }];
      } else if (u < 0.67) {
        hands['L.L'] = flPos;
        hands['L.R'] = clampSingleLRT(evalSplineKeys(u, [
          [0.44, leftFront],
          [0.56, localToWorld(L, 0.10, 1.02, 0.24)],
          [0.67, backMid],
        ], 0.40), 'L', 1);
        activeHolds = [{ pair: ['L.L', 'F.L'], pos: flPos, place: 'L.L_waist_back', grip: 'L_under_F' }];
      } else {
        hands['L.R'] = flPos;
        hands['L.L'] = clampSingleLRT(evalSplineKeys(u, [
          [0.67, backMid],
          [0.79, localToWorld(L, -0.02, 1.00, -0.25)],
          [0.90, endSt.hands === 'LR+RL' ? V.lerp(freeLL, tEnd.hands['L.L'], 0.60) : freeLL],
          [1.00, tEnd.hands['L.L']],
        ], 0.40), 'L', -1);
        activeHolds = [{ pair: ['L.R', 'F.L'], pos: flPos, place: u < 0.85 ? 'L.C_lower_back' : 'between_mid', grip: 'L_under_F' }];
        if (endSt.hands === 'LR+RL' && V.len(V.sub(hands['L.L'], hands['F.R'])) < 0.032) {
          activeHolds.unshift({ pair: ['L.L', 'F.R'], pos: V.lerp(hands['L.L'], hands['F.R'], 0.5), place: 'between_mid', grip: 'L_under_F' });
        }
      }
      contacts = [];
    } else if (style === 'l_right_turn_behind_back_LR_to_RR') {
      // Authentic Behind-the-Back LR -> RR: front-left chest clearance through Beat 6 (+45°), then L.L wraps F.R around L's left waist to backMid (u=0.66, yaw=180°), where L.R receives F.R cleanly and unfolds -> RR!
      const frontLeft = clampLRT(localToWorld(L,  0.24, 1.05, -0.19), -1, 1);
      const leftHip   = clampLRT(localToWorld(L,  0.08, 1.04, -0.24), -1, 1);
      const backL     = clampLRT(localToWorld(L, -0.17, 1.03, -0.16), -1, 1);
      const backMid   = clampThreeLRT(localToWorld(L, -0.19, 1.03,  0.00), 1);
      const backR     = clampLRT(localToWorld(L, -0.16, 1.03,  0.16),  1, 1);
      const rightHip  = clampLRT(localToWorld(L,  0.08, 1.08,  0.24),  1, 1);
      const freeLL    = anchorWorld('free_low', L, F, 'L', -1);
      hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], smoother(clamp(u / 0.90, 0, 1)));
      const frRaw = evalSplineKeys(u, [
        [0.00, tStart.hands['F.R']],
        [0.26, frontLeft],
        [0.48, leftHip],
        [0.58, backL],
        [0.66, backMid],
        [0.77, backR],
        [0.88, rightHip],
        [1.00, tEnd.hands['F.R']],
      ], 0.40);
      const frPos = u < 0.66 ? clampLRT(frRaw, -1, 1) : clampLRT(frRaw, 1, 1);
      hands['F.R'] = frPos;
      if (u < 0.66) {
        hands['L.L'] = frPos;
        hands['L.R'] = clampSingleLRT(pushOutTorsoL(evalSplineKeys(u, [
          [0.00, tStart.hands['L.R']],
          [0.34, localToWorld(L,  0.02, 1.02, 0.26)],
          [0.53, localToWorld(L, -0.14, 1.02, 0.24)],
          [0.66, backMid],
        ], 0.40), 0.22), 'L', 1);
        activeHolds = [{ pair: ['L.L', 'F.R'], pos: frPos, place: 'L.L_waist_back', grip: 'L_under_F' }];
      } else {
        hands['L.R'] = frPos;
        hands['L.L'] = clampSingleLRT(evalSplineKeys(u, [
          [0.66, backMid],
          [0.78, localToWorld(L, -0.02, 1.00, -0.25)],
          [0.90, freeLL],
          [1.00, tEnd.hands['L.L']],
        ], 0.40), 'L', -1);
        activeHolds = [{ pair: ['L.R', 'F.R'], pos: frPos, place: u < 0.85 ? 'L.C_lower_back' : 'between_mid', grip: 'handshake' }];
      }
      contacts = [];
    } else if (style === 'l_right_turn_behind_back_LR_to_RR_270') {
      // IMG_0868: Behind-the-Back LR -> RR 270° CW into Open Slot synced to Beat-6 +45° & Beats 6&-7-8 Right-foot 225° pivot!
      const frontLeft = clampLRT(localToWorld(L,  0.24, 1.05, -0.19), -1, 1);
      const leftHip   = clampLRT(localToWorld(L,  0.08, 1.05, -0.24), -1, 1);
      const backL     = clampLRT(localToWorld(L, -0.18, 1.04, -0.17), -1, 1);
      const backMid   = clampThreeLRT(localToWorld(L, -0.19, 1.04,  0.02), 1);
      const rightHip  = clampLRT(localToWorld(L,  0.10, 1.10,  0.24),  1, 1);
      const freeLL    = anchorWorld('free_low', L, F, 'L', -1);
      hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], smoother(clamp(u / 0.90, 0, 1)));
      const frRaw = evalSplineKeys(u, [
        [0.00, tStart.hands['F.R']],
        [0.26, frontLeft],
        [0.48, leftHip],
        [0.59, backL],
        [0.69, backMid],
        [0.84, rightHip],
        [1.00, tEnd.hands['F.R']],
      ], 0.40);
      const frPos = u < 0.69 ? clampLRT(frRaw, -1, 1) : clampLRT(frRaw, 1, 1);
      hands['F.R'] = frPos;
      if (u < 0.69) {
        hands['L.L'] = frPos;
        hands['L.R'] = clampSingleLRT(pushOutTorsoL(evalSplineKeys(u, [
          [0.00, tStart.hands['L.R']],
          [0.36, localToWorld(L,  0.02, 1.03, 0.26)],
          [0.55, localToWorld(L, -0.14, 1.03, 0.24)],
          [0.69, backMid],
        ], 0.40), 0.22), 'L', 1);
        activeHolds = [{ pair: ['L.L', 'F.R'], pos: frPos, place: 'L.L_waist_back', grip: 'L_under_F' }];
      } else {
        hands['L.R'] = frPos;
        hands['L.L'] = clampSingleLRT(evalSplineKeys(u, [
          [0.69, backMid],
          [0.81, localToWorld(L, -0.02, 1.00, -0.25)],
          [0.92, freeLL],
          [1.00, tEnd.hands['L.L']],
        ], 0.40), 'L', -1);
        activeHolds = [{ pair: ['L.R', 'F.R'], pos: frPos, place: u < 0.85 ? 'L.C_lower_back' : 'between_mid', grip: 'handshake' }];
      }
      contacts = [];
    } else if (style === 'l_right_turn_behind_back_RR') {
      // Authentic Behind-the-Back RR -> RR: L.R guides F.R to L's front-left hip (Beat 6 +45° u=0.44) -> trails naturally on L's right side while F.R traces L's lower back -> L.R re-catches smoothly at backMid (u=0.68) & unfolds!
      const leftHip  = clampLRT(localToWorld(L,  0.27, 1.04, -0.13),  1, 1);
      const backL    = clampSingleLRT(localToWorld(L, -0.18, 1.03, -0.16), 'F', 1);
      const backMid  = clampLRT(localToWorld(L, -0.19, 1.03,  0.02),  1, 1);
      const backR    = clampLRT(localToWorld(L, -0.17, 1.03,  0.17),  1, 1);
      const rightHip = clampLRT(localToWorld(L,  0.09, 1.08,  0.24),  1, 1);
      const chestLL  = localToWorld(L, 0.24, 1.15, -0.17);
      const freeLR   = localToWorld(L, 0.04, 0.99,  0.25);
      hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], smoother(clamp(u / 0.90, 0, 1)));
      hands['L.L'] = evalSplineKeys(u, [
        [0.00, tStart.hands['L.L']],
        [0.34, chestLL],
        [0.78, chestLL],
        [1.00, tEnd.hands['L.L']],
      ], 0.40);
      const frRaw = pushOutTorsoL(evalSplineKeys(u, [
        [0.00, tStart.hands['F.R']],
        [0.44, leftHip],
        [0.57, backL],
        [0.68, backMid],
        [0.79, backR],
        [0.89, rightHip],
        [1.00, tEnd.hands['F.R']],
      ], 0.40), 0.195);
      if (u < 0.44) {
        const rrPos = clampLRT(frRaw, 1, 1);
        hands['L.R'] = rrPos; hands['F.R'] = rrPos;
        activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_low', grip: 'handshake' }];
        contacts = [];
      } else if (u < 0.68) {
        hands['F.R'] = clampSingleLRT(frRaw, 'F', 1);
        hands['L.R'] = clampSingleLRT(pushOutTorsoL(evalSplineKeys(u, [
          [0.44, leftHip],
          [0.55, freeLR],
          [0.68, backMid],
        ], 0.40), 0.21), 'L', 1);
        activeHolds = [];
        contacts = [{ hand: 'F.R', target: 'L.C_lower_back', pos: hands['F.R'] }];
      } else {
        const rrPos = clampLRT(frRaw, 1, 1);
        hands['L.R'] = rrPos; hands['F.R'] = rrPos;
        activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: u < 0.87 ? 'L.C_lower_back' : 'between_mid', grip: 'handshake' }];
        contacts = [];
      }
    } else if (style === 'l_right_turn_pizza_RR') {
      // Authentic Overhead Pizza Turn (RR -> RR): center-right chest prep (pLat=0.08 keeps HeadL >= 16cm & F.elbR clear of L.shL!) -> right-ear level -> brief just-over-head crown (+9.2cm) -> early right-ear descent (+0.18 Z)!
      const rrPos = evalLPizzaArc(tStart.hands['L.R'], tEnd.hands['L.R'], 1, 1, 0.08, 0.00, 0.050, 0.18, 0.00);
      hands['L.R'] = rrPos; hands['F.R'] = rrPos;
      hands['L.L'] = clampSingleLRT(evalLSpinFreeHand(L, tStart.hands['L.L'], tEnd.hands['L.L'], u, -1, 0.14, 0.94), 'L', -1);
      hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], smoother(clamp(u / 0.90, 0, 1)));
      applyLPizzaPole(1, 1, rrPos, 1.0);
      applyLSpinFreePole(-1, hands['L.L'], 1.0);
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: rrPos[1] > 1.66 ? 'L.head_above' : 'between_mid', grip: 'handshake' }];
      contacts = [];
    } else if (style === 'l_right_turn_pizza_LR') {
      // Authentic Overhead Pizza Turn (LR / LR+RL -> LR): low chest prep -> left-ear level -> brief just-over-head crown (+9.2cm) -> early left-ear descent (-0.19 Z); free L.R tucks into compact spin guard!
      const lrPos = evalLPizzaArc(tStart.hands['L.L'], tEnd.hands['L.L'], -1, 1, -0.15, 0.00, 0.062, -0.19);
      hands['L.L'] = lrPos; hands['F.R'] = lrPos;
      const relP = smoother(clamp((u - 0.06) / 0.34, 0, 1));
      hands['L.R'] = clampSingleLRT(evalLSpinFreeHand(L, tStart.hands['L.R'], tEnd.hands['L.R'], u, 1, 0.08, 0.94), 'L', 1);
      hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], relP);
      applyLPizzaPole(-1, 1, lrPos, 1.0);
      applyLSpinFreePole(1, hands['L.R'], smoothstep(clamp((u - 0.06) / 0.14, 0, 1)));
      activeHolds = [{ pair: ['L.L', 'F.R'], pos: lrPos, place: lrPos[1] > 1.66 ? 'L.head_above' : 'between_high', grip: 'L_under_F' }];
      if (startSt.hands === 'LR+RL' && u < 0.08 && V.len(V.sub(hands['L.R'], hands['F.L'])) < 0.032) {
        activeHolds.push({ pair: ['L.R', 'F.L'], pos: V.lerp(hands['L.R'], hands['F.L'], 0.5), place: 'between_mid', grip: 'L_under_F' });
      }
      contacts = [];
    } else if (style === 'l_right_turn_double_pizza_to_LL') {
      // Authentic Double Pizza (RR/LL or LL/RR -> LL):
      // Strict under-to-over ordering synced to Leader's Beat-6 (+45°) -> Beat-7 (+180°) single-Right-foot pivot:
      //  - RR/LL: R-R (top) lifts FIRST onto -0.095 Z crown; L-L (bottom) stays LOW until u=0.43 & climbs +0.21 Z AFTER Lyaw > 80° (zero Z-crossing & zero arm-arm clip!)
      //  - LL/RR: L-L (top) lifts FIRST along +0.15 Z (F.shL) corridor; R-R (bottom) stays cleanly on -Z (-0.04 -> -0.10 Z, F.shR) corridor -> bilateral crown (+9.4cm, >=19cm apart)!
      const rrTopStart = startSt.hands === 'RR/LL';
      const llLowPt    = clampLRT(localToWorld(L, 0.26, 0.98, -0.14), -1, -1);
      const llChestIn  = clampLRT(localToWorld(bL0_lrt, 0.25, 1.44,  0.12), -1, -1);
      const llEarIn    = clampLRT(localToWorld(bL0_lrt, rrTopStart ? 0.15 : 0.14, rrTopStart ? (lHeadTop_lrt - 0.02) : (lHeadTop_lrt + 0.02), rrTopStart ? 0.21 : 0.16), -1, -1);
      const llCrownIn  = clampLRT(localToWorld(bL0_lrt, 0.040, lHeadTop_lrt + 0.094, 0.125), -1, -1);
      const llCrownMid = clampLRT(localToWorld(bL0_lrt, 0.030, lHeadTop_lrt + 0.094, 0.105), -1, -1);
      const llCrownOut = clampLRT(localToWorld(bL0_lrt, 0.050, lHeadTop_lrt + 0.084,-0.025), -1, -1);
      const llEarOut   = clampLRT(localToWorld(bL0_lrt, 0.20,  lHeadTop_lrt - 0.105,-0.155), -1, -1);
      const llChestOut = clampLRT(localToWorld(bL0_lrt, 0.28,  1.30,                -0.060), -1, -1);
      const llKeys = rrTopStart ? [
        [0.00, tStart.hands['L.L']],
        [0.24, llLowPt],
        [0.43, llLowPt],
        [0.58, llEarIn],
        [0.67, llCrownMid],
        [0.75, llCrownOut],
        [0.83, llEarOut],
        [0.91, llChestOut],
        [1.00, tEnd.hands['L.L']],
      ] : [
        [0.00, tStart.hands['L.L']],
        [0.24, llChestIn],
        [0.40, llEarIn],
        [0.52, llCrownIn],
        [0.66, llCrownMid],
        [0.75, llCrownOut],
        [0.83, llEarOut],
        [0.91, llChestOut],
        [1.00, tEnd.hands['L.L']],
      ];
      const llRaw = evalSplineKeys(u, llKeys, 0.42);
      const llHighEnv = smoothstep(clamp((u - (rrTopStart ? 0.60 : 0.46)) / 0.08, 0, 1)) * (1 - smoothstep(clamp((u - 0.73) / 0.08, 0, 1)));
      const llMinY = llHighEnv > 0.01 ? (llRaw[1] + Math.max(0, (lHeadTop_lrt + 0.084) - llRaw[1]) * (llHighEnv * llHighEnv)) : 0;
      const llPos = clampLRT(llRaw, -1, -1, 0.628, llMinY);
      hands['L.L'] = llPos; hands['F.L'] = llPos;

      const rrChestIn  = clampLRT(localToWorld(bL0_lrt, rrTopStart ? 0.27 : 0.28, rrTopStart ? 1.48 : 1.18, rrTopStart ?  0.06 :  0.04), 1, 1);
      const rrEarIn    = clampLRT(localToWorld(bL0_lrt, rrTopStart ? 0.18 : 0.21, rrTopStart ? (lHeadTop_lrt + 0.04) : (lHeadTop_lrt + 0.03), rrTopStart ? -0.02 :  0.02), 1, 1);
      const rrCrownIn  = clampLRT(localToWorld(bL0_lrt, 0.055, lHeadTop_lrt + 0.096, -0.098), 1, 1);
      const rrCrownMid = clampLRT(localToWorld(bL0_lrt, 0.030, lHeadTop_lrt + 0.094, -0.095), 1, 1);
      const rrRelPt    = clampLRT(localToWorld(bL0_lrt, 0.13,  lHeadTop_lrt + 0.025, -0.145), 1, 1);
      if (u < 0.72) {
        const rrKeys = rrTopStart ? [
          [0.00, tStart.hands['L.R']],
          [0.24, rrChestIn],
          [0.41, rrEarIn],
          [0.52, rrCrownIn],
          [0.64, rrCrownMid],
          [0.72, rrRelPt],
        ] : [
          [0.00, tStart.hands['L.R']],
          [0.24, rrChestIn],
          [0.41, rrEarIn],
          [0.52, rrCrownIn],
          [0.64, rrCrownMid],
          [0.72, rrRelPt],
        ];
        const rrRaw = evalSplineKeys(u, rrKeys, 0.42);
        const rrHighEnv = smoothstep(clamp((u - 0.48) / 0.07, 0, 1)) * (1 - smoothstep(clamp((u - 0.65) / 0.07, 0, 1)));
        const rrMinY = rrHighEnv > 0.01 ? (rrRaw[1] + Math.max(0, (lHeadTop_lrt + 0.084) - rrRaw[1]) * (rrHighEnv * rrHighEnv)) : 0;
        const rrPos = clampLRT(rrRaw, 1, 1, 0.628, rrMinY);
        hands['L.R'] = rrPos; hands['F.R'] = rrPos;
        activeHolds = [
          { pair: ['L.R', 'F.R'], pos: rrPos, place: rrPos[1] > 1.66 ? 'L.head_above' : 'between_high', grip: 'handshake' },
          { pair: ['L.L', 'F.L'], pos: llPos, place: llPos[1] > 1.66 ? 'L.head_above' : 'between_high', grip: 'L_under_F' },
        ];
      } else {
        // R-R releases cleanly at L's exiting right ear: L.R drops cleanly on L's front-right side UNDER L-L; F.R glides down her own -Z lane!
        hands['L.R'] = clampSingleLRT(evalSplineKeys(u, [
          [0.72, rrRelPt],
          [0.81, localToWorld(L, 0.24, 1.30, 0.16)],
          [0.90, localToWorld(L, 0.22, 1.00, 0.18)],
          [1.00, tEnd.hands['L.R']],
        ], 0.40), 'L', 1);
        hands['F.R'] = clampSingleLRT(evalSplineKeys(u, [
          [0.72, rrRelPt],
          [0.83, localToWorld(bL0_lrt, 0.25, 1.38, -0.22)],
          [0.93, tEnd.hands['F.R']],
          [1.00, tEnd.hands['F.R']],
        ], 0.40), 'F', 1);
        activeHolds = [{ pair: ['L.L', 'F.L'], pos: llPos, place: llPos[1] > 1.66 ? 'L.head_above' : 'between_high', grip: 'L_under_F' }];
      }
      // Smooth C2 low spin-free -> overhead Pizza pole on BOTH L.L and L.R synced to their staggered ascent!
      const wLLHiD = smoothstep(clamp((u - (rrTopStart ? 0.46 : 0.34)) / 0.16, 0, 1));
      const ovLLHiD = computeLeaderOverheadPizzaPole(L, F, dipL_lrt, -1, llPos, 1.0);
      const ovLLLoD = computeLeaderSpinFreePole(L, F, dipL_lrt, -1, llPos, 1.0);
      const dirLLUp = V.norm(V.add(V.mul(L.right, -0.68), V.add(V.mul(L.fwd, -0.58), [0, 0.34, 0])));
      const wLLUpEarly = rrTopStart ? 0 : (smoothstep(clamp((u - 0.12) / 0.14, 0, 1)) * (1 - wLLHiD));
      const wHiLD = ovLLHiD ? (ovLLHiD.weight * wLLHiD) : 0;
      const wLoLD = Math.max(0, (1 - wLLHiD - wLLUpEarly)) * 0.92;
      if (wHiLD + wLoLD + wLLUpEarly > 0.02) {
        let dSum = V.add(V.mul(ovLLLoD.dir, wLoLD), V.mul(dirLLUp, wLLUpEarly));
        if (ovLLHiD) dSum = V.add(dSum, V.mul(ovLLHiD.dir, wHiLD));
        armPoleOverrides = { ...(armPoleOverrides || {}), 'L.L': { dir: V.norm(dSum), weight: Math.min(1.0, wHiLD + wLoLD + wLLUpEarly) } };
      }
      const ovFLD = computeFollowerPizzaSupportPole(F, -1, llPos, rrTopStart ? wLLHiD : 1.0);
      if (ovFLD) armPoleOverrides = { ...(armPoleOverrides || {}), 'F.L': ovFLD };
      const wFreeRR = smoothstep(clamp((u - 0.70) / 0.16, 0, 1));
      const wRRUpD  = (rrTopStart ? 1.0 : smoothstep(clamp((u - 0.14) / 0.16, 0, 1))) * (1 - wFreeRR);
      const ovRRHiD = computeLeaderOverheadPizzaPole(L, F, dipL_lrt, 1, hands['L.R'], 1.0);
      const ovRRLoD = computeLeaderSpinFreePole(L, F, dipL_lrt, 1, hands['L.R'], 1.0);
      const wHiRD = ovRRHiD ? (ovRRHiD.weight * wRRUpD) : 0;
      const wLoRD = (1 - wRRUpD) * 0.94;
      if (wHiRD + wLoRD > 0.02) {
        const dBlendRD = V.norm(V.add(V.mul(ovRRLoD.dir, wLoRD), ovRRHiD ? V.mul(ovRRHiD.dir, wHiRD) : [0, 0, 0]));
        armPoleOverrides = { ...(armPoleOverrides || {}), 'L.R': { dir: dBlendRD, weight: Math.min(1.0, wHiRD + wLoRD) } };
      }
      const ovFRD = computeFollowerPizzaSupportPole(F, 1, hands['F.R'], 1 - wFreeRR);
      if (ovFRD) armPoleOverrides = { ...(armPoleOverrides || {}), 'F.R': ovFRD };
      contacts = [];
    } else if (style === 'l_right_turn_pizza_slide') {
      // Authentic Pizza Shoulder Slide (LR -> RR): L.L lifts F.R cleanly onto top of L's left shoulder at Beat 6 +45° (u=0.44) -> pulls down-left clear of F.R's arm & L's chest
      // while F.R glides cleanly outside L's upper back -> L.R catches cleanly at u=0.81 -> RR!
      const lPizzaHigh = clampLRT(localToWorld(L,  0.12, 1.46, -0.26), -1, 1);
      const lLSh       = clampSingleLRT(localToWorld(L,  0.07, 1.44, -0.21), 'F', 1);
      const lBack      = clampSingleLRT(pushOutTorsoL(localToWorld(L, -0.21, 1.37,  0.04), 0.21), 'F', 1);
      const catchRR    = clampLRT(localToWorld(F,  0.32, 1.00,  0.16),  1, 1);
      const rWait      = localToWorld(L, 0.23, 0.99, 0.15);
      const freeLL     = anchorWorld('free_low', L, F, 'L', -1);
      hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], smoother(clamp(u / 0.90, 0, 1)));
      const frRaw = evalSplineKeys(u, [
        [0.00, tStart.hands['F.R']],
        [0.44, lPizzaHigh],
        [0.56, lLSh],
        [0.67, lBack],
        [0.81, catchRR],
        [1.00, tEnd.hands['F.R']],
      ], 0.40);
      if (u < 0.44) {
        const pos = clampLRT(frRaw, -1, 1);
        hands['L.L'] = pos; hands['F.R'] = pos;
        hands['L.R'] = clampSingleLRT(evalSplineKeys(u, [[0.00, tStart.hands['L.R']], [0.44, rWait]], 0.40), 'L', 1);
        activeHolds = [{ pair: ['L.L', 'F.R'], pos, place: 'L.L_shoulder_front', grip: 'L_under_F' }];
        contacts = [];
      } else if (u < 0.81) {
        hands['L.L'] = clampSingleLRT(evalSplineKeys(u, [
          [0.44, lPizzaHigh],
          [0.54, localToWorld(L, 0.26, 1.15, -0.24)],
          [0.68, localToWorld(L, 0.24, 1.00, -0.19)],
          [0.81, freeLL],
        ], 0.40), 'L', -1);
        hands['F.R'] = clampSingleLRT(pushOutTorsoL(frRaw, 0.20), 'F', 1);
        hands['L.R'] = clampSingleLRT(evalSplineKeys(u, [
          [0.44, rWait],
          [0.64, localToWorld(L, 0.23, 0.98, 0.14)],
          [0.81, catchRR],
        ], 0.40), 'L', 1);
        activeHolds = [];
        contacts = (u >= 0.48 && u <= 0.72) ? [{ hand: 'F.R', target: 'L.L_shoulder_front', pos: hands['F.R'] }] : [];
      } else {
        const rrPos = clampLRT(frRaw, 1, 1);
        hands['L.R'] = rrPos; hands['F.R'] = rrPos;
        hands['L.L'] = V.lerp(freeLL, tEnd.hands['L.L'], smoother((u - 0.81) / 0.19));
        activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_mid', grip: 'handshake' }];
        contacts = [];
      }
      // C2 continuous placement -> spin-free elbow pole on L.L (keeps L.elbL cleanly down-left at -Z, >=30cm away from F.torso!)
      const wPlaceSL = smoothstep(clamp((u - 0.10) / 0.16, 0, 1)) * (1 - smoothstep(clamp((u - 0.40) / 0.16, 0, 1)));
      const wFreeSL  = smoothstep(clamp((u - 0.40) / 0.16, 0, 1)) * (1 - smoothstep(clamp((u - 0.82) / 0.12, 0, 1)));
      const dirPlaceSL = V.norm(V.add(V.mul(L.right, -0.56), V.add(V.mul(L.fwd, -0.56), [0, -0.58, 0])));
      const ovFreeSL = computeLeaderSpinFreePole(L, F, dipL_lrt, -1, hands['L.L'], 1.0);
      if (wPlaceSL + wFreeSL > 0.02) {
        const dBlendSL = V.norm(V.add(V.mul(dirPlaceSL, wPlaceSL), V.mul(ovFreeSL.dir, wFreeSL)));
        armPoleOverrides = { ...(armPoleOverrides || {}), 'L.L': { dir: dBlendSL, weight: Math.min(1.0, wPlaceSL + wFreeSL) } };
      }
      const wFreeSR = smoothstep(clamp(u / 0.20, 0, 1)) * (1 - smoothstep(clamp((u - 0.70) / 0.12, 0, 1)));
      applyLSpinFreePole(1, hands['L.R'], wFreeSR);
      const ovFRSL = computeFollowerPizzaSupportPole(F, 1, hands['F.R'], 1 - smoothstep(clamp((u - 0.38) / 0.14, 0, 1)));
      if (ovFRSL) armPoleOverrides = { ...(armPoleOverrides || {}), 'F.R': ovFRSL };
    }
  } else if (style === 'l_rt_pizza_LL_shoulder_drop_RR') {
    // Beat 5-6 (u=0..0.44): L turns +45° CW bringing L's LEFT shoulder forward toward F;
    //   L.R guides F.R strictly IN FRONT of L's chest onto L.Lsh & RELEASES at u=0.44!
    //   L.L-F.L stays STRICTLY BELOW R-R (y≈0.94m) until AFTER u=0.44 (zero arm-through-arm crossing!).
    // Beat 6.5-7.5 (u=0.44..0.88): ONLY AFTER L.R releases, L.L-F.L lifts high onto F.shL's crown corridor (+0.165, >=18cm clear of L.head & L.neck!) while L spins +360° CW
    //   and F.R glides smoothly off L's left shoulder across L's upper back -> LL (or optional re-catch LL/RR / RR/LL)!
    const dipLNow = computeDancerDip(L, feetL), dipFNow = computeDancerDip(F, feetF);
    const lHeadTop = 1.630 + 0.112 + dipLNow * 0.72 + Math.max(feetL.heelLiftL || 0, feetL.heelLiftR || 0) * 1.15;
    const bL0_1021 = dancerBasis(L.pos, baseYawL);
    const clampPair1021 = (rawPt, lSide, fSide, maxR = 0.628, minY = 0) => clampHandPairClavicle(L, F, dipLNow, dipFNow, rawPt, lSide, fSide, maxR, minY, 0.030);
    const clampSingle1021 = (rawPt, who, sideSign, maxR = 0.618) => clampHandSingleClavicle(L, F, dipLNow, dipFNow, rawPt, who, sideSign, maxR, 0.030);

    const lLSh   = clampPair1021(localToWorld(L,  0.11, 1.44, -0.18), 1, 1);
    const lBackL = clampSingle1021(localToWorld(L, -0.20, 1.40, -0.13), 'F', 1);
    const lBackR = clampSingle1021(localToWorld(L, -0.20, 1.34,  0.15), 'F', 1);
    const relMid = clampSingle1021(localToWorld(L,  0.26, 1.16,  0.10), 'L', 1);
    const lTuckR = clampSingle1021(localToWorld(L,  0.23, 1.01,  0.15), 'L', 1); // Compact spin guard clear of BOTH L's chest & F's torso!

    // Strict under-to-over ordering: L.L stays low in front of L while R-R lands on top of L.Lsh -> rises up +0.21 Z ear corridor
    // -> brief just-over-skull crown (+9.2cm, u≈0.58..0.75) -> peels around L's own LEFT ear (-0.19 Z) for early descent!
    const llLowPt    = clampPair1021(localToWorld(L, 0.25,  0.96,            -0.14), -1, -1);
    const llEarIn    = clampPair1021(localToWorld(bL0_1021, 0.16,  lHeadTop - 0.02,  0.21), -1, -1);
    const llCrownMid = clampPair1021(localToWorld(bL0_1021, 0.035, lHeadTop + 0.092, 0.055), -1, -1);
    const llCrownOut = clampPair1021(localToWorld(bL0_1021, 0.045, lHeadTop + 0.084,-0.025), -1, -1);
    const llEarOut   = clampPair1021(localToWorld(bL0_1021, 0.20,  lHeadTop - 0.105,-0.145), -1, -1);
    const llChestOut = clampPair1021(localToWorld(bL0_1021, 0.28,  1.30, -0.055), -1, -1);
    const llRaw = evalSplineKeys(u, [
      [0.00, tStart.hands['L.L']],
      [0.22, llLowPt],
      [0.36, llLowPt],
      [0.54, llEarIn],
      [0.65, llCrownMid],
      [0.75, llCrownOut],
      [0.83, llEarOut],
      [0.91, llChestOut],
      [1.00, tEnd.hands['L.L']],
    ], 0.42);
    const highW = smoothstep(clamp((u - 0.56) / 0.08, 0, 1)) * (1 - smoothstep(clamp((u - 0.74) / 0.08, 0, 1)));
    const minY = highW > 0.01 ? (llRaw[1] + Math.max(0, (lHeadTop + 0.084) - llRaw[1]) * (highW * highW)) : 0;
    const llPos = clampPair1021(llRaw, -1, -1, 0.628, minY);
    hands['L.L'] = llPos; hands['F.L'] = llPos;

    const reCatchRR = endSt.hands === 'RR/LL' || endSt.hands === 'LL/RR';
    if (u < 0.44) {
      const chestClear = clampPair1021(localToWorld(L, 0.32, 1.36, -0.04), 1, 1); // Strictly IN FRONT of L's chest!
      const rrPos = clampPair1021(evalSplineKeys(u, [
        [0.00, tStart.hands['L.R']],
        [0.08, tStart.hands['L.R']],
        [0.24, chestClear],
        [0.40, lLSh],
        [0.44, lLSh],
      ], 0.42), 1, 1);
      hands['L.R'] = rrPos; hands['F.R'] = rrPos;
      activeHolds = [
        { pair: ['L.L', 'F.L'], pos: llPos, place: 'between_low', grip: 'L_under_F' },
        { pair: ['L.R', 'F.R'], pos: rrPos, place: u > 0.30 ? 'L.L_shoulder_front' : 'between_mid', grip: 'handshake' },
      ];
      contacts = u > 0.34 ? [{ hand: 'F.R', target: 'L.L_shoulder_front', pos: rrPos }] : [];
    } else {
      // Smooth continuous C1 release & upper-back slide across u=0.44..1.00 (L.R tucks low-inward clear of F.torso & F.R!)
      const rawSlideOut = V.lerp(lBackR, tEnd.hands['F.R'], 0.55);
      const fSlideOut = clampSingle1021(reCatchRR ? rawSlideOut : pushOutTorsoXZ(L, rawSlideOut, 0.26), 'F', 1);
      const lRRecatchArc = clampSingle1021(localToWorld(L, 0.27, 1.07, 0.17), 'L', 1);
      hands['L.R'] = clampSingle1021(evalSplineKeys(u, endSt.hands === 'RR/LL' ? [
        [0.44, lLSh],
        [0.57, relMid],
        [0.74, lTuckR],
        [0.86, lRRecatchArc],
        [0.95, tEnd.hands['L.R']],
        [1.00, tEnd.hands['L.R']],
      ] : [
        [0.44, lLSh],
        [0.57, relMid],
        [0.74, lTuckR],
        [0.92, tEnd.hands['L.R']],
        [1.00, tEnd.hands['L.R']],
      ], 0.40), 'L', 1);
      hands['F.R'] = clampSingle1021(evalSplineKeys(u, [
        [0.44, lLSh],
        [0.58, lBackL],
        [0.72, lBackR],
        [0.84, fSlideOut],
        [0.94, tEnd.hands['F.R']],
        [1.00, tEnd.hands['F.R']],
      ], 0.40), 'F', 1);
      activeHolds = [{ pair: ['L.L', 'F.L'], pos: llPos, place: (u > 0.56 && u < 0.78) ? 'L.head_above' : 'between_mid', grip: 'L_under_F' }];
      if (reCatchRR && u > 0.86 && V.len(V.sub(hands['L.R'], hands['F.R'])) < 0.032) {
        activeHolds.push({ pair: ['L.R', 'F.R'], pos: V.lerp(hands['L.R'], hands['F.R'], 0.5), place: 'between_mid', grip: 'handshake' });
      }
      contacts = u < 0.72 ? [{ hand: 'F.R', target: 'L.L_shoulder_front', pos: hands['F.R'] }] : [];
    }
    // C2 continuous blend between placement pole & spin-free pole on L.R + smooth spin-free -> overhead Pizza pole on L.L!
    const wLRPole = smoothstep(clamp((u - 0.08) / 0.12, 0, 1)) * (1 - smoothstep(clamp((u - 0.40) / 0.18, 0, 1)));
    const wLRFree = smoothstep(clamp((u - 0.42) / 0.18, 0, 1)) * (1 - smoothstep(clamp((u - 0.88) / 0.10, 0, 1)));
    const dirPlaceR1021 = V.norm(V.add(V.mul(L.fwd, 1.0), V.add([0, -0.35, 0], V.mul(L.right, 0.55))));
    const ovFreeR1021 = computeLeaderSpinFreePole(L, F, dipLNow, 1, hands['L.R'], 1.0);
    if (wLRPole + wLRFree > 0.02) {
      const dBlendR = V.norm(V.add(V.mul(dirPlaceR1021, wLRPole), V.mul(ovFreeR1021.dir, wLRFree)));
      armPoleOverrides = { ...(armPoleOverrides || {}), 'L.R': { dir: dBlendR, weight: Math.min(1.0, wLRPole + wLRFree) } };
    }
    const wOv1021 = smoothstep(clamp((u - 0.36) / 0.18, 0, 1));
    const ovLLHi = computeLeaderOverheadPizzaPole(L, F, dipLNow, -1, llPos, 1.0);
    const ovLLLo = computeLeaderSpinFreePole(L, F, dipLNow, -1, llPos, 1.0);
    const wHiL = ovLLHi ? (ovLLHi.weight * wOv1021) : 0;
    const wLoL = (1 - wOv1021) * 0.92;
    if (wHiL + wLoL > 0.02) {
      const dBlendL = V.norm(V.add(V.mul(ovLLLo.dir, wLoL), ovLLHi ? V.mul(ovLLHi.dir, wHiL) : [0, 0, 0]));
      armPoleOverrides = { ...(armPoleOverrides || {}), 'L.L': { dir: dBlendL, weight: Math.min(1.0, wHiL + wLoL) } };
    }
    const ovFL1021 = computeFollowerPizzaSupportPole(F, -1, llPos, wOv1021);
    if (ovFL1021) armPoleOverrides = { ...(armPoleOverrides || {}), 'F.L': ovFL1021 };
  } else if (style === 'l_lt_crossed_RR_over_LL_shoulder_slide') {
    // Mirror Left-Turn version of Pizza on Shoulder:
    // Beat 5-6 (u=0..0.46): L steps forward-left & rotates -45° CCW bringing L's RIGHT shoulder forward toward F;
    //   L.L guides F.L strictly IN FRONT of L's chest onto top of L.Rsh & RELEASES at u=0.46 (tucking compactly clear of L's chest & F's torso!).
    //   L.R-F.R stays LOW until u=0.38, then lifts up -0.21 Z ear lane -> brief just-over-skull crown (+9.4cm) -> peels around L's own RIGHT ear (+0.19 Z)!
    const dipLNow = computeDancerDip(L, feetL), dipFNow = computeDancerDip(F, feetF);
    const lHeadTop = 1.630 + 0.112 + dipLNow * 0.72 + Math.max(feetL.heelLiftL || 0, feetL.heelLiftR || 0) * 1.15;
    const bL0_lt = dancerBasis(L.pos, baseYawL);
    const clampPairLT = (rawPt, lSide, fSide, maxR = 0.628, minY = 0) => clampHandPairClavicle(L, F, dipLNow, dipFNow, rawPt, lSide, fSide, maxR, minY, 0.030);
    const clampSingleLT = (rawPt, who, sideSign, maxR = 0.618) => clampHandSingleClavicle(L, F, dipLNow, dipFNow, rawPt, who, sideSign, maxR, 0.030);

    const lRSh   = clampPairLT(localToWorld(L,  0.11, 1.44,  0.18), -1, -1);
    const lBackR = clampSingleLT(localToWorld(L, -0.20, 1.40,  0.13), 'F', -1);
    const lBackL = clampSingleLT(localToWorld(L, -0.20, 1.34, -0.15), 'F', -1);
    const relMid = clampSingleLT(localToWorld(L,  0.26, 1.16, -0.10), 'L', -1);
    const lTuckL = clampSingleLT(localToWorld(L,  0.23, 1.01, -0.15), 'L', -1); // Compact spin guard clear of BOTH L's chest & F's torso!

    // Strict under-to-over ordering: L.R stays low while L-L lands on top of L.Rsh -> rises up -0.21 Z ear corridor
    // -> brief just-over-skull crown (+9.4cm) -> peels around L's own RIGHT ear (+0.19 Z) for early descent!
    const rrLowPt    = clampPairLT(localToWorld(L, 0.25,  0.96,             0.14), 1, 1);
    const rrEarIn    = clampPairLT(localToWorld(bL0_lt, 0.16,  lHeadTop - 0.02, -0.21), 1, 1);
    const rrCrownMid = clampPairLT(localToWorld(bL0_lt, 0.030, lHeadTop + 0.094,-0.060), 1, 1);
    const rrCrownOut = clampPairLT(localToWorld(bL0_lt, 0.045, lHeadTop + 0.086, 0.025), 1, 1);
    const rrEarOut   = clampPairLT(localToWorld(bL0_lt, 0.19,  lHeadTop - 0.105, 0.195), 1, 1);
    const rrChestOut = clampPairLT(localToWorld(bL0_lt, 0.28,  1.30,             0.10), 1, 1);
    const rrRaw = evalSplineKeys(u, [
      [0.00, tStart.hands['L.R']],
      [0.22, rrLowPt],
      [0.38, rrLowPt],
      [0.55, rrEarIn],
      [0.66, rrCrownMid],
      [0.76, rrCrownOut],
      [0.84, rrEarOut],
      [0.92, rrChestOut],
      [1.00, tEnd.hands['L.R']],
    ], 0.42);
    const highW = smoothstep(clamp((u - 0.57) / 0.08, 0, 1)) * (1 - smoothstep(clamp((u - 0.75) / 0.08, 0, 1)));
    const minY = highW > 0.01 ? (rrRaw[1] + Math.max(0, (lHeadTop + 0.086) - rrRaw[1]) * (highW * highW)) : 0;
    const rrPos = clampPairLT(rrRaw, 1, 1, 0.628, minY);
    hands['L.R'] = rrPos; hands['F.R'] = rrPos;

    const reCatchLL = endSt.hands === 'RR/LL';
    if (u < 0.46) {
      const chestClear = clampPairLT(localToWorld(L, 0.32, 1.36, 0.04), -1, -1); // Strictly IN FRONT of L's chest!
      const llPos = clampPairLT(evalSplineKeys(u, [
        [0.00, tStart.hands['L.L']],
        [0.08, tStart.hands['L.L']],
        [0.24, chestClear],
        [0.42, lRSh],
        [0.46, lRSh],
      ], 0.42), -1, -1);
      hands['L.L'] = llPos; hands['F.L'] = llPos;
      activeHolds = [
        { pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_low', grip: 'handshake' },
        { pair: ['L.L', 'F.L'], pos: llPos, place: u > 0.32 ? 'L.R_shoulder_front' : 'between_mid', grip: 'L_under_F' },
      ];
      contacts = u > 0.36 ? [{ hand: 'F.L', target: 'L.R_shoulder_front', pos: llPos }] : [];
    } else {
      const fSlideOut = clampSingleLT(V.lerp(lBackL, tEnd.hands['F.L'], 0.55), 'F', -1);
      hands['L.L'] = clampSingleLT(evalSplineKeys(u, [
        [0.46, lRSh],
        [0.59, relMid],
        [0.75, lTuckL],
        [0.92, tEnd.hands['L.L']],
        [1.00, tEnd.hands['L.L']],
      ], 0.40), 'L', -1);
      hands['F.L'] = clampSingleLT(evalSplineKeys(u, [
        [0.46, lRSh],
        [0.60, lBackR],
        [0.74, lBackL],
        [0.85, fSlideOut],
        [0.94, tEnd.hands['F.L']],
        [1.00, tEnd.hands['F.L']],
      ], 0.40), 'F', -1);
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: (u > 0.57 && u < 0.79) ? 'L.head_above' : 'between_mid', grip: 'handshake' }];
      if (reCatchLL && u > 0.86 && V.len(V.sub(hands['L.L'], hands['F.L'])) < 0.032) {
        activeHolds.push({ pair: ['L.L', 'F.L'], pos: V.lerp(hands['L.L'], hands['F.L'], 0.5), place: 'between_mid', grip: 'L_under_F' });
      }
      contacts = u < 0.74 ? [{ hand: 'F.L', target: 'L.R_shoulder_front', pos: hands['F.L'] }] : [];
    }
    const wLLPole = smoothstep(clamp((u - 0.08) / 0.12, 0, 1)) * (1 - smoothstep(clamp((u - 0.42) / 0.18, 0, 1)));
    const wLLFree = smoothstep(clamp((u - 0.44) / 0.18, 0, 1)) * (1 - smoothstep(clamp((u - 0.88) / 0.10, 0, 1)));
    const dirPlaceLLT = V.norm(V.add(V.mul(L.fwd, 1.0), V.add([0, -0.35, 0], V.mul(L.right, -0.55))));
    const ovFreeLLT = computeLeaderSpinFreePole(L, F, dipLNow, -1, hands['L.L'], 1.0);
    if (wLLPole + wLLFree > 0.02) {
      const dBlendL = V.norm(V.add(V.mul(dirPlaceLLT, wLLPole), V.mul(ovFreeLLT.dir, wLLFree)));
      armPoleOverrides = { ...(armPoleOverrides || {}), 'L.L': { dir: dBlendL, weight: Math.min(1.0, wLLPole + wLLFree) } };
    }
    const wOvLT = smoothstep(clamp((u - 0.36) / 0.18, 0, 1));
    const ovRRHi = computeLeaderOverheadPizzaPole(L, F, dipLNow, 1, rrPos, 1.0);
    const ovRRLo = computeLeaderSpinFreePole(L, F, dipLNow, 1, rrPos, 1.0);
    const wHiR = ovRRHi ? (ovRRHi.weight * wOvLT) : 0;
    const wLoR = (1 - wOvLT) * 0.92;
    if (wHiR + wLoR > 0.02) {
      const dBlendR = V.norm(V.add(V.mul(ovRRLo.dir, wLoR), ovRRHi ? V.mul(ovRRHi.dir, wHiR) : [0, 0, 0]));
      armPoleOverrides = { ...(armPoleOverrides || {}), 'L.R': { dir: dBlendR, weight: Math.min(1.0, wHiR + wLoR) } };
    }
    const ovFRLT = computeFollowerPizzaSupportPole(F, 1, rrPos, wOvLT);
    if (ovFRLT) armPoleOverrides = { ...(armPoleOverrides || {}), 'F.R': ovFRLT };
  } else if (style === 'l_rt_pizza_Lsh_to_free') {
    // Bar 1 (567) Leader Right Turn · Pizza on Left Shoulder -> Free (supports RR or RL):
    // Beats 5-6 (u=0..0.44): L rotates +45° CW bringing L's LEFT shoulder toward F while L.R guides F's hand strictly IN FRONT of L's chest onto L.Lsh & releases!
    // Beats 6.5-7.5 (u=0.44..0.88): L finishes +360° CW turn while L.R sweeps smoothly down/outward & F's hand glides cleanly across L's shoulders into hands-free Open!
    const isRLStart = startSt.hands === 'RL';
    const fConnKey = isRLStart ? 'F.L' : 'F.R';
    const fIdleKey = isRLStart ? 'F.R' : 'F.L';
    const fConnSide = isRLStart ? -1 : 1;
    const dipLNow = computeDancerDip(L, feetL), dipFNow = computeDancerDip(F, feetF);
    const shLR = localToWorld(L, 0, 1.375 + dipLNow * 0.85, 0.195);
    const shFConn = localToWorld(F, 0, 1.355 + dipFNow * 0.85, fConnSide * 0.168);
    const clampPairPZ = (rawPt, maxR = 0.622) => clampHandPairSimple(shLR, shFConn, rawPt, maxR, 0.032);
    const clampSingleF = (rawPt, maxR = 0.614) => clampHandSingleSimple(shFConn, rawPt, maxR, 0.032);
    const clampSingleL = (rawPt, maxR = 0.616) => clampHandSingleSimple(shLR, rawPt, maxR, 0.032);
    const chestClear = clampPairPZ(localToWorld(L, 0.34, 1.40, -0.02));
    const lLSh = clampPairPZ(localToWorld(L, 0.11, 1.44, -0.18));
    const lBackL = clampSingleF(localToWorld(L, -0.20, 1.40, -0.13));
    const lBackR = clampSingleF(localToWorld(L, -0.20, 1.34,  0.15));
    const relMid = clampSingleL(localToWorld(L, 0.26, 1.16, 0.10));
    const lTuckR = clampSingleL(localToWorld(L, 0.23, 1.01, 0.15));

    // Idle L.L tucks into compact spin guard clear of BOTH L's chest & F's torso; idle F hand settles gently
    const pIdle = smoother(clamp(u / 0.85, 0, 1));
    hands['L.L'] = evalLSpinFreeHand(L, tStart.hands['L.L'], tEnd.hands['L.L'], u, -1);
    hands[fIdleKey] = V.lerp(tStart.hands[fIdleKey], tEnd.hands[fIdleKey], pIdle);

    if (u < 0.44) {
      const pt = clampPairPZ(evalSplineKeys(u, [
        [0.00, tStart.hands['L.R']],
        [0.06, tStart.hands['L.R']],
        [0.23, chestClear],
        [0.40, lLSh],
        [0.44, lLSh],
      ], 0.42));
      hands['L.R'] = pt;
      hands[fConnKey] = pt;
      activeHolds = [{ pair: ['L.R', fConnKey], pos: pt, place: u > 0.30 ? 'L.L_shoulder_front' : 'between_high', grip: isRLStart ? 'L_under_F' : 'handshake' }];
      contacts = u > 0.34 ? [{ hand: fConnKey, target: 'L.L_shoulder_front', pos: pt }] : [];
    } else {
      // Smooth continuous C1 release & shoulder slide across u=0.44..1.00 (L.R tucks clear of L's chest, F.torso & F.R!)
      const fSlideOut = clampSingleF(V.lerp(lBackR, tEnd.hands[fConnKey], 0.56));
      hands['L.R'] = clampSingleL(evalSplineKeys(u, [
        [0.44, lLSh],
        [0.58, relMid],
        [0.75, lTuckR],
        [0.92, tEnd.hands['L.R']],
        [1.00, tEnd.hands['L.R']],
      ], 0.40));
      hands[fConnKey] = clampSingleF(evalSplineKeys(u, [
        [0.44, lLSh],
        [0.59, lBackL],
        [0.74, lBackR],
        [0.86, fSlideOut],
        [0.95, tEnd.hands[fConnKey]],
        [1.00, tEnd.hands[fConnKey]],
      ], 0.40));
      activeHolds = [];
      contacts = u < 0.72 ? [{ hand: fConnKey, target: 'L.L_shoulder_front', pos: hands[fConnKey] }] : [];
    }
    // C2 continuous blend between placement pole & compact spin-free pole on L.R (zero switch spike!) + spin-free pole on idle L.L!
    const wLRPole = smoothstep(clamp((u - 0.06) / 0.12, 0, 1)) * (1 - smoothstep(clamp((u - 0.40) / 0.18, 0, 1)));
    const wLRFree = smoothstep(clamp((u - 0.42) / 0.18, 0, 1)) * (1 - smoothstep(clamp((u - 0.88) / 0.10, 0, 1)));
    const dirPlaceR = V.norm(V.add(V.mul(L.fwd, 1.0), V.add([0, -0.32, 0], V.mul(L.right, 0.58))));
    const ovFreeR = computeLeaderSpinFreePole(L, F, dipLNow, 1, hands['L.R'], 1.0);
    if (wLRPole + wLRFree > 0.02) {
      const dBlend = V.norm(V.add(V.mul(dirPlaceR, wLRPole), V.mul(ovFreeR.dir, wLRFree)));
      armPoleOverrides = { ...(armPoleOverrides || {}), 'L.R': { dir: dBlend, weight: Math.min(1.0, wLRPole + wLRFree) } };
    }
    const ovFreeL3255 = computeLeaderSpinFreePole(L, F, dipLNow, -1, hands['L.L'], 1.0);
    if (ovFreeL3255) armPoleOverrides = { ...(armPoleOverrides || {}), 'L.L': ovFreeL3255 };
  } else if (style === 'l_rt_pizza_half_to_shadow_rev') {
    // Bar 3 (567): Leader Pizza Hand Right Turn Half Turn (+180° CW) into Reverse Shadow (RR@L.Rsh):
    // L releases bottom L.L-F.L on Beat 5-6 while pivoting +180° CW underneath high Pizza Hand R-R on F.shR corridor (-0.165, >=18cm clear of L.head & L.neck!),
    // settling R-R cleanly behind L's right shoulder!
    const dipLNow = computeDancerDip(L, feetL), dipFNow = computeDancerDip(F, feetF);
    const lHeadTop = 1.630 + 0.112 + dipLNow * 0.72 + Math.max(feetL.heelLiftL || 0, feetL.heelLiftR || 0) * 1.15;
    const bL0_ph = dancerBasis(L.pos, baseYawL);
    const clampPH = (rawPt, maxR = 0.628, minY = 0) => clampHandPairClavicle(L, F, dipLNow, dipFNow, rawPt, 1, 1, maxR, minY, 0.030);
    const topY     = lHeadTop + 0.094;
    const chestIn  = clampPH(localToWorld(bL0_ph, 0.26, 1.42,            0.10));
    const earIn    = clampPH(localToWorld(bL0_ph, 0.18, lHeadTop - 0.03, 0.08));
    const crownIn  = clampPH(localToWorld(bL0_ph, 0.06, topY - 0.004,   -0.055));
    const crownMid = clampPH(localToWorld(bL0_ph, 0.06, topY,           -0.105));
    const earOut   = clampPH(localToWorld(bL0_ph, 0.11, lHeadTop + 0.01,-0.195));
    const dropR    = clampPH(localToWorld(bL0_ph, 0.14, lHeadTop - 0.14,-0.24));

    const rrRaw = evalSplineKeys(u, [
      [0.00, tStart.hands['L.R']],
      [0.22, chestIn],
      [0.35, earIn],
      [0.47, crownIn],
      [0.59, crownMid],
      [0.70, earOut],
      [0.84, dropR],
      [0.98, tEnd.hands['L.R']],
      [1.00, tEnd.hands['L.R']],
    ], 0.42);
    const highW = smoothstep(clamp((u - 0.41) / 0.08, 0, 1)) * (1 - smoothstep(clamp((u - 0.63) / 0.09, 0, 1)));
    const rrMinY = highW > 0.01 ? (rrRaw[1] + Math.max(0, (lHeadTop + 0.086) - rrRaw[1]) * (highW * highW)) : 0;
    const rrPos = clampPH(rrRaw, 0.628, rrMinY);
    hands['L.R'] = rrPos; hands['F.R'] = rrPos;

    // C-infinity partner-safe Pizza pole on L.R + supportive doorway pole on F.R + spin-free tuck on releasing L.L!
    const ovLR2071 = computeLeaderOverheadPizzaPole(L, F, dipLNow, 1, rrPos, 1.0);
    if (ovLR2071) armPoleOverrides = { ...(armPoleOverrides || {}), 'L.R': ovLR2071 };
    const ovFR2071 = computeFollowerPizzaSupportPole(F, 1, rrPos, 1.0);
    if (ovFR2071) armPoleOverrides = { ...(armPoleOverrides || {}), 'F.R': ovFR2071 };

    // Release bottom L.L-F.L smoothly on Beat 5-6 -> compact spin guard in front of L's sternum (clears F.torso!)
    const rp = smoother(clamp((u - 0.14) / 0.34, 0, 1));
    hands['L.L'] = evalLSpinFreeHand(L, tStart.hands['L.L'], tEnd.hands['L.L'], u, -1, 0.14, 0.90);
    hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], rp);
    const wFreeL2071 = smoothstep(clamp((u - 0.14) / 0.14, 0, 1));
    const ovFreeL2071 = computeLeaderSpinFreePole(L, F, dipLNow, -1, hands['L.L'], wFreeL2071);
    if (ovFreeL2071) armPoleOverrides = { ...(armPoleOverrides || {}), 'L.L': ovFreeL2071 };
    activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: (u > 0.42 && u < 0.72) ? 'L.head_above' : 'L.R_shoulder_back', grip: 'handshake' }];
    if (u < 0.18 && startSt.hands === 'RR/LL' && V.len(V.sub(hands['L.L'], hands['F.L'])) < 0.032) {
      activeHolds.push({ pair: ['L.L', 'F.L'], pos: V.lerp(hands['L.L'], hands['F.L'], 0.5), place: 'between_low', grip: 'L_under_F' });
    }
    contacts = [];
  } else if (style === 'l_lt_shadow_rev_180_to_open') {
    // Bar 4 (567): From hands-free Reverse Shadow, L takes small Beat-5 R forward-right rebound step,
    // pivots -180° CCW through Beats 5-6 to face F on Beat 6, then steps R to basic 7 connecting Open Both Hands (LR+RL)!
    const cp = smoother(clamp((u - 0.54) / 0.42, 0, 1));
    hands['L.L'] = V.lerp(anchorWorld('free_low', L, F, 'L', -1), tEnd.hands['L.L'], cp);
    hands['L.R'] = V.lerp(anchorWorld('free_low', L, F, 'L',  1), tEnd.hands['L.R'], cp);
    hands['F.L'] = V.lerp(anchorWorld('free_low', L, F, 'F', -1), tEnd.hands['F.L'], cp);
    hands['F.R'] = V.lerp(anchorWorld('free_low', L, F, 'F',  1), tEnd.hands['F.R'], cp);
    activeHolds = cp > 0.90 ? tEnd.activeHolds : [];
    contacts = [];
  } else {
    return false;
  }

  ctx.activeHolds = activeHolds;
  ctx.contacts = contacts;
  ctx.armPoleOverrides = armPoleOverrides;
  return true;
}
