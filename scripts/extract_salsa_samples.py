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
    ("bass_f2",     0, 32, 41, 116, 0.62, 0.85, "80k"),  # F2
    ("bass_g2",     0, 32, 43, 116, 0.62, 0.85, "80k"),  # G2

    # --- Warm Acoustic Grand Piano (GM #0) for Mid-Register Montuno 3 (C3..G4) ---
    ("piano_c3",    0, 0, 48, 110, 0.42, 0.62, "80k"),  # C3
    ("piano_e3",    0, 0, 52, 110, 0.42, 0.62, "80k"),  # E3
    ("piano_f3",    0, 0, 53, 110, 0.42, 0.62, "80k"),  # F3
    ("piano_g3",    0, 0, 55, 110, 0.42, 0.62, "80k"),  # G3
    ("piano_a3",    0, 0, 57, 110, 0.42, 0.62, "80k"),  # A3
    ("piano_b3",    0, 0, 59, 110, 0.42, 0.62, "80k"),  # B3
    ("piano_c4",    0, 0, 60, 112, 0.40, 0.60, "80k"),  # C4
    ("piano_d4",    0, 0, 62, 112, 0.40, 0.60, "80k"),  # D4
    ("piano_e4",    0, 0, 64, 112, 0.40, 0.60, "80k"),  # E4
    ("piano_f4",    0, 0, 65, 112, 0.40, 0.60, "80k"),  # F4
    ("piano_g4",    0, 0, 67, 112, 0.40, 0.60, "80k"),  # G4

    # --- Expressive Alto Saxophone (GM #65) for Lyrical Salsa Romántica Sax 1 (C4..C5 + Latin chromatics) ---
    ("sax_c4",      0, 65, 60, 108, 1.65, 1.90, "80k"),  # C4
    ("sax_d4",      0, 65, 62, 108, 1.65, 1.90, "80k"),  # D4
    ("sax_eb4",     0, 65, 63, 110, 1.10, 1.35, "80k"),  # Eb4 (Latin blues approach -> E4)
    ("sax_e4",      0, 65, 64, 110, 1.65, 1.90, "80k"),  # E4
    ("sax_f4",      0, 65, 65, 110, 1.65, 1.90, "80k"),  # F4
    ("sax_fs4",     0, 65, 66, 110, 1.10, 1.35, "80k"),  # F#4 (Latin chromatic lift -> G4)
    ("sax_g4",      0, 65, 67, 110, 1.65, 1.90, "80k"),  # G4
    ("sax_a4",      0, 65, 69, 110, 1.65, 1.90, "80k"),  # A4
    ("sax_bb4",     0, 65, 70, 110, 1.25, 1.50, "80k"),  # Bb4 (C7 -> F Salsa turnaround!)
    ("sax_b4",      0, 65, 71, 110, 1.65, 1.90, "80k"),  # B4
    ("sax_c5",      0, 65, 72, 110, 1.65, 1.90, "80k"),  # C5

    # --- Salsa Mambo Horn Section (Tenor Sax GM #66 + Brass GM #61 unison) for Sax 2 ---
    ("mambo_g4",    0, 166, 67, 116, 0.55, 0.78, "80k"),  # G4
    ("mambo_a4",    0, 166, 69, 116, 0.55, 0.78, "80k"),  # A4
    ("mambo_bb4",   0, 166, 70, 116, 0.55, 0.78, "80k"),  # Bb4
    ("mambo_b4",    0, 166, 71, 116, 0.55, 0.78, "80k"),  # B4
    ("mambo_c5",    0, 166, 72, 118, 0.55, 0.78, "80k"),  # C5
    ("mambo_d5",    0, 166, 74, 118, 0.55, 0.78, "80k"),  # D5
    ("mambo_e5",    0, 166, 76, 118, 0.55, 0.78, "80k"),  # E5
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
    """Write a minimal Type-0 MIDI file triggering one note (supports expressive Sax and Mambo Sax+Brass layer)."""
    ppq = 480
    tempo_us = 500_000  # 120 BPM => 960 ticks per second
    ticks_per_sec = ppq * (1_000_000 / tempo_us)
    dur_ticks = max(1, int(round(dur_sec * ticks_per_sec)))
    tail_ticks = max(1, int(round(tail_sec * ticks_per_sec)))
    ch = channel & 0x0F

    events = bytearray()
    # Set Tempo meta event
    events += encode_vlq(0) + bytes([0xFF, 0x51, 0x03]) + tempo_us.to_bytes(3, "big")

    if ch == 0 and program == 166:
        # Layered Salsa Mambo Horn Section: Ch0 Tenor Sax (GM#66) + Ch1 Brass Section (GM#61) unison punch
        events += encode_vlq(0) + bytes([0xC0, 66])
        events += encode_vlq(0) + bytes([0xC1, 61])
        events += encode_vlq(0) + bytes([0x90, note & 0x7F, min(127, velocity)])
        events += encode_vlq(0) + bytes([0x91, note & 0x7F, min(127, int(velocity * 0.76))])
        events += encode_vlq(dur_ticks) + bytes([0x80, note & 0x7F, 0x00])
        events += encode_vlq(0) + bytes([0x81, note & 0x7F, 0x00])
    elif ch == 0 and program in (65, 66):
        # Program change
        events += encode_vlq(0) + bytes([0xC0 | ch, program & 0x7F])
        # Expressive Saxophone: gentle breath swell (CC#11) + natural delayed vibrato (CC#1)
        events += encode_vlq(0) + bytes([0xB0 | ch, 1, 0])    # Mod wheel 0 at onset
        events += encode_vlq(0) + bytes([0xB0 | ch, 11, 86])  # Soft breath start
        events += encode_vlq(0) + bytes([0x90 | ch, note & 0x7F, velocity & 0x7F])
        elapsed = 0
        # Smooth breath swell over ~115ms (110 ticks)
        for dt, expr in ((28, 98), (28, 110), (28, 120), (28, 126)):
            events += encode_vlq(dt) + bytes([0xB0 | ch, 11, expr])
            elapsed += dt
        # Natural delayed vibrato blooming smoothly from ~260ms onward
        for dt, mod in ((150, 18), (150, 34), (160, 46), (180, 52)):
            if elapsed + dt < dur_ticks:
                events += encode_vlq(dt) + bytes([0xB0 | ch, 1, mod])
                elapsed += dt
        rem_ticks = max(1, dur_ticks - elapsed)
        events += encode_vlq(rem_ticks) + bytes([0x80 | ch, note & 0x7F, 0x00])
    else:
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

    print(f"\nExtracted {len(SALSA_SAMPLES)} SoundFont samples to {OUT_DIR} ({total_bytes / 1024:.1f} KB total)")

    # Optional: generate spoken 1-2-3, 5-6-7 voice counts via Festival TTS (BSD/MIT-style license)
    if shutil.which("text2wave"):
        voice_words = [
            ("voice_1", "one"), ("voice_2", "two"), ("voice_3", "three"),
            ("voice_5", "five"), ("voice_6", "six"), ("voice_7", "seven"),
        ]
        voice_bytes = 0
        with tempfile.TemporaryDirectory(prefix="salsa_voice_") as vtd:
            vdir = Path(vtd)
            for stem, word in voice_words:
                raw = vdir / f"{stem}_raw.wav"
                trim = vdir / f"{stem}_trim.wav"
                mp3 = OUT_DIR / f"{stem}.mp3"
                subprocess.run(["text2wave", "-o", str(raw)], input=(word + "\n").encode(), check=True)
                af = (
                    "aformat=channel_layouts=mono,"
                    "highpass=f=110,lowpass=f=6800,"
                    "equalizer=f=2400:t=q:w=1.2:g=3.0,"
                    "silenceremove=start_periods=1:start_duration=0:start_threshold=-38dB,"
                    "areverse,"
                    "silenceremove=start_periods=1:start_duration=0:start_threshold=-42dB,"
                    "areverse,"
                    "atempo=1.12"
                )
                subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(raw), "-af", af, str(trim)], check=True)
                probe = subprocess.run(["ffmpeg", "-i", str(trim), "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True, check=True)
                mv = 0.0
                for line in probe.stderr.splitlines():
                    if "max_volume:" in line:
                        try:
                            mv = float(line.split("max_volume:")[1].strip().split()[0])
                        except ValueError:
                            pass
                        break
                gain = -1.5 - mv
                dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(trim)]).decode().strip() or "0.2")
                fd = min(0.015, dur * 0.15)
                subprocess.run(
                    ["ffmpeg", "-y", "-loglevel", "error", "-i", str(trim),
                     "-af", f"volume={gain:.2f}dB,afade=t=out:st={max(0.0, dur - fd):.4f}:d={fd:.4f}",
                     "-c:a", "libmp3lame", "-b:a", "80k", "-ar", "44100", "-ac", "1", str(mp3)],
                    check=True,
                )
                voice_bytes += mp3.stat().st_size
                print(f"  ✓ {mp3.name:16s}  TTS({word:5s})  {dur * 1000:5.0f} ms  {mp3.stat().st_size:6,d} B")
        print(f"Extracted {len(voice_words)} voice count samples ({voice_bytes / 1024:.1f} KB total)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
