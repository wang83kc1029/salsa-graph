// ============================================================
// 4. FOOTWORK PRESETS, PINNED FOOTWORK & NOMINAL BODY EVALUATOR
// ============================================================
function resolveFootworkPreset(move, startBeat, startPos = null) {
  const fw = move.footwork;
  const key = fw === 'flip_basic'
    ? (startPos === 'open_slot'
      ? (startBeat === 1 ? 'et2_open_slot_basic_123' : 'et2_open_slot_basic_567')
      : (startBeat === 1 ? 'et2_basic_123' : 'et2_basic_567'))
    : fw;
  return GRAPH_DATA.primitives.footwork_presets[key] || GRAPH_DATA.primitives.footwork_presets[startBeat === 1 ? 'et2_basic_123' : 'et2_basic_567'];
}

function staticFeetForRole(basis, role, beat, stancePrep, position = null) {
  const is123 = beat === 1;
  if (role === 'L') {
    if (position === 'open_slot') {
      // Standing upright & centered straddling the midline parallel to the slot (no side lean on pre_1 / pre_5)
      return {
        L: localToWorld(basis, 0.00, 0, -0.11),
        R: localToWorld(basis, 0.00, 0, 0.11),
        pelvisDip: 0,
        weightSide: 0,
      };
    }
    if (position === 'side_L') {
      // Side-by-side tucked slightly behind-left of F: pre_1 weighted on R (+0.06) with L slightly back-left (-0.08)
      if (is123) {
        return { L: localToWorld(basis, -0.08, 0, -0.11), R: localToWorld(basis, 0.06, 0, 0.11), pelvisDip: 0, weightSide: 0.018 };
      }
      return { L: localToWorld(basis, -0.08, 0, -0.11), R: localToWorld(basis, -0.22, 0, 0.11), pelvisDip: 0, weightSide: -0.018 };
    }
    if (stancePrep === 'cbl_prep') {
      return { L: localToWorld(basis, 0.14, 0, -0.12), R: localToWorld(basis, -0.02, 0, 0.12), pelvisDip: 0, weightSide: 0.028 };
    }
    if (stancePrep === 'rev_cbl_prep') {
      return { L: localToWorld(basis, 0.16, 0, 0.08), R: localToWorld(basis, -0.10, 0, -0.09), pelvisDip: 0, weightSide: -0.028 };
    }
    if (is123) {
      return { L: localToWorld(basis, 0.24, 0, -0.11), R: localToWorld(basis, 0.08, 0, 0.11), pelvisDip: 0, weightSide: 0.026 };
    }
    return { L: localToWorld(basis, -0.08, 0, -0.11), R: localToWorld(basis, -0.24, 0, 0.11), pelvisDip: 0, weightSide: -0.026 };
  } else {
    if (is123) {
      return { L: localToWorld(basis, -0.08, 0, -0.11), R: localToWorld(basis, -0.24, 0, 0.11), pelvisDip: 0, weightSide: -0.026 };
    }
    return { L: localToWorld(basis, 0.24, 0, -0.11), R: localToWorld(basis, 0.08, 0, 0.11), pelvisDip: 0, weightSide: 0.026 };
  }
}

// Compute the Beat 4 / Beat 8 settled pelvis anchor over the weighted standing foot (A) without over-stretching the trailing foot (B)
function computeSettlePelvis(footWeighted, footTrailing, fallbackBasis) {
  const d = V.len(V.sub(footWeighted, footTrailing));
  const w = d > 0.30 ? clamp(1 - 0.10 / Math.max(0.01, d), 0.60, 0.74) : 0.88;
  const p = V.lerp(footTrailing, footWeighted, w);
  // Keep lateral pelvis centered cleanly near the dancer's slot line / weighted foot
  return [p[0], 0, p[2] * 0.72 + fallbackBasis.pos[2] * 0.28];
}

