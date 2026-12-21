// ============================================================
// 7. CUSTOM 3D PERSPECTIVE RENDERER & CAMERA
// ============================================================
const cam = {
  mode: 'orbit', // 'orbit' | 'leader_fpv'
  preset: 'iso',
  yaw: 0.72, pitch: 0.42, dist: 3.85, target: [0, 1.02, 0],
  fpvYawOff: 0, fpvPitchOff: -0.55, fpvFovScale: 0.45,
};
let activeCam = null;
const stageCanvas = document.getElementById('stage3d');
const ctx = stageCanvas.getContext('2d');

function syncCamUI() {
  document.querySelectorAll('.cam-btn').forEach(btn => {
    const isActive = btn.dataset.cam === cam.preset;
    btn.classList.toggle('bg-[var(--primary)]', isActive);
    btn.classList.toggle('text-[var(--primary-foreground)]', isActive);
    btn.classList.toggle('border-[var(--primary)]', isActive);
    btn.classList.toggle('font-semibold', isActive);
  });
}

function syncZmpUI() {
  const btn = document.getElementById('btn-zmp-toggle');
  if (!btn) return;
  const on = Boolean(state.showZmp);
  btn.classList.toggle('bg-[var(--warning)]', on);
  btn.classList.toggle('text-white', on);
  btn.classList.toggle('border-[var(--warning)]', on);
  btn.classList.toggle('font-semibold', on);
  btn.classList.toggle('text-[var(--muted-foreground)]', !on);
}

function setCamPreset(name) {
  cam.preset = name;
  if (name === 'leader') {
    cam.mode = 'leader_fpv';
    cam.fpvYawOff = 0;
    cam.fpvPitchOff = -0.55;
    cam.fpvFovScale = 0.45;
  } else {
    cam.mode = 'orbit';
    if (name === 'iso')   { cam.yaw = 0.72; cam.pitch = 0.42; cam.dist = 3.85; }
    if (name === 'top')   { cam.yaw = 0.0;  cam.pitch = 1.42; cam.dist = 4.05; }
    if (name === 'front') { cam.yaw = 0.0;  cam.pitch = 0.16; cam.dist = 3.75; }
  }
  syncCamUI();
  render3D();
}

function computeHudCxRatio(w, isFpv = false) {
  const safeW = Math.max(w || 1200, 480);
  const leftOcc = state.uiPanels.moveOpen
    ? (state.mode3d === 'node'
      ? (state.previewMoveId ? Math.min(safeW * 0.36, 460) : Math.min(safeW * 0.22, 232))
      : Math.min(safeW * 0.16, 172))
    : 0;
  const defaultRight = clamp(safeW * 0.31, 300, 460);
  const graphW = state.uiPanels.graphOpen ? (state.uiPanels.graphWidth || defaultRight) : 0;
  const detailW = state.uiPanels.detailOpen ? defaultRight : 0;
  const rightOcc = Math.max(graphW, detailW);
  const shift = ((leftOcc - rightOcc) / (2 * safeW)) * (isFpv ? 0.65 : 0.85);
  return clamp(0.50 + shift, isFpv ? 0.42 : 0.36, isFpv ? 0.58 : 0.62);
}

function computeActiveCam(sc, w, h, headLOverride = null) {
  if (cam.mode === 'leader_fpv' && sc) {
    let eye;
    if (headLOverride) {
      eye = [
        headLOverride[0] + sc.L.fwd[0] * 0.05,
        headLOverride[1] + 0.015,
        headLOverride[2] + sc.L.fwd[2] * 0.05,
      ];
    } else {
      const dipL = computeDancerDip(sc.L, sc.feetL);
      const wsL = sc.feetL.weightSide || 0;
      const eyeY = 1.63 + dipL * 0.75 + 0.015;
      eye = localToWorld(sc.L, 0.05, eyeY, wsL * 0.25);
    }
    const yaw = sc.L.yaw + cam.fpvYawOff;
    const pitch = cam.fpvPitchOff;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const fwd = [Math.cos(yaw) * cp, sp, Math.sin(yaw) * cp];
    const right = V.norm(V.cross(fwd, [0, 1, 0]));
    const up = V.cross(right, fwd);
    const cxRatio = computeHudCxRatio(w, true);
    return { eye, fwd, right, up, f: Math.min(w, h) * cam.fpvFovScale, cxRatio, cyRatio: 0.41, nearZ: 0.08, isFpv: true };
  }
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const eye = [cam.target[0] + cam.dist * cp * sy, cam.target[1] + cam.dist * sp, cam.target[2] + cam.dist * cp * cy];
  const fwd = V.norm(V.sub(cam.target, eye));
  const right = V.norm(V.cross(fwd, [0, 1, 0]));
  const up = V.cross(right, fwd);
  const cxRatio = computeHudCxRatio(w, false);
  return { eye, fwd, right, up, f: Math.min(w, h) * 1.16, cxRatio, cyRatio: 0.54, nearZ: 0.10, isFpv: false };
}

