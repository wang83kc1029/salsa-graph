// ============================================================
// 8. INTERACTIVE UI PANELS, 2D GRAPH & COMBO NAVIGATION
// ============================================================
// Hover Tooltip System (reads data-tip on any element, even disabled buttons)
const hoverTip = document.getElementById('hover-tip');
document.addEventListener('pointermove', (e) => {
  const el = e.target.closest?.('[data-tip]');
  if (!el || !el.dataset.tip) {
    hoverTip.style.display = 'none';
    return;
  }
  hoverTip.textContent = el.dataset.tip;
  hoverTip.style.display = 'block';
  const pad = 12;
  let x = e.clientX + 14;
  let y = e.clientY + 14;
  const r = hoverTip.getBoundingClientRect();
  if (x + r.width + pad > window.innerWidth) x = Math.max(pad, e.clientX - r.width - 12);
  if (y + r.height + pad > window.innerHeight) y = Math.max(pad, e.clientY - r.height - 12);
  hoverTip.style.left = `${x}px`;
  hoverTip.style.top = `${y}px`;
});
document.addEventListener('pointerleave', () => { hoverTip.style.display = 'none'; });
document.addEventListener('pointerdown', () => { hoverTip.style.display = 'none'; });
document.addEventListener('click', () => { hoverTip.style.display = 'none'; });

