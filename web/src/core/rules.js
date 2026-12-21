// ============================================================
// 1. LABELS, ORTHOGONAL STATE RULES & PRECONDITION ENGINE
// ============================================================
const ANCHOR_EN = {
  'L.L_hand': 'L Left Hand', 'L.R_hand': 'L Right Hand', 'F.L_hand': 'F Left Hand', 'F.R_hand': 'F Right Hand',
  'L.L_shoulder_front': 'L Left Shoulder (Front)', 'L.L_shoulder_back': 'L Left Shoulder (Back)',
  'L.R_shoulder_front': 'L Right Shoulder (Front)', 'L.R_shoulder_back': 'L Right Shoulder (Back)',
  'F.L_shoulder_front': 'F Left Shoulder (Front)', 'F.L_shoulder_back': 'F Left Shoulder (Back)',
  'F.R_shoulder_front': 'F Right Shoulder (Front)', 'F.R_shoulder_back': 'F Right Shoulder (Back)',
  'L.L_upper_back': 'L Upper Back (Left)', 'L.R_upper_back': 'L Upper Back (Right)', 'L.C_upper_back': 'L Upper Back (Center)',
  'F.L_upper_back': 'F Upper Back (Left)', 'F.R_upper_back': 'F Upper Back (Right)', 'F.C_upper_back': 'F Upper Back (Center)',
  'F.L_lower_back': 'F Lower Back (Left)', 'F.R_lower_back': 'F Lower Back (Right)', 'F.C_lower_back': 'F Lower Back (Center)',
  'F.L_waist_front': 'F Left Waist (Front)', 'F.L_waist_back': 'F Left Waist (Back)',
  'F.R_waist_front': 'F Right Waist (Front)', 'F.R_waist_back': 'F Right Waist (Hammerlock)',
  'L.L_waist_front': 'L Left Waist (Front)', 'L.L_waist_back': 'L Left Waist (Back)',
  'L.R_waist_front': 'L Right Waist (Front)', 'L.R_waist_back': 'L Right Waist (Back)',
  'L.neck_back': 'L Back of Neck', 'L.head_above': 'Above L Head',
  'F.neck_back': 'F Back of Neck', 'F.head_above': 'Above F Head',
  'free_low': 'Free (Low)', 'free_mid': 'Free (Chest)', 'free_high': 'Free (High)',
  'between_low': 'Between (Low)', 'between_mid': 'Between (Mid)', 'between_high': 'Between (High)',
};
const GRIP_EN = {
  L_under_F: 'Standard Hook (L under F)',
  L_over_F: 'L over F',
  handshake: 'Handshake',
  palm_to_palm: 'Palm-to-Palm',
  L_holds_F_wrist: 'Wrist Hold',
  reverse_thumb: 'Reverse Thumb',
};
const CROSS_EN = {
  none: 'Uncrossed',
  L_R_over_L_L: 'Crossed (R over L)',
  L_L_over_L_R: 'Crossed (L over R)',
};

