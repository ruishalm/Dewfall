    // =========================================================================
    // SOL NO TERRENO: sombra projetada + relevo iluminado, assados nas cores dos blocos.
    // Puro (roda na página e no Worker de blocos): lê hmap e os oclusores dos props (sunOccH/sunOccA) e devolve,
    // por célula, quanto o sol é barrado (0..100). O baker soma isso ao escurecimento da célula (shadowMask)
    // e usa a direção do sol para iluminar paredes e encostas. Sem sol (sun = null) o baker usa a luz fixa antiga.
    //   sun = { x, y, z, strength, key }  (posição do sol/lua no mundo; strength 0..1; key muda → blocos refeitos)
    // =========================================================================
    const sunOccH = new Int16Array(mw * mh).fill(-32768); // topo dos props que barram o sol (−32768 = nada)
    const sunOccA = new Uint8Array(mw * mh);              // quanto barram (255 = casa; copa de árvore deixa passar um pouco)
    const SUN_MARCH_MAX = 180;   // células: sombra mais longa considerada
    const SUN_CAST_PCT = 46;     // escurecimento da sombra projetada plena (mesma escala do shadowMask)
    const SUN_SLOPE_PCT = 26;    // escurecimento máximo de encosta de costas para o sol
    let sunOccTop = 0;           // maior altura de oclusor (terreno ou prop): para a marcha parar cedo

    // Quanto do sol chega em cada célula do retângulo: Uint8Array (0 = pleno sol, 100 = sombra cheia)
    function computeSunCast(x0, y0, x1, y1, sun) {
      const w = x1 - x0 + 1, h = y1 - y0 + 1;
      const out = new Uint8Array(w * h);
      if (!sun || sun.strength <= 0) return out;
      const top = Math.max(sunOccTop, typeof terrainZTop !== 'undefined' ? terrainZTop : TERRAIN_Z_MAX);
      for (let my = y0; my <= y1; my++) {
        const wy = (my - HALF_GRID + 0.5) * VOX;
        for (let mx = x0; mx <= x1; mx++) {
          const idx = my * mw + mx;
          const h0 = Math.max(hmap[idx], isWetMat(matMap[idx]) ? (matMap[idx] === MAT_SHALLOW ? -1 : -2) : -32768);
          const wx = (mx - HALF_GRID + 0.5) * VOX;
          const dx = sun.x - wx, dy = sun.y - wy, hd = Math.hypot(dx, dy);
          if (hd < 1e-6) continue;
          const tanE = (sun.z - h0) / hd;
          if (tanE <= 0) { out[(my - y0) * w + (mx - x0)] = 100; continue; } // astro abaixo do horizonte daqui
          const sx = (dx / hd), sy = (dy / hd);
          const maxD = Math.min(SUN_MARCH_MAX, Math.ceil((top - h0) / (tanE * VOX)) + 1);
          let block = 0;
          let fx = mx + 0.5, fy = my + 0.5;
          for (let d = 1; d <= maxD; d++) {
            fx += sx; fy += sy;
            const cx = fx | 0, cy = fy | 0;
            if (cx < 0 || cy < 0 || cx >= mw || cy >= mh) break;
            const ci = cy * mw + cx;
            const rayZ = h0 + 0.5 + d * VOX * tanE;
            const hT = hmap[ci];
            if (hT > rayZ) { block = Math.max(block, Math.min(1, (hT - rayZ) * 0.5 + 0.5)); if (block >= 1) break; }
            const hP = sunOccH[ci];
            if (hP > rayZ) {
              const a = sunOccA[ci] / 255;
              block = Math.max(block, a * Math.min(1, (hP - rayZ) * 0.5 + 0.5));
              if (block >= 1) break;
            }
          }
          if (block > 0) out[(my - y0) * w + (mx - x0)] = Math.round(block * 100);
        }
      }
      return out;
    }

    // Direção horizontal até o sol e tangente da altura, vistas da célula (o sol fica na borda do mapa)
    function sunDirAt(sun, mx, my, h) {
      const wx = (mx - HALF_GRID + 0.5) * VOX, wy = (my - HALF_GRID + 0.5) * VOX;
      const dx = sun.x - wx, dy = sun.y - wy, hd = Math.hypot(dx, dy) || 1;
      return { lx: dx / hd, ly: dy / hd, tanE: (sun.z - h) / hd };
    }

    // Escurece uma cor já empacotada (pontas de grama) em pct % com leve tom frio do céu
    function darkenPacked(col, pct) {
      if (pct <= 0) return col;
      const f = 1 - pct * 0.01;
      const cool = Math.min(1, pct / 50);
      const fr = f * (1 - 0.08 * cool);
      const fg = f * (1 - 0.02 * cool);
      const fb = f * (1 + 0.14 * cool);
      const bLift = 6 * cool;
      const a = col >>> 24;
      if (IS_LE) {
        const r = Math.min(255, Math.max(0, Math.round((col & 255) * fr)));
        const g = Math.min(255, Math.max(0, Math.round(((col >>> 8) & 255) * fg)));
        const b = Math.min(255, Math.max(0, Math.round(((col >>> 16) & 255) * fb + bLift)));
        return ((a << 24) | (b << 16) | (g << 8) | r) | 0;
      }
      const r = Math.min(255, Math.max(0, Math.round(((col >>> 24) & 255) * fr)));
      const g = Math.min(255, Math.max(0, Math.round(((col >>> 16) & 255) * fg)));
      const b = Math.min(255, Math.max(0, Math.round(((col >>> 8) & 255) * fb + bLift)));
      return ((r << 24) | (g << 16) | (b << 8) | (col & 255)) | 0;
    }

    // Sol com que os blocos estão sendo assados (a página atualiza por quadro; o Worker recebe junto do pedido)
    let BAKE_SUN = null;
    let sunShadeRev = 0; // muda quando terreno ou oclusores mudam: invalida a sombra guardada nos props

    // Algo mudou no retângulo (pincel, prop novo/quebrado): a sombra dele cai do lado oposto ao sol,
    // até SUN_MARCH_MAX células. Marca esses blocos para serem refeitos (continuam na tela até lá).
    function markSunShadowStale(x0, y0, x1, y1) {
      sunShadeRev++;
      if (typeof markTilesSunStale !== 'function') return;
      const sun = BAKE_SUN;
      let ex0 = x0, ey0 = y0, ex1 = x1, ey1 = y1;
      if (sun) {
        const cx = ((x0 + x1) / 2 - HALF_GRID) * VOX, cy = ((y0 + y1) / 2 - HALF_GRID) * VOX;
        const dx = cx - sun.x, dy = cy - sun.y, d = Math.hypot(dx, dy) || 1;
        const sx = Math.round((dx / d) * SUN_MARCH_MAX), sy = Math.round((dy / d) * SUN_MARCH_MAX);
        ex0 = Math.min(x0, x0 + sx); ex1 = Math.max(x1, x1 + sx);
        ey0 = Math.min(y0, y0 + sy); ey1 = Math.max(y1, y1 + sy);
      }
      markTilesSunStale(ex0, ey0, ex1, ey1);
    }

    // Quanto o sol é barrado num ponto do mundo (0..1), pulando `skip` unidades a partir dele
    // (a coluna do próprio objeto não faz sombra nele mesmo). Usado para escurecer props e personagens.
    function sunBlockAt(wx, wy, z, sun, skip = 0) {
      if (!sun || sun.strength <= 0) return 0;
      const dx = sun.x - wx, dy = sun.y - wy, hd = Math.hypot(dx, dy);
      if (hd < 1e-6) return 0;
      const tanE = (sun.z - z) / hd;
      if (tanE <= 0) return 1;
      const sx = dx / hd, sy = dy / hd;
      const top = Math.max(sunOccTop, typeof terrainZTop !== 'undefined' ? terrainZTop : TERRAIN_Z_MAX);
      const maxD = Math.min(SUN_MARCH_MAX * VOX, (top - z) / tanE + VOX);
      let block = 0;
      for (let d = Math.max(VOX, skip + VOX * 0.5); d <= maxD; d += VOX) {
        const px = wx + sx * d, py = wy + sy * d;
        const cx = Math.floor(px / VOX + HALF_GRID), cy = Math.floor(py / VOX + HALF_GRID);
        if (cx < 0 || cy < 0 || cx >= mw || cy >= mh) break;
        const ci = cy * mw + cx;
        const rayZ = z + d * tanE;
        if (hmap[ci] > rayZ) { block = Math.max(block, Math.min(1, (hmap[ci] - rayZ) * 0.5 + 0.5)); if (block >= 1) break; }
        if (sunOccH[ci] > rayZ) {
          block = Math.max(block, (sunOccA[ci] / 255) * Math.min(1, (sunOccH[ci] - rayZ) * 0.5 + 0.5));
          if (block >= 1) break;
        }
      }
      return block;
    }

    // Escurecimento (alpha 0..~0.46) de um objeto na sombra: âncora { x, y, z, r, h, prop? }.
    // Props parados guardam o resultado até o sol (chave), o terreno ou os oclusores mudarem.
    function objectSunShade(a) {
      const sun = BAKE_SUN;
      if (!sun) return 0;
      if (a.prop && a.prop._sunKey === sun.key && a.prop._sunRev === sunShadeRev) return a.prop._sunShade;
      // pula a própria coluna de oclusão do prop (caixa da casa, copa da árvore)
      const own = a.prop && typeof sunOccShapes !== 'undefined' ? sunOccShapes.get(a.prop) : null;
      const skip = Math.max(a.r * 0.8, own ? own.r + VOX : 0);
      const v = sunBlockAt(a.x, a.y, a.z + a.h * 0.35, sun, skip) * SUN_CAST_PCT * 0.01 * sun.strength;
      if (a.prop) { a.prop._sunKey = sun.key; a.prop._sunRev = sunShadeRev; a.prop._sunShade = v; }
      return v;
    }
