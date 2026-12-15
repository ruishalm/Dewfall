    // =========================================================================
    // ENGINE: MODELOS DE PROPS (pack voxel genérico embutido)
    // =========================================================================
    const PROPS_DATA = (window.__VOXEL_PACKS__ && window.__VOXEL_PACKS__.PROPS_DATA) ? window.__VOXEL_PACKS__.PROPS_DATA : __PROPS_PACK__;
    const propModels = {};
    for (const [key, entry] of Object.entries(PROPS_DATA)) {
      propModels[key] = buildSliceSheet(entry.slices, entry.palette);
    }

    // Coqueiro procedural adulto para o Oásis (23x23x30: tronco grosso curvado + cocos 2x2 + 6 frondes arqueadas)
    if (!propModels.coconut_palm && typeof buildSliceSheet === 'function') {
      const pw = 23, ph = 23, pz = 30;
      const pal = [null, '#6E472B', '#8C5B39', '#3E2414', '#276B33', '#3AA14A', '#5EC464'];
      const palmSlices = [];
      for (let z = 0; z < pz; z++) {
        const rows = [];
        for (let y = 0; y < ph; y++) rows.push(new Array(pw).fill(0));
        const t = z / 22;
        const leanX = Math.round(Math.sin(Math.min(1, t) * Math.PI * 0.6) * 3.2);
        const leanY = Math.round(Math.sin(Math.min(1, t) * Math.PI * 0.5) * 1.2);
        const cx = 10 + leanX;
        const cy = 11 + leanY;
        if (z <= 22) {
          const r = z < 3 ? 1.85 : (z < 8 ? 1.45 : 1.15);
          const trunkCol = (z % 3 === 0) ? 2 : 1;
          for (let y = 0; y < ph; y++) {
            for (let x = 0; x < pw; x++) {
              if (Math.hypot(x - cx, y - cy) <= r) rows[y][x] = trunkCol;
            }
          }
        }
        // Cacho de cocos 2x2 visível logo abaixo da copa
        if (z >= 19 && z <= 21) {
          for (const [ox, oy] of [[-1, 1], [1, 1], [0, -1]]) {
            for (let dy = 0; dy <= 1; dy++) {
              for (let dx = 0; dx <= 1; dx++) {
                const bx = cx + ox + dx, by = cy + oy + dy;
                if (bx >= 0 && bx < pw && by >= 0 && by < ph) rows[by][bx] = 3;
              }
            }
          }
        }
        // 6 frondes longas e arqueadas em leque aberto
        if (z >= 20) {
          const angles = [0.15, 1.2, 2.25, 3.3, 4.35, 5.4];
          for (let a = 0; a < angles.length; a++) {
            const ang = angles[a];
            const cosA = Math.cos(ang), sinA = Math.sin(ang);
            const perpX = -sinA, perpY = cosA;
            for (let s = 1.0; s <= 9.5; s += 0.5) {
              // Arco natural da folha de coqueiro: sobe até s=4.5, depois cai até s=9.5
              const archZ = 22.5 + Math.sin((s / 9.5) * Math.PI * 0.85) * 5.2 - (s > 5.0 ? (s - 5.0) * 0.95 : 0);
              if (Math.abs(z - archZ) <= 0.9) {
                const width = s < 7.0 ? 1.1 : 0.45;
                for (let w = -width; w <= width; w += 0.6) {
                  const fx = Math.round(cx + cosA * s + perpX * w);
                  const fy = Math.round(cy + sinA * s + perpY * w);
                  if (fx >= 0 && fx < pw && fy >= 0 && fy < ph) {
                    rows[fy][fx] = s > 7.2 ? 6 : (Math.abs(w) < 0.4 ? 4 : 5);
                  }
                }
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

    // Vaso d'água de terracota (ao lado da fogueira da cabana)
    if (!propModels.water_pot && typeof buildSliceSheet === 'function') {
      const w = 8, h = 8, zc = 9;
      const pal = [null, '#8C4A27', '#B36234', '#5E2F16', '#38BDF8', '#7DD3FC'];
      const slices = [];
      for (let z = 0; z < zc; z++) {
        const rows = [];
        for (let y = 0; y < h; y++) rows.push(new Array(w).fill(0));
        const r = z === 0 ? 1.8 : (z <= 5 ? 2.6 : (z <= 7 ? 1.9 : 2.3));
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const d = Math.hypot(x - 3.5, y - 3.5);
            if (d <= r) {
              if (z >= 6 && d <= r - 0.85) rows[y][x] = z === 7 ? 4 : (z === 8 ? 5 : 3);
              else rows[y][x] = ((x + z) % 3 === 0) ? 2 : 1;
            }
          }
        }
        slices.push(rows);
      }
      propModels.water_pot = buildSliceSheet(slices, pal);
    }

    // Barraquinha do Ferreiro (tenda de madeira + forja em brasa + bigorna)
    if (!propModels.stall_smith && typeof buildSliceSheet === 'function') {
      const w = 12, h = 12, zc = 12;
      const pal = [null, '#6E472B', '#A66E38', '#C89B54', '#57534E', '#334155', '#F97316', '#FACC15'];
      const slices = [];
      for (let z = 0; z < zc; z++) {
        const rows = [];
        for (let y = 0; y < h; y++) rows.push(new Array(w).fill(0));
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const post = (x === 1 || x === 10) && (y === 1 || y === 10);
            if (post && z <= 9) rows[y][x] = 1;
            if (z >= 9 && z <= 10 && x >= 1 && x <= 10 && y >= 1 && y <= 10) {
              const ridge = z === 10 ? (y >= 3 && y <= 8) : true;
              if (ridge) rows[y][x] = ((x + y) % 2 === 0) ? 2 : 3;
            }
            if (x >= 2 && x <= 5 && y >= 2 && y <= 5 && z <= 5) {
              if (z >= 2 && z <= 3 && x >= 3 && x <= 4 && y === 5) rows[y][x] = 6;
              else if (z === 2 && x >= 3 && x <= 4 && y >= 3 && y <= 4) rows[y][x] = 7;
              else rows[y][x] = 4;
            }
            if (x >= 7 && x <= 9 && y >= 7 && y <= 8 && z <= 3) {
              if (z === 1 && x === 7) continue;
              rows[y][x] = 5;
            }
          }
        }
        slices.push(rows);
      }
      propModels.stall_smith = buildSliceSheet(slices, pal);
    }

    // Barraquinha do Cozinheiro / Forno (forno de barro abobadado + balcão de pão + toldo)
    if (!propModels.stall_oven && typeof buildSliceSheet === 'function') {
      const w = 12, h = 12, zc = 12;
      const pal = [null, '#7C4D2B', '#C27D48', '#E5B87B', '#B45309', '#F59E0B', '#EF4444', '#D6D3D1'];
      const slices = [];
      for (let z = 0; z < zc; z++) {
        const rows = [];
        for (let y = 0; y < h; y++) rows.push(new Array(w).fill(0));
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const post = (x === 1 || x === 10) && (y === 1 || y === 10);
            if (post && z <= 9) rows[y][x] = 1;
            if (z >= 9 && z <= 10 && x >= 1 && x <= 10 && y >= 1 && y <= 10) {
              if (z === 9 || (y >= 3 && y <= 8)) rows[y][x] = (x % 2 === 0) ? 3 : 2;
            }
            const dOven = Math.hypot(x - 4, y - 4);
            const rOven = z <= 3 ? 2.6 : (z <= 5 ? 2.0 : 1.1);
            if (z <= 6 && dOven <= rOven) {
              if (y >= 5 && x >= 3 && x <= 5 && z >= 1 && z <= 3) rows[y][x] = z === 1 ? 6 : 5;
              else rows[y][x] = 2;
            }
            if (x >= 7 && x <= 10 && y >= 6 && y <= 9 && z <= 3) rows[y][x] = 1;
            if (z === 4 && ((x === 8 && y === 7) || (x === 9 && y === 8))) rows[y][x] = 4;
          }
        }
        slices.push(rows);
      }
      propModels.stall_oven = buildSliceSheet(slices, pal);
    }

    // Carvoaria (forno abobadado de tijolo escuro + chaminé + pilha de carvão)
    if (!propModels.stall_kiln && typeof buildSliceSheet === 'function') {
      const w = 12, h = 12, zc = 11;
      const pal = [null, '#44403C', '#57534E', '#292524', '#1C1917', '#EA580C', '#FACC15', '#78350F'];
      const slices = [];
      for (let z = 0; z < zc; z++) {
        const rows = [];
        for (let y = 0; y < h; y++) rows.push(new Array(w).fill(0));
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const d = Math.hypot(x - 5.2, y - 5.2);
            const r = z <= 2 ? 3.8 : (z <= 5 ? 3.2 : (z <= 7 ? 2.2 : 1.2));
            if (z <= 8 && d <= r) {
              if (z >= 7 && d <= 0.8) rows[y][x] = 4;
              else if (y >= 8 && x >= 4 && x <= 6 && z >= 1 && z <= 2) rows[y][x] = z === 1 ? 6 : 5;
              else rows[y][x] = ((x + y + z) % 3 === 0) ? 2 : 1;
            }
            if (z >= 9 && z <= 10 && d <= 1.2 && d >= 0.5) rows[y][x] = 3;
            if (x >= 8 && x <= 10 && y >= 8 && y <= 10 && z <= 2) {
              rows[y][x] = z === 0 ? 7 : 4;
            }
          }
        }
        slices.push(rows);
      }
      propModels.stall_kiln = buildSliceSheet(slices, pal);
    }

    // Banco de madeira comprido (~2 tiles) com ripas, braços e encosto visível para o Oásis e lotes sociais
    if (!propModels.bench_wood && typeof buildSliceSheet === 'function') {
      const w = 18, h = 9, zc = 8;
      const pal = [null, '#6E4226', '#94603C', '#3F3A36', '#B87D4B', '#422616'];
      const slices = [];
      for (let z = 0; z < zc; z++) {
        const rows = [];
        for (let y = 0; y < h; y++) rows.push(new Array(w).fill(0));
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const leg = (x === 2 || x === 3 || x === 14 || x === 15) && (y === 2 || y === 6);
            if (z <= 1 && leg) rows[y][x] = 3;
            // Assento largo com ripas
            if (z === 2 && y >= 2 && y <= 6 && x >= 1 && x <= 16) rows[y][x] = (x % 2 === 0) ? 1 : 2;
            if (z === 3 && y >= 2 && y <= 6 && x >= 1 && x <= 16) rows[y][x] = (y === 4) ? 5 : ((x % 3 === 0) ? 4 : 2);
            // Braços laterais
            if (z >= 4 && z <= 5 && (x === 1 || x === 2 || x === 15 || x === 16) && y >= 2 && y <= 5) {
              rows[y][x] = (z === 5) ? 4 : 1;
            }
            // Encosto bem definido atrás (y = 1..2)
            if (z >= 4 && z <= 7 && (y === 1 || y === 2) && x >= 2 && x <= 15) {
              if (z === 5 && x > 3 && x < 14 && x % 3 === 0) continue; // vão entre ripas
              rows[y][x] = (z === 7) ? 4 : ((x === 2 || x === 15) ? 5 : ((x % 2 === 0) ? 2 : 1));
            }
          }
        }
        slices.push(rows);
      }
      propModels.bench_wood = buildSliceSheet(slices, pal);
    }

    // Armazém Geral externo (casa de madeira/adobe maior + telhado duas águas + caixotes na frente)
    if (!propModels.warehouse_ext && typeof buildSliceSheet === 'function') {
      const w = 14, h = 14, zc = 14;
      const pal = [null, '#6E472B', '#A66E38', '#C89B54', '#78716C', '#D6D3D1', '#451A03', '#B45309'];
      const slices = [];
      for (let z = 0; z < zc; z++) {
        const rows = [];
        for (let y = 0; y < h; y++) rows.push(new Array(w).fill(0));
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const wall = x >= 2 && x <= 11 && y >= 2 && y <= 10 && z <= 7;
            if (wall) {
              const edge = x === 2 || x === 11 || y === 2 || y === 10;
              const door = y === 10 && x >= 6 && x <= 7 && z <= 4;
              if (door) rows[y][x] = 6;
              else if (z <= 1 && edge) rows[y][x] = 4;
              else if (edge) rows[y][x] = (x === 2 || x === 11) ? 1 : 5;
            }
            if (z >= 8 && z <= 12 && x >= 1 && x <= 12) {
              const inset = z - 8;
              if (y >= 1 + inset && y <= 11 - inset) rows[y][x] = (z % 2 === 0) ? 2 : 3;
            }
            // Caixotes e barril na frente
            if (z <= 2 && ((x >= 3 && x <= 4 && y >= 11 && y <= 12) || (x >= 9 && x <= 10 && y >= 11 && y <= 12))) {
              rows[y][x] = 7;
            }
          }
        }
        slices.push(rows);
      }
      propModels.warehouse_ext = buildSliceSheet(slices, pal);
    }

    // Barraquinha do Pedreiro (bancada + blocos de pedra + toldo)
    if (!propModels.stall_mason && typeof buildSliceSheet === 'function') {
      const w = 12, h = 12, zc = 11;
      const pal = [null, '#6E472B', '#A66E38', '#78716C', '#A8A29E', '#D6D3D1'];
      const slices = [];
      for (let z = 0; z < zc; z++) {
        const rows = [];
        for (let y = 0; y < h; y++) rows.push(new Array(w).fill(0));
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            if ((x === 1 || x === 10) && (y === 1 || y === 10) && z <= 8) rows[y][x] = 1;
            if (z >= 8 && z <= 9 && x >= 1 && x <= 10 && y >= 2 && y <= 9) rows[y][x] = 2;
            if (x >= 2 && x <= 5 && y >= 2 && y <= 5 && z <= 3) rows[y][x] = (x + y + z) % 2 === 0 ? 4 : 3;
            if (x >= 7 && x <= 9 && y >= 6 && y <= 9 && z <= 2) rows[y][x] = 5;
          }
        }
        slices.push(rows);
      }
      propModels.stall_mason = buildSliceSheet(slices, pal);
    }

    // Barraquinha do Carpinteiro (bancada de madeira + tábuas empilhadas + toldo)
    if (!propModels.stall_carpenter && typeof buildSliceSheet === 'function') {
      const w = 12, h = 12, zc = 11;
      const pal = [null, '#6E472B', '#A66E38', '#D97706', '#FDE68A'];
      const slices = [];
      for (let z = 0; z < zc; z++) {
        const rows = [];
        for (let y = 0; y < h; y++) rows.push(new Array(w).fill(0));
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            if ((x === 1 || x === 10) && (y === 1 || y === 10) && z <= 8) rows[y][x] = 1;
            if (z >= 8 && z <= 9 && x >= 1 && x <= 10 && y >= 2 && y <= 9) rows[y][x] = (x % 2 === 0) ? 4 : 3;
            if (x >= 2 && x <= 6 && y >= 3 && y <= 5 && z <= 2) rows[y][x] = 2;
            if (x >= 7 && x <= 10 && y >= 7 && y <= 9 && z <= 3) rows[y][x] = (z % 2 === 0) ? 1 : 2;
          }
        }
        slices.push(rows);
      }
      propModels.stall_carpenter = buildSliceSheet(slices, pal);
    }

    // Pátio de Toras do Lenhador (pilha de troncos + cepo de corte)
    if (!propModels.lumber_yard && typeof buildSliceSheet === 'function') {
      const w = 12, h = 12, zc = 8;
      const pal = [null, '#6E472B', '#8C5B39', '#C89B54', '#94A3B8'];
      const slices = [];
      for (let z = 0; z < zc; z++) {
        const rows = [];
        for (let y = 0; y < h; y++) rows.push(new Array(w).fill(0));
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            if (x >= 2 && x <= 8 && y >= 2 && y <= 5 && z <= 3) {
              if (z === 3 && (y === 2 || y === 5)) continue;
              rows[y][x] = (x === 2 || x === 8) ? 3 : ((y % 2 === 0) ? 1 : 2);
            }
            if (x >= 7 && x <= 9 && y >= 7 && y <= 9 && z <= 2) rows[y][x] = (z === 2) ? 3 : 1;
            if (z === 3 && x === 8 && y === 8) rows[y][x] = 4;
          }
        }
        slices.push(rows);
      }
      propModels.lumber_yard = buildSliceSheet(slices, pal);
    }