function shortHand(hid) {
  return GRAPH_DATA.hands[hid]?.short || hid;
}
function hasHighSide(hi, side) {
  return hi === side || hi === 'LR';
}
function makeHighStr(lOn, rOn) {
  if (lOn && rOn) return 'LR';
  if (lOn) return 'L';
  if (rOn) return 'R';
  return 'none';
}
function toggleHighSide(hi, side) {
  const l = hasHighSide(hi, 'L');
  const r = hasHighSide(hi, 'R');
  return side === 'L' ? makeHighStr(!l, r) : makeHighStr(l, !r);
}
function validHighsForHand(hid) {
  const r = GRAPH_DATA.hands[hid]?.raisable || [];
  const hasL = r.includes('L'), hasR = r.includes('R');
  const out = ['none'];
  if (hasL) out.push('L');
  if (hasR) out.push('R');
  if (hasL && hasR) out.push('LR');
  return out;
}
function clampHighForHand(hid, hi) {
  const r = GRAPH_DATA.hands[hid]?.raisable || [];
  const l = hasHighSide(hi, 'L') && r.includes('L');
  const rr = hasHighSide(hi, 'R') && r.includes('R');
  return makeHighStr(l, rr);
}
function fmtHighTag(hi) {
  if (!hi || hi === 'none') return '';
  return ` ↑${hi}`;
}
function fmtHandHigh(hid, hi) {
  return `${shortHand(hid)}${fmtHighTag(hi)}`;
}
function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const state = {
  // Active 5D Orthogonal State = (position, hands, hand_high, stance_prep, beat)
  curState: { position: 'open', hands: 'LR+RL', hand_high: 'none', stance_prep: 'neutral', beat: 1 },
  mode3d: 'node',            // 'node' | 'edge' | 'combo'
  // Floating 2-column Skill Picker state (in 'node' mode)
  expandedFamilyId: null,    // Accordion expanded family in Panel 1
  selectedFamilyId: null,    // Active family for Panel 2
  previewMoveId: null,       // Active move ID being previewed from curState
  previewLeader567: null,    // Chosen 567 Leader Action move ID for composite 8-beat moves
  previewEndPos: null,       // Chosen End Position in Panel 2
  previewEndHand: null,      // Chosen End Hand in Panel 2
  previewEndHigh: 'none',    // Chosen End Hand High flag in Panel 2
  previewEndPrep: null,      // Chosen End Stance in Panel 2
  // Single Edge inspection mode
  edgeMoveId: null,
  edgeLeader567: null,
  edgeStartState: null,
  edgeEndState: null,
  // Combo mode
  activeComboId: '',
  comboStepIdx: -1,
  comboPlaying: false,
  // Filters & 3D playback
  familyFilter: '',
  u3d: 0,
  playing3d: false,
  bpm: 100,
  loop3d: true,
  slotFlipped: false,
  showZmp: false,
  // Salsa Rhythm Machine (Default ON at 30%; Move: Claves+Congas+Mic, Combo: Full Band — both freely editable!)
  rhythmEnabled: true,
  rhythmVol: 0.30,
  lastNonZeroVol: 0.30,
  claveDir: '2-3',
  moveInstruments: {
    claves: true,
    congas: true,
    mic: true,
    campana: false,
    bongos: false,
    timbales: false,
    guiro: false,
    maracas: false,
    bass: false,
    piano: false,
    sax: false,
  },
  instruments: {
    claves: true,
    congas: true,
    mic: true,
    campana: false,
    bongos: false,
    timbales: false,
    guiro: false,
    maracas: false,
    bass: true,
    piano: true,
    sax: true,
  },
  // Floating HUD Panels (Pose, Moves & Graph open by default on wide screens; Detail closed until toggled or Play Combo)
  uiPanels: {
    poseOpen: true,
    moveOpen: true,
    graphOpen: typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
    detailOpen: false,
    graphWidth: null,
    graphHeight: null,
  },
  // 2D Graph
  graphBeat: 1,
  graphFocusPos: null,
  view: { x: 0, y: 0, scale: 1 },
  nodePos: {},
  popover: null,
  corridorAnchors: {},
};

// --- Orthogonal Rule Evaluators (mirroring scripts/validate.py exactly) ---
function checkStanceCompatibility(stanceId, posId, handId, beat) {
  const sdef = GRAPH_DATA.stance_preps[stanceId];
  if (!sdef) return { ok: false, reason: `Unknown stance: ${stanceId}` };
  const allowedBeats = sdef.allowed_beats || [1, 5];
  if (!allowedBeats.includes(beat)) {
    return { ok: false, reason: `${sdef.label} is only available on Beat ${allowedBeats.join('/')} (567 prep), not Beat ${beat}.` };
  }
  const compPos = sdef.compatible_positions || ['any'];
  if (!compPos.includes('any') && !compPos.includes(posId)) {
    const pNames = compPos.map(p => GRAPH_DATA.positions[p]?.name || p).join(' / ');
    return { ok: false, reason: `${sdef.label} is only available in ${pNames}.` };
  }
  const comp = sdef.compatible_hands || ['any'];
  if (!comp.includes('any') && !comp.includes(handId)) {
    return { ok: false, reason: `${sdef.label} requires hand ${comp.map(shortHand).join(' / ')}.` };
  }
  const incomp = sdef.incompatible_hands || [];
  if (incomp.includes(handId)) {
    return { ok: false, reason: `${sdef.label} is not compatible with "${shortHand(handId)}".` };
  }
  return { ok: true, reason: '' };
}

