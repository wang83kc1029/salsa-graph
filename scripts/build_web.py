#!/usr/bin/env python3
"""Validate orthogonal YAML dataset and build self-contained web/index.html + web/graph-data.json."""

from __future__ import annotations

import argparse
import base64
import json
import sys
from pathlib import Path

from query import build_usage
from validate import load_dataset, validate_dataset

ROOT_DIR = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT_DIR / "web"
SRC_DIR = WEB_DIR / "src"
MANIFEST_PATH = SRC_DIR / "manifest.json"
AUDIO_DIR = WEB_DIR / "audio"
TEMPLATE_PATH = WEB_DIR / "template.html"
OUT_HTML = WEB_DIR / "index.html"
OUT_JSON = WEB_DIR / "graph-data.json"
MARKER = "/*__GRAPH_DATA__*/null/*__END_GRAPH_DATA__*/"
AUDIO_MARKER = "/*__AUDIO_INLINE__*/null/*__END_AUDIO_INLINE__*/"
JS_MODULES_MARKER = "/*__SALSA_JS_MODULES__*/"
ARTIFACT_TW_SRC = "https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js"
PUBLIC_TW_SRC = "https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"


def load_js_modules_bundle() -> tuple[str, int]:
    """Concatenate ordered web/src/*.js modules declared in web/src/manifest.json."""
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    rel_paths = [*manifest.get("headless", []), *manifest.get("ui", [])]
    chunks: list[str] = []
    for rel in rel_paths:
        mod_path = SRC_DIR / rel
        if not mod_path.exists():
            raise FileNotFoundError(f"Missing JS module declared in manifest: {mod_path}")
        chunks.append(f"// --- MODULE: web/src/{rel} ---\n" + mod_path.read_text(encoding="utf-8").rstrip())
    return "\n\n".join(chunks), len(rel_paths)


def build_inline_audio_json() -> str:
    """Encode web/audio/*.mp3 as a compact JSON map {stem: base64} for self-contained HTML."""
    audio_map: dict[str, str] = {}
    if AUDIO_DIR.exists():
        for mp3_path in sorted(AUDIO_DIR.glob("*.mp3")):
            audio_map[mp3_path.stem] = base64.b64encode(mp3_path.read_bytes()).decode("ascii")
    return json.dumps(audio_map, separators=(",", ":")) if audio_map else "null"


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate YAML dataset and build web/index.html.")
    parser.add_argument(
        "--public",
        action="store_true",
        help="Strip private metadata (e.g. Google Drive file IDs) and load external ./audio/*.mp3 for GitHub Pages.",
    )
    parser.add_argument(
        "--inline-audio",
        action="store_true",
        help="Force Base64-inlining web/audio/*.mp3 into web/index.html even with --public.",
    )
    parser.add_argument(
        "--artifact-out",
        type=Path,
        default=None,
        help="Optional path to also write an Antigravity artifact HTML (keeps gstatic Tailwind, inlines audio).",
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
        "schema_version": 3,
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
    if JS_MODULES_MARKER not in template:
        print(f"ERROR: Marker {JS_MODULES_MARKER!r} not found in {TEMPLATE_PATH}", file=sys.stderr)
        return 1

    js_bundle, mod_count = load_js_modules_bundle()
    safe_json = json.dumps(bundle, ensure_ascii=False).replace("</", "<\\/")
    base_html = template.replace(MARKER, safe_json, 1).replace(JS_MODULES_MARKER, js_bundle, 1)

    inline_audio_json = build_inline_audio_json()
    if args.artifact_out:
        artifact_html = base_html.replace(AUDIO_MARKER, inline_audio_json, 1) if AUDIO_MARKER in base_html else base_html
        args.artifact_out.write_text(artifact_html, encoding="utf-8")
        print(f"Built artifact {args.artifact_out} ({len(artifact_html):,} bytes)")

    use_inline_audio = (not args.public) or args.inline_audio
    audio_payload = inline_audio_json if use_inline_audio else "null"
    html = base_html.replace(AUDIO_MARKER, audio_payload, 1) if AUDIO_MARKER in base_html else base_html
    html = html.replace(ARTIFACT_TW_SRC, PUBLIC_TW_SRC, 1)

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

    mode_tag = " [PUBLIC: drive_file_id stripped, external audio]" if (args.public and not args.inline_audio) else " [STANDALONE: inline audio]"
    print(
        f"VALIDATION PASSED ✓ ({len(nodes_doc['positions'])} positions, {len(nodes_doc['hands'])} hands, "
        f"{len(nodes_doc['stance_preps'])} stances, {len(edges_doc['families'])} families / {len(edges_doc['moves'])} moves, "
        f"{len(combos)} combos){mode_tag}"
    )
    print(f"Built {OUT_JSON} and {OUT_HTML} ({len(standalone_html):,} bytes, {mod_count} JS modules)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
