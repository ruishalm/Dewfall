    // =========================================================================
    // ENGINE: VOID / ILHAS FLUTUANTES (camadas extras do abismo)
    // =========================================================================
    // Células com voidMask=1 somem do mapa (hmap = VOID_FLOOR_Z para as vizinhas desenharem parede).
    // Este módulo assa só o que é novo:
    //  • rocha embaixo da ilha (z < Z_MIN), em meia resolução, profundidade pela distância ao abismo;
    //  • face/cortina de água nas células molhadas que tocam o void (cachoeira ou água segura).
    // O renderer desenha essas fatias no mesmo laço por z do terreno (voidLayers.slices[z]).
    // base das camadas do void: a borda rasa (VOID_FLOOR_Z), não o fundo do mundo (Z_MIN)
    const VOID_BASE = () => (typeof VOID_FLOOR_Z !== 'undefined' ? VOID_FLOOR_Z : Z_MIN);
    let voidLayers = null;      // { minZ, slices: { [z]: { canvas, offX, offY, w, h, scale } } }
    let voidWetEdges = [];      // [{ wx, wy, z }] beiradas de água (spray da cachoeira)
    const VOID_DEPTH_MAX = 34;  // profundidade máxima da rocha embaixo da ilha (em z)

    function voidCellCount() {
      if (typeof voidMask === 'undefined') return 0;
      let n = 0;
      for (let i = 0; i < voidMask.length; i++) n += voidMask[i];
      return n;
    }

    // célula fora do mapa ou void
    function isVoidAt(mx, my) {
      if (mx < 0 || my < 0 || mx >= mw || my >= mh) return true;
      return voidMask[my * mw + mx] === 1;
    }

    function voidHash(x, y) {
      return ((Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0);
    }

    // apaga as colunas void das fatias de terreno/grama já assadas (buffers Uint32 recortados)
    function clearVoidInTightBufs(bufs, minX, minY, wArr, hArr, rx0 = 0, ry0 = 0, rx1 = mw - 1, ry1 = mh - 1) {
      if (typeof voidMask === 'undefined') return;
      for (let my = ry0; my <= ry1; my++) for (let mx = rx0; mx <= rx1; mx++) {
        if (!voidMask[my * mw + mx]) continue;
        for (let i = 0; i < bufs.length; i++) {
          const buf = bufs[i];
          if (!buf) continue;
          const x = mx - minX[i], y = my - minY[i];
          if (x < 0 || y < 0 || x >= wArr[i] || y >= hArr[i]) continue;
          buf[y * wArr[i] + x] = 0;
        }
      }
    }

    // versão para o re-bake por retângulo: buf cobre [rx0..rx0+rw) × [ry0..)
    function clearVoidInRect(buf, rx0, ry0, rw, rh) {
      if (typeof voidMask === 'undefined') return;
      for (let y = 0; y < rh; y++) {
        const row = (ry0 + y) * mw;
        for (let x = 0; x < rw; x++) if (voidMask[row + rx0 + x]) buf[y * rw + x] = 0;
      }
    }

    function makeVoidSlice(buf, x0, y0, w, h, scale) {
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const cx = cv.getContext('2d');
      const img = cx.createImageData(w, h);
      new Uint32Array(img.data.buffer).set(buf);
      cx.putImageData(img, 0, 0);
      return { canvas: cv, offX: x0, offY: y0, w, h, scale };
    }

    function bakeVoidLayers() {
      voidLayers = null;
      voidWetEdges = [];
      if (typeof voidMask === 'undefined' || !voidCellCount()) return;
      const slices = {};
      const VB = VOID_BASE();
      let minZ = VB;
      const cfg = (typeof VOID_CFG !== 'undefined') ? VOID_CFG : { border: 'island', water: 'fall' };
      const waterFalls = cfg.water !== 'hold';

      // ---- 1. água na beira do void (resolução cheia, Z_MIN..superfície) ----
      const edges = [];
      let ex0 = mw, ey0 = mh, ex1 = -1, ey1 = -1, ezTop = VB;
      for (let my = 0; my < mh; my++) {
        for (let mx = 0; mx < mw; mx++) {
          const idx = my * mw + mx;
          if (voidMask[idx] || !isWetMat(matMap[idx])) continue;
          if (!(isVoidAt(mx - 1, my) || isVoidAt(mx + 1, my) || isVoidAt(mx, my - 1) || isVoidAt(mx, my + 1))) continue;
          const h = hmap[idx];
          const surf = h < 0 ? (matMap[idx] === MAT_SHALLOW ? -1 : -2) : Math.min(TERRAIN_Z_MAX - 1, Math.round(h));
          edges.push(mx, my, surf);
          if (mx < ex0) ex0 = mx; if (mx > ex1) ex1 = mx;
          if (my < ey0) ey0 = my; if (my > ey1) ey1 = my;
          if (surf > ezTop) ezTop = surf;
          if (waterFalls && (mx + my) % 3 === 0) voidWetEdges.push({ wx: (mx - HALF_GRID + 0.5) * VOX, wy: (my - HALF_GRID + 0.5) * VOX, z: surf });
        }
      }
      if (edges.length) {
        const w = ex1 - ex0 + 1, h = ey1 - ey0 + 1;
        for (let z = VB; z < ezTop; z++) {
          const buf = new Uint32Array(w * h);
          let any = false;
          for (let i = 0; i < edges.length; i += 3) {
            const mx = edges[i], my = edges[i + 1], surf = edges[i + 2];
            if (z >= surf) continue;
            const hs = voidHash(mx, my);
            let col;
            if (waterFalls) {
              const foam = ((z + (hs & 3)) % 4) === 0;
              col = foam ? packRGBA(224, 242, 254, 235) : ((hs >> 3) & 1 ? packRGBA(56, 189, 248, 225) : packRGBA(14, 165, 233, 225));
            } else {
              col = packRGBA(103, 200, 240, 170); // água segura numa face lisa (vidro)
            }
            buf[(my - ey0) * w + (mx - ex0)] = col;
            any = true;
          }
          if (any) slices[z] = makeVoidSlice(buf, ex0, ey0, w, h, 1);
        }
      }

      // ---- 2. rocha embaixo da ilha (meia resolução, z < Z_MIN) ----
      if (cfg.border === 'island') {
        const hw = mw >> 1, hh = mh >> 1;
        const solid = new Uint8Array(hw * hh);
        const wet = new Uint8Array(hw * hh);
        for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) {
          let s = 0, wt = 0;
          for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
            const i = (2 * y + dy) * mw + 2 * x + dx;
            if (!voidMask[i]) { s = 1; if (isWetMat(matMap[i])) wt = 1; }
          }
          solid[y * hw + x] = s;
          wet[y * hw + x] = wt;
        }
        // distância (chamfer 3-4) até o void / fora do mapa
        const INF = 1e9;
        const dist = new Float32Array(hw * hh);
        for (let i = 0; i < dist.length; i++) dist[i] = solid[i] ? INF : 0;
        const at = (x, y) => (x < 0 || y < 0 || x >= hw || y >= hh) ? 0 : dist[y * hw + x];
        for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) {
          const i = y * hw + x; if (!solid[i]) continue;
          dist[i] = Math.min(dist[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.4142, at(x + 1, y - 1) + 1.4142);
        }
        for (let y = hh - 1; y >= 0; y--) for (let x = hw - 1; x >= 0; x--) {
          const i = y * hw + x; if (!solid[i]) continue;
          dist[i] = Math.min(dist[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.4142, at(x - 1, y + 1) + 1.4142);
        }
        // profundidade: cone invertido com ruído (rocha pendurada), cachoeira passa do fundo
        const depth = new Int16Array(hw * hh);
        const isFall = new Uint8Array(hw * hh);
        let dMax = 0;
        for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) {
          const i = y * hw + x; if (!solid[i]) continue;
          const wx = (2 * x - HALF_GRID) * VOX, wy = (2 * y - HALF_GRID) * VOX;
          const n = fbm2d(wx * 0.03 + 7.7, wy * 0.03 - 3.3);
          // encosta íngreme: a rocha aparece logo abaixo da beirada (cada meia-célula para dentro ≈ 2px de tela)
          let d = Math.round(Math.min(VOID_DEPTH_MAX, 4 + dist[i] * 7) + n * 8);
          d = Math.max(1, Math.min(VOID_DEPTH_MAX + 6, d));
          if (waterFalls && wet[i] && dist[i] <= 1.5) { d = VOID_DEPTH_MAX + 14; isFall[i] = 1; } // cortina de água caindo
          depth[i] = d;
          if (d > dMax) dMax = d;
        }
        // uma fatia a cada 2 z (desenhada nas duas alturas)
        for (let k = 1; k <= dMax; k += 2) {
          let x0 = hw, y0 = hh, x1 = -1, y1 = -1;
          for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) {
            if (depth[y * hw + x] >= k) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
          }
          if (x1 < x0) continue;
          const w = x1 - x0 + 1, h = y1 - y0 + 1;
          const buf = new Uint32Array(w * h);
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const i = y * hw + x, d = depth[i];
            if (d < k) continue;
            const hs = voidHash(x, y);
            let col;
            if (isFall[i]) {
              const fade = Math.max(60, 235 - Math.max(0, k - VOID_DEPTH_MAX + 8) * 12);
              const foam = ((k + (hs & 3)) % 5) === 0;
              col = foam ? packRGBA(224, 242, 254, fade) : packRGBA(56, 189, 248, fade);
            } else {
              const t = k / VOID_DEPTH_MAX;
              const strata = ((k >> 2) & 1) ? 7 : -6;
              const base = k <= 3 ? [118, 82, 52] : (t < 0.5 ? [104, 88, 74] : [84, 74, 70]);
              const tip = d - k <= 1 ? -18 : 0; // pontas mais escuras (sombra embaixo)
              col = shadePack(base, ((hs & 7) - 3) * 2 + strata + tip - Math.round(t * 22), 0);
            }
            buf[(y - y0) * w + (x - x0)] = col;
          }
          const sl = makeVoidSlice(buf, x0, y0, w, h, 2);
          slices[VB - k] = sl;
          slices[VB - k - 1] = sl;
          if (VB - k - 1 < minZ) minZ = VB - k - 1;
        }
      }
      voidLayers = { minZ, base: VB, slices };
    }

    // desenha uma fatia do void (scale 1 = célula do mapa, 2 = meia resolução)
    function drawVoidSlice(targetCtx, sl, z, viewMinMx, viewMinMy, viewMaxMx, viewMaxMy) {
      const s = sl.scale;
      const ix0 = Math.max(Math.floor(viewMinMx / s), sl.offX);
      const ix1 = Math.min(Math.ceil(viewMaxMx / s), sl.offX + sl.w);
      const iy0 = Math.max(Math.floor(viewMinMy / s), sl.offY);
      const iy1 = Math.min(Math.ceil(viewMaxMy / s), sl.offY + sl.h);
      if (ix1 <= ix0 || iy1 <= iy0) return;
      const dw = ix1 - ix0, dh = iy1 - iy0;
      targetCtx.save();
      targetCtx.translate(LOW_W / 2, LOW_H / 2 + 16 - (z - camZ));
      targetCtx.scale(1, squash);
      targetCtx.rotate(turn);
      targetCtx.scale(VOX * s, VOX * s);
      targetCtx.translate(-camX / (VOX * s), -camY / (VOX * s));
      targetCtx.drawImage(sl.canvas, ix0 - sl.offX, iy0 - sl.offY, dw, dh, ix0 - HALF_GRID / s, iy0 - HALF_GRID / s, dw, dh);
      targetCtx.restore();
    }

    // fundo do mundo: céu (padrão, desenhado pelo renderer), abismo ou cor livre. true = já desenhou.
    function drawVoidBackground(ctx2d, W, H) {
      const cfg = (typeof VOID_CFG !== 'undefined') ? VOID_CFG : null;
      if (!cfg || cfg.bg === 'sky') return false;
      const g = ctx2d.createLinearGradient(0, 0, 0, H);
      if (cfg.bg === 'abyss') {
        g.addColorStop(0, '#1E1B4B'); g.addColorStop(0.55, '#0F0A1F'); g.addColorStop(1, '#020106');
      } else {
        g.addColorStop(0, cfg.bgColor || '#1E1B4B'); g.addColorStop(1, shadeCss(cfg.bgColor || '#1E1B4B', 0.55));
      }
      ctx2d.fillStyle = g;
      ctx2d.fillRect(0, 0, W, H);
      if (cfg.bg === 'abyss') {
        ctx2d.fillStyle = 'rgba(226, 232, 240, 0.55)';
        for (let i = 0; i < 60; i++) {
          const h = voidHash(i * 7 + 3, i * 13 + 1);
          ctx2d.fillRect(h % W, (h >>> 11) % H, 1, 1);
        }
      }
      return true;
    }

    function shadeCss(hex, f) {
      const n = parseInt(String(hex).slice(1), 16);
      if (!Number.isFinite(n)) return hex;
      const c = (v) => Math.max(0, Math.min(255, Math.round(v * f)));
      return `rgb(${c((n >> 16) & 255)}, ${c((n >> 8) & 255)}, ${c(n & 255)})`;
    }

    // spray da cachoeira no abismo (só perto da câmera)
    function stepVoidFx() {
      if (!voidWetEdges.length || typeof spawnParticles !== 'function' || particles.length > 200) return;
      for (let tries = 0; tries < 3; tries++) {
        const e = voidWetEdges[Math.floor(Math.random() * voidWetEdges.length)];
        if (Math.abs(e.wx - camX) > 300 || Math.abs(e.wy - camY) > 300) continue;
        spawnParticles(e.wx + (Math.random() - 0.5) * 2, e.wy + (Math.random() - 0.5) * 2, e.z - 1, 1,
          ['#E0F2FE', '#FFFFFF', '#7DD3FC'], 6, { grav: 140, vz: -10, life: 0.9 });
      }
    }