// Pure 3-Step Eddie Torres On2 Footwork (World-Space Foot Pinning + Beat 4/8 Weight-Transfer Pause):
// Strictly 3 steps per half-bar (1-2-3 or 5-6-7). Beat 4 and Beat 8 NEVER take a 4th step:
// both feet remain 100% planted while the pelvis & hips glide smoothly onto the standing foot's axis.
function evaluatePinnedFootwork(evalNominal, role, startSt, endSt, u, preset, opts = {}) {
  const is123 = startSt.beat === 1;
  const aIsLeft = (role === 'L') ? is123 : !is123;
  const sideA = aIsLeft ? -1 : 1;
  const sideB = -sideA;

  const strides = (role === 'L' ? preset?.L_stride : preset?.F_stride)
    || (role === 'L' ? (is123 ? [-0.08, -0.24, -0.08] : [0.08, 0.24, 0.08]) : (is123 ? [0.08, 0.24, 0.08] : [-0.08, -0.24, -0.08]));
  const [rawA1, rawB2, rawA3] = strides;
  // Normalize standard basic/turn 1st step to crisp ±0.08 (same spot as Beat 3/7 replace), keeping custom presets (side-step / walk-away) intact
  const normStep1 = (v) => (Math.abs(v) >= 0.09 && Math.abs(v) <= 0.15) ? Math.sign(v) * 0.08 : v;
  const normBreak = (v) => (Math.abs(v) >= 0.22 && Math.abs(v) <= 0.26) ? Math.sign(v) * 0.24 : v;
  const isLPizzaOverhead = !!opts.isLPizzaOverhead;
  const isFOverhead360 = !!opts.isFOverhead360 && role === 'F';
  const fPizzaFwd = (isLPizzaOverhead && role === 'F') ? clamp((stateDistance(startSt) - 0.64) * 0.90, 0, 0.16) : 0;
  const a1 = opts.travelingF ? 0.04 : (opts.isSlotSwapL ? 0.00 : (isLPizzaOverhead && role === 'F' ? (-0.03 + fPizzaFwd) : normStep1(rawA1)));
  const b2 = opts.travelingF ? 0.05 : (opts.isSlotSwapL ? -0.12 : (isLPizzaOverhead && role === 'F' ? (-0.09 + fPizzaFwd) : normBreak(rawB2)));
  const sideStrides = (role === 'L' ? preset?.L_side : preset?.F_side) || [0, 0, 0];
  const [sa1, sb2] = sideStrides;

  // Sample nominal body frames at beat landings: (8)=0..0.125, Beat 1=0.125, Beat 2=0.375, Beat 3=0.625, (4)=0.875..1.00
  const b0 = evalNominal(0.00);
  const b1 = evalNominal(0.125);
  const b2f = evalNominal(0.375);
  const bEnd = evalNominal(1.00);
  const bCur = evalNominal(u);

  const fStart = staticFeetForRole(b0, role, startSt.beat, startSt.stance_prep, startSt.position);
  const fEnd = staticFeetForRole(bEnd, role, endSt.beat, endSt.stance_prep, endSt.position);

  // If carrying over from a previous Combo step, inherit the exact world feet & pelvis for 0.000m seam continuity
  const carry = opts.carry;
  const isFRTPivot = !!opts.isFRightTurnPivot && role === 'F' && is123;
  const isFLTPivot = !!opts.isFLeftTurnPivot && role === 'F' && is123;
  const isFRTLeader = !!opts.isFRightTurnLeader && role === 'L' && is123;
  const isCompactBackL = isFRTLeader || (role === 'L' && is123 && preset?.L?.[0] === 'L_compact_back');
  const isFCBLPivot = !!opts.isFCBLPivot && role === 'F' && is123;
  const isFInsideTurnPivot = !!opts.isFInsideTurnPivot && role === 'F' && is123;
  const isLStandardCBL = !!(opts.isSlotSwapL && startSt.stance_prep === 'cbl_prep' && role === 'L' && is123 && (opts.turnDeg || 0) < 0);
  const isLInsideTurn = (!!opts.isLInsideTurn && role === 'L' && is123) || isLStandardCBL;
  const isFTravelPivot = isFCBLPivot || isFInsideTurnPivot;
  const isFPivot = isFRTPivot || isFLTPivot;
  const isLTurnAwayPivot = !!opts.isLTurnAwayPivot && role === 'L' && is123;
  const isOpenSlotSideBasic = !!opts.isOpenSlotSideBasic && role === 'L';
  const isOpenSlotF123 = (role === 'F' && startSt.position === 'open_slot' && is123);
  const isLRightTurn270OpenSlot = !!opts.isLRightTurn270OpenSlot && role === 'L';
  const isLPizzaRT = !!opts.isLPizzaRT && role === 'L';
  const isLRightTurn360 = !!opts.isLRightTurn360 && role === 'L' && !is123;
  const isLRTPivot = isLRightTurn360 || isLRightTurn270OpenSlot;
  const isLMirrorLT = !!opts.isLMirrorLT && role === 'L';
  const isLShadowRevExit180 = !!opts.isLShadowRevExit180 && role === 'L';
  const isPivotSpin = isFPivot || isLTurnAwayPivot;
  const PA0 = carry ? (aIsLeft ? carry.L : carry.R) : (aIsLeft ? fStart.L : fStart.R);
  const PB0 = carry ? (aIsLeft ? carry.R : carry.L) : (aIsLeft ? fStart.R : fStart.L);
  const startLiftA = carry ? (aIsLeft ? (carry.liftL || 0) : (carry.liftR || 0)) : 0;
  const wrapNear = (a, ref) => {
    let d = (a - ref) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return ref + d;
  };
  const yA0 = carry ? wrapNear(aIsLeft ? carry.yawL : carry.yawR, b0.yaw) : b0.yaw;
  const yB0 = carry ? wrapNear(aIsLeft ? carry.yawR : carry.yawL, b0.yaw) : b0.yaw;

  // Beat 3 / 7 lands at endSt's standing foot; for Leader on open Follower Turns, step left foot genuinely FORWARD
  // into the front-left diagonal of Beat 2's right foot (matching Basic's +16–19 cm diagonal, never beside the right foot!)
  const PA2 = isFRTLeader
    ? localToWorld(bEnd, rawA3 ?? 0.12, 0, sideA * 0.11)
    : (aIsLeft ? fEnd.L : fEnd.R);
  const PBEnd = aIsLeft ? fEnd.R : fEnd.L;

  // For CBL & Inside Turn (F walking/turning 1-2-3): smooth compact steps along the slot (28-30% Beat 1, 62-66% Beat 2, 100% Beat 3) so knees stay tall & straight!
  const pb0FwdCBL = isFTravelPivot ? V.dot(V.sub(PB0, b0.pos), b0.fwd) : 0;
  const pa2FwdCBL = isFTravelPivot ? V.dot(V.sub(PA2, b0.pos), b0.fwd) : 0;
  const cblTravel = pa2FwdCBL - pb0FwdCBL;
  const cblPoiseB = isFInsideTurnPivot ? PBEnd : (isFCBLPivot ? localToWorld(bEnd, 0.05, 0, -0.12) : PBEnd);
  const cblDir = Math.cos(b0.yaw) >= 0 ? 1 : -1;
  // For F Right Turn: finish Beat 4 with unweighted left foot poised slightly BEHIND & left of standing right foot
  // (ready to step back-left onto Beat 5 — never landing in front of the right foot!)
  const frtPoiseB = isFRTPivot ? localToWorld(bEnd, -0.06, 0, -0.12) : PBEnd;
  // For L Right Turn (360° & 270° Open Slot):
  // - 360° (followed by Basic): Beat 8 finishes with unweighted L foot hovering lightly (~1.8cm, not yet weighted!) to the BACK-LEFT of planted R foot, ready to step Beat 1 back-left!
  // - 270° Open Slot: Beat 8 finishes with unweighted L foot hovering lightly (~1.8cm) on R foot's LEFT side, both feet strictly PARALLEL to the slot axis!
  const lrtPoiseB = isLRightTurn360
    ? localToWorld(bEnd, -0.04, 0, -0.12)
    : (isLRightTurn270OpenSlot ? PBEnd : PBEnd);
  const endHoverB = isLRTPivot ? 0.018 : 0;

  const angleLerp = (a, b, t) => a + (b - a) * t;
  const y1 = isLRTPivot ? (b0.yaw + 20 * DEG) : ((isPivotSpin || isFCBLPivot || isOpenSlotSideBasic) ? b0.yaw : b1.yaw);
  const y2 = isLRTPivot
    ? (b0.yaw + 45 * DEG)
    : isFRTPivot ? (b0.yaw + 38 * DEG) : (isFLTPivot ? (b0.yaw + 10 * DEG) : ((isLTurnAwayPivot || isFCBLPivot || isOpenSlotSideBasic) ? b0.yaw : b2f.yaw));
  const yEnd = bEnd.yaw;

  // Ball-of-foot (腳球) pivot geometry: shoe spans -3.5cm heel to +10.5cm toe around ankle;
  // ball of foot sits at +7.5cm (BALL_OFF=0.075) so the heel lifts into relevé (~2.2-2.4cm) and orbits around the pinned ball!
  // For isLRTPivot: ballA is anchored directly on PA2's ball-of-foot, and PA1 (Beat 5) shares the EXACT same ballA (0.00cm drift Beat 5 -> Beat 8)!
  const BALL_OFF = 0.075;
  const ballA = isLRTPivot
    ? [PA2[0] + Math.cos(yEnd) * BALL_OFF, 0, PA2[2] + Math.sin(yEnd) * BALL_OFF]
    : [PA2[0] + Math.cos(y1) * BALL_OFF, 0, PA2[2] + Math.sin(y1) * BALL_OFF];

  // For L CBL / Inside Turn / Outside Turn (from cbl_prep): Beat 1 left foot steps strictly PARALLEL to Beat-7 right foot (symmetric across midline x=0, body -90° parallel to slot)!
  // For F Right Turn: Beat 1 (PA1) lands directly on the Beat 3 pivot spot (PA2) with Basic-sized stride (except compact Reverse Shadow)!
  // For L Right Turn (360° & 270° Open Slot): Beat 5 (PA1) lands directly on the Right-foot pivot axis (exact same ballA as Beat 7-8 PA2)!
  const isShadowRevFRT_F = isFRTPivot && startSt.position === 'shadow_rev';
  const isShadowRevFRT_L = role === 'L' && is123 && startSt.position === 'shadow_rev' && endSt.position === 'shadow_rev';
  const cblLaneZ = cblDir * Math.max(Math.abs(PB0[2]) + 0.13, 0.41);
  const bSlotF = dancerBasis([b0.pos[0], 0, 0], (bEnd.pos[0] < b0.pos[0]) ? Math.PI : 0);
  const PA1 = isShadowRevFRT_F
    ? localToWorld(b0, 0.04, 0, 0.11)
    : isFRTPivot
      ? PA2
      : isFLTPivot
        ? localToWorld(b0, 0.08, 0, 0.11)
        : isFInsideTurnPivot
          ? localToWorld(bSlotF, pb0FwdCBL + cblTravel * 0.28, 0, 0.09)
          : isFCBLPivot
            ? localToWorld(bSlotF, pb0FwdCBL + cblTravel * 0.30, 0, 0.11)
            : isLStandardCBL
              ? [-cblDir * 0.11, 0, cblLaneZ]
              : isLTurnAwayPivot
                ? localToWorld(b0, 0.00, 0, -0.11)
                : isOpenSlotSideBasic
                  ? localToWorld(b0, 0.00, 0, sideA * 0.11)
                  : isLShadowRevExit180
                    ? localToWorld(b0, 0.14, 0, 0.16)
                    : isShadowRevFRT_L
                      ? localToWorld(b0, -0.03, 0, -0.11)
                      : isLRTPivot
                        ? [ballA[0] - Math.cos(y1) * BALL_OFF, 0, ballA[2] - Math.sin(y1) * BALL_OFF]
                        : isFOverhead360
                          ? localToWorld(b0, 0.00 + fPizzaFwd, 0, -0.20)
                          : isLMirrorLT
                            ? localToWorld(b0, 0.06, 0, 0.11)
                            : localToWorld(b1, a1, 0, sideA * 0.11 + sa1);
  // For L Right Turn (360° & 270° Open Slot) Beat 6: Left foot steps RIGHT-FRONT of Right foot (+45° right of slot axis, off-slot to +Z so L avoids bumping F!)
  const PB1 = isShadowRevFRT_F
    ? localToWorld(b0, 0.12, 0, 0.22)
    : isFRTPivot
      ? localToWorld(bEnd, 0.24, 0, 0.07)
      : isFLTPivot
        ? localToWorld(b0, 0.24, 0, -0.06)
        : isFInsideTurnPivot
          ? localToWorld(bSlotF, pb0FwdCBL + cblTravel * ((opts.turnDeg || 0) > 0 ? 0.68 : 0.62), 0, (opts.turnDeg || 0) > 0 ? -0.08 : -0.04)
          : isFCBLPivot
            ? localToWorld(bSlotF, pb0FwdCBL + cblTravel * 0.66, 0, -0.11)
            : isLStandardCBL
              ? [cblDir * 0.11, 0, cblLaneZ + cblDir * 0.02]
              : isLInsideTurn
                ? localToWorld(b2f, -0.06, 0, sideB * 0.11)
                : isLTurnAwayPivot
                  ? localToWorld(b0, 0.00, 0, 0.28)
                  : isOpenSlotSideBasic
                    ? localToWorld(b0, 0.00, 0, sideB * 0.25)
                    : isLRTPivot
                      ? [PA1[0] + b0.fwd[0] * 0.18 + b0.right[0] * 0.17, 0, PA1[2] + b0.fwd[2] * 0.18 + b0.right[2] * 0.17]
                      : isFOverhead360
                        ? localToWorld(b0, 0.06 + fPizzaFwd, 0, -0.05)
                        : isLShadowRevExit180
                          ? localToWorld(bEnd, 0.04, 0, -0.11)
                          : isShadowRevFRT_L
                            ? localToWorld(b0, -0.15, 0, -0.04)
                            : isLMirrorLT
                              ? localToWorld(b0, 0.30, 0, -0.18)
                              : (isLPizzaOverhead && role === 'L')
                                ? localToWorld(b0, 0.28, 0, -0.08)
                                : localToWorld(isCompactBackL ? b0 : b2f, b2, 0, sideB * 0.11 + sb2);

  // C1-continuous Catmull-Rom pelvis path synced to (8) 1 2 3 (4):
  // Beats 1-2-3 land cleanly at 0.125, 0.375, 0.625; Beat 4/8 glides weight smoothly onto Foot A's axis!
  const isStartLOpenSlot = (role === 'L' && startSt.position === 'open_slot');
  const isEndLOpenSlot = (role === 'L' && endSt.position === 'open_slot');
  const C0 = carry ? carry.pelvis : (isStartLOpenSlot ? b0.pos : computeSettlePelvis(PB0, PA0, b0));
  const C1 = isOpenSlotSideBasic
    ? V.lerp(b0.pos, PA1, 0.14)
    : isLStandardCBL
      ? V.lerp(PB0, PA1, 0.56)
      : isFTravelPivot
        ? V.lerp(PB0, PA1, 0.52)
        : isLRTPivot
          ? V.lerp(PB0, PA1, 0.70)
          : V.lerp(PB0, PA1, isFPivot ? 0.68 : 0.64);
  const C2 = isOpenSlotSideBasic
    ? V.lerp(b0.pos, PB1, 0.56)
    : isLStandardCBL
      ? V.lerp(PA1, PB1, 0.54)
      : isFTravelPivot
        ? V.lerp(PA1, PB1, 0.55)
        : isLRTPivot
          ? V.lerp(PA1, PB1, 0.54)
          : isFOverhead360
            ? V.lerp(PA1, PB1, 0.44)
            : (isLPizzaOverhead && role === 'L')
              ? V.lerp(PA1, PB1, 0.86)
              : V.lerp(PA1, PB1, isFRTPivot ? 0.56 : (isFPivot ? 0.56 : (isFRTLeader ? 0.58 : 0.62)));
  const C3 = isFRTPivot
    ? [PA2[0] + Math.cos(y1) * 0.015, 0, PA2[2] * 0.86 + bEnd.pos[2] * 0.14]
    : isFLTPivot
      ? [PA2[0] + Math.cos(y1) * 0.030, 0, PA2[2] * 0.88 + bEnd.pos[2] * 0.12]
      : isFInsideTurnPivot
        ? V.lerp(PB1, PA2, 0.58)
        : isFCBLPivot
          ? V.lerp(PB1, PA2, 0.84)
          : isLTurnAwayPivot
            ? PA2
            : isOpenSlotSideBasic
              ? V.lerp(bEnd.pos, PA2, 0.14)
              : isLRTPivot
                ? [ballA[0] - Math.cos(yEnd) * 0.015, 0, ballA[2] * 0.90 + bEnd.pos[2] * 0.10]
                : isFOverhead360
                  ? [PB1[0] * 0.88 + PA2[0] * 0.12, 0, PB1[2] * 0.25 + PA2[2] * 0.75]
                  : (isLPizzaOverhead && role === 'L')
                    ? V.lerp(PB1, PA2, isLMirrorLT ? 0.24 : 0.36)
                    : (isLPizzaOverhead && role === 'F')
                      ? V.lerp(PB1, PA2, 0.38)
                      : (isFRTLeader ? V.lerp(PB1, PA2, 0.89) : V.lerp(PB1, PA2, 0.64));
  // After F Right Turn spin finishes on Beat 4, settle pelvis slightly BACK behind PA2 (+0.02 vs +0.08) toward rear-left Beat 5 step!
  // After L Right Turn 360° finishes on Beat 8, settle pelvis squarely over planted R foot (PA2) ready for Beat 1 back-left step!
  const CEnd = isEndLOpenSlot
    ? bEnd.pos
    : isFRTPivot
      ? localToWorld(bEnd, 0.02, 0, 0.01)
      : isLRightTurn360
        ? localToWorld(bEnd, 0.04, 0, 0.05)
        : computeSettlePelvis(PA2, isFTravelPivot ? cblPoiseB : ((isPivotSpin || isLInsideTurn) ? PBEnd : PB1), bEnd);
  const pelvisKeys = isFRTPivot ? [
    [0.00, C0],
    [0.24, C1],
    [0.48, C2],
    [0.63, C3],
    [0.86, C3],
    [1.00, CEnd],
  ] : isFPivot ? [
    [0.00, C0],
    [0.14, C1],
    [0.38, C2],
    [0.54, C3],
    [0.82, C3],
    [1.00, CEnd],
  ] : isFInsideTurnPivot ? [
    [0.00, C0],
    [0.14, C1],
    [0.375, C2],
    [0.625, C3],
    [0.84, CEnd],
    [1.00, CEnd],
  ] : isFCBLPivot ? [
    [0.00, C0],
    [0.13, C1],
    [0.38, C2],
    [0.62, C3],
    [0.86, V.lerp(C3, CEnd, 0.75)],
    [1.00, CEnd],
  ] : isLInsideTurn ? [
    [0.00, C0],
    [0.14, C1],
    [0.375, C2],
    [0.625, C3],
    [0.85, CEnd],
    [1.00, CEnd],
  ] : isLTurnAwayPivot ? [
    [0.00, C0],
    [0.14, C1],
    [0.38, C2],
    [0.62, C3],
    [0.85, V.lerp(PA2, CEnd, 0.55)],
    [1.00, CEnd],
  ] : isLRTPivot ? [
    // Authentic NY On2 5-6-7 Leader Right Turn weight flow:
    // Beat 5 R anchor (C1) -> Beat 6 +45° right-front off-slot step (C2) -> Beats 6&-7-8 vertical spin centered directly on R ballA (C3) -> Beat 8 poised over R (CEnd)!
    [0.00, C0],
    [0.14, C1],
    [0.38, C2],
    [0.46, V.lerp(C2, C3, 0.25)],
    [0.58, C3],
    [0.88, C3],
    [1.00, CEnd],
  ] : isFOverhead360 ? [
    // Supportive Follower 5-6-7 during Leader 360° Overhead Pizza Turn: stay gently closer (~40-41cm BodyDist, Z-aligned to L's ballA) across spin so F's arm reaches L's crown cleanly, then settle to CEnd (0.000cm seam)!
    [0.00, C0],
    [0.14, C1],
    [0.40, C2],
    [0.64, C3],
    [0.85, V.lerp(C3, CEnd, 0.22)],
    [1.00, CEnd],
  ] : (isLPizzaOverhead && isLMirrorLT) ? [
    // Late-spin CCW Mirror overhead Pizza turn: keep pelvis poised cleanly between PB1 and PA2 through u=0.80, then settle smoothly to CEnd!
    [0.00, C0],
    [0.14, C1],
    [0.42, C2],
    [0.64, C3],
    [0.80, V.lerp(C3, CEnd, 0.22)],
    [1.00, CEnd],
  ] : isLPizzaOverhead ? [
    [0.00, C0],
    [0.14, C1],
    [0.39, C2],
    [0.66, C3],
    [0.84, V.lerp(C3, CEnd, 0.65)],
    [1.00, CEnd],
  ] : isFRTLeader ? [
    // Compact Beat 1-2 break back, then balanced weight transfer directly over planted forward-left Beat 3 foot (zero forward pelvis overhang or Beat 4 recoil!)
    [0.00, C0],
    [0.14, C1],
    [0.40, C2],
    [0.60, C3],
    [0.86, V.lerp(C3, CEnd, 0.72)],
    [1.00, CEnd],
  ] : [
    [0.00, C0],
    [0.14, C1],
    [0.39, C2],
    [0.64, C3],
    [0.86, V.lerp(C3, CEnd, 0.72)],
    [1.00, CEnd],
  ];
  const pelvisPos = evalSplineKeys(u, pelvisKeys, (isFRTPivot || isLRTPivot) ? 0.36 : 0.44);
  pelvisPos[1] = 0;

  // Strictly 3 steps per half-bar aligned to (8) 1 2 3 (4) / (4) 5 6 7 (8) [8& -> 4& = 4.0 exact beats]:
  // Step 1 (Foot A): pickup swing [0.00, 0.125] landing RIGHT ON Beat 1/5, planted [0.125, 0.46/0.50]
  // Step 2 (Foot B): planted [0.00, 0.20], swing [0.20, 0.375] landing RIGHT ON Beat 2/6, planted [0.375, 1.00]
  // Step 3 (Foot A): swing [0.46, 0.625] landing RIGHT ON Beat 3/7, planted [0.625, 1.00] (for F & L pivots, ball of foot rotates in place!)
  const arcLift = (t, h) => h * (Math.sin(t * Math.PI) ** 1.15);
  const isTurning = Math.abs(opts.turnDeg || 0) > 15;
  const step3Dist = V.len(V.sub(PA2, PA1));
  const step3LiftH = isOpenSlotSideBasic ? 0.034 : (step3Dist < 0.03 ? 0.030 : 0.052);
  const step1LiftH = isOpenSlotSideBasic ? 0.034 : 0.050;
  const spinReleveEnv = isFPivot ? (smoothstep(clamp((u - 0.50) / 0.10, 0, 1)) * (1 - smoothstep(clamp((u - 0.88) / 0.10, 0, 1)))) : 0;
  const lrtReleveA = isLRTPivot ? (smoothstep(clamp((u - 0.44) / 0.10, 0, 1)) * (1 - smoothstep(clamp((u - 0.88) / 0.10, 0, 1)))) : 0;
  let heelLiftA = 0, heelLiftB = 0;

  let posA, liftA = 0, yawA;
  if (isPivotSpin) {
    const p3Start = isFRTPivot ? 0.50 : (isFPivot ? 0.44 : 0.46);
    const p3End = isFRTPivot ? 0.62 : (isFPivot ? 0.58 : 0.625);
    if (u <= 0.00) {
      posA = PA0; liftA = startLiftA; yawA = yA0;
    } else if (u < 0.125) {
      const t = u / 0.125;
      posA = V.lerp(PA0, PA1, smoothstep(t));
      liftA = startLiftA * (1 - smoothstep(t)) + arcLift(t, 0.050);
      yawA = angleLerp(yA0, y1, smoothstep(t));
    } else if (u <= p3Start) {
      posA = PA1; yawA = y1;
    } else if (isFPivot && step3Dist < 0.02) {
      // Pure ball-of-foot (腳球) 360° pivot: ballA stays 100% pinned on the floor while heel rises ~2.4cm and orbits around ballA!
      const t = clamp((u - p3Start) / (p3End - p3Start), 0, 1);
      yawA = u < p3End ? angleLerp(y1, bCur.yaw, smoothstep(t)) : bCur.yaw;
      posA = [ballA[0] - Math.cos(yawA) * BALL_OFF, 0, ballA[2] - Math.sin(yawA) * BALL_OFF];
      heelLiftA = 0.024 * spinReleveEnv;
      liftA = heelLiftA;
    } else if (u < p3End) {
      const t = (u - p3Start) / (p3End - p3Start);
      const w = smoothstep(t);
      yawA = angleLerp(y1, bCur.yaw, w);
      const targetPivotPos = isFPivot ? [ballA[0] - Math.cos(yawA) * BALL_OFF, 0, ballA[2] - Math.sin(yawA) * BALL_OFF] : PA2;
      posA = V.lerp(PA1, targetPivotPos, w);
      liftA = arcLift(t, isLTurnAwayPivot ? 0.044 : 0.028);
    } else {
      // Pivot foot planted 100% on ball of foot (for 360° F turns), rotating smoothly with bCur.yaw through Beat 3-4!
      yawA = bCur.yaw;
      if (isFPivot) {
        posA = [ballA[0] - Math.cos(yawA) * BALL_OFF, 0, ballA[2] - Math.sin(yawA) * BALL_OFF];
        heelLiftA = 0.024 * spinReleveEnv;
        liftA = heelLiftA;
      } else {
        posA = PA2;
      }
    }
  } else if (isLRTPivot) {
    // Authentic Single Right-Foot (ballA) Pivot Axis for Leader Right Turn (360° & 270° Open Slot):
    // Beat 5 (0.125): R plants directly onto ballA (+20° CW momentum) -> Beat 6 (0.375..0.44): stays anchored on ballA opening to +36° as L steps right-front +45° ->
    // Beats 6&-7-8 (0.44..0.94): R rises onto demi-pointe relevé (heelLiftA=1.6cm) and pivots remaining +315° (+225° on 270°) with 0.00cm ballA drift -> Beat 8 finishes at PA2!
    if (u <= 0.00) {
      posA = PA0; liftA = startLiftA; yawA = yA0;
    } else if (u < 0.125) {
      const t = u / 0.125;
      posA = V.lerp(PA0, PA1, smoothstep(t));
      liftA = startLiftA * (1 - smoothstep(t)) + arcLift(t, 0.050);
      yawA = angleLerp(yA0, y1, smoothstep(t));
    } else if (u <= 0.44) {
      yawA = angleLerp(y1, b0.yaw + 36 * DEG, smoothstep(clamp((u - 0.18) / 0.26, 0, 1)));
      posA = [ballA[0] - Math.cos(yawA) * BALL_OFF, 0, ballA[2] - Math.sin(yawA) * BALL_OFF];
    } else {
      const pBlend = smoothstep(clamp((u - 0.44) / 0.08, 0, 1));
      yawA = u < 0.52 ? angleLerp(b0.yaw + 36 * DEG, bCur.yaw, pBlend) : bCur.yaw;
      posA = [ballA[0] - Math.cos(yawA) * BALL_OFF, 0, ballA[2] - Math.sin(yawA) * BALL_OFF];
      heelLiftA = 0.016 * lrtReleveA;
      liftA = heelLiftA;
    }
  } else if (isFCBLPivot || isFInsideTurnPivot) {
    const a1End = isFInsideTurnPivot ? 0.140 : 0.125;
    const a3Start = isFInsideTurnPivot ? 0.375 : 0.385;
    const a1Yaw = isFInsideTurnPivot ? y1 : b0.yaw;
    // Pin Beat 3 pivot strictly on ball-of-foot (BALL_OFF=0.075) so +180°/+540° spins have 0.00cm ball drift and exact PA2 finish at u=1!
    const ballAEnd = [PA2[0] + Math.cos(yEnd) * BALL_OFF, 0, PA2[2] + Math.sin(yEnd) * BALL_OFF];
    const yawA3Land = evalNominal(0.625).yaw;
    const posA3Land = [ballAEnd[0] - Math.cos(yawA3Land) * BALL_OFF, 0, ballAEnd[2] - Math.sin(yawA3Land) * BALL_OFF];
    if (u <= 0.00) {
      posA = PA0; liftA = startLiftA; yawA = yA0;
    } else if (u < a1End) {
      const t = u / a1End;
      posA = V.lerp(PA0, PA1, smoothstep(t));
      liftA = startLiftA * (1 - smoothstep(t)) + arcLift(t, 0.050);
      yawA = angleLerp(yA0, a1Yaw, smoothstep(t));
    } else if (u <= a3Start) {
      // Planted cleanly on Beat 1, releasing naturally right as Beat 2 lands (0.375) so hip never crouches!
      posA = PA1; yawA = a1Yaw;
    } else if (u < 0.625) {
      const t = (u - a3Start) / (0.625 - a3Start);
      posA = V.lerp(PA1, posA3Land, smoothstep(t));
      liftA = arcLift(t, isFInsideTurnPivot ? 0.056 : 0.050);
      yawA = angleLerp(a1Yaw, yawA3Land, smoothstep(t));
    } else {
      // Right foot planted on ballAEnd at Beat 3 (0.625), pivoting smoothly through Beat 3-4 with 0.00cm ball skating!
      yawA = bCur.yaw;
      posA = [ballAEnd[0] - Math.cos(yawA) * BALL_OFF, 0, ballAEnd[2] - Math.sin(yawA) * BALL_OFF];
    }
  } else if (u <= 0.00) {
    posA = PA0; liftA = startLiftA; yawA = yA0;
  } else if (u < 0.125) {
    const t = u / 0.125;
    posA = V.lerp(PA0, PA1, smoothstep(t));
    liftA = startLiftA * (1 - smoothstep(t)) + arcLift(t, step1LiftH);
    yawA = angleLerp(yA0, y1, smoothstep(t));
  } else if (u <= 0.46) {
    posA = PA1;
    yawA = (isTurning && u <= 0.34) ? bCur.yaw : (isTurning ? evalNominal(0.34).yaw : y1);
  } else if (u < 0.625) {
    const t = (u - 0.46) / 0.165;
    const prevYawA = isTurning ? evalNominal(0.34).yaw : y1;
    const landYawA = isTurning ? evalNominal(0.625).yaw : yEnd;
    posA = V.lerp(PA1, PA2, smoothstep(t));
    liftA = arcLift(t, step3LiftH);
    yawA = angleLerp(prevYawA, landYawA, smoothstep(t));
  } else {
    posA = PA2;
    yawA = isTurning ? bCur.yaw : yEnd;
  }

  let posB, liftB = 0, yawB;
  if (isPivotSpin) {
    const liftStart = isLTurnAwayPivot ? 0.64 : (isFRTPivot ? 0.56 : 0.50);
    const liftEnd = isLTurnAwayPivot ? 0.94 : (isFRTPivot ? 0.96 : 0.92);
    const targetPBEnd = isFRTPivot ? frtPoiseB : PBEnd;
    if (u <= 0.20) {
      posB = PB0; yawB = yB0;
    } else if (u < 0.375) {
      const t = (u - 0.20) / 0.175;
      posB = V.lerp(PB0, PB1, smoothstep(t));
      liftB = arcLift(t, 0.048);
      yawB = angleLerp(yB0, y2, smoothstep(t));
    } else if (u <= liftStart) {
      // Planted at Beat 2 prep (F 2-o'clock / Basic-midline check / L right side-step) pushing off into Beat 2.5->3 pivot
      posB = PB1; yawB = y2;
    } else if (u < liftEnd) {
      const t = (u - liftStart) / (liftEnd - liftStart);
      if (isFLTPivot) {
        // True ballA-centered outer-left orbit (mirrors isLRTPivot): keeps unweighted L foot smoothly orbiting
        // on F's outer-left side at >=15-18cm clearance around pinned Right ballA (0% shin crossing, 0.000cm seams!).
        const bLift = dancerBasis(ballA, evalNominal(liftStart).yaw);
        const bFin = dancerBasis(ballA, evalNominal(liftEnd).yaw);
        const startLoc = [V.dot(V.sub(PB1, ballA), bLift.fwd), 0, V.dot(V.sub(PB1, ballA), bLift.right)];
        const endLoc = [V.dot(V.sub(targetPBEnd, ballA), bFin.fwd), 0, V.dot(V.sub(targetPBEnd, ballA), bFin.right)];
        const loc = evalSplineKeys(t, [
          [0.00, startLoc],
          [0.28, [ 0.06, 0, -0.155]],
          [0.60, [-0.03, 0, -0.175]],
          [0.85, [endLoc[0] * 0.85, 0, Math.min(-0.17, endLoc[2] * 0.94)]],
          [1.00, endLoc],
        ], 0.40);
        posB = localToWorld(dancerBasis(ballA, bCur.yaw), loc[0], 0, loc[2]);
        liftB = 0.036 * (Math.sin(t * Math.PI) ** 1.3);
        yawB = t < 0.16 ? angleLerp(y2, bCur.yaw, smoothstep(t / 0.16)) : bCur.yaw;
      } else {
        // Unweighted free foot lifts & collects tightly beside the pivoting ankle to minimize rotational inertia!
        const wIn = smoothstep(clamp(t / 0.28, 0, 1));
        const wOut = smoothstep(clamp((t - 0.68) / 0.32, 0, 1));
        const orbitPt = isLTurnAwayPivot
          ? localToWorld(dancerBasis(pelvisPos, bCur.yaw), -0.06, 0, 0.14)
          : localToWorld(dancerBasis(ballA, bCur.yaw), -0.04, 0, -0.105);
        posB = V.lerp(V.lerp(PB1, orbitPt, wIn), targetPBEnd, wOut);
        liftB = isFRTPivot ? (0.032 * (Math.sin(t * Math.PI) ** 1.4)) : (0.044 * Math.sin(t * Math.PI));
        yawB = angleLerp(y2, yEnd, smoothstep(t));
      }
    } else {
      posB = targetPBEnd; yawB = yEnd;
    }
  } else if (isLRTPivot) {
    // Leader Right Turn (360° & 270° Open Slot) Left foot (Foot B):
    // 1) Beat 5&->6 (0.18..0.375): steps cleanly around front-left of PA1 out to right-front +45° off-slot (PB1), avoiding F & avoiding clipping R leg;
    // 2) Beat 6 planted (0.375..0.46): catches weight off-slot right (+45° CW) and pushes back onto Right foot ballA;
    // 3) Beats 6&-7-8 (0.46..0.96): lifts off floor and ORBITS cleanly around Right foot (ballA) as circle center on L's outer-left side (r >= 18cm, ZERO two-foot clipping!);
    // 4) Beat 8 (0.96..1.00): finishes hovering lightly (1.8cm, not yet landed!) on R's left/back-left side (or parallel to slot on 270° Open Slot) ready for Beat 1!
    const b46 = dancerBasis(ballA, evalNominal(0.46).yaw);
    const bFin = dancerBasis(ballA, yEnd);
    const startLoc = [V.dot(V.sub(PB1, ballA), b46.fwd), 0, V.dot(V.sub(PB1, ballA), b46.right)];
    const endLoc   = [V.dot(V.sub(lrtPoiseB, ballA), bFin.fwd), 0, V.dot(V.sub(lrtPoiseB, ballA), bFin.right)];
    if (u <= 0.18) {
      posB = PB0; yawB = yB0;
    } else if (u < 0.375) {
      const t = (u - 0.18) / 0.195;
      const w = smoothstep(t);
      const bow = Math.sin(t * Math.PI);
      const baseP = V.lerp(PB0, PB1, w);
      // Clean forward-left arc around planted Right foot PA1 so Beat-6 cross-step maintains FD >= 19cm!
      posB = [
        baseP[0] + (b0.fwd[0] * 0.14 - b0.right[0] * 0.12) * bow,
        0,
        baseP[2] + (b0.fwd[2] * 0.14 - b0.right[2] * 0.12) * bow,
      ];
      liftB = arcLift(t, 0.052);
      yawB = angleLerp(yB0, y2, w);
    } else if (u <= 0.46) {
      posB = PB1; yawB = y2;
    } else if (u < 0.96) {
      const t = (u - 0.46) / 0.50;
      const loc = evalSplineKeys(t, [
        [0.00, startLoc],
        [0.24, [0.09, 0, -0.17]],
        [0.54, [-0.03, 0, -0.20]],
        [0.82, [endLoc[0] * 0.86, 0, Math.min(-0.18, endLoc[2] * 0.94)]],
        [1.00, endLoc],
      ], 0.40);
      posB = localToWorld(dancerBasis(ballA, bCur.yaw), loc[0], 0, loc[2]);
      liftB = endHoverB * smoothstep(clamp(t / 0.22, 0, 1)) + 0.026 * (Math.sin(t * Math.PI) ** 1.3);
      yawB = t < 0.14 ? angleLerp(y2, bCur.yaw, smoothstep(t / 0.14)) : bCur.yaw;
    } else {
      posB = lrtPoiseB;
      liftB = endHoverB;
      yawB = yEnd;
    }
  } else if (isOpenSlotSideBasic || isLInsideTurn) {
    const b2Start = isLInsideTurn ? 0.175 : 0.20;
    // Earlier right-foot release (0.48 -> 0.74) for Leader CBL/Inside Turn so right foot clears smoothly as body turns -90° -> -180° (eliminates -25cm crossed legs!)
    const cStart = isLInsideTurn ? 0.48 : 0.54;
    const cEnd = isLInsideTurn ? 0.74 : 0.78;
    const ballB1L = [PB1[0] + Math.cos(y2) * BALL_OFF, 0, PB1[2] + Math.sin(y2) * BALL_OFF];
    if (u <= b2Start) {
      posB = PB0; yawB = yB0;
    } else if (u < 0.375) {
      const t = (u - b2Start) / (0.375 - b2Start);
      posB = V.lerp(PB0, PB1, smoothstep(t));
      liftB = arcLift(t, 0.048);
      yawB = angleLerp(yB0, y2, smoothstep(t));
    } else if (u <= cStart) {
      yawB = isLInsideTurn ? bCur.yaw : y2;
      posB = isLInsideTurn ? [ballB1L[0] - Math.cos(yawB) * BALL_OFF, 0, ballB1L[2] - Math.sin(yawB) * BALL_OFF] : PB1;
    } else if (u < cEnd) {
      const t = (u - cStart) / (cEnd - cStart);
      const yStartC = isLInsideTurn ? evalNominal(cStart).yaw : y2;
      const pStartC = isLInsideTurn ? [ballB1L[0] - Math.cos(yStartC) * BALL_OFF, 0, ballB1L[2] - Math.sin(yStartC) * BALL_OFF] : PB1;
      posB = V.lerp(pStartC, PBEnd, smoothstep(t));
      liftB = arcLift(t, 0.036);
      yawB = angleLerp(yStartC, yEnd, smoothstep(t));
    } else {
      posB = PBEnd; yawB = yEnd;
    }
  } else if (isFInsideTurnPivot) {
    // Ball-of-foot pivot on Beat 2 (PB1) prevents ball skating during +540° Outside Turn / -540° Inside Turn!
    const isCWTurnF = (opts.turnDeg || 0) > 0;
    const ballB1F = [PB1[0] + Math.cos(b2f.yaw) * BALL_OFF, 0, PB1[2] + Math.sin(b2f.yaw) * BALL_OFF];
    const ballAEndF = [PA2[0] + Math.cos(yEnd) * BALL_OFF, 0, PA2[2] + Math.sin(yEnd) * BALL_OFF];
    const relU = 0.625;
    const pivU = 0.56;
    const yB2Rel = evalNominal(pivU).yaw;
    const posB2Rel = [ballB1F[0] - Math.cos(yB2Rel) * BALL_OFF, 0, ballB1F[2] - Math.sin(yB2Rel) * BALL_OFF];
    if (u <= 0.140) {
      posB = PB0; yawB = yB0;
    } else if (u < 0.375) {
      // Natural compact Beat-2 stride across midline launching spin
      const t = (u - 0.140) / 0.235;
      posB = V.lerp(PB0, PB1, smoothstep(t));
      liftB = arcLift(t, 0.054);
      yawB = angleLerp(yB0, b2f.yaw, smoothstep(t));
    } else if (u <= relU) {
      // Planted on ballB1F near midline pivoting smoothly through Beat 2 -> Beat 3 with 0.00cm ball skating!
      yawB = u <= pivU ? bCur.yaw : yB2Rel;
      posB = [ballB1F[0] - Math.cos(yawB) * BALL_OFF, 0, ballB1F[2] - Math.sin(yawB) * BALL_OFF];
    } else if (u < 0.880) {
      // Beat 3-4: unweighted left foot orbits cleanly around planted Right leg (polar left-side orbit in dancerBasis(ballAEndF, bCur.yaw)!)
      const t = (u - relU) / (0.880 - relU);
      const w = smoothstep(t);
      if (isCWTurnF) {
        const bStartRel = dancerBasis(ballAEndF, evalNominal(relU).yaw);
        const bEndFin = dancerBasis(ballAEndF, yEnd);
        const sLoc = [V.dot(V.sub(posB2Rel, ballAEndF), bStartRel.fwd), 0, V.dot(V.sub(posB2Rel, ballAEndF), bStartRel.right)];
        const eLoc = [V.dot(V.sub(PBEnd, ballAEndF), bEndFin.fwd), 0, V.dot(V.sub(PBEnd, ballAEndF), bEndFin.right)];
        const loc = evalSplineKeys(t, [
          [0.00, sLoc],
          [0.28, [sLoc[0] * 0.35, 0, Math.min(-0.20, sLoc[2] - 0.08)]],
          [0.64, [0.02, 0, -0.22]],
          [1.00, eLoc],
        ], 0.40);
        posB = localToWorld(dancerBasis(ballAEndF, bCur.yaw), loc[0], 0, loc[2]);
      } else {
        posB = V.lerp(posB2Rel, PBEnd, w);
      }
      liftB = arcLift(t, 0.044);
      yawB = angleLerp(yB2Rel, yEnd, w);
    } else {
      posB = PBEnd; yawB = yEnd;
    }
  } else if (isFCBLPivot) {
    const isCWRevCBL = (opts.turnDeg || 0) > 0;
    const relU = isCWRevCBL ? 0.54 : 0.64;
    if (u <= 0.135) {
      posB = PB0; yawB = yB0;
    } else if (u < 0.375) {
      // Natural forward walk stride: trailing left foot lifts cleanly right after Beat 1 plants (0.135 -> 0.375)
      const t = (u - 0.135) / 0.240;
      posB = V.lerp(PB0, PB1, smoothstep(t));
      liftB = arcLift(t, 0.050);
      yawB = angleLerp(yB0, b0.yaw, smoothstep(t));
    } else if (u <= relU) {
      // Planted just past midline pushing F forward onto Beat 3 right foot PA2
      posB = PB1;
      yawB = u <= 0.48 ? b0.yaw : bCur.yaw;
    } else {
      // Beat 3-4: unweighted left foot trails & orbits cleanly on F's anatomical Left side around ballAEnd (zero shin crossing!)
      const t = clamp((u - relU) / (0.97 - relU), 0, 1);
      const w = smoothstep(t);
      if (isCWRevCBL) {
        const ballAEndF = [PA2[0] + Math.cos(yEnd) * BALL_OFF, 0, PA2[2] + Math.sin(yEnd) * BALL_OFF];
        const bStartRel = dancerBasis(ballAEndF, evalNominal(relU).yaw);
        const bEndFin = dancerBasis(ballAEndF, yEnd);
        const sLoc = [V.dot(V.sub(PB1, ballAEndF), bStartRel.fwd), 0, V.dot(V.sub(PB1, ballAEndF), bStartRel.right)];
        const eLoc = [V.dot(V.sub(cblPoiseB, ballAEndF), bEndFin.fwd), 0, V.dot(V.sub(cblPoiseB, ballAEndF), bEndFin.right)];
        const loc = evalSplineKeys(t, [
          [0.00, sLoc],
          [0.32, [sLoc[0] * 0.35, 0, Math.min(-0.20, sLoc[2] - 0.08)]],
          [0.68, [0.00, 0, -0.22]],
          [1.00, eLoc],
        ], 0.40);
        posB = localToWorld(dancerBasis(ballAEndF, bCur.yaw), loc[0], 0, loc[2]);
        liftB = 0.044 * Math.sin(t * Math.PI) + 0.014 * w;
        yawB = angleLerp(evalNominal(relU).yaw, yEnd, w);
      } else {
        const orbitPt = localToWorld(dancerBasis(pelvisPos, bCur.yaw), 0.04, 0, -0.13);
        const wMid = smoothstep(clamp(t / 0.45, 0, 1));
        const wEnd = smoothstep(clamp((t - 0.45) / 0.55, 0, 1));
        posB = V.lerp(V.lerp(PB1, orbitPt, wMid), cblPoiseB, wEnd);
        liftB = 0.032 * Math.sin(t * Math.PI) + 0.014 * w;
        yawB = angleLerp(evalNominal(relU).yaw, yEnd, w);
      }
    }
  } else {
    const b2Start = isOpenSlotF123 ? 0.145 : 0.20;
    if (u <= b2Start) {
      posB = PB0;
      yawB = (isTurning && u <= 0.12) ? bCur.yaw : (isTurning ? evalNominal(0.12).yaw : yB0);
    } else if (u < 0.375) {
      const t = (u - b2Start) / (0.375 - b2Start);
      const prevYawB = isTurning ? evalNominal(0.12).yaw : yB0;
      posB = V.lerp(PB0, PB1, smoothstep(t));
      liftB = arcLift(t, 0.054);
      yawB = angleLerp(prevYawB, y2, smoothstep(t));
    } else {
      // Beat 2/6 landed -> stays 100% pinned at PB1 through Beat 3/7 and Beat 4/8 pause!
      posB = PB1;
      yawB = (isTurning && u <= 0.58) ? bCur.yaw : (isTurning ? evalNominal(0.58).yaw : y2);
    }
  }

  // Soft overlapping vertical groove synced to the 3 steps on Beat 1/5 (0.125), 2/6 (0.375), 3/7 (0.625)
  // For F & L Right Turn: ground/plie on Beat 2/6, lengthen tall onto the ball of the right foot during spin (relevé), and settle smoothly on Beat 4/8!
  const softBounce = (t, center, halfW) => {
    const d = Math.abs(t - center) / halfW;
    return d >= 1 ? 0 : 0.5 * (1 + Math.cos(d * Math.PI));
  };
  const pelvisDip = isFRTPivot
    ? (-0.008 * softBounce(u, 0.26, 0.12) - 0.015 * softBounce(u, 0.50, 0.13) + 0.004 * spinReleveEnv - 0.011 * softBounce(u, 0.92, 0.14))
    : isLRTPivot
      ? (-0.008 * softBounce(u, 0.14, 0.12) - 0.013 * softBounce(u, 0.40, 0.13) + 0.004 * lrtReleveA - 0.009 * softBounce(u, 0.94, 0.12))
      : -0.013 * (
          0.85 * softBounce(u, 0.14, 0.12) +
          1.00 * softBounce(u, 0.39, 0.13) +
          0.90 * softBounce(u, 0.64, 0.15)
        );

  // Delayed Cuban-motion hip sway (continues settling smoothly into Foot A's hip across Beat 4 / Beat 8!)
  const wsA = aIsLeft ? -1 : 1;
  const startWS = carry ? carry.weightSide : (fStart.weightSide ?? (-wsA * 0.026));
  const endWS = fEnd.weightSide ?? (wsA * 0.026);
  const weightSide = isOpenSlotSideBasic
    ? evalSplineKeys(u, [
        [0.00, startWS],
        [0.16, 0],
        [0.40, -wsA * 0.012],
        [0.66, 0],
        [1.00, endWS],
      ], 0.44)
    : isFRTPivot
      ? evalSplineKeys(u, [
          [0.00, startWS],
          [0.28, wsA * 0.024],
          [0.50, -wsA * 0.024],
          [0.72, wsA * 0.006],
          [0.88, wsA * 0.018],
          [1.00, endWS],
        ], 0.40)
      : isLRTPivot
        ? evalSplineKeys(u, [
            [0.00, startWS],
            [0.18, wsA * 0.024],
            [0.40, -wsA * 0.022],
            [0.68, wsA * 0.008],
            [0.88, wsA * 0.018],
            [1.00, endWS],
          ], 0.40)
        : evalSplineKeys(u, [
            [0.00, startWS],
            [0.16, wsA * 0.030],
            [0.42, -wsA * 0.034],
            [0.68, wsA * ((isPivotSpin || isFTravelPivot) ? 0.014 : 0.034)],
            [1.00, endWS],
          ], 0.44);

  const footA = [posA[0], liftA, posA[2]];
  const footB = [posB[0], liftB, posB[2]];
  const finalPB = isFTravelPivot ? cblPoiseB : (isFRTPivot ? frtPoiseB : (isLRTPivot ? lrtPoiseB : ((isPivotSpin || isOpenSlotSideBasic || isLInsideTurn) ? PBEnd : PB1)));
  const finalYB = (isPivotSpin || isFTravelPivot || isOpenSlotSideBasic || isLInsideTurn || isLRTPivot) ? yEnd : (isTurning ? evalNominal(0.58).yaw : y2);
  const endLiftB = isLRTPivot ? endHoverB : 0;
  return {
    basis: dancerBasis(pelvisPos, bCur.yaw),
    feet: {
      L: aIsLeft ? footA : footB,
      R: aIsLeft ? footB : footA,
      yawL: aIsLeft ? yawA : yawB,
      yawR: aIsLeft ? yawB : yawA,
      heelLiftL: aIsLeft ? heelLiftA : heelLiftB,
      heelLiftR: aIsLeft ? heelLiftB : heelLiftA,
      pelvisDip,
      weightSide,
    },
    endSnap: {
      L: aIsLeft ? [PA2[0], 0, PA2[2]] : [finalPB[0], 0, finalPB[2]],
      R: aIsLeft ? [finalPB[0], 0, finalPB[2]] : [PA2[0], 0, PA2[2]],
      yawL: aIsLeft ? yEnd : finalYB,
      yawR: aIsLeft ? finalYB : yEnd,
      liftL: aIsLeft ? 0 : endLiftB,
      liftR: aIsLeft ? endLiftB : 0,
      pelvis: CEnd,
      weightSide: endWS,
    },
  };
}