function project3D(p, w, h) {
  const c = activeCam;
  const rel = V.sub(p, c.eye);
  const z = V.dot(rel, c.fwd);
  if (z < c.nearZ) return null;
  return { x: w * c.cxRatio + (V.dot(rel, c.right) / z) * c.f, y: h * c.cyRatio - (V.dot(rel, c.up) / z) * c.f, z, scale: c.f / z };
}

function projectSegment3D(a, b, w, h) {
  const c = activeCam;
  const za = V.dot(V.sub(a, c.eye), c.fwd);
  const zb = V.dot(V.sub(b, c.eye), c.fwd);
  if (za < c.nearZ && zb < c.nearZ) return null;
  const clipZ = c.nearZ + 1e-4;
  let pA = a, pB = b;
  if (za < clipZ && zb >= clipZ) {
    const t = (clipZ - za) / Math.max(1e-6, zb - za);
    pA = V.lerp(a, b, t);
  } else if (zb < clipZ && za >= clipZ) {
    const t = (clipZ - zb) / Math.max(1e-6, za - zb);
    pB = V.lerp(b, a, t);
  } else if (za < clipZ && zb < clipZ) {
    return null;
  }
  const pa = project3D(pA, w, h), pb = project3D(pB, w, h);
  if (!pa || !pb) return null;
  return { pa, pb };
}

function projectSphere3D(center, r, w, h) {
  const c = activeCam;
  const v = V.sub(center, c.eye);
  const d = V.len(v);
  if (d <= r * 1.05) return null;
  const uAxis = V.mul(v, 1 / d);
  const cSil = V.sub(center, V.mul(uAxis, (r * r) / d));
  const rSil = r * Math.sqrt(Math.max(0.01, 1 - (r * r) / (d * d)));
  let t1 = V.cross(uAxis, c.fwd);
  t1 = V.len(t1) < 1e-4 ? c.right : V.norm(t1);
  const t2 = V.norm(V.cross(uAxis, t1));
  const p1a = project3D(V.add(cSil, V.mul(t1, rSil)), w, h);
  const p1b = project3D(V.sub(cSil, V.mul(t1, rSil)), w, h);
  const p2a = project3D(V.add(cSil, V.mul(t2, rSil)), w, h);
  const p2b = project3D(V.sub(cSil, V.mul(t2, rSil)), w, h);
  if (!p1a || !p1b || !p2a || !p2b) return null;
  return {
    x: (p2a.x + p2b.x) * 0.5,
    y: (p2a.y + p2b.y) * 0.5,
    rx: Math.hypot(p2a.x - p2b.x, p2a.y - p2b.y) * 0.5,
    ry: Math.hypot(p1a.x - p1b.x, p1a.y - p1b.y) * 0.5,
    rot: Math.atan2(p2a.y - p2b.y, p2a.x - p2b.x),
  };
}

function getThemeColors() {
  const cs = getComputedStyle(document.documentElement);
  const isLight = document.documentElement.classList.contains('light');
  return {
    isLight,
    bg: cs.getPropertyValue('--background').trim() || (isLight ? '#f8fafc' : '#0f172a'),
    card: cs.getPropertyValue('--card').trim() || (isLight ? '#ffffff' : '#1e293b'),
    border: cs.getPropertyValue('--border').trim() || (isLight ? '#cbd5e1' : '#334155'),
    fg: cs.getPropertyValue('--foreground').trim() || (isLight ? '#0f172a' : '#f1f5f9'),
    muted: cs.getPropertyValue('--muted-foreground').trim() || '#94a3b8',
    primary: cs.getPropertyValue('--primary').trim() || '#3b82f6',
    warning: cs.getPropertyValue('--warning').trim() || '#f59e0b',
  };
}

