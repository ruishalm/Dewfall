// =========================================================================
// DEWFALL 3D ENGINE BRIDGE (shares top-level scope with 00..09 engine scripts)
// Maps 64x64 Dewfall simulation state into the 256x256 micro-voxel engine.
// =========================================================================
(function () {
  const CELL_SUB = 4;
  if (typeof player !== 'undefined') {
    player.scale = 0.48;
  }

  const baseMicroH = new Int16Array(mw * mh);
  const baseMicroMat = new Uint8Array(mw * mh);
  const baseMicroCover = new Uint8Array(mw * mh);
  const wadiMask = new Uint8Array(mw * mh);

  let cellSigs = null;
  let propSigs = null;
  let dirtyTerrainMask = null;
  const managedProps = new Map();
  const activeFireCells = [];
  let springRippleAccum = 0;
  let lastMinimapBakeMs = 0;
  let minimapDirty = false;
  let lastWorldSize = 64;
  let onHarvestPropCallback = null;
  let onPickupLogCallback = null;
  const hoverPreview = {
    active: false,
    gx: 0,
    gy: 0,
    tool: 'water',
    valid: true,
    windAngle: 1.1,
    network: null
  };

  function setOnHarvestProp(fn) {
    onHarvestPropCallback = typeof fn === 'function' ? fn : null;
  }

  function setOnPickupLog(fn) {
    onPickupLogCallback = typeof fn === 'function' ? fn : null;
  }

  function setHoverPreview(info) {
    if (!info || info.gx === undefined || info.gy === undefined) {
      hoverPreview.active = false;
      hoverPreview.network = null;
      return;
    }
    const maxCell = Math.max(0, lastWorldSize - 1);
    hoverPreview.active = true;
    hoverPreview.gx = clampInt(Math.floor(info.gx), 0, maxCell);
    hoverPreview.gy = clampInt(Math.floor(info.gy), 0, maxCell);
    if (typeof info.tool === 'string' && info.tool.length > 0) {
      hoverPreview.tool = info.tool;
    }
    hoverPreview.valid = info.valid !== false;
    if (Number.isFinite(info.windAngle)) {
      hoverPreview.windAngle = info.windAngle;
    }
    hoverPreview.network = info.network || null;
  }

  function clearHoverPreview() {
    hoverPreview.active = false;
    hoverPreview.network = null;
  }

  function getPlayerSimCell(simSize = 64) {
    const size = Number.isFinite(simSize) && simSize > 0 ? Math.floor(simSize) : lastWorldSize;
    const g = worldToGrid(player.x, player.y);
    return {
      gx: clampInt(Math.floor(g.mx / CELL_SUB), 0, size - 1),
      gy: clampInt(Math.floor(g.my / CELL_SUB), 0, size - 1)
    };
  }

  function clampInt(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function simCellToWorld(gx, gy) {
    return {
      wx: ((gx + 0.5) * CELL_SUB - HALF_GRID) * VOX,
      wy: ((gy + 0.5) * CELL_SUB - HALF_GRID) * VOX
    };
  }

  function isSimWater(matVal, waterVal) {
    return waterVal > 0.08;
  }

  function voxelHeightToSimH(avgH) {
    if (avgH <= 1.0) return -0.94;
    if (avgH <= 2.0) return -0.94 + (avgH - 1.0) * 0.12;
    if (avgH <= 3.0) return -0.82 + (avgH - 2.0) * 0.32;
    if (avgH <= 4.0) return -0.50 + (avgH - 3.0) * 0.12;
    if (avgH < 7.0) return -0.38 + ((avgH - 4.0) / 3.0) * (0.20833333333333334 - (-0.38));
    return Math.min(6.0, (avgH - 6) / 4.8);
  }

  function sculptOrganicValeSeco(simWorld) {
    const size = simWorld.size || 64;
    const wellX = simWorld.wellX !== undefined ? simWorld.wellX : Math.floor(size * 0.5);
    const wellY = simWorld.wellY !== undefined ? simWorld.wellY : Math.floor(size * 0.30);
    const springX = simWorld.springX !== undefined ? simWorld.springX : Math.floor(size * 0.5);
    const springY = simWorld.springY !== undefined ? simWorld.springY : Math.floor(size * 0.16);

    setWorldSeed(simWorld.seed);
    Object.assign(VOID_CFG, { border: 'island', fall: 'wall', water: 'fall', bg: 'sky' });

    hmap.fill(5);
    waterDepth.fill(0);
    matMap.fill(MAT_SAND);
    coverMap.fill(1);
    noGrassMask.fill(0);
    cliffMask.fill(0);
    shadowMask.fill(0);
    voidMask.fill(0);
    wadiMask.fill(0);

    const wellW = simCellToWorld(wellX, wellY);
    const springW = simCellToWorld(springX, springY);

    // Layer 1: Watershed Sloped Floor + Rolling Desert Dunes (all >= 7 so max waterTableH -0.05 never floods dunes)
    for (let my = 0; my < mh; my++) {
      const wy = (my - HALF_GRID + 0.5) * VOX;
      const row = my * mw;
      const nsSlope = (1 - (wy + 220) / 440) * 3.0;
      for (let mx = 0; mx < mw; mx++) {
        const wx = (mx - HALF_GRID + 0.5) * VOX;
        const ewBowl = Math.min(3.5, Math.abs(wx) / 68);
        hmap[row + mx] = clampInt(
          Math.round(7.5 + nsSlope + ewBowl + fbm2dFast(wx * 0.012, wy * 0.012) * 2.2 + valueNoise2d(wx * 0.032, wy * 0.032) * 1.0),
          7,
          16
        );
      }
    }

    // Layer 2: Multi-level Terraced Canyon Ridges, Overlook Mesa & Dunes
    pullRidge(
      [[-215, -45], [-195, -135], [-130, -195], [-40, -210]],
      52,
      [22, 30, 36, 32],
      { warpAmp: 18, smoothK: 6, ridgeAmp: 0.28, terraceStep: 8, terraceStrength: 0.45, mat: MAT_STONE }
    );
    pullRidge(
      [[42, -208], [135, -190], [202, -125], [218, -30]],
      50,
      [30, 36, 28, 20],
      { warpAmp: 16, smoothK: 6, ridgeAmp: 0.26, terraceStep: 8, terraceStrength: 0.45, mat: MAT_STONE }
    );

    pullPlateau(-165, 58, 52, 42, 16, 16, 0.14, false, MAT_STONE);
    paintRampPath(-122, 46, 16, -78, 32, 7, 14, MAT_PATH);

    pullRidge(
      [[-185, 130], [-110, 195], [-20, 212]],
      40,
      [18, 22, 16],
      { warpAmp: 14, smoothK: 5, ridgeAmp: 0.22, terraceStep: 7, terraceStrength: 0.40, mat: MAT_STONE }
    );
    pullRidge(
      [[180, 125], [115, 195], [40, 205]],
      36,
      [16, 20, 14],
      { warpAmp: 14, smoothK: 5, ridgeAmp: 0.20, terraceStep: 7, terraceStrength: 0.40, mat: MAT_STONE }
    );

    // 4 rolling sunlit dunes across the middle/south basin
    pullHill(-76, -12, 54, 8.5, 1.3, 0.20, MAT_SAND, null, false);
    pullHill(108, -28, 48, 8.0, 1.3, 0.20, MAT_SAND, null, false);
    pullHill(-62, 115, 58, 9.0, 1.3, 0.20, MAT_SAND, null, false);
    pullHill(92, 138, 44, 7.5, 1.3, 0.20, MAT_SAND, null, false);

    // Layer 3: Beaten Caravan Dirt Trail + Natural Thermal & Hydraulic Erosion on Ridges/Dunes
    paintOrganicPath(
      [[155, 115], [78, 58], [wellW.wx - 10, wellW.wy + 16], [springW.wx - 10, springW.wy + 16]],
      7.5,
      MAT_PATH
    );

    thermalAndHydraulicErosion(4, 180);

    for (let idx = 0; idx < mw * mh; idx++) {
      if (hmap[idx] < 7) hmap[idx] = 7;
    }

    // Layer 4: Corner-to-Corner Wadi Riverbed with 4 Deep Pools (h=1..2) & Alternating Riffles (h=3..4)
    const wadiPts = [
      [springW.wx - 10, -248],
      [springW.wx, springW.wy],
      [springW.wx + 18, (springW.wy + wellW.wy) * 0.5],
      [wellW.wx + 24, wellW.wy + 4],
      [wellW.wx + 8, wellW.wy + 72],
      [-16, 68],
      [16, 152],
      [12, 248]
    ];
    const segLens = [];
    const cumLens = [0];
    let totalWadiLen = 0;
    let wMinX = Infinity, wMaxX = -Infinity, wMinY = Infinity, wMaxY = -Infinity;
    for (let k = 0; k < wadiPts.length; k++) {
      const [px, py] = wadiPts[k];
      if (px < wMinX) wMinX = px;
      if (px > wMaxX) wMaxX = px;
      if (py < wMinY) wMinY = py;
      if (py > wMaxY) wMaxY = py;
      if (k < wadiPts.length - 1) {
        const slen = Math.hypot(wadiPts[k + 1][0] - px, wadiPts[k + 1][1] - py) || 1;
        segLens.push(slen);
        totalWadiLen += slen;
        cumLens.push(totalWadiLen);
      }
    }
    const poolCenters = [0.22, 0.43, 0.64, 0.84];
    const wPad = 24;
    const wx0 = Math.max(0, Math.floor((wMinX - wPad) / VOX + HALF_GRID));
    const wx1 = Math.min(mw - 1, Math.ceil((wMaxX + wPad) / VOX + HALF_GRID));
    const wy0 = Math.max(0, Math.floor((wMinY - wPad) / VOX + HALF_GRID));
    const wy1 = Math.min(mh - 1, Math.ceil((wMaxY + wPad) / VOX + HALF_GRID));

    for (let my = wy0; my <= wy1; my++) {
      const wy = (my - HALF_GRID + 0.5) * VOX;
      const row = my * mw;
      for (let mx = wx0; mx <= wx1; mx++) {
        const wx = (mx - HALF_GRID + 0.5) * VOX;
        let minDSq = Infinity;
        let bestS = 0;
        let bestT = 0;
        for (let s = 0; s < wadiPts.length - 1; s++) {
          const ax = wadiPts[s][0], ay = wadiPts[s][1];
          const vx = wadiPts[s + 1][0] - ax, vy = wadiPts[s + 1][1] - ay;
          const lenSq = vx * vx + vy * vy || 1;
          const t = Math.max(0, Math.min(1, ((wx - ax) * vx + (wy - ay) * vy) / lenSq));
          const cx = ax + vx * t - wx, cy = ay + vy * t - wy;
          const dSq = cx * cx + cy * cy;
          if (dSq < minDSq) {
            minDSq = dSq;
            bestS = s;
            bestT = t;
          }
        }
        if (minDSq > 18 * 18) continue;
        const idx = row + mx;
        wadiMask[idx] = 1;
        const sProgress = (cumLens[bestS] + bestT * segLens[bestS]) / Math.max(1, totalWadiLen);
        let poolBlend = 0;
        for (let k = 0; k < poolCenters.length; k++) {
          const uPool = (sProgress - poolCenters[k]) / 0.058;
          const w = Math.exp(-uPool * uPool);
          if (w > poolBlend) poolBlend = w;
        }
        const microVar = fbm2dFast(wx * 0.04, wy * 0.04) * 0.35;
        const riffleH = 3.6 + microVar;
        const poolH = 1.4 + microVar;
        const coreH = clampInt(Math.round(riffleH + (poolH - riffleH) * poolBlend), 1, 4);

        const d = Math.sqrt(minDSq);
        const wobble = fbm2dFast(wx * 0.024 + 3.7, wy * 0.024 - 5.1) * 2.5;
        const effD = d + wobble;
        const coreHalfW = 9.0;
        if (effD <= coreHalfW) {
          const rimH = poolBlend > 0.45 ? clampInt(coreH + (coreH === 1 ? 1 : 0), 1, 2) : clampInt(coreH, 3, 4);
          const bankH = effD <= coreHalfW * 0.65 ? coreH : rimH;
          if (hmap[idx] > bankH) hmap[idx] = bankH;
          matMap[idx] = MAT_SAND;
          cliffMask[idx] = 0;
        } else if (effD <= 18) {
          const t = (effD - coreHalfW) / (18 - coreHalfW);
          const s = t * t * (3 - 2 * t);
          const rimStart = poolBlend > 0.45 ? 2 : 4;
          const targetH = Math.round(rimStart * (1 - s) + Math.max(7, hmap[idx]) * s);
          if (targetH < hmap[idx]) hmap[idx] = targetH;
          if (hmap[idx] < 10 && matMap[idx] === MAT_STONE) matMap[idx] = MAT_SAND;
          cliffMask[idx] = 0;
        }
      }
    }

    // Layer 6: Spring Alcove & Well Clearing
    const spPad = 18;
    const spX0 = Math.max(0, Math.floor((springW.wx - spPad) / VOX + HALF_GRID));
    const spX1 = Math.min(mw - 1, Math.ceil((springW.wx + spPad) / VOX + HALF_GRID));
    const spY0 = Math.max(0, Math.floor((springW.wy - spPad) / VOX + HALF_GRID));
    const spY1 = Math.min(mh - 1, Math.ceil((springW.wy + spPad) / VOX + HALF_GRID));
    for (let my = spY0; my <= spY1; my++) {
      const wy = (my - HALF_GRID + 0.5) * VOX;
      const row = my * mw;
      for (let mx = spX0; mx <= spX1; mx++) {
        const wx = (mx - HALF_GRID + 0.5) * VOX;
        const r = Math.hypot(wx - springW.wx, wy - springW.wy);
        if (r > 18) continue;
        const idx = row + mx;
        cliffMask[idx] = 0;
        if (r <= 12) {
          const targetH = clampInt(Math.round(4 + (r / 12) * 2), 4, 6);
          if (hmap[idx] > targetH) hmap[idx] = targetH;
          if (r <= 10 && matMap[idx] === MAT_STONE) matMap[idx] = MAT_SAND;
        } else {
          const t = (r - 12) / 6;
          const s = t * t * (3 - 2 * t);
          const capH = Math.round(6 + s * 6);
          if (hmap[idx] > capH) hmap[idx] = capH;
        }
      }
    }

    const wlPad = 13;
    const wlX0 = Math.max(0, Math.floor((wellW.wx - wlPad) / VOX + HALF_GRID));
    const wlX1 = Math.min(mw - 1, Math.ceil((wellW.wx + wlPad) / VOX + HALF_GRID));
    const wlY0 = Math.max(0, Math.floor((wellW.wy - wlPad) / VOX + HALF_GRID));
    const wlY1 = Math.min(mh - 1, Math.ceil((wellW.wy + wlPad) / VOX + HALF_GRID));
    for (let my = wlY0; my <= wlY1; my++) {
      const wy = (my - HALF_GRID + 0.5) * VOX;
      const row = my * mw;
      for (let mx = wlX0; mx <= wlX1; mx++) {
        const wx = (mx - HALF_GRID + 0.5) * VOX;
        const r = Math.hypot(wx - wellW.wx, wy - wellW.wy);
        if (r > 13) continue;
        const idx = row + mx;
        const t = Math.max(0, Math.min(1, (r - 7) / 6));
        const blend = 1 - t * t * (3 - 2 * t);
        hmap[idx] = clampInt(Math.round(hmap[idx] * (1 - blend) + 7 * blend), 7, TERRAIN_Z_MAX - 1);
        cliffMask[idx] = 0;
      }
    }

    // Layer 7: Organic Floating Canyon Island Perimeter (voidMask) & Rocky Cliff Classification
    for (let my = 0; my < mh; my++) {
      const wy = (my - HALF_GRID + 0.5) * VOX;
      const row = my * mw;
      for (let mx = 0; mx < mw; mx++) {
        const wx = (mx - HALF_GRID + 0.5) * VOX;
        const idx = row + mx;
        const wp = warp2d(wx, wy, 0.011, 22);
        const rNorm = Math.hypot(wp.x / 236, wp.y / 232);
        if (rNorm > 1.0 || mx < 3 || my < 3 || mx >= mw - 3 || my >= mh - 3) {
          voidMask[idx] = 1;
          hmap[idx] = VOID_FLOOR_Z;
          matMap[idx] = MAT_STONE;
          coverMap[idx] = 1;
          noGrassMask[idx] = 1;
          cliffMask[idx] = 0;
        }
      }
    }

    for (let my = 1; my < mh - 1; my++) {
      const row = my * mw;
      for (let mx = 1; mx < mw - 1; mx++) {
        const idx = row + mx;
        if (voidMask[idx]) continue;
        const ch = hmap[idx];
        let maxDiff = 0;
        if (!voidMask[idx - 1]) maxDiff = Math.max(maxDiff, Math.abs(ch - hmap[idx - 1]));
        if (!voidMask[idx + 1]) maxDiff = Math.max(maxDiff, Math.abs(ch - hmap[idx + 1]));
        if (!voidMask[idx - mw]) maxDiff = Math.max(maxDiff, Math.abs(ch - hmap[idx - mw]));
        if (!voidMask[idx + mw]) maxDiff = Math.max(maxDiff, Math.abs(ch - hmap[idx + mw]));
        if (wadiMask[idx] === 1 && ch <= 8) continue;
        if (ch >= 16 || (ch >= 11 && maxDiff >= 3)) {
          matMap[idx] = MAT_STONE;
          cliffMask[idx] = 1;
          noGrassMask[idx] = 1;
        }
      }
    }

    // Layer 8: Pebbles & Dry Desert Brush (coverMap)
    for (let my = 0; my < mh; my++) {
      const wy = (my - HALF_GRID + 0.5) * VOX;
      const row = my * mw;
      for (let mx = 0; mx < mw; mx++) {
        const idx = row + mx;
        if (voidMask[idx]) continue;
        const m = matMap[idx];
        if (m === MAT_PATH) {
          coverMap[idx] = 1;
          noGrassMask[idx] = 1;
          continue;
        }
        if (m === MAT_STONE) {
          coverMap[idx] = 1;
          continue;
        }

        const wx = (mx - HALF_GRID + 0.5) * VOX;
        let nearTrail = false;
        if (
          (mx > 0 && matMap[idx - 1] === MAT_PATH) ||
          (mx < mw - 1 && matMap[idx + 1] === MAT_PATH) ||
          (my > 0 && matMap[idx - mw] === MAT_PATH) ||
          (my < mh - 1 && matMap[idx + mw] === MAT_PATH) ||
          (mx > 1 && matMap[idx - 2] === MAT_PATH) ||
          (mx < mw - 2 && matMap[idx + 2] === MAT_PATH) ||
          (my > 1 && matMap[idx - 2 * mw] === MAT_PATH) ||
          (my < mh - 2 && matMap[idx + 2 * mw] === MAT_PATH)
        ) {
          nearTrail = true;
        }

        const nearFeature = wadiMask[idx] === 1 || (hmap[idx] >= 10 && hmap[idx] <= 15) || nearTrail;
        if (nearFeature && hash2i(mx, my) < 0.20) {
          coverMap[idx] = 6;
        } else if (m === MAT_SAND) {
          if (hash2i(mx + 41, my + 73) < 0.07) {
            coverMap[idx] = 6;
          } else if (fbm2dFast(wx * 0.045 + 7.3, wy * 0.045 - 3.1) > 0.20 && hash2i(mx + 19, my + 97) < 0.35) {
            coverMap[idx] = 4;
          } else {
            coverMap[idx] = 1;
          }
        }
        noGrassMask[idx] = 0;
      }
    }

    baseMicroH.set(hmap);
    baseMicroMat.set(matMap);
    baseMicroCover.set(coverMap);
  }

  function syncSculptToSimWorld(simWorld) {
    if (!simWorld || simWorld._sculptSynced) return;
    const size = simWorld.size;
    const wellX = simWorld.wellX !== undefined ? simWorld.wellX : Math.floor(size * 0.5);
    const wellY = simWorld.wellY !== undefined ? simWorld.wellY : Math.floor(size * 0.30);
    const springX = simWorld.springX !== undefined ? simWorld.springX : Math.floor(size * 0.5);
    const springY = simWorld.springY !== undefined ? simWorld.springY : Math.floor(size * 0.16);

    if (!simWorld.outflowMask || simWorld.outflowMask.length !== size * size) {
      simWorld.outflowMask = new Uint8Array(size * size);
    }
    simWorld.outflowMask.fill(0);

    if (!simWorld.pathMask || simWorld.pathMask.length !== size * size) {
      simWorld.pathMask = new Uint8Array(size * size);
    }
    simWorld.pathMask.fill(0);

    const isFreshWorld = !simWorld.simTime && !simWorld._stepCount;
    const wt = Number.isFinite(simWorld.waterTableH) ? simWorld.waterTableH : -0.771;

    for (let gy = 0; gy < size; gy++) {
      const baseMy = gy * CELL_SUB;
      for (let gx = 0; gx < size; gx++) {
        const i = gy * size + gx;
        const baseMx = gx * CELL_SUB;

        let sumH = 0;
        let nonVoidCount = 0;
        let voidCount = 0;
        let rockCliffCount = 0;
        let wadiCount = 0;
        let pathCount = 0;
        let touchesVoid = false;

        for (let dy = 0; dy < CELL_SUB; dy++) {
          const my = baseMy + dy;
          if (my < 0 || my >= mh) continue;
          const rowOff = my * mw;
          for (let dx = 0; dx < CELL_SUB; dx++) {
            const mx = baseMx + dx;
            if (mx < 0 || mx >= mw) continue;
            const mIdx = rowOff + mx;
            if (voidMask[mIdx] === 1) {
              voidCount++;
            } else {
              nonVoidCount++;
              sumH += baseMicroH[mIdx];
              if (baseMicroMat[mIdx] === MAT_PATH) pathCount++;
              if (wadiMask[mIdx] === 1) wadiCount++;
              if (cliffMask[mIdx] === 1 || (baseMicroMat[mIdx] === MAT_STONE && baseMicroH[mIdx] >= 16)) {
                rockCliffCount++;
              }
              if (
                mx === 0 || mx === mw - 1 || my === 0 || my === mh - 1 ||
                voidMask[mIdx - 1] === 1 || voidMask[mIdx + 1] === 1 ||
                voidMask[mIdx - mw] === 1 || voidMask[mIdx + mw] === 1
              ) {
                touchesVoid = true;
              }
            }
          }
        }

        simWorld.pathMask[i] = (pathCount >= 4 || (nonVoidCount > 0 && pathCount * 2 > nonVoidCount)) ? 1 : 0;

        const isWell = gx === wellX && gy === wellY;
        const isTrickle = gx === wellX + 1 && gy === wellY;
        const isSpringCore = simWorld.springAwakened && Math.hypot(gx - springX, gy - springY) <= 2.1;
        const inSpringAlcove = Math.hypot(gx - springX, gy - springY) <= 2.2;
        const avgH = nonVoidCount > 0 ? sumH / nonVoidCount : 6.0;
        const inOutflowGorge = nonVoidCount > 0 && (touchesVoid || gy >= size - 3) && avgH <= 6.5;
        const isWadiPass = wadiCount >= 4 && voidCount < 12;
        const isProtectedOpen = isWell || isTrickle || inSpringAlcove || inOutflowGorge || isWadiPass;

        if (!isProtectedOpen && (voidCount >= 8 || rockCliffCount >= 10)) {
          simWorld.mat[i] = 0;
          if (nonVoidCount === 0) {
            simWorld.baseHmap[i] = 6.0;
            simWorld.hmap[i] = 6.0;
            continue;
          }
        } else if (simWorld.mat[i] === 0) {
          simWorld.mat[i] = 1;
        }

        if (inOutflowGorge) {
          simWorld.outflowMask[i] = 1;
        }

        if (isWell || isTrickle || isSpringCore) {
          continue;
        }

        if (nonVoidCount > 0) {
          const oldDelta = simWorld.hmap[i] - (simWorld.baseHmap ? simWorld.baseHmap[i] : simWorld.hmap[i]);
          const nextBaseH = voxelHeightToSimH(avgH);
          if (simWorld.baseHmap) simWorld.baseHmap[i] = nextBaseH;
          simWorld.hmap[i] = nextBaseH + oldDelta;

          if (isFreshWorld) {
            if (simWorld.mat[i] !== 0 && simWorld.hmap[i] < wt) {
              const depth = Math.min(0.85, (wt - simWorld.hmap[i]) + 0.06);
              if (depth > simWorld.water[i]) {
                simWorld.water[i] = depth;
                simWorld.moisture[i] = Math.max(simWorld.moisture[i], Math.min(1, 0.72 + depth * 0.35));
                if (depth > 0.12) simWorld.mat[i] = 5;
              }
            } else if (simWorld.hmap[i] >= 0.05 && simWorld.water[i] > 0) {
              simWorld.water[i] = 0;
              if (simWorld.mat[i] === 5) {
                simWorld.mat[i] = simWorld.moisture[i] > 0.18 ? 2 : 1;
              }
            }
          }
        }
      }
    }

    simWorld._sculptSynced = true;
  }

  function writeSimCellToGrid(simWorld, gx, gy) {
    const size = simWorld.size;
    if (gx < 0 || gy < 0 || gx >= size || gy >= size) return;
    const i = gy * size + gx;
    const simH = simWorld.hmap[i];
    const simBaseH = simWorld.baseHmap ? simWorld.baseHmap[i] : simH;
    const simW = simWorld.water[i];
    const simVeg = simWorld.veg[i];
    const simDryFuel = simWorld.dryFuel[i];
    const simMat = simWorld.mat[i];
    const st = simWorld.struct ? simWorld.struct[i] : 0;
    const fl = simWorld.flora ? simWorld.flora[i] : 0;

    const deltaZ = Math.round(((simH - simBaseH) || 0) * 4.8);
    const wetCell = isSimWater(simMat, simW);

    const baseMx = gx * CELL_SUB;
    const baseMy = gy * CELL_SUB;

    for (let dy = 0; dy < CELL_SUB; dy++) {
      const my = baseMy + dy;
      if (my < 0 || my >= mh) continue;
      const rowOff = my * mw;
      for (let dx = 0; dx < CELL_SUB; dx++) {
        const mx = baseMx + dx;
        if (mx < 0 || mx >= mw) continue;
        const mIdx = rowOff + mx;

        if (voidMask[mIdx] === 1) continue;

        const bH = baseMicroH[mIdx];
        const bMat = baseMicroMat[mIdx];
        const bCov = baseMicroCover[mIdx];

        if (st === 7) {
          hmap[mIdx] = clampInt(bH + deltaZ, -2, TERRAIN_Z_MAX - 1);
          matMap[mIdx] = MAT_STONE;
          cliffMask[mIdx] = 0;
          coverMap[mIdx] = 1;
          noGrassMask[mIdx] = 1;
          waterDepth[mIdx] = 0;
        } else if (bMat === MAT_STONE && bH >= 16) {
          const h = clampInt(bH + deltaZ, Z_MIN, TERRAIN_Z_MAX - 1);
          hmap[mIdx] = h;
          matMap[mIdx] = MAT_STONE;
          cliffMask[mIdx] = h >= 14 ? 1 : 0;
          coverMap[mIdx] = 1;
          noGrassMask[mIdx] = 1;
          waterDepth[mIdx] = 0;
        } else if (wetCell) {
          const isDeepWater = simW > 0.35;
          const surfLift = isDeepWater
            ? Math.round(simW * 2.2)
            : Math.max(0, Math.round((simW - 0.08) * 2.5));
          const surfZ = Math.max(-2, bH + Math.min(0, deltaZ) + surfLift);
          const wd = isDeepWater
            ? Math.max(3, Math.min(12, Math.round(simW * 6 + 2)))
            : Math.max(1, Math.min(4, Math.round(simW * 6 + 1)));
          hmap[mIdx] = surfZ;
          waterDepth[mIdx] = wd;
          matMap[mIdx] = isDeepWater ? MAT_WATER : MAT_SHALLOW;
          cliffMask[mIdx] = 0;
          coverMap[mIdx] = 1;
          noGrassMask[mIdx] = 1;
        } else {
          hmap[mIdx] = clampInt(bH + deltaZ, -2, TERRAIN_Z_MAX - 1);
          waterDepth[mIdx] = 0;

          if (simMat === 4) {
            matMap[mIdx] = MAT_STONE;
            coverMap[mIdx] = 1;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (fl === 4) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 1;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (fl === 3 || fl === 2 || fl === 1 || simVeg > 0.14) {
            matMap[mIdx] = MAT_GRASS;
            noGrassMask[mIdx] = 0;
            coverMap[mIdx] = (fl === 1 && simVeg > 0.65) ? 5 : (fl === 1 && simVeg > 0.35 ? 3 : 2);
            cliffMask[mIdx] = 0;
          } else if (simMat === 3) {
            matMap[mIdx] = MAT_PATH;
            noGrassMask[mIdx] = 0;
            coverMap[mIdx] = 2;
            cliffMask[mIdx] = 0;
          } else if (simMat === 2) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 1;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (simMat === 0) {
            matMap[mIdx] = MAT_STONE;
            coverMap[mIdx] = hash2i(mx, my) < 0.06 ? 6 : 1;
            noGrassMask[mIdx] = 1;
          } else if (simMat === 1 && simDryFuel > 0.18) {
            matMap[mIdx] = MAT_SAND;
            noGrassMask[mIdx] = 0;
            coverMap[mIdx] = 4;
            cliffMask[mIdx] = 0;
          } else if (bMat === MAT_PATH) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 1;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (bMat === MAT_STONE) {
            matMap[mIdx] = MAT_STONE;
            coverMap[mIdx] = 1;
            noGrassMask[mIdx] = 1;
            if (deltaZ < 0) cliffMask[mIdx] = 0;
          } else {
            matMap[mIdx] = MAT_SAND;
            noGrassMask[mIdx] = 0;
            coverMap[mIdx] = bCov || 1;
            cliffMask[mIdx] = 0;
          }
        }
      }
    }
  }

  function removeManagedProp(key) {
    const entry = managedProps.get(key);
    if (!entry) return;
    managedProps.delete(key);
    const items = entry.items;
    for (let k = 0; k < items.length; k++) {
      const item = items[k];
      const pi = props.indexOf(item);
      if (pi >= 0) props.splice(pi, 1);
      const fi = foliageProps.indexOf(item);
      if (fi >= 0) foliageProps.splice(fi, 1);
      if (item.solidCollider) {
        const sci = propColliders.indexOf(item.solidCollider);
        if (sci >= 0) propColliders.splice(sci, 1);
      }
      if (item.platCollider) {
        const pci = platformColliders.indexOf(item.platCollider);
        if (pci >= 0) platformColliders.splice(pci, 1);
      }
    }
    invalidateShelter();
  }

  function spawnManaged(key, gx, gy, specs) {
    if (!specs || !specs.length) return;
    const { wx, wy } = simCellToWorld(gx, gy);
    const items = [];
    for (let k = 0; k < specs.length; k++) {
      const spec = specs[k];
      const before = props.length;
      addProp(spec.modelKey, wx + (spec.ox || 0), wy + (spec.oy || 0), {
        allowOnPath: true,
        allowInWater: false,
        scale: spec.scale,
        angle: spec.angle
      });
      const item = props.length > before ? props[props.length - 1] : null;
      if (item) {
        if (!spec.harvestKind) {
          item.destr = null;
        } else {
          const dMeta = DESTRUCTIBLE_META[spec.modelKey] || {
            mode: 'chop',
            hp: 2,
            zCut: 8,
            drops: 2,
            dropKey: 'wood_log',
            bestTool: 'tool_axe',
            colors: ['#2D6A4F', '#6B4226']
          };
          const hp = spec.hp || dMeta.hp || 2;
          const drops = spec.drops !== undefined ? spec.drops : (dMeta.drops ?? 0);
          const dropKey = drops > 0 ? (spec.dropKey !== undefined ? spec.dropKey : dMeta.dropKey) : undefined;
          item.destr = { ...dMeta, maxHp: hp, hp, drops, dropKey, hitFlash: 0, chopped: false };
          if (!dropKey) delete item.destr.dropKey;
          item._dewfallHarvest = { kind: spec.harvestKind, gx, gy, key };
          if (spec.shatterOnCrumble) {
            item.shatterOnCrumble = true;
          }
        }
        if (spec.isFire !== undefined) {
          item.isFire = spec.isFire;
        }
        items.push(item);
      }
    }
    if (items.length > 0) {
      managedProps.set(key, { items });
      invalidateShelter();
    }
  }

  function buildDesertHutModel() {
    if (typeof buildSliceSheetFromVoxels !== 'function') return null;
    const w = 24;
    const h = 24;
    const count = 26;
    const paletteHex = [
      'rgba(0,0,0,0)',
      '#3B2219', // 1: dark wood / arched interior
      '#5E3A22', // 2: wood beam / door frame
      '#9A6B46', // 3: adobe shadow / plinth
      '#B5835A', // 4: adobe mid
      '#C99D74', // 5: adobe highlight
      '#A87C32', // 6: thatch shadow
      '#C99A45', // 7: thatch mid
      '#E0B866', // 8: thatch highlight
      '#F59E0B'  // 9: warm side window glow
    ];
    const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
    const cx = (w - 1) * 0.5;
    const cy = (h - 1) * 0.5;

    for (let z = 0; z <= 12; z++) {
      const sl = vol[z];
      const isPlinth = z <= 1;
      const outerMax = isPlinth ? 7.6 : 7.0;
      const outerChamfer = isPlinth ? 11.8 : 10.9;
      const innerMax = 4.6;
      const innerChamfer = 7.4;

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const adx = Math.abs(dx);
          const ady = Math.abs(dy);
          if (!(adx <= outerMax && ady <= outerMax && (adx + ady) <= outerChamfer)) continue;
          if (z >= 1 && z <= 11 && adx <= innerMax && ady <= innerMax && (adx + ady) <= innerChamfer) continue;

          // Arched doorway on +y front wall
          const inDoorX = adx <= 2.2;
          const doorMaxZ = adx <= 1.2 ? 8 : (adx <= 2.0 ? 7 : 5);
          if (dy > 3.2 && inDoorX && z <= doorMaxZ) {
            if (dy >= 5.2) {
              const isArchRim = z >= doorMaxZ - 0.6 || adx >= 1.5;
              sl[y * w + x] = isArchRim ? 2 : 0;
            } else {
              sl[y * w + x] = 1;
            }
            continue;
          }
          if (dy > 4.6 && adx <= 2.9 && z >= 6 && z <= 9) {
            const dArch = Math.hypot(dx, z - 5.2);
            if (dArch >= 1.8 && dArch <= 3.1 && z > 5) {
              sl[y * w + x] = z >= 8 ? 1 : 2;
              continue;
            }
          }

          // Small warm window on -x wall
          if (dx < -4.4 && ady <= 1.1 && z >= 5 && z <= 7) {
            if (z === 5 || z === 7 || ady > 0.7) {
              sl[y * w + x] = 2;
            } else {
              sl[y * w + x] = dx < -5.5 ? 0 : 9;
            }
            continue;
          }

          // Wooden corner posts
          if (!isPlinth && adx >= 3.6 && ady >= 3.6 && (adx + ady) >= 8.2) {
            sl[y * w + x] = (dx + dy < 0 || z % 4 === 0) ? 1 : 2;
            continue;
          }

          // Wall-plate timber ring under eaves
          if (z === 12 && (adx >= outerMax - 1.1 || ady >= outerMax - 1.1)) {
            sl[y * w + x] = (dx + dy < -1) ? 1 : 2;
            continue;
          }

          const hash = ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0;
          if (isPlinth || z === 2) {
            sl[y * w + x] = (hash % 4 === 0) ? 4 : 3;
          } else {
            const light = (dx + dy) * 0.14 + (hash % 5) * 0.08;
            sl[y * w + x] = light > 0.72 ? 5 : (light < -0.25 ? 3 : 4);
          }
        }
      }
    }

    // Protruding wooden roof beam tips at z=11 under the thatch eaves
    for (const bx of [7, 16]) {
      for (const by of [3, 4, 19, 20]) {
        vol[11][by * w + bx] = (by === 3 || by === 20) ? 2 : 1;
      }
    }

    // Conical layered golden thatch roof (z = 12..25) with discrete smoke vent
    for (let z = 12; z < count; z++) {
      const sl = vol[z];
      const t = (z - 12) / (count - 1 - 12);
      const tierStep = (z % 3 === 0) ? 0.65 : (z % 3 === 1 ? 0.25 : 0);
      const baseR = 10.2 * (1 - t * 0.78) + tierStep;
      const isVentLevel = z >= 22;

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const r = Math.hypot(dx, dy);
          const ang = Math.atan2(dy, dx);
          const tuft = 0.42 * Math.sin(ang * 10 + z * 1.4) + 0.25 * Math.cos(ang * 6 - z);
          const effR = baseR + tuft * (1 - t * 0.5);

          if (r > effR) continue;
          if (isVentLevel && r <= 1.35) {
            if (z === 22) sl[y * w + x] = 1;
            continue;
          }
          if (z === 12 && r < 6.8 && sl[y * w + x] > 0) continue;

          const hash = ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0;
          if (z >= 23 && r <= 2.35) {
            sl[y * w + x] = r <= 1.75 ? 3 : 4;
            continue;
          }
          const shade = (dx + dy) * 0.12 + (z % 3 === 2 ? -0.45 : (z % 3 === 0 ? 0.28 : 0)) + ((hash % 4) * 0.10);
          if (shade < -0.20 || (z === 12 && r > 7.4)) {
            sl[y * w + x] = 6;
          } else if (shade > 0.65 || (z >= 19 && (hash % 3 !== 0))) {
            sl[y * w + x] = 8;
          } else {
            sl[y * w + x] = 7;
          }
        }
      }
    }

    return buildSliceSheetFromVoxels(vol, w, h, count, paletteHex);
  }

  function decodeRleRowLocal(row) {
    return row.indexOf('*') !== -1
      ? row.replace(/\*([0-9a-z])(\d+);/g, (_, ch, n) => ch.repeat(+n))
      : row;
  }

  function buildFruitingPineSlices(slices) {
    const out = new Array(slices.length);
    for (let z = 0; z < slices.length; z++) {
      const rows = slices[z];
      const nextRows = new Array(rows.length);
      for (let y = 0; y < rows.length; y++) {
        const raw = decodeRleRowLocal(rows[y]);
        let chars = null;
        for (let x = 0; x < raw.length; x++) {
          const ch = raw[x];
          if ((ch === '7' || ch === '8') && z >= 18) {
            const hv = ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0;
            if (hv % 8 === 0) {
              if (!chars) chars = raw.split('');
              chars[x] = (hv % 16 === 0) ? 'a' : '9';
            }
          }
        }
        nextRows[y] = chars ? chars.join('') : rows[y];
      }
      out[z] = nextRows;
    }
    return out;
  }

  function initWave3ModelsAndMeta() {
    if (typeof propModels === 'undefined') return;

    const hutModel = buildDesertHutModel();
    if (hutModel) {
      propModels.desert_hut = hutModel;
    }

    const pack = window.__VOXEL_PACKS__?.PROPS_DATA;
    if (pack && typeof buildSliceSheet === 'function') {
      const pine = pack.pine_tree;
      if (pine && Array.isArray(pine.slices) && Array.isArray(pine.palette)) {
        const dryPal = pine.palette.slice();
        dryPal[4] = '#4A3525';
        dryPal[5] = '#6B4F35';
        dryPal[6] = '#8C6B4A';
        dryPal[7] = '#A4845E';
        dryPal[8] = '#BFA27A';
        propModels.pine_tree_dry = buildSliceSheet(pine.slices, dryPal);

        const fruitPal = pine.palette.slice();
        fruitPal[9] = '#F59E0B';
        fruitPal[10] = '#FBBF24';
        propModels.pine_tree_fruit = buildSliceSheet(buildFruitingPineSlices(pine.slices), fruitPal);
      }

      const bush = pack.bush_berry;
      if (bush && Array.isArray(bush.slices) && Array.isArray(bush.palette)) {
        const greenPal = bush.palette.slice();
        greenPal[5] = '#2D6A3E';
        greenPal[6] = '#40914C';
        greenPal[7] = '#6CC05E';
        propModels.bush_green = buildSliceSheet(bush.slices, greenPal);

        const bloomPal = bush.palette.slice();
        bloomPal[5] = '#F472B6';
        bloomPal[6] = '#F9A8D4';
        bloomPal[7] = '#FDE047';
        propModels.bush_bloom = buildSliceSheet(bush.slices, bloomPal);

        const dryBushPal = bush.palette.slice();
        dryBushPal[1] = '#543C25';
        dryBushPal[2] = '#6B4E31';
        dryBushPal[3] = '#8B6B43';
        dryBushPal[4] = '#B39262';
        dryBushPal[5] = '#6B4E31';
        dryBushPal[6] = '#8B6B43';
        dryBushPal[7] = '#B39262';
        propModels.bush_dry = buildSliceSheet(bush.slices, dryBushPal);
      }
    }

    if (typeof PROP_COLLIDER_META !== 'undefined') {
      PROP_COLLIDER_META.desert_hut = { mode: 'box', halfW: 7, halfD: 7, h: 26, shadowR: 12 };
      PROP_COLLIDER_META.pine_tree_dry = { mode: 'solid', r: 7.5, h: 72, shadowR: 19 };
      PROP_COLLIDER_META.pine_tree_fruit = { mode: 'solid', r: 7.5, h: 72, shadowR: 19 };
      PROP_COLLIDER_META.bush_green = { mode: 'solid', r: 6.8, h: 13, shadowR: 9 };
      PROP_COLLIDER_META.bush_bloom = { mode: 'solid', r: 6.8, h: 13, shadowR: 9 };
      PROP_COLLIDER_META.bush_dry = { mode: 'solid', r: 6.8, h: 13, shadowR: 9 };
    }

    if (typeof FOLIAGE_META !== 'undefined') {
      FOLIAGE_META.pine_tree_dry = { isFoliage: true, rigidity: 0.78, windScale: 1.5, pushRadius: 14, pushStrength: 2.5, leafColors: ['#6B4F35', '#8C6B4A', '#BFA27A'] };
      FOLIAGE_META.pine_tree_fruit = { isFoliage: true, rigidity: 0.62, windScale: 3.2, pushRadius: 16, pushStrength: 3.5, leafColors: ['#2D6A4F', '#40916C', '#FBBF24'] };
      FOLIAGE_META.bush_green = { isFoliage: true, rigidity: 0.25, windScale: 2.6, pushRadius: 14, pushStrength: 6.5, leafColors: ['#2D6A3E', '#40914C', '#6CC05E'] };
      FOLIAGE_META.bush_bloom = { isFoliage: true, rigidity: 0.25, windScale: 2.6, pushRadius: 14, pushStrength: 6.5, leafColors: ['#3A7D44', '#F472B6', '#FDE047'] };
      FOLIAGE_META.bush_dry = { isFoliage: true, rigidity: 0.35, windScale: 1.8, pushRadius: 12, pushStrength: 4.5, leafColors: ['#6B4E31', '#8B6B43', '#B39262'] };
    }

    if (typeof DESTRUCTIBLE_META !== 'undefined') {
      if (DESTRUCTIBLE_META.pine_tree) {
        DESTRUCTIBLE_META.pine_tree.drops = 2;
      }
      DESTRUCTIBLE_META.pine_tree_dry = { mode: 'chop', hp: 2, zCut: 8, drops: 2, dropKey: 'wood_log', bestTool: 'tool_axe', colors: ['#4A3525', '#6B4F35', '#8C6B4A'] };
      DESTRUCTIBLE_META.pine_tree_fruit = { mode: 'chop', hp: 3, zCut: 8, drops: 2, dropKey: 'wood_log', bestTool: 'tool_axe', colors: ['#2D6A4F', '#40916C', '#F59E0B', '#6B4226'] };
      DESTRUCTIBLE_META.bush_green = { mode: 'trim', hp: 2, drops: 0, bestTool: 'tool_hoe', colors: ['#2D6A3E', '#40914C', '#6CC05E'] };
      DESTRUCTIBLE_META.bush_bloom = { mode: 'trim', hp: 2, drops: 0, bestTool: 'tool_hoe', colors: ['#3A7D44', '#F472B6', '#FDE047'] };
      DESTRUCTIBLE_META.bush_dry = { mode: 'trim', hp: 1, drops: 0, bestTool: 'tool_hoe', colors: ['#6B4E31', '#8B6B43', '#B39262'] };
    }
  }

  initWave3ModelsAndMeta();

  function syncCellProp(simWorld, gx, gy) {
    const size = simWorld.size;
    const i = gy * size + gx;
    removeManagedProp(i);

    const cxMx = gx * CELL_SUB + 2;
    const cyMy = gy * CELL_SUB + 2;
    if (cxMx < 0 || cyMy < 0 || cxMx >= mw || cyMy >= mh || voidMask[cyMy * mw + cxMx] === 1) return;

    const st = simWorld.struct[i];
    const fl = simWorld.flora ? simWorld.flora[i] : 0;
    const v = simWorld.veg[i];
    const m = simWorld.mat[i];
    const w = simWorld.water[i];
    if (isSimWater(m, w)) return;

    if (st === 7) {
      const specs = [
        { modelKey: 'stone_lantern', scale: 0.44, isFire: false, harvestKind: null }
      ];
      for (let b = 0; b < 4; b++) {
        const ang = b * Math.PI * 0.5;
        specs.push({
          modelKey: 'boulder_large',
          scale: 0.22,
          angle: ang,
          ox: Math.cos(ang) * 2.8,
          oy: Math.sin(ang) * 2.8,
          harvestKind: null
        });
      }
      spawnManaged(i, gx, gy, specs);
    } else if (st === 4) {
      const hutKey = (typeof propModels !== 'undefined' && propModels.desert_hut) ? 'desert_hut' : 'stone_lantern';
      spawnManaged(i, gx, gy, [
        { modelKey: hutKey, scale: 1.08, angle: ((gx + gy) % 2) * (Math.PI * 0.5) }
      ]);
    } else if (st === 1) {
      spawnManaged(i, gx, gy, [
        { modelKey: 'campfire', scale: 0.34, isFire: true }
      ]);
    } else if (st === 2) {
      const specs = [{ modelKey: 'campfire', scale: 0.34, isFire: true }];
      for (let b = 0; b < 5; b++) {
        const ang = (b * Math.PI * 2) / 5 + 0.35;
        specs.push({
          modelKey: 'boulder_large',
          scale: 0.13,
          angle: ang,
          ox: Math.cos(ang) * 1.9,
          oy: Math.sin(ang) * 1.9
        });
      }
      spawnManaged(i, gx, gy, specs);
    } else if (st === 3) {
      spawnManaged(i, gx, gy, [
        { modelKey: 'hay_bale', scale: 0.85 }
      ]);
    } else if (st === 5) {
      spawnManaged(i, gx, gy, [
        { modelKey: 'ruin_pillar', scale: 0.96, harvestKind: 'ruin', hp: 2 }
      ]);
    } else if (st === 6) {
      spawnManaged(i, gx, gy, [
        { modelKey: 'tree_stump', scale: 0.46 }
      ]);
    } else if (st === 0 && m !== 0) {
      const h = ((gx * 73856093 ^ gy * 19349663) >>> 0);
      const rawStage = simWorld.plantStage ? simWorld.plantStage[i] : 0;
      const flags = simWorld.plantFlags ? simWorld.plantFlags[i] : 0;
      const hasModel = (k) => typeof propModels !== 'undefined' && Boolean(propModels[k]);
      if (simWorld.flora) {
        if (fl === 3) {
          const stage = Math.max(rawStage, v >= 0.78 ? 2 : (v >= 0.42 ? 1 : 0));
          if (stage === 0) {
            spawnManaged(i, gx, gy, [{ modelKey: 'pine_tree', scale: 0.20, harvestKind: null }]);
          } else if (stage === 1) {
            spawnManaged(i, gx, gy, [{ modelKey: 'pine_tree', scale: 0.42, harvestKind: null }]);
          } else {
            let modelKey = 'pine_tree';
            let scale = 0.72;
            if ((flags & 4) !== 0) {
              modelKey = hasModel('pine_tree_fruit') ? 'pine_tree_fruit' : 'pine_tree';
              scale = 0.74;
            } else if ((flags & 2) !== 0) {
              modelKey = hasModel('sakura_oak') ? 'sakura_oak' : 'pine_tree';
              scale = 0.68;
            }
            spawnManaged(i, gx, gy, [{ modelKey, scale, harvestKind: 'tree', hp: 2, drops: 2, dropKey: 'wood_log' }]);
          }
        } else if (fl === 6) {
          const modelKey = hasModel('pine_tree_dry') ? 'pine_tree_dry' : 'pine_tree';
          spawnManaged(i, gx, gy, [{ modelKey, scale: 0.68, harvestKind: 'dry_tree', hp: 1 }]);
        } else if (fl === 2) {
          const stage = Math.max(rawStage, v >= 0.45 ? 1 : 0);
          if (stage === 0) {
            const modelKey = hasModel('bush_green') ? 'bush_green' : 'bush_berry';
            spawnManaged(i, gx, gy, [{ modelKey, scale: 0.34, harvestKind: 'bush', hp: 1 }]);
          } else {
            let modelKey = hasModel('bush_green') ? 'bush_green' : 'bush_berry';
            let scale = 0.58;
            if ((flags & 4) !== 0) {
              modelKey = 'bush_berry';
              scale = 0.65;
            } else if ((flags & 2) !== 0) {
              modelKey = hasModel('bush_bloom') ? 'bush_bloom' : 'bush_berry';
              scale = 0.62;
            }
            spawnManaged(i, gx, gy, [{ modelKey, scale, harvestKind: 'bush', hp: 1 }]);
          }
        } else if (fl === 5) {
          const modelKey = hasModel('bush_dry') ? 'bush_dry' : 'bush_berry';
          spawnManaged(i, gx, gy, [{ modelKey, scale: 0.56, harvestKind: 'dry_bush', hp: 1, drops: 0 }]);
        } else if (fl === 4) {
          spawnManaged(i, gx, gy, [{ modelKey: 'tree_stump', scale: 0.46, harvestKind: 'stump', hp: 1 }]);
        } else if (fl === 1) {
          if (v >= 0.72 && h % 2 === 0) {
            const modelKey = hasModel('grass_tuft_tall') ? 'grass_tuft_tall' : 'flower_tuft';
            spawnManaged(i, gx, gy, [{ modelKey, scale: 0.72 }]);
          } else if (v >= 0.35 && h % 3 === 0) {
            const modelKey = hasModel('grass_tuft_short') ? 'grass_tuft_short' : 'flower_tuft';
            spawnManaged(i, gx, gy, [{ modelKey, scale: 0.68 }]);
          }
        }
      } else {
        if (v > 0.80 && h % 5 === 0) {
          spawnManaged(i, gx, gy, [{ modelKey: 'pine_tree', scale: 0.72, harvestKind: 'tree', hp: 2 }]);
        } else if (v > 0.52 && h % 3 === 0) {
          spawnManaged(i, gx, gy, [{ modelKey: 'bush_berry', scale: 0.65, harvestKind: 'bush', hp: 1 }]);
        } else if (v > 0.30 && h % 4 === 0) {
          spawnManaged(i, gx, gy, [{ modelKey: 'flower_tuft', scale: 0.85 }]);
        }
      }
    }
  }

  function encodeWaterSig(w) {
    if (w <= 0.08) return 0;
    if (w <= 0.22) return 1;
    if (w <= 0.35) return 2;
    return Math.min(15, 3 + Math.floor((w - 0.35) * 12));
  }

  function cellSignature(simWorld, i) {
    const matVal = simWorld.mat[i] & 7;
    const structVal = simWorld.struct[i] & 15;
    const hVal = clampInt(Math.round(simWorld.hmap[i] * 4), -8, 32) + 8;
    const waterVal = encodeWaterSig(simWorld.water[i]);
    const vegVal = Math.min(7, Math.round(simWorld.veg[i] * 5));
    const fuelVal = Math.min(3, Math.round(simWorld.dryFuel[i] * 3));
    const fireVal = simWorld.fire[i] > 0.05 ? 1 : 0;
    const floraVal = simWorld.flora ? (simWorld.flora[i] & 7) : 0;
    return (
      matVal |
      (structVal << 3) |
      (hVal << 7) |
      (waterVal << 13) |
      (vegVal << 17) |
      (fuelVal << 20) |
      (fireVal << 22) |
      (floraVal << 23)
    ) >>> 0;
  }

  function propSignature(simWorld, i) {
    const st = simWorld.struct[i] & 15;
    const m = simWorld.mat[i];
    const w = simWorld.water[i];
    const wet = isSimWater(m, w) ? 1 : 0;
    const v = simWorld.veg[i];
    const floraVal = simWorld.flora ? (simWorld.flora[i] & 7) : 0;
    const vegTier = st === 0 ? Math.min(7, Math.round(v * 5)) : 0;
    const rockFlag = m === 0 ? 1 : 0;
    const hVal = clampInt(Math.round(simWorld.hmap[i] * 4), -8, 32) + 8;
    const stageVal = simWorld.plantStage ? (simWorld.plantStage[i] & 3) : 0;
    const flagsVal = simWorld.plantFlags ? ((simWorld.plantFlags[i] & 6) >> 1) : 0;
    return (
      st |
      (floraVal << 4) |
      (vegTier << 7) |
      (wet << 10) |
      (rockFlag << 11) |
      (hVal << 12) |
      (stageVal << 18) |
      (flagsVal << 20)
    ) >>> 0;
  }

  function scatterDesertDecor(simWorld) {
    const size = simWorld.size;
    const wellX = simWorld.wellX !== undefined ? simWorld.wellX : Math.floor(size * 0.5);
    const wellY = simWorld.wellY !== undefined ? simWorld.wellY : Math.floor(size * 0.30);
    const springX = simWorld.springX !== undefined ? simWorld.springX : Math.floor(size * 0.5);
    const springY = simWorld.springY !== undefined ? simWorld.springY : Math.floor(size * 0.16);

    const hasCellVoid = (gx, gy) => {
      const baseMx = gx * CELL_SUB;
      const baseMy = gy * CELL_SUB;
      for (let dy = 0; dy < CELL_SUB; dy++) {
        const my = baseMy + dy;
        if (my < 0 || my >= mh) return true;
        const row = my * mw;
        for (let dx = 0; dx < CELL_SUB; dx++) {
          const mx = baseMx + dx;
          if (mx < 0 || mx >= mw || voidMask[row + mx] === 1) return true;
        }
      }
      return false;
    };

    const isEligible = (gx, gy) => {
      if (gx < 2 || gy < 2 || gx >= size - 2 || gy >= size - 2) return false;
      if (hasCellVoid(gx, gy)) return false;
      const i = gy * size + gx;
      if (simWorld.struct[i] !== 0 || isSimWater(simWorld.mat[i], simWorld.water[i])) return false;
      if (simWorld.flora && simWorld.flora[i] !== 0) return false;
      if (Math.hypot(gx - wellX, gy - wellY) < 5) return false;
      if (Math.hypot(gx - springX, gy - springY) < 4) return false;
      return true;
    };

    const placed = [];
    const isTooClose = (gx, gy, minDist) => {
      for (let p = 0; p < placed.length; p++) {
        if (Math.hypot(gx - placed[p].gx, gy - placed[p].gy) < minDist) return true;
      }
      return false;
    };

    let decorIdx = 0;

    // 1. 1 wood_sign beside the caravan path southeast entrance
    const signTargetGx = Math.round(size * 0.68);
    const signTargetGy = Math.round(size * 0.64);
    let signCell = null;
    if (isEligible(signTargetGx, signTargetGy)) {
      signCell = { gx: signTargetGx, gy: signTargetGy };
    } else {
      for (let r = 1; r <= 4 && !signCell; r++) {
        for (let dy = -r; dy <= r && !signCell; dy++) {
          for (let dx = -r; dx <= r && !signCell; dx++) {
            const gx = signTargetGx + dx;
            const gy = signTargetGy + dy;
            if (isEligible(gx, gy)) signCell = { gx, gy };
          }
        }
      }
    }
    if (signCell) {
      placed.push(signCell);
      spawnManaged(100000 + decorIdx++, signCell.gx, signCell.gy, [
        { modelKey: 'wood_sign', scale: 0.52, angle: -Math.PI * 0.25, harvestKind: null }
      ]);
    }

    // 2. 1-2 ruin_pillar on dry desert terrain
    const ruinTargets = [
      [Math.round(size * 0.28), Math.round(size * 0.44)],
      [Math.round(size * 0.62), Math.round(size * 0.42)]
    ];
    for (let t = 0; t < ruinTargets.length; t++) {
      const [tx, ty] = ruinTargets[t];
      let chosen = null;
      for (let r = 0; r <= 5 && !chosen; r++) {
        for (let dy = -r; dy <= r && !chosen; dy++) {
          for (let dx = -r; dx <= r && !chosen; dx++) {
            const gx = tx + dx;
            const gy = ty + dy;
            if (!isEligible(gx, gy) || isTooClose(gx, gy, 6)) continue;
            const mIdx = (gy * CELL_SUB + 2) * mw + (gx * CELL_SUB + 2);
            if (baseMicroH[mIdx] < 18 && baseMicroMat[mIdx] !== MAT_PATH) {
              chosen = { gx, gy };
            }
          }
        }
      }
      if (chosen) {
        placed.push(chosen);
        spawnManaged(100000 + decorIdx++, chosen.gx, chosen.gy, [
          {
            modelKey: 'ruin_pillar',
            scale: 0.96,
            angle: hash2i(chosen.gx + 7, chosen.gy + 11) * Math.PI * 2,
            harvestKind: 'ruin',
            hp: 2
          }
        ]);
      }
    }

    // 3. 2 driftwood tree_stump along dry desert terrain
    const stumpTargets = [
      [Math.round(size * 0.54), Math.round(size * 0.56)],
      [Math.round(size * 0.44), Math.round(size * 0.68)]
    ];
    for (let t = 0; t < stumpTargets.length; t++) {
      const [tx, ty] = stumpTargets[t];
      let chosen = null;
      for (let r = 0; r <= 6 && !chosen; r++) {
        for (let dy = -r; dy <= r && !chosen; dy++) {
          for (let dx = -r; dx <= r && !chosen; dx++) {
            const gx = tx + dx;
            const gy = ty + dy;
            if (!isEligible(gx, gy) || isTooClose(gx, gy, 6)) continue;
            const mIdx = (gy * CELL_SUB + 2) * mw + (gx * CELL_SUB + 2);
            if (baseMicroH[mIdx] <= 11 && baseMicroMat[mIdx] === MAT_SAND) {
              chosen = { gx, gy };
            }
          }
        }
      }
      if (chosen) {
        placed.push(chosen);
        spawnManaged(100000 + decorIdx++, chosen.gx, chosen.gy, [
          {
            modelKey: 'tree_stump',
            scale: 0.46,
            angle: hash2i(chosen.gx + 23, chosen.gy + 41) * Math.PI * 2,
            harvestKind: 'stump',
            hp: 1
          }
        ]);
      }
    }

    // 4. ~22 varied boulder_large props nestled around canyon foothills, mesas, and wadi bends
    const boulderCandidates = [];
    for (let gy = 2; gy < size - 2; gy++) {
      for (let gx = 2; gx < size - 2; gx++) {
        if (!isEligible(gx, gy)) continue;
        const mIdx = (gy * CELL_SUB + 2) * mw + (gx * CELL_SUB + 2);
        const h = baseMicroH[mIdx];
        const m = baseMicroMat[mIdx];
        const cov = baseMicroCover[mIdx];
        if (m === MAT_PATH) continue;

        const isFoothillOrMesa = (m === MAT_STONE && h >= 10 && h <= 24) || (h >= 9 && h <= 16);
        const isWadiBend = h <= 7 && (cov === 6 || (Math.abs(gx - wellX) <= 7 && gy >= springY + 3 && gy <= size - 10));
        if (isFoothillOrMesa || isWadiBend) {
          boulderCandidates.push({ gx, gy, score: hash2i(gx + 13, gy + 29) });
        }
      }
    }
    boulderCandidates.sort((a, b) => a.score - b.score);

    let boulderCount = 0;
    for (let c = 0; c < boulderCandidates.length && boulderCount < 22; c++) {
      const cand = boulderCandidates[c];
      if (isTooClose(cand.gx, cand.gy, 6)) continue;
      placed.push(cand);
      const scale = 0.24 + hash2i(cand.gx + 19, cand.gy + 37) * 0.50;
      const angle = hash2i(cand.gx + 71, cand.gy + 13) * Math.PI * 2;
      spawnManaged(100000 + decorIdx++, cand.gx, cand.gy, [
        {
          modelKey: 'boulder_large',
          scale,
          angle,
          harvestKind: 'boulder',
          hp: 2,
          shatterOnCrumble: true
        }
      ]);
      boulderCount++;
    }
  }

  function findGroundedSpawnCell(simWorld, startGx, startGy) {
    const size = simWorld.size;
    const isGood = (gx, gy) => {
      if (gx < 2 || gy < 2 || gx >= size - 2 || gy >= size - 2) return false;
      const { wx, wy } = simCellToWorld(gx, gy);
      const cell = getCellAt(wx, wy);
      return !!(cell && !cell.isVoid && !isWetMat(cell.mat) && cell.standable && cell.h < 22);
    };
    if (isGood(startGx, startGy)) return { gx: startGx, gy: startGy };
    for (let r = 1; r <= 6; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const gx = startGx + dx;
          const gy = startGy + dy;
          if (isGood(gx, gy)) return { gx, gy };
        }
      }
    }
    return { gx: clampInt(startGx, 2, size - 3), gy: clampInt(startGy, 2, size - 3) };
  }

  function syncEnvironment(simWorld) {
    if (!simWorld) return;
    setTimeOfDay(simWorld.timeOfDay ?? 12);
    const w = simWorld.weather;
    setWeather(
      {
        rain: w === 'rain' ? 0.85 : 0,
        sandstorm: w === 'sandstorm' ? 0.90 : 0,
        dewMist: (w === 'dew' || simWorld.dewPulseActive) ? (simWorld.dewPulseActive ? 0.75 : 0.45) : 0
      },
      1.8
    );
    ENGINE_TUNING.windMul = 0.6 + (simWorld.windStrength || 0.4) * 1.4;
  }

  function syncFullWorld(simWorld) {
    if (!simWorld) return;
    const size = simWorld.size;
    lastWorldSize = size;
    const n = size * size;

    props.length = 0;
    foliageProps.length = 0;
    propColliders.length = 0;
    platformColliders.length = 0;
    debrisDrops.length = 0;
    particles.length = 0;
    waterSprings.length = 0;
    managedProps.clear();
    activeFireCells.length = 0;
    springRippleAccum = 0;

    shadowMask.fill(0);
    setDayLength(0);
    sculptOrganicValeSeco(simWorld);
    if (!simWorld._sculptSynced) {
      syncSculptToSimWorld(simWorld);
    }

    cellSigs = new Uint32Array(n);
    propSigs = new Uint32Array(n);
    dirtyTerrainMask = new Uint8Array(n);

    for (let gy = 0; gy < size; gy++) {
      for (let gx = 0; gx < size; gx++) {
        const i = gy * size + gx;
        writeSimCellToGrid(simWorld, gx, gy);
        cellSigs[i] = cellSignature(simWorld, i);
        propSigs[i] = propSignature(simWorld, i);
      }
    }

    for (let gy = 0; gy < size; gy++) {
      for (let gx = 0; gx < size; gx++) {
        syncCellProp(simWorld, gx, gy);
      }
    }

    scatterDesertDecor(simWorld);

    const springWorld = simCellToWorld(simWorld.springX, simWorld.springY);
    waterSprings.push({ wx: springWorld.wx, wy: springWorld.wy, z: getHeightAt(springWorld.wx, springWorld.wy) ?? 5 });

    buildStandableMap();
    rebuildShelterIndex();
    bakeTerrainSlices();
    bakeMinimapBase();
    minimapDirty = false;
    lastMinimapBakeMs = performance.now();

    player.avatar = 'human';
    player.scale = 0.48;
    const anchorX = simWorld.wellX !== undefined ? simWorld.wellX : simWorld.springX;
    const anchorY = simWorld.wellY !== undefined ? simWorld.wellY : simWorld.springY;
    const spawnGx = clampInt(anchorX - 2, 3, size - 4);
    const spawnGy = clampInt(anchorY + 3, 3, size - 4);
    const safeCell = findGroundedSpawnCell(simWorld, spawnGx, spawnGy);
    const spawnW = simCellToWorld(safeCell.gx, safeCell.gy);
    setPlayerSpawn(spawnW.wx, spawnW.wy, 'Vale Seco');
    teleportToWorld(spawnW.wx, spawnW.wy);

    turn = Math.PI * 0.25;
    targetTurn = Math.PI * 0.25;
    setCamZoom(1.65);

    syncEnvironment(simWorld);
  }

  function syncDirty(simWorld) {
    if (!simWorld) return;
    const size = simWorld.size;
    lastWorldSize = size;
    const n = size * size;
    if (!cellSigs || cellSigs.length !== n || !propSigs || propSigs.length !== n) {
      syncFullWorld(simWorld);
      return;
    }

    dirtyTerrainMask.fill(0);
    let terrainChanged = false;
    let waterChanged = false;
    let propsChanged = false;
    let minGx = size;
    let minGy = size;
    let maxGx = -1;
    let maxGy = -1;

    const markTerrainDirty = (gx, gy) => {
      if (gx < 0 || gy < 0 || gx >= size || gy >= size) return;
      dirtyTerrainMask[gy * size + gx] = 1;
      if (gx < minGx) minGx = gx;
      if (gx > maxGx) maxGx = gx;
      if (gy < minGy) minGy = gy;
      if (gy > maxGy) maxGy = gy;
    };

    const HEIGHT_WATER_MAT_MASK = (7 | (63 << 7) | (15 << 13)) >>> 0;

    for (let gy = 0; gy < size; gy++) {
      for (let gx = 0; gx < size; gx++) {
        const i = gy * size + gx;
        const nextCellSig = cellSignature(simWorld, i);
        const prevCellSig = cellSigs[i];
        if (nextCellSig !== prevCellSig) {
          cellSigs[i] = nextCellSig;
          terrainChanged = true;
          const diff = (nextCellSig ^ prevCellSig) >>> 0;
          if ((diff & (15 << 13)) !== 0 || (nextCellSig & 7) === 5 || (prevCellSig & 7) === 5) {
            waterChanged = true;
          }
          if ((diff & HEIGHT_WATER_MAT_MASK) !== 0) {
            for (let oy = -1; oy <= 1; oy++) {
              for (let ox = -1; ox <= 1; ox++) {
                markTerrainDirty(gx + ox, gy + oy);
              }
            }
          } else {
            markTerrainDirty(gx, gy);
          }
        }

        const nextPropSig = propSignature(simWorld, i);
        if (nextPropSig !== propSigs[i]) {
          propSigs[i] = nextPropSig;
          syncCellProp(simWorld, gx, gy);
          propsChanged = true;
        }
      }
    }

    if (terrainChanged) {
      for (let gy = minGy; gy <= maxGy; gy++) {
        const row = gy * size;
        for (let gx = minGx; gx <= maxGx; gx++) {
          if (dirtyTerrainMask[row + gx]) {
            writeSimCellToGrid(simWorld, gx, gy);
          }
        }
      }
      if (waterChanged && typeof computeWaterfallDrops === 'function') {
        computeWaterfallDrops();
      }
      const mx0 = clampInt(minGx * CELL_SUB - 2, 0, mw - 1);
      const my0 = clampInt(minGy * CELL_SUB - 2, 0, mh - 1);
      const mx1 = clampInt((maxGx + 1) * CELL_SUB + 1, 0, mw - 1);
      const my1 = clampInt((maxGy + 1) * CELL_SUB + 1, 0, mh - 1);
      buildStandableMap(mx0, my0, mx1, my1);
      rebakeTerrainDirtyRect(mx0, my0, mx1, my1);
    }

    if (propsChanged) {
      invalidateShelter();
      rebuildShelterIndex();
    }

    if (terrainChanged || propsChanged) {
      minimapDirty = true;
    }

    const now = performance.now();
    if (minimapDirty && now - lastMinimapBakeMs >= 1500) {
      bakeMinimapBase();
      minimapDirty = false;
      lastMinimapBakeMs = now;
    }
  }

  function stepDewfallFx(simWorld, dt) {
    if (!simWorld) return;
    const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0.016;

    if (simWorld.springAwakened) {
      springRippleAccum += stepDt;
      if (springRippleAccum >= 0.35) {
        springRippleAccum %= 0.35;
        const sp = simCellToWorld(simWorld.springX, simWorld.springY);
        injectWaterRipple(sp.wx, sp.wy, 0.7, 2);
      }
    } else if (simWorld.aquiferHp >= 3 && simWorld.wellX !== undefined && simWorld.wellY !== undefined) {
      springRippleAccum += stepDt;
      if (springRippleAccum >= 0.5) {
        springRippleAccum %= 0.5;
        const wp = simCellToWorld(simWorld.wellX + 1, simWorld.wellY);
        injectWaterRipple(wp.wx, wp.wy, 0.35, 1);
      }
    }

    for (let i = 0; i < props.length; i++) {
      const item = props[i];
      if (item._dewfallHarvest && !item._harvestReported && item.destr && item.destr.chopped) {
        item._harvestReported = true;
        if (onHarvestPropCallback) {
          onHarvestPropCallback(item._dewfallHarvest);
        }
      }
    }

    for (let i = debrisDrops.length - 1; i >= 0; i--) {
      const d = debrisDrops[i];
      if (!d || d.modelKey !== 'wood_log' || d._picked || d.carried) continue;
      d.scale = Math.min(d.scale || 0.75, 0.48);
      d._age = (d._age || 0) + stepDt;
      if (d._age < 0.30) continue;

      const dx = player.x - d.x;
      const dy = player.y - d.y;
      let dist = Math.hypot(dx, dy);
      const canPullVel = d._age >= 0.45 || Math.abs(d.vz || 0) < 40;
      if (dist <= 44 && dist > 12 && canPullVel) {
        const pullStep = Math.min(dist, stepDt * 145);
        const inv = dist > 0.001 ? 1 / dist : 0;
        d.x += dx * inv * pullStep;
        d.y += dy * inv * pullStep;
        d.vx = dx * inv * 32;
        d.vy = dy * inv * 32;
        dist = Math.hypot(player.x - d.x, player.y - d.y);
      }

      if (dist <= 12 && !d._picked) {
        d._picked = true;
        debrisDrops.splice(i, 1);
        if (particles.length < 220) {
          spawnParticles(
            d.x,
            d.y,
            (d.z || player.z) + 3,
            6,
            ['#8C5A37', '#C6986B', '#E7C9A9'],
            22,
            { grav: 90, vz: 20, life: 0.45 }
          );
        }
        if (typeof playTone === 'function') {
          playTone(460, 690, 0.08, 'triangle', 0.045);
        }
        onPickupLogCallback?.({ modelKey: 'wood_log', amount: 1 });
      } else if (d._age >= 9.0 && !d._picked) {
        d._picked = true;
        debrisDrops.splice(i, 1);
        if (particles.length < 220) {
          spawnParticles(
            d.x,
            d.y,
            (d.z || player.z) + 3,
            4,
            ['#8C5A37', '#C6986B', '#E7C9A9'],
            16,
            { grav: 75, vz: 16, life: 0.40 }
          );
        }
        onPickupLogCallback?.({ modelKey: 'wood_log', amount: 1 });
      }
    }

    activeFireCells.length = 0;
    const { size, fire } = simWorld;
    const n = size * size;
    for (let i = 0; i < n; i++) {
      const f = fire[i];
      if (f > 0.05) {
        const gx = i % size;
        const gy = (i / size) | 0;
        const { wx, wy } = simCellToWorld(gx, gy);
        const gz = getHeightAt(wx, wy);
        const fireZ = gz !== null ? gz : 6;
        activeFireCells.push({ wx, wy, z: fireZ, intensity: f });

        if (particles.length < 220 && Math.random() < Math.min(1, stepDt * 14)) {
          spawnParticles(
            wx + (Math.random() - 0.5) * 5,
            wy + (Math.random() - 0.5) * 5,
            fireZ + 2,
            1,
            ['#F97316', '#FACC15', '#EF4444'],
            10,
            { grav: -28, vz: 22 + Math.random() * 14, life: 0.45 + Math.random() * 0.35 }
          );
          if (particles.length < 220 && Math.random() < 0.55) {
            spawnParticles(
              wx + (Math.random() - 0.5) * 4,
              wy + (Math.random() - 0.5) * 4,
              fireZ + 4,
              1,
              ['#78716C', '#A8A29E', '#57534E'],
              8,
              { grav: -16, vz: 16 + Math.random() * 10, life: 0.6 + Math.random() * 0.4 }
            );
          }
        }
      }
    }
  }

  onEngine('renderSlice', (evt) => {
    if (activeFireCells.length === 0) return;
    const z = evt.z;
    for (let i = 0; i < activeFireCells.length; i++) {
      const fc = activeFireCells[i];
      if (Math.round(fc.z) + 2 !== z) continue;
      if (fc.wx < evt.minVisWx || fc.wx > evt.maxVisWx || fc.wy < evt.minVisWy || fc.wy > evt.maxVisWy) continue;
      const fp = project(fc.wx, fc.wy, z);
      const flick = 0.85 + Math.sin(fluidTime * 15 + fc.wx * 0.4 + fc.wy * 0.3) * 0.15;
      const r = (4.5 + fc.intensity * 3.5) * flick;
      lowCtx.save();
      lowCtx.fillStyle = `rgba(255, 168, 52, ${(0.34 * fc.intensity).toFixed(3)})`;
      lowCtx.beginPath();
      lowCtx.arc(fp.x, fp.y, r, 0, Math.PI * 2);
      lowCtx.fill();
      lowCtx.fillStyle = `rgba(255, 232, 128, ${(0.55 * fc.intensity).toFixed(3)})`;
      lowCtx.beginPath();
      lowCtx.arc(fp.x, fp.y - 0.5, r * 0.45, 0, Math.PI * 2);
      lowCtx.fill();
      lowCtx.restore();
    }
  });

  function pickSimCellAtScreen(clientX, clientY, simSize = 64) {
    const rect = canvas.getBoundingClientRect();
    const px = rect.width > 0 ? ((clientX - rect.left) / rect.width) * LOW_W : 0;
    const py = rect.height > 0 ? ((clientY - rect.top) / rect.height) * LOW_H : 0;
    const cosA = Math.cos(turn);
    const sinA = Math.sin(turn);

    for (let z = 56; z >= -12; z -= 1.0) {
      const g = unprojectToGrid(px, py, z, cosA, sinA);
      const mx = Math.floor(g.gx);
      const my = Math.floor(g.gy);
      if (mx >= 0 && mx < mw && my >= 0 && my < mh) {
        const mIdx = my * mw + mx;
        if (!voidMask[mIdx] && hmap[mIdx] >= z) {
          return {
            gx: clampInt(Math.floor(mx / CELL_SUB), 0, simSize - 1),
            gy: clampInt(Math.floor(my / CELL_SUB), 0, simSize - 1),
            mx,
            my
          };
        }
      }
    }

    const fb = unprojectToGrid(px, py, 6, cosA, sinA);
    const mx = clampInt(Math.floor(fb.gx), 0, mw - 1);
    const my = clampInt(Math.floor(fb.gy), 0, mh - 1);
    return {
      gx: clampInt(Math.floor(mx / CELL_SUB), 0, simSize - 1),
      gy: clampInt(Math.floor(my / CELL_SUB), 0, simSize - 1),
      mx,
      my
    };
  }

  function rotateCamera(deltaRad) {
    if (Number.isFinite(deltaRad)) {
      targetTurn += deltaRad;
    }
  }

  function resetCamera(simWorld) {
    setCamZoom(1.65);
    player.scale = 0.48;
    targetTurn = Math.PI * 0.25;
    if (simWorld) {
      const size = simWorld.size;
      const anchorX = simWorld.wellX !== undefined ? simWorld.wellX : simWorld.springX;
      const anchorY = simWorld.wellY !== undefined ? simWorld.wellY : simWorld.springY;
      const spawnGx = clampInt(anchorX - 2, 3, size - 4);
      const spawnGy = clampInt(anchorY + 3, 3, size - 4);
      const safeCell = findGroundedSpawnCell(simWorld, spawnGx, spawnGy);
      const spawnW = simCellToWorld(safeCell.gx, safeCell.gy);
      setPlayerSpawn(spawnW.wx, spawnW.wy, 'Vale Seco');
    }
    resetPlayerToSpawn();
  }

  function swingToolAt(gx, gy, tool) {
    const { wx, wy } = simCellToWorld(gx, gy);
    const dx = wx - player.x;
    const dy = wy - player.y;
    if (dx * dx + dy * dy > 0.001) {
      player.selfAngle = Math.atan2(-dx, dy);
    }

    if (
      tool === 'harvest' ||
      tool === 'campfire' ||
      tool === 'ring_campfire' ||
      tool === 'hut'
    ) {
      equipTool('tool_axe', true);
    } else {
      equipTool('tool_hoe', true);
    }
    swingTimer = 0.22;

    if (tool === 'harvest') {
      const cellKey = Math.floor(gy) * lastWorldSize + Math.floor(gx);
      const entry = managedProps.get(cellKey);
      if (entry && entry.items) {
        for (let k = 0; k < entry.items.length; k++) {
          const tree = entry.items[k];
          if (
            tree &&
            !tree.destroyed &&
            (tree.modelKey === 'pine_tree' ||
              tree.modelKey === 'pine_tree_fruit' ||
              tree.modelKey === 'sakura_oak' ||
              tree.modelKey === 'pine_tree_dry')
          ) {
            if ((tree.scale || 0) < 0.60) {
              if (particles.length < 220) {
                spawnParticles(
                  tree.wx,
                  tree.wy,
                  (tree.wz || player.z) + 4,
                  8,
                  ['#40916C', '#74C69D', '#6B4226'],
                  24,
                  { isLeaf: true, grav: 60, vz: 22, life: 0.5 }
                );
              }
              break;
            }
            const rawLen = Math.hypot(dx, dy);
            const fdx = rawLen > 0.001 ? dx / rawLen : -Math.sin(player.selfAngle || 0);
            const fdy = rawLen > 0.001 ? dy / rawLen : Math.cos(player.selfAngle || 0);
            const fallColors = tree.modelKey === 'sakura_oak'
              ? ['#F9A8D4', '#F472B6', '#FBCFE8', '#6B4226']
              : (tree.modelKey === 'pine_tree_dry'
                ? ['#6B4F35', '#8C6B4A', '#4A3525', '#BFA27A']
                : (tree.modelKey === 'pine_tree_fruit'
                  ? ['#2D6A4F', '#40916C', '#F59E0B', '#6B4226']
                  : ['#2D6A4F', '#40916C', '#6B4226', '#8C5A37']));
            fallingBodies.push({
              model: tree.model,
              wx: tree.wx,
              wy: tree.wy,
              baseZ: tree.wz,
              zCut: tree.modelKey === 'sakura_oak' ? 10 : 8,
              selfAngle: tree.selfAngle,
              scale: tree.scale,
              dx: fdx,
              dy: fdy,
              phi: 0.08,
              omega: 0.55,
              colors: fallColors,
              drops: 2,
              dropKey: 'wood_log'
            });
            if (typeof sfxChop === 'function') sfxChop();
            if (particles.length < 220) {
              spawnParticles(
                tree.wx,
                tree.wy,
                (tree.wz || player.z) + 6,
                10,
                fallColors,
                34,
                { grav: 120, vz: 26, life: 0.55 }
              );
            }
            break;
          }
        }
      }
    }

    const gz = getHeightAt(wx, wy);
    const pz = (gz !== null ? gz : player.z) + 2;
    let colors = ['#FFFDF8', '#FDE68A', '#CBD5E1'];
    let opts = { grav: 160, vz: 28, life: 0.42 };

    if (tool === 'water' || tool === 'refill') {
      colors = ['#7DD3FC', '#E0F2FE', '#38BDF8'];
      injectWaterRipple(wx, wy, 0.8, 2);
    } else if (tool === 'harvest') {
      colors = ['#6B4226', '#8C5A37', '#40916C', '#74C69D'];
      opts = { isLeaf: true, grav: 56, vz: 26, life: 0.72 };
    } else if (tool === 'seed' || tool === 'tree') {
      colors = ['#4ADE80', '#22C55E', '#FACC15'];
      opts = { isLeaf: true, grav: 48, vz: 22, life: 0.65 };
    } else if (tool === 'hut') {
      colors = ['#D97706', '#B45309', '#FDE68A'];
    } else if (tool === 'campfire' || tool === 'ring_campfire') {
      colors = ['#F97316', '#FACC15', '#94A3B8'];
    }

    if (particles.length < 220) {
      spawnParticles(wx, wy, pz, 8, colors, 28, opts);
    }
  }

  function setTouchKey(code, pressed) {
    keys[code] = !!pressed;
  }

  function triggerJump() {
    player.jumpBuffer = 0.14;
  }

  function getDebugSnapshot() {
    return {
      fps: currentFps,
      player: { x: player.x, y: player.y, z: player.z },
      hour: SKY.hour,
      weather: { ...SKY.weather },
      props: props.length,
      turn
    };
  }

  function projectCellDiamond(cx, cy) {
    const x0 = (cx * CELL_SUB - HALF_GRID) * VOX;
    const x1 = ((cx + 1) * CELL_SUB - HALF_GRID) * VOX;
    const y0 = (cy * CELL_SUB - HALF_GRID) * VOX;
    const y1 = ((cy + 1) * CELL_SUB - HALF_GRID) * VOX;
    const cWx = (x0 + x1) * 0.5;
    const cWy = (y0 + y1) * 0.5;
    const gz = getHeightAt(cWx, cWy);
    const surfZ = gz !== null ? gz : 6;
    const z = surfZ + 0.25;
    return {
      centerP: project(cWx, cWy, surfZ),
      corners: [
        project(x0, y0, z),
        project(x1, y0, z),
        project(x1, y1, z),
        project(x0, y1, z)
      ]
    };
  }

  function strokeFillDiamond(corners, fillStyle, strokeStyle, lineWidth) {
    ctx.beginPath();
    ctx.moveTo(corners[0].x * pixelScale, corners[0].y * pixelScale);
    for (let k = 1; k < 4; k++) {
      ctx.lineTo(corners[k].x * pixelScale, corners[k].y * pixelScale);
    }
    ctx.closePath();
    if (fillStyle) {
      ctx.fillStyle = fillStyle;
      ctx.fill();
    }
    if (strokeStyle) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth || 2;
      ctx.stroke();
    }
  }

  function collectLogsNearCell(gx, gy, radiusWorld = 24) {
    const { wx, wy } = simCellToWorld(gx, gy);
    const r = Number.isFinite(radiusWorld) && radiusWorld > 0 ? radiusWorld : 24;
    let count = 0;
    for (let i = debrisDrops.length - 1; i >= 0; i--) {
      const d = debrisDrops[i];
      if (!d || d.modelKey !== 'wood_log' || d._picked || d.carried) continue;
      if (Math.hypot(d.x - wx, d.y - wy) <= r) {
        d._picked = true;
        debrisDrops.splice(i, 1);
        count++;
        if (particles.length < 220) {
          spawnParticles(
            d.x,
            d.y,
            (d.z || player.z) + 3,
            6,
            ['#8C5A37', '#C6986B', '#E7C9A9'],
            22,
            { grav: 90, vz: 20, life: 0.45 }
          );
        }
      }
    }
    if (count > 0 && typeof playTone === 'function') {
      playTone(460, 690, 0.08, 'triangle', 0.045);
    }
    return { count };
  }

  const GHOST_MODEL_SPECS = {
    hut: { key: 'desert_hut', scale: 1.08 },
    campfire: { key: 'campfire', scale: 0.34 },
    tree: { key: 'pine_tree', scale: 0.68 },
    seed: { key: 'bush_green', scale: 0.60 }
  };

  function drawRadiusHalo(cx, cy, radius, fillStyle, strokeStyle, opts) {
    if (!Number.isFinite(radius) || radius <= 0) return;
    const cWx = ((cx + 0.5) * CELL_SUB - HALF_GRID) * VOX;
    const cWy = ((cy + 0.5) * CELL_SUB - HALF_GRID) * VOX;
    const gz = getHeightAt(cWx, cWy);
    const surfZ = gz !== null && gz !== undefined ? gz : 6;
    const z = surfZ + 0.45;
    const radiusWorld = radius * CELL_SUB * VOX;
    const segments = 40;

    ctx.save();
    ctx.beginPath();
    for (let k = 0; k <= segments; k++) {
      const a = (k / segments) * Math.PI * 2;
      const p = project(cWx + Math.cos(a) * radiusWorld, cWy + Math.sin(a) * radiusWorld, z);
      const sx = p.x * pixelScale;
      const sy = p.y * pixelScale;
      if (k === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    if (opts && Array.isArray(opts.lineDash)) {
      ctx.setLineDash(opts.lineDash);
    }
    if (fillStyle) {
      ctx.fillStyle = fillStyle;
      ctx.fill();
    }
    if (strokeStyle) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = (opts && Number.isFinite(opts.lineWidth)) ? opts.lineWidth : 2.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawOverlayBadge(text, anchorX, anchorY, bgColor, borderColor, textColor) {
    ctx.save();
    ctx.font = '600 12px "Segoe UI", system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'middle';
    const padX = 9;
    const bh = 24;
    const tw = ctx.measureText(text).width;
    const bw = Math.round(tw + padX * 2);
    const maxW = typeof viewW === 'number' && viewW > 0 ? viewW : 800;
    const maxH = typeof viewH === 'number' && viewH > 0 ? viewH : 600;
    const bx = Math.max(8, Math.min(maxW - bw - 8, Math.round(anchorX - bw * 0.5)));
    const by = Math.max(8, Math.min(maxH - bh - 8, Math.round(anchorY - bh)));

    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.beginPath();
    ctx.roundRect(bx + 1, by + 2, bw, bh, 7);
    ctx.fill();

    ctx.fillStyle = bgColor;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = textColor;
    ctx.fillText(text, bx + padX, by + bh * 0.5 + 0.5);
    ctx.restore();
  }

  window.__STUDIO_OVERLAY__ = function () {
    if (!hoverPreview.active || typeof ctx === 'undefined' || !ctx) return;

    const { gx, gy, tool, valid, windAngle, network } = hoverPreview;
    ctx.save();
    try {
      // 1. Ecological radius ring for tree / seed / hut / campfire
      if (tool === 'tree' || tool === 'seed') {
        const netRadius = network?.radius ?? (tool === 'tree' ? 6 : 3.5);
        const noSpreadRadius = network?.noSpreadRadius ?? (tool === 'tree' ? 4 : 2.5);
        const stable = Boolean(network?.stable);
        drawRadiusHalo(
          gx,
          gy,
          netRadius,
          stable ? 'rgba(52, 211, 153, 0.13)' : 'rgba(251, 191, 36, 0.12)',
          stable ? '#34D399' : '#FBBF24'
        );
        drawRadiusHalo(
          gx,
          gy,
          noSpreadRadius,
          null,
          'rgba(226, 232, 240, 0.60)',
          { lineWidth: 1.5, lineDash: [4, 4] }
        );
      } else if (tool === 'hut') {
        drawRadiusHalo(gx, gy, 3, 'rgba(245, 158, 11, 0.13)', 'rgba(245, 158, 11, 0.85)');
      } else if (tool === 'campfire') {
        drawRadiusHalo(gx, gy, 3.5, 'rgba(251, 146, 60, 0.12)', 'rgba(251, 146, 60, 0.82)');
      }

      // 2. Primary hovered tile diamond (gx, gy) — water is strictly 1-tile in v0.5
      const mainTile = projectCellDiamond(gx, gy);
      const primaryStroke = tool === 'water'
        ? (valid ? '#38BDF8' : '#F87171')
        : (valid ? '#4ADE80' : '#F87171');
      const primaryFill = tool === 'water'
        ? (valid ? 'rgba(56, 189, 248, 0.28)' : 'rgba(248, 113, 113, 0.24)')
        : (valid ? 'rgba(74, 222, 128, 0.22)' : 'rgba(248, 113, 113, 0.24)');
      strokeFillDiamond(mainTile.corners, primaryFill, primaryStroke, 2.2);

      // 3. Luminous dotted network links from (gx, gy) to neighbors
      if ((tool === 'tree' || tool === 'seed') && Array.isArray(network?.links) && network.links.length > 0) {
        const sx = mainTile.centerP.x * pixelScale;
        const sy = mainTile.centerP.y * pixelScale;
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.lineCap = 'round';
        ctx.strokeStyle = network.stable ? 'rgba(52, 211, 153, 0.92)' : 'rgba(251, 191, 36, 0.88)';
        ctx.lineWidth = 2;
        for (let k = 0; k < network.links.length; k++) {
          const nb = network.links[k];
          const nbTile = projectCellDiamond(nb.x, nb.y);
          const nx = nbTile.centerP.x * pixelScale;
          const ny = nbTile.centerP.y * pixelScale;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(nx, ny);
          ctx.stroke();

          ctx.fillStyle = network.stable ? '#6EE7B7' : '#FDE68A';
          ctx.beginPath();
          ctx.arc(nx, ny, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 4. Ghost voxel miniature preview
      let badgeAnchorX = mainTile.centerP.x * pixelScale;
      let badgeAnchorY = mainTile.centerP.y * pixelScale - 26;
      const ghostSpec = GHOST_MODEL_SPECS[tool];
      if (ghostSpec && typeof getPropImpostor === 'function') {
        const model = ghostSpec.key === 'pine_tree'
          ? ((typeof pineTreeVariants !== 'undefined' && pineTreeVariants && pineTreeVariants[0]) || propModels.pine_tree)
          : (typeof propModels !== 'undefined' ? propModels[ghostSpec.key] : null);
        if (model) {
          const imp = getPropImpostor(
            model,
            0,
            ghostSpec.scale,
            Math.ceil(model.count * ghostSpec.scale),
            model.count - 1,
            true
          );
          if (imp && imp.canvas) {
            const centerP = mainTile.centerP;
            ctx.globalAlpha = 0.62;
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(
              imp.canvas,
              (centerP.x - imp.ax) * pixelScale,
              (centerP.y - imp.ay) * pixelScale,
              imp.W * pixelScale,
              imp.H * pixelScale
            );
            ctx.globalAlpha = 1.0;
            badgeAnchorY = (centerP.y - imp.ay) * pixelScale - 8;

            if (!valid) {
              const bx = centerP.x * pixelScale;
              const by = centerP.y * pixelScale;
              ctx.strokeStyle = '#EF4444';
              ctx.lineWidth = 2.5;
              ctx.beginPath();
              ctx.ellipse(bx, by, 8 * pixelScale, 4.5 * pixelScale, 0, 0, Math.PI * 2);
              ctx.stroke();
            }
          }
        }
      }

      // 5. Compact CSS-pixel badge above the 3D ghost
      if (tool === 'tree' || tool === 'seed') {
        const rawScore = network?.score ?? (tool === 'tree' ? 5 : 2);
        const scoreStr = Number.isInteger(rawScore) ? String(rawScore) : rawScore.toFixed(1);
        const target = network?.target ?? 15;
        const stable = Boolean(network?.stable);
        const label = stable ? `🌿 Rede: ${scoreStr}/${target} ✓ Seca` : `🌿 Rede: ${scoreStr}/${target}`;
        drawOverlayBadge(
          label,
          badgeAnchorX,
          badgeAnchorY,
          stable ? 'rgba(6, 78, 59, 0.90)' : 'rgba(120, 53, 15, 0.90)',
          stable ? '#34D399' : '#FBBF24',
          stable ? '#ECFDF5' : '#FEF3C7'
        );
      } else if (tool === 'hut') {
        drawOverlayBadge('🛖 Solo ≥ 0', badgeAnchorX, badgeAnchorY, 'rgba(120, 53, 15, 0.90)', '#F59E0B', '#FEF3C7');
      } else if (tool === 'campfire') {
        drawOverlayBadge('🔥 Calor Noturno', badgeAnchorX, badgeAnchorY, 'rgba(124, 45, 18, 0.90)', '#FB923C', '#FFEDD5');
      }
    } finally {
      ctx.globalAlpha = 1.0;
      ctx.restore();
    }
  };

  window.__DEWFALL_3D__ = {
    ready: true,
    syncFullWorld,
    syncDirty,
    syncEnvironment,
    stepDewfallFx,
    pickSimCellAtScreen,
    rotateCamera,
    resetCamera,
    swingToolAt,
    setTouchKey,
    triggerJump,
    getDebugSnapshot,
    setOnHarvestProp,
    setOnPickupLog,
    collectLogsNearCell,
    setHoverPreview,
    clearHoverPreview,
    getPlayerSimCell
  };
})();
