#!/usr/bin/env node
/**
 * Salsa On2 3D Motion Evaluation Tool (6-Axis Biomechanical Diagnostics)
 *
 * Canonical implementation of `docs/motion-evaluation-metrics.md`.
 * Evaluates Leader (L) and Follower (F) independently at N=100 (Δu=0.01) across:
 *   1. handSelf    — Self upper-body clipping (head/neck/upper-chest vs waist-graze tiers)
 *   2. footSelf    — Self lower-body clipping & leg tangling (thigh/mid-shin/crossing vs foot-brush tiers)
 *   3. handNat     — Upper-limb ergonomics, facing-aware shoulder inward/back & behind-back elbow fold
 *   4. footNat     — Lower-limb joint ROM (hip, knee, ankle 3D sole angle, foot twist, skating)
 *   5. partnerClip — Inter-dancer capsule collision (calibrated to real physical limb/torso radii)
 *   6. jit         — Velocity-aware 2nd-order snap & single-frame teleport detection
 *
 * Usage:
 *   node scripts/eval_motion_metrics.js --scope all
 *   node scripts/eval_motion_metrics.js --move f_rt_shadow_rev_R
 *   node scripts/eval_motion_metrics.js --family follower_right_turn
 *   node scripts/eval_motion_metrics.js --scope all --diff ef86e93
 *   node scripts/eval_motion_metrics.js --scope all --json /tmp/metrics.json
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execSync } = require('child_process');

const REPO_ROOT = path.resolve(__dirname, '..');
const PAL_DUMMY = { skin: '', torso: '', limb: '', head: '', pants: '', accent: '' };

const AXES = ['handSelf', 'footSelf', 'handNat', 'footNat', 'partnerClip', 'jit', 'balance'];
const AXIS_LABELS = {
  handSelf: '1.手自穿模',
  footSelf: '2.腳自穿模',
  handNat: '3.手自然度',
  footNat: '4.腳自然度',
  partnerClip: '5.雙人碰撞',
  jit: '6.閃爍跳針',
  balance: '7.重心平衡',
};

// 72 Canonical Culprit Body-Part Definitions (ID -> [label, format])
const PART_DEFS = [
  ['正常無異常', 'none'],            // 0
  // --- 0: handSelf ---
  ['左臂穿自己頭', 'cm02'],          // 1
  ['右臂穿自己頭', 'cm02'],          // 2
  ['左前臂穿自己胸/頸', 'cm02'],     // 3
  ['右前臂穿自己胸/頸', 'cm02'],     // 4
  ['自己左右前臂互穿', 'cm02'],      // 5
  ['左手肘穿自己軀幹', 'cm02'],      // 6
  ['右手肘穿自己軀幹', 'cm02'],      // 7
  // --- 1: footSelf ---
  ['自己左右小腿穿模', 'cm02'],      // 8
  ['自己左右腳掌穿模', 'cm02'],      // 9
  ['左小腿↔右腳掌穿模', 'cm02'],     // 10
  ['右小腿↔左腳掌穿模', 'cm02'],     // 11
  ['右腳反穿左腳打結', 'neg05'],     // 12
  // --- 2: handNat ---
  ['左臂超伸拉扯', 'reach'],         // 13
  ['右臂超伸拉扯', 'reach'],         // 14
  ['左手牽手光球脫離', 'cm02'],      // 15
  ['右手牽手光球脫離', 'cm02'],      // 16
  ['左手肘極端死折', 'deg'],         // 17
  ['右手肘極端死折', 'deg'],         // 18
  // --- 3: footNat ---
  ['左腳踩地滑步', 'slip'],          // 19
  ['右腳踩地滑步', 'slip'],          // 20
  ['左腳踝過度扭轉', 'deg'],         // 21
  ['右腳踝過度扭轉', 'deg'],         // 22
  ['雙腳跨步過大', 'cm05'],          // 23
  ['左腿過度拉直', 'reach'],         // 24
  ['右腿過度拉直', 'reach'],         // 25
  ['左膝蓋過度下蹲', 'deg'],         // 26
  ['右膝蓋過度下蹲', 'deg'],         // 27
  // --- 4: partnerClip ---
  ['左臂掃到舞伴頭', 'cm02'],        // 28
  ['右臂掃到舞伴頭', 'cm02'],        // 29
  ['左前臂穿舞伴胸/頸', 'cm02'],     // 30
  ['右前臂穿舞伴胸/頸', 'cm02'],     // 31
  ['左手肘頂舞伴軀幹', 'cm02'],      // 32
  ['右手肘頂舞伴軀幹', 'cm02'],      // 33
  ['男女軀幹過近對撞', 'cm02'],      // 34
  ['腿/腳與舞伴碰撞', 'cm02'],       // 35
  ['非牽手手臂與舞伴互穿', 'cm02'],  // 36
  // --- 5: jitter ---
  ['左手肘翻轉跳針', 'snap'],        // 37
  ['右手肘翻轉跳針', 'snap'],        // 38
  ['左手掌抖動/跳針', 'snap'],       // 39
  ['右手掌抖動/跳針', 'snap'],       // 40
  ['左手掌單幀瞬移', 'snap'],        // 41
  ['右手掌單幀瞬移', 'snap'],        // 42
  ['左腳踝單幀瞬移', 'snap'],        // 43
  ['右腳踝單幀瞬移', 'snap'],        // 44
  ['左膝蓋翻轉跳針', 'snap'],        // 45
  ['右膝蓋翻轉跳針', 'snap'],        // 46
  // --- Anatomical Joint ROMs ---
  ['左肩過度後伸反折', 'deg'],       // 47 (handNat)
  ['右肩過度後伸反折', 'deg'],       // 48 (handNat)
  ['左髖關節過度後伸', 'deg'],       // 49 (footNat)
  ['右髖關節過度後伸', 'deg'],       // 50 (footNat)
  ['左髖關節過度內拉', 'deg'],       // 51 (footNat)
  ['右髖關節過度內拉', 'deg'],       // 52 (footNat)
  ['左髖關節過度側劈', 'deg'],       // 53 (footNat)
  ['右髖關節過度側劈', 'deg'],       // 54 (footNat)
  ['左腳踝小腿腳掌過折', 'deg'],     // 55 (footNat)
  ['右腳踝小腿腳掌過折', 'deg'],     // 56 (footNat)
  // --- Calibrated Precision Diagnostics ---
  ['左大臂穿自己頸/胸', 'cm02'],     // 57 (handSelf)
  ['右大臂穿自己頸/胸', 'cm02'],     // 58 (handSelf)
  ['自己左右大腿穿模', 'cm02'],      // 59 (footSelf)
  ['左肩向內折入軀幹', 'deg'],       // 60 (handNat)
  ['右肩向內折入軀幹', 'deg'],       // 61 (handNat)
  ['左臂朝背後反折', 'pct'],         // 62 (handNat)
  ['右臂朝背後反折', 'pct'],         // 63 (handNat)
  ['左前臂擦碰自己腰側', 'cm02'],    // 64 (handSelf)
  ['右前臂擦碰自己腰側', 'cm02'],    // 65 (handSelf)
  // --- Wide 3D Torso Volume & Balance / Posture ---
  ['左臂穿過自己腰腹', 'cm02'],      // 66 (handSelf)
  ['右臂穿過自己腰腹', 'cm02'],      // 67 (handSelf)
  ['左臂穿過舞伴腰腹', 'cm02'],      // 68 (partnerClip)
  ['右臂穿過舞伴腰腹', 'cm02'],      // 69 (partnerClip)
  ['軀幹過度歪斜/前傾', 'deg'],      // 70 (balance)
  ['重心偏離支撐腳失衡', 'cm02'],    // 71 (balance)
];

function encodeRaw(val, fmt) {
  if (fmt === 'cm02') return Math.max(0, Math.min(255, Math.round(val / 0.2)));
  if (fmt === 'cm05') return Math.max(0, Math.min(255, Math.round(val / 0.5)));
  if (fmt === 'neg05') return Math.max(0, Math.min(255, Math.round(Math.max(0, -val) / 0.5)));
  if (fmt === 'deg') return Math.max(0, Math.min(255, Math.round(val)));
  if (fmt === 'pct') return Math.max(0, Math.min(255, Math.round(val)));
  if (fmt === 'slip') return Math.max(0, Math.min(255, Math.round(val)));
  if (fmt === 'reach') return Math.max(0, Math.min(255, Math.round((val - 0.70) / 0.002)));
  if (fmt === 'snap') return Math.max(0, Math.min(255, Math.round(val / 0.1)));
  return 0;
}

function formatPartShort(pid, val) {
  const [name, fmt] = PART_DEFS[pid] || ['正常', 'none'];
  if (fmt === 'cm02' || fmt === 'cm05') return `${name} ${val.toFixed(1)}cm`;
  if (fmt === 'neg05') return `${name} ${val.toFixed(0)}cm`;
  if (fmt === 'deg') return `${name} ${Math.round(val)}°`;
  if (fmt === 'pct') return `${name} ${Math.round(val)}%`;
  if (fmt === 'slip') return `${name} ${Math.round(val)}cm/拍`;
  if (fmt === 'reach') return `${name} ${val.toFixed(2)}`;
  if (fmt === 'snap') return `${name} ${val.toFixed(1)}cm`;
  return name;
}

function loadEngineFromHead(rootDir = REPO_ROOT) {
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'web/src/manifest.json'), 'utf8'));
  const GD = JSON.parse(fs.readFileSync(path.join(rootDir, 'web/graph-data.json'), 'utf8'));
  const ctx = { console, Math, Float64Array, Int32Array, Map, Set, Array, Object, Number, String, Boolean, JSON };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.GRAPH_DATA = GD;
  for (const f of manifest.headless) {
    vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'web/src', f), 'utf8'), ctx, { filename: 'HEAD/' + f });
  }
  return { ctx, GD };
}

function loadEngineFromRef(ref, rootDir = REPO_ROOT) {
  const execOpts = { cwd: rootDir, encoding: 'utf8', maxBuffer: 25 * 1024 * 1024 };
  const manifest = JSON.parse(execSync(`git show ${ref}:web/src/manifest.json`, execOpts));
  const GD = JSON.parse(execSync(`git show ${ref}:web/graph-data.json`, execOpts));
  const ctx = { console, Math, Float64Array, Int32Array, Map, Set, Array, Object, Number, String, Boolean, JSON };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.GRAPH_DATA = GD;
  for (const f of manifest.headless) {
    const code = execSync(`git show ${ref}:web/src/${f}`, execOpts);
    vm.runInNewContext(code, ctx, { filename: `${ref}/${f}` });
  }
  return { ctx, GD };
}

// Vector & geometry helpers
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len3 = (a) => Math.hypot(a[0], a[1], a[2]);
const norm3 = (a) => { const l = len3(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const distXZ = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ramp = (val, good, bad) => (
  bad > good ? clamp01((val - good) / (bad - good)) * 100 : clamp01((good - val) / (good - bad)) * 100
);

function segPtDist(a, b, p) {
  const ab = sub(b, a);
  const ab2 = dot(ab, ab);
  const t = ab2 < 1e-8 ? 0 : clamp01(dot(sub(p, a), ab) / ab2);
  return Math.hypot(a[0] + ab[0] * t - p[0], a[1] + ab[1] * t - p[1], a[2] + ab[2] * t - p[2]);
}

function segSegDist(a, b, c, d) {
  const u = sub(b, a), v = sub(d, c), w = sub(a, c);
  const A = dot(u, u), B = dot(u, v), C = dot(v, v), D = dot(u, w), E = dot(v, w);
  const denom = A * C - B * B;
  let sN, sD = denom, tN, tD = denom;
  if (denom < 1e-8) { sN = 0; sD = 1; tN = E; tD = C; }
  else {
    sN = (B * E - C * D); tN = (A * E - B * D);
    if (sN < 0) { sN = 0; tN = E; tD = C; }
    else if (sN > sD) { sN = sD; tN = E + B; tD = C; }
  }
  if (tN < 0) {
    tN = 0;
    if (-D < 0) sN = 0;
    else if (-D > A) sN = sD;
    else { sN = -D; sD = A; }
  } else if (tN > tD) {
    tN = tD;
    if ((-D + B) < 0) sN = 0;
    else if ((-D + B) > A) sN = sD;
    else { sN = (-D + B); sD = A; }
  }
  const sc = Math.abs(sN) < 1e-8 ? 0 : sN / sD;
  const tc = Math.abs(tN) < 1e-8 ? 0 : tN / tD;
  return Math.hypot(w[0] + sc * u[0] - tc * v[0], w[1] + sc * u[1] - tc * v[1], w[2] + sc * u[2] - tc * v[2]);
}

function ptSegDistXZ(p, a, b) {
  const abx = b[0] - a[0], abz = b[2] - a[2];
  const l2 = abx * abx + abz * abz;
  let t = 0;
  if (l2 > 1e-8) t = Math.max(0, Math.min(1, ((p[0] - a[0]) * abx + (p[2] - a[2]) * abz) / l2));
  return Math.hypot(p[0] - (a[0] + t * abx), p[2] - (a[2] + t * abz));
}

/**
 * Wide 3D anatomical torso ellipsoid clearance (cm, normalized so 10.0 = skin boundary).
 * Eliminates blind spot where an arm slices horizontally through the lateral belly/flank
 * outside a narrow spine-center circle.
 */