function buildBeatPillsHtml(beatsStr, u) {
  if (beatsStr === '123567') {
    const labels = ['(8)', '1', '2', '3', '(4)', '5', '6', '7', '(8)'];
    const activeIdx = u < 0.0625 ? 0
      : (u < 0.1875 ? 1
      : (u < 0.3125 ? 2
      : (u < 0.4375 ? 3
      : (u < 0.5625 ? 4
      : (u < 0.6875 ? 5
      : (u < 0.8125 ? 6
      : (u < 0.9375 ? 7 : 8)))))));
    return labels.map((lbl, idx) => {
      const active = idx === activeIdx;
      const bgCol = idx <= 4 ? 'var(--warning)' : 'var(--primary)';
      return `<span class="px-1.5 py-0.5 rounded font-mono text-[11px] font-bold border transition-all" style="${
        active ? `background:${bgCol};color:#fff;border-color:${bgCol};transform:scale(1.06)` : 'background:color-mix(in srgb, var(--card) 92%, transparent);color:var(--muted-foreground);border-color:var(--border)'
      }">${lbl}</span>`;
    }).join('');
  }
  const is123 = beatsStr === '123';
  const labels = is123 ? ['(8)', '1', '2', '3', '(4)'] : ['(4)', '5', '6', '7', '(8)'];
  const activeIdx = u < 0.125 ? 0 : (u < 0.375 ? 1 : (u < 0.625 ? 2 : (u < 0.875 ? 3 : 4)));
  const bgCol = is123 ? 'var(--warning)' : 'var(--primary)';
  return labels.map((lbl, idx) => {
    const active = idx === activeIdx;
    return `<span class="px-1.5 py-0.5 rounded font-mono text-[11px] font-bold border transition-all" style="${
      active ? `background:${bgCol};color:#fff;border-color:${bgCol};transform:scale(1.06)` : 'background:color-mix(in srgb, var(--card) 92%, transparent);color:var(--muted-foreground);border-color:var(--border)'
    }">${lbl}</span>`;
  }).join('');
}

