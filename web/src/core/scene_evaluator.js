// ============================================================
// 5. SCENE EVALUATOR, FULL-BAR MOVES & PHASE 3 CENTROIDAL DYNAMICS
// ============================================================
function getCompatibleLeader567Moves(move) {
  if (!move?.mid_state) return [];
  const mid = move.mid_state;
  const famOrder = { basic: 0, leader_right_turn: 1, hair_comb: 2, leader_left_turn: 3, hand_switch: 4, change_position: 5 };
  const out = [];
  for (const [id, m] of Object.entries(GRAPH_DATA.moves)) {
    if (m.motion?.full_bar) continue;
    if (!(m.precondition?.beats || []).includes(5)) continue;
    if (checkMovePrecondition(m, mid).ok) {
      out.push({ id, move: m, isDefault: id === (move.leader_567_default || 'basic') });
    }
  }
  out.sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    const fa = famOrder[a.move.family] ?? 99, fb = famOrder[b.move.family] ?? 99;
    if (fa !== fb) return fa - fb;
    return a.move.full_name.localeCompare(b.move.full_name);
  });
  return out;
}

function getEffectiveEndMove(move, startSt, leader567Id) {
  if (move?.mid_state) {
    const l567Id = leader567Id || move.leader_567_default || 'basic';
    const m567 = GRAPH_DATA.moves[l567Id] || GRAPH_DATA.moves.basic;
    return { effMove: m567, effStartSt: move.mid_state, leader567Id: l567Id };
  }
  return { effMove: move, effStartSt: startSt, leader567Id: null };
}

function getActiveTransition() {
  if (state.mode3d === 'combo' && state.activeComboId && state.comboStepIdx >= 0) {
    const st = GRAPH_DATA.combos[state.activeComboId]?.steps[state.comboStepIdx];
    if (st) {
      const m = GRAPH_DATA.moves[st.move];
      return {
        moveId: st.move,
        startSt: st.resolved_in,
        endSt: st.resolved_out,
        midSt: st.resolved_mid || m?.mid_state || null,
        leader567: st.leader_567 || (m?.mid_state ? (m.leader_567_default || 'basic') : null),
        isNodePreview: false,
      };
    }
  }
  if (state.mode3d === 'edge' && state.edgeMoveId && state.edgeStartState && state.edgeEndState) {
    const m = GRAPH_DATA.moves[state.edgeMoveId];
    return {
      moveId: state.edgeMoveId,
      startSt: state.edgeStartState,
      endSt: state.edgeEndState,
      midSt: m?.mid_state || null,
      leader567: m?.mid_state ? (state.edgeLeader567 || m.leader_567_default || 'basic') : null,
      isNodePreview: false,
    };
  }
  if (state.mode3d === 'node' && state.previewMoveId && state.previewEndPos && state.previewEndHand && state.previewEndPrep) {
    const m = GRAPH_DATA.moves[state.previewMoveId];
    const { effMove, effStartSt, leader567Id } = getEffectiveEndMove(m, state.curState, state.previewLeader567);
    const endBeat = getMoveEndBeat(effMove, effStartSt.beat);
    return {
      moveId: state.previewMoveId,
      startSt: { ...state.curState },
      endSt: {
        position: state.previewEndPos,
        hands: state.previewEndHand,
        hand_high: state.previewEndHigh || 'none',
        stance_prep: state.previewEndPrep,
        beat: endBeat,
      },
      midSt: m?.mid_state || null,
      leader567: leader567Id,
      isNodePreview: true,
    };
  }
  return null;
}

const comboCarryCache = new Map();
function getComboStepCarry(cid, stepIdx) {
  if (!cid || stepIdx <= 0) return null;
  if (!comboCarryCache.has(cid)) {
    const c = GRAPH_DATA.combos[cid];
    if (!c) return null;
    const arr = [null];
    let flipped = false;
    for (let i = 0; i < c.steps.length - 1; i++) {
      const st = c.steps[i];
      const m = GRAPH_DATA.moves[st.move];
      const turns = m.motion?.turns || { L_deg: 0, F_deg: 0 };
      const isSwap = m.motion?.travel === 'cbl_right' || m.motion?.travel === 'cbl_left_apache';
      if (m.motion?.style === 'open_slot_to_side_L_wrap_8beat' || m.motion?.style === 'outside_turn_side_L_LL' || (m.mid_state && m.motion?.full_bar)) {
        const scEnd = m.motion?.style === 'open_slot_to_side_L_wrap_8beat'
          ? evaluateFullBarOpenSlotToSideLWrap(1.0, st.resolved_in, st.resolved_out, flipped, null, arr[i])
          : m.motion?.style === 'outside_turn_side_L_LL'
            ? evaluateSideLOutsideTurnLL(1.0, st.resolved_in, st.resolved_out, flipped, null, arr[i])
            : evaluateFullBarInsideTurn(1.0, m, st.resolved_in, st.resolved_out, flipped, {
                moveId: st.move, startSt: st.resolved_in, endSt: st.resolved_out,
                midSt: st.resolved_mid || m.mid_state,
                leader567: st.leader_567 || m.leader_567_default || 'basic',
              }, arr[i]);
        arr.push({
          L: { L: scEnd.feetL.L, R: scEnd.feetL.R, yawL: scEnd.feetL.yawL, yawR: scEnd.feetL.yawR, pelvis: scEnd.L.pos, weightSide: scEnd.feetL.weightSide },
          F: { L: scEnd.feetF.L, R: scEnd.feetF.R, yawL: scEnd.feetF.yawL, yawR: scEnd.feetF.yawR, pelvis: scEnd.F.pos, weightSide: scEnd.feetF.weightSide },
        });
        if (isSwap) flipped = !flipped;
        continue;
      }
      const isFRTPivot = !!((m.motion?.style?.startsWith('f_right_turn') || m.motion?.style === 'f_rt_shadow_rev_R') && turns.F_deg === 360);
      const isFLTPivot = !!(m.motion?.style?.startsWith('f_left_turn') && turns.F_deg === -360);
      const isFCBLPivot = !!(isSwap && Math.abs(turns.F_deg) === 180);
      const isFInsideTurnPivot = !!(isSwap && (m.motion?.style?.startsWith('inside_turn') || m.motion?.style?.startsWith('outside_turn') || m.motion?.style?.startsWith('apache')));
      const isLInsideTurn = !!(isSwap && (m.motion?.style?.startsWith('inside_turn') || m.motion?.style?.startsWith('outside_turn')));
      const isLTurnAwayPivot = m.motion?.style === 'f_right_turn_LR_l_turn_away';
      const isOpenSlotSideBasic = (m.motion?.style === 'basic' && st.resolved_in.position === 'open_slot' && st.resolved_out.position === 'open_slot');
      const isLRightTurn270OpenSlot = m.motion?.style === 'l_right_turn_behind_back_LR_to_RR_270';
      const isLPizzaRT = m.motion?.style === 'l_rt_pizza_LL_shoulder_drop_RR' || m.motion?.style === 'l_rt_pizza_Lsh_to_free';
      const isLRightTurn360 = !!(st.resolved_in.beat === 5 && !isSwap && turns.L_deg === 360 && !isLRightTurn270OpenSlot && (m.motion?.style?.startsWith('l_right_turn_') || isLPizzaRT));
      const isLMirrorLT = m.motion?.style === 'l_lt_crossed_RR_over_LL_shoulder_slide';
      const isFOverhead360 = m.motion?.style === 'l_right_turn_pizza_RR' || m.motion?.style === 'l_right_turn_pizza_LR' || m.motion?.style === 'l_right_turn_double_pizza_to_LL' || m.motion?.style === 'l_rt_pizza_LL_shoulder_drop_RR';
      const isLPizzaOverhead = isFOverhead360 || m.motion?.style === 'l_rt_pizza_half_to_shadow_rev' || isLMirrorLT;
      const isLShadowRevExit180 = m.motion?.style === 'l_lt_shadow_rev_180_to_open';
      const isFRTLeader = !!((isFRTPivot || isFLTPivot) && !isLTurnAwayPivot && m.motion?.style !== 'f_rt_shadow_rev_R' && stateDistance(st.resolved_out) >= 0.52);
      const evalNom = buildNominalBodyEvaluator(m, st.resolved_in, st.resolved_out, flipped);
      const fw = resolveFootworkPreset(m, st.resolved_in.beat, st.resolved_in.position);
      const prevCarry = arr[i];
      const endL = evaluatePinnedFootwork((t) => evalNom('L', t), 'L', st.resolved_in, st.resolved_out, 1.0, fw, { turnDeg: turns.L_deg, isSlotSwapL: isSwap, isLInsideTurn, isFRightTurnLeader: isFRTLeader, isLTurnAwayPivot, isOpenSlotSideBasic, isLRightTurn270OpenSlot, isLPizzaRT, isLRightTurn360, isLMirrorLT, isLPizzaOverhead, isLShadowRevExit180, carry: prevCarry?.L }).endSnap;
      const endF = evaluatePinnedFootwork((t) => evalNom('F', t), 'F', st.resolved_in, st.resolved_out, 1.0, fw, { turnDeg: turns.F_deg, travelingF: isSwap, isFRightTurnPivot: isFRTPivot, isFLeftTurnPivot: isFLTPivot, isFCBLPivot, isFInsideTurnPivot, isLPizzaOverhead, isFOverhead360, carry: prevCarry?.F }).endSnap;
      arr.push({ L: endL, F: endF });
      if (isSwap) flipped = !flipped;
    }
    comboCarryCache.set(cid, arr);
  }
  return comboCarryCache.get(cid)[stepIdx] || null;
}

