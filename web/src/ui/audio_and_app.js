// ============================================================
// 9. SALSA RHYTHM MACHINE ENGINE & APPLICATION BOOTSTRAP
// ============================================================
const RHYTHM_SAMPLES = [
  'clave', 'cowbell',
  'conga_slap', 'conga_open',
  'bongo_hi', 'bongo_lo',
  'timbale_hi', 'timbale_lo', 'cascara',
  'guiro_short', 'guiro_long',
  'maracas',
  'bass_c2', 'bass_f2', 'bass_g2',
  'piano_c3', 'piano_e3', 'piano_f3', 'piano_g3', 'piano_a3', 'piano_b3', 'piano_c4', 'piano_d4', 'piano_e4', 'piano_f4', 'piano_g4',
  'mambo_g4', 'mambo_a4', 'mambo_bb4', 'mambo_b4', 'mambo_c5', 'mambo_d5', 'mambo_e5',
  'voice_1', 'voice_2', 'voice_3', 'voice_5', 'voice_6', 'voice_7',
];

function isComboAudioMode() {
  return state.mode3d === 'combo';
}

function getEffectiveInstruments() {
  return isComboAudioMode() ? state.instruments : state.moveInstruments;
}

const MASTER_GAIN_SCALE = 0.5;

const RHYTHM_PRESETS = {
  salsa_band: { claves: true,  congas: true,  mic: true,  campana: false, bongos: false, timbales: false, guiro: false, maracas: false, bass: true,  piano: true,  sax: true  },
  on2_basic:  { claves: true,  congas: true,  mic: true,  campana: false, bongos: false, timbales: false, guiro: false, maracas: false, bass: false, piano: false, sax: false },
  timing:     { claves: false, congas: true,  mic: true,  campana: true,  bongos: false, timbales: false, guiro: false, maracas: true,  bass: true,  piano: false, sax: false },
  perc_only:  { claves: true,  congas: true,  mic: false, campana: true,  bongos: true,  timbales: true,  guiro: true,  maracas: true,  bass: false, piano: false, sax: false },
  full:       { claves: true,  congas: true,  mic: true,  campana: true,  bongos: true,  timbales: true,  guiro: true,  maracas: true,  bass: true,  piano: true,  sax: true  },
};

const INST_MIX = {
  claves: 0.72,
  congas: 0.96,
  mic: 1.00,
  campana: 0.56,
  bongos: 0.62,
  timbales: 0.56,
  guiro: 0.48,
  maracas: 0.44,
  bass: 0.96,
  piano: 0.64,
  sax: 0.46,
};

const INST_PREVIEW_HIT = {
  claves:   { sample: 'clave',       gain: 0.95, rate: 1.00 },
  congas:   { sample: 'conga_open',  gain: 0.95, rate: 1.00 },
  mic:      { sample: 'voice_1',     gain: 1.00, rate: 1.00 },
  campana:  { sample: 'cowbell',     gain: 0.85, rate: 0.94 },
  bongos:   { sample: 'bongo_lo',    gain: 0.90, rate: 1.00 },
  timbales: { sample: 'timbale_hi',  gain: 0.85, rate: 1.00 },
  guiro:    { sample: 'guiro_long',  gain: 0.85, rate: 1.00 },
  maracas:  { sample: 'maracas',     gain: 0.85, rate: 1.00 },
  bass:     { sample: 'bass_c2',     gain: 0.95, rate: 1.00, dur: 0.55 },
  piano:    { sample: 'piano_c4',    gain: 0.90, rate: 1.00, dur: 0.36 },
  sax:      { sample: 'mambo_c5',    gain: 0.92, rate: 1.00, dur: 0.42, mambo: true },
};

// 32-slot (16-beat, 2-bar) Salsa grid: slot16 = slot32 % 16
// Beat 1=0, 1&=1, 2=2, 2&=3, 3=4, 3&=5, 4=6, 4&=7, 5=8, 5&=9, 6=10, 6&=11, 7=12, 7&=13, 8=14, 8&=15
function getHitsForSlot(inst, slot32, claveDir, eighthDur = 0.25) {
  const slot16 = ((slot32 % 16) + 16) % 16;
  const is23 = claveDir === '2-3';
  // Flip half-bars for 3-2 clave-dependent instruments
  const s = is23 ? slot16 : (slot16 + 8) % 16;

  if (inst === 'claves') {
    // 2-3 Son Clave: 2, 3 | 5, 6&, 8
    if (s === 2 || s === 4 || s === 8 || s === 11 || s === 14) {
      return [{ sample: 'clave', gain: (s === 2 || s === 8) ? 1.0 : 0.88, rate: 1.0, accent: true }];
    }
    return null;
  }

  if (inst === 'congas') {
    // Classic Salsa Tumbao (Marcha): Slap on 2 & 6, uniform open-tone pitch ("kun-kun") on 4, 4&, 8, 8&
    switch (slot16) {
      case 0:  return [{ sample: 'conga_slap', gain: 0.24, rate: 0.84 }];
      case 1:  return [{ sample: 'conga_slap', gain: 0.20, rate: 0.95 }];
      case 2:  return [{ sample: 'conga_slap', gain: 0.96, rate: 1.00, accent: true }]; // Beat 2 Slap!
      case 3:  return [{ sample: 'conga_slap', gain: 0.22, rate: 0.92 }];
      case 4:  return [{ sample: 'conga_slap', gain: 0.26, rate: 0.84 }];
      case 5:  return [{ sample: 'conga_slap', gain: 0.20, rate: 0.95 }];
      case 6:  return [{ sample: 'conga_open', gain: 0.88, rate: 1.00, accent: true }]; // Beat 4 Open
      case 7:  return [{ sample: 'conga_open', gain: 0.94, rate: 1.00, accent: true }]; // Beat 4& Open
      case 8:  return [{ sample: 'conga_slap', gain: 0.24, rate: 0.84 }];
      case 9:  return [{ sample: 'conga_slap', gain: 0.20, rate: 0.95 }];
      case 10: return [{ sample: 'conga_slap', gain: 0.96, rate: 1.00, accent: true }]; // Beat 6 Slap!
      case 11: return [{ sample: 'conga_slap', gain: 0.22, rate: 0.92 }];
      case 12: return [{ sample: 'conga_slap', gain: 0.26, rate: 0.84 }];
      case 13: return [{ sample: 'conga_slap', gain: 0.20, rate: 0.95 }];
      case 14: return [{ sample: 'conga_open', gain: 0.88, rate: 1.00, accent: true }]; // Beat 8 Open (same pitch!)
      case 15: return [{ sample: 'conga_open', gain: 0.94, rate: 1.00, accent: true }]; // Beat 8& Open (same pitch!)
      default: return null;
    }
  }

  if (inst === 'campana') {
    // Salsa Bongo Bell (Campana) — all 11 hits as bell-mouth accents (rate 0.94): 1, 2, 3, 4, 4&, 5, 6, 6&, 7, 8, 8& (flips for 3-2)
    switch (s) {
      case 0:  return [{ sample: 'cowbell', gain: 0.90, rate: 0.94, accent: true }]; // 1
      case 2:  return [{ sample: 'cowbell', gain: 0.80, rate: 0.94, accent: true }]; // 2
      case 4:  return [{ sample: 'cowbell', gain: 0.86, rate: 0.94, accent: true }]; // 3
      case 6:  return [{ sample: 'cowbell', gain: 0.80, rate: 0.94, accent: true }]; // 4
      case 7:  return [{ sample: 'cowbell', gain: 0.82, rate: 0.94, accent: true }]; // 4&
      case 8:  return [{ sample: 'cowbell', gain: 0.92, rate: 0.94, accent: true }]; // 5
      case 10: return [{ sample: 'cowbell', gain: 0.80, rate: 0.94, accent: true }]; // 6
      case 11: return [{ sample: 'cowbell', gain: 0.82, rate: 0.94, accent: true }]; // 6&
      case 12: return [{ sample: 'cowbell', gain: 0.86, rate: 0.94, accent: true }]; // 7
      case 14: return [{ sample: 'cowbell', gain: 0.80, rate: 0.94, accent: true }]; // 8
      case 15: return [{ sample: 'cowbell', gain: 0.82, rate: 0.94, accent: true }]; // 8&
      default: return null;
    }
  }

  if (inst === 'bongos') {
    // Classic 8th-note Martillo (repeats every 4 beats; low hembra on 4 & 8)
    const m = slot16 % 8;
    switch (m) {
      case 0: return [{ sample: 'bongo_hi', gain: 0.66, rate: 1.00 }];
      case 1: return [{ sample: 'bongo_hi', gain: 0.34, rate: 1.06 }];
      case 2: return [{ sample: 'bongo_hi', gain: 0.72, rate: 1.00 }];
      case 3: return [{ sample: 'bongo_hi', gain: 0.32, rate: 1.06 }];
      case 4: return [{ sample: 'bongo_hi', gain: 0.66, rate: 1.00 }];
      case 5: return [{ sample: 'bongo_hi', gain: 0.34, rate: 1.06 }];
      case 6: return [{ sample: 'bongo_lo', gain: slot16 === 14 ? 0.95 : 0.88, rate: 1.00, accent: true }];
      case 7: return [{ sample: 'bongo_hi', gain: 0.42, rate: 1.02 }];
      default: return null;
    }
  }

  if (inst === 'timbales') {
    // Clave-aligned Cáscara shell pattern + subtle timbale drum accents on 4 & 8
    const hits = [];
    if (s === 0 || s === 2 || s === 3 || s === 5 || s === 6 || s === 8 || s === 10 || s === 11 || s === 12 || s === 14 || s === 15) {
      const strong = (s === 0 || s === 2 || s === 6 || s === 8 || s === 12);
      hits.push({ sample: 'cascara', gain: strong ? 0.76 : 0.48, rate: strong ? 1.0 : 1.05, accent: strong });
    }
    if (slot16 === 6)  hits.push({ sample: 'timbale_lo', gain: 0.46, rate: 1.00, accent: true });
    if (slot16 === 14) hits.push({ sample: 'timbale_hi', gain: 0.48, rate: 1.00, accent: true });
    return hits.length ? hits : null;
  }

  if (inst === 'guiro') {
    // Classic Salsa Güiro: Long (1, 3, 5, 7) - Short (2, 2&, 4, 4&, 6, 6&, 8, 8&)
    const m = slot16 % 4;
    if (m === 0) return [{ sample: 'guiro_long',  gain: 0.86, rate: 1.00, accent: true }];
    if (m === 2) return [{ sample: 'guiro_short', gain: 0.68, rate: 1.00 }];
    if (m === 3) return [{ sample: 'guiro_short', gain: 0.54, rate: 1.06 }];
    return null;
  }

  if (inst === 'maracas') {
    // Steady 8th-note shaker pulse (accent on quarter beats)
    const down = (slot16 % 2 === 0);
    return [{ sample: 'maracas', gain: down ? 0.62 : 0.28, rate: down ? 1.00 : 1.08, accent: down && (slot16 % 4 === 0) }];
  }

  // --- Melodic Section: Classic Salsa Beat Machine Tumbao I-IV-V-IV (C -> F -> G -> F) ---
  // 8-beat harmonic cycle: Beat 1-2 = I (C), Beat 3-4 = IV (F), Beat 5-6 = V (G), Beat 7-8 = IV (F)
  if (inst === 'bass') {
    // Classic Salsa Beat Machine Bass Tumbao (I-IV-V-IV):
    // 8 (slot 14) = C2 (I), 2& (slot 3) = F2 (IV), 4 (slot 6) = G2 (V), 6& (slot 11) = F2 (IV)
    switch (slot16) {
      case 3:  return [{ sample: 'bass_f2', gain: 0.92, rate: 1.0, dur: Math.min(0.68, 1.55 * eighthDur) }]; // Beat 2& -> IV (F)
      case 6:  return [{ sample: 'bass_g2', gain: 1.00, rate: 1.0, dur: Math.min(0.84, 2.35 * eighthDur), accent: true }]; // Beat 4 -> V (G)
      case 11: return [{ sample: 'bass_f2', gain: 0.92, rate: 1.0, dur: Math.min(0.68, 1.55 * eighthDur) }]; // Beat 6& -> IV (F)
      case 14: return [{ sample: 'bass_c2', gain: 1.00, rate: 1.0, dur: Math.min(0.84, 2.35 * eighthDur), accent: true }]; // Beat 8 -> I (C)
      default: return null;
    }
  }

  if (inst === 'piano') {
    // Warm mid-register Cuban Montuno 3 (C3..G4, Acoustic Grand Piano) over I-IV-V-IV (C -> F -> G -> F)
    const chord = (notes, gain, durMult, accent = false) => {
      const perNote = gain / Math.sqrt(notes.length);
      return notes.map((n, idx) => ({
        sample: n,
        gain: perNote * (idx === 0 ? 1.0 : 0.92),
        rate: 1.0,
        dur: Math.min(0.56, durMult * eighthDur),
        accent: accent && idx === 0,
      }));
    };
    switch (slot16) {
      // Bar 1A: I (C) -> IV (F) -> anticipating V (G)
      case 0:  return is23 ? chord(['piano_c3', 'piano_c4'], 0.84, 1.00) : null;
      case 1:  return chord(['piano_e3', 'piano_g3', 'piano_e4'], 0.80, 0.90);
      case 2:  return chord(['piano_g3', 'piano_g4'], 0.86, 0.95, is23);
      case 3:  return chord(['piano_f3', 'piano_a3', 'piano_c4', 'piano_f4'], is23 ? 0.84 : 0.92, 1.45, !is23); // 2& -> IV (F)
      case 5:  return chord(['piano_a3', 'piano_c4', 'piano_f4'], 0.84, 0.95); // 3& rolling F lift
      case 6:  return chord(['piano_g3', 'piano_b3'], 0.78, 0.90); // 4 -> V (G)
      case 7:  return chord(['piano_g3', 'piano_b3', 'piano_d4', 'piano_g4'], 0.92, 1.75, true); // 4& -> V (G) anticipation
      // Bar 1B: V (G) -> IV (F) -> anticipating I (C)
      case 8:  return !is23 ? chord(['piano_g3', 'piano_g4'], 0.84, 1.00) : null;
      case 9:  return chord(['piano_b3', 'piano_d4', 'piano_g4'], 0.82, 0.90);
      case 10: return chord(['piano_g3', 'piano_d4'], 0.78, 0.90);
      case 11: return chord(['piano_f3', 'piano_a3', 'piano_c4', 'piano_f4'], is23 ? 0.92 : 0.84, 1.45, is23); // 6& -> IV (F)
      case 13: return chord(['piano_a3', 'piano_c4', 'piano_f4'], 0.84, 0.95); // 7& rolling F lift
      case 14: return chord(['piano_e3', 'piano_g3', 'piano_c4'], 0.80, 0.90); // 8 -> I (C)
      case 15: return chord(['piano_c3', 'piano_e3', 'piano_g3', 'piano_c4'], 0.92, 1.75, true); // 8& -> I (C) anticipation
      default: return null;
    }
  }

  if (inst === 'sax') {
    // Salsa Mambo / Moña Horn Section (Tenor Sax + Brass unison, 32-slot / 16-beat over C7->F->G->F)
    const s32 = ((slot32 % 32) + 32) % 32;
    const hit = (sample, beats8, gain = 0.92, accent = false) => ([{
      sample,
      gain,
      rate: 1.0,
      dur: Math.min(0.68, beats8 * eighthDur),
      mambo: true,
      accent,
    }]);
    switch (s32) {
      // Bar 1 (0..15): Classic punchy Mambo call with Bb4 dominant funk
      case 0:  return hit('mambo_c5',  0.85, 0.88, false); // Beat 1
      case 2:  return hit('mambo_bb4', 0.85, 0.92, false); // Beat 2 C7 Salsa bite!
      case 3:  return hit('mambo_a4',  1.75, 0.96, true);  // Beat 2& anticipated punch on IV!
      case 6:  return hit('mambo_b4',  0.85, 0.86, false); // Beat 4
      case 7:  return hit('mambo_d5',  1.85, 0.96, true);  // Beat 4& anticipated punch on V!
      case 10: return hit('mambo_b4',  0.85, 0.86, false); // Beat 6
      case 11: return hit('mambo_c5',  1.95, 0.98, true);  // Beat 6& Clave-locked punch on IV!
      case 15: return hit('mambo_g4',  0.85, 0.86, false); // Beat 8& upbeat kick into Bar 2
      // Bar 2 (16..31): Energetic Mambo response + syncopated turnaround
      case 16: return hit('mambo_c5',  0.85, 0.90, false); // Beat 1
      case 18: return hit('mambo_e5',  0.85, 0.94, false); // Beat 2 bright horn lift
      case 19: return hit('mambo_c5',  1.55, 0.94, true);  // Beat 2&
      case 21: return hit('mambo_a4',  1.25, 0.88, false); // Beat 3&
      case 23: return hit('mambo_d5',  1.75, 0.96, true);  // Beat 4& anticipated V
      case 25: return hit('mambo_b4',  0.90, 0.88, false); // Beat 5&
      case 27: return hit('mambo_c5',  1.30, 0.96, true);  // Beat 6&
      case 29: return hit('mambo_a4',  0.90, 0.88, false); // Beat 7&
      case 31: return hit('mambo_g4',  0.85, 0.90, true);  // Beat 8& kick right back into Bar 1!
      default: return null;
    }
  }

  if (inst === 'mic') {
    // Spoken Salsa On2 voice count: 1, 2, 3 ... 5, 6, 7
    switch (slot16) {
      case 0:  return [{ sample: 'voice_1', gain: 1.00, rate: 1.0, accent: true }];
      case 2:  return [{ sample: 'voice_2', gain: 1.00, rate: 1.0, accent: true }];
      case 4:  return [{ sample: 'voice_3', gain: 1.00, rate: 1.0, accent: true }];
      case 8:  return [{ sample: 'voice_5', gain: 1.00, rate: 1.0, accent: true }];
      case 10: return [{ sample: 'voice_6', gain: 1.00, rate: 1.0, accent: true }];
      case 12: return [{ sample: 'voice_7', gain: 1.00, rate: 1.0, accent: true }];
      default: return null;
    }
  }

  return null;
}

