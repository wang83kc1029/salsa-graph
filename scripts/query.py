#!/usr/bin/env python3
"""Query and export the Salsa On2 Orthogonal State Machine dataset."""

from __future__ import annotations

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from validate import load_dataset


def build_usage(combos: dict[str, Any]) -> tuple[Counter[str], dict[str, list[str]]]:
    counts: Counter[str] = Counter()
    move_combos: dict[str, list[str]] = defaultdict(list)
    for cid, combo in combos.items():
        for step in combo.get("steps", []):
            mid = step["move"]
            counts[mid] += 1
            if cid not in move_combos[mid]:
                move_combos[mid].append(cid)
    return counts, move_combos


def main() -> None:
    parser = argparse.ArgumentParser(description="Query the Salsa On2 orthogonal state machine.")
    parser.add_argument("--family", help="List all moves in a move family (e.g., inside_turn, hair_comb).")
    parser.add_argument("--summary", action="store_true", help="Print full summary.")
    parser.add_argument("--export-json", type=Path, help="Export compiled bundle to JSON.")
    args = parser.parse_args()

    primitives, nodes_doc, edges_doc, combos = load_dataset()
    counts, move_combos = build_usage(combos)
    families = edges_doc["families"]
    moves = edges_doc["moves"]

    if args.export_json:
        bundle = {
            "primitives": primitives,
            "positions": nodes_doc["positions"],
            "reserved_positions": nodes_doc.get("reserved_positions", []),
            "hand_groups": nodes_doc.get("hand_groups", {}),
            "hands": nodes_doc["hands"],
            "stance_preps": nodes_doc["stance_preps"],
            "families": families,
            "moves": {
                mid: {**m, "usage_count": counts[mid], "combos": move_combos[mid]}
                for mid, m in moves.items()
            },
            "combos": combos,
        }
        args.export_json.parent.mkdir(parents=True, exist_ok=True)
        args.export_json.write_text(json.dumps(bundle, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"Exported compiled graph to {args.export_json}")
        return

    if args.family:
        matched = [(mid, m) for mid, m in moves.items() if m["family"] == args.family]
        print(f"=== Family: {args.family} ({len(matched)} moves) ===")
        for mid, m in matched:
            print(f"  * {mid}: {m['full_name']} | pre={m['precondition']} | used {counts[mid]}x")
        return

    print(
        f"=== Salsa State Machine ({len(nodes_doc['positions'])} positions, {len(nodes_doc['hands'])} hands, "
        f"{len(nodes_doc['stance_preps'])} stances, {len(families)} families / {len(moves)} moves, {len(combos)} combos) ===\n"
    )
    for fid, fdef in families.items():
        f_moves = [(mid, m) for mid, m in moves.items() if m["family"] == fid]
        print(f"[{fid}] {fdef['name']} ({len(f_moves)} moves)")
        for mid, m in f_moves:
            print(f"    - {mid}: {m['name']}  [used {counts[mid]}x]")


if __name__ == "__main__":
    main()
