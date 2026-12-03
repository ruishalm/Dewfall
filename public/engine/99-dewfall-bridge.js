// =========================================================================
// DEWFALL 3D ENGINE BRIDGE (shares top-level scope with 00..09 engine scripts)
// Maps 64x64 Dewfall simulation state into the 256x256 micro-voxel engine.
// =========================================================================
(function () {
  const CELL_SUB = 4;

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

  function setOnHarvestProp(fn) {
    onHarvestPropCallback = typeof fn === 'function' ? fn : null;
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

  function isSteepRock(matVal, hVal) {
    return matVal === 0 && hVal >= 2.8;
  }

  function isSimWater(matVal, waterVal) {
    return matVal === 5 || waterVal > 0.08;
  }

  function bilinearSimH(simWorld, mx, my) {
    const size = simWorld.size;
    const sh = simWorld.hmap;
    const sm = simWorld.mat;
    const sw = simWorld.water;

    const gx = clampInt(Math.floor(mx / CELL_SUB), 0, size - 1);
    const gy = clampInt(Math.floor(my / CELL_SUB), 0, size - 1);
    const ownIdx = gy * size + gx;
    const ownH = sh[ownIdx];
    const ownMat = sm[ownIdx];

    if (isSteepRock(ownMat, ownH)) {
      return Math.round(ownH * 2) * 0.5;
    }
    if (isSimWater(ownMat, sw[ownIdx])) {
      return ownH;
    }

    const fx = (mx + 0.5) / CELL_SUB - 0.5;
    const fy = (my + 0.5) / CELL_SUB - 0.5;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;

    const x0 = clampInt(ix, 0, size - 1);
    const x1 = clampInt(ix + 1, 0, size - 1);
    const y0 = clampInt(iy, 0, size - 1);
    const y1 = clampInt(iy + 1, 0, size - 1);

    const sampleH = (sx, sy) => {
      const idx = sy * size + sx;
      if (isSteepRock(sm[idx], sh[idx]) || isSimWater(sm[idx], sw[idx])) {
        return ownH;
      }
      return sh[idx];
    };

    const h00 = sampleH(x0, y0);
    const h10 = sampleH(x1, y0);
    const h01 = sampleH(x0, y1);
    const h11 = sampleH(x1, y1);
    const top = h00 + (h10 - h00) * tx;
    const bot = h01 + (h11 - h01) * tx;
    return top + (bot - top) * ty;
  }

  function writeSimCellToGrid(simWorld, gx, gy) {
    const size = simWorld.size;
    if (gx < 0 || gy < 0 || gx >= size || gy >= size) return;
    const i = gy * size + gx;
    const simH = simWorld.hmap[i];
    const simW = simWorld.water[i];
    const simVeg = simWorld.veg[i];
    const simDryFuel = simWorld.dryFuel[i];
    const simMat = simWorld.mat[i];

    const rockCliff = isSteepRock(simMat, simH);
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
        const microNoise = fbm2dFast(mx * 0.14, my * 0.14);

        if (rockCliff) {
          const h = clampInt(Math.round(14 + simH * 5.2 + microNoise * 2.5), Z_MIN, TERRAIN_Z_MAX - 1);
          hmap[mIdx] = h;
          matMap[mIdx] = MAT_STONE;
          cliffMask[mIdx] = 1;
          coverMap[mIdx] = 1;
          noGrassMask[mIdx] = 1;
          waterDepth[mIdx] = 0;
        } else if (wetCell) {
          const surfZ = Math.max(-2, Math.round(3 + (simH + simW) * 4.2));
          const wd = Math.max(2, Math.min(12, Math.round(simW * 5 + 2)));
          hmap[mIdx] = surfZ;
          waterDepth[mIdx] = wd;
          matMap[mIdx] = simW > 0.55 ? MAT_WATER : MAT_SHALLOW;
          cliffMask[mIdx] = 0;
          coverMap[mIdx] = 1;
          noGrassMask[mIdx] = 1;
        } else if (simMat === 0) {
          const bH = bilinearSimH(simWorld, mx, my);
          const h = clampInt(Math.round(5.2 + bH * 4.8 + microNoise * 1.4), -2, TERRAIN_Z_MAX - 1);
          hmap[mIdx] = h;
          matMap[mIdx] = MAT_STONE;
          cliffMask[mIdx] = 0;
          coverMap[mIdx] = hash2i(mx, my) < 0.06 ? 6 : 1;
          noGrassMask[mIdx] = 1;
          waterDepth[mIdx] = 0;
        } else {
          const bH = bilinearSimH(simWorld, mx, my);
          const h = clampInt(Math.round(5.2 + bH * 4.8 + microNoise * 1.1), -2, TERRAIN_Z_MAX - 1);
          hmap[mIdx] = h;
          waterDepth[mIdx] = 0;
          cliffMask[mIdx] = 0;

          if (simMat === 4) {
            matMap[mIdx] = MAT_STONE;
            coverMap[mIdx] = 1;
            noGrassMask[mIdx] = 1;
          } else if (simVeg > 0.14) {
            matMap[mIdx] = MAT_GRASS;
            noGrassMask[mIdx] = 0;
            coverMap[mIdx] = simVeg > 0.65 ? 5 : (simVeg > 0.38 ? 3 : 2);
          } else if (simMat === 3) {
            matMap[mIdx] = MAT_PATH;
            noGrassMask[mIdx] = 0;
            coverMap[mIdx] = 2;
          } else if (simMat === 2) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 1;
            noGrassMask[mIdx] = 1;
          } else if (simMat === 1 && simDryFuel > 0.18) {
            matMap[mIdx] = MAT_SAND;
            noGrassMask[mIdx] = 0;
            coverMap[mIdx] = 4;
          } else {
            matMap[mIdx] = MAT_SAND;
            noGrassMask[mIdx] = 0;
            coverMap[mIdx] = hash2i(mx, my) < 0.04 ? 6 : 1;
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
          item.destr = { ...dMeta, maxHp: hp, hp, hitFlash: 0, chopped: false };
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

  function syncCellProp(simWorld, gx, gy) {
    const size = simWorld.size;
    const i = gy * size + gx;
    removeManagedProp(i);

    const st = simWorld.struct[i];
    const v = simWorld.veg[i];
    const m = simWorld.mat[i];
    const w = simWorld.water[i];
    if (isSimWater(m, w)) return;

    if (st === 4) {
      spawnManaged(i, gx, gy, [
        { modelKey: 'cozy_cabin', scale: 0.42, angle: ((gx + gy) % 2) * (Math.PI * 0.5) }
      ]);
    } else if (st === 1) {
      spawnManaged(i, gx, gy, [
        { modelKey: 'campfire', scale: 0.9, isFire: true }
      ]);
    } else if (st === 2) {
      const specs = [{ modelKey: 'campfire', scale: 0.85, isFire: true }];
      for (let b = 0; b < 3; b++) {
        const ang = (b * Math.PI * 2) / 3 + 0.35;
        specs.push({
          modelKey: 'boulder_large',
          scale: 0.28,
          angle: ang,
          ox: Math.cos(ang) * 4.2,
          oy: Math.sin(ang) * 4.2
        });
      }
      spawnManaged(i, gx, gy, specs);
    } else if (st === 3) {
      spawnManaged(i, gx, gy, [
        { modelKey: 'hay_bale', scale: 0.85 }
      ]);
    } else if (st === 5) {
      spawnManaged(i, gx, gy, [
        { modelKey: 'ruin_pillar', scale: 0.65, harvestKind: 'ruin', hp: 2 }
      ]);
    } else if (st === 6) {
      spawnManaged(i, gx, gy, [
        { modelKey: 'tree_stump', scale: 0.65 }
      ]);
    } else if (st === 0 && m !== 0) {
      const h = ((gx * 73856093 ^ gy * 19349663) >>> 0);
      if (v > 0.80 && h % 5 === 0) {
        spawnManaged(i, gx, gy, [{ modelKey: 'pine_tree', scale: 0.55, harvestKind: 'tree', hp: 2 }]);
      } else if (v > 0.52 && h % 3 === 0) {
        spawnManaged(i, gx, gy, [{ modelKey: 'bush_berry', scale: 0.72, harvestKind: 'bush', hp: 1 }]);
      } else if (v > 0.30 && h % 4 === 0) {
        spawnManaged(i, gx, gy, [{ modelKey: 'flower_tuft', scale: 0.85 }]);
      }
    }
  }

  function cellSignature(simWorld, i) {
    const matVal = simWorld.mat[i] & 7;
    const structVal = simWorld.struct[i] & 15;
    const hVal = clampInt(Math.round(simWorld.hmap[i] * 4), -8, 32) + 8;
    const waterVal = Math.min(15, Math.round(simWorld.water[i] * 4));
    const vegVal = Math.min(7, Math.round(simWorld.veg[i] * 5));
    const fuelVal = Math.min(3, Math.round(simWorld.dryFuel[i] * 3));
    const fireVal = simWorld.fire[i] > 0.05 ? 1 : 0;
    return (
      matVal |
      (structVal << 3) |
      (hVal << 7) |
      (waterVal << 13) |
      (vegVal << 17) |
      (fuelVal << 20) |
      (fireVal << 22)
    ) >>> 0;
  }

  function propSignature(simWorld, i) {
    const st = simWorld.struct[i] & 15;
    const m = simWorld.mat[i];
    const w = simWorld.water[i];
    const wet = isSimWater(m, w) ? 1 : 0;
    const v = simWorld.veg[i];
    const vegTier = st === 0 ? (v > 0.80 ? 3 : (v > 0.52 ? 2 : (v > 0.30 ? 1 : 0))) : 0;
    const rockFlag = m === 0 ? 1 : 0;
    const hVal = clampInt(Math.round(simWorld.hmap[i] * 4), -8, 32) + 8;
    return (
      st |
      (vegTier << 4) |
      (wet << 6) |
      (rockFlag << 7) |
      (hVal << 8)
    ) >>> 0;
  }

  function scatterRimBoulders(simWorld) {
    const size = simWorld.size;
    const candidates = [];
    for (let gy = 2; gy < size - 2; gy++) {
      for (let gx = 2; gx < size - 2; gx++) {
        const i = gy * size + gx;
        if (simWorld.mat[i] === 0 && simWorld.hmap[i] >= 3.2 && simWorld.struct[i] === 0) {
          candidates.push({ gx, gy, score: hash2i(gx + 13, gy + 29) });
        }
      }
    }
    candidates.sort((a, b) => a.score - b.score);

    const placed = [];
    let count = 0;
    for (let c = 0; c < candidates.length && count < 18; c++) {
      const cand = candidates[c];
      let tooClose = false;
      for (let p = 0; p < placed.length; p++) {
        if (Math.hypot(cand.gx - placed[p].gx, cand.gy - placed[p].gy) < 7) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      placed.push(cand);
      const scale = 0.45 + hash2i(cand.gx + 19, cand.gy + 37) * 0.30;
      const angle = hash2i(cand.gx + 71, cand.gy + 13) * Math.PI * 2;
      spawnManaged(100000 + count, cand.gx, cand.gy, [
        {
          modelKey: 'boulder_large',
          scale,
          angle,
          harvestKind: 'boulder',
          hp: 2,
          shatterOnCrumble: true
        }
      ]);
      count++;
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
    hmap.fill(0);
    waterDepth.fill(0);
    matMap.fill(MAT_SAND);
    coverMap.fill(1);
    noGrassMask.fill(0);
    cliffMask.fill(0);

    setWorldSeed(simWorld.seed);
    setDayLength(0);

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

    scatterRimBoulders(simWorld);

    const springWorld = simCellToWorld(simWorld.springX, simWorld.springY);
    waterSprings.push({ wx: springWorld.wx, wy: springWorld.wy, z: 6 });

    buildStandableMap();
    rebuildShelterIndex();
    bakeTerrainSlices();
    bakeMinimapBase();
    minimapDirty = false;
    lastMinimapBakeMs = performance.now();

    player.avatar = 'human';
    player.scale = 0.78;
    const spawnGx = clampInt(simWorld.springX, 3, size - 4);
    const spawnGy = clampInt(simWorld.springY + 5, 3, size - 6);
    const safeCell = findGroundedSpawnCell(simWorld, spawnGx, spawnGy);
    const spawnW = simCellToWorld(safeCell.gx, safeCell.gy);
    setPlayerSpawn(spawnW.wx, spawnW.wy, 'Vale Seco');
    teleportToWorld(spawnW.wx, spawnW.wy);

    turn = Math.PI * 0.25;
    targetTurn = Math.PI * 0.25;
    setCamZoom(1.15);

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

    if (simWorld.springActive !== false) {
      springRippleAccum += stepDt;
      if (springRippleAccum >= 0.35) {
        springRippleAccum %= 0.35;
        const sp = simCellToWorld(simWorld.springX, simWorld.springY);
        injectWaterRipple(sp.wx, sp.wy, 0.7, 2);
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

    for (let z = 52; z >= -10; z -= 1.0) {
      const g = unprojectToGrid(px, py, z, cosA, sinA);
      const mx = Math.floor(g.gx);
      const my = Math.floor(g.gy);
      if (mx >= 0 && mx < mw && my >= 0 && my < mh) {
        if (hmap[my * mw + mx] >= z) {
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
    setCamZoom(1.15);
    targetTurn = Math.PI * 0.25;
    if (simWorld) {
      const size = simWorld.size;
      const spawnGx = clampInt(simWorld.springX, 3, size - 4);
      const spawnGy = clampInt(simWorld.springY + 5, 3, size - 6);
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

    if (tool === 'dig' || tool === 'fill') {
      equipTool('tool_pickaxe', true);
    } else if (
      tool === 'harvest' ||
      tool === 'windbreak' ||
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
          if (tree && tree.modelKey === 'pine_tree' && !tree.destroyed) {
            const fallLen = Math.hypot(dx, dy) || 1;
            fallingBodies.push({
              model: tree.model,
              wx: tree.wx,
              wy: tree.wy,
              baseZ: tree.wz,
              zCut: 8,
              selfAngle: tree.selfAngle,
              scale: tree.scale,
              dx: dx / fallLen,
              dy: dy / fallLen,
              phi: 0.08,
              omega: 0.45,
              colors: ['#2D6A4F', '#40916C', '#6B4226', '#8C5A37'],
              drops: 3,
              dropKey: 'wood_log'
            });
            break;
          }
        }
      }
    }

    const gz = getHeightAt(wx, wy);
    const pz = (gz !== null ? gz : player.z) + 2;
    let colors = ['#FFFDF8', '#FDE68A', '#CBD5E1'];
    let opts = { grav: 160, vz: 28, life: 0.42 };

    if (tool === 'dig' || tool === 'fill') {
      colors = ['#F3DDA9', '#D6A960', '#A8743A'];
    } else if (tool === 'water' || tool === 'refill') {
      colors = ['#7DD3FC', '#E0F2FE', '#38BDF8'];
      injectWaterRipple(wx, wy, 0.8, 2);
    } else if (tool === 'harvest') {
      colors = ['#6B4226', '#8C5A37', '#40916C', '#74C69D'];
      opts = { isLeaf: true, grav: 56, vz: 26, life: 0.72 };
    } else if (tool === 'seed') {
      colors = ['#4ADE80', '#22C55E', '#FACC15'];
      opts = { isLeaf: true, grav: 48, vz: 22, life: 0.65 };
    } else if (tool === 'windbreak' || tool === 'hut') {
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
    setOnHarvestProp
  };
})();