function evaluateFullBarOpenSlotToSideLWrap(u, startSt, endSt, slotFlipped, tr, carry = null) {
  const dirSign = slotFlipped ? -1 : 1;
  const baseYawL = slotFlipped ? Math.PI : 0;
  const baseYawF = slotFlipped ? 0 : Math.PI;
  const angleLerp = (a, b, t) => a + (b - a) * t;
  const arcLift = (t, h) => h * (Math.sin(t * Math.PI) ** 1.15);

  const bLStart = dancerBasis(resolvePrepOffsetL(startSt, dirSign), baseYawL + positionBaseYawOffsetL(startSt.position));
  const bFStart = dancerBasis([dirSign * stateDistance(startSt), 0, 0], baseYawF + positionBaseYawOffsetF(startSt.position));
  const bLEnd = dancerBasis(resolvePrepOffsetL(endSt, dirSign), baseYawL + positionBaseYawOffsetL(endSt.position));
  const bFEnd = dancerBasis([dirSign * stateDistance(endSt), 0, 0], baseYawF + positionBaseYawOffsetF(endSt.position) - Math.PI * 2);

  const fLStart = staticFeetForRole(bLStart, 'L', 1, startSt.stance_prep, startSt.position);
  const fFStart = staticFeetForRole(bFStart, 'F', 1, startSt.stance_prep, startSt.position);
  const fLEnd = staticFeetForRole(bLEnd, 'L', 1, endSt.stance_prep, endSt.position);
  const fFEnd = staticFeetForRole(bFEnd, 'F', 1, endSt.stance_prep, endSt.position);

  // ---- LEADER (L): authentic canonical 0-8 (beats at 0.5, 1.5, 2.5, 4.5, 5.5, 6.5) IMG_0868.MOV timing ----
  // t=0 pre-1 -> B1(L@0.55) -> B2(R@1.50) + full 148cm eagle-wing HOLD (t=1.52..2.16) -> B3(L@2.64) -> B5(R@4.52) back -> B6(L@5.52) back-left -> B7(R@6.52) forward sync!
  const lYawDeltaDeg = evalSplineKeys(u, [
    [0.0000,   0],
    [0.0680,   2],
    [0.1880,   4],
    [0.2700,   4],
    [0.3400,  -8],
    [0.4400, -18],
    [0.5650, -34],
    [0.6900, -76],
    [0.8150, -90],
    [1.0000, -90],
  ], 0.45);
  const lYaw = bLStart.yaw + lYawDeltaDeg * DEG;

  const L_L0 = fLStart.L;
  const L_R0 = fLStart.R;
  // Beat 1 crisp left step + Beat 2 right step centered directly behind F (Shadow) + Beat 3 left step + Beat 5 back + Beat 6 back-left (fLEnd.L) + Beat 7 forward (fLEnd.R)!
  const L_L1 = localToWorld(bLStart, -0.06, 0,  0.04);
  const L_R2 = localToWorld(bLStart, -0.12, 0,  0.42);
  const L_L3 = localToWorld(bLStart, -0.27, 0,  0.34);
  const L_R5 = localToWorld(bLStart, -0.13, 0,  0.70);
  const L_L6 = fLEnd.L;
  const L_R7 = fLEnd.R;

  const startLiftLL = carry?.L?.liftL || 0;
  let posLL, liftLL = 0, yawLL;
  if (u <= 0.0000) {
    posLL = L_L0; liftLL = startLiftLL; yawLL = bLStart.yaw;
  } else if (u < 0.0680) {
    // Beat 1 (lands t=0.54): clear Left-foot step!
    const t = u / 0.0680;
    posLL = V.lerp(L_L0, L_L1, smoother(t));
    liftLL = startLiftLL * (1 - smoothstep(t)) + arcLift(t, 0.032);
    yawLL = bLStart.yaw;
  } else if (u <= 0.2550) {
    // Planted throughout Beat 2 wing-open hold (t=1.50..2.12)!
    posLL = L_L1; yawLL = bLStart.yaw;
  } else if (u < 0.3350) {
    // Beat 3 (lands t=2.68): clear Left-foot step right after the Beat 2 hold!
    const t = (u - 0.2550) / 0.0800;
    posLL = V.lerp(L_L1, L_L3, smoother(t));
    liftLL = arcLift(t, 0.032);
    yawLL = angleLerp(bLStart.yaw, bLStart.yaw - 10 * DEG, smoother(t));
  } else if (u <= 0.5950) {
    posLL = L_L3; yawLL = angleLerp(bLStart.yaw - 10 * DEG, bLStart.yaw - 26 * DEG, smoother(clamp((u - 0.335) / 0.260, 0, 1)));
  } else if (u < 0.6950) {
    // Beat 6 (lands t=5.56): step back-left behind Beat 5 (L_R5) into fLEnd.L to align beside F!
    const t = (u - 0.5950) / 0.1000;
    const baseP = V.lerp(L_L3, L_L6, smoother(t));
    const bow = Math.sin(t * Math.PI);
    posLL = [baseP[0] - bLStart.fwd[0] * (0.04 * bow), 0, baseP[2] - bLStart.fwd[2] * (0.04 * bow)];
    liftLL = arcLift(t, 0.036);
    yawLL = angleLerp(bLStart.yaw - 26 * DEG, bLEnd.yaw, smoother(t));
  } else {
    posLL = L_L6; yawLL = bLEnd.yaw;
  }

  let posLR, liftLR = 0, yawLR;
  if (u <= 0.0880) {
    posLR = L_R0; yawLR = bLStart.yaw;
  } else if (u < 0.1880) {
    // Beat 2 (lands t=1.50): Right-foot step cleanly behind F into Shadow alignment!
    const t = (u - 0.0880) / 0.1000;
    posLR = V.lerp(L_R0, L_R2, smoother(t));
    liftLR = arcLift(t, 0.034);
    yawLR = bLStart.yaw;
  } else if (u <= 0.4550) {
    // Planted firmly through Beat 2 hold (t=1.50..2.12) and Beat 3-4!
    posLR = L_R2; yawLR = bLStart.yaw;
  } else if (u < 0.5600) {
    // Beat 5 (lands t=4.48): genuine back-right step to L_R5 (landing cleanly before Beat 6 L_L lifts at u=0.595)!
    const t = (u - 0.4550) / 0.1050;
    posLR = V.lerp(L_R2, L_R5, smoother(t));
    liftLR = arcLift(t, 0.034);
    yawLR = angleLerp(bLStart.yaw, bLStart.yaw - 34 * DEG, smoother(t));
  } else if (u <= 0.7150) {
    // Smooth pivot on R foot through Beat 6 as L turns -90° CCW beside F!
    posLR = L_R5; yawLR = lYaw;
  } else if (u < 0.8180) {
    // Beat 7 (lands t=6.54): genuine FORWARD right-foot step into fLEnd.R simultaneously with F's Beat 7 forward left step!
    const t = (u - 0.7150) / 0.1030;
    posLR = V.lerp(L_R5, L_R7, smoother(t));
    liftLR = arcLift(t, 0.030);
    yawLR = angleLerp(bLStart.yaw - 82 * DEG, bLEnd.yaw, smoother(t));
  } else {
    posLR = L_R7; yawLR = bLEnd.yaw;
  }

  // Honest grounded pelvis weight transfer with distinct Beat 2 Shadow-check hold plateau (t=1.60..2.16 directly behind F)!
  // Stay centered over grounded Beat-3 Left foot (L_L3) until Beat-5 Right foot (L_R5) lands at u=0.560, then transfer in double-support!
  const lCEnd = computeSettlePelvis(fLEnd.R, fLEnd.L, bLEnd);
  const lPelvis = evalSplineKeys(u, [
    [0.0000, bLStart.pos],
    [0.0720, V.lerp(L_R0, L_L1, 0.68)],
    [0.1400, V.lerp(L_L1, L_R2, 0.16)],
    [0.2050, V.lerp(L_L1, L_R2, 0.78)],
    [0.2700, V.lerp(L_L1, L_R2, 0.78)],
    [0.3500, V.lerp(L_R2, L_L3, 0.72)],
    [0.4550, V.lerp(L_L3, L_R5, 0.10)],
    [0.5450, V.lerp(L_L3, L_R5, 0.24)],
    [0.5980, V.lerp(L_L3, L_R5, 0.78)],
    [0.6550, V.lerp(L_R5, L_L6, 0.30)],
    [0.7150, V.lerp(L_R5, L_L6, 0.62)],
    [0.8180, V.lerp(L_L6, L_R7, 0.68)],
    [0.9100, V.lerp(V.lerp(L_L6, L_R7, 0.68), lCEnd, 0.86)],
    [1.0000, lCEnd],
  ], 0.44);
  lPelvis[1] = 0;

  // ---- FOLLOWER (F): canonical 0-8 (beats at 0.5, 1.5, 2.5, 4.5, 5.5, 6.5) with Beat 2 eagle-wing HOLD -> 450° CCW -> Beat 7 forward sync! ----
  const fYawAt = (uu) => bFStart.yaw + evalSplineKeys(uu, [
    [0.0000,    0],
    [0.0700,    6],
    [0.1450,   44],
    [0.1950,   56],
    [0.2700,   56],
    [0.3350,  -20],
    [0.4350, -142],
    [0.5400, -268],
    [0.6300, -338],
    [0.7100, -357],
    [0.8000, -360],
    [1.0000, -360],
  ], 0.44) * DEG;
  const fYaw = fYawAt(u);

  // Beat 2 head/chest isolation held cleanly across Beat 2 pause (t=1.56..2.16):
  const openBell = clamp(evalSplineKeys(u, [
    [0.0000, 0.00],
    [0.0800, 0.14],
    [0.1550, 0.86],
    [0.1950, 1.00],
    [0.2700, 1.00],
    [0.3100, 0.48],
    [0.3550, 0.00],
    [1.0000, 0.00],
  ], 0.44), 0, 1);
  const fChestYawOff = (16 * DEG) * openBell;
  const fHeadYawOff = (-52 * DEG) * openBell;

  const F_L0 = fFStart.L;
  const F_R0 = fFStart.R;
  const F_R1 = localToWorld(bFStart, 0.22, 0,  0.11);
  const F_L2 = localToWorld(bFStart, 0.34, 0, -0.05);
  const BALL_OFF = 0.075;
  const ballFR3 = localToWorld(bFStart, 0.12, 0, 0.10);
  const yawFR3Start = fYawAt(0.3250);
  const F_R3 = [ballFR3[0] - Math.cos(yawFR3Start) * BALL_OFF, 0, ballFR3[2] - Math.sin(yawFR3Start) * BALL_OFF];
  const yawFR3End = fYawAt(0.5950);
  const posFR3End = [ballFR3[0] - Math.cos(yawFR3End) * BALL_OFF, 0, ballFR3[2] - Math.sin(yawFR3End) * BALL_OFF];
  const F_R6 = fFEnd.R;
  const F_L7 = fFEnd.L;
  const F_L5 = [F_L7[0] - bFEnd.fwd[0] * 0.07 - bFEnd.right[0] * (-0.02), 0, F_L7[2] - bFEnd.fwd[2] * 0.07 - bFEnd.right[2] * (-0.02)];

  const fC0 = computeSettlePelvis(F_L0, F_R0, bFStart);
  const fCEnd = computeSettlePelvis(F_L7, F_R6, bFEnd);
  const fPelvis = evalSplineKeys(u, [
    [0.0000, fC0],
    [0.0700, V.lerp(F_L0, F_R1, 0.65)],
    [0.1950, V.lerp(F_R1, F_L2, 0.64)],
    [0.2700, V.lerp(F_R1, F_L2, 0.64)],
    [0.3350, V.lerp(F_L2, ballFR3, 0.80)],
    [0.4550, ballFR3],
    [0.5850, V.lerp(ballFR3, F_L5, 0.64)],
    [0.7000, V.lerp(F_L5, F_R6, 0.42)],
    [0.8180, V.lerp(F_R6, F_L7, 0.78)],
    [1.0000, fCEnd],
  ], 0.44);
  fPelvis[1] = 0;

  let posFR, liftFR = 0, yawFR;
  if (u <= 0.0000) {
    posFR = F_R0; yawFR = bFStart.yaw;
  } else if (u < 0.0700) {
    // Beat 1 (lands t=0.56): Forward Right-foot step!
    const t = u / 0.0700;
    posFR = V.lerp(F_R0, F_R1, smoother(t));
    liftFR = arcLift(t, 0.040);
    yawFR = angleLerp(bFStart.yaw, bFStart.yaw + 8 * DEG, smoother(t));
  } else if (u <= 0.2550) {
    // Trailing foot stays planted through Beat 2 hold!
    posFR = F_R1; yawFR = angleLerp(bFStart.yaw + 8 * DEG, bFStart.yaw + 26 * DEG, smoother(clamp((u - 0.070) / 0.12, 0, 1)));
  } else if (u < 0.3250) {
    // Beat 3 (lands t=2.60): step onto Right pivot ballFR3!
    const t = (u - 0.2550) / 0.0700;
    posFR = V.lerp(F_R1, F_R3, smoother(t));
    liftFR = arcLift(t, 0.036);
    yawFR = angleLerp(bFStart.yaw + 26 * DEG, yawFR3Start, smoother(t));
  } else if (u <= 0.5950) {
    // Beat 3-5 pure ball-of-foot (腳球) right-foot CCW pivot (0.00cm ball drift)!
    yawFR = fYaw;
    posFR = [ballFR3[0] - Math.cos(yawFR) * BALL_OFF, 0, ballFR3[2] - Math.sin(yawFR) * BALL_OFF];
  } else if (u < 0.7000) {
    // Beat 6 (lands t=5.60): finishing CCW turn into original forward with clean world-right bow avoiding planted F_L5!
    const t = (u - 0.5950) / 0.1050;
    const baseP = V.lerp(posFR3End, F_R6, smoother(t));
    const bow = Math.sin(t * Math.PI);
    posFR = [baseP[0] + bFEnd.right[0] * (0.095 * bow), 0, baseP[2] + bFEnd.right[2] * (0.095 * bow)];
    liftFR = arcLift(t, 0.038);
    yawFR = angleLerp(yawFR3End, bFEnd.yaw, smoother(t));
  } else {
    posFR = F_R6; yawFR = bFEnd.yaw;
  }

  let posFL, liftFL = 0, yawFL;
  if (u <= 0.0880) {
    posFL = F_L0; yawFL = bFStart.yaw;
  } else if (u < 0.1880) {
    // Beat 2 (lands t=1.50): Forward Left-foot step into Shadow Check!
    const t = (u - 0.0880) / 0.1000;
    posFL = V.lerp(F_L0, F_L2, smoother(t));
    liftFL = arcLift(t, 0.042);
    yawFL = angleLerp(bFStart.yaw, bFStart.yaw + 28 * DEG, smoother(t));
  } else if (u <= 0.3250) {
    // Planted firmly through Beat 2 hold (t=1.50..2.16) until F.R lands on Beat 3!
    posFL = F_L2; yawFL = bFStart.yaw + 28 * DEG;
  } else if (u < 0.5850) {
    // Beat 3-5 (lands t=4.68): true ballFR3-centered outer-left co-rotating orbit (ZERO crossover!)
    const t = (u - 0.3250) / 0.2600;
    const bLiftF = dancerBasis(ballFR3, fYawAt(0.3250));
    const bEndF = dancerBasis(ballFR3, fYawAt(0.5850));
    const startLocF = [V.dot(V.sub(F_L2, ballFR3), bLiftF.fwd), 0, V.dot(V.sub(F_L2, ballFR3), bLiftF.right)];
    const endLocF = [V.dot(V.sub(F_L5, ballFR3), bEndF.fwd), 0, V.dot(V.sub(F_L5, ballFR3), bEndF.right)];
    const locF = evalSplineKeys(t, [
      [0.00, startLocF],
      [0.32, [ 0.06, 0, -0.180]],
      [0.68, [ 0.01, 0, -0.190]],
      [1.00, endLocF],
    ], 0.40);
    posFL = localToWorld(dancerBasis(ballFR3, fYaw), locF[0], 0, locF[2]);
    liftFL = 0.038 * (Math.sin(t * Math.PI) ** 1.25);
    yawFL = t < 0.18 ? angleLerp(bFStart.yaw + 28 * DEG, fYaw, smoothstep(t / 0.18)) : fYaw;
  } else if (u <= 0.7100) {
    posFL = F_L5; yawFL = fYaw;
  } else if (u < 0.8180) {
    // Beat 7 (lands t=6.54): genuine FORWARD left-foot step in sync with L's Beat 7 right-foot forward step!
    const t = (u - 0.7100) / 0.1080;
    posFL = V.lerp(F_L5, F_L7, smoother(t));
    liftFL = arcLift(t, 0.036);
    yawFL = angleLerp(fYawAt(0.7100), bFEnd.yaw, smoother(t));
  } else {
    posFL = F_L7; yawFL = bFEnd.yaw;
  }

  const softBounce = (t, center, halfW) => {
    const d = Math.abs(t - center) / halfW;
    return d >= 1 ? 0 : 0.5 * (1 + Math.cos(d * Math.PI));
  };
  const bounceL = -0.008 * (
    0.7 * softBounce(u, 0.068, 0.060) +
    0.9 * softBounce(u, 0.195, 0.070) +
    0.7 * softBounce(u, 0.335, 0.070) +
    0.8 * softBounce(u, 0.565, 0.075) +
    0.9 * softBounce(u, 0.692, 0.075) +
    0.7 * softBounce(u, 0.818, 0.075)
  );
  const bounceF = -0.010 * (
    0.8 * softBounce(u, 0.070, 0.055) +
    1.0 * softBounce(u, 0.195, 0.065) +
    0.85 * softBounce(u, 0.330, 0.065) +
    0.8 * softBounce(u, 0.585, 0.065) +
    0.9 * softBounce(u, 0.700, 0.065) +
    0.85 * softBounce(u, 0.818, 0.065)
  );
  const wsL = evalSplineKeys(u, [
    [0.00, 0], [0.20, 0.016], [0.27, 0.016], [0.35, 0.004], [0.57, 0.020], [0.70, -0.010], [0.82, 0.018], [1.00, 0.018],
  ], 0.48);
  const wsF = evalSplineKeys(u, [
    [0.00, -0.026], [0.07, 0.022], [0.20, -0.026], [0.27, -0.026], [0.35, 0.014], [0.58, -0.020], [0.70, 0.016], [0.82, -0.026], [1.00, -0.026],
  ], 0.45);

  const L = dancerBasis(lPelvis, lYaw);
  const F = dancerBasis(fPelvis, fYaw);
  const feetL = { L: [posLL[0], liftLL, posLL[2]], R: [posLR[0], liftLR, posLR[2]], yawL: yawLL, yawR: yawLR, pelvisDip: bounceL, weightSide: wsL };
  const feetF = { L: [posFL[0], liftFL, posFL[2]], R: [posFR[0], liftFR, posFR[2]], yawL: yawFL, yawR: yawFR, pelvisDip: bounceF, weightSide: wsF };

  // ---- HANDS (authentic IMG_0868.MOV with dramatic ~1.48m Beat 2 Eagle-Wing Hold on canonical 0-8 beat grid!): ----
  const tStart = computeHandTargets(startSt.hands, L, F, startSt.hand_high || 'none', startSt.position);
  const tEnd = computeHandTargets(endSt.hands, L, F, endSt.hand_high || 'none', endSt.position);
  const dipLNow = computeDancerDip(L, feetL), dipFNow = computeDancerDip(F, feetF);
  const clampRR = (pt, minY = -99) => clampHandPairClavicle(L, F, dipLNow, dipFNow, pt, 1, 1, 0.634, minY, 0.016);
  const clampLL = (pt) => clampHandPairClavicle(L, F, dipLNow, dipFNow, pt, -1, -1, 0.634, -99, 0.016);

  const rrStart = tStart.hands['L.R'];
  const rrEnd = tEnd.hands['L.R'];
  const fHeadTop = 1.598 + dipFNow * 0.75 + 0.108;

  const fPt = (fwdOff, y, rightOff) => [
    F.pos[0] + bFStart.fwd[0] * fwdOff + bFStart.right[0] * rightOff,
    y,
    F.pos[2] + bFStart.fwd[2] * fwdOff + bFStart.right[2] * rightOff,
  ];
  const rrB1Rise   = fPt( 0.34, 1.62, -0.14);                // B1 (t=0.55): L.R forward-up past shoulder, F.R forward-diagonal up
  const rrB1Over   = fPt(-0.06, fHeadTop + 0.086,  0.04);    // B1& (t=1.05): brief pass over F's head from front to behind
  const rrB2Wing   = fPt(-0.76, 1.46, -0.14);                // B2 HOLD (t=1.52..2.16): full right wing extended straight back!
  const rrB3EarR   = fPt(-0.18, fHeadTop + 0.045,  0.12);    // B3 (t=2.60): L.R pulls smoothly past F's right ear
  const rrB3Forehd = fPt( 0.05, fHeadTop + 0.110, -0.14);    // B3& (t=3.05): smooth compact arc clearing F's forehead sphere
  const rrB4ShL    = fPt(-0.10, 1.47, -0.21);                // B4 (t=3.65): drops smoothly to shoulder height on L's right
  const rrB5Glide  = fPt(-0.06, 1.44,  0.08);                // B5 (t=4.45): tracks right alongside F's turning right shoulder
  const rrB6Wrap   = [F.pos[0] + bFEnd.fwd[0] * 0.04 + bFEnd.right[0] * 0.26, 1.43, F.pos[2] + bFEnd.fwd[2] * 0.04 + bFEnd.right[2] * 0.26]; // B6 (t=5.45): clear outside F's right shoulder
  const rrB7Outer  = [rrEnd[0] + bFEnd.right[0] * 0.08, 1.35, rrEnd[2] + bFEnd.right[2] * 0.08]; // B6& (t=6.20): outside F's ribs until Beat 7 forward step

  const rrRaw = evalSplineKeys(u, [
    [0.000, rrStart],
    [0.070, rrB1Rise],
    [0.130, rrB1Over],
    [0.195, rrB2Wing],
    [0.270, rrB2Wing],
    [0.325, rrB3EarR],
    [0.382, rrB3Forehd],
    [0.458, rrB4ShL],
    [0.558, rrB5Glide],
    [0.680, rrB6Wrap],
    [0.775, rrB7Outer],
    [0.865, rrEnd],
    [1.000, rrEnd],
  ], 0.44);

  // Brief skull-clearance floor ONLY during the two actual head-crossing moments (t=1.05 & t=3.05):
  const pass1W = softBounce(u, 0.130, 0.045);
  const pass2W = softBounce(u, 0.382, 0.060);
  const headFloorW = Math.max(pass1W, pass2W);
  const minRRY = rrRaw[1] + Math.max(0, (fHeadTop + 0.088) - rrRaw[1]) * (headFloorW * headFloorW);
  const rrPos = clampRR(rrRaw, minRRY);

  // L.L & F.L: Beat 2 FULL WING forward extension (opposite rrB2Wing -> ~1.48m straight diagonal line for BOTH L & F!) -> Beat 3 push-off -> Beat 7 front catch!
  const checkPt = clampLL(fPt(0.75, 1.18, -0.14));
  const freeLL = anchorWorld('free_low', L, F, 'L', -1);
  const freeFL = localToWorld(F, 0.20, 1.12, -0.20);
  const checkW = clamp(evalSplineKeys(u, [
    [0.000, 0.00], [0.080, 0.28], [0.155, 0.96], [0.195, 1.00], [0.270, 1.00], [0.310, 0.56], [0.370, 0.00], [1.000, 0.00],
  ], 0.42), 0, 1);
  const catchW = smoother(clamp((u - 0.660) / 0.155, 0, 1));
  const llPos = u < 0.500
    ? V.lerp(V.lerp(tStart.hands['L.L'], freeLL, smoothstep(clamp(u / 0.34, 0, 1))), checkPt, checkW)
    : V.lerp(freeLL, tEnd.hands['L.L'], catchW);
  const flPos = u < 0.500
    ? V.lerp(V.lerp(tStart.hands['F.L'], freeFL, smoothstep(clamp((u - 0.24) / 0.18, 0, 1))), checkPt, checkW)
    : V.lerp(freeFL, tEnd.hands['F.L'], catchW);

  const hands = { 'L.R': rrPos, 'F.R': rrPos, 'L.L': llPos, 'F.L': flPos };
  const activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: u >= 0.70 ? 'F.R_shoulder_front' : (headFloorW > 0.35 ? 'F.head_above' : 'between_mid'), grip: 'handshake' }];
  if (checkW > 0.78 && V.len(V.sub(llPos, flPos)) < 0.020) {
    activeHolds.push({ pair: ['L.L', 'F.L'], pos: V.lerp(llPos, flPos, 0.5), place: 'between_low', grip: 'L_under_F' });
  } else if (catchW > 0.78 && V.len(V.sub(llPos, flPos)) < 0.020) {
    activeHolds.push({ pair: ['L.L', 'F.L'], pos: V.lerp(llPos, flPos, 0.5), place: 'between_mid', grip: 'L_under_F' });
  }

  // Smooth C2 elbow poles: brief overhead pass on t=1.05 & t=3.05 -> relaxed behind-back drape into Sweetheart!
  const wHaloPole = clamp(softBounce(u, 0.130, 0.085) + softBounce(u, 0.382, 0.095), 0, 1);
  const wrapPoleW = smoother(clamp((u - 0.520) / 0.180, 0, 1));
  const fBusW = clamp(softBounce(u, 0.130, 0.075) + softBounce(u, 0.382, 0.095), 0, 1);
  let armPoleOverrides = null;
  const pOver = computeLeaderOverheadPizzaPole(L, F, dipLNow, 1, rrPos, wHaloPole);
  const wrapDir = V.norm(V.add(V.mul(L.right, 0.92), V.add([0, 0.16, 0], V.mul(L.fwd, -0.46))));
  const totalW = clamp((pOver?.weight || 0) + wrapPoleW * 0.92, 0, 0.95);
  if (totalW > 0.02) {
    const blendDir = V.norm(V.add(V.mul(pOver?.dir || wrapDir, pOver?.weight || 0), V.mul(wrapDir, wrapPoleW * 0.92)));
    armPoleOverrides = { 'L.R': { dir: blendDir, weight: totalW } };
  }
  if (fBusW > 0.02) {
    armPoleOverrides = {
      ...(armPoleOverrides || {}),
      'F.R': { dir: V.norm(V.add(V.mul(F.fwd, 0.78), V.add([0, -0.56, 0], V.mul(F.right, 0.28)))), weight: fBusW * 0.85 },
    };
  }

  return { L, F, hands, activeHolds, contacts: [], feetL, feetF, beats: '123567', tr, armPoleOverrides, fChestYawOff, fHeadYawOff };
}

function evaluateSideLOutsideTurnLL(u, startSt, endSt, slotFlipped, tr, carry = null) {
  const dirSign = slotFlipped ? -1 : 1;
  const baseYawL = slotFlipped ? Math.PI : 0;
  const baseYawF = slotFlipped ? 0 : Math.PI;
  const angleLerp = (a, b, t) => a + (b - a) * t;
  const arcLift = (t, h) => h * (Math.sin(t * Math.PI) ** 1.15);

  const bLStart = dancerBasis(resolvePrepOffsetL(startSt, dirSign), baseYawL + positionBaseYawOffsetL(startSt.position));
  const bFStart = dancerBasis([dirSign * stateDistance(startSt), 0, 0], baseYawF + positionBaseYawOffsetF(startSt.position));
  const startYawL = bLStart.yaw;
  const startYawF = bFStart.yaw;

  // Slot flips after this move (cbl_right): L ends on center slot facing same way (-180°), F crosses slot spinning +540° CW to face L!
  const bLEnd = dancerBasis(resolvePrepOffsetL(endSt, -dirSign), startYawL);
  const bFEnd = dancerBasis([-dirSign * stateDistance(endSt), 0, 0], startYawF + Math.PI * 3);

  const fLStartStatic = staticFeetForRole(bLStart, 'L', 1, startSt.stance_prep, startSt.position);
  const fFStartStatic = staticFeetForRole(bFStart, 'F', 1, startSt.stance_prep, startSt.position);
  const fLEnd = staticFeetForRole(bLEnd, 'L', 5, endSt.stance_prep, endSt.position);
  const fFEnd = staticFeetForRole(bFEnd, 'F', 5, endSt.stance_prep, endSt.position);

  const posL0 = carry?.L?.pelvis || computeSettlePelvis(fLStartStatic.R, fLStartStatic.L, bLStart);
  const posF0 = carry?.F?.pelvis || computeSettlePelvis(fFStartStatic.L, fFStartStatic.R, bFStart);
  const posLEnd = computeSettlePelvis(fLEnd.L, fLEnd.R, bLEnd);
  const posFEnd = computeSettlePelvis(fFEnd.R, fFEnd.L, bFEnd);

  const footL0_L = carry?.L?.L || fLStartStatic.L;
  const footL0_R = carry?.L?.R || fLStartStatic.R;
  const footF0_L = carry?.F?.L || fFStartStatic.L;
  const footF0_R = carry?.F?.R || fFStartStatic.R;
  const yawL0_L = carry?.L?.yawL ?? startYawL;
  const yawL0_R = carry?.L?.yawR ?? startYawL;
  const yawF0_L = carry?.F?.yawL ?? startYawF;
  const yawF0_R = carry?.F?.yawR ?? startYawF;
  const wsL0 = carry?.L?.weightSide ?? fLStartStatic.weightSide;
  const wsF0 = carry?.F?.weightSide ?? fFStartStatic.weightSide;

  // ---- LEADER (L): 3-step smooth diagonal walk-in onto center Open slot (1:L, 2:R -> fLEnd.R, 3:L -> fLEnd.L, 4:settle) ----
  const lStep1L = localToWorld(bLEnd, -0.40, 0, -0.39);
  const lStep2R = fLEnd.R;
  const lStep3L = fLEnd.L;

  let posLL = footL0_L, liftLL = 0, yawLL = yawL0_L;
  if (u < 0.145) {
    const p = smoother(clamp(u / 0.145, 0, 1));
    posLL = V.lerp(footL0_L, lStep1L, p); liftLL = arcLift(p, 0.055); yawLL = angleLerp(yawL0_L, startYawL - 8 * DEG, p);
  } else if (u < 0.390) {
    posLL = lStep1L; yawLL = startYawL - 8 * DEG;
  } else if (u < 0.625) {
    const p = smoother(clamp((u - 0.390) / 0.235, 0, 1));
    posLL = V.lerp(lStep1L, lStep3L, p); liftLL = arcLift(p, 0.060); yawLL = angleLerp(startYawL - 8 * DEG, startYawL, p);
  } else {
    posLL = lStep3L; yawLL = startYawL;
  }

  let posLR = footL0_R, liftLR = 0, yawLR = yawL0_R;
  if (u < 0.165) {
    posLR = footL0_R; yawLR = yawL0_R;
  } else if (u < 0.375) {
    const p = smoother(clamp((u - 0.165) / 0.210, 0, 1));
    posLR = V.lerp(footL0_R, lStep2R, p); liftLR = arcLift(p, 0.060); yawLR = angleLerp(yawL0_R, startYawL, p);
  } else {
    posLR = lStep2R; yawLR = startYawL;
  }

  const pelvisL = evalSplineKeys(u, [
    [0.000, posL0],
    [0.145, V.lerp(footL0_R, lStep1L, 0.62)],
    [0.375, V.lerp(lStep1L, lStep2R, 0.44)],
    [0.625, V.lerp(lStep2R, lStep3L, 0.72)],
    [0.875, posLEnd],
    [1.000, posLEnd],
  ], 0.42);
  const lYawDeltaDeg = evalSplineKeys(u, [
    [0.000,   0],
    [0.180,  -8],
    [0.420, -10],
    [0.720,  -2],
    [1.000,   0],
  ], 0.42);
  const wsL = evalSplineKeys(u, [
    [0.000, wsL0],
    [0.145, -0.020],
    [0.375,  0.020],
    [0.625, -0.024],
    [1.000, fLEnd.weightSide],
  ], 0.42);
  const bounceL = -0.010 * (Math.sin(clamp(u / 0.65, 0, 1) * Math.PI * 3) ** 2);
  const L = dancerBasis(pelvisL, startYawL + lYawDeltaDeg * DEG);
  const feetL = { L: [posLL[0], liftLL, posLL[2]], R: [posLR[0], liftLR, posLR[2]], yawL: yawLL, yawR: yawLR, pelvisDip: bounceL, weightSide: wsL };

  // ---- FOLLOWER (F): 3-step traveling +540° CW Outside Turn (1:R fwd, 2:L fwd + launch CW, 3:R onto fFEnd.R + pivot finish, 4:L brush to fFEnd.L) ----
  const fStep1R = localToWorld(bFStart, 0.26, 0,  0.07);
  const fStep2L = localToWorld(bFStart, 0.68, 0, -0.02);
  const fStep3R = fFEnd.R;
  const fStep4L = fFEnd.L;

  const fYawDeltaDeg = evalSplineKeys(u, [
    [0.000,   0],
    [0.145,  18],
    [0.340,  95],
    [0.500, 285],
    [0.660, 455],
    [0.840, 540],
    [1.000, 540],
  ], 0.40);
  const fYaw = startYawF + fYawDeltaDeg * DEG;

  let posFR = footF0_R, liftFR = 0, yawFR = yawF0_R;
  if (u < 0.145) {
    const p = smoothstep(clamp(u / 0.145, 0, 1));
    posFR = V.lerp(footF0_R, fStep1R, p); liftFR = arcLift(p, 0.055); yawFR = angleLerp(yawF0_R, startYawF + 18 * DEG, p);
  } else if (u < 0.375) {
    posFR = fStep1R; yawFR = startYawF + 18 * DEG;
  } else if (u < 0.630) {
    const p = smoothstep(clamp((u - 0.375) / 0.255, 0, 1));
    posFR = V.lerp(fStep1R, fStep3R, p); liftFR = arcLift(p, 0.060); yawFR = angleLerp(startYawF + 18 * DEG, startYawF + 440 * DEG, p);
  } else {
    posFR = fStep3R;
    // Pivot smoothly on the ball of R from 440° to 540° through Beat 3.5-4!
    const pPiv = smoother(clamp((u - 0.630) / 0.220, 0, 1));
    yawFR = angleLerp(startYawF + 440 * DEG, startYawF + 540 * DEG, pPiv);
  }

  let posFL = footF0_L, liftFL = 0, yawFL = yawF0_L;
  if (u < 0.145) {
    posFL = footF0_L; yawFL = yawF0_L;
  } else if (u < 0.375) {
    const p = smoothstep(clamp((u - 0.145) / 0.230, 0, 1));
    posFL = V.lerp(footF0_L, fStep2L, p); liftFL = arcLift(p, 0.060); yawFL = angleLerp(yawF0_L, startYawF + 115 * DEG, p);
  } else if (u < 0.625) {
    posFL = fStep2L; yawFL = startYawF + 115 * DEG;
  } else if (u < 0.840) {
    // Unweighted L foot glides/collects neatly into Open pre_5 ready stance during Beat 3.5-4 pivot on R!
    const p = smoothstep(clamp((u - 0.625) / 0.215, 0, 1));
    posFL = V.lerp(fStep2L, fStep4L, p); liftFL = arcLift(p, 0.028); yawFL = angleLerp(startYawF + 115 * DEG, startYawF + 540 * DEG, p);
  } else {
    posFL = fStep4L; yawFL = startYawF + 540 * DEG;
  }

  const pelvisF = evalSplineKeys(u, [
    [0.000, posF0],
    [0.145, V.lerp(footF0_L, fStep1R, 0.50)],
    [0.375, V.lerp(fStep1R, fStep2L, 0.54)],
    [0.630, V.lerp(fStep2L, fStep3R, 0.56)],
    [0.840, posFEnd],
    [1.000, posFEnd],
  ], 0.42);
  const wsF = evalSplineKeys(u, [
    [0.000, wsF0],
    [0.145,  0.020],
    [0.375, -0.020],
    [0.640,  0.024],
    [1.000, fFEnd.weightSide],
  ], 0.42);
  const bounceF = -0.010 * (Math.sin(clamp(u / 0.66, 0, 1) * Math.PI * 3) ** 2);
  const F = dancerBasis(pelvisF, fYaw);
  const feetF = { L: [posFL[0], liftFL, posFL[2]], R: [posFR[0], liftFR, posFR[2]], yawL: yawFL, yawR: yawFR, pelvisDip: bounceF, weightSide: wsF };

  // ---- HANDS: Beat 1 lift L.L-F.L overhead while keeping R-R nape wrap; Beat 2 release R-R; Beat 2-3.5 CW halo; Beat 3.5-4 catch Open Both (LR+RL) ----
  const tStart = computeHandTargets(startSt.hands, L, F, startSt.hand_high || 'none', startSt.position);
  const tEnd = computeHandTargets(endSt.hands, L, F, endSt.hand_high || 'none', endSt.position);
  const dipLNow = computeDancerDip(L, feetL), dipFNow = computeDancerDip(F, feetF);
  const fHeadTopNow = 1.598 + dipFNow * 0.75 + 0.108;
  const yHalo = Math.max(fHeadTopNow + 0.148, 1.855);
  const evalLLHalo = () => V.lerp(localToWorld(F, 0.145, yHalo, -0.115), [L.pos[0], yHalo + 0.02, L.pos[2]], 0.16);
  const earUp = localToWorld(F, 0.24, yHalo - 0.20, -0.18);
  const earDn = localToWorld(F, 0.25, yHalo - 0.24, -0.18);
  const rrHoldPos = clampHandPairClavicle(L, F, dipLNow, dipFNow, tStart.hands['L.R'], 1, 1, 0.625);
  const freeLR = anchorWorld('free_mid', L, F, 'L', 1);
  const freeFR = localToWorld(F, 0.16, 1.14, 0.22);
  const passPt = clampHandPairClavicle(L, F, dipLNow, dipFNow, V.mul(V.add(localToWorld(L, 0.28, 1.20, 0.04), localToWorld(F, 0.28, 1.20, -0.04)), 0.5), -1, -1, 0.625);

  // Keep L's right elbow smoothly behind F's nape through Beat 1, fading cleanly as R-R releases right on Beat 2 (u=0.34)!
  const napeW = 1 - smoothstep(clamp((u - 0.20) / 0.16, 0, 1));
  const haloW = smoothstep(clamp((u - 0.18) / 0.16, 0, 1)) * (1 - smoothstep(clamp((u - 0.72) / 0.18, 0, 1)));
  let armPoleOverrides = null;
  if (napeW > 0.02 || haloW > 0.02) {
    armPoleOverrides = {};
    if (napeW > 0.02) armPoleOverrides['L.R'] = { dir: V.add(V.mul(F.fwd, -1.0), [0, 0.24, 0]), weight: napeW };
    if (haloW > 0.02) armPoleOverrides['F.L'] = { dir: V.add(V.mul(F.fwd, 0.96), V.add([0, -0.34, 0], V.mul(F.right, -0.18))), weight: haloW * 0.82 };
  }

  const hands = {};
  let activeHolds = [];
  if (u < 0.32) {
    const pLift = smoother(clamp(u / 0.32, 0, 1));
    const rawLL = evalSplineKeys(pLift, [[0, tStart.hands['L.L']], [0.52, earUp], [1, evalLLHalo()]], 0.42);
    const llPos = clampHandPairClavicle(L, F, dipLNow, dipFNow, rawLL, -1, -1, 0.628, Math.min(rawLL[1], fHeadTopNow + 0.125) * pLift);
    hands['L.L'] = llPos; hands['F.L'] = llPos;
    hands['L.R'] = rrHoldPos; hands['F.R'] = rrHoldPos;
    activeHolds = [
      { pair: ['L.L', 'F.L'], pos: llPos, place: pLift > 0.5 ? 'F.head_above' : 'between_mid', grip: 'L_under_F' },
      { pair: ['L.R', 'F.R'], pos: rrHoldPos, place: 'F.R_shoulder_front', grip: 'handshake' },
    ];
  } else if (u < 0.72) {
    const pRel = smoother(clamp((u - 0.32) / 0.20, 0, 1));
    const rawLL = evalLLHalo();
    const llHalo = clampHandPairClavicle(L, F, dipLNow, dipFNow, rawLL, -1, -1, 0.628, Math.min(rawLL[1], fHeadTopNow + 0.125));
    hands['L.L'] = llHalo; hands['F.L'] = llHalo;
    hands['L.R'] = V.lerp(rrHoldPos, freeLR, pRel);
    hands['F.R'] = V.lerp(rrHoldPos, freeFR, pRel);
    activeHolds = [{ pair: ['L.L', 'F.L'], pos: llHalo, place: 'F.head_above', grip: 'L_under_F' }];
  } else {
    const p = smoother(clamp((u - 0.72) / 0.28, 0, 1));
    const hEnd = evalLLHalo();
    if (endSt.hands === 'LL') {
      const llPos = clampHandPairClavicle(L, F, dipLNow, dipFNow, evalSplineKeys(p, [[0, hEnd], [0.40, earDn], [1, tEnd.hands['L.L']]], 0.42), -1, -1, 0.628);
      hands['L.L'] = llPos; hands['F.L'] = llPos;
      hands['L.R'] = V.lerp(freeLR, tEnd.hands['L.R'], p);
      hands['F.R'] = V.lerp(freeFR, tEnd.hands['F.R'], p);
      activeHolds = [{ pair: ['L.L', 'F.L'], pos: llPos, place: p > 0.5 ? 'between_mid' : 'F.head_above', grip: 'L_under_F' }];
    } else {
      const llDrop = evalSplineKeys(p, [[0, hEnd], [0.35, earDn], [1, tEnd.hands['L.L']]], 0.42);
      const flDrop = evalSplineKeys(p, [[0, hEnd], [0.35, earDn], [0.68, passPt], [1, tEnd.hands['F.L']]], 0.42);
      hands['F.L'] = flDrop;
      hands['L.R'] = evalSplineKeys(p, [[0, freeLR], [0.68, passPt], [1, tEnd.hands['L.R']]], 0.42);
      hands['L.L'] = llDrop;
      hands['F.R'] = V.lerp(freeFR, tEnd.hands['F.R'], p);
      activeHolds = p > 0.74 ? tEnd.activeHolds : [];
    }
  }
  activeHolds = (activeHolds || []).filter(h => {
    const pA = h.pair && hands[h.pair[0]], pB = h.pair && hands[h.pair[1]];
    return pA && pB && V.len(V.sub(pA, pB)) <= 0.032;
  }).map(h => ({ ...h, pos: V.lerp(hands[h.pair[0]], hands[h.pair[1]], 0.5) }));

  return { L, F, hands, activeHolds, contacts: [], feetL, feetF, beats: '123', tr, armPoleOverrides };
}

