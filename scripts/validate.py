#!/usr/bin/env python3
"""Validate Salsa On2 Orthogonal State Machine YAML dataset & auto-chain 4D combo states."""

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


def load_dataset() -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], dict[str, Any]]:
    primitives = load_yaml("primitives.yaml")
    nodes_doc = load_yaml("nodes.yaml")
    edges_doc = load_yaml("edges.yaml")
    combos_doc = load_yaml("combos.yaml")
    return primitives, nodes_doc, edges_doc, combos_doc.get("combos", {})


def is_stance_compatible(
    stance_id: str,
    hand_id: str,
    beat: int,
    stance_preps: dict[str, Any],
) -> tuple[bool, str]:
    sdef = stance_preps.get(stance_id)
    if not sdef:
        return False, f"Unknown stance_prep {stance_id!r}"
    allowed_beats = sdef.get("allowed_beats", [1, 5])
    if beat not in allowed_beats:
        return False, f"Stance {stance_id} only allowed on beat {allowed_beats}, got beat={beat}"
    comp = sdef.get("compatible_hands", ["any"])
    if "any" not in comp and hand_id not in comp:
        return False, f"Stance {stance_id} not compatible with hand {hand_id!r}"
    return True, ""


def compute_move_end_beat(move: dict[str, Any], start_beat: int) -> int:
    ep = move["end_pose"]
    if ep.get("beat_rule") == "flip":
        return 5 if start_beat == 1 else 1
    return int(ep["beat"])


def compute_move_allowed_end_positions(move: dict[str, Any], start_pos: str) -> list[str]:
    ep = move["end_pose"]
    if ep.get("position_rule") == "same":
        return [start_pos]
    return [t["position"] for t in ep.get("targets", [])]


def compute_move_allowed_end_hands(
    move: dict[str, Any],
    start_state: dict[str, Any],
    end_pos: str,
    hands_def: dict[str, Any],
) -> tuple[list[str], str]:
    ep = move["end_pose"]
    rule = ep.get("hand_rule")
    if rule == "same_pairing":
        in_hand = start_state["hands"]
        in_pairing = hands_def[in_hand]["pairing"]
        allowed = [
            hid for hid, h in hands_def.items()
            if end_pos in h.get("positions", []) and h.get("pairing") == in_pairing
        ]
        default = in_hand if in_hand in allowed else (allowed[0] if allowed else in_hand)
        return allowed, default

    if rule == "diff_pairing_non_hammerlock":
        in_hand = start_state["hands"]
        in_pairing = hands_def[in_hand]["pairing"]
        allowed = [
            hid for hid, h in hands_def.items()
            if end_pos in h.get("positions", [])
            and h.get("group") != "hammerlock"
            and h.get("pairing") != in_pairing
        ]
        default = "LR+RL" if "LR+RL" in allowed else ("LR" if "LR" in allowed else (allowed[0] if allowed else ""))
        return allowed, default

    if rule == "open_non_hammerlock_keep_default":
        in_hand = start_state["hands"]
        allowed = [
            hid for hid, h in hands_def.items()
            if end_pos in h.get("positions", [])
            and h.get("group") != "hammerlock"
        ]
        default = in_hand if in_hand in allowed else ("LR+RL" if "LR+RL" in allowed else (allowed[0] if allowed else in_hand))
        return allowed, default

    if rule == "f_rt_R_standard":
        in_hand = start_state["hands"]
        f_rt_r_map = {
            "RL":        (["LR+RL_H", "LR+RL", "RL"],        "LR+RL_H"),
            "LR+RL":     (["LR+RL", "LR+RL_H", "RL"],        "LR+RL"),
            "LR+RL_H":   (["LR+RL_H", "LR+RL", "RL"],        "LR+RL_H"),
            "LR_H+RL_H": (["LR+RL", "LR+RL_H", "RL"],        "LR+RL"),
            "RR":        (["RR", "LR+RL", "LR+RL_H"],        "RR"),
            "RR_L":      (["RR", "LR+RL", "LR+RL_H"],        "RR"),
            "RR/LL":     (["LL_H", "LL", "RR", "LR+RL"],     "LL_H"),
        }
        cand, def_h = f_rt_r_map.get(in_hand, ([in_hand], in_hand))
        allowed = [hid for hid in cand if hid in hands_def and end_pos in hands_def[hid].get("positions", [])]
        default = def_h if def_h in allowed else (allowed[0] if allowed else in_hand)
        return allowed, default

    if rule == "f_rt_L_standard":
        in_hand = start_state["hands"]
        f_rt_l_map = {
            "LR":        (["LR", "LR+RL", "LR+RL_H"],        "LR"),
            "LR_H":      (["LR", "LR+RL", "LR+RL_H"],        "LR"),
            "LR+RL":     (["LR+RL", "LR", "LR+RL_H"],        "LR+RL"),
            "LR+RL_H":   (["LR+RL", "LR", "LR+RL_H"],        "LR+RL"),
            "LR_H+RL_H": (["LR+RL", "LR", "LR+RL_H"],        "LR+RL"),
            "LL":        (["LL", "LL_H", "LR+RL"],           "LL"),
            "LL_H":      (["LL", "LL_H", "LR+RL"],           "LL"),
        }
        cand, def_h = f_rt_l_map.get(in_hand, ([in_hand], in_hand))
        allowed = [hid for hid in cand if hid in hands_def and end_pos in hands_def[hid].get("positions", [])]
        default = def_h if def_h in allowed else (allowed[0] if allowed else in_hand)
        return allowed, default

    for t in ep.get("targets", []):
        if t["position"] == end_pos:
            allowed = list(t.get("allow_hands", []))
            default = t.get("default_hand", allowed[0] if allowed else "")
            return allowed, default
    return [], ""