function getHandsForPosition(posId) {
  return Object.keys(GRAPH_DATA.hands).filter(hid => (GRAPH_DATA.hands[hid].positions || []).includes(posId));
}

function checkMovePrecondition(move, st) {
  const pre = move.precondition || {};
  const missing = [];
  if (!(pre.positions || []).includes(st.position)) {
    const names = (pre.positions || []).map(p => GRAPH_DATA.positions[p]?.name || p).join(' or ');
    missing.push(`Position must be ${names} (currently ${GRAPH_DATA.positions[st.position]?.name || st.position})`);
  }
  if (!(pre.beats || []).includes(st.beat)) {
    const bLbl = (pre.beats || []).map(b => `Beat ${b} (${b === 1 ? '123' : '567'})`).join(' / ');
    missing.push(`Requires ${bLbl} (currently Beat ${st.beat})`);
  }
  const reqHands = pre.hands || ['any'];
  if (!reqHands.includes('any') && !reqHands.includes(st.hands)) {
    const hList = reqHands.length <= 4 ? reqHands.map(shortHand).join(', ') : `${reqHands.slice(0, 3).map(shortHand).join(', ')}...`;
    missing.push(`Requires Hand: ${hList} (currently ${shortHand(st.hands)})`);
  }
  const reqHighs = pre.hand_high || ['any'];
  const curHigh = st.hand_high || 'none';
  if (!reqHighs.includes('any') && !reqHighs.includes(curHigh)) {
    const hiLabels = reqHighs.map(h => h === 'none' ? 'Normal' : `↑${h}`).join(' / ');
    missing.push(`Requires High: ${hiLabels} (currently ${curHigh === 'none' ? 'Normal' : '↑' + curHigh})`);
  }
  const reqStances = pre.stances || ['any'];
  if (!reqStances.includes('any') && !reqStances.includes(st.stance_prep)) {
    const sList = reqStances.map(s => GRAPH_DATA.stance_preps[s]?.label || s).join(' or ');
    missing.push(`Requires Stance: ${sList} (currently ${GRAPH_DATA.stance_preps[st.stance_prep]?.label || st.stance_prep})`);
  }
  return { ok: missing.length === 0, missing };
}

function getMoveEndBeat(move, startBeat) {
  const ep = move.end_pose || {};
  if (ep.beat_rule === 'flip') return startBeat === 1 ? 5 : 1;
  return Number(ep.beat);
}