function segTorsoVolCm(p1, p2, tj, sMin = 0.0) {
  const up = sub(tj.chest, tj.pelvis);
  const torsoH = len3(up);
  if (torsoH < 0.05) return 99;
  const uU = [up[0] / torsoH, up[1] / torsoH, up[2] / torsoH];
  const shV = sub(tj.shR, tj.shL);
  const shU = dot(shV, uU);
  const rRaw = [shV[0] - shU * uU[0], shV[1] - shU * uU[1], shV[2] - shU * uU[2]];
  const rL = len3(rRaw);
  if (rL < 0.05) return 99;
  const uR = [rRaw[0] / rL, rRaw[1] / rL, rRaw[2] / rL];
  const uF = [
    uU[1] * uR[2] - uU[2] * uR[1],
    uU[2] * uR[0] - uU[0] * uR[2],
    uU[0] * uR[1] - uU[1] * uR[0],
  ];
  const hipHW = Math.max(0.095, 0.5 * dist3(tj.hipL, tj.hipR));
  const shHW = Math.max(0.140, 0.5 * dist3(tj.shL, tj.shR));
  let best = 99;
  const STEPS = 10;
  for (let k = 0; k <= STEPS; k++) {
    const s = sMin + (1 - sMin) * (k / STEPS);
    const px = p1[0] + s * (p2[0] - p1[0]) - tj.pelvis[0];
    const py = p1[1] + s * (p2[1] - p1[1]) - tj.pelvis[1];
    const pz = p1[2] + s * (p2[2] - p1[2]) - tj.pelvis[2];
    const h = px * uU[0] + py * uU[1] + pz * uU[2];
    const hf = h / torsoH;
    if (hf < -0.05 || hf > 1.03) continue;
    const hClamped = Math.max(0, Math.min(1, hf));
    const lat = px * uR[0] + py * uR[1] + pz * uR[2];
    const fwd = px * uF[0] + py * uF[1] + pz * uF[2];
    const halfW = hipHW * 1.02 + (shHW * 0.84 - hipHW * 1.02) * hClamped;
    const halfD = 0.088 + 0.010 * hClamped;
    const eR = Math.hypot(lat / halfW, fwd / halfD);
    // Normalize so 10.0 cm = touching anatomical torso surface, < 10.0 = arm centerline inside torso volume
    const effCm = eR * 10.0;
    if (effCm < best) best = effCm;
  }
  return best;
}

function angleDeg(a, b, c) {
  const u = sub(a, b), v = sub(c, b);
  const lu = len3(u), lv = len3(v);
  if (lu < 1e-6 || lv < 1e-6) return 90;
  return Math.acos(Math.max(-1, Math.min(1, dot(u, v) / (lu * lv)))) * 180 / Math.PI;
}

function wrapAngleDeg(rad) {
  let d = (rad * 180 / Math.PI) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

function pickMax(items) {
  let best = { sev: 0, pid: 0, val: 0 };
  for (const it of items) {
    if (it.sev > best.sev) best = it;
  }
  if (best.sev < 0.5) return { sev: 0, pid: 0, raw: 0, val: 0 };
  return { sev: best.sev, pid: best.pid, raw: encodeRaw(best.val, PART_DEFS[best.pid][1]), val: best.val };
}

function getCanonicalMoveSpec(ctx, GD, moveId) {
  const m = GD.moves[moveId];
  if (!m) return null;
  if (typeof ctx.buildCanonicalStateForMove === 'function') {
    const c = ctx.buildCanonicalStateForMove(moveId);
    if (c && c.startSt && c.endSt) {
      return { moveId, family: m.family, name: m.name, startSt: c.startSt, endSt: c.endSt };
    }
  }
  // Fallback: pick first valid precondition + end option
  const pre = m.precondition || {};
  const positions = pre.positions || ['open'];
  const beats = pre.beats || [1];
  const reqHands = pre.hands || ['any'];
  const reqHighs = pre.hand_high || ['any'];
  const reqStances = pre.stances || ['neutral'];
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
        const opt = endRes.options.find(o => o.ok);
        if (!opt) continue;
        const endBeat = ctx.getMoveEndBeat(m, beat);
        const hiRes = ctx.getMoveEndHighOptions(m, startSt, opt.position, opt.hand);
        const prepRes = ctx.getMoveEndPrepOptions(m, opt.position, endBeat, opt.hand);
        const endSt = {
          position: opt.position,
          hands: opt.hand,
          hand_high: hiRes.defaultHigh || 'none',
          stance_prep: m.end_pose?.default_prep || prepRes.defaultPrep || 'neutral',
          beat: endBeat,
        };
        return { moveId, family: m.family, name: m.name, startSt, endSt };
      }
    }
  }
  return null;
}

function makeMoveEval(ctx, GD, id, startSt, endSt) {
  const m = GD.moves[id];
  const tr = { moveId: id, startSt, endSt, leader567: null };
  return (u) => {
    const st = m.motion?.style || 'basic';
    if (st === 'open_slot_to_side_L_wrap_8beat') return ctx.evaluateFullBarOpenSlotToSideLWrap(u, startSt, endSt, false, tr, null);
    if (st === 'outside_turn_side_L_LL') return ctx.evaluateSideLOutsideTurnLL(u, startSt, endSt, false, tr, null);
    if (m.mid_state && m.motion?.full_bar) return ctx.evaluateFullBarInsideTurn(u, m, startSt, endSt, false, tr, null);
    return ctx.evaluateStandardMove3D(m, startSt, endSt, false, u, null, tr, null);
  };
}