function resolvePrepOffsetL(st, dirSign) {
  if (st.stance_prep === 'cbl_prep') return [dirSign * 0.08, 0, dirSign * 0.20];
  if (st.stance_prep === 'rev_cbl_prep') return [dirSign * -0.06, 0, dirSign * -0.20];
  if (st.stance_prep === 'offset_L') return [0, 0, dirSign * -0.30];
  if (st.stance_prep === 'offset_R') return [0, 0, dirSign * 0.30];
  if (st.position === 'open_slot') return [0, 0, dirSign * 0.30];
  if (st.position === 'side_L') return [dirSign * 0.70, 0, dirSign * 0.46];
  return [0, 0, 0];
}

function positionBaseYawOffsetL(posId) {
  if (posId === 'shadow_rev' || posId === 'side_L') return -Math.PI;
  if (posId === 'side_R' || posId === 'open_slot') return -Math.PI / 2;
  return 0;
}

function positionBaseYawOffsetF(posId) {
  if (posId === 'side_R') return Math.PI / 2;
  return 0;
}

// Pure helper to build the nominal body evaluator for any transition (shared by live eval and Combo foot carry-over)
function buildNominalBodyEvaluator(move, startSt, endSt, slotFlipped) {
  const dirSign = slotFlipped ? -1 : 1;
  const baseYawL = slotFlipped ? Math.PI : 0;
  const baseYawF = slotFlipped ? 0 : Math.PI;
  const motion = move.motion || { travel: 'in_place', turns: { L_deg: 0, F_deg: 0 }, style: 'basic' };
  const style = motion.style || 'basic';
  const turns = motion.turns || { L_deg: 0, F_deg: 0 };
  const isSlotSwap = motion.travel === 'cbl_right' || motion.travel === 'cbl_left_apache';

  const startRel = resolveStateRel(startSt);
  const endRel = resolveStateRel(endSt);
  const off0 = resolvePrepOffsetL(startSt, dirSign);
  const off1 = resolvePrepOffsetL(endSt, dirSign);
  const d0 = stateDistance(startSt);
  const d1 = stateDistance(endSt);

  const posYawL0 = positionBaseYawOffsetL(startSt.position);
  const posYawF0 = positionBaseYawOffsetF(startSt.position);
  const lYaw0 = (startRel.L_yaw_deg || 0) * DEG;
  const lYaw1 = (endRel.L_yaw_deg || 0) * DEG;
  const fYaw0 = (startRel.F_yaw_deg || 0) * DEG;
  const fYaw1 = (endRel.F_yaw_deg || 0) * DEG;
  const isPrepEnd = (lYaw1 !== 0 || fYaw1 !== 0) && turns.L_deg === 0 && turns.F_deg === 0;

  return (role, t) => {
    const mt = clamp((t - 0.14) / 0.74, 0, 1);
    const st_ = smoother(mt);
    const pb = isPrepEnd ? smoothstep(clamp((t - 0.30) / 0.62, 0, 1)) : st_;
    if (isSlotSwap) {
      const isInsideTurnStyle = style.startsWith('inside_turn') || style.startsWith('outside_turn') || style.startsWith('apache');
      if (role === 'L') {
        const isLStdCBL = motion.travel === 'cbl_right' && startSt.stance_prep === 'cbl_prep' && turns.L_deg < 0;
        const openIn = smoothstep(clamp(t / (isLStdCBL ? 0.135 : 0.15), 0, 1));
        const closeOut = 1 - smoothstep(clamp((t - 0.58) / 0.30, 0, 1));
        const beat2Breath = Math.sin(Math.PI * clamp((t - 0.20) / 0.42, 0, 1)) ** 2;
        const yieldSign = motion.travel === 'cbl_left_apache' ? -1 : 1;
        const peakZ = dirSign * yieldSign * (isInsideTurnStyle ? 0.41 : (isLStdCBL ? 0.39 : 0.42));
        const zEntry = off0[2] + (peakZ - off0[2]) * openIn;
        const zOut = peakZ * closeOut + off1[2] * (1 - closeOut);
        const offSlotZ = (t < 0.56 ? zEntry : zOut) + dirSign * yieldSign * ((isLStdCBL ? 0.015 : 0.03) * beat2Breath);
        const followX = isInsideTurnStyle ? (-dirSign * 0.05 * Math.sin(Math.PI * smoothstep(clamp((t - 0.14) / 0.72, 0, 1)))) : 0;
        const offSlotX = off0[0] * (1 - openIn) + off1[0] * (1 - closeOut) + followX;
        let yaw;
        if (isLStdCBL) {
          const totalDelta = (turns.L_deg * DEG) + (lYaw1 - lYaw0);
          const midFrac = totalDelta !== 0 ? ((-Math.PI / 2 - lYaw0) / totalDelta) : 0.5;
          const lProg = clamp(evalSplineKeys(t, [
            [0.000, 0.00],
            [0.125, midFrac],
            [0.440, midFrac],
            [0.720, 0.88],
            [0.880, 1.00],
            [1.000, 1.00],
          ], 0.40), 0, 1);
          yaw = baseYawL + posYawL0 + lYaw0 + totalDelta * lProg;
        } else {
          const lStage1 = smoothstep(clamp(t / 0.26, 0, 1));
          const lStage2 = smoothstep(clamp((t - 0.58) / 0.32, 0, 1));
          const lProg = 0.75 * (0.5 * lStage1 + 0.5 * lStage2) + 0.25 * smoothstep(clamp(t / 0.88, 0, 1));
          yaw = baseYawL + posYawL0 + lYaw0 + ((turns.L_deg * DEG) + (lYaw1 - lYaw0)) * lProg;
        }
        return dancerBasis([offSlotX, 0, offSlotZ], yaw);
      } else {
        if (isInsideTurnStyle) {
          // Authentic NY On2 Inside Turn (-540° CCW): Beat 1 straight drive into slot (0° -> -16°),
          // Beat 2 crosses midline completing first half-turn (-180°), Beat 3 lands on right foot at opposite end (-432°),
          // Beat 3.5-4 smooth right-foot pivot finishes squarely at -540° facing L!
          const fTravel = clamp(evalSplineKeys(t, [
            [0.000, 0.00],
            [0.140, 0.24],
            [0.375, 0.58],
            [0.630, 0.96],
            [0.740, 1.00],
            [1.000, 1.00],
          ], 0.42), 0, 1);
          const pos = [dirSign * (d0 - (d0 + d1) * fTravel), 0, 0];
          const fTurnProg = clamp(evalSplineKeys(t, [
            [0.000, 0.000],
            [0.140, 0.030],
            [0.375, 0.333],
            [0.630, 0.800],
            [0.840, 1.000],
            [1.000, 1.000],
          ], 0.40), 0, 1);
          const yaw = baseYawF + posYawF0 + fYaw0 + ((turns.F_deg * DEG) + (fYaw1 - fYaw0)) * fTurnProg;
          return dancerBasis(pos, yaw);
        }
        const fTravel = smoothstep(clamp(t / 0.64, 0, 1));
        const pos = [dirSign * (d0 - (d0 + d1) * fTravel), 0, 0];
        const isTravelingSpin = Math.abs(turns.F_deg) >= 270;
        // For CBL (180°): stay straight through Beat 1-2, begin turning smoothly into Beat 3 right-foot landing, and finish smoothly on right-foot pivot into Beat 4!
        const fTurnProg = isTravelingSpin
          ? smoothstep(clamp((t - 0.14) / 0.74, 0, 1))
          : clamp(evalSplineKeys(t, [
              [0.00, 0.00],
              [0.44, 0.00],
              [0.56, 0.14],
              [0.72, 0.54],
              [0.86, 0.88],
              [0.96, 1.00],
              [1.00, 1.00],
            ], 0.42), 0, 1);
        const yaw = baseYawF + posYawF0 + fYaw0 + ((turns.F_deg * DEG) + (fYaw1 - fYaw0)) * fTurnProg;
        return dancerBasis(pos, yaw);
      }
    } else {
      const isCloseFRTShift = style.startsWith('f_right_turn') && style !== 'f_right_turn_LR_l_turn_away' && (d0 - d1) > 0.12;
      const closeShift = isCloseFRTShift ? (d0 - d1) * 0.68 : 0; // Hammerlock: L closes +18cm on Beat 3, F only closes 8cm on Beat 1 -> Basic-sized 1 & 2!
      if (role === 'L') {
        let extraApproachL = 0, extraSideL = 0, extraSlideYawL = 0;
        const isFRT = style.startsWith('f_right_turn');
        const isFLT = style.startsWith('f_left_turn');
        if (style === 'l_hair_comb_slide_to_RR') {
          const w = Math.sin(Math.PI * smoothstep(clamp((t - 0.06) / 0.80, 0, 1)));
          extraApproachL = 0.12 * w; extraSlideYawL = -36 * DEG * w;
        } else if (style === 'l_hair_comb_slide_to_LL') {
          const w = Math.sin(Math.PI * smoothstep(clamp((t - 0.06) / 0.80, 0, 1)));
          extraApproachL = 0.12 * w; extraSlideYawL = 36 * DEG * w;
        } else if (style === 'l_right_turn_pizza_slide') {
          // Footwork (isLRightTurn360) naturally steps forward onto Beat 6 ball-of-foot pivot without artificial lateral/forward foot offset
          extraApproachL = 0; extraSideL = 0;
        } else if (style === 'l_shoulder_slide_R_turn_back') {
          const walkWave = Math.sin(Math.PI * smoothstep(clamp((t - 0.06) / 0.72, 0, 1)));
          extraApproachL = -0.10 * walkWave;
        } else if (isFRT && style !== 'f_right_turn_LR_l_turn_away') {
          // Stay square through Beat 1, then gently angle leading shoulder through Beat 2&-3 so halo stays soft-elbowed!
          // Approach distance is now achieved cleanly by Leader's compact 1-2 & forward Beat 3 footwork (zero fake b2f forward shift).
          // For close-ending turns (e.g. Hammerlock d1=0.40m), L holds ground through Beats 1-2 and closes +closeShift smoothly on Beat 3!
          const isCloseEnd = d1 < 0.52;
          const isDualHalo = style === 'f_right_turn_RR_crossed' || (style === 'f_right_turn_R' && startSt.hands === 'RR/LL' && (endSt.hands === 'LL' || endSt.hands === 'LL/RR'));
          const reachW = Math.sin(Math.PI * smoothstep(clamp((t - 0.20) / 0.74, 0, 1))) ** 1.25;
          extraApproachL = 0;
          if (isDualHalo) {
            // Dual R-then-L halo: gently bring right shoulder forward (-16°) for R-R halo (u=0.18..0.66), then left shoulder forward (+16°) for L-L halo (u=0.52..0.96)!
            const wR = Math.sin(Math.PI * smoothstep(clamp((t - 0.18) / 0.48, 0, 1))) ** 1.4;
            const wL = Math.sin(Math.PI * smoothstep(clamp((t - 0.52) / 0.44, 0, 1))) ** 1.4;
            extraSlideYawL = (-16 * wR + 16 * wL) * DEG;
          } else {
            extraSlideYawL = (style === 'f_right_turn_L' ? 14 : (isCloseEnd ? -18 : -14)) * DEG * reachW;
          }
        } else if (style === 'f_rt_shadow_rev_R') {
          // Reverse Shadow R-R lead: open L's torso smoothly ~+22° CW (right shoulder toward F behind him) as weight settles onto back-left R foot, squaring cleanly by Beat 4 for 0.000cm IMG_2071 seam!
          const wSR = Math.sin(Math.PI * smoothstep(clamp(t / 0.96, 0, 1))) ** 0.85;
          extraSlideYawL = 22 * DEG * wSR;
        } else if (isFLT) {
          // Beat 2 (0.375..0.48): stay back & angle +20° CW parallel check with F; Beat 2.5->3 (0.50..0.90): follow through into leading shoulder!
          extraApproachL = 0;
          extraSlideYawL = (style === 'f_left_turn_R'
            ? evalSplineKeys(t, [
                [0.00, 0],
                [0.14, 0],
                [0.36, 13],
                [0.48, 20],
                [0.62, -18],
                [0.78, -15],
                [0.93, 0],
                [1.00, 0],
              ], 0.42)
            : evalSplineKeys(t, [
                [0.00, 0],
                [0.14, 0],
                [0.36, 13],
                [0.48, 20],
                [0.64, 18],
                [0.80, 10],
                [0.93, 0],
                [1.00, 0],
              ], 0.42)
          ) * DEG;
        } else if (style === 'l_right_turn_behind_back_LR_to_RR_270') {
          // Beat 5-6: step slightly forward into the CW turn so behind-the-back L.L->L.R pass stays comfortably in F's natural arm reach, then settle into Open Slot!
          const w = Math.sin(Math.PI * smoothstep(clamp((t - 0.06) / 0.78, 0, 1)));
          extraApproachL = 0.24 * w;
        } else if (style === 'l_rt_pizza_LL_shoulder_drop_RR' || style === 'l_rt_pizza_Lsh_to_free') {
          // Beat 5-6: step forward-right & rotate +45° CW bringing L's LEFT shoulder forward toward F so L.R places F's hand cleanly without clipping L's torso;
          // Beat 6.5-7.5: step smoothly under raised L-L crown halo (extraApproachL=0.14 on IMG_1021 overhead spin) while finishing +360° CW turn!
          const w = Math.sin(Math.PI * smoothstep(clamp((t - 0.14) / 0.68, 0, 1)));
          extraApproachL = (style === 'l_rt_pizza_LL_shoulder_drop_RR' ? 0.14 : 0.08) * w;
          extraSideL = 0.04 * w;
        } else if (style === 'l_lt_crossed_RR_over_LL_shoulder_slide') {
          // Beat 5-6: step forward-left & rotate -45° CCW bringing L's RIGHT shoulder forward toward F; step smoothly under raised R-R crown halo during -360° CCW spin!
          const w = Math.sin(Math.PI * smoothstep(clamp((t - 0.14) / 0.68, 0, 1)));
          extraApproachL = 0.14 * w;
          extraSideL = -0.05 * w;
        } else if (style === 'l_rt_pizza_half_to_shadow_rev') {
          // Beat 5.5-7: step gently closer under raised Pizza R-R crown halo during +180° CW turn into Reverse Shadow (returns to 0 at t=0,1 -> 0.000cm seam!)
          const w = Math.sin(Math.PI * smoothstep(clamp((t - 0.14) / 0.68, 0, 1)));
          extraApproachL = 0.09 * w;
        } else if (style === 'basic' && startSt.position === 'open_slot') {
          if (startSt.beat === 1) {
            // Beat 2 subtle torso turn into L.L->F.L waist side-check, releasing cleanly on Beat 3
            const cw = Math.sin(Math.PI * smoothstep(clamp((t - 0.14) / 0.56, 0, 1)));
            extraSlideYawL = 12 * DEG * cw;
          } else {
            // Beat 6 subtle open lean as L steps left and pulls R-R cable taut, relaxing on Beat 7
            const sw = Math.sin(Math.PI * smoothstep(clamp((t - 0.14) / 0.56, 0, 1)));
            extraSlideYawL = -10 * DEG * sw;
          }
        }
        const offBlend = (endSt.stance_prep !== 'neutral' && startSt.stance_prep === 'neutral')
          ? smoothstep(clamp((t - 0.28) / 0.50, 0, 1))
          : st_;
        const prepX = off0[0] + (off1[0] - off0[0]) * offBlend;
        const prepZ = off0[2] + (off1[2] - off0[2]) * offBlend;
        const lCloseProg = smoothstep(clamp((t - 0.36) / 0.36, 0, 1));
        const isClassicLRT360 = (startSt.beat === 5 && turns.L_deg === 360 && style.startsWith('l_right_turn_'));
        let lProg = turns.L_deg !== 0 ? smoothstep(clamp((t - 0.16) / 0.64, 0, 1)) : pb;
        if (isClassicLRT360) {
          // Authentic NY On2 5-6-7 Leader Right Turn:
          // Beat 5 (0.125 -> +12° CW momentum) -> Beat 6 (0.375..0.44 -> +45° right-front off-slot prep!)
          // -> Beats 6&-7-8 (0.44..0.94 -> single-foot Right ballA pivot remaining +315° CW while Left foot orbits around Right foot!)
          const prepS = clamp(t / 0.42, 0, 1);
          const spinS = clamp((t - 0.44) / 0.50, 0, 1);
          const spinBell = 0.45 * smoother(spinS) + 0.55 * smoothstep(spinS);
          lProg = clamp(0.125 * (0.5 * smoothstep(prepS) + 0.5 * prepS) + 0.875 * spinBell, 0, 1);
        } else if (style === 'f_right_turn_LR_l_turn_away') lProg = smoothstep(clamp((t - 0.64) / 0.30, 0, 1));
        else if (style === 'l_shoulder_slide_R_turn_back') lProg = smoothstep(clamp((t - 0.58) / 0.32, 0, 1));
        else if (style === 'l_right_turn_behind_back_LR_to_RR_270') {
          // IMG_0868 270° -> Open Slot: Beat 6 +45° CW right-front off-slot prep (45/270=0.167), then Right-foot ballA pivot remaining +225° -> 270° (-90° Open Slot)!
          const prepS = clamp(t / 0.42, 0, 1);
          const spinS = clamp((t - 0.44) / 0.48, 0, 1);
          const spinBell = 0.45 * smoother(spinS) + 0.55 * smoothstep(spinS);
          lProg = clamp(0.167 * (0.5 * smoothstep(prepS) + 0.5 * prepS) + 0.833 * spinBell, 0, 1);
        } else if (style === 'l_rt_pizza_LL_shoulder_drop_RR' || style === 'l_rt_pizza_Lsh_to_free') {
          // 0..0.44: smooth +45° (0.125 of 360°) right-front Beat 6 prep bringing L's left shoulder toward F; 0.44..0.92: remaining +315° Right-foot CW pivot!
          lProg = evalSplineKeys(t, [
            [0.00, 0.000],
            [0.12, 0.025],
            [0.38, 0.125], // +45° CW bringing L's left shoulder toward F!
            [0.46, 0.140], // F hand placed & L.R released
            [0.70, 0.640], // Core CW spin on Right foot ballA
            [0.92, 1.000], // +360° CW complete
            [1.00, 1.000],
          ], 0.42);
        } else if (style === 'l_lt_crossed_RR_over_LL_shoulder_slide') {
          // 0..0.46: smooth -45° (0.125 of -360°) shoulder presentation; 0.46..0.90: remaining -315° CCW spin!
          lProg = evalSplineKeys(t, [
            [0.00, 0.000],
            [0.12, 0.000],
            [0.40, 0.125], // -45° CCW bringing L's right shoulder toward F!
            [0.48, 0.140], // F.L placed & L.L released
            [0.70, 0.620], // Core CCW spin with L.R-F.R overhead
            [0.90, 1.000], // -360° CCW complete
            [1.00, 1.000],
          ], 0.42);
        } else if (style === 'l_rt_pizza_half_to_shadow_rev') {
          // Smooth +180° CW half turn into Reverse Shadow across Beats 5.5-7.5!
          lProg = smoothstep(clamp((t - 0.22) / 0.60, 0, 1));
        } else if (style === 'l_lt_shadow_rev_180_to_open') {
          // Beat 5 (0..0.18): small forward-right rebound step (+12° CW check); Beats 5-6 (0.18..0.54): pivot -180° CCW so L lands facing F by Beat 6!
          lProg = evalSplineKeys(t, [
            [0.00,  0.000],
            [0.14, -0.065], // +12° CW rebound check on Beat 5 R forward-right step!
            [0.24,  0.060],
            [0.42,  0.720],
            [0.56,  1.000], // Already facing F on Beat 6 L step!
            [1.00,  1.000],
          ], 0.42);
        }
        const yaw = baseYawL + posYawL0 + lYaw0 + ((turns.L_deg * DEG) + (lYaw1 - lYaw0)) * lProg + extraSlideYawL;
        return dancerBasis([prepX + dirSign * (extraApproachL + closeShift * lCloseProg), 0, prepZ + dirSign * extraSideL], yaw);
      } else {
        const d1Eff = d1 + closeShift;
        const dist = d0 + (d1Eff - d0) * smoothstep(clamp((t - 0.08) / 0.76, 0, 1));
        let fProg = turns.F_deg !== 0 ? smoothstep(clamp((t - 0.16) / 0.64, 0, 1)) : pb;
        let extraYawF = 0;
        if ((style.startsWith('f_right_turn') || style === 'f_rt_shadow_rev_R') && turns.F_deg === 360) {
          // Analytic unimodal C2-continuous On2 spin curve (zero mid-spin velocity dip!):
          // Beat 1-2: opens smoothly to 2 o'clock prep (~38° CW by Beat 2 u=0.50);
          // Beat 2&-3-4: single bell-shaped spin peaking right on Beat 3 (u≈0.71) and gliding smoothly through Beat 4 suspension!
          const prepS = clamp((t - 0.12) / 0.42, 0, 1);
          const spinS = clamp((t - 0.46) / 0.50, 0, 1);
          const spinBell = 0.45 * smoother(spinS) + 0.55 * smoothstep(spinS);
          fProg = clamp(0.105 * smoother(prepS) + 0.895 * spinBell, 0, 1);
        } else if (style.startsWith('f_left_turn') && turns.F_deg === -360) {
          // Analytic C2 elastic check wind-up (+18° CW into L's Beat-2 forward block) -> progressive reaction push-off
          // -> unimodal bell peaking smoothly on Beat 3 (~631°/s, max |α| ~1,796°/s², zero mid-spin velocity dip!)
          const windS = clamp((t - 0.10) / 0.34, 0, 1);
          const spinS = clamp((t - 0.36) / 0.60, 0, 1);
          const spinBell = 0.55 * smoother(spinS) + 0.45 * smoothstep(spinS);
          fProg = clamp(-0.050 * smoother(windS) + 1.050 * spinBell, -0.08, 1);
        }
        const yaw = baseYawF + posYawF0 + fYaw0 + ((turns.F_deg * DEG) + (fYaw1 - fYaw0)) * fProg + extraYawF;
        return dancerBasis([dirSign * dist, 0, 0], yaw);
      }
    }
  };
}

// Deterministic per-combo foot carry-over cache so Step k+1 inherits exact Beat 2/6 trailing foot from Step k (0 jump, 0 4th step!)
