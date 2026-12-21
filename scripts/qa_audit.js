#!/usr/bin/env node
/**
 * Reusable 3D Salsa On2 Biomechanics & Kinematics QA Audit CLI.
 * Loads the pure headless engine directly from web/src/manifest.json + web/graph-data.json
 * (zero regex slicing, zero DOM dependencies).
 *
 * Usage:
 *   node scripts/qa_audit.js --scope pizza       # Fast 15-variant Pizza Hand audit
 *   node scripts/qa_audit.js --scope lrt         # 22 Leader Right/Left Turn + ballA drift audit
 *   node scripts/qa_audit.js --scope turns       # All 48 Right/Left Turn variants audit
 *   node scripts/qa_audit.js --scope combos      # All 12 Combos 0.000 cm seam audit
 *   node scripts/qa_audit.js --scope all         # Full pre-commit audit suite
 *   node scripts/qa_audit.js --move l_rt_pizza_RR [--n 100]
 *   node scripts/qa_audit.js --parity <golden.json>
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const REPO = path.resolve(__dirname, '..');
const WEB_DIR = path.join(REPO, 'web');
const SRC_DIR = path.join(WEB_DIR, 'src');
const GRAPH_DATA_PATH = path.join(WEB_DIR, 'graph-data.json');
const MANIFEST_PATH = path.join(SRC_DIR, 'manifest.json');

const PAL_DUMMY = {
  torso: '#000', head: '#000', upperArm: '#000', forearm: '#000',
  hand: '#000', joint: '#000', leg: '#000', shoeL: '#000', shoeR: '#000',
};

const PIZZA_STYLES = new Set([
  'l_right_turn_pizza_RR',
  'l_right_turn_pizza_LR',
  'l_right_turn_double_pizza_to_LL',
  'l_right_turn_pizza_slide',
  'l_rt_pizza_LL_shoulder_drop_RR',
  'l_rt_pizza_Lsh_to_free',
  'l_rt_pizza_half_to_shadow_rev',
  'l_lt_crossed_RR_over_LL_shoulder_slide',
]);

const TURN_FAMS = new Set([
  'follower_right_turn',
  'follower_left_turn',
  'leader_right_turn',
  'leader_left_turn',
]);

function loadHeadlessEngine() {
  const gdStr = fs.readFileSync(GRAPH_DATA_PATH, 'utf8');
  const GD = JSON.parse(gdStr);
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const chunks = ['var GRAPH_DATA = ' + gdStr + ';'];
  for (const rel of manifest.headless) {
    chunks.push(`// --- web/src/${rel} ---\n` + fs.readFileSync(path.join(SRC_DIR, rel), 'utf8'));
  }
  chunks.push('globalThis.__state = state;');

  const ctx = {
    console, Math, Set, Map, Array, Object, Number, String, Boolean, JSON, isNaN, isFinite,
  };
  vm.createContext(ctx);
  vm.runInContext(chunks.join('\n\n'), ctx);
  return { ctx, GD };
}

const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const distXZ = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const segDist = (a, b, p) => {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const t = Math.max(0, Math.min(1,
    (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / Math.max(1e-9, ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2])
  ));
  return Math.hypot(a[0] + ab[0] * t - p[0], a[1] + ab[1] * t - p[1], a[2] + ab[2] * t - p[2]);
};
const segSegDist = (p1, q1, p2, q2) => {
  const d1 = [q1[0] - p1[0], q1[1] - p1[1], q1[2] - p1[2]];
  const d2 = [q2[0] - p2[0], q2[1] - p2[1], q2[2] - p2[2]];
  const r  = [p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]];
  const a = d1[0] * d1[0] + d1[1] * d1[1] + d1[2] * d1[2];
  const e = d2[0] * d2[0] + d2[1] * d2[1] + d2[2] * d2[2];
  const f = d2[0] * r[0] + d2[1] * r[1] + d2[2] * r[2];
  let s = 0, t = 0;
  if (a <= 1e-12 && e <= 1e-12) return Math.hypot(r[0], r[1], r[2]);
  if (a <= 1e-12) { t = Math.max(0, Math.min(1, f / e)); }
  else {
    const c = d1[0] * r[0] + d1[1] * r[1] + d1[2] * r[2];
    if (e <= 1e-12) { s = Math.max(0, Math.min(1, -c / a)); }
    else {
      const b = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2];
      const denom = a * e - b * b;
      s = denom !== 0 ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.max(0, Math.min(1, -c / a)); }
      else if (t > 1) { t = 1; s = Math.max(0, Math.min(1, (b - c) / a)); }
    }
  }
  return Math.hypot(
    (p1[0] + d1[0] * s) - (p2[0] + d2[0] * t),
    (p1[1] + d1[1] * s) - (p2[1] + d2[1] * t),
    (p1[2] + d1[2] * s) - (p2[2] + d2[2] * t)
  );
};

function enumerateMoveVariants(ctx, GD, filterFn) {
  const out = [];
  for (const [mid, m] of Object.entries(GD.moves)) {
    if (!filterFn(mid, m)) continue;
    const pre = m.precondition || {};
    const positions = pre.positions || ['open'];
    const beats = pre.beats || [1];
    const reqHands = pre.hands || ['any'];
    const reqHighs = pre.hand_high || ['any'];
    const reqStances = pre.stances || ['neutral'];
    const seen = new Set();
    for (const pos of positions) {
      const posHands = ctx.getHandsForPosition(pos);
      const candHands = reqHands.includes('any') ? posHands : reqHands.filter(h => posHands.includes(h));
      for (const beat of beats) {
        for (const h of candHands) {
          const validHighs = ctx.validHighsForHand(h);
          const inHigh = reqHighs.includes('any')
            ? (validHighs.includes('none') ? 'none' : validHighs[0])
            : (reqHighs.find(x => validHighs.includes(x)) || 'none');
          const inPrep = reqStances.includes('any') ? 'neutral' : reqStances[0];
          const startSt = { position: pos, hands: h, hand_high: inHigh, stance_prep: inPrep, beat };
          if (!ctx.checkMovePrecondition(m, startSt).ok) continue;
          const endRes = ctx.getMoveEndHandOptions(m, startSt);
          const endBeat = ctx.getMoveEndBeat(m, beat);
          for (const opt of endRes.options.filter(o => o.ok)) {
            const hiRes = ctx.getMoveEndHighOptions(m, startSt, opt.position, opt.hand);
            const prepRes = ctx.getMoveEndPrepOptions(m, opt.position, endBeat, opt.hand);
            const endSt = {
              position: opt.position,
              hands: opt.hand,
              hand_high: hiRes.defaultHigh || 'none',
              stance_prep: m.end_pose?.default_prep || prepRes.defaultPrep || 'neutral',
              beat: endBeat,
            };
            const key = `${mid}|${startSt.position}|${startSt.hands}->${endSt.position}|${endSt.hands}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({ moveId: mid, style: m.motion?.style || 'basic', family: m.family, startSt, endSt });
          }
        }
      }
    }
  }
  return out;
}

function makeMoveEvaluator(ctx, GD, v) {
  const m = GD.moves[v.moveId];
  const tr = { moveId: v.moveId, startSt: v.startSt, endSt: v.endSt, leader567: null };
  return (u) => {
    const st = m.motion?.style || 'basic';
    if (st === 'open_slot_to_side_L_wrap_8beat') return ctx.evaluateFullBarOpenSlotToSideLWrap(u, v.startSt, v.endSt, false, tr, null);
    if (st === 'outside_turn_side_L_LL') return ctx.evaluateSideLOutsideTurnLL(u, v.startSt, v.endSt, false, tr, null);
    if (m.mid_state && m.motion?.full_bar) return ctx.evaluateFullBarInsideTurn(u, m, v.startSt, v.endSt, false, tr, null);
    return ctx.evaluateStandardMove3D(m, v.startSt, v.endSt, false, u, null, tr, null);
  };
}

function auditVariant(ctx, GD, v, N = 100) {
  const ev = makeMoveEvaluator(ctx, GD, v);
  const cacheKey = `${v.moveId}|${v.startSt.hands}|${v.endSt.hands}`;
  const m = {
    maxAboveSkull: -99, overSkullStart: null, overSkullEnd: null,
    minHeadL: 999, minHeadF: 999, minHeadAny: 999,
    minNeckL: 999, minChestL: 999,
    minLElbF: 999, minFElbL: 999,
    minOwnElbR: 999, minOwnElbL: 999,
    minDualL: 999, minBody: 999, minFDL: 999,
    maxElbS: 0, maxHJ: 0, maxArmR: 0, maxLegR: 0, maxOrb: 0,
    maxSpotDeg: 0, ballDriftMax: 0, endHoverB: 0,
  };
  let prevElb = null, prevH = null, ballRef = null;

  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const scRaw = ev(u);
    const p3 = ctx.computePhase3Dynamics(ev, u, scRaw, cacheKey);
    const sc = p3.sc;
    const gL = ctx.buildDancerGeometry(sc.L, 'L', sc.hands, sc.feetL, PAL_DUMMY, {
      armPoleOverrides: sc.armPoleOverrides, headYawOffset: sc.lHeadYawOff || 0, chestYawOffset: sc.lChestYawOff || 0, partnerPos: sc.F.pos, spinProg: sc.spinProgL || 0, dyn: p3.dynL,
    });
    const gF = ctx.buildDancerGeometry(sc.F, 'F', sc.hands, sc.feetF, PAL_DUMMY, {
      armPoleOverrides: sc.armPoleOverrides, headYawOffset: sc.fHeadYawOff || 0, chestYawOffset: sc.fChestYawOff || 0, partnerPos: sc.L.pos, spinProg: sc.spinProgF || 0, dyn: p3.dynF,
    });
    const jL = gL.joints, jF = gF.joints;
    const lHeadTop = jL.head[1] + 0.112;

    m.minBody = Math.min(m.minBody, distXZ(sc.L.pos, sc.F.pos) * 100);
    m.minFDL = Math.min(m.minFDL, distXZ(sc.feetL.L, sc.feetL.R) * 100);
    m.maxArmR = Math.max(m.maxArmR, gL.metrics.maxArmReach, gF.metrics.maxArmReach);
    m.maxLegR = Math.max(m.maxLegR, gL.metrics.maxLegReach, gF.metrics.maxLegReach);
    m.maxSpotDeg = Math.max(m.maxSpotDeg, Math.abs((sc.fHeadYawOff || 0) * 180 / Math.PI), Math.abs((sc.lHeadYawOff || 0) * 180 / Math.PI));

    // Track Right-foot ballA drift on Beat 5..8 (u >= 0.25)
    if (gL.footGeo?.R?.ball && u >= 0.25) {
      if (!ballRef) ballRef = gL.footGeo.R.ball;
      m.ballDriftMax = Math.max(m.ballDriftMax, distXZ(gL.footGeo.R.ball, ballRef) * 100);
    }
    if (i === N) m.endHoverB = (sc.feetL.liftL || 0) * 100;

    for (const hp of [jL.handL, jL.handR]) {
      const above = (hp[1] - lHeadTop) * 100;
      if (above > m.maxAboveSkull) m.maxAboveSkull = above;
      if (above > 0) {
        if (m.overSkullStart === null) m.overSkullStart = u;
        m.overSkullEnd = u;
      }
    }

    const armSegs = [
      ['L.Lu', jL.shL, jL.elbL], ['L.Lf', jL.elbL, jL.handL],
      ['L.Ru', jL.shR, jL.elbR], ['L.Rf', jL.elbR, jL.handR],
      ['F.Lu', jF.shL, jF.elbL], ['F.Lf', jF.elbL, jF.handL],
      ['F.Ru', jF.shR, jF.elbR], ['F.Rf', jF.elbR, jF.handR],
    ];
    for (const [nm, a, b] of armSegs) {
      const dHL = segDist(a, b, jL.head) * 100;
      const dHF = segDist(a, b, jF.head) * 100;
      m.minHeadL = Math.min(m.minHeadL, dHL);
      m.minHeadF = Math.min(m.minHeadF, dHF);
      m.minHeadAny = Math.min(m.minHeadAny, dHL, dHF);
      const dNL = Math.min(segSegDist(a, b, jL.chest, jL.neck), segSegDist(a, b, jL.neck, jL.head)) * 100;
      m.minNeckL = Math.min(m.minNeckL, dNL);
      if (nm.endsWith('f')) {
        m.minChestL = Math.min(m.minChestL, segSegDist(a, b, jL.waist, jL.chest) * 100);
      }
    }

    const fTorso = [[jF.pelvis, jF.waist], [jF.waist, jF.chest], [jF.chest, jF.neck], [jF.neck, jF.head]];
    for (const ep of [jL.elbL, jL.elbR]) {
      for (const [ta, tb] of fTorso) m.minLElbF = Math.min(m.minLElbF, segDist(ta, tb, ep) * 100);
    }
    const lTorso = [[jL.waist, jL.chest], [jL.chest, jL.neck], [jL.neck, jL.head]];
    for (const ep of [jF.elbL, jF.elbR]) {
      for (const [ta, tb] of lTorso) m.minFElbL = Math.min(m.minFElbL, segDist(ta, tb, ep) * 100);
    }

    if (jL.handR[1] > 1.62) {
      const d = (jL.elbR[0] - sc.L.pos[0]) * sc.L.right[0] + (jL.elbR[2] - sc.L.pos[2]) * sc.L.right[2];
      m.minOwnElbR = Math.min(m.minOwnElbR, d * 100);
    }
    if (jL.handL[1] > 1.62) {
      const d = -((jL.elbL[0] - sc.L.pos[0]) * sc.L.right[0] + (jL.elbL[2] - sc.L.pos[2]) * sc.L.right[2]);
      m.minOwnElbL = Math.min(m.minOwnElbL, d * 100);
    }

    m.minDualL = Math.min(m.minDualL, dist3(jL.handL, jL.handR) * 100);

    const hMap = { 'L.L': jL.handL, 'L.R': jL.handR, 'F.L': jF.handL, 'F.R': jF.handR };
    for (const hd of (sc.activeHolds || [])) {
      const pA = hMap[hd.pair[0]], pB = hMap[hd.pair[1]];
      if (pA && pB && hd.pos) {
        m.maxOrb = Math.max(m.maxOrb, dist3(hd.pos, pA) * 100, dist3(hd.pos, pB) * 100);
      }
    }

    const curElb = [jL.elbL, jL.elbR, jF.elbL, jF.elbR];
    const curH = [jL.handL, jL.handR, jF.handL, jF.handR];
    if (prevElb) {
      for (let k = 0; k < 4; k++) {
        m.maxElbS = Math.max(m.maxElbS, dist3(curElb[k], prevElb[k]) * N);
        m.maxHJ = Math.max(m.maxHJ, dist3(curH[k], prevH[k]) * 100);
      }
    }
    prevElb = curElb;
    prevH = curH;
  }
  return m;
}

function runPizzaScope(ctx, GD, N) {
  const variants = enumerateMoveVariants(ctx, GD, (_, mv) => PIZZA_STYLES.has(mv.motion?.style || ''));
  console.log(`\n=== Pizza Hand Audit (${variants.length} variants, N=${N}) ===`);
  let fails = 0;
  for (const v of variants) {
    const r = auditVariant(ctx, GD, v, N);
    const isOver = r.maxAboveSkull > 0;
    const ownMin = Math.min(r.minOwnElbR, r.minOwnElbL);
    const bad = (isOver && (r.maxAboveSkull > 11.0 || r.minHeadL < 15.8 || r.minNeckL < 15.0 || ownMin < 9.0))
      || r.minChestL < 14.5 || r.minHeadF < 14.6 || r.minLElbF < 17.5 || r.minFElbL < 18.0 || r.maxOrb >= 2.0 || r.maxArmR > 0.99;
    if (bad) fails++;
    const tag = `${v.moveId}[${v.startSt.hands}->${v.endSt.hands}]`.padEnd(50);
    const win = r.overSkullStart === null ? 'none      ' : `${r.overSkullStart.toFixed(2)}..${r.overSkullEnd.toFixed(2)}`;
    const ownStr = ownMin > 500 ? '  n/a' : `${ownMin.toFixed(1).padStart(5)}`;
    console.log(
      `${tag} | Peak:${r.maxAboveSkull.toFixed(1).padStart(5)} (${win}) | HeadL:${r.minHeadL.toFixed(1).padStart(4)} NeckL:${r.minNeckL.toFixed(1).padStart(4)} ChstL:${r.minChestL.toFixed(1).padStart(4)} HeadF:${r.minHeadF.toFixed(1).padStart(4)} | LElbF:${r.minLElbF.toFixed(1).padStart(4)} FElbL:${r.minFElbL.toFixed(1).padStart(4)} Own:${ownStr} | ElbS:${r.maxElbS.toFixed(1).padStart(4)} HJ:${r.maxHJ.toFixed(1)} Orb:${r.maxOrb.toFixed(1)} ${bad ? 'FAIL!' : 'OK'}`
    );
  }
  console.log(`Pizza Hand summary: ${variants.length - fails}/${variants.length} PASS`);
  return fails;
}

function runTurnsScope(ctx, GD, N, onlyLeader = false) {
  const variants = enumerateMoveVariants(ctx, GD, (_, mv) =>
    onlyLeader ? (mv.family === 'leader_right_turn' || mv.family === 'leader_left_turn') : TURN_FAMS.has(mv.family)
  );
  console.log(`\n=== ${onlyLeader ? 'Leader Turns' : 'All 48 Turns'} Audit (${variants.length} variants, N=${N}) ===`);
  for (const v of variants) {
    const r = auditVariant(ctx, GD, v, N);
    const tag = `${v.moveId}[${v.startSt.hands}->${v.endSt.hands}]`.padEnd(50);
    console.log(
      `${tag} | FD:${r.minFDL.toFixed(1).padStart(4)} Body:${r.minBody.toFixed(0).padStart(2)} | Head:${r.minHeadAny.toFixed(1).padStart(4)} FElbL:${r.minFElbL.toFixed(1).padStart(4)} LElbF:${r.minLElbF.toFixed(1).padStart(4)} | Orb:${r.maxOrb.toFixed(1).padStart(4)} ArmR:${r.maxArmR.toFixed(2)} LegR:${r.maxLegR.toFixed(2)} ElbS:${r.maxElbS.toFixed(1).padStart(4)} Spot:${r.maxSpotDeg.toFixed(0).padStart(2)}°`
    );
  }
  return 0;
}

function runCombosScope(ctx, GD) {
  console.log(`\n=== All ${Object.keys(GD.combos).length} Combos Seam Audit ===`);
  let fails = 0;
  for (const [cid, combo] of Object.entries(GD.combos)) {
    let maxSeamL = 0, maxSeamF = 0, maxSeamFt = 0;
    let maxVelJumpRaw = 0, maxVelJumpInert = 0, maxInertOrb = 0, maxInertLegR = 0;
    let prevEnd = null, prevEv = null, prevDur = 2.4, flipped = false;
    const bpmAudit = 100;
    const du = 0.008;
    const vel3 = (a, b, dt) => [(b[0] - a[0]) / dt, (b[1] - a[1]) / dt, (b[2] - a[2]) / dt];
    const vDiff = (va, vb) => Math.hypot(va[0] - vb[0], va[1] - vb[1], va[2] - vb[2]);
    for (let si = 0; si < combo.steps.length; si++) {
      ctx.__state.mode3d = 'combo';
      ctx.__state.activeComboId = cid;
      ctx.__state.comboStepIdx = si;
      ctx.__state.slotFlipped = flipped;
      const curBuild = ctx.buildComboStepEvaluator(cid, si);
      const curDur = ((curBuild?.beats || 4) * 60) / bpmAudit;
      const ev = curBuild ? curBuild.evalFn : (u => ctx.evaluateScene3D(u));
      const s0 = ctx.computePhase3Dynamics(ev, 0, ev(0), `${cid}#${si}`).sc;
      const s1 = ctx.computePhase3Dynamics(ev, 1, ev(1), `${cid}#${si}`).sc;
      if (prevEnd && prevEv) {
        maxSeamL = Math.max(maxSeamL, distXZ(prevEnd.L.pos, s0.L.pos) * 100);
        maxSeamF = Math.max(maxSeamF, distXZ(prevEnd.F.pos, s0.F.pos) * 100);
        maxSeamFt = Math.max(
          maxSeamFt,
          distXZ(prevEnd.feetL.L, s0.feetL.L) * 100, distXZ(prevEnd.feetL.R, s0.feetL.R) * 100,
          distXZ(prevEnd.feetF.L, s0.feetF.L) * 100, distXZ(prevEnd.feetF.R, s0.feetF.R) * 100
        );
        // Phase 4A Velocity Continuity: compare raw seam velocity jump vs. inertialized seam velocity jump (m/s)
        const seam = ctx.computeComboSeamOffset(prevEv, ev, prevDur, curDur, `${cid}|${si}|${bpmAudit}`);
        const pPrev0 = prevEv(1 - du), pPrev1 = prevEv(1.0);
        const pNext0 = ev(0.0), pNext1 = ev(du);
        const iNext0 = ctx.applySceneInertialization(pNext0, seam, 0.0, curDur);
        const iNext1 = ctx.applySceneInertialization(pNext1, seam, du, curDur);
        const dtP = du * prevDur, dtN = du * curDur;
        for (const k of ['L.L', 'L.R', 'F.L', 'F.R']) {
          const vP = vel3(pPrev0.hands[k], pPrev1.hands[k], dtP);
          const vNRaw = vel3(pNext0.hands[k], pNext1.hands[k], dtN);
          const vNInert = vel3(iNext0.hands[k], iNext1.hands[k], dtN);
          maxVelJumpRaw = Math.max(maxVelJumpRaw, vDiff(vP, vNRaw));
          maxVelJumpInert = Math.max(maxVelJumpInert, vDiff(vP, vNInert));
        }
        // Verify inertialized activeHolds Orb gap (<2cm) & LegR (<=0.996) over decay window
        for (const uu of [0.0, 0.04, 0.10, 0.20]) {
          const scI = ctx.applySceneInertialization(ev(uu), seam, uu, curDur);
          for (const h of (scI.activeHolds || [])) {
            const pa = scI.hands[h.pair[0]], pb = scI.hands[h.pair[1]];
            if (pa && pb) maxInertOrb = Math.max(maxInertOrb, Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]) * 100);
          }
          const gL = ctx.buildDancerGeometry(scI.L, 'L', scI.hands, scI.feetL, PAL_DUMMY, { partnerPos: scI.F.pos });
          const gF = ctx.buildDancerGeometry(scI.F, 'F', scI.hands, scI.feetF, PAL_DUMMY, { partnerPos: scI.L.pos });
          maxInertLegR = Math.max(maxInertLegR, gL.metrics.maxLegReach, gF.metrics.maxLegReach);
        }
      }
      prevEnd = s1;
      prevEv = ev;
      prevDur = curDur;
      const mv = GD.moves[combo.steps[si].move];
      if (mv?.motion?.travel === 'cbl_right' || mv?.motion?.travel === 'cbl_left_apache') flipped = !flipped;
    }
    const bad = maxSeamL > 0.01 || maxSeamF > 0.01 || maxSeamFt > 0.01 || maxInertOrb > 2.0 || maxInertLegR > 0.996;
    if (bad) fails++;
    console.log(`${cid.padEnd(20)} | SeamL:${maxSeamL.toFixed(3)}cm F:${maxSeamF.toFixed(3)}cm Ft:${maxSeamFt.toFixed(3)}cm | VelJump:${maxVelJumpRaw.toFixed(2)}->${maxVelJumpInert.toFixed(2)}m/s | Orb:${maxInertOrb.toFixed(1)}cm LegR:${maxInertLegR.toFixed(2)} ${bad ? 'FAIL!' : 'OK'}`);
  }
  console.log(`Combos seam summary: ${Object.keys(GD.combos).length - fails}/${Object.keys(GD.combos).length} PASS`);
  return fails;
}

function runParityCheck(ctx, GD, goldenPath) {
  const golden = JSON.parse(fs.readFileSync(goldenPath, 'utf8'));
  const sampleFrame = (sc, dynL, dynF) => {
    const gL = ctx.buildDancerGeometry(sc.L, 'L', sc.hands, sc.feetL, PAL_DUMMY, {
      armPoleOverrides: sc.armPoleOverrides, headYawOffset: sc.lHeadYawOff || 0, chestYawOffset: sc.lChestYawOff || 0, partnerPos: sc.F.pos, spinProg: sc.spinProgL || 0, dyn: dynL,
    });
    const gF = ctx.buildDancerGeometry(sc.F, 'F', sc.hands, sc.feetF, PAL_DUMMY, {
      armPoleOverrides: sc.armPoleOverrides, headYawOffset: sc.fHeadYawOff || 0, chestYawOffset: sc.fChestYawOff || 0, partnerPos: sc.L.pos, spinProg: sc.spinProgF || 0, dyn: dynF,
    });
    const pick = j => [j.pelvis, j.waist, j.chest, j.neck, j.head, j.shL, j.shR, j.elbL, j.elbR, j.handL, j.handR, j.kneeL, j.kneeR, j.ankleL, j.ankleR].flat();
    return [...pick(gL.joints), ...pick(gF.joints), ...(gL.com || [0, 0, 0]), ...(gF.com || [0, 0, 0]), ...(gL.zmp || [0, 0, 0]), ...(gF.zmp || [0, 0, 0])];
  };

  let maxDiffMm = 0, worstInfo = '', checkedFrames = 0;
  for (const [mid, m] of Object.entries(GD.moves)) {
    const isTurn = TURN_FAMS.has(m.family);
    const cases = isTurn
      ? enumerateMoveVariants(ctx, GD, id => id === mid).map(v => ({ k: `${v.startSt.position}|${v.startSt.hands}->${v.endSt.position}|${v.endSt.hands}`, s0: v.startSt, s1: v.endSt }))
      : [(() => { const c = ctx.buildCanonicalStateForMove(mid); return { k: `${c.startSt.position}|${c.startSt.hands}->${c.endSt.position}|${c.endSt.hands}`, s0: c.startSt, s1: c.endSt }; })()];
    const us = isTurn ? [0, 0.1, 0.25, 0.4, 0.5, 0.62, 0.75, 0.85, 0.95, 1.0] : [0, 0.25, 0.5, 0.75, 1.0];
    for (const cs of cases) {
      const key = `${mid}::${cs.k}`;
      const expected = golden.moves[key];
      if (!expected) throw new Error(`Missing golden key: ${key}`);
      const ev = makeMoveEvaluator(ctx, GD, { moveId: mid, startSt: cs.s0, endSt: cs.s1 });
      us.forEach((u, idx) => {
        const p3 = ctx.computePhase3Dynamics(ev, u, ev(u), key);
        const actual = sampleFrame(p3.sc, p3.dynL, p3.dynF);
        checkedFrames++;
        for (let k = 0; k < actual.length; k++) {
          const dMm = Math.abs(actual[k] - expected[idx][k]) * 1000;
          if (dMm > maxDiffMm) { maxDiffMm = dMm; worstInfo = `${key}@u=${u} idx=${k}`; }
        }
      });
    }
  }
  for (const [cid, combo] of Object.entries(GD.combos)) {
    const expected = golden.combos[cid];
    let fIdx = 0;
    for (let si = 0; si < combo.steps.length; si++) {
      ctx.__state.mode3d = 'combo';
      ctx.__state.activeComboId = cid;
      ctx.__state.comboStepIdx = si;
      ctx.__state.slotFlipped = !!combo.steps[si].slot_flipped;
      const ev = u => ctx.evaluateScene3D(u);
      for (const u of [0, 0.35, 0.7, 1.0]) {
        const p3 = ctx.computePhase3Dynamics(ev, u, ev(u), `${cid}#${si}`);
        const actual = sampleFrame(p3.sc, p3.dynL, p3.dynF);
        checkedFrames++;
        for (let k = 0; k < actual.length; k++) {
          const dMm = Math.abs(actual[k] - expected[fIdx][k]) * 1000;
          if (dMm > maxDiffMm) { maxDiffMm = dMm; worstInfo = `combo:${cid}#${si}@u=${u} idx=${k}`; }
        }
        fIdx++;
      }
    }
  }
  console.log(`\n=== Exact Golden Parity Check ===`);
  console.log(`Checked ${checkedFrames} frames (84 move variants + 12 combos)`);
  console.log(`maxDiff = ${maxDiffMm.toFixed(6)} mm ${worstInfo ? '(' + worstInfo + ')' : ''}`);
  return maxDiffMm > 0.0001 ? 1 : 0;
}

function scoreVariantHealth(r) {
  const pHead = Math.max(0, 14.6 - r.minHeadAny) * 3.0;
  const pTorso = Math.max(0, 14.0 - r.minChestL) * 1.6 + Math.max(0, 14.5 - r.minNeckL) * 1.2 + Math.max(0, 36.0 - r.minBody) * 2.2;
  const pCollision = Math.min(35, pHead + pTorso);
  const pSmooth = Math.min(25, Math.max(0, r.maxHJ - 10.0) * 1.5 + Math.max(0, r.maxElbS - 22.0) * 0.55);
  const pOrb = Math.min(20, Math.max(0, r.maxOrb - 2.0) * 1.4);
  const pElb = Math.min(15, Math.max(0, 16.5 - r.minFElbL) * 1.3 + Math.max(0, 16.5 - r.minLElbF) * 1.3);
  const pReach = Math.min(5, (r.maxArmR > 0.99 ? (r.maxArmR - 0.99) * 100 : 0) + (r.maxLegR > 0.996 ? 3 : 0));
  return {
    score: Math.max(0, 100 - (pCollision + pSmooth + pOrb + pElb + pReach)),
    pCollision, pSmooth, pOrb, pElb, pReach,
  };
}

function runHealthScope(ctx, GD, N = 50, famFilter = null) {
  const famMap = {};
  let totalVars = 0;
  for (const [mid, mv] of Object.entries(GD.moves)) {
    if (famFilter && mv.family !== famFilter) continue;
    let vs = enumerateMoveVariants(ctx, GD, id => id === mid);
    if (!vs.length) {
      const c = ctx.buildCanonicalStateForMove(mid);
      if (c) vs = [{ moveId: mid, style: mv.motion?.style || 'basic', family: mv.family, startSt: c.startSt, endSt: c.endSt }];
    }
    if (!famMap[mv.family]) famMap[mv.family] = { moves: new Set(), variants: [] };
    famMap[mv.family].moves.add(mid);
    for (const v of vs) {
      totalVars++;
      const r = auditVariant(ctx, GD, v, N);
      const sc = scoreVariantHealth(r);
      famMap[mv.family].variants.push({ id: `${mid}[${v.startSt.hands}->${v.endSt.hands}]`, ...sc, r });
    }
  }
  console.log(`\n=== Full-Repo Motion Health Radar (${totalVars} variants, N=${N}${famFilter ? ', family=' + famFilter : ''}) ===`);
  const rows = Object.entries(famMap).map(([fam, info]) => {
    const arr = info.variants;
    const avg = arr.reduce((s, x) => s + x.score, 0) / arr.length;
    const minItem = arr.reduce((a, b) => a.score < b.score ? a : b);
    const pass85 = arr.filter(x => x.score >= 85).length;
    const avgH = arr.reduce((s, x) => s + x.r.minHeadAny, 0) / arr.length;
    const avgB = arr.reduce((s, x) => s + x.r.minBody, 0) / arr.length;
    const avgHJ = arr.reduce((s, x) => s + x.r.maxHJ, 0) / arr.length;
    const avgO = arr.reduce((s, x) => s + x.r.maxOrb, 0) / arr.length;
    const avgE = arr.reduce((s, x) => s + x.r.maxElbS, 0) / arr.length;
    return { fam, moves: info.moves.size, vars: arr.length, avg, min: minItem.score, worstId: minItem.id, pass85, avgH, avgB, avgHJ, avgO, avgE };
  }).sort((a, b) => b.avg - a.avg);

  let weightedSum = 0, weightedN = 0;
  for (const r of rows) {
    weightedSum += r.avg * r.vars;
    weightedN += r.vars;
    console.log(
      `${r.fam.padEnd(21)} | ${String(r.moves).padStart(2)}m/${String(r.vars).padStart(3)}v | ` +
      `Avg:${r.avg.toFixed(1).padStart(5)} Min:${r.min.toFixed(1).padStart(5)} (>=85:${String(r.pass85).padStart(3)}/${String(r.vars).padEnd(3)}) | ` +
      `Head:${r.avgH.toFixed(1).padStart(4)} Body:${r.avgB.toFixed(0).padStart(2)} HJ:${r.avgHJ.toFixed(1).padStart(4)} Orb:${r.avgO.toFixed(1).padStart(4)} ElbS:${r.avgE.toFixed(1).padStart(4)} | worst:${r.worstId}`
    );
  }
  console.log(`Overall Weighted Health: ${(weightedSum / Math.max(1, weightedN)).toFixed(1)} / 100 (${totalVars} variants)`);
  if (famFilter && famMap[famFilter]) {
    console.log(`\nDetailed ${famFilter} breakdown (sorted worst first):`);
    famMap[famFilter].variants.sort((a, b) => a.score - b.score).slice(0, 20).forEach(x => {
      console.log(`  ${x.score.toFixed(1).padStart(5)} | ${x.id.padEnd(50)} | Head:${x.r.minHeadAny.toFixed(1)} Body:${x.r.minBody.toFixed(0)} ChstL:${x.r.minChestL.toFixed(1)} HJ:${x.r.maxHJ.toFixed(1)} Orb:${x.r.maxOrb.toFixed(1)} ElbS:${x.r.maxElbS.toFixed(1)} FElbL:${x.r.minFElbL.toFixed(1)} LElbF:${x.r.minLElbF.toFixed(1)}`);
    });
  }
  return 0;
}

function main() {
  const args = process.argv.slice(2);
  let scope = 'pizza', moveId = null, parityPath = null, famFilter = null, N = 100;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--scope' && args[i + 1]) scope = args[++i];
    else if (args[i] === '--move' && args[i + 1]) { moveId = args[++i]; scope = 'move'; }
    else if (args[i] === '--family' && args[i + 1]) { famFilter = args[++i]; scope = 'health'; }
    else if (args[i] === '--parity' && args[i + 1]) { parityPath = args[++i]; scope = 'parity'; }
    else if (args[i] === '--n' && args[i + 1]) N = Number(args[++i]) || 100;
  }

  const { ctx, GD } = loadHeadlessEngine();
  let fails = 0;
  if (scope === 'parity') {
    fails += runParityCheck(ctx, GD, parityPath);
  } else if (scope === 'health') {
    fails += runHealthScope(ctx, GD, args.includes('--n') ? N : 50, famFilter);
  } else if (scope === 'move') {
    const variants = enumerateMoveVariants(ctx, GD, id => id === moveId);
    if (!variants.length) { console.error(`Unknown moveId: ${moveId}`); process.exit(1); }
    console.log(`\n=== Single-Move Audit: ${moveId} (${variants.length} variants, N=${N}) ===`);
    for (const v of variants) {
      const r = auditVariant(ctx, GD, v, N);
      console.log(`${v.moveId}[${v.startSt.hands}->${v.endSt.hands}] | Peak:${r.maxAboveSkull.toFixed(1)} FD:${r.minFDL.toFixed(1)} Body:${r.minBody.toFixed(0)} HeadL:${r.minHeadL.toFixed(1)} NeckL:${r.minNeckL.toFixed(1)} ChstL:${r.minChestL.toFixed(1)} HeadF:${r.minHeadF.toFixed(1)} LElbF:${r.minLElbF.toFixed(1)} FElbL:${r.minFElbL.toFixed(1)} ElbS:${r.maxElbS.toFixed(1)} HJ:${r.maxHJ.toFixed(1)} Orb:${r.maxOrb.toFixed(1)} ArmR:${r.maxArmR.toFixed(2)}`);
    }
  } else if (scope === 'pizza') {
    fails += runPizzaScope(ctx, GD, N);
  } else if (scope === 'lrt') {
    fails += runTurnsScope(ctx, GD, N, true);
  } else if (scope === 'turns') {
    fails += runTurnsScope(ctx, GD, N, false);
  } else if (scope === 'combos') {
    fails += runCombosScope(ctx, GD);
  } else if (scope === 'all') {
    fails += runPizzaScope(ctx, GD, N);
    fails += runTurnsScope(ctx, GD, N, false);
    fails += runCombosScope(ctx, GD);
  } else {
    console.error(`Unknown scope: ${scope}`);
    process.exit(1);
  }
  process.exit(fails > 0 ? 1 : 0);
}

main();