function smooth5XZ(arr) {
  const n = arr.length;
  const w = [1, 4, 6, 4, 1];
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    let sx = 0, sz = 0, sw = 0;
    for (let k = -2; k <= 2; k++) {
      const j = Math.max(0, Math.min(n - 1, i + k));
      const wk = w[k + 2];
      sx += arr[j][0] * wk;
      sz += arr[j][1] * wk;
      sw += wk;
    }
    out[i] = [sx / sw, sz / sw];
  }
  return out;
}

function computeComKinematicsXZ(frames, role, dt) {
  const n = frames.length;
  const raw = frames.map(fr => {
    const j = (role === 'L' ? fr.gL : fr.gF).joints;
    return [
      0.55 * j.pelvis[0] + 0.35 * j.chest[0] + 0.10 * j.head[0],
      0.55 * j.pelvis[2] + 0.35 * j.chest[2] + 0.10 * j.head[2],
    ];
  });
  const pos = smooth5XZ(raw);
  const velRaw = pos.map((_, i) => {
    const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
    const span = Math.max(1, i1 - i0) * dt;
    return [(pos[i1][0] - pos[i0][0]) / span, (pos[i1][1] - pos[i0][1]) / span];
  });
  const vel = smooth5XZ(velRaw);
  const accRaw = vel.map((_, i) => {
    const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
    const span = Math.max(1, i1 - i0) * dt;
    return [(vel[i1][0] - vel[i0][0]) / span, (vel[i1][1] - vel[i0][1]) / span];
  });
  const acc = smooth5XZ(accRaw);
  return { pos, vel, acc };
}

function evaluateMoveMetrics(ctx, GD, id, startSt, endSt, opts = {}) {
  const N = opts.N || 100;
  const W = opts.W || 40;
  const m = GD.moves[id];
  const ev = makeMoveEval(ctx, GD, id, startSt, endSt);
  const cacheKey = `eval6|${id}|${startSt.position}|${startSt.hands}|${endSt.position}|${endSt.hands}`;
  const is8 = !!(m.motion?.full_bar || m.mid_state);
  const totalBeats = is8 ? 7 : 3;
  const startBeat = is8 ? 1 : (startSt.beat === 5 ? 5 : 1);

  const frames = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const scRaw = ev(u);
    const p3 = ctx.computePhase3Dynamics ? ctx.computePhase3Dynamics(ev, u, scRaw, cacheKey) : { sc: scRaw, dynL: null, dynF: null };
    const sc = p3.sc;
    const gL = ctx.buildDancerGeometry(sc.L, 'L', sc.hands, sc.feetL, PAL_DUMMY, {
      armPoleOverrides: sc.armPoleOverrides, headYawOffset: sc.lHeadYawOff || 0, chestYawOffset: sc.lChestYawOff || 0, partnerPos: sc.F.pos, spinProg: sc.spinProgL || 0, dyn: p3.dynL,
    });
    const gF = ctx.buildDancerGeometry(sc.F, 'F', sc.hands, sc.feetF, PAL_DUMMY, {
      armPoleOverrides: sc.armPoleOverrides, headYawOffset: sc.fHeadYawOff || 0, chestYawOffset: sc.fChestYawOff || 0, partnerPos: sc.L.pos, spinProg: sc.spinProgF || 0, dyn: p3.dynF,
    });
    frames.push({ u, beat: startBeat + u * totalBeats, sc, gL, gF });
  }

  return evaluateFrameSequence(frames, {
    id, family: m.family, name: m.name, is8, startBeat, totalBeats,
    startSt, endSt, W,
  });
}

function evaluateSolvedFrames(solvedMove, spec, opts = {}) {
  const W = opts.W || 40;
  const is8 = Boolean(solvedMove.is8 || solvedMove.slot === '123567');
  const totalBeats = is8 ? 7 : 3;
  const startBeat = is8 ? 1 : (solvedMove.slot === '567' || spec?.startSt?.beat === 5 ? 5 : 1);
  const frames = solvedMove.frames.map(fr => ({
    u: fr.u,
    beat: fr.beat,
    sc: {
      L: fr.L,
      F: fr.F,
      feetL: fr.L.feet,
      feetF: fr.F.feet,
      activeHolds: fr.activeHolds || [],
    },
    gL: { joints: fr.L.j },
    gF: { joints: fr.F.j },
  }));
  return evaluateFrameSequence(frames, {
    id: solvedMove.id,
    family: spec?.family || '',
    name: spec?.name || solvedMove.id,
    is8, startBeat, totalBeats,
    startSt: spec?.startSt || { position: 'open', hands: 'LR+RL', beat: startBeat },
    endSt: spec?.endSt || { position: 'open', hands: 'LR+RL', beat: startBeat },
    W,
  });
}

