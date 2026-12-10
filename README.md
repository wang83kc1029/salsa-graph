# salsa-graph

Node-based Salsa On2 (ET2, Leader perspective) dance state graph dataset, validator, and query tools.

## Concept

- **Nodes (`data/nodes.yaml`)**: Canonical dance states normalized in slot-relative coordinates, explicitly specifying timing phase (`pre_1` / `pre_5`), relative pose, foot weight, all 4 hand targets (`L.L`, `L.R`, `F.L`, `F.R`), joined hand-holds (`place` + `grip`), and two-hand `crossing`.
- **Edges (`data/edges.yaml`)**: Reusable half-bar (4-beat: `123` or `567`) pattern transitions between nodes, combining structured graph metadata (`pattern_type`, `slot_swap`, `turn`, `footwork` preset) with concise natural-language motion descriptions.
- **Combos (`data/combos.yaml`)**: Ordered graph traversals mapped to source dance videos and timestamps.
- **Primitives (`data/primitives.yaml`)**: Controlled vocabulary for body anchors, hand grips, arm crossings, and reusable On2 3-beat footwork presets.

## Quick Start

```bash
# Validate schema enums, bidirectional hand-hold symmetry, phase alternation, and combo continuity
python3 scripts/validate.py

# Print full graph summary
python3 scripts/query.py --summary

# Inspect a specific state node and its outgoing/incoming patterns
python3 scripts/query.py --node open_LR_pre5

# List all variants of a pattern type
python3 scripts/query.py --pattern cbl

# Export compiled JSON bundle (for web graph viewer or future 3D visualization)
python3 scripts/query.py --export-json build/graph.json

# Build self-contained interactive Graph Explorer + 3D Pose Simulator (web/index.html)
python3 scripts/build_web.py
```

Open `web/index.html` directly in any browser (zero external CDN dependencies except Tailwind CSS) to inspect 4-hand node poses in 3D, highlight rare/unfamiliar patterns, and play full combos step-by-step.
