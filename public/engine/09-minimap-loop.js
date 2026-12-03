    // =========================================================================
    // ENGINE: MINIMAPA TOPOGRÁFICO (grade inteira -> 120×120), opcional (#minimapCanvas)
    // =========================================================================
    const mmCanvas = document.getElementById('minimapCanvas');
    const mmCtx = mmCanvas ? mmCanvas.getContext('2d') : null;
    const MM_RES = 120;
    const mmBase = document.createElement('canvas');
    mmBase.width = MM_RES;
    mmBase.height = MM_RES;
    const mmBaseCtx = mmBase.getContext('2d');

    function bakeMinimapBase() {
      const img = mmBaseCtx.createImageData(MM_RES, MM_RES);
      const buf = new Uint32Array(img.data.buffer);
      const mmStepX = mw / MM_RES;
      const mmStepY = mh / MM_RES;
      const mmDx = Math.max(1, Math.round(mmStepX));
      const mmDy = Math.max(1, Math.round(mmStepY));
      for (let gy = 0; gy < MM_RES; gy++) {
        const my = Math.min(mh - 1, Math.floor(gy * mmStepY));
        for (let gx = 0; gx < MM_RES; gx++) {
          const mx = Math.min(mw - 1, Math.floor(gx * mmStepX));
          const idx = my * mw + mx;
          const h = hmap[idx];
          const mat = matMap[idx];
          const hL = mx >= mmDx ? hmap[my * mw + (mx - mmDx)] : h;
          const hU = my >= mmDy ? hmap[(my - mmDy) * mw + mx] : h;
          const isContour = !isWetMat(mat) && mat !== MAT_BRIDGE &&
            (Math.floor(h / 10) !== Math.floor(hL / 10) || Math.floor(h / 10) !== Math.floor(hU / 10));

          let rgb;
          if (voidMask[idx]) rgb = [15, 12, 31];
          else if (mat === MAT_WATER) rgb = [56, 189, 248];
          else if (mat === MAT_SHALLOW) rgb = [103, 232, 249];
          else if (mat === MAT_LILYPAD) rgb = [34, 197, 94];
          else if (mat === MAT_BRIDGE) rgb = [185, 122, 74];
          else if (mat === MAT_SAND) rgb = [243, 221, 169];
          else if (mat === MAT_PEAK || h >= 62) rgb = [244, 114, 182];
          else if (h >= 46) rgb = [156, 163, 175];
          else if (h >= 28) rgb = [148, 163, 184];
          else if (h >= 14) rgb = [78, 169, 76];
          else if (mat === MAT_PATH) rgb = [223, 182, 132];
          else rgb = [101, 196, 102];

          buf[gy * MM_RES + gx] = isContour
            ? packRGBA(Math.round(rgb[0] * 0.78), Math.round(rgb[1] * 0.78), Math.round(rgb[2] * 0.78))
            : packRGBA(rgb[0], rgb[1], rgb[2]);
        }
      }
      mmBaseCtx.putImageData(img, 0, 0);
      const toMm = (w) => (w / VOX + HALF_GRID) * (MM_RES / mw);
      mmBaseCtx.fillStyle = '#B97A4A';
      for (const br of bridges) {
        const x0 = Math.floor(toMm(br.xMin));
        const y0 = Math.floor(toMm(br.yMin));
        const bw = Math.max(2, Math.ceil(toMm(br.xMax) - x0));
        const bh = Math.max(2, Math.ceil(toMm(br.yMax) - y0));
        mmBaseCtx.fillRect(x0, y0, bw, bh);
      }
    }
    function drawMinimap() {
      if (!mmCtx) return;
      mmCtx.imageSmoothingEnabled = false;
      mmCtx.drawImage(mmBase, 0, 0, 120, 120);

      const toMm = (w) => (w / VOX + HALF_GRID) * (120 / mw);

      for (const f of collectibles) {
        if (f.collected) continue;
        mmCtx.fillStyle = '#FACC15';
        mmCtx.fillRect(Math.round(toMm(f.wx)) - 1, Math.round(toMm(f.wy)) - 1, 3, 3);
      }

      for (const npc of npcs) {
        mmCtx.fillStyle = '#FDBA74';
        mmCtx.fillRect(Math.round(toMm(npc.x)) - 1, Math.round(toMm(npc.y)) - 1, 3, 3);
      }

      const cx = toMm(player.x);
      const cy = toMm(player.y);
      mmCtx.fillStyle = '#EF4444';
      mmCtx.beginPath();
      mmCtx.arc(cx, cy, 3, 0, Math.PI * 2);
      mmCtx.fill();
      mmCtx.strokeStyle = '#FFFFFF';
      mmCtx.lineWidth = 1;
      mmCtx.stroke();

      const fx = -Math.sin(player.selfAngle);
      const fy = Math.cos(player.selfAngle);
      mmCtx.beginPath();
      mmCtx.moveTo(cx, cy);
      mmCtx.lineTo(cx + fx * 6, cy + fy * 6);
      mmCtx.strokeStyle = '#7F1D1D';
      mmCtx.lineWidth = 1.5;
      mmCtx.stroke();
    }

    // =========================================================================
    // ENGINE: LOOP PRINCIPAL + TELEMETRIA FPS & HOOKS DE DEBUG/TESTE
    // =========================================================================
    let STARTUP_MS = 0; // o jogo mede o tempo de geração e grava aqui
    let lastTime = performance.now();
    let fpsAccum = 0;
    let fpsFrames = 0;
    let currentFps = 60;

    function loop(now) {
      const rawDt = Math.max(0.001, (now - lastTime) / 1000);
      lastTime = now;
      fpsAccum += rawDt;
      fpsFrames++;
      if (fpsAccum >= 0.5) {
        currentFps = Math.round(fpsFrames / fpsAccum);
        fpsAccum = 0;
        fpsFrames = 0;
      }

      const dt = Math.min(0.05, rawDt);
      if (!window.__STUDIO_EDIT_MODE__) {
        updatePhysics(dt);
      } else {
        stepSky(dt); // no modo de edição o céu e o clima continuam (a física não)
        if (typeof window.__STUDIO_TICK__ === 'function') window.__STUDIO_TICK__(dt);
      }
      renderScene();
      drawMinimap();
      if (typeof window.__STUDIO_OVERLAY__ === 'function') {
        window.__STUDIO_OVERLAY__();
      }
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);

    window.__TERRAIN_DEBUG__ = {
      getState: () => ({
        fps: currentFps,
        startupMs: STARTUP_MS,
        x: player.x, y: player.y, z: player.z, vz: player.vz,
        groundZ: player.groundZ, onGround: player.onGround,
        hurtTimer: player.hurtTimer,
        selfAngle: player.selfAngle, turn,
        maxJumpReached: player.maxJumpReached,
        obstacleHint: player.obstacleHint,
        obstacleKind: player.obstacleKind,
        obstacleDz: player.obstacleDz,
        speech: player.speech ? player.speech.text : null,
        collected: collectibles.filter(f => f.collected).length,
        viewport: { viewW, viewH, LOW_W, LOW_H, pixelScale, camZoom, dpr }
      }),
      setPlayerWorld: (wx, wy, z = null) => {
        teleportToWorld(wx, wy, null, z);
      },
      getHeightAt: (wx, wy) => getHeightAt(wx, wy),
      getCellAt: (wx, wy) => getCellAt(wx, wy),
      isStandable: (wx, wy) => { const c = getCellAt(wx, wy); return c ? c.standable : false; },
      getCliffTop: (wx, wy) => { const c = getCellAt(wx, wy); return c ? c.cliffTop : null; },
      sampleTrail: (pts) => pts.map(([x, y]) => ({ x, y, h: getHeightAt(x, y), standable: (getCellAt(x, y) || {}).standable })),
      getBridgeAt: (wx, wy) => getBridgeAt(wx, wy),
      getBridgeDeckZ: (br, wx, wy) => getBridgeDeckZ(br, wx, wy),
      getBridges: () => bridges,
      getCollectibles: () => collectibles,
      setTurn: (rad) => { turn = rad; targetTurn = rad; },
      triggerJump: () => { player.jumpBuffer = 0.14; },
      speak: (text) => { playerSay(text, 240); },
      sampleWind: (wx, wy, t = fluidTime) => sampleWind(wx, wy, t),
      sampleWaterFlow: (wx, wy) => sampleWaterFlow(wx, wy),
      getStreamlineStats: () => {
        let total = 0;
        let deflectedCount = 0;
        for (let i = 0; i < flowStreaks.length; i++) {
          const s = flowStreaks[i];
          if (s.hLen > 0) {
            total++;
            if (s.deflect > 0.18) deflectedCount++;
          }
        }
        return {
          total,
          deflectedCount,
          obsCount: cachedWaterObstacles.length,
          obsPositions: cachedWaterObstacles.map(o => ({ wx: o.wx, wy: o.wy, r: o.r, isPlayer: !!o.isPlayer }))
        };
      },
      getShallowState: () => {
        const c = getCellAt(player.x, player.y);
        const br = getBridgeAt(player.x, player.y);
        const onBr = br && player.z >= getBridgeDeckZ(br, player.x, player.y) - AUTO_STEP_MAX - 1;
        return {
          inShallow: !!(c && c.mat === MAT_SHALLOW && !onBr && player.onGround),
          mat: c ? c.mat : null,
          pos: { x: player.x, y: player.y, z: player.z },
          hurtTimer: player.hurtTimer
        };
      },
      injectWaterRipple: (wx, wy, strength = 1.0, radiusCells = 2) => injectWaterRipple(wx, wy, strength, radiusCells),
      injectWindImpulse: (wx, wy, vx, vy, r = 42, life = 0.75) => injectWindImpulse(wx, wy, vx, vy, r, life),
      getFluidStats: () => ({
        floatingCount: floatingItems.length,
        activeImpulses: windImpulses.length,
        windAtPlayer: sampleWind(player.x, player.y, fluidTime)
      }),
      getWaveStats: () => {
        let sum = 0, max = 0, nan = 0;
        for (let i = 0; i < waveCurr.length; i++) {
          const v = waveCurr[i];
          if (Number.isNaN(v)) nan++;
          const a = Math.abs(v);
          sum += a;
          if (a > max) max = a;
        }
        return { sum, max, nan };
      },
      stepFluidForTest: (dt) => {
        syncWaveOrigin();
        injectWaterRipple(player.x, player.y, 0, 0);
        updatePhysics(dt);
      },
      getPropsByType: (key) => props.filter(p => p.modelKey === key).map(p => ({
        id: p.id, modelKey: p.modelKey, wx: p.wx, wy: p.wy, wz: p.wz, topZ: p.topZ,
        destroyed: !!p.destroyed,
        renderMaxSlice: p.renderMaxSlice !== undefined ? p.renderMaxSlice : null,
        destr: p.destr ? { hp: p.destr.hp, maxHp: p.destr.maxHp, chopped: p.destr.chopped, mode: p.destr.mode } : null
      })),
      getFoliageState: () => foliageProps.filter(p => !p.destroyed && p.foliage).map(p => ({
        id: p.id, key: p.modelKey, wx: p.wx, wy: p.wy,
        bx: +(p.bx || 0).toFixed(3), by: +(p.by || 0).toFixed(3),
        r: p.foliage.pushRadius
      })),
      triggerAction: () => triggerAction(),
      equipTool: (toolId, quiet = true) => equipTool(toolId, quiet),
      getDestructionStats: () => ({
        ...destructStats,
        fallingCount: fallingBodies.length,
        dropCount: debrisDrops.length,
        equippedTool
      })
    };
