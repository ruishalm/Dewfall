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
  const hoverPreview = {
    active: false,
    gx: 0,
    gy: 0,
    tool: 'dig',
    valid: true,
    windAngle: 1.1
  };

  function setOnHarvestProp(fn) {
    onHarvestPropCallback = typeof fn === 'function' ? fn : null;
  }

  function setHoverPreview(info) {
    if (!info || info.gx === undefined || info.gy === undefined) {
      hoverPreview.active = false;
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
  }

  function clearHoverPreview() {
    hoverPreview.active = false;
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
    const st = simWorld.struct ? simWorld.struct[i] : 0;
    const fl = simWorld.flora ? simWorld.flora[i] : 0;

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

        if (st === 7) {
          const h = clampInt(Math.round(5.2 + simH * 4.8), -2, TERRAIN_Z_MAX - 1);
          hmap[mIdx] = h;
          matMap[mIdx] = MAT_STONE;
          cliffMask[mIdx] = 0;
          coverMap[mIdx] = 1;
          noGrassMask[mIdx] = 1;
          waterDepth[mIdx] = 0;
        } else if (rockCliff) {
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
          } else if (fl === 4) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 1;
            noGrassMask[mIdx] = 1;
          } else if (fl === 3 || fl === 2 || fl === 1 || simVeg > 0.14) {
            matMap[mIdx] = MAT_GRASS;
            noGrassMask[mIdx] = 0;
            coverMap[mIdx] = (fl === 1 && simVeg > 0.65) ? 5 : (fl === 1 && simVeg > 0.35 ? 3 : 2);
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
    const fl = simWorld.flora ? simWorld.flora[i] : 0;
    const v = simWorld.veg[i];
    const m = simWorld.mat[i];
    const w = simWorld.water[i];
    if (isSimWater(m, w)) return;

    if (st === 7) {
      const specs = [
        { modelKey: 'stone_lantern', scale: 0.55, isFire: false, harvestKind: null }
      ];
      for (let b = 0; b < 4; b++) {
        const ang = b * Math.PI * 0.5;
        specs.push({
          modelKey: 'boulder_large',
          scale: 0.26,
          angle: ang,
          ox: Math.cos(ang) * 3.2,
          oy: Math.sin(ang) * 3.2,
          harvestKind: null
        });
      }
      spawnManaged(i, gx, gy, specs);
    } else if (st === 4) {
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
      if (simWorld.flora) {
        if (fl === 3) {
          const scale = v >= 0.78 ? 0.58 : (v >= 0.45 ? 0.42 : 0.26);
          spawnManaged(i, gx, gy, [{ modelKey: 'pine_tree', scale, harvestKind: 'tree', hp: 2 }]);
        } else if (fl === 2) {
          const scale = v >= 0.65 ? 0.75 : 0.48;
          spawnManaged(i, gx, gy, [{ modelKey: 'bush_berry', scale, harvestKind: 'bush', hp: 1 }]);
        } else if (fl === 4) {
          spawnManaged(i, gx, gy, [{ modelKey: 'tree_stump', scale: 0.58, harvestKind: 'stump', hp: 1 }]);
        } else if (fl === 1) {
          if (v > 0.65 && h % 3 === 0) {
            spawnManaged(i, gx, gy, [{ modelKey: 'flower_tuft', scale: 0.85 }]);
          }
        }
      } else {
        if (v > 0.80 && h % 5 === 0) {
          spawnManaged(i, gx, gy, [{ modelKey: 'pine_tree', scale: 0.55, harvestKind: 'tree', hp: 2 }]);
        } else if (v > 0.52 && h % 3 === 0) {
          spawnManaged(i, gx, gy, [{ modelKey: 'bush_berry', scale: 0.72, harvestKind: 'bush', hp: 1 }]);
        } else if (v > 0.30 && h % 4 === 0) {
          spawnManaged(i, gx, gy, [{ modelKey: 'flower_tuft', scale: 0.85 }]);
        }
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
    return (
      st |
      (floraVal << 4) |
      (vegTier << 7) |
      (wet << 10) |
      (rockFlag << 11) |
      (hVal << 12)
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
            const rawLen = Math.hypot(dx, dy);
            const fdx = rawLen > 0.001 ? dx / rawLen : -Math.sin(player.selfAngle || 0);
            const fdy = rawLen > 0.001 ? dy / rawLen : Math.cos(player.selfAngle || 0);
            fallingBodies.push({
              model: tree.model,
              wx: tree.wx,
              wy: tree.wy,
              baseZ: tree.wz,
              zCut: 8,
              selfAngle: tree.selfAngle,
              scale: tree.scale,
              dx: fdx,
              dy: fdy,
              phi: 0.08,
              omega: 0.55,
              colors: ['#2D6A4F', '#40916C', '#6B4226', '#8C5A37'],
              drops: 3,
              dropKey: 'wood_log'
            });
            if (typeof sfxChop === 'function') sfxChop();
            if (particles.length < 220) {
              spawnParticles(
                tree.wx,
                tree.wy,
                (tree.wz || player.z) + 6,
                10,
                ['#6B4226', '#8C5A37', '#D97706', '#2D6A4F'],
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

  const GHOST_MODEL_SPECS = {
    hut: { key: 'cozy_cabin', scale: 0.42 },
    campfire: { key: 'campfire', scale: 0.90 },
    tree: { key: 'pine_tree', scale: 0.52 },
    seed: { key: 'bush_berry', scale: 0.68 }
  };

  window.__STUDIO_OVERLAY__ = function () {
    if (!hoverPreview.active || typeof ctx === 'undefined' || !ctx) return;

    const { gx, gy, tool, valid, windAngle } = hoverPreview;
    ctx.save();
    try {
      // 1. Downwind shelter corridor for tree (5 cells) or seed/bush (2 cells)
      if (tool === 'tree' || tool === 'seed') {
        const reach = tool === 'tree' ? 5 : 2;
        const wxDir = Math.cos(windAngle);
        const wyDir = Math.sin(windAngle);
        const seen = new Set([`${gx},${gy}`]);
        for (let step = 1; step <= reach; step++) {
          const tx = Math.round(gx + wxDir * step);
          const ty = Math.round(gy + wyDir * step);
          if (tx < 0 || ty < 0 || tx >= lastWorldSize || ty >= lastWorldSize) continue;
          const cellId = `${tx},${ty}`;
          if (seen.has(cellId)) continue;
          seen.add(cellId);
          const d = projectCellDiamond(tx, ty);
          const fade = 1 - (step - 1) / (reach + 1.5);
          strokeFillDiamond(
            d.corners,
            `rgba(16, 185, 129, ${(0.24 * fade).toFixed(3)})`,
            `rgba(52, 211, 153, ${(0.55 * fade).toFixed(3)})`,
            1.5
          );
        }
      }

      // 2. 3x3 irrigation footprint for water tool
      if (tool === 'water') {
        const wFill = valid ? 'rgba(56, 189, 248, 0.16)' : 'rgba(248, 113, 113, 0.16)';
        const wStroke = valid ? '#38BDF8' : '#F87171';
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            if (ox === 0 && oy === 0) continue;
            const nx = gx + ox;
            const ny = gy + oy;
            if (nx < 0 || ny < 0 || nx >= lastWorldSize || ny >= lastWorldSize) continue;
            const d = projectCellDiamond(nx, ny);
            strokeFillDiamond(d.corners, wFill, wStroke, 1.5);
          }
        }
      }

      // 3. Primary hovered tile diamond (gx, gy)
      const mainTile = projectCellDiamond(gx, gy);
      const primaryStroke = tool === 'water'
        ? (valid ? '#38BDF8' : '#F87171')
        : (valid ? '#4ADE80' : '#F87171');
      const primaryFill = tool === 'water'
        ? (valid ? 'rgba(56, 189, 248, 0.24)' : 'rgba(248, 113, 113, 0.24)')
        : (valid ? 'rgba(74, 222, 128, 0.22)' : 'rgba(248, 113, 113, 0.24)');
      strokeFillDiamond(mainTile.corners, primaryFill, primaryStroke, 2.2);

      // 4. Ghost voxel miniature preview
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
    setHoverPreview,
    clearHoverPreview,
    getPlayerSimCell
  };
})();
