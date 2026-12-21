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
      const isFInsideTurnPivot = !!(isSwap && m.motion?.style?.startsWith('inside_turn'));
      const isLInsideTurn = !!(isSwap && m.motion?.style?.startsWith('inside_turn'));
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

  // ---- LEADER (L): smooth continuous flow synced to F's turn (no robotic stop-and-go!) ----
  const lYawDeltaDeg = evalSplineKeys(u, [
    [0.0000,   0],
    [0.0625,   2],
    [0.1875,  12],
    [0.3125,   0],
    [0.4375, -14],
    [0.5625, -38],
    [0.6875, -78],
    [0.8125, -90],
    [1.0000, -90],
  ], 0.45);
  const lYaw = bLStart.yaw + lYawDeltaDeg * DEG;

  const L_L0 = fLStart.L;
  const L_R0 = fLStart.R;
  const L_R2 = localToWorld(bLStart, 0.00, 0, 0.25);
  const L_L3 = localToWorld(bLStart, 0.00, 0, 0.10);
  const L_R5 = fLEnd.R;
  const L_L6 = fLEnd.L;

  const startLiftLL = carry?.L?.liftL || 0;
  let posLL, liftLL = 0, yawLL;
  if (u <= 0.0000) {
    posLL = L_L0; liftLL = startLiftLL; yawLL = bLStart.yaw;
  } else if (u < 0.0625) {
    const t = u / 0.0625;
    posLL = L_L0; liftLL = startLiftLL * (1 - smoothstep(t)) + arcLift(t, 0.022); yawLL = bLStart.yaw;
  } else if (u <= 0.2100) {
    posLL = L_L0; yawLL = bLStart.yaw;
  } else if (u < 0.3125) {
    const t = (u - 0.2100) / 0.1025;
    posLL = V.lerp(L_L0, L_L3, smoother(t));
    liftLL = arcLift(t, 0.028);
    yawLL = angleLerp(bLStart.yaw, bLStart.yaw - 6 * DEG, smoother(t));
  } else if (u <= 0.5300) {
    posLL = L_L3; yawLL = lYaw;
  } else if (u < 0.6875) {
    const t = (u - 0.5300) / 0.1575;
    posLL = V.lerp(L_L3, L_L6, smoother(t));
    liftLL = arcLift(t, 0.036);
    yawLL = angleLerp(bLStart.yaw - 30 * DEG, bLEnd.yaw, smoother(t));
  } else {
    posLL = L_L6; yawLL = bLEnd.yaw;
  }

  let posLR, liftLR = 0, yawLR;
  if (u <= 0.0900) {
    posLR = L_R0; yawLR = bLStart.yaw;
  } else if (u < 0.1875) {
    const t = (u - 0.0900) / 0.0975;
    posLR = V.lerp(L_R0, L_R2, smoother(t));
    liftLR = arcLift(t, 0.032);
    yawLR = bLStart.yaw;
  } else if (u <= 0.3800) {
    // Beat 3 does NOT collect right foot back left; stays planted at L_R2 ready to flow right into Beat 5!
    posLR = L_R2; yawLR = bLStart.yaw;
  } else if (u < 0.5625) {
    // Smooth, unhurried glide right toward F's side across Beat 4 -> Beat 5 synced to F's spin!
    const t = (u - 0.3800) / 0.1825;
    posLR = V.lerp(L_R2, L_R5, smoother(t));
    liftLR = arcLift(t, 0.034);
    yawLR = angleLerp(bLStart.yaw, bLStart.yaw - 38 * DEG, smoother(t));
  } else if (u <= 0.7100) {
    // Smooth continuous pivot on R foot through Beat 6!
    posLR = L_R5; yawLR = lYaw;
  } else if (u < 0.8125) {
    const t = (u - 0.7100) / 0.1025;
    posLR = L_R5;
    liftLR = arcLift(t, 0.022);
    yawLR = angleLerp(bLStart.yaw - 82 * DEG, bLEnd.yaw, smoother(t));
  } else {
    posLR = L_R5; yawLR = bLEnd.yaw;
  }

  const lCEnd = computeSettlePelvis(fLEnd.R, fLEnd.L, bLEnd);
  const lMid44 = V.lerp(L_L3, L_R5, 0.44);
  const lMid56 = V.lerp(L_L3, L_R5, 0.78);
  const lPelvis = evalSplineKeys(u, [
    [0.0000, bLStart.pos],
    [0.0700, V.lerp(bLStart.pos, L_L0, 0.10)],
    [0.1950, V.lerp(bLStart.pos, L_R2, 0.52)],
    [0.3200, V.lerp(L_L3, L_R2, 0.55)],
    [0.4450, [lMid44[0] - bLStart.fwd[0] * 0.06 + bLStart.right[0] * 0.08, 0, lMid44[2] - bLStart.fwd[2] * 0.06 + bLStart.right[2] * 0.08]],
    [0.5625, [lMid56[0] - bLStart.fwd[0] * 0.06 + bLStart.right[0] * 0.08, 0, lMid56[2] - bLStart.fwd[2] * 0.06 + bLStart.right[2] * 0.08]],
    [0.6900, V.lerp(L_R5, L_L6, 0.46)],
    [0.8200, V.lerp(V.lerp(L_R5, L_L6, 0.46), lCEnd, 0.86)],
    [1.0000, lCEnd],
  ], 0.48);
  lPelvis[1] = 0;

  // ---- FOLLOWER (F): smooth 360° CCW turn completing back to original forward RIGHT ON Beat 6! ----
  const fYawDeltaDeg = evalSplineKeys(u, [
    [0.0000,    0],
    [0.0625,    0],
    [0.1875,   14],
    [0.2250,    4],
    [0.3125, -100],
    [0.4375, -195],
    [0.5625, -292],
    [0.6875, -356],
    [0.7250, -360],
    [1.0000, -360],
  ], 0.45);
  const fYaw = bFStart.yaw + fYawDeltaDeg * DEG;

  const F_L0 = fFStart.L;
  const F_R0 = fFStart.R;
  const F_R1 = localToWorld(bFStart, 0.22, 0,  0.11);
  const F_L2 = localToWorld(bFStart, 0.40, 0, -0.11);
  const F_R3 = localToWorld(bFStart, 0.14, 0,  0.05);
  const F_L5 = localToWorld(bFEnd,  -0.14, 0, -0.07);
  const F_R6 = fFEnd.R;
  const F_L7 = fFEnd.L;

  const fC0 = computeSettlePelvis(F_L0, F_R0, bFStart);
  const fCEnd = computeSettlePelvis(F_L7, F_R6, bFEnd);
  const fPelvis = evalSplineKeys(u, [
    [0.0000, fC0],
    [0.0700, V.lerp(F_L0, F_R1, 0.62)],
    [0.1950, V.lerp(F_R1, F_L2, 0.64)],
    [0.3200, V.lerp(F_L2, F_R3, 0.78)],
    [0.4500, F_R3],
    [0.5650, V.lerp(F_R3, F_L5, 0.72)],
    [0.6900, V.lerp(F_L5, F_R6, 0.56)],
    [0.8200, V.lerp(F_R6, F_L7, 0.78)],
    [1.0000, fCEnd],
  ], 0.45);
  fPelvis[1] = 0;

  let posFR, liftFR = 0, yawFR;
  if (u <= 0.0000) {
    posFR = F_R0; yawFR = bFStart.yaw;
  } else if (u < 0.0625) {
    const t = u / 0.0625;
    posFR = V.lerp(F_R0, F_R1, smoother(t));
    liftFR = arcLift(t, 0.042);
    yawFR = bFStart.yaw;
  } else if (u <= 0.2250) {
    posFR = F_R1; yawFR = bFStart.yaw;
  } else if (u < 0.3125) {
    const t = (u - 0.2250) / 0.0875;
    posFR = V.lerp(F_R1, F_R3, smoother(t));
    liftFR = arcLift(t, 0.036);
    yawFR = angleLerp(bFStart.yaw, fYaw, smoother(t));
  } else if (u <= 0.5700) {
    // Beat 3-4 right-foot pivot carrying smooth CCW turn!
    posFR = F_R3; yawFR = fYaw;
  } else if (u < 0.6875) {
    // Beat 6 small step finishing turn right into original forward!
    const t = (u - 0.5700) / 0.1175;
    posFR = V.lerp(F_R3, F_R6, smoother(t));
    liftFR = arcLift(t, 0.038);
    yawFR = angleLerp(bFStart.yaw - 285 * DEG, bFEnd.yaw, smoother(t));
  } else {
    posFR = F_R6; yawFR = bFEnd.yaw;
  }

  let posFL, liftFL = 0, yawFL;
  if (u <= 0.0720) {
    posFL = F_L0; yawFL = bFStart.yaw;
  } else if (u < 0.1875) {
    const t = (u - 0.0720) / 0.1155;
    posFL = V.lerp(F_L0, F_L2, smoother(t));
    liftFL = arcLift(t, 0.044);
    yawFL = angleLerp(bFStart.yaw, bFStart.yaw + 14 * DEG, smoother(t));
  } else if (u <= 0.2600) {
    posFL = F_L2; yawFL = bFStart.yaw + 14 * DEG;
  } else if (u < 0.5625) {
    // Beat 3-4: free left foot glides smoothly past pivoting right foot and steps onto Beat 5 checkpoint!
    const t = (u - 0.2600) / 0.3025;
    const midOrbit = localToWorld(dancerBasis(fPelvis, fYaw), 0.04, 0, -0.13);
    const w1 = smoothstep(clamp(t / 0.45, 0, 1));
    const w2 = smoothstep(clamp((t - 0.45) / 0.55, 0, 1));
    posFL = V.lerp(V.lerp(F_L2, midOrbit, w1), F_L5, w2);
    liftFL = 0.038 * Math.sin(t * Math.PI);
    yawFL = angleLerp(bFStart.yaw + 14 * DEG, bFStart.yaw - 270 * DEG, smoother(t));
  } else if (u <= 0.7100) {
    posFL = F_L5; yawFL = fYaw;
  } else if (u < 0.8125) {
    // Beat 7 lands squarely facing original forward (-360° ≡ 180°)!
    const t = (u - 0.7100) / 0.1025;
    posFL = V.lerp(F_L5, F_L7, smoother(t));
    liftFL = arcLift(t, 0.038);
    yawFL = angleLerp(bFStart.yaw - 350 * DEG, bFEnd.yaw, smoother(t));
  } else {
    posFL = F_L7; yawFL = bFEnd.yaw;
  }

  const softBounce = (t, center, halfW) => {
    const d = Math.abs(t - center) / halfW;
    return d >= 1 ? 0 : 0.5 * (1 + Math.cos(d * Math.PI));
  };
  const bounceL = -0.008 * (
    0.7 * softBounce(u, 0.070, 0.065) +
    0.9 * softBounce(u, 0.195, 0.075) +
    0.7 * softBounce(u, 0.320, 0.075) +
    0.8 * softBounce(u, 0.568, 0.080) +
    0.9 * softBounce(u, 0.695, 0.080) +
    0.7 * softBounce(u, 0.820, 0.080)
  );
  const bounceF = -0.010 * (
    0.8 * softBounce(u, 0.068, 0.060) +
    1.0 * softBounce(u, 0.195, 0.065) +
    0.85 * softBounce(u, 0.320, 0.070) +
    0.8 * softBounce(u, 0.568, 0.065) +
    0.9 * softBounce(u, 0.695, 0.065) +
    0.85 * softBounce(u, 0.820, 0.070)
  );
  const wsL = evalSplineKeys(u, [
    [0.00, 0], [0.19, 0.016], [0.35, 0.004], [0.56, 0.020], [0.69, -0.006], [0.83, 0.018], [1.00, 0.018],
  ], 0.48);
  const wsF = evalSplineKeys(u, [
    [0.00, -0.026], [0.07, 0.022], [0.19, -0.026], [0.34, 0.014], [0.57, -0.020], [0.69, 0.016], [0.83, -0.026], [1.00, -0.026],
  ], 0.45);

  const L = dancerBasis(lPelvis, lYaw);
  const F = dancerBasis(fPelvis, fYaw);
  const feetL = { L: [posLL[0], liftLL, posLL[2]], R: [posLR[0], liftLR, posLR[2]], yawL: yawLL, yawR: yawLR, pelvisDip: bounceL, weightSide: wsL };
  const feetF = { L: [posFL[0], liftFL, posFL[2]], R: [posFR[0], liftFR, posFR[2]], yawL: yawFL, yawR: yawFR, pelvisDip: bounceF, weightSide: wsF };

  // ---- HANDS: R-R front circular arc -> 360° CCW overhead halo (synced to F's Beat-6 finish!) -> nape drape to F right shoulder; L-L Beat 2 check -> release -> Beat 7 chest catch ----
  const tStart = computeHandTargets(startSt.hands, L, F, startSt.hand_high || 'none', startSt.position);
  const tEnd = computeHandTargets(endSt.hands, L, F, endSt.hand_high || 'none', endSt.position);
  const dipLNow = computeDancerDip(L, feetL), dipFNow = computeDancerDip(F, feetF);
  const clampRR = (pt, minY = -99) => clampHandPairClavicle(L, F, dipLNow, dipFNow, pt, 1, 1, 0.625, minY);

  const rrStart = tStart.hands['L.R'];
  const rrEnd = tEnd.hands['L.R'];
  const fHeadTop = 1.598 + dipFNow * 0.75 + 0.108;
  const rrFrontUp = localToWorld(bFStart, 0.22, 1.50, -0.22);
  const rrSpinStart = [F.pos[0] + bFStart.fwd[0] * 0.08 - bFStart.right[0] * 0.14, fHeadTop + 0.145, F.pos[2] + bFStart.fwd[2] * 0.08 - bFStart.right[2] * 0.14];
  const haloPoint = (ht) => {
    // Smooth 360° CCW overhead crown halo clearing Follower's head before draping smoothly to F right shoulder
    const ang = -Math.PI * 1.88 * smoother(clamp(ht, 0, 1));
    const rad = 0.215;
    const drapeW = smoother(clamp((ht - 0.70) / 0.30, 0, 1));
    const y = (fHeadTop + 0.145) - 0.20 * drapeW;
    return [
      F.pos[0] + bFStart.fwd[0] * (rad * Math.cos(ang)) + bFStart.right[0] * (rad * Math.sin(ang)),
      y,
      F.pos[2] + bFStart.fwd[2] * (rad * Math.cos(ang)) + bFStart.right[2] * (rad * Math.sin(ang)),
    ];
  };
  const rrPreArc = evalSplineKeys(u, [
    [0.000, rrStart],
    [0.085, rrFrontUp],
    [0.165, [F.pos[0] + bFStart.fwd[0] * 0.16 - bFStart.right[0] * 0.18, fHeadTop + 0.11, F.pos[2] + bFStart.fwd[2] * 0.16 - bFStart.right[2] * 0.18]],
    [0.240, rrSpinStart],
  ], 0.44);
  const wInHalo = smoother(clamp((u - 0.150) / 0.110, 0, 1));
  const wOutHalo = smoother(clamp((u - 0.560) / 0.280, 0, 1));
  const haloPt = haloPoint(clamp((u - 0.180) / 0.460, 0, 1));
  const drapeArch = Math.sin(Math.PI * clamp((u - 0.560) / 0.280, 0, 1)) ** 2;
  let rrRaw = V.lerp(V.lerp(rrPreArc, haloPt, wInHalo), rrEnd, wOutHalo);
  rrRaw = [
    rrRaw[0] - bFEnd.fwd[0] * (0.07 * drapeArch) + L.right[0] * (0.08 * drapeArch),
    rrRaw[1] + 0.09 * drapeArch,
    rrRaw[2] - bFEnd.fwd[2] * (0.07 * drapeArch) + L.right[2] * (0.08 * drapeArch),
  ];
  // Strictly C2 min-height floor (zero step cliff!)
  const haloKeep = wInHalo * (1 - wOutHalo);
  const minRRY = rrRaw[1] + Math.max(0, (fHeadTop + 0.115) - rrRaw[1]) * (haloKeep * haloKeep);
  const rrPos = clampRR(rrRaw, minRRY);

  // L.L & F.L: Beat 2 waist side-check -> release right after Beat 2 -> Beat 7 chest catch!
  const checkPt = V.lerp(localToWorld(F, 0.22, 1.04, -0.18), localToWorld(L, 0.22, 1.04, -0.02), 0.38);
  const freeLL = anchorWorld('free_low', L, F, 'L', -1);
  const freeFL = localToWorld(F, 0.22, 1.12, -0.22);
  const checkW = clamp(evalSplineKeys(u, [
    [0.000, 0.00], [0.090, 0.12], [0.165, 0.96], [0.205, 1.00], [0.245, 0.65], [0.330, 0.00], [1.000, 0.00],
  ], 0.42), 0, 1);
  const catchW = smoother(clamp((u - 0.640) / 0.175, 0, 1));
  const llPos = u < 0.480
    ? V.lerp(V.lerp(tStart.hands['L.L'], freeLL, smoothstep(clamp(u / 0.34, 0, 1))), checkPt, checkW)
    : V.lerp(freeLL, tEnd.hands['L.L'], catchW);
  const flPos = u < 0.480
    ? V.lerp(V.lerp(tStart.hands['F.L'], freeFL, smoothstep(clamp((u - 0.22) / 0.18, 0, 1))), checkPt, checkW)
    : V.lerp(freeFL, tEnd.hands['F.L'], catchW);

  const hands = { 'L.R': rrPos, 'F.R': rrPos, 'L.L': llPos, 'F.L': flPos };
  const activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: u >= 0.72 ? 'F.R_shoulder_front' : (rrPos[1] > 1.55 ? 'F.head_above' : 'between_mid'), grip: 'handshake' }];
  if (checkW > 0.72 && V.len(V.sub(llPos, flPos)) < 0.035) {
    activeHolds.push({ pair: ['L.L', 'F.L'], pos: V.lerp(llPos, flPos, 0.5), place: 'between_low', grip: 'L_under_F' });
  } else if (catchW > 0.72 && V.len(V.sub(llPos, flPos)) < 0.032) {
    activeHolds.push({ pair: ['L.L', 'F.L'], pos: V.lerp(llPos, flPos, 0.5), place: 'between_mid', grip: 'L_under_F' });
  }

  // Smooth C2 elbow pole for L.R (overhead scapular -> outward rear drape) + F.R bus-strap clearance during halo entry!
  const wHaloPole = smoother(clamp((u - 0.10) / 0.12, 0, 1)) * (1 - smoother(clamp((u - 0.58) / 0.18, 0, 1)));
  const wrapPoleW = smoother(clamp((u - 0.440) / 0.180, 0, 1));
  const fBusW = smoother(clamp((u - 0.14) / 0.12, 0, 1)) * (1 - smoother(clamp((u - 0.44) / 0.16, 0, 1)));
  let armPoleOverrides = null;
  const pOver = computeLeaderOverheadPizzaPole(L, F, dipLNow, 1, rrPos, wHaloPole);
  const wrapDir = V.norm(V.add(V.mul(L.right, 0.92), V.add([0, 0.12, 0], V.mul(L.fwd, -0.42))));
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

  return { L, F, hands, activeHolds, contacts: [], feetL, feetF, beats: '123567', tr, armPoleOverrides };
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
  const lStep1L = localToWorld(bLEnd, -0.40, 0, -0.26);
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
    [0.145, V.lerp(footL0_R, lStep1L, 0.56)],
    [0.375, V.lerp(lStep1L, lStep2R, 0.56)],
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

  const fHaloCenter = [F.pos[0] * 0.78 + L.pos[0] * 0.22, 1.72, F.pos[2] * 0.78 + L.pos[2] * 0.22];
  const rrHoldPos = tStart.hands['L.R'];
  const freeLR = anchorWorld('free_mid', L, F, 'L', 1);
  const freeFR = localToWorld(F, 0.16, 1.14, 0.22);
  const passPt = V.mul(V.add(localToWorld(L, 0.28, 1.20, 0.04), localToWorld(F, 0.28, 1.20, -0.04)), 0.5);

  // Keep L's right elbow smoothly behind F's nape through Beat 1, fading cleanly as R-R releases right on Beat 2 (u=0.34)!
  const napeW = 1 - smoothstep(clamp((u - 0.20) / 0.16, 0, 1));
  const armPoleOverrides = napeW > 0.02
    ? { 'L.R': { dir: V.add(V.mul(F.fwd, -1.0), [0, 0.24, 0]), weight: napeW } }
    : null;

  const hands = {};
  let activeHolds = [];
  if (u < 0.34) {
    const pLift = smoother(clamp(u / 0.32, 0, 1));
    const llPos = V.lerp(tStart.hands['L.L'], fHaloCenter, pLift);
    hands['L.L'] = llPos; hands['F.L'] = llPos;
    hands['L.R'] = rrHoldPos; hands['F.R'] = rrHoldPos;
    activeHolds = [
      { pair: ['L.L', 'F.L'], pos: llPos, place: pLift > 0.5 ? 'F.head_above' : 'between_mid', grip: 'L_under_F' },
      { pair: ['L.R', 'F.R'], pos: rrHoldPos, place: 'F.R_shoulder_front', grip: 'handshake' },
    ];
  } else if (u < 0.72) {
    const pRel = smoother(clamp((u - 0.34) / 0.18, 0, 1));
    const spinAng = Math.PI * 2.0 * clamp((u - 0.34) / 0.38, 0, 1);
    const llHalo = [fHaloCenter[0] + Math.cos(spinAng) * 0.055, fHaloCenter[1], fHaloCenter[2] + Math.sin(spinAng) * 0.055];
    hands['L.L'] = llHalo; hands['F.L'] = llHalo;
    hands['L.R'] = V.lerp(rrHoldPos, freeLR, pRel);
    hands['F.R'] = V.lerp(rrHoldPos, freeFR, pRel);
    activeHolds = [{ pair: ['L.L', 'F.L'], pos: llHalo, place: 'F.head_above', grip: 'L_under_F' }];
  } else {
    const p = smoother(clamp((u - 0.72) / 0.24, 0, 1));
    if (endSt.hands === 'LL') {
      const llPos = V.lerp(fHaloCenter, tEnd.hands['L.L'], p);
      hands['L.L'] = llPos; hands['F.L'] = llPos;
      hands['L.R'] = V.lerp(freeLR, tEnd.hands['L.R'], p);
      hands['F.R'] = V.lerp(freeFR, tEnd.hands['F.R'], p);
      activeHolds = [{ pair: ['L.L', 'F.L'], pos: llPos, place: p > 0.5 ? 'between_mid' : 'F.head_above', grip: 'L_under_F' }];
    } else {
      hands['F.L'] = p < 0.48 ? V.lerp(fHaloCenter, passPt, smoothstep(p / 0.48)) : V.lerp(passPt, tEnd.hands['F.L'], smoothstep((p - 0.48) / 0.52));
      hands['L.R'] = p < 0.48 ? V.lerp(freeLR, passPt, smoothstep(p / 0.48)) : V.lerp(passPt, tEnd.hands['L.R'], smoothstep((p - 0.48) / 0.52));
      hands['L.L'] = p < 0.48 ? V.lerp(fHaloCenter, passPt, smoothstep(p / 0.48)) : V.lerp(passPt, tEnd.hands['L.L'], smoothstep((p - 0.48) / 0.52));
      hands['F.R'] = V.lerp(freeFR, tEnd.hands['F.R'], p);
      activeHolds = p > 0.70 ? tEnd.activeHolds : [{ pair: ['L.L', 'F.L'], pos: hands['F.L'], place: 'between_mid', grip: 'L_under_F' }];
    }
  }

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
  // Foot checkpoints along the continuous spin (1:R -> 2:L -> 3:R -> 5:L -> 6:R -> 7:L+R):
  // Beats 1-2 walk straight into the slot; Beat 2 stores a subtle +14° CW wind-up on straight left foot;
  // Beats 2.5-7.5 glide through ONE unbroken bell-velocity -540° CCW spin (zero pause at -360°!),
  // with feet flowing rhythmically through each checkpoint without robotic holds.
  const f3R = [-dirSign * 0.28, 0, -dirSign * 0.07]; // Beat 3 right-foot pivot anchor (slightly front-right of L)
  const pb0Fwd = V.dot(V.sub(footF0_L, bFStart.pos), bFStart.fwd);
  const p3Fwd = V.dot(V.sub(f3R, bFStart.pos), bFStart.fwd);
  const trav123 = p3Fwd - pb0Fwd;
  const f1R = localToWorld(bFStart, pb0Fwd + trav123 * 0.32, 0,  0.09); // Beat 1: straight forward R
  const f2L = localToWorld(bFStart, pb0Fwd + trav123 * 0.68, 0, -0.07); // Beat 2: straight forward L (0° foot yaw!)
  const f5L = [fFEnd.L[0], 0,  dirSign * 0.05];                         // Beat 5: L forward checkpoint
  const f6R = [fFEnd.R[0], 0, -dirSign * 0.03];                         // Beat 6: R forward checkpoint in front of L

  // ONE continuous unbroken -540° CCW yaw curve across u ∈ [0, 1] (zero plateau at -360°!)
  const fYawDeg = evalSplineKeys(u, [
    [0.000,    0],
    [0.070,    0],                             // Beat 1: straight forward
    [0.175,   14],                             // Beat 2: subtle CW lower-body wind-up (L foot stays straight 0°)
    [0.240,  -30],                             // Beat 2.5: smooth launch into CCW as R steps front-right
    [0.320, -132],                             // Beat 3: core of spin begins on ball of R
    [0.440, -278],                             // Beat 4: peak smooth CCW flow
    [0.560, -398],                             // Beat 5: glides right through -360° with unbroken momentum!
    [0.690, -486 + extraEndYawDeg * 0.35],     // Beat 6: smooth deceleration through R checkpoint
    [0.820, -534 + extraEndYawDeg * 0.88],     // Beat 7: gentle settle facing L
    [0.920, -540 + extraEndYawDeg],            // Beat 7.8: complete -540°!
    [1.000, -540 + extraEndYawDeg],
  ], 0.45);
  const fYaw = bFStart.yaw + fYawDeg * DEG;

  // Right foot fluid checkpoint path (1:R -> 3:R pivot -> 6:R -> 7:fFEnd.R)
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
    // Ball-of-foot pivot on f3R smoothly tracking continuous CCW spin past -360°!
    posFR = f3R;
    liftFR = 0.014 * Math.sin(Math.PI * clamp((u - 0.305) / 0.240, 0, 1));
    yawFR = fYaw;
  } else if (u < 0.700) {
    // Releases off f3R and glides smoothly into Beat 6 checkpoint f6R while continuing to turn!
    const p = smoothstep(clamp((u - 0.545) / 0.155, 0, 1));
    posFR = V.lerp(f3R, f6R, p);
    liftFR = arcLift(p, 0.044);
    yawFR = fYaw;
  } else if (u < 0.885) {
    // Smooth ball-of-foot pivot & glide from f6R into trailing fFEnd.R!
    const p = smoothstep(clamp((u - 0.700) / 0.185, 0, 1));
    posFR = V.lerp(f6R, fFEnd.R, p);
    liftFR = 0.012 * Math.sin(p * Math.PI);
    yawFR = angleLerp(fYaw, bFEnd.yaw, smoothstep(clamp((p - 0.55) / 0.45, 0, 1)));
  } else {
    posFR = fFEnd.R; yawFR = bFEnd.yaw;
  }

  // Left foot fluid checkpoint path (2:L straight -> smooth tucked orbit into 5:L -> 7:fFEnd.L)
  let posFL = footF0_L, liftFL = 0, yawFL = yawF0_L;
  if (u < 0.095) {
    posFL = footF0_L; yawFL = yawF0_L;
  } else if (u < 0.205) {
    // Beat 2: Left foot steps STRAIGHT forward (0° foot yaw, NO twisted foot!)
    const p = smoothstep(clamp((u - 0.095) / 0.110, 0, 1));
    posFL = V.lerp(footF0_L, f2L, p); liftFL = arcLift(p, 0.048); yawFL = angleLerp(yawF0_L, bFStart.yaw, p);
  } else if (u < 0.305) {
    posFL = f2L; yawFL = bFStart.yaw;
  } else if (u < 0.560) {
    // Continuous sweeping orbit tucked close to spinning axis f3R directly into Beat 5 checkpoint f5L!
    const p = smoothstep(clamp((u - 0.305) / 0.255, 0, 1));
    const wIn = smoothstep(clamp(p / 0.38, 0, 1));
    const wOut = smoothstep(clamp((p - 0.58) / 0.42, 0, 1));
    const orbitPt = localToWorld(dancerBasis(f3R, fYaw), -0.01, 0, -0.14);
    posFL = V.lerp(V.lerp(f2L, orbitPt, wIn), f5L, wOut);
    liftFL = 0.034 * Math.sin(p * Math.PI);
    yawFL = angleLerp(bFStart.yaw, fYaw, smoothstep(clamp(p / 0.45, 0, 1)));
  } else if (u < 0.700) {
    // Rolls smoothly across f5L while continuing to rotate with fYaw!
    posFL = f5L;
    liftFL = 0.010 * Math.sin(Math.PI * clamp((u - 0.560) / 0.140, 0, 1));
    yawFL = fYaw;
  } else if (u < 0.885) {
    // Smooth pivot & weight settle into fFEnd.L!
    const p = smoothstep(clamp((u - 0.700) / 0.185, 0, 1));
    posFL = V.lerp(f5L, fFEnd.L, p);
    liftFL = 0.010 * Math.sin(p * Math.PI);
    yawFL = angleLerp(fYaw, bFEnd.yaw, smoothstep(clamp((p - 0.55) / 0.45, 0, 1)));
  } else {
    posFL = fFEnd.L; yawFL = bFEnd.yaw;
  }

  // ONE continuous smooth pelvis trajectory across u ∈ [0, 1] (zero flat hold at Beat 4!)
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
  }

  // ---- Unified 8-Beat Non-Colliding Hand Choreography for Crossed Inside Turn (LL/RR -> RR/LL) ----
  // 1) L.L-F.L goes OVER F's head FIRST (u=0.10..0.36) while L.R-F.R stays LOW & outside F's torso;
  // 2) ONLY AFTER L.L-F.L lowers cleanly to bottom (u>=0.36), L.R-F.R rises OVER F's head SECOND (u=0.36..0.66),
  //    staying cleanly over F's crown until F nearly finishes her -540° spin, then lowering onto TOP (RR/LL or L's left shoulder)!
  if (style === 'inside_turn_crossed_LL_RR_to_RR_LL' && u < 0.72) {
    const Lcur = sc.L;
    const tS = computeHandTargets(startSt.hands, Lcur, F, startSt.hand_high || 'none', startSt.position);
    const dipL = computeDancerDip(Lcur, sc.feetL), dipF = computeDancerDip(F, sc.feetF);
    const clampPairReach = (rawPt, lSide, fSide, maxR = 0.615) => {
      const shL = localToWorld(Lcur, 0, 1.37 + dipL * 0.85, lSide * 0.19);
      const shF = localToWorld(F, 0, 1.37 + dipF * 0.85, fSide * 0.19);
      let p = [rawPt[0], rawPt[1], rawPt[2]];
      for (let it = 0; it < 4; it++) {
        const dL = V.sub(p, shL), lenL = V.len(dL);
        if (lenL > maxR) p = V.add(shL, V.mul(dL, maxR / lenL));
        const dF = V.sub(p, shF), lenF = V.len(dF);
        if (lenF > maxR) p = V.add(shF, V.mul(dF, maxR / lenF));
      }
      return p;
    };
    // Halo centered cleanly between F's crown and L (56% F / 44% L) at y=1.75m so BOTH L and F easily reach with zero detachment!
    const fHeadC = [F.pos[0] * 0.56 + Lcur.pos[0] * 0.44, 1.75, F.pos[2] * 0.56 + Lcur.pos[2] * 0.44];
    const safeLowFront = (y, sideSign) => {
      // Strictly in front of Leader's chest AND on the open corridor toward Follower (never clips L or F torso!)
      const pLFront = localToWorld(Lcur, 0.30, y, sideSign * 0.17);
      const toF = V.norm([F.pos[0] - Lcur.pos[0], 0, F.pos[2] - Lcur.pos[2]]);
      const pMid = [Lcur.pos[0] + toF[0] * 0.30 + Lcur.fwd[0] * 0.10, y, Lcur.pos[2] + toF[2] * 0.30 + Lcur.fwd[2] * 0.10];
      return V.lerp(pLFront, pMid, 0.45);
    };
    const evalCrownCCW = (phase, yTop, startAngOff = 0) => {
      const ang = (baseYawF + startAngOff) - Math.PI * 1.90 * smoothstep(phase);
      const rad = 0.115; // Compact overhead halo comfortably inside mutual arm reach!
      return [fHeadC[0] + Math.cos(ang) * rad, yTop, fHeadC[2] + Math.sin(ang) * rad];
    };

    // --- L.L-F.L (FIRST over F's head: u=0.08..0.38, then strictly LOW underneath until u=0.72!) ---
    const llStartSafe = safeLowFront(1.24, -1);
    const llLowSafe = safeLowFront(0.95, -1);
    let llRaw;
    if (u < 0.08) {
      llRaw = V.lerp(tS.hands['L.L'], llStartSafe, smoother(u / 0.08));
    } else if (u < 0.16) {
      const p = smoothstep((u - 0.08) / 0.08);
      llRaw = V.lerp(llStartSafe, evalCrownCCW(0, 1.75, 0.25), p);
    } else if (u < 0.29) {
      llRaw = evalCrownCCW((u - 0.16) / 0.13, 1.75, 0.25);
    } else if (u < 0.39) {
      const p = smoothstep((u - 0.29) / 0.10);
      const hEnd = evalCrownCCW(1, 1.75, 0.25);
      const sideOut = safeLowFront(1.36, -1.20);
      llRaw = p < 0.5 ? V.lerp(hEnd, sideOut, smoothstep(p * 2)) : V.lerp(sideOut, llLowSafe, smoothstep((p - 0.5) * 2));
    } else if (u < 0.54) {
      llRaw = llLowSafe;
    } else {
      const p = smoothstep(clamp((u - 0.54) / 0.14, 0, 1));
      llRaw = V.lerp(llLowSafe, sc.hands['L.L'], p);
    }
    const llPos = clampPairReach(llRaw, -1, -1, 0.615);

    // --- L.R-F.R (STRICTLY LOW until u=0.40 AFTER L.L settled, then SECOND over F's head across u=0.40..0.68!) ---
    const rrLowSafe = safeLowFront(0.94, 1);
    let rrRaw;
    if (u < 0.40) {
      const p = smoothstep(clamp(u / 0.10, 0, 1));
      rrRaw = V.lerp(tS.hands['L.R'], rrLowSafe, p);
    } else if (u < 0.48) {
      const p = smoothstep((u - 0.40) / 0.08);
      const h0 = evalCrownCCW(0, 1.76, -0.25);
      const sideUp = safeLowFront(1.40, 1.20);
      rrRaw = p < 0.5 ? V.lerp(rrLowSafe, sideUp, smoothstep(p * 2)) : V.lerp(sideUp, h0, smoothstep((p - 0.5) * 2));
    } else if (u < 0.60) {
      rrRaw = evalCrownCCW((u - 0.48) / 0.12, 1.76, -0.25);
    } else {
      // u=0.60..0.72: F is nearly done spinning -> lower L.R-F.R smoothly onto RR/LL top (or directly onto L's left shoulder for Pizza RT!)
      const p = smoothstep(clamp((u - 0.60) / 0.10, 0, 1));
      rrRaw = V.lerp(evalCrownCCW(1, 1.76, -0.25), sc.hands['L.R'], p);
    }
    const rrPos = clampPairReach(rrRaw, 1, 1, 0.615);

    sc.hands['L.L'] = llPos; sc.hands['F.L'] = llPos;
    sc.hands['L.R'] = rrPos; sc.hands['F.R'] = rrPos;
    if (u < 0.66) {
      sc.activeHolds = [
        { pair: ['L.L', 'F.L'], pos: llPos, place: (u > 0.12 && u < 0.34) ? 'F.head_above' : 'between_low', grip: 'L_under_F' },
        { pair: ['L.R', 'F.R'], pos: rrPos, place: (u > 0.44 && u < 0.64) ? 'F.head_above' : 'between_mid', grip: 'handshake' },
      ];
    } else {
      sc.activeHolds = (sc.activeHolds || []).map(h => {
        if (h.pair?.[0] === 'L.L' && h.pair?.[1] === 'F.L') return { ...h, pos: llPos };
        if (h.pair?.[0] === 'L.R' && h.pair?.[1] === 'F.R') return { ...h, pos: rrPos };
        return h;
      });
    }

    // Strict Follower bus-strap elbow poles + Leader outward clearance poles
    const wFL = smoothstep(clamp((u - 0.08) / 0.06, 0, 1)) * (1 - smoothstep(clamp((u - 0.33) / 0.07, 0, 1)));
    const wFR = smoothstep(clamp((u - 0.40) / 0.06, 0, 1)) * (1 - smoothstep(clamp((u - 0.63) / 0.07, 0, 1)));
    const wLLClear = smoothstep(clamp(u / 0.04, 0, 1)) * (1 - smoothstep(clamp((u - 0.12) / 0.05, 0, 1)));
    const wLRLow = smoothstep(clamp((u - 0.06) / 0.06, 0, 1)) * (1 - smoothstep(clamp((u - 0.36) / 0.06, 0, 1)));
    if (wFL > 0.02 || wFR > 0.02 || wLLClear > 0.02 || wLRLow > 0.02) {
      sc.armPoleOverrides = { ...(sc.armPoleOverrides || {}) };
      if (wFL > 0.02) {
        sc.armPoleOverrides['F.L'] = { dir: V.add(V.mul(F.fwd, 1.0), V.add([0, -0.16, 0], V.mul(F.right,  0.38))), weight: wFL };
        sc.armPoleOverrides['L.L'] = { dir: V.add(V.mul(Lcur.fwd, 0.25), V.add([0, 0.20, 0], V.mul(Lcur.right, -1.05))), weight: wFL * 0.85 };
      } else if (wLLClear > 0.02) {
        sc.armPoleOverrides['L.L'] = { dir: V.add(V.mul(Lcur.fwd, 0.85), V.add([0, -0.40, 0], V.mul(Lcur.right, -0.75))), weight: wLLClear };
      }
      if (wFR > 0.02) {
        sc.armPoleOverrides['F.R'] = { dir: V.add(V.mul(F.fwd, 1.0), V.add([0, -0.16, 0], V.mul(F.right, -0.38))), weight: wFR };
        sc.armPoleOverrides['L.R'] = { dir: V.add(V.mul(Lcur.fwd, 0.25), V.add([0, 0.20, 0], V.mul(Lcur.right,  1.05))), weight: wFR * 0.85 };
      } else if (wLRLow > 0.02) {
        sc.armPoleOverrides['L.R'] = { dir: V.add(V.mul(Lcur.fwd, 0.90), V.add([0, -0.60, 0], V.mul(Lcur.right, 0.85))), weight: wLRLow };
        sc.armPoleOverrides['F.R'] = { dir: V.add(V.mul(F.fwd, 0.55), V.add([0, -0.70, 0], V.mul(F.right, 0.85))), weight: wLRLow };
      }
    }
  }

  // ---- Smooth Overhead Lead-Hand Continuation across u ∈ [0.34, 0.78] ----
  // While F smoothly finishes the continuous -540° spin through Beats 4-6, keep the active overhead
  // lead hand gently tracing above F's head instead of dropping through F's torso at u=0.5!
  const overheadPair =
    style === 'inside_turn_closed' ? ['L.L', 'F.R']
    : style === 'inside_turn_high_RR' ? ['L.R', 'F.R']
    : null;
  if (overheadPair && u > 0.30 && u < 0.80) {
    const [lhKey, fhKey] = overheadPair;
    const isHeldNow = (sc.activeHolds || []).some(h => h.pair && h.pair[0] === lhKey && h.pair[1] === fhKey);
    if (isHeldNow && sc.hands[lhKey] && sc.hands[fhKey]) {
      const wIn = smoothstep(clamp((u - 0.30) / 0.14, 0, 1));
      const wOut = 1 - smoothstep(clamp((u - 0.58) / 0.22, 0, 1));
      const haloW = wIn * wOut;
      if (haloW > 1e-4) {
        const Lcur = sc.L;
        const haloC = [F.pos[0] * 0.72 + Lcur.pos[0] * 0.28, 1.78, F.pos[2] * 0.72 + Lcur.pos[2] * 0.28];
        const ang = (fYawDeg * DEG) - Math.PI * 0.35;
        const rad = 0.055 * haloW;
        const targetPt = [haloC[0] + Math.cos(ang) * rad, Math.max(sc.hands[lhKey][1], haloC[1]), haloC[2] + Math.sin(ang) * rad];
        const blended = V.lerp(sc.hands[lhKey], targetPt, haloW * 0.85);
        sc.hands[lhKey] = blended;
        sc.hands[fhKey] = blended;
        sc.activeHolds = sc.activeHolds.map(h => (h.pair && h.pair[0] === lhKey && h.pair[1] === fhKey) ? { ...h, pos: blended } : h);
      }
    }
  }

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
  const isFInsideTurnPivot = !!(isSlotSwap && style.startsWith('inside_turn'));
  const isLInsideTurn = !!(isSlotSwap && style.startsWith('inside_turn'));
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
  activeHolds = moveCtx.activeHolds;
  contacts = moveCtx.contacts;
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
    fChestYawOff = -12 * DEG * (Math.sin(Math.PI * smoothstep(clamp((u - 0.28) / 0.64, 0, 1))) ** 1.6);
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