// 8-Beat Composite Inside Turn (1234: L CBL parallel-feet + F 1:R, 2:L straight wind-up +15°, 3+4:R ball-of-foot -360° CCW pivot;
// 5678: F 5:L fwd, 6:R fwd in front of L, 7:both-feet -180° CCW pivot onto L + L executes ANY chosen 567 Leader Action!)
function evaluateFullBarInsideTurn(u, move, startSt, endSt, slotFlipped, tr, carry = null) {
  const dirSign = slotFlipped ? -1 : 1;
  const baseYawF = slotFlipped ? 0 : Math.PI;
  const angleLerp = (a, b, t) => a + (b - a) * t;
  const arcLift = (t, h) => h * (Math.sin(t * Math.PI) ** 1.15);

  const midSt = tr?.midSt || move.mid_state;
  const l567Id = tr?.leader567 || move.leader_567_default || 'basic';
  const l567Move = GRAPH_DATA.moves[l567Id] || GRAPH_DATA.moves.basic;
  const turns123 = move.motion?.turns || { L_deg: -180, F_deg: -540 };
  const style = move.motion?.style || '';

  // ---- Start & End frames for Follower ----
  const bFStart = dancerBasis([dirSign * stateDistance(startSt), 0, 0], baseYawF + positionBaseYawOffsetF(startSt.position));
  const fFStartStatic = staticFeetForRole(bFStart, 'F', 1, startSt.stance_prep, startSt.position);
  const posF0 = carry?.F?.pelvis || computeSettlePelvis(fFStartStatic.L, fFStartStatic.R, bFStart);
  const footF0_L = carry?.F?.L || fFStartStatic.L;
  const footF0_R = carry?.F?.R || fFStartStatic.R;
  const yawF0_L = carry?.F?.yawL ?? bFStart.yaw;
  const yawF0_R = carry?.F?.yawR ?? bFStart.yaw;
  const wsF0 = carry?.F?.weightSide ?? fFStartStatic.weightSide;

  const endRel = resolveStateRel(endSt);
  const extraEndYawDeg = (positionBaseYawOffsetF(endSt.position) / DEG) + (endRel.F_yaw_deg || 0);
  const bFEnd = dancerBasis(
    [-dirSign * stateDistance(endSt), 0, 0],
    bFStart.yaw + (-540 + extraEndYawDeg) * DEG
  );
  const fFEnd = staticFeetForRole(bFEnd, 'F', 1, endSt.stance_prep, endSt.position);
  const posFEnd = computeSettlePelvis(fFEnd.L, fFEnd.R, bFEnd);

  // ---- UNIFIED 8-BEAT FOLLOWER MOTION (ONE continuous smooth -540° traveling spin!) ----
  const f3R = [-dirSign * 0.44, 0, -dirSign * 0.06];
  const pb0Fwd = V.dot(V.sub(footF0_L, bFStart.pos), bFStart.fwd);
  const p3Fwd = V.dot(V.sub(f3R, bFStart.pos), bFStart.fwd);
  const trav123 = p3Fwd - pb0Fwd;
  const f1R = localToWorld(bFStart, pb0Fwd + trav123 * 0.32, 0,  0.09);
  const f2L = localToWorld(bFStart, pb0Fwd + trav123 * 0.68, 0, -0.07);
  const f5L = [fFEnd.L[0], 0,  dirSign * 0.05];
  const f6R = [fFEnd.R[0], 0, -dirSign * 0.03];

  const fYawDeg = evalSplineKeys(u, [
    [0.000,    0],
    [0.070,    0],
    [0.175,   14],
    [0.240,  -30],
    [0.320, -132],
    [0.440, -278],
    [0.560, -398],
    [0.690, -486 + extraEndYawDeg * 0.35],
    [0.820, -534 + extraEndYawDeg * 0.88],
    [0.920, -540 + extraEndYawDeg],
    [1.000, -540 + extraEndYawDeg],
  ], 0.45);
  const fYaw = bFStart.yaw + fYawDeg * DEG;

  let posFR = footF0_R, liftFR = 0, yawFR = yawF0_R;
  if (u < 0.095) {
    const p = smoothstep(clamp(u / 0.095, 0, 1));
    posFR = V.lerp(footF0_R, f1R, p); liftFR = arcLift(p, 0.048); yawFR = angleLerp(yawF0_R, bFStart.yaw, p);
  } else if (u < 0.195) {
    posFR = f1R; yawFR = bFStart.yaw;
  } else if (u < 0.305) {
    const p = smoothstep(clamp((u - 0.195) / 0.110, 0, 1));
    posFR = V.lerp(f1R, f3R, p); liftFR = arcLift(p, 0.050); yawFR = angleLerp(bFStart.yaw, fYaw, p);
  } else if (u < 0.545) {
    posFR = f3R;
    liftFR = 0.014 * Math.sin(Math.PI * clamp((u - 0.305) / 0.240, 0, 1));
    yawFR = fYaw;
  } else if (u < 0.700) {
    const p = smoothstep(clamp((u - 0.545) / 0.155, 0, 1));
    posFR = V.lerp(f3R, f6R, p);
    liftFR = arcLift(p, 0.044);
    yawFR = fYaw;
  } else if (u < 0.885) {
    const p = smoothstep(clamp((u - 0.700) / 0.185, 0, 1));
    posFR = V.lerp(f6R, fFEnd.R, p);
    liftFR = 0.012 * Math.sin(p * Math.PI);
    yawFR = angleLerp(fYaw, bFEnd.yaw, smoothstep(clamp((p - 0.55) / 0.45, 0, 1)));
  } else {
    posFR = fFEnd.R; yawFR = bFEnd.yaw;
  }

  let posFL = footF0_L, liftFL = 0, yawFL = yawF0_L;
  if (u < 0.095) {
    posFL = footF0_L; yawFL = yawF0_L;
  } else if (u < 0.205) {
    const p = smoothstep(clamp((u - 0.095) / 0.110, 0, 1));
    posFL = V.lerp(footF0_L, f2L, p); liftFL = arcLift(p, 0.048); yawFL = angleLerp(yawF0_L, bFStart.yaw, p);
  } else if (u < 0.305) {
    posFL = f2L; yawFL = bFStart.yaw;
  } else if (u < 0.560) {
    const p = smoothstep(clamp((u - 0.305) / 0.255, 0, 1));
    const wIn = smoothstep(clamp(p / 0.38, 0, 1));
    const wOut = smoothstep(clamp((p - 0.58) / 0.42, 0, 1));
    const orbitPt = localToWorld(dancerBasis(f3R, fYaw), -0.01, 0, -0.14);
    posFL = V.lerp(V.lerp(f2L, orbitPt, wIn), f5L, wOut);
    liftFL = 0.034 * Math.sin(p * Math.PI);
    yawFL = angleLerp(bFStart.yaw, fYaw, smoothstep(clamp(p / 0.45, 0, 1)));
  } else if (u < 0.700) {
    posFL = f5L;
    liftFL = 0.010 * Math.sin(Math.PI * clamp((u - 0.560) / 0.140, 0, 1));
    yawFL = fYaw;
  } else if (u < 0.885) {
    const p = smoothstep(clamp((u - 0.700) / 0.185, 0, 1));
    posFL = V.lerp(f5L, fFEnd.L, p);
    liftFL = 0.010 * Math.sin(p * Math.PI);
    yawFL = angleLerp(fYaw, bFEnd.yaw, smoothstep(clamp((p - 0.55) / 0.45, 0, 1)));
  } else {
    posFL = fFEnd.L; yawFL = bFEnd.yaw;
  }

  const pelvisF = evalSplineKeys(u, [
    [0.000, posF0],
    [0.095, V.lerp(footF0_L, f1R, 0.54)],
    [0.205, V.lerp(f1R, f2L, 0.56)],
    [0.320, V.lerp(f2L, f3R, 0.76)],
    [0.450, V.lerp(f3R, f5L, 0.36)],
    [0.575, V.lerp(f3R, f5L, 0.82)],
    [0.705, V.lerp(f5L, f6R, 0.56)],
    [0.865, posFEnd],
    [1.000, posFEnd],
  ], 0.45);
  const wsF = evalSplineKeys(u, [
    [0.000, wsF0],
    [0.095,  0.020],
    [0.205, -0.020],
    [0.360,  0.016],
    [0.570, -0.018],
    [0.705,  0.016],
    [0.880, fFEnd.weightSide],
    [1.000, fFEnd.weightSide],
  ], 0.45);
  const bounceF = -0.009 * (Math.sin(clamp(u / 0.88, 0, 1) * Math.PI * 6) ** 2);
  const F = dancerBasis(pelvisF, fYaw);
  const feetF = { L: [posFL[0], liftFL, posFL[2]], R: [posFR[0], liftFR, posFR[2]], yawL: yawFL, yawR: yawFR, pelvisDip: bounceF, weightSide: wsF };

  // ---- Leader 1234 evaluator (standard parallel-feet CBL!) ----
  const evalNom123 = buildNominalBodyEvaluator(move, startSt, midSt, slotFlipped);
  const fw123 = resolveFootworkPreset(move, startSt.beat, startSt.position);
  const lOpts123 = { turnDeg: turns123.L_deg, isSlotSwapL: true, isLInsideTurn: true, carry: carry?.L };

  let sc;
  if (u < 0.5) {
    const u1 = clamp(u * 2, 0, 1);
    const solvedL = evaluatePinnedFootwork((t) => evalNom123('L', t), 'L', startSt, midSt, u1, fw123, lOpts123);
    sc = evaluateStandardMove3D(move, startSt, midSt, slotFlipped, u1, carry, tr, { L: solvedL.basis, feetL: solvedL.feet, F, feetF });
  } else {
    const u2 = clamp((u - 0.5) * 2, 0, 1);
    const carryLMid = evaluatePinnedFootwork((t) => evalNom123('L', t), 'L', startSt, midSt, 1.0, fw123, lOpts123).endSnap;
    sc = evaluateStandardMove3D(l567Move, midSt, endSt, !slotFlipped, u2, { L: carryLMid, F: null }, tr, { F, feetF });
    if (u < 0.66 && style !== 'inside_turn_crossed_LL_RR_to_RR_LL') {
      const sc1End = evaluateStandardMove3D(move, startSt, midSt, slotFlipped, 1.0, carry, tr, { L: sc.L, feetL: sc.feetL, F, feetF });
      const bf = smoother(clamp((u - 0.50) / 0.16, 0, 1));
      for (const k of ['L.L', 'L.R', 'F.L', 'F.R']) {
        if (sc1End.hands[k] && sc.hands[k]) sc.hands[k] = V.lerp(sc1End.hands[k], sc.hands[k], bf);
      }
      if (sc1End.activeHolds?.length || sc.activeHolds?.length) {
        sc.activeHolds = bf < 0.5 ? sc1End.activeHolds : sc.activeHolds;
      }
    }
  }

  // ---- Unified 8-Beat Non-Colliding Hand Choreography for Crossed Inside Turn (LL/RR -> RR/LL) ----
  if (style === 'inside_turn_crossed_LL_RR_to_RR_LL' && u < 0.80) {
    const Lcur = sc.L;
    const tS = computeHandTargets(startSt.hands, Lcur, F, startSt.hand_high || 'none', startSt.position);
    const dipL = computeDancerDip(Lcur, sc.feetL), dipF = computeDancerDip(F, sc.feetF);
    const fHeadTopCur = 1.598 + dipF * 0.75 + 0.108;
    const yCrown1 = Math.max(fHeadTopCur + 0.155, 1.86);
    const yCrown2 = yCrown1 + 0.025;
    const crownLL = V.lerp(localToWorld(F, 0.145, yCrown1, -0.115), [Lcur.pos[0], yCrown1 + 0.02, Lcur.pos[2]], 0.16);
    const crownRR = V.lerp(localToWorld(F, 0.145, yCrown2,  0.115), [Lcur.pos[0], yCrown2 + 0.02, Lcur.pos[2]], 0.16);
    const safeLowFront = (y, sideSign) => {
      const pLFront = localToWorld(Lcur, 0.30, y, sideSign * 0.17);
      const toF = V.norm([F.pos[0] - Lcur.pos[0], 0, F.pos[2] - Lcur.pos[2]]);
      const pMid = [Lcur.pos[0] + toF[0] * 0.30 + Lcur.fwd[0] * 0.10, y, Lcur.pos[2] + toF[2] * 0.30 + Lcur.fwd[2] * 0.10];
      return V.lerp(pLFront, pMid, 0.45);
    };
    const guardHeadsIT = (pt) => {
      let p = [pt[0], pt[1], pt[2]];
      for (const h of [[F.pos[0], 1.598 + dipF * 0.75, F.pos[2]], [Lcur.pos[0], 1.630 + dipL * 0.75, Lcur.pos[2]]]) {
        const d = V.sub(p, h), len = V.len(d);
        if (len < 0.215 && len > 1e-4) {
          const push = V.mul(d, 0.215 / len);
          p = [h[0] + push[0], Math.max(p[1], h[1] + push[1]), h[2] + push[2]];
        }
      }
      return p;
    };

    const llStartSafe = safeLowFront(1.24, -1);
    const llLowSafe = safeLowFront(0.96, -1);
    let llRaw;
    if (u < 0.18) {
      llRaw = evalSplineKeys(smoother(u / 0.18), [[0, tS.hands['L.L']], [0.45, llStartSafe], [1, crownLL]], 0.42);
    } else if (u < 0.32) {
      llRaw = crownLL;
    } else if (u < 0.46) {
      const sideOut = safeLowFront(1.36, -1.20);
      llRaw = evalSplineKeys(smoother((u - 0.32) / 0.14), [[0, crownLL], [0.48, sideOut], [1, llLowSafe]], 0.42);
    } else if (u < 0.58) {
      llRaw = llLowSafe;
    } else {
      llRaw = V.lerp(llLowSafe, sc.hands['L.L'], smoother(clamp((u - 0.58) / 0.18, 0, 1)));
    }
    const llSafe = guardHeadsIT(llRaw);
    const llClamped = clampHandPairClavicle(Lcur, F, dipL, dipF, llSafe, -1, -1, 0.628, Math.min(llSafe[1], fHeadTopCur + 0.130));
    const llEndW = smoother(clamp((u - 0.70) / 0.10, 0, 1));
    const llPos = V.lerp(llClamped, sc.hands['L.L'], llEndW);

    const rrLowSafe = safeLowFront(0.96, 1);
    let rrRaw;
    if (u < 0.34) {
      rrRaw = V.lerp(tS.hands['L.R'], rrLowSafe, smoother(clamp(u / 0.14, 0, 1)));
    } else if (u < 0.50) {
      const sideUp = safeLowFront(1.42, 1.25);
      rrRaw = evalSplineKeys(smoother((u - 0.34) / 0.16), [[0, rrLowSafe], [0.48, sideUp], [1, crownRR]], 0.42);
    } else if (u < 0.64) {
      rrRaw = crownRR;
    } else {
      const sideDn = safeLowFront(1.38, 1.15);
      rrRaw = evalSplineKeys(smoother(clamp((u - 0.64) / 0.16, 0, 1)), [[0, crownRR], [0.45, sideDn], [1, sc.hands['L.R']]], 0.42);
    }
    const rrSafe = guardHeadsIT(rrRaw);
    const rrClamped = clampHandPairClavicle(Lcur, F, dipL, dipF, rrSafe, 1, 1, 0.628, Math.min(rrSafe[1], fHeadTopCur + 0.135));
    const rrEndW = smoother(clamp((u - 0.70) / 0.10, 0, 1));
    const rrPos = V.lerp(rrClamped, sc.hands['L.R'], rrEndW);

    sc.hands['L.L'] = llPos; sc.hands['F.L'] = V.lerp(llClamped, sc.hands['F.L'], llEndW);
    sc.hands['L.R'] = rrPos; sc.hands['F.R'] = V.lerp(rrClamped, sc.hands['F.R'], rrEndW);
    if (u < 0.70) {
      sc.activeHolds = [
        { pair: ['L.L', 'F.L'], pos: llPos, place: (u > 0.14 && u < 0.36) ? 'F.head_above' : 'between_low', grip: 'L_under_F' },
        { pair: ['L.R', 'F.R'], pos: rrPos, place: (u > 0.46 && u < 0.68) ? 'F.head_above' : 'between_mid', grip: 'handshake' },
      ];
    }

    const wFL = smoothstep(clamp((u - 0.10) / 0.08, 0, 1)) * (1 - smoothstep(clamp((u - 0.34) / 0.10, 0, 1)));
    const wFR = smoothstep(clamp((u - 0.42) / 0.08, 0, 1)) * (1 - smoothstep(clamp((u - 0.66) / 0.10, 0, 1)));
    const wLRLow = smoothstep(clamp((u - 0.06) / 0.08, 0, 1)) * (1 - smoothstep(clamp((u - 0.32) / 0.08, 0, 1)));
    if (wFL > 0.02 || wFR > 0.02 || wLRLow > 0.02) {
      sc.armPoleOverrides = { ...(sc.armPoleOverrides || {}) };
      if (wFL > 0.02) {
        sc.armPoleOverrides['F.L'] = { dir: V.add(V.mul(F.fwd, 0.96), V.add([0, -0.34, 0], V.mul(F.right, -0.18))), weight: wFL * 0.82 };
        sc.armPoleOverrides['L.L'] = { dir: V.add(V.mul(Lcur.fwd, 0.25), V.add([0, 0.20, 0], V.mul(Lcur.right, -1.05))), weight: wFL * 0.80 };
      }
      if (wFR > 0.02) {
        sc.armPoleOverrides['F.R'] = { dir: V.add(V.mul(F.fwd, 0.96), V.add([0, -0.34, 0], V.mul(F.right,  0.18))), weight: wFR * 0.82 };
        sc.armPoleOverrides['L.R'] = { dir: V.add(V.mul(Lcur.fwd, 0.25), V.add([0, 0.20, 0], V.mul(Lcur.right,  1.05))), weight: wFR * 0.80 };
      } else if (wLRLow > 0.02) {
        sc.armPoleOverrides['L.R'] = { dir: V.add(V.mul(Lcur.fwd, 0.90), V.add([0, -0.60, 0], V.mul(Lcur.right, 0.85))), weight: wLRLow };
        sc.armPoleOverrides['F.R'] = { dir: V.add(V.mul(F.fwd, 0.55), V.add([0, -0.70, 0], V.mul(F.right, 0.85))), weight: wLRLow };
      }
    }
  }

  sc.activeHolds = (sc.activeHolds || []).filter(h => {
    const pA = h.pair && sc.hands[h.pair[0]], pB = h.pair && sc.hands[h.pair[1]];
    return pA && pB && V.len(V.sub(pA, pB)) <= 0.032;
  }).map(h => ({ ...h, pos: V.lerp(sc.hands[h.pair[0]], sc.hands[h.pair[1]], 0.5) }));

  return { ...sc, beats: '123567' };
}

