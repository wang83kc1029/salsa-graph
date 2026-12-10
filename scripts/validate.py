#!/usr/bin/env python3
"""Validate Salsa On2 dance graph YAML dataset for structural & domain consistency."""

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


def canonical_node_key(node: dict[str, Any], ignore_free_height: bool = False) -> str:
    """Build a canonical fingerprint for duplicate-node detection."""
    slots = dict(node["hands"]["slots"])
    if ignore_free_height:
        for k, v in slots.items():
            if isinstance(v, str) and v.startswith("free_"):
                slots[k] = "free"
    holds = sorted(
        (tuple(sorted(h["pair"])), h["place"], h["grip"])
        for h in node["hands"].get("holds", [])
    )
    payload = {
        "phase": node["phase"],
        "rel": node["rel"],
        "feet": node["feet"],
        "slots": slots,
        "holds": holds,
        "crossing": node["hands"]["crossing"],
    }
    return json.dumps(payload, sort_keys=True, ensure_ascii=False)


def main() -> int:
    primitives = load_yaml("primitives.yaml")
    nodes = load_yaml("nodes.yaml").get("nodes", {})
    edges = load_yaml("edges.yaml").get("edges", {})
    combos = load_yaml("combos.yaml").get("combos", {})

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

    # 1. Validate Nodes
    exact_seen: dict[str, str] = {}
    fuzzy_seen: dict[str, str] = {}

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

        hands = node.get("hands", {})
        slots = hands.get("slots", {})
        if set(slots.keys()) != set(HAND_SLOTS):
            errors.append(f"[node:{nid}] hands.slots must have exact keys {HAND_SLOTS}, got {list(slots.keys())}")
            continue

        # Validate anchor values and extract hand-to-hand pairs from slots
        slot_pairs: set[tuple[str, str]] = set()
        for hand_key, target in slots.items():
            if target not in valid_anchors:
                errors.append(f"[node:{nid}] hands.slots[{hand_key}] invalid anchor: {target!r}")
            if target in ANCHOR_TO_SLOT:
                other_slot = ANCHOR_TO_SLOT[target]
                if other_slot == hand_key:
                    errors.append(f"[node:{nid}] hand {hand_key} cannot hold itself")
                elif slots.get(other_slot) != SLOT_TO_ANCHOR[hand_key]:
                    errors.append(
                        f"[node:{nid}] asymmetric hand-hold: {hand_key} -> {target}, "
                        f"but {other_slot} -> {slots.get(other_slot)!r} (expected {SLOT_TO_ANCHOR[hand_key]!r})"
                    )
                else:
                    slot_pairs.add(tuple(sorted((hand_key, other_slot))))

        # Validate holds list matches bidirectional slot pairs 1-to-1
        hold_pairs: set[tuple[str, str]] = set()
        for idx, hold in enumerate(hands.get("holds", [])):
            pair = hold.get("pair", [])
            if len(pair) != 2 or not all(p in HAND_SLOTS for p in pair):
                errors.append(f"[node:{nid}] holds[{idx}].pair invalid: {pair!r}")
                continue
            norm_pair = tuple(sorted(pair))
            if norm_pair in hold_pairs:
                errors.append(f"[node:{nid}] duplicate hold pair: {pair!r}")
            hold_pairs.add(norm_pair)
            if hold.get("place") not in valid_hold_places:
                errors.append(f"[node:{nid}] holds[{idx}].place invalid: {hold.get('place')!r}")
            if hold.get("grip") not in valid_grips:
                errors.append(f"[node:{nid}] holds[{idx}].grip invalid: {hold.get('grip')!r}")

        if slot_pairs != hold_pairs:
            errors.append(
                f"[node:{nid}] hand-hold mismatch between slots ({sorted(slot_pairs)}) "
                f"and holds ({sorted(hold_pairs)})"
            )

        crossing = hands.get("crossing")
        if crossing not in valid_crossings:
            errors.append(f"[node:{nid}] invalid hands.crossing: {crossing!r}")
        if crossing != "none" and len(hold_pairs) < 2:
            warnings.append(f"[node:{nid}] crossing={crossing!r} set with fewer than 2 holds")

        # Validate optional node variants (Prep / height / posture overrides)
        variants = node.get("variants")
        if variants is not None:
            if not isinstance(variants, dict):
                errors.append(f"[node:{nid}] variants must be a mapping")
            else:
                valid_leans = {"none", "left", "right", "forward", "back"}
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
                    ov_holds = ov.get("holds")
                    if ov_holds is not None:
                        if not isinstance(ov_holds, list):
                            errors.append(f"[node:{nid}.variants.{vid}] overrides.holds must be a list")
                        else:
                            for hidx, h in enumerate(ov_holds):
                                pair = h.get("pair", [])
                                if len(pair) != 2 or not all(p in HAND_SLOTS for p in pair):
                                    errors.append(f"[node:{nid}.variants.{vid}] holds[{hidx}].pair invalid: {pair!r}")
                                    continue
                                if tuple(sorted(pair)) not in hold_pairs:
                                    errors.append(
                                        f"[node:{nid}.variants.{vid}] holds[{hidx}].pair {pair!r} not in base node holds"
                                    )
                                if "place" in h and h["place"] not in valid_hold_places:
                                    errors.append(f"[node:{nid}.variants.{vid}] holds[{hidx}].place invalid: {h['place']!r}")
                                if "grip" in h and h["grip"] not in valid_grips:
                                    errors.append(f"[node:{nid}.variants.{vid}] holds[{hidx}].grip invalid: {h['grip']!r}")

        # Duplicate detection
        exact_k = canonical_node_key(node, ignore_free_height=False)
        if exact_k in exact_seen:
            errors.append(f"[node:{nid}] exact duplicate of node {exact_seen[exact_k]!r}")
        else:
            exact_seen[exact_k] = nid

        fuzzy_k = canonical_node_key(node, ignore_free_height=True)
        if fuzzy_k in fuzzy_seen and exact_seen.get(exact_k) == nid:
            warnings.append(
                f"[node:{nid}] matches {fuzzy_seen[fuzzy_k]!r} when ignoring free-hand height"
            )
        else:
            fuzzy_seen[fuzzy_k] = nid

    # 2. Validate Edges
    out_edges: dict[str, list[str]] = defaultdict(list)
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

        from_var = edge.get("from_variant")
        if from_var is not None and src in nodes:
            if from_var not in (nodes[src].get("variants") or {}):
                errors.append(
                    f"[edge:{eid}] unknown from_variant {from_var!r} on node {src!r}"
                )
        to_var = edge.get("to_variant")
        if to_var is not None and dst in nodes:
            if to_var not in (nodes[dst].get("variants") or {}):
                errors.append(
                    f"[edge:{eid}] unknown to_variant {to_var!r} on node {dst!r}"
                )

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
            out_edges[src].append(eid)

        fw = edge.get("footwork")
        if fw is not None and fw not in valid_footworks:
            errors.append(f"[edge:{eid}] unknown footwork preset: {fw!r}")
        elif fw is not None:
            preset_beats = str(primitives["footwork_presets"][fw]["beats"])
            if preset_beats != beats:
                errors.append(
                    f"[edge:{eid}] footwork preset {fw!r} has beats={preset_beats}, edge has beats={beats}"
                )

    # 3. Validate Combos
    edge_usage: Counter[str] = Counter()
    for cid, combo in combos.items():
        steps = combo.get("steps", [])
        if not steps:
            warnings.append(f"[combo:{cid}] has no steps")
            continue
        prev_to: str | None = None
        prev_to_var: str | None = None
        prev_t_end: float = -1.0
        for idx, step in enumerate(steps, start=1):
            eid = step.get("edge")
            if eid not in edges:
                errors.append(f"[combo:{cid}] step {idx} unknown edge: {eid!r}")
                continue
            edge = edges[eid]
            edge_usage[eid] += 1

            step_beats = str(step.get("beats", ""))
            if step_beats != str(edge["beats"]):
                errors.append(
                    f"[combo:{cid}] step {idx} beats={step_beats!r} != edge {eid} beats={edge['beats']!r}"
                )
            if prev_to is not None and edge["from"] != prev_to:
                errors.append(
                    f"[combo:{cid}] step {idx} discontinuity: previous ended at {prev_to!r}, "
                    f"but {eid!r} starts at {edge['from']!r}"
                )
            cur_from_var = edge.get("from_variant")
            if prev_to_var is not None and cur_from_var is not None and prev_to_var != cur_from_var:
                errors.append(
                    f"[combo:{cid}] step {idx} variant conflict: previous ended in variant {prev_to_var!r}, "
                    f"but {eid!r} requires from_variant {cur_from_var!r}"
                )
            prev_to = edge["to"]
            prev_to_var = edge.get("to_variant")

            t = step.get("t")
            if isinstance(t, list) and len(t) == 2:
                t0, t1 = float(t[0]), float(t[1])
                if t1 <= t0:
                    errors.append(f"[combo:{cid}] step {idx} invalid timestamp range: {t}")
                if t0 < prev_t_end - 0.05:
                    warnings.append(
                        f"[combo:{cid}] step {idx} timestamp {t0} overlaps previous end {prev_t_end}"
                    )
                prev_t_end = t1

    # Report
    if warnings:
        print("WARNINGS:")
        for w in warnings:
            print(f"  - {w}")

    if errors:
        print("VALIDATION FAILED:")
        for e in errors:
            print(f"  - {e}")
        return 1

    variant_count = sum(len(n.get("variants") or {}) for n in nodes.values())
    print("VALIDATION PASSED ✓")
    print(f"  Nodes:    {len(nodes)} (variants: {variant_count})")
    print(f"  Edges:    {len(edges)}")
    print(f"  Combos:   {len(combos)}")

    branch_nodes = {n: es for n, es in out_edges.items() if len(es) >= 2}
    if branch_nodes:
        print("  Branching Nodes (>= 2 outgoing patterns):")
        for nid, eids in branch_nodes.items():
            print(f"    * {nid} ({nodes[nid]['name']}):")
            for eid in eids:
                e = edges[eid]
                vtag = f" [prep:{e['from_variant']}]" if e.get("from_variant") else ""
                print(f"        -> [{e['beats']}]{vtag} {eid} ({e['name']}) [used {edge_usage[eid]}x]")

    unused_edges = [eid for eid in edges if edge_usage[eid] == 0]
    if unused_edges:
        print(f"  Unused Edges: {unused_edges}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
