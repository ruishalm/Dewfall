    // =========================================================================
    // ENGINE: PROPS — COLISÃO UNIFICADA (5 modos), FOLHAGEM, DESTRUTÍVEIS, COLETÁVEIS & ÁRVORES PROCEDURAIS
    // =========================================================================
    const PROP_COLLIDER_META = {
      pine_tree:       { mode: 'solid',    r: 7.5,  h: 72,  shadowR: 19 },
      sakura_oak:      { mode: 'solid',    r: 14.0, h: 102, shadowR: 36 },
      cozy_cabin:      { mode: 'box',      halfW: 35.0, halfD: 30.5, h: 80, shadowR: 42 },
      lighthouse:      { mode: 'solid',    r: 21.5, h: 126, shadowR: 30 },
      campfire:        { mode: 'solid',    r: 7.2,  h: 13,  shadowR: 9 },
      wood_sign:       { mode: 'solid',    r: 5.0,  h: 20 },
      ruin_pillar:     { mode: 'solid',    r: 11.0, h: 50,  shadowR: 16 },
      stone_lantern:   { mode: 'solid',    r: 8.0,  h: 36,  shadowR: 12 },
      beach_umbrella:  { mode: 'solid',    r: 3.8,  h: 42,  shadowR: 18 },
      wood_boat:       { mode: 'box',      halfW: 22.5, halfD: 12.8, h: 18, shadowR: 20 },
      bush_berry:      { mode: 'solid',    r: 6.8,  h: 13,  shadowR: 9 },
      sunflower:       { mode: 'solid',    r: 4.5,  h: 21 },
      pumpkin_patch:   { mode: 'solid',    r: 8.2,  h: 11 },
      mushroom_giant:  { mode: 'platform', r: 11.2, h: 22,  shadowR: 15 },
      boulder_large:   { mode: 'platform', r: 8.8,  h: 16,  shadowR: 12 },
      hay_bale:        { mode: 'platform', r: 9.6,  h: 14,  shadowR: 12 },
      tree_stump:      { mode: 'platform', r: 9.2,  h: 14,  shadowR: 12 },
      torii_gate:      { mode: 'arch',     offset: 24.5, r: 5.5, h: 80, shadowR: 26 },
      flower_tuft:     { mode: 'none' },
      grass_tuft_short:{ mode: 'none' },
      grass_tuft_tall: { mode: 'none' }
    };

    const FOLIAGE_META = {
      pine_tree:     { isFoliage: true, rigidity: 0.62, windScale: 3.2, pushRadius: 16, pushStrength: 3.5, leafColors: ['#2D6A4F', '#40916C', '#52B788'] },
      sakura_oak:    { isFoliage: true, rigidity: 0.58, windScale: 3.6, pushRadius: 24, pushStrength: 3.0, leafColors: ['#F9A8D4', '#F472B6', '#FBCFE8'] },
      bush_berry:    { isFoliage: true, rigidity: 0.25, windScale: 2.6, pushRadius: 14, pushStrength: 6.5, leafColors: ['#3A7D44', '#65B85B', '#EF4444'] },
      sunflower:     { isFoliage: true, rigidity: 0.18, windScale: 3.8, pushRadius: 12, pushStrength: 7.5, leafColors: ['#FACC15', '#EAB308', '#4D7C0F'] },
      flower_tuft:   { isFoliage: true, rigidity: 0.12, windScale: 2.4, pushRadius: 10, pushStrength: 6.0, leafColors: ['#FACC15', '#F472B6', '#FFFFFF'] },
      pumpkin_patch: { isFoliage: true, rigidity: 0.72, windScale: 1.0, pushRadius: 12, pushStrength: 2.5, leafColors: ['#EA580C', '#65B85B'] }
    };

    const TOOLS_META = {
      none:         { label: '✋ Mãos',     modelKey: null }, // o jogo pode trocar o rótulo
      tool_axe:     { label: '🪓 Machado',  modelKey: 'tool_axe' },
      tool_pickaxe: { label: '⛏️ Picareta', modelKey: 'tool_pickaxe' },
      tool_hoe:     { label: '🌾 Enxada',   modelKey: 'tool_hoe' }
    };
    const TOOL_ORDER = ['none', 'tool_axe', 'tool_pickaxe', 'tool_hoe'];

    const DESTRUCTIBLE_META = {
      pine_tree:     { mode: 'chop',    hp: 3, zCut: 8,  drops: 3, dropKey: 'wood_log',    bestTool: 'tool_axe',     colors: ['#2D6A4F', '#40916C', '#6B4226', '#8C5A37'] },
      sakura_oak:    { mode: 'chop',    hp: 4, zCut: 10, drops: 4, dropKey: 'wood_log',    bestTool: 'tool_axe',     colors: ['#F9A8D4', '#F472B6', '#FBCFE8', '#6B4226'] },
      ruin_pillar:   { mode: 'crumble', hp: 3, zCut: 9,  drops: 3, dropKey: 'stone_chunk', bestTool: 'tool_pickaxe', colors: ['#847F77', '#ADA79E', '#CFC9BE', '#68A352'] },
      boulder_large: { mode: 'crumble', hp: 3, zCut: 5,  drops: 3, dropKey: 'stone_chunk', bestTool: 'tool_pickaxe', colors: ['#5C5852', '#847F77', '#ADA79E'] },
      stone_lantern: { mode: 'crumble', hp: 2, zCut: 7,  drops: 2, dropKey: 'stone_chunk', bestTool: 'tool_pickaxe', colors: ['#847F77', '#FDE68A', '#CFC9BE'] },
      bush_berry:    { mode: 'trim',    hp: 2, drops: 0, bestTool: 'tool_hoe', colors: ['#3A7D44', '#65B85B', '#EF4444'] },
      sunflower:     { mode: 'trim',    hp: 1, drops: 0, bestTool: 'tool_hoe', colors: ['#FACC15', '#EAB308', '#4D7C0F'] },
      pumpkin_patch: { mode: 'trim',    hp: 2, drops: 0, bestTool: 'tool_hoe', colors: ['#EA580C', '#F97316', '#65B85B'] }
    };

    const props = [];
    const foliageProps = [];
    const propColliders = [];
    const platformColliders = [];
    const collectibles = []; // { id, modelKey, wx, wy, baseZ, collected, ...dados do jogo }
    const npcs = [];
    const toolPickups = [];
    const fallingBodies = [];
    const debrisDrops = [];
    const destructStats = {
      hits: 0,
      choppedCount: 0,
      crumbledCount: 0,
      trimmedCount: 0
    };

    function stampPropShadowAndClearGrass(wx, wy, shadowR, footprintR) {
      const rMax = Math.max(shadowR || 0, footprintR || 0);
      if (rMax <= 0) return;
      const x0 = Math.max(0, Math.floor((wx - rMax) / VOX + HALF_GRID));
      const x1 = Math.min(mw - 1, Math.ceil((wx + rMax) / VOX + HALF_GRID));
      const y0 = Math.max(0, Math.floor((wy - rMax) / VOX + HALF_GRID));
      const y1 = Math.min(mh - 1, Math.ceil((wy + rMax) / VOX + HALF_GRID));
      for (let my = y0; my <= y1; my++) {
        const gy = (my - HALF_GRID + 0.5) * VOX;
        for (let mx = x0; mx <= x1; mx++) {
          const gx = (mx - HALF_GRID + 0.5) * VOX;
          const d = Math.hypot(gx - wx, gy - wy);
          const idx = my * mw + mx;
          if (footprintR && d <= footprintR + 1.5) noGrassMask[idx] = 1;
          if (shadowR && d <= shadowR) {
            const strength = Math.round((1 - d / shadowR) * 42);
            if (strength > shadowMask[idx]) shadowMask[idx] = strength;
          }
        }
      }
    }

    // =========================================================================
    // 5B. GERADOR PROCEDURAL DE ÁRVORES (Troncos curvos, Galhos & Copas únicas)
    // =========================================================================
    function buildSliceSheetFromVoxels(vol, w, h, count, paletteHex) {
      const sheet = document.createElement('canvas');
      sheet.width = w * count;
      sheet.height = h;
      const sctx = sheet.getContext('2d');
      sctx.imageSmoothingEnabled = false;
      const img = sctx.createImageData(sheet.width, h);
      const buf = new Uint32Array(img.data.buffer);
      const isLE = (new Uint8Array(new Uint32Array([0x11223344]).buffer))[0] === 0x44;
      const palU32 = paletteHex.map(hex => {
        if (!hex || hex.startsWith('rgba')) return 0;
        const n = parseInt(hex.slice(1), 16);
        const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
        return isLE ? ((255 << 24) | (b << 16) | (g << 8) | r) : ((r << 24) | (g << 16) | (b << 8) | 255);
      });
      const stride = w * count;
      for (let z = 0; z < count; z++) {
        const sl = vol[z];
        const xOff = z * w;
        for (let y = 0; y < h; y++) {
          const dstRow = y * stride + xOff;
          const srcRow = y * w;
          for (let x = 0; x < w; x++) {
            const v = sl[srcRow + x];
            if (v > 0) buf[dstRow + x] = palU32[v];
          }
        }
      }
      sctx.putImageData(img, 0, 0);
      return { sheet, count, w, h };
    }

    function buildProceduralPineVariant(variantIdx) {
      const rng = mulberry32((WORLD_SEED ^ Math.imul(variantIdx + 1, 2654435761)) >>> 0);
      const w = 42, h = 42;
      // Arquétipos distintos: 0=cipreste esguio, 1=cedro largo, 2=pinheiro torto/inclinado, 3=pinheiro clássico em camadas
      const arch = variantIdx % 4;
      const count = arch === 0 ? (68 + Math.floor(rng() * 11)) : (arch === 1 ? (52 + Math.floor(rng() * 10)) : (56 + Math.floor(rng() * 18)));
      const palSets = [
        ['rgba(0,0,0,0)', '#3B2219', '#6B4226', '#8C5A38', '#143628', '#1B4332', '#2D6A4F', '#40916C', '#74C69D'],
        ['rgba(0,0,0,0)', '#3B2219', '#5E3A22', '#7D5132', '#123124', '#183D2D', '#255D44', '#378260', '#63B88D'],
        ['rgba(0,0,0,0)', '#3B2219', '#6E462A', '#94623E', '#193822', '#224A2E', '#357343', '#4D9B5A', '#83CC7E'],
        ['rgba(0,0,0,0)', '#3B2219', '#643E24', '#855635', '#13352D', '#1A443A', '#2B6C5E', '#3E9481', '#73C7B3']
      ];
      const palette = palSets[variantIdx % palSets.length];
      const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
      const cx0 = w * 0.5 - 0.5, cy0 = h * 0.5 - 0.5;
      const leanMag = arch === 2 ? 8.5 : 4.5;
      const leanAng = rng() * Math.PI * 2;
      const leanX = Math.cos(leanAng) * (2.0 + rng() * leanMag);
      const leanY = Math.sin(leanAng) * (2.0 + rng() * leanMag);
      const trunkTop = Math.floor(count * 0.80);

      // 1. Raízes + tronco curvo orgânico
      const numRoots = 3 + Math.floor(rng() * 3);
      const rootAngles = Array.from({ length: numRoots }, (_, i) => (i / numRoots) * Math.PI * 2 + (rng() - 0.5) * 0.6);
      for (let z = 0; z <= trunkTop; z++) {
        const tz = z / Math.max(1, trunkTop);
        const cx = cx0 + leanX * tz * tz;
        const cy = cy0 + leanY * tz * tz;
        const rad = z <= 3 ? (5.6 - z * 0.4) : (z <= 18 ? 4.0 : 2.8 * (1 - 0.45 * tz));
        const sl = vol[z];
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dx = x - cx, dy = y - cy;
            let hit = (dx * dx + dy * dy <= rad * rad);
            if (!hit && z <= 4) {
              const reach = (1 - z / 5) * 5.0;
              for (let r = 0; r < numRoots; r++) {
                const rx = cx0 + Math.cos(rootAngles[r]) * reach;
                const ry = cy0 + Math.sin(rootAngles[r]) * reach;
                if ((x - rx) * (x - rx) + (y - ry) * (y - ry) <= 4.5) { hit = true; break; }
              }
            }
            if (hit) {
              sl[y * w + x] = (dx + dy > 1.4) ? 3 : ((dx + dy < -1.4) ? 1 : 2);
            }
          }
        }
      }

      // 2. Galhos lenhosos expostos (mais longos nos pinheiros tortos/largos)
      const branchCount = 4 + Math.floor(rng() * 5);
      for (let b = 0; b < branchCount; b++) {
        const bz0 = Math.floor(count * (0.18 + rng() * 0.42));
        const tz = bz0 / Math.max(1, trunkTop);
        const bx0 = cx0 + leanX * tz * tz;
        const by0 = cy0 + leanY * tz * tz;
        const bAng = (b / branchCount) * Math.PI * 2 + (rng() - 0.5) * 0.8;
        const bLen = (arch === 1 || arch === 2) ? (8 + rng() * 7) : (5 + rng() * 5);
        const bLift = 1.5 + rng() * 4.5;
        for (let s = 0; s <= 12; s++) {
          const u = s / 12;
          const bx = bx0 + Math.cos(bAng) * bLen * u;
          const by = by0 + Math.sin(bAng) * bLen * u;
          const bz = Math.round(bz0 + bLift * u);
          if (bz < 0 || bz >= count) continue;
          const br = 1.7 * (1 - 0.45 * u);
          const sl = vol[bz];
          for (let yy = Math.max(0, Math.floor(by - br)); yy <= Math.min(h - 1, Math.ceil(by + br)); yy++) {
            for (let xx = Math.max(0, Math.floor(bx - br)); xx <= Math.min(w - 1, Math.ceil(bx + br)); xx++) {
              if ((xx - bx) * (xx - bx) + (yy - by) * (yy - by) <= br * br) {
                sl[yy * w + xx] = u > 0.5 ? 2 : 1;
              }
            }
          }
        }
      }

      // 3. Camadas de copa assimétricas por arquétipo (espaçadas para revelar tronco/galhos)
      const tierCount = arch === 0 ? 5 : (arch === 1 ? 2 : (3 + Math.floor(rng() * 3)));
      const lobeFreq = 3 + Math.floor(rng() * 5);
      const canopyStart = Math.floor(count * (arch === 1 ? 0.30 : 0.21));
      const canopySpan = count - 1 - canopyStart;
      const widthScale = arch === 0 ? 0.68 : (arch === 1 ? 1.15 : (0.85 + rng() * 0.25));
      for (let ti = 0; ti < tierCount; ti++) {
        const f0 = ti / tierCount;
        const gap = arch === 2 ? 0.96 : 1.12;
        const f1 = Math.min(1, (ti + gap) / tierCount);
        const zStart = canopyStart + Math.floor(f0 * canopySpan);
        const zEnd = Math.min(count - 1, canopyStart + Math.floor(f1 * canopySpan));
        const rBot = (16.5 - ti * (9.5 / Math.max(1, tierCount))) * widthScale;
        const rTop = ti === tierCount - 1 ? 0.7 : rBot * (0.28 + rng() * 0.16);
        const tierOffX = (rng() - 0.5) * (arch === 2 ? 5.2 : 3.2);
        const tierOffY = (rng() - 0.5) * (arch === 2 ? 5.2 : 3.2);
        const lobePhase = rng() * Math.PI * 2;
        const span = Math.max(1, zEnd - zStart);

        for (let z = zStart; z <= zEnd; z++) {
          const t = (z - zStart) / span;
          const tz = Math.min(1, z / Math.max(1, trunkTop));
          const cx = cx0 + leanX * tz * tz + tierOffX * (1 - t * 0.35);
          const cy = cy0 + leanY * tz * tz + tierOffY * (1 - t * 0.35);
          const baseR = rBot * (1 - t) + rTop * t;
          const sl = vol[z];
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const dx = x - cx, dy = y - cy;
              const dist = Math.hypot(dx, dy);
              const ang = Math.atan2(dy, dx);
              const wave = z >= count - 4 ? 0 : (2.2 * Math.cos(ang * lobeFreq + lobePhase) + 0.9 * Math.sin(ang * 2 - lobePhase));
              const effR = Math.max(0.7, baseR + wave * (1 - 0.60 * t));
              if (dist <= effR) {
                const isEdge = dist >= effR - 1.6;
                const isLit = (dx + dy) > 1.0;
                const isDeepUnder = (z <= zStart + 1) && (dist > effR * 0.50);
                let col;
                if (z >= count - 3) col = 8;
                else if (isDeepUnder) col = 4;
                else if (isEdge && isLit && t > 0.15) col = 8;
                else if (isEdge && (dx >= -1 || dy >= -1)) col = 7;
                else if (t < 0.30 && !isLit) col = 5;
                else if (t > 0.65 || isLit) col = (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & 3) === 0 ? 7 : 6;
                else col = (dx + dy >= -2.5) ? 6 : 5;
                sl[y * w + x] = col;
              }
            }
          }
        }
      }
      return buildSliceSheetFromVoxels(vol, w, h, count, palette);
    }

    function buildProceduralSakuraVariant(variantIdx) {
      const rng = mulberry32((WORLD_SEED ^ Math.imul(variantIdx + 17, 2246822519)) >>> 0);
      const w = 74, h = 74;
      const count = 94 + Math.floor(rng() * 14); // 94..107 fatias
      const palette = [
        'rgba(0,0,0,0)', '#3B2219', '#5C3A28', '#80533B',
        '#9D174D', '#DB2777', '#F472B6', '#F9A8D4', '#FCE7F3', '#FFFFFF'
      ];
      const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
      const cx0 = w * 0.5 - 0.5, cy0 = h * 0.5 - 0.5;
      const leanX = (rng() - 0.5) * 6.0;
      const leanY = (rng() - 0.5) * 6.0;
      const trunkTop = Math.floor(count * 0.44);

      // 1. Raízes & tronco retorcido
      const numRoots = 5 + Math.floor(rng() * 3);
      const rootAngs = Array.from({ length: numRoots }, (_, i) => (i / numRoots) * Math.PI * 2 + (rng() - 0.5) * 0.5);
      for (let z = 0; z <= trunkTop; z++) {
        const tz = z / Math.max(1, trunkTop);
        const cx = cx0 + leanX * tz * tz;
        const cy = cy0 + leanY * tz * tz;
        const trunkR = z <= 9 ? (10.5 - z * 0.35) : (7.4 - 1.5 * tz);
        const sl = vol[z];
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dx = x - cx, dy = y - cy;
            const ang = Math.atan2(dy, dx);
            const flute = 0.55 * Math.sin(ang * 7 + z * 0.12 + variantIdx);
            let hit = (dx * dx + dy * dy <= (trunkR + flute) * (trunkR + flute));
            if (!hit && z <= 8) {
              const reach = (1 - z / 9.5) * 14.5;
              for (let r = 0; r < numRoots; r++) {
                const rx = cx0 + Math.cos(rootAngs[r]) * reach;
                const ry = cy0 + Math.sin(rootAngs[r]) * reach;
                if ((x - rx) * (x - rx) + (y - ry) * (y - ry) <= 11.0) { hit = true; break; }
              }
            }
            if (hit) {
              sl[y * w + x] = (dx + dy > 2.5) ? 3 : ((dx + dy < -2.5) ? 1 : 2);
            }
          }
        }
      }

      // 2. Galhos principais + nuvens de florada nas pontas
      const lobes = [];
      const bCount = 7 + Math.floor(rng() * 4);
      for (let b = 0; b < bCount; b++) {
        const bAng = (b / bCount) * Math.PI * 2 + (rng() - 0.5) * 0.45;
        const bLen = 14 + rng() * 11;
        const bz0 = Math.floor(count * (0.28 + rng() * 0.12));
        const tz = bz0 / Math.max(1, trunkTop);
        const bx0 = cx0 + leanX * tz * tz;
        const by0 = cy0 + leanY * tz * tz;
        const bx1 = bx0 + Math.cos(bAng) * bLen;
        const by1 = by0 + Math.sin(bAng) * bLen;
        const bz1 = bz0 + 14 + rng() * 14;
        const rB = 3.2 + rng() * 1.2;

        for (let s = 0; s <= 20; s++) {
          const u = s / 20;
          const bx = bx0 + (bx1 - bx0) * u;
          const by = by0 + (by1 - by0) * u;
          const bz = bz0 + (bz1 - bz0) * u;
          const rad = rB * (1 - 0.42 * u);
          for (let zz = Math.max(0, Math.floor(bz - rad)); zz <= Math.min(count - 1, Math.ceil(bz + rad)); zz++) {
            const sl = vol[zz];
            for (let yy = Math.max(0, Math.floor(by - rad)); yy <= Math.min(h - 1, Math.ceil(by + rad)); yy++) {
              for (let xx = Math.max(0, Math.floor(bx - rad)); xx <= Math.min(w - 1, Math.ceil(bx + rad)); xx++) {
                if ((xx - bx) ** 2 + (yy - by) ** 2 + (zz - bz) ** 2 <= rad * rad) {
                  sl[yy * w + xx] = (zz > bz && yy >= by) ? 3 : (zz < bz - 0.5 ? 1 : 2);
                }
              }
            }
          }
        }
        const lr = 11 + rng() * 5.5;
        lobes.push([bx1, by1, bz1 + 7 + rng() * 6, lr, lr, lr * 0.95]);
      }
      // Cúpula central + sub-nuvens altas
      lobes.push([cx0 + leanX * 0.8, cy0 + leanY * 0.8, count * 0.68, 22, 22, 20]);
      lobes.push([cx0 + leanX * 0.9, cy0 + leanY * 0.9, count * 0.82, 16, 16, 14]);

      const zCanopyMin = Math.floor(count * 0.34);
      for (let z = zCanopyMin; z < count; z++) {
        const sl = vol[z];
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            let bestD = 999;
            for (let li = 0; li < lobes.length; li++) {
              const [lx, ly, lz, rx, ry, rz] = lobes[li];
              const d = ((x - lx) / rx) ** 2 + ((y - ly) / ry) ** 2 + ((z - lz) / rz) ** 2;
              if (d < bestD) bestD = d;
            }
            const ripple = 0.05 * Math.sin(x * 0.42 + variantIdx) * Math.cos(y * 0.42);
            if (bestD <= 1.0 + ripple) {
              if (z <= zCanopyMin + 8 && sl[y * w + x] >= 1 && sl[y * w + x] <= 3) continue;
              const hv = ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0;
              const light = (z - count * 0.55) * 0.032 + (y - cy0) * 0.015 + (x - cx0) * 0.015;
              let col;
              if (z <= zCanopyMin + 5 || (z < count * 0.52 && bestD > 0.85 && light < -0.1)) col = 4;
              else if (z >= count * 0.86 || (z >= count * 0.72 && light > 0.32)) {
                col = (hv % 6 === 0 || (z >= count - 6 && hv % 3 === 0)) ? 9 : ((hv % 3 === 0 || z >= count - 9) ? 8 : 7);
              } else if (light < -0.25) col = 5;
              else col = (hv % 14 === 0 && z >= count * 0.6) ? 9 : ((hv % 5 === 0) ? 8 : (light > 0.12 ? 7 : 6));
              sl[y * w + x] = col;
            }
          }
        }
      }
      return buildSliceSheetFromVoxels(vol, w, h, count, palette);
    }

    const pineTreeVariants = Array.from({ length: 10 }, (_, i) => buildProceduralPineVariant(i));
    const sakuraOakVariants = Array.from({ length: 4 }, (_, i) => buildProceduralSakuraVariant(i));

    function addProp(modelKey, wx, wy, options = {}) {
      const c = getCellAt(wx, wy);
      if (!c || c.isVoid || !propModels[modelKey]) return;
      const meta = PROP_COLLIDER_META[modelKey] || { mode: 'none' };

      if (!options.allowOnPath && !options.allowInWater && meta.mode !== 'none' && meta.mode !== 'arch') {
        if (c.mat === MAT_PATH || c.mat === MAT_BRIDGE || isWetMat(c.mat) || c.mat === MAT_LILYPAD || getBridgeAt(wx, wy, 2)) {
          return;
        }
      }

      const scale = options.scale || (
        (modelKey === 'pine_tree' || modelKey === 'sakura_oak')
          ? (0.90 + worldRand() * 0.22)
          : 1.0
      );
      const liftZ = options.liftZ !== undefined ? options.liftZ : c.h;
      const angle = options.angle !== undefined
        ? options.angle
        : ((modelKey === 'pine_tree' || modelKey === 'sakura_oak') ? (worldRand() * Math.PI * 2) : 0);
      const model = modelKey === 'pine_tree'
        ? pineTreeVariants[Math.floor(worldRand() * pineTreeVariants.length)]
        : (modelKey === 'sakura_oak'
          ? sakuraOakVariants[Math.floor(worldRand() * sakuraOakVariants.length)]
          : propModels[modelKey]);
      const baseZ = Math.round(liftZ);
      const topZ = baseZ + Math.ceil(model.count * scale);

      const item = {
        id: `${modelKey}_${props.length}`,
        modelKey,
        model,
        wx, wy,
        wz: liftZ,
        baseZ,
        topZ,
        selfAngle: angle,
        scale,
        isFire: modelKey === 'campfire' || modelKey === 'stone_lantern' || !!meta.isFire,
        isPlatform: meta.mode === 'platform',
        platTopZ: meta.mode === 'platform' ? liftZ + meta.h * scale : liftZ
      };
      if (options.data) Object.assign(item, options.data); // marcas do jogo (ex.: shatterOnCrumble, noWaterObstacle)
      const fMeta = FOLIAGE_META[modelKey];
      if (fMeta) {
        item.foliage = fMeta;
        item.bx = 0;
        item.by = 0;
        item.vx = 0;
        item.vy = 0;
        item.rustleCd = 0;
        foliageProps.push(item);
      }
      const dMeta = DESTRUCTIBLE_META[modelKey];
      if (dMeta) {
        item.destr = { ...dMeta, maxHp: dMeta.hp, hp: dMeta.hp, hitFlash: 0, chopped: false };
      }
      props.push(item);

      const footR = meta.mode === 'box'
        ? Math.max(meta.halfW, meta.halfD) * scale
        : (meta.r || 4) * scale;
      // só sombra de contato (a sombra do sol é assada no terreno pelos oclusores: 02e-sun-shade.js)
      stampPropShadowAndClearGrass(wx, wy, Math.min((meta.shadowR || 0) * scale, footR * 1.6), meta.mode !== 'none' ? footR : 0);

      if (meta.mode === 'solid') {
        const sc = {
          shape: 'circle', wx, wy,
          r: meta.r * scale, baseZ: liftZ, colH: meta.h * scale, modelKey,
          disabled: false
        };
        propColliders.push(sc);
        item.solidCollider = sc;
      } else if (meta.mode === 'box') {
        // caixa fora do centro do modelo (pegada real): desloca pelo ângulo do prop
        const ca = Math.cos(angle), sa = Math.sin(angle);
        const offX = (meta.offX || 0) * scale, offY = (meta.offY || 0) * scale;
        const sc = {
          shape: 'box', wx: wx + offX * ca - offY * sa, wy: wy + offX * sa + offY * ca,
          halfW: meta.halfW * scale, halfD: meta.halfD * scale,
          angle, baseZ: liftZ, colH: meta.h * scale, modelKey,
          disabled: false
        };
        propColliders.push(sc);
        item.solidCollider = sc;
      } else if (meta.mode === 'platform') {
        const pc = {
          wx, wy, r: meta.r * scale,
          baseZ: liftZ, topZ: liftZ + meta.h * scale, modelKey,
          disabled: false
        };
        platformColliders.push(pc);
        item.platCollider = pc;
      } else if (meta.mode === 'arch') {
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const off = meta.offset * scale;
        propColliders.push({
          shape: 'circle',
          wx: wx - off * cosA, wy: wy - off * sinA,
          r: meta.r * scale, baseZ: liftZ, colH: meta.h * scale, modelKey
        });
        propColliders.push({
          shape: 'circle',
          wx: wx + off * cosA, wy: wy + off * sinA,
          r: meta.r * scale, baseZ: liftZ, colH: meta.h * scale, modelKey
        });
      }
    }

    // Coletável flutuante girando (o jogo decide o que acontece ao coletar: evento 'collect')
    function addCollectible(modelKey, wx, wy, options = {}) {
      const br = getBridgeAt(wx, wy);
      const c = getCellAt(wx, wy);
      const baseH = br ? getBridgeDeckZ(br, wx, wy) : (c ? c.h : 0);
      const item = {
        id: `${modelKey}_${collectibles.length}`,
        modelKey,
        wx, wy,
        baseZ: baseH + (options.extraZ || 0),
        collected: false
      };
      if (options.data) Object.assign(item, options.data);
      collectibles.push(item);
      return item;
    }