function evaluateScene3D(u) {
  const dirSign = state.slotFlipped ? -1 : 1;
  const baseYawL = state.slotFlipped ? Math.PI : 0;
  const baseYawF = state.slotFlipped ? 0 : Math.PI;
  const tr = getActiveTransition();

  // Static Pose mode (true On2 split stance matching pre_1 / pre_5!)
  if (!tr) {
    const st = state.curState;
    const rel = resolveStateRel(st);
    const dist = stateDistance(st);
    const offL = resolvePrepOffsetL(st, dirSign);
    const bL = dancerBasis(offL, baseYawL + positionBaseYawOffsetL(st.position) + (rel.L_yaw_deg || 0) * DEG);
    const bF = dancerBasis([dirSign * dist, 0, 0], baseYawF + positionBaseYawOffsetF(st.position) + (rel.F_yaw_deg || 0) * DEG);
    const feetL = staticFeetForRole(bL, 'L', st.beat, st.stance_prep, st.position);
    const feetF = staticFeetForRole(bF, 'F', st.beat, st.stance_prep, st.position);
    const is123 = st.beat === 1;
    const posL = st.position === 'open_slot'
      ? bL.pos
      : computeSettlePelvis(is123 ? feetL.R : feetL.L, is123 ? feetL.L : feetL.R, bL);
    const posF = computeSettlePelvis(is123 ? feetF.L : feetF.R, is123 ? feetF.R : feetF.L, bF);
    const L = dancerBasis(posL, bL.yaw);
    const F = dancerBasis(posF, bF.yaw);
    const t = computeHandTargets(st.hands, L, F, st.hand_high || 'none', st.position);
    const armPoleOverrides = (st.position === 'side_L' && st.hands === 'LL+RR@F.Rsh')
      ? { 'L.R': { dir: V.add(V.mul(F.fwd, -1.0), [0, 0.24, 0]), weight: 1.0 } }
      : null;
    return { L, F, hands: t.hands, activeHolds: t.activeHolds, contacts: t.contacts, feetL, feetF, beats: null, tr: null, armPoleOverrides };
  }

  const move = GRAPH_DATA.moves[tr.moveId];
  const { startSt, endSt } = tr;
  const motion = move.motion || { travel: 'in_place', turns: { L_deg: 0, F_deg: 0 }, style: 'basic' };
  const style = motion.style || 'basic';
  const carry = (state.mode3d === 'combo' && state.activeComboId && state.comboStepIdx > 0)
    ? getComboStepCarry(state.activeComboId, state.comboStepIdx)
    : null;
  if (style === 'open_slot_to_side_L_wrap_8beat') {
    return evaluateFullBarOpenSlotToSideLWrap(u, startSt, endSt, state.slotFlipped, tr, carry);
  }
  if (style === 'outside_turn_side_L_LL') {
    return evaluateSideLOutsideTurnLL(u, startSt, endSt, state.slotFlipped, tr, carry);
  }
  if (move.mid_state && motion.full_bar) {
    return evaluateFullBarInsideTurn(u, move, startSt, endSt, state.slotFlipped, tr, carry);
  }
  return evaluateStandardMove3D(move, startSt, endSt, state.slotFlipped, u, carry, tr, null);
}

