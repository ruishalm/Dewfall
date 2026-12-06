    // =========================================================================
    // ENGINE: MODELOS DE PROPS (pack voxel genérico embutido)
    // =========================================================================
    const PROPS_DATA = (window.__VOXEL_PACKS__ && window.__VOXEL_PACKS__.PROPS_DATA) ? window.__VOXEL_PACKS__.PROPS_DATA : __PROPS_PACK__;
    const propModels = {};
    for (const [key, entry] of Object.entries(PROPS_DATA)) {
      propModels[key] = buildSliceSheet(entry.slices, entry.palette);
    }

    // Coqueiro procedural para o Oásis (tronco curvo anelado + cocos + copa em leque)
    if (!propModels.coconut_palm && typeof buildSliceSheet === 'function') {
      const pw = 15, ph = 15, pz = 24;
      const pal = [null, '#6E472B', '#875938', '#3F2716', '#2D7A3A', '#3FA34D', '#62C368'];
      const palmSlices = [];
      for (let z = 0; z < pz; z++) {
        const rows = [];
        for (let y = 0; y < ph; y++) rows.push(new Array(pw).fill(0));
        const leanX = Math.round(Math.sin((z / pz) * Math.PI * 0.65) * 1.8);
        const cx = 7 + leanX;
        const cy = 7;
        if (z < 17) {
          const r = z < 2 ? 1.3 : 0.85;
          const trunkCol = (z % 3 === 0) ? 2 : 1;
          for (let y = 0; y < ph; y++) {
            for (let x = 0; x < pw; x++) {
              if (Math.hypot(x - cx, y - cy) <= r) rows[y][x] = trunkCol;
            }
          }
        }
        if (z === 15 || z === 16) {
          for (const [ox, oy] of [[-1, 1], [1, 1], [0, -1]]) {
            const bx = cx + ox, by = cy + oy;
            if (bx >= 0 && bx < pw && by >= 0 && by < ph) rows[by][bx] = 3;
          }
        }
        if (z >= 16) {
          const dz = z - 16;
          const reach = dz < 4 ? 2 + dz * 1.15 : Math.max(2, 6 - (dz - 4) * 0.9);
          const droop = dz >= 5;
          const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.72, 0.72], [-0.72, -0.72], [0.72, -0.72], [-0.72, 0.72]];
          for (let d = 0; d < dirs.length; d++) {
            const [dx, dy] = dirs[d];
            const startR = droop ? Math.max(1, reach - 2) : 0;
            for (let step = startR; step <= reach; step += 0.6) {
              const fx = Math.round(cx + dx * step);
              const fy = Math.round(cy + dy * step);
              if (fx >= 0 && fx < pw && fy >= 0 && fy < ph) {
                rows[fy][fx] = step > reach - 1.5 ? 6 : (dz >= 4 ? 5 : 4);
              }
            }
          }
        }
        palmSlices.push(rows);
      }
      propModels.coconut_palm = buildSliceSheet(palmSlices, pal);
    }

    // Caverninha / Pedreira procedural (arco rochoso + boca escura + vigas + pedras/carvão)
    if (!propModels.quarry_cave && typeof buildSliceSheet === 'function') {
      const qw = 14, qh = 14, qz = 13;
      const pal = [null, '#6E747E', '#8C929C', '#1A171C', '#7A502E', '#262930', '#A7AEB8'];
      const qSlices = [];
      for (let z = 0; z < qz; z++) {
        const rows = [];
        for (let y = 0; y < qh; y++) rows.push(new Array(qw).fill(0));
        for (let y = 2; y <= 11; y++) {
          for (let x = 2; x <= 11; x++) {
            const edge = x === 2 || x === 11 || y === 2;
            const archTop = z >= 8 && (Math.abs(x - 6.5) + (z - 8) > 5.2);
            if (archTop) continue;
            if (y >= 7 && x >= 4 && x <= 9 && z < 8) {
              if ((x === 4 || x === 9 || z === 7) && y >= 9) rows[y][x] = 4; // vigas de madeira
              else if (y <= 9) rows[y][x] = 3; // interior escuro da caverna
            } else if (y <= 9 || edge || z >= 7) {
              rows[y][x] = ((x + y + z) % 5 === 0) ? 2 : 1;
            }
          }
        }
        if (z <= 2) {
          rows[12][4] = 6; rows[12][5] = 6; rows[11][4] = 6; // monte de pedra
          rows[12][9] = 5; rows[12][10] = 5; // monte de carvão
        }
        qSlices.push(rows);
      }
      propModels.quarry_cave = buildSliceSheet(qSlices, pal);
    }