function getMoveEndHandOptions(move, startState) {
  const ep = move.end_pose || {};
  const handsDef = GRAPH_DATA.hands;
  const options = []; // { position, hand, ok, reason, isDefault }
  let defaultPos = startState.position;
  let defaultHand = startState.hands;

  if (ep.hand_rule === 'same_pairing') {
    const pos = startState.position;
    const inPairing = handsDef[startState.hands]?.pairing;
    defaultPos = pos;
    defaultHand = startState.hands;
    for (const hid of getHandsForPosition(pos)) {
      const same = handsDef[hid].pairing === inPairing;
      options.push({
        position: pos,
        hand: hid,
        ok: same,
        reason: same ? '' : `Different grip pairing (${handsDef[hid].pairing} ≠ ${inPairing}) — use Hand Switch instead.`,
        isDefault: hid === defaultHand,
      });
    }
    return { options, defaultPos, defaultHand };
  }

  if (ep.hand_rule === 'diff_pairing') {
    const pos = startState.position;
    const inPairing = handsDef[startState.hands]?.pairing;
    defaultPos = pos;
    const valid = getHandsForPosition(pos).filter(hid => handsDef[hid].pairing !== inPairing);
    defaultHand = valid.includes('LR+RL') ? 'LR+RL' : (valid.includes('LR') ? 'LR' : (valid[0] || startState.hands));
    for (const hid of getHandsForPosition(pos)) {
      const ok = handsDef[hid].pairing !== inPairing;
      const reason = ok ? '' : `Same grip pairing (${inPairing}) — use Basic to adjust hand height.`;
      options.push({ position: pos, hand: hid, ok, reason, isDefault: hid === defaultHand });
    }
    return { options, defaultPos, defaultHand };
  }

  if (ep.hand_rule === 'open_keep_default') {
    const pos = startState.position;
    defaultPos = pos;
    const valid = getHandsForPosition(pos);
    defaultHand = valid.includes(startState.hands) ? startState.hands : (valid.includes('LR+RL') ? 'LR+RL' : (valid[0] || startState.hands));
    for (const hid of valid) {
      options.push({ position: pos, hand: hid, ok: true, reason: '', isDefault: hid === defaultHand });
    }
    return { options, defaultPos, defaultHand };
  }

  if (ep.hand_rule === 'cbl_to_open_rule') {
    defaultPos = 'open';
    const validOpen = getHandsForPosition('open');
    if (startState.position === 'closed') {
      const allowSet = new Set(['LR', 'LR+RL', 'RL']);
      defaultHand = 'LR';
      for (const hid of validOpen) {
        const ok = allowSet.has(hid);
        options.push({
          position: 'open',
          hand: hid,
          ok,
          reason: ok ? '' : `From Closed Frame, CBL to Open naturally finishes in LR, Both, or RL (switch to ${shortHand(hid)} on 567).`,
          isDefault: hid === defaultHand,
        });
      }
      return { options, defaultPos, defaultHand };
    }
    defaultHand = validOpen.includes(startState.hands) ? startState.hands : (validOpen.includes('LR+RL') ? 'LR+RL' : (validOpen[0] || startState.hands));
    for (const hid of validOpen) {
      options.push({ position: 'open', hand: hid, ok: true, reason: '', isDefault: hid === defaultHand });
    }
    return { options, defaultPos, defaultHand };
  }

  if (ep.hand_rule === 'f_rt_R_standard' || ep.hand_rule === 'f_rt_L_standard' || ep.hand_rule === 'f_lt_R_standard' || ep.hand_rule === 'f_lt_L_standard') {
    const pos = startState.position;
    defaultPos = pos;
    const ruleMaps = {
      f_rt_R_standard: {
        'RL':    { allow: ['RL', 'LR+RL'],       def: 'RL' },
        'LR+RL': { allow: ['LR+RL', 'RL'],       def: 'LR+RL' },
        'RR':    { allow: ['RR'],                def: 'RR' },
        'RR/LL': { allow: ['LL/RR', 'LL', 'RR'], def: 'LL/RR' },
      },
      f_rt_L_standard: {
        'LR':    { allow: ['LR', 'LR+RL'], def: 'LR' },
        'LR+RL': { allow: ['LR+RL', 'LR'], def: 'LR+RL' },
        'LL':    { allow: ['LL', 'LL/RR'], def: 'LL' },
      },
      f_lt_R_standard: {
        'RL':    { allow: ['RL', 'LR+RL'], def: 'RL' },
        'LR+RL': { allow: ['LR+RL', 'RL'], def: 'LR+RL' },
      },
      f_lt_L_standard: {
        'LR+RL': { allow: ['LR', 'LR+RL'], def: 'LR' },
      },
    };
    const fTurnMap = ruleMaps[ep.hand_rule];
    const cfg = fTurnMap[startState.hands] || { allow: [startState.hands], def: startState.hands };
    const allowSet = new Set(cfg.allow);
    defaultHand = cfg.def;
    for (const hid of getHandsForPosition(pos)) {
      const ok = allowSet.has(hid);
      let reason = '';
      if (!ok) {
        if (ep.hand_rule === 'f_rt_R_standard' && hid === 'LL/RR' && startState.hands === 'RR') {
          reason = 'Use the Early Catch L-L variant to finish in Crossed LL/RR.';
        } else {
          reason = `Not a natural finish from ${shortHand(startState.hands)} (do full hand switch on 567).`;
        }
      }
      options.push({ position: pos, hand: hid, ok, reason, isDefault: hid === defaultHand });
    }
    return { options, defaultPos, defaultHand };
  }

  // Explicit targets list (supports multi-position targets like CBL -> open | closed!)
  const targets = ep.targets || [];
  defaultPos = ep.default_position || targets[0]?.position || startState.position;
  const defTarget = targets.find(t => t.position === defaultPos) || targets[0];
  defaultHand = defTarget?.default_hand || defTarget?.allow_hands?.[0] || '';

  const allowedPairs = new Set();
  for (const t of targets) {
    for (const hid of (t.allow_hands || [])) {
      allowedPairs.add(`${t.position}|${hid}`);
      options.push({
        position: t.position,
        hand: hid,
        ok: true,
        reason: '',
        isDefault: t.position === defaultPos && hid === defaultHand,
      });
    }
  }
  const targetPosSet = [...new Set(targets.map(t => t.position))];
  for (const pos of targetPosSet) {
    for (const hid of getHandsForPosition(pos)) {
      if (!allowedPairs.has(`${pos}|${hid}`)) {
        options.push({
          position: pos,
          hand: hid,
          ok: false,
          reason: `"${move.full_name}" cannot finish in ${GRAPH_DATA.positions[pos]?.name} [${shortHand(hid)}].`,
          isDefault: false,
        });
      }
    }
  }
  return { options, defaultPos, defaultHand };
}

