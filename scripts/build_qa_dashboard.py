#!/usr/bin/env python3
"""
Motion QA Dashboard Builder (`scripts/build_qa_dashboard.py`)

Consumes:
  - `--baselines`: all58_baselines.json (from `eval_motion_metrics.js --export-baselines`)
  - `--solved`:    all58_mink_solved.json (from `physics/solve_batch_mink.py`)
  - `--eval`:      all58_eval_compare.json (from `eval_motion_metrics.js --eval-solved --json`)

Produces a self-contained, theme-adaptive, standalone HTML Motion QA Dashboard
with:
  - Synchronized Side-by-Side 3D playback (JS Baseline vs Phase 5A MuJoCo+Mink)
  - Live Bi-Anchor (Ball / Heel) & Coulomb Momentum Brake-Slide floor rings
  - Interactive Dual Leader (L) & Follower (F) 7-Axis Waveforms (hover-to-isolate & click-to-scrub)
  - Full 58-move filterable/sortable table, 7-axis score deltas, MuJoCo KE/Torque & Loss diagnostics
  - Ultra-compact gzip-compressed Int16 trajectory payload decoded via native browser DecompressionStream
"""

from __future__ import annotations
import argparse
import base64
import gzip
import json
import math
import struct
from pathlib import Path

JOINT_ORDER = [
    "pelvis", "waist", "chest", "neck", "head",
    "shL", "shR", "hipL", "hipR",
    "elbL", "elbR", "handL", "handR",
    "kneeL", "kneeR", "ankleL", "ankleR",
]
# 17 body joints + 6 foot points (heelL, ballL, toeL, heelR, ballR, toeR) = 23 points * 3 = 69 int16s
# + yaw (mrad), headYawOff (mrad) = 2 int16s -> 71 int16s per dancer -> 142 int16s per frame


def _q_mm(v: float) -> int:
    iv = int(round(float(v) * 1000.0))
    return -32767 if iv < -32767 else (32767 if iv > 32767 else iv)


def _pack_role_frame(role_obj: dict) -> list[int]:
    j = role_obj["j"]
    vals: list[int] = []
    for k in JOINT_ORDER:
        p = j[k]
        vals.append(_q_mm(p[0]))
        vals.append(_q_mm(p[1]))
        vals.append(_q_mm(p[2]))
    for fk in ("footGeoL", "footGeoR"):
        fg = j[fk]
        for pt_k in ("heel", "ball", "toe"):
            p = fg[pt_k]
            vals.append(_q_mm(p[0]))
            vals.append(_q_mm(p[1]))
            vals.append(_q_mm(p[2]))
    vals.append(_q_mm(role_obj.get("yaw", 0.0)))
    vals.append(_q_mm(role_obj.get("headYawOff", 0.0)))
    return vals


HOLD_PAIR_CODES = [
    ("L.L", "F.L"),
    ("L.L", "F.R"),
    ("L.R", "F.L"),
    ("L.R", "F.R"),
]


def _pack_holds_mask(active_holds: list[dict]) -> int:
    mask = 0
    for h in active_holds or []:
        pair = h.get("pair")
        if not pair or len(pair) < 2:
            continue
        t = (pair[0], pair[1])
        for bit, code in enumerate(HOLD_PAIR_CODES):
            if t == code:
                mask |= (1 << bit)
    return mask


def _pack_foot_state_byte(fs: dict | None) -> int:
    """Pack L/F anchor (ball=0, heel=1) and regime (swing=0, stick=1, brake=2) into 12-bit int."""
    if not fs:
        return 0
    reg_map = {"w": 0, "k": 1, "b": 2}
    code = 0
    shift = 0
    for r in ("L", "F"):
        fr = fs.get(r, {})
        for s in ("L", "R"):
            a = 1 if fr.get(f"a{s}") == "h" else 0
            rg = reg_map.get(fr.get(f"r{s}", "w"), 0)
            v = (a << 2) | rg  # 3 bits per foot -> 12 bits total
            code |= (v << shift)
            shift += 3
    return code


def build_compact_payload(base_path: Path, solved_path: Path, eval_path: Path, n_keys: int = 41) -> dict:
    base_data = json.loads(base_path.read_text(encoding="utf-8"))
    solved_data = json.loads(solved_path.read_text(encoding="utf-8"))
    eval_data = json.loads(eval_path.read_text(encoding="utf-8"))

    base_map = {m["id"]: m for m in base_data["moves"]}
    solved_map = {m["id"]: m for m in solved_data["moves"]}

    # Sample indices 0..100 -> n_keys (41 bins matching waveforms 1:1!)
    sample_idx = [int(round(k * 100.0 / (n_keys - 1))) for k in range(n_keys)]

    moves_meta = []
    # Binary stream: for each move (in eval order):
    #   base_frames: n_keys * 142 int16
    #   mink_frames: n_keys * 142 int16
    raw_int16 = []

    for row in eval_data["results"]:
        mid = row["id"]
        bm = base_map.get(mid)
        sm = solved_map.get(mid)
        if not bm or not sm:
            continue

        holds_mask = []
        foot_states = []
        for idx in sample_idx:
            bf = bm["frames"][idx]
            sf = sm["frames"][idx]
            raw_int16.extend(_pack_role_frame(bf["L"]))
            raw_int16.extend(_pack_role_frame(bf["F"]))
            holds_mask.append(_pack_holds_mask(bf.get("activeHolds", [])))
            foot_states.append(_pack_foot_state_byte(sf.get("footState")))
        for idx in sample_idx:
            sf = sm["frames"][idx]
            raw_int16.extend(_pack_role_frame(sf["L"]))
            raw_int16.extend(_pack_role_frame(sf["F"]))

        moves_meta.append({
            "id": mid,
            "family": row["family"],
            "name": row["name"],
            "beats": row["after"]["beats"],
            "variant": row["after"]["variant"],
            "base": {
                "scores": row["before"]["scores"],
                "pkAll": row["before"]["pkAll"],
                "pkL": row["before"]["pkL"],
                "pkF": row["before"]["pkF"],
                "topIssue": row["before"]["topIssue"],
                "phys": row["before"]["phys"],
                "waveL": row["before"]["waveL"],
                "waveF": row["before"]["waveF"],
            },
            "mink": {
                "scores": row["after"]["scores"],
                "pkAll": row["after"]["pkAll"],
                "pkL": row["after"]["pkL"],
                "pkF": row["after"]["pkF"],
                "topIssue": row["after"]["topIssue"],
                "phys": row["after"]["phys"],
                "waveL": row["after"]["waveL"],
                "waveF": row["after"]["waveF"],
            },
            "solver": row.get("solverStats") or {},
            "holds": holds_mask,
            "fstate": foot_states,
        })

    # Pack int16 binary little-endian and gzip
    packed_bytes = struct.pack(f"<{len(raw_int16)}h", *raw_int16)
    gz_traj = gzip.compress(packed_bytes, compresslevel=9)
    traj_b64 = base64.b64encode(gz_traj).decode("ascii")

    meta_obj = {
        "nKeys": n_keys,
        "stride": 142,
        "solverMeta": eval_data.get("solverMeta") or {"solver": solved_data.get("solver"), "total_time_s": solved_data.get("total_time_s")},
        "parts": eval_data["parts"],
        "axes": eval_data["axes"],
        "moves": moves_meta,
    }
    gz_meta = gzip.compress(json.dumps(meta_obj, separators=(",", ":"), ensure_ascii=False).encode("utf-8"), compresslevel=9)
    meta_b64 = base64.b64encode(gz_meta).decode("ascii")

    return {
        "n_moves": len(moves_meta),
        "meta_b64": meta_b64,
        "traj_b64": traj_b64,
        "meta_kb": len(gz_meta) / 1024.0,
        "traj_kb": len(gz_traj) / 1024.0,
    }


