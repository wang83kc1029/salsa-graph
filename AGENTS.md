# `salsa-graph` — Agent Project Rules

## Repository Architecture & Build
- **Source of truth**:
  - `data/*.yaml` — Positions, hands, stances, move families/variants, footwork presets, and combos.
  - `web/template.html` — 3D Salsa On2 State Machine engine (`buildNominalBodyEvaluator`, `evaluatePinnedFootwork`, `evaluateScene3D`, `buildDancerGeometry`, `solveArm`).
- **Build & validate**: Always run `python3 scripts/build_web.py` after any edit to `data/*.yaml` or `web/template.html` to regenerate `web/graph-data.json` and standalone `web/index.html`, and verify `VALIDATION PASSED ✓`.
- **Never edit `web/index.html` or `web/graph-data.json` by hand** — they are generated outputs of `scripts/build_web.py`.

## Mandatory 3D Motion & Biomechanics QA Rule
Whenever inspecting, creating, editing, or debugging **any 3D dance animation, footwork, hand trajectory, arm IK, pose layout, or move transition**, you **MUST** read and enforce every quantitative gate, anti-flicker IK invariant, NY On2 Salsa dance principle, and multi-angle Playwright verification step in:

- [`.agents/rules/salsa-3d-motion-qa.md`](.agents/rules/salsa-3d-motion-qa.md)

Quick non-negotiables (see full rule for exact thresholds & formulas):
1. **No collisions**: `BodyDist >= 38 cm` (`>= 36 cm` close wrap), `HeadDist >= 14.6 cm` across all 8 arm segments, `F_elb -> L >= 18 cm`, dual-hand separation `>= 14 cm`, hold-orb gap `< 2 cm`.
2. **No flicker / IK jump**: Audit frame-to-frame elbow/hand/foot speed at `Δu = 0.01`; no zero-crossing pole vectors, no multi-iteration opposing repulsion loops, and orthogonal projection strictly at `dotP < 0`.
3. **Authentic NY On2 technique**: Strictly 3 steps per half-bar (`1-2-3-[4]` / `5-6-7-[8]`), Basic-sized Beat 1 & 2 o'clock Beat 2 strides, `0.00 cm`-drift **ball-of-foot (腳球)** pivot with gentle heel relevé (never heel-pivot, never protruding rear heel), Beat 4 rear-left finish poise ready for Beat 5, Follower "bus-strap (搭公車拉拉環)" inward horizontal upper arm (never `ㄑ` elbow flare), staggered dual-halo (`R-R` first over head → `L-L` second over head), and spotting.
4. **Always verify both numerically (Node VM 100-frame multi-variant audit) and visually (Python Playwright Iso + Top + Side screenshots)** before finishing.