function evaluateFrameSequence(frames, meta) {
  const { id, family, name, is8, startBeat, totalBeats, startSt, endSt, W = 40 } = meta;
  const N = frames.length - 1;
  const isCloseWrap = /wrap|hammerlock|sweetheart|shadow|sombrero|side_L|side_R/i.test(id + ' ' + startSt.position + ' ' + endSt.position);
  const duBeat = totalBeats / N;
  const dur = is8 ? 3.2 : 1.7;
  const dtFrame = dur / N;
  const speedScale = is8 ? 0.65 : 1.0;

  // Smooth horizontal CoM kinematics for 3-tier physics slip classification
  const comKin = {
    L: computeComKinematicsXZ(frames, 'L', dtFrame),
    F: computeComKinematicsXZ(frames, 'F', dtFrame),
  };

  const makeRoleRaw = () => ({ handSelf: [], footSelf: [], handNat: [], footNat: [], partnerClip: [], jit: [], balance: [], tot: [] });
  const rawL = makeRoleRaw(), rawF = makeRoleRaw(), rawBoth = makeRoleRaw();
  let topGlobal = { sev: 0, who: '', pid: 0, val: 0, beat: 0 };
  const phys = { sl: 999, cr: 999, sp: 0, rawSp: 0, brkSlides: 0, maxV: 0, hd: 999, ob: 0, sn: 0, pl: 999, bal: 0, tilt: 0 };

  for (let i = 0; i <= N; i++) {
    const { sc, gL, gF, beat } = frames[i];
    const jL = gL.joints, jF = gF.joints;
    const dBody = distXZ(sc.L.pos, sc.F.pos) * 100;

    // Partner leg distance: split thigh/shin (radius sum ~9.5cm) vs foot/shoe (radius sum ~8.0cm)
    const legL = [[jL.hipL, jL.kneeL], [jL.hipR, jL.kneeR], [jL.kneeL, jL.ankleL], [jL.kneeR, jL.ankleR]];
    const legF = [[jF.hipL, jF.kneeL], [jF.hipR, jF.kneeR], [jF.kneeL, jF.ankleL], [jF.kneeR, jF.ankleR]];
    const ftL = [[jL.footGeoL.heel, jL.footGeoL.toe], [jL.footGeoR.heel, jL.footGeoR.toe]];
    const ftF = [[jF.footGeoL.heel, jF.footGeoL.toe], [jF.footGeoR.heel, jF.footGeoR.toe]];
    let dPairShin = 999, dPairFoot = 999;
    for (const a of legL) for (const b of legF) dPairShin = Math.min(dPairShin, segSegDist(a[0], a[1], b[0], b[1]) * 100);
    for (const a of ftL) for (const b of ftF) dPairFoot = Math.min(dPairFoot, segSegDist(a[0], a[1], b[0], b[1]) * 100);
    for (const a of legL) for (const b of ftF) dPairFoot = Math.min(dPairFoot, segSegDist(a[0], a[1], b[0], b[1]) * 100);
    for (const a of ftL) for (const b of legF) dPairFoot = Math.min(dPairFoot, segSegDist(a[0], a[1], b[0], b[1]) * 100);
    const dPairLeg = Math.min(dPairShin, dPairFoot);
    if (dPairLeg < phys.pl) phys.pl = dPairLeg;

    // Active holds & orb gaps
    const heldPairs = new Set();
    let orbLL = 0, orbLR = 0, orbFL = 0, orbFR = 0;
    if (sc.activeHolds) {
      for (const h of sc.activeHolds) {
        if (!h.pair || h.pair.length < 2) continue;
        const lSide = h.pair[0].endsWith('.L') ? 'L' : 'R';
        const fSide = h.pair[1].endsWith('.L') ? 'L' : 'R';
        heldPairs.add(`${lSide}-${fSide}`);
        const lh = lSide === 'L' ? jL.handL : jL.handR;
        const fh = fSide === 'L' ? jF.handL : jF.handR;
        if (lh && fh) {
          let d = dist3(lh, fh) * 100;
          if (h.pos) d = Math.max(d, dist3(h.pos, lh) * 100, dist3(h.pos, fh) * 100);
          if (lSide === 'L') orbLL = Math.max(orbLL, d); else orbLR = Math.max(orbLR, d);
          if (fSide === 'L') orbFL = Math.max(orbFL, d); else orbFR = Math.max(orbFR, d);
          if (d > phys.ob) phys.ob = d;
        }
      }
    }

    // Non-held partner forearm-to-forearm clipping (exempt +/-8 frame catch/release handoff window so intentional hand catches never false-trigger!)
    const nearHeldPairs = new Set(heldPairs);
    const wLo = Math.max(0, i - 8), wHi = Math.min(N, i + 8);
    for (let wi = wLo; wi <= wHi; wi++) {
      const wh = frames[wi].sc.activeHolds;
      if (!wh) continue;
      for (const h of wh) {
        if (!h.pair || h.pair.length < 2) continue;
        nearHeldPairs.add(`${h.pair[0].endsWith('.L') ? 'L' : 'R'}-${h.pair[1].endsWith('.L') ? 'L' : 'R'}`);
      }
    }
    let dNonHeldArm = 999;
    for (const lhKey of ['L', 'R']) {
      for (const fhKey of ['L', 'R']) {
        if (nearHeldPairs.has(`${lhKey}-${fhKey}`)) continue;
        const la0 = lhKey === 'L' ? jL.elbL : jL.elbR, la1 = lhKey === 'L' ? jL.handL : jL.handR;
        const fa0 = fhKey === 'L' ? jF.elbL : jF.elbR, fa1 = fhKey === 'L' ? jF.handL : jF.handR;
        const lp1 = lerp3(la0, la1, 0.8), fp1 = lerp3(fa0, fa1, 0.8);
        dNonHeldArm = Math.min(dNonHeldArm, segSegDist(la0, lp1, fa0, fp1) * 100);
      }
    }

    const evalOneRole = (who, dancer, feet, gSelf, gPart, prevG, prevFeet, nextG, orbL, orbR) => {
      const j = gSelf.joints, jp = gPart.joints;

      // 1. handSelf
      const dHeadOwnL = Math.min(segPtDist(j.shL, j.elbL, j.head), segPtDist(j.elbL, j.handL, j.head)) * 100;
      const dHeadOwnR = Math.min(segPtDist(j.shR, j.elbR, j.head), segPtDist(j.elbR, j.handR, j.head)) * 100;
      const dUpNeckL = Math.min(segPtDist(j.shL, j.elbL, j.neck), segSegDist(j.shL, j.elbL, j.chest, j.neck)) * 100;
      const dUpNeckR = Math.min(segPtDist(j.shR, j.elbR, j.neck), segSegDist(j.shR, j.elbR, j.chest, j.neck)) * 100;
      const dChestNeckL = Math.min(segPtDist(j.elbL, j.handL, j.chest), segPtDist(j.elbL, j.handL, j.neck)) * 100;
      const dChestNeckR = Math.min(segPtDist(j.elbR, j.handR, j.chest), segPtDist(j.elbR, j.handR, j.neck)) * 100;
      const dWaistL = segPtDist(j.elbL, j.handL, j.waist) * 100;
      const dWaistR = segPtDist(j.elbR, j.handR, j.waist) * 100;
      const dOwnArms = segSegDist(j.elbL, j.handL, j.elbR, j.handR) * 100;
      const dOwnElbL = segPtDist(j.pelvis, j.chest, j.elbL) * 100;
      const dOwnElbR = segPtDist(j.pelvis, j.chest, j.elbR) * 100;
      const elbCapL = j.elbL[1] < j.chest[1] - 0.10 ? 0.58 : 1.0;
      const elbCapR = j.elbR[1] < j.chest[1] - 0.10 ? 0.58 : 1.0;
      phys.hd = Math.min(phys.hd, dHeadOwnL, dHeadOwnR);

      const dVolOwnL = Math.min(segTorsoVolCm(j.elbL, j.handL, j, 0.0), segTorsoVolCm(j.shL, j.elbL, j, 0.45));
      const dVolOwnR = Math.min(segTorsoVolCm(j.elbR, j.handR, j, 0.0), segTorsoVolCm(j.shR, j.elbR, j, 0.45));
      const cHandSelf = pickMax([
        { sev: ramp(dHeadOwnL, 14.5, 4.5), pid: 1, val: dHeadOwnL },
        { sev: ramp(dHeadOwnR, 14.5, 4.5), pid: 2, val: dHeadOwnR },
        { sev: ramp(dUpNeckL, 12.0, 3.5), pid: 57, val: dUpNeckL },
        { sev: ramp(dUpNeckR, 12.0, 3.5), pid: 58, val: dUpNeckR },
        { sev: ramp(dChestNeckL, 10.5, 3.5), pid: 3, val: dChestNeckL },
        { sev: ramp(dChestNeckR, 10.5, 3.5), pid: 4, val: dChestNeckR },
        { sev: ramp(dVolOwnL, 11.4, 5.2), pid: 66, val: dVolOwnL },
        { sev: ramp(dVolOwnR, 11.4, 5.2), pid: 67, val: dVolOwnR },
        { sev: ramp(dWaistL, 9.5, 2.0) * 0.60, pid: 64, val: dWaistL },
        { sev: ramp(dWaistR, 9.5, 2.0) * 0.60, pid: 65, val: dWaistR },
        { sev: ramp(dOwnArms, 6.5, 1.0), pid: 5, val: dOwnArms },
        { sev: ramp(dOwnElbL, 9.5, 1.5) * elbCapL, pid: 6, val: dOwnElbL },
        { sev: ramp(dOwnElbR, 9.5, 1.5) * elbCapR, pid: 7, val: dOwnElbR },
      ]);

      // 2. footSelf
      const dThigh = segSegDist(j.hipL, j.kneeL, j.hipR, j.kneeR) * 100;
      const midAnkL = lerp3(j.kneeL, j.ankleL, 0.72);
      const midAnkR = lerp3(j.kneeR, j.ankleR, 0.72);
      const dMidShin = segSegDist(j.kneeL, midAnkL, j.kneeR, midAnkR) * 100;
      const dShin = segSegDist(j.kneeL, j.ankleL, j.kneeR, j.ankleR) * 100;
      const dFoot = segSegDist(j.footGeoL.heel, j.footGeoL.toe, j.footGeoR.heel, j.footGeoR.toe) * 100;
      const dSF1 = segSegDist(j.kneeL, j.ankleL, j.footGeoR.heel, j.footGeoR.toe) * 100;
      const dSF2 = segSegDist(j.kneeR, j.ankleR, j.footGeoL.heel, j.footGeoL.toe) * 100;
      const dSelfLeg = Math.min(dThigh, dShin, dFoot, dSF1, dSF2);
      const hdx = j.hipR[0] - j.hipL[0], hdz = j.hipR[2] - j.hipL[2];
      const hl = Math.hypot(hdx, hdz) || 1;
      const latRL = ((j.ankleR[0] - j.ankleL[0]) * (hdx / hl) + (j.ankleR[2] - j.ankleL[2]) * (hdz / hl)) * 100;
      const isLegCross = latRL < -2.5;
      phys.sl = Math.min(phys.sl, dSelfLeg);
      phys.cr = Math.min(phys.cr, latRL);

      const cFootSelf = pickMax([
        { sev: ramp(dThigh, 9.0, 2.5), pid: 59, val: dThigh },
        { sev: ramp(dMidShin, 7.5, 1.5), pid: 8, val: dMidShin },
        { sev: isLegCross ? ramp(dShin, 6.0, 1.2) : ramp(dShin, 6.5, 0.8) * 0.42, pid: 8, val: dShin },
        { sev: ramp(dFoot, 3.6, 0.4) * 0.35, pid: 9, val: dFoot },
        { sev: ramp(dSF1, 4.5, 0.8) * 0.38, pid: 10, val: dSF1 },
        { sev: ramp(dSF2, 4.5, 0.8) * 0.38, pid: 11, val: dSF2 },
        { sev: ramp(latRL, -5.0, -30.0), pid: 12, val: latRL },
      ]);

      // 3. handNat (facing-aware shoulder/elbow ROM + hold orb + reach)
      const armLen = who === 'F' ? (0.325 + 0.315) : (0.328 + 0.316);
      const armRL = dist3(j.shL, j.handL) / armLen;
      const armRR = dist3(j.shR, j.handR) / armLen;
      const angL = angleDeg(j.shL, j.elbL, j.handL);
      const angR = angleDeg(j.shR, j.elbR, j.handR);
      const shRgt = norm3([j.shR[0] - j.shL[0], 0, j.shR[2] - j.shL[2]]);
      const yawFwd = [Math.cos(dancer.yaw), 0, Math.sin(dancer.yaw)];
      const rawFwd = [shRgt[2], 0, -shRgt[0]];
      const fwdC = dot(rawFwd, yawFwd) >= 0 ? rawFwd : [-rawFwd[0], 0, -rawFwd[2]];
      const isWrapArm = /hammerlock|behind_back|wrap|sweetheart/i.test(id);
      const shLim = isWrapArm ? 58 : 45;
      const calcArmAnat = (sh, elb, hand, sSign) => {
        const uArm = norm3(sub(elb, sh));
        const fArm = norm3(sub(hand, elb));
        const uFwd = dot(uArm, fwdC), uOut = dot(uArm, shRgt) * sSign, uUp = uArm[1];
        const fFwd = dot(fArm, fwdC), fUp = fArm[1];
        const backComp = Math.max(0, -uFwd);
        const shBackDeg = backComp > 0 ? Math.atan2(backComp, Math.hypot(Math.abs(uUp), Math.max(0, uOut))) * 180 / Math.PI : 0;
        const sevBack = ramp(shBackDeg, shLim, 84);
        const fwdAllow = Math.max(0, uFwd) * 0.85 + Math.max(0, uUp - 0.55) * 0.90;
        const excessInw = Math.max(0, (-uOut) - (0.18 + fwdAllow));
        const shInwDeg = Math.asin(Math.min(1, Math.max(0, -uOut))) * 180 / Math.PI;
        const sevInw = ramp(excessInw, 0.04, 0.52);
        const downGate = clamp01((-uUp - 0.12) / 0.45);
        const notFwdGate = clamp01((0.45 - uFwd) / 0.40);
        const backFold = Math.max(0, -fFwd) * clamp01((fUp + 0.05) / 0.65) * downGate * notFwdGate;
        const behindUp = clamp01((-uFwd - 0.15) / 0.50) * clamp01((fUp - 0.30) / 0.55) * downGate;
        const foldMetric = Math.max(backFold, behindUp * 0.88);
        const sevFold = ramp(foldMetric, isWrapArm ? 0.28 : 0.16, 0.52);
        return { shBackDeg, sevBack, shInwDeg, sevInw, foldPct: Math.min(100, Math.round(sevFold)), sevFold };
      };
      const anL = calcArmAnat(j.shL, j.elbL, j.handL, -1);
      const anR = calcArmAnat(j.shR, j.elbR, j.handR, 1);

      const cHandNat = pickMax([
        { sev: ramp(armRL, 0.985, 1.12), pid: 13, val: armRL },
        { sev: ramp(armRR, 0.985, 1.12), pid: 14, val: armRR },
        { sev: ramp(orbL, 2.2, 16.0), pid: 15, val: orbL },
        { sev: ramp(orbR, 2.2, 16.0), pid: 16, val: orbR },
        { sev: ramp(angL, 26, 10), pid: 17, val: angL },
        { sev: ramp(angR, 26, 10), pid: 18, val: angR },
        { sev: anL.sevBack, pid: 47, val: anL.shBackDeg },
        { sev: anR.sevBack, pid: 48, val: anR.shBackDeg },
        { sev: anL.sevInw, pid: 60, val: anL.shInwDeg },
        { sev: anR.sevInw, pid: 61, val: anR.shInwDeg },
        { sev: anL.sevFold, pid: 62, val: anL.foldPct },
        { sev: anR.sevFold, pid: 63, val: anR.foldPct },
      ]);

      // 4. footNat — 3-Tier Physics Slip Discrimination:
      //   Tier 1: Legal Bi-Anchor Pivot -> min(slip_ball, slip_heel) when heel grounded (0 penalty if <= 8 cm/beat)
      //   Tier 2: Legal Momentum Braking Slide -> high v_CoM (>0.65 m/s) + decelerating (v.a < 0) + co-directional (cos>0.7) + bounded speed
      //   Tier 3: Illegal Ice-Skating -> low momentum or cross/reverse drift receives full penalty
      const vRole = comKin[who].vel[i];
      const aRole = comKin[who].acc[i];
      const vSpd = Math.hypot(vRole[0], vRole[1]);
      if (vSpd > phys.maxV) phys.maxV = vSpd;
      const evalFootSlip = (sideKey) => {
        if (!prevG || !prevFeet) return { eff: 0, raw: 0, isBrk: false };
        if (!(feet[sideKey][1] < 0.0005 && prevFeet[sideKey][1] < 0.0005)) return { eff: 0, raw: 0, isBrk: false };
        const fg = sideKey === 'L' ? j.footGeoL : j.footGeoR;
        const pfg = sideKey === 'L' ? prevG.joints.footGeoL : prevG.joints.footGeoR;
        const slipBall = distXZ(fg.ball, pfg.ball) * 100 / duBeat;
        const slipHeel = distXZ(fg.heel, pfg.heel) * 100 / duBeat;
        // Flat-foot vs demi-pointe check: heel is grounded whenever it is not lifted > 8 mm above the ball
        const heelGrounded = (fg.heel[1] <= fg.ball[1] + 0.008 && pfg.heel[1] <= pfg.ball[1] + 0.008);
        let rawSlip = slipBall;
        let dp = [fg.ball[0] - pfg.ball[0], fg.ball[2] - pfg.ball[2]];
        if (heelGrounded && slipHeel < slipBall) {
          rawSlip = slipHeel;
          dp = [fg.heel[0] - pfg.heel[0], fg.heel[2] - pfg.heel[2]];
        }
        // Tier 1: Stationary ball or heel pivot -> 0 penalty
        if (rawSlip <= 8.0) return { eff: rawSlip, raw: rawSlip, isBrk: false };
        // Tier 2: Check Coulomb momentum-aligned braking slide criteria
        const dpl = Math.hypot(dp[0], dp[1]);
        const vFoot = dpl / dtFrame;
        const cosTheta = (vSpd > 1e-3 && dpl > 1e-5) ? (dp[0] * vRole[0] + dp[1] * vRole[1]) / (dpl * vSpd) : 0;
        const aBrake = vSpd > 1e-3 ? -(vRole[0] * aRole[0] + vRole[1] * aRole[1]) / vSpd : 0;
        const gV = clamp01((vSpd - 0.55) / 0.25);
        const gA = clamp01((aBrake - 0.40) / 1.20);
        const gDir = clamp01((cosTheta - 0.65) / 0.15);
        const gCap = clamp01((1.25 * vSpd - vFoot) / Math.max(0.20, 0.35 * vSpd));
        const brakeRelief = gV * gA * gDir * gCap;
        const effSlip = rawSlip * (1 - 0.78 * brakeRelief);
        return { eff: effSlip, raw: rawSlip, isBrk: brakeRelief >= 0.35 };
      };
      const slL = evalFootSlip('L');
      const slR = evalFootSlip('R');
      const slipL = slL.eff, slipR = slR.eff;
      if (slL.isBrk) phys.brkSlides += 1;
      if (slR.isBrk) phys.brkSlides += 1;
      phys.sp = Math.max(phys.sp, slipL, slipR);
      phys.rawSp = Math.max(phys.rawSp, slL.raw, slR.raw);
      const twL = feet.yawL !== undefined ? Math.abs(wrapAngleDeg(feet.yawL - dancer.yaw)) : 0;
      const twR = feet.yawR !== undefined ? Math.abs(wrapAngleDeg(feet.yawR - dancer.yaw)) : 0;
      const stride = distXZ(j.ankleL, j.ankleR) * 100;
      const legSeg = who === 'F' ? 0.438 : 0.443;
      const legRL = dist3(j.hipL, j.ankleL) / (legSeg * 2);
      const legRR = dist3(j.hipR, j.ankleR) / (legSeg * 2);
      const kneeAngL = angleDeg(j.hipL, j.kneeL, j.ankleL);
      const kneeAngR = angleDeg(j.hipR, j.kneeR, j.ankleR);

      const pFwd = [Math.cos(dancer.yaw), 0, Math.sin(dancer.yaw)];
      const hipRgt = norm3([j.hipR[0] - j.hipL[0], 0, j.hipR[2] - j.hipL[2]]);
      const calcHip = (hip, knee, sSign) => {
        const uTh = norm3(sub(knee, hip));
        const dn = Math.max(0.05, -uTh[1]);
        return {
          back: Math.atan2(Math.max(0, -dot(uTh, pFwd)), dn) * 180 / Math.PI,
          out: Math.atan2(Math.max(0, dot(uTh, hipRgt) * sSign), dn) * 180 / Math.PI,
          inw: Math.atan2(Math.max(0, -dot(uTh, hipRgt) * sSign), dn) * 180 / Math.PI,
        };
      };
      const hipL = calcHip(j.hipL, j.kneeL, -1);
      const hipR = calcHip(j.hipR, j.kneeR, 1);

      const calcAnk = (knee, ankle, fg) => {
        const shinUp = norm3(sub(knee, ankle));
        const soleFwd = norm3(sub(fg.toe, fg.heel));
        return Math.acos(Math.max(-1, Math.min(1, dot(shinUp, soleFwd)))) * 180 / Math.PI;
      };
      const ankL = calcAnk(j.kneeL, j.ankleL, j.footGeoL);
      const ankR = calcAnk(j.kneeR, j.ankleR, j.footGeoR);
      const ankSevL = Math.max(ramp(ankL, 66, 44), ramp(ankL, 138, 162));
      const ankSevR = Math.max(ramp(ankR, 66, 44), ramp(ankR, 138, 162));

      const cFootNat = pickMax([
        { sev: ramp(slipL, 8, 42), pid: 19, val: slipL },
        { sev: ramp(slipR, 8, 42), pid: 20, val: slipR },
        { sev: ramp(twL, 58, 130), pid: 21, val: twL },
        { sev: ramp(twR, 58, 130), pid: 22, val: twR },
        { sev: ramp(stride, 58, 90), pid: 23, val: stride },
        { sev: ramp(legRL, 0.994, 1.045), pid: 24, val: legRL },
        { sev: ramp(legRR, 0.994, 1.045), pid: 25, val: legRR },
        { sev: ramp(kneeAngL, 108, 70), pid: 26, val: kneeAngL },
        { sev: ramp(kneeAngR, 108, 70), pid: 27, val: kneeAngR },
        { sev: ramp(hipL.back, 25, 50), pid: 49, val: hipL.back },
        { sev: ramp(hipR.back, 25, 50), pid: 50, val: hipR.back },
        { sev: ramp(hipL.inw, 22, 45), pid: 51, val: hipL.inw },
        { sev: ramp(hipR.inw, 22, 45), pid: 52, val: hipR.inw },
        { sev: ramp(hipL.out, 32, 58), pid: 53, val: hipL.out },
        { sev: ramp(hipR.out, 32, 58), pid: 54, val: hipR.out },
        { sev: ankSevL, pid: 55, val: ankL },
        { sev: ankSevR, pid: 56, val: ankR },
      ]);

      // 5. partnerClip
      const dHeadPartL = Math.min(segPtDist(j.shL, j.elbL, jp.head), segPtDist(j.elbL, j.handL, jp.head)) * 100;
      const dHeadPartR = Math.min(segPtDist(j.shR, j.elbR, jp.head), segPtDist(j.elbR, j.handR, jp.head)) * 100;
      const dChPartL = Math.min(segPtDist(j.elbL, j.handL, jp.chest), segPtDist(j.elbL, j.handL, jp.neck), segPtDist(j.elbL, j.handL, jp.waist)) * 100;
      const dChPartR = Math.min(segPtDist(j.elbR, j.handR, jp.chest), segPtDist(j.elbR, j.handR, jp.neck), segPtDist(j.elbR, j.handR, jp.waist)) * 100;
      const dElbPL = segPtDist(jp.pelvis, jp.chest, j.elbL) * 100;
      const dElbPR = segPtDist(jp.pelvis, jp.chest, j.elbR) * 100;
      phys.hd = Math.min(phys.hd, dHeadPartL, dHeadPartR);

      const dVolPartL = Math.min(segTorsoVolCm(j.elbL, j.handL, jp, 0.0), segTorsoVolCm(j.shL, j.elbL, jp, 0.0));
      const dVolPartR = Math.min(segTorsoVolCm(j.elbR, j.handR, jp, 0.0), segTorsoVolCm(j.shR, j.elbR, jp, 0.0));
      const cPartner = pickMax([
        { sev: ramp(dHeadPartL, 13.5, 4.5), pid: 28, val: dHeadPartL },
        { sev: ramp(dHeadPartR, 13.5, 4.5), pid: 29, val: dHeadPartR },
        { sev: ramp(dChPartL, 12.5, 3.5), pid: 30, val: dChPartL },
        { sev: ramp(dChPartR, 12.5, 3.5), pid: 31, val: dChPartR },
        { sev: ramp(dVolPartL, 11.8, 5.2), pid: 68, val: dVolPartL },
        { sev: ramp(dVolPartR, 11.8, 5.2), pid: 69, val: dVolPartR },
        { sev: ramp(dElbPL, 13.0, 4.0), pid: 32, val: dElbPL },
        { sev: ramp(dElbPR, 13.0, 4.0), pid: 33, val: dElbPR },
        { sev: ramp(dBody, isCloseWrap ? 32.0 : 35.0, 21.0), pid: 34, val: dBody },
        { sev: ramp(dPairShin, 6.8, 2.0), pid: 35, val: dPairShin },
        { sev: ramp(dPairFoot, 4.8, 1.0) * 0.65, pid: 35, val: dPairFoot },
        { sev: ramp(dNonHeldArm, 5.2, 1.0), pid: 36, val: dNonHeldArm },
      ]);

      // 6. jit (velocity-aware smooth-curve snap)
      let hjL = 0, hjR = 0, fjL = 0, fjR = 0, esL = 0, esR = 0, hsL = 0, hsR = 0, ksL = 0, ksR = 0;
      if (prevG) {
        const pj = prevG.joints;
        hjL = dist3(j.handL, pj.handL) * 100 * speedScale;
        hjR = dist3(j.handR, pj.handR) * 100 * speedScale;
        fjL = dist3(j.ankleL, pj.ankleL) * 100 * speedScale;
        fjR = dist3(j.ankleR, pj.ankleR) * 100 * speedScale;
      }
      if (prevG && nextG) {
        const pj = prevG.joints, nj = nextG.joints;
        const snap = (p, c, n) => {
          const s = dist3(c, [(p[0] + n[0]) * 0.5, (p[1] + n[1]) * 0.5, (p[2] + n[2]) * 0.5]) * 100 * speedScale;
          const v1 = sub(c, p), v2 = sub(n, c);
          const l1 = len3(v1) * 100 * speedScale, l2 = len3(v2) * 100 * speedScale;
          const cosA = (l1 > 1e-4 && l2 > 1e-4) ? dot(v1, v2) / ((l1 / (100 * speedScale)) * (l2 / (100 * speedScale))) : 1;
          const curveRelief = (l1 > 4.0 && l2 > 4.0 && cosA > 0.35) ? 0.72 : 1.0;
          return s * curveRelief;
        };
        esL = snap(pj.elbL, j.elbL, nj.elbL);
        esR = snap(pj.elbR, j.elbR, nj.elbR);
        hsL = snap(pj.handL, j.handL, nj.handL);
        hsR = snap(pj.handR, j.handR, nj.handR);
        ksL = snap(pj.kneeL, j.kneeL, nj.kneeL);
        ksR = snap(pj.kneeR, j.kneeR, nj.kneeR);
      }
      phys.sn = Math.max(phys.sn, esL, esR, hsL * 1.1, hsR * 1.1, ksL, ksR);

      const cJit = pickMax([
        { sev: ramp(esL, 2.5, 14.0), pid: 37, val: esL },
        { sev: ramp(esR, 2.5, 14.0), pid: 38, val: esR },
        { sev: ramp(hsL * 1.1, 2.2, 11.5), pid: 39, val: hsL },
        { sev: ramp(hsR * 1.1, 2.2, 11.5), pid: 40, val: hsR },
        { sev: ramp(hjL, 11.0, 26.0), pid: 41, val: hjL },
        { sev: ramp(hjR, 11.0, 26.0), pid: 42, val: hjR },
        { sev: ramp(fjL, 10.0, 24.0), pid: 43, val: fjL },
        { sev: ramp(fjR, 10.0, 24.0), pid: 44, val: fjR },
        { sev: ramp(ksL, 2.8, 12.5), pid: 45, val: ksL },
        { sev: ramp(ksR, 2.8, 12.5), pid: 46, val: ksR },
      ]);

      // 7. balance (CoM support overhang + upright torso pitch/roll tilt)
      const tv = sub(j.chest, j.pelvis);
      const tvL = len3(tv) || 1;
      const torsoTilt = Math.acos(Math.max(-1, Math.min(1, tv[1] / tvL))) * 180 / Math.PI;
      const comP = [
        0.55 * j.pelvis[0] + 0.35 * j.chest[0] + 0.10 * j.head[0],
        0,
        0.55 * j.pelvis[2] + 0.35 * j.chest[2] + 0.10 * j.head[2],
      ];
      const gndL = feet.L[1] < 0.004 || (j.footGeoL?.ball ? (j.footGeoL.ball[1] < 0.028 || j.footGeoL.heel[1] < 0.025) : feet.L[1] < 0.008);
      const gndR = feet.R[1] < 0.004 || (j.footGeoR?.ball ? (j.footGeoR.ball[1] < 0.028 || j.footGeoR.heel[1] < 0.025) : feet.R[1] < 0.008);
      let comOff = 0, comSev = 0;
      if (gndL && !gndR) {
        comOff = ptSegDistXZ(comP, j.footGeoL.heel, j.footGeoL.toe) * 100;
        comSev = ramp(comOff, 14.5, 27.5);
      } else if (gndR && !gndL) {
        comOff = ptSegDistXZ(comP, j.footGeoR.heel, j.footGeoR.toe) * 100;
        comSev = ramp(comOff, 14.5, 27.5);
      } else {
        comOff = ptSegDistXZ(comP, j.footGeoL.ball, j.footGeoR.ball) * 100;
        comSev = ramp(comOff, 11.5, 24.5);
      }
      phys.bal = Math.max(phys.bal, comOff);
      phys.tilt = Math.max(phys.tilt, torsoTilt);
      const cBalance = pickMax([
        { sev: ramp(torsoTilt, 8.5, 18.0), pid: 70, val: torsoTilt },
        { sev: comSev, pid: 71, val: comOff },
      ]);

      const res = { handSelf: cHandSelf, footSelf: cFootSelf, handNat: cHandNat, footNat: cFootNat, partnerClip: cPartner, jit: cJit, balance: cBalance };
      let mx = 0;
      for (const k of AXES) {
        if (res[k].sev > mx) mx = res[k].sev;
        if (res[k].sev > topGlobal.sev) topGlobal = { sev: res[k].sev, who, pid: res[k].pid, val: res[k].val, beat };
      }
      res.tot = mx;
      return res;
    };

    const prevFr = i > 0 ? frames[i - 1] : null;
    const nextFr = i < N ? frames[i + 1] : null;
    const rL = evalOneRole('L', sc.L, sc.feetL, gL, gF, prevFr?.gL, prevFr?.sc.feetL, nextFr?.gL, orbLL, orbLR);
    const rF = evalOneRole('F', sc.F, sc.feetF, gF, gL, prevFr?.gF, prevFr?.sc.feetF, nextFr?.gF, orbFL, orbFR);

    for (const k of AXES) {
      rawL[k].push(rL[k]);
      rawF[k].push(rF[k]);
      rawBoth[k].push(Math.max(rL[k].sev, rF[k].sev));
    }
    rawL.tot.push(rL.tot);
    rawF.tot.push(rF.tot);
    rawBoth.tot.push(Math.max(rL.tot, rF.tot));
  }

  const poolObj = (arr) => {
    const sev = [], pid = [], raw = [];
    for (let k = 0; k <= W; k++) {
      const i0 = Math.max(0, Math.floor((k - 0.5) * N / W));
      const i1 = Math.min(N, Math.ceil((k + 0.5) * N / W));
      let best = { sev: 0, pid: 0, raw: 0 };
      for (let i = i0; i <= i1; i++) if (arr[i].sev > best.sev) best = arr[i];
      sev.push(Math.round(best.sev)); pid.push(best.pid); raw.push(best.raw);
    }
    return { sev, pid, raw };
  };
  const poolNum = (arr) => {
    const out = [];
    for (let k = 0; k <= W; k++) {
      const i0 = Math.max(0, Math.floor((k - 0.5) * N / W));
      const i1 = Math.min(N, Math.ceil((k + 0.5) * N / W));
      let mx = 0;
      for (let i = i0; i <= i1; i++) if (arr[i] > mx) mx = arr[i];
      out.push(Math.round(mx));
    }
    return out;
  };
  const packRoleWave = (rObj) => {
    const o = { tot: poolNum(rObj.tot) };
    for (const k of AXES) o[k] = poolObj(rObj[k]);
    return o;
  };

  const dimScore = (arr) => {
    const sorted = [...arr].sort((a, b) => b - a);
    const mx = sorted[0] || 0;
    const top6 = sorted.slice(0, 6).reduce((s, v) => s + v, 0) / Math.min(6, sorted.length);
    return +(Math.max(0, 100 - (0.72 * mx + 0.28 * top6))).toFixed(1);
  };
  const scores = {};
  for (const k of AXES) scores[k] = dimScore(rawBoth[k]);
  const wAvg = 0.15 * scores.handSelf + 0.17 * scores.footSelf + 0.13 * scores.handNat + 0.14 * scores.footNat + 0.16 * scores.partnerClip + 0.13 * scores.jit + 0.12 * scores.balance;
  const minDim = Math.min(...AXES.map(k => scores[k]));
  scores.overall = +(0.62 * wAvg + 0.38 * minDim).toFixed(1);

  const findPeak = (arr) => {
    let idx = 0;
    for (let i = 1; i <= N; i++) if (arr[i] > arr[idx]) idx = i;
    return { u: +(idx / N).toFixed(3), b: +frames[idx].beat.toFixed(1), v: Math.round(arr[idx]) };
  };
  const pkAll = findPeak(rawBoth.tot), pkL = findPeak(rawL.tot), pkF = findPeak(rawF.tot);
  const topIssue = topGlobal.sev < 12 ? '✓ 七向度全達標' : `${topGlobal.who} ${formatPartShort(topGlobal.pid, topGlobal.val)} @B${topGlobal.beat.toFixed(1)}`;

  return {
    id, family, name,
    beats: is8 ? '123567' : (startBeat === 5 ? '567' : '123'),
    variant: `${startSt.position}${startSt.position !== endSt.position ? '→' + endSt.position : ''} · ${startSt.hands}${startSt.hands !== endSt.hands ? '→' + endSt.hands : ''}`,
    scores, pkAll, pkL, pkF, topIssue,
    waveL: packRoleWave(rawL), waveF: packRoleWave(rawF),
    phys: {
      sl: +phys.sl.toFixed(1), cr: Math.round(phys.cr),
      sp: Math.round(phys.sp), rawSp: Math.round(phys.rawSp),
      brkSlides: phys.brkSlides, maxV: +phys.maxV.toFixed(2),
      hd: +phys.hd.toFixed(1),
      ob: +phys.ob.toFixed(1), sn: +phys.sn.toFixed(1), pl: +phys.pl.toFixed(1),
      bal: +phys.bal.toFixed(1), tilt: +phys.tilt.toFixed(1),
    },
  };
}

