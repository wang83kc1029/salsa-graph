#!/usr/bin/env python3
"""Extract clean, dry, tight-trimmed Salsa percussion one-shots from FluidR3_GM.sf2 (MIT).

Usage:
    python3 scripts/extract_salsa_samples.py

Requires:
    - /usr/share/sounds/sf2/FluidR3_GM.sf2  (Ubuntu package: fluid-soundfont-gm)
    - fluidsynth
    - ffmpeg
"""

from __future__ import annotations

import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "web" / "audio"
DEFAULT_SF2 = Path("/usr/share/sounds/sf2/FluidR3_GM.sf2")

# (output_stem, gm_drum_note, velocity, note_duration_sec, max_render_sec)
# GM Percussion channel (MIDI channel 10 / 0-indexed channel 9), Bank 128 Program 0
SALSA_PERCUSSION_NOTES: list[tuple[str, int, int, float, float]] = [
    ("clave", 75, 118, 0.35, 0.70),          # Claves
    ("cowbell", 56, 112, 0.45, 0.85),        # Cowbell (Campana)
    ("conga_slap", 62, 118, 0.35, 0.70),     # Mute Hi Conga (Slap / Palm)
    ("conga_open", 63, 116, 0.55, 1.00),     # Open Hi Conga (Open Tone)
    ("conga_low", 64, 118, 0.60, 1.10),      # Low Conga (Tumba)
    ("bongo_hi", 60, 115, 0.35, 0.65),       # Hi Bongo (Macho)
    ("bongo_lo", 61, 115, 0.40, 0.75),       # Low Bongo (Hembra)
    ("timbale_hi", 65, 112, 0.45, 0.85),     # High Timbale
    ("timbale_lo", 66, 112, 0.50, 0.90),     # Low Timbale
    ("cascara", 37, 115, 0.25, 0.50),        # Side Stick (Crisp Cáscara shell)
    ("guiro_short", 73, 115, 0.30, 0.60),    # Short Güiro
    ("guiro_long", 74, 115, 0.55, 0.95),     # Long Güiro
    ("maracas", 70, 112, 0.25, 0.55),        # Maracas
]


def encode_vlq(value: int) -> bytes:
    """Encode an integer as a MIDI variable-length quantity."""
    out = [value & 0x7F]
    value >>= 7
    while value:
        out.append((value & 0x7F) | 0x80)
        value >>= 7
    return bytes(reversed(out))


def write_single_drum_midi(path: Path, note: int, velocity: int, dur_sec: float, tail_sec: float) -> None:
    """Write a minimal Type-0 MIDI file triggering one GM channel-10 drum hit."""
    ppq = 480
    tempo_us = 500_000  # 120 BPM => 960 ticks per second
    ticks_per_sec = ppq * (1_000_000 / tempo_us)
    dur_ticks = max(1, int(round(dur_sec * ticks_per_sec)))
    tail_ticks = max(1, int(round(tail_sec * ticks_per_sec)))

    events = bytearray()
    # Set Tempo meta event
    events += encode_vlq(0) + bytes([0xFF, 0x51, 0x03]) + tempo_us.to_bytes(3, "big")
    # Program change 0 on channel 10 (0xC9)
    events += encode_vlq(0) + bytes([0xC9, 0x00])
    # Note On channel 10 (0x99)
    events += encode_vlq(0) + bytes([0x99, note & 0x7F, velocity & 0x7F])
    # Note Off channel 10 (0x89)
    events += encode_vlq(dur_ticks) + bytes([0x89, note & 0x7F, 0x00])
    # End of Track after tail
    events += encode_vlq(tail_ticks) + bytes([0xFF, 0x2F, 0x00])

    header = b"MThd" + struct.pack(">IHHH", 6, 0, 1, ppq)
    track = b"MTrk" + struct.pack(">I", len(events)) + bytes(events)
    path.write_bytes(header + track)


