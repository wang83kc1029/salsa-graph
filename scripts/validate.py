#!/usr/bin/env python3
"""Validate Salsa On2 Macro-Node dance graph YAML dataset & auto-resolve combo variants."""

from __future__ import annotations

import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import yaml

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
HAND_SLOTS = ("L.L", "L.R", "F.L", "F.R")
SLOT_TO_ANCHOR = {
    "L.L": "L.L_hand",
    "L.R": "L.R_hand",
    "F.L": "F.L_hand",
    "F.R": "F.R_hand",
}
ANCHOR_TO_SLOT = {v: k for k, v in SLOT_TO_ANCHOR.items()}


def load_yaml(name: str) -> dict[str, Any]:
    path = DATA_DIR / name
    with path.open("r", encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


def resolve_node_variant(node: dict[str, Any], variant_id: str | None = None) -> dict[str, Any]:
    """Return a node's full rel + hands state with the specified variant applied."""
    variants = node.get("variants") or {}
    vid = variant_id or node.get("default_variant")
    vdef = variants.get(vid, {}) if vid else {}
    ov = vdef.get("overrides") or {}

    rel = {**node.get("rel", {}), **(ov.get("rel") or {})}
    base_hands = node.get("hands", {})
    ov_hands = ov.get("hands") or {}

    slots = dict(ov_hands.get("slots", base_hands.get("slots", {})))
    crossing = ov_hands.get("crossing", base_hands.get("crossing", "none"))

    if "holds" in ov_hands:
        holds = [dict(h) for h in ov_hands["holds"]]
    elif "holds" in ov:
        # Backward-compatible partial hold override
        by_pair = {tuple(sorted(h["pair"])): h for h in ov["holds"]}
        holds = []
        for h in base_hands.get("holds", []):
            key = tuple(sorted(h["pair"]))
            merged = dict(h)
            if key in by_pair:
                if "place" in by_pair[key]:
                    merged["place"] = by_pair[key]["place"]
                if "grip" in by_pair[key]:
                    merged["grip"] = by_pair[key]["grip"]
            holds.append(merged)
    else:
        holds = [dict(h) for h in base_hands.get("holds", [])]

    return {
        **node,
        "rel": rel,
        "hands": {"slots": slots, "holds": holds, "crossing": crossing},
        "resolved_variant": vid,
    }


def edge_allowed_inputs(edge: dict[str, Any], nodes: dict[str, Any]) -> list[str]:
    """Expand an edge's `require_in` list into concrete valid variant IDs on `from`."""
    src = edge.get("from")
    if src not in nodes:
        return []
    all_vars = list((nodes[src].get("variants") or {}).keys())
    req = edge.get("require_in")
    if req is None:
        return all_vars
    if "any" in req:
        return all_vars
    return [v for v in req if v in all_vars]


def edge_allowed_outputs(edge: dict[str, Any], nodes: dict[str, Any]) -> list[str]:
    """Compute concrete valid output variant IDs on `to` from allow_out or prohibit_out."""
    dst = edge.get("to")
    if dst not in nodes:
        return []
    all_vars = list((nodes[dst].get("variants") or {}).keys())
    if "allow_out" in edge and edge["allow_out"] is not None:
        allowed = set(edge["allow_out"])
        return [v for v in all_vars if v in allowed]
    if "prohibit_out" in edge and edge["prohibit_out"] is not None:
        prohibited = set(edge["prohibit_out"])
        return [v for v in all_vars if v not in prohibited]
    return all_vars


def resolve_combo_steps(
    cid: str,
    combo: dict[str, Any],
    nodes: dict[str, Any],
    edges: dict[str, Any],
) -> tuple[list[dict[str, Any]], list[str], list[str]]:
    """Auto-chain & validate every step's (resolved_in, resolved_out) for a combo."""
    errors: list[str] = []
    warnings: list[str] = []
    steps = combo.get("steps", [])
    if not steps:
        warnings.append(f"[combo:{cid}] has no steps")
        return [], errors, warnings

    resolved: list[dict[str, Any]] = [dict(st) for st in steps]
    prev_t_end = -1.0

    # Structural & timestamp checks first
    for idx, st in enumerate(steps):
        eid = st.get("edge")
        if eid not in edges:
            errors.append(f"[combo:{cid}] step {idx + 1} unknown edge: {eid!r}")
            continue
        edge = edges[eid]
        step_beats = str(st.get("beats", ""))
        if step_beats != str(edge["beats"]):
            errors.append(
                f"[combo:{cid}] step {idx + 1} beats={step_beats!r} != edge {eid} beats={edge['beats']!r}"
            )
        if idx > 0 and steps[idx - 1].get("edge") in edges:
            prev_edge = edges[steps[idx - 1]["edge"]]
            if edge["from"] != prev_edge["to"]:
                errors.append(
                    f"[combo:{cid}] step {idx + 1} node discontinuity: previous ended at {prev_edge['to']!r}, "
                    f"but {eid!r} starts at {edge['from']!r}"
                )
        t = st.get("t")
        if isinstance(t, list) and len(t) == 2:
            t0, t1 = float(t[0]), float(t[1])
            if t1 <= t0:
                errors.append(f"[combo:{cid}] step {idx + 1} invalid timestamp range: {t}")
            if t0 < prev_t_end - 0.05:
                warnings.append(
                    f"[combo:{cid}] step {idx + 1} timestamp {t0} overlaps previous end {prev_t_end}"
                )
            prev_t_end = t1

    if errors:
        return resolved, errors, warnings

    # Step 0 input variant
    first_edge = edges[steps[0]["edge"]]
    first_ins = edge_allowed_inputs(first_edge, nodes)
    req_in0 = steps[0].get("in_variant")
    if req_in0 is not None:
        if req_in0 not in first_ins:
            errors.append(
                f"[combo:{cid}] step 1 invalid in_variant {req_in0!r} for {steps[0]['edge']!r} "
                f"(accepts {first_ins})"
            )
        resolved[0]["resolved_in"] = req_in0
    elif len(first_ins) == 1:
        resolved[0]["resolved_in"] = first_ins[0]
    else:
        src_def = nodes[first_edge["from"]].get("default_variant")
        resolved[0]["resolved_in"] = src_def if src_def in first_ins else first_ins[0]

    # Auto-chain consecutive steps i -> i+1:
    # previous move's output variant automatically sets to next move's required input variant!
    for i in range(len(steps) - 1):
        eid_a = steps[i]["edge"]
        eid_b = steps[i + 1]["edge"]
        edge_a = edges[eid_a]
        edge_b = edges[eid_b]

        outs_a = edge_allowed_outputs(edge_a, nodes)
        ins_b = edge_allowed_inputs(edge_b, nodes)
        explicit_in_b = steps[i + 1].get("in_variant")
        explicit_out_a = steps[i].get("out_variant")

        chosen: str | None = None
        if explicit_in_b is not None:
            chosen = explicit_in_b
        elif "any" not in (edge_b.get("require_in") or []) and len(ins_b) == 1:
            chosen = ins_b[0]
        elif explicit_out_a is not None:
            chosen = explicit_out_a
        elif edge_a.get("default_out") in ins_b and edge_a.get("default_out") in outs_a:
            chosen = edge_a["default_out"]
        else:
            common = [v for v in ins_b if v in outs_a]
            if common:
                chosen = common[0]
            elif ins_b:
                chosen = ins_b[0]

        if chosen is None:
            errors.append(
                f"[combo:{cid}] step {i + 1}->{i + 2} ({eid_a} -> {eid_b}): no compatible variant"
            )
            continue

        if chosen not in outs_a:
            if "prohibit_out" in edge_a and chosen in (edge_a.get("prohibit_out") or []):
                reason = f"variant {chosen!r} is in {eid_a}.prohibit_out ({edge_a['prohibit_out']})"
            else:
                reason = f"variant {chosen!r} is not in {eid_a}.allow_out ({outs_a})"
            errors.append(
                f"[combo:{cid}] step {i + 1}->{i + 2} INVALID combo transition ({eid_a} -> {eid_b}): {reason}"
            )
        if chosen not in ins_b:
            errors.append(
                f"[combo:{cid}] step {i + 2} INVALID input ({eid_b}): variant {chosen!r} not in require_in ({ins_b})"
            )

        resolved[i]["resolved_out"] = chosen
        resolved[i + 1]["resolved_in"] = chosen

    # Final step output variant
    last_idx = len(steps) - 1
    last_edge = edges[steps[last_idx]["edge"]]
    last_outs = edge_allowed_outputs(last_edge, nodes)
    explicit_last_out = steps[last_idx].get("out_variant")
    if explicit_last_out is not None:
        if explicit_last_out not in last_outs:
            errors.append(
                f"[combo:{cid}] step {last_idx + 1} invalid out_variant {explicit_last_out!r} "
                f"for {steps[last_idx]['edge']!r} (allowed {last_outs})"
            )
        resolved[last_idx]["resolved_out"] = explicit_last_out
    else:
        resolved[last_idx]["resolved_out"] = last_edge.get("default_out")

    return resolved, errors, warnings


def _validate_hands(
    prefix: str,
    hands: dict[str, Any],
    valid_anchors: set[str],
    valid_hold_places: set[str],
    valid_grips: set[str],
    valid_crossings: set[str],
    errors: list[str],
    warnings: list[str],
) -> None:
    slots = hands.get("slots", {})
    if set(slots.keys()) != set(HAND_SLOTS):
        errors.append(f"{prefix} hands.slots must have exact keys {HAND_SLOTS}, got {list(slots.keys())}")
        return

    slot_pairs: set[tuple[str, str]] = set()
    for hand_key, target in slots.items():
        if target not in valid_anchors:
            errors.append(f"{prefix} hands.slots[{hand_key}] invalid anchor: {target!r}")
        if target in ANCHOR_TO_SLOT:
            other_slot = ANCHOR_TO_SLOT[target]
            if other_slot == hand_key:
                errors.append(f"{prefix} hand {hand_key} cannot hold itself")
            elif slots.get(other_slot) != SLOT_TO_ANCHOR[hand_key]:
                errors.append(
                    f"{prefix} asymmetric hand-hold: {hand_key} -> {target}, "
                    f"but {other_slot} -> {slots.get(other_slot)!r} (expected {SLOT_TO_ANCHOR[hand_key]!r})"
                )
            else:
                slot_pairs.add(tuple(sorted((hand_key, other_slot))))

    hold_pairs: set[tuple[str, str]] = set()
    for idx, hold in enumerate(hands.get("holds", [])):
        pair = hold.get("pair", [])
        if len(pair) != 2 or not all(p in HAND_SLOTS for p in pair):
            errors.append(f"{prefix} holds[{idx}].pair invalid: {pair!r}")
            continue
        norm_pair = tuple(sorted(pair))
        if norm_pair in hold_pairs:
            errors.append(f"{prefix} duplicate hold pair: {pair!r}")
        hold_pairs.add(norm_pair)
        if hold.get("place") not in valid_hold_places:
            errors.append(f"{prefix} holds[{idx}].place invalid: {hold.get('place')!r}")
        if hold.get("grip") not in valid_grips:
            errors.append(f"{prefix} holds[{idx}].grip invalid: {hold.get('grip')!r}")

    if slot_pairs != hold_pairs:
        errors.append(
            f"{prefix} hand-hold mismatch between slots ({sorted(slot_pairs)}) and holds ({sorted(hold_pairs)})"
        )

    crossing = hands.get("crossing")
    if crossing not in valid_crossings:
        errors.append(f"{prefix} invalid hands.crossing: {crossing!r}")
    if crossing != "none" and len(hold_pairs) < 2:
        warnings.append(f"{prefix} crossing={crossing!r} set with fewer than 2 holds")


def validate_dataset(
    primitives: dict[str, Any],
    nodes: dict[str, Any],
    edges: dict[str, Any],
    combos: dict[str, Any],
) -> tuple[list[str], list[str], dict[str, list[dict[str, Any]]]]:
    errors: list[str] = []
    warnings: list[str] = []

    valid_phases = set(primitives["phases"].keys())
    valid_facing = set(primitives["rel_enums"]["facing"])
    valid_distance = set(primitives["rel_enums"]["distance"])
    valid_slot_offset = set(primitives["rel_enums"]["slot_offset"])
    valid_weights = set(primitives["foot_weights"])
    valid_anchors: set[str] = set()
    for group in primitives["anchors"].values():
        valid_anchors.update(group)
    valid_hold_places = valid_anchors | set(primitives["between_places"])
    valid_grips = set(primitives["grips"].keys())
    valid_crossings = set(primitives["crossings"].keys())
    valid_footworks = set(primitives["footwork_presets"].keys())
    valid_leans = {"none", "left", "right", "forward", "back"}

    # 1. Validate Macro Nodes & Every Variant
    for nid, node in nodes.items():
        phase = node.get("phase")
        if phase not in valid_phases:
            errors.append(f"[node:{nid}] invalid phase: {phase!r}")

        rel = node.get("rel", {})
        if rel.get("facing") not in valid_facing:
            errors.append(f"[node:{nid}] invalid rel.facing: {rel.get('facing')!r}")
        if rel.get("distance") not in valid_distance:
            errors.append(f"[node:{nid}] invalid rel.distance: {rel.get('distance')!r}")
        if rel.get("slot_offset") not in valid_slot_offset:
            errors.append(f"[node:{nid}] invalid rel.slot_offset: {rel.get('slot_offset')!r}")

        feet = node.get("feet", {})
        for wkey in ("L_weight", "F_weight"):
            if feet.get(wkey) not in valid_weights:
                errors.append(f"[node:{nid}] invalid feet.{wkey}: {feet.get(wkey)!r}")

        _validate_hands(
            f"[node:{nid}]",
            node.get("hands", {}),
            valid_anchors,
            valid_hold_places,
            valid_grips,
            valid_crossings,
            errors,
            warnings,
        )

        variants = node.get("variants")
        if not isinstance(variants, dict) or not variants:
            errors.append(f"[node:{nid}] must define a non-empty `variants` mapping")
            continue

        def_var = node.get("default_variant")
        if def_var not in variants:
            errors.append(f"[node:{nid}] default_variant {def_var!r} not in variants {list(variants.keys())}")

        seen_variant_fps: dict[str, str] = {}
        for vid, vdef in variants.items():
            if not isinstance(vdef, dict) or not vdef.get("label"):
                errors.append(f"[node:{nid}.variants.{vid}] must define a non-empty label")
                continue
            ov = vdef.get("overrides", {})
            if not isinstance(ov, dict):
                errors.append(f"[node:{nid}.variants.{vid}] overrides must be a mapping")
                continue
            ov_rel = ov.get("rel")
            if ov_rel is not None:
                if not isinstance(ov_rel, dict):
                    errors.append(f"[node:{nid}.variants.{vid}] overrides.rel must be a mapping")
                else:
                    for rk, rv in ov_rel.items():
                        if rk == "facing" and rv not in valid_facing:
                            errors.append(f"[node:{nid}.variants.{vid}] invalid rel.facing: {rv!r}")
                        elif rk == "distance" and rv not in valid_distance:
                            errors.append(f"[node:{nid}.variants.{vid}] invalid rel.distance: {rv!r}")
                        elif rk == "slot_offset" and rv not in valid_slot_offset:
                            errors.append(f"[node:{nid}.variants.{vid}] invalid rel.slot_offset: {rv!r}")
                        elif rk in ("L_yaw_deg", "F_yaw_deg"):
                            if not isinstance(rv, (int, float)) or not (-180 <= rv <= 180):
                                errors.append(f"[node:{nid}.variants.{vid}] invalid rel.{rk}: {rv!r}")
                        elif rk in ("L_lean", "F_lean"):
                            if rv not in valid_leans:
                                errors.append(f"[node:{nid}.variants.{vid}] invalid rel.{rk}: {rv!r}")
                        elif rk not in ("facing", "distance", "slot_offset"):
                            errors.append(f"[node:{nid}.variants.{vid}] unknown rel override key: {rk!r}")

            resolved = resolve_node_variant(node, vid)
            _validate_hands(
                f"[node:{nid}.{vid}]",
                resolved["hands"],
                valid_anchors,
                valid_hold_places,
                valid_grips,
                valid_crossings,
                errors,
                warnings,
            )
            fp = json.dumps(
                {
                    "rel": resolved["rel"],
                    "slots": resolved["hands"]["slots"],
                    "holds": sorted(
                        (tuple(sorted(h["pair"])), h["place"], h["grip"])
                        for h in resolved["hands"]["holds"]
                    ),
                    "crossing": resolved["hands"]["crossing"],
                },
                sort_keys=True,
                ensure_ascii=False,
            )
            if fp in seen_variant_fps:
                errors.append(
                    f"[node:{nid}.variants.{vid}] duplicates variant {seen_variant_fps[fp]!r}"
                )
            else:
                seen_variant_fps[fp] = vid

    # 2. Validate Edges (require_in list + default_out + allow_out XOR prohibit_out)
    for eid, edge in edges.items():
        src = edge.get("from")
        dst = edge.get("to")
        beats = str(edge.get("beats", ""))
        if src not in nodes:
            errors.append(f"[edge:{eid}] unknown from node: {src!r}")
        if dst not in nodes:
            errors.append(f"[edge:{eid}] unknown to node: {dst!r}")
        if beats not in ("123", "567", "123567"):
            errors.append(f"[edge:{eid}] invalid beats: {beats!r}")

        if src in nodes:
            src_vars = set((nodes[src].get("variants") or {}).keys())
            req_in = edge.get("require_in")
            if not isinstance(req_in, list) or not req_in:
                errors.append(f"[edge:{eid}] require_in must be a non-empty list (e.g. [any] or [LR])")
            else:
                for v in req_in:
                    if v != "any" and v not in src_vars:
                        errors.append(f"[edge:{eid}] unknown require_in variant {v!r} on node {src!r}")

        if dst in nodes:
            dst_vars = set((nodes[dst].get("variants") or {}).keys())
            has_allow = "allow_out" in edge and edge["allow_out"] is not None
            has_prohibit = "prohibit_out" in edge and edge["prohibit_out"] is not None
            if has_allow and has_prohibit:
                errors.append(f"[edge:{eid}] cannot set both allow_out and prohibit_out")
            if has_allow:
                if not isinstance(edge["allow_out"], list) or not edge["allow_out"]:
                    errors.append(f"[edge:{eid}] allow_out must be a non-empty list")
                else:
                    for v in edge["allow_out"]:
                        if v not in dst_vars:
                            errors.append(f"[edge:{eid}] unknown allow_out variant {v!r} on node {dst!r}")
            if has_prohibit:
                if not isinstance(edge["prohibit_out"], list):
                    errors.append(f"[edge:{eid}] prohibit_out must be a list")
                else:
                    for v in edge["prohibit_out"]:
                        if v not in dst_vars:
                            errors.append(f"[edge:{eid}] unknown prohibit_out variant {v!r} on node {dst!r}")

            allowed_outs = edge_allowed_outputs(edge, nodes)
            if not allowed_outs:
                errors.append(f"[edge:{eid}] leaves zero valid output variants on {dst!r}")
            def_out = edge.get("default_out")
            if def_out not in dst_vars:
                errors.append(f"[edge:{eid}] unknown default_out {def_out!r} on node {dst!r}")
            elif def_out not in allowed_outs:
                errors.append(f"[edge:{eid}] default_out {def_out!r} is not allowed by allow_out/prohibit_out")

        if src in nodes and dst in nodes:
            src_phase = nodes[src]["phase"]
            dst_phase = nodes[dst]["phase"]
            if beats == "123" and (src_phase != "pre_1" or dst_phase != "pre_5"):
                errors.append(
                    f"[edge:{eid}] beats=123 requires pre_1 -> pre_5, got {src_phase} -> {dst_phase}"
                )
            elif beats == "567" and (src_phase != "pre_5" or dst_phase != "pre_1"):
                errors.append(
                    f"[edge:{eid}] beats=567 requires pre_5 -> pre_1, got {src_phase} -> {dst_phase}"
                )

        fw = edge.get("footwork")
        if fw is not None and fw not in valid_footworks:
            errors.append(f"[edge:{eid}] unknown footwork preset: {fw!r}")
        elif fw is not None:
            preset_beats = str(primitives["footwork_presets"][fw]["beats"])
            if preset_beats != beats:
                errors.append(
                    f"[edge:{eid}] footwork preset {fw!r} has beats={preset_beats}, edge has beats={beats}"
                )

    # 3. Validate & Resolve Combos
    resolved_combos: dict[str, list[dict[str, Any]]] = {}
    for cid, combo in combos.items():
        res_steps, c_errs, c_warns = resolve_combo_steps(cid, combo, nodes, edges)
        resolved_combos[cid] = res_steps
        errors.extend(c_errs)
        warnings.extend(c_warns)

    return errors, warnings, resolved_combos


def main() -> int:
    primitives = load_yaml("primitives.yaml")
    nodes = load_yaml("nodes.yaml").get("nodes", {})
    edges = load_yaml("edges.yaml").get("edges", {})
    combos = load_yaml("combos.yaml").get("combos", {})

    errors, warnings, resolved_combos = validate_dataset(primitives, nodes, edges, combos)

    if warnings:
        print("WARNINGS:")
        for w in warnings:
            print(f"  - {w}")

    if errors:
        print("VALIDATION FAILED:")
        for e in errors:
            print(f"  - {e}")
        return 1

    edge_usage: Counter[str] = Counter()
    for cid, steps in resolved_combos.items():
        for st in steps:
            edge_usage[st["edge"]] += 1

    corridors: dict[tuple[str, str], list[str]] = defaultdict(list)
    for eid, e in edges.items():
        corridors[(e["from"], e["to"])].append(eid)

    variant_count = sum(len(n.get("variants") or {}) for n in nodes.values())
    print("VALIDATION PASSED ✓")
    print(f"  Macro Nodes: {len(nodes)} (total variants: {variant_count})")
    print(f"  Edges:       {len(edges)} (across {len(corridors)} directed corridors)")
    print(f"  Combos:      {len(combos)}")

    print("  Corridor Bundles:")
    for (src, dst), eids in corridors.items():
        print(f"    * {src} -> {dst} ({len(eids)} moves):")
        for eid in eids:
            e = edges[eid]
            ins = ",".join(e["require_in"])
            outs = f"allow:{e['allow_out']}" if "allow_out" in e else f"prohibit:{e.get('prohibit_out', [])}"
            print(f"        - [{e['beats']}] {eid} (in:[{ins}] -> def:{e['default_out']} | {outs}) [{edge_usage[eid]}x]")

    print("  Resolved Combo Chains:")
    for cid, steps in resolved_combos.items():
        print(f"    * {cid}:")
        for idx, st in enumerate(steps, start=1):
            e = edges[st["edge"]]
            print(
                f"        {idx:2d}. Bar {st['bar']} ({st['beats']}) {st['edge']}: "
                f"{e['from']}[{st['resolved_in']}] -> {e['to']}[{st['resolved_out']}]"
            )

    unused_edges = [eid for eid in edges if edge_usage[eid] == 0]
    if unused_edges:
        print(f"  Unused Edges: {unused_edges}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
