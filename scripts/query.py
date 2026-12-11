#!/usr/bin/env python3
"""Query and export the Salsa On2 dance graph."""

from __future__ import annotations

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import yaml

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"


def load_all() -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], dict[str, Any]]:
    def _load(name: str) -> dict[str, Any]:
        with (DATA_DIR / name).open("r", encoding="utf-8") as f:
            return yaml.safe_load(f) or {}

    return (
        _load("primitives.yaml"),
        _load("nodes.yaml").get("nodes", {}),
        _load("edges.yaml").get("edges", {}),
        _load("combos.yaml").get("combos", {}),
    )


def build_usage(combos: dict[str, Any]) -> tuple[Counter[str], dict[str, list[str]]]:
    counts: Counter[str] = Counter()
    edge_combos: dict[str, list[str]] = defaultdict(list)
    for cid, combo in combos.items():
        for step in combo.get("steps", []):
            eid = step["edge"]
            counts[eid] += 1
            if cid not in edge_combos[eid]:
                edge_combos[eid].append(cid)
    return counts, edge_combos


def main() -> None:
    parser = argparse.ArgumentParser(description="Query the Salsa On2 dance graph.")
    parser.add_argument("--node", help="Inspect a specific Node ID and its outgoing/incoming patterns.")
    parser.add_argument("--pattern", help="List all edges matching a pattern_type (e.g., cbl, inside_turn).")
    parser.add_argument("--summary", action="store_true", help="Print full node/edge overview.")
    parser.add_argument("--export-json", type=Path, help="Export compiled graph bundle to a JSON file.")
    args = parser.parse_args()

    primitives, nodes, edges, combos = load_all()
    counts, edge_combos = build_usage(combos)

    if args.export_json:
        bundle = {
            "primitives": primitives,
            "nodes": nodes,
            "edges": {
                eid: {**edge, "usage_count": counts[eid], "combos": edge_combos[eid]}
                for eid, edge in edges.items()
            },
            "combos": combos,
        }
        args.export_json.parent.mkdir(parents=True, exist_ok=True)
        args.export_json.write_text(json.dumps(bundle, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"Exported compiled graph to {args.export_json}")
        return

    if args.node:
        if args.node not in nodes:
            raise SystemExit(f"Unknown node: {args.node}")
        node = nodes[args.node]
        print(f"=== Node: {args.node} ===")
        print(f"Name:  {node['name']}")
        print(f"Phase: {node['phase']} (next beats: {primitives['phases'][node['phase']]['next_beats']})")
        print(f"Rel:   {node['rel']}")
        print(f"Feet:  {node['feet']}")
        print(f"Hands: slots={node['hands']['slots']}, holds={node['hands']['holds']}, crossing={node['hands']['crossing']}")
        variants = node.get("variants") or {}
        if variants:
            print(f"Default Variant: {node.get('default_variant')}")
            print("Variants:")
            for vid, vdef in variants.items():
                print(f"  - {vid}: {vdef.get('label', vid)}")
        def _edge_vtag(e: dict[str, Any]) -> str:
            req = e.get("require_in", ["any"])
            out_mode = f"allow_out={e['allow_out']}" if "allow_out" in e else f"prohibit_out={e.get('prohibit_out', [])}"
            return f"in={req}, default_out={e.get('default_out')}, {out_mode}"

        print("\nOutgoing Patterns:")
        for eid, e in edges.items():
            if e["from"] == args.node:
                print(f"  -> [{e['beats']}] {eid}: {e['name']} -> {e['to']} ({_edge_vtag(e)}; used {counts[eid]}x in {edge_combos[eid]})")
        print("\nIncoming Patterns:")
        for eid, e in edges.items():
            if e["to"] == args.node:
                print(f"  <- [{e['beats']}] {eid}: {e['name']} <- {e['from']} ({_edge_vtag(e)}; used {counts[eid]}x in {edge_combos[eid]})")
        return

    if args.pattern:
        matched = [(eid, e) for eid, e in edges.items() if e.get("pattern_type") == args.pattern]
        print(f"=== Pattern Type: {args.pattern} ({len(matched)} variants) ===")
        for eid, e in matched:
            print(f"  * {eid} [{e['beats']}]: {e['from']}{e.get('require_in')} -> {e['to']}[default:{e.get('default_out')}] | {e['name']} (used {counts[eid]}x)")
        return

    # Default: summary
    total_variants = sum(len(n.get("variants") or {}) for n in nodes.values())
    print(f"=== Salsa On2 Dance Graph ({len(nodes)} macro nodes / {total_variants} variants, {len(edges)} edges, {len(combos)} combos) ===\n")
    for nid, node in nodes.items():
        outs = [(eid, e) for eid, e in edges.items() if e["from"] == nid]
        vkeys = list((node.get("variants") or {}).keys())
        print(f"[{nid}] {node['name']}  variants={vkeys}")
        if not outs:
            print("    (no outgoing edges yet)")
        for eid, e in outs:
            req = e.get("require_in", ["any"])
            print(f"    --({e['beats']} | in:{req} -> out:{e.get('default_out')} | {counts[eid]}x)--> [{e['to']}]  {e['name']}")


if __name__ == "__main__":
    main()
