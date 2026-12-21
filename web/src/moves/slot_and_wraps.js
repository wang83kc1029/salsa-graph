// ============================================================
// MOVE FAMILIES: CBL, INSIDE/OUTSIDE TURNS, HAIR COMBS, WRAPS & BASIC
// ============================================================

function evaluateSlotAndWrapHands(ctx) {
  const { style, startSt, endSt, u, m, s, handBlend, dirSign, baseYawL, baseYawF, L, F, feetL, feetF, tStart, tEnd, fHead, hands } = ctx;
  let { activeHolds, contacts, armPoleOverrides } = ctx;

  if (style === 'outside_turn_LR') {
    const halo = Math.sin(Math.PI * smoother(clamp((m - 0.06) / 0.84, 0, 1)));
    const lrPos = V.lerp(V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], s), fHead, halo * 0.90);
    hands['L.L'] = lrPos; hands['F.R'] = lrPos;
    const cp = smoother(clamp((m - 0.65) / 0.35, 0, 1));
    hands['L.R'] = V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], cp);
    hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], cp);
    activeHolds = m > 0.82 ? tEnd.activeHolds : [{ pair: ['L.L', 'F.R'], pos: lrPos, place: 'F.head_above', grip: 'L_under_F' }];
    contacts = [];
  } else if (style === 'outside_turn_high_RR') {
    const halo = Math.sin(Math.PI * smoother(clamp((m - 0.04) / 0.86, 0, 1)));
    const rrPos = V.lerp(V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], s), fHead, halo * 0.92);
    if (endSt.hands === 'RR') {
      hands['L.R'] = rrPos; hands['F.R'] = rrPos;
    } else {
      hands['L.R'] = m < 0.76 ? rrPos : V.lerp(rrPos, tEnd.hands['L.R'], smoother((m - 0.76) / 0.24));
      hands['F.R'] = m < 0.76 ? rrPos : V.lerp(rrPos, tEnd.hands['F.R'], smoother((m - 0.76) / 0.24));
    }
    const cp = smoother(clamp((m - 0.66) / 0.34, 0, 1));
    hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], cp);
    hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], cp);
    activeHolds = m > 0.84 ? tEnd.activeHolds : [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'F.head_above', grip: 'handshake' }];
    contacts = [];
  } else if (style === 'outside_turn_high_RL' || style === 'apache_outside_turn_RL') {
    const halo = Math.sin(Math.PI * smoother(clamp((m - 0.04) / 0.86, 0, 1)));
    const rlPos = V.lerp(V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], s), fHead, halo * 0.90);
    hands['L.R'] = rlPos; hands['F.L'] = rlPos;
    const freeLL = anchorWorld('free_low', L, F, 'L', -1), freeFR = anchorWorld('free_low', L, F, 'F', 1);
    if (m < 0.28) {
      const lrPos = tStart.hands['L.L'];
      hands['L.L'] = lrPos; hands['F.R'] = lrPos;
      activeHolds = [{ pair: ['L.R', 'F.L'], pos: rlPos, place: 'F.head_above', grip: 'L_under_F' }, { pair: ['L.L', 'F.R'], pos: lrPos, place: 'between_mid', grip: 'L_under_F' }];
    } else if (m < 0.68) {
      const rp = smoother((m - 0.28) / 0.40);
      hands['L.L'] = V.lerp(tStart.hands['L.L'], freeLL, rp); hands['F.R'] = V.lerp(tStart.hands['F.R'], freeFR, rp);
      activeHolds = [{ pair: ['L.R', 'F.L'], pos: rlPos, place: 'F.head_above', grip: 'L_under_F' }];
    } else {
      const cp = smoother((m - 0.68) / 0.32);
      hands['L.L'] = V.lerp(freeLL, tEnd.hands['L.L'], cp); hands['F.R'] = V.lerp(freeFR, tEnd.hands['F.R'], cp);
      activeHolds = m > 0.82 ? tEnd.activeHolds : [{ pair: ['L.R', 'F.L'], pos: rlPos, place: 'between_mid', grip: 'L_under_F' }];
    }
    contacts = [];
  } else if (style === 'f_hair_comb_closed') {
    const lrPos = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], s);
    hands['L.L'] = lrPos;
    hands['F.R'] = startSt.hands === 'RL' ? V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], s) : lrPos;
    const flPath = [[0, tStart.hands['F.L']], [0.34, localToWorld(F, 0.03, 1.85, -0.05)], [0.54, localToWorld(F, -0.19, 1.67, -0.08)], [0.72, localToWorld(F, -0.22, 1.43, -0.17)], [0.84, localToWorld(F, -0.06, 1.34, -0.26)], [1, tEnd.hands['F.L']]];
    hands['F.L'] = evalArc(flPath, m);
    if (m < 0.44) {
      hands['L.R'] = hands['F.L'];
      activeHolds = [{ pair: ['L.R', 'F.L'], pos: hands['L.R'], place: 'F.head_above', grip: 'L_under_F' }];
      if (startSt.hands !== 'RL') activeHolds.unshift({ pair: ['L.L', 'F.R'], pos: lrPos, place: 'between_mid', grip: 'L_under_F' });
      contacts = [];
    } else {
      const p = smoother((m - 0.44) / 0.56);
      hands['L.R'] = V.lerp(evalArc(flPath, 0.44), tEnd.hands['L.R'], p);
      activeHolds = (startSt.hands !== 'RL' || p > 0.68) ? tEnd.activeHolds : [];
      contacts = p > 0.62 ? tEnd.contacts : [];
    }
  } else if (style === 'f_hair_comb_RL_open') {
    const lrPos = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], s);
    hands['L.L'] = lrPos;
    hands['F.R'] = startSt.hands === 'RL' ? V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], s) : lrPos;
    const flPath = [[0, tStart.hands['F.L']], [0.34, localToWorld(F, 0.03, 1.85, -0.05)], [0.54, localToWorld(F, -0.19, 1.67, -0.08)], [0.72, localToWorld(F, -0.22, 1.43, -0.17)], [0.84, localToWorld(F, -0.06, 1.28, -0.26)], [1, tEnd.hands['F.L']]];
    hands['F.L'] = evalArc(flPath, m);
    if (m < 0.44) {
      hands['L.R'] = hands['F.L'];
      activeHolds = [{ pair: ['L.R', 'F.L'], pos: hands['L.R'], place: 'F.head_above', grip: 'L_under_F' }];
      if (startSt.hands !== 'RL') activeHolds.unshift({ pair: ['L.L', 'F.R'], pos: lrPos, place: 'between_mid', grip: 'L_under_F' });
    } else {
      const p = smoother((m - 0.44) / 0.56);
      hands['L.R'] = V.lerp(evalArc(flPath, 0.44), tEnd.hands['L.R'], p);
      activeHolds = p > 0.72 ? tEnd.activeHolds : (startSt.hands !== 'RL' ? [{ pair: ['L.L', 'F.R'], pos: lrPos, place: 'between_mid', grip: 'L_under_F' }] : []);
    }
    contacts = [];
  } else if (style === 'f_hair_comb_RR_open') {
    const frPath = [[0, tStart.hands['F.R']], [0.34, localToWorld(F, 0.03, 1.85, 0.06)], [0.54, localToWorld(F, -0.19, 1.67, 0.09)], [0.74, localToWorld(F, -0.22, 1.43, 0.18)], [0.86, localToWorld(F, -0.06, 1.28, 0.26)], [1, tEnd.hands['F.R']]];
    hands['F.R'] = evalArc(frPath, m);
    const cp = smoother(clamp((m - 0.46) / 0.54, 0, 1));
    hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], cp);
    hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], cp);
    if (m < 0.44) {
      hands['L.R'] = hands['F.R'];
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: hands['L.R'], place: 'F.head_above', grip: 'handshake' }];
    } else {
      const p = smoother((m - 0.44) / 0.56);
      hands['L.R'] = V.lerp(evalArc(frPath, 0.44), tEnd.hands['L.R'], p);
      activeHolds = p > 0.72 ? tEnd.activeHolds : [];
    }
    contacts = [];
  } else if (style === 'f_hair_comb_hammerlock') {
    const llPos = localToWorld(F, -0.14, 1.04, 0.15);
    hands['L.L'] = llPos; hands['F.L'] = llPos;
    const frPath = [[0, tStart.hands['F.R']], [0.34, localToWorld(F, 0.03, 1.85, 0.06)], [0.54, localToWorld(F, -0.19, 1.67, 0.09)], [0.74, localToWorld(F, -0.22, 1.43, 0.18)], [0.86, localToWorld(F, -0.07, 1.26, 0.27)], [1, tEnd.hands['F.R']]];
    hands['F.R'] = evalArc(frPath, m);
    if (m < 0.44) {
      hands['L.R'] = hands['F.R'];
      activeHolds = [{ pair: ['L.L', 'F.L'], pos: llPos, place: 'F.R_waist_back', grip: 'L_under_F' }, { pair: ['L.R', 'F.R'], pos: hands['L.R'], place: 'F.head_above', grip: 'handshake' }];
      contacts = [];
    } else {
      const p = smoother((m - 0.44) / 0.56);
      hands['L.R'] = V.lerp(evalArc(frPath, 0.44), tEnd.hands['L.R'], p);
      activeHolds = [{ pair: ['L.L', 'F.L'], pos: llPos, place: 'F.R_waist_back', grip: 'L_under_F' }];
      contacts = p > 0.62 ? [{ hand: 'L.R', target: 'F.L_shoulder_front', pos: hands['L.R'] }] : [];
    }
  } else if (style === 'inside_turn_closed') {
    // Beat 1 (u=0..0.28): L.L-F.R stays at shoulder height guiding F straight into slot while L.R stays on F.back;
    // Beat 2-3 (u=0.28..0.72): L.R releases, L.L-F.R lifts above F's head biased slightly toward L and draws a crisp CCW halo driving -540° Inside Turn;
    // Beat 3.5-4 (u=0.72..1.00): lowers smoothly into Open LR / LR+RL / RL!
    const haloCenter = [F.pos[0] * 0.76 + L.pos[0] * 0.24, 1.72, F.pos[2] * 0.76 + L.pos[2] * 0.24];
    const drivePt = V.lerp(tStart.hands['L.L'], [haloCenter[0], 1.40, haloCenter[2]], 0.55);
    let lrPos;
    if (u < 0.28) {
      lrPos = V.lerp(tStart.hands['L.L'], drivePt, smoother(u / 0.28));
    } else if (u < 0.72) {
      const ht = clamp((u - 0.28) / 0.44, 0, 1);
      const liftW = smoothstep(clamp(ht / 0.24, 0, 1));
      const ang = -Math.PI * 2.1 * smoothstep(ht);
      const rad = 0.060 * Math.sin(Math.PI * ht);
      const haloPt = [haloCenter[0] + Math.cos(ang) * rad, haloCenter[1], haloCenter[2] + Math.sin(ang) * rad];
      lrPos = V.lerp(drivePt, haloPt, liftW);
    } else {
      lrPos = V.lerp(haloCenter, tEnd.hands['L.L'], smoother(clamp((u - 0.72) / 0.24, 0, 1)));
    }
    if (endSt.hands === 'RL') {
      const relP = smoother(clamp((u - 0.72) / 0.24, 0, 1));
      hands['L.L'] = u < 0.72 ? lrPos : V.lerp(haloCenter, tEnd.hands['L.L'], relP);
      hands['F.R'] = u < 0.72 ? lrPos : V.lerp(haloCenter, tEnd.hands['F.R'], relP);
    } else {
      hands['L.L'] = lrPos; hands['F.R'] = lrPos;
    }
    if (u < 0.36) {
      hands['L.R'] = localToWorld(F, -0.13, 1.30, -0.11); hands['F.L'] = localToWorld(L, -0.11, 1.37, 0.19);
      contacts = [{ hand: 'L.R', target: 'F.L_upper_back', pos: hands['L.R'] }];
    } else {
      const rp = smoother(clamp((u - 0.36) / 0.42, 0, 1));
      hands['L.R'] = V.lerp(localToWorld(F, -0.13, 1.30, -0.11), tEnd.hands['L.R'], rp);
      hands['F.L'] = V.lerp(localToWorld(L, -0.11, 1.37, 0.19), tEnd.hands['F.L'], rp);
      contacts = [];
    }
    activeHolds = u > 0.80 ? tEnd.activeHolds : [{ pair: ['L.L', 'F.R'], pos: lrPos, place: u < 0.32 ? 'between_mid' : 'F.head_above', grip: 'L_under_F' }];
  } else if (style === 'inside_turn_shoulder_lead') {
    const fRSh = localToWorld(F, 0.10, 1.38, 0.19), fBack = localToWorld(F, -0.13, 1.30, -0.11), lRSh = localToWorld(L, -0.11, 1.37, 0.19);
    const fLL = anchorWorld('free_mid', L, F, 'L', -1), fLR = anchorWorld('free_mid', L, F, 'L', 1), fFL = anchorWorld('free_mid', L, F, 'F', -1), fFR = anchorWorld('free_mid', L, F, 'F', 1);
    if (m < 0.36) {
      const tp = smoother(clamp(m / 0.24, 0, 1));
      hands['L.L'] = V.lerp(tStart.hands['L.L'], fRSh, tp); hands['L.R'] = fBack; hands['F.L'] = lRSh; hands['F.R'] = V.lerp(tStart.hands['F.R'], fFR, tp);
      activeHolds = []; contacts = [{ hand: 'L.R', target: 'F.L_upper_back', pos: hands['L.R'] }, ...(m > 0.10 ? [{ hand: 'L.L', target: 'F.R_shoulder_front', pos: hands['L.L'] }] : [])];
    } else if (m < 0.74) {
      const rp = smoother((m - 0.36) / 0.38);
      hands['L.L'] = V.lerp(fRSh, fLL, rp); hands['L.R'] = V.lerp(fBack, fLR, rp); hands['F.L'] = V.lerp(lRSh, fFL, rp); hands['F.R'] = fFR;
      activeHolds = []; contacts = [];
    } else {
      const cp = smoother((m - 0.74) / 0.26);
      hands['L.L'] = V.lerp(fLL, tEnd.hands['L.L'], cp); hands['L.R'] = V.lerp(fLR, tEnd.hands['L.R'], cp); hands['F.L'] = V.lerp(fFL, tEnd.hands['F.L'], cp); hands['F.R'] = V.lerp(fFR, tEnd.hands['F.R'], cp);
      activeHolds = cp > 0.65 ? tEnd.activeHolds : []; contacts = [];
    }
  } else if (style === 'inside_turn_hammerlock') {
    const up = smoother(clamp((m - 0.22) / 0.76, 0, 1));
    const llPos = V.lerp(localToWorld(F, -0.14, 1.04, 0.15), tEnd.hands['L.L'], up);
    hands['L.L'] = llPos; hands['F.L'] = llPos;
    if (m < 0.52) {
      hands['L.R'] = localToWorld(F, 0.11, 1.37, -0.19);
      contacts = [{ hand: 'L.R', target: 'F.L_shoulder_front', pos: hands['L.R'] }];
    } else {
      hands['L.R'] = V.lerp(localToWorld(F, 0.11, 1.37, -0.19), tEnd.hands['L.R'], smoother((m - 0.52) / 0.48));
      contacts = [];
    }
    hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], s);
    activeHolds = [{ pair: ['L.L', 'F.L'], pos: llPos, place: up < 0.5 ? 'F.R_waist_back' : 'between_low', grip: 'L_under_F' }];
  } else if (style === 'inside_turn_waist_RR') {
    const waistMid = V.mul(V.add(localToWorld(L, 0.25, 0.96, 0.08), localToWorld(F, 0.25, 0.96, 0.08)), 0.5);
    const rrPos = V.lerp(V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], s), waistMid, Math.sin(Math.PI * smoother(clamp((m - 0.06) / 0.84, 0, 1))) * 0.75);
    if (endSt.hands === 'RR') { hands['L.R'] = rrPos; hands['F.R'] = rrPos; }
    else { hands['L.R'] = m < 0.74 ? rrPos : V.lerp(rrPos, tEnd.hands['L.R'], smoother((m - 0.74) / 0.26)); hands['F.R'] = m < 0.74 ? rrPos : V.lerp(rrPos, tEnd.hands['F.R'], smoother((m - 0.74) / 0.26)); }
    const cp = smoother(clamp((m - 0.62) / 0.36, 0, 1));
    hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], cp); hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], cp);
    activeHolds = m > 0.82 ? tEnd.activeHolds : [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_low', grip: 'handshake' }];
    contacts = [];
  } else if (style === 'inside_turn_high_RR') {
    // Beat 1 (u=0..0.28): waist/chest straight lead forward into slot;
    // Beat 2-3 (u=0.28..0.72): lift R-R overhead (biased toward L so arm never over-stretches!) drawing crisp CCW halo;
    // Beat 3.5-4 (u=0.72..1.00): lower smoothly to Open RR / LR+RL / LR!
    const waistLead = V.mul(V.add(localToWorld(L, 0.25, 1.04, 0.08), localToWorld(F, 0.25, 1.04, 0.08)), 0.5);
    const haloCenter = [F.pos[0] * 0.70 + L.pos[0] * 0.30, 1.71, F.pos[2] * 0.70 + L.pos[2] * 0.30];
    let rrPos;
    if (u < 0.28) {
      rrPos = V.lerp(tStart.hands['L.R'], waistLead, smoother(u / 0.28));
    } else if (u < 0.72) {
      const ht = clamp((u - 0.28) / 0.44, 0, 1);
      const liftW = smoothstep(clamp(ht / 0.28, 0, 1));
      const ang = -Math.PI * 2.1 * smoothstep(ht);
      const rad = 0.055 * Math.sin(Math.PI * ht);
      const haloPt = [haloCenter[0] + Math.cos(ang) * rad, haloCenter[1], haloCenter[2] + Math.sin(ang) * rad];
      rrPos = V.lerp(waistLead, haloPt, liftW);
    } else {
      rrPos = V.lerp(haloCenter, tEnd.hands['L.R'], smoother(clamp((u - 0.72) / 0.24, 0, 1)));
    }
    if (endSt.hands === 'RR') { hands['L.R'] = rrPos; hands['F.R'] = rrPos; }
    else {
      const relP = smoother(clamp((u - 0.72) / 0.24, 0, 1));
      hands['L.R'] = u < 0.72 ? rrPos : V.lerp(haloCenter, tEnd.hands['L.R'], relP);
      hands['F.R'] = u < 0.72 ? rrPos : V.lerp(haloCenter, tEnd.hands['F.R'], relP);
    }
    const cp = smoother(clamp((u - 0.64) / 0.30, 0, 1));
    hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], cp); hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], cp);
    activeHolds = u > 0.82 ? tEnd.activeHolds : [{ pair: ['L.R', 'F.R'], pos: rrPos, place: u < 0.32 ? 'between_low' : 'F.head_above', grip: 'handshake' }];
    contacts = [];
  } else if (style === 'l_hair_comb_closed') {
    const llPath = [[0, tStart.hands['L.L']], [0.34, localToWorld(L, 0.03, 1.85, -0.05)], [0.54, localToWorld(L, -0.19, 1.67, -0.09)], [0.74, localToWorld(L, -0.22, 1.43, -0.18)], [0.86, localToWorld(L, -0.05, 1.25, -0.26)], [1, tEnd.hands['L.L']]];
    hands['L.L'] = evalArc(llPath, m);
    hands['L.R'] = V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], smoother(clamp((m - 0.22) / 0.50, 0, 1)));
    hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], smoother(clamp((m - 0.15) / 0.80, 0, 1)));
    if (m < 0.44) {
      hands['F.L'] = hands['L.L'];
      activeHolds = [{ pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'L.head_above', grip: 'L_under_F' }];
      contacts = m > 0.36 ? [{ hand: 'L.R', target: 'F.L_upper_back', pos: hands['L.R'] }] : [];
    } else {
      const p = smoother((m - 0.44) / 0.56);
      hands['F.L'] = V.lerp(evalArc(llPath, 0.44), tEnd.hands['F.L'], p);
      activeHolds = p > 0.78 ? tEnd.activeHolds : [];
      contacts = p > 0.65 ? tEnd.contacts : [{ hand: 'L.R', target: 'F.L_upper_back', pos: hands['L.R'] }];
    }
  } else if (style === 'l_hair_comb_crossed_closed') {
    const llPath = [[0, tStart.hands['L.L']], [0.34, localToWorld(L, 0.03, 1.85, -0.05)], [0.54, localToWorld(L, -0.19, 1.67, -0.09)], [0.74, localToWorld(L, -0.22, 1.43, -0.18)], [0.86, localToWorld(L, -0.05, 1.25, -0.26)], [1, tEnd.hands['L.L']]];
    hands['L.L'] = evalArc(llPath, m);
    if (m < 0.18) {
      const rrPos = tStart.hands['L.R'];
      hands['L.R'] = rrPos; hands['F.R'] = rrPos;
    } else {
      hands['L.R'] = V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], smoother(clamp((m - 0.18) / 0.44, 0, 1)));
      hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], smoother(clamp((m - 0.18) / 0.64, 0, 1)));
    }
    if (m < 0.44) {
      hands['F.L'] = hands['L.L'];
      activeHolds = [{ pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'L.head_above', grip: 'L_under_F' }];
      if (m < 0.18) activeHolds.push({ pair: ['L.R', 'F.R'], pos: hands['L.R'], place: 'between_low', grip: 'handshake' });
      contacts = m > 0.38 ? [{ hand: 'L.R', target: 'F.L_upper_back', pos: hands['L.R'] }] : [];
    } else {
      const p = smoother((m - 0.44) / 0.56);
      hands['F.L'] = V.lerp(evalArc(llPath, 0.44), tEnd.hands['F.L'], p);
      activeHolds = p > 0.78 ? tEnd.activeHolds : [];
      contacts = p > 0.65 ? tEnd.contacts : [{ hand: 'L.R', target: 'F.L_upper_back', pos: hands['L.R'] }];
    }
  } else if (style === 'l_hair_comb_keep_RR') {
    const rrPos = V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], s);
    hands['L.R'] = rrPos; hands['F.R'] = rrPos;
    const llPath = [[0, tStart.hands['L.L']], [0.34, localToWorld(L, 0.03, 1.85, -0.05)], [0.54, localToWorld(L, -0.19, 1.67, -0.09)], [0.74, localToWorld(L, -0.22, 1.43, -0.18)], [0.86, localToWorld(L, -0.05, 1.25, -0.26)], [1, tEnd.hands['L.L']]];
    hands['L.L'] = evalArc(llPath, m);
    if (m < 0.44) {
      hands['F.L'] = hands['L.L'];
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_low', grip: 'handshake' }, { pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'L.head_above', grip: 'L_under_F' }];
    } else {
      hands['F.L'] = V.lerp(evalArc(llPath, 0.44), tEnd.hands['F.L'], smoother((m - 0.44) / 0.56));
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_low', grip: 'handshake' }];
    }
    contacts = [];
  } else if (style === 'l_hair_comb_crossed_switch') {
    const rrPos = V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], s);
    hands['L.R'] = rrPos; hands['F.R'] = rrPos;
    const llPath = [[0, tStart.hands['L.L']], [0.32, localToWorld(L, 0.03, 1.85, -0.05)], [0.48, localToWorld(L, -0.19, 1.67, -0.09)], [0.64, localToWorld(L, -0.22, 1.43, -0.18)], [0.80, localToWorld(L, 0.04, 1.02, -0.24)], [1, tEnd.hands['L.L']]];
    hands['L.L'] = evalArc(llPath, m);
    if (m < 0.44) {
      hands['F.L'] = hands['L.L'];
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_low', grip: 'handshake' }, { pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'L.head_above', grip: 'L_under_F' }];
    } else if (m < 0.82) {
      hands['F.L'] = V.lerp(evalArc(llPath, 0.44), tEnd.hands['F.L'], smoother((m - 0.44) / 0.38));
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_mid', grip: 'handshake' }];
    } else {
      hands['F.L'] = hands['L.L'];
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_mid', grip: 'handshake' }, { pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'between_low', grip: 'L_under_F' }];
    }
    contacts = [];
  } else if (style === 'l_hair_comb_slide_to_RR') {
    const lOcc = localToWorld(L, -0.18, 1.67, 0.03), catchPt = localToWorld(L, 0.24, 1.18, 0.18);
    hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], s);
    hands['L.L'] = evalArc([[0, tStart.hands['L.L']], [0.32, localToWorld(L, 0.02, 1.85, 0.02)], [0.48, lOcc], [0.68, localToWorld(L, -0.21, 1.43, -0.17)], [0.82, localToWorld(L, -0.06, 1.22, -0.25)], [1, tEnd.hands['L.L']]], m);
    if (m < 0.46) {
      hands['F.R'] = hands['L.L']; hands['L.R'] = V.lerp(tStart.hands['L.R'], catchPt, smoother(m / 0.46) * 0.55);
      activeHolds = [{ pair: ['L.L', 'F.R'], pos: hands['F.R'], place: m < 0.34 ? 'L.head_above' : 'L.neck_back', grip: 'L_under_F' }]; contacts = [];
    } else if (m < 0.80) {
      hands['F.R'] = evalArc([[0.46, lOcc], [0.57, localToWorld(L, -0.14, 1.48, 0.17)], [0.69, localToWorld(L, 0.11, 1.38, 0.21)], [0.80, catchPt]], m);
      hands['L.R'] = V.lerp(V.lerp(tStart.hands['L.R'], catchPt, 0.55), catchPt, smoother((m - 0.46) / 0.34));
      activeHolds = []; contacts = (m > 0.54 && m < 0.76) ? [{ hand: 'F.R', target: 'L.R_shoulder_front', pos: hands['F.R'] }] : [];
    } else {
      const rrPos = V.lerp(catchPt, tEnd.hands['L.R'], smoother((m - 0.80) / 0.20));
      hands['L.R'] = rrPos; hands['F.R'] = rrPos; activeHolds = tEnd.activeHolds; contacts = [];
    }
  } else if (style === 'l_hair_comb_slide_to_LL') {
    const lOcc = localToWorld(L, -0.18, 1.67, -0.03), catchPt = localToWorld(L, 0.24, 1.18, -0.18);
    hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], s);
    hands['L.R'] = evalArc([[0, tStart.hands['L.R']], [0.32, localToWorld(L, 0.02, 1.85, -0.02)], [0.48, lOcc], [0.68, localToWorld(L, -0.21, 1.43, 0.17)], [0.82, localToWorld(L, -0.06, 1.22, 0.25)], [1, tEnd.hands['L.R']]], m);
    if (m < 0.46) {
      hands['F.L'] = hands['L.R']; hands['L.L'] = V.lerp(tStart.hands['L.L'], catchPt, smoother(m / 0.46) * 0.55);
      activeHolds = [{ pair: ['L.R', 'F.L'], pos: hands['F.L'], place: m < 0.34 ? 'L.head_above' : 'L.neck_back', grip: 'L_under_F' }]; contacts = [];
    } else if (m < 0.80) {
      hands['F.L'] = evalArc([[0.46, lOcc], [0.57, localToWorld(L, -0.14, 1.48, -0.17)], [0.69, localToWorld(L, 0.11, 1.38, -0.21)], [0.80, catchPt]], m);
      hands['L.L'] = V.lerp(V.lerp(tStart.hands['L.L'], catchPt, 0.55), catchPt, smoother((m - 0.46) / 0.34));
      activeHolds = []; contacts = (m > 0.54 && m < 0.76) ? [{ hand: 'F.L', target: 'L.L_shoulder_front', pos: hands['F.L'] }] : [];
    } else {
      const llPos = V.lerp(catchPt, tEnd.hands['L.L'], smoother((m - 0.80) / 0.20));
      hands['L.L'] = llPos; hands['F.L'] = llPos; activeHolds = tEnd.activeHolds; contacts = [];
    }
  } else if (style === 'l_shoulder_slide_R_turn_back') {
    // Beat 5 start (m 0..0.16): L immediately reaches L.R backward behind right hip to catch F.R sliding off L.Rsh
    // Beats 5-6-7 (m 0.16..1.0): L.R-F.R stays 100% locked continuously while L walks forward (5-6) and pivots +180° CW (7), catching LL underneath on 7 -> RR/LL
    const shPt = localToWorld(L, -0.11, 1.37, 0.19);
    const backCatch = V.mul(V.add(localToWorld(L, -0.22, 1.04, 0.22), localToWorld(F, 0.28, 1.04, 0.18)), 0.5);
    if (m < 0.16) {
      const p = smoother(m / 0.16);
      hands['F.R'] = V.lerp(shPt, backCatch, p);
      hands['L.R'] = V.lerp(tStart.hands['L.R'], backCatch, p);
      hands['L.L'] = tStart.hands['L.L'];
      hands['F.L'] = tStart.hands['F.L'];
      activeHolds = p > 0.75 ? [{ pair: ['L.R', 'F.R'], pos: backCatch, place: 'between_mid', grip: 'handshake' }] : [];
      contacts = p <= 0.75 ? [{ hand: 'F.R', target: 'L.R_shoulder_back', pos: hands['F.R'] }] : [];
    } else if (m < 0.56) {
      hands['L.R'] = backCatch;
      hands['F.R'] = backCatch;
      hands['L.L'] = tStart.hands['L.L'];
      hands['F.L'] = tStart.hands['F.L'];
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: backCatch, place: 'between_mid', grip: 'handshake' }];
      contacts = [];
    } else {
      const p = smoother((m - 0.56) / 0.44);
      const rrPos = V.lerp(backCatch, tEnd.hands['L.R'], p);
      hands['L.R'] = rrPos; hands['F.R'] = rrPos;
      const cp = smoother(clamp((m - 0.74) / 0.26, 0, 1));
      hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], cp);
      hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], cp);
      activeHolds = cp > 0.65 ? tEnd.activeHolds : [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_mid', grip: 'handshake' }];
      contacts = [];
    }
  } else if (style === 'sombrero') {
    const fNape = localToWorld(F, -0.21, 1.43, 0.16), lNape = localToWorld(L, -0.21, 1.43, -0.16);
    if (m < 0.74) {
      const rrPos = evalArc([[0, tStart.hands['L.R']], [0.34, localToWorld(F, 0.02, 1.86, 0.04)], [0.54, localToWorld(F, -0.19, 1.66, 0.08)], [0.74, fNape]], m);
      const llPos = evalArc([[0, tStart.hands['L.L']], [0.34, localToWorld(L, 0.02, 1.86, -0.04)], [0.54, localToWorld(L, -0.19, 1.66, -0.08)], [0.74, lNape]], m);
      hands['L.R'] = rrPos; hands['F.R'] = rrPos; hands['L.L'] = llPos; hands['F.L'] = llPos;
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: m < 0.42 ? 'F.head_above' : 'F.neck_back', grip: 'handshake' }, { pair: ['L.L', 'F.L'], pos: llPos, place: m < 0.42 ? 'L.head_above' : 'L.neck_back', grip: 'L_under_F' }];
      contacts = [];
    } else {
      const p = smoother((m - 0.74) / 0.26);
      hands['L.R'] = V.lerp(fNape, tEnd.hands['L.R'], p); hands['F.L'] = V.lerp(lNape, tEnd.hands['F.L'], p);
      hands['L.L'] = V.lerp(lNape, tEnd.hands['L.L'], p); hands['F.R'] = V.lerp(fNape, tEnd.hands['F.R'], p);
      activeHolds = p > 0.72 ? tEnd.activeHolds : []; contacts = p > 0.55 ? tEnd.contacts : [];
    }
  } else if (style === 'hand_switch') {
    if (endSt.hands === 'RR/LL') {
      const p1 = smoother(clamp(m / 0.45, 0, 1)), p2 = smoother(clamp((m - 0.35) / 0.50, 0, 1));
      hands['L.R'] = V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], p1); hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], p1);
      hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], p2); hands['F.L'] = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], p2);
      activeHolds = [];
      if (p1 > 0.75) activeHolds.push({ pair: ['L.R', 'F.R'], pos: hands['L.R'], place: 'between_mid', grip: 'handshake' });
      if (p2 > 0.75) activeHolds.push({ pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'between_low', grip: 'L_under_F' });
      contacts = [];
    }
  } else if (style === 'cbl_to_closed' || style === 'rev_cbl_to_closed') {
    // Closed-to-Closed CBL / Reverse CBL: keep right hand on F upper back & L.L-F.R throughout!
    const lrPt = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], s);
    hands['L.L'] = lrPt; hands['F.R'] = lrPt;
    hands['L.R'] = localToWorld(F, -0.13, 1.30, -0.11);
    hands['F.L'] = localToWorld(L, -0.11, 1.37, 0.19);
    contacts = [{ hand: 'L.R', target: 'F.L_upper_back', pos: hands['L.R'] }];
    activeHolds = [{ pair: ['L.L', 'F.R'], pos: lrPt, place: 'between_mid', grip: 'L_under_F' }];
  } else if (style === 'cbl_to_open' || style === 'rev_cbl_to_open') {
    if (startSt.position === 'closed') {
      const hadLR = startSt.hands === 'LR+L.R@F.back+F.L@L.Rsh';
      if (!hadLR || endSt.hands === 'RL') {
        const dp = smoother(clamp((m - 0.55) / 0.40, 0, 1));
        hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], dp);
        hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], dp);
      } else {
        const lrPt = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], s);
        hands['L.L'] = lrPt; hands['F.R'] = lrPt;
      }
      if (m < 0.55) {
        hands['L.R'] = localToWorld(F, -0.13, 1.30, -0.11); hands['F.L'] = localToWorld(L, -0.11, 1.37, 0.19);
        contacts = [{ hand: 'L.R', target: 'F.L_upper_back', pos: hands['L.R'] }];
        activeHolds = hadLR ? [{ pair: ['L.L', 'F.R'], pos: hands['L.L'], place: 'between_mid', grip: 'L_under_F' }] : [];
      } else {
        const rp = smoother(clamp((m - 0.55) / 0.42, 0, 1));
        hands['L.R'] = V.lerp(localToWorld(F, -0.13, 1.30, -0.11), tEnd.hands['L.R'], rp);
        hands['F.L'] = V.lerp(localToWorld(L, -0.11, 1.37, 0.19), tEnd.hands['F.L'], rp);
        contacts = [];
        activeHolds = m > 0.80 ? tEnd.activeHolds : (hadLR ? [{ pair: ['L.L', 'F.R'], pos: hands['L.L'], place: 'between_mid', grip: 'L_under_F' }] : []);
      }
    } else {
      // Generalized Open-to-Open CBL / Reverse CBL: preserve any starting hand hold and smoothly transition to chosen end hand!
      const switchBlend = smoother(clamp((m - 0.45) / 0.52, 0, 1));
      for (const k of ['L.L', 'L.R', 'F.L', 'F.R']) {
        hands[k] = V.lerp(tStart.hands[k], tEnd.hands[k], startSt.hands === endSt.hands ? s : switchBlend);
      }
      activeHolds = (startSt.hands === endSt.hands || switchBlend < 0.55) ? tStart.activeHolds : tEnd.activeHolds;
      contacts = [];
    }
  } else if (style === 'inside_turn_crossed_LL_RR_to_RR_LL') {
    // Two-hand Crossed Inside Turn (LL/RR -> RR/LL, natural height on Beat 5):
    // 1) L.L-F.L sweeps a compact CCW halo over F's crown FIRST (m=0.18..0.64), then lowers cleanly to bottom waist;
    // 2) L.R-F.R stays low underneath while L.L clears, then sweeps its CCW halo SECOND (m=0.52..0.90) and settles on TOP (RR/LL, not raised high)!
    // 3) Follower's overhead arm uses a strict "bus-strap" elbow pole (upper arm horizontal & tucked INWARD toward F's chest, forearm near-vertical).
    const haloCenter = [F.pos[0] * 0.74 + L.pos[0] * 0.26, 1.66, F.pos[2] * 0.74 + L.pos[2] * 0.26];
    const evalHaloCCW = (phase, yOff = 0) => {
      const ang = (baseYawF + Math.PI * 0.15) - Math.PI * 1.95 * smoothstep(phase);
      const rad = 0.135 * Math.sin(Math.PI * clamp(phase, 0, 1)) + 0.045;
      return [haloCenter[0] + Math.cos(ang) * rad, haloCenter[1] + yOff, haloCenter[2] + Math.sin(ang) * rad];
    };
    const llEntry = [haloCenter[0] + F.fwd[0] * 0.14 - F.right[0] * 0.10, 1.56, haloCenter[2] + F.fwd[2] * 0.14 - F.right[2] * 0.10];
    const rrWaitLow = V.mul(V.add(localToWorld(L, 0.25, 0.96, 0.14), localToWorld(F, 0.22, 0.96, 0.12)), 0.5);
    const rrEntry = [haloCenter[0] + F.fwd[0] * 0.14 + F.right[0] * 0.10, 1.57, haloCenter[2] + F.fwd[2] * 0.14 + F.right[2] * 0.10];

    let llPos;
    if (m < 0.20) {
      llPos = V.lerp(tStart.hands['L.L'], llEntry, smoother(m / 0.20));
    } else if (m < 0.62) {
      const p = (m - 0.20) / 0.42;
      const hPt = evalHaloCCW(p, 0.00);
      llPos = p < 0.18 ? V.lerp(llEntry, hPt, smoothstep(p / 0.18)) : hPt;
    } else if (m < 0.84) {
      const p = smoother((m - 0.62) / 0.22);
      const hEnd = evalHaloCCW(1, 0.00);
      const dropSide = [hEnd[0] - L.right[0] * 0.12, 1.24, hEnd[2] - L.right[2] * 0.12];
      llPos = p < 0.5 ? V.lerp(hEnd, dropSide, smoothstep(p * 2)) : V.lerp(dropSide, tEnd.hands['L.L'], smoothstep((p - 0.5) * 2));
    } else {
      llPos = tEnd.hands['L.L'];
    }

    let rrPos;
    if (m < 0.48) {
      rrPos = V.lerp(tStart.hands['L.R'], rrWaitLow, smoother(m / 0.48));
    } else if (m < 0.58) {
      rrPos = V.lerp(rrWaitLow, rrEntry, smoother((m - 0.48) / 0.10));
    } else if (m < 0.88) {
      const p = (m - 0.58) / 0.30;
      const hPt = evalHaloCCW(p, 0.015);
      rrPos = p < 0.18 ? V.lerp(rrEntry, hPt, smoothstep(p / 0.18)) : hPt;
    } else {
      const p = smoother((m - 0.88) / 0.12);
      rrPos = V.lerp(evalHaloCCW(1, 0.015), tEnd.hands['L.R'], p);
    }

    hands['L.L'] = llPos; hands['F.L'] = llPos;
    hands['L.R'] = rrPos; hands['F.R'] = rrPos;
    activeHolds = [
      { pair: ['L.L', 'F.L'], pos: llPos, place: (m > 0.18 && m < 0.64) ? 'F.head_above' : 'between_low', grip: 'L_under_F' },
      { pair: ['L.R', 'F.R'], pos: rrPos, place: (m > 0.56 && m < 0.90) ? 'F.head_above' : 'between_mid', grip: 'handshake' },
    ];
    contacts = [];

    // Strict Follower bus-strap elbow poles: upper arm horizontal & tucked INWARD toward F's chest (never flared outward like '<'!)
    const wFL = smoothstep(clamp((m - 0.12) / 0.12, 0, 1)) * (1 - smoothstep(clamp((m - 0.64) / 0.16, 0, 1)));
    const wFR = smoothstep(clamp((m - 0.48) / 0.10, 0, 1)) * (1 - smoothstep(clamp((m - 0.88) / 0.12, 0, 1)));
    if (wFL > 0.02 || wFR > 0.02) {
      armPoleOverrides = { ...(armPoleOverrides || {}) };
      if (wFL > 0.02) {
        armPoleOverrides['F.L'] = { dir: V.add(V.mul(F.fwd, 1.0), V.add([0, -0.16, 0], V.mul(F.right,  0.38))), weight: wFL };
        armPoleOverrides['L.L'] = { dir: V.add(V.mul(L.fwd, -0.12), V.add([0, 0.20, 0], V.mul(L.right, -1.05))), weight: wFL * 0.75 };
      }
      if (wFR > 0.02) {
        armPoleOverrides['F.R'] = { dir: V.add(V.mul(F.fwd, 1.0), V.add([0, -0.16, 0], V.mul(F.right, -0.38))), weight: wFR };
        armPoleOverrides['L.R'] = { dir: V.add(V.mul(L.fwd, -0.12), V.add([0, 0.20, 0], V.mul(L.right,  1.05))), weight: wFR * 0.75 };
      }
    }
  } else if (style === 'cbl_side_R_to_open') {
    // Side-by-Side Right CBL Pass -> Open LR: L.R guides F across on F.back (0..0.54), then releases & L.L catches F.R (0.54..1.00)
    if (m < 0.54) {
      hands['L.R'] = localToWorld(F, -0.13, 1.30, -0.11);
      hands['F.L'] = localToWorld(L, -0.11, 1.37, 0.19);
      const pPrep = smoother(m / 0.54) * 0.45;
      hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], pPrep);
      hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], pPrep);
      contacts = [{ hand: 'L.R', target: 'F.L_upper_back', pos: hands['L.R'] }];
      activeHolds = [];
    } else {
      const p = smoother((m - 0.54) / 0.46);
      hands['L.R'] = V.lerp(localToWorld(F, -0.13, 1.30, -0.11), tEnd.hands['L.R'], p);
      hands['F.L'] = V.lerp(localToWorld(L, -0.11, 1.37, 0.19), tEnd.hands['F.L'], p);
      const lrPos = V.lerp(V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], 0.45), tEnd.hands['L.L'], p);
      hands['L.L'] = lrPos;
      hands['F.R'] = V.lerp(V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], 0.45), tEnd.hands['F.R'], p);
      contacts = [];
      activeHolds = p > 0.60 ? tEnd.activeHolds : [];
    }
  } else if (style === 'hc_f_double_to_closed') {
    // Flower-Crown Double Hair Comb (LL/RR -> Closed Position cbl_prep, L.R on F's upper back):
    // Beat 5 (u=0..0.38): L lifts both hands symmetrically over F's head like placing a flower crown;
    // Beat 6 (u=0.38..0.66): hands open past F's crown & release smoothly behind F's head;
    // Beat 7 (u=0.66..1.00): L.R sweeps onto F's upper back & F.L onto L's right shoulder into Closed cbl_prep!
    const crownL = localToWorld(F,  0.06, 1.74, -0.13);
    const crownR = localToWorld(F,  0.06, 1.74,  0.13);
    const backL  = localToWorld(F, -0.13, 1.62, -0.18);
    const backR  = localToWorld(F, -0.13, 1.62,  0.18);
    const napeL  = localToWorld(F, -0.15, 1.40, -0.22);
    const napeR  = localToWorld(F, -0.15, 1.40,  0.22);
    const flPath = [[0, tStart.hands['F.L']], [0.34, crownL], [0.54, backL], [0.74, napeL], [1, tEnd.hands['F.L']]];
    const frPath = [[0, tStart.hands['F.R']], [0.34, crownR], [0.54, backR], [0.74, napeR], [1, tEnd.hands['F.R']]];
    hands['F.L'] = evalArc(flPath, u);
    hands['F.R'] = evalArc(frPath, u);
    if (u < 0.44) {
      hands['L.L'] = hands['F.L'];
      hands['L.R'] = hands['F.R'];
      activeHolds = [
        { pair: ['L.L', 'F.L'], pos: hands['L.L'], place: u > 0.22 ? 'F.head_above' : 'between_mid', grip: 'L_under_F' },
        { pair: ['L.R', 'F.R'], pos: hands['L.R'], place: u > 0.22 ? 'F.head_above' : 'between_low', grip: 'handshake' },
      ];
      contacts = [];
    } else {
      const p = smoother((u - 0.44) / 0.56);
      const relL = evalArc(flPath, 0.44);
      const relR = evalArc(frPath, 0.44);
      const sweepR = localToWorld(F, 0.04, 1.38, -0.22); // L.R sweeps cleanly outside F's left shoulder onto F's back!
      hands['L.L'] = V.lerp(relL, tEnd.hands['L.L'], p);
      hands['L.R'] = p < 0.45 ? V.lerp(relR, sweepR, smoothstep(p / 0.45)) : V.lerp(sweepR, tEnd.hands['L.R'], smoothstep((p - 0.45) / 0.55));
      activeHolds = p > 0.80 ? tEnd.activeHolds : [];
      contacts = p > 0.65 ? tEnd.contacts : [];
    }
  } else if (style === 'outside_turn_RR_catch_LL_touch_go') {
    // Bar 2 (123): R-R leads 1.5-turn CW Outside Turn; L.L catches F.L overhead as F starts turning;
    // During F's first full turn, BOTH hands trace overhead with a crisp Touch-and-Go release/re-catch on L-L (u=0.44..0.60) so arms never tangle -> LL/RR!
    const dipLNow = computeDancerDip(L, feetL), dipFNow = computeDancerDip(F, feetF);
    const clampOT = (rawPt, lSide, fSide, maxR = 0.630) => {
      const shL = localToWorld(L, 0, 1.37 + dipLNow * 0.85, lSide * 0.19);
      const shF = localToWorld(F, 0, 1.37 + dipFNow * 0.85, fSide * 0.19);
      let p = [rawPt[0], rawPt[1], rawPt[2]];
      for (let it = 0; it < 4; it++) {
        const dL = V.sub(p, shL), lenL = V.len(dL);
        if (lenL > maxR) p = V.add(shL, V.mul(dL, maxR / lenL));
        const dF = V.sub(p, shF), lenF = V.len(dF);
        if (lenF > maxR) p = V.add(shF, V.mul(dF, maxR / lenF));
      }
      return p;
    };
    const haloC = [F.pos[0] * 0.56 + L.pos[0] * 0.44, 1.78, F.pos[2] * 0.56 + L.pos[2] * 0.44];
    const evalOTHaloCW = (phase, yTop, angOff = 0, rad = 0.13) => {
      const ang = (baseYawF + angOff) + Math.PI * 2.2 * smoothstep(phase);
      return [haloC[0] + Math.cos(ang) * rad, yTop, haloC[2] + Math.sin(ang) * rad];
    };

    // R-R stays connected 100% overhead -> lowers cleanly to BOTTOM of LL/RR!
    let rrRaw;
    if (u < 0.18) {
      rrRaw = V.lerp(tStart.hands['L.R'], evalOTHaloCW(0, 1.79, -0.55, 0.13), smoothstep(u / 0.18));
    } else if (u < 0.76) {
      rrRaw = evalOTHaloCW((u - 0.18) / 0.58, 1.79, -0.55, 0.13);
    } else {
      const p = smoothstep((u - 0.76) / 0.24);
      const sideLow = localToWorld(L, 0.28, 1.30, 0.22);
      rrRaw = p < 0.5 ? V.lerp(evalOTHaloCW(1, 1.79, -0.55, 0.13), sideLow, smoothstep(p * 2)) : V.lerp(sideLow, tEnd.hands['L.R'], smoothstep((p - 0.5) * 2));
    }
    const rrPos = clampOT(rrRaw, 1, 1);
    hands['L.R'] = rrPos; hands['F.R'] = rrPos;

    // L-L catches overhead right as F begins turning -> brief Touch-and-Go release (u=0.44..0.60) -> re-catches on TOP -> lowers to TOP of LL/RR!
    const llHalo = (uu) => clampOT(evalOTHaloCW(clamp((uu - 0.18) / 0.58, 0, 1), 1.85, 0.55, 0.15), -1, -1);
    if (u < 0.26) {
      const p = smoother(u / 0.26);
      const catchPt = llHalo(0.26);
      hands['L.L'] = V.lerp(tStart.hands['L.L'], catchPt, p);
      hands['F.L'] = V.lerp(tStart.hands['F.L'], catchPt, p);
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: u > 0.12 ? 'F.head_above' : 'between_high', grip: 'handshake' }];
      if (u > 0.22) activeHolds.push({ pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'F.head_above', grip: 'L_under_F' });
    } else if (u < 0.44) {
      const llPos = llHalo(u);
      hands['L.L'] = llPos; hands['F.L'] = llPos;
      activeHolds = [
        { pair: ['L.R', 'F.R'], pos: rrPos, place: 'F.head_above', grip: 'handshake' },
        { pair: ['L.L', 'F.L'], pos: llPos, place: 'F.head_above', grip: 'L_under_F' },
      ];
    } else if (u < 0.60) {
      // Touch-and-Go split-second release so L-L & R-R never twist/tangle during F's CW turn!
      const tp = (u - 0.44) / 0.16;
      const sep = Math.sin(Math.PI * tp);
      const basePt = llHalo(u);
      hands['L.L'] = clampOT([basePt[0] - L.right[0] * 0.18 * sep, basePt[1] - 0.06 * sep, basePt[2] - L.right[2] * 0.18 * sep], -1, -1);
      hands['F.L'] = clampOT([basePt[0] + F.fwd[0] * 0.16 * sep, basePt[1] - 0.04 * sep, basePt[2] + F.fwd[2] * 0.16 * sep], -1, -1);
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: 'F.head_above', grip: 'handshake' }];
    } else if (u < 0.80) {
      const llPos = llHalo(u);
      hands['L.L'] = llPos; hands['F.L'] = llPos;
      activeHolds = [
        { pair: ['L.R', 'F.R'], pos: rrPos, place: 'F.head_above', grip: 'handshake' },
        { pair: ['L.L', 'F.L'], pos: llPos, place: 'F.head_above', grip: 'L_under_F' },
      ];
    } else {
      const p = smoother((u - 0.80) / 0.20);
      const llPos = clampOT(V.lerp(llHalo(0.80), tEnd.hands['L.L'], p), -1, -1);
      hands['L.L'] = llPos; hands['F.L'] = llPos;
      activeHolds = p > 0.60 ? tEnd.activeHolds : [
        { pair: ['L.R', 'F.R'], pos: rrPos, place: 'between_low', grip: 'handshake' },
        { pair: ['L.L', 'F.L'], pos: llPos, place: 'between_mid', grip: 'L_under_F' },
      ];
    }
    contacts = [];
    // Follower bus-strap elbows while overhead
    const wOT = smoothstep(clamp((u - 0.12) / 0.08, 0, 1)) * (1 - smoothstep(clamp((u - 0.74) / 0.14, 0, 1)));
    if (wOT > 0.02) {
      armPoleOverrides = {
        ...(armPoleOverrides || {}),
        'F.R': { dir: V.add(V.mul(F.fwd, 1.0), V.add([0, -0.16, 0], V.mul(F.right, -0.36))), weight: wOT },
        'F.L': { dir: V.add(V.mul(F.fwd, 1.0), V.add([0, -0.16, 0], V.mul(F.right,  0.36))), weight: wOT * 0.85 },
      };
    }
  } else if (style === 'basic_crossed_hand_flick_567') {
    // Bar 2 (567) Stylized LL/RR Basic:
    // Beat 5 (u=0.04..0.56): L.R flicks F.R down toward L's lower-left -> F.R sweeps graceful vertical semicircle out right -> over F's head -> forward down to reconnect!
    // Beat 6 (u=0.28..0.84): Mirror 1 beat later! L.L flicks F.L down toward L's lower-right -> F.L sweeps out left -> over F's head -> forward down to reconnect!
    // Beat 7 (u=0.84..1.00): Both hands cleanly back in LL/RR while L settles into cbl_prep!
    const dipLNow = computeDancerDip(L, feetL), dipFNow = computeDancerDip(F, feetF);
    const clampFL = (rawPt, lSide, fSide, maxR = 0.615) => {
      const shL = localToWorld(L, 0, 1.37 + dipLNow * 0.85, lSide * 0.19);
      const shF = localToWorld(F, 0, 1.37 + dipFNow * 0.85, fSide * 0.19);
      let p = [rawPt[0], rawPt[1], rawPt[2]];
      for (let it = 0; it < 4; it++) {
        const dL = V.sub(p, shL), lenL = V.len(dL);
        if (lenL > maxR) p = V.add(shL, V.mul(dL, maxR / lenL));
        const dF = V.sub(p, shF), lenF = V.len(dF);
        if (lenF > maxR) p = V.add(shF, V.mul(dF, maxR / lenF));
      }
      return p;
    };
    const flickR_toss = clampFL(localToWorld(L, 0.32, 0.90, -0.18), 1, 1); // L's lower-left = F's right side!
    const fR_outSide  = localToWorld(F, 0.12, 1.28,  0.38);
    const fR_overHead = localToWorld(F, 0.10, 1.84,  0.16);
    const fR_frontDn  = localToWorld(F, 0.32, 1.40,  0.08);
    const lR_wait     = localToWorld(L, 0.32, 0.98,  0.16);

    const flickL_toss = clampFL(localToWorld(L, 0.32, 0.98,  0.18), -1, -1); // L's lower-right = F's left side!
    const fL_outSide  = localToWorld(F, 0.12, 1.28, -0.38);
    const fL_overHead = localToWorld(F, 0.10, 1.84, -0.16);
    const fL_frontDn  = localToWorld(F, 0.32, 1.44, -0.08);
    const lL_wait     = localToWorld(L, 0.32, 1.18, -0.16);

    let rrHeld = true, llHeld = true;
    // --- Right Hand (Beat 5 flick + vertical overhead semicircle) ---
    if (u < 0.04) {
      hands['L.R'] = tStart.hands['L.R']; hands['F.R'] = tStart.hands['F.R'];
    } else if (u < 0.18) {
      const p = smoothstep((u - 0.04) / 0.14);
      const pt = clampFL(V.lerp(tStart.hands['L.R'], flickR_toss, p), 1, 1);
      hands['L.R'] = pt; hands['F.R'] = pt;
    } else if (u < 0.56) {
      rrHeld = false;
      const lrP = smoothstep(clamp((u - 0.18) / 0.24, 0, 1));
      hands['L.R'] = u < 0.42 ? V.lerp(flickR_toss, lR_wait, lrP) : V.lerp(lR_wait, tEnd.hands['L.R'], smoothstep((u - 0.42) / 0.14));
      hands['F.R'] = evalArc([[0.18, flickR_toss], [0.29, fR_outSide], [0.40, fR_overHead], [0.49, fR_frontDn], [0.56, tEnd.hands['F.R']]], u);
    } else {
      hands['L.R'] = tEnd.hands['L.R']; hands['F.R'] = tEnd.hands['F.R'];
    }

    // --- Left Hand (Beat 6 mirrored flick + vertical overhead semicircle, 1 beat later!) ---
    if (u < 0.28) {
      hands['L.L'] = tStart.hands['L.L']; hands['F.L'] = tStart.hands['F.L'];
    } else if (u < 0.42) {
      const p = smoothstep((u - 0.28) / 0.14);
      const pt = clampFL(V.lerp(tStart.hands['L.L'], flickL_toss, p), -1, -1);
      hands['L.L'] = pt; hands['F.L'] = pt;
    } else if (u < 0.84) {
      llHeld = false;
      const llP = smoothstep(clamp((u - 0.42) / 0.24, 0, 1));
      hands['L.L'] = u < 0.68 ? V.lerp(flickL_toss, lL_wait, llP) : V.lerp(lL_wait, tEnd.hands['L.L'], smoothstep((u - 0.68) / 0.16));
      hands['F.L'] = evalArc([[0.42, flickL_toss], [0.54, fL_outSide], [0.66, fL_overHead], [0.76, fL_frontDn], [0.84, tEnd.hands['F.L']]], u);
    } else {
      hands['L.L'] = tEnd.hands['L.L']; hands['F.L'] = tEnd.hands['F.L'];
    }

    activeHolds = [];
    if (llHeld) activeHolds.push({ pair: ['L.L', 'F.L'], pos: hands['L.L'], place: 'between_mid', grip: 'L_under_F' });
    if (rrHeld) activeHolds.push({ pair: ['L.R', 'F.R'], pos: hands['L.R'], place: 'between_low', grip: 'handshake' });
    contacts = [];
  } else if (style === 'basic_R_ccw_circle_free_to_both') {
    // Bar 2 (123) Stylized Basic from Free -> Both Hands (LR+RL, R high):
    // L.R enters OUTSIDE F.L (3 o'clock) -> rises straight to 12 o'clock pointing skyward on Beat 1 (u≈0.14)
    // -> circles CCW INSIDE F.L (9 o'clock, u≈0.26) -> drops to 6 o'clock directly underneath to catch F.L on Beat 2 (u≈0.38)
    // -> sweeps F.L OUTWARD (3 o'clock, u≈0.50) and lifts HIGH overhead on Beat 3 (u≈0.65) while L.L catches F.R low -> LR+RL (R high)!
    const dipLNow = computeDancerDip(L, feetL), dipFNow = computeDancerDip(F, feetF);
    const shLR = localToWorld(L, 0, 1.37 + dipLNow * 0.85,  0.19);
    const shFL = localToWorld(F, 0, 1.37 + dipFNow * 0.85, -0.19);
    const clampRL = (rawPt, maxR = 0.625) => clampHandPairSimple(shLR, shFL, rawPt, maxR, 0);
    const pOut3    = localToWorld(L, 0.28, 1.32, 0.34); // Outside F.L (3 o'clock)
    const pTop12   = localToWorld(L, 0.20, 1.82, 0.22); // Beat 1: 12 o'clock pointing straight up to the sky!
    const pIn9     = localToWorld(L, 0.30, 1.24, 0.04); // CCW inside F.L (9 o'clock)
    const catch6   = clampRL(V.lerp(localToWorld(L, 0.30, 1.02, 0.18), localToWorld(F, 0.28, 1.02, -0.18), 0.5)); // Beat 2: 6 o'clock bottom catch!
    const fLWait   = localToWorld(F, 0.28, 1.18, -0.18); // F.L poised forward at chest height before Beat 2 scoop
    const pSweep3  = clampRL(localToWorld(L, 0.32, 1.26, 0.34)); // Outward sweep carrying F.L out to 3 o'clock
    const pLiftTop = clampRL(V.lerp(localToWorld(L, 0.26, 1.58, 0.20), localToWorld(F, 0.24, 1.58, -0.20), 0.5)); // Beat 3: lifted high!

    // --- Right-to-Left (L.R & F.L): CCW circle -> Beat 2 bottom catch -> outward lift high ---
    let rlHeld = false;
    if (u < 0.38) {
      hands['L.R'] = evalSplineKeys(u, [
        [0.00, tStart.hands['L.R']],
        [0.06, pOut3],
        [0.14, pTop12],
        [0.26, pIn9],
        [0.38, catch6],
      ], 0.42);
      hands['F.L'] = evalSplineKeys(u, [
        [0.00, tStart.hands['F.L']],
        [0.14, fLWait],
        [0.26, fLWait],
        [0.38, catch6],
      ], 0.40);
    } else {
      rlHeld = true;
      const rlPos = clampRL(evalSplineKeys(u, [
        [0.38, catch6],
        [0.50, pSweep3],
        [0.65, pLiftTop],
        [0.86, tEnd.hands['L.R']],
        [1.00, tEnd.hands['L.R']],
      ], 0.42));
      hands['L.R'] = rlPos;
      hands['F.L'] = rlPos;
    }

    // --- Left-to-Right (L.L & F.R): catches cleanly at waist height on Beat 3 -> Beat 4 ---
    const llP = smoother(clamp((u - 0.50) / 0.36, 0, 1));
    hands['L.L'] = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], llP);
    hands['F.R'] = V.lerp(tStart.hands['F.R'], tEnd.hands['F.R'], llP);
    const lrHeld = llP > 0.94;

    // Soft downward-forward elbow on Beat 1 12-o'clock peak so L's right forearm points straight up to the sky!
    const wSky = smoothstep(clamp((u - 0.04) / 0.08, 0, 1)) * (1 - smoothstep(clamp((u - 0.16) / 0.10, 0, 1)));
    if (wSky > 0.02) {
      armPoleOverrides = { ...(armPoleOverrides || {}), 'L.R': { dir: V.add(V.mul(L.fwd, 0.72), V.add([0, -0.65, 0], V.mul(L.right, 0.32))), weight: wSky } };
    }

    activeHolds = [];
    if (lrHeld) activeHolds.push({ pair: ['L.L', 'F.R'], pos: V.lerp(hands['L.L'], hands['F.R'], 0.5), place: 'between_mid', grip: 'L_under_F' });
    if (rlHeld) activeHolds.push({ pair: ['L.R', 'F.L'], pos: hands['L.R'], place: u > 0.54 ? 'between_high' : 'between_low', grip: 'L_under_F' });
    contacts = [];
  } else if (style === 'basic' && startSt.position === 'open_slot') {
    const rrBase = V.lerp(tStart.hands['L.R'], tEnd.hands['L.R'], handBlend);
    const llBase = V.lerp(tStart.hands['L.L'], tEnd.hands['L.L'], handBlend);
    const flBase = V.lerp(tStart.hands['F.L'], tEnd.hands['F.L'], handBlend);
    if (startSt.beat === 1) {
      // Open Slot Basic 123: from L's relaxed forearm-forward RR hold, Beat 1-2 sweeps a circular arc
      // up in front of F's face onto F's crown while F steps forward (CBL intent) and L.L checks F.L at waist height;
      // Beat 3 L.L naturally releases and R-R lowers smoothly back down!
      const arcFrontUp   = localToWorld(F, 0.34, 1.48, 0.04);
      const arcUpperArc  = localToWorld(F, 0.22, 1.76, 0.03);
      const fArchPeak    = localToWorld(F, 0.03, 1.84, 0.02);
      const arcFrontDown = localToWorld(F, 0.26, 1.46, 0.04);
      const rrPos = evalSplineKeys(u, [
        [0.000, rrBase],
        [0.140, arcFrontUp],
        [0.280, arcUpperArc],
        [0.410, fArchPeak],
        [0.620, arcFrontDown],
        [0.860, rrBase],
        [1.000, rrBase],
      ], 0.42);
      hands['L.R'] = rrPos;
      hands['F.R'] = rrPos;

      const checkPt = V.lerp(localToWorld(F, 0.22, 1.04, -0.18), localToWorld(L, 0.22, 1.04, -0.02), 0.38);
      const checkW = clamp(evalSplineKeys(u, [
        [0.000, 0.00],
        [0.160, 0.08],
        [0.320, 0.92],
        [0.400, 1.00],
        [0.480, 0.94],
        [0.640, 0.22],
        [0.800, 0.00],
        [1.000, 0.00],
      ], 0.42), 0, 1);
      hands['L.L'] = V.lerp(llBase, checkPt, checkW);
      hands['F.L'] = V.lerp(flBase, checkPt, checkW);
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: rrPos[1] > 1.55 ? 'F.head_above' : 'between_mid', grip: 'handshake' }];
      if (checkW > 0.72) activeHolds.push({ pair: ['L.L', 'F.L'], pos: checkPt, place: 'between_low', grip: 'L_under_F' });
      contacts = [];
    } else {
      // Open Slot Basic 567: L side-steps left while F breaks back; R-R stays connected and stretches taut
      // like a gently dipping suspension-bridge cable on Beat 6, then relaxes cleanly on Beat 7!
      const shLR = localToWorld(L, 0.02, 1.37, 0.19);
      const shFR = localToWorld(F, 0.02, 1.35, 0.18);
      const midSh = V.lerp(shLR, shFR, 0.50);
      const cableSagPt = [midSh[0], 1.02, midSh[2] + 0.03 * dirSign];
      const stretchW = clamp(evalSplineKeys(u, [
        [0.000, 0.00],
        [0.160, 0.14],
        [0.375, 1.00],
        [0.460, 0.94],
        [0.640, 0.26],
        [0.840, 0.00],
        [1.000, 0.00],
      ], 0.42), 0, 1);
      const rrPos = V.lerp(rrBase, cableSagPt, stretchW * 0.95);
      hands['L.R'] = rrPos;
      hands['F.R'] = rrPos;
      hands['L.L'] = V.lerp(llBase, localToWorld(L, 0.10, 0.94, -0.28), stretchW * 0.65);
      hands['F.L'] = V.lerp(flBase, localToWorld(F, 0.14, 0.96, -0.28), stretchW * 0.65);
      activeHolds = [{ pair: ['L.R', 'F.R'], pos: rrPos, place: stretchW > 0.45 ? 'between_low' : 'between_mid', grip: 'handshake' }];
      contacts = [];
    }
  }

  ctx.activeHolds = activeHolds;
  ctx.contacts = contacts;
  ctx.armPoleOverrides = armPoleOverrides;
  return true;
}