function evaluateStandardMove3D(move, startSt, endSt, slotFlipped, u, carry, tr, overrides = null) {
  const dirSign = slotFlipped ? -1 : 1;
  const baseYawL = slotFlipped ? Math.PI : 0;
  const baseYawF = slotFlipped ? 0 : Math.PI;
  const motion = move.motion || { travel: 'in_place', turns: { L_deg: 0, F_deg: 0 }, style: 'basic' };
  const style = motion.style || 'basic';
  const turns = motion.turns || { L_deg: 0, F_deg: 0 };
  const isSlotSwap = motion.travel === 'cbl_right' || motion.travel === 'cbl_left_apache';
  const isFRTPivot = !!((style.startsWith('f_right_turn') || style === 'f_rt_shadow_rev_R') && turns.F_deg === 360);
  const isFLTPivot = !!(style.startsWith('f_left_turn') && turns.F_deg === -360);
  const isFCBLPivot = !!(isSlotSwap && Math.abs(turns.F_deg) === 180);
  const isFInsideTurnPivot = !!(isSlotSwap && (style.startsWith('inside_turn') || style.startsWith('outside_turn') || style.startsWith('apache')));
  const isLInsideTurn = !!(isSlotSwap && (style.startsWith('inside_turn') || style.startsWith('outside_turn')));
  const isLTurnAwayPivot = style === 'f_right_turn_LR_l_turn_away';
  const isOpenSlotSideBasic = (style === 'basic' && startSt.position === 'open_slot' && endSt.position === 'open_slot');
  const isLRightTurn270OpenSlot = style === 'l_right_turn_behind_back_LR_to_RR_270';
  const isLPizzaRT = style === 'l_rt_pizza_LL_shoulder_drop_RR' || style === 'l_rt_pizza_Lsh_to_free';
  const isLRightTurn360 = !!(startSt.beat === 5 && !isSlotSwap && turns.L_deg === 360 && !isLRightTurn270OpenSlot && (style.startsWith('l_right_turn_') || isLPizzaRT));
  const isLMirrorLT = style === 'l_lt_crossed_RR_over_LL_shoulder_slide';
  const isFOverhead360 = style === 'l_right_turn_pizza_RR' || style === 'l_right_turn_pizza_LR' || style === 'l_right_turn_double_pizza_to_LL' || style === 'l_rt_pizza_LL_shoulder_drop_RR';
  const isLPizzaOverhead = isFOverhead360 || style === 'l_rt_pizza_half_to_shadow_rev' || isLMirrorLT;
  const isLShadowRevExit180 = style === 'l_lt_shadow_rev_180_to_open';
  const isFRTLeader = !!((isFRTPivot || isFLTPivot) && !isLTurnAwayPivot && style !== 'f_rt_shadow_rev_R' && stateDistance(endSt) >= 0.52);
  const beatsStr = motion.full_bar ? '123567' : (startSt.beat === 1 ? '123' : '567');

  const startRel = resolveStateRel(startSt);
  const endRel = resolveStateRel(endSt);
  const m = clamp((u - 0.14) / 0.74, 0, 1);
  const s = smoother(m);

  const lYaw1 = (endRel.L_yaw_deg || 0) * DEG;
  const fYaw1 = (endRel.F_yaw_deg || 0) * DEG;
  const isPrepEnd = (lYaw1 !== 0 || fYaw1 !== 0) && turns.L_deg === 0 && turns.F_deg === 0;
  const prepBlend = isPrepEnd ? smoother(clamp((m - 0.28) / 0.72, 0, 1)) : s;

  const evalNominalBody = buildNominalBodyEvaluator(move, startSt, endSt, slotFlipped);
  const fwPreset = resolveFootworkPreset(move, startSt.beat, startSt.position);
  const solvedL = overrides?.L ? null : evaluatePinnedFootwork((t) => evalNominalBody('L', t), 'L', startSt, endSt, u, fwPreset, { turnDeg: turns.L_deg, isSlotSwapL: isSlotSwap, isLInsideTurn, isFRightTurnLeader: isFRTLeader, isLTurnAwayPivot, isOpenSlotSideBasic, isLRightTurn270OpenSlot, isLPizzaRT, isLRightTurn360, isLMirrorLT, isLPizzaOverhead, isLShadowRevExit180, carry: carry?.L });
  const solvedF = overrides?.F ? null : evaluatePinnedFootwork((t) => evalNominalBody('F', t), 'F', startSt, endSt, u, fwPreset, { turnDeg: turns.F_deg, travelingF: isSlotSwap, isFRightTurnPivot: isFRTPivot, isFLeftTurnPivot: isFLTPivot, isFCBLPivot, isFInsideTurnPivot, isLPizzaOverhead, isFOverhead360, carry: carry?.F });
  const L = overrides?.L || solvedL.basis;
  const F = overrides?.F || solvedF.basis;
  const feetL = overrides?.feetL || solvedL.feet;
  const feetF = overrides?.feetF || solvedF.feet;

  // 2. Start & End Hand Targets in Current Dancer Frames
  const tStart = computeHandTargets(startSt.hands, L, F, startSt.hand_high || 'none', startSt.position);
  const tEnd = computeHandTargets(endSt.hands, L, F, endSt.hand_high || 'none', endSt.position);
  const handBlend = isPrepEnd ? prepBlend : s;
  const hands = {};
  for (const k of ['L.L', 'L.R', 'F.L', 'F.R']) hands[k] = V.lerp(tStart.hands[k], tEnd.hands[k], handBlend);
  let activeHolds = handBlend < 0.5 ? tStart.activeHolds : tEnd.activeHolds;
  let contacts = handBlend < 0.5 ? tStart.contacts : tEnd.contacts;
  let armPoleOverrides = (startSt.position === 'side_L' && startSt.hands === 'LL+RR@F.Rsh' && endSt.position === 'side_L')
    ? { 'L.R': { dir: V.add(V.mul(F.fwd, -1.0), [0, 0.24, 0]), weight: 1.0 } }
    : null;

  // 3. Semantic Mid-Motion Hand Checkpoints (dispatched by move family)
  const fHead = localToWorld(F, 0.02, 1.88, 0);
  const moveCtx = {
    style, startSt, endSt, u, m, s, handBlend, dirSign, baseYawL, baseYawF,
    L, F, feetL, feetF, tStart, tEnd, fHead, hands, activeHolds, contacts, armPoleOverrides,
  };
  if (!evaluateLeaderTurnHands(moveCtx) && !evaluateFollowerTurnHands(moveCtx)) {
    evaluateSlotAndWrapHands(moveCtx);
  }
  // Global Hold-Orb Integrity Invariant (eliminates static floating orbs across all 58 moves):
  // An orb only illuminates when both live hands physically converge (<= 3.2 cm) and always tracks their live midpoint!
  activeHolds = (moveCtx.activeHolds || [])
    .map(h => {
      const a = h.pair?.[0], b = h.pair?.[1];
      if (!a || !b || !hands[a] || !hands[b]) return null;
      const gap = V.len(V.sub(hands[a], hands[b]));
      if (gap > 0.032) return null;
      return { ...h, pos: V.lerp(hands[a], hands[b], 0.5) };
    })
    .filter(Boolean);
  contacts = (moveCtx.contacts || []).map(c => (
    c.hand && hands[c.hand] ? { ...c, pos: hands[c.hand] } : c
  ));
  armPoleOverrides = moveCtx.armPoleOverrides;

  // Authentic Salsa On2 Head Spotting & upper-body lead dissociation (Yoshida 2022; Guo 2026)
  // Covers Follower Right Turn (+360°), Follower Left Turn (-360°), and Leader 360° Right/Left Turns.
  const evalSpotOffset = (turnFrac, maxDeg = 65) => {
    const spotFrac = clamp(evalSplineKeys(turnFrac, [
      [0.00, 0.000],
      [0.16, 0.025],
      [0.32, 0.135],
      [0.50, 0.500],
      [0.68, 0.875],
      [0.84, 0.975],
      [1.00, 1.000],
    ], 0.38), 0, 1);
    return clamp((spotFrac - turnFrac) * Math.PI * 2, -maxDeg * DEG, maxDeg * DEG);
  };
  let fHeadYawOff = 0, fChestYawOff = 0, spinProgF = 0;
  let lHeadYawOff = 0, lChestYawOff = 0, spinProgL = 0;
  if (isFRTPivot) {
    const turnFrac = clamp((F.yaw - baseYawF) / (Math.PI * 2), 0, 1);
    fHeadYawOff = evalSpotOffset(turnFrac, 65);
    // Subtle ribcage/shoulder lead (+12° max) through prep & Beat 3 spin, squaring smoothly by Beat 4
    fChestYawOff = 12 * DEG * (Math.sin(Math.PI * smoothstep(clamp((u - 0.28) / 0.64, 0, 1))) ** 1.6);
    spinProgF = turnFrac;
  } else if (isFLTPivot) {
    const fStartYaw = baseYawF + positionBaseYawOffsetF(startSt.position) + (startRel.F_yaw_deg || 0) * DEG;
    const turnFrac = clamp((fStartYaw - F.yaw) / (Math.PI * 2), 0, 1);
    fHeadYawOff = -evalSpotOffset(turnFrac, 65);
    // Counter-torque elastic check: chest compresses +5° CW into L's right palm on Beat 2, then pushes off
    // leading the pelvis -13° CCW into the spin before squaring smoothly at Beat 4.
    const cWind = 5 * DEG * (Math.sin(Math.PI * smoothstep(clamp((u - 0.14) / 0.30, 0, 1))) ** 2);
    const cLead = -13 * DEG * (Math.sin(Math.PI * smoothstep(clamp((u - 0.32) / 0.62, 0, 1))) ** 1.6);
    fChestYawOff = cWind + cLead;
    spinProgF = turnFrac;
  }
  if (Math.abs(turns.L_deg) === 360) {
    const lTurnSign = Math.sign(turns.L_deg);
    const lStartYaw = baseYawL + positionBaseYawOffsetL(startSt.position) + (startRel.L_yaw_deg || 0) * DEG;
    const turnFracL = clamp(((L.yaw - lStartYaw) * lTurnSign) / (Math.PI * 2), 0, 1);
    lHeadYawOff = lTurnSign * evalSpotOffset(turnFracL, 60);
    lChestYawOff = lTurnSign * 9 * DEG * (Math.sin(Math.PI * smoothstep(clamp((u - 0.28) / 0.64, 0, 1))) ** 1.6);
    spinProgL = turnFracL;
  }

  return { L, F, hands, activeHolds, contacts, feetL, feetF, fHeadYawOff, fChestYawOff, lHeadYawOff, lChestYawOff, spinProgF, spinProgL, beats: beatsStr, tr, armPoleOverrides };
}

// ============================================================
// PHASE 3 BIOMECHANICS: CENTROIDAL DYNAMICS, LIPM & INERTIAL HAND FILTER
// ============================================================
const _phase3HeldCache = new Map();

function computePhase3Dynamics(evalBaseFn, u, sc0, cacheKey = null) {
  if (!sc0 || !sc0.tr) {
    return { sc: sc0, dynL: null, dynF: null, springBreath: 0 };
  }
  const is8 = sc0.beats === '123567';
  const h = is8 ? 0.030 : 0.052; // ~85-95ms biomechanical inertia window
  const T = (is8 ? 8 : 4) * (60 / 150); // Reference 150 BPM social Salsa timing
  const dt = h * T;
  const scM2 = evalBaseFn(clamp(u - 2 * h, 0, 1));
  const scM1 = evalBaseFn(clamp(u -     h, 0, 1));
  const sc   = sc0;
  const scP1 = evalBaseFn(clamp(u +     h, 0, 1));
  const scP2 = evalBaseFn(clamp(u + 2 * h, 0, 1));

  // Smooth C2 boundary taper so seam at u=0 and u=1 has exact 0.00cm continuity
  const edgeW = smoother(clamp(u / 0.08, 0, 1)) * smoother(clamp((1 - u) / 0.08, 0, 1));
  const uLag = clamp(u - (is8 ? 0.018 : 0.032) * edgeW, 0, 1);
  const scLag = evalBaseFn(uLag);
  // Zero-phase 5-point binomial musculoskeletal inertial stencil (~24ms tap, Hatze 1977 neuromuscular low-pass)
  // Attenuates any high-frequency (>6 Hz) velocity/curvature kinks while preserving 99% of musical beat accents!
  const hM = is8 ? 0.009 : 0.015;
  const scHM2 = evalBaseFn(clamp(u - 2 * hM, 0, 1));
  const scHM1 = evalBaseFn(clamp(u -     hM, 0, 1));
  const scHP1 = evalBaseFn(clamp(u +     hM, 0, 1));
  const scHP2 = evalBaseFn(clamp(u + 2 * hM, 0, 1));

  const calcKin = (m2, m1, cur, p1, p2, lag) => {
    // 5-pt Savitzky-Golay linear velocity & quadratic acceleration (zero-phase low-pass!)
    const vx = (-2 * m2.pos[0] - m1.pos[0] + p1.pos[0] + 2 * p2.pos[0]) / (10 * dt);
    const vz = (-2 * m2.pos[2] - m1.pos[2] + p1.pos[2] + 2 * p2.pos[2]) / (10 * dt);
    const v = [vx, 0, vz];
    const ax = ((2 * m2.pos[0] - m1.pos[0] - 2 * cur.pos[0] - p1.pos[0] + 2 * p2.pos[0]) / (7 * dt * dt)) * edgeW;
    const az = ((2 * m2.pos[2] - m1.pos[2] - 2 * cur.pos[2] - p1.pos[2] + 2 * p2.pos[2]) / (7 * dt * dt)) * edgeW;
    const aMag = Math.hypot(ax, az);
    const aCap = aMag > 3.6 ? (3.6 / aMag) : 1;
    const a = [ax * aCap, 0, az * aCap];

    const omegaY = (shortestAngle(p1.yaw - m1.yaw)) / (2 * dt);
    const aFwd = V.dot(a, cur.fwd);
    const aRight = V.dot(a, cur.right);
    const spinW = smoother(clamp((Math.abs(omegaY) - 1.4) / 4.8, 0, 1));

    // Authentic Latin forward poise (+1.8 deg) + smooth tanh-bounded LIPM dynamic acceleration lean.
    // During fast vertical spins (spinW -> 1), dancers pull strictly upright onto the vertical spin axis!
    const spinVertF = 1 - 0.90 * spinW;
    const rawLeanF = 0.60 * Math.atan2(aFwd, 9.81);
    const rawLeanR = 0.60 * Math.atan2(aRight, 9.81);
    const leanFwd   = (1.8 * DEG + (3.8 * DEG) * Math.tanh(rawLeanF / (3.8 * DEG))) * spinVertF;
    const leanRight = (3.4 * DEG) * Math.tanh(rawLeanR / (3.4 * DEG)) * (1 - 0.70 * spinW);
    const chestLagYaw = (4.5 * DEG) * Math.tanh((shortestAngle(lag.yaw - cur.yaw) * 0.16 * edgeW) / (4.5 * DEG));
    return { v, a, omegaY, aFwd, aRight, spinW, leanFwd, leanRight, axialLift: 0.002 * spinW, chestLagYaw };
  };

  const dynL = calcKin(scM2.L, scM1.L, sc.L, scP1.L, scP2.L, scLag.L);
  const dynF = calcKin(scM2.F, scM1.F, sc.F, scP1.F, scP2.F, scLag.F);

  // Partner Spring-Damper Frame Elasticity (Chen et al., 2015) — active ONLY at chest/waist frame height,
  // smoothly fading to zero above y = 1.38..1.54m so overhead halo turns remain feather-light & collision-free!
  const lfVec = V.sub(sc.F.pos, sc.L.pos);
  const lfDist = Math.max(0.25, Math.hypot(lfVec[0], lfVec[2]));
  const lfDir = [lfVec[0] / lfDist, 0, lfVec[2] / lfDist];
  const vSep = V.dot(V.sub(dynF.v, dynL.v), lfDir);
  const baseBreath = 0.011 * Math.tanh((-vSep * 0.014) / 0.011) * edgeW;

  // Cache which hands are held at ANY time across the move so free-hand lag/tuck NEVER switches branches mid-move!
  let heldAnySet = cacheKey ? _phase3HeldCache.get(cacheKey) : null;
  if (!heldAnySet) {
    heldAnySet = new Set();
    for (let k = 0; k <= 8; k++) {
      const sK = evalBaseFn(k / 8);
      for (const hObj of (sK.activeHolds || [])) {
        heldAnySet.add(hObj.pair[0]);
        heldAnySet.add(hObj.pair[1]);
      }
    }
    if (cacheKey) {
      if (_phase3HeldCache.size > 128) _phase3HeldCache.clear();
      _phase3HeldCache.set(cacheKey, heldAnySet);
    }
  }

  const holdShiftByHand = {};
  for (const hObj of (sc.activeHolds || [])) {
    const lowW = 1 - smoother(clamp((hObj.pos[1] - 1.38) / 0.16, 0, 1));
    const shift = baseBreath * lowW;
    holdShiftByHand[hObj.pair[0]] = shift;
    holdShiftByHand[hObj.pair[1]] = shift;
  }

  const hands3 = {};
  for (const k of ['L.L', 'L.R', 'F.L', 'F.R']) {
    const cur = sc.hands[k];
    const pM2 = scHM2.hands[k] || cur, pM1 = scHM1.hands[k] || cur;
    const pP1 = scHP1.hands[k] || cur, pP2 = scHP2.hands[k] || cur;
    const maxStep = Math.max(V.len(V.sub(pM1, cur)), V.len(V.sub(pP1, cur)));
    const contW = edgeW * (1 - smoother(clamp((maxStep - 0.14) / 0.08, 0, 1)));
    const filt = [
      (pM2[0] + 4 * pM1[0] + 6 * cur[0] + 4 * pP1[0] + pP2[0]) / 16,
      (pM2[1] + 4 * pM1[1] + 6 * cur[1] + 4 * pP1[1] + pP2[1]) / 16,
      (pM2[2] + 4 * pM1[2] + 6 * cur[2] + 4 * pP1[2] + pP2[2]) / 16,
    ];
    const smoothCur = V.lerp(cur, filt, contW);
    if (holdShiftByHand[k] !== undefined) {
      const sh = holdShiftByHand[k];
      hands3[k] = [smoothCur[0] + lfDir[0] * sh, smoothCur[1], smoothCur[2] + lfDir[2] * sh];
    } else if (!heldAnySet.has(k)) {
      const lagPt = scLag.hands[k] || smoothCur;
      const role = k[0];
      const bCur = role === 'L' ? sc.L : sc.F;
      const bLag = role === 'L' ? scLag.L : scLag.F;
      const relLag = V.sub(lagPt, bLag.pos);
      const lf = V.dot(relLag, bLag.fwd);
      const lr = V.dot(relLag, bLag.right);
      const laggedInCur = localToWorld(bCur, lf, lagPt[1], lr);
      let pt = V.lerp(smoothCur, laggedInCur, 0.22 * edgeW);
      if (role === 'F' && dynF.spinW > 0.01) {
        const chestRef = localToWorld(sc.F, 0.16, pt[1], k === 'F.L' ? -0.10 : 0.10);
        pt = V.lerp(pt, chestRef, 0.14 * dynF.spinW);
      }
      hands3[k] = pt;
    } else {
      hands3[k] = smoothCur;
    }
  }

  // Always anchor active hold orbs & contacts directly to filtered live hands -> 0.00cm orb gap!
  const activeHolds3 = (sc.activeHolds || []).map(hObj => {
    const pA = hands3[hObj.pair[0]], pB = hands3[hObj.pair[1]];
    return (pA && pB) ? { ...hObj, pos: V.lerp(pA, pB, 0.5) } : hObj;
  });
  const contacts3 = (sc.contacts || []).map(c => (c.hand && hands3[c.hand]) ? { ...c, pos: hands3[c.hand] } : c);

  return {
    sc: { ...sc, hands: hands3, activeHolds: activeHolds3, contacts: contacts3 },
    dynL,
    dynF,
    springBreath: baseBreath,
  };
}