function r4(v) { return Math.round(v * 10000) / 10000; }
function r4p(p) { return [r4(p[0]), r4(p[1]), r4(p[2])]; }

function exportAllBaselines(ctx, GD, moveIds, outPath, N = 100) {
  const moves = [];
  for (const id of moveIds) {
    const spec = getCanonicalMoveSpec(ctx, GD, id);
    if (!spec) continue;
    const m = GD.moves[id];
    const ev = makeMoveEval(ctx, GD, id, spec.startSt, spec.endSt);
    const cacheKey = `exp|${id}|${spec.startSt.position}|${spec.startSt.hands}|${spec.endSt.position}|${spec.endSt.hands}`;
    const is8 = !!(m.motion?.full_bar || m.mid_state);
    const totalBeats = is8 ? 7 : 3;
    const startBeat = is8 ? 1 : (spec.startSt.beat === 5 ? 5 : 1);
    const slot = is8 ? '123567' : (startBeat === 5 ? '567' : '123');
    const frames = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const scRaw = ev(u);
      const p3 = ctx.computePhase3Dynamics ? ctx.computePhase3Dynamics(ev, u, scRaw, cacheKey) : { sc: scRaw, dynL: null, dynF: null };
      const sc = p3.sc;
      const gL = ctx.buildDancerGeometry(sc.L, 'L', sc.hands, sc.feetL, PAL_DUMMY, {
        armPoleOverrides: sc.armPoleOverrides, headYawOffset: sc.lHeadYawOff || 0, chestYawOffset: sc.lChestYawOff || 0, partnerPos: sc.F.pos, spinProg: sc.spinProgL || 0, dyn: p3.dynL,
      });
      const gF = ctx.buildDancerGeometry(sc.F, 'F', sc.hands, sc.feetF, PAL_DUMMY, {
        armPoleOverrides: sc.armPoleOverrides, headYawOffset: sc.fHeadYawOff || 0, chestYawOffset: sc.fChestYawOff || 0, partnerPos: sc.L.pos, spinProg: sc.spinProgF || 0, dyn: p3.dynF,
      });
      const packRole = (d, feet, j, chestOff, headOff) => ({
        pos: r4p(d.pos),
        yaw: r4(d.yaw),
        chestYawOff: r4(chestOff || 0),
        headYawOff: r4(headOff || 0),
        feet: {
          L: r4p(feet.L),
          R: r4p(feet.R),
          yawL: r4(feet.yawL !== undefined ? feet.yawL : d.yaw),
          yawR: r4(feet.yawR !== undefined ? feet.yawR : d.yaw),
        },
        j: {
          pelvis: r4p(j.pelvis), waist: r4p(j.waist), chest: r4p(j.chest), sternum: r4p(j.sternum),
          neck: r4p(j.neck), head: r4p(j.head), headR: j.headR,
          shL: r4p(j.shL), shR: r4p(j.shR), hipL: r4p(j.hipL), hipR: r4p(j.hipR),
          elbL: r4p(j.elbL), elbR: r4p(j.elbR), handL: r4p(j.handL), handR: r4p(j.handR),
          kneeL: r4p(j.kneeL), kneeR: r4p(j.kneeR), ankleL: r4p(j.ankleL), ankleR: r4p(j.ankleR),
          footGeoL: { heel: r4p(j.footGeoL.heel), ball: r4p(j.footGeoL.ball), toe: r4p(j.footGeoL.toe) },
          footGeoR: { heel: r4p(j.footGeoR.heel), ball: r4p(j.footGeoR.ball), toe: r4p(j.footGeoR.toe) },
        },
      });
      frames.push({
        u: r4(u),
        beat: r4(startBeat + u * totalBeats),
        L: packRole(sc.L, sc.feetL, gL.joints, sc.lChestYawOff, sc.lHeadYawOff),
        F: packRole(sc.F, sc.feetF, gF.joints, sc.fChestYawOff, sc.fHeadYawOff),
        activeHolds: (sc.activeHolds || []).map(h => ({ pair: h.pair, pos: h.pos ? r4p(h.pos) : null })),
      });
    }
    moves.push({
      id, family: spec.family, name: spec.name, slot, is8,
      variant: `${spec.startSt.position}${spec.startSt.position !== spec.endSt.position ? '→' + spec.endSt.position : ''} · ${spec.startSt.hands}${spec.startSt.hands !== spec.endSt.hands ? '→' + spec.endSt.hands : ''}`,
      startSt: spec.startSt, endSt: spec.endSt,
      frames,
    });
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ count: moves.length, N, moves }));
  const mb = (fs.statSync(outPath).size / 1024 / 1024).toFixed(2);
  console.log(`Exported ${moves.length} canonical baseline moves (${moves.length * (N + 1)} frames) -> ${outPath} (${mb} MB)`);
}