// ============================================================
// 4. TOP POSE CONTROL BAR (5D: POSE + HANDS & HIGH + STANCE + BEAT)
// ============================================================
function renderPoseControlBar() {
  const bar = document.getElementById('pose-control-bar');

  if (state.mode3d === 'edge' && state.edgeMoveId) {
    const m = GRAPH_DATA.moves[state.edgeMoveId];
    const sSt = state.edgeStartState, eSt = state.edgeEndState;
    const pre = m.precondition;
    const inHands = pre.hands.includes('any') ? getHandsForPosition(sSt.position) : pre.hands.filter(h => (GRAPH_DATA.hands[h]?.positions || []).includes(sSt.position));
    const inAllowedHighs = (pre.hand_high || ['any']).includes('any')
      ? validHighsForHand(sSt.hands)
      : (pre.hand_high || ['none']).filter(h => validHighsForHand(sSt.hands).includes(h));
    const l567List = getCompatibleLeader567Moves(m);
    const { effMove, effStartSt, leader567Id } = getEffectiveEndMove(m, sSt, state.edgeLeader567);
    const hOpts = getMoveEndHandOptions(effMove, effStartSt);
    const hiOpts = getMoveEndHighOptions(effMove, effStartSt, eSt.position, eSt.hands);
    const pOpts = getMoveEndPrepOptions(effMove, eSt.position, eSt.beat, eSt.hands);

    const l567RowHtml = l567List.length ? `
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="font-semibold text-[var(--muted-foreground)] uppercase text-[10px] w-12 shrink-0">567 L</span>
        <select id="edge-l567-select" class="px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--card)] text-[11px] font-medium cursor-pointer max-w-[260px]">
          ${l567List.map(item => `<option value="${item.id}" ${item.id === leader567Id ? 'selected' : ''}>${escapeHtml(item.move.full_name)}${item.isDefault ? ' ★' : ''}</option>`).join('')}
        </select>
      </div>` : '';

    bar.innerHTML = `
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="font-semibold text-[var(--muted-foreground)] uppercase text-[10px] w-12 shrink-0">Start</span>
        ${(pre.positions || []).map(p => `<button data-edge-inpos="${p}" class="px-1.5 py-0.5 rounded border cursor-pointer ${p===sSt.position?'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)]':'border-[var(--border)] bg-[var(--card)]'}">${p}</button>`).join('')}
        ${(pre.beats || []).map(b => `<button data-edge-inbeat="${b}" class="px-1.5 py-0.5 rounded border font-mono cursor-pointer ${b===sSt.beat?'bg-[var(--warning)] text-white border-[var(--warning)]':'border-[var(--border)] bg-[var(--card)]'}">b=${b}</button>`).join('')}
        <span class="text-[var(--muted-foreground)]">|</span>
        <div class="flex flex-wrap gap-1">
          ${inHands.map(h => `<button data-edge-inhand="${escapeHtml(h)}" class="px-1.5 py-0.5 rounded border font-mono text-[10.5px] cursor-pointer ${h===sSt.hands?'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)]':'border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)]'}">${escapeHtml(shortHand(h))}</button>`).join('')}
        </div>
        <span class="text-[var(--muted-foreground)]">|</span>
        <div class="flex items-center gap-1">
          ${buildHighToggleHtml({ handId: sSt.hands, curHigh: sSt.hand_high, allowedHighs: inAllowedHighs, dataAttr: 'data-edge-inhigh', compact: true })}
        </div>
      </div>
      ${l567RowHtml}
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="font-semibold text-[var(--muted-foreground)] uppercase text-[10px] w-12 shrink-0">End</span>
        <div class="flex flex-wrap gap-1">
          ${hOpts.options.filter(o => o.ok).map(o => `<button data-edge-endpos="${o.position}" data-edge-endhand="${escapeHtml(o.hand)}" class="px-1.5 py-0.5 rounded border font-mono text-[10.5px] cursor-pointer ${o.position===eSt.position && o.hand===eSt.hands?'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)]':'border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)]'}">${hOpts.options.some(x=>x.ok && x.position!==o.position)?`<span class="opacity-65">${o.position}:</span>`:''}${escapeHtml(shortHand(o.hand))}</button>`).join('')}
        </div>
        <span class="text-[var(--muted-foreground)]">|</span>
        <div class="flex items-center gap-1">
          ${buildHighToggleHtml({ handId: eSt.hands, curHigh: eSt.hand_high, allowedHighs: hiOpts.allowed, dataAttr: 'data-edge-endhigh', compact: true })}
        </div>
        <span class="text-[var(--muted-foreground)]">|</span>
        <div class="flex flex-wrap gap-1">
          ${pOpts.options.filter(o => o.ok).map(o => `<button data-edge-endprep="${o.stance}" data-tip="${escapeHtml(GRAPH_DATA.stance_preps[o.stance].description)}" class="px-1.5 py-0.5 rounded border text-[10.5px] cursor-pointer ${o.stance===eSt.stance_prep?'bg-[var(--warning)] text-white border-[var(--warning)]':'border-[var(--border)] bg-[var(--card)]'}">${escapeHtml(o.label)}</button>`).join('')}
        </div>
      </div>`;

    bar.querySelector('#edge-l567-select')?.addEventListener('change', (ev) => {
      state.edgeLeader567 = ev.target.value;
      state.u3d = 0; state.playing3d = true; syncPlayBtn();
      syncEdgeEndState();
    });
    bar.querySelectorAll('[data-edge-inpos]').forEach(btn => btn.addEventListener('click', () => {
      const pos = btn.dataset.edgeInpos;
      const validHands = pre.hands.includes('any') ? getHandsForPosition(pos) : pre.hands.filter(h => (GRAPH_DATA.hands[h]?.positions || []).includes(pos));
      const nextH = validHands[0] || GRAPH_DATA.positions[pos].default_hand;
      const reqHi = pre.hand_high || ['any'];
      const physHi = validHighsForHand(nextH);
      state.edgeStartState.position = pos;
      state.edgeStartState.hands = nextH;
      state.edgeStartState.hand_high = reqHi.includes('any') ? clampHighForHand(nextH, state.edgeStartState.hand_high) : (reqHi.find(x => physHi.includes(x)) || 'none');
      syncEdgeEndState();
    }));
    bar.querySelectorAll('[data-edge-inbeat]').forEach(btn => btn.addEventListener('click', () => {
      state.edgeStartState.beat = Number(btn.dataset.edgeInbeat);
      syncEdgeEndState();
    }));
    bar.querySelectorAll('[data-edge-inhand]').forEach(btn => btn.addEventListener('click', () => {
      const nextH = btn.dataset.edgeInhand;
      const reqHi = pre.hand_high || ['any'];
      const physHi = validHighsForHand(nextH);
      state.edgeStartState.hands = nextH;
      state.edgeStartState.hand_high = reqHi.includes('any') ? clampHighForHand(nextH, state.edgeStartState.hand_high) : (reqHi.find(x => physHi.includes(x)) || 'none');
      syncEdgeEndState();
    }));
    bar.querySelectorAll('[data-edge-inhigh]').forEach(btn => btn.addEventListener('click', () => {
      state.edgeStartState.hand_high = toggleHighSide(state.edgeStartState.hand_high || 'none', btn.dataset.edgeInhigh);
      syncEdgeEndState();
    }));
    bar.querySelectorAll('[data-edge-endhand]').forEach(btn => btn.addEventListener('click', () => {
      state.edgeEndState.position = btn.dataset.edgeEndpos;
      state.edgeEndState.hands = btn.dataset.edgeEndhand;
      const hio = getMoveEndHighOptions(effMove, effStartSt, state.edgeEndState.position, state.edgeEndState.hands);
      if (!hio.allowed.includes(state.edgeEndState.hand_high)) state.edgeEndState.hand_high = hio.defaultHigh;
      const po = getMoveEndPrepOptions(effMove, state.edgeEndState.position, state.edgeEndState.beat, state.edgeEndState.hands);
      if (!po.options.find(x => x.stance === state.edgeEndState.stance_prep && x.ok)) state.edgeEndState.stance_prep = po.defaultPrep;
      refreshAll();
    }));
    bar.querySelectorAll('[data-edge-endhigh]').forEach(btn => btn.addEventListener('click', () => {
      state.edgeEndState.hand_high = toggleHighSide(state.edgeEndState.hand_high || 'none', btn.dataset.edgeEndhigh);
      refreshAll();
    }));
    bar.querySelectorAll('[data-edge-endprep]').forEach(btn => btn.addEventListener('click', () => {
      state.edgeEndState.stance_prep = btn.dataset.edgeEndprep;
      refreshAll();
    }));
    return;
  }

  // Node Mode (interactive) & Combo Mode (read-only mirror of current move's start pose)
  const isCombo = state.mode3d === 'combo';
  let st = state.curState;
  if (isCombo) {
    const c = GRAPH_DATA.combos[state.activeComboId];
    const step = c?.steps[state.comboStepIdx];
    if (!step) { bar.innerHTML = ''; return; }
    st = step.resolved_in;
  }

  const POS_SHORT = {
    open: 'Open',
    closed: 'Closed',
    hammerlock: 'Hammerlock',
    shadow_rev: 'Rev. Shadow',
    side_R: 'Side R',
    open_slot: 'Open Slot',
    side_L: 'Sweetheart',
  };
  const posHands = getHandsForPosition(st.position);
  bar.innerHTML = `
    <div class="flex flex-wrap items-center gap-1.5">
      <span class="font-semibold text-[var(--muted-foreground)] uppercase text-[10px] w-11 shrink-0">Pose</span>
      <div class="flex flex-wrap items-center gap-1">
        ${Object.entries(GRAPH_DATA.positions).map(([pid, pdef]) => {
          const active = pid === st.position;
          const cls = isCombo
            ? (active ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)] cursor-default' : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] opacity-40 cursor-default')
            : (active ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)] cursor-pointer' : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)] cursor-pointer');
          return `<button ${isCombo ? 'disabled' : ''} data-set-pos="${pid}" data-tip="${escapeHtml(pdef.name)}" class="px-2 py-0.5 rounded border font-medium transition ${cls}">${escapeHtml(POS_SHORT[pid] || pdef.name)}</button>`;
        }).join('')}
      </div>
    </div>
    <div class="flex items-start gap-1.5">
      <span class="font-semibold text-[var(--muted-foreground)] uppercase text-[10px] w-11 pt-0.5 shrink-0">Hands</span>
      <div class="flex flex-wrap items-center gap-1 flex-1">
        ${posHands.map(hid => {
          const hdef = GRAPH_DATA.hands[hid];
          const active = hid === st.hands;
          const cls = isCombo
            ? (active ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)] font-semibold cursor-default' : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] opacity-40 cursor-default')
            : (active ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)] font-semibold cursor-pointer' : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)] cursor-pointer');
          return `<button ${isCombo ? 'disabled' : ''} data-set-hand="${escapeHtml(hid)}" data-tip="${escapeHtml(`${hid}: ${hdef.label}`)}" class="px-1.5 py-0.5 rounded border font-mono text-[10.5px] transition ${cls}">${escapeHtml(shortHand(hid))}</button>`;
        }).join('')}
        <span class="text-[var(--muted-foreground)] mx-1">|</span>
        <span class="text-[10px] uppercase text-[var(--muted-foreground)] font-semibold mr-0.5">High</span>
        ${buildHighToggleHtml({ handId: st.hands, curHigh: st.hand_high, dataAttr: 'data-toggle-high', readOnly: isCombo })}
      </div>
    </div>
    <div class="flex items-center gap-1.5">
      <span class="font-semibold text-[var(--muted-foreground)] uppercase text-[10px] w-11 shrink-0">Stance</span>
      <div class="flex flex-wrap gap-1">
        ${Object.entries(GRAPH_DATA.stance_preps).map(([sid, sdef]) => {
          const comp = checkStanceCompatibility(sid, st.position, st.hands, st.beat);
          const posOk = (sdef.compatible_positions || ['any']).includes('any') || (sdef.compatible_positions || []).includes(st.position);
          const beatOk = (sdef.allowed_beats || [1, 5]).includes(st.beat);
          const canQuickSwitch = st.position === 'hammerlock' && posOk && beatOk;
          const clickable = !isCombo && (comp.ok || canQuickSwitch);
          const active = sid === st.stance_prep;
          const tip = isCombo
            ? sdef.description
            : (comp.ok ? sdef.description : (canQuickSwitch ? `${sdef.description} (clicking will auto-select matching Hammerlock hold)` : comp.reason));
          const cls = isCombo
            ? (active ? 'bg-[var(--warning)] text-white border-[var(--warning)] font-semibold cursor-default' : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] opacity-40 cursor-default')
            : `${clickable ? 'cursor-pointer' : 'opacity-35 cursor-not-allowed'} ${active && comp.ok ? 'bg-[var(--warning)] text-white border-[var(--warning)] font-semibold' : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--warning)]'}`;
          return `<button ${clickable ? '' : 'disabled'} data-set-stance="${sid}" data-tip="${escapeHtml(tip)}" class="px-2 py-0.5 rounded border text-[10.5px] transition ${cls}">${escapeHtml(sdef.label)}</button>`;
        }).join('')}
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-1.5">
      <span class="font-semibold text-[var(--muted-foreground)] uppercase text-[10px] w-11 shrink-0">Beat</span>
      <div class="flex flex-wrap items-center gap-1">
        ${[1, 5].map(b => {
          const active = b === st.beat;
          const actCls = b === 1 ? 'bg-[var(--warning)] text-white border-[var(--warning)]' : 'bg-[var(--primary)] text-white border-[var(--primary)]';
          const cls = isCombo
            ? (active ? `${actCls} cursor-default` : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] opacity-40 cursor-default')
            : (active ? `${actCls} cursor-pointer` : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer');
          return `<button ${isCombo ? 'disabled' : ''} data-set-beat="${b}" class="px-2 py-0.5 rounded border font-mono font-semibold transition ${cls}">${b} (${b===1?'123':'567'})</button>`;
        }).join('')}
      </div>
    </div>`;

  if (isCombo) return;

  bar.querySelectorAll('[data-set-pos]').forEach(btn => btn.addEventListener('click', () => {
    const pid = btn.dataset.setPos;
    if (pid === state.curState.position) return;
    const pdef = GRAPH_DATA.positions[pid];
    const defH = pdef.default_hand;
    const defHi = pdef.default_high || GRAPH_DATA.hands[defH]?.default_high || 'none';
    let defSt = pdef.default_stance || GRAPH_DATA.hands[defH]?.default_stance || 'neutral';
    if (!checkStanceCompatibility(defSt, pid, defH, state.curState.beat).ok) {
      defSt = Object.keys(GRAPH_DATA.stance_preps).find(s => checkStanceCompatibility(s, pid, defH, state.curState.beat).ok) || 'neutral';
    }
    setCurState({ position: pid, hands: defH, hand_high: defHi, stance_prep: defSt, beat: state.curState.beat });
  }));
  bar.querySelectorAll('[data-set-beat]').forEach(btn => btn.addEventListener('click', () => {
    const b = Number(btn.dataset.setBeat);
    let sp = state.curState.stance_prep;
    if (!checkStanceCompatibility(sp, state.curState.position, state.curState.hands, b).ok) {
      sp = Object.keys(GRAPH_DATA.stance_preps).find(s => checkStanceCompatibility(s, state.curState.position, state.curState.hands, b).ok) || 'neutral';
    }
    setCurState({ ...state.curState, beat: b, stance_prep: sp });
  }));
  bar.querySelectorAll('[data-set-hand]').forEach(btn => btn.addEventListener('click', () => {
    const hid = btn.dataset.setHand;
    const hdef = GRAPH_DATA.hands[hid];
    const pos = state.curState.position;
    let hi = hdef.default_high !== undefined ? hdef.default_high : clampHighForHand(hid, state.curState.hand_high);
    hi = clampHighForHand(hid, hi);
    let sp = state.curState.stance_prep;
    if (!checkStanceCompatibility(sp, pos, hid, state.curState.beat).ok) {
      const pref = hdef.default_stance;
      if (pref && checkStanceCompatibility(pref, pos, hid, state.curState.beat).ok) sp = pref;
      else sp = Object.keys(GRAPH_DATA.stance_preps).find(s => checkStanceCompatibility(s, pos, hid, state.curState.beat).ok) || 'neutral';
    }
    setCurState({ ...state.curState, hands: hid, hand_high: hi, stance_prep: sp });
  }));
  bar.querySelectorAll('[data-toggle-high]').forEach(btn => btn.addEventListener('click', () => {
    const side = btn.dataset.toggleHigh;
    const nextHi = clampHighForHand(state.curState.hands, toggleHighSide(state.curState.hand_high || 'none', side));
    setCurState({ ...state.curState, hand_high: nextHi });
  }));
  bar.querySelectorAll('[data-set-stance]').forEach(btn => btn.addEventListener('click', () => {
    const sid = btn.dataset.setStance;
    const pos = state.curState.position;
    let hid = state.curState.hands;
    let hi = state.curState.hand_high || 'none';
    if (!checkStanceCompatibility(sid, pos, hid, state.curState.beat).ok) {
      // Auto-select compatible hand for this Hammerlock stance!
      const sdef = GRAPH_DATA.stance_preps[sid];
      const matchH = getHandsForPosition(pos).find(h => checkStanceCompatibility(sid, pos, h, state.curState.beat).ok);
      if (matchH) {
        hid = matchH;
        hi = GRAPH_DATA.hands[matchH]?.default_high ?? 'none';
      }
    }
    setCurState({ ...state.curState, hands: hid, hand_high: clampHighForHand(hid, hi), stance_prep: sid });
  }));
}

function syncEdgeEndState() {
  const m = GRAPH_DATA.moves[state.edgeMoveId];
  const sSt = state.edgeStartState;
  const { effMove, effStartSt } = getEffectiveEndMove(m, sSt, state.edgeLeader567);
  const endBeat = getMoveEndBeat(effMove, effStartSt.beat);
  const hOpts = getMoveEndHandOptions(effMove, effStartSt);
  const hiOpts = getMoveEndHighOptions(effMove, effStartSt, hOpts.defaultPos, hOpts.defaultHand);
  const pOpts = getMoveEndPrepOptions(effMove, hOpts.defaultPos, endBeat, hOpts.defaultHand);
  state.edgeEndState = {
    position: hOpts.defaultPos,
    hands: hOpts.defaultHand,
    hand_high: hiOpts.defaultHigh,
    stance_prep: pOpts.defaultPrep,
    beat: endBeat,
  };
  refreshAll();
}

// ============================================================
// 5. FLOATING 2-PANEL SKILL PICKER (ACCORDION + SPLIT END POSE)
// ============================================================
function openPreviewForMove(moveId, leader567Override = null) {
  const m = GRAPH_DATA.moves[moveId];
  if (!m) return;
  const l567Id = m.mid_state ? (leader567Override || m.leader_567_default || 'basic') : null;
  const { effMove, effStartSt } = getEffectiveEndMove(m, state.curState, l567Id);
  const endBeat = getMoveEndBeat(effMove, effStartSt.beat);
  const hOpts = getMoveEndHandOptions(effMove, effStartSt);
  const hiOpts = getMoveEndHighOptions(effMove, effStartSt, hOpts.defaultPos, hOpts.defaultHand);
  const pOpts = getMoveEndPrepOptions(effMove, hOpts.defaultPos, endBeat, hOpts.defaultHand);
  state.selectedFamilyId = m.family;
  state.previewMoveId = moveId;
  state.previewLeader567 = l567Id;
  state.previewEndPos = hOpts.defaultPos;
  state.previewEndHand = hOpts.defaultHand;
  state.previewEndHigh = hiOpts.defaultHigh;
  state.previewEndPrep = pOpts.defaultPrep;
  state.u3d = 0;
  state.playing3d = true;
  syncPlayBtn();
  refreshAll();
}

function clearPreview() {
  state.previewMoveId = null;
  state.previewLeader567 = null;
  state.previewEndPos = null;
  state.previewEndHand = null;
  state.previewEndHigh = 'none';
  state.previewEndPrep = null;
  state.selectedFamilyId = null;
  state.playing3d = false;
  state.u3d = 0;
  syncPlayBtn();
}

function commitPreviewGo() {
  const tr = getActiveTransition();
  if (!tr || !tr.isNodePreview) return;
  const m = GRAPH_DATA.moves[tr.moveId];
  if (m.motion?.travel === 'cbl_right' || m.motion?.travel === 'cbl_left_apache') {
    state.slotFlipped = !state.slotFlipped;
  }
  state.curState = { ...tr.endSt };
  state.expandedFamilyId = null;
  clearPreview();
  refreshAll();
}

function renderStageCmdPanel() {
  const panel = document.getElementById('stage-cmd-panel');

  if (state.mode3d === 'combo') {
    panel.innerHTML = `
      <button id="btn-combo-select-move" class="px-3 py-1.5 rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-medium shadow-md hover:opacity-90 transition cursor-pointer">
        Inspect This Move
      </button>`;
    panel.querySelector('#btn-combo-select-move')?.addEventListener('click', () => {
      const st = GRAPH_DATA.combos[state.activeComboId]?.steps[state.comboStepIdx];
      if (!st) return;
      exitComboToEdge(st.move, st.resolved_in, st.resolved_out, st.leader_567 || null);
    });
    return;
  }

  if (state.mode3d === 'edge' && state.edgeMoveId) {
    panel.innerHTML = `
      <div class="hud-glass border border-[var(--border)] rounded-xl p-2 shadow-md flex flex-col gap-1.5 w-[166px]">
        <div class="flex items-center justify-between px-0.5 pb-0.5 border-b border-[var(--border)]">
          <span class="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">Move Nav</span>
          <button type="button" data-move-collapse title="Minimize Move Panel" class="w-5 h-5 rounded-md border border-[var(--border)] bg-[var(--card)]/90 text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:border-[var(--primary)] flex items-center justify-center text-[11px] font-bold leading-none cursor-pointer transition">−</button>
        </div>
        <button id="btn-go-start-pose" class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)] text-xs font-medium cursor-pointer text-left">
          ← Go to Start Pose
        </button>
        <button id="btn-go-end-pose" class="w-full px-2.5 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 text-xs font-medium cursor-pointer text-left">
          Go to End Pose →
        </button>
      </div>`;
    panel.querySelector('#btn-go-start-pose')?.addEventListener('click', () => {
      const sSt = { ...state.edgeStartState };
      state.mode3d = 'node'; state.edgeMoveId = null;
      setCurState(sSt);
    });
    panel.querySelector('#btn-go-end-pose')?.addEventListener('click', () => {
      const m = GRAPH_DATA.moves[state.edgeMoveId];
      if (m?.motion?.travel === 'cbl_right' || m?.motion?.travel === 'cbl_left_apache') state.slotFlipped = !state.slotFlipped;
      const eSt = { ...state.edgeEndState };
      state.mode3d = 'node'; state.edgeMoveId = null;
      setCurState(eSt);
    });
    panel.querySelector('[data-move-collapse]')?.addEventListener('click', () => setMoveOpen(false));
    return;
  }

  const st = state.curState;
  const familyIds = Object.keys(GRAPH_DATA.families);
  const statuses = familyIds.map(fid => getFamilyStatus(fid, st));
  const availFams = statuses.filter(f => f.ok);
  const unavailFams = statuses.filter(f => !f.ok);

  const renderFamilyBlock = (fs) => {
    const isExpanded = state.expandedFamilyId === fs.fid && fs.family.has_mid_variants;
    const isActiveNoVar = !fs.family.has_mid_variants && state.selectedFamilyId === fs.fid && state.previewMoveId;
    const badgeCol = fs.ok ? (st.beat === 1 ? 'var(--warning)' : 'var(--primary)') : 'var(--muted-foreground)';
    const chevron = fs.family.has_mid_variants ? (isExpanded ? '▾' : '▸') : '›';

    let midHtml = '';
    if (isExpanded) {
      const sortedMids = [...fs.avail, ...fs.unavail];
      midHtml = `<div class="pl-2 pr-1 py-1 space-y-0.5 border-l-2 border-[var(--border)] ml-2 mt-0.5 mb-1">
        ${sortedMids.map(item => {
          const sel = state.previewMoveId === item.id;
          const tip = item.check.ok ? item.move.description : `Unavailable: ${item.check.missing.join(' · ')}`;
          return `<button ${item.check.ok?'':'disabled'} data-pick-mid="${item.id}" data-tip="${escapeHtml(tip)}" class="w-full text-left px-2 py-1 rounded text-[10.5px] leading-tight flex items-center justify-between gap-1 transition ${
            item.check.ok
              ? (sel ? 'bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold cursor-pointer' : 'hover:bg-[var(--background)] text-[var(--foreground)] cursor-pointer')
              : 'opacity-40 cursor-not-allowed text-[var(--muted-foreground)]'
          }"><span class="truncate">${escapeHtml(item.move.name)}</span>${item.check.ok?'<span class="text-[9px] opacity-75">→</span>':''}</button>`;
        }).join('')}
      </div>`;
    }

    const famTip = fs.ok
      ? `${fs.family.name}: ${fs.family.description}`
      : `Unavailable: ${fs.reason}`;

    return `<div>
      <button data-toggle-fam="${fs.fid}" data-fam-ok="${fs.ok ? '1' : '0'}" data-tip="${escapeHtml(famTip)}" class="w-full text-left px-2.5 py-1.5 rounded-lg border text-xs flex items-center justify-between gap-1.5 transition ${
        fs.ok
          ? (isActiveNoVar || isExpanded ? 'border-[var(--primary)] surf-primary-soft font-semibold text-[var(--foreground)] cursor-pointer' : 'border-transparent hover:border-[var(--border)] hover:bg-[var(--background)] text-[var(--foreground)] cursor-pointer')
          : 'border-transparent opacity-45 hover:opacity-65 text-[var(--muted-foreground)] cursor-pointer'
      }">
        <span class="truncate">${escapeHtml(fs.family.name)}</span>
        <span class="inline-flex items-center gap-1 shrink-0">
          ${fs.family.has_mid_variants ? `<span class="text-[10px] font-mono px-1 rounded" style="color:${badgeCol}">${fs.avail.length}/${fs.evaluated.length}</span>` : ''}
          <span class="text-[10px] opacity-70">${chevron}</span>
        </span>
      </button>
      ${midHtml}
    </div>`;
  };

  let panel2Html = '';
  if (state.previewMoveId) {
    const m = GRAPH_DATA.moves[state.previewMoveId];
    const l567List = m.mid_state ? getCompatibleLeader567Moves(m) : [];
    const { effMove, effStartSt, leader567Id } = getEffectiveEndMove(m, st, state.previewLeader567);
    const endBeat = getMoveEndBeat(effMove, effStartSt.beat);
    const hOpts = getMoveEndHandOptions(effMove, effStartSt);
    const okHands = hOpts.options.filter(o => o.ok);
    const sortedHands = [
      ...okHands.filter(o => o.isDefault),
      ...okHands.filter(o => !o.isDefault),
      ...hOpts.options.filter(o => !o.ok),
    ];
    const multiPos = new Set(hOpts.options.filter(o => o.ok).map(o => o.position)).size > 1;
    const hiOpts = getMoveEndHighOptions(effMove, effStartSt, state.previewEndPos, state.previewEndHand);
    const pOpts = getMoveEndPrepOptions(effMove, state.previewEndPos, endBeat, state.previewEndHand);
    const sortedPreps = [...pOpts.options.filter(o => o.ok), ...pOpts.options.filter(o => !o.ok)];

    const l567BlockHtml = l567List.length ? `
        <!-- Block 0: 567 Leader Action (Composite 8-beat) -->
        <div class="px-2.5 pt-2 pb-1.5 border-b border-[var(--border)] shrink-0">
          <div class="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)] flex items-center justify-between mb-1">
            <span>567 Leader Action</span>
            <span class="font-mono font-normal">${l567List.length} avail</span>
          </div>
          <select id="p2-l567-select" class="w-full px-1.5 py-1 rounded text-[11px] bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)] cursor-pointer focus:outline-none focus:border-[var(--primary)]">
            ${l567List.map(o => `<option value="${o.id}" ${o.id === leader567Id ? 'selected' : ''}>${escapeHtml(o.move.full_name)}${o.isDefault ? ' ★' : ''}</option>`).join('')}
          </select>
        </div>` : '';

    panel2Html = `
      <div id="cmd-panel-2" class="w-[228px] max-h-full surf-card backdrop-blur-sm border border-[var(--border)] rounded-xl shadow-lg flex flex-col overflow-hidden">
        <div class="px-2.5 py-2 border-b border-[var(--border)] flex items-center justify-between gap-1 shrink-0">
          <div class="min-w-0">
            <div class="text-[10px] uppercase tracking-wider text-[var(--muted-foreground)] font-semibold">End Pose · Beat ${endBeat}${m.motion?.full_bar ? ' (8-beat)' : ''}</div>
            <div class="text-xs font-semibold truncate">${escapeHtml(m.full_name)}</div>
          </div>
          <button id="btn-close-p2" class="px-1.5 py-0.5 rounded hover:bg-[var(--background)] text-xs text-[var(--muted-foreground)] cursor-pointer" title="Cancel preview">✕</button>
        </div>
        ${l567BlockHtml}
        <!-- Block 1: End Hand -->
        <div class="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)] flex items-center justify-between shrink-0">
          <span>End Hand</span>
          <span class="font-mono font-normal">${hOpts.options.filter(o=>o.ok).length} avail</span>
        </div>
        <div id="p2-hands-scroll" class="px-2 pb-2 space-y-0.5 overflow-y-auto scrollbar-thin max-h-[144px] border-b border-[var(--border)]">
          ${sortedHands.map(o => {
            const sel = o.ok && o.position === state.previewEndPos && o.hand === state.previewEndHand;
            const hdef = GRAPH_DATA.hands[o.hand];
            const tip = o.ok ? `${o.hand}: ${hdef.label}${o.isDefault ? ' (Default)' : ''}` : o.reason;
            return `<button ${o.ok?'':'disabled'} data-p2-pos="${o.position}" data-p2-hand="${escapeHtml(o.hand)}" data-tip="${escapeHtml(tip)}" class="w-full text-left px-2 py-1 rounded text-[11px] font-mono flex items-center justify-between gap-1 transition ${
              o.ok
                ? (sel ? 'bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold cursor-pointer' : 'hover:bg-[var(--background)] text-[var(--foreground)] cursor-pointer')
                : 'opacity-35 cursor-not-allowed text-[var(--muted-foreground)]'
            }">
              <span class="truncate">${multiPos ? `<span class="text-[9.5px] opacity-75 mr-1">[${o.position}]</span>` : ''}${escapeHtml(shortHand(o.hand))}</span>
              ${o.isDefault && o.ok ? '<span class="text-[9px] opacity-80 shrink-0">★</span>' : ''}
            </button>`;
          }).join('')}
        </div>

        <!-- Block 2: End High (L高 / R高 toggles) -->
        <div class="px-2.5 py-1.5 border-b border-[var(--border)] flex items-center justify-between gap-1.5 shrink-0">
          <span class="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">End High</span>
          <div class="flex items-center gap-1">
            ${buildHighToggleHtml({ handId: state.previewEndHand, curHigh: state.previewEndHigh, allowedHighs: hiOpts.allowed, dataAttr: 'data-p2-high', compact: true })}
          </div>
        </div>

        <!-- Block 3: End Stance -->
        <div class="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)] flex items-center justify-between shrink-0">
          <span>End Stance</span>
          <span class="font-mono font-normal">${pOpts.options.filter(o=>o.ok).length} avail</span>
        </div>
        <div id="p2-stance-scroll" class="px-2 pb-2 space-y-0.5 overflow-y-auto scrollbar-thin max-h-[96px]">
          ${sortedPreps.map(o => {
            const sel = o.ok && o.stance === state.previewEndPrep;
            const tip = o.ok ? `${o.label}: ${GRAPH_DATA.stance_preps[o.stance].description}` : o.reason;
            return `<button ${o.ok?'':'disabled'} data-p2-prep="${o.stance}" data-tip="${escapeHtml(tip)}" class="w-full text-left px-2 py-1 rounded text-[11px] flex items-center justify-between gap-1 transition ${
              o.ok
                ? (sel ? 'bg-[var(--warning)] text-white font-semibold cursor-pointer' : 'hover:bg-[var(--background)] text-[var(--foreground)] cursor-pointer')
                : 'opacity-35 cursor-not-allowed text-[var(--muted-foreground)]'
            }">
              <span class="truncate">${escapeHtml(o.label)}</span>
              ${o.isDefault && o.ok ? '<span class="text-[9px] opacity-85 shrink-0">★</span>' : ''}
            </button>`;
          }).join('')}
        </div>

        <!-- Go Action -->
        <div class="p-2 border-t border-[var(--border)] shrink-0">
          <button id="btn-cmd-go" class="w-full py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold text-xs hover:opacity-90 transition cursor-pointer">
            Go →
          </button>
        </div>
      </div>`;
  }

  panel.innerHTML = `
    <div id="cmd-panel-1" class="w-[218px] max-h-full hud-glass border border-[var(--border)] rounded-xl shadow-lg flex flex-col overflow-hidden">
      <div class="px-2.5 py-2 border-b border-[var(--border)] flex items-center justify-between gap-1.5 shrink-0">
        <span class="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)] truncate">Pick Next Move</span>
        <div class="flex items-center gap-1 shrink-0">
          <span class="px-1.5 py-0.5 rounded font-mono text-[10px] font-bold" style="background:${st.beat===1?'var(--warning)':'var(--primary)'};color:#fff">${st.beat===1?'123':'567'}</span>
          <button type="button" data-move-collapse title="Minimize Next Move Panel" class="w-5 h-5 rounded-md border border-[var(--border)] bg-[var(--card)]/90 text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:border-[var(--primary)] flex items-center justify-center text-[11px] font-bold leading-none cursor-pointer transition">−</button>
        </div>
      </div>
      <div class="p-1.5 space-y-0.5 overflow-y-auto scrollbar-thin flex-1">
        ${availFams.map(renderFamilyBlock).join('')}
        ${unavailFams.length ? `<div class="pt-1.5 pb-0.5 px-2 text-[9.5px] uppercase tracking-wider text-[var(--muted-foreground)] border-t border-[var(--border)] mt-1">Unavailable (Hover)</div>` : ''}
        ${unavailFams.map(renderFamilyBlock).join('')}
      </div>
    </div>
    ${panel2Html}`;

  panel.querySelector('[data-move-collapse]')?.addEventListener('click', () => setMoveOpen(false));

  panel.querySelectorAll('[data-toggle-fam]').forEach(btn => btn.addEventListener('click', () => {
    const fid = btn.dataset.toggleFam;
    const fam = GRAPH_DATA.families[fid];
    const fs = getFamilyStatus(fid, state.curState);
    if (fam.has_mid_variants) {
      state.expandedFamilyId = (state.expandedFamilyId === fid) ? null : fid;
      renderStageCmdPanel();
    } else if (fs.ok) {
      state.expandedFamilyId = null;
      openPreviewForMove(fs.avail[0].id);
    }
  }));

  panel.querySelectorAll('[data-pick-mid]').forEach(btn => btn.addEventListener('click', () => {
    openPreviewForMove(btn.dataset.pickMid);
  }));

  panel.querySelector('#p2-l567-select')?.addEventListener('change', (ev) => {
    openPreviewForMove(state.previewMoveId, ev.target.value);
  });

  panel.querySelector('#btn-close-p2')?.addEventListener('click', () => { clearPreview(); refreshAll(); });
  panel.querySelectorAll('[data-p2-hand]').forEach(btn => btn.addEventListener('click', () => {
    const pos = btn.dataset.p2Pos, hid = btn.dataset.p2Hand;
    state.previewEndPos = pos;
    state.previewEndHand = hid;
    const m = GRAPH_DATA.moves[state.previewMoveId];
    const { effMove, effStartSt } = getEffectiveEndMove(m, state.curState, state.previewLeader567);
    const endBeat = getMoveEndBeat(effMove, effStartSt.beat);
    const hiOpts = getMoveEndHighOptions(effMove, effStartSt, pos, hid);
    if (!hiOpts.allowed.includes(state.previewEndHigh)) state.previewEndHigh = hiOpts.defaultHigh;
    const pOpts = getMoveEndPrepOptions(effMove, pos, endBeat, hid);
    if (!pOpts.options.find(o => o.stance === state.previewEndPrep && o.ok)) state.previewEndPrep = pOpts.defaultPrep;
    state.u3d = 0; state.playing3d = true; syncPlayBtn();
    refreshAll();
  }));
  panel.querySelectorAll('[data-p2-high]').forEach(btn => btn.addEventListener('click', () => {
    state.previewEndHigh = toggleHighSide(state.previewEndHigh || 'none', btn.dataset.p2High);
    state.u3d = 0; state.playing3d = true; syncPlayBtn();
    refreshAll();
  }));
  panel.querySelectorAll('[data-p2-prep]').forEach(btn => btn.addEventListener('click', () => {
    state.previewEndPrep = btn.dataset.p2Prep;
    state.u3d = 0; state.playing3d = true; syncPlayBtn();
    refreshAll();
  }));
  panel.querySelector('#btn-cmd-go')?.addEventListener('click', commitPreviewGo);
}

// ============================================================
// 6. 2D STATE TRANSITION GRAPH (SIMPLIFIED 7-NODE POSITION GRAPH)
// ============================================================
const GRAPH_NODES = [
  { pos: 'closed',     label: 'Closed',     x: 145, y: 90,  loopDeg: -135 },
  { pos: 'side_R',     label: 'Side R',     x: 320, y: 80,  loopDeg: -90  },
  { pos: 'side_L',     label: 'Sweetheart', x: 495, y: 90,  loopDeg: -45  },
  { pos: 'hammerlock', label: 'Hammerlock', x: 115, y: 230, loopDeg: 180  },
  { pos: 'open',       label: 'Open',       x: 320, y: 220, loopDeg: 90   },
  { pos: 'open_slot',  label: 'Open Slot',  x: 525, y: 230, loopDeg: 0    },
  { pos: 'shadow_rev', label: 'Rev Shadow', x: 320, y: 370, loopDeg: 90   },
];

function initNodePositions() {
  for (const n of GRAPH_NODES) state.nodePos[n.pos] = { x: n.x, y: n.y, loopDeg: n.loopDeg };
}

function syncGraphBeatToggleUI() {
  const wrap = document.getElementById('graph-beat-toggle');
  if (!wrap) return;
  wrap.querySelectorAll('[data-graph-beat]').forEach(btn => {
    const b = Number(btn.dataset.graphBeat);
    const active = b === state.graphBeat;
    const col = b === 1 ? 'var(--warning)' : 'var(--primary)';
    btn.style.background = active ? col : 'transparent';
    btn.style.color = active ? '#fff' : 'var(--muted-foreground)';
  });
}

function buildGraphCorridors(beat = state.graphBeat) {
  const map = new Map();
  for (const [mid, m] of Object.entries(GRAPH_DATA.moves)) {
    if (state.familyFilter && m.family !== state.familyFilter) continue;
    const pre = m.precondition;
    if (!pre.beats.includes(beat)) continue;
    for (const fromPos of pre.positions) {
      const toPositions = m.end_pose.position_rule === 'same'
        ? [fromPos]
        : (m.end_pose.targets || []).map(t => t.position);
      for (const toPos of toPositions) {
        const ckey = `${fromPos}->${toPos}`;
        if (!map.has(ckey)) map.set(ckey, { key: ckey, fromPos, toPos, beat, isSelf: fromPos === toPos, moves: [] });
        if (!map.get(ckey).moves.includes(mid)) map.get(ckey).moves.push(mid);
      }
    }
  }
  return [...map.values()];
}

function renderGraph() {
  const svg = document.getElementById('graph-svg');
  const tc = getThemeColors();
  const beat = state.graphBeat;
  syncGraphBeatToggleUI();

  const corridors = buildGraphCorridors(beat);
  const tr = getActiveTransition();
  const focusPos = state.graphFocusPos;

  const activeFromPos = tr ? tr.startSt.position : state.curState.position;
  const activeToPos = tr ? tr.endSt.position : null;
  const activeCKey = (tr && tr.startSt.beat === beat) ? `${activeFromPos}->${activeToPos}` : null;

  const comboCKeys = new Set();
  const comboNodePos = new Set();
  if (state.activeComboId && GRAPH_DATA.combos[state.activeComboId]) {
    for (const st of GRAPH_DATA.combos[state.activeComboId].steps) {
      comboNodePos.add(st.resolved_in.position);
      comboNodePos.add(st.resolved_out.position);
      if (st.resolved_in.beat === beat) {
        comboCKeys.add(`${st.resolved_in.position}->${st.resolved_out.position}`);
      }
    }
  }
  const dimNonCombo = Boolean(state.activeComboId) && !focusPos;

  const reachableFromFocus = new Set();
  if (focusPos) {
    reachableFromFocus.add(focusPos);
    for (const c of corridors) {
      if (c.fromPos === focusPos) reachableFromFocus.add(c.toPos);
    }
  }

  const beatCol = beat === 1 ? tc.warning : tc.primary;
  let defs = `<defs>
    <marker id="arr-beat" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="${beatCol}"/></marker>
    <marker id="arr-act" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#ef4444"/></marker>
    <marker id="arr-dim" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse"><path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="${tc.muted}"/></marker>
  </defs>`;

  const pairSet = new Set(corridors.map(c => c.key));
  let dimEdgesSvg = '';
  let litEdgesSvg = '';
  state.corridorAnchors = {};

  for (const c of corridors) {
    const a = state.nodePos[c.fromPos], b = state.nodePos[c.toPos];
    if (!a || !b) continue;

    const isAct = c.key === activeCKey;
    const isFromFocus = Boolean(focusPos && c.fromPos === focusPos);
    const inCombo = comboCKeys.has(c.key);
    // Edges are ONLY clickable once a source pose node is selected (focusPos) and only for its outgoing edges!
    const clickable = isFromFocus;

    let op = 0.28;
    if (focusPos) op = isFromFocus ? 1.0 : 0.11;
    else if (dimNonCombo) op = isAct ? 1.0 : (inCombo ? 0.72 : 0.12);
    else if (isAct) op = 0.95;

    let pathD, mx, my;
    if (c.isSelf) {
      // Teardrop self-loop pointing cleanly outward into an open sector
      const ang = (a.loopDeg || 0) * Math.PI / 180;
      const spread = 28 * Math.PI / 180;
      const rx = 52, ry = 21;
      const sx = a.x + Math.cos(ang - spread) * rx;
      const sy = a.y + Math.sin(ang - spread) * ry;
      const ex = a.x + Math.cos(ang + spread) * rx;
      const ey = a.y + Math.sin(ang + spread) * ry;
      const ctrlLen = (Math.abs(Math.sin(ang)) > 0.7) ? 62 : 76;
      const ctrlSpread = 34 * Math.PI / 180;
      const c1x = a.x + Math.cos(ang - ctrlSpread) * (rx * 0.65 + ctrlLen);
      const c1y = a.y + Math.sin(ang - ctrlSpread) * (ry * 0.65 + ctrlLen);
      const c2x = a.x + Math.cos(ang + ctrlSpread) * (rx * 0.65 + ctrlLen);
      const c2y = a.y + Math.sin(ang + ctrlSpread) * (ry * 0.65 + ctrlLen);
      pathD = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${ex.toFixed(1)} ${ey.toFixed(1)}`;
      mx = 0.125 * sx + 0.375 * c1x + 0.375 * c2x + 0.125 * ex;
      my = 0.125 * sy + 0.375 * c1y + 0.375 * c2y + 0.125 * ey;
    } else {
      const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist, uy = dy / dist;
      const nx = -uy, ny = ux;
      const hasReverse = pairSet.has(`${c.toPos}->${c.fromPos}`);
      const curve = hasReverse ? -28 : -16;
      // Elliptical padding around 108x44 node box so arrowheads touch the border cleanly
      const padFrom = Math.hypot(ux * 54, uy * 23);
      const padTo = Math.hypot(ux * 54, uy * 23) + 4;
      const sx = a.x + ux * padFrom, sy = a.y + uy * padFrom;
      const ex = b.x - ux * padTo, ey = b.y - uy * padTo;
      const cx = (sx + ex) * 0.5 + nx * curve, cy = (sy + ey) * 0.5 + ny * curve;
      pathD = `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
      const bt = 0.50, mt = 1 - bt;
      mx = mt * mt * sx + 2 * mt * bt * cx + bt * bt * ex;
      my = mt * mt * sy + 2 * mt * bt * cy + bt * bt * ey;
    }
    state.corridorAnchors[c.key] = { x: mx, y: my };

    const isLit = isFromFocus || isAct || (dimNonCombo && inCombo);
    const stroke = isAct ? '#ef4444' : (isLit ? beatCol : tc.muted);
    const marker = isAct ? 'url(#arr-act)' : (isLit ? 'url(#arr-beat)' : 'url(#arr-dim)');
    const strokeW = isAct ? 3.2 : (isFromFocus ? 2.6 : 1.5);
    const showBadge = isFromFocus || isAct;

    const svgChunk = `
      <g ${clickable ? `class="edge-hit" data-corridor="${c.key}"` : ''} style="opacity:${op};pointer-events:${clickable ? 'auto' : 'none'};cursor:${clickable ? 'pointer' : 'default'}">
        ${clickable ? `<path d="${pathD}" fill="none" stroke="transparent" stroke-width="16"/>` : ''}
        <path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="${strokeW}" marker-end="${marker}"/>
        ${showBadge ? `<g transform="translate(${mx.toFixed(1)},${my.toFixed(1)})">
          <rect x="-14" y="-9" width="28" height="18" rx="9" fill="${tc.card}" stroke="${stroke}" stroke-width="1.5"/>
          <text x="0" y="3.5" text-anchor="middle" font-size="10" font-weight="700" font-family="ui-monospace,monospace" fill="${stroke}">${c.moves.length}</text>
        </g>` : ''}
      </g>`;

    if (isFromFocus || isAct) litEdgesSvg += svgChunk;
    else dimEdgesSvg += svgChunk;
  }

  let nodesSvg = '';
  for (const n of GRAPH_NODES) {
    const p = state.nodePos[n.pos];
    const isFocused = n.pos === focusPos;
    const isAct = n.pos === activeFromPos || n.pos === activeToPos;
    const inCombo = comboNodePos.has(n.pos);

    let op = 1;
    if (focusPos && !reachableFromFocus.has(n.pos)) op = 0.42;
    else if (dimNonCombo && !inCombo && !isAct) op = 0.28;

    const outCount = corridors.filter(c => c.fromPos === n.pos).reduce((acc, c) => acc + c.moves.length, 0);
    const ringCol = isFocused ? '#ef4444' : (isAct ? '#ef4444' : beatCol);
    const strokeW = isFocused ? 3.2 : (isAct ? 2.6 : 1.8);

    nodesSvg += `
      <g class="node-group" data-gnode="${n.pos}" transform="translate(${p.x},${p.y})" style="opacity:${op};cursor:pointer">
        ${isFocused ? `<rect x="-58" y="-26" width="116" height="52" rx="15" fill="none" stroke="#ef4444" stroke-width="1.5" stroke-opacity="0.35"/>` : ''}
        <rect x="-54" y="-22" width="108" height="44" rx="13" fill="${tc.card}" stroke="${ringCol}" stroke-width="${strokeW}"/>
        <text x="0" y="-2" text-anchor="middle" font-size="12" font-weight="700" fill="${tc.fg}">${n.label}</text>
        <text x="0" y="13" text-anchor="middle" font-size="9.5" font-family="ui-monospace,monospace" fill="${tc.muted}">${outCount} ${outCount === 1 ? 'move' : 'moves'} (${beat === 1 ? '123' : '567'})</text>
      </g>`;
  }

  svg.setAttribute('viewBox', '0 0 640 460');
  svg.innerHTML = `${defs}<g id="graph-root" transform="translate(${state.view.x},${state.view.y}) scale(${state.view.scale})">${dimEdgesSvg}${nodesSvg}${litEdgesSvg}</g>`;

  const toast = document.getElementById('graph-toast');
  if (toast) {
    if (focusPos) {
      const lbl = GRAPH_NODES.find(n => n.pos === focusPos)?.label || focusPos;
      toast.textContent = `${lbl} (${beat === 1 ? '123' : '567'}) · Click a lit edge for moves · Click canvas to clear`;
    } else {
      toast.textContent = `Click a pose node to explore outgoing moves (${beat === 1 ? '123' : '567'})`;
    }
  }

  svg.querySelectorAll('[data-gnode]').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const pos = el.dataset.gnode;
      const pdef = GRAPH_DATA.positions[pos];
      const defH = pdef.default_hand;
      const defHi = pdef.default_high || GRAPH_DATA.hands[defH]?.default_high || 'none';
      let defSt = pdef.default_stance || 'neutral';
      if (!checkStanceCompatibility(defSt, pos, defH, state.graphBeat).ok) {
        defSt = Object.keys(GRAPH_DATA.stance_preps).find(s => checkStanceCompatibility(s, pos, defH, state.graphBeat).ok) || 'neutral';
      }
      state.graphFocusPos = pos;
      closePopover();
      state.activeComboId = ''; document.getElementById('combo-select').value = '';
      state.comboPlaying = false; state.mode3d = 'node'; state.edgeMoveId = null;
      setCurState({ position: pos, hands: defH, hand_high: defHi, stance_prep: defSt, beat: state.graphBeat });
    });
  });

  svg.querySelectorAll('[data-corridor]').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      openCorridorPopover(el.dataset.corridor, corridors.find(c => c.key === el.dataset.corridor));
    });
  });
}

function closePopover() {
  state.popover = null;
  const pop = document.getElementById('graph-popover');
  pop.classList.add('hidden'); pop.classList.remove('flex');
}

function positionGraphPopover(pop) {
  if (!pop) return;
  if (typeof window !== 'undefined' && window.innerWidth >= 720) {
    pop.style.left = 'auto';
    pop.style.right = 'calc(100% + 10px)';
    pop.style.top = '0px';
  } else {
    pop.style.left = 'auto';
    pop.style.right = '8px';
    pop.style.top = '8px';
  }
}

function openCorridorPopover(ckey, corridor) {
  if (!corridor) return;
  const pop = document.getElementById('graph-popover');
  const fromLbl = GRAPH_NODES.find(n => n.pos === corridor.fromPos)?.label || corridor.fromPos;
  const toLbl = GRAPH_NODES.find(n => n.pos === corridor.toPos)?.label || corridor.toPos;
  const titleStr = corridor.isSelf
    ? `${fromLbl} ↻ (${corridor.beat === 1 ? '123' : '567'} · ${corridor.moves.length})`
    : `${fromLbl} → ${toLbl} (${corridor.beat === 1 ? '123' : '567'} · ${corridor.moves.length})`;
  pop.innerHTML = `
    <div class="px-3 py-2 border-b border-[var(--border)] flex items-center justify-between">
      <span class="font-semibold font-mono text-[11px]">${escapeHtml(titleStr)}</span>
      <button id="pop-close" class="text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer">✕</button>
    </div>
    <div class="p-1.5 overflow-y-auto scrollbar-thin space-y-0.5">
      ${corridor.moves.map(mid => {
        const m = GRAPH_DATA.moves[mid];
        const beatTag = m.motion?.full_bar ? '8-beat' : (corridor.beat === 1 ? '123' : '567');
        return `<button data-pop-move="${mid}" class="w-full text-left px-2 py-1.5 rounded hover:bg-[var(--background)] cursor-pointer">
          <div class="font-medium text-[11.5px]">${escapeHtml(m.full_name)}</div>
          <div class="text-[10px] text-[var(--muted-foreground)] font-mono">${escapeHtml(GRAPH_DATA.families[m.family].name)} · ${beatTag} · in:[${(m.precondition.hands||[]).slice(0,3).map(shortHand).join(',')}]</div>
        </button>`;
      }).join('')}
    </div>`;
  positionGraphPopover(pop);
  pop.classList.remove('hidden'); pop.classList.add('flex');
  pop.querySelector('#pop-close')?.addEventListener('click', closePopover);
  pop.querySelectorAll('[data-pop-move]').forEach(btn => btn.addEventListener('click', () => {
    const mid = btn.dataset.popMove;
    const { startSt, endSt } = buildCanonicalStateForMove(mid, {
      fromPos: corridor.fromPos,
      fromBeat: corridor.beat,
      toPos: corridor.toPos,
    });
    exitComboToEdge(mid, startSt, endSt);
    closePopover();
  }));
}

// ============================================================
// 7. INSPECTOR PANEL (TECHNICAL DETAIL & COMBO STEPS)
// ============================================================
function renderInspector() {
  const el = document.getElementById('inspector');
  const tr = getActiveTransition();

  let comboStepsHtml = '';
  if (state.mode3d === 'combo' && state.activeComboId && GRAPH_DATA.combos[state.activeComboId]) {
    const c = GRAPH_DATA.combos[state.activeComboId];
    comboStepsHtml = `
      <div class="space-y-1.5 pb-2.5 border-b border-[var(--border)]">
        <div class="flex items-center justify-between gap-2">
          <div class="text-[10.5px] uppercase tracking-wider text-[var(--muted-foreground)] font-semibold truncate">${escapeHtml(c.name || state.activeComboId)}</div>
          <span class="text-[10px] font-mono text-[var(--muted-foreground)] shrink-0">${c.steps.length} moves</span>
        </div>
        <div class="space-y-1 max-h-[175px] overflow-y-auto scrollbar-thin pr-0.5">
          ${c.steps.map((st, idx) => {
            const mObj = GRAPH_DATA.moves[st.move];
            const isActive = idx === state.comboStepIdx;
            const beatCol = st.beats === '123567' ? '#8b5cf6' : (st.beats === '123' ? 'var(--warning)' : 'var(--primary)');
            const l567Obj = (st.leader_567 && st.leader_567 !== 'basic') ? GRAPH_DATA.moves[st.leader_567] : null;
            return `<button type="button" data-combo-jump="${idx}" class="w-full text-left px-2 py-1.5 rounded-lg border text-[11px] flex items-center justify-between gap-2 transition cursor-pointer ${
              isActive
                ? 'border-[var(--primary)] surf-primary-soft font-semibold text-[var(--foreground)]'
                : 'border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="px-1 py-0.5 rounded font-mono text-[9.5px] font-bold shrink-0" style="background:${beatCol};color:#fff">B${st.bar}·${st.beats}</span>
                <span class="truncate">${escapeHtml(mObj?.full_name || st.move)}${l567Obj ? ` <span class="text-[10px] text-[var(--primary)] font-normal">+ 567: ${escapeHtml(l567Obj.full_name)}</span>` : ''}</span>
              </div>
              <span class="font-mono text-[10px] opacity-75 shrink-0">${idx + 1}/${c.steps.length}</span>
            </button>`;
          }).join('')}
        </div>
      </div>`;
  }

  if (tr) {
    const m = GRAPH_DATA.moves[tr.moveId];
    const fam = GRAPH_DATA.families[m.family];
    const fw = resolveFootworkPreset(m, tr.startSt.beat, tr.startSt.position);
    const pre = m.precondition;
    const l567Move = tr.leader567 ? GRAPH_DATA.moves[tr.leader567] : null;
    const l567DetailHtml = l567Move ? `
      <div class="px-2.5 py-1.5 rounded-lg bg-[var(--background)] border border-[var(--primary)]/40 text-[11px] flex items-center justify-between gap-2">
        <span class="text-[10px] uppercase tracking-wider text-[var(--muted-foreground)] font-semibold shrink-0">567 Leader Action</span>
        <span class="font-semibold text-[var(--primary)] truncate">${escapeHtml(l567Move.full_name)}</span>
      </div>` : '';
    el.innerHTML = `
      ${comboStepsHtml}
      <div class="flex items-start justify-between gap-2">
        <div>
          <div class="text-[11px] uppercase tracking-wider text-[var(--muted-foreground)] font-semibold">${escapeHtml(fam.name)}</div>
          <h2 class="text-sm font-bold leading-snug">${escapeHtml(m.full_name)}</h2>
        </div>
        <span class="px-2 py-0.5 rounded-full font-mono text-[11px] font-bold shrink-0" style="background:${m.motion?.full_bar?'#8b5cf6':(tr.startSt.beat===1?'var(--warning)':'var(--primary)')};color:#fff">${m.motion?.full_bar?'123567':(tr.startSt.beat===1?'123':'567')}</span>
      </div>
      ${l567DetailHtml}
      <p class="text-xs text-[var(--muted-foreground)] leading-relaxed">${escapeHtml(m.description)}</p>
      <div class="grid grid-cols-2 gap-2 text-[11px]">
        <div class="p-2 rounded-lg bg-[var(--background)] border border-[var(--border)]">
          <div class="text-[10px] uppercase text-[var(--muted-foreground)] font-semibold mb-0.5">Start State</div>
          <div class="font-semibold">${escapeHtml(GRAPH_DATA.positions[tr.startSt.position].name)} · Beat ${tr.startSt.beat}</div>
          <div class="font-mono text-[var(--primary)]">${escapeHtml(tr.startSt.hands)}${escapeHtml(fmtHighTag(tr.startSt.hand_high))}</div>
          <div class="text-[var(--muted-foreground)]">Stance: ${escapeHtml(GRAPH_DATA.stance_preps[tr.startSt.stance_prep].label)}</div>
        </div>
        <div class="p-2 rounded-lg bg-[var(--background)] border border-[var(--border)]">
          <div class="text-[10px] uppercase text-[var(--muted-foreground)] font-semibold mb-0.5">End State</div>
          <div class="font-semibold">${escapeHtml(GRAPH_DATA.positions[tr.endSt.position].name)} · Beat ${tr.endSt.beat}</div>
          <div class="font-mono text-[var(--primary)]">${escapeHtml(tr.endSt.hands)}${escapeHtml(fmtHighTag(tr.endSt.hand_high))}</div>
          <div class="text-[var(--muted-foreground)]">Stance: ${escapeHtml(GRAPH_DATA.stance_preps[tr.endSt.stance_prep].label)}</div>
        </div>
      </div>
      <div class="p-2.5 rounded-lg bg-[var(--background)] border border-[var(--border)] text-[11px] space-y-1">
        <div class="text-[10px] uppercase text-[var(--muted-foreground)] font-semibold">Motion &amp; Footwork Parameters</div>
        <div class="font-mono">travel: ${escapeHtml(m.motion.travel)} · turns: L=${m.motion.turns.L_deg}°, F=${m.motion.turns.F_deg}°</div>
        <div class="text-[var(--muted-foreground)]">L footwork: ${(fw.L || []).join(' → ')}</div>
        <div class="text-[var(--muted-foreground)]">F footwork: ${(fw.F || []).join(' → ')}</div>
      </div>
      <div class="text-[11px] text-[var(--muted-foreground)]">
        <span class="font-semibold text-[var(--foreground)]">Preconditions:</span>
        pos=[${pre.positions.join(', ')}] · beat=[${pre.beats.join(', ')}] · stance=[${pre.stances.join(', ')}] · hands=[${pre.hands.map(shortHand).join(', ')}] · high=[${(pre.hand_high || ['any']).join(', ')}]
      </div>`;
    el.querySelectorAll('[data-combo-jump]').forEach(btn => btn.addEventListener('click', () => {
      jumpToComboStep(Number(btn.dataset.comboJump));
    }));
    return;
  }

  // Static State Inspector
  const st = state.curState;
  const posDef = GRAPH_DATA.positions[st.position];
  const hDef = GRAPH_DATA.hands[st.hands];
  const sDef = GRAPH_DATA.stance_preps[st.stance_prep];
  const bDef = GRAPH_DATA.primitives.beats[st.beat];
  const availMoves = Object.values(GRAPH_DATA.moves).filter(m => checkMovePrecondition(m, st).ok);
  const hiLabel = (!st.hand_high || st.hand_high === 'none') ? 'Normal (Mid)' : `High: ${st.hand_high}`;

  el.innerHTML = `
    <div class="flex items-start justify-between gap-2">
      <div>
        <div class="text-[11px] uppercase tracking-wider text-[var(--muted-foreground)] font-semibold">Current 5D Orthogonal State</div>
        <h2 class="text-sm font-bold">${escapeHtml(posDef.name)} · Beat ${st.beat} (${st.beat===1?'123':'567'})</h2>
      </div>
      <span class="px-2 py-0.5 rounded-full text-[11px] font-mono border border-[var(--border)]">${availMoves.length} moves ready</span>
    </div>
    <div class="grid grid-cols-2 gap-2 text-[11px]">
      <div class="p-2 rounded-lg bg-[var(--background)] border border-[var(--border)]">
        <div class="text-[10px] uppercase text-[var(--muted-foreground)] font-semibold">Hands &amp; High Flag</div>
        <div class="font-mono font-bold text-[var(--primary)] mt-0.5">${escapeHtml(st.hands)}${escapeHtml(fmtHighTag(st.hand_high))}</div>
        <div class="text-[var(--muted-foreground)] mt-0.5">${escapeHtml(hDef.label)}</div>
        <div class="text-[10px] text-[var(--muted-foreground)] mt-0.5">${escapeHtml(hiLabel)} · ${CROSS_EN[hDef.crossing]}</div>
      </div>
      <div class="p-2 rounded-lg bg-[var(--background)] border border-[var(--border)]">
        <div class="text-[10px] uppercase text-[var(--muted-foreground)] font-semibold">Stance &amp; Weight</div>
        <div class="font-semibold mt-0.5">${escapeHtml(sDef.label)}</div>
        <div class="text-[var(--muted-foreground)] mt-0.5">${escapeHtml(sDef.description)}</div>
        <div class="text-[10px] text-[var(--muted-foreground)] mt-0.5">Weight: L=${bDef.default_weights.L_weight}, F=${bDef.default_weights.F_weight}</div>
      </div>
    </div>
    <div class="p-2.5 rounded-lg bg-[var(--background)] border border-[var(--border)] text-[11px]">
      <div class="text-[10px] uppercase text-[var(--muted-foreground)] font-semibold mb-1.5">Four-Hand Low-Level Geometry</div>
      <div class="grid grid-cols-2 gap-1.5 font-mono text-[10.5px]">
        ${['L.L', 'L.R', 'F.L', 'F.R'].map(k => `<div class="px-2 py-1 rounded bg-[var(--card)] border border-[var(--border)] flex justify-between"><span class="font-bold">${k}</span><span class="text-[var(--muted-foreground)] truncate ml-1">${escapeHtml(ANCHOR_EN[hDef.slots[k]] || hDef.slots[k])}</span></div>`).join('')}
      </div>
    </div>`;
}

// ============================================================
// 7B. FLOATING HUD PANEL MANAGER, NARROW MUTUAL EXCLUSION & ABOUT MODAL
// ============================================================
function isNarrowViewport() {
  return typeof window !== 'undefined' && window.innerWidth < 1024;
}

function positionTopCenterHud() {
  const hud = document.getElementById('top-center-hud');
  const main = document.getElementById('stage-main');
  const poseWrap = document.getElementById('pose-control-wrap');
  if (!hud || !main) return;
  if (!state.uiPanels.poseOpen || !poseWrap) {
    hud.style.top = '12px';
    return;
  }
  const mRect = main.getBoundingClientRect?.();
  const pRect = poseWrap.getBoundingClientRect?.();
  const hRect = hud.getBoundingClientRect?.();
  if (!mRect || !pRect || !hRect || mRect.width <= 0) {
    hud.style.top = '12px';
    return;
  }
  const centerLeft = mRect.left + (mRect.width - Math.max(hRect.width, 160)) / 2;
  if (pRect.right + 10 > centerLeft) {
    hud.style.top = `${Math.max(12, Math.round(pRect.bottom - mRect.top + 8))}px`;
  } else {
    hud.style.top = '12px';
  }
}

function syncPanelsUI({ renderCanvas = false } = {}) {
  const anyLeftOpen = state.uiPanels.poseOpen || state.uiPanels.moveOpen;
  if (isNarrowViewport() && anyLeftOpen && (state.uiPanels.graphOpen || state.uiPanels.detailOpen)) {
    state.uiPanels.graphOpen = false;
    state.uiPanels.detailOpen = false;
  }

  const poseWrap = document.getElementById('pose-control-wrap');
  const poseExpand = document.getElementById('btn-pose-expand');
  if (poseWrap && poseExpand) {
    poseWrap.classList.toggle('hidden', !state.uiPanels.poseOpen);
    poseExpand.classList.toggle('hidden', state.uiPanels.poseOpen);
    poseExpand.classList.toggle('inline-flex', !state.uiPanels.poseOpen);
  }

  const cmdPanel = document.getElementById('stage-cmd-panel');
  const moveExpand = document.getElementById('btn-move-expand');
  if (cmdPanel && moveExpand) {
    const showCmd = state.mode3d === 'combo' ? true : state.uiPanels.moveOpen;
    cmdPanel.classList.toggle('hidden', !showCmd);
    cmdPanel.classList.toggle('flex', showCmd);
    moveExpand.classList.toggle('hidden', showCmd);
    moveExpand.classList.toggle('inline-flex', !showCmd);
  }

  const graphCard = document.getElementById('graph-card');
  const graphToggle = document.getElementById('btn-graph-toggle');
  if (graphCard && graphToggle) {
    graphCard.classList.toggle('hidden', !state.uiPanels.graphOpen);
    graphCard.classList.toggle('flex', state.uiPanels.graphOpen);
    graphToggle.classList.toggle('hidden', state.uiPanels.graphOpen);
    graphToggle.classList.toggle('inline-flex', !state.uiPanels.graphOpen);
    if (state.uiPanels.graphWidth != null) {
      const maxW = Math.max(300, (typeof window !== 'undefined' ? window.innerWidth : 1280) - 48);
      state.uiPanels.graphWidth = clamp(state.uiPanels.graphWidth, 280, Math.min(maxW, 880));
      graphCard.style.width = `${Math.round(state.uiPanels.graphWidth)}px`;
    } else {
      graphCard.style.width = '';
    }
    if (state.uiPanels.graphHeight != null) {
      const maxH = Math.max(220, (typeof window !== 'undefined' ? window.innerHeight : 800) - 180);
      state.uiPanels.graphHeight = clamp(state.uiPanels.graphHeight, 190, Math.min(maxH, 680));
      graphCard.style.height = `${Math.round(state.uiPanels.graphHeight)}px`;
    } else {
      graphCard.style.height = '';
    }
  }

  const detailCard = document.getElementById('detail-card');
  const detailToggle = document.getElementById('btn-detail-toggle');
  const detailText = document.getElementById('detail-toggle-text');
  const detailTitle = document.getElementById('detail-card-title');
  const detailChevron = document.getElementById('detail-toggle-chevron');
  const isCombo = state.mode3d === 'combo';
  const hasMove = Boolean(getActiveTransition());
  const label = isCombo ? 'Combo Steps / Detail' : (hasMove ? 'Move Detail' : 'Pose Detail');

  if (detailText) detailText.textContent = label;
  if (detailTitle) detailTitle.textContent = label;
  if (detailChevron) detailChevron.textContent = state.uiPanels.detailOpen ? '▾' : '▴';
  if (detailCard) {
    detailCard.classList.toggle('hidden', !state.uiPanels.detailOpen);
    detailCard.classList.toggle('flex', state.uiPanels.detailOpen);
    if (state.uiPanels.graphOpen) {
      const gHExpr = state.uiPanels.graphHeight != null
        ? `${Math.round(state.uiPanels.graphHeight)}px`
        : 'clamp(220px, 34vh, 325px)';
      detailCard.style.maxHeight = `max(130px, min(48vh, calc(100vh - ${gHExpr} - 180px)))`;
    } else {
      detailCard.style.maxHeight = 'min(54vh, calc(100vh - 190px))';
    }
  }
  if (detailToggle) {
    detailToggle.classList.toggle('border-[var(--primary)]', state.uiPanels.detailOpen);
  }

  positionTopCenterHud();
  if (renderCanvas) render3D();
}

function setPoseOpen(open) {
  state.uiPanels.poseOpen = Boolean(open);
  if (state.uiPanels.poseOpen && isNarrowViewport()) {
    state.uiPanels.graphOpen = false;
    state.uiPanels.detailOpen = false;
    closePopover();
  }
  syncPanelsUI({ renderCanvas: true });
}

function setMoveOpen(open) {
  state.uiPanels.moveOpen = Boolean(open);
  if (state.uiPanels.moveOpen && isNarrowViewport()) {
    state.uiPanels.graphOpen = false;
    state.uiPanels.detailOpen = false;
    closePopover();
  }
  syncPanelsUI({ renderCanvas: true });
}

function setGraphOpen(open) {
  state.uiPanels.graphOpen = Boolean(open);
  if (state.uiPanels.graphOpen && isNarrowViewport()) {
    state.uiPanels.poseOpen = false;
    state.uiPanels.moveOpen = false;
  }
  if (!state.uiPanels.graphOpen) closePopover();
  syncPanelsUI({ renderCanvas: true });
  if (state.uiPanels.graphOpen) renderGraph();
}

function setDetailOpen(open) {
  state.uiPanels.detailOpen = Boolean(open);
  if (state.uiPanels.detailOpen && isNarrowViewport()) {
    state.uiPanels.poseOpen = false;
    state.uiPanels.moveOpen = false;
  }
  syncPanelsUI({ renderCanvas: true });
}

function openAboutModal() {
  const modal = document.getElementById('about-modal');
  if (!modal) return;
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeAboutModal() {
  const modal = document.getElementById('about-modal');
  if (!modal) return;
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

// ============================================================
// 8. NAVIGATION, COMBO PLAYBACK, SEARCH & MAIN LOOP
// ============================================================
function setCurState(nextSt) {
  state.activeComboId = '';
  state.comboStepIdx = -1;
  state.comboPlaying = false;
  const sel = document.getElementById('combo-select');
  if (sel) sel.value = '';
  const stepper = document.getElementById('combo-stepper');
  if (stepper) { stepper.classList.add('hidden'); stepper.classList.remove('flex'); }
  state.curState = { ...nextSt };
  state.graphBeat = nextSt.beat;
  state.mode3d = 'node';
  state.edgeMoveId = null;
  state.edgeLeader567 = null;
  clearPreview();
  refreshAll();
}

function exitComboToEdge(moveId, startSt, endSt, leader567 = null) {
  state.activeComboId = '';
  state.comboStepIdx = -1;
  state.comboPlaying = false;
  document.getElementById('combo-select').value = '';
  const stepper = document.getElementById('combo-stepper');
  stepper.classList.add('hidden'); stepper.classList.remove('flex');
  const m = GRAPH_DATA.moves[moveId];
  state.mode3d = 'edge';
  state.edgeMoveId = moveId;
  state.edgeLeader567 = m?.mid_state ? (leader567 || m.leader_567_default || 'basic') : null;
  state.edgeStartState = { ...startSt };
  state.edgeEndState = { ...endSt };
  state.graphBeat = startSt.beat;
  state.u3d = 0; state.playing3d = true;
  syncPlayBtn();
  refreshAll();
}

function selectCombo(cid, autoPlay = false) {
  state.activeComboId = cid;
  state.graphFocusPos = null;
  const stepper = document.getElementById('combo-stepper');
  if (!cid || !GRAPH_DATA.combos[cid]) {
    state.comboStepIdx = -1; state.comboPlaying = false; state.playing3d = false;
    stepper.classList.add('hidden'); stepper.classList.remove('flex');
    state.mode3d = 'node';
    syncPlayBtn();
    refreshAll();
    return;
  }
  state.mode3d = 'combo';
  state.slotFlipped = false;
  state.comboStepIdx = 0;
  state.graphBeat = GRAPH_DATA.combos[cid].steps[0]?.resolved_in?.beat || 1;
  state.u3d = 0;
  const scrub = document.getElementById('scrub-3d');
  if (scrub) scrub.value = '0';
  state.comboPlaying = Boolean(autoPlay);
  state.playing3d = Boolean(autoPlay);
  stepper.classList.remove('hidden'); stepper.classList.add('flex');
  // Immediately show Combo Steps / Detail even before clicking Play Combo
  state.uiPanels.detailOpen = true;
  if (isNarrowViewport()) {
    state.uiPanels.poseOpen = false;
    state.uiPanels.moveOpen = false;
  }
  updateComboStepperUI();
  syncPlayBtn();
  refreshAll();
}

function jumpToComboStep(targetIdx) {
  const c = GRAPH_DATA.combos[state.activeComboId];
  if (!c || targetIdx < 0 || targetIdx >= c.steps.length) return;
  let flipped = false;
  for (let i = 0; i < targetIdx; i++) {
    const m = GRAPH_DATA.moves[c.steps[i].move];
    if (m?.motion?.travel === 'cbl_right' || m?.motion?.travel === 'cbl_left_apache') flipped = !flipped;
  }
  state.slotFlipped = flipped;
  state.comboStepIdx = targetIdx;
  state.graphBeat = c.steps[targetIdx]?.resolved_in?.beat || 1;
  state.u3d = 0;
  state.playing3d = true;
  rhythm.reanchor(0);
  updateComboStepperUI();
  syncPlayBtn();
  refreshAll();
}

function updateComboStepperUI() {
  const c = GRAPH_DATA.combos[state.activeComboId];
  if (!c) return;
  const st = c.steps[state.comboStepIdx];
  document.getElementById('combo-step-label').textContent = `Bar ${st.bar} (${st.beats}) · ${state.comboStepIdx + 1}/${c.steps.length}`;
}

function stepCombo(delta, preserveClock = false) {
  const c = GRAPH_DATA.combos[state.activeComboId];
  if (!c) return;
  const prevIdx = state.comboStepIdx;
  const nextIdx = (prevIdx + delta + c.steps.length) % c.steps.length;
  // Recompute slotFlipped deterministically from step 0..nextIdx-1
  let flipped = false;
  for (let i = 0; i < nextIdx; i++) {
    const m = GRAPH_DATA.moves[c.steps[i].move];
    if (m?.motion?.travel === 'cbl_right' || m?.motion?.travel === 'cbl_left_apache') flipped = !flipped;
  }
  state.slotFlipped = flipped;
  state.comboStepIdx = nextIdx;
  state.graphBeat = c.steps[nextIdx]?.resolved_in?.beat || 1;
  if (!preserveClock) {
    state.u3d = 0;
    rhythm.reanchor(0);
  }
  updateComboStepperUI();
  refreshAll();
}
