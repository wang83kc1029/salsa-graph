# Salsa State Machine

Node-based Salsa On2 (ET2, Leader perspective) dance state machine, validator, interactive graph explorer, and 3D humanoid simulator.

## Concept

- **Macro Nodes & Pose Variants (`data/nodes.yaml`)**: Canonical dance states normalized in slot-relative coordinates (`pre_1` / `pre_5`), each supporting pose/hand `variants` with 4-hand targets (`L.L`, `L.R`, `F.L`, `F.R`), joined hand-holds (`place` + `grip`), two-hand `crossing`, and wind-up yaw/lean overrides.
- **Edges (`data/edges.yaml`)**: Reusable half-bar (4-beat: `123` or `567`) transitions with `require_in` input lists, `default_out`, and `allow_out` / `prohibit_out` constraints, paired with concise motion descriptions.
- **Combos (`data/combos.yaml`)**: Ordered graph traversals with automatic variant chaining and invalid-transition rejection.
- **Primitives (`data/primitives.yaml`)**: Controlled vocabulary for body anchors, hand grips, arm crossings, and reusable On2 3-beat footwork presets.

## Quick Start

```bash
# Validate schema enums, bidirectional hand-hold symmetry, variant constraints, and combo continuity
python3 scripts/validate.py

# Print full graph summary
python3 scripts/query.py --summary

# Inspect a specific macro node, its variants, and outgoing/incoming patterns
python3 scripts/query.py --node open_pre5

# List all variants of a pattern type
python3 scripts/query.py --pattern cbl

# Build self-contained interactive Salsa State Machine + 3D Simulator (web/index.html)
python3 scripts/build_web.py

# Build public version for GitHub Pages (strips private Drive file IDs)
python3 scripts/build_web.py --public
```

Open `web/index.html` directly in any browser to inspect 4-hand node poses in 3D, chain moves via the two-stage command menu, toggle optional ZMP floor balance physics, highlight rare/unfamiliar patterns, and play full combos step-by-step.

## 3D Biomechanics & Engineering Documentation

- [`docs/biomechanics-modeling-guide.md`](docs/biomechanics-modeling-guide.md) — Research synthesis (3D Cuban Motion, 3-segment spine isolation, Inman 2:1 scapulohumeral clavicle, articulated Heel-Ball-Toe footwork, 5-point Savitzky-Golay LIPM/ZMP balance, chest-level partner admittance), architecture map, anti-flicker lessons, and commercial-safe Phase 4 dataset policy.
- [`.agents/rules/salsa-3d-motion-qa.md`](.agents/rules/salsa-3d-motion-qa.md) — Quantitative collision/smoothness gates, NY On2 technique invariants, and automated verification SOP.
- [`AGENTS.md`](AGENTS.md) — Project build workflow and agent coding guidelines.