function render3D() {
  const rect = stageCanvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(100, rect.width), h = Math.max(100, rect.height);
  if (stageCanvas.width !== Math.round(w * dpr) || stageCanvas.height !== Math.round(h * dpr)) {
    stageCanvas.width = Math.round(w * dpr); stageCanvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const tc = getThemeColors();
  ctx.fillStyle = tc.bg; ctx.fillRect(0, 0, w, h);

  // Phase 4A: Critically Damped Spring Inertialization across Combo step boundaries (C0/C1 momentum carryover, scrub-safe, feet untouched)
  const bpmNow = state.bpm || 100;
  let comboSeam = null;
  let comboDurSec = 240 / bpmNow;
  if (state.mode3d === 'combo' && state.activeComboId && state.comboStepIdx > 0) {
    const prevEv = buildComboStepEvaluator(state.activeComboId, state.comboStepIdx - 1);
    const curEv = buildComboStepEvaluator(state.activeComboId, state.comboStepIdx);
    if (prevEv && curEv) {
      const durPrev = (prevEv.beats * 60) / bpmNow;
      comboDurSec = (curEv.beats * 60) / bpmNow;
      const seamKey = `${state.activeComboId}|${state.comboStepIdx}|${bpmNow}`;
      comboSeam = computeComboSeamOffset(prevEv.evalFn, curEv.evalFn, durPrev, comboDurSec, seamKey);
    }
  }
  const evalRenderScene = (t) => {
    const base = evaluateScene3D(t);
    return comboSeam ? applySceneInertialization(base, comboSeam, t, comboDurSec) : base;
  };
  const scRaw = evalRenderScene(state.u3d);
  const trKey = scRaw.tr
    ? `${state.mode3d}|${state.activeComboId}|${state.comboStepIdx}|${scRaw.tr.moveId}|${scRaw.tr.leader567 || ''}|${scRaw.tr.startSt.position}|${scRaw.tr.startSt.hands}|${scRaw.tr.endSt.position}|${scRaw.tr.endSt.hands}|${state.slotFlipped ? 1 : 0}|${comboSeam ? bpmNow : 0}`
    : null;
  const p3 = computePhase3Dynamics(evalRenderScene, state.u3d, scRaw, trKey);
  const sc = p3.sc;
  const isFpv = cam.mode === 'leader_fpv';

  const palL = { torso: '#059669', head: '#059669', upperArm: '#10b981', forearm: '#6ee7b7', hand: '#a7f3d0', joint: '#047857', leg: '#065f46', shoeL: '#34d399', shoeR: '#064e3b' };
  const palF = { torso: '#be123c', head: '#e11d48', upperArm: '#f43f5e', forearm: '#fda4af', hand: '#ffe4e6', joint: '#9f1239', leg: '#881337', shoeL: '#fda4af', shoeR: '#881337' };
  const gL = buildDancerGeometry(sc.L, 'L', sc.hands, sc.feetL, palL, {
    firstPerson: isFpv,
    armPoleOverrides: sc.armPoleOverrides,
    headYawOffset: sc.lHeadYawOff || 0,
    chestYawOffset: sc.lChestYawOff || 0,
    partnerPos: sc.F.pos,
    spinProg: sc.spinProgL || 0,
    dyn: p3.dynL,
  });
  const gF = buildDancerGeometry(sc.F, 'F', sc.hands, sc.feetF, palF, {
    firstPerson: false,
    armPoleOverrides: sc.armPoleOverrides,
    headYawOffset: sc.fHeadYawOff || 0,
    chestYawOffset: sc.fChestYawOff || 0,
    partnerPos: sc.L.pos,
    spinProg: sc.spinProgF || 0,
    dyn: p3.dynF,
  });

  activeCam = computeActiveCam(sc, w, h, gL.joints.head);

  // Subtle studio horizon band in 1st-person POV so turns have clear spatial reference
  if (isFpv) {
    const horizDir = V.norm([activeCam.fwd[0], 0, activeCam.fwd[2]]);
    const horizPt = project3D(V.add(activeCam.eye, V.mul(horizDir, 12)), w, h);
    if (horizPt) {
      const hy = clamp(horizPt.y, 0, h);
      const grad = ctx.createLinearGradient(0, 0, 0, hy);
      grad.addColorStop(0, tc.isLight ? 'rgba(15,23,42,0.06)' : 'rgba(148,163,184,0.08)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, hy);
      ctx.strokeStyle = tc.isLight ? 'rgba(15,23,42,0.10)' : 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, hy); ctx.lineTo(w, hy); ctx.stroke();
    }
  }

  // Floor grid & Slot axis (wider studio floor + near-plane clipping in 1st-person POV)
  const gridN = isFpv ? 6 : 3;
  const gridExtent = gridN * 0.5;
  for (let i = -gridN; i <= gridN; i++) {
    const seg1 = projectSegment3D([i * 0.5, 0, -gridExtent], [i * 0.5, 0, gridExtent], w, h);
    if (seg1) {
      ctx.strokeStyle = tc.isLight ? 'rgba(15,23,42,0.09)' : 'rgba(255,255,255,0.09)';
      ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(seg1.pa.x, seg1.pa.y); ctx.lineTo(seg1.pb.x, seg1.pb.y); ctx.stroke();
    }
    const seg2 = projectSegment3D([-gridExtent, 0, i * 0.5], [gridExtent, 0, i * 0.5], w, h);
    if (seg2) {
      ctx.strokeStyle = i === 0 ? (tc.isLight ? 'rgba(59,130,246,0.50)' : 'rgba(96,165,250,0.52)') : (tc.isLight ? 'rgba(15,23,42,0.09)' : 'rgba(255,255,255,0.09)');
      ctx.lineWidth = i === 0 ? 2 : 1; ctx.beginPath(); ctx.moveTo(seg2.pa.x, seg2.pa.y); ctx.lineTo(seg2.pb.x, seg2.pb.y); ctx.stroke();
    }
  }
  ctx.save();
  ctx.strokeStyle = tc.isLight ? 'rgba(16,185,129,0.50)' : 'rgba(52,211,153,0.45)';
  ctx.lineWidth = 1.6; ctx.setLineDash([4, 3]);
  for (let k = 0; k < 24; k++) {
    const a0 = (k / 24) * Math.PI * 2, a1 = ((k + 1) / 24) * Math.PI * 2;
    const sRing = projectSegment3D([Math.cos(a0) * 0.24, 0.004, Math.sin(a0) * 0.24], [Math.cos(a1) * 0.24, 0.004, Math.sin(a1) * 0.24], w, h);
    if (sRing) { ctx.beginPath(); ctx.moveTo(sRing.pa.x, sRing.pa.y); ctx.lineTo(sRing.pb.x, sRing.pb.y); ctx.stroke(); }
  }
  ctx.restore();

  const shadowDancers = isFpv ? [sc.F] : [sc.L, sc.F];
  for (const d of shadowDancers) {
    const sh = project3D([d.pos[0], 0.005, d.pos[2]], w, h);
    if (sh) {
      ctx.save(); ctx.fillStyle = tc.isLight ? 'rgba(15,23,42,0.14)' : 'rgba(0,0,0,0.38)';
      ctx.beginPath(); ctx.ellipse(sh.x, sh.y, Math.min(120, 0.24 * sh.scale), Math.min(55, 0.11 * sh.scale), 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
  }

  // Optional Phase 3 Floor ZMP + CoM + Support Polygon overlay (toggled from #cam-dock)
  if (state.showZmp) {
    const zmpTargets = isFpv ? [{ j: gF.joints, col: '#f43f5e' }] : [{ j: gL.joints, col: '#10b981' }, { j: gF.joints, col: '#f43f5e' }];
    for (const item of zmpTargets) {
      const j = item.j;
      const pts = [];
      if (j.groundedL) pts.push([j.footGeoL.heel[0], 0.006, j.footGeoL.heel[2]], [j.footGeoL.toe[0], 0.006, j.footGeoL.toe[2]]);
      if (j.groundedR) pts.push([j.footGeoR.heel[0], 0.006, j.footGeoR.heel[2]], [j.footGeoR.toe[0], 0.006, j.footGeoR.toe[2]]);
      if (pts.length >= 2) {
        const ordered = pts.length === 4 ? [pts[0], pts[1], pts[3], pts[2]] : pts;
        const projPts = ordered.map(pt => project3D(pt, w, h)).filter(Boolean);
        if (projPts.length >= 2) {
          ctx.save();
          ctx.strokeStyle = item.col;
          ctx.fillStyle = item.col;
          ctx.globalAlpha = 0.16;
          ctx.beginPath();
          ctx.moveTo(projPts[0].x, projPts[0].y);
          for (let k = 1; k < projPts.length; k++) ctx.lineTo(projPts[k].x, projPts[k].y);
          ctx.closePath();
          if (projPts.length >= 3) ctx.fill();
          ctx.globalAlpha = 0.65;
          ctx.lineWidth = 1.4;
          ctx.setLineDash([3, 3]);
          ctx.stroke();
          ctx.restore();
        }
      }
      const pComGround = project3D([j.com[0], 0.006, j.com[2]], w, h);
      const pCom = project3D(j.com, w, h);
      const pZmp = project3D(j.zmp, w, h);
      if (pCom && pComGround) {
        ctx.save();
        ctx.strokeStyle = tc.warning;
        ctx.globalAlpha = 0.45;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(pCom.x, pCom.y); ctx.lineTo(pComGround.x, pComGround.y); ctx.stroke();
        ctx.restore();
      }
      if (pZmp) {
        const r = clamp(5.5, 4, 8);
        ctx.save();
        ctx.fillStyle = tc.warning;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(pZmp.x, pZmp.y - r);
        ctx.lineTo(pZmp.x + r, pZmp.y);
        ctx.lineTo(pZmp.x, pZmp.y + r);
        ctx.lineTo(pZmp.x - r, pZmp.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  const prims = [...gL.prims, ...gF.prims];
  for (const hObj of sc.activeHolds) prims.push({ type: 'hold', p: hObj.pos, r: 0.056, col: '#f59e0b', tag: hObj.pair.join('↔'), z: 0 });
  for (const cObj of sc.contacts) prims.push({ type: 'contact', p: cObj.pos, r: 0.048, col: '#38bdf8', z: 0 });

  const drawList = [];
  let seqOrder = 0;
  for (const pr of prims) {
    const order = seqOrder++;
    if (pr.type === 'seg') {
      const ps = projectSegment3D(pr.a, pr.b, w, h);
      if (ps) {
        const midPt = V.lerp(pr.a, pr.b, 0.5);
        const selfAlpha = (isFpv && pr.selfFpv) ? smoothstep(clamp((V.len(V.sub(midPt, activeCam.eye)) - 0.11) / 0.12, 0, 1)) : 1;
        if (selfAlpha > 0.02) {
          const zBias = pr.selfFpv ? -0.004 : 0;
          drawList.push({ ...pr, pa: ps.pa, pb: ps.pb, z: (ps.pa.z + ps.pb.z) * 0.5 + zBias, order, alpha: selfAlpha });
        }
      }
    } else if (pr.type === 'face') {
      const pp = project3D(pr.p, w, h);
      if (!pp) continue;
      // True 3D sphere-horizon visibility per feature: near eye & front half of smile remain visible in side profile!
      const isFront = (pt) => V.dot(V.sub(pt, pr.p), V.sub(activeCam.eye, pt)) > -0.002;
      const pEyeL = isFront(pr.eyeL) ? project3D(pr.eyeL, w, h) : null;
      const pEyeR = isFront(pr.eyeR) ? project3D(pr.eyeR, w, h) : null;
      const pMouth = pr.mouthPts.map(pt => (isFront(pt) ? project3D(pt, w, h) : null));
      if (pEyeL || pEyeR || pMouth.filter(Boolean).length >= 2) {
        drawList.push({ ...pr, pp, pEyeL, pEyeR, pMouth, z: pp.z - 0.14, order, alpha: 1 });
      }
    } else {
      const distEye = V.len(V.sub(pr.p, activeCam.eye));
      const pp = project3D(pr.p, w, h);
      if (pp) {
        const isSmallOrb = pr.type !== 'roletag' && (pr.r || 0) < 0.08;
        const nearFade = (isFpv && isSmallOrb) ? smoothstep(clamp((pp.z - activeCam.nearZ) / 0.09, 0, 1)) : 1;
        const selfFade = (isFpv && pr.selfFpv) ? smoothstep(clamp((distEye - 0.10) / 0.12, 0, 1)) : 1;
        const alpha = nearFade * selfFade;
        if (alpha <= 0.02) continue;
        let zBias = 0;
        if (pr.type === 'roletag') zBias = -0.20;
        else if (pr.type === 'hold' || pr.type === 'contact') zBias = -0.028;
        else if (pr.selfFpv) zBias = -0.015;
        drawList.push({ ...pr, pp, z: pp.z + zBias, order, alpha });
      }
    }
  }
  drawList.sort((a, b) => (Math.abs(b.z - a.z) > 1e-4 ? b.z - a.z : a.order - b.order));

  for (const d of drawList) {
    const needAlpha = d.alpha !== undefined && d.alpha < 0.99;
    if (needAlpha) { ctx.save(); ctx.globalAlpha *= d.alpha; }
    if (d.type === 'seg') {
      // Use gentler endpoint scale weighting in FPV when either endpoint nears nearZ so neither L nor F arms blow up
      const sMin = Math.min(d.pa.scale, d.pb.scale), sMax = Math.max(d.pa.scale, d.pb.scale);
      const effScale = isFpv ? (sMin * 0.65 + Math.min(sMax, sMin * 1.75) * 0.35) : ((d.pa.scale + d.pb.scale) * 0.5);
      const segCap = isFpv ? (d.r < 0.06 ? 46 : 160) : 160;
      const lw = clamp(d.r * 2 * effScale, 2, segCap);
      ctx.strokeStyle = d.col; ctx.lineWidth = lw; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(d.pa.x, d.pa.y); ctx.lineTo(d.pb.x, d.pb.y); ctx.stroke();
    } else if (d.type === 'sph') {
      const cap = isFpv ? (d.r < 0.08 ? 36 : 280) : 280;
      const ell = (isFpv && d.r >= 0.08) ? projectSphere3D(d.p, d.r, w, h) : null;
      ctx.fillStyle = d.col;
      if (ell) {
        const rx = clamp(ell.rx, 2.5, cap), ry = clamp(ell.ry, 2.5, cap);
        ctx.beginPath(); ctx.ellipse(ell.x, ell.y, rx, ry, ell.rot, 0, Math.PI * 2); ctx.fill();
      } else {
        const rr = clamp(d.r * d.pp.scale, 2.5, cap);
        ctx.beginPath(); ctx.arc(d.pp.x, d.pp.y, rr, 0, Math.PI * 2); ctx.fill();
      }
    } else if (d.type === 'face') {
      const eyeScale = (d.pEyeL && d.pEyeR) ? (d.pEyeL.scale + d.pEyeR.scale) * 0.5 : (d.pEyeL ? d.pEyeL.scale : (d.pEyeR ? d.pEyeR.scale : d.pp.scale));
      const er = clamp(0.014 * eyeScale, 1.6, 18);
      ctx.fillStyle = d.col;
      if (d.pEyeL) { ctx.beginPath(); ctx.arc(d.pEyeL.x, d.pEyeL.y, er, 0, Math.PI * 2); ctx.fill(); }
      if (d.pEyeR) { ctx.beginPath(); ctx.arc(d.pEyeR.x, d.pEyeR.y, er, 0, Math.PI * 2); ctx.fill(); }
      ctx.strokeStyle = d.col; ctx.lineWidth = clamp(0.011 * eyeScale, 1.5, 11); ctx.lineCap = 'round';
      let drawingMouth = false;
      ctx.beginPath();
      for (const mp of d.pMouth) {
        if (mp) {
          if (!drawingMouth) { ctx.moveTo(mp.x, mp.y); drawingMouth = true; }
          else ctx.lineTo(mp.x, mp.y);
        } else {
          drawingMouth = false;
        }
      }
      ctx.stroke();
    } else if (d.type === 'roletag') {
      ctx.font = `bold ${Math.max(10, Math.min(13, 0.08 * d.pp.scale))}px ui-sans-serif, system-ui`;
      ctx.textAlign = 'center'; ctx.fillStyle = d.col;
      ctx.fillText(d.label, d.pp.x, d.pp.y); ctx.textAlign = 'left';
    } else if (d.type === 'hold' || d.type === 'contact') {
      const rr = clamp(d.r * d.pp.scale, 4, isFpv ? 30 : 48);
      ctx.save(); ctx.fillStyle = d.col; ctx.globalAlpha = 0.26;
      ctx.beginPath(); ctx.arc(d.pp.x, d.pp.y, rr * 1.45, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.95; ctx.beginPath(); ctx.arc(d.pp.x, d.pp.y, rr * 0.72, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    if (needAlpha) ctx.restore();
  }

  // Update Top-Center HUD (Row 1: Move Name, Row 2: Beat Pills, Row 3: Combo Stepper) & Caption
  const moveNameEl = document.getElementById('hud-move-name');
  const beatPills = document.getElementById('beat-pills');
  const prevPills = document.getElementById('preview-beat-pills');
  const captionEl = document.getElementById('stage-caption');

  if (sc.tr && sc.tr.isNodePreview) {
    const mObj = GRAPH_DATA.moves[sc.tr.moveId];
    const l567Obj = sc.tr.leader567 ? GRAPH_DATA.moves[sc.tr.leader567] : null;
    const l567Tag = (l567Obj && sc.tr.leader567 !== 'basic') ? ` + 567: ${l567Obj.name}` : '';
    if (moveNameEl) {
      moveNameEl.textContent = mObj.full_name + l567Tag;
      moveNameEl.classList.remove('hidden');
    }
    beatPills.innerHTML = '';
    beatPills.classList.add('hidden'); beatPills.classList.remove('inline-flex');
    prevPills.classList.remove('hidden'); prevPills.classList.add('flex');
    prevPills.innerHTML = buildBeatPillsHtml(sc.beats, state.u3d);
    captionEl.classList.remove('hidden');
    captionEl.textContent = `Preview: ${mObj.full_name}${l567Tag} → ${GRAPH_DATA.positions[sc.tr.endSt.position].name} [${fmtHandHigh(sc.tr.endSt.hands, sc.tr.endSt.hand_high)} · ${GRAPH_DATA.stance_preps[sc.tr.endSt.stance_prep].label}]`;
  } else if (sc.tr) {
    const mObj = GRAPH_DATA.moves[sc.tr.moveId];
    const l567Obj = sc.tr.leader567 ? GRAPH_DATA.moves[sc.tr.leader567] : null;
    const l567Tag = (l567Obj && sc.tr.leader567 !== 'basic') ? ` + 567: ${l567Obj.name}` : '';
    if (moveNameEl) {
      moveNameEl.textContent = mObj.full_name + l567Tag;
      moveNameEl.classList.remove('hidden');
    }
    prevPills.classList.add('hidden'); prevPills.classList.remove('flex');
    beatPills.classList.remove('hidden'); beatPills.classList.add('inline-flex');
    beatPills.innerHTML = buildBeatPillsHtml(sc.beats, state.u3d);
    captionEl.classList.remove('hidden');
    captionEl.textContent = `${fmtHandHigh(sc.tr.startSt.hands, sc.tr.startSt.hand_high)} (${sc.tr.startSt.stance_prep}) → ${fmtHandHigh(sc.tr.endSt.hands, sc.tr.endSt.hand_high)} (${sc.tr.endSt.stance_prep})`;
  } else {
    if (moveNameEl) {
      moveNameEl.textContent = '';
      moveNameEl.classList.add('hidden');
    }
    beatPills.innerHTML = '';
    beatPills.classList.add('hidden'); beatPills.classList.remove('inline-flex');
    prevPills.classList.add('hidden'); prevPills.classList.remove('flex');
    captionEl.classList.add('hidden');
  }
}

// Helper: render two compact Leader High toggles (↑L / ↑R)
function buildHighToggleHtml({ handId, curHigh, allowedHighs, dataAttr, compact = false, readOnly = false }) {
  const raisable = GRAPH_DATA.hands[handId]?.raisable || [];
  const allowSet = allowedHighs ? new Set(allowedHighs) : new Set(validHighsForHand(handId));
  return ['L', 'R'].map(side => {
    const on = hasHighSide(curHigh || 'none', side);
    const toggled = toggleHighSide(curHigh || 'none', side);
    const physOk = raisable.includes(side);
    const ok = !readOnly && physOk && allowSet.has(toggled);
    let tip = '';
    if (readOnly) {
      tip = `Combo start pose (read-only): Leader ${side === 'L' ? 'Left' : 'Right'} hand ${on ? 'High' : 'Normal'}`;
    } else if (!physOk) {
      tip = `Leader ${side === 'L' ? 'Left' : 'Right'} hand is not a raisable hold in ${shortHand(handId)}.`;
    } else if (!allowSet.has(toggled)) {
      tip = `↑${side} cannot be ${on ? 'turned off' : 'turned on'} for this move/hand combination.`;
    } else {
      tip = `Toggle Leader ${side === 'L' ? 'Left' : 'Right'} hand height (${on ? 'High → Normal' : 'Normal → High'})`;
    }
    const pad = compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-1.5 py-0.5 text-[10.5px]';
    const stateCls = readOnly
      ? (on ? 'bg-[var(--success)] text-white border-[var(--success)] cursor-default' : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] opacity-40 cursor-default')
      : `${ok ? 'cursor-pointer' : 'opacity-35 cursor-not-allowed'} ${on ? 'bg-[var(--success)] text-white border-[var(--success)]' : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:border-[var(--success)]'}`;
    return `<button ${ok ? '' : 'disabled'} ${dataAttr}="${side}" data-tip="${escapeHtml(tip)}" class="${pad} rounded border font-mono font-semibold transition ${stateCls}">↑${side}</button>`;
  }).join('');
}
