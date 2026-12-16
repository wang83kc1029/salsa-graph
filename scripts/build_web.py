#!/usr/bin/env python3
"""Validate orthogonal YAML dataset and build self-contained web/index.html + web/graph-data.json."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from query import build_usage
from validate import load_dataset, validate_dataset

ROOT_DIR = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT_DIR / "web"
TEMPLATE_PATH = WEB_DIR / "template.html"
OUT_HTML = WEB_DIR / "index.html"
OUT_JSON = WEB_DIR / "graph-data.json"
MARKER = "/*__GRAPH_DATA__*/null/*__END_GRAPH_DATA__*/"
ARTIFACT_TW_SRC = "https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js"
PUBLIC_TW_SRC = "https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate YAML dataset and build web/index.html.")
    parser.add_argument(
        "--public",
        action="store_true",
        help="Strip private metadata (e.g. Google Drive file IDs) for public GitHub Pages publishing.",
    )
    parser.add_argument(
        "--artifact-out",
        type=Path,
        default=None,
        help="Optional path to also write an Antigravity artifact HTML (keeps gstatic Tailwind, no :root fallback).",
    )
    args = parser.parse_args()

    primitives, nodes_doc, edges_doc, combos = load_dataset()
    errors, warnings, resolved_combos = validate_dataset(primitives, nodes_doc, edges_doc, combos)
    if warnings:
        print("WARNINGS:")
        for w in warnings:
            print(f"  - {w}")
    if errors:
        print("VALIDATION FAILED:", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1

    counts, move_combos = build_usage(combos)
    enriched_moves = {
        mid: {**m, "usage_count": counts[mid], "combos": move_combos[mid]}
        for mid, m in edges_doc["moves"].items()
    }

    enriched_combos = {}
    for cid, combo in combos.items():
        combo_copy = {**combo, "steps": resolved_combos[cid]}
        if args.public:
            combo_copy.pop("drive_file_id", None)
        enriched_combos[cid] = combo_copy

    bundle = {
        "schema_version": 2,
        "primitives": primitives,
        "positions": nodes_doc["positions"],
        "reserved_positions": nodes_doc.get("reserved_positions", []),
        "hand_groups": nodes_doc.get("hand_groups", {}),
        "hands": nodes_doc["hands"],
        "stance_preps": nodes_doc["stance_preps"],
        "families": edges_doc["families"],
        "moves": enriched_moves,
        "combos": enriched_combos,
    }

    OUT_JSON.write_text(json.dumps(bundle, indent=2, ensure_ascii=False), encoding="utf-8")

    template = TEMPLATE_PATH.read_text(encoding="utf-8")
    if MARKER not in template:
        print(f"ERROR: Marker {MARKER!r} not found in {TEMPLATE_PATH}", file=sys.stderr)
        return 1

    safe_json = json.dumps(bundle, ensure_ascii=False).replace("</", "<\\/")
    artifact_html = template.replace(MARKER, safe_json, 1)
    if args.artifact_out:
        args.artifact_out.write_text(artifact_html, encoding="utf-8")
        print(f"Built artifact {args.artifact_out} ({len(artifact_html):,} bytes)")

    html = artifact_html.replace(ARTIFACT_TW_SRC, PUBLIC_TW_SRC, 1)

    standalone_theme = """  <style>
    :root {
      --background: #0b1120; --card: #111827; --border: #273244;
      --foreground: #f1f5f9; --muted-foreground: #94a3b8;
      --primary: #3b82f6; --primary-foreground: #ffffff;
      --warning: #f59e0b; --success: #10b981; --link: #60a5fa;
      --chart-1: #10b981; --chart-2: #818cf8;
    }
    @media (prefers-color-scheme: light) {
      :root {
        --background: #f8fafc; --card: #ffffff; --border: #cbd5e1;
        --foreground: #0f172a; --muted-foreground: #64748b;
        --primary: #2563eb; --primary-foreground: #ffffff;
        --warning: #d97706; --success: #059669; --link: #2563eb;
        --chart-1: #059669; --chart-2: #4f46e5;
      }
    }
  </style>
</head>"""
    standalone_html = html.replace("</head>", standalone_theme, 1)
    OUT_HTML.write_text(standalone_html, encoding="utf-8")

    mode_tag = " [PUBLIC: drive_file_id stripped]" if args.public else ""
    print(
        f"VALIDATION PASSED ✓ ({len(nodes_doc['positions'])} positions, {len(nodes_doc['hands'])} hands, "
        f"{len(nodes_doc['stance_preps'])} stances, {len(edges_doc['families'])} families / {len(edges_doc['moves'])} moves, "
        f"{len(combos)} combos){mode_tag}"
    )
    print(f"Built {OUT_JSON} and {OUT_HTML} ({len(standalone_html):,} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