const rhythm = {
  ctx: null,
  masterGain: null,
  mamboBus: null,
  buffers: {},
  loaded: false,
  loadingPromise: null,
  loadError: null,
  timerId: null,
  // Audio-Clock Master transport state
  clockIsAudio: false,
  anchorTime: 0,
  anchorU: 0,
  scheduledUpTo: -1, // global 8th-note index relative to current half-bar start (0..7 = current, 8..15 = next)

  halfBarDur() {
    return 240 / (state.bpm || 100);
  },

  nowSec() {
    if (this.clockIsAudio && this.ctx && this.ctx.state === 'running') {
      return this.ctx.currentTime;
    }
    return performance.now() / 1000;
  },

  trimLeadingSilence(ctx, buf, threshold = 0.0025) {
    const ch = buf.getChannelData(0);
    let start = 0;
    const maxScan = Math.min(ch.length, Math.floor(buf.sampleRate * 0.06));
    while (start < maxScan && Math.abs(ch[start]) < threshold) start++;
    // Keep 2ms pre-roll if available so sharp transients never click
    start = Math.max(0, start - Math.floor(buf.sampleRate * 0.001));
    if (start <= 0 || start >= buf.length - 64) return buf;
    const trimmedLen = buf.length - start;
    const out = ctx.createBuffer(buf.numberOfChannels, trimmedLen, buf.sampleRate);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      out.getChannelData(c).set(buf.getChannelData(c).subarray(start));
    }
    return out;
  },

  createWarmHallIR(ctx, durationSec = 1.45, decay = 2.8) {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * durationSec);
    const ir = ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
      const data = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        // One-pole lowpass on white noise for silky warm velvet tail (no metallic fizz)
        const white = Math.random() * 2 - 1;
        lp = lp * 0.78 + white * 0.22;
        // Subtle 18ms pre-delay bloom
        const pre = i < sr * 0.018 ? (i / (sr * 0.018)) : 1.0;
        data[i] = lp * env * pre * 0.65;
      }
    }
    return ir;
  },

  decodeBase64ToArrayBuffer(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  },

  async ensureLoaded() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) {
        this.loadError = 'Web Audio unsupported';
        updateRhythmUI();
        return false;
      }
      this.ctx = new AC();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 12;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.12;
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = state.rhythmVol * MASTER_GAIN_SCALE;
      comp.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
      this.comp = comp;

      // Punchy Salsa Mambo Horn bus for Sax: crisp presence + light club room ambience
      const clubConv = this.ctx.createConvolver();
      clubConv.buffer = this.createWarmHallIR(this.ctx, 1.45, 2.8);
      clubConv.connect(comp);

      const mamboIn = this.ctx.createGain();
      const mamboLP = this.ctx.createBiquadFilter();
      mamboLP.type = 'lowpass';
      mamboLP.frequency.value = 5200;
      mamboLP.Q.value = 0.6;
      const mamboDry = this.ctx.createGain();
      mamboDry.gain.value = 0.88;
      const mamboSend = this.ctx.createGain();
      mamboSend.gain.value = 0.20;
      mamboIn.connect(mamboLP);
      mamboLP.connect(mamboDry);
      mamboDry.connect(comp);
      mamboLP.connect(mamboSend);
      mamboSend.connect(clubConv);
      this.mamboBus = mamboIn;
    }
    if (this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch (_) {}
    }
    if (this.loaded) return true;
    if (this.loadingPromise) return this.loadingPromise;

    const statusEl = document.getElementById('rhythm-status');
    if (statusEl) statusEl.textContent = 'Loading FluidR3...';

    this.loadingPromise = (async () => {
      try {
        await Promise.all(RHYTHM_SAMPLES.map(async (key) => {
          let arrBuf;
          if (AUDIO_INLINE_DATA && AUDIO_INLINE_DATA[key]) {
            arrBuf = this.decodeBase64ToArrayBuffer(AUDIO_INLINE_DATA[key]);
          } else {
            const resp = await fetch(`./audio/${key}.mp3`);
            if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${key}.mp3`);
            arrBuf = await resp.arrayBuffer();
          }
          const decoded = await this.ctx.decodeAudioData(arrBuf);
          this.buffers[key] = this.trimLeadingSilence(this.ctx, decoded);
        }));
        this.loaded = true;
        this.loadError = null;
        if (state.playing3d && state.rhythmEnabled) {
          this.reanchor(state.u3d);
          this.startScheduler();
        }
        updateRhythmUI();
        return true;
      } catch (err) {
        console.error('SalsaRhythmEngine load error:', err);
        this.loadError = 'Audio load failed';
        this.loadingPromise = null;
        updateRhythmUI();
        return false;
      }
    })();

    return this.loadingPromise;
  },

  setVolume(v) {
    state.rhythmVol = clamp(v, 0, 1);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(state.rhythmVol * MASTER_GAIN_SCALE, this.ctx.currentTime, 0.015);
    }
  },

  loopPhraseBar: 0,

  triggerSample(sampleKey, whenSec, gainVal, rate = 1.0, durSec = null, opts = null) {
    const buf = this.buffers[sampleKey];
    if (!buf || !this.ctx || !this.comp) return;
    const isMambo = Boolean(opts && opts.mambo && this.mamboBus);
    const startT = Math.max(this.ctx.currentTime, whenSec);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    if (rate !== 1.0) {
      src.playbackRate.value = rate;
    }

    const g = this.ctx.createGain();
    const dest = isMambo ? this.mamboBus : this.comp;
    if (durSec && durSec > 0.04) {
      const rel = Math.min(0.06, durSec * 0.25);
      const holdEnd = startT + Math.max(0.02, durSec - rel);
      g.gain.setValueAtTime(gainVal, startT);
      g.gain.setValueAtTime(gainVal, holdEnd);
      g.gain.linearRampToValueAtTime(0.0001, holdEnd + rel);
      src.connect(g);
      g.connect(dest);
      src.start(startT);
      src.stop(holdEnd + rel + 0.015);
    } else {
      g.gain.value = gainVal;
      src.connect(g);
      g.connect(dest);
      src.start(startT);
    }
  },

  flashLed(inst, whenSec) {
    const delayMs = Math.max(0, (whenSec - (this.ctx ? this.ctx.currentTime : 0)) * 1000);
    setTimeout(() => {
      const led = document.querySelector(`[data-inst="${inst}"] .inst-led`);
      if (!led) return;
      led.classList.add('hit');
      clearTimeout(led._hitTimer);
      led._hitTimer = setTimeout(() => led.classList.remove('hit'), 85);
    }, delayMs);
  },

  previewInstrument(inst) {
    const spec = INST_PREVIEW_HIT[inst];
    if (!spec || !this.loaded || !this.ctx) return;
    const now = this.ctx.currentTime + 0.005;
    this.triggerSample(spec.sample, now, spec.gain * (INST_MIX[inst] || 0.7), spec.rate, spec.dur || null, spec);
    this.flashLed(inst, now);
  },

  activeSlots() {
    const tr = getActiveTransition();
    const m = tr ? GRAPH_DATA.moves[tr.moveId] : null;
    return m?.motion?.full_bar ? 16 : 8;
  },

  activeDur() {
    return this.halfBarDur() * (this.activeSlots() / 8);
  },

  reanchor(u, addLead = true) {
    const useAudio = Boolean(state.rhythmEnabled && this.loaded && this.ctx && this.ctx.state === 'running');
    this.clockIsAudio = useAudio;
    const now = this.nowSec();
    const slots = this.activeSlots();
    this.anchorTime = now + (useAudio && addLead ? 0.02 : 0);
    this.anchorU = clamp(u, 0, 0.9999);
    // Schedule starting from the ceiling 8th-note slot at/after anchorU
    this.scheduledUpTo = Math.ceil(this.anchorU * slots - 1e-6) - 1;
    if (useAudio && state.playing3d) {
      this.scheduleAhead();
    }
  },

  onBpmChange(newBpm) {
    const clamped = clamp(Math.round(newBpm), 60, 180);
    if (state.playing3d && getActiveTransition()) {
      const oldDur = this.activeDur();
      const slots = this.activeSlots();
      const now = this.nowSec();
      const curU = clamp(this.anchorU + Math.max(0, now - this.anchorTime) / oldDur, 0, 0.9999);
      state.bpm = clamped;
      this.anchorTime = now;
      this.anchorU = curU;
      this.scheduledUpTo = Math.max(this.scheduledUpTo, Math.floor(curU * slots));
    } else {
      state.bpm = clamped;
    }
  },

  getCurrentPhraseBar() {
    if (state.mode3d === 'combo' && state.activeComboId && state.comboStepIdx >= 0) {
      const st = GRAPH_DATA.combos[state.activeComboId]?.steps[state.comboStepIdx];
      if (st && st.bar != null) return (Math.max(1, Number(st.bar)) - 1) % 4;
    }
    return this.loopPhraseBar % 4;
  },

  peekNextHalfBarMeta(curBeat, curPhraseBar) {
    if (state.mode3d === 'combo' && state.comboPlaying) {
      const c = GRAPH_DATA.combos[state.activeComboId];
      if (!c) return null;
      if (state.comboStepIdx + 1 < c.steps.length) {
        const nxt = c.steps[state.comboStepIdx + 1];
        return { beat: nxt.resolved_in.beat, phraseBar: (Math.max(1, Number(nxt.bar) || 1) - 1) % 4 };
      }
      if (state.loop3d) {
        const nxt = c.steps[0];
        return { beat: nxt.resolved_in.beat, phraseBar: (Math.max(1, Number(nxt.bar) || 1) - 1) % 4 };
      }
      return null;
    }
    return state.loop3d ? { beat: curBeat, phraseBar: (curPhraseBar + 1) % 4 } : null;
  },

  scheduleAhead() {
    if (!state.rhythmEnabled || !state.playing3d || !this.loaded || !this.ctx || this.ctx.state !== 'running') return;
    const tr = getActiveTransition();
    if (!tr) return;
    if (!this.clockIsAudio) {
      this.reanchor(state.u3d, false);
    }

    const now = this.ctx.currentTime;
    const horizon = now + 0.12; // 120ms lookahead window
    const slots = this.activeSlots();
    const dur = this.activeDur();
    const eighthDur = this.halfBarDur() / 8;
    const curBeat = tr.startSt.beat;
    const curPhraseBar = this.getCurrentPhraseBar();
    const curMeta = { beat: curBeat, phraseBar: curPhraseBar };
    const nextMeta = this.peekNextHalfBarMeta(curBeat, curPhraseBar);

    let safety = 0;
    while (safety++ < 24) {
      const g = this.scheduledUpTo + 1;
      const slotTime = this.anchorTime + ((g / slots) - this.anchorU) * dur;
      if (slotTime > horizon) break;

      const moveOffset = Math.floor(g / slots);
      if (moveOffset > 1) {
        // Tab was backgrounded; wait for visual tick to catch up & reanchor
        break;
      }
      const meta = (moveOffset === 0) ? curMeta : (moveOffset === 1 ? nextMeta : null);

      this.scheduledUpTo = g;
      if (!meta) break;
      if (slotTime < now - 0.03) continue; // skip stale slots after tab switch

      const k = ((g % slots) + slots) % slots;
      // Map 8th-note k (0..7 for half-bar, 0..15 for full 8-beat bar) to continuous 64-slot (32-beat, 4-bar) Salsa cycle:
      // Bar 1 (pb=0): 123 -> [63,0..6] (8&,1..4), 567 -> [7..14] (4&,5..8), full 8-beat -> [63,0..14] (8&,1..8)
      const baseSlot64 = (meta.beat === 1) ? ((meta.phraseBar * 16 + 63) % 64) : (meta.phraseBar * 16 + 7);
      const slot64 = (baseSlot64 + k) % 64;

      const effInst = getEffectiveInstruments();
      for (const [inst, enabled] of Object.entries(effInst)) {
        if (!enabled) continue;
        const hits = getHitsForSlot(inst, slot64, state.claveDir, eighthDur);
        if (!hits) continue;
        const mix = INST_MIX[inst] || 0.7;
        let flashed = false;
        for (const h of hits) {
          this.triggerSample(h.sample, slotTime, h.gain * mix, h.rate || 1.0, h.dur || null, h);
          if (h.accent && !flashed) {
            this.flashLed(inst, slotTime);
            flashed = true;
          }
        }
      }
    }
  },

  startScheduler() {
    if (this.timerId) return;
    this.timerId = setInterval(() => this.scheduleAhead(), 25);
  },

  stopScheduler() {
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  },

  syncTransport() {
    if (state.playing3d && getActiveTransition()) {
      if (state.rhythmEnabled) {
        if (this.loaded && this.ctx) {
          if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
          this.reanchor(state.u3d);
          this.startScheduler();
        } else {
          this.reanchor(state.u3d, false);
          this.ensureLoaded();
        }
      } else {
        this.stopScheduler();
        this.reanchor(state.u3d, false);
      }
    } else {
      this.stopScheduler();
    }
  },
};

function updateRhythmUI() {
  const effInst = getEffectiveInstruments();
  const isMuted = !state.rhythmEnabled || state.rhythmVol <= 0.001;

  const muteBtn = document.getElementById('btn-mute-toggle');
  if (muteBtn) {
    muteBtn.textContent = isMuted ? '🔇' : '🔊';
    muteBtn.title = isMuted ? 'Unmute Salsa Band' : 'Mute Salsa Band';
    muteBtn.style.opacity = isMuted ? '0.72' : '1';
  }

  document.querySelectorAll('[data-inst]').forEach(btn => {
    const inst = btn.dataset.inst;
    const on = Boolean(effInst[inst]);
    btn.disabled = false;
    btn.classList.toggle('is-on', on);
    btn.style.cursor = 'pointer';
    if (on) {
      btn.style.borderColor = isMuted ? 'var(--border)' : 'var(--primary)';
      btn.style.background = isMuted
        ? 'var(--card)'
        : 'color-mix(in srgb, var(--primary) 16%, var(--card))';
      btn.style.color = 'var(--foreground)';
      btn.style.opacity = isMuted ? '0.75' : '1';
    } else {
      btn.style.borderColor = 'var(--border)';
      btn.style.background = 'var(--background)';
      btn.style.color = 'var(--muted-foreground)';
      btn.style.opacity = '0.68';
    }
  });

  // Sync preset dropdown (freely editable in all modes)
  const presetSel = document.getElementById('rhythm-preset');
  if (presetSel) {
    presetSel.disabled = false;
    presetSel.style.opacity = '1';
    presetSel.style.cursor = 'pointer';
    let matched = 'custom';
    for (const [pid, pmap] of Object.entries(RHYTHM_PRESETS)) {
      if (Object.keys(pmap).every(k => Boolean(effInst[k]) === pmap[k])) {
        matched = pid;
        break;
      }
    }
    presetSel.value = matched;
  }

  const volSlider = document.getElementById('rhythm-vol');
  const volLabel = document.getElementById('rhythm-vol-label');
  const volPct = Math.round(state.rhythmVol * 100);
  if (volSlider) {
    if (Number(volSlider.value) !== volPct) volSlider.value = String(volPct);
    volSlider.style.opacity = isMuted ? '0.5' : '1';
  }
  if (volLabel) {
    volLabel.textContent = isMuted ? 'Mute' : `${volPct}%`;
  }

  const statusEl = document.getElementById('rhythm-status');
  if (statusEl) {
    if (rhythm.loadError) {
      statusEl.textContent = rhythm.loadError;
      statusEl.style.color = '#ef4444';
    } else {
      statusEl.textContent = 'FluidR3 GM · MIT';
      statusEl.style.color = '';
    }
  }
}

function setBpmUI(bpm) {
  rhythm.onBpmChange(bpm);
  const slider = document.getElementById('bpm-slider');
  const label = document.getElementById('bpm-label');
  const preset = document.getElementById('bpm-preset');
  if (slider) slider.value = String(state.bpm);
  if (label) label.textContent = String(state.bpm);
  if (preset) {
    const matchOpt = Array.from(preset.options).find(o => Number(o.value) === state.bpm);
    if (matchOpt) preset.value = matchOpt.value;
  }
}

async function setRhythmEnabled(enabled) {
  state.rhythmEnabled = Boolean(enabled);
  updateRhythmUI();
  if (state.rhythmEnabled) {
    const ok = await rhythm.ensureLoaded();
    if (ok && state.playing3d && getActiveTransition()) {
      rhythm.reanchor(state.u3d, false);
      rhythm.startScheduler();
    }
  } else {
    rhythm.stopScheduler();
    if (state.playing3d) rhythm.reanchor(state.u3d, false);
  }
}

function syncPlayBtn() {
  document.getElementById('btn-3d-play').textContent = state.playing3d ? '⏸ Pause' : '▶ Play';
  rhythm.syncTransport();
  updateRhythmUI();
}

function refreshAll() {
  hoverTip.style.display = 'none';
  renderPoseControlBar();
  renderStageCmdPanel();
  syncPanelsUI();
  renderGraph();
  renderInspector();
  render3D();
  updateRhythmUI();
}

// Orbit / 1st-Person Look & Zoom on 3D Canvas
let dragging3d = false, lastX = 0, lastY = 0;
stageCanvas.addEventListener('pointerdown', (e) => { dragging3d = true; lastX = e.clientX; lastY = e.clientY; stageCanvas.setPointerCapture(e.pointerId); });
stageCanvas.addEventListener('pointermove', (e) => {
  if (!dragging3d) return;
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  if (cam.mode === 'leader_fpv') {
    cam.fpvYawOff = clamp(cam.fpvYawOff - dx * 0.006, -1.65, 1.65);
    cam.fpvPitchOff = clamp(cam.fpvPitchOff + dy * 0.005, -1.18, 0.72);
  } else {
    cam.yaw -= dx * 0.009;
    cam.pitch = clamp(cam.pitch + dy * 0.008, 0.05, 1.48);
  }
  lastX = e.clientX; lastY = e.clientY;
  render3D();
});
stageCanvas.addEventListener('pointerup', () => { dragging3d = false; });
stageCanvas.addEventListener('dblclick', () => {
  if (cam.mode === 'leader_fpv') {
    cam.fpvYawOff = 0; cam.fpvPitchOff = -0.55; cam.fpvFovScale = 0.45;
    render3D();
  }
});
stageCanvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (cam.mode === 'leader_fpv') {
    cam.fpvFovScale = clamp(cam.fpvFovScale - e.deltaY * 0.0005, 0.26, 1.05);
  } else {
    cam.dist = clamp(cam.dist + e.deltaY * 0.003, 2.0, 6.8);
  }
  render3D();
}, { passive: false });

// Animation Loop (Audio-Clock Master when Band is ON; BPM-synced: dur = 240 / bpm per half-bar)
function tick() {
  const tr = getActiveTransition();
  if (state.playing3d && tr) {
    const dur = rhythm.activeDur();
    const slots = rhythm.activeSlots();
    const now = rhythm.nowSec();
    const rawU = rhythm.anchorU + Math.max(0, now - rhythm.anchorTime) / dur;

    if (rawU >= 1.0) {
      const remU = rawU >= 2.0 ? (rawU % 1.0) : (rawU - 1.0);
      const wrapAdvance = () => {
        if (rawU >= 2.0) {
          rhythm.reanchor(remU, false);
        } else {
          rhythm.anchorTime += dur;
          rhythm.anchorU = 0;
          rhythm.scheduledUpTo -= slots;
        }
        state.u3d = clamp(remU, 0, 0.999);
      };

      if (state.mode3d === 'combo' && state.comboPlaying) {
        const c = GRAPH_DATA.combos[state.activeComboId];
        if (state.comboStepIdx + 1 < c.steps.length) {
          wrapAdvance();
          stepCombo(1, true);
        } else if (state.loop3d) {
          wrapAdvance();
          stepCombo(-state.comboStepIdx, true);
        } else {
          state.u3d = 1; state.playing3d = false; state.comboPlaying = false; syncPlayBtn();
        }
      } else if (state.loop3d) {
        rhythm.loopPhraseBar = (rhythm.loopPhraseBar + 1) % 4;
        wrapAdvance();
      } else {
        state.u3d = 1; state.playing3d = false; syncPlayBtn();
      }
    } else {
      state.u3d = clamp(rawU, 0, 0.9999);
    }

    document.getElementById('scrub-3d').value = Math.round(state.u3d * 100);
    render3D();
  }
  requestAnimationFrame(tick);
}

// Init UI Controls & Global Search
function initUI() {
  initNodePositions();

  // Populate Combo select (Combo 1, Combo 2, ...)
  const cSel = document.getElementById('combo-select');
  Object.entries(GRAPH_DATA.combos).forEach(([cid, c], idx) => {
    const opt = document.createElement('option');
    opt.value = cid;
    opt.textContent = `Combo ${idx + 1} (${c.steps.length} moves)`;
    cSel.appendChild(opt);
  });
  cSel.addEventListener('change', (e) => selectCombo(e.target.value, false));
  document.getElementById('btn-play-combo').addEventListener('click', () => {
    const cid = cSel.value || Object.keys(GRAPH_DATA.combos)[0];
    cSel.value = cid;
    selectCombo(cid, true);
  });
  document.getElementById('btn-prev-step').addEventListener('click', () => stepCombo(-1));
  document.getElementById('btn-next-step').addEventListener('click', () => stepCombo(1));

  // Populate Family filter (inside State Transition Graph header)
  const fSel = document.getElementById('family-filter');
  for (const [fid, fdef] of Object.entries(GRAPH_DATA.families)) {
    const opt = document.createElement('option');
    opt.value = fid; opt.textContent = fdef.name;
    fSel.appendChild(opt);
  }
  fSel.addEventListener('change', (e) => { state.familyFilter = e.target.value; renderGraph(); });

  // Floating HUD panel toggles & mutual exclusion (Pose, Moves, Graph, Detail all independent)
  document.getElementById('btn-pose-collapse')?.addEventListener('click', () => setPoseOpen(false));
  document.getElementById('btn-pose-expand')?.addEventListener('click', () => setPoseOpen(true));
  document.getElementById('btn-move-expand')?.addEventListener('click', () => setMoveOpen(true));
  document.getElementById('btn-graph-toggle')?.addEventListener('click', () => setGraphOpen(true));
  document.getElementById('btn-graph-collapse')?.addEventListener('click', () => setGraphOpen(false));
  document.getElementById('btn-detail-toggle')?.addEventListener('click', () => setDetailOpen(!state.uiPanels.detailOpen));
  document.getElementById('btn-detail-collapse')?.addEventListener('click', () => setDetailOpen(false));

  // State Transition Graph bottom-left drag-to-resize (anchored top-right; double-click resets)
  const graphResizeHandle = document.getElementById('graph-resize-handle');
  const graphCardEl = document.getElementById('graph-card');
  if (graphResizeHandle && graphCardEl) {
    let resizingGraph = false, gStartX = 0, gStartY = 0, gStartW = 0, gStartH = 0;
    graphResizeHandle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = graphCardEl.getBoundingClientRect();
      resizingGraph = true;
      gStartX = e.clientX;
      gStartY = e.clientY;
      gStartW = rect.width || 380;
      gStartH = rect.height || 260;
      graphResizeHandle.setPointerCapture?.(e.pointerId);
    });
    graphResizeHandle.addEventListener('pointermove', (e) => {
      if (!resizingGraph) return;
      const dx = e.clientX - gStartX;
      const dy = e.clientY - gStartY;
      // Pulling bottom-left corner left (dx < 0) widens; pulling down (dy > 0) heightens
      state.uiPanels.graphWidth = gStartW - dx;
      state.uiPanels.graphHeight = gStartH + dy;
      syncPanelsUI({ renderCanvas: true });
    });
    const endGraphResize = () => { resizingGraph = false; };
    graphResizeHandle.addEventListener('pointerup', endGraphResize);
    graphResizeHandle.addEventListener('pointercancel', endGraphResize);
    graphResizeHandle.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      state.uiPanels.graphWidth = null;
      state.uiPanels.graphHeight = null;
      syncPanelsUI({ renderCanvas: true });
    });
  }

  // About CJS MH Modal (triggered from top-right About button or bottom-right FluidR3 GM link)
  document.getElementById('btn-about')?.addEventListener('click', openAboutModal);
  document.getElementById('rhythm-status')?.addEventListener('click', openAboutModal);
  document.getElementById('btn-about-close')?.addEventListener('click', closeAboutModal);
  const aboutModal = document.getElementById('about-modal');
  aboutModal?.addEventListener('click', (e) => { if (e.target === aboutModal) closeAboutModal(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAboutModal();
      closePopover();
    }
  });

  // Camera buttons & optional ZMP balance toggle
  document.querySelectorAll('.cam-btn').forEach(btn => btn.addEventListener('click', () => setCamPreset(btn.dataset.cam)));
  document.getElementById('btn-zmp-toggle')?.addEventListener('click', () => {
    state.showZmp = !state.showZmp;
    syncZmpUI();
    render3D();
  });
  syncCamUI();
  syncZmpUI();

  // Playback controls
  document.getElementById('btn-3d-play').addEventListener('click', () => {
    if (!getActiveTransition()) {
      const avail = Object.keys(GRAPH_DATA.moves).filter(mid => checkMovePrecondition(GRAPH_DATA.moves[mid], state.curState).ok);
      if (avail.length) openPreviewForMove(avail[0]);
      return;
    }
    state.playing3d = !state.playing3d;
    if (state.mode3d === 'combo') state.comboPlaying = state.playing3d;
    if (state.playing3d && state.u3d >= 0.99) state.u3d = 0;
    syncPlayBtn();
  });
  document.getElementById('scrub-3d').addEventListener('input', (e) => {
    state.playing3d = false; state.comboPlaying = false;
    state.u3d = Number(e.target.value) / 100;
    syncPlayBtn(); render3D();
  });
  document.getElementById('bpm-slider').addEventListener('input', (e) => setBpmUI(Number(e.target.value)));
  document.getElementById('bpm-preset').addEventListener('change', (e) => setBpmUI(Number(e.target.value)));
  document.getElementById('chk-loop').addEventListener('change', (e) => { state.loop3d = e.target.checked; });

  // Salsa Rhythm Machine controls (All 11 instruments & presets unlocked in every mode)
  document.getElementById('btn-mute-toggle')?.addEventListener('click', async () => {
    const isMuted = !state.rhythmEnabled || state.rhythmVol <= 0.001;
    if (isMuted) {
      const restoreVol = state.lastNonZeroVol > 0.01 ? state.lastNonZeroVol : 0.30;
      rhythm.setVolume(restoreVol);
      await setRhythmEnabled(true);
    } else {
      if (state.rhythmVol > 0.01) state.lastNonZeroVol = state.rhythmVol;
      await setRhythmEnabled(false);
    }
  });
  document.querySelectorAll('[data-inst]').forEach(btn => btn.addEventListener('click', async () => {
    const inst = btn.dataset.inst;
    const targetMap = getEffectiveInstruments();
    const nextOn = !targetMap[inst];
    targetMap[inst] = nextOn;
    if (nextOn && (!state.rhythmEnabled || state.rhythmVol <= 0.001)) {
      if (state.rhythmVol <= 0.001) rhythm.setVolume(state.lastNonZeroVol > 0.01 ? state.lastNonZeroVol : 0.30);
      await setRhythmEnabled(true);
    } else {
      updateRhythmUI();
    }
    if (nextOn && !state.playing3d) {
      const ok = await rhythm.ensureLoaded();
      if (ok) rhythm.previewInstrument(inst);
    }
  }));
  document.getElementById('rhythm-preset').addEventListener('change', async (e) => {
    const pmap = RHYTHM_PRESETS[e.target.value];
    if (!pmap) return;
    Object.assign(getEffectiveInstruments(), pmap);
    if (!state.rhythmEnabled || state.rhythmVol <= 0.001) {
      if (state.rhythmVol <= 0.001) rhythm.setVolume(state.lastNonZeroVol > 0.01 ? state.lastNonZeroVol : 0.30);
      await setRhythmEnabled(true);
    } else {
      updateRhythmUI();
    }
  });
  document.getElementById('rhythm-vol').addEventListener('input', (e) => {
    const pct = Number(e.target.value);
    const v = pct / 100;
    rhythm.setVolume(v);
    if (v > 0.001) {
      state.lastNonZeroVol = v;
      if (!state.rhythmEnabled) {
        setRhythmEnabled(true);
        return;
      }
    } else if (state.rhythmEnabled) {
      setRhythmEnabled(false);
      return;
    }
    updateRhythmUI();
  });
  // Preload & unlock Web Audio on the very first user gesture since Band is ON by default
  const unlockAudioOnce = () => {
    if (state.rhythmEnabled && !rhythm.loaded) rhythm.ensureLoaded();
    document.removeEventListener('pointerdown', unlockAudioOnce);
    document.removeEventListener('keydown', unlockAudioOnce);
  };
  document.addEventListener('pointerdown', unlockAudioOnce, { passive: true });
  document.addEventListener('keydown', unlockAudioOnce, { passive: true });
  setBpmUI(state.bpm);
  updateRhythmUI();

  // Graph beat switcher (123 / 567) + zoom/reset + canvas focus clear
  document.querySelectorAll('#graph-beat-toggle [data-graph-beat]').forEach(btn => {
    btn.addEventListener('click', () => {
      const b = Number(btn.dataset.graphBeat);
      state.graphBeat = b;
      closePopover();
      if (!state.activeComboId) {
        const cur = state.curState;
        let sp = cur.stance_prep;
        if (!checkStanceCompatibility(sp, cur.position, cur.hands, b).ok) {
          sp = Object.keys(GRAPH_DATA.stance_preps).find(s => checkStanceCompatibility(s, cur.position, cur.hands, b).ok) || 'neutral';
        }
        setCurState({ ...cur, stance_prep: sp, beat: b });
      } else {
        renderGraph();
      }
    });
  });
  document.getElementById('btn-zoom-in').addEventListener('click', () => { state.view.scale = clamp(state.view.scale * 1.18, 0.5, 2.2); renderGraph(); });
  document.getElementById('btn-zoom-out').addEventListener('click', () => { state.view.scale = clamp(state.view.scale / 1.18, 0.5, 2.2); renderGraph(); });
  document.getElementById('btn-reset-view').addEventListener('click', () => { state.view = { x: 0, y: 0, scale: 1 }; state.graphFocusPos = null; closePopover(); renderGraph(); });
  document.getElementById('graph-svg').addEventListener('click', () => {
    closePopover();
    if (state.graphFocusPos) {
      state.graphFocusPos = null;
      renderGraph();
    }
  });

  // Global Search
  const searchInput = document.getElementById('global-search');
  const searchDrop = document.getElementById('search-results');
  const searchItems = [];
  for (const [hid, hdef] of Object.entries(GRAPH_DATA.hands)) {
    searchItems.push({
      kind: 'hand', id: hid, pos: hdef.positions[0],
      title: `${hid}`, sub: `${hdef.label} · ${hdef.positions.join('/')}`, badge: 'Hand', badgeCol: '#f59e0b',
      haystack: `${hid} ${hdef.short || ''} ${hdef.label} ${hdef.pairing} ${hdef.group} ${hdef.positions.join(' ')}`.toLowerCase(),
    });
  }
  for (const [sid, sdef] of Object.entries(GRAPH_DATA.stance_preps)) {
    searchItems.push({
      kind: 'stance', id: sid,
      title: sdef.label, sub: sdef.description, badge: 'Stance', badgeCol: '#10b981',
      haystack: `${sid} ${sdef.label} ${sdef.description} stance prep`.toLowerCase(),
    });
  }
  for (const [mid, m] of Object.entries(GRAPH_DATA.moves)) {
    const fam = GRAPH_DATA.families[m.family];
    searchItems.push({
      kind: 'move', id: mid,
      title: m.full_name, sub: `${fam.name} · ${m.precondition.beats.map(b=>b===1?'123':'567').join('/')}`, badge: m.precondition.beats.includes(1) ? '123' : '567',
      badgeCol: m.precondition.beats.includes(1) ? 'var(--warning)' : 'var(--primary)',
      haystack: `${mid} ${m.name} ${m.full_name} ${m.family} ${fam.name} ${m.motion.style} ${m.description} ${(m.precondition.hands||[]).join(' ')} ${(m.precondition.stances||[]).join(' ')}`.toLowerCase(),
    });
  }

  searchInput.addEventListener('input', () => {
    const q = searchInput.value.trim().toLowerCase();
    if (!q) { searchDrop.classList.add('hidden'); return; }
    const hits = searchItems.filter(it => it.haystack.includes(q)).slice(0, 14);
    if (!hits.length) {
      searchDrop.innerHTML = `<div class="px-3 py-2 text-xs text-[var(--muted-foreground)]">No matches for "${escapeHtml(q)}"</div>`;
    } else {
      searchDrop.innerHTML = hits.map((it, idx) => `
        <button data-sidx="${idx}" class="w-full text-left px-3 py-2 hover:bg-[var(--background)] flex items-center justify-between gap-2 cursor-pointer">
          <div class="min-w-0">
            <div class="text-xs font-medium truncate">${escapeHtml(it.title)}</div>
            <div class="text-[10.5px] text-[var(--muted-foreground)] truncate">${escapeHtml(it.sub)}</div>
          </div>
          <span class="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold shrink-0" style="background:${it.badgeCol};color:#fff">${it.badge}</span>
        </button>`).join('');
      searchDrop.querySelectorAll('[data-sidx]').forEach(btn => btn.addEventListener('click', () => {
        const it = hits[Number(btn.dataset.sidx)];
        searchInput.value = ''; searchDrop.classList.add('hidden');
        if (it.kind === 'move') {
          const { startSt, endSt } = buildCanonicalStateForMove(it.id);
          exitComboToEdge(it.id, startSt, endSt);
        } else if (it.kind === 'hand') {
          const hdef = GRAPH_DATA.hands[it.id];
          const hi = hdef.default_high ?? 'none';
          let sp = hdef.default_stance || 'neutral';
          if (!checkStanceCompatibility(sp, it.pos, it.id, 1).ok) {
            sp = Object.keys(GRAPH_DATA.stance_preps).find(s => checkStanceCompatibility(s, it.pos, it.id, 1).ok) || 'neutral';
          }
          setCurState({ position: it.pos, hands: it.id, hand_high: hi, stance_prep: sp, beat: 1 });
        } else if (it.kind === 'stance') {
          const sdef = GRAPH_DATA.stance_preps[it.id];
          const compHand = sdef.compatible_hands.includes('any') ? 'LR+RL' : sdef.compatible_hands[0];
          const pos = GRAPH_DATA.hands[compHand].positions[0];
          const hi = GRAPH_DATA.hands[compHand]?.default_high ?? 'none';
          setCurState({ position: pos, hands: compHand, hand_high: hi, stance_prep: it.id, beat: sdef.allowed_beats[0] });
        }
      }));
    }
    searchDrop.classList.remove('hidden');
  });
  document.addEventListener('click', (e) => {
    if (!document.getElementById('global-search-wrap').contains(e.target)) searchDrop.classList.add('hidden');
  });

  window.addEventListener('resize', () => {
    syncPanelsUI({ renderCanvas: true });
  });
  refreshAll();
  requestAnimationFrame(tick);
}

initUI();