function getMoveEndHighOptions(move, startState, endPos, endHand) {
  const phys = validHighsForHand(endHand);
  const ep = move.end_pose || {};
  const rule = ep.high_rule;
  let allowed = ['none'];
  let defaultHigh = 'none';

  if (rule === 'any_valid_keep_default') {
    allowed = phys;
    const inHi = startState.hand_high || 'none';
    defaultHigh = phys.includes(inHi) ? inHi : 'none';
  } else if (rule === 'any_valid') {
    allowed = phys;
    defaultHigh = 'none';
  } else if (rule === 'f_rt_R_standard') {
    const inHi = startState.hand_high || 'none';
    let cand, defHi;
    if (startState.hands === 'RR/LL' && endHand === 'LL/RR') {
      cand = ['none', 'L', 'LR']; defHi = 'none';
    } else if (startState.hands === 'RR/LL' && endHand === 'LL') {
      cand = ['none', 'L']; defHi = 'none';
    } else {
      cand = ['none', 'R'];
      defHi = (startState.hands === 'LR+RL' && hasHighSide(inHi, 'R') && endHand === 'LR+RL') ? 'R' : 'none';
    }
    allowed = cand.filter(h => phys.includes(h));
    if (!allowed.length) allowed = ['none'];
    defaultHigh = allowed.includes(defHi) ? defHi : allowed[0];
  } else if (rule === 'f_lt_R_standard') {
    allowed = ['none', 'R'].filter(h => phys.includes(h));
    if (!allowed.length) allowed = ['none'];
    defaultHigh = allowed.includes('none') ? 'none' : allowed[0];
  } else if (rule === 'f_rt_L_standard' || rule === 'f_lt_L_standard') {
    allowed = ['none', 'L'].filter(h => phys.includes(h));
    if (!allowed.length) allowed = ['none'];
    defaultHigh = allowed.includes('none') ? 'none' : allowed[0];
  } else {
    const target = (ep.targets || []).find(t => t.position === endPos);
    if (target && Array.isArray(target.allow_highs)) {
      allowed = target.allow_highs.filter(h => phys.includes(h));
      if (!allowed.length) allowed = ['none'];
      defaultHigh = (target.default_high && allowed.includes(target.default_high)) ? target.default_high : allowed[0];
    } else {
      allowed = ['none'];
      defaultHigh = 'none';
    }
  }
  return { allowed, defaultHigh, phys };
}