def extract_one(sf2_path: Path, tmp_dir: Path, stem: str, note: int, velocity: int, dur_sec: float, max_sec: float) -> Path:
    mid_path = tmp_dir / f"{stem}.mid"
    wav_path = tmp_dir / f"{stem}.wav"
    out_mp3 = OUT_DIR / f"{stem}.mp3"

    write_single_drum_midi(mid_path, note, velocity, dur_sec, max_sec)

    # Render dry (reverb=0, chorus=0), 44.1kHz stereo wav
    subprocess.run(
        [
            "fluidsynth",
            "-ni",
            "-q",
            "-g", "1.0",
            "-r", "44100",
            "-R", "0",
            "-C", "0",
            "-F", str(wav_path),
            str(sf2_path),
            str(mid_path),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )

    # Two-step trim + peak normalize using volumedetect so transients stay 100% punchy (no loudnorm compression)
    trimmed_wav = tmp_dir / f"{stem}_trim.wav"
    trim_af = (
        "aformat=channel_layouts=mono,"
        "silenceremove=start_periods=1:start_duration=0:start_threshold=-45dB,"
        "areverse,"
        "silenceremove=start_periods=1:start_duration=0:start_threshold=-52dB,"
        "areverse,"
        f"atrim=0:{max_sec:.2f}"
    )
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav_path), "-af", trim_af, str(trimmed_wav)],
        check=True,
    )

    # Measure max peak volume
    probe = subprocess.run(
        ["ffmpeg", "-i", str(trimmed_wav), "-af", "volumedetect", "-f", "null", "-"],
        check=True,
        capture_output=True,
        text=True,
    )
    max_vol = 0.0
    for line in probe.stderr.splitlines():
        if "max_volume:" in line:
            try:
                max_vol = float(line.split("max_volume:")[1].strip().split()[0])
            except ValueError:
                pass
            break

    gain_db = -1.5 - max_vol  # target -1.5 dBFS peak without dynamic compression
    # Get duration for clean 12ms fade-out at tail to avoid clicks
    dur_probe = subprocess.run(
        [
            "ffprobe",
            "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            str(trimmed_wav),
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    actual_dur = float(dur_probe.stdout.strip() or "0.2")
    fade_d = min(0.015, actual_dur * 0.25)
    fade_st = max(0.0, actual_dur - fade_d)

    norm_af = f"volume={gain_db:.2f}dB,afade=t=out:st={fade_st:.4f}:d={fade_d:.4f}"
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loglevel", "error",
            "-i", str(trimmed_wav),
            "-af", norm_af,
            "-c:a", "libmp3lame",
            "-b:a", "96k",
            "-ar", "44100",
            "-ac", "1",
            str(out_mp3),
        ],
        check=True,
    )
    return out_mp3


def main() -> int:
    sf2_path = DEFAULT_SF2
    if not sf2_path.exists():
        print(f"ERROR: SoundFont not found at {sf2_path}. Install fluid-soundfont-gm first.", file=sys.stderr)
        return 1
    for tool in ("fluidsynth", "ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            print(f"ERROR: Required tool '{tool}' not found in PATH.", file=sys.stderr)
            return 1

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    total_bytes = 0
    with tempfile.TemporaryDirectory(prefix="salsa_sf2_") as td:
        tmp_dir = Path(td)
        for stem, note, vel, dur_sec, max_sec in SALSA_PERCUSSION_NOTES:
            out_mp3 = extract_one(sf2_path, tmp_dir, stem, note, vel, dur_sec, max_sec)
            size = out_mp3.stat().st_size
            total_bytes += size
            dur_probe = subprocess.run(
                [
                    "ffprobe", "-v", "error",
                    "-show_entries", "format=duration",
                    "-of", "default=noprint_wrappers=1:nokey=1",
                    str(out_mp3),
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            dur_ms = float(dur_probe.stdout.strip() or "0") * 1000
            print(f"  ✓ {out_mp3.name:16s}  GM#{note:<2d}  {dur_ms:5.0f} ms  {size:6,d} B")

    print(f"\nExtracted {len(SALSA_PERCUSSION_NOTES)} samples to {OUT_DIR} ({total_bytes / 1024:.1f} KB total)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
