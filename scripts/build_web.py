#!/usr/bin/env python3
"""Validate YAML dataset and build self-contained web/index.html + web/graph-data.json."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

from query import build_usage, load_all

ROOT_DIR = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT_DIR / "web"
TEMPLATE_PATH = WEB_DIR / "template.html"
OUT_HTML = WEB_DIR / "index.html"
OUT_JSON = WEB_DIR / "graph-data.json"
MARKER = "/*__GRAPH_DATA__*/null/*__END_GRAPH_DATA__*/"


def main() -> int:
    # 1. Run validator first
    res = subprocess.run([sys.executable, str(ROOT_DIR / "scripts" / "validate.py")])
    if res.returncode != 0:
        return res.returncode

    # 2. Compile graph bundle
    primitives, nodes, edges, combos = load_all()
    counts, edge_combos = build_usage(combos)
    bundle = {
        "primitives": primitives,
        "nodes": nodes,
        "edges": {
            eid: {**edge, "usage_count": counts[eid], "combos": edge_combos[eid]}
            for eid, edge in edges.items()
        },
        "combos": combos,
    }

    OUT_JSON.write_text(json.dumps(bundle, indent=2, ensure_ascii=False), encoding="utf-8")

    # 3. Inject into self-contained HTML
    template = TEMPLATE_PATH.read_text(encoding="utf-8")
    if MARKER not in template:
        print(f"ERROR: Marker {MARKER!r} not found in {TEMPLATE_PATH}", file=sys.stderr)
        return 1

    # Escape </script> safely inside embedded JSON
    safe_json = json.dumps(bundle, ensure_ascii=False).replace("</", "<\\/")
    html = template.replace(MARKER, safe_json, 1)

    # Provide default theme tokens for standalone browser / GitHub Pages viewing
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
    print(f"Built {OUT_JSON} and {OUT_HTML} ({len(standalone_html):,} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
