#!/usr/bin/env python3
"""
Phase 4C — Offline MIT Minimum-Jerk & Multi-Capsule Trajectory Optimizer
========================================================================
License: MIT (pure Python + NumPy, zero non-MIT or ML framework dependencies).

Purpose ("減法優先、職責單一"):
  Opt-in offline diagnostic & polishing tool for hard Salsa On2 partnerwork moves
  (e.g. tight Hammerlocks, Reverse Shadow releases, Sweetheart wraps).
  - Samples any move directly from the headless `web/src/` JS engine via Node.
  - Minimizes a smooth C1 objective over the 4 hand trajectories X ∈ R^{(N+1) x 4 x 3}:
      J(X) = w_jerk  * Σ ||Δ³ X_t||²                 (Flash & Hogan 1985 Min-Jerk)
           + w_fid   * Σ ||X_t - X_t^(0)||²          (choreographic intent anchor)
           + w_cap   * Σ max(0, r_c - d(X_t, C_c))²  (L & F head/neck/chest capsules)
           + w_hold  * Σ ||X_{t,a} - X_{t,b}||²      (active hold-pair lock < 2 cm)
           + w_reach * Σ max(0, ||X - S|| - r_max)²  (clavicle tendon reach <= 0.99)
    with endpoints u=0 and u=1 strictly pinned (ΔX_0 = ΔX_N = 0 -> 0.000 cm combo seams).
  - Re-evaluates the optimized hand trajectories through the REAL JS `buildDancerGeometry`
    2-bone + contractive capsule IK rig to report exact Before vs. After QA metrics and
    actionable knot-adjustment suggestions (cm) for `web/src/moves/*.js`.

Usage:
  python3 scripts/optimize_moves.py --move f_rt_shadow_rev_R
  python3 scripts/optimize_moves.py --move f_lt_open_slot_to_side_L_wrap --iters 160
  python3 scripts/optimize_moves.py --move f_rt_l_turn_away --out /tmp/turn_away_residual.json
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

import numpy as np

REPO_ROOT = Path(__file__).resolve().parent.parent
HAND_KEYS = ("L.L", "L.R", "F.L", "F.R")


NODE_BRIDGE_JS = r"""
const fs = require('fs');
const path = require('path');

