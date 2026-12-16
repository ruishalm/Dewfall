    // =========================================================================
    // 10. RENDERIZAÇÃO UNIFICADA SLICE-BY-SLICE + entityLayer + HI-RES OVERLAYS
    // =========================================================================
    function project(wx, wy, wz) {
      const cosA = Math.cos(turn);
      const sinA = Math.sin(turn);
      const dx = wx - camX;
      const dy = wy - camY;
      const dz = wz - camZ;
      const rx = dx * cosA - dy * sinA;
      const ry = dx * sinA + dy * cosA;
      return {
        x: LOW_W / 2 + rx,
        y: LOW_H / 2 + 16 + ry * squash - dz,
        depth: ry
      };
    }

    function unprojectToGrid(px, py, z, cosA, sinA) {
      const rx = px - LOW_W / 2;
      const ry = (py - (LOW_H / 2 + 16 - (z - camZ))) / squash;
      const dx = rx * cosA + ry * sinA;
      const dy = -rx * sinA + ry * cosA;
      return {
        gx: (camX + dx) / VOX + HALF_GRID,
        gy: (camY + dy) / VOX + HALF_GRID
      };
    }

    function drawBoundedSliceTo(targetCtx, sl, z, viewMinMx, viewMinMy, viewMaxMx, viewMaxMy, windOffX = 0) {
      if (!sl) return;
      const ix0 = Math.max(viewMinMx, sl.offX);
      const ix1 = Math.min(viewMaxMx, sl.offX + sl.w);
      if (ix1 <= ix0) return;
      const iy0 = Math.max(viewMinMy, sl.offY);
      const iy1 = Math.min(viewMaxMy, sl.offY + sl.h);
      if (iy1 <= iy0) return;

      const sx = ix0 - sl.offX;
      const sy = iy0 - sl.offY;
      const dw = ix1 - ix0;
      const dh = iy1 - iy0;

      targetCtx.save();
      targetCtx.translate(LOW_W / 2 + windOffX, LOW_H / 2 + 16 - (z - camZ));
      targetCtx.scale(1, squash);
      targetCtx.rotate(turn);
      targetCtx.scale(VOX, VOX);
      targetCtx.translate(-camX / VOX, -camY / VOX);
      targetCtx.drawImage(sl.canvas, sx, sy, dw, dh, ix0 - HALF_GRID, iy0 - HALF_GRID, dw, dh);
      targetCtx.restore();
    }

    let _stampCtxOverride = null;
    function stampModelSlice(targetCtx, model, sz, wx, wy, wz, selfAngle, scale, cosA, sinA, bendX = 0, bendY = 0) {
      const outCtx = _stampCtxOverride || targetCtx;
      if (bendX !== 0 || bendY !== 0) {
        const bf = model.count > 1 ? Math.pow(sz / (model.count - 1), 2) : 0;
        wx += bendX * bf;
        wy += bendY * bf;
      }
      const dx = wx - camX;
      const dy = wy - camY;
      const rx = dx * cosA - dy * sinA;
      const ry = dx * sinA + dy * cosA;
      const sx = Math.round(LOW_W / 2 + rx);
      const sy = Math.round(LOW_H / 2 + 16 + ry * squash - (wz - camZ));
      const ox = Math.floor(model.w / 2);
      const oy = Math.floor(model.h / 2);

      outCtx.save();
      outCtx.translate(sx, sy);
      outCtx.scale(scale, squash * scale);
      outCtx.rotate(turn + selfAngle);
      drawSlice(outCtx, model, sz, -ox, -oy);
      outCtx.restore();
    }

    // ---- Impostores: a pilha inteira de um prop renderizada uma vez por (modelo, ângulo, escala) ----
    // Um prop estático vira 1 drawImage por quadro em vez de ~50 (uma por fatia). A curvatura do vento
    // é aplicada ao desenhar, em faixas horizontais deslocadas (bf = (fatia/topo)², como no desenho por fatia).
    // Cache LRU com teto de memória e no máximo IMPOSTOR_BUILDS_PER_FRAME novos por quadro (girar a câmera).
    const IMPOSTOR_ANG_STEPS = 256;
    const IMPOSTOR_BUDGET = 128 * 1024 * 1024; // modelos em escala real (casa ~0,5 MB por ângulo)
    const IMPOSTOR_BUILDS_PER_FRAME = 10;
    const impostorCache = new Map();
    let impostorBytes = 0;
    let impostorBuildsLeft = IMPOSTOR_BUILDS_PER_FRAME;
    let impostorFrameMs = 0; // tempo gasto montando impostores neste quadro (teto ~8 ms)
    const impostorModelIds = new WeakMap();
    let impostorNextId = 1;
    function impostorModelId(m) {
      let id = impostorModelIds.get(m);
      if (!id) { id = impostorNextId++; impostorModelIds.set(m, id); }
      return id;
    }
    // ângulos em cache por (modelo, escala, altura, recorte, squash): na falta do exato, usa o mais próximo
    // dentro da tolerância; fora dela desenha por fatias (exato). Parado, o motor prepara os ângulos vizinhos
    // (passos de 4 = os que o giro usa) para o giro já começar com tudo pronto.
    const impostorAngles = new Map();
    const IMPOSTOR_TOL_STRICT = 4; // ~6°: props grandes e perto da câmera (casas)
    const IMPOSTOR_TOL_LOOSE = 16; // ~22°: props pequenos ou longe
    const IMPOSTOR_PREFETCH_MAX = 400;
    let impostorPrefetch = [];
    function impostorTurnDir() {
      if (typeof targetTurn === 'undefined') return 0;
      const d = targetTurn - turn;
      return Math.abs(d) > 0.002 ? Math.sign(d) : 0;
    }
    function nearestImpostor(base, aq, tol) {
      const angs = impostorAngles.get(base);
      if (!angs) return null;
      let best = -1, bestD = tol + 1;
      for (const a of angs) {
        const d0 = Math.abs(a - aq), d = Math.min(d0, IMPOSTOR_ANG_STEPS - d0);
        if (d < bestD) { bestD = d; best = a; }
      }
      return best >= 0 ? (impostorCache.get(`${base}|${best}`) || null) : null;
    }
    function getPropImpostor(model, selfAngle, scale, nZ, maxSliceIdx, strict = false) {
      const TWO_PI = Math.PI * 2;
      const dir = impostorTurnDir();
      let aq = ((Math.round(((turn + selfAngle) / TWO_PI) * IMPOSTOR_ANG_STEPS) % IMPOSTOR_ANG_STEPS) + IMPOSTOR_ANG_STEPS) % IMPOSTOR_ANG_STEPS;
      if (dir) aq = (Math.round(aq / 4) * 4) % IMPOSTOR_ANG_STEPS; // girando: passos de 4 (64 ângulos)
      const sq = Math.round(scale * 25) / 25;
      const base = `${impostorModelId(model)}|${sq}|${nZ}|${maxSliceIdx}|${squash.toFixed(3)}`;
      const key = `${base}|${aq}`;
      const imp = impostorCache.get(key);
      const job = { model, sq, nZ, maxSliceIdx, base, aq };
      if (imp) {
        impostorCache.delete(key); impostorCache.set(key, imp);
        if (!dir && impostorPrefetch.length < IMPOSTOR_PREFETCH_MAX) impostorPrefetch.push(job);
        return imp;
      }
      const near = nearestImpostor(base, aq, strict ? IMPOSTOR_TOL_STRICT : IMPOSTOR_TOL_LOOSE);
      if (dir) {
        // girando: o que já existe perto serve agora; o orçamento vai para o ângulo À FRENTE do giro
        if (near) {
          const ahead = (aq + dir * 4 + IMPOSTOR_ANG_STEPS) % IMPOSTOR_ANG_STEPS;
          if (impostorBuildsLeft > 0 && !impostorCache.has(`${base}|${ahead}`)) { impostorBuildsLeft--; buildImpostorAt({ ...job, aq: ahead }); }
          return near;
        }
        if (impostorBuildsLeft > 0) { impostorBuildsLeft--; return buildImpostorAt(job); }
        return null; // fatias (exato)
      }
      if (impostorBuildsLeft > 0) { impostorBuildsLeft--; return buildImpostorAt(job); }
      return near; // sem orçamento: próximo dentro da tolerância, ou fatias
    }
    // quadro parado: usa o orçamento que sobrou para preparar ±4 e ±8 passos dos props vistos
    function prefetchImpostors() {
      const jobs = impostorPrefetch;
      impostorPrefetch = [];
      if (impostorTurnDir() || impostorBuildsLeft <= 0 || impostorBytes > IMPOSTOR_BUDGET * 0.7) return;
      for (const d of [4, -4, 8, -8]) {
        for (const j of jobs) {
          if (impostorBuildsLeft <= 0 || impostorBytes > IMPOSTOR_BUDGET * 0.7) return;
          const a4 = (Math.round(j.aq / 4) * 4 + d + IMPOSTOR_ANG_STEPS) % IMPOSTOR_ANG_STEPS;
          if (impostorCache.has(`${j.base}|${a4}`)) continue;
          impostorBuildsLeft--;
          buildImpostorAt({ ...j, aq: a4 });
        }
      }
    }
    // Limpeza do impostor (como pixel art desenhada à mão), feita uma vez por ângulo:
    //  1) pixel solto: um pixel cercado pelos 4 vizinhos iguais vira a cor deles (some o pontilhado
    //     que a rotação das fatias deixa; linhas de 1 px continuam, porque os vizinhos ao longo delas são iguais);
    //  2) buraco de 1 px dentro do sólido é tapado;
    //  3) contorno de 1 px por fora da silhueta, na cor do vizinho escurecida.
    const IMPOSTOR_CLEAN = { on: true, outline: true, dark: 0.42 };
    function cleanImpostorPixels(g, W, H) {
      let img;
      try { img = g.getImageData(0, 0, W, H); } catch (_) { return; }
      const px = new Uint32Array(img.data.buffer);
      const src = px.slice();
      const A = (v) => v >>> 24;
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const i = y * W + x, v = src[i];
          const l = src[i - 1], r = src[i + 1], u = src[i - W], d = src[i + W];
          if (l === r && u === d && l === u && v !== l && A(l) > 200) px[i] = l; // solto ou buraco
          else if (A(v) < 8 && A(l) > 200 && A(r) > 200 && A(u) > 200 && A(d) > 200) px[i] = (l === r || l === u || l === d) ? l : (r === u || r === d ? r : u);
        }
      }
      if (IMPOSTOR_CLEAN.outline) {
        const solid = px.slice();
        const k = IMPOSTOR_CLEAN.dark;
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            const i = y * W + x;
            if (A(solid[i]) >= 8) continue;
            let n = 0;
            if (x > 0 && A(solid[i - 1]) > 200) n = solid[i - 1];
            else if (x < W - 1 && A(solid[i + 1]) > 200) n = solid[i + 1];
            else if (y < H - 1 && A(solid[i + W]) > 200) n = solid[i + W];
            else if (y > 0 && A(solid[i - W]) > 200) n = solid[i - W];
            if (!n) continue;
            const rr = (n & 255) * k, gg = ((n >>> 8) & 255) * k, bb = ((n >>> 16) & 255) * k;
            px[i] = (255 << 24 | (bb & 255) << 16 | (gg & 255) << 8 | (rr & 255)) >>> 0;
          }
        }
      }
      g.putImageData(img, 0, 0);
    }
    function buildImpostorAt(job) {
      const t0 = performance.now();
      const imp = buildImpostorNow(job);
      impostorFrameMs += performance.now() - t0;
      if (impostorFrameMs > 8) impostorBuildsLeft = 0;
      return imp;
    }
    function buildImpostorNow({ model, sq, nZ, maxSliceIdx, base, aq }) {
      const TWO_PI = Math.PI * 2;
      const key = `${base}|${aq}`;
      let imp;

      const a = (aq / IMPOSTOR_ANG_STEPS) * TWO_PI;
      const c = Math.cos(a), s = Math.sin(a);
      const ox = Math.floor(model.w / 2), oy = Math.floor(model.h / 2);
      const R = Math.ceil(Math.hypot(ox + 1, oy + 1) * sq) + 1;
      const W = 2 * R + 2;
      const H = Math.ceil(2 * R * squash) + nZ + 3;
      const ax = R + 1, ay = H - Math.ceil(R * squash) - 2;
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const g = cv.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingEnabled = false;
      for (let k = 0; k < nZ; k++) {
        const sz = Math.min(maxSliceIdx, Math.floor(k / sq));
        g.setTransform(sq * c, squash * sq * s, -sq * s, squash * sq * c, ax, ay - k);
        drawSlice(g, model, sz, -ox, -oy);
      }
      if (IMPOSTOR_CLEAN.on) cleanImpostorPixels(g, W, H);
      // fator de curvatura por linha da imagem (linha acima da base ≈ altura da fatia)
      const rowBend = new Float32Array(H);
      for (let y = 0; y < H; y++) {
        const k = Math.max(0, Math.min(nZ - 1, ay - y));
        const sz = Math.min(maxSliceIdx, Math.floor(k / sq));
        rowBend[y] = model.count > 1 ? Math.pow(sz / (model.count - 1), 2) : 0;
      }
      imp = { canvas: cv, ax, ay, W, H, rowBend, bytes: W * H * 4, base, aq };
      impostorCache.set(key, imp);
      impostorBytes += imp.bytes;
      if (!impostorAngles.has(base)) impostorAngles.set(base, new Set());
      impostorAngles.get(base).add(aq);
      while (impostorBytes > IMPOSTOR_BUDGET && impostorCache.size > 1) {
        const oldest = impostorCache.keys().next().value;
        const old = impostorCache.get(oldest);
        impostorBytes -= old.bytes;
        impostorCache.delete(oldest);
        const set = impostorAngles.get(old.base);
        if (set) { set.delete(old.aq); if (!set.size) impostorAngles.delete(old.base); }
      }
      return imp;
    }
    // desenha o impostor com a curvatura (bx, by) do vento: faixas de linhas com o mesmo deslocamento
    function drawPropImpostor(ctx2d, imp, sx, sy, bx, by, cosA, sinA) {
      const x0 = sx - imp.ax, y0 = sy - imp.ay;
      if (Math.abs(bx) < 0.5 && Math.abs(by) < 0.5) { ctx2d.drawImage(imp.canvas, x0, y0); return; }
      const ex = bx * cosA - by * sinA;
      const ey = (bx * sinA + by * cosA) * squash;
      const H = imp.H, W = imp.W, rb = imp.rowBend;
      let start = 0;
      let px = Math.round(ex * rb[0]), py = Math.round(ey * rb[0]);
      for (let y = 1; y <= H; y++) {
        const nx = y < H ? Math.round(ex * rb[y]) : NaN;
        const ny = y < H ? Math.round(ey * rb[y]) : NaN;
        if (nx !== px || ny !== py) {
          // +1 linha embaixo para não abrir fresta entre faixas deslocadas
          const h = Math.min(H - start, y - start + 1);
          ctx2d.drawImage(imp.canvas, 0, start, W, h, x0 + px, y0 + start + py, W, h);
          start = y; px = nx; py = ny;
        }
      }
    }

    function drawSpeechOverlaysHiRes(speechQueue) {
      if (speechQueue.length === 0) return;
      ctx.save();
      ctx.font = 'bold 13px "Segoe UI", system-ui, -apple-system, sans-serif';
      ctx.textBaseline = 'middle';

      for (const item of speechQueue) {
        const sx = Math.round(item.lowX * pixelScale);
        const sy = Math.round(item.lowY * pixelScale) - 10;
        const tw = ctx.measureText(item.text).width;
        const padX = 11;
        const bw = Math.round(tw + padX * 2);
        const bh = 28;
        const bx = Math.max(8, Math.min(viewW - bw - 8, Math.round(sx - bw / 2)));
        const by = Math.max(8, sy - bh);

        ctx.fillStyle = 'rgba(59, 34, 25, 0.16)';
        ctx.beginPath();
        ctx.roundRect(bx + 2, by + 3, bw, bh, 10);
        ctx.fill();

        ctx.fillStyle = '#FFFDF8';
        ctx.strokeStyle = '#3B2219';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 10);
        ctx.fill();
        ctx.stroke();

        const tailX = Math.max(bx + 12, Math.min(bx + bw - 12, sx));
        ctx.fillStyle = '#FFFDF8';
        ctx.beginPath();
        ctx.moveTo(tailX - 5, by + bh - 1);
        ctx.lineTo(tailX, by + bh + 6);
        ctx.lineTo(tailX + 5, by + bh - 1);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(tailX - 5, by + bh);
        ctx.lineTo(tailX, by + bh + 6);
        ctx.lineTo(tailX + 5, by + bh);
        ctx.stroke();

        ctx.fillStyle = '#3B2219';
        ctx.fillText(item.text, bx + padX, by + bh / 2 + 0.5);
      }
      ctx.restore();
    }

    // Ferramenta em arco durante o golpe (swingTimer): baseLift/arcLift/reach em unidades da escala 1 do jogador
    function pushToolSwingDrawable(push, cosA, sinA, baseLift = 6, arcLift = 4, reach = 10) {
      if (!(swingTimer > 0) || equippedTool === 'none' || !TOOLS_META[equippedTool]) return;
      const tKey = TOOLS_META[equippedTool].modelKey;
      const tModel = tKey ? propModels[tKey] : null;
      if (!tModel) return;
      const S = player.scale || 1;
      const prog = 1 - Math.max(0, Math.min(1, swingTimer / 0.22));
      const swAngle = player.selfAngle + (prog - 0.5) * 2.1;
      const tx = player.x - Math.sin(swAngle) * reach * S;
      const ty = player.y + Math.cos(swAngle) * reach * S;
      const tScale = 0.68 * S;
      const tBaseZ = Math.round(player.z + (baseLift + Math.sin(prog * Math.PI) * arcLift) * S);
      const tTopZ = tBaseZ + Math.ceil(tModel.count * tScale);
      push({
        baseZ: tBaseZ,
        topZ: tTopZ,
        depth: (tx - camX) * sinA + (ty - camY) * cosA + 0.65,
        drawSlice: (z, outCtx = entityCtx) => {
          const sz = Math.min(tModel.count - 1, Math.floor((z - tBaseZ) / tScale));
          stampModelSlice(outCtx, tModel, sz, tx, ty, z, swAngle, tScale, cosA, sinA);
        }
      });
    }

    let tintCanvas = null, tintCtx = null; // rascunho da tinta por objeto (sombra do sol, névoa)
    let canopyCanvas = null, canopyCtx = null; // camada temporária para fade uniforme de copa e silhueta do jogador
    let prevFluidTimeSmoke = 0;
    function renderScene() {
      const dtSmoke = Math.max(0, Math.min(0.1, fluidTime - prevFluidTimeSmoke));
      prevFluidTimeSmoke = fluidTime;
      const prevCamX = camX;
      const prevCamY = camY;
      if (shakeTimer > 0) {
        const sAmp = shakeMag * Math.min(1, shakeTimer / 0.16);
        camX += (Math.random() - 0.5) * 2 * sAmp;
        camY += (Math.random() - 0.5) * 2 * sAmp;
      }
      // sobra do quadro anterior prepara ângulos vizinhos; girando, poucas construções (à frente do giro)
      prefetchImpostors();
      impostorBuildsLeft = impostorTurnDir() ? 4 : IMPOSTOR_BUILDS_PER_FRAME;
      impostorFrameMs = 0;
      try {
      // 1. Fundo do abismo / cor livre do projeto. Sem ele, a cena é desenhada sobre transparente e o céu
      //    (hora, sol, lua, nuvens) entra POR TRÁS no fim (drawSkyBackdrop), depois da tinta de dia/noite.
      const customBg = typeof drawVoidBackground === 'function' && drawVoidBackground(lowCtx, LOW_W, LOW_H);
      if (!customBg) lowCtx.clearRect(0, 0, LOW_W, LOW_H);
      const skyL = skyLight();
      const shadowSun = skyShadowParams(skyL);
      const sceneLights = [];
      if (typeof stepVoidFx === 'function') stepVoidFx();
      const vLayers = typeof voidLayers !== 'undefined' ? voidLayers : null;

      const cosA = Math.cos(turn);
      const sinA = Math.sin(turn);
      const animTick = Math.floor(player.idleTimer * 8); // 8 FPS stepped animation
      const animTime = animTick / 8;
      const camWind = sampleWind(camX, camY, fluidTime);
      const grassAmp = Math.min(1.6, 0.5 + camWind.mag * 0.55);
      const grassLean = camWind.wx * 0.35;
      const speechQueue = [];

      // 2. Bounding box visível no grid 1080×1080 (culling exato por viewport!)
      let minGx = 9999, maxGx = -9999, minGy = 9999, maxGy = -9999;
      const zTopReal = typeof terrainZTop !== 'undefined' ? terrainZTop : TERRAIN_Z_MAX;
      const zBotReal = Math.min(typeof terrainZBottom !== 'undefined' ? terrainZBottom : Z_MIN, vLayers ? vLayers.minZ : 0);
      for (const zTest of [zBotReal, zTopReal]) {
        for (const [cx, cy] of [[0, 0], [LOW_W, 0], [0, LOW_H], [LOW_W, LOW_H]]) {
          const g = unprojectToGrid(cx, cy, zTest, cosA, sinA);
          if (g.gx < minGx) minGx = g.gx;
          if (g.gx > maxGx) maxGx = g.gx;
          if (g.gy < minGy) minGy = g.gy;
          if (g.gy > maxGy) maxGy = g.gy;
        }
      }
      const viewMinMx = Math.max(0, Math.floor(minGx) - 4);
      const viewMinMy = Math.max(0, Math.floor(minGy) - 4);
      const viewMaxMx = Math.min(mw, Math.ceil(maxGx) + 4);
      const viewMaxMy = Math.min(mh, Math.ceil(maxGy) + 4);
      // sol do terreno e oclusores dos props atualizados antes de gerar blocos
      refreshShelter(0);
      updateBakeSun(skyL);
      // chunks de desenho: garante os blocos visíveis (gera os que faltam com orçamento por quadro)
      prepareVisibleTiles(viewMinMx, viewMinMy, viewMaxMx, viewMaxMy);

      const minVisWx = (viewMinMx - HALF_GRID) * VOX - 72;
      const maxVisWx = (viewMaxMx - HALF_GRID) * VOX + 72;
      const minVisWy = (viewMinMy - HALF_GRID) * VOX - 72;
      const maxVisWy = (viewMaxMy - HALF_GRID) * VOX + 72;

      // 3. Coleta de todas as entidades visíveis [baseZ, topZ) para o loop unificado
      const activeDrawables = [];
      const shadowsByZ = new Map();
      const firesByZ = new Map();
      let maxEntityTopZ = typeof terrainZTop !== 'undefined' ? terrainZTop : TERRAIN_Z_MAX;

      // Sombras: cada objeto vira uma figura (dono) por altura de chão; discos do mesmo dono se unem sem escurecer dobrado.
      let shadowOwner = 0;
      const pushShadow = (sh) => {
        const gz = Math.max(Z_MIN, Math.round(sh.groundZ));
        let list = shadowsByZ.get(gz);
        if (!list) { list = []; shadowsByZ.set(gz, list); }
        list.push(sh);
      };
      // Quem se mexe (jogador, NPCs, detritos, itens): discos ao longo do raio de sol, acompanhando o chão.
      // z = altura do corpo (no pulo a sombra se descola); height = altura do corpo; minAlpha: contato que nunca some
      const registerShadow = (x, y, groundZ, z, radiusX, radiusY, alpha, height = 8, minAlpha = 0.35) => {
        const a = alpha * Math.max(minAlpha, shadowSun.strength);
        if (a < 0.01) return;
        const owner = ++shadowOwner, ratio = radiusY / radiusX;
        const st = castShadowStamps(x, y, groundZ, Math.max(groundZ, z), height, radiusX, shadowSun);
        for (let i = 0; i < st.length; i += 4) {
          pushShadow({ owner, x: st[i], y: st[i + 1], groundZ: st[i + 2], radiusX: st[i + 3], radiusY: st[i + 3] * ratio, alpha: a });
        }
      };
      // Props parados: uma elipse esticada para longe do sol (barata; o terreno não corta)
      const registerPropShadow = (x, y, groundZ, radiusX, radiusY, alpha, height) => {
        const a = alpha * shadowSun.strength;
        if (a < 0.01) return;
        pushShadow({ owner: ++shadowOwner, x, y, groundZ, radiusX, radiusY, alpha: a, height });
      };

      // Caixa de oclusão do jogador por quadro (usada para fade de copas e silhueta por cima)
      const plS = player.scale || 1;
      const plDepth = (player.x - camX) * sinA + (player.y - camY) * cosA;
      const plFoot = project(player.x, player.y, player.z);
      const plHead = project(player.x, player.y, player.z + 20 * plS);
      const plMidY = (plFoot.y + plHead.y) * 0.5;
      const plHalfW = 7 * plS;
      let playerOccludedByCanopy = false;
      const canopyFadeOn = typeof ENGINE_TUNING === 'undefined' || ENGINE_TUNING.canopyFade !== false;

      // Props estáticos visíveis
      let playerPoseProp = -1;
      for (const p of props) {
        if (p.destroyed) continue;
        if (p.wx < minVisWx || p.wx > maxVisWx || p.wy < minVisWy || p.wy > maxVisWy) continue;
        const maxDrawZ = p.renderMaxSlice !== undefined
          ? Math.min(p.topZ, p.baseZ + Math.ceil(p.renderMaxSlice * p.scale))
          : p.topZ;
        const maxSliceIdx = p.renderMaxSlice !== undefined
          ? Math.min(p.model.count - 1, p.renderMaxSlice - 1)
          : (p.model.count - 1);
        const dp = (p.wx - camX) * sinA + (p.wy - camY) * cosA;
        const propH = maxDrawZ - p.baseZ;
        const isFoliageProp = typeof FOLIAGE_META !== 'undefined' && Boolean(FOLIAGE_META[p.modelKey]?.isFoliage);
        // copa alta: folhagem, ou qualquer prop marcado pelo jogo com p.canopy = true (ex.: árvore seca)
        const isCanopyTree = canopyFadeOn && propH >= 28 && (isFoliageProp || p.canopy === true);
        if (isCanopyTree) {
          const pFoot = project(p.wx, p.wy, p.baseZ);
          const pTop = project(p.wx, p.wy, maxDrawZ);
          const pHalfW = p.model.w * p.scale * 0.48;
          const screenOverlap = dp > plDepth - 4 && Math.abs(pFoot.x - plFoot.x) <= pHalfW + plHalfW + 3 && plMidY <= pFoot.y + 4 && plMidY >= pTop.y - 4;
          const underCanopy = Math.hypot(p.wx - player.x, p.wy - player.y) <= pHalfW * 1.15 && Math.abs(player.z - p.baseZ) <= propH;
          const targetFade = (screenOverlap || underCanopy) ? 1 : 0;
          p._canopyFade = (p._canopyFade || 0) + (targetFade - (p._canopyFade || 0)) * 0.22;
          if (p._canopyFade < 0.01) p._canopyFade = 0;
          if (p._canopyFade > 0.05 && (screenOverlap || dp > plDepth - 2)) {
            playerOccludedByCanopy = true;
          }
        } else {
          p._canopyFade = 0;
        }
        // móvel em que o jogador está sentado/deitado: entra no grupo do jogador (fatias intercaladas por z)
        const posedOn = !!(player.pose && player.pose.prop === p);
        if (posedOn) playerPoseProp = activeDrawables.length;
        activeDrawables.push({
          baseZ: p.baseZ,
          topZ: maxDrawZ,
          depth: dp,
          canopyFade: isCanopyTree ? (p._canopyFade || 0) : 0,
          canopyCutZ: p.baseZ + Math.round((p.destr?.zCut || 10) * p.scale),
          anchor: { x: p.wx, y: p.wy, z: p.baseZ, r: Math.hypot(p.model.w, p.model.h) * 0.5 * p.scale + 2, h: propH, prop: p },
          drawSlice: (z, outCtx = entityCtx) => {
            const sz = Math.min(maxSliceIdx, Math.floor((z - p.baseZ) / p.scale));
            const flashOff = (p.destr && p.destr.hitFlash > 0) ? Math.sin(fluidTime * 75) * 1.4 : 0;
            stampModelSlice(outCtx, p.model, sz, p.wx, p.wy, z, p.selfAngle, p.scale, cosA, sinA, (p.bx || 0) + flashOff, p.by || 0);
          },
          drawWhole: ((p.destr && p.destr.hitFlash > 0) || posedOn || (p._canopyFade > 0.01) || window.__NO_IMPOSTORS__) ? null : () => {
            // grande e perto da câmera: tolerância de ângulo pequena (senão fatias, exato)
            const strict = p.model.w * p.scale >= 48 && Math.hypot(p.wx - camX, p.wy - camY) < 320;
            const imp = getPropImpostor(p.model, p.selfAngle, p.scale, maxDrawZ - p.baseZ, maxSliceIdx, strict);
            if (!imp) return false; // sem orçamento neste quadro: desenha por fatias
            const dx = p.wx - camX, dy = p.wy - camY;
            const sx = Math.round(LOW_W / 2 + dx * cosA - dy * sinA);
            const sy = Math.round(LOW_H / 2 + 16 + (dx * sinA + dy * cosA) * squash - (p.baseZ - camZ));
            drawPropImpostor(entityCtx, imp, sx, sy, p.bx || 0, p.by || 0, cosA, sinA);
            return true;
          }
        });
        if (maxDrawZ > maxEntityTopZ) maxEntityTopZ = maxDrawZ;
        // a sombra do prop no chão vem assada no terreno (sunOccH, 02e-sun-shade.js); props pequenos sem oclusor ganham uma mancha
        if (propH >= 6 && !p.noShadow && p.model && !(BAKE_SUN && sunOccShapes.has(p))) {
          const r = Math.max(3, p.model.w * p.scale * 0.32);
          registerPropShadow(p.wx, p.wy, p.baseZ, r, r * 0.62, 0.2, propH);
        }
        if (p.isFire) {
          const fz = p.baseZ + (p.light && p.light.z !== undefined
            ? p.light.z
            : (p.modelKey === 'stone_lantern' ? 20 : (p.modelKey === 'street_torch' ? 18 : (p.modelKey === 'campfire' ? 8 : Math.max(4, Math.round((p.topZ - p.baseZ) * 0.65))))));
          if (fz > maxEntityTopZ) maxEntityTopZ = fz;
          if (!firesByZ.has(fz)) firesByZ.set(fz, []);
          firesByZ.get(fz).push(p);
          sceneLights.push({
            wx: p.wx,
            wy: p.wy,
            z: fz,
            radius: (p.light && p.light.radius) || (34 * (p.scale || 1)),
            color: (p.light && p.light.color) || [255, 186, 90],
            flicker: true,
            warmCore: true
          });
        } else if (p.light || p.lights) {
          const ang = p.selfAngle || 0;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const list = p.lights ? p.lights : [p.light];
          for (const li of list) {
            if (!li) continue;
            const ox = (li.ox || 0) * (p.scale || 1);
            const oy = (li.oy || 0) * (p.scale || 1);
            sceneLights.push({
              wx: p.wx + ox * ca - oy * sa,
              wy: p.wy + ox * sa + oy * ca,
              z: p.baseZ + (li.z ?? Math.round(propH * 0.7)),
              radius: li.radius || 30,
              color: li.color || [255, 214, 140],
              flicker: li.flicker !== undefined ? li.flicker : false,
              warmCore: !!li.warmCore,
              minK: li.minK || 0
            });
          }
        }
        if (typeof emitSmokePuff === 'function' && dtSmoke > 0) {
          if (p.smoke) {
            if (Math.random() < (p.smoke.rate || 2.0) * dtSmoke) {
              const ang = p.selfAngle || 0;
              const ca = Math.cos(ang), sa = Math.sin(ang);
              const ox = (p.smoke.ox || 0) * (p.scale || 1);
              const oy = (p.smoke.oy || 0) * (p.scale || 1);
              emitSmokePuff(
                p.wx + ox * ca - oy * sa,
                p.wy + ox * sa + oy * ca,
                p.baseZ + (p.smoke.z ?? propH),
                p.smoke
              );
            }
          } else if (p.isFire && p.modelKey === 'campfire') {
            if (Math.random() < 2.4 * dtSmoke) {
              emitSmokePuff(p.wx, p.wy, p.baseZ + 12, { color: '#DDD5CC', size: 2 });
            }
          }
        }
      }

      // Pickups das Ferramentas visíveis
      for (const pk of toolPickups) {
        if (pk.wx < minVisWx || pk.wx > maxVisWx || pk.wy < minVisWy || pk.wy > maxVisWy) continue;
        const tKey = TOOLS_META[pk.toolId].modelKey;
        const tModel = tKey ? propModels[tKey] : null;
        if (!tModel) continue;
        const tScale = 1.0;
        const bob = Math.sin(player.idleTimer * 3.2 + pk.wx * 0.05) * 2.0;
        const pBaseZ = Math.round(pk.baseZ + 4 + bob);
        const pTopZ = pBaseZ + Math.ceil(tModel.count * tScale);
        const spinAngle = player.idleTimer * 1.8 + pk.wx * 0.04;
        const dp = (pk.wx - camX) * sinA + (pk.wy - camY) * cosA;
        registerShadow(pk.wx, pk.wy, pk.baseZ, pBaseZ, 4.5, 2.8, 0.24, 5);
        activeDrawables.push({
          baseZ: pBaseZ,
          topZ: pTopZ,
          depth: dp,
          drawSlice: (z) => {
            const sz = Math.min(tModel.count - 1, Math.floor((z - pBaseZ) / tScale));
            stampModelSlice(entityCtx, tModel, sz, pk.wx, pk.wy, z, spinAngle, tScale, cosA, sinA);
          }
        });
        if (pTopZ > maxEntityTopZ) maxEntityTopZ = pTopZ;
      }

      // Corpos em queda (Pêndulo Invertido 3D)
      for (const fb of fallingBodies) {
        const sinP = Math.sin(fb.phi);
        const cosP = Math.cos(fb.phi);
        for (let sz = fb.zCut; sz < fb.model.count; sz++) {
          const dz = (sz - fb.zCut) * fb.scale;
          const sx = fb.wx + dz * sinP * fb.dx;
          const sy = fb.wy + dz * sinP * fb.dy;
          const szWorld = Math.round(fb.baseZ + fb.zCut * fb.scale + dz * cosP);
          const dp = (sx - camX) * sinA + (sy - camY) * cosA;
          activeDrawables.push({
            baseZ: szWorld,
            topZ: szWorld + 1,
            depth: dp + 0.15,
            drawSlice: (z) => {
              stampModelSlice(entityCtx, fb.model, sz, sx, sy, z, fb.selfAngle, fb.scale, cosA, sinA);
            }
          });
          if (szWorld + 1 > maxEntityTopZ) maxEntityTopZ = szWorld + 1;
        }
      }

      // Drops balísticos (wood_log / stone_chunk)
      for (const dr of debrisDrops) {
        if (!dr.model) continue;
        if (dr.x < minVisWx || dr.x > maxVisWx || dr.y < minVisWy || dr.y > maxVisWy) continue;
        const dBaseZ = Math.round(dr.z);
        const dTopZ = dBaseZ + Math.ceil(dr.model.count * dr.scale);
        const dp = (dr.x - camX) * sinA + (dr.y - camY) * cosA;
        const dCell = getCellAt(dr.x, dr.y);
        const gH = dCell ? (dCell.hasCave && dr.z < dCell.caveCeil - 2 ? dCell.caveFloor : dCell.h) : null;
        if (gH !== null && !dr.inWater) {
          registerShadow(dr.x, dr.y, gH, dr.z, 3.8, 2.4, 0.22, 4);
        }
        activeDrawables.push({
          baseZ: dBaseZ,
          topZ: dTopZ,
          depth: dp + 0.1,
          drawSlice: (z) => {
            const sz = Math.min(dr.model.count - 1, Math.floor((z - dBaseZ) / dr.scale));
            stampModelSlice(entityCtx, dr.model, sz, dr.x, dr.y, z, dr.selfAngle, dr.scale, cosA, sinA);
          }
        });
        if (dTopZ > maxEntityTopZ) maxEntityTopZ = dTopZ;
      }

      // Coletáveis visíveis (flutuam girando)
      for (const f of collectibles) {
        if (f.collected) continue;
        if (f.wx < minVisWx || f.wx > maxVisWx || f.wy < minVisWy || f.wy > maxVisWy) continue;
        const bob = Math.sin(player.idleTimer * 3.5 + f.wx * 0.05) * 2.2;
        const fBaseZ = Math.round(f.baseZ + 4 + bob);
        const fModel = propModels[f.modelKey];
        if (!fModel) continue;
        const fTopZ = fBaseZ + fModel.count;
        const spinAngle = player.idleTimer * 2.5 + f.wx * 0.03;
        const dp = (f.wx - camX) * sinA + (f.wy - camY) * cosA;
        registerShadow(f.wx, f.wy, f.baseZ, fBaseZ, 5, 3, 0.25, 6);
        activeDrawables.push({
          baseZ: fBaseZ,
          topZ: fTopZ,
          depth: dp,
          drawSlice: (z) => {
            stampModelSlice(entityCtx, fModel, z - fBaseZ, f.wx, f.wy, z, spinAngle, 1.0, cosA, sinA);
          }
        });
        if (fTopZ > maxEntityTopZ) maxEntityTopZ = fTopZ;
      }

      // NPCs visíveis
      for (const npc of npcs) {
        if (npc.x < minVisWx || npc.x > maxVisWx || npc.y < minVisWy || npc.y > maxVisWy) continue;
        const bob = npc.moving ? Math.abs(Math.sin(npc.walkPhase * 2)) * 0.8 : Math.sin(player.idleTimer * 2.5) * 0.3;
        const nBaseZ = Math.round(npc.z + bob);
        const nTopZ = nBaseZ + Math.ceil(npc.model.count * npc.scale);
        const dp = (npc.x - camX) * sinA + (npc.y - camY) * cosA;
        registerShadow(npc.x, npc.y, npc.z, npc.z, 5.2, 3.4, 0.28, npc.model ? npc.model.count * (npc.scale || 1) : 14);
        activeDrawables.push({
          baseZ: nBaseZ,
          topZ: nTopZ,
          depth: dp + 0.2,
          anchor: { x: npc.x, y: npc.y, z: nBaseZ, r: Math.hypot(npc.model.w, npc.model.h) * 0.5 * npc.scale + 2, h: nTopZ - nBaseZ },
          drawSlice: (z) => {
            const sz = Math.min(npc.model.count - 1, Math.floor((z - nBaseZ) / npc.scale));
            stampModelSlice(entityCtx, npc.model, sz, npc.x, npc.y, z, npc.selfAngle, npc.scale, cosA, sinA);
          }
        });
        if (nTopZ > maxEntityTopZ) maxEntityTopZ = nTopZ;
        if (npc.speech && npc.speech.timer > 0) {
          const sp = project(npc.x, npc.y, npc.z + 18);
          speechQueue.push({ lowX: sp.x, lowY: sp.y, text: npc.speech.text });
        }
      }

      const resolveRenderModel = (key) => {
        if (!key) return null;
        return propModels[key] ||
          (typeof customAvatarModels !== 'undefined' && customAvatarModels[key]) ||
          (typeof window !== 'undefined' && window.customAvatarModels && window.customAvatarModels[key]) ||
          null;
      };
      const pickWalkFrame = (model, isWalking, phase) => {
        if (!model || !Array.isArray(model.walkFrames) || model.walkFrames.length < 3 || !isWalking) {
          return { m: model, stepBob: 0, frameIdx: 0 };
        }
        const s = Math.sin(phase || 0);
        if (s > 0.30) return { m: model.walkFrames[1], stepBob: 0.65, frameIdx: 1 };
        if (s < -0.30) return { m: model.walkFrames[2], stepBob: 0.65, frameIdx: 2 };
        return { m: model.walkFrames[0], stepBob: 0, frameIdx: 0 };
      };
      if (Array.isArray(window.__DEWKEEPER_NPCS__)) {
        const pushNpcDrawable = (d) => {
          activeDrawables.push(d);
          if (d.topZ > maxEntityTopZ) maxEntityTopZ = d.topZ;
        };
        const fallbackRegAvatar = avatarRenderers[player.avatar];
        for (let ni = 0; ni < window.__DEWKEEPER_NPCS__.length; ni++) {
          const npc = window.__DEWKEEPER_NPCS__[ni];
          if (!npc || npc.x < minVisWx || npc.x > maxVisWx || npc.y < minVisWy || npc.y > maxVisWy) continue;
          const npcBaseModel = (npc.avatar ? resolveRenderModel(npc.avatar) : null) || resolveRenderModel('custom_char_chibi');
          const S = npc.scale || 0.92;
          const dpNpc = (npc.x - camX) * sinA + (npc.y - camY) * cosA;
          const npcRegAvatar = (npc.avatar && avatarRenderers[npc.avatar]) || fallbackRegAvatar;
          const walkPick = pickWalkFrame(npcBaseModel, npc.isWalking, npc.walkPhase);
          const npcModel = walkPick.m;
          registerShadow(npc.x, npc.y, npc.z, npc.z, 5.2 * S, 3.4 * S, 0.28, (npcModel ? npcModel.count : 18) * S);
          if (npcModel) {
            const npcBob = npc.isWalking ? (npcModel !== npcBaseModel ? walkPick.stepBob * S : Math.abs(Math.sin(npc.walkPhase || 0)) * 0.55 * S) : 0;
            const avBaseZ = Math.round(npc.z + npcBob);
            const avTopZ = avBaseZ + Math.ceil(npcModel.count * S);
            activeDrawables.push({
              baseZ: avBaseZ,
              topZ: avTopZ,
              depth: dpNpc + 0.5,
              anchor: { x: npc.x, y: npc.y, z: avBaseZ, r: Math.hypot(npcModel.w, npcModel.h) * 0.5 * S + 2, h: avTopZ - avBaseZ },
              drawSlice: (z, outCtx = entityCtx) => {
                const sz = Math.min(npcModel.count - 1, Math.floor((z - avBaseZ) / S));
                stampModelSlice(outCtx, npcModel, sz, npc.x, npc.y, z, npc.selfAngle || 0, S, cosA, sinA);
              }
            });
            if (avTopZ > maxEntityTopZ) maxEntityTopZ = avTopZ;
          } else if (npcRegAvatar) {
            const cosN = Math.cos(npc.selfAngle || 0);
            const sinN = Math.sin(npc.selfAngle || 0);
            npcRegAvatar({
              player: npc, cosA, sinA, cosC: cosN, sinC: sinN, bob: 0,
              t: npc.walkPhase || 0, inAir: false, depth: dpNpc, S,
              push: pushNpcDrawable,
              pushToolSwing: () => {}
            });
          } else if (typeof pushHumanoidDrawables === 'function') {
            const npcTop = pushHumanoidDrawables(activeDrawables, npc, cosA, sinA, 0);
            if (npcTop > maxEntityTopZ) maxEntityTopZ = npcTop;
          }
        }
      }

      // Jogador: avatar registrado pelo jogo (registerAvatarRenderer), 'custom_*' do Studio ou humanoide (padrão)
      const playerDrawStart = activeDrawables.length;
      let playerBlinkHidden = false;
      {
        const cosC = Math.cos(player.selfAngle);
        const sinC = Math.sin(player.selfAngle);
        const t = player.walkPhase;
        const inAir = !player.onGround;
        const dpPlayer = (player.x - camX) * sinA + (player.y - camY) * cosA;

        const hAbove = Math.max(0, player.z - player.groundZ);
        const shrink = Math.max(0.45, 1.0 - hAbove / 55);
        registerShadow(player.x, player.y, player.groundZ, player.z, 6.2 * shrink * (player.scale || 1), 4.0 * shrink * (player.scale || 1), 0.32 * shrink, 16 * (player.scale || 1));

        playerBlinkHidden = player.hurtTimer > 0 && (Math.floor((1.0 - player.hurtTimer) * 6) % 2 === 0);
        const bob = inAir ? 0 : (player.isWalking ? Math.abs(Math.sin(t * 2)) * 0.7 : Math.sin(player.idleTimer * 2.4) * 0.35);
        const resolveEquipModel = (key) => {
          if (!key) return null;
          return propModels[key] ||
            (typeof customAvatarModels !== 'undefined' && customAvatarModels[key]) ||
            (typeof window !== 'undefined' && window.customAvatarModels && window.customAvatarModels[key]) ||
            null;
        };
        const composeEquippedModel = (baseModel, frameKey = '0') => {
          if (!baseModel || typeof EQUIP_SLOT_ORDER === 'undefined' || typeof equippedSlots === 'undefined') return baseModel;
          const eqPairs = [];
          for (const slot of EQUIP_SLOT_ORDER) {
            const key = equippedSlots[slot];
            const m = key ? resolveEquipModel(key) : null;
            if (m) eqPairs.push([key, m]);
          }
          if (!eqPairs.length) return baseModel;
          if (!baseModel._eqId) baseModel._eqId = Math.random().toString(36).slice(2, 9);
          const sig = baseModel._eqId + '|' + frameKey + '|' + eqPairs.map(([k]) => k).join(',');
          if (typeof equippedCacheSig !== 'undefined' && equippedCacheSig === sig && equippedCacheModel) return equippedCacheModel;
          if (typeof document === 'undefined' || typeof document.createElement !== 'function') return baseModel;
          const models = [baseModel, ...eqPairs.map(([, m]) => m)];
          const w = Math.max(...models.map((m) => m.w || 1));
          const h = Math.max(...models.map((m) => m.h || 1));
          const count = Math.max(...models.map((m) => m.count || 1));
          const sheet = document.createElement('canvas');
          sheet.width = w * count;
          sheet.height = h;
          const sctx = sheet.getContext && sheet.getContext('2d');
          if (!sctx) return baseModel;
          sctx.imageSmoothingEnabled = false;
          for (let z = 0; z < count; z++) {
            for (const m of models) {
              if (z >= (m.count || 0)) continue;
              const ox = Math.floor((w - m.w) / 2);
              const oy = Math.floor((h - m.h) / 2);
              drawSlice(sctx, m, z, z * w + ox, oy);
            }
          }
          equippedCacheSig = sig;
          equippedCacheModel = { sheet, count, w, h };
          return equippedCacheModel;
        };

        const rawCustomAvModel = (typeof player.avatar === 'string' && player.avatar.startsWith('custom_'))
          ? resolveEquipModel(player.avatar)
          : null;
        const playerWalkPick = pickWalkFrame(rawCustomAvModel, player.isWalking && !inAir, t);
        const customAvModel = playerWalkPick.m ? composeEquippedModel(playerWalkPick.m, String(playerWalkPick.frameIdx)) : null;
        const pushPlayerDrawable = (d) => {
          activeDrawables.push(d);
          if (d.topZ > maxEntityTopZ) maxEntityTopZ = d.topZ;
        };
        const registeredAvatar = avatarRenderers[player.avatar];
        if (!playerBlinkHidden && registeredAvatar) {
          registeredAvatar({
            player, cosA, sinA, cosC, sinC, bob, t, inAir, depth: dpPlayer, S: player.scale || 1,
            push: pushPlayerDrawable,
            pushToolSwing: (baseLift, arcLift, reach) => pushToolSwingDrawable(pushPlayerDrawable, cosA, sinA, baseLift, arcLift, reach)
          });
        } else if (!playerBlinkHidden && !customAvModel && typeof pushHumanoidDrawables === 'function') {
          const humanTop = pushHumanoidDrawables(activeDrawables, player, cosA, sinA, bob);
          if (humanTop > maxEntityTopZ) maxEntityTopZ = humanTop;
          if (typeof EQUIP_SLOT_ORDER !== 'undefined' && typeof equippedSlots !== 'undefined') {
            const S = player.scale || 1;
            const eqBaseZ = Math.round(player.z + bob * S);
            for (const slot of EQUIP_SLOT_ORDER) {
              const eqModel = resolveEquipModel(equippedSlots[slot]);
              if (!eqModel) continue;
              const eqTopZ = eqBaseZ + Math.ceil(eqModel.count * S);
              activeDrawables.push({
                baseZ: eqBaseZ,
                topZ: eqTopZ,
                depth: dpPlayer + (slot === 'back' ? 0.45 : 0.55),
                drawSlice: (z, outCtx = entityCtx) => {
                  const sz = Math.min(eqModel.count - 1, Math.floor((z - eqBaseZ) / S));
                  stampModelSlice(outCtx, eqModel, sz, player.x, player.y, z, player.selfAngle, S, cosA, sinA);
                }
              });
              if (eqTopZ > maxEntityTopZ) maxEntityTopZ = eqTopZ;
            }
          }
        } else if (!playerBlinkHidden && customAvModel) {
          const S = player.scale || 1;
          const avBaseZ = Math.round(player.z + bob * S);
          const avTopZ = avBaseZ + Math.ceil(customAvModel.count * S);
          activeDrawables.push({
            baseZ: avBaseZ,
            topZ: avTopZ,
            depth: dpPlayer + 0.5,
            drawSlice: (z, outCtx = entityCtx) => {
              const sz = Math.min(customAvModel.count - 1, Math.floor((z - avBaseZ) / S));
              stampModelSlice(outCtx, customAvModel, sz, player.x, player.y, z, player.selfAngle, S, cosA, sinA);
            }
          });
          if (avTopZ > maxEntityTopZ) maxEntityTopZ = avTopZ;

          pushToolSwingDrawable(pushPlayerDrawable, cosA, sinA, 6, 4, 10);
        }

        if (player.speech && player.speech.timer > 0) {
          player.speech.timer--;
          const sp = project(player.x, player.y, player.z + 24 * (player.scale || 1));
          speechQueue.push({ lowX: sp.x, lowY: sp.y, text: player.speech.text });
        }
      }

      for (let i = playerDrawStart; i < activeDrawables.length; i++) activeDrawables[i].grp = 'player';
      if (playerPoseProp >= 0 && activeDrawables[playerPoseProp]) activeDrawables[playerPoseProp].grp = 'player';

      // Ordenar uma única vez por profundidade para desenhar back-to-front em cada fatia z
      activeDrawables.sort((a, b) => a.depth - b.depth);

      // Bucket das partículas 3D por fatia Z para oclusão correta atrás de falésias
      const particlesByZ = new Map();
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const pz = Math.max(Z_MIN, Math.min(maxEntityTopZ, Math.round(p.z)));
        if (!particlesByZ.has(pz)) particlesByZ.set(pz, []);
        particlesByZ.get(pz).push(p);
      }

      // Buckets dinâmicos por fatia Z para WaveBuffer, FlowStreaks, FloatingItems e Cachoeiras de Montanha
      const wavesByZ = new Map();
      for (let dy = 1; dy < WAVE_H - 1; dy++) {
        const cwy = waveOriginY + (dy + 0.5) * WAVE_CELL;
        if (cwy < minVisWy || cwy > maxVisWy) continue;
        const row = dy * WAVE_W;
        for (let dx = 1; dx < WAVE_W - 1; dx++) {
          const val = waveCurr[row + dx];
          if (Math.abs(val) < 0.14) continue;
          const cwx = waveOriginX + (dx + 0.5) * WAVE_CELL;
          if (cwx < minVisWx || cwx > maxVisWx) continue;
          const mx = Math.floor(cwx / VOX + HALF_GRID);
          const my = Math.floor(cwy / VOX + HALF_GRID);
          if (mx < 0 || mx >= mw || my < 0 || my >= mh) continue;
          const wIdx = my * mw + mx;
          const wMat = matMap[wIdx];
          if (!isWetMat(wMat)) continue;
          const surfZ = wMat === MAT_SHALLOW ? (hmap[wIdx] < 0 ? -1 : hmap[wIdx]) : (hmap[wIdx] < 0 ? -2 : hmap[wIdx]);
          if (!wavesByZ.has(surfZ)) wavesByZ.set(surfZ, []);
          wavesByZ.get(surfZ).push({ wx: cwx, wy: cwy, val });
        }
      }

      const streaksByZ = new Map();
      for (let i = 0; i < flowStreaks.length; i++) {
        const s = flowStreaks[i];
        if (s.hLen < 2) continue;
        if (s.x < minVisWx - 24 || s.x > maxVisWx + 24 || s.y < minVisWy - 24 || s.y > maxVisWy + 24) continue;
        const sz = Math.round(s.z);
        if (!streaksByZ.has(sz)) streaksByZ.set(sz, []);
        streaksByZ.get(sz).push(s);
      }

      const floatingByZ = new Map();
      for (let i = 0; i < floatingItems.length; i++) {
        const f = floatingItems[i];
        if (f.x < minVisWx || f.x > maxVisWx || f.y < minVisWy || f.y > maxVisWy) continue;
        const fz = Math.round(f.z);
        if (!floatingByZ.has(fz)) floatingByZ.set(fz, []);
        floatingByZ.get(fz).push(f);
      }

      const visWaterfalls = [];
      for (let i = 0; i < waterfallDrops.length; i++) {
        const wd = waterfallDrops[i];
        if (wd.wx >= minVisWx && wd.wx <= maxVisWx && wd.wy >= minVisWy && wd.wy <= maxVisWy) {
          visWaterfalls.push(wd);
        }
      }

      // Clima: chuva/areia/respingos e brilhos de umidade por fatia; molhado escurece terra e pedra
      const weatherByZ = bucketWeatherParticles(minVisWx, minVisWy, maxVisWx, maxVisWy, Z_MIN, maxEntityTopZ);
      const glintsByZ = bucketWetGlints(minVisWx, minVisWy, maxVisWx, maxVisWy);
      const wetDark = SKY.indoor ? 0 : Math.min(0.8, SKY.wetness * 0.8);

      // 4. Loop Unificado Slice-by-Slice (Terreno + Destination-Out + Grama + Partículas + Entidades)
      entityCtx.globalCompositeOperation = 'source-over';
      entityCtx.clearRect(0, 0, LOW_W, LOW_H);
      let entityStarted = false;
      const sliceEvt = { z: 0, minVisWx, maxVisWx, minVisWy, maxVisWy };
      const hasSliceLayers = !!(engineListeners.renderSlice && engineListeners.renderSlice.length);
      const dropStreakTick = Math.floor(fluidTime * 10);

      let activeCaveCeil = null;
      const playerCaveCell = getCellAt(player.x, player.y);
      if (playerCaveCell && playerCaveCell.hasCave && player.z < playerCaveCell.caveCeil - 2) {
        activeCaveCeil = playerCaveCell.caveCeil;
      } else if (
        window.__STUDIO_EDIT_MODE__ &&
        window.__STUDIO__ &&
        window.__STUDIO__.activeTool === 'cave_carve' &&
        window.__STUDIO__.hoverWorld
      ) {
        const hw = window.__STUDIO__.hoverWorld;
        const hc = getCellAt(hw.wx, hw.wy);
        if (hc && hc.hasCave) activeCaveCeil = hc.caveCeil;
      }

      const zLoopMin = Math.max(-200, Math.min(zBotReal, Math.floor(player.z) - 1));
      const mist = mistParams(zLoopMin);
      for (let z = zLoopMin; z <= maxEntityTopZ; z++) {
        const isCaveCutaway = activeCaveCeil !== null && z >= activeCaveCeil;
        // 4a. Fatia do terreno (Tight-Crop Bounded Slice + skip O(1))
        const tSlice = z <= TERRAIN_Z_MAX && levelVisible('t', z);
        // rocha embaixo da ilha flutuante / cortina de água na beira do void
        const vSlice = vLayers ? vLayers.slices[z] : null;
        const vBase = vLayers ? vLayers.base : Z_MIN;
        if (vSlice && (z < vBase || !tSlice)) drawVoidSlice(lowCtx, vSlice, z, viewMinMx, viewMinMy, viewMaxMx, viewMaxMy);
        if (tSlice && viewMaxMx > viewMinMx && viewMaxMy > viewMinMy) {
          if (isCaveCutaway) lowCtx.globalAlpha = 0.22;
          drawTerrainLevel(lowCtx, 't', z, viewMinMx, viewMinMy, viewMaxMx, viewMaxMy);
          if (isCaveCutaway) lowCtx.globalAlpha = 1.0;
          if (wetDark > 0.01 && !isCaveCutaway) {
            lowCtx.globalCompositeOperation = 'multiply';
            lowCtx.globalAlpha = wetDark;
            drawTerrainLevel(lowCtx, 't', z, viewMinMx, viewMinMy, viewMaxMx, viewMaxMy);
            lowCtx.globalCompositeOperation = 'source-over';
            lowCtx.globalAlpha = 1.0;
          }
          if (vSlice && z >= vBase) drawVoidSlice(lowCtx, vSlice, z, viewMinMx, viewMinMy, viewMaxMx, viewMaxMy);

          // Brilho animado na superfície da água (z = -2 profunda, z = -1 rasa)
          if (z === -2 || z === -1) {
            lowCtx.fillStyle = z === -1 ? 'rgba(236, 254, 255, 0.62)' : 'rgba(224, 242, 254, 0.55)';
            const step = 12;
            const startX = Math.floor(minVisWx / step) * step;
            const startY = Math.floor(minVisWy / step) * step;
            const targetMat = z === -1 ? MAT_SHALLOW : MAT_WATER;
            for (let wy = startY; wy <= maxVisWy; wy += step) {
              for (let wx = startX; wx <= maxVisWx; wx += step) {
                const c = getCellAt(wx, wy);
                if (!c || c.mat !== targetMat || c.h >= 0) continue;
                if (((c.mx + c.my + animTick) % 9) === 0) {
                  const wp = project(wx, wy, z + 0.2);
                  lowCtx.fillRect(Math.round(wp.x), Math.round(wp.y), 3, 1);
                }
              }
            }
          }

          // WaveBuffer (cristas/cavas), FlowStreaks & FloatingItems em qualquer cota Z com oclusão 3D
          const wList = wavesByZ.get(z);
          if (wList) {
            for (let i = 0; i < wList.length; i++) {
              const wv = wList[i];
              const wp = project(wv.wx, wv.wy, z + 0.2);
              const px = Math.round(wp.x);
              const py = Math.round(wp.y);
              if (px < -4 || px >= LOW_W + 4 || py < -4 || py >= LOW_H + 4) continue;
              if (wv.val > 0) {
                lowCtx.fillStyle = wv.val > 0.7 ? 'rgba(240, 249, 255, 0.72)' : 'rgba(224, 242, 254, 0.45)';
              } else {
                lowCtx.fillStyle = wv.val < -0.7 ? 'rgba(24, 118, 186, 0.52)' : 'rgba(36, 148, 214, 0.34)';
              }
              lowCtx.fillRect(px - 1, py, 3, 1);
            }
          }

          const sList = streaksByZ.get(z);
          if (sList) {
            const warmStreak = skyL.warm > 0.25;
            const nightStreak = skyL.darkness > 0.35;
            const calmCol = warmStreak
              ? 'rgba(255, 236, 200, 0.62)'
              : (nightStreak ? 'rgba(190, 224, 255, 0.52)' : 'rgba(232, 248, 255, 0.58)');
            const deflCol = warmStreak
              ? 'rgba(255, 248, 230, 0.92)'
              : (nightStreak ? 'rgba(232, 246, 255, 0.86)' : 'rgba(255, 255, 255, 0.92)');
            for (let i = 0; i < sList.length; i++) {
              const s = sList[i];
              const isDefl = s.deflect >= 0.16;
              lowCtx.strokeStyle = isDefl ? deflCol : calmCol;
              lowCtx.lineWidth = s.deflect > 0.35 ? 1.5 : 1;
              lowCtx.beginPath();
              const p0 = project(s.hist[0], s.hist[1], z + 0.25);
              lowCtx.moveTo(p0.x, p0.y);
              for (let k = 1; k < s.hLen; k++) {
                const pk = project(s.hist[k * 2], s.hist[k * 2 + 1], z + 0.25);
                lowCtx.lineTo(pk.x, pk.y);
              }
              lowCtx.stroke();
            }
          }

          const flList = floatingByZ.get(z);
          if (flList) {
            for (let i = 0; i < flList.length; i++) {
              const f = flList[i];
              const bob = Math.sin(fluidTime * 3.2 + f.phase) * 0.25;
              const fp = project(f.x, f.y, z + 0.3 + bob);
              const px = Math.round(fp.x);
              const py = Math.round(fp.y);
              if (px < -4 || px >= LOW_W + 4 || py < -4 || py >= LOW_H + 4) continue;
              lowCtx.fillStyle = f.color;
              lowCtx.fillRect(px, py, 2, 2);
            }
          }

          // Espuma animada nas quedas de cachoeiras dinâmicas (ΔZ >= 3)
          if (visWaterfalls.length > 0) {
            lowCtx.fillStyle = 'rgba(240, 249, 255, 0.82)';
            for (let i = 0; i < visWaterfalls.length; i++) {
              const wd = visWaterfalls[i];
              if (z < wd.botZ || z > wd.topZ) continue;
              if (((z + dropStreakTick + wd.mx * 3 + wd.my * 5) % 4) === 0 || z <= wd.botZ + 1) {
                const wp = project(wd.wx, wd.wy, z + 0.2);
                lowCtx.fillRect(Math.round(wp.x) - 1, Math.round(wp.y), 2, 2);
              }
            }
          }

          // 4b. Recorte matemático de oclusão 3D em entityCanvas
          if (entityStarted && !isCaveCutaway) {
            entityCtx.globalCompositeOperation = 'destination-out';
            drawBoundedSliceTo(entityCtx, tSlice, z, viewMinMx, viewMinMy, viewMaxMx, viewMaxMy);
            entityCtx.globalCompositeOperation = 'source-over';
          }
        }

        // 4a-bis. Camadas extras do jogo nesta altura (ex.: uma cachoeira simulada pelo jogo)
        if (hasSliceLayers) { sliceEvt.z = z; emitEngine('renderSlice', sliceEvt); }

        // Sombras dinâmicas no chão na altura z
        const shList = shadowsByZ.get(z);
        if (shList) {
          let curOwner = -1, curCtx = null;
          for (const sh of shList) {
            const c = getCellAt(sh.x, sh.y);
            const onTerrain = c && (
              Math.abs(sh.groundZ - c.h) <= 1.2 ||
              (isWetMat(c.mat) && Math.abs(sh.groundZ - waterSurfZ(c)) <= 1.2) ||
              (c.hasCave && Math.abs(sh.groundZ - c.caveFloor) <= 1.2)
            );
            const targetShadowCtx = onTerrain ? lowCtx : entityCtx;
            const sp = project(sh.x, sh.y, sh.groundZ + 0.3);
            if (sh.owner !== curOwner || targetShadowCtx !== curCtx) {
              if (curCtx) curCtx.fill();
              curOwner = sh.owner; curCtx = targetShadowCtx;
              targetShadowCtx.fillStyle = `rgba(38, 22, 14, ${sh.alpha.toFixed(3)})`;
              targetShadowCtx.beginPath();
            }
            if (sh.height === undefined) { // disco de sombra de quem se mexe
              targetShadowCtx.moveTo(sp.x + sh.radiusX, sp.y);
              targetShadowCtx.ellipse(sp.x, sp.y, sh.radiusX, sh.radiusY, 0, 0, Math.PI * 2);
              continue;
            }
            // prop: sol/lua baixos esticam a sombra para o lado oposto a eles (elipse girada da base até a ponta)
            const len = sh.height * shadowSun.k;
            const ep = len > 0.5 ? project(sh.x + shadowSun.dx * len, sh.y + shadowSun.dy * len, sh.groundZ + 0.3) : sp;
            const vx = ep.x - sp.x, vy = ep.y - sp.y, vl = Math.hypot(vx, vy);
            if (vl < 1) {
              targetShadowCtx.ellipse(sp.x, sp.y, sh.radiusX, sh.radiusY, 0, 0, Math.PI * 2);
            } else {
              const ang = Math.atan2(vy, vx), ca = Math.abs(Math.cos(ang)), sa = Math.abs(Math.sin(ang));
              const major = (sh.radiusX * ca + sh.radiusY * sa) * 0.8 + vl * 0.5;
              const minor = sh.radiusY * ca + sh.radiusX * sa * 0.8;
              targetShadowCtx.ellipse((sp.x + ep.x) * 0.5, (sp.y + ep.y) * 0.5, major, minor, ang, 0, Math.PI * 2);
            }
          }
          if (curCtx) curCtx.fill();
        }

        // 4c. Pontas de grama animadas pelo vento (8 FPS, Tight-Crop)
        const gSlice = z <= Z_GRASS_MAX && levelVisible('g', z);
        if (gSlice && viewMaxMx > viewMinMx && viewMaxMy > viewMinMy) {
          const grassOff = Math.round(Math.sin(animTime * 4.5 + (z * 0.7)) * grassAmp + grassLean);
          if (isCaveCutaway) lowCtx.globalAlpha = 0.22;
          drawTerrainLevel(lowCtx, 'g', z, viewMinMx, viewMinMy, viewMaxMx, viewMaxMy, grassOff);
          if (isCaveCutaway) lowCtx.globalAlpha = 1.0;
        }

        const glList = glintsByZ && glintsByZ.get(z);
        if (glList) drawGlints(lowCtx, glList, z);

        // 4c-bis. Partículas 3D na fatia Z (ocluídas por falésias mais altas!)
        const pList = particlesByZ.get(z);
        if (pList) {
          for (let i = 0; i < pList.length; i++) {
            const p = pList[i];
            const pp = project(p.x, p.y, p.z);
            lowCtx.fillStyle = p.color;
            lowCtx.fillRect(Math.round(pp.x), Math.round(pp.y), p.size, p.size);
          }
        }
        const wzList = weatherByZ && weatherByZ.get(z);
        if (wzList) drawWeatherAtZ(lowCtx, wzList);

        // 4c-ter. Tecidos, cordas e bandeirinhas Verlet na fatia Z (com oclusão 3D real!)
        for (let ci = 0; ci < verletChains.length; ci++) {
          const ch = verletChains[ci];
          const nodes = ch.nodes;
          if (Math.hypot(nodes[0].x - camX, nodes[0].y - camY) > 420) continue;
          for (let ni = 0; ni < nodes.length - 1; ni++) {
            const a = nodes[ni], b = nodes[ni + 1];
            const midZ = Math.round((a.z + b.z) * 0.5);
            if (midZ !== z) continue;
            const pa = project(a.x, a.y, a.z);
            const pb = project(b.x, b.y, b.z);
            lowCtx.strokeStyle = ch.kind === 'vine' ? '#166534' : '#5C3A21';
            lowCtx.lineWidth = 1;
            lowCtx.beginPath();
            lowCtx.moveTo(Math.round(pa.x), Math.round(pa.y));
            lowCtx.lineTo(Math.round(pb.x), Math.round(pb.y));
            lowCtx.stroke();
            if (ch.kind === 'garland' && (ni & 1) === 1) {
              lowCtx.fillStyle = ch.colors[ni % ch.colors.length];
              lowCtx.fillRect(Math.round(pa.x) - 1, Math.round(pa.y) + 1, 2, 3);
            } else if (ch.kind === 'banner' && ni >= 2) {
              lowCtx.fillStyle = ch.colors[ni % ch.colors.length];
              lowCtx.fillRect(Math.round(pa.x) - 1, Math.round(pa.y), 3, 2);
            } else if (ch.kind === 'vine' && (ni & 1) === 0) {
              lowCtx.fillStyle = ch.colors[ni % ch.colors.length];
              lowCtx.fillRect(Math.round(pa.x) - 1, Math.round(pa.y), 2, 2);
            }
          }
        }


        // Brilho de fogueira / lanternas na altura z
        const fList = firesByZ.get(z);
        if (fList) {
          const flick = Math.sin(player.idleTimer * 12) * 1.5;
          const nightBoost = skyL.darkness;
          for (const p of fList) {
            const fp = project(p.wx, p.wy, z);
            lowCtx.fillStyle = `rgba(255, 210, 80, ${(0.32 + 0.35 * nightBoost).toFixed(3)})`;
            lowCtx.beginPath();
            lowCtx.arc(fp.x, fp.y, 6.5 + flick * 0.4 + 3 * nightBoost, 0, Math.PI * 2);
            lowCtx.fill();
          }
        }

        // Névoa do amanhecer: véu leve em cada fatia abaixo do topo (só onde já há pixels)
        if (mist && z < mist.top) {
          lowCtx.globalCompositeOperation = 'source-atop';
          lowCtx.fillStyle = mist.color + mist.perLevel.toFixed(4) + ')';
          lowCtx.fillRect(0, 0, LOW_W, LOW_H);
          lowCtx.globalCompositeOperation = 'source-over';
        }
      }

      // 4d. Entidades (canvas próprio): de trás para frente por objeto. Props estáticos = 1 impostor;
      // grupos (jogador: pernas/corpo/ferramenta) intercalam suas fatias por z entre si.
      let playerGroup = null;
      {
        const groups = [];
        const byGrp = new Map();
        for (const d of activeDrawables) {
          if (d.grp !== undefined) {
            let g = byGrp.get(d.grp);
            if (!g) { g = { depth: d.depth, items: [] }; byGrp.set(d.grp, g); groups.push(g); }
            g.items.push(d);
            if (d.depth < g.depth) g.depth = d.depth;
          } else {
            groups.push({ depth: d.depth, items: [d] });
          }
        }
        groups.sort((a, b) => a.depth - b.depth);
        const drawGroup = (g) => {
          if (g.items.length === 1 && g.items[0].drawWhole && g.items[0].drawWhole()) return;
          let z0 = Infinity, z1 = -Infinity;
          for (const d of g.items) { if (d.baseZ < z0) z0 = d.baseZ; if (d.topZ > z1) z1 = d.topZ; }
          for (let z = z0; z < z1; z++) {
            for (const d of g.items) if (z >= d.baseZ && z < d.topZ) d.drawSlice(z);
          }
        };
        // Tinta por objeto (na sombra do sol, véu da névoa na altura DELE): guarda o que já está atrás no retângulo
        // do objeto, limpa, desenha o objeto, pinta só os pixels dele e devolve o fundo por trás (destination-over).
        if (!tintCanvas || tintCanvas.width !== LOW_W || tintCanvas.height !== LOW_H) {
          tintCanvas = document.createElement('canvas');
          tintCanvas.width = LOW_W; tintCanvas.height = LOW_H;
          tintCtx = tintCanvas.getContext('2d');
        }
        if (!canopyCanvas || canopyCanvas.width !== LOW_W || canopyCanvas.height !== LOW_H) {
          canopyCanvas = document.createElement('canvas');
          canopyCanvas.width = LOW_W; canopyCanvas.height = LOW_H;
          canopyCtx = canopyCanvas.getContext('2d');
          canopyCtx.imageSmoothingEnabled = false;
        }
        const S = player.scale || 1;
        for (const g of groups) {
          entityStarted = true;
          if (g.items[0] && g.items[0].grp === 'player') playerGroup = g;
          const a = g.items[0].grp === 'player'
            ? { x: player.x, y: player.y, z: player.z, r: 14 * S, h: 30 * S }
            : (g.items.length === 1 ? g.items[0].anchor : null);
          const shade = a ? objectSunShade(a) : 0;
          const fog = a && mist ? mist.at(a.z) * 0.85 : 0;

          if (g.items.length === 1 && g.items[0].canopyFade > 0.01) {
            const d = g.items[0];
            const pa = project(a.x, a.y, a.z);
            const R = a.r + 3;
            const x0 = Math.max(0, Math.floor(pa.x - R)), x1 = Math.min(LOW_W, Math.ceil(pa.x + R));
            const y0 = Math.max(0, Math.floor(pa.y - a.h - R * squash - 3)), y1 = Math.min(LOW_H, Math.ceil(pa.y + R * squash + 3));
            const bw = x1 - x0, bh = y1 - y0;
            const trunkTopZ = Math.min(d.topZ, d.canopyCutZ);
            if (d.baseZ < trunkTopZ) {
              if ((shade >= 0.02 || fog >= 0.01) && bw > 0 && bh > 0) {
                tintCtx.clearRect(x0, y0, bw, bh);
                tintCtx.drawImage(entityCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
                entityCtx.clearRect(x0, y0, bw, bh);
                for (let z = d.baseZ; z < trunkTopZ; z++) d.drawSlice(z);
                entityCtx.globalCompositeOperation = 'source-atop';
                if (shade >= 0.02) { entityCtx.fillStyle = `rgba(16, 20, 36, ${shade.toFixed(3)})`; entityCtx.fillRect(x0, y0, bw, bh); }
                if (fog >= 0.01) { entityCtx.fillStyle = mist.color + fog.toFixed(3) + ')'; entityCtx.fillRect(x0, y0, bw, bh); }
                entityCtx.globalCompositeOperation = 'destination-over';
                entityCtx.drawImage(tintCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
                entityCtx.globalCompositeOperation = 'source-over';
              } else {
                for (let z = d.baseZ; z < trunkTopZ; z++) d.drawSlice(z);
              }
            }
            if (bw > 0 && bh > 0 && d.canopyCutZ < d.topZ) {
              canopyCtx.clearRect(x0, y0, bw, bh);
              for (let z = Math.max(d.baseZ, d.canopyCutZ); z < d.topZ; z++) d.drawSlice(z, canopyCtx);
              if (shade >= 0.02 || fog >= 0.01) {
                canopyCtx.globalCompositeOperation = 'source-atop';
                if (shade >= 0.02) { canopyCtx.fillStyle = `rgba(16, 20, 36, ${shade.toFixed(3)})`; canopyCtx.fillRect(x0, y0, bw, bh); }
                if (fog >= 0.01) { canopyCtx.fillStyle = mist.color + fog.toFixed(3) + ')'; canopyCtx.fillRect(x0, y0, bw, bh); }
                canopyCtx.globalCompositeOperation = 'source-over';
              }
              entityCtx.globalAlpha = 1 - 0.55 * d.canopyFade;
              entityCtx.drawImage(canopyCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
              entityCtx.globalAlpha = 1.0;
            }
            continue;
          }

          if (shade < 0.02 && fog < 0.01) { drawGroup(g); continue; }
          const pa = project(a.x, a.y, a.z);
          const R = a.r + 3;
          const x0 = Math.max(0, Math.floor(pa.x - R)), x1 = Math.min(LOW_W, Math.ceil(pa.x + R));
          const y0 = Math.max(0, Math.floor(pa.y - a.h - R * squash - 3)), y1 = Math.min(LOW_H, Math.ceil(pa.y + R * squash + 3));
          if (x1 <= x0 || y1 <= y0) { drawGroup(g); continue; }
          const bw = x1 - x0, bh = y1 - y0;
          tintCtx.clearRect(x0, y0, bw, bh);
          tintCtx.drawImage(entityCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
          entityCtx.clearRect(x0, y0, bw, bh);
          drawGroup(g);
          entityCtx.globalCompositeOperation = 'source-atop';
          if (shade >= 0.02) { entityCtx.fillStyle = `rgba(16, 20, 36, ${shade.toFixed(3)})`; entityCtx.fillRect(x0, y0, bw, bh); }
          if (fog >= 0.01) { entityCtx.fillStyle = mist.color + fog.toFixed(3) + ')'; entityCtx.fillRect(x0, y0, bw, bh); }
          entityCtx.globalCompositeOperation = 'destination-over';
          entityCtx.drawImage(tintCanvas, x0, y0, bw, bh, x0, y0, bw, bh);
          entityCtx.globalCompositeOperation = 'source-over';
        }
      }

      // 5. Silhueta Única 1px (#3B2219) + Composição de entityCanvas sobre lowCtx
      if (entityStarted) {
        if (wetDark > 0.01) {
          entityCtx.globalCompositeOperation = 'multiply';
          entityCtx.globalAlpha = wetDark * 0.6;
          entityCtx.drawImage(entityCanvas, 0, 0);
          entityCtx.globalAlpha = 1.0;
          entityCtx.globalCompositeOperation = 'source-over';
        }

        entitySilCtx.globalCompositeOperation = 'source-over';
        entitySilCtx.clearRect(0, 0, LOW_W, LOW_H);
        entitySilCtx.drawImage(entityCanvas, 0, 0);
        entitySilCtx.globalCompositeOperation = 'source-in';
        entitySilCtx.fillStyle = '#3B2219';
        entitySilCtx.fillRect(0, 0, LOW_W, LOW_H);
        entitySilCtx.globalCompositeOperation = 'source-over';

        // 5a. Atores DENTRO da vegetação baixa (personagem + NPCs visíveis): as entidades ficam numa camada
        // por cima do terreno, então RECORTA delas (e do contorno) as pontas de grama/capim das células à frente
        // de cada ator — a grama já desenhada embaixo aparece pelo recorte (nada do chão é repintado: sem bordas).
        // Uma célula não recorta se outro ator/objeto à frente dela tiver o sprite cruzado por ela na tela.
        {
          const actors = [];
          const depthOf = (x, y) => (x - camX) * sinA + (y - camY) * cosA;
          if (player) actors.push({ x: player.x, y: player.y, z: player.z, r: 10 * (player.scale || 1), h: 28 * (player.scale || 1), src: true });
          for (const npc of npcs) {
            if (actors.length >= 16) break;
            if (npc.x < minVisWx || npc.x > maxVisWx || npc.y < minVisWy || npc.y > maxVisWy || !npc.model) continue;
            const hN = npc.model.count * (npc.scale || 1);
            actors.push({ x: npc.x, y: npc.y, z: npc.z, r: Math.max(5, hN * 0.45), h: hN, src: true });
          }
          if (Array.isArray(window.__DEWKEEPER_NPCS__)) {
            const maxNpcCutout = (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ? 10 : 44;
            for (let ni = 0; ni < window.__DEWKEEPER_NPCS__.length && actors.length < maxNpcCutout; ni++) {
              const npc = window.__DEWKEEPER_NPCS__[ni];
              if (!npc || npc.x < minVisWx || npc.x > maxVisWx || npc.y < minVisWy || npc.y > maxVisWy) continue;
              const hN = 20 * (npc.scale || 0.92);
              actors.push({ x: npc.x, y: npc.y, z: npc.z, r: Math.max(5, hN * 0.45), h: hN, src: true });
            }
          }
          // objetos parados perto dos atores só protegem (não recortam)
          if (actors.length) {
            for (const pr of props) {
              if (pr.destroyed || !pr.model) continue;
              if (!actors.some((o) => o.src && Math.abs(pr.wx - o.x) < 60 && Math.abs(pr.wy - o.y) < 60)) continue;
              actors.push({ x: pr.wx, y: pr.wy, z: pr.wz || 0, r: pr.model.w * 0.5 * (pr.scale || 1), h: pr.model.count * (pr.scale || 1), src: false });
            }
          }
          for (const o of actors) {
            o.depth = depthOf(o.x, o.y);
            const f = project(o.x, o.y, o.z);
            o.sx = f.x; o.sy = f.y; o.hw = o.r * 0.75;
          }
          // 1) células à frente cujas pontas CRUZAM o sprite do ator na tela (só a altura real das pontas)
          const byLevel = new Map(); // chave "z|t" (t = fatia do terreno, g = pontas de grama) → [mx, my, ...]
          let nCells = 0;
          for (const a of actors) {
            if (!a.src) continue;
            const pcx = Math.floor(a.x / VOX + HALF_GRID), pcy = Math.floor(a.y / VOX + HALF_GRID);
            const RW = Math.ceil(a.r / VOX) + 2;
            for (let my = Math.max(1, pcy - RW); my <= Math.min(mh - 2, pcy + RW); my++) {
              for (let mx = Math.max(1, pcx - RW); mx <= Math.min(mw - 2, pcx + RW); mx++) {
                const idx = my * mw + mx;
                const wx = (mx - HALF_GRID + 0.5) * VOX, wy = (my - HALF_GRID + 0.5) * VOX;
                const cd = depthOf(wx, wy);
                if (cd <= a.depth + 0.6) continue;
                const h = Math.round(hmap[idx]);
                if (h + 1 < a.z - 1 || h > a.z + Math.min(14, a.h * 0.6)) continue;
                // quantas pontas esta célula tem
                const cov = typeof coverMap !== 'undefined' ? coverMap[idx] : 0;
                let n;
                if (cov & 15) {
                  if (matMap[idx] === MAT_PATH) continue;
                  const tips = typeof coverTips === 'function' ? coverTips(mx, my, cov) : null;
                  n = tips ? tips.length : 0;
                } else n = (matMap[idx] === MAT_GRASS || matMap[idx] === MAT_PEAK) ? 3 : 0;
                if (!n) continue;
                const pb = project(wx, wy, h + 1), pt = project(wx, wy, h + n);
                // a ponta cruza o retângulo do sprite deste ator?
                if (Math.abs(pb.x - a.sx) > a.hw + 2 || pt.y > a.sy + 1 || pb.y < a.sy - a.h) continue;
                let covered = false;
                for (const o of actors) {
                  if (o === a || o.depth <= cd) continue;
                  if (Math.abs(pb.x - o.sx) < o.hw + 2 && pt.y < o.sy + 1 && pb.y > o.sy - o.h) { covered = true; break; }
                }
                if (covered) continue;
                nCells++;
                for (let k = 0; k < n; k++) {
                  const z = h + 1 + k;
                  const key = k === 0 ? z + '|t' : z + '|g';
                  let list = byLevel.get(key);
                  if (!list) { list = []; byLevel.set(key, list); }
                  list.push(mx, my);
                }
              }
            }
          }
          // 2) recorta por nível: uma transformação por altura, um drawImage de 1 célula por ponta
          if (nCells) {
            for (const [key, list] of byLevel) {
              const bar = key.indexOf('|');
              const z = +key.slice(0, bar), isT = key.charCodeAt(bar + 1) === 116;
              const kind = isT ? 't' : 'g';
              const off = isT ? 0 : Math.round(Math.sin(animTime * 4.5 + (z * 0.7)) * grassAmp + grassLean);
              for (const c of [entityCtx, entitySilCtx]) {
                c.save();
                c.globalCompositeOperation = 'destination-out';
                c.translate(LOW_W / 2 + off, LOW_H / 2 + 16 - (z - camZ));
                c.scale(1, squash);
                c.rotate(turn);
                c.scale(VOX, VOX);
                c.translate(-camX / VOX, -camY / VOX);
                for (let i = 0; i < list.length; i += 2) {
                  const mx = list[i], my = list[i + 1];
                  const tl = tileAt(mx, my), slot = tl && tl[kind].get(z);
                  if (!slot) continue;
                  c.drawImage(tl.canvas, slot[0] + mx - tl.x0, slot[1] + my - tl.y0, 1, 1, mx - HALF_GRID, my - HALF_GRID, 1, 1);
                }
                c.restore();
              }
            }
          }
        }

        lowCtx.drawImage(entitySilCanvas, -1, 0);
        lowCtx.drawImage(entitySilCanvas,  1, 0);
        lowCtx.drawImage(entitySilCanvas,  0, -1);
        lowCtx.drawImage(entitySilCanvas,  0,  1);
        lowCtx.drawImage(entityCanvas, 0, 0);

        if (playerOccludedByCanopy && playerGroup && playerGroup.items.length > 0 && !playerBlinkHidden) {
          const px0 = Math.max(1, Math.floor(plFoot.x - 24));
          const py0 = Math.max(1, Math.floor(plFoot.y - 42));
          const px1 = Math.min(LOW_W - 1, Math.ceil(plFoot.x + 24));
          const py1 = Math.min(LOW_H - 1, Math.ceil(plFoot.y + 12));
          const pbw = px1 - px0;
          const pbh = py1 - py0;
          if (pbw > 0 && pbh > 0) {
            canopyCtx.clearRect(px0, py0, pbw, pbh);
            let pz0 = Infinity, pz1 = -Infinity;
            for (const d of playerGroup.items) {
              if (d.baseZ < pz0) pz0 = d.baseZ;
              if (d.topZ > pz1) pz1 = d.topZ;
            }
            _stampCtxOverride = canopyCtx;
            try {
              for (let z0 = pz0; z0 < pz1; z0++) {
                for (const d of playerGroup.items) {
                  if (z0 >= d.baseZ && z0 < d.topZ) d.drawSlice(z0, canopyCtx);
                }
              }
            } finally {
              _stampCtxOverride = null;
            }
            entitySilCtx.clearRect(px0, py0, pbw, pbh);
            entitySilCtx.globalCompositeOperation = 'source-over';
            entitySilCtx.drawImage(canopyCanvas, px0, py0, pbw, pbh, px0, py0, pbw, pbh);
            entitySilCtx.globalCompositeOperation = 'source-in';
            entitySilCtx.fillStyle = '#FEF08A';
            entitySilCtx.fillRect(px0, py0, pbw, pbh);
            entitySilCtx.globalCompositeOperation = 'source-over';

            lowCtx.save();
            lowCtx.globalAlpha = 0.80;
            lowCtx.drawImage(entitySilCanvas, px0, py0, pbw, pbh, px0 - 1, py0, pbw, pbh);
            lowCtx.drawImage(entitySilCanvas, px0, py0, pbw, pbh, px0 + 1, py0, pbw, pbh);
            lowCtx.drawImage(entitySilCanvas, px0, py0, pbw, pbh, px0, py0 - 1, pbw, pbh);
            lowCtx.drawImage(entitySilCanvas, px0, py0, pbw, pbh, px0, py0 + 1, pbw, pbh);
            lowCtx.globalAlpha = 0.42;
            lowCtx.drawImage(canopyCanvas, px0, py0, pbw, pbh, px0, py0, pbw, pbh);
            lowCtx.restore();
          }
        }
      }

      // 5b. Dia/noite e clima: respingos nos telhados, fumaça/poeira, tinta sobre a cena, luzes + vaga-lumes, céu por trás
      drawRoofSplashes(lowCtx);
      if (typeof drawSmokeAndDust === 'function') drawSmokeAndDust(lowCtx, skyL);
      applySkyTint(lowCtx, skyL);
      drawSceneLights(lowCtx, sceneLights, skyL);
      if (typeof drawFireflies === 'function') drawFireflies(lowCtx, skyL);
      if (!customBg) drawSkyBackdrop(lowCtx, skyL, cosA, sinA);

      // 6. Upscale inteiro físico 1:N Nearest-Neighbor para o canvas principal + Balões Hi-Res
      const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
      const physScale = Math.max(1, Math.round((Number.isFinite(pixelScale) ? pixelScale : 3) * safeDpr));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false;
      if (canvas.width > 0 && canvas.height > 0) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (lowCanvas.width > 0 && lowCanvas.height > 0) {
          ctx.drawImage(lowCanvas, 0, 0, LOW_W * physScale, LOW_H * physScale);
        }
      }

      ctx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);
      drawSpeechOverlaysHiRes(speechQueue);
      } finally {
        camX = prevCamX;
        camY = prevCamY;
      }
    }