def compute_move_allowed_end_preps(
    move: dict[str, Any],
    end_beat: int,
    end_hand: str,
    stance_preps: dict[str, Any],
) -> tuple[list[str], str]:
    """Golden End-Stance Rule:
    - end_beat == 1 (567): default [neutral, cbl_prep, rev_cbl_prep] + extra_end_preps - prohibit_end_preps
    - end_beat == 5 (123): default [neutral]
    Intersected with End Hand's compatible stances!
    """
    ep = move["end_pose"]
    if end_beat == 1:
        candidates = ["neutral", "cbl_prep", "rev_cbl_prep"]
        for extra in ep.get("extra_end_preps", []) or []:
            if extra not in candidates:
                candidates.append(extra)
    else:
        candidates = ["neutral"]

    prohibited = set(ep.get("prohibit_end_preps", []) or [])
    allowed = []
    for sp in candidates:
        if sp in prohibited:
            continue
        ok, _ = is_stance_compatible(sp, end_hand, end_beat, stance_preps)
        if ok:
            allowed.append(sp)

    req_def = ep.get("default_prep", "neutral")
    default = req_def if req_def in allowed else ("neutral" if "neutral" in allowed else (allowed[0] if allowed else "neutral"))
    return allowed, default


def check_move_precondition(
    move: dict[str, Any],
    state: dict[str, Any],
) -> list[str]:
    reasons: list[str] = []
    pre = move.get("precondition", {})
    if state["position"] not in pre.get("positions", []):
        reasons.append(f"position={state['position']} not in {pre.get('positions')}")
    if state["beat"] not in pre.get("beats", []):
        reasons.append(f"beat={state['beat']} not in {pre.get('beats')}")
    req_hands = pre.get("hands", ["any"])
    if "any" not in req_hands and state["hands"] not in req_hands:
        reasons.append(f"hands={state['hands']} not in {req_hands}")
    req_stances = pre.get("stances", ["any"])
    if "any" not in req_stances and state["stance_prep"] not in req_stances:
        reasons.append(f"stance_prep={state['stance_prep']} not in {req_stances}")
    return reasons


def resolve_combo_steps(
    cid: str,
    combo: dict[str, Any],
    nodes_doc: dict[str, Any],
    moves: dict[str, Any],
) -> tuple[list[dict[str, Any]], list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    hands_def = nodes_doc["hands"]
    stance_preps = nodes_doc["stance_preps"]
    steps = combo.get("steps", [])
    if not steps:
        warnings.append(f"[combo:{cid}] has no steps")
        return [], errors, warnings

    start_state = combo.get("start_state")
    if not isinstance(start_state, dict):
        errors.append(f"[combo:{cid}] missing start_state")
        return [], errors, warnings

    cur_state = {
        "position": start_state["position"],
        "hands": start_state["hands"],
        "stance_prep": start_state["stance_prep"],
        "beat": int(start_state["beat"]),
    }
    ok_s, msg_s = is_stance_compatible(cur_state["stance_prep"], cur_state["hands"], cur_state["beat"], stance_preps)
    if not ok_s:
        errors.append(f"[combo:{cid}] invalid start_state: {msg_s}")

    resolved: list[dict[str, Any]] = []
    prev_t_end = -1.0

    for idx, st in enumerate(steps):
        mid = st.get("move")
        if mid not in moves:
            errors.append(f"[combo:{cid}] step {idx + 1} unknown move: {mid!r}")
            continue
        move = moves[mid]

        # Timestamp check
        t = st.get("t")
        if isinstance(t, list) and len(t) == 2:
            t0, t1 = float(t[0]), float(t[1])
            if t1 <= t0:
                errors.append(f"[combo:{cid}] step {idx + 1} invalid timestamp range: {t}")
            if t0 < prev_t_end - 0.05:
                warnings.append(f"[combo:{cid}] step {idx + 1} timestamp {t0} overlaps previous end {prev_t_end}")
            prev_t_end = t1

        # Beat alignment check
        expected_beats = "123" if cur_state["beat"] == 1 else "567"
        if str(st.get("beats", "")) != expected_beats:
            errors.append(
                f"[combo:{cid}] step {idx + 1} ({mid}): step beats={st.get('beats')!r} != current state beat={cur_state['beat']} (expected {expected_beats})"
            )

        # Precondition check against cur_state
        pre_errs = check_move_precondition(move, cur_state)
        if pre_errs:
            errors.append(
                f"[combo:{cid}] step {idx + 1} ({mid}) precondition failed from {cur_state}: {'; '.join(pre_errs)}"
            )

        # Resolve End State (using explicit overrides or auto-chaining with next move!)
        end_beat = compute_move_end_beat(move, cur_state["beat"])
        allowed_positions = compute_move_allowed_end_positions(move, cur_state["position"])
        next_move = moves.get(steps[idx + 1]["move"]) if idx + 1 < len(steps) else None

        # Choose end position
        if st.get("out_position"):
            end_pos = st["out_position"]
        elif next_move is not None:
            next_positions = next_move["precondition"].get("positions", [])
            common_pos = [p for p in allowed_positions if p in next_positions]
            def_p = move["end_pose"].get("default_position")
            if def_p in common_pos:
                end_pos = def_p
            elif common_pos:
                end_pos = common_pos[0]
            else:
                end_pos = def_p or allowed_positions[0]
        else:
            end_pos = move["end_pose"].get("default_position") or allowed_positions[0]

        if end_pos not in allowed_positions:
            errors.append(f"[combo:{cid}] step {idx + 1} ({mid}) invalid out_position {end_pos!r} (allowed {allowed_positions})")

        # Choose end hand
        allowed_hands, def_hand = compute_move_allowed_end_hands(move, cur_state, end_pos, hands_def)
        if st.get("out_hand"):
            end_hand = st["out_hand"]
        elif next_move is not None:
            next_hands = next_move["precondition"].get("hands", ["any"])
            if "any" in next_hands:
                end_hand = def_hand
            else:
                common_h = [h for h in allowed_hands if h in next_hands]
                if def_hand in common_h:
                    end_hand = def_hand
                elif common_h:
                    end_hand = common_h[0]
                else:
                    end_hand = def_hand
        else:
            end_hand = def_hand

        if end_hand not in allowed_hands:
            errors.append(f"[combo:{cid}] step {idx + 1} ({mid}) invalid out_hand {end_hand!r} (allowed {allowed_hands})")

        # Choose end stance_prep
        allowed_preps, def_prep = compute_move_allowed_end_preps(move, end_beat, end_hand, stance_preps)
        if st.get("out_prep"):
            end_prep = st["out_prep"]
        elif next_move is not None:
            next_stances = next_move["precondition"].get("stances", ["any"])
            if "any" in next_stances:
                end_prep = def_prep
            else:
                common_sp = [sp for sp in allowed_preps if sp in next_stances]
                if def_prep in common_sp:
                    end_prep = def_prep
                elif common_sp:
                    end_prep = common_sp[0]
                else:
                    end_prep = def_prep
        else:
            end_prep = def_prep

        if end_prep not in allowed_preps:
            errors.append(f"[combo:{cid}] step {idx + 1} ({mid}) invalid out_prep {end_prep!r} (allowed {allowed_preps})")

        next_state = {
            "position": end_pos,
            "hands": end_hand,
            "stance_prep": end_prep,
            "beat": end_beat,
        }
        resolved.append({
            **st,
            "resolved_in": dict(cur_state),
            "resolved_out": dict(next_state),
        })
        cur_state = next_state

    return resolved, errors, warnings


def _validate_hands(
    prefix: str,
    hdef: dict[str, Any],
    valid_anchors: set[str],
    valid_hold_places: set[str],
    valid_grips: set[str],
    valid_crossings: set[str],
    errors: list[str],
    warnings: list[str],
) -> None:
    slots = hdef.get("slots", {})
    if set(slots.keys()) != set(HAND_SLOTS):
        errors.append(f"{prefix} slots must have exact keys {HAND_SLOTS}, got {list(slots.keys())}")
        return

    slot_pairs: set[tuple[str, str]] = set()
    for hand_key, target in slots.items():
        if target not in valid_anchors:
            errors.append(f"{prefix} slots[{hand_key}] invalid anchor: {target!r}")
        if target in ANCHOR_TO_SLOT:
            other_slot = ANCHOR_TO_SLOT[target]
            if other_slot == hand_key:
                errors.append(f"{prefix} hand {hand_key} cannot hold itself")
            elif slots.get(other_slot) != SLOT_TO_ANCHOR[hand_key]:
                errors.append(f"{prefix} asymmetric hand-hold: {hand_key} -> {target}")
            else:
                slot_pairs.add(tuple(sorted((hand_key, other_slot))))

    hold_pairs: set[tuple[str, str]] = set()
    for idx, hold in enumerate(hdef.get("holds", [])):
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
        errors.append(f"{prefix} slot/hold mismatch: slots={sorted(slot_pairs)} vs holds={sorted(hold_pairs)}")

    crossing = hdef.get("crossing")
    if crossing not in valid_crossings:
        errors.append(f"{prefix} invalid crossing: {crossing!r}")
    if crossing != "none" and len(hold_pairs) < 2:
        warnings.append(f"{prefix} crossing={crossing!r} with <2 holds")


def validate_dataset(
    primitives: dict[str, Any],
    nodes_doc: dict[str, Any],
    edges_doc: dict[str, Any],
    combos: dict[str, Any],
) -> tuple[list[str], list[str], dict[str, list[dict[str, Any]]]]:
    errors: list[str] = []
    warnings: list[str] = []

    valid_beats = set(int(b) for b in primitives["beats"].keys())
    valid_anchors: set[str] = set()
    for group in primitives["anchors"].values():
        valid_anchors.update(group)
    valid_hold_places = valid_anchors | set(primitives["between_places"])
    valid_grips = set(primitives["grips"].keys())
    valid_crossings = set(primitives["crossings"].keys())
    valid_footworks = set(primitives["footwork_presets"].keys()) | {"flip_basic"}

    positions = nodes_doc.get("positions", {})
    hands_def = nodes_doc.get("hands", {})
    stance_preps = nodes_doc.get("stance_preps", {})
    families = edges_doc.get("families", {})
    moves = edges_doc.get("moves", {})

    # 1. Validate Positions
    for pid, pdef in positions.items():
        if pdef.get("default_hand") not in hands_def:
            errors.append(f"[position:{pid}] unknown default_hand {pdef.get('default_hand')!r}")

    # 2. Validate Hands
    seen_fps: dict[str, str] = {}
    for hid, hdef in hands_def.items():
        if not hdef.get("pairing"):
            errors.append(f"[hand:{hid}] missing pairing")
        for p in hdef.get("positions", []):
            if p not in positions:
                errors.append(f"[hand:{hid}] unknown position {p!r}")
        _validate_hands(f"[hand:{hid}]", hdef, valid_anchors, valid_hold_places, valid_grips, valid_crossings, errors, warnings)
        fp = json.dumps({
            "positions": sorted(hdef.get("positions", [])),
            "slots": hdef.get("slots", {}),
            "holds": sorted((tuple(sorted(h["pair"])), h["place"], h["grip"]) for h in hdef.get("holds", [])),
            "crossing": hdef.get("crossing"),
        }, sort_keys=True)
        if fp in seen_fps:
            errors.append(f"[hand:{hid}] duplicates geometry of {seen_fps[fp]!r}")
        else:
            seen_fps[fp] = hid

    # 3. Validate Stance Preps
    for sid, sdef in stance_preps.items():
        for b in sdef.get("allowed_beats", []):
            if b not in valid_beats:
                errors.append(f"[stance_prep:{sid}] invalid allowed_beat {b!r}")
        for h in sdef.get("compatible_hands", []):
            if h != "any" and h not in hands_def:
                errors.append(f"[stance_prep:{sid}] unknown compatible_hand {h!r}")

    # 4. Validate Moves
    for mid, m in moves.items():
        if m.get("family") not in families:
            errors.append(f"[move:{mid}] unknown family {m.get('family')!r}")
        pre = m.get("precondition", {})
        for p in pre.get("positions", []):
            if p not in positions:
                errors.append(f"[move:{mid}] unknown precondition position {p!r}")
        for b in pre.get("beats", []):
            if b not in valid_beats:
                errors.append(f"[move:{mid}] invalid precondition beat {b!r}")
        for h in pre.get("hands", []):
            if h != "any" and h not in hands_def:
                errors.append(f"[move:{mid}] unknown precondition hand {h!r}")
        for sp in pre.get("stances", []):
            if sp != "any" and sp not in stance_preps:
                errors.append(f"[move:{mid}] unknown precondition stance {sp!r}")
        ep = m.get("end_pose", {})
        if ep.get("beat_rule") != "flip" and ep.get("beat") not in valid_beats:
            errors.append(f"[move:{mid}] invalid end_pose beat {ep.get('beat')!r}")
        for t in ep.get("targets", []):
            if t["position"] not in positions:
                errors.append(f"[move:{mid}] unknown target position {t['position']!r}")
            for h in t.get("allow_hands", []):
                if h not in hands_def:
                    errors.append(f"[move:{mid}] unknown target hand {h!r}")
            if t.get("default_hand") not in t.get("allow_hands", []):
                errors.append(f"[move:{mid}] default_hand {t.get('default_hand')!r} not in allow_hands")
        fw = m.get("footwork")
        if fw not in valid_footworks:
            errors.append(f"[move:{mid}] unknown footwork {fw!r}")

    # 5. Validate & Resolve Combos
    resolved_combos: dict[str, list[dict[str, Any]]] = {}
    for cid, combo in combos.items():
        res_steps, c_errs, c_warns = resolve_combo_steps(cid, combo, nodes_doc, moves)
        resolved_combos[cid] = res_steps
        errors.extend(c_errs)
        warnings.extend(c_warns)

    return errors, warnings, resolved_combos


def main() -> int:
    primitives, nodes_doc, edges_doc, combos = load_dataset()
    errors, warnings, resolved_combos = validate_dataset(primitives, nodes_doc, edges_doc, combos)

    if warnings:
        print("WARNINGS:")
        for w in warnings:
            print(f"  - {w}")
    if errors:
        print("VALIDATION FAILED:")
        for e in errors:
            print(f"  - {e}")
        return 1

    move_usage: Counter[str] = Counter()
    for steps in resolved_combos.values():
        for st in steps:
            move_usage[st["move"]] += 1

    positions = nodes_doc["positions"]
    hands_def = nodes_doc["hands"]
    stance_preps = nodes_doc["stance_preps"]
    families = edges_doc["families"]
    moves = edges_doc["moves"]

    print("VALIDATION PASSED ✓")
    print(f"  Positions:    {len(positions)} ({list(positions.keys())})")
    print(f"  Hands:        {len(hands_def)} canonical formulas")
    print(f"  Stance Preps: {len(stance_preps)} ({list(stance_preps.keys())})")
    print(f"  Move Families:{len(families)} | Moves (Mid Variants): {len(moves)}")
    print(f"  Combos:       {len(combos)}")

    print("  Resolved Combo Chains:")
    for cid, steps in resolved_combos.items():
        print(f"    * {cid} ({len(steps)} steps):")
        for idx, st in enumerate(steps, start=1):
            ri = st["resolved_in"]
            ro = st["resolved_out"]
            print(
                f"        {idx:2d}. Bar {st['bar']} ({st['beats']}) {st['move']}: "
                f"({ri['position']}, {ri['hands']}, {ri['stance_prep']}, b={ri['beat']}) -> "
                f"({ro['position']}, {ro['hands']}, {ro['stance_prep']}, b={ro['beat']})"
            )

    unused = [mid for mid in moves if move_usage[mid] == 0]
    if unused:
        print(f"  Unused Moves (generalized): {unused}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