// ---------------- CLI Runner ----------------
function parseArgs(argv) {
  const opts = { scope: 'all', move: null, family: null, diff: null, json: null, exportBaselines: null, evalSolved: null, failBelow: null, top: 15 };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--scope' && argv[i + 1]) opts.scope = argv[++i];
    else if (a === '--move' && argv[i + 1]) opts.move = argv[++i];
    else if (a === '--family' && argv[i + 1]) opts.family = argv[++i];
    else if (a === '--diff' && argv[i + 1]) opts.diff = argv[++i];
    else if (a === '--json' && argv[i + 1]) opts.json = argv[++i];
    else if (a === '--export-baselines' && argv[i + 1]) opts.exportBaselines = argv[++i];
    else if (a === '--eval-solved' && argv[i + 1]) opts.evalSolved = argv[++i];
    else if (a === '--fail-below' && argv[i + 1]) opts.failBelow = Number(argv[++i]);
    else if (a === '--top' && argv[i + 1]) opts.top = Number(argv[++i]);
    else if (a === '-h' || a === '--help') {
      console.log(`Usage: node scripts/eval_motion_metrics.js [options]
  --scope all                   Evaluate all canonical moves (default)
  --move <moveId>               Evaluate a single move with detailed per-role peaks
  --family <familyId>           Evaluate all moves in one family
  --diff <gitRef>               Compare HEAD against a baseline git commit/branch
  --export-baselines <path>     Export 101-frame baseline trajectories for physics/solve_batch_mink.py
  --eval-solved <solved.json>   Evaluate MuJoCo+Mink solved trajectories vs JS baseline
  --json <path>                 Write full JSON diagnostics (including 41-bin waveforms)
  --fail-below <score>          Exit non-zero if any evaluated move overall < score`);
      process.exit(0);
    }
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv);
  const head = loadEngineFromHead();

  let moveIds = Object.keys(head.GD.moves);
  if (opts.move) {
    if (!head.GD.moves[opts.move]) {
      console.error(`Unknown moveId: ${opts.move}`);
      process.exit(1);
    }
    moveIds = [opts.move];
  } else if (opts.family) {
    moveIds = moveIds.filter(id => head.GD.moves[id].family === opts.family);
    if (!moveIds.length) {
      console.error(`No moves found in family: ${opts.family}`);
      process.exit(1);
    }
  }

  if (opts.exportBaselines) {
    exportAllBaselines(head.ctx, head.GD, moveIds, opts.exportBaselines);
    return;
  }

  const base = opts.diff ? loadEngineFromRef(opts.diff) : null;
  const solvedMap = new Map();
  let solvedMeta = null;
  if (opts.evalSolved) {
    const solvedPayload = JSON.parse(fs.readFileSync(opts.evalSolved, 'utf8'));
    solvedMeta = { solver: solvedPayload.solver, total_time_s: solvedPayload.total_time_s };
    for (const sm of solvedPayload.moves) solvedMap.set(sm.id, sm);
  }

  const results = [];
  for (const id of moveIds) {
    const spec = getCanonicalMoveSpec(head.ctx, head.GD, id);
    if (!spec) continue;
    if (opts.evalSolved) {
      const sm = solvedMap.get(id);
      if (!sm) continue;
      const before = evaluateMoveMetrics(head.ctx, head.GD, id, spec.startSt, spec.endSt);
      const after = evaluateSolvedFrames(sm, spec);
      results.push({
        id, family: spec.family, name: spec.name,
        after, before,
        solverStats: {
          solve_time_s: sm.solve_time_s,
          max_ke_J: sm.max_ke_J,
          max_arm_torque_Nm: sm.max_arm_torque_Nm,
          fallbacks: sm.fallbacks,
          loss: sm.loss,
          momentum: sm.momentum || null,
        },
      });
    } else {
      const after = evaluateMoveMetrics(head.ctx, head.GD, id, spec.startSt, spec.endSt);
      let before = null;
      if (base && base.GD.moves[id]) {
        before = evaluateMoveMetrics(base.ctx, base.GD, id, spec.startSt, spec.endSt);
      }
      results.push({ id, family: spec.family, name: spec.name, after, before });
    }
  }

  // Print concise human-readable report
  const pad = (v, n = 5) => String(v).padStart(n);
  if (opts.move && results.length === 1) {
    const { after, before } = results[0];
    console.log(`\n=== ${after.id} [${after.family}] ${after.name} (${after.beats} | ${after.variant}) ===`);
    for (const k of ['overall', ...AXES]) {
      const lbl = (k === 'overall' ? '綜合總分' : AXIS_LABELS[k]).padEnd(10);
      const bStr = before ? `${before.scores[k].toFixed(1)} -> ` : '';
      const dStr = before ? ` (${(after.scores[k] - before.scores[k]) >= 0 ? '+' : ''}${(after.scores[k] - before.scores[k]).toFixed(1)})` : '';
      console.log(`  ${lbl}: ${bStr}${after.scores[k].toFixed(1)}${dStr}`);
    }
    console.log(`  Top Issue : ${after.topIssue}`);
    console.log(`  Peaks     : L @B${after.pkL.b} (sev=${after.pkL.v}) | F @B${after.pkF.b} (sev=${after.pkF.v})`);
    console.log(`  Physics   : selfLeg=${after.phys.sl}cm cross=${after.phys.cr}cm pairLeg=${after.phys.pl}cm head=${after.phys.hd}cm orb=${after.phys.ob}cm snap=${after.phys.sn}cm slip=${after.phys.sp}(raw:${after.phys.rawSp}) brkSlides=${after.phys.brkSlides} maxV=${after.phys.maxV}m/s`);
    // Per-role significant bins (sev >= 35)
    for (const [roleLbl, wave] of [['Leader (L)', after.waveL], ['Follower (F)', after.waveF]]) {
      const hits = [];
      const totalB = after.beats === '123567' ? 7 : 3;
      const startB = after.beats === '567' ? 5 : 1;
      for (let b = 0; b <= 40; b++) {
        if (wave.tot[b] < 35) continue;
        const beat = (startB + (b / 40) * totalB).toFixed(2);
        const parts = [];
        for (const k of AXES) {
          if (wave[k].sev[b] >= 35) parts.push(`${AXIS_LABELS[k]}=${wave[k].sev[b]}(${PART_DEFS[wave[k].pid[b]][0]})`);
        }
        hits.push(`    B${beat}: ${parts.join(', ')}`);
      }
      console.log(`\n  ${roleLbl} medium/high anomaly bins (sev >= 35): ${hits.length ? '' : 'none ✓'}`);
      for (const h of hits) console.log(h);
    }
  } else {
    const avg = (side, k) => (results.reduce((s, r) => s + r[side].scores[k], 0) / results.length).toFixed(1);
    const title = opts.evalSolved ? `Phase 5A Mink vs JS Baseline (${results.length} moves)` : `Motion Evaluation Report (${results.length} moves)`;
    console.log(`\n=== ${title} ===`);
    const header = ['overall', ...AXES].map(k => `${k}:${avg('after', k)}`).join(' | ');
    console.log(`${opts.evalSolved ? 'MINK   avg' : 'AFTER  avg'}: ${header}`);
    if (base || opts.evalSolved) {
      const bHdr = ['overall', ...AXES].map(k => `${k}:${avg('before', k)}`).join(' | ');
      console.log(`${opts.evalSolved ? 'JSBASE avg' : 'BEFORE avg'}: ${bHdr}${base ? ` (ref=${opts.diff})` : ''}`);
    }
    const sorted = [...results].sort((a, b) => a.after.scores.overall - b.after.scores.overall);
    console.log(`\nMove                              |  All | hSlf | fSlf | hNat | fNat | pClp |  Jit |  Bal | Top Issue`);
    console.log('-'.repeat(122));
    for (const r of sorted) {
      const s = r.after.scores;
      const d = r.before ? `(${(s.overall - r.before.scores.overall) >= 0 ? '+' : ''}${(s.overall - r.before.scores.overall).toFixed(0)})` : '';
      console.log(
        `${r.id.slice(0, 33).padEnd(33)} | ${pad(s.overall.toFixed(0), 4)} | ${pad(s.handSelf.toFixed(0), 4)} | ${pad(s.footSelf.toFixed(0), 4)} | ${pad(s.handNat.toFixed(0), 4)} | ${pad(s.footNat.toFixed(0), 4)} | ${pad(s.partnerClip.toFixed(0), 4)} | ${pad(s.jit.toFixed(0), 4)} | ${pad(s.balance.toFixed(0), 4)} | ${d ? d.padEnd(6) + ' ' : ''}${r.after.topIssue}`
      );
    }
  }

  if (opts.json) {
    fs.mkdirSync(path.dirname(path.resolve(opts.json)), { recursive: true });
    fs.writeFileSync(opts.json, JSON.stringify({ parts: PART_DEFS, axes: AXES, solverMeta: solvedMeta, results }, null, 2));
    console.log(`\nSaved JSON diagnostics to ${opts.json}`);
  }

  if (opts.failBelow !== null) {
    const failed = results.filter(r => r.after.scores.overall < opts.failBelow);
    if (failed.length) {
      console.error(`\nFAILED: ${failed.length} move(s) below overall ${opts.failBelow}`);
      process.exit(1);
    }
  }
}

if (require.main === module) main();

module.exports = {
  AXES, AXIS_LABELS, PART_DEFS,
  encodeRaw, formatPartShort,
  loadEngineFromHead, loadEngineFromRef,
  getCanonicalMoveSpec, evaluateMoveMetrics, evaluateSolvedFrames, evaluateFrameSequence,
};