HTML_TEMPLATE = r"""<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Salsa On2 Motion QA Dashboard — Phase 5A Momentum Bi-Anchor Stick-Slip</title>
  <script src="https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js"></script>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0; }
    .tabular-nums { font-variant-numeric: tabular-nums; }
    .scroll-thin::-webkit-scrollbar { width: 6px; height: 6px; }
    .scroll-thin::-webkit-scrollbar-thumb { background: var(--border); border-radius: 999px; }
    canvas { touch-action: none; }
  </style>
</head>
<body class="bg-[var(--background)] text-[var(--foreground)] antialiased min-h-screen">
  <div id="loading-banner" class="p-8 text-center text-sm text-[var(--muted-foreground)]">
    正在解壓 58 組 Salsa On2 雙人 3D 物理軌跡與 7 軸診斷波形…
  </div>

  <div id="app" class="hidden max-w-[1680px] mx-auto px-3 sm:px-5 py-4 space-y-4">
    <!-- Header -->
    <header class="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-3 border-b border-[var(--border)]">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-lg sm:text-xl font-bold tracking-tight">Salsa On2 Motion QA Dashboard</h1>
          <span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)]">Phase 5A · Momentum Bi-Anchor Stick-Slip</span>
        </div>
        <p id="solver-subtitle" class="text-xs text-[var(--muted-foreground)] mt-1"></p>
      </div>
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <span class="px-2.5 py-1 rounded-md border border-[var(--border)] bg-[var(--card)]">🟢 腳球靜摩擦鎖定</span>
        <span class="px-2.5 py-1 rounded-md border border-[var(--border)] bg-[var(--card)]">🔵 腳跟軸轉 Pivot</span>
        <span class="px-2.5 py-1 rounded-md border border-[var(--border)] bg-[var(--card)]">🟠 動量煞車微滑</span>
      </div>
    </header>

    <!-- Global KPI Cards -->
    <section id="kpi-strip" class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5"></section>

    <!-- 7-Axis Global Comparison Bar -->
    <section class="rounded-xl border border-[var(--border)] bg-[var(--card)] p-3">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
        <h2 class="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">全庫 58 動作 · 7 軸平均分數（點擊任一向度卡片即可由低→高排序）</h2>
        <span id="global-friction-summary" class="text-xs font-mono text-[var(--muted-foreground)]"></span>
      </div>
      <div id="axis-global-grid" class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2"></div>
    </section>

    <!-- Main Workspace: Move List + Inspector -->
    <section class="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
      <!-- Left Move Browser -->
      <aside class="xl:col-span-5 rounded-xl border border-[var(--border)] bg-[var(--card)] overflow-hidden flex flex-col">
        <div class="p-3 border-b border-[var(--border)] space-y-2">
          <div class="flex gap-2">
            <input id="search-input" type="text" placeholder="搜尋動作名稱 / ID…"
              class="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] placeholder:text-[var(--placeholder)] focus:outline-none focus:border-[var(--primary)]" />
            <select id="sort-select" class="px-2 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)]">
              <optgroup label="綜合排序">
                <option value="score_asc">綜合總分 低→高</option>
                <option value="score_desc">綜合總分 高→低</option>
                <option value="gain_desc">進步幅度 大→小</option>
                <option value="brake_desc">煞車微滑幀數 多→少</option>
                <option value="heel_desc">腳跟軸轉幀數 多→少</option>
                <option value="loss_desc">Loss 高→低</option>
                <option value="vcom_desc">最大動量速度 v_CoM</option>
              </optgroup>
              <optgroup label="依單一向度 低→高">
                <option value="ax_handSelf_asc">1.手自穿模 低→高</option>
                <option value="ax_footSelf_asc">2.腳自穿模 低→高</option>
                <option value="ax_handNat_asc">3.手自然度 低→高</option>
                <option value="ax_footNat_asc">4.腳自然度 低→高</option>
                <option value="ax_partnerClip_asc">5.雙人碰撞 低→高</option>
                <option value="ax_jit_asc">6.閃爍跳針 低→高</option>
                <option value="ax_balance_asc">7.重心平衡 低→高</option>
              </optgroup>
            </select>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <select id="family-select" class="px-2 py-1 text-xs rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] max-w-[150px]">
              <option value="all">全部家族 (13)</option>
            </select>
            <button data-chip="all" class="filter-chip px-2 py-1 text-xs rounded-md border font-medium transition">全部</button>
            <button data-chip="brake" class="filter-chip px-2 py-1 text-xs rounded-md border font-medium transition">🟠 煞車</button>
            <button data-chip="heel" class="filter-chip px-2 py-1 text-xs rounded-md border font-medium transition">🔵 腳跟</button>
            <button data-chip="improved" class="filter-chip px-2 py-1 text-xs rounded-md border font-medium transition">📈 +20↑</button>
            <button data-chip="low" class="filter-chip px-2 py-1 text-xs rounded-md border font-medium transition">⚠️ &lt;70</button>
          </div>
          <div class="flex items-center justify-between gap-2 text-xs">
            <span id="list-count" class="text-[var(--muted-foreground)] font-mono"></span>
            <div class="inline-flex items-center gap-1">
              <span class="text-[var(--muted-foreground)]">列表分數:</span>
              <div class="inline-flex rounded-md border border-[var(--border)] overflow-hidden">
                <button data-lside="mink" class="lside-btn px-2 py-0.5 font-medium">Mink</button>
                <button data-lside="base" class="lside-btn px-2 py-0.5 font-medium">JS</button>
              </div>
            </div>
          </div>
        </div>
        <!-- Sticky 8-Column Clickable Axis Sort Header -->
        <div id="list-axis-header" class="grid grid-cols-8 gap-1 px-2.5 py-1.5 bg-[var(--background)] border-b border-[var(--border)] text-xs font-medium"></div>
        <div id="move-list" class="divide-y divide-[var(--border)] max-h-[680px] overflow-y-auto scroll-thin"></div>
      </aside>

      <!-- Right 3D Stage + Waveforms + Diagnostics -->
      <main class="xl:col-span-7 space-y-3 min-w-0">
        <!-- Selected Move Title & Controls -->
        <div class="rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 space-y-3">
          <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <h2 id="mv-title" class="text-base font-bold truncate"></h2>
                <span id="mv-beats-badge" class="px-2 py-0.5 rounded text-xs font-mono font-semibold border border-[var(--border)] bg-[var(--background)]"></span>
                <span id="mv-loss-badge" class="px-2 py-0.5 rounded text-xs font-semibold"></span>
              </div>
              <p id="mv-subtitle" class="text-xs text-[var(--muted-foreground)] font-mono mt-0.5 truncate"></p>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <div class="text-right">
                <div class="text-xs text-[var(--muted-foreground)]">綜合總分 (JS → Mink)</div>
                <div id="mv-score-hero" class="text-base font-bold font-mono tabular-nums"></div>
              </div>
            </div>
          </div>

          <!-- Synchronized Side-by-Side 3D Canvases -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div class="relative rounded-lg border border-[var(--border)] bg-[var(--background)] overflow-hidden">
              <div class="absolute top-2 left-2 z-10 flex items-center gap-1.5 px-2 py-0.5 rounded bg-[var(--card)]/90 border border-[var(--border)] text-xs font-semibold">
                <span>JS Baseline (Phase 1–4B)</span>
                <span id="badge-base-score" class="font-mono"></span>
              </div>
              <div id="hud-base-top" class="absolute bottom-2 left-2 right-2 z-10 text-xs font-mono px-2 py-1 rounded bg-[var(--card)]/85 border border-[var(--border)] truncate"></div>
              <canvas id="cv-base" class="w-full h-[300px] sm:h-[340px] block cursor-grab active:cursor-grabbing"></canvas>
            </div>

            <div class="relative rounded-lg border border-[var(--primary)] bg-[var(--background)] overflow-hidden">
              <div class="absolute top-2 left-2 right-2 z-10 flex flex-wrap items-center justify-between gap-1 pointer-events-none">
                <div class="flex items-center gap-1.5 px-2 py-0.5 rounded bg-[var(--card)]/90 border border-[var(--primary)] text-xs font-semibold">
                  <span>Phase 5A · Mink</span>
                  <span id="badge-mink-score" class="font-mono"></span>
                </div>
                <div id="hud-mink-foot" class="text-xs font-mono px-2 py-0.5 rounded bg-[var(--card)]/90 border border-[var(--border)] truncate max-w-full"></div>
              </div>
              <div id="hud-mink-top" class="absolute bottom-2 left-2 right-2 z-10 text-xs font-mono px-2 py-1 rounded bg-[var(--card)]/85 border border-[var(--border)] truncate"></div>
              <canvas id="cv-mink" class="w-full h-[300px] sm:h-[340px] block cursor-grab active:cursor-grabbing"></canvas>
            </div>
          </div>

          <!-- Playback & Camera Controls -->
          <div class="flex flex-wrap items-center gap-2 pt-1">
            <button id="btn-play" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 transition">⏸ 暫停</button>
            <button id="btn-peak" class="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)] transition">🎯 跳至最高異常</button>
            <div class="flex items-center gap-1 text-xs">
              <button data-spd="0.25" class="spd-btn px-2 py-1 rounded border border-[var(--border)]">0.25×</button>
              <button data-spd="0.5" class="spd-btn px-2 py-1 rounded border border-[var(--border)]">0.5×</button>
              <button data-spd="1" class="spd-btn px-2 py-1 rounded border border-[var(--border)]">1×</button>
            </div>
            <div class="flex-1 min-w-[160px] flex items-center gap-2">
              <input id="scrub-slider" type="range" min="0" max="1000" value="0" class="w-full accent-[var(--primary)]" />
              <span id="beat-readout" class="text-xs font-mono tabular-nums w-16 text-right">B1.00</span>
            </div>
            <div class="flex flex-wrap items-center gap-1 text-xs">
              <button data-cam="iso" class="cam-btn px-2 py-1 rounded border border-[var(--border)]">Iso</button>
              <button data-cam="front" class="cam-btn px-2 py-1 rounded border border-[var(--border)]">Front</button>
              <button data-cam="side" class="cam-btn px-2 py-1 rounded border border-[var(--border)]">Side</button>
              <button data-cam="top" class="cam-btn px-2 py-1 rounded border border-[var(--border)]">Top</button>
              <button data-cam="feet" class="cam-btn px-2 py-1 rounded border border-[var(--border)]">Feet</button>
              <button id="btn-friction-ring" class="px-2 py-1 rounded border border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)] font-medium">摩擦環 ON</button>
            </div>
          </div>
        </div>

        <!-- Dual Leader / Follower 7-Axis Waveforms -->
        <div class="rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">7 軸異常診斷波形（滑過查看元兇 / 點擊跳轉 3D 幀）</h3>
              <div class="inline-flex rounded-md border border-[var(--border)] overflow-hidden text-xs">
                <button data-wmode="mink" class="wmode-btn px-2.5 py-0.5 font-medium">Mink Phase 5A</button>
                <button data-wmode="base" class="wmode-btn px-2.5 py-0.5 font-medium">JS Baseline</button>
              </div>
            </div>
            <div id="wave-axis-chips" class="flex flex-wrap items-center gap-1 text-xs"></div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div class="space-y-1">
              <div class="flex items-center justify-between text-xs">
                <span class="font-semibold">Leader (L · 綠)</span>
                <span id="wave-tip-L" class="font-mono text-[var(--muted-foreground)] truncate max-w-[72%]"></span>
              </div>
              <canvas id="wave-L" class="w-full h-[132px] rounded-lg border border-[var(--border)] bg-[var(--background)] block cursor-crosshair"></canvas>
            </div>
            <div class="space-y-1">
              <div class="flex items-center justify-between text-xs">
                <span class="font-semibold">Follower (F · 粉紅)</span>
                <span id="wave-tip-F" class="font-mono text-[var(--muted-foreground)] truncate max-w-[72%]"></span>
              </div>
              <canvas id="wave-F" class="w-full h-[132px] rounded-lg border border-[var(--border)] bg-[var(--background)] block cursor-crosshair"></canvas>
            </div>
          </div>
        </div>

        <!-- Per-Move 7-Axis Diff + MuJoCo Physics & Momentum Telemetry -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div class="lg:col-span-7 rounded-xl border border-[var(--border)] bg-[var(--card)] p-3">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)] mb-2">單動作 7 軸細項對照 (JS → Mink)</h3>
            <div id="mv-axis-detail" class="grid grid-cols-2 sm:grid-cols-4 gap-2"></div>
          </div>
          <div class="lg:col-span-5 rounded-xl border border-[var(--border)] bg-[var(--card)] p-3">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)] mb-2">MuJoCo 逆動力學 · 動量與摩擦診斷</h3>
            <div id="mv-physics-detail" class="grid grid-cols-2 gap-2 text-xs"></div>
          </div>
        </div>
      </main>
    </section>
  </div>

  <script>
  const META_GZ_B64 = "/*__META_GZ_B64__*/";
  const TRAJ_GZ_B64 = "/*__TRAJ_GZ_B64__*/";

  const AXIS_META = {
    handSelf:    { label: '1.手自穿模', short: '手穿', color: '#a855f7' },
    footSelf:    { label: '2.腳自穿模', short: '腳穿', color: '#ef4444' },
    handNat:     { label: '3.手自然度', short: '手自', color: '#3b82f6' },
    footNat:     { label: '4.腳自然度', short: '腳自', color: '#f97316' },
    partnerClip: { label: '5.雙人碰撞', short: '雙碰', color: '#22c55e' },
    jit:         { label: '6.閃爍跳針', short: '跳針', color: '#eab308' },
    balance:     { label: '7.重心平衡', short: '平衡', color: '#14b8a6' },
  };
  const HOLD_PAIRS = [['L.L','F.L'], ['L.L','F.R'], ['L.R','F.L'], ['L.R','F.R']];

  async function gunzipBase64(b64) {
    const binStr = atob(b64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
    const ds = new DecompressionStream('gzip');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  const ui = {
    meta: null,
    trajI16: null,
    moveIndexMap: new Map(),
    filtered: [],
    selectedId: null,
    chip: 'all',
    family: 'all',
    search: '',
    sort: 'score_asc',
    listSide: 'mink',
    playing: true,
    speed: 0.5,
    u: 0,
    lastTs: 0,
    waveMode: 'mink',
    isolateAxis: null,
    showFrictionRing: true,
    cam: { preset: 'iso', yaw: 0.72, pitch: 0.40, dist: 3.65, target: [0, 0.96, 0] },
    drag: { active: false, x: 0, y: 0 },
  };

  function scoreTone(sc) {
    if (sc >= 85) return 'text-[var(--success)]';
    if (sc >= 65) return 'text-[var(--warning)]';
    return 'text-[var(--error)]';
  }
  function cellBadgeClass(sc) {
    if (sc < 40) return 'bg-[var(--error)]/18 text-[var(--error)] font-bold';
    if (sc < 70) return 'bg-[var(--warning)]/16 text-[var(--warning)] font-semibold';
    if (sc >= 85) return 'bg-[var(--success)]/12 text-[var(--success)]';
    return 'bg-[var(--background)] text-[var(--foreground)]';
  }
  function deltaTone(d) {
    if (d > 1.5) return 'text-[var(--success)]';
    if (d < -1.5) return 'text-[var(--error)]';
    return 'text-[var(--muted-foreground)]';
  }
  function fmtDelta(d) { return (d >= 0 ? '+' : '') + d.toFixed(1); }

  function decodeRawVal(rawByte, fmt) {
    if (fmt === 'cm02') return (rawByte * 0.2).toFixed(1) + 'cm';
    if (fmt === 'cm05') return (rawByte * 0.5).toFixed(1) + 'cm';
    if (fmt === 'neg05') return '-' + (rawByte * 0.5).toFixed(0) + 'cm';
    if (fmt === 'deg') return rawByte + '°';
    if (fmt === 'pct') return rawByte + '%';
    if (fmt === 'slip') return rawByte + 'cm/拍';
    if (fmt === 'reach') return (0.70 + rawByte * 0.002).toFixed(2);
    if (fmt === 'snap') return (rawByte * 0.1).toFixed(1) + 'cm';
    return '';
  }

  function decodeFootState(bits) {
    const out = {};
    let shift = 0;
    const regNames = ['swing', 'stick', 'brake'];
    for (const r of ['L', 'F']) {
      out[r] = {};
      for (const s of ['L', 'R']) {
        const v = (bits >> shift) & 7;
        shift += 3;
        out[r]['a' + s] = (v >> 2) & 1 ? 'heel' : 'ball';
        out[r]['r' + s] = regNames[v & 3] || 'swing';
      }
    }
    return out;
  }

  function samplePose(moveIdx, isMink, u) {
    const nK = ui.meta.nKeys;
    const stride = ui.meta.stride; // 142
    const moveBlock = nK * stride * 2;
    const baseOff = moveIdx * moveBlock + (isMink ? nK * stride : 0);
    const fPos = Math.max(0, Math.min(nK - 1, u * (nK - 1)));
    const k0 = Math.floor(fPos);
    const k1 = Math.min(nK - 1, k0 + 1);
    const t = fPos - k0;
    const o0 = baseOff + k0 * stride;
    const o1 = baseOff + k1 * stride;
    const arr = ui.trajI16;

    const readRole = (roleOff) => {
      const pts = new Array(23);
      for (let p = 0; p < 23; p++) {
        const idx0 = o0 + roleOff + p * 3;
        const idx1 = o1 + roleOff + p * 3;
        pts[p] = [
          (arr[idx0]     + (arr[idx1]     - arr[idx0])     * t) * 0.001,
          (arr[idx0 + 1] + (arr[idx1 + 1] - arr[idx0 + 1]) * t) * 0.001,
          (arr[idx0 + 2] + (arr[idx1 + 2] - arr[idx0 + 2]) * t) * 0.001,
        ];
      }
      const y0 = arr[o0 + roleOff + 69] * 0.001, y1 = arr[o1 + roleOff + 69] * 0.001;
      const h0 = arr[o0 + roleOff + 70] * 0.001, h1 = arr[o1 + roleOff + 70] * 0.001;
      // Angle-safe short-arc lerp
      let dy = y1 - y0;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      let dh = h1 - h0;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      return { pts, yaw: y0 + dy * t, headOff: h0 + dh * t };
    };
    return { L: readRole(0), F: readRole(71), kNear: Math.round(fPos) };
  }

  // ---- 3D Canvas Renderer ----
  function getThemeColors() {
    const cs = getComputedStyle(document.documentElement);
    const isLight = document.documentElement.classList.contains('light');
    return {
      isLight,
      bg: cs.getPropertyValue('--background').trim() || (isLight ? '#f8fafc' : '#0f172a'),
      card: cs.getPropertyValue('--card').trim() || (isLight ? '#ffffff' : '#1e293b'),
      border: cs.getPropertyValue('--border').trim() || (isLight ? '#cbd5e1' : '#334155'),
      fg: cs.getPropertyValue('--foreground').trim() || (isLight ? '#0f172a' : '#f1f5f9'),
      muted: cs.getPropertyValue('--muted-foreground').trim() || '#94a3b8',
      primary: cs.getPropertyValue('--primary').trim() || '#3b82f6',
    };
  }

  const V = {
    sub: (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]],
    add: (a, b) => [a[0]+b[0], a[1]+b[1], a[2]+b[2]],
    mul: (a, s) => [a[0]*s, a[1]*s, a[2]*s],
    dot: (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2],
    cross: (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
    norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; },
  };

  function makeCam(w, h) {
    const c = ui.cam;
    const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw);
    const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
    const eye = [c.target[0] + c.dist * cp * sy, c.target[1] + c.dist * sp, c.target[2] + c.dist * cp * cy];
    const fwd = V.norm(V.sub(c.target, eye));
    const right = V.norm(V.cross(fwd, [0, 1, 0]));
    const up = V.cross(right, fwd);
    return { eye, fwd, right, up, f: Math.min(w, h) * 1.18, cx: w * 0.5, cy: h * 0.55 };
  }

  function proj(cam, p) {
    const rel = V.sub(p, cam.eye);
    const z = V.dot(rel, cam.fwd);
    if (z < 0.12) return null;
    return { x: cam.cx + (V.dot(rel, cam.right) / z) * cam.f, y: cam.cy - (V.dot(rel, cam.up) / z) * cam.f, z, sc: cam.f / z };
  }

  function drawScene(canvas, pose, holdMask, fstate, isMink) {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(120, rect.width), h = Math.max(120, rect.height);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const tc = getThemeColors();
    ctx.fillStyle = tc.bg;
    ctx.fillRect(0, 0, w, h);

    const cam = makeCam(w, h);

    // Floor grid & slot axis
    for (let i = -3; i <= 3; i++) {
      const a1 = proj(cam, [i * 0.5, 0, -1.5]), b1 = proj(cam, [i * 0.5, 0, 1.5]);
      if (a1 && b1) {
        ctx.strokeStyle = tc.isLight ? 'rgba(15,23,42,0.09)' : 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a1.x, a1.y); ctx.lineTo(b1.x, b1.y); ctx.stroke();
      }
      const a2 = proj(cam, [-1.5, 0, i * 0.5]), b2 = proj(cam, [1.5, 0, i * 0.5]);
      if (a2 && b2) {
        ctx.strokeStyle = i === 0 ? 'rgba(59,130,246,0.48)' : (tc.isLight ? 'rgba(15,23,42,0.09)' : 'rgba(255,255,255,0.08)');
        ctx.lineWidth = i === 0 ? 1.8 : 1; ctx.beginPath(); ctx.moveTo(a2.x, a2.y); ctx.lineTo(b2.x, b2.y); ctx.stroke();
      }
    }

    // Floor Bi-Anchor & Coulomb Friction Rings (Mink canvas)
    if (isMink && ui.showFrictionRing && fstate) {
      const ringCol = { stick_ball: '#10b981', stick_heel: '#06b6d4', brake: '#f59e0b' };
      for (const r of ['L', 'F']) {
        const pts = pose[r].pts;
        const fs = fstate[r];
        for (const [s, hIdx, bIdx] of [['L', 17, 18], ['R', 20, 21]]) {
          const reg = fs['r' + s];
          if (reg === 'swing') continue;
          const anc = fs['a' + s];
          const pt = pts[anc === 'heel' ? hIdx : bIdx];
          const col = reg === 'brake' ? ringCol.brake : (anc === 'heel' ? ringCol.stick_heel : ringCol.stick_ball);
          const rad = reg === 'brake' ? 0.115 : 0.085;
          ctx.save();
          ctx.strokeStyle = col;
          ctx.lineWidth = reg === 'brake' ? 2.4 : 1.8;
          ctx.beginPath();
          let started = false;
          for (let k = 0; k <= 18; k++) {
            const a = (k / 18) * Math.PI * 2;
            const pp = proj(cam, [pt[0] + Math.cos(a) * rad, 0.005, pt[2] + Math.sin(a) * rad]);
            if (!pp) continue;
            if (!started) { ctx.moveTo(pp.x, pp.y); started = true; } else ctx.lineTo(pp.x, pp.y);
          }
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Build primitives for depth-sorted painter's algorithm
    const palL = { torso: '#059669', head: '#059669', uArm: '#10b981', fArm: '#6ee7b7', hand: '#a7f3d0', joint: '#047857', leg: '#065f46', shoeL: '#34d399', shoeR: '#064e3b', tag: '#10b981' };
    const palF = { torso: '#be123c', head: '#e11d48', uArm: '#f43f5e', fArm: '#fda4af', hand: '#ffe4e6', joint: '#9f1239', leg: '#881337', shoeL: '#fda4af', shoeR: '#881337', tag: '#f43f5e' };
    const prims = [];

    const addDancer = (role, rd, pal) => {
      const p = rd.pts;
      // 0:pelv 1:waist 2:chest 3:neck 4:head 5:shL 6:shR 7:hipL 8:hipR
      // 9:elbL 10:elbR 11:handL 12:handR 13:kneeL 14:kneeR 15:ankL 16:ankR
      // 17:heelL 18:ballL 19:toeL 20:heelR 21:ballR 22:toeR
      const headR = role === 'F' ? 0.106 : 0.112;
      const seg = (a, b, r, col) => prims.push({ t: 'seg', a, b, r, col });
      const sph = (c, r, col) => prims.push({ t: 'sph', p: c, r, col });

      seg(p[0], p[1], role === 'F' ? 0.068 : 0.082, pal.torso);
      seg(p[1], p[2], role === 'F' ? 0.084 : 0.098, pal.torso);
      seg(p[2], p[5], 0.040, pal.torso);
      seg(p[2], p[6], 0.040, pal.torso);
      seg(p[2], p[3], 0.038, pal.torso);
      sph(p[4], headR, pal.head);
      // Face direction dot
      const hy = rd.yaw + rd.headOff;
      const fx = Math.cos(hy), fz = Math.sin(hy), rx = -fz, rz = fx;
      const eyeL = [p[4][0] + fx * headR * 0.90 - rx * 0.036, p[4][1] + 0.022, p[4][2] + fz * headR * 0.90 - rz * 0.036];
      const eyeR = [p[4][0] + fx * headR * 0.90 + rx * 0.036, p[4][1] + 0.022, p[4][2] + fz * headR * 0.90 + rz * 0.036];
      prims.push({ t: 'eyes', head: p[4], eL: eyeL, eR: eyeR });
      prims.push({ t: 'tag', p: [p[4][0], p[4][1] + 0.18, p[4][2]], lbl: role, col: pal.tag });

      // Arms
      seg(p[5], p[9],  0.033, pal.uArm); seg(p[9],  p[11], 0.028, pal.fArm); sph(p[9],  0.032, pal.joint); sph(p[11], 0.035, pal.hand);
      seg(p[6], p[10], 0.033, pal.uArm); seg(p[10], p[12], 0.028, pal.fArm); sph(p[10], 0.032, pal.joint); sph(p[12], 0.035, pal.hand);

      // Pelvis & Legs
      seg(p[7], p[8], 0.050, pal.leg);
      seg(p[7], p[13], 0.043, pal.leg); seg(p[13], p[15], 0.035, pal.leg); sph(p[13], 0.039, pal.leg);
      seg(p[8], p[14], 0.043, pal.leg); seg(p[14], p[16], 0.035, pal.leg); sph(p[14], 0.039, pal.leg);
      // Shoes
      seg(p[15], p[17], 0.022, pal.shoeL); seg(p[17], p[18], 0.023, pal.shoeL); seg(p[18], p[19], 0.020, pal.shoeL);
      seg(p[16], p[20], 0.022, pal.shoeR); seg(p[20], p[21], 0.023, pal.shoeR); seg(p[21], p[22], 0.020, pal.shoeR);
    };
    addDancer('L', pose.L, palL);
    addDancer('F', pose.F, palF);

    // Active hold orbs
    for (let bit = 0; bit < 4; bit++) {
      if (!(holdMask & (1 << bit))) continue;
      const [lh, fh] = HOLD_PAIRS[bit];
      const pL = pose.L.pts[lh.endsWith('.L') ? 11 : 12];
      const pF = pose.F.pts[fh.endsWith('.L') ? 11 : 12];
      prims.push({ t: 'hold', p: [(pL[0]+pF[0])*0.5, (pL[1]+pF[1])*0.5, (pL[2]+pF[2])*0.5] });
    }

    const drawList = [];
    for (const pr of prims) {
      if (pr.t === 'seg') {
        const pa = proj(cam, pr.a), pb = proj(cam, pr.b);
        if (pa && pb) drawList.push({ ...pr, pa, pb, z: (pa.z + pb.z) * 0.5 });
      } else if (pr.t === 'eyes') {
        const ph = proj(cam, pr.head);
        if (!ph) continue;
        const vis = (pt) => V.dot(V.sub(pt, pr.head), V.sub(cam.eye, pt)) > 0;
        const pL = vis(pr.eL) ? proj(cam, pr.eL) : null;
        const pR = vis(pr.eR) ? proj(cam, pr.eR) : null;
        if (pL || pR) drawList.push({ t: 'eyes', pL, pR, z: ph.z - 0.13 });
      } else {
        const pp = proj(cam, pr.p);
        if (pp) drawList.push({ ...pr, pp, z: pp.z + (pr.t === 'tag' ? -0.20 : pr.t === 'hold' ? -0.03 : 0) });
      }
    }
    drawList.sort((a, b) => b.z - a.z);

    for (const d of drawList) {
      if (d.t === 'seg') {
        const lw = Math.max(1.8, Math.min(80, d.r * (d.pa.sc + d.pb.sc)));
        ctx.strokeStyle = d.col; ctx.lineWidth = lw; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(d.pa.x, d.pa.y); ctx.lineTo(d.pb.x, d.pb.y); ctx.stroke();
      } else if (d.t === 'sph') {
        const rr = Math.max(2, Math.min(90, d.r * d.pp.sc));
        ctx.fillStyle = d.col; ctx.beginPath(); ctx.arc(d.pp.x, d.pp.y, rr, 0, Math.PI * 2); ctx.fill();
      } else if (d.t === 'eyes') {
        ctx.fillStyle = '#ffffff';
        if (d.pL) { ctx.beginPath(); ctx.arc(d.pL.x, d.pL.y, Math.max(1.6, 0.014 * d.pL.sc), 0, Math.PI * 2); ctx.fill(); }
        if (d.pR) { ctx.beginPath(); ctx.arc(d.pR.x, d.pR.y, Math.max(1.6, 0.014 * d.pR.sc), 0, Math.PI * 2); ctx.fill(); }
      } else if (d.t === 'hold') {
        const rr = Math.max(4, Math.min(24, 0.052 * d.pp.sc));
        ctx.save(); ctx.fillStyle = '#f59e0b'; ctx.globalAlpha = 0.28;
        ctx.beginPath(); ctx.arc(d.pp.x, d.pp.y, rr * 1.45, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 0.95; ctx.beginPath(); ctx.arc(d.pp.x, d.pp.y, rr * 0.68, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else if (d.t === 'tag') {
        ctx.font = 'bold 12px ui-sans-serif, system-ui'; ctx.textAlign = 'center';
        ctx.fillStyle = d.col; ctx.fillText(d.lbl, d.pp.x, d.pp.y); ctx.textAlign = 'left';
      }
    }
  }

  // ---- Waveform Renderer ----
  function drawWaveform(canvas, waveObj, beatsStr, hoverBin) {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(160, rect.width), h = Math.max(90, rect.height);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const tc = getThemeColors();
    ctx.fillStyle = tc.bg;
    ctx.fillRect(0, 0, w, h);

    const padL = 28, padR = 10, padT = 10, padB = 20;
    const gw = w - padL - padR, gh = h - padT - padB;
    const xOf = (k) => padL + (k / 40) * gw;
    const yOf = (v) => padT + gh * (1 - Math.max(0, Math.min(100, v)) / 100);

    // Threshold bands (35 medium, 70 severe)
    ctx.fillStyle = 'rgba(239,68,68,0.08)';
    ctx.fillRect(padL, yOf(100), gw, yOf(70) - yOf(100));
    ctx.fillStyle = 'rgba(249,115,22,0.06)';
    ctx.fillRect(padL, yOf(70), gw, yOf(35) - yOf(70));

    ctx.strokeStyle = tc.border; ctx.lineWidth = 1;
    for (const v of [0, 35, 70, 100]) {
      const y = yOf(v);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + gw, y); ctx.stroke();
      ctx.fillStyle = tc.muted; ctx.font = '11px ui-monospace, monospace'; ctx.textAlign = 'right';
      ctx.fillText(String(v), padL - 4, y + 3.5);
    }

    // Beat labels
    const is8 = beatsStr === '123567';
    const startB = beatsStr === '567' ? 5 : 1;
    const totalB = is8 ? 7 : 3;
    ctx.textAlign = 'center';
    for (let b = 0; b <= totalB; b++) {
      const x = padL + (b / totalB) * gw;
      ctx.strokeStyle = tc.isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.08)';
      ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + gh); ctx.stroke();
      ctx.fillStyle = tc.muted; ctx.fillText('B' + (startB + b), x, h - 5);
    }

    // Plot each axis
    for (const ax of ui.meta.axes) {
      const sev = waveObj[ax].sev;
      const isolated = ui.isolateAxis && ui.isolateAxis !== ax;
      ctx.save();
      ctx.strokeStyle = AXIS_META[ax].color;
      ctx.lineWidth = ui.isolateAxis === ax ? 2.4 : 1.5;
      ctx.globalAlpha = isolated ? 0.14 : 0.92;
      ctx.beginPath();
      for (let k = 0; k <= 40; k++) {
        const x = xOf(k), y = yOf(sev[k]);
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Current playhead
    const px = padL + ui.u * gw;
    ctx.strokeStyle = tc.primary; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(px, padT); ctx.lineTo(px, padT + gh); ctx.stroke();

    // Hover marker
    if (hoverBin !== null && hoverBin >= 0 && hoverBin <= 40) {
      const hx = xOf(hoverBin);
      ctx.save(); ctx.strokeStyle = tc.fg; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(hx, padT); ctx.lineTo(hx, padT + gh); ctx.stroke();
      ctx.restore();
    }
  }

  function describeBin(waveObj, k, beatsStr) {
    const is8 = beatsStr === '123567';
    const startB = beatsStr === '567' ? 5 : 1;
    const beat = (startB + (k / 40) * (is8 ? 7 : 3)).toFixed(2);
    const hits = [];
    const axes = ui.isolateAxis ? [ui.isolateAxis] : ui.meta.axes;
    for (const ax of axes) {
      const s = waveObj[ax].sev[k];
      if (s >= 5) {
        const pid = waveObj[ax].pid[k];
        const raw = waveObj[ax].raw[k];
        const [pname, pfmt] = ui.meta.parts[pid] || ['正常', 'none'];
        hits.push({ s, txt: `${AXIS_META[ax].label.slice(2)}=${s}(${pname} ${decodeRawVal(raw, pfmt)})` });
      }
    }
    hits.sort((a, b) => b.s - a.s);
    if (!hits.length) return `B${beat} · ✓ 正常無異常`;
    return `B${beat} · ` + hits.slice(0, 2).map(h => h.txt).join(' | ');
  }

  // ---- Global & Selected Move UI Rendering ----
  function renderGlobalStats() {
    const mvs = ui.meta.moves;
    const avg = (side, k) => mvs.reduce((s, m) => s + m[side].scores[k], 0) / mvs.length;
    const bAll = avg('base', 'overall'), mAll = avg('mink', 'overall');
    const bFnat = avg('base', 'footNat'), mFnat = avg('mink', 'footNat');
    const bJit = avg('base', 'jit'), mJit = avg('mink', 'jit');
    const solvedOk = mvs.filter(m => (m.solver.loss?.total ?? 99) < 18).length;
    const totBall = mvs.reduce((s, m) => s + (m.solver.momentum?.ball_pivot_frames || 0), 0);
    const totHeel = mvs.reduce((s, m) => s + (m.solver.momentum?.heel_pivot_frames || 0), 0);
    const totBrk = mvs.reduce((s, m) => s + (m.solver.momentum?.brake_slide_frames || 0), 0);
    const brkMoves = mvs.filter(m => (m.solver.momentum?.brake_slide_frames || 0) > 0).length;
    const maxKE = Math.max(...mvs.map(m => m.solver.max_ke_J || 0));
    const maxTq = Math.max(...mvs.map(m => m.solver.max_arm_torque_Nm || 0));
    const totFb = mvs.reduce((s, m) => s + (m.solver.fallbacks || 0), 0);

    document.getElementById('solver-subtitle').textContent =
      `${ui.meta.solverMeta.solver || 'MuJoCo + Mink'} · 共 ${mvs.length} 動作 (${ui.meta.solverMeta.total_time_s || '?'}s, fallbacks=${totFb}) · 三層滑步判別已啟用`;
    document.getElementById('global-friction-summary').textContent =
      `Ball ${totBall} 幀 · Heel ${totHeel} 幀 · BrakeSlide ${totBrk} 幀 (${brkMoves} 動作)`;

    const kpis = [
      { title: '全庫平均總分', val: `${mAll.toFixed(1)}`, sub: `JS ${bAll.toFixed(1)} (${fmtDelta(mAll - bAll)})`, cls: scoreTone(mAll) },
      { title: '4.腳自然度 (三層滑步)', val: `${mFnat.toFixed(1)}`, sub: `JS ${bFnat.toFixed(1)} (${fmtDelta(mFnat - bFnat)})`, cls: scoreTone(mFnat) },
      { title: '6.閃爍跳針 (平滑度)', val: `${mJit.toFixed(1)}`, sub: `JS ${bJit.toFixed(1)} (${fmtDelta(mJit - bJit)})`, cls: scoreTone(mJit) },
      { title: '物理可解率 (Loss<18)', val: `${solvedOk}/${mvs.length}`, sub: `${((solvedOk/mvs.length)*100).toFixed(0)}% 無幾何衝突`, cls: 'text-[var(--success)]' },
      { title: '動量煞車微滑動作', val: `${brkMoves} 組`, sub: `共 ${totBrk} 煞車幀 · 腳跟軸轉 ${totHeel} 幀`, cls: 'text-[var(--warning)]' },
      { title: '峰值動能 / 手臂力矩', val: `${maxKE.toFixed(0)} J`, sub: `Arm Torque ≤ ${maxTq.toFixed(1)} N·m`, cls: 'text-[var(--primary)]' },
    ];
    document.getElementById('kpi-strip').innerHTML = kpis.map(k => `
      <div class="rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 py-2.5">
        <div class="text-xs text-[var(--muted-foreground)]">${k.title}</div>
        <div class="text-lg font-bold font-mono tabular-nums mt-0.5 ${k.cls}">${k.val}</div>
        <div class="text-xs font-mono text-[var(--muted-foreground)] mt-0.5">${k.sub}</div>
      </div>
    `).join('');

    document.getElementById('axis-global-grid').innerHTML = ui.meta.axes.map(ax => {
      const bv = avg('base', ax), mv = avg('mink', ax), d = mv - bv;
      const isSorted = ui.sort === `ax_${ax}_asc` || ui.sort === `ax_${ax}_desc`;
      const arrow = ui.sort === `ax_${ax}_asc` ? '▲' : (ui.sort === `ax_${ax}_desc` ? '▼' : '');
      return `
        <button data-global-ax="${ax}" title="點擊依「${AXIS_META[ax].label}」低→高排序並隔離波形"
          class="global-ax-btn text-left rounded-lg border px-2.5 py-2 transition cursor-pointer ${
            isSorted ? 'border-[var(--primary)] bg-[var(--primary)]/10 ring-1 ring-[var(--primary)]'
                     : 'border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)]'
          }">
          <div class="flex items-center justify-between gap-1 text-xs">
            <span class="flex items-center gap-1.5 min-w-0">
              <span class="w-2 h-2 rounded-full shrink-0" style="background:${AXIS_META[ax].color}"></span>
              <span class="font-medium truncate">${AXIS_META[ax].label}</span>
            </span>
            <span class="font-mono text-[var(--primary)] shrink-0">${arrow}</span>
          </div>
          <div class="flex items-baseline justify-between mt-1 font-mono tabular-nums">
            <span class="text-sm font-bold ${scoreTone(mv)}">${mv.toFixed(1)}</span>
            <span class="text-xs ${deltaTone(d)}">${fmtDelta(d)}</span>
          </div>
          <div class="h-1.5 w-full rounded-full bg-[var(--border)] mt-1 overflow-hidden">
            <div class="h-full rounded-full" style="width:${mv}%;background:${AXIS_META[ax].color}"></div>
          </div>
        </button>
      `;
    }).join('');
    document.querySelectorAll('.global-ax-btn').forEach(btn => {
      btn.addEventListener('click', () => toggleAxisSort(btn.dataset.globalAx));
    });
  }

  function activeSortAxisKey() {
    if (ui.sort === 'score_asc' || ui.sort === 'score_desc') return 'overall';
    const m = /^ax_(.+)_(asc|desc)$/.exec(ui.sort);
    return m ? m[1] : null;
  }

  function toggleAxisSort(key) {
    if (key === 'overall') {
      ui.sort = ui.sort === 'score_asc' ? 'score_desc' : 'score_asc';
      ui.isolateAxis = null;
    } else {
      const asc = `ax_${key}_asc`, desc = `ax_${key}_desc`;
      ui.sort = ui.sort === asc ? desc : asc;
      ui.isolateAxis = key;
    }
    const sel = document.getElementById('sort-select');
    if ([...sel.options].some(o => o.value === ui.sort)) sel.value = ui.sort;
    else if (key !== 'overall') sel.value = `ax_${key}_asc`;
    syncAxisChipsUI();
    renderGlobalStats();
    applyFilterAndRenderList();
    renderWaveforms(null);
  }

  function populateFamilies() {
    const fams = [...new Set(ui.meta.moves.map(m => m.family))].sort();
    const sel = document.getElementById('family-select');
    sel.innerHTML = `<option value="all">全部家族 (${fams.length})</option>` +
      fams.map(f => `<option value="${f}">${f}</option>`).join('');
  }

  function renderListAxisHeader() {
    const hdr = document.getElementById('list-axis-header');
    const cols = [{ key: 'overall', short: '總分', color: null }].concat(
      ui.meta.axes.map(ax => ({ key: ax, short: AXIS_META[ax].short, color: AXIS_META[ax].color }))
    );
    hdr.innerHTML = cols.map(c => {
      const isAsc = (c.key === 'overall' ? ui.sort === 'score_asc' : ui.sort === `ax_${c.key}_asc`);
      const isDesc = (c.key === 'overall' ? ui.sort === 'score_desc' : ui.sort === `ax_${c.key}_desc`);
      const active = isAsc || isDesc;
      const arrow = isAsc ? '▲' : (isDesc ? '▼' : '');
      const dotHtml = c.color ? `<span class="inline-block w-1.5 h-1.5 rounded-full mr-0.5 align-middle" style="background:${c.color}"></span>` : '';
      const tip = c.key === 'overall' ? '依綜合總分排序' : `依「${AXIS_META[c.key].label}」低→高排序`;
      return `
        <button data-sort-col="${c.key}" title="${tip}"
          class="sort-col-btn px-0.5 py-1 rounded text-center truncate transition cursor-pointer ${
            active ? 'bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold'
                   : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--card)]'
          }">${dotHtml}${c.short}${arrow}</button>
      `;
    }).join('');
    hdr.querySelectorAll('.sort-col-btn').forEach(b => {
      b.addEventListener('click', () => toggleAxisSort(b.dataset.sortCol));
    });
  }

  function applyFilterAndRenderList() {
    const sideKey = ui.listSide; // 'mink' | 'base'
    const q = ui.search.trim().toLowerCase();
    let arr = ui.meta.moves.filter(m => {
      if (ui.family !== 'all' && m.family !== ui.family) return false;
      if (q && !(m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q) || m.family.toLowerCase().includes(q))) return false;
      if (ui.chip === 'brake' && !(m.solver.momentum?.brake_slide_frames > 0)) return false;
      if (ui.chip === 'heel' && !(m.solver.momentum?.heel_pivot_frames > 0)) return false;
      if (ui.chip === 'improved' && (m.mink.scores.overall - m.base.scores.overall) < 20) return false;
      if (ui.chip === 'low' && m[sideKey].scores.overall >= 70) return false;
      return true;
    });
    const axMatch = /^ax_(.+)_(asc|desc)$/.exec(ui.sort);
    const sorters = {
      score_asc:  (a, b) => a[sideKey].scores.overall - b[sideKey].scores.overall,
      score_desc: (a, b) => b[sideKey].scores.overall - a[sideKey].scores.overall,
      gain_desc:  (a, b) => (b.mink.scores.overall - b.base.scores.overall) - (a.mink.scores.overall - a.base.scores.overall),
      brake_desc: (a, b) => (b.solver.momentum?.brake_slide_frames || 0) - (a.solver.momentum?.brake_slide_frames || 0),
      heel_desc:  (a, b) => (b.solver.momentum?.heel_pivot_frames || 0) - (a.solver.momentum?.heel_pivot_frames || 0),
      loss_desc:  (a, b) => (b.solver.loss?.total || 0) - (a.solver.loss?.total || 0),
      vcom_desc:  (a, b) => (b.solver.momentum?.max_com_v_mps || 0) - (a.solver.momentum?.max_com_v_mps || 0),
    };
    if (axMatch) {
      const [, axKey, dir] = axMatch;
      arr.sort((a, b) => {
        const diff = a[sideKey].scores[axKey] - b[sideKey].scores[axKey];
        if (Math.abs(diff) > 1e-6) return dir === 'asc' ? diff : -diff;
        return a[sideKey].scores.overall - b[sideKey].scores.overall;
      });
    } else {
      arr.sort(sorters[ui.sort] || sorters.score_asc);
    }
    ui.filtered = arr;

    document.getElementById('list-count').textContent = `顯示 ${arr.length} / ${ui.meta.moves.length} 動作`;
    document.querySelectorAll('.filter-chip').forEach(btn => {
      const on = btn.dataset.chip === ui.chip;
      btn.className = `filter-chip px-2 py-1 text-xs rounded-md border font-medium transition ${
        on ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)]'
           : 'bg-[var(--background)] text-[var(--foreground)] border-[var(--border)] hover:border-[var(--primary)]'
      }`;
    });
    document.querySelectorAll('.lside-btn').forEach(btn => {
      const on = btn.dataset.lside === ui.listSide;
      btn.className = `lside-btn px-2 py-0.5 font-medium ${
        on ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
           : 'bg-[var(--background)] text-[var(--muted-foreground)]'
      }`;
    });
    renderListAxisHeader();

    const activeCol = activeSortAxisKey();
    const listEl = document.getElementById('move-list');
    listEl.innerHTML = arr.map(m => {
      const sel = m.id === ui.selectedId;
      const scObj = m[sideKey].scores;
      const bs = m.base.scores.overall, ms = m.mink.scores.overall, d = ms - bs;
      const mom = m.solver.momentum || {};
      const brkBadge = mom.brake_slide_frames > 0 ? `<span class="px-1 rounded bg-[var(--warning)]/15 text-[var(--warning)]">🟠${mom.brake_slide_frames}</span>` : '';
      const heelBadge = mom.heel_pivot_frames > 0 ? `<span class="px-1 rounded bg-[var(--primary)]/15 text-[var(--primary)]">🔵${mom.heel_pivot_frames}</span>` : '';
      const ovRing = activeCol === 'overall' ? 'ring-1 ring-[var(--primary)]' : '';
      const overallCell = `<span title="綜合總分: JS ${bs.toFixed(1)} → Mink ${ms.toFixed(1)} (${fmtDelta(d)})" class="py-0.5 rounded text-center font-mono text-xs tabular-nums ${cellBadgeClass(scObj.overall)} ${ovRing}">${Math.round(scObj.overall)}</span>`;
      const axisCells = ui.meta.axes.map(ax => {
        const v = scObj[ax];
        const bv = m.base.scores[ax], mv = m.mink.scores[ax];
        const ring = activeCol === ax ? 'ring-1 ring-[var(--primary)]' : '';
        return `<span title="${AXIS_META[ax].label}: JS ${bv.toFixed(1)} → Mink ${mv.toFixed(1)} (${fmtDelta(mv - bv)})" class="py-0.5 rounded text-center font-mono text-xs tabular-nums ${cellBadgeClass(v)} ${ring}">${Math.round(v)}</span>`;
      }).join('');
      return `
        <button data-id="${m.id}" class="mv-row w-full text-left px-2.5 py-2 transition hover:bg-[var(--background)] ${sel ? 'bg-[var(--primary)]/12 border-l-4 border-l-[var(--primary)]' : ''}">
          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0 flex items-baseline gap-1.5">
              <span class="text-xs font-semibold truncate">${m.name}</span>
              <span class="text-xs text-[var(--muted-foreground)] font-mono truncate hidden sm:inline">${m.id}</span>
            </div>
            <div class="flex items-center gap-1 font-mono text-xs tabular-nums shrink-0">
              ${brkBadge}${heelBadge}
              <span class="${deltaTone(d)}">${d>=0?'+':''}${d.toFixed(0)}</span>
            </div>
          </div>
          <div class="grid grid-cols-8 gap-1 mt-1.5">
            ${overallCell}${axisCells}
          </div>
          <div class="text-xs text-[var(--muted-foreground)] truncate mt-1">${m[sideKey].topIssue}</div>
        </button>
      `;
    }).join('');

    listEl.querySelectorAll('.mv-row').forEach(btn => {
      btn.addEventListener('click', () => selectMove(btn.dataset.id));
    });
  }

  function selectMove(id) {
    if (!ui.moveIndexMap.has(id)) return;
    ui.selectedId = id;
    const m = ui.meta.moves[ui.moveIndexMap.get(id)];
    document.getElementById('mv-title').textContent = `${m.name} (${m.id})`;
    document.getElementById('mv-beats-badge').textContent = `Beats ${m.beats}`;
    const loss = m.solver.loss || {};
    const lossEl = document.getElementById('mv-loss-badge');
    lossEl.textContent = `${loss.tag || ''} (Loss ${loss.total ?? '-'})`;
    lossEl.className = `px-2 py-0.5 rounded text-xs font-semibold ${(loss.total ?? 0) < 18 ? 'bg-[var(--success)]/15 text-[var(--success)]' : 'bg-[var(--warning)]/15 text-[var(--warning)]'}`;
    document.getElementById('mv-subtitle').textContent = `${m.family} · ${m.variant}`;

    const bs = m.base.scores.overall, ms = m.mink.scores.overall, d = ms - bs;
    document.getElementById('mv-score-hero').innerHTML =
      `<span class="text-[var(--muted-foreground)]">${bs.toFixed(1)}</span> → <span class="${scoreTone(ms)}">${ms.toFixed(1)}</span> <span class="text-xs ${deltaTone(d)}">(${fmtDelta(d)})</span>`;
    document.getElementById('badge-base-score').innerHTML = `<span class="${scoreTone(bs)}">${bs.toFixed(1)}</span>`;
    document.getElementById('badge-mink-score').innerHTML = `<span class="${scoreTone(ms)}">${ms.toFixed(1)}</span>`;
    document.getElementById('hud-base-top').textContent = `Top Issue: ${m.base.topIssue}`;
    document.getElementById('hud-mink-top').textContent = `Top Issue: ${m.mink.topIssue}`;

    // Per-move 7-axis diff cards
    document.getElementById('mv-axis-detail').innerHTML = ui.meta.axes.map(ax => {
      const bv = m.base.scores[ax], mv = m.mink.scores[ax], dd = mv - bv;
      return `
        <div class="rounded-lg border border-[var(--border)] bg-[var(--background)] p-2">
          <div class="flex items-center gap-1 text-xs">
            <span class="w-2 h-2 rounded-full" style="background:${AXIS_META[ax].color}"></span>
            <span class="truncate font-medium">${AXIS_META[ax].label}</span>
          </div>
          <div class="mt-1 font-mono text-xs tabular-nums">
            <span class="text-[var(--muted-foreground)]">${bv.toFixed(0)}→</span>
            <span class="text-sm font-bold ${scoreTone(mv)}">${mv.toFixed(0)}</span>
            <span class="${deltaTone(dd)}">(${dd>=0?'+':''}${dd.toFixed(0)})</span>
          </div>
        </div>
      `;
    }).join('');

    // MuJoCo Physics + Momentum Telemetry
    const mom = m.solver.momentum || {};
    const ph = m.mink.phys || {};
    const stats = [
      ['峰值速度 / 煞車減速', `${mom.max_com_v_mps ?? ph.maxV ?? '-'} m/s · ${mom.max_brake_dec_mps2 ?? '-'} m/s²`],
      ['雙錨點 / 煞車微滑', `🟢${mom.ball_pivot_frames ?? 0} · 🔵${mom.heel_pivot_frames ?? 0} · 🟠${mom.brake_slide_frames ?? 0}`],
      ['三層滑步 (扣分/原始)', `${ph.sp ?? 0} / ${ph.rawSp ?? 0} cm/拍 (合法煞車 ${ph.brkSlides ?? 0} 幀)`],
      ['峰值動能 / 手臂力矩', `${m.solver.max_ke_J ?? '-'} J · ${m.solver.max_arm_torque_Nm ?? '-'} N·m`],
      ['Loss (Foot / CoM)', `Foot ${loss.foot ?? '-'} cm · CoM ${loss.com ?? '-'} cm`],
      ['Loss (Hold / ROM Sat)', `Hold ${loss.hold ?? '-'} cm · Sat ${loss.sat ?? '-'}%`],
    ];
    document.getElementById('mv-physics-detail').innerHTML = stats.map(([k, v]) => `
      <div class="rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-1.5">
        <div class="text-xs text-[var(--muted-foreground)]">${k}</div>
        <div class="font-mono font-semibold text-xs mt-0.5 tabular-nums">${v}</div>
      </div>
    `).join('');

    applyFilterAndRenderList();
    renderFrame();
    renderWaveforms(null);
  }

  function renderFrame() {
    if (!ui.selectedId) return;
    const idx = ui.moveIndexMap.get(ui.selectedId);
    const m = ui.meta.moves[idx];
    const pBase = samplePose(idx, false, ui.u);
    const pMink = samplePose(idx, true, ui.u);
    const kNear = pMink.kNear;
    const holdMask = m.holds[kNear] || 0;
    const fstate = decodeFootState(m.fstate[kNear] || 0);

    drawScene(document.getElementById('cv-base'), pBase, holdMask, null, false);
    drawScene(document.getElementById('cv-mink'), pMink, holdMask, fstate, true);

    const is8 = m.beats === '123567';
    const startB = m.beats === '567' ? 5 : 1;
    const beat = startB + ui.u * (is8 ? 7 : 3);
    document.getElementById('beat-readout').textContent = `B${beat.toFixed(2)}`;
    document.getElementById('scrub-slider').value = String(Math.round(ui.u * 1000));

    // Live foot state badge on Mink canvas
    const fmtFoot = (anc, reg) => reg === 'swing' ? '空中' : (reg === 'brake' ? '🟠煞車滑' : (anc === 'heel' ? '🔵腳跟' : '🟢腳球'));
    document.getElementById('hud-mink-foot').textContent =
      `L:${fmtFoot(fstate.L.aL, fstate.L.rL)}/${fmtFoot(fstate.L.aR, fstate.L.rR)} · F:${fmtFoot(fstate.F.aL, fstate.F.rL)}/${fmtFoot(fstate.F.aR, fstate.F.rR)}`;
  }

  function renderWaveforms(hoverBin) {
    if (!ui.selectedId) return;
    const m = ui.meta.moves[ui.moveIndexMap.get(ui.selectedId)];
    const side = ui.waveMode === 'mink' ? m.mink : m.base;
    drawWaveform(document.getElementById('wave-L'), side.waveL, m.beats, hoverBin);
    drawWaveform(document.getElementById('wave-F'), side.waveF, m.beats, hoverBin);
    const kShow = hoverBin !== null ? hoverBin : Math.round(ui.u * 40);
    document.getElementById('wave-tip-L').textContent = describeBin(side.waveL, kShow, m.beats);
    document.getElementById('wave-tip-F').textContent = describeBin(side.waveF, kShow, m.beats);
  }

  function setCamPreset(p) {
    ui.cam.preset = p;
    if (p === 'iso')   { ui.cam.yaw = 0.72; ui.cam.pitch = 0.40; ui.cam.dist = 3.65; ui.cam.target = [0, 0.96, 0]; }
    if (p === 'front') { ui.cam.yaw = 0.00; ui.cam.pitch = 0.16; ui.cam.dist = 3.55; ui.cam.target = [0, 0.96, 0]; }
    if (p === 'side')  { ui.cam.yaw = 1.57; ui.cam.pitch = 0.18; ui.cam.dist = 3.55; ui.cam.target = [0, 0.96, 0]; }
    if (p === 'top')   { ui.cam.yaw = 0.00; ui.cam.pitch = 1.44; ui.cam.dist = 3.85; ui.cam.target = [0, 0.20, 0]; }
    if (p === 'feet')  { ui.cam.yaw = 0.68; ui.cam.pitch = 0.22; ui.cam.dist = 2.05; ui.cam.target = [0, 0.28, 0]; }
    document.querySelectorAll('.cam-btn').forEach(b => {
      const on = b.dataset.cam === p;
      b.className = `cam-btn px-2 py-1 rounded border text-xs ${on ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)] font-semibold' : 'border-[var(--border)] bg-[var(--background)]'}`;
    });
    renderFrame();
  }

  function bindControls() {
    document.getElementById('search-input').addEventListener('input', e => { ui.search = e.target.value; applyFilterAndRenderList(); });
    document.getElementById('sort-select').addEventListener('change', e => {
      ui.sort = e.target.value;
      const m = /^ax_(.+)_(asc|desc)$/.exec(ui.sort);
      ui.isolateAxis = m ? m[1] : null;
      syncAxisChipsUI();
      renderGlobalStats();
      applyFilterAndRenderList();
      renderWaveforms(null);
    });
    document.getElementById('family-select').addEventListener('change', e => { ui.family = e.target.value; applyFilterAndRenderList(); });
    document.querySelectorAll('.filter-chip').forEach(b => b.addEventListener('click', () => { ui.chip = b.dataset.chip; applyFilterAndRenderList(); }));
    document.querySelectorAll('.lside-btn').forEach(b => b.addEventListener('click', () => {
      ui.listSide = b.dataset.lside;
      ui.waveMode = ui.listSide;
      syncWaveModeUI();
      applyFilterAndRenderList();
      renderWaveforms(null);
    }));

    document.getElementById('btn-play').addEventListener('click', () => {
      ui.playing = !ui.playing;
      document.getElementById('btn-play').textContent = ui.playing ? '⏸ 暫停' : '▶ 播放';
    });
    document.getElementById('btn-peak').addEventListener('click', () => {
      if (!ui.selectedId) return;
      const m = ui.meta.moves[ui.moveIndexMap.get(ui.selectedId)];
      const side = ui.waveMode === 'mink' ? m.mink : m.base;
      let targetU = side.pkAll.u;
      if (ui.isolateAxis) {
        const wL = side.waveL[ui.isolateAxis].sev;
        const wF = side.waveF[ui.isolateAxis].sev;
        let bestK = 0, bestV = -1;
        for (let k = 0; k <= 40; k++) {
          const v = Math.max(wL[k], wF[k]);
          if (v > bestV) { bestV = v; bestK = k; }
        }
        targetU = bestK / 40;
      }
      ui.playing = false;
      document.getElementById('btn-play').textContent = '▶ 播放';
      ui.u = targetU;
      renderFrame(); renderWaveforms(null);
    });
    document.querySelectorAll('.spd-btn').forEach(b => {
      b.addEventListener('click', () => {
        ui.speed = Number(b.dataset.spd);
        syncSpeedUI();
      });
    });
    document.getElementById('scrub-slider').addEventListener('input', e => {
      ui.playing = false;
      document.getElementById('btn-play').textContent = '▶ 播放';
      ui.u = Number(e.target.value) / 1000;
      renderFrame(); renderWaveforms(null);
    });
    document.querySelectorAll('.cam-btn').forEach(b => b.addEventListener('click', () => setCamPreset(b.dataset.cam)));
    document.getElementById('btn-friction-ring').addEventListener('click', () => {
      ui.showFrictionRing = !ui.showFrictionRing;
      const b = document.getElementById('btn-friction-ring');
      b.textContent = ui.showFrictionRing ? '摩擦環 ON' : '摩擦環 OFF';
      b.className = `px-2 py-1 rounded border text-xs font-medium ${ui.showFrictionRing ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]' : 'border-[var(--border)] bg-[var(--background)] text-[var(--muted-foreground)]'}`;
      renderFrame();
    });

    // Waveform mode & axis chips
    document.querySelectorAll('.wmode-btn').forEach(b => b.addEventListener('click', () => {
      ui.waveMode = b.dataset.wmode;
      syncWaveModeUI();
      renderWaveforms(null);
    }));
    const chipsEl = document.getElementById('wave-axis-chips');
    chipsEl.innerHTML = ui.meta.axes.map(ax => `
      <button data-ax="${ax}" class="ax-chip px-2 py-0.5 rounded-full border border-[var(--border)] flex items-center gap-1 hover:opacity-100 transition">
        <span class="w-2 h-2 rounded-full" style="background:${AXIS_META[ax].color}"></span>
        <span>${AXIS_META[ax].label.slice(2)}</span>
      </button>
    `).join('');
    chipsEl.querySelectorAll('.ax-chip').forEach(b => {
      b.addEventListener('click', () => {
        ui.isolateAxis = ui.isolateAxis === b.dataset.ax ? null : b.dataset.ax;
        syncAxisChipsUI();
        renderWaveforms(null);
      });
    });

    // Waveform hover & click-to-scrub
    for (const cid of ['wave-L', 'wave-F']) {
      const cv = document.getElementById(cid);
      const binFromEvent = (e) => {
        const r = cv.getBoundingClientRect();
        const x = e.clientX - r.left;
        const padL = 28, padR = 10, gw = Math.max(10, r.width - padL - padR);
        return Math.max(0, Math.min(40, Math.round(((x - padL) / gw) * 40)));
      };
      cv.addEventListener('mousemove', e => renderWaveforms(binFromEvent(e)));
      cv.addEventListener('mouseleave', () => renderWaveforms(null));
      cv.addEventListener('click', e => {
        ui.playing = false;
        document.getElementById('btn-play').textContent = '▶ 播放';
        ui.u = binFromEvent(e) / 40;
        renderFrame(); renderWaveforms(null);
      });
    }

    // Synced 3D orbit drag & zoom on both canvases
    for (const cid of ['cv-base', 'cv-mink']) {
      const cv = document.getElementById(cid);
      cv.addEventListener('pointerdown', e => {
        ui.drag = { active: true, x: e.clientX, y: e.clientY };
        cv.setPointerCapture(e.pointerId);
      });
      cv.addEventListener('pointermove', e => {
        if (!ui.drag.active) return;
        const dx = e.clientX - ui.drag.x, dy = e.clientY - ui.drag.y;
        ui.drag.x = e.clientX; ui.drag.y = e.clientY;
        ui.cam.yaw -= dx * 0.009;
        ui.cam.pitch = Math.max(0.05, Math.min(1.48, ui.cam.pitch + dy * 0.008));
        ui.cam.preset = '';
        renderFrame();
      });
      cv.addEventListener('pointerup', () => { ui.drag.active = false; });
      cv.addEventListener('wheel', e => {
        e.preventDefault();
        ui.cam.dist = Math.max(1.4, Math.min(6.0, ui.cam.dist + e.deltaY * 0.0025));
        renderFrame();
      }, { passive: false });
    }

    window.addEventListener('resize', () => { renderFrame(); renderWaveforms(null); });
    window.addEventListener('themechange', () => { renderFrame(); renderWaveforms(null); });
  }

  function syncSpeedUI() {
    document.querySelectorAll('.spd-btn').forEach(b => {
      const on = Number(b.dataset.spd) === ui.speed;
      b.className = `spd-btn px-2 py-1 rounded border text-xs ${on ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)] font-semibold' : 'border-[var(--border)] bg-[var(--background)]'}`;
    });
  }
  function syncWaveModeUI() {
    document.querySelectorAll('.wmode-btn').forEach(b => {
      const on = b.dataset.wmode === ui.waveMode;
      b.className = `wmode-btn px-2.5 py-0.5 font-medium ${on ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'bg-[var(--background)] text-[var(--muted-foreground)]'}`;
    });
  }
  function syncAxisChipsUI() {
    document.querySelectorAll('.ax-chip').forEach(b => {
      const on = ui.isolateAxis === b.dataset.ax;
      b.className = `ax-chip px-2 py-0.5 rounded-full border flex items-center gap-1 transition ${
        on ? 'border-[var(--primary)] bg-[var(--primary)]/15 font-semibold'
           : (ui.isolateAxis ? 'border-[var(--border)] opacity-45' : 'border-[var(--border)] bg-[var(--background)]')
      }`;
    });
  }

  function tick(ts) {
    if (!ui.lastTs) ui.lastTs = ts;
    const dt = Math.min(0.05, (ts - ui.lastTs) / 1000);
    ui.lastTs = ts;
    if (ui.playing && ui.selectedId) {
      const m = ui.meta.moves[ui.moveIndexMap.get(ui.selectedId)];
      const dur = m.beats === '123567' ? 3.2 : 1.7;
      ui.u = (ui.u + (dt * ui.speed) / dur) % 1.0;
      renderFrame();
      renderWaveforms(null);
    }
    requestAnimationFrame(tick);
  }

  async function boot() {
    const [metaBytes, trajBytes] = await Promise.all([
      gunzipBase64(META_GZ_B64),
      gunzipBase64(TRAJ_GZ_B64),
    ]);
    ui.meta = JSON.parse(new TextDecoder().decode(metaBytes));
    ui.trajI16 = new Int16Array(trajBytes.buffer, trajBytes.byteOffset, trajBytes.byteLength / 2);
    ui.meta.moves.forEach((m, idx) => ui.moveIndexMap.set(m.id, idx));

    document.getElementById('loading-banner').classList.add('hidden');
    document.getElementById('app').classList.remove('hidden');

    renderGlobalStats();
    populateFamilies();
    bindControls();
    syncSpeedUI();
    syncWaveModeUI();
    syncAxisChipsUI();
    setCamPreset('iso');

    // Default select an expressive momentum move if present, else first move
    const preferred = ['cbl_to_open', 'inside_turn_open_RR_high', 'l_lt_shadow_rev_180_to_open'];
    const initial = preferred.find(id => ui.moveIndexMap.has(id)) || ui.meta.moves[0].id;
    selectMove(initial);
    requestAnimationFrame(tick);
  }

  boot().catch(err => {
    document.getElementById('loading-banner').textContent = '載入失敗: ' + err.message;
    console.error(err);
  });
  </script>
</body>
</html>
"""


def main():
    parser = argparse.ArgumentParser(description="Build standalone Motion QA Dashboard HTML")
    parser.add_argument("--baselines", type=Path, required=True, help="Path to all58_baselines.json")
    parser.add_argument("--solved", type=Path, required=True, help="Path to all58_mink_solved.json")
    parser.add_argument("--eval", dest="eval_path", type=Path, required=True, help="Path to all58_eval_compare.json")
    parser.add_argument("--out", type=Path, required=True, help="Output HTML file path")
    parser.add_argument("--keys", type=int, default=41, help="Number of playback keyframes per move (default 41)")
    args = parser.parse_args()

    packed = build_compact_payload(args.baselines, args.solved, args.eval_path, n_keys=args.keys)
    html = HTML_TEMPLATE.replace("/*__META_GZ_B64__*/", packed["meta_b64"]).replace("/*__TRAJ_GZ_B64__*/", packed["traj_b64"])
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(html, encoding="utf-8")
    total_kb = args.out.stat().st_size / 1024.0
    print(
        f"Built Motion QA Dashboard ({packed['n_moves']} moves, {args.keys} keyframes/move): "
        f"{args.out} ({total_kb:.1f} KB | meta={packed['meta_kb']:.1f} KB gz, traj={packed['traj_kb']:.1f} KB gz)"
    )


if __name__ == "__main__":
    main()