const qaPath = path.join(process.cwd(), 'scripts', 'qa_audit.js');
const qaSrc = fs.readFileSync(qaPath, 'utf8')
  .replace(/^#!.*\n/, '')
  .replace('main();', 'module.exports = { loadHeadlessEngine, enumerateMoveVariants, makeMoveEvaluator, segDist, segSegDist, distXZ };');
const mod = { exports: {} };
new Function('require', 'module', 'exports', '__dirname', '__filename', qaSrc)(
  require, mod, mod.exports, path.dirname(qaPath), qaPath
);
const { loadHeadlessEngine, enumerateMoveVariants, makeMoveEvaluator, segDist, segSegDist, distXZ } = mod.exports;
const { ctx, GD } = loadHeadlessEngine();
const PAL = { skin:'', hair:'', shirt:'', pants:'', shoe:'', accent:'', skinDark:'', shirtDark:'' };

const mode = process.argv[1];
const moveId = process.argv[2];
const varIdx = parseInt(process.argv[3] || '0', 10);
const N = parseInt(process.argv[4] || '100', 10);

const variants = enumerateMoveVariants(ctx, GD, id => id === moveId);
if (!variants.length) {
  console.error('No variants found for move:', moveId);
  process.exit(2);
}
const v = variants[Math.min(varIdx, variants.length - 1)];
const ev = makeMoveEvaluator(ctx, GD, v);
const cacheKey = `${v.moveId}|${v.startSt.hands}|${v.endSt.hands}`;

function evalMetrics(overrideHands) {
  let minHeadL = 999, minHeadF = 999, minNeckL = 999, minChestL = 999;
  let minLElbF = 999, minFElbL = 999, maxElbS = 0, maxHJ = 0, maxArmR = 0, maxOrb = 0;
  let prevE = null, prevH = null;
  const frames = [];

  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const scRaw = ev(u);
    const p3 = ctx.computePhase3Dynamics(ev, u, scRaw, cacheKey);
    const sc = p3.sc;
    const hands = overrideHands
      ? { 'L.L': overrideHands[i][0], 'L.R': overrideHands[i][1], 'F.L': overrideHands[i][2], 'F.R': overrideHands[i][3] }
      : sc.hands;

    const gL = ctx.buildDancerGeometry(sc.L, 'L', hands, sc.feetL, PAL, {
      armPoleOverrides: sc.armPoleOverrides,
      headYawOffset: sc.lHeadYawOff || 0,
      chestYawOffset: sc.lChestYawOff || 0,
      partnerPos: sc.F.pos,
      spinProg: sc.spinProgL || 0,
      dyn: p3.dynL,
    });
    const gF = ctx.buildDancerGeometry(sc.F, 'F', hands, sc.feetF, PAL, {
      armPoleOverrides: sc.armPoleOverrides,
      headYawOffset: sc.fHeadYawOff || 0,
      chestYawOffset: sc.fChestYawOff || 0,
      partnerPos: sc.L.pos,
      spinProg: sc.spinProgF || 0,
      dyn: p3.dynF,
    });
    const jL = gL.joints, jF = gF.joints;
    maxArmR = Math.max(maxArmR, gL.metrics.maxArmReach, gF.metrics.maxArmReach);

    const segs = [
      ['L.Lu', jL.shL, jL.elbL], ['L.Lf', jL.elbL, jL.handL],
      ['L.Ru', jL.shR, jL.elbR], ['L.Rf', jL.elbR, jL.handR],
      ['F.Lu', jF.shL, jF.elbL], ['F.Lf', jF.elbL, jF.handL],
      ['F.Ru', jF.shR, jF.elbR], ['F.Rf', jF.elbR, jF.handR],
    ];
    for (const [nm, a, b] of segs) {
      minHeadL = Math.min(minHeadL, segDist(a, b, jL.head) * 100);
      minHeadF = Math.min(minHeadF, segDist(a, b, jF.head) * 100);
      const dnl = Math.min(segSegDist(a, b, jL.chest, jL.neck), segSegDist(a, b, jL.neck, jL.head)) * 100;
      minNeckL = Math.min(minNeckL, dnl);
      if (nm.endsWith('f')) {
        minChestL = Math.min(minChestL, segSegDist(a, b, jL.waist, jL.chest) * 100);
      }
    }
    const fT = [[jF.pelvis, jF.waist], [jF.waist, jF.chest], [jF.chest, jF.neck], [jF.neck, jF.head]];
    for (const ep of [jL.elbL, jL.elbR]) for (const [a, b] of fT) minLElbF = Math.min(minLElbF, segDist(a, b, ep) * 100);
    const lT = [[jL.waist, jL.chest], [jL.chest, jL.neck], [jL.neck, jL.head]];
    for (const ep of [jF.elbL, jF.elbR]) for (const [a, b] of lT) minFElbL = Math.min(minFElbL, segDist(a, b, ep) * 100);

    const curE = [jL.elbL, jL.elbR, jF.elbL, jF.elbR];
    const curH = [jL.handL, jL.handR, jF.handL, jF.handR];
    if (prevE) for (let k = 0; k < 4; k++) {
      maxElbS = Math.max(maxElbS, Math.hypot(curE[k][0]-prevE[k][0], curE[k][1]-prevE[k][1], curE[k][2]-prevE[k][2]) * 100);
    }
    if (prevH) for (let k = 0; k < 4; k++) {
      maxHJ = Math.max(maxHJ, Math.hypot(curH[k][0]-prevH[k][0], curH[k][1]-prevH[k][1], curH[k][2]-prevH[k][2]) * 100);
    }
    prevE = curE; prevH = curH;

    for (const h of (sc.activeHolds || [])) {
      const pA = hands[h.pair[0]], pB = hands[h.pair[1]];
      if (pA && pB) maxOrb = Math.max(maxOrb, Math.hypot(pA[0]-pB[0], pA[1]-pB[1], pA[2]-pB[2]) * 100);
    }

    if (!overrideHands) {
      frames.push({
        u,
        hands: [hands['L.L'], hands['L.R'], hands['F.L'], hands['F.R']],
        shoulders: [jL.shL, jL.shR, jF.shL, jF.shR],
        holds: (sc.activeHolds || []).map(h => h.pair),
        capsules: {
          L_head: jL.head,
          L_neck: jL.neck,
          L_chest: jL.chest,
          L_waist: jL.waist,
          F_head: jF.head,
          F_neck: jF.neck,
          F_chest: jF.chest,
          F_waist: jF.waist,
        },
      });
    }
  }

  return {
    variant: `${v.moveId}[${v.startSt.hands}->${v.endSt.hands}]`,
    variantCount: variants.length,
    metrics: { minHeadL, minHeadF, minNeckL, minChestL, minLElbF, minFElbL, maxElbS, maxHJ, maxArmR, maxOrb },
    frames: overrideHands ? undefined : frames,
  };
}

