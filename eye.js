window.startCrimsonEye = function () {
  const canvas = document.getElementById("c");
  if (!canvas) return;
  const ctx = canvas.getContext("2d", { alpha: false });

  const cfg = {
    accent: [0.62, 0.08, 0.10], asciiDetail: 300, eyeSize: 0.72,
    mouseSens: 1.0, autoBlink: true, blinkSpeed: 0.55, blinkInterval: 8.0,
    audioReactive: true, showCodeBg: false, antiFlicker: false,
  };

  const RAMP_RAW  = " .'`^,:;i!l><~+-_?][}{1)(|/tfjrxnvczXJCLQ0OZmwq*#MW&8%B@$";
  const RAMP_SOFT = " .·:-=+*#%@";
  let activeRamp = RAMP_RAW;
  let activeRampLen = activeRamp.length;

  const PAL_GRAY = 16, PAL_ACC = 16, PAL_MIX = 16;
  const PAL_TOTAL = PAL_GRAY + PAL_ACC + PAL_MIX;
  const atlasCanvas = document.createElement("canvas");
  const atlasCtx = atlasCanvas.getContext("2d");
  let atlasCellW = 6, atlasCellH = 9;

  let W = 0, H = 0, eyeCols = 300, eyeRows = 120;
  let CELL_W = 6, CELL_H = 9, FONT_SIZE = 9, offX = 0, offY = 0;
  let grain, tAx, tAy, tNx, tNy, tNz, tTiltX, tTiltY, tArch, tSkinN, tLashU, tLashL, tVignette, tPullMask;
  let rowShift = new Int16Array(400);

  let audioBass = 0.0, prevBass = 0.0;
  let clickPulse = 0.0, glitchPulse = 0.0;
  let blinkT = -1.0, nextBlink = 5.5;
  let targetMX = 0.0, targetMY = 0.0;
  let lastMoveTime = performance.now() * 0.001;
  let yaw = 0, pitch = 0, vyaw = 0, vpitch = 0, pupilScale = 1.0;
  let prevTime = performance.now() * 0.001;

  function hashNoise(x, y, seed) {
    return 0.5 + 0.5 * (
      Math.sin(x * 2.3 + y * 3.1 + seed) * 0.45 +
      Math.cos(x * 5.7 - y * 4.9 + seed * 1.6) * 0.30 +
      Math.sin(x * 13.1 + y * 11.7 - seed * 2.1) * 0.15 +
      Math.cos(x * 27.3 - y * 23.9 + seed * 0.7) * 0.10
    );
  }
  function smoothstep(e0, e1, x) {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0 + 1e-6)));
    return t * t * (3 - 2 * t);
  }

  function buildGlyphAtlas() {
    activeRamp = cfg.antiFlicker ? RAMP_SOFT : RAMP_RAW;
    activeRampLen = activeRamp.length;
    atlasCellW = Math.max(4, Math.ceil(CELL_W));
    atlasCellH = Math.max(6, Math.ceil(CELL_H));
    atlasCanvas.width = activeRampLen * atlasCellW;
    atlasCanvas.height = PAL_TOTAL * atlasCellH;
    atlasCtx.clearRect(0, 0, atlasCanvas.width, atlasCanvas.height);
    atlasCtx.font = `${cfg.antiFlicker ? "" : "bold "}${FONT_SIZE}px Consolas, "Courier New", monospace`;
    atlasCtx.textBaseline = "top";
    atlasCtx.textAlign = "left";
    const [ar, ag, ab] = cfg.accent;
    const dim = cfg.antiFlicker ? 0.78 : 1.0;
    for (let p = 0; p < PAL_TOTAL; p++) {
      let r = 0, g = 0, b = 0;
      if (p < PAL_GRAY) {
        const k = (0.16 + (p / (PAL_GRAY - 1)) * 0.78) * dim;
        r = k * 0.95; g = k * 0.96; b = k * 0.99;
      } else if (p < PAL_GRAY + PAL_ACC) {
        const idx = p - PAL_GRAY;
        const k = (0.14 + (idx / (PAL_ACC - 1)) * 0.88) * (cfg.antiFlicker ? 0.86 : 1.0);
        r = Math.min(1, ar * k);
        g = Math.min(1, (ag + 0.015) * k);
        b = Math.min(1, (ab + 0.020) * k);
      } else {
        const idx = p - (PAL_GRAY + PAL_ACC);
        const m = idx / (PAL_MIX - 1);
        r = Math.min(1, (ar * 0.94 * (1 - m) + 0.88 * m) * dim);
        g = Math.min(1, ((ag + 0.02) * (1 - m) + 0.89 * m) * dim);
        b = Math.min(1, ((ab + 0.025) * (1 - m) + 0.92 * m) * dim);
      }
      atlasCtx.fillStyle = `rgb(${(r * 255) | 0},${(g * 255) | 0},${(b * 255) | 0})`;
      const py = p * atlasCellH;
      for (let i = 1; i < activeRampLen; i++) {
        atlasCtx.fillText(activeRamp[i], i * atlasCellW, py);
      }
    }
  }

  const texW = 512, texH = 512;
  const texData = new Uint8ClampedArray(texW * texH * 4);
  (() => {
    function hn(x, y, s) {
      return 0.5 + 0.5 * (
        Math.sin(x * 2.3 + y * 3.1 + s) * 0.45 +
        Math.cos(x * 5.7 - y * 4.9 + s * 1.6) * 0.30 +
        Math.sin(x * 13.1 + y * 11.7 - s * 2.1) * 0.15 +
        Math.cos(x * 27.3 - y * 23.9 + s * 0.7) * 0.10
      );
    }
    function ss(e0, e1, x) {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0 + 1e-6)));
      return t * t * (3 - 2 * t);
    }
    for (let y = 0; y < texH; y++) {
      const v = y / (texH - 1), dv = v - 0.50;
      for (let x = 0; x < texW; x++) {
        const u = x / (texW - 1), du = u - 0.50;
        const rad = Math.hypot(du, dv), ang = Math.atan2(dv, du);
        const n1 = hn(u * 6.5, v * 6.5, 1.3);
        const n2 = hn(u * 14.0, v * 14.0, 3.7);
        const n3 = hn(u * 29.0, v * 29.0, 7.1);
        const fbm = 0.52 * n1 + 0.32 * n2 + 0.16 * n3;
        const rays =
          0.48 * Math.pow(Math.abs(Math.sin(ang * 8.0 + n1 * 1.4)), 3.0) +
          0.36 * Math.pow(Math.abs(Math.cos(ang * 15.0 - rad * 18.0)), 4.0) +
          0.28 * Math.pow(Math.abs(Math.sin(ang * 27.0 + Math.sin(rad * 22.0) * 1.8)), 2.0);
        const dMid = rad - 0.17;
        const irisPatch = Math.max(0, Math.min(1, 0.28 + 0.52 * fbm + 0.42 * rays - 0.38 * Math.exp(-(dMid * dMid) / 0.008)));
        const irR = Math.min(1, 0.42 + 0.58 * irisPatch);
        const irG = Math.max(0, Math.min(1, (irisPatch - 0.24) * 1.05));
        const irB = Math.max(0, Math.min(1, (irisPatch - 0.22) * 1.08));
        const duC = u - 0.26, dvC = v - 0.78;
        const duB = u - 0.72, dvB = v - 0.22;
        const cheekBias = Math.exp(-(duC * duC / 0.08 + dvC * dvC / 0.06)) * 0.42;
        const browBias = Math.exp(-(duB * duB / 0.10 + dvB * dvB / 0.05)) * 0.24;
        const skinV = Math.max(0, Math.min(1, fbm * 0.88 + cheekBias + browBias - 0.16));
        const skR = Math.min(1, skinV * 1.12);
        const skG = Math.max(0, Math.min(1, (skinV - 0.28) * 1.25));
        const skB = Math.max(0, Math.min(1, (skinV - 0.26) * 1.25));
        const inIris = ss(0.38, 0.30, rad);
        const p = (y * texW + x) * 4;
        texData[p]     = ((irR * inIris + skR * (1 - inIris)) * 255) | 0;
        texData[p + 1] = ((irG * inIris + skG * (1 - inIris)) * 255) | 0;
        texData[p + 2] = ((irB * inIris + skB * (1 - inIris)) * 255) | 0;
        texData[p + 3] = 255;
      }
    }
  })();

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.0);
    W = Math.floor(window.innerWidth * dpr);
    H = Math.floor(window.innerHeight * dpr);
    canvas.width = W;
    canvas.height = H;
    ctx.imageSmoothingEnabled = false;

    eyeCols = cfg.asciiDetail;
    CELL_W = W / eyeCols;
    CELL_H = CELL_W * 1.46;
    eyeRows = Math.max(40, Math.ceil(H / CELL_H));
    FONT_SIZE = Math.max(6, Math.round(CELL_H * 1.08));
    offX = 0;
    offY = Math.floor((H - eyeRows * CELL_H) * 0.5);

    const n = eyeCols * eyeRows;
    grain = new Float32Array(n);
    tAx = new Float32Array(n); tAy = new Float32Array(n);
    tNx = new Float32Array(n); tNy = new Float32Array(n); tNz = new Float32Array(n);
    tTiltX = new Float32Array(n); tTiltY = new Float32Array(n);
    tArch = new Float32Array(n); tSkinN = new Float32Array(n);
    tLashU = new Float32Array(n); tLashL = new Float32Array(n);
    tVignette = new Float32Array(n); tPullMask = new Float32Array(n);
    rowShift = new Int16Array(eyeRows + 4);

    const unitPx = Math.min(W * 0.5625, H) * 0.50 * cfg.eyeSize;
    const invUnit = 1.0 / Math.max(10, unitPx);
    const halfW = W * 0.5, halfH = H * 0.5;
    const rSphere = 1.18, rSphere2 = rSphere * rSphere, invR = 1.0 / rSphere;
    let s = 6661337;

    for (let r = 0; r < eyeRows; r++) {
      const py = offY + (r + 0.5) * CELL_H;
      const ay = (py - halfH) * invUnit;
      const nyScreen = (py - halfH) / Math.max(1, halfH);
      for (let c = 0; c < eyeCols; c++) {
        const idx = r * eyeCols + c;
        const px = (c + 0.5) * CELL_W;
        const ax = (px - halfW) * invUnit;
        const nxScreen = (px - halfW) / Math.max(1, halfW);

        tAx[idx] = ax; tAy[idx] = ay;
        tNx[idx] = ax * invR; tNy[idx] = ay * invR;
        const r2 = ax * ax + ay * ay;
        tNz[idx] = r2 < rSphere2 ? Math.sqrt(rSphere2 - r2) * invR : 0.0;

        const tx = ax * 0.97 + ay * 0.20;
        const ty = -ax * 0.20 + ay * 0.97;
        tTiltX[idx] = tx; tTiltY[idx] = ty;
        const abx = Math.abs(tx);
        if (abx < 1.46) {
          const u = 1.0 - (tx / 1.46) * (tx / 1.46);
          tArch[idx] = Math.pow(Math.max(0, u), 0.86);
        } else {
          tArch[idx] = 0.0;
        }
        tPullMask[idx] = smoothstep(1.68, 0.95, abx) * smoothstep(1.55, 0.35, Math.abs(ty));
        const ed = Math.hypot(nxScreen * 0.92, nyScreen * 0.96);
        tVignette[idx] = 1.0 - smoothstep(0.68, 1.18, ed) * 0.82;
        tSkinN[idx] = hashNoise(ax * 7.8, ay * 8.8, 2.4);
        tLashU[idx] =
          Math.sin(tx * 28.0 + Math.sin(ty * 17.0) * 2.2) +
          0.62 * Math.cos(tx * 53.0 - ty * 12.0) +
          0.25 * Math.sin(tx * 89.0 + ty * 7.0);
        tLashL[idx] =
          Math.sin(tx * 24.0 - Math.cos(ty * 15.0) * 1.9) +
          0.55 * Math.cos(tx * 47.0 + ty * 11.0);
        s = (s * 1664525 + 1013904223) >>> 0;
        grain[idx] = ((s / 4294967296) - 0.5) * 0.14;
      }
    }
    buildGlyphAtlas();
  }
  window.addEventListener("resize", resize);
  resize();

  function updatePointer(clientX, clientY) {
    targetMX = Math.max(-1, Math.min(1, (clientX / window.innerWidth) * 2 - 1));
    targetMY = Math.max(-1, Math.min(1, (clientY / window.innerHeight) * 2 - 1));
    lastMoveTime = performance.now() * 0.001;
  }
  window.addEventListener("mousemove", (e) => updatePointer(e.clientX, e.clientY));
  window.addEventListener("mousedown", () => {
    blinkT = 0.0; clickPulse = 1.0; glitchPulse = 0.85;
  });
  window.addEventListener("touchmove", (e) => {
    if (e.touches.length > 0) updatePointer(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  window.addEventListener("touchstart", (e) => {
    if (e.touches.length > 0) updatePointer(e.touches[0].clientX, e.touches[0].clientY);
    blinkT = 0.0; clickPulse = 1.0; glitchPulse = 0.75;
  }, { passive: true });

  let sr = 0.35, sg = 0.08, sb = 0.09;
  function sampleTexBilinear(u, v) {
    if (!texData) { sr = 0.35; sg = 0.08; sb = 0.09; return; }
    const fx = Math.max(0, Math.min(texW - 1.001, u * (texW - 1)));
    const fy = Math.max(0, Math.min(texH - 1.001, v * (texH - 1)));
    const x0 = fx | 0, y0 = fy | 0;
    const dx = fx - x0, dy = fy - y0;
    const w00 = (1 - dx) * (1 - dy), w10 = dx * (1 - dy);
    const w01 = (1 - dx) * dy,       w11 = dx * dy;
    const p00 = (y0 * texW + x0) * 4;
    const p10 = p00 + 4;
    const p01 = p00 + texW * 4;
    const p11 = p01 + 4;
    const inv = 1 / 255;
    sr = (texData[p00] * w00 + texData[p10] * w10 + texData[p01] * w01 + texData[p11] * w11) * inv;
    sg = (texData[p00 + 1] * w00 + texData[p10 + 1] * w10 + texData[p01 + 1] * w01 + texData[p11 + 1] * w11) * inv;
    sb = (texData[p00 + 2] * w00 + texData[p10 + 2] * w10 + texData[p01 + 2] * w01 + texData[p11 + 2] * w11) * inv;
  }

  function frame(nowMs) {
    const t = nowMs * 0.001;
    const dt = Math.min(0.05, Math.max(0.001, t - prevTime));
    prevTime = t;

    let mx = targetMX, my = targetMY;
    if (t - lastMoveTime > 6.0) {
      mx = Math.sin(t * 0.45) * 0.46 + Math.cos(t * 0.95) * 0.14;
      my = Math.cos(t * 0.36) * 0.28;
    }

    if (cfg.autoBlink && t > nextBlink && blinkT < 0) {
      blinkT = 0.0;
      const jitter = (Math.sin(t * 1.9) * 0.5 + 0.5) * (cfg.blinkInterval * 0.45);
      nextBlink = t + cfg.blinkInterval + jitter;
    }
    let manualBlink = 0.0;
    if (blinkT >= 0) {
      const blinkDur = 0.25 / Math.max(0.15, cfg.blinkSpeed);
      blinkT += dt;
      if (blinkT < blinkDur) {
        const u = blinkT / blinkDur;
        if (u < 0.34) manualBlink = Math.sin((u / 0.34) * Math.PI * 0.5);
        else if (u < 0.44) manualBlink = 1.0;
        else manualBlink = Math.sin((1.0 - (u - 0.44) / 0.56) * Math.PI * 0.5);
      } else {
        blinkT = -1.0;
      }
    }

    clickPulse = Math.max(0, clickPulse - dt * 2.2);
    glitchPulse = Math.max(0, glitchPulse - dt * 3.5);

    const saccX = cfg.antiFlicker ? 0.0 : (0.005 * Math.sin(t * 2.1) + 0.0025 * Math.cos(t * 4.7));
    const saccY = cfg.antiFlicker ? 0.0 : (0.004 * Math.cos(t * 1.9) + 0.0020 * Math.sin(t * 4.1));
    const sens = cfg.mouseSens;
    const desYaw = Math.max(-0.62, Math.min(0.62, mx * 0.56 * sens + saccX));
    const desPitch = Math.max(-0.46, Math.min(0.46, my * 0.44 * sens + saccY));

    const stiff = cfg.antiFlicker ? 38.0 : 72.0;
    const damp  = cfg.antiFlicker ? 13.0 : 15.0;
    vyaw += ((desYaw - yaw) * stiff - vyaw * damp) * dt;
    vpitch += ((desPitch - pitch) * stiff - vpitch * damp) * dt;
    yaw += vyaw * dt;
    pitch += vpitch * dt;

    const distC = Math.hypot(mx, my);
    const proximity = Math.max(0, Math.min(1, 1.0 - distC / 0.85));
    const threat = Math.min(1.25, proximity * 0.85 + clickPulse * 0.9 + (cfg.audioReactive ? audioBass * 0.4 : 0));

    const desPupil = 1.12 - 0.46 * proximity - 0.25 * clickPulse;
    pupilScale += (desPupil - pupilScale) * Math.min(1.0, dt * 10.0);

    const baseOpen = 0.72 - 0.14 * clickPulse - 0.06 * proximity;
    const lidOpen = Math.max(0.0, Math.min(0.88, baseOpen * (1.0 - manualBlink)));
    const openFactor = Math.min(1.0, lidOpen / 0.30);

    ctx.fillStyle = "#030304";
    ctx.fillRect(0, 0, W, H);

    rowShift.fill(0);
    if (!cfg.antiFlicker && glitchPulse > 0.05) {
      let seed = ((t * 48) | 0) * 2654435761;
      const count = (6 + glitchPulse * 18) | 0;
      for (let k = 0; k < count; k++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const rr = 2 + (seed % (eyeRows - 4));
        seed = (seed * 1664525 + 1013904223) >>> 0;
        rowShift[rr] = ((seed % 41) - 20);
      }
    }

    const cy = Math.cos(-yaw), sy = Math.sin(-yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const irisOuter = 0.34;
    const pupilR = 0.132 * pupilScale;
    const gazeLidShift = pitch * 0.30;
    const cornerY = gazeLidShift * 0.22;
    const invPupilFactor = (1.0 / Math.max(0.48, pupilScale) - 1.0) * 0.52;
    const cw = atlasCellW, ch = atlasCellH;
    const blinkPull = (0.72 - lidOpen) * 0.20;

    for (let r = 0; r < eyeRows; r++) {
      const py = (offY + r * CELL_H) | 0;
      const shC = rowShift[r];
      const rowOff = r * eyeCols;
      const rowBoost = (glitchPulse > 0.05 && shC !== 0 && (r % 3 === 0)) ? glitchPulse * 0.45 : 0.0;

      for (let c = 0; c < eyeCols; c++) {
        const sc = shC === 0 ? c : (c - shC + eyeCols) % eyeCols;
        const idx = rowOff + sc;

        const ax = tAx[idx], ay = tAy[idx];
        const tiltX = tTiltX[idx], tiltY = tTiltY[idx];
        const absTiltX = Math.abs(tiltX);
        const arch = tArch[idx];

        const midShift = gazeLidShift * 0.38 * arch * openFactor;
        const upperY = cornerY + midShift - lidOpen * 0.90 * arch;
        const lowerY = cornerY + midShift + lidOpen * 0.78 * arch;
        const insideLids = (lidOpen > 0.012) && (tiltY > upperY) && (tiltY < lowerY) && (absTiltX < 1.46);

        let toneMode = 0;
        let lum = 0.02;
        let mixWhite = 0.0;

        if (insideLids) {
          const nx = tNx[idx], ny = tNy[idx], nz = tNz[idx];
          const x1 = nx * cy + nz * sy;
          const z1 = -nx * sy + nz * cy;
          const y2 = ny * cp - z1 * sp;
          const z2 = ny * sp + z1 * cp;

          const proj = 0.54 / Math.max(0.35, z2 + 0.50);
          const uIris = 0.50 + x1 * proj;
          const vIris = 0.50 + y2 * proj;
          const du = uIris - 0.50, dv = vIris - 0.50;
          const rad = Math.hypot(du, dv);
          const ang = Math.atan2(dv, du);

          if (rad >= irisOuter) {
            const mainVeins = Math.pow(Math.abs(Math.sin(ang * 15.0 + Math.sin(rad * 24.0) * 2.3)), 10.0);
            const microVeins = 0.55 * Math.pow(Math.abs(Math.sin(ang * 31.0 - Math.cos(rad * 36.0) * 1.9)), 12.0);
            const veins = Math.min(1.0, (mainVeins + microVeins) * smoothstep(irisOuter, irisOuter + 0.18, rad));
            const splat = hashNoise(uIris * 28.0, vIris * 28.0, 3.1);
            const scratch = (Math.abs(Math.sin(vIris * 120.0 + Math.cos(uIris * 