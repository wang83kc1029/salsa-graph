#!/usr/bin/env python3
"""Extract clean, dry, tight-trimmed Salsa percussion & melodic one-shots from FluidR3_GM.sf2 (MIT).

Usage:
    python3 scripts/extract_salsa_samples.py

Requires:
    - /usr/share/sounds/sf2/FluidR3_GM.sf2  (Ubuntu package: fluid-soundfont-gm)
    - fluidsynth
    - ffmpeg / ffprobe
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

# (output_stem, midi_channel_0_indexed, gm_program, midi_note, velocity, note_dur_sec, max_render_sec, bitrate)
SALSA_SAMPLES: list[tuple[str, int, int, int, int, float, float, str]] = [
    # --- Percussion (GM Channel 10 -> 0-indexed channel 9, Standard Kit prog 0) ---
    ("clave",       9, 0, 75, 118, 0.35, 0.70, "96k"),  # Claves
    ("cowbell",     9, 0, 56, 112, 0.45, 0.85, "96k"),  # Cowbell (Campana)
    ("conga_slap",  9, 0, 62, 118, 0.35, 0.70, "96k"),  # Mute Hi Conga (Slap / Palm)
    ("conga_open",  9, 0, 63, 116, 0.55, 1.00, "96k"),  # Open Hi Conga (Open Tone)
    ("conga_low",   9, 0, 64, 118, 0.60, 1.10, "96k"),  # Low Conga (Tumba)
    ("bongo_hi",    9, 0, 60, 115, 0.35, 0.65, "96k"),  # Hi Bongo (Macho)
    ("bongo_lo",    9, 0, 61, 115, 0.40, 0.75, "96k"),  # Low Bongo (Hembra)
    ("timbale_hi",  9, 0, 65, 112, 0.45, 0.85, "96k"),  # High Timbale
    ("timbale_lo",  9, 0, 66, 112, 0.50, 0.90, "96k"),  # Low Timbale
    ("cascara",     9, 0, 37, 115, 0.25, 0.50, "96k"),  # Side Stick (Crisp Cáscara shell)
    ("guiro_short", 9, 0, 73, 115, 0.30, 0.60, "96k"),  # Short Güiro
    ("guiro_long",  9, 0, 74, 115, 0.55, 0.95, "96k"),  # Long Güiro
    ("maracas",     9, 0, 70, 112, 0.25, 0.55, "96k"),  # Maracas

    # --- Acoustic Upright / Baby Bass (GM #32) for Tumbao I-IV-V-IV (C-F-G-F) ---
    ("bass_c2",     0, 32, 36, 118, 0.65, 0.88, "80k"),  # C2
    ("bass_e2",     0, 32, 40, 116, 0.62, 0.85, "80k"),  # E2
    ("bass_f2",     0, 32, 41, 116, 0.62, 0.85, "80k"),  # F2
    ("bass_g2",     0, 32, 43, 116, 0.62, 0.85, "80k"),  # G2
    ("bass_a2",     0, 32, 45, 116, 0.62, 0.85, "80k"),  # A2
    ("bass_b2",     0, 32, 47, 114, 0.52, 0.72, "80k"),  # B2
    ("bass_c3",     0, 32, 48, 114, 0.52, 0.72, "80k"),  # C3
    ("bass_d3",     0, 32, 50, 114, 0.52, 0.72, "80k"),  # D3
    ("bass_e3",     0, 32, 52, 114, 0.52, 0.72, "80k"),  # E3

    # --- Bright Acoustic Piano (GM #1) for Latin Montuno (D4..E5) ---
    ("piano_d4",    0, 1, 62, 112, 0.36, 0.55, "80k"),  # D4
    ("piano_e4",    0, 1, 64, 112, 0.36, 0.55, "80k"),  # E4
    ("piano_f4",    0, 1, 65, 112, 0.36, 0.55, "80k"),  # F4
    ("piano_g4",    0, 1, 67, 112, 0.36, 0.55, "80k"),  # G4
    ("piano_gs4",   0, 1, 68, 112, 0.36, 0.55, "80k"),  # G#4
    ("piano_a4",    0, 1, 69, 114, 0.36, 0.55, "80k"),  # A4
    ("piano_b4",    0, 1, 71, 114, 0.36, 0.55, "80k"),  # B4
    ("piano_c5",    0, 1, 72, 114, 0.36, 0.55, "80k"),  # C5
    ("piano_d5",    0, 1, 74, 114, 0.36, 0.55, "80k"),  # D5
    ("piano_e5",    0, 1, 76, 114, 0.36, 0.55, "80k"),  # E5

    # --- Tenor Saxophone (GM #66) for Salsa Moña / Horn Riff (G4..E5) ---
    ("sax_g4",      0, 66, 67, 114, 0.45, 0.62, "80k"),  # G4
    ("sax_gs4",     0, 66, 68, 114, 0.45, 0.62, "80k"),  # G#4
    ("sax_a4",      0, 66, 69, 114, 0.45, 0.62, "80k"),  # A4
    ("sax_b4",      0, 66, 71, 114, 0.45, 0.62, "80k"),  # B4
    ("sax_c5",      0, 66, 72, 115, 0.45, 0.62, "80k"),  # C5
    ("sax_d5",      0, 66, 74, 115, 0.45, 0.62, "80k"),  # D5
    ("sax_e5",      0, 66, 76, 116, 0.45, 0.62, "80k"),  # E5
]


def encode_vlq(value: int) -> bytes:
    """Encode an integer as a MIDI variable-length quantity."""
    out = [value & 0x7F]
    value >>= 7
    while value:
        out.append((value & 0x7F) | 0x80)
        value >>= 7
    return bytes(reversed(out))


def write_single_note_midi(
    path: Path, channel: int, program: int, note: int, velocity: int, dur_sec: float, tail_sec: float
) -> None:
    """Write a minimal Type-0 MIDI file triggering one note on the given channel & GM program."""
    ppq = 480
    tempo_us = 500_000  # 120 BPM => 960 ticks per second
    ticks_per_sec = ppq * (1_000_000 / tempo_us)
    dur_ticks = max(1, int(round(dur_sec * ticks_per_sec)))
    tail_ticks = max(1, int(round(tail_sec * ticks_per_sec)))
    ch = channel & 0x0F

    events = bytearray()
    # Set Tempo meta event
    events += encode_vlq(0) + bytes([0xFF, 0x51, 0x03]) + tempo_us.to_bytes(3, "big")
    # Program change
    events += encode_vlq(0) + bytes([0xC0 | ch, program & 0x7F])
    # Note On
    events += encode_vlq(0) + bytes([0x90 | ch, note & 0x7F, velocity & 0x7F])
    # Note Off
    events += encode_vlq(dur_ticks) + bytes([0x80 | ch, note & 0x7F, 0x00])
    # End of Track after tail
    events += encode_vlq(tail_ticks) + bytes([0xFF, 0x2F, 0x00])

    header = b"MThd" + struct.pack(">IHHH", 6, 0, 1, ppq)
    track = b"MTrk" + struct.pack(">I", len(events)) + bytes(events)
    path.write_bytes(header + track)


def extract_one(
    sf2_path: Path,
    tmp_dir: Path,
    stem: str,
    channel: int,
    program: int,
    note: int,
    velocity: int,
    dur_sec: float,
    max_sec: float,
    bitrate: str,
) -> Path:
    mid_path = tmp_dir / f"{stem}.mid"
    wav_path = tmp_dir / f"{stem}.wav"
    trimmed_wav = tmp_dir / f"{stem}_trim.wav"
    out_mp3 = OUT_DIR / f"{stem}.mp3"

    write_single_note_midi(mid_path, channel, program, note, velocity, dur_sec, max_sec)

    # Render dry (reverb=0, chorus=0), 44.1kHz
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

    # Measure peak volume for lossless transient normalization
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

    gain_db = -1.5 - max_vol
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
    fade_d = min(0.020, actual_dur * 0.20)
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
            "-b:a", bitrate,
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
        for stem, ch, prog, note, vel, dur_sec, max_sec, br in SALSA_SAMPLES:
            out_mp3 = extract_one(sf2_path, tmp_dir, stem, ch, prog, note, vel, dur_sec, max_sec, br)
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
            tag = f"DRUM#{note:<2d}" if ch == 9 else f"GM#{prog:<2d} n{note:<2d}"
            print(f"  ✓ {out_mp3.name:16s}  {tag:10s}  {dur_ms:5.0f} ms  {size:6,d} B")

    print(f"\nExtracted {len(SALSA_SAMPLES)} samples to {OUT_DIR} ({total_bytes / 1024:.1f} KB total)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