function getMoveEndPrepOptions(move, endPos, endBeat, endHand) {
  const ep = move.end_pose || {};
  const prohibited = new Set(ep.prohibit_end_preps || []);
  const options = [];

  for (const [sid, sdef] of Object.entries(GRAPH_DATA.stance_preps)) {
    let ok = true, reason = '';
    if (prohibited.has(sid)) {
      ok = false;
      reason = `${sdef.label} is prohibited at the end of ${move.full_name}.`;
    } else {
      const comp = checkStanceCompatibility(sid, endPos, endHand, endBeat);
      if (!comp.ok) { ok = false; reason = comp.reason; }
    }
    options.push({ stance: sid, label: sdef.label, ok, reason, isDefault: false });
  }

  const okList = options.filter(o => o.ok).map(o => o.stance);
  const reqDef = ep.default_prep || 'neutral';
  const handDefSt = GRAPH_DATA.hands[endHand]?.default_stance;
  const defaultPrep = okList.includes(reqDef)
    ? reqDef
    : (handDefSt && okList.includes(handDefSt) ? handDefSt : (okList.includes('neutral') ? 'neutral' : (okList[0] || 'neutral')));
  for (const o of options) o.isDefault = (o.stance === defaultPrep);
  return { options, defaultPrep };
}

function getFamilyStatus(fid, st) {
  const fMoves = Object.entries(GRAPH_DATA.moves).filter(([, m]) => m.family === fid);
  const evaluated = fMoves.map(([mid, m]) => ({ id: mid, move: m, check: checkMovePrecondition(m, st) }));
  const avail = evaluated.filter(x => x.check.ok);
  const unavail = evaluated.filter(x => !x.check.ok);
  let reason = '';
  if (avail.length === 0 && evaluated.length > 0) {
    const best = [...evaluated].sort((a, b) => a.check.missing.length - b.check.missing.length)[0];
    reason = best.check.missing.join(' · ');
  }
  return { fid, family: GRAPH_DATA.families[fid], evaluated, avail, unavail, ok: avail.length > 0, reason };
}

function buildCanonicalStateForMove(moveId, hints = {}) {
  const m = GRAPH_DATA.moves[moveId];
  const pre = m.precondition;
  const pos = (hints.fromPos && pre.positions.includes(hints.fromPos)) ? hints.fromPos : pre.positions[0];
  const beat = (hints.fromBeat && pre.beats.includes(hints.fromBeat)) ? hints.fromBeat : pre.beats[0];
  const posHands = getHandsForPosition(pos);
  const hand = pre.hands.includes('any')
    ? GRAPH_DATA.positions[pos].default_hand
    : (pre.hands.find(h => posHands.includes(h)) || pre.hands[0]);
  const physHighs = validHighsForHand(hand);
  const reqHighs = pre.hand_high || ['any'];
  const defHandHigh = GRAPH_DATA.hands[hand]?.default_high || 'none';
  const hand_high = reqHighs.includes('any')
    ? (physHighs.includes(defHandHigh) ? defHandHigh : 'none')
    : (reqHighs.find(h => physHighs.includes(h)) || 'none');
  let stance = pre.stances.includes('any') ? (GRAPH_DATA.hands[hand]?.default_stance || 'neutral') : pre.stances[0];
  if (!checkStanceCompatibility(stance, pos, hand, beat).ok) {
    stance = Object.keys(GRAPH_DATA.stance_preps).find(s => checkStanceCompatibility(s, pos, hand, beat).ok) || 'neutral';
  }
  const startSt = { position: pos, hands: hand, hand_high, stance_prep: stance, beat };
  const { effMove, effStartSt } = getEffectiveEndMove(m, startSt, hints.leader567 || null);
  const endBeat = getMoveEndBeat(effMove, effStartSt.beat);
  const hOpts = getMoveEndHandOptions(effMove, effStartSt);
  let endPos = hOpts.defaultPos;
  let endHand = hOpts.defaultHand;
  if (hints.toPos && hints.toPos !== endPos) {
    const matchTarget = hOpts.options.find(o => o.ok && o.position === hints.toPos && o.isDefault)
      || hOpts.options.find(o => o.ok && o.position === hints.toPos);
    if (matchTarget) {
      endPos = matchTarget.position;
      endHand = matchTarget.hand;
    }
  }
  const hiOpts = getMoveEndHighOptions(effMove, effStartSt, endPos, endHand);
  const pOpts = getMoveEndPrepOptions(effMove, endPos, endBeat, endHand);
  const endSt = { position: endPos, hands: endHand, hand_high: hiOpts.defaultHigh, stance_prep: pOpts.defaultPrep, beat: endBeat };
  return { startSt, endSt };
}
