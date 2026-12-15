    // =========================================================================
    // 6. PRÉ-BAKE TIGHT-CROP BOUNDED SLICES (terrainSlices + grassTipSlices)
    // =========================================================================
    const IS_LE = (new Uint8Array(new Uint32Array([0x11223344]).buffer))[0] === 0x44;
    function packRGBA(r, g, b, a = 255) {
      if (IS_LE) return ((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
      return ((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255);
    }

    function shadePack(rgb, delta, shadowPct = 0) {
      let r, g, b;
      if (shadowPct === 0) {
        r = rgb[0] + delta; r = r < 0 ? 0 : (r > 255 ? 255 : r);
        g = rgb[1] + delta; g = g < 0 ? 0 : (g > 255 ? 255 : g);
        b = rgb[2] + delta; b = b < 0 ? 0 : (b > 255 ? 255 : b);
      } else {
        const f = 1 - shadowPct * 0.01;
        const cool = Math.min(1, shadowPct / 50);
        r = Math.round((rgb[0] + delta) * f * (1 - 0.08 * cool)); r = r < 0 ? 0 : (r > 255 ? 255 : r);
        g = Math.round((rgb[1] + delta) * f * (1 - 0.02 * cool)); g = g < 0 ? 0 : (g > 255 ? 255 : g);
        b = Math.round((rgb[2] + delta) * f * (1 + 0.14 * cool) + 6 * cool); b = b < 0 ? 0 : (b > 255 ? 255 : b);
      }
      if (IS_LE) return -16777216 | (b << 16) | (g << 8) | r;
      return (r << 24) | (g << 16) | (b << 8) | 255;
    }

    const PAL_GRASS_BASE = [
      [88, 178, 78], [80, 168, 72], [96, 188, 84], [108, 198, 90]
    ];
    const PAL_PATH = [[223, 182, 132], [211, 166, 115]];
    // Estilo do caminho (coverMap 6..15 em células de caminho MAT_PATH):
    // 6 caminho compactado, 7 areia/terra, 8 cascalho, 9 calçamento arenito, 10 tábuas,
    // 11 picada, 12 trilha, 13 estradinha, 14 rua sugerida, 15 meio-fio
    const PAL_GRAVEL = [[186, 174, 152], [164, 152, 134], [204, 194, 174]];
    const PAL_COBBLE = [[206, 196, 176], [190, 179, 158], [218, 210, 192]];
    const PAL_MORTAR = [155, 144, 125];
    const PAL_CURB = [[226, 218, 200], [212, 203, 184]];
    const PAL_PICADA = [[217, 190, 142], [205, 178, 130]];
    const PAL_TRAIL = [[199, 159, 107], [186, 146, 95]];
    const PAL_ROAD_EARTH = [[182, 138, 86], [168, 125, 76]];
    const PAL_ROAD_HARD = [[176, 142, 102], [164, 131, 93]];
    const PAL_SUGGEST_PATH = [[228, 206, 156], [212, 188, 136]];
    const PAL_PLANK = [[158, 106, 64], [142, 94, 56], [170, 116, 70]];
    const _pmod = (a, n) => ((a % n) + n) % n;
    function pathRGB(mx, my, idx, nHash) {
      const style = typeof coverMap !== 'undefined' ? (coverMap[idx] & 15) : 0;
      mx += WORLD_OX; my += WORLD_OY;
      if (style === 7) return PAL_PATH[nHash & 1];
      if (style === 8) return PAL_GRAVEL[nHash % 3];
      if (style === 11) return PAL_PICADA[nHash & 1];
      if (style === 12) return PAL_TRAIL[nHash & 1];
      if (style === 6) return (nHash % 17 === 0) ? PAL_GRAVEL[(nHash >>> 4) % 3] : PAL_ROAD_EARTH[nHash & 1];
      if (style === 13) return (nHash % 5 === 0) ? PAL_GRAVEL[(nHash >>> 4) % 3] : PAL_ROAD_HARD[nHash & 1];
      if (style === 14) return PAL_SUGGEST_PATH[nHash & 1];
      if (style === 15) return PAL_CURB[nHash & 1];
      if (style === 9) {
        const row = Math.floor(my / 3), off = (row & 1) * 2;
        if (_pmod(my, 3) === 0 || _pmod(mx + off, 4) === 0) return PAL_MORTAR;
        const stone = ((Math.floor((mx + off) / 4) * 7349) ^ (row * 1931)) >>> 0;
        return PAL_COBBLE[stone % 3];
      }
      if (style === 10) {
        if (_pmod(my, 3) === 0) return PAL_MORTAR;
        return PAL_PLANK[_pmod(Math.floor(my / 3) * 5 + ((nHash >>> 5) & 1), 3)];
      }
      return PAL_PATH[nHash & 1];
    }
    const PAL_SAND = [[243, 221, 169], [234, 208, 148]];
    const PAL_DAMP = [[126, 98, 72], [116, 89, 64]];
    const PAL_TRAMPLED = [[206, 182, 140], [194, 170, 128]];
    const PAL_SUGGEST_DOT = [235, 205, 130];
    const PAL_STONE = [[180, 186, 196], [163, 170, 181]];
    const PAL_BRIDGE = [[185, 122, 74], [166, 106, 62]];
    const PAL_PEAK = [[249, 168, 212], [123, 201, 111]];
    const PAL_LILYPAD = [[74, 222, 128], [34, 197, 94]];

    const PAL_BRIDGE_SIDE = [118, 72, 42];
    const PAL_LILYPAD_SIDE = [22, 130, 58];
    const PAL_SAND_SIDE = [196, 168, 112];
    const PAL_MOSS = [[58, 143, 56], [41, 107, 39]];
    const PAL_EARTH = [[156, 102, 68], [128, 79, 50]];
    const PAL_ROCK = [[109, 118, 132], [86, 95, 108]];
    const PAL_CAVE_FLOOR = [[68, 74, 86], [54, 60, 72]];
    const PAL_CAVE_WALL = [[80, 88, 102], [64, 72, 84]];

    function _hasActiveCaveAt(idx, hVal, mat, wd) {
      if (typeof caveFloor === 'undefined' || typeof caveCeil === 'undefined') return false;
      const cf = caveFloor[idx];
      const cc = caveCeil[idx];
      if (cc <= cf) return false;
      const solidTop = (mat === MAT_WATER || mat === MAT_SHALLOW) && wd > 0 ? Math.max(Z_MIN, hVal - wd) : hVal;
      return solidTop > cc;
    }

    function _getCaveNeighborWallBounds(mx, my, idx) {
      let wallMin = 32767;
      let wallMax = -32768;
      if (mx > 0) {
        const nb = idx - 1;
        if (_hasActiveCaveAt(nb, hmap[nb], matMap[nb], waterDepth[nb])) {
          const cf = Math.max(Z_MIN, caveFloor[nb]);
          if (cf < wallMin) wallMin = cf;
          if (caveCeil[nb] > wallMax) wallMax = caveCeil[nb];
        }
      }
      if (mx < mw - 1) {
        const nb = idx + 1;
        if (_hasActiveCaveAt(nb, hmap[nb], matMap[nb], waterDepth[nb])) {
          const cf = Math.max(Z_MIN, caveFloor[nb]);
          if (cf < wallMin) wallMin = cf;
          if (caveCeil[nb] > wallMax) wallMax = caveCeil[nb];
        }
      }
      if (my > 0) {
        const nb = idx - mw;
        if (_hasActiveCaveAt(nb, hmap[nb], matMap[nb], waterDepth[nb])) {
          const cf = Math.max(Z_MIN, caveFloor[nb]);
          if (cf < wallMin) wallMin = cf;
          if (caveCeil[nb] > wallMax) wallMax = caveCeil[nb];
        }
      }
      if (my < mh - 1) {
        const nb = idx + mw;
        if (_hasActiveCaveAt(nb, hmap[nb], matMap[nb], waterDepth[nb])) {
          const cf = Math.max(Z_MIN, caveFloor[nb]);
          if (cf < wallMin) wallMin = cf;
          if (caveCeil[nb] > wallMax) wallMax = caveCeil[nb];
        }
      }
      return wallMax >= wallMin ? { wallMin, wallMax } : null;
    }

    function _getCaveFloorStart(mx, my, idx, cf, min8) {
      let minNb = cf;
      const nbs = [];
      if (mx > 0) nbs.push(idx - 1);
      if (mx < mw - 1) nbs.push(idx + 1);
      if (my > 0) nbs.push(idx - mw);
      if (my < mh - 1) nbs.push(idx + mw);
      for (let i = 0; i < nbs.length; i++) {
        const nb = nbs[i];
        const nh = _hasActiveCaveAt(nb, hmap[nb], matMap[nb], waterDepth[nb])
          ? Math.max(Z_MIN, caveFloor[nb])
          : hmap[nb];
        if (nh < minNb) minNb = nh;
      }
      return Math.max(Z_MIN, Math.min(cf, minNb - 1, min8 - 2));
    }

    const COL_GRASS_TIP_BASE = packRGBA(45, 120, 41, 255);   // #2D7829
    const COL_GRASS_TIP_MID  = packRGBA(82, 193, 75, 255);   // #52C14B
    const COL_GRASS_TIP_HIGH = packRGBA(139, 232, 101, 255); // #8BE865
    const COL_WILDFLOWERS = [
      packRGBA(253, 224, 71, 255),  // Amarelo
      packRGBA(255, 255, 255, 255), // Branco
      packRGBA(249, 168, 212, 255)  // Rosa
    ];

    const waterfallDrops = [];

    const COL_BED = packRGBA(28, 66, 108, 255);
    const COL_FOAM_PLUNGE = packRGBA(236, 248, 255, 245);
    const COL_SHALLOW_A = packRGBA(72, 202, 245, 225);
    const COL_SHALLOW_B = packRGBA(95, 215, 250, 225);
    const COL_DEEP_A = packRGBA(56, 189, 248, 235);
    const COL_DEEP_B = packRGBA(42, 172, 236, 235);
    const COL_DEEPER_A = packRGBA(30, 138, 214, 240);
    const COL_DEEPER_B = packRGBA(24, 124, 200, 240);
    const COL_ABYSS_A = packRGBA(20, 92, 170, 245);
    const COL_ABYSS_B = packRGBA(16, 80, 152, 245);
    // faixa de alturas que realmente tem terreno desenhado (o renderer e o picker usam isto, não o limite teórico)
    let terrainZBottom = -6, terrainZTop = 66;
    const COL_CALM_SHIMMER = packRGBA(186, 230, 253, 240);
    const COL_CALM_A = packRGBA(56, 189, 248, 235);
    const COL_CALM_B = packRGBA(72, 202, 245, 235);
    const COL_CALM_SUB = packRGBA(36, 168, 232, 235);
    const COL_DROP_FOAM = packRGBA(224, 242, 254, 255);
    const COL_DROP_TOP = packRGBA(56, 189, 248, 240);
    const COL_DROP_BODY = packRGBA(28, 158, 224, 255);
    const COL_SHALLOW_BED_A = packRGBA(198, 178, 134, 255);
    const COL_SHALLOW_BED_B = packRGBA(182, 162, 120, 255);
    const COL_SHALLOW_SURF_A = packRGBA(103, 232, 249, 200);
    const COL_SHALLOW_SURF_B = packRGBA(125, 240, 252, 200);
    const COL_SHALLOW_SHIMMER = packRGBA(224, 252, 255, 225);

    function getMinWetDropInfo(mx, my, surfZ) {
      let minWet = surfZ;
      let botMx = mx;
      let botMy = my;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = my + dy;
        if (ny < 0 || ny >= mh) continue;
        const row = ny * mw;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = mx + dx;
          if (nx < 0 || nx >= mw) continue;
          const nIdx = row + nx;
          if (!isWetMat(matMap[nIdx])) continue;
          const nh = hmap[nIdx];
          const ns = nh < 0 ? (matMap[nIdx] === MAT_SHALLOW ? -1 : -2) : nh;
          if (ns < minWet) {
            minWet = ns;
            botMx = nx;
            botMy = ny;
          }
        }
      }
      return { minWet, botMx, botMy };
    }

    function getMinWetDropNeighborZ(mx, my, surfZ) {
      return getMinWetDropInfo(mx, my, surfZ).minWet;
    }

    function computeWaterfallDrops() {
      waterfallDropMask.fill(0);
      waterfallDrops.length = 0;
      for (let my = 1; my < mh - 1; my++) {
        const row = my * mw;
        for (let mx = 1; mx < mw - 1; mx++) {
          const idx = row + mx;
          if (!isWetMat(matMap[idx])) continue;
          const h = hmap[idx];
          if (h < 0) continue;
          const info = getMinWetDropInfo(mx, my, h);
          if (h - info.minWet >= 3) {
            waterfallDropMask[idx] = 1;
            waterfallDrops.push({
              mx, my,
              wx: (mx - HALF_GRID + 0.5) * VOX,
              wy: (my - HALF_GRID + 0.5) * VOX,
              botWx: (info.botMx - HALF_GRID + 0.5) * VOX,
              botWy: (info.botMy - HALF_GRID + 0.5) * VOX,
              topZ: h,
              botZ: info.minWet
            });
          }
        }
      }
    }

    // ---- Cobertura do solo (grama alta, capim, flores, seixos): pilha de cores acima do chão, por célula ----
    // Paletas de flores: 0..5 prontas; 6..15 livres (definidas pelo projeto com setFlowerPalette).
    const FLOWER_PALETTES = [
      ['#FDE047', '#FFFFFF', '#C084FC'], // campo
      ['#F472B6', '#FBCFE8', '#FFFFFF'], // rosa
      ['#EF4444', '#F97316', '#FACC15'], // fogo
      ['#60A5FA', '#A78BFA', '#FFFFFF'], // azul
      ['#FFFFFF', '#FEF9C3', '#E9D5FF'], // claro
      ['#F59E0B', '#B45309', '#FDE68A']  // outono
    ];
    const _flowerPacked = [];
    function setFlowerPalette(slot, hexes) {
      if (slot < 0 || slot > 15 || !Array.isArray(hexes) || !hexes.length) return;
      FLOWER_PALETTES[slot] = hexes.slice(0, 6);
      _flowerPacked[slot] = null;
    }
    function flowerColors(slot) {
      if (!_flowerPacked[slot]) {
        const list = FLOWER_PALETTES[slot] || FLOWER_PALETTES[0];
        _flowerPacked[slot] = list.map((hex) => { const n = parseInt(String(hex).slice(1), 16); return packRGBA((n >> 16) & 255, (n >> 8) & 255, n & 255, 255); });
      }
      return _flowerPacked[slot];
    }
    const COL_TALL = [packRGBA(38, 104, 36, 255), packRGBA(56, 140, 50, 255), packRGBA(82, 176, 70, 255), packRGBA(122, 214, 94, 255)];
    const COL_REED = [packRGBA(78, 102, 40, 255), packRGBA(112, 138, 54, 255), packRGBA(146, 166, 72, 255)];
    const COL_SEED = [packRGBA(217, 194, 122, 255), packRGBA(200, 169, 90, 255)];
    const COL_LITTER = [packRGBA(110, 84, 46, 255), packRGBA(86, 70, 40, 255), packRGBA(62, 96, 44, 255), packRGBA(44, 82, 40, 255)];
    const COL_FERN = [packRGBA(34, 92, 40, 255), packRGBA(50, 120, 52, 255)];
    const COL_PEBBLE = [packRGBA(150, 146, 140, 255), packRGBA(120, 116, 112, 255), packRGBA(178, 172, 162, 255)];
    // devolve as cores de z = h+1, h+2, ... (ou null = nada nesta célula)
    function coverTips(mx, my, cov) {
      const type = cov & 15;
      if (type <= 1) return null;
      mx += WORLD_OX; my += WORLD_OY;
      let nh = ((mx * 73856093) ^ (my * 19349663)) >>> 0;
      nh ^= nh >>> 13;
      nh = Math.imul(nh, 1274126177) >>> 0;
      const f = nh / 4294967295;
      if (type === 2) {
        if (f < 0.15) return null;
        return f > 0.5 ? [COL_GRASS_TIP_BASE, COL_GRASS_TIP_MID, COL_GRASS_TIP_HIGH] : [COL_GRASS_TIP_BASE, COL_GRASS_TIP_MID];
      }
      if (type === 3) {
        if (f < 0.08) return [COL_GRASS_TIP_BASE, COL_GRASS_TIP_MID];
        const k = 4 + ((nh >>> 5) % 4);
        const out = [];
        for (let i = 0; i < k; i++) out.push(COL_TALL[Math.min(3, Math.floor((i / (k - 1)) * 3.2))]);
        return out;
      }
      if (type === 4) {
        const clump = valueNoise2d(mx * 0.3, my * 0.3) * 0.6 + f * 0.6;
        if (clump < 0.42) return f > 0.4 ? [COL_REED[0], COL_REED[1]] : null;
        const k = 7 + ((nh >>> 7) % 5);
        const out = [];
        for (let i = 0; i < k - 1; i++) out.push(COL_REED[Math.min(2, Math.floor((i / (k - 1)) * 3))]);
        out.push(COL_SEED[(nh >>> 3) & 1]);
        return out;
      }
      if (type === 5) {
        const fl = flowerColors((cov >> 4) & 15);
        if (f > 0.48) {
          const stem = (nh >>> 9) % 3 === 0 ? [COL_GRASS_TIP_BASE, COL_GRASS_TIP_MID, COL_GRASS_TIP_MID] : [COL_GRASS_TIP_BASE, COL_GRASS_TIP_MID];
          stem.push(fl[(nh >>> 11) % fl.length]);
          return stem;
        }
        return f > 0.2 ? [COL_GRASS_TIP_BASE, COL_GRASS_TIP_MID] : null;
      }
      if (type === 6) return f > 0.55 ? [COL_PEBBLE[(nh >>> 4) % 3]] : null;
      if (type === 11) {
        // folhiço: folhas secas rentes ao chão + samambaias baixas aqui e ali
        if (f > 0.9) return [COL_FERN[0], COL_FERN[1], COL_FERN[1]];
        return f > 0.25 ? [COL_LITTER[(nh >>> 6) % 4]] : null;
      }
      return null;
    }

    // Calcula as camadas de uma REGIÃO do mapa (retângulo de células inclusivo) em buffers recortados.
    // Mesma lógica de cores de sempre; só os laços ficam limitados à região (chunks de desenho).
    // sun: posição/força do sol para assar sombra projetada e relevo (02e-sun-shade.js); null = luz fixa antiga
    function bakeRegion(rx0, ry0, rx1, ry1, sun = null) {
      const nTerrain = TERRAIN_Z_MAX - Z_MIN + 1;
      const tMinX = new Int16Array(nTerrain).fill(mw);
      const tMaxX = new Int16Array(nTerrain).fill(-1);
      const tMinY = new Int16Array(nTerrain).fill(mh);
      const tMaxY = new Int16Array(nTerrain).fill(-1);

      const nGrass = Z_GRASS_MAX - Z_MIN + 1;
      const gMinX = new Int16Array(nGrass).fill(mw);
      const gMaxX = new Int16Array(nGrass).fill(-1);
      const gMinY = new Int16Array(nGrass).fill(mh);
      const gMaxY = new Int16Array(nGrass).fill(-1);

      const scr = bakeScratch();
      const min8Cache = scr.min8;
      const grassType = scr.grass; // 0=none, 1=2px, 2=3px verde, 3..5=3px flor, 255=cobertura pintada
      const hasCavesSystem = typeof caveFloor !== 'undefined' && typeof caveCeil !== 'undefined';
      const caveWallMaxArr = hasCavesSystem ? scr.cwMax : null;
      const caveWallMinArr = hasCavesSystem ? scr.cwMin : null;
      const useSun = !!(sun && sun.strength > 0 && typeof computeSunCast === 'function');
      const sunCast = useSun ? computeSunCast(rx0, ry0, rx1, ry1, sun) : null;
      const sunRW = rx1 - rx0 + 1;

      const markT = (z, mx, my) => {
        const si = z - Z_MIN;
        if (mx < tMinX[si]) tMinX[si] = mx;
        if (mx > tMaxX[si]) tMaxX[si] = mx;
        if (my < tMinY[si]) tMinY[si] = my;
        if (my > tMaxY[si]) tMaxY[si] = my;
      };
      const markG = (z, mx, my) => {
        const gi = z - Z_MIN;
        if (mx < gMinX[gi]) gMinX[gi] = mx;
        if (mx > gMaxX[gi]) gMaxX[gi] = mx;
        if (my < gMinY[gi]) gMinY[gi] = my;
        if (my > gMaxY[gi]) gMaxY[gi] = my;
      };

      // Passo 1: Descobrir bounding boxes exatos + distribuir moitas orgânicas de grama
      for (let my = ry0; my <= ry1; my++) {
        const row = my * mw;
        const onBorderY = (my === 0 || my === mh - 1);
        for (let mx = rx0; mx <= rx1; mx++) {
          const idx = row + mx;
          grassType[idx] = 0;
          if (hasCavesSystem) { caveWallMaxArr[idx] = -32768; caveWallMinArr[idx] = 32767; }
          let h = hmap[idx];
          if (h < Z_MIN) h = Z_MIN;
          else if (h >= TERRAIN_Z_MAX) h = TERRAIN_Z_MAX - 1;
          const mat = matMap[idx];

          let min8 = 999;
          let max4 = h;
          let hL = h, hR = h, hU = h, hD = h;
          if (onBorderY || mx === 0 || mx === mw - 1) {
            min8 = -4; // borda do mapa: parede até -6 (como antes da faixa -64..256), não até o fundo do mundo
          } else {
            hL = hmap[idx - 1];
            hR = hmap[idx + 1];
            hU = hmap[idx - mw];
            hD = hmap[idx + mw];
            const hLU = hmap[idx - mw - 1];
            const hRU = hmap[idx - mw + 1];
            const hLD = hmap[idx + mw - 1];
            const hRD = hmap[idx + mw + 1];
            min8 = hL;
            if (hR < min8) min8 = hR;
            if (hU < min8) min8 = hU;
            if (hD < min8) min8 = hD;
            if (hLU < min8) min8 = hLU;
            if (hRU < min8) min8 = hRU;
            if (hLD < min8) min8 = hLD;
            if (hRD < min8) min8 = hRD;
            max4 = hL;
            if (hR > max4) max4 = hR;
            if (hU > max4) max4 = hU;
            if (hD > max4) max4 = hD;
          }
          min8Cache[idx] = min8;

          const hasCave = hasCavesSystem && _hasActiveCaveAt(idx, h, mat, waterDepth[idx]);
          let caveWall = null;
          if (!hasCave && hasCavesSystem) {
            caveWall = _getCaveNeighborWallBounds(mx, my, idx);
            if (caveWall) {
              caveWallMinArr[idx] = caveWall.wallMin;
              caveWallMaxArr[idx] = caveWall.wallMax;
            }
          }

          if (mat === MAT_WATER || mat === MAT_SHALLOW) {
            const wd = waterDepth[idx];
            if (hasCave) {
              const cf = Math.max(Z_MIN, caveFloor[idx]);
              const cc = Math.min(h, caveCeil[idx]);
              const floorStart = _getCaveFloorStart(mx, my, idx, cf, min8);
              for (let z = floorStart; z <= cf; z++) markT(z, mx, my);
              const surfZ = h < 0 ? (mat === MAT_SHALLOW ? -1 : -2) : h;
              for (let z = cc; z <= surfZ; z++) markT(z, mx, my);
              continue;
            }
            if (h < 0 && wd === 0) {
              if (mat === MAT_WATER) {
                const zEnd = h + 1 < -4 ? h + 1 : -4;
                // fundo do mar: só a parte exposta (antes a coluna ia até Z_MIN; com o mar fundo isso seria a memória do mapa inteiro × dezenas de camadas)
                const zBed0 = Math.max(Z_MIN, Math.min(min8, zEnd)); // leito sob a água: sem a margem de 2 (não aparece)
                // mar fundo (leito < -12): só a superfície — o leito não aparece pela água e vazaria para fora da borda do mapa
                if (h >= -12) for (let z = zBed0; z <= zEnd; z++) markT(z, mx, my);
                markT(-2, mx, my);
              } else {
                const zStartBed = Math.max(Z_MIN, caveWall ? Math.min(min8 - 2, caveWall.wallMin) : min8 - 2);
                for (let z = zStartBed; z <= h; z++) markT(z, mx, my);
                markT(-1, mx, my);
              }
            } else {
              const surfZ = h < 0 ? (mat === MAT_SHALLOW ? -1 : -2) : h;
              const effDepth = wd > 0 ? wd : (mat === MAT_SHALLOW ? 1 : 2);
              const bedZ = Math.max(Z_MIN, surfZ - effDepth);
              if (waterfallDropMask[idx] === 1) {
                const minWet = getMinWetDropNeighborZ(mx, my, surfZ);
                const zDropBot = Math.max(Z_MIN, minWet - 1);
                let zStart = Math.max(Z_MIN, Math.min(min8 - 2, zDropBot));
                if (caveWall) zStart = Math.min(zStart, Math.max(Z_MIN, caveWall.wallMin));
                for (let z = zStart; z <= surfZ; z++) markT(z, mx, my);
              } else {
                let zStart = Math.max(Z_MIN, Math.min(min8 - 2, bedZ));
                if (caveWall) zStart = Math.min(zStart, Math.max(Z_MIN, caveWall.wallMin));
                for (let z = zStart; z <= surfZ; z++) markT(z, mx, my);
              }
            }
            continue;
          }

          if (hasCave) {
            const cf = Math.max(Z_MIN, caveFloor[idx]);
            const cc = Math.min(h, caveCeil[idx]);
            const floorStart = _getCaveFloorStart(mx, my, idx, cf, min8);
            for (let z = floorStart; z <= cf; z++) markT(z, mx, my);
            for (let z = cc; z <= h; z++) markT(z, mx, my);
          } else {
            let zStart = min8 - 2 > Z_MIN ? min8 - 2 : Z_MIN;
            if (caveWall && caveWall.wallMin < zStart) {
              zStart = Math.max(Z_MIN, caveWall.wallMin);
            }
            if (zStart <= h) {
              for (let z = zStart; z <= h; z++) {
                const si = z - Z_MIN;
                if (mx < tMinX[si]) tMinX[si] = mx;
                if (mx > tMaxX[si]) tMaxX[si] = mx;
                if (my < tMinY[si]) tMinY[si] = my;
                if (my > tMaxY[si]) tMaxY[si] = my;
              }
            }
          }

          const cov = typeof coverMap !== 'undefined' ? coverMap[idx] : 0;
          if (cov & 15) {
            // cobertura pintada (substitui a grama automática); 1 = chão limpo
            if (!isWetMat(mat) && mat !== MAT_BRIDGE && mat !== MAT_PATH && !noGrassMask[idx] && max4 <= h + 1) {
              const tips = coverTips(mx, my, cov);
              if (tips) {
                grassType[idx] = 255;
                for (let k = 0; k < tips.length; k++) {
                  const z = h + 1 + k;
                  if (k === 0) { if (z <= TERRAIN_Z_MAX) markT(z, mx, my); }
                  else if (z <= Z_GRASS_MAX) markG(z, mx, my);
                }
              }
            }
          } else
          // Grama orgânica em moitas usando fbm2dFast(mx*0.14, my*0.14) + hash XOR sem listras
          if ((mat === MAT_GRASS || mat === MAT_PEAK) && !noGrassMask[idx] && max4 <= h) {
            let nh = (((mx + WORLD_OX) * 73856093) ^ ((my + WORLD_OY) * 19349663)) >>> 0;
            nh ^= nh >>> 13;
            nh = Math.imul(nh, 1274126177) >>> 0;
            const fine01 = nh / 4294967295;
            if (fine01 > 0.18) {
              const clumpVal = valueNoise2d((mx + WORLD_OX) * 0.14, (my + WORLD_OY) * 0.14) * 0.9 + fine01 * 0.42;
              if (clumpVal > 0.43) {
                let gt = (clumpVal > 0.50 || (nh & 3) !== 0) ? 2 : 1;
                if (gt === 2 && (nh % 29 === 0)) {
                  gt = 3 + ((nh >>> 8) % 3);
                }
                grassType[idx] = gt;
                if (h + 1 <= TERRAIN_Z_MAX) markT(h + 1, mx, my);
                if (h + 2 <= Z_GRASS_MAX) markG(h + 2, mx, my);
                if (gt >= 2 && h + 3 <= Z_GRASS_MAX) markG(h + 3, mx, my);
              }
            }
          }
        }
      }

      // Passo 1b: Bounding boxes das pontes parabólicas em arco & píer
      for (const br of bridges) {
        const brStage = br.stage || (br.hasRailings ? 4 : 3);
        const isStoneBr = br.material === 'stone' || brStage >= 5;
        const deckThick = brStage === 2 ? 1 : (isStoneBr ? 3 : 2);
        const gx0 = Math.max(0, Math.floor(br.xMin / VOX + HALF_GRID));
        const gx1 = Math.min(mw - 1, Math.floor(br.xMax / VOX + HALF_GRID));
        const gy0 = Math.max(0, Math.floor(br.yMin / VOX + HALF_GRID));
        const gy1 = Math.min(mh - 1, Math.floor(br.yMax / VOX + HALF_GRID));
        for (let my = Math.max(gy0, ry0); my <= Math.min(gy1, ry1); my++) {
          const wy = (my - HALF_GRID + 0.5) * VOX;
          for (let mx = Math.max(gx0, rx0); mx <= Math.min(gx1, rx1); mx++) {
            const wx = (mx - HALF_GRID + 0.5) * VOX;
            const u = br.axis === 'x'
              ? Math.max(0, Math.min(1, (wx - br.xMin) / (br.xMax - br.xMin)))
              : Math.max(0, Math.min(1, (wy - br.yMin) / (br.yMax - br.yMin)));
            const v = br.axis === 'x'
              ? Math.max(0, Math.min(1, (wy - br.yMin) / (br.yMax - br.yMin)))
              : Math.max(0, Math.min(1, (wx - br.xMin) / (br.xMax - br.xMin)));
            const alongIdx = br.axis === 'x' ? (mx - gx0) : (my - gy0);
            if (brStage === 2 && (alongIdx % 4) === 0 && (v < 0.16 || v > 0.84)) continue;

            const zDeck = Math.min(TERRAIN_Z_MAX - 1, getBridgeDeckZ(br, wx, wy));
            const zDeckStart = Math.max(Z_MIN, zDeck - deckThick);
            for (let z = zDeckStart; z <= zDeck; z++) markT(z, mx, my);

            const isPiling = br.isPier && ((Math.floor(wy - br.yMin) % 24) < 6) && (v <= 0.14 || v >= 0.86);
            const isThinEnd = brStage === 2 && (u <= 0.08 || u >= 0.92) && (v <= 0.25 || v >= 0.75);
            const isAbutment = !br.isPier && brStage >= 3 && (u <= (isStoneBr ? 0.10 : 0.09) || u >= (isStoneBr ? 0.90 : 0.91));
            const hCell = Math.round(hmap[my * mw + mx]);
            const isTallPillar = !br.isPier && (zDeckStart - hCell >= 5) && (v <= 0.22 || v >= 0.78) && (((alongIdx % 10) < 2) || u <= 0.10 || u >= 0.90);
            if (isPiling || isThinEnd || isAbutment || isTallPillar) {
              // estaca/encontro/pilar desce só até o chão/leito embaixo (não até o fundo do mundo)
              const zFoot = Math.max(Z_MIN, Math.min(zDeckStart, hCell - 2));
              for (let z = zFoot; z < zDeckStart; z++) markT(z, mx, my);
            }

            if (br.hasRailings) {
              if (isStoneBr && (v <= 0.12 || v >= 0.88)) {
                const isPost = (alongIdx % 6) === 0;
                const rEnd = Math.min(TERRAIN_Z_MAX, isPost ? zDeck + 4 : zDeck + 3);
                for (let z = zDeck + 1; z <= rEnd; z++) markT(z, mx, my);
              } else if (!isStoneBr && (v <= 0.08 || v >= 0.92)) {
                const isPost = (alongIdx % 6) === 0;
                const rStart = isPost ? zDeck + 1 : zDeck + 4;
                const rEnd = Math.min(TERRAIN_Z_MAX, zDeck + 5);
                for (let z = rStart; z <= rEnd; z++) markT(z, mx, my);
              }
            }
          }
        }
      }

      // Aloca SOMENTE os buffers no tamanho justo (bw × bh) por fatia usada
      const terrainBufs = new Array(nTerrain).fill(null);
      const tW = new Int16Array(nTerrain);
      const tH = new Int16Array(nTerrain);
      for (let i = 0; i < nTerrain; i++) {
        if (tMaxX[i] >= tMinX[i]) {
          tW[i] = tMaxX[i] - tMinX[i] + 1;
          tH[i] = tMaxY[i] - tMinY[i] + 1;
          terrainBufs[i] = new Uint32Array(tW[i] * tH[i]);
        }
      }

      const grassBufs = new Array(nGrass).fill(null);
      const gW = new Int16Array(nGrass);
      const gH = new Int16Array(nGrass);
      for (let i = 0; i < nGrass; i++) {
        if (gMaxX[i] >= gMinX[i]) {
          gW[i] = gMaxX[i] - gMinX[i] + 1;
          gH[i] = gMaxY[i] - gMinY[i] + 1;
          grassBufs[i] = new Uint32Array(gW[i] * gH[i]);
        }
      }

      // Passo 2: Preenche diretamente os buffers recortados (Tight-Crop)
      for (let my = ry0; my <= ry1; my++) {
        const row = my * mw;
        const wySurf = (my - HALF_GRID + 0.5) * VOX;
        for (let mx = rx0; mx <= rx1; mx++) {
          const idx = row + mx;
          const h = Math.max(Z_MIN, Math.min(TERRAIN_Z_MAX - 1, hmap[idx]));
          const mat = matMap[idx];
          const sh = shadowMask[idx];
          const min8 = min8Cache[idx];
          const nHash = ((Math.imul(mx + WORLD_OX, 73856093)) ^ (Math.imul(my + WORLD_OY, 19349663))) >>> 0;
          const microTex = ((nHash & 7) - 3) * 2;
          const hasCave = hasCavesSystem && _hasActiveCaveAt(idx, h, mat, waterDepth[idx]);
          const cf = hasCave ? Math.max(Z_MIN, caveFloor[idx]) : -32768;
          const cc = hasCave ? Math.min(h, caveCeil[idx]) : -32768;
          const wallMax = (!hasCave && caveWallMaxArr) ? caveWallMaxArr[idx] : -32768;
          const wallMin = (!hasCave && caveWallMinArr) ? caveWallMinArr[idx] : 32767;

          if (hasCave) {
            const floorStart = _getCaveFloorStart(mx, my, idx, cf, min8);
            const floorCol = shadePack(PAL_CAVE_FLOOR[nHash & 1], microTex - 8, sh * 0.4);
            for (let z = floorStart; z <= cf; z++) {
              const si = z - Z_MIN;
              terrainBufs[si][(my - tMinY[si]) * tW[si] + (mx - tMinX[si])] = floorCol;
            }
          }

          if (mat === MAT_WATER || mat === MAT_SHALLOW) {
            const wd = waterDepth[idx];
            if (h < 0 && wd === 0 && !hasCave) {
              if (mat === MAT_WATER) {
                const zEnd = Math.min(-4, h + 1);
                for (let z = Math.max(Z_MIN, Math.min(min8, zEnd)); h >= -12 && z <= zEnd; z++) {
                  const si = z - Z_MIN;
                  terrainBufs[si][(my - tMinY[si]) * tW[si] + (mx - tMinX[si])] = COL_BED;
                }
                const siSurf = -2 - Z_MIN;
                const isShallow = h > -6;
                terrainBufs[siSurf][(my - tMinY[siSurf]) * tW[siSurf] + (mx - tMinX[siSurf])] = isShallow
                  ? ((nHash & 1) ? COL_SHALLOW_A : COL_SHALLOW_B)
                  : (h < -36 ? ((nHash & 3) === 0 ? COL_ABYSS_A : COL_ABYSS_B)
                    : (h < -16 ? ((nHash & 3) === 0 ? COL_DEEPER_A : COL_DEEPER_B)
                      : ((nHash & 3) === 0 ? COL_DEEP_A : COL_DEEP_B)));
              } else {
                const zStartBed = Math.max(Z_MIN, wallMax >= wallMin ? Math.min(min8 - 2, wallMin) : min8 - 2);
                const bedCol = (nHash & 1) ? COL_SHALLOW_BED_A : COL_SHALLOW_BED_B;
                for (let z = zStartBed; z <= h; z++) {
                  const si = z - Z_MIN;
                  terrainBufs[si][(my - tMinY[si]) * tW[si] + (mx - tMinX[si])] = (wallMax >= wallMin && z <= wallMax && z < h)
                    ? shadePack(PAL_CAVE_WALL[nHash & 1], microTex + (((z >> 1) & 1) ? 5 : -5), sh * 0.3)
                    : bedCol;
                }
                const siSurf = -1 - Z_MIN;
                const shimmer = (nHash % 17) === 0;
                terrainBufs[siSurf][(my - tMinY[siSurf]) * tW[siSurf] + (mx - tMinX[siSurf])] = shimmer
                  ? COL_SHALLOW_SHIMMER
                  : ((nHash & 1) ? COL_SHALLOW_SURF_A : COL_SHALLOW_SURF_B);
              }
            } else {
              const hL = mx > 0 ? hmap[idx - 1] : h;
              const hR = mx < mw - 1 ? hmap[idx + 1] : h;
              const hU = my > 0 ? hmap[idx - mw] : h;
              const hD = my < mh - 1 ? hmap[idx + mw] : h;
              const sunShade = Math.max(-22, Math.min(22, Math.round((-(hR - hL) - (hD - hU)) * 1.4)));
              const surfZ = h < 0 ? (mat === MAT_SHALLOW ? -1 : -2) : h;
              const effDepth = wd > 0 ? wd : (mat === MAT_SHALLOW ? 1 : 2);
              const bedZ = Math.max(Z_MIN, surfZ - effDepth);

              if (waterfallDropMask[idx] === 1 && !hasCave) {
                const minWet = getMinWetDropNeighborZ(mx, my, surfZ);
                const zDropBot = Math.max(Z_MIN, minWet - 1);
                let zStart = Math.max(Z_MIN, Math.min(min8 - 2, zDropBot));
                if (wallMax >= wallMin) zStart = Math.min(zStart, Math.max(Z_MIN, wallMin));
                const streakHash = (((mx + WORLD_OX) * 17) ^ ((my + WORLD_OY) * 31)) & 7;
                for (let z = zStart; z <= surfZ; z++) {
                  const si = z - Z_MIN;
                  let col;
                  if (z < zDropBot) {
                    const strata = ((z >> 1) & 1) ? 9 : -8;
                    col = shadePack((wallMax >= wallMin && z <= wallMax) ? PAL_CAVE_WALL[nHash & 1] : PAL_ROCK[nHash & 1], sunShade + strata, sh * 0.3);
                  } else {
                    const isTop = (z === surfZ);
                    const isFoam = isTop
                      ? (_pmod(mx + my + WORLD_OX + WORLD_OY, 3) === 0)
                      : ((streakHash < 3 && ((z + (mx & 1)) % 3 !== 0)) || (z <= zDropBot + 1));
                    col = isFoam ? COL_DROP_FOAM : (isTop ? COL_DROP_TOP : COL_DROP_BODY);
                  }
                  terrainBufs[si][(my - tMinY[si]) * tW[si] + (mx - tMinX[si])] = col;
                }
              } else {
                let zStart = hasCave ? cc : Math.max(Z_MIN, Math.min(min8 - 2, bedZ));
                if (!hasCave && wallMax >= wallMin) zStart = Math.min(zStart, Math.max(Z_MIN, wallMin));
                const bedCol = mat === MAT_SHALLOW
                  ? ((nHash & 1) ? COL_SHALLOW_BED_A : COL_SHALLOW_BED_B)
                  : COL_BED;
                const shimmer = (nHash % (mat === MAT_SHALLOW ? 17 : 19)) === 0;
                const topCol = mat === MAT_SHALLOW
                  ? (shimmer ? COL_SHALLOW_SHIMMER : ((nHash & 1) ? COL_SHALLOW_SURF_A : COL_SHALLOW_SURF_B))
                  : (shimmer ? COL_CALM_SHIMMER : ((nHash & 1) ? COL_CALM_A : COL_CALM_B));
                const subCol = mat === MAT_SHALLOW ? COL_SHALLOW_SURF_B : COL_CALM_SUB;

                for (let z = zStart; z <= surfZ; z++) {
                  const si = z - Z_MIN;
                  let col;
                  if (z === surfZ) {
                    col = topCol;
                  } else if (z === bedZ) {
                    col = (min8 < z)
                      ? shadePack(PAL_ROCK[nHash & 1], sunShade + (((z >> 1) & 1) ? 9 : -8), sh * 0.3)
                      : bedCol;
                  } else if (z < bedZ || min8 < z) {
                    // Parede de contenção rochosa sólida (anti-aquário!)
                    if (wallMax >= wallMin && z <= wallMax) {
                      const strata = ((z >> 1) & 1) ? 5 : -5;
                      col = shadePack(PAL_CAVE_WALL[nHash & 1], microTex + strata, sh * 0.3);
                    } else {
                      const d = surfZ - z;
                      if (d <= 8 && z < bedZ && mat === MAT_SHALLOW) {
                        const strata = (z & 2) ? 6 : -5;
                        col = shadePack(PAL_EARTH[nHash & 1], sunShade + strata, sh * 0.4);
                      } else {
                        const strata = ((z >> 1) & 1) ? 9 : -8;
                        col = shadePack(PAL_ROCK[nHash & 1], sunShade + strata, sh * 0.3);
                      }
                    }
                  } else {
                    col = subCol;
                  }
                  terrainBufs[si][(my - tMinY[si]) * tW[si] + (mx - tMinX[si])] = col;
                }
              }
            }
            continue;
          }

          const hL = mx > 0 ? hmap[idx - 1] : h;
          const hR = mx < mw - 1 ? hmap[idx + 1] : h;
          const hU = my > 0 ? hmap[idx - mw] : h;
          const hD = my < mh - 1 ? hmap[idx + mw] : h;
          const gx = hR - hL;
          const gy = hD - hU;
          let sunShade = Math.max(-22, Math.min(22, Math.round((-gx - gy) * 1.4))); // luz fixa (noroeste)
          let topDark = 0, wallDark = 0;
          if (useSun) {
            // paredes viradas para o sol mais claras; encosta de costas para ele e sombra projetada mais escuras
            const L = sunDirAt(sun, mx, my, h);
            sunShade = Math.max(-22, Math.min(22, Math.round((-gx * L.lx - gy * L.ly) * 2.0 * (0.4 + 0.6 * sun.strength))));
            const nx = -gx / (2 * VOX), ny = -gy / (2 * VOX), nl = Math.hypot(nx, ny, 1);
            const lh = 1 / Math.hypot(1, L.tanE), lz = L.tanE * lh;
            const ndl = (nx * L.lx * lh + ny * L.ly * lh + lz) / nl;
            const slope = Math.max(0, Math.min(SUN_SLOPE_PCT, (lz - ndl) * 80)) * sun.strength;
            const cast = sunCast[(my - ry0) * sunRW + (mx - rx0)] * SUN_CAST_PCT * 0.01 * sun.strength;
            topDark = Math.round(Math.min(70, cast + slope));
            wallDark = Math.round(cast * 0.7);
          }
          const exposedEdge = (hL < h || hU < h) ? 10 : 0;
          let zStart = hasCave ? cc : Math.max(Z_MIN, min8 - 2);
          if (!hasCave && wallMax >= wallMin) {
            zStart = Math.min(zStart, Math.max(Z_MIN, wallMin));
          }

          for (let z = zStart; z <= h; z++) {
            const si = z - Z_MIN;
            let col;
            if (z === h) {
              let baseRGB;
              if (mat === MAT_PATH) baseRGB = pathRGB(mx, my, idx, nHash);
              else if (mat === MAT_SAND) baseRGB = PAL_SAND[nHash & 1];
              else if (mat === MAT_STONE) baseRGB = PAL_STONE[nHash & 1];
              else if (mat === MAT_BRIDGE) {
                const plank = ((mx >> 1) + (my >> 2)) & 1;
                baseRGB = PAL_BRIDGE[plank];
              } else if (mat === MAT_PEAK) {
                baseRGB = (nHash % 5 === 0) ? PAL_PEAK[0] : PAL_PEAK[1];
              } else if (mat === MAT_LILYPAD) {
                baseRGB = PAL_LILYPAD[nHash & 1];
              } else {
                const tier = h >= 42 ? 3 : (h >= 24 ? 2 : (h >= 10 ? 1 : 0));
                baseRGB = PAL_GRASS_BASE[tier];
              }
              const altLift = Math.min(14, Math.max(-6, Math.round(h * 0.16)));
              col = shadePack(baseRGB, microTex + altLift + exposedEdge, sh);
            } else {
              const d = h - z;
              if (wallMax >= wallMin && z <= wallMax && (d > 2 || mat === MAT_STONE)) {
                const strata = ((z >> 1) & 1) ? 5 : -5;
                col = shadePack(PAL_CAVE_WALL[nHash & 1], microTex + strata, sh * 0.3);
              } else if (mat === MAT_BRIDGE) {
                col = shadePack(PAL_BRIDGE_SIDE, sunShade, sh * 0.5);
              } else if (mat === MAT_LILYPAD) {
                col = shadePack(PAL_LILYPAD_SIDE, sunShade, 0);
              } else if (mat === MAT_SAND && d <= 5) {
                col = shadePack(PAL_SAND_SIDE, sunShade, sh * 0.5);
              } else if (d <= 3 && mat !== MAT_STONE) {
                col = shadePack(PAL_MOSS[nHash & 1], sunShade, sh * 0.6);
              } else if (d <= 12 && mat !== MAT_STONE) {
                const strata = (z & 2) ? 6 : -5;
                col = shadePack(PAL_EARTH[nHash & 1], sunShade + strata, sh * 0.4);
              } else {
                const strata = ((z >> 1) & 1) ? 9 : -8;
                col = shadePack(PAL_ROCK[nHash & 1], sunShade + strata, sh * 0.3);
              }
            }
            if (topDark || wallDark) col = darkenPacked(col, z === h ? topDark : wallDark);
            terrainBufs[si][(my - tMinY[si]) * tW[si] + (mx - tMinX[si])] = col;
          }

          const gt = grassType[idx];
          if (gt === 255) {
            const tips = coverTips(mx, my, coverMap[idx]);
            if (tips) {
              for (let k = 0; k < tips.length; k++) {
                const z = h + 1 + k;
                const tipCol = topDark ? darkenPacked(tips[k], topDark) : tips[k];
                if (k === 0) {
                  if (z <= TERRAIN_Z_MAX) { const s1 = z - Z_MIN; terrainBufs[s1][(my - tMinY[s1]) * tW[s1] + (mx - tMinX[s1])] = tipCol; }
                } else if (z <= Z_GRASS_MAX) {
                  const g1 = z - Z_MIN;
                  grassBufs[g1][(my - gMinY[g1]) * gW[g1] + (mx - gMinX[g1])] = tipCol;
                }
              }
            }
          } else if (gt > 0) {
            if (h + 1 <= TERRAIN_Z_MAX) {
              const si1 = (h + 1) - Z_MIN;
              terrainBufs[si1][(my - tMinY[si1]) * tW[si1] + (mx - tMinX[si1])] = topDark ? darkenPacked(COL_GRASS_TIP_BASE, topDark) : COL_GRASS_TIP_BASE;
            }
            if (h + 2 <= Z_GRASS_MAX) {
              const gi2 = (h + 2) - Z_MIN;
              grassBufs[gi2][(my - gMinY[gi2]) * gW[gi2] + (mx - gMinX[gi2])] = topDark ? darkenPacked(COL_GRASS_TIP_MID, topDark) : COL_GRASS_TIP_MID;
            }
            if (gt >= 2 && h + 3 <= Z_GRASS_MAX) {
              const gi3 = (h + 3) - Z_MIN;
              const tipCol = gt >= 3 ? COL_WILDFLOWERS[gt - 3] : COL_GRASS_TIP_HIGH;
              grassBufs[gi3][(my - gMinY[gi3]) * gW[gi3] + (mx - gMinX[gi3])] = topDark ? darkenPacked(tipCol, topDark) : tipCol;
            }
          }
        }
      }

      // Passo 2b: Rasteriza pontes parabólicas em arco & píer (rio visível embaixo)
      const COL_PLANK_A = packRGBA(185, 122, 74, 255);   // #B97A4A
      const COL_PLANK_B = packRGBA(166, 106, 62, 255);   // #A66A3E
      const COL_PLANK_SEAM = packRGBA(139, 83, 43, 255); // #8B532B
      const COL_DECK_UNDER = packRGBA(118, 72, 42, 255);
      const COL_RAIL_POST = packRGBA(124, 72, 37, 255);  // #7C4825
      const COL_RAIL_TOP = packRGBA(158, 98, 54, 255);   // #9E6236
      const COL_PIER_PILE_A = packRGBA(110, 68, 38, 255);
      const COL_PIER_PILE_B = packRGBA(92, 56, 30, 255);
      const COL_ABUT_A = packRGBA(126, 134, 146, 255);
      const COL_ABUT_B = packRGBA(104, 112, 124, 255);
      const COL_STONE_DECK_A = packRGBA(158, 150, 138, 255);   // #9E968A
      const COL_STONE_DECK_B = packRGBA(140, 132, 120, 255);   // #8C8478
      const COL_STONE_SEAM = packRGBA(92, 85, 76, 255);        // #5C554C
      const COL_STONE_UNDER = packRGBA(110, 103, 94, 255);     // #6E675E
      const COL_STONE_PARA_TOP = packRGBA(178, 170, 158, 255); // #B2AA9E
      const COL_STONE_PARA_BODY = packRGBA(134, 126, 115, 255);// #867E73

      for (const br of bridges) {
        const brStage = br.stage || (br.hasRailings ? 4 : 3);
        const isStoneBr = br.material === 'stone' || brStage >= 5;
        const deckThick = brStage === 2 ? 1 : (isStoneBr ? 3 : 2);
        const gx0 = Math.max(0, Math.floor(br.xMin / VOX + HALF_GRID));
        const gx1 = Math.min(mw - 1, Math.floor(br.xMax / VOX + HALF_GRID));
        const gy0 = Math.max(0, Math.floor(br.yMin / VOX + HALF_GRID));
        const gy1 = Math.min(mh - 1, Math.floor(br.yMax / VOX + HALF_GRID));
        for (let my = Math.max(gy0, ry0); my <= Math.min(gy1, ry1); my++) {
          const wy = (my - HALF_GRID + 0.5) * VOX;
          for (let mx = Math.max(gx0, rx0); mx <= Math.min(gx1, rx1); mx++) {
            const wx = (mx - HALF_GRID + 0.5) * VOX;
            const u = br.axis === 'x'
              ? Math.max(0, Math.min(1, (wx - br.xMin) / (br.xMax - br.xMin)))
              : Math.max(0, Math.min(1, (wy - br.yMin) / (br.yMax - br.yMin)));
            const v = br.axis === 'x'
              ? Math.max(0, Math.min(1, (wy - br.yMin) / (br.yMax - br.yMin)))
              : Math.max(0, Math.min(1, (wx - br.xMin) / (br.xMax - br.xMin)));
            const alongIdx = br.axis === 'x' ? (mx - gx0) : (my - gy0);
            if (brStage === 2 && (alongIdx % 4) === 0 && (v < 0.16 || v > 0.84)) continue;

            const zDeck = Math.min(TERRAIN_Z_MAX - 1, getBridgeDeckZ(br, wx, wy));
            const zDeckStart = Math.max(Z_MIN, zDeck - deckThick);
            const isSeam = isStoneBr ? ((alongIdx % 4) === 0) : ((alongIdx % 3) === 0);
            const topCol = isStoneBr
              ? (isSeam ? COL_STONE_SEAM : (((Math.floor(alongIdx / 4) + ((mx + my) & 1)) & 1) ? COL_STONE_DECK_B : COL_STONE_DECK_A))
              : (isSeam ? COL_PLANK_SEAM : ((Math.floor(alongIdx / 3) & 1) ? COL_PLANK_B : COL_PLANK_A));
            const underCol = isStoneBr ? COL_STONE_UNDER : COL_DECK_UNDER;

            for (let z = zDeckStart; z <= zDeck; z++) {
              const si = z - Z_MIN;
              terrainBufs[si][(my - tMinY[si]) * tW[si] + (mx - tMinX[si])] = (z === zDeck) ? topCol : underCol;
            }

            const isPiling = br.isPier && ((Math.floor(wy - br.yMin) % 24) < 6) && (v <= 0.14 || v >= 0.86);
            const isThinEnd = brStage === 2 && (u <= 0.08 || u >= 0.92) && (v <= 0.25 || v >= 0.75);
            const isAbutment = !br.isPier && brStage >= 3 && (u <= (isStoneBr ? 0.10 : 0.09) || u >= (isStoneBr ? 0.90 : 0.91));
            const hCell = Math.round(hmap[my * mw + mx]);
            const isTallPillar = !br.isPier && (zDeckStart - hCell >= 5) && (v <= 0.22 || v >= 0.78) && (((alongIdx % 10) < 2) || u <= 0.10 || u >= 0.90);
            if (isPiling || isThinEnd || isAbutment || isTallPillar) {
              const zFoot = Math.max(Z_MIN, Math.min(zDeckStart, hCell - 2));
              for (let z = zFoot; z < zDeckStart; z++) {
                const si = z - Z_MIN;
                const col = isStoneBr
                  ? (((mx + my + z) & 1) ? COL_ABUT_A : COL_ABUT_B)
                  : (((mx + my + z) & 1) ? COL_PIER_PILE_A : COL_PIER_PILE_B);
                terrainBufs[si][(my - tMinY[si]) * tW[si] + (mx - tMinX[si])] = col;
              }
            }

            if (br.hasRailings) {
              if (isStoneBr && (v <= 0.12 || v >= 0.88)) {
                const isPost = (alongIdx % 6) === 0;
                const rEnd = Math.min(TERRAIN_Z_MAX, isPost ? zDeck + 4 : zDeck + 3);
                for (let z = zDeck + 1; z <= rEnd; z++) {
                  const si = z - Z_MIN;
                  terrainBufs[si][(my - tMinY[si]) * tW[si] + (mx - tMinX[si])] = (z === rEnd) ? COL_STONE_PARA_TOP : COL_STONE_PARA_BODY;
                }
              } else if (!isStoneBr && (v <= 0.08 || v >= 0.92)) {
                const isPost = (alongIdx % 6) === 0;
                const rStart = isPost ? zDeck + 1 : zDeck + 4;
                const rEnd = Math.min(TERRAIN_Z_MAX, zDeck + 5);
                for (let z = rStart; z <= rEnd; z++) {
                  const si = z - Z_MIN;
                  terrainBufs[si][(my - tMinY[si]) * tW[si] + (mx - tMinX[si])] = (z === rEnd) ? COL_RAIL_TOP : COL_RAIL_POST;
                }
              }
            }
          }
        }
      }

      if (typeof clearVoidInTightBufs === 'function') {
        clearVoidInTightBufs(terrainBufs, tMinX, tMinY, tW, tH, rx0, ry0, rx1, ry1);
        clearVoidInTightBufs(grassBufs, gMinX, gMinY, gW, gH, rx0, ry0, rx1, ry1);
      }
      return { terrainBufs, tMinX, tMinY, tW, tH, grassBufs, gMinX, gMinY, gW, gH };
    }

    // ---------------------------------------------------------------------------------------------
    // CHUNKS DE DESENHO: cada bloco de TILE×TILE células vira um atlas (níveis de altura em espaços
    // TILE×TILE). Só existem os blocos perto da câmera (cache LRU com teto de memória); o renderer gera
    // os que faltam com orçamento por quadro e o pincel invalida só os blocos tocados.
    // ---------------------------------------------------------------------------------------------
    const TILE = 64;
    const TILE_BUDGET = 128 * 1024 * 1024;
    const tileCache = new Map();
    let tileBytes = 0, tileTick = 0;
    let _bakeScratch = null;
    function bakeScratch() {
      const n = mw * mh;
      if (!_bakeScratch || _bakeScratch.n !== n) {
        _bakeScratch = { n, min8: new Int16Array(n), grass: new Uint8Array(n), cwMax: new Int16Array(n).fill(-32768), cwMin: new Int16Array(n).fill(32767) };
      }
      return _bakeScratch;
    }
    const tileKey = (tx, ty) => tx * 65536 + ty;
    // espaço reservado no atlas além dos níveis com conteúdo: o pincel sobe/desce sem refazer o bloco
    const TILE_HEAD_UP = 16, TILE_HEAD_DOWN = 4;
    let TILE_OVERLAP = 0.5; // em células (o atlas guarda 1 célula a mais à direita/abaixo)
    const TS = TILE + 1; // espaço de cada nível no atlas (bloco + 1 célula de sobreposição)
    // Monta o atlas de um bloco (puro, sem DOM: roda na página ou no Worker de blocos).
    // meta: t/g = [z, sx, sy] (posição do nível no atlas), tb/gb = [z, x0, y0, x1, y1] (retângulo com conteúdo)
    function buildTileAtlas(tx, ty, sun = null) {
      const x0 = tx * TILE, y0 = ty * TILE;
      // +1 célula à direita/abaixo: os blocos se sobrepõem 1 célula e a borda suavizada do desenho rotacionado não abre fresta
      const x1 = Math.min(mw - 1, x0 + TILE), y1 = Math.min(mh - 1, y0 + TILE);
      const R = bakeRegion(x0, y0, x1, y1, sun);
      const meta = { t: [], g: [], tb: [], gb: [] };
      // níveis com conteúdo + folga contígua acima/abaixo
      const span = (bufs) => { let lo = 1e9, hi = -1e9; bufs.forEach((b, i) => { if (b) { lo = Math.min(lo, i + Z_MIN); hi = Math.max(hi, i + Z_MIN); } }); return lo <= hi ? [lo, hi] : null; };
      const sT = span(R.terrainBufs), sG = span(R.grassBufs);
      const slots = [];
      if (sT) for (let z = Math.max(Z_MIN, sT[0] - TILE_HEAD_DOWN); z <= Math.min(TERRAIN_Z_MAX, sT[1] + TILE_HEAD_UP); z++) slots.push(['t', z]);
      if (sG) for (let z = Math.max(Z_MIN, sG[0] - TILE_HEAD_DOWN); z <= Math.min(Z_GRASS_MAX, sG[1] + TILE_HEAD_UP); z++) slots.push(['g', z]);
      if (!slots.length) return { tx, ty, meta, W: 0, H: 0, atlas: null };
      const cols = 8, W = cols * TS, H = Math.ceil(slots.length / cols) * TS;
      const atlas = new Uint32Array(W * H);
      slots.forEach(([kind, z], j) => {
        const sx = (j % cols) * TS, sy = Math.floor(j / cols) * TS;
        meta[kind].push([z, sx, sy]);
        const i = z - Z_MIN;
        const isT = kind === 't';
        const buf = (isT ? R.terrainBufs : R.grassBufs)[i];
        if (!buf) return;
        const ox = (isT ? R.tMinX : R.gMinX)[i], oy = (isT ? R.tMinY : R.gMinY)[i], w = (isT ? R.tW : R.gW)[i], h = (isT ? R.tH : R.gH)[i];
        for (let yy = 0; yy < h; yy++) atlas.set(buf.subarray(yy * w, yy * w + w), (sy + oy - y0 + yy) * W + sx + ox - x0);
        meta[isT ? 'tb' : 'gb'].push([z, ox, oy, ox + w - 1, oy + h - 1]);
      });
      return { tx, ty, meta, W, H, atlas };
    }
    function atlasToCanvas(atlas, W, H) {
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const cx = cv.getContext('2d');
      const img = cx.createImageData(W, H);
      new Uint32Array(img.data.buffer).set(atlas);
      cx.putImageData(img, 0, 0);
      return cv;
    }
    // registra um bloco pronto no cache (image = canvas ou ImageBitmap vindo do Worker)
    function installTile(tx, ty, meta, W, H, image, sunKey = null) {
      const toMap = (list) => new Map(list.map(([z, ...r]) => [z, r]));
      const tile = { tx, ty, x0: tx * TILE, y0: ty * TILE, t: toMap(meta.t), g: toMap(meta.g), tb: toMap(meta.tb), gb: toMap(meta.gb), canvas: image, bytes: image ? W * H * 4 : 0, used: ++tileTick, sunKey };
      const k = tileKey(tx, ty);
      const old = tileCache.get(k);
      if (old) { tileBytes -= old.bytes; if (old.canvas && old.canvas.close) old.canvas.close(); }
      tileCache.set(k, tile);
      tileBytes += tile.bytes;
      return tile;
    }
    // sol com que os blocos são assados agora (atualizado pelo renderer; a chave muda → blocos refeitos aos poucos)
    const bakeSunKey = () => (typeof BAKE_SUN !== 'undefined' && BAKE_SUN ? BAKE_SUN.key : null);
    function bakeTile(tx, ty) {
      const sun = typeof BAKE_SUN !== 'undefined' ? BAKE_SUN : null;
      const A = buildTileAtlas(tx, ty, sun);
      return installTile(tx, ty, A.meta, A.W, A.H, A.atlas ? atlasToCanvas(A.atlas, A.W, A.H) : null, sun ? sun.key : null);
    }
    // blocos assados com outro sol: continuam na tela até a versão nova ficar pronta
    function markTilesSunStale(mx0, my0, mx1, my1) {
      const tx0 = Math.max(0, Math.floor((mx0 - 1) / TILE)), ty0 = Math.max(0, Math.floor((my0 - 1) / TILE));
      const tx1 = Math.floor(Math.min(mw - 1, mx1) / TILE), ty1 = Math.floor(Math.min(mh - 1, my1) / TILE);
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
        const t = tileCache.get(tileKey(tx, ty));
        if (t) t.sunKey = -1;
      }
    }
    // o pincel cola pixels no atlas: um bloco vindo do Worker (ImageBitmap) vira canvas na primeira edição
    function tileCanvas(tile) {
      if (tile.canvas && !tile.canvas.getContext) {
        const cv = document.createElement('canvas');
        cv.width = tile.canvas.width; cv.height = tile.canvas.height;
        cv.getContext('2d').drawImage(tile.canvas, 0, 0);
        tile.canvas.close();
        tile.canvas = cv;
      }
      return tile.canvas;
    }
    // o desenho só precisa dos níveis com conteúdo (os de folga ficam fora até receberem pixels)
    function tileAt(mx, my) {
      const t = tileCache.get(tileKey(Math.floor(mx / TILE), Math.floor(my / TILE)));
      return t || null;
    }
    // blocos visíveis: gera os que faltam por ORÇAMENTO DE TEMPO (~4 ms/quadro), do centro da tela para fora;
    // com folga, pré-carrega um anel de 1 bloco em volta da tela (já prontos quando a câmera chegar).
    // Primeiro quadro (nenhum visível pronto): gera todos os visíveis de uma vez.
    let _visTiles = [], _visT = new Set(), _visG = new Set();
    const STALE_EVERY_FRAMES = 12; // sem Worker: 1 bloco com sol velho refeito a cada N quadros (sem engasgo)
    let _staleCooldown = 0;
    const TILE_MS_BUDGET = 4;
    function prepareVisibleTiles(vx0, vy0, vx1, vy1) {
      const maxTx = Math.floor((mw - 1) / TILE), maxTy = Math.floor((mh - 1) / TILE);
      const tx0 = Math.max(0, Math.floor((vx0 - 1) / TILE)), ty0 = Math.max(0, Math.floor((vy0 - 1) / TILE));
      const tx1 = Math.min(maxTx, Math.floor((vx1 + 1) / TILE)), ty1 = Math.min(maxTy, Math.floor((vy1 + 1) / TILE));
      const ccx = (tx0 + tx1) / 2, ccy = (ty0 + ty1) / 2;
      const list = [], missing = [];
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
        const t = tileCache.get(tileKey(tx, ty));
        if (t) { t.used = ++tileTick; list.push(t); } else missing.push([tx, ty, (tx - ccx) ** 2 + (ty - ccy) ** 2]);
      }
      const t0 = performance.now();
      const firstFrame = list.length === 0;
      missing.sort((p, q) => p[2] - q[2]);
      const ring = [];
      for (let ty = Math.max(0, ty0 - 1); ty <= Math.min(maxTy, ty1 + 1); ty++) for (let tx = Math.max(0, tx0 - 1); tx <= Math.min(maxTx, tx1 + 1); tx++) {
        if (tx >= tx0 && tx <= tx1 && ty >= ty0 && ty <= ty1) continue;
        if (!tileCache.has(tileKey(tx, ty))) ring.push([tx, ty, (tx - ccx) ** 2 + (ty - ccy) ** 2]);
      }
      ring.sort((p, q) => p[2] - q[2]);
      // sol mudou: blocos visíveis assados com outro sol (do centro para fora)
      const curSun = bakeSunKey();
      const stale = [];
      for (const t of list) if (t.sunKey !== curSun) stale.push([t.tx, t.ty, (t.tx - ccx) ** 2 + (t.ty - ccy) ** 2]);
      stale.sort((p, q) => p[2] - q[2]);
      const useWorker = !firstFrame && typeof tileWorkerRequest === 'function' && tileWorkerRequest(missing, ring, t0, stale);
      if (!useWorker) {
        for (const [tx, ty] of missing) {
          if (!firstFrame && list.length && performance.now() - t0 > TILE_MS_BUDGET) break;
          list.push(bakeTile(tx, ty));
        }
        if (_staleCooldown > 0) _staleCooldown--;
        else if (stale.length && performance.now() - t0 <= TILE_MS_BUDGET) {
          const [tx, ty] = stale[0];
          const i = list.indexOf(tileCache.get(tileKey(tx, ty)));
          const nt = bakeTile(tx, ty);
          if (i >= 0) list[i] = nt;
          _staleCooldown = STALE_EVERY_FRAMES - 1;
        }
        // pré-carrega o anel em volta da tela com o tempo que sobrou
        for (const [tx, ty] of ring) { if (performance.now() - t0 > TILE_MS_BUDGET) break; bakeTile(tx, ty); }
      } else {
        // blocos visíveis que o Worker entregou neste meio tempo / que esperaram demais (gerados aqui)
        for (const [tx, ty] of missing) { const t = tileCache.get(tileKey(tx, ty)); if (t) list.push(t); }
      }
      _visTiles = list;
      _visT = new Set(); _visG = new Set();
      for (const t of list) { for (const z of t.tb.keys()) _visT.add(z); for (const z of t.gb.keys()) _visG.add(z); }
      // libera os blocos menos usados fora da tela
      if (tileBytes > TILE_BUDGET) {
        const vis = new Set(list);
        const old = [...tileCache.values()].filter((t) => !vis.has(t)).sort((a, b) => a.used - b.used);
        for (const t of old) { if (tileBytes <= TILE_BUDGET * 0.8) break; tileCache.delete(tileKey(t.tx, t.ty)); tileBytes -= t.bytes; if (t.canvas && t.canvas.close) t.canvas.close(); }
      }
      return list;
    }
    const levelVisible = (kind, z) => (kind === 't' ? _visT : _visG).has(z);
    // desenha um nível (t = terreno, g = pontas de grama) de todos os blocos visíveis: 1 transformação, 1 drawImage por bloco
    // retângulo de células que o nível z realmente cobre na tela (cada nível é deslocado z pixels para cima)
    function levelViewRect(z, vx0, vy0, vx1, vy1) {
      if (typeof unprojectToGrid !== 'function') return [vx0, vy0, vx1, vy1];
      const ca = Math.cos(turn), sa = Math.sin(turn);
      let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
      for (const [px, py] of [[0, 0], [LOW_W, 0], [0, LOW_H], [LOW_W, LOW_H]]) {
        const g = unprojectToGrid(px, py, z, ca, sa);
        if (g.gx < a) a = g.gx; if (g.gx > c) c = g.gx; if (g.gy < b) b = g.gy; if (g.gy > d) d = g.gy;
      }
      return [Math.max(vx0, Math.floor(a) - 2), Math.max(vy0, Math.floor(b) - 2), Math.min(vx1, Math.ceil(c) + 2), Math.min(vy1, Math.ceil(d) + 2)];
    }
    function drawTerrainLevel(ctx, kind, z, vx0, vy0, vx1, vy1, windOffX = 0) {
      [vx0, vy0, vx1, vy1] = levelViewRect(z, vx0, vy0, vx1, vy1);
      if (vx1 <= vx0 || vy1 <= vy0) return false;
      let started = false;
      for (const tile of _visTiles) {
        if (!(kind === 't' ? tile.tb : tile.gb).has(z)) continue;
        const slot = tile[kind].get(z);
        if (!slot) continue;
        // sobreposição fracionária nos dois eixos: cobre a borda suavizada do quad girado sem misturar 2× a água translúcida
        const ix0 = Math.max(vx0, tile.x0), ix1 = Math.min(vx1, tile.x0 + TILE + TILE_OVERLAP, mw);
        const iy0 = Math.max(vy0, tile.y0), iy1 = Math.min(vy1, tile.y0 + TILE + TILE_OVERLAP, mh);
        if (ix1 <= ix0 || iy1 <= iy0) continue;
        if (!started) {
          started = true;
          ctx.save();
          ctx.translate(LOW_W / 2 + windOffX, LOW_H / 2 + 16 - (z - camZ));
          ctx.scale(1, squash);
          ctx.rotate(turn);
          ctx.scale(VOX, VOX);
          ctx.translate(-camX / VOX, -camY / VOX);
        }
        ctx.drawImage(tile.canvas, slot[0] + ix0 - tile.x0, slot[1] + iy0 - tile.y0, ix1 - ix0, iy1 - iy0, ix0 - HALF_GRID, iy0 - HALF_GRID, ix1 - ix0, iy1 - iy0);
      }
      if (started) ctx.restore();
      return started;
    }
    function invalidateTiles(mx0, my0, mx1, my1) {
      const tx0 = Math.max(0, Math.floor((mx0 - 1) / TILE)), ty0 = Math.max(0, Math.floor((my0 - 1) / TILE));
      const tx1 = Math.floor(Math.min(mw - 1, mx1) / TILE), ty1 = Math.floor(Math.min(mh - 1, my1) / TILE);
      if (typeof tileWorkerPatch === 'function') tileWorkerPatch(Math.max(0, mx0), Math.max(0, my0), Math.min(mw - 1, mx1), Math.min(mh - 1, my1));
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
        const k = tileKey(tx, ty), t = tileCache.get(k);
        if (t) { tileCache.delete(k); tileBytes -= t.bytes; if (t.canvas && t.canvas.close) t.canvas.close(); }
      }
    }
    // Mundo infinito: a janela andou (dcx, dcy) blocos. Os atlas continuam válidos (texturas usam coordenada
    // absoluta), só trocam de índice; saem os que ficaram fora e os encostados na faixa nova (leem células dela
    // e têm a parede da beirada antiga).
    function shiftTileCache(dcx, dcy) {
      const nTx = Math.ceil(mw / TILE), nTy = Math.ceil(mh / TILE);
      const old = [...tileCache.values()];
      tileCache.clear();
      tileBytes = 0;
      for (const t of old) {
        const nx = t.tx - dcx, ny = t.ty - dcy;
        const nearNew = (dcx > 0 && nx >= nTx - dcx - 1) || (dcx < 0 && nx <= -dcx) || (dcy > 0 && ny >= nTy - dcy - 1) || (dcy < 0 && ny <= -dcy);
        if (nx < 0 || ny < 0 || nx >= nTx || ny >= nTy || nearNew) { if (t.canvas && t.canvas.close) t.canvas.close(); continue; }
        t.tx = nx; t.ty = ny; t.x0 = nx * TILE; t.y0 = ny * TILE;
        tileCache.set(tileKey(nx, ny), t);
        tileBytes += t.bytes;
      }
      _visTiles = [];
      if (typeof tileWorkerSync === 'function') tileWorkerSync();
    }
    // faixa de alturas com terreno (renderer e picker usam isto, não o limite teórico)
    function recomputeTerrainRange(mx0 = 0, my0 = 0, mx1 = mw - 1, my1 = mh - 1, expand = false) {
      let lo = 1e9, hi = -1e9;
      for (let my = my0; my <= my1; my++) {
        const row = my * mw;
        for (let mx = mx0; mx <= mx1; mx++) { const h = hmap[row + mx]; if (h < lo) lo = h; if (h > hi) hi = h; }
      }
      if (typeof caveFloor !== 'undefined') {
        for (let my = my0; my <= my1; my++) for (let mx = mx0; mx <= mx1; mx++) { const cf = caveFloor[my * mw + mx]; if (cf > -32768 && cf < lo) lo = cf; }
      }
      let deck = -1e9;
      if (!expand && typeof bridges !== 'undefined') for (const br of bridges) deck = Math.max(deck, Math.max(br.baseZ || 0, br.baseZ0 || 0, br.baseZ1 || 0) + (br.archH || 0) + 8);
      const bot = Math.max(Z_MIN, Math.min(-8, Math.floor(lo) - 3));
      const top = Math.min(Z_GRASS_MAX, Math.max(Math.ceil(hi), deck) + 14);
      if (expand) { terrainZBottom = Math.min(terrainZBottom, bot); terrainZTop = Math.max(terrainZTop, top); }
      else { terrainZBottom = bot; terrainZTop = top; }
    }

    // Recalcula o terreno inteiro: invalida todos os blocos (o renderer gera os visíveis sob demanda)
    function bakeTerrainSlices() {
      computeWaterfallDrops();
      for (const t of tileCache.values()) if (t.canvas && t.canvas.close) t.canvas.close();
      tileCache.clear();
      tileBytes = 0;
      if (typeof tileWorkerSync === 'function') tileWorkerSync();
      recomputeTerrainRange();
      if (typeof bakeVoidLayers === 'function') bakeVoidLayers();
    }
    // Pincéis: recalcula SÓ o retângulo pincelado e cola no atlas de cada bloco afetado, apenas nos níveis
    // que tinham conteúdo ali ou passaram a ter; altura fora da folga reservada do bloco → refaz o bloco.
    function rebakeTerrainDirtyRect(mx0, my0, mx1, my1) {
      const x0 = Math.max(0, mx0), y0 = Math.max(0, my0), x1 = Math.min(mw - 1, mx1), y1 = Math.min(mh - 1, my1);
      if (x1 < x0 || y1 < y0) return;
      if (typeof tileWorkerPatch === 'function') tileWorkerPatch(x0, y0, x1, y1);
      recomputeTerrainRange(x0, y0, x1, y1, true);
      const sun = typeof BAKE_SUN !== 'undefined' ? BAKE_SUN : null;
      const R = bakeRegion(x0, y0, x1, y1, sun);
      if (sun) markSunShadowStale(x0, y0, x1, y1);
      // inclui o bloco à esquerda/acima: a célula de sobreposição dele pode estar no retângulo
      const tx0 = Math.max(0, Math.floor((x0 - 1) / TILE)), ty0 = Math.max(0, Math.floor((y0 - 1) / TILE)), tx1 = Math.floor(x1 / TILE), ty1 = Math.floor(y1 / TILE);
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
        const tile = tileCache.get(tileKey(tx, ty));
        if (!tile) continue; // não carregado: será gerado quando aparecer
        const ix0 = Math.max(x0, tile.x0), iy0 = Math.max(y0, tile.y0), ix1 = Math.min(x1, tile.x0 + TILE), iy1 = Math.min(y1, tile.y0 + TILE);
        if (ix1 < ix0 || iy1 < iy0) continue;
        // níveis com conteúdo novo dentro da parte deste bloco: [z, bbox]
        const fresh = (bufs, minX, minY, W, Hh) => {
          const out = new Map();
          for (let i = 0; i < bufs.length; i++) {
            const buf = bufs[i];
            if (!buf) continue;
            let bx0 = 1e9, by0 = 1e9, bx1 = -1, by1 = -1;
            const qx0 = Math.max(ix0, minX[i]), qy0 = Math.max(iy0, minY[i]), qx1 = Math.min(ix1, minX[i] + W[i] - 1), qy1 = Math.min(iy1, minY[i] + Hh[i] - 1);
            for (let y = qy0; y <= qy1; y++) for (let x = qx0; x <= qx1; x++) if (buf[(y - minY[i]) * W[i] + x - minX[i]]) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
            if (bx1 >= 0) out.set(i + Z_MIN, [bx0, by0, bx1, by1]);
          }
          return out;
        };
        const newT = fresh(R.terrainBufs, R.tMinX, R.tMinY, R.tW, R.tH);
        const newG = fresh(R.grassBufs, R.gMinX, R.gMinY, R.gW, R.gH);
        let full = !tile.canvas;
        for (const z of newT.keys()) if (!tile.t.has(z)) { full = true; break; }
        if (!full) for (const z of newG.keys()) if (!tile.g.has(z)) { full = true; break; }
        if (full) { bakeTile(tx, ty); continue; }
        const ctx = tileCanvas(tile).getContext('2d');
        const w = ix1 - ix0 + 1, h = iy1 - iy0 + 1;
        const paste = (kind, bufs, minX, minY, W, Hh, fresh) => {
          const slots = tile[kind], boxes = kind === 't' ? tile.tb : tile.gb;
          for (const [z, slot] of slots) {
            const old = boxes.get(z), nb = fresh.get(z);
            const hit = old && !(old[2] < ix0 || old[0] > ix1 || old[3] < iy0 || old[1] > iy1);
            if (!hit && !nb) continue; // nível sem nada aqui antes nem agora
            const i = z - Z_MIN, buf = bufs[i];
            const img = ctx.createImageData(w, h);
            const out = new Uint32Array(img.data.buffer);
            if (buf) {
              for (let y = iy0; y <= iy1; y++) {
                const ry = y - minY[i];
                if (ry < 0 || ry >= Hh[i]) continue;
                for (let x = ix0; x <= ix1; x++) { const rx = x - minX[i]; if (rx >= 0 && rx < W[i]) out[(y - iy0) * w + x - ix0] = buf[ry * W[i] + rx]; }
              }
            }
            ctx.putImageData(img, slot[0] + ix0 - tile.x0, slot[1] + iy0 - tile.y0);
            if (nb) boxes.set(z, old ? [Math.min(old[0], nb[0]), Math.min(old[1], nb[1]), Math.max(old[2], nb[2]), Math.max(old[3], nb[3])] : nb);
          }
        };
        paste('t', R.terrainBufs, R.tMinX, R.tMinY, R.tW, R.tH, newT);
        paste('g', R.grassBufs, R.gMinX, R.gMinY, R.gW, R.gH, newG);
      }
    }

    // Pixel de uma camada numa célula (testes/diagnóstico): calcula a região do bloco sem subir canvas
    function terrainPixel(z, mx, my, kind = 't') {
      const tx = Math.floor(mx / TILE), ty = Math.floor(my / TILE);
      const R = bakeRegion(tx * TILE, ty * TILE, Math.min(mw - 1, tx * TILE + TILE - 1), Math.min(mh - 1, ty * TILE + TILE - 1));
      const i = z - Z_MIN;
      const bufs = kind === 't' ? R.terrainBufs : R.grassBufs;
      const minX = kind === 't' ? R.tMinX : R.gMinX, minY = kind === 't' ? R.tMinY : R.gMinY, W = kind === 't' ? R.tW : R.gW, Hh = kind === 't' ? R.tH : R.gH;
      const buf = bufs[i];
      if (!buf) return 0;
      const x = mx - minX[i], y = my - minY[i];
      if (x < 0 || y < 0 || x >= W[i] || y >= Hh[i]) return 0;
      return buf[y * W[i] + x];
    }