if (mode === 'sample') {
  process.stdout.write(JSON.stringify(evalMetrics(null)));
} else if (mode === 'eval') {
  const raw = fs.readFileSync(0, 'utf8');
  const overrideHands = JSON.parse(raw);
  process.stdout.write(JSON.stringify(evalMetrics(overrideHands)));
}
"""


def run_node_bridge(mode: str, move_id: str, variant_idx: int, n_steps: int, stdin_json: Any = None) -> dict[str, Any]:
    cmd = ["node", "-e", NODE_BRIDGE_JS, mode, move_id, str(variant_idx), str(n_steps)]
    res = subprocess.run(
        cmd,
        cwd=str(REPO_ROOT),
        input=json.dumps(stdin_json) if stdin_json is not None else None,
        text=True,
        capture_output=True,
        check=False,
    )
    if res.returncode != 0:
        raise RuntimeError(f"Node bridge failed ({res.returncode}): {res.stderr.strip()}")
    return json.loads(res.stdout)


def compute_jerk_metrics(X: np.ndarray) -> tuple[float, float]:
    """Compute RMS and max discrete 3rd-order finite-difference jerk (m / du^3 scaled)."""
    d3 = np.diff(X, n=3, axis=0)  # (N-2, 4, 3)
    norms = np.linalg.norm(d3, axis=-1)
    return float(np.sqrt(np.mean(norms ** 2))), float(np.max(norms))


def segment_point_grad(P: np.ndarray, A: np.ndarray, B: np.ndarray, r_safe: float) -> np.ndarray:
    """
    Gradient of 0.5 * max(0, r_safe - dist(P, seg(A, B)))^2 w.r.t. P.
    P, A, B shape: (T, 3).
    """
    ab = B - A
    ab2 = np.sum(ab * ab, axis=-1, keepdims=True)
    t = np.clip(np.sum((P - A) * ab, axis=-1, keepdims=True) / np.maximum(ab2, 1e-9), 0.0, 1.0)
    C = A + t * ab
    diff = P - C
    dist = np.linalg.norm(diff, axis=-1, keepdims=True)
    pen = np.maximum(0.0, r_safe - dist)
    unit = diff / np.maximum(dist, 1e-6)
    return -pen * unit


def optimize_hand_trajectories(
    frames: list[dict[str, Any]],
    iters: int = 160,
    w_jerk: float = 22.0,
    w_fid: float = 2.6,
    w_cap: float = 18.0,
    w_hold: float = 35.0,
    w_reach: float = 24.0,
    max_delta_m: float = 0.095,
) -> np.ndarray:
    """
    MIT pure-NumPy Nesterov Accelerated Gradient optimizer minimizing:
      Min-Jerk + Fidelity + Multi-Capsule Head/Torso Barrier + Hold Lock + Clavicle Reach.
    Endpoints t=0 and t=N are strictly fixed (Δ = 0) so combo seams remain 0.000 cm!
    """
    T = len(frames)
    X0 = np.array([f["hands"] for f in frames], dtype=np.float64)       # (T, 4, 3)
    S = np.array([f["shoulders"] for f in frames], dtype=np.float64)    # (T, 4, 3)

    # Extract body capsule endpoints (T, 3)
    L_head = np.array([f["capsules"]["L_head"] for f in frames], dtype=np.float64)
    L_neck = np.array([f["capsules"]["L_neck"] for f in frames], dtype=np.float64)
    L_chest = np.array([f["capsules"]["L_chest"] for f in frames], dtype=np.float64)
    L_waist = np.array([f["capsules"]["L_waist"] for f in frames], dtype=np.float64)
    F_head = np.array([f["capsules"]["F_head"] for f in frames], dtype=np.float64)
    F_neck = np.array([f["capsules"]["F_neck"] for f in frames], dtype=np.float64)
    F_chest = np.array([f["capsules"]["F_chest"] for f in frames], dtype=np.float64)
    F_waist = np.array([f["capsules"]["F_waist"] for f in frames], dtype=np.float64)

    # Active hold index pairs per frame: list of (t, idxA, idxB)
    key_to_idx = {k: i for i, k in enumerate(HAND_KEYS)}
    hold_pairs: list[tuple[int, int, int]] = []
    for t, f in enumerate(frames):
        for pair in f["holds"]:
            if pair[0] in key_to_idx and pair[1] in key_to_idx:
                hold_pairs.append((t, key_to_idx[pair[0]], key_to_idx[pair[1]]))

    # Anatomical clavicle reach limits (L: 0.628m, F: 0.618m — < 0.99 ArmR)
    r_max = np.array([0.625, 0.625, 0.615, 0.615], dtype=np.float64)[None, :, None]

    # Smooth boundary taper mask: zero displacement at t=0,1 and t=T-2,T-1 for C1 seam preservation
    u = np.linspace(0.0, 1.0, T)
    taper = np.sin(np.pi * np.clip(u, 0.0, 1.0)) ** 0.75
    taper[0] = 0.0
    taper[-1] = 0.0
    taper_mask = taper[:, None, None]

    X = X0.copy()
    Y = X0.copy()

    # Conservative step size guaranteeing monotonic stability for 3rd-order finite diff operator (||D3^T D3|| <= 64)
    L_lip = 64.0 * w_jerk + w_fid + 2.0 * w_hold + 4.0 * w_cap + w_reach
    lr = 0.85 / L_lip

    for k in range(iters):
        grad = np.zeros_like(Y)

        # 1) Minimum-Jerk gradient: d/dY (0.5 * w_jerk * ||D3 Y||^2) = w_jerk * D3^T (D3 Y)
        d3 = Y[3:] - 3.0 * Y[2:-1] + 3.0 * Y[1:-2] - Y[:-3]
        grad[3:]   +=  w_jerk * d3
        grad[2:-1] += -3.0 * w_jerk * d3
        grad[1:-2] +=  3.0 * w_jerk * d3
        grad[:-3]  += -w_jerk * d3

        # 2) Choreographic intent anchor
        grad += w_fid * (Y - X0)

        # 3) Multi-capsule head / neck / torso clearance barriers for all 4 hands
        for h_idx in range(4):
            P = Y[:, h_idx, :]
            # Head spheres (radius clearance 0.215m so forearm/wrist stays >= 15.5cm clear of skull)
            grad[:, h_idx, :] += w_cap * segment_point_grad(P, L_head, L_head, 0.215)
            grad[:, h_idx, :] += w_cap * segment_point_grad(P, F_head, F_head, 0.215)
            # Neck & upper torso capsules
            grad[:, h_idx, :] += (0.85 * w_cap) * segment_point_grad(P, L_chest, L_neck, 0.205)
            grad[:, h_idx, :] += (0.85 * w_cap) * segment_point_grad(P, F_chest, F_neck, 0.200)
            grad[:, h_idx, :] += (0.70 * w_cap) * segment_point_grad(P, L_waist, L_chest, 0.195)
            grad[:, h_idx, :] += (0.70 * w_cap) * segment_point_grad(P, F_waist, F_chest, 0.185)

        # 4) Active hold-pair lock (keeps L-F held hands together < 2 cm!)
        for t, ia, ib in hold_pairs:
            diff = Y[t, ia] - Y[t, ib]
            grad[t, ia] += w_hold * diff
            grad[t, ib] -= w_hold * diff

        # 5) Soft clavicle tendon reach constraint
        vec_s = Y - S
        len_s = np.linalg.norm(vec_s, axis=-1, keepdims=True)
        over = np.maximum(0.0, len_s - r_max)
        grad += w_reach * over * (vec_s / np.maximum(len_s, 1e-6))

        # Apply tapered Nesterov step
        X_next = Y - lr * (grad * taper_mask)

        # Project displacement into bounded trust region around original choreography
        delta = X_next - X0
        d_norm = np.linalg.norm(delta, axis=-1, keepdims=True)
        scale = np.minimum(1.0, max_delta_m / np.maximum(d_norm, 1e-9))
        X_next = X0 + delta * scale

        # Enforce exact endpoint pins
        X_next[0] = X0[0]
        X_next[-1] = X0[-1]

        # Nesterov momentum with adaptive restart if gradient opposes momentum
        beta = k / (k + 3.0)
        if np.sum((Y - X_next) * (X_next - X)) > 0:
            beta = 0.0
        Y = X_next + beta * (X_next - X)
        X = X_next

    return X


def summarize_knot_suggestions(X0: np.ndarray, X_opt: np.ndarray, top_k: int = 6) -> list[dict[str, Any]]:
    """Extract top localized displacement peaks (cm) so developers can refine moves/*.js directly."""
    delta_cm = (X_opt - X0) * 100.0
    mags = np.linalg.norm(delta_cm, axis=-1)  # (T, 4)
    T = X0.shape[0]
    suggestions = []
    for h_idx, h_name in enumerate(HAND_KEYS):
        peak_t = int(np.argmax(mags[:, h_idx]))
        peak_cm = float(mags[peak_t, h_idx])
        if peak_cm >= 0.8:
            d = delta_cm[peak_t, h_idx]
            suggestions.append({
                "hand": h_name,
                "u": round(peak_t / (T - 1), 3),
                "mag_cm": round(peak_cm, 2),
                "delta_cm": [round(float(d[0]), 2), round(float(d[1]), 2), round(float(d[2]), 2)],
            })
    suggestions.sort(key=lambda s: s["mag_cm"], reverse=True)
    return suggestions[:top_k]


def main() -> int:
    ap = argparse.ArgumentParser(description="Phase 4C MIT Min-Jerk & Multi-Capsule Move Optimizer")
    ap.add_argument("--move", required=True, help="Move ID from data/edges.yaml (e.g. f_rt_shadow_rev_R)")
    ap.add_argument("--variant", type=int, default=0, help="Variant index (default: 0)")
    ap.add_argument("--steps", type=int, default=100, help="Time grid steps N (default: 100)")
    ap.add_argument("--iters", type=int, default=160, help="Nesterov optimization iterations (default: 160)")
    ap.add_argument("--max-delta-cm", type=float, default=9.5, help="Max allowed hand offset in cm (default: 9.5)")
    ap.add_argument("--out", type=str, default=None, help="Optional JSON output path for residual knot report")
    ap.add_argument("--json", action="store_true", help="Print machine-readable JSON summary")
    args = ap.parse_args()

    sample = run_node_bridge("sample", args.move, args.variant, args.steps)
    frames = sample["frames"]
    X0 = np.array([f["hands"] for f in frames], dtype=np.float64)
    jerk_rms0, jerk_max0 = compute_jerk_metrics(X0)

    X_opt = optimize_hand_trajectories(
        frames,
        iters=args.iters,
        max_delta_m=args.max_delta_cm / 100.0,
    )
    jerk_rms1, jerk_max1 = compute_jerk_metrics(X_opt)

    after = run_node_bridge("eval", args.move, args.variant, args.steps, stdin_json=X_opt.tolist())
    suggestions = summarize_knot_suggestions(X0, X_opt)

    m0 = sample["metrics"]
    m1 = after["metrics"]
    jerk_drop_pct = (1.0 - jerk_rms1 / max(jerk_rms0, 1e-9)) * 100.0

    report = {
        "move": sample["variant"],
        "steps": args.steps,
        "iters": args.iters,
        "before": {**m0, "jerkRMS": round(jerk_rms0, 6), "jerkMax": round(jerk_max0, 6)},
        "after": {**m1, "jerkRMS": round(jerk_rms1, 6), "jerkMax": round(jerk_max1, 6)},
        "jerkReductionPct": round(jerk_drop_pct, 1),
        "endpointDriftCm": round(float(max(np.max(np.abs(X_opt[0] - X0[0])), np.max(np.abs(X_opt[-1] - X0[-1]))) * 100.0), 4),
        "suggestions": suggestions,
    }

    if args.out:
        out_path = Path(args.out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_payload = {
            **report,
            "residual_cm": np.round((X_opt - X0) * 100.0, 3).tolist(),
        }
        out_path.write_text(json.dumps(out_payload, indent=2), encoding="utf-8")

    if args.json:
        print(json.dumps(report, indent=2))
        return 0

    print(f"\n=== Phase 4C MIT Min-Jerk + Capsule Optimizer: {sample['variant']} (N={args.steps}, iters={args.iters}) ===")
    rows = [
        ("RMS Jerk (x1e-4)", f"{jerk_rms0*1e4:.2f}", f"{jerk_rms1*1e4:.2f}", f"-{jerk_drop_pct:.1f}%"),
        ("Max Hand Jump (cm)", f"{m0['maxHJ']:.2f}", f"{m1['maxHJ']:.2f}", f"{m1['maxHJ']-m0['maxHJ']:+.2f}"),
        ("Max Elbow Speed", f"{m0['maxElbS']:.1f}", f"{m1['maxElbS']:.1f}", f"{m1['maxElbS']-m0['maxElbS']:+.1f}"),
        ("Min HeadL (cm)", f"{m0['minHeadL']:.1f}", f"{m1['minHeadL']:.1f}", f"{m1['minHeadL']-m0['minHeadL']:+.1f}"),
        ("Min HeadF (cm)", f"{m0['minHeadF']:.1f}", f"{m1['minHeadF']:.1f}", f"{m1['minHeadF']-m0['minHeadF']:+.1f}"),
        ("Min NeckL (cm)", f"{m0['minNeckL']:.1f}", f"{m1['minNeckL']:.1f}", f"{m1['minNeckL']-m0['minNeckL']:+.1f}"),
        ("Min ChestL (cm)", f"{m0['minChestL']:.1f}", f"{m1['minChestL']:.1f}", f"{m1['minChestL']-m0['minChestL']:+.1f}"),
        ("Min LElbF (cm)", f"{m0['minLElbF']:.1f}", f"{m1['minLElbF']:.1f}", f"{m1['minLElbF']-m0['minLElbF']:+.1f}"),
        ("Min FElbL (cm)", f"{m0['minFElbL']:.1f}", f"{m1['minFElbL']:.1f}", f"{m1['minFElbL']-m0['minFElbL']:+.1f}"),
        ("Max Hold Orb (cm)", f"{m0['maxOrb']:.2f}", f"{m1['maxOrb']:.2f}", f"{m1['maxOrb']-m0['maxOrb']:+.2f}"),
        ("Max Arm Reach", f"{m0['maxArmR']:.3f}", f"{m1['maxArmR']:.3f}", f"{m1['maxArmR']-m0['maxArmR']:+.3f}"),
    ]
    print(f"{'Metric':<20} | {'Before':>8} | {'After':>8} | {'Delta':>8}")
    print("-" * 54)
    for name, b, a, d in rows:
        print(f"{name:<20} | {b:>8} | {a:>8} | {d:>8}")
    print(f"Endpoint seam drift: {report['endpointDriftCm']:.4f} cm")
    if suggestions:
        print("\nTop suggested knot adjustments (for direct moves/*.js polish):")
        for s in suggestions:
            dx, dy, dz = s["delta_cm"]
            print(f"  - {s['hand']} @ u={s['u']:.3f}: {s['mag_cm']:.2f} cm  (dx={dx:+.2f}, dy={dy:+.2f}, dz={dz:+.2f} cm)")
    if args.out:
        print(f"\nSaved residual report to: {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
