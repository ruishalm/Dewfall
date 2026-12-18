/**
 * World state, grid typed arrays, terrain sculpting, cover fields, and ecological statistics.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */

import { fbm2d, hash2i } from './rng.js';
import { applyRemainsToWorld } from './remains.js';
import { computeDestinationBiomes, wadiPoints, sampleCatmullRom } from './biomes.js';
import { initRegions, updateRegionSleep, syncExternalAquifer, REGION_CONFIG, SAND_STORM_CONFIG } from './regions.js';
import { oasisLotOrigin, markStreetRingAroundRect, initOasisSocialPlaza } from './city-grid.js';
import { DEFAULT_PLAYER_APPEARANCE } from './villager-catalog.js';
import { createTutorialState, legacyTutorialState, zeroTutorialResources } from './tutorial.js';
import {
  FLORA,
  ECOLOGY_CONFIG,
  SPECIES,
  SPECIES_LIST,
  TOOL_SPECIES,
  STARTING_SEED_BANK,
  atStage,
  speciesByKey,
  speciesFor,
  PACE,
  stageFromVeg,
  getPlantRadius,
  getPlantNetworkWeight
} from './flora.js';

export {
  FLORA,
  ECOLOGY_CONFIG,
  SPECIES,
  SPECIES_LIST,
  TOOL_SPECIES,
  PLANTABLE_SPECIES,
  STARTING_SEED_BANK,
  speciesAt,
  speciesFor,
  speciesById,
  speciesByKey,
  seedCount,
  addSeeds,
  totalSeeds,
  plantFormOf,
  stageFromVeg,
  getPlantMaxHp,
  getPlantRadius,
  getPlantNetworkWeight,
  PACE,
  LAB_SPEED,
  ECO_SECONDS_PER_DAY,
  ecoScale,
  lifeAgeSeconds,
  fruitIntervalSeconds,
  FRUIT_CYCLE,
  SEED_MIN_DORMANCY_DAYS
} from './flora.js';
export {
  BIOME,
  BIOMES,
  BIOME_CONFIG,
  biomeById,
  biomeAt,
  biomeAllows,
  computeDestinationBiomes
} from './biomes.js';
export {
  REGION_CONFIG,
  SAND_STORM_CONFIG,
  WEATHER_NAMES,
  regionOf,
  focusRegion,
  wellRegion,
  springRegion,
  waterTableAt
} from './regions.js';

export const MAT = {
  ROCK: 0,
  SAND: 1,
  WET_SAND: 2,
  FERTILE: 3,
  ASH: 4,
  WATER: 5
};

export const STRUCT = {
  NONE: 0,
  CAMPFIRE: 1,
  CAMPFIRE_RINGED: 2,
  WINDBREAK: 3,
  HUT: 4,
  RUIN_HUT: 5,
  RUIN_FIRE: 6,
  WELL: 7,
  CROP: 8,
  KILN: 9,
  OVEN: 10,
  SMITH: 11,
  QUARRY: 12,
  WATER_POT: 13,
  WAREHOUSE: 14,
  MASON_STALL: 15,
  CARPENTER_STALL: 16,
  LUMBER_YARD: 17
};

// player toolbar, in hotkey order (1..5). 'seed' and 'tree' still work in applyTool for
// old callers; the toolbar plants every species through 'plant' and its seed drawer.
export const TOOLS = ['water', 'plant', 'harvest', 'campfire', 'hut'];

// lenha no começo do jogo (o mesmo que FIREWOOD_CONFIG.START em firewood.js)
const FIREWOOD_START = 6;

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Compute living water table elevation from aquifer ratio [0..1].
 * Ranges from -1.08 (empty) to -0.05 (full), always below >= +0.20 desert dunes.
 * @param {number} aquiferRatio
 * @returns {number}
 */
export function computeWaterTableH(aquiferRatio) {
  const r = Number.isFinite(aquiferRatio) ? clamp01(aquiferRatio) : 0;
  return -1.08 + r * 1.03;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export const MAP_SHAPES = ['basin', 'valley', 'canyon', 'twin_basin'];
export const MAP_SHAPE_LABELS = {
  basin: 'Bacia Circular',
  valley: 'Vale Alongado',
  canyon: 'Cânion Aberto',
  twin_basin: 'Bacia Dupla'
};

/**
 * Create a new DewKeeper valley world with deterministic terrain, spring pool, and optional era remains.
 * @param {{ size?: number, seed?: number, remains?: object|null, pace?: string, shape?: string, startMode?: string, branchRiver?: boolean|null, dryLake?: boolean|null }} [options]
 * @returns {object}
 */
export function createWorld({
  size = 64,
  seed = 1337,
  remains = null,
  pace = 'jogo',
  shape = 'basin',
  startMode = 'legacy',
  branchRiver = null,
  dryLake = null,
  playerAppearance = null,
  tutorial = false
} = {}) {
  const safeShape = MAP_SHAPES.includes(shape) ? shape : 'basin';
  const isOasisStart = startMode === 'oasis';
  const useBranch = branchRiver !== null ? Boolean(branchRiver) : (safeShape === 'valley' || safeShape === 'twin_basin');
  const useLake = dryLake !== null ? Boolean(dryLake) : (size >= 64 && safeShape !== 'basin');
  const n = size * size;

  const hmap = new Float32Array(n);
  const baseHmap = new Float32Array(n);
  const water = new Float32Array(n);
  const moisture = new Float32Array(n);
  const fertility = new Float32Array(n);
  const ash = new Float32Array(n);
  const veg = new Float32Array(n);
  const dryFuel = new Float32Array(n);
  const fire = new Float32Array(n);
  const shade = new Float32Array(n);
  const windShelter = new Float32Array(n);
  const flora = new Uint8Array(n);
  const species = new Uint8Array(n);
  const plantHp = new Float32Array(n);
  const plantStage = new Uint8Array(n);
  const plantFlags = new Uint8Array(n);
  const plantAge = new Float32Array(n);
  const dormantSeed = new Uint8Array(n);
  const dormantTimer = new Float32Array(n);
  const dormantSpecies = new Uint8Array(n);
  const fruitTimer = new Float32Array(n); // segundos de ecologia desde o último fruto (GDD §7.12)
  const wear = new Float32Array(n); // marcas de pisoteio (GDD §7.14)
  const wearIdle = new Float32Array(n); // segundos do relógio desde a última pisada
  const paved = new Uint8Array(n); // calçada assentada (GDD §7.14)
  const potWater = new Float32Array(n); // reserva de água nos vasos das cabanas (0..1)
  const suggestedPath = new Uint8Array(n); // trilha sugerida pelo jogador
  const bridgeWear = new Float32Array(n); // pontes pelo desejo em leitos/desníveis
  const bridgeIdle = new Float32Array(n); // tempo sem uso da ponte
  const bridgePaved = new Uint8Array(n); // ponte de pedra permanente
  const crops = new Float32Array(n); // crescimento de canteiros/roças (Bloco D1)
  const cropMulch = new Uint8Array(n); // cobertura morta de palha/feno nos canteiros
  const structRot = new Uint8Array(n); // para onde a construção está virada (0..3, a porta; GDD §7.15)
  const hutLevel = new Uint8Array(n); // nível da casa (0=Tenda de Palha .. 4=Casa de Pedra)
  const pathMask = new Uint8Array(n);
  const networkScore = new Float32Array(n);
  const struct = new Uint8Array(n);
  const mat = new Uint8Array(n);

  const wellX = isOasisStart ? Math.floor(size * 0.48) : Math.floor(size * 0.36);
  const wellY = isOasisStart ? Math.floor(size * 0.46) : Math.floor(size * 0.32);
  const springX = safeShape === 'valley'
    ? Math.floor(size * 0.32)
    : (safeShape === 'twin_basin' ? Math.floor(size * 0.36) : Math.floor(size * 0.5));
  const springY = Math.floor(size * 0.16);

  // 1. Sculpt rocky outer rim around arid undulating interior valley (macroforma escolhida pelo jogador — Bloco C1)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const nx = (x / (size - 1)) * 2 - 1;
      const ny = (y / (size - 1)) * 2 - 1;

      const organicWarp = (fbm2d(x * 0.08, y * 0.08, seed + 3) - 0.5) * 0.22;
      let radial;
      if (safeShape === 'valley') {
        const u = (nx * 0.72 + ny * 0.72) * 0.65;
        const v = (-nx * 0.72 + ny * 0.72) * 1.24;
        radial = Math.hypot(u, v) + organicWarp;
      } else if (safeShape === 'canyon') {
        radial = (ny > 0.45 ? Math.abs(nx) * 1.15 : Math.hypot(nx * 1.12, ny * 0.92)) + organicWarp;
      } else if (safeShape === 'twin_basin') {
        const b1 = Math.hypot((nx + 0.32) * 1.28, (ny + 0.22) * 1.18);
        const b2 = Math.hypot((nx - 0.32) * 1.28, (ny - 0.22) * 1.18);
        radial = Math.min(b1, b2) + organicWarp;
      } else {
        radial = Math.hypot(nx * 0.96, ny * 0.96) + organicWarp;
      }
      const borderMargin = x <= 1 || y <= 1 || x >= size - 2 || y >= size - 2;

      if (borderMargin || radial > 0.80) {
        const rockNoise = fbm2d(x * 0.11, y * 0.11, seed + 17);
        const rimFactor = borderMargin ? 1 : smoothstep(0.78, 0.95, radial);
        const rockH = 3.5 + rockNoise * 2.4 + rimFactor * 0.6;
        hmap[idx] = Math.min(6.5, Math.max(3.5, rockH));
        mat[idx] = MAT.ROCK;
      } else if (radial > 0.72) {
        // Rocky talus transition between interior sand and outer cliffs
        const t = smoothstep(0.72, 0.80, radial);
        const valleyH = 0.25 + fbm2d(x * 0.07, y * 0.07, seed + 11) * 1.05;
        const cliffH = 3.5 + fbm2d(x * 0.11, y * 0.11, seed + 17) * 1.4;
        const h = valleyH + (cliffH - valleyH) * t;
        hmap[idx] = h;
        mat[idx] = h > 2.2 ? MAT.ROCK : MAT.SAND;
      } else {
        const n1 = fbm2d(x * 0.07, y * 0.07, seed + 11);
        const n2 = fbm2d(x * 0.16, y * 0.16, seed + 29);
        let h = 0.24 + n1 * 0.92 + (n2 - 0.5) * 0.34;
        // Morrinhos e platôzinhos escalonados no interior (longe do oásis)
        const distWell = Math.hypot(x - wellX, y - wellY);
        if (distWell > 8.5) {
          const pSeed = (seed % 19) - 9;
          const mounds = [
            [size * 0.27 + pSeed * 0.25, size * 0.30, size * 0.095, 1.35],
            [size * 0.72 - pSeed * 0.25, size * 0.35, size * 0.105, 1.45],
            [size * 0.30 - pSeed * 0.2, size * 0.70, size * 0.09, 1.25],
            [size * 0.70 + pSeed * 0.2, size * 0.68, size * 0.10, 1.40]
          ];
          for (let m = 0; m < mounds.length; m++) {
            const [mx0, my0, mr, mh] = mounds[m];
            const d = Math.hypot(x - mx0, y - my0) / Math.max(1, mr);
            if (d < 1.15) {
              const sm = 1 - smoothstep(0.35, 1.15, d);
              // degrau tipo platô
              const plateau = Math.round(sm * 3) / 3 * 0.55 + sm * 0.45;
              h += mh * plateau;
            }
          }
        }
        hmap[idx] = Math.max(0.20, Math.min(2.65, h));
        mat[idx] = MAT.SAND;
      }
    }
  }

  // 1b. Carve natural dry wadi riverbed (north-to-south/diagonal) with 4 deep pools & connecting riffles
  const wadiPts = wadiPoints(size, springX, springY, { wellX, wellY, seed, shape: safeShape });
  const segLens = [];
  const cumLens = [0];
  let totalWadiLen = 0;
  for (let k = 0; k < wadiPts.length - 1; k++) {
    const slen = Math.hypot(wadiPts[k + 1][0] - wadiPts[k][0], wadiPts[k + 1][1] - wadiPts[k][1]) || 1;
    segLens.push(slen);
    totalWadiLen += slen;
    cumLens.push(totalWadiLen);
  }
  const poolCenters = [0.14, 0.39, 0.64, 0.88];
  const coreHalfW = Math.max(1.05, size * 0.024);
  const bankHalfW = Math.max(2.2, size * 0.055);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (mat[idx] === MAT.ROCK) continue;
      if (Math.hypot(x - wellX, y - wellY) <= 2.5) continue;

      let minDSq = Infinity;
      let bestS = 0;
      let bestT = 0;
      for (let s = 0; s < wadiPts.length - 1; s++) {
        const ax = wadiPts[s][0];
        const ay = wadiPts[s][1];
        const vx = wadiPts[s + 1][0] - ax;
        const vy = wadiPts[s + 1][1] - ay;
        const lenSq = vx * vx + vy * vy || 1;
        const t = clamp01(((x - ax) * vx + (y - ay) * vy) / lenSq);
        const dx = ax + vx * t - x;
        const dy = ay + vy * t - y;
        const dSq = dx * dx + dy * dy;
        if (dSq < minDSq) {
          minDSq = dSq;
          bestS = s;
          bestT = t;
        }
      }

      const d = Math.sqrt(minDSq);
      const wobble = (fbm2d(x * 0.14, y * 0.14, seed + 41) - 0.5) * 0.45;
      const effD = d + wobble;
      if (effD > bankHalfW) continue;

      const sProg = (cumLens[bestS] + bestT * segLens[bestS]) / Math.max(1, totalWadiLen);
      let poolBlend = 0;
      for (let k = 0; k < poolCenters.length; k++) {
        const uPool = (sProg - poolCenters[k]) / 0.055;
        const w = Math.exp(-uPool * uPool);
        if (w > poolBlend) poolBlend = w;
      }

      const noiseOffset = (fbm2d(x * 0.18, y * 0.18, seed + 53) - 0.5) * 0.08;
      const riffleH = -0.43 + noiseOffset;
      const poolH = -0.87 + noiseOffset;
      const coreH = riffleH + (poolH - riffleH) * poolBlend;

      if (effD <= coreHalfW) {
        hmap[idx] = Math.min(hmap[idx], coreH);
      } else {
        const u = clamp01((effD - coreHalfW) / (bankHalfW - coreHalfW));
        const sm = u * u * (3 - 2 * u);
        const wadiH = coreH + (hmap[idx] - coreH) * sm;
        if (wadiH < hmap[idx]) hmap[idx] = wadiH;
      }
    }
  }

  // 1c. Optional river bifurcation branch & downstream dry lake depression (Bloco C3)
  let lakeX = -1;
  let lakeY = -1;
  let lakeRadius = 0;
  if (useBranch) {
    const midPt = wadiPts[Math.floor(wadiPts.length * 0.6)] || [Math.floor(size * 0.5), Math.floor(size * 0.5)];
    const branchSide = midPt[0] >= wellX ? 1 : -1;
    const bx1 = Math.max(4, Math.min(size - 5, Math.round(midPt[0] + branchSide * size * 0.12)));
    const bx2 = Math.max(4, Math.min(size - 5, Math.round(midPt[0] + branchSide * size * 0.16)));
    const branchPts = sampleCatmullRom([
      midPt,
      [bx1, Math.floor(size * 0.64)],
      [bx2, Math.floor(size * 0.78)]
    ], 5);
    for (let y = 2; y < size - 2; y++) {
      for (let x = 2; x < size - 2; x++) {
        const idx = y * size + x;
        if (mat[idx] === MAT.ROCK) continue;
        if (Math.hypot(x - wellX, y - wellY) <= 3.0) continue;
        let minD = Infinity;
        for (let s = 0; s < branchPts.length - 1; s++) {
          const [ax, ay] = branchPts[s];
          const [bx, by] = branchPts[s + 1];
          const vx = bx - ax, vy = by - ay;
          const t = clamp01(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1));
          const d = Math.hypot(ax + vx * t - x, ay + vy * t - y);
          if (d < minD) minD = d;
        }
        if (minD <= bankHalfW * 0.85) {
          const u = clamp01(minD / (bankHalfW * 0.85));
          const bh = -0.52 + (hmap[idx] + 0.52) * (u * u * (3 - 2 * u));
          if (bh < hmap[idx]) hmap[idx] = bh;
        }
      }
    }
  }
  if (useLake) {
    const endPt = wadiPts[wadiPts.length - 1] || [Math.floor(size * 0.55), Math.floor(size * 0.78)];
    lakeX = Math.max(6, Math.min(size - 7, Math.round(endPt[0])));
    lakeY = Math.max(6, Math.min(size - 7, Math.round(endPt[1])));
    lakeRadius = Math.max(3.5, Math.min(11, Math.round(size * 0.065)));
    for (let y = Math.max(2, lakeY - lakeRadius - 2); y <= Math.min(size - 3, lakeY + lakeRadius + 2); y++) {
      for (let x = Math.max(2, lakeX - lakeRadius - 2); x <= Math.min(size - 3, lakeX + lakeRadius + 2); x++) {
        const idx = y * size + x;
        if (mat[idx] === MAT.ROCK) continue;
        if (Math.hypot(x - wellX, y - wellY) <= 3.5) continue;
        const d = Math.hypot(x - lakeX, y - lakeY) / lakeRadius;
        if (d < 1.15) {
          const sm = smoothstep(0, 1.15, d);
          const lh = -0.78 + (hmap[idx] + 0.78) * sm;
          if (lh < hmap[idx]) hmap[idx] = lh;
        }
      }
    }
  }

  // 2. Place Stone Well OR central non-drying Oasis (Bloco C2), starter flora oasis, and distant dry scrub
  const oasisCells = [];
  const trickleWaterX = wellX + 1;
  const trickleWaterY = wellY;
  const trickleDampX = wellX + 1;
  const trickleDampY = wellY + 1;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (mat[idx] === MAT.ROCK) continue;

      const r = Math.hypot(x - wellX, y - wellY);
      const isWell = x === wellX && y === wellY;
      const isTrickleWater = x === trickleWaterX && y === trickleWaterY;
      const isTrickleDamp = x === trickleDampX && y === trickleDampY;

      if (isWell) {
        if (isOasisStart) {
          hmap[idx] = -0.35;
          mat[idx] = MAT.WATER;
          struct[idx] = STRUCT.NONE;
          water[idx] = 0.44;
          moisture[idx] = 0.78;
          oasisCells.push(idx);
        } else {
          hmap[idx] = 0.35;
          mat[idx] = MAT.SAND;
          struct[idx] = STRUCT.WELL;
          water[idx] = 0;
          moisture[idx] = 0.25;
        }
      } else if (isTrickleWater) {
        hmap[idx] = -0.35;
        water[idx] = 0.42;
        moisture[idx] = 0.65;
        mat[idx] = MAT.WATER;
        if (isOasisStart) oasisCells.push(idx);
      } else if (isTrickleDamp) {
        if (isOasisStart) {
          hmap[idx] = -0.28;
          water[idx] = 0.36;
          moisture[idx] = 0.72;
          mat[idx] = MAT.WATER;
          oasisCells.push(idx);
        } else {
          hmap[idx] = Math.max(0.12, Math.min(0.28, hmap[idx]));
          moisture[idx] = 0.45;
          mat[idx] = MAT.WET_SAND;
        }
      } else if (r <= 2.4) {
        // Surrounding ring holds the tiny trickle neatly without flooding
        hmap[idx] = Math.max(0.25, hmap[idx]);
        moisture[idx] = Math.max(moisture[idx], 0.34);
        mat[idx] = MAT.WET_SAND;
      } else if (r <= 4.2) {
        moisture[idx] = Math.max(moisture[idx], 0.24);
        mat[idx] = MAT.WET_SAND;
      }

      // Starter damp FLORA.GRASS patches around the well rim
      if (!isWell && !isTrickleWater && r > 1.8 && r <= 4.2 && water[idx] <= 0.1) {
        const isAnchorGrass = (x === wellX - 2 && y === wellY) || (x === wellX - 2 && y === wellY + 1);
        if (isAnchorGrass || hash2i(x, y, seed + 77) < 0.28) {
          flora[idx] = FLORA.GRASS;
          veg[idx] = 0.45;
          moisture[idx] = Math.max(moisture[idx], 0.34);
          fertility[idx] = Math.max(fertility[idx], 0.35);
          mat[idx] = MAT.FERTILE;
        }
      }

      // Sparse starter dry scrub further away from the well for wind/fire dynamics
      if (r > 4.2 && r <= 8.2 && flora[idx] === FLORA.NONE && struct[idx] === STRUCT.NONE) {
        if (hash2i(x, y, seed + 131) < 0.14) {
          dryFuel[idx] = 0.28 + hash2i(x, y, seed + 149) * 0.22;
        }
      }
    }
  }

  // Deterministic starter BUSH and adult TREE on the well rim
  const bushX = wellX - 4;
  const bushY = wellY + 1;
  if (bushX >= 0 && bushX < size && bushY >= 0 && bushY < size) {
    const bIdx = bushY * size + bushX;
    if (mat[bIdx] !== MAT.ROCK && mat[bIdx] !== MAT.WATER && struct[bIdx] === STRUCT.NONE) {
      flora[bIdx] = FLORA.BUSH;
      species[bIdx] = SPECIES.COMMON_BUSH;
      veg[bIdx] = 0.60;
      plantStage[bIdx] = 1;
      plantHp[bIdx] = 75;
      plantFlags[bIdx] = 0;
      moisture[bIdx] = Math.max(moisture[bIdx], 0.36);
      fertility[bIdx] = Math.max(fertility[bIdx], 0.38);
      dryFuel[bIdx] = 0;
      mat[bIdx] = MAT.FERTILE;
    }
  }

  let oasisTreeIdx = -1;
  const treeX = wellX + 4;
  const treeY = wellY - 1;
  if (treeX >= 0 && treeX < size && treeY >= 0 && treeY < size) {
    const tIdx = treeY * size + treeX;
    if (mat[tIdx] !== MAT.ROCK && mat[tIdx] !== MAT.WATER && struct[tIdx] === STRUCT.NONE) {
      oasisTreeIdx = tIdx;
      flora[tIdx] = FLORA.TREE;
      species[tIdx] = SPECIES.COMMON_TREE;
      veg[tIdx] = 0.82;
      plantStage[tIdx] = 2;
      plantHp[tIdx] = 95;
      plantFlags[tIdx] = 0;
      moisture[tIdx] = Math.max(moisture[tIdx], 0.38);
      fertility[tIdx] = Math.max(fertility[tIdx], 0.42);
      dryFuel[tIdx] = 0;
      mat[tIdx] = MAT.FERTILE;
    }
  }

  // C5. Caverninha / Pedreira encostada na borda rochosa (fonte contínua de pedra e carvão)
  let quarryX = -1;
  let quarryY = -1;
  if (size >= 32) {
    const qyMin = Math.floor(size * 0.36);
    const qyMax = Math.floor(size * 0.64);
    const qxMin = 3;
    const qxMax = Math.floor(size * 0.28);
    for (let y = qyMin; y <= qyMax && quarryX < 0; y++) {
      for (let x = qxMin; x <= qxMax; x++) {
        const idx = y * size + x;
        if (mat[idx] !== MAT.SAND || struct[idx] !== STRUCT.NONE || water[idx] > 0.05) continue;
        if (Math.hypot(x - wellX, y - wellY) < 9) continue;
        const leftRock = x > 0 && mat[y * size + (x - 1)] === MAT.ROCK;
        const rightSand = x + 1 < size && mat[y * size + (x + 1)] === MAT.SAND;
        if (leftRock && rightSand) {
          quarryX = x;
          quarryY = y;
          break;
        }
      }
    }
    if (quarryX < 0) {
      quarryX = Math.max(3, Math.floor(size * 0.17));
      quarryY = Math.floor(size * 0.50);
    }
    const qIdx = quarryY * size + quarryX;
    mat[qIdx] = MAT.SAND;
    hmap[qIdx] = Math.max(0.35, Math.min(1.1, hmap[qIdx]));
    flora[qIdx] = FLORA.NONE;
    veg[qIdx] = 0;
    struct[qIdx] = STRUCT.QUARRY;
  }

  // C4. Procedural stone outcrops and ancient ruins scattered sparsely across large or non-basin maps
  if (size >= 100 || safeShape !== 'basin') {
    const step = size >= 100 ? 22 : 10;
    for (let y = 8; y < size - 8; y += step) {
      for (let x = 8; x < size - 8; x += step) {
        const jx = x + Math.floor(hash2i(x, y, seed + 601) * Math.max(1, step - 4));
        const jy = y + Math.floor(hash2i(x, y, seed + 607) * Math.max(1, step - 4));
        if (jx < 5 || jy < 5 || jx >= size - 5 || jy >= size - 5) continue;
        const idx = jy * size + jx;
        if (mat[idx] !== MAT.SAND || struct[idx] !== STRUCT.NONE || flora[idx] !== FLORA.NONE) continue;
        if (hmap[idx] < 0.22 || water[idx] > 0.05) continue;
        if (Math.hypot(jx - wellX, jy - wellY) < 14) continue;
        if (lakeRadius > 0 && Math.hypot(jx - lakeX, jy - lakeY) < lakeRadius + 4) continue;
        const roll = hash2i(jx, jy, seed + 613);
        if (roll < 0.04) {
          // Harvestable low stone outcrop (hmap <= 2.2 so gather/harvest can mine it cleanly)
          mat[idx] = MAT.ROCK;
          hmap[idx] = 1.35 + hash2i(jx, jy, seed + 619) * 0.45;
        } else if (roll < 0.055) {
          struct[idx] = roll < 0.048 ? STRUCT.RUIN_HUT : STRUCT.RUIN_FIRE;
        }
      }
    }
  }

  // Record base terrain height after initial ground + wadi + well trickle carving, before era remains
  baseHmap.set(hmap);

  const initialAquiferHp = 26;
  const initialAquiferMax = 100;
  const initialAquiferRatio = initialAquiferHp / initialAquiferMax;
  const initialWaterTableH = computeWaterTableH(initialAquiferRatio);

  // Initialize deepest wadi pockets below the initial water table
  for (let i = 0; i < n; i++) {
    if (mat[i] !== MAT.ROCK && struct[i] !== STRUCT.WELL && hmap[i] < initialWaterTableH) {
      const depth = Math.min(0.85, (initialWaterTableH - hmap[i]) + 0.06);
      if (depth > water[i]) {
        water[i] = depth;
        moisture[i] = Math.max(moisture[i], Math.min(1, 0.72 + depth * 0.35));
        if (depth > 0.12) mat[i] = MAT.WATER;
      }
    }
  }

  // Oásis como Quarteirão Zero (2x2 módulos = 10x10) cercado por rua sugerida de 3 tiles
  if (isOasisStart && size >= 48) {
    const oas = oasisLotOrigin({ size, wellX, wellY });
    markStreetRingAroundRect({ size, mat, hmap, water, suggestedPath }, oas.x, oas.y, oas.w, oas.h);
  }

  const world = {
    size,
    seed,
    // ritmo da ecologia: 'jogo' (base) ou 'lab' (12x)
    pace: pace in PACE ? pace : 'jogo',
    generation: remains ? (remains.generation || 1) + 1 : 1,
    timeOfDay: 7.5,
    day: 1,
    simTime: 0,
    windAngle: Math.PI * 0.35,
    windStrength: 0.24,
    weather: 'dry',
    weatherOverride: null,
    dewPulseActive: false,
    springAwakened: false,
    springActive: false,
    springFlowRate: 1.6,
    wellX,
    wellY,
    shape: safeShape,
    wadiPts,
    startMode: isOasisStart ? 'oasis' : 'legacy',
    oasisPhase: 1,
    oasisCells,
    oasisTreeIdx,
    quarryX,
    quarryY,
    wellBoosted: false,
    lakeX,
    lakeY,
    lakeRadius,
    springX,
    springY,
    aquiferHp: initialAquiferHp,
    aquiferMax: initialAquiferMax,
    aquiferRatio: initialAquiferRatio,
    waterTableH: initialWaterTableH,
    aquiferRegenRate: 0,
    aquiferDrainRate: 0,
    bucketWater: 4,
    bucketMax: 6,
    seeds: 14,
    // seeds of the special species (algaroba, salgueiro...); the common bush and tree use `seeds`
    seedBank: { ...STARTING_SEED_BANK },
    wood: 10,
    // lenha: combustível das fogueiras (GDD §7.15)
    firewood: FIREWOOD_START,
    food: 0,
    cookedFood: 0,
    straw: 0,
    charcoal: 0,
    ore: 0,
    tools: 0,
    eggs: 0,
    eggDrops: [],
    _eggSeq: 0,
    director: null,
    villagers: [],
    visitors: [],
    returningVisitors: [],
    alumniVisitors: [],
    visitorSpawnCooldown: 600,
    discoveredVillagers: [],
    discoveredFauna: [],
    fauna: [],
    caravan: null,
    merchantRelations: {},
    recruitedMerchants: [],
    discoveredCollectibles: [],
    collectibleInventory: {},
    socialArt: [],
    hutUpgrades: [],
    houseFurniture: {},
    playerAppearance: {
      ...DEFAULT_PLAYER_APPEARANCE,
      ...(playerAppearance && typeof playerAppearance === 'object' ? playerAppearance : {})
    },
    playerProfession: null,
    resourceReserves: {},
    resourcePriority: null,
    warehousePallets: ['wood', 'stone'],
    firesLit: true,
    fireBurnDebt: 0,
    stone: 8,
    lastEvent: null,
    collapsed: false,
    collapseReason: null,
    hmap,
    baseHmap,
    water,
    moisture,
    fertility,
    ash,
    veg,
    dryFuel,
    fire,
    shade,
    windShelter,
    flora,
    species,
    plantHp,
    plantStage,
    plantFlags,
    plantAge,
    dormantSeed,
    dormantTimer,
    dormantSpecies,
    fruitTimer,
    wear,
    wearIdle,
    paved,
    potWater,
    suggestedPath,
    waypoints: [],
    waypointEdges: [],
    bridgeWear,
    bridgeIdle,
    bridgePaved,
    crops,
    cropMulch,
    structRot,
    hutLevel,
    pathMask,
    networkScore,
    struct,
    mat,
    stats: {
      greenRatio: 0,
      waterRatio: 0,
      dryFuelRatio: 0,
      avgMoisture: 0,
      activeFires: 0,
      vegCount: 0,
      hutCount: 0,
      treeCount: 0,
      bushCount: 0,
      grassCount: 0,
      dryTreeCount: 0,
      dryBushCount: 0,
      bloomCount: 0,
      fruitCount: 0,
      stableGroveCount: 0,
      swaleWaterCells: 0,
      spongeCells: 0,
      envSafety: 0,
      sandRisk: 1,
      aquiferRatio: initialAquiferRatio
    },
    worldFacts: [],
    _stepCount: 0,
    _waterDelta: new Float32Array(n),
    _moistDelta: new Float32Array(n),
    _fireDelta: new Float32Array(n),
    _rockShelter: new Float32Array(n),
    _bioShelter: new Float32Array(n),
    _dryShelter: new Float32Array(n),
    _hutCells: [],
    _campfireCells: [],
    _stableGroveCount: 0
  };

  if (remains) {
    applyRemainsToWorld(world, remains);
  }

  // bioma de destino de cada tile (GDD §7.12): o que ele seria se estivesse vivo
  world.biome = computeDestinationBiomes(world, MAT);
  initRegions(world, MAT);

  if (isOasisStart && size >= 48) {
    initOasisSocialPlaza(world);
  }
  recomputeCoverFields(world);
  recomputeStats(world);

  // Tutorial só em vale novo pedido explicitamente: começa zerado e as
  // quests abastecem. Vestígios/era nova e mundos de teste não veem missões.
  if (tutorial && !remains) {
    world.tutorial = createTutorialState();
    zeroTutorialResources(world);
  } else {
    world.tutorial = legacyTutorialState();
  }

  return world;
}

/**
 * Compute ecological soil water-retention score [-2..+3] for cell i.
 * Huts stabilize nearby soil to at least 0 within HUT_STABILIZE_RADIUS.
 * @param {object} world
 * @param {number} i
 * @returns {number}
 */
export function getSoilRetention(world, i) {
  const { size, water, flora, veg, fertility, mat, ash } = world;
  const fl = flora ? flora[i] : FLORA.NONE;
  let score = -2;

  if (water[i] > 0.12) {
    score = 3;
  } else if (fl === FLORA.GRASS) {
    score = veg[i] >= 0.72 ? 2 : (veg[i] >= 0.35 ? 1 : 0);
  } else if (fl === FLORA.BUSH || fl === FLORA.TREE) {
    score = fertility[i] >= 0.45 ? 2 : (fertility[i] >= 0.2 ? 1 : 0);
  } else if (mat[i] === MAT.FERTILE) {
    score = fertility[i] >= 0.65 ? 1 : 0;
  } else if (mat[i] === MAT.ASH || ash[i] > 0.12) {
    score = -1;
  }

  const hutCells = world._hutCells;
  if (hutCells && hutCells.length > 0) {
    const x = i % size;
    const y = (i / size) | 0;
    for (let k = 0; k < hutCells.length; k++) {
      const h = hutCells[k];
      if (Math.hypot(x - h.x, y - h.y) <= ECOLOGY_CONFIG.HUT_STABILIZE_RADIUS) {
        score = Math.max(0, score);
        break;
      }
    }
  }

  return score;
}

function resolvePlantStage(world, i, fl, sp) {
  if (fl !== FLORA.TREE && fl !== FLORA.BUSH) return 0;
  const raw = world.plantStage ? world.plantStage[i] : 0;
  const v = world.veg ? world.veg[i] : 0;
  return Math.max(raw, stageFromVeg(sp, v));
}

function collectPlantComponents(world, excludeIdx = -1) {
  const { size, flora, species } = world;
  const n = size * size;
  const nodes = [];
  if (!flora) return { nodes, compIds: [], compWeights: [] };

  for (let i = 0; i < n; i++) {
    if (i === excludeIdx) continue;
    const fl = flora[i];
    if (fl !== FLORA.BUSH && fl !== FLORA.TREE) continue;
    const sp = speciesFor(fl, species ? species[i] : 0);
    const stage = resolvePlantStage(world, i, fl, sp);
    nodes.push({
      idx: i,
      x: i % size,
      y: (i / size) | 0,
      fl,
      stage,
      r: getPlantRadius(fl, stage, sp),
      w: getPlantNetworkWeight(fl, stage, sp)
    });
  }

  const count = nodes.length;
  const compIds = new Int32Array(count);
  compIds.fill(-1);
  const compWeights = [];
  const queue = [];

  for (let i = 0; i < count; i++) {
    if (compIds[i] !== -1) continue;
    const cid = compWeights.length;
    compIds[i] = cid;
    let totalW = 0;
    queue.length = 0;
    queue.push(i);
    let head = 0;
    while (head < queue.length) {
      const curIdx = queue[head++];
      const a = nodes[curIdx];
      totalW += a.w;
      for (let j = 0; j < count; j++) {
        if (compIds[j] !== -1) continue;
        const b = nodes[j];
        const reach = Math.max(1.5, a.r + b.r);
        if (Math.hypot(a.x - b.x, a.y - b.y) <= reach) {
          compIds[j] = cid;
          queue.push(j);
        }
      }
    }
    compWeights.push(totalW);
  }

  return { nodes, compIds, compWeights };
}

/**
 * Recompute connected plant network weights across all living BUSH and TREE cells.
 * @param {object} world
 */
export function recomputePlantNetworks(world) {
  const n = world.size * world.size;
  if (!world.networkScore || world.networkScore.length !== n) {
    world.networkScore = new Float32Array(n);
  } else {
    world.networkScore.fill(0);
  }

  const { nodes, compIds, compWeights } = collectPlantComponents(world);
  for (let i = 0; i < nodes.length; i++) {
    world.networkScore[nodes[i].idx] = compWeights[compIds[i]];
  }

  let stableGroves = 0;
  for (let c = 0; c < compWeights.length; c++) {
    if (compWeights[c] >= ECOLOGY_CONFIG.GROVE_STABILITY_TARGET) {
      stableGroves++;
    }
  }
  world._stableGroveCount = stableGroves;
}

/**
 * Preview the ecological network score and direct links when placing a mature TREE or BUSH at (gx, gy).
 * @param {object} world
 * @param {number} gx
 * @param {number} gy
 * @param {string} tool
 * @returns {{ radius: number, noSpreadRadius: number, score: number, target: number, stable: boolean, links: Array<{ x: number, y: number, flora: number, stage: number }> }}
 */
export function previewPlantNetwork(world, gx, gy, tool) {
  const x = Math.floor(gx);
  const y = Math.floor(gy);
  // tool is 'seed' / 'tree', or the key of a species (Plantar)
  const sp = TOOL_SPECIES[tool] || speciesByKey(tool) || TOOL_SPECIES.seed;
  const adultStage = sp.stageVeg.length;
  const rNew = atStage(sp.radius, adultStage);
  const noSpreadRadius = sp.noSpreadRadius;
  const wNew = atStage(sp.weight, adultStage);
  const idx = (x >= 0 && x < world.size && y >= 0 && y < world.size) ? (y * world.size + x) : -1;

  const { nodes, compIds, compWeights } = collectPlantComponents(world, idx);
  const touchedComps = new Set();
  const links = [];

  for (let i = 0; i < nodes.length; i++) {
    const member = nodes[i];
    const dist = Math.hypot(x - member.x, y - member.y);
    if (dist <= rNew + member.r) {
      touchedComps.add(compIds[i]);
      links.push({ x: member.x, y: member.y, flora: member.fl, stage: member.stage });
    }
  }

  let score = wNew;
  for (const cid of touchedComps) {
    score += compWeights[cid];
  }

  return {
    radius: rNew,
    noSpreadRadius,
    score,
    target: ECOLOGY_CONFIG.GROVE_STABILITY_TARGET,
    stable: score >= ECOLOGY_CONFIG.GROVE_STABILITY_TARGET,
    links
  };
}

/**
 * Recompute directional shade and leeward wind-shelter cover fields across the grid.
 * @param {object} world
 */
export function recomputeCoverFields(world) {
  const { size, shade, windShelter, struct, veg, mat, hmap, windAngle, timeOfDay } = world;
  const flora = world.flora;
  const species = world.species;
  const n = size * size;
  if (!world._rockShelter || world._rockShelter.length !== n) {
    world._rockShelter = new Float32Array(n);
  }
  if (!world._bioShelter || world._bioShelter.length !== n) {
    world._bioShelter = new Float32Array(n);
  }
  if (!world._dryShelter || world._dryShelter.length !== n) {
    world._dryShelter = new Float32Array(n);
  }
  const rockShelter = world._rockShelter;
  const bioShelter = world._bioShelter;
  const dryShelter = world._dryShelter;
  shade.fill(0);
  windShelter.fill(0);
  rockShelter.fill(0);
  bioShelter.fill(0);
  dryShelter.fill(0);
  world._hutCells = [];
  world._campfireCells = [];

  // Sun casts directional shade during daylight; canopy shade always applies under/around cover
  const isDay = timeOfDay >= 5.0 && timeOfDay <= 19.5;
  const sunPhase = isDay ? ((timeOfDay - 5.0) / 14.5) * Math.PI : Math.PI * 0.5;
  const sunDirX = -Math.cos(sunPhase);
  const sunDirY = 0.35;
  const sunLen = Math.hypot(sunDirX, sunDirY) || 1;
  const sx = sunDirX / sunLen;
  const sy = sunDirY / sunLen;

  const wx = Math.cos(windAngle);
  const wy = Math.sin(windAngle);

  // só as regiões acordadas e as vizinhas (GDD §7.13); sem regiões, o mapa todo
  const coverRS = world.regionSize || size;
  const coverSpans = world._nearSpans || null;
  for (let y = 0; y < size; y++) {
    const span = coverSpans ? coverSpans[(y / coverRS) | 0] : [0, size];
    for (let k = 0; k < span.length; k += 2) for (let x = span[k]; x < span[k + 1]; x++) {
      const idx = y * size + x;
      const st = struct[idx];
      const v = veg[idx];
      const fl = flora ? flora[idx] : FLORA.NONE;
      const isRock = mat[idx] === MAT.ROCK && hmap[idx] > 1.8;

      if (st === STRUCT.HUT) {
        world._hutCells.push({ x, y, idx });
      } else if (st === STRUCT.CAMPFIRE || st === STRUCT.CAMPFIRE_RINGED) {
        world._campfireCells.push({ x, y, idx });
      }

      // 1. Directional shade from HUT, WINDBREAK (legacy), and living trees/bushes (per species & stage)
      let shadeReach = 0;
      let shadeStrength = 0;
      const sp = (fl === FLORA.TREE || fl === FLORA.BUSH) ? speciesFor(fl, species ? species[idx] : 0) : null;
      const spStage = sp ? resolvePlantStage(world, idx, fl, sp) : 0;
      const spShade = sp ? atStage(sp.shade, spStage) : null;
      const spShelter = sp ? atStage(sp.shelter, spStage) : null;
      if (st === STRUCT.HUT) {
        shadeReach = 3;
        shadeStrength = 0.92;
      } else if (st === STRUCT.WINDBREAK) {
        shadeReach = 2;
        shadeStrength = 0.72;
      } else if (spShade) {
        if (v >= spShade.minVeg) {
          shadeReach = spShade.reach;
          shadeStrength = spShade.base + spShade.perVeg * v;
        }
      } else if (!flora && v >= 0.45) {
        shadeReach = v >= 0.75 ? 2 : 1;
        shadeStrength = 0.45 + 0.40 * v;
      }

      if (shadeReach > 0) {
        if (shadeStrength > shade[idx]) {
          shade[idx] = shadeStrength;
        }
        // Immediate 1-cell ambient shadow around cover
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            if (ox === 0 && oy === 0) continue;
            const nx = x + ox;
            const ny = y + oy;
            if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
            const ni = ny * size + nx;
            const amb = shadeStrength * 0.48;
            if (amb > shade[ni]) shade[ni] = amb;
          }
        }
        // Directional shadow projection [1..3] cells
        for (let step = 1; step <= shadeReach; step++) {
          const nx = Math.round(x + sx * step);
          const ny = Math.round(y + sy * step);
          if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
          const ni = ny * size + nx;
          const falloff = 1 - (step - 1) / (shadeReach + 0.6);
          const val = shadeStrength * falloff * (isDay ? 0.9 : 0.45);
          if (val > shade[ni]) shade[ni] = val;
        }
      }

      // Strong shade & windbreak aura within HUT_STABILIZE_RADIUS (3) around HUT
      if (st === STRUCT.HUT) {
        const hutR = ECOLOGY_CONFIG.HUT_STABILIZE_RADIUS;
        for (let oy = -hutR; oy <= hutR; oy++) {
          for (let ox = -hutR; ox <= hutR; ox++) {
            const d = Math.hypot(ox, oy);
            if (d > hutR) continue;
            const nx = x + ox;
            const ny = y + oy;
            if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
            const ni = ny * size + nx;
            const val = 0.92 * (1 - d / (hutR + 1.2));
            if (val > shade[ni]) shade[ni] = val;
            if (val > windShelter[ni]) windShelter[ni] = val;
            if (val > bioShelter[ni]) bioShelter[ni] = val;
          }
        }
      }

      // Dry flora windbreak: 1-tile perimeter + 1 leeward tile at strength 0.55 (inert, non-sponge)
      if (fl === FLORA.DRY_BUSH || fl === FLORA.DRY_TREE) {
        const dryStrength = 0.55;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const nx = x + ox;
            const ny = y + oy;
            if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
            const ni = ny * size + nx;
            if (dryStrength > windShelter[ni]) windShelter[ni] = dryStrength;
            if (dryStrength > dryShelter[ni]) dryShelter[ni] = dryStrength;
          }
        }
        const lx = Math.round(x + wx);
        const ly = Math.round(y + wy);
        if (lx >= 0 && lx < size && ly >= 0 && ly < size) {
          const li = ly * size + lx;
          if (dryStrength > windShelter[li]) windShelter[li] = dryStrength;
          if (dryStrength > dryShelter[li]) dryShelter[li] = dryStrength;
        }
      }

      // 2. Leeward wind shelter (1-5 cells along windAngle)
      let shelterReach = 0;
      let shelterStrength = 0;
      if (st === STRUCT.HUT) {
        shelterReach = 5;
        shelterStrength = 0.92;
      } else if (st === STRUCT.WINDBREAK) {
        shelterReach = 4;
        shelterStrength = 0.88;
      } else if (isRock) {
        shelterReach = 4;
        shelterStrength = 0.80;
      } else if (spShelter) {
        if (v >= spShelter.minVeg) {
          shelterReach = spShelter.reach;
          shelterStrength = spShelter.base + spShelter.perVeg * v;
        }
      } else if (!flora && v >= 0.60) {
        shelterReach = 3;
        shelterStrength = 0.55 + 0.30 * v;
      }

      if (shelterReach > 0) {
        if (!isRock) {
          const selfVal = shelterStrength * 0.75;
          if (selfVal > windShelter[idx]) windShelter[idx] = selfVal;
          if (selfVal > bioShelter[idx]) bioShelter[idx] = selfVal;
        }
        const perpX = -wy;
        const perpY = wx;
        const hasLateralCone =
          st === STRUCT.HUT ||
          st === STRUCT.WINDBREAK ||
          Boolean(spShelter && spShelter.lateral);

        for (let step = 1; step <= shelterReach; step++) {
          const falloff = 1 - (step - 0.5) / (shelterReach + 0.8);
          const coreVal = shelterStrength * falloff;
          const cx = x + wx * step;
          const cy = y + wy * step;

          const gx = Math.round(cx);
          const gy = Math.round(cy);
          if (gx >= 0 && gx < size && gy >= 0 && gy < size) {
            const ni = gy * size + gx;
            if (coreVal > windShelter[ni]) windShelter[ni] = coreVal;
            if (isRock) {
              if (coreVal > rockShelter[ni]) rockShelter[ni] = coreVal;
            } else if (coreVal > bioShelter[ni]) {
              bioShelter[ni] = coreVal;
            }
          }

          // Subtle lateral shelter cone behind huts, windbreaks, and mature trees
          if (hasLateralCone) {
            for (const side of [-1, 1]) {
              const lx = Math.round(cx + perpX * side);
              const ly = Math.round(cy + perpY * side);
              if (lx >= 0 && lx < size && ly >= 0 && ly < size) {
                const li = ly * size + lx;
                const sideVal = coreVal * 0.55;
                if (sideVal > windShelter[li]) windShelter[li] = sideVal;
                if (sideVal > bioShelter[li]) bioShelter[li] = sideVal;
              }
            }
          }
        }
      }
    }
  }

  recomputePlantNetworks(world);
}

/**
 * Recompute aggregate ecological and structural statistics in world.stats.
 * Por região (GDD §7.13): cada região guarda a sua contagem; uma região dormindo e longe de
 * qualquer região acordada não muda, então a contagem dela é reaproveitada.
 * @param {object} world
 * @param {boolean} [partial=false] true: só reconta as regiões acordadas e as vizinhas delas
 *   (o passo da simulação); false: reconta tudo (ferramentas, carregar, criar).
 */
export function recomputeStats(world, partial = false) {
  const { size, stats } = world;
  const n = size * size;
  const rs = world.regionStats;
  if (rs) syncExternalAquifer(world);
  const RS = rs ? world.regionSize : size;
  const rw = rs ? world.regionW : 1;
  const rn = rw * rw;
  const NSP = SPECIES_LIST.length + 1;
  if (!world._regionAcc || world._regionAcc.length !== rn * ACC_K) {
    world._regionAcc = new Float64Array(rn * ACC_K);
    world._regionSpecies = new Float64Array(rn * NSP);
    partial = false;
  }
  const acc = world._regionAcc;
  const spAcc = world._regionSpecies;

  const active = rs ? world.regionActive : null;
  for (let ry = 0; ry < rw; ry++) {
    for (let rx = 0; rx < rw; rx++) {
      const r = ry * rw + rx;
      if (partial && active) {
        // reconta se ela ou alguma vizinha está acordada (algo pode ter chegado pela borda)
        let near = false;
        for (let oy = -1; oy <= 1 && !near; oy++) {
          const ny = ry + oy;
          if (ny < 0 || ny >= rw) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = rx + ox;
            if (nx >= 0 && nx < rw && active[ny * rw + nx]) { near = true; break; }
          }
        }
        if (!near) continue;
      }
      scanRegionStats(world, r, rx * RS, Math.min(size, (rx + 1) * RS), ry * RS, Math.min(size, (ry + 1) * RS), acc, spAcc, NSP);
    }
  }

  // soma das regiões
  const tot = new Float64Array(ACC_K);
  const speciesCounts = new Array(NSP).fill(0);
  for (let r = 0; r < rn; r++) {
    const b = r * ACC_K;
    for (let k = 0; k < ACC_K; k++) tot[k] += acc[b + k];
    for (let s = 0; s < NSP; s++) speciesCounts[s] += spAcc[r * NSP + s];
    if (rs) {
      rs.valley[r] = acc[b + A.VALLEY];
      rs.green[r] = acc[b + A.VEG];
      rs.water[r] = acc[b + A.WATER];
      rs.woody[r] = acc[b + A.WOODY];
      rs.grass[r] = acc[b + A.GRASS];
      rs.sponge[r] = acc[b + A.SPONGE];
      rs.speciesRegen[r] = acc[b + A.SP_REGEN];
      rs.canalCells[r] = acc[b + A.CANAL];
      rs.canalShelter[r] = acc[b + A.CANAL_SHELTER];
      rs.alive[r] = acc[b + A.ALIVE] > 0 ? 1 : 0;
    }
  }

  const valleyCount = tot[A.VALLEY];
  const denom = valleyCount > 0 ? valleyCount : n;
  const aquiferRatio = world.aquiferMax > 0 ? clamp01((world.aquiferHp ?? 0) / world.aquiferMax) : 0;
  stats.woodyWeight = tot[A.WOODY];
  stats.greenRatio = tot[A.VEG] / denom;
  stats.waterRatio = tot[A.WATER] / denom;
  stats.dryFuelRatio = tot[A.DRY_FUEL] / denom;
  stats.avgMoisture = tot[A.MOISTURE] / denom;
  stats.activeFires = tot[A.FIRES];
  stats.vegCount = tot[A.VEG];
  stats.hutCount = tot[A.HUTS];
  stats.treeCount = tot[A.TREES];
  stats.bushCount = tot[A.BUSHES];
  stats.grassCount = tot[A.GRASS];
  stats.dryTreeCount = tot[A.DRY_TREES];
  stats.dryBushCount = tot[A.DRY_BUSHES];
  stats.bloomCount = tot[A.BLOOM];
  stats.fruitCount = tot[A.FRUIT];
  stats.stableGroveCount = world._stableGroveCount || 0;
  stats.swaleWaterCells = tot[A.SWALE];
  stats.spongeCells = tot[A.SPONGE];
  stats.aquiferRatio = aquiferRatio;
  world._speciesCounts = speciesCounts;
  if (rs) {
    // o lençol de cada região já espelha o do poço em world.aquiferHp/waterTableH
    updateRegionSleep(world);
  } else {
    world.aquiferRatio = aquiferRatio;
    world.waterTableH = computeWaterTableH(aquiferRatio);
  }
}

// campos da contagem por região
const A = {
  VALLEY: 0, WATER: 1, VEG: 2, DRY_FUEL: 3, MOISTURE: 4, FIRES: 5, HUTS: 6, TREES: 7, BUSHES: 8,
  GRASS: 9, DRY_TREES: 10, DRY_BUSHES: 11, BLOOM: 12, FRUIT: 13, SWALE: 14, SPONGE: 15, WOODY: 16,
  SP_REGEN: 17, CANAL: 18, CANAL_SHELTER: 19, ALIVE: 20
};
const ACC_K = 21;

function scanRegionStats(world, r, x0, x1, y0, y1, acc, spAcc, NSP) {
  const { size, mat, hmap, baseHmap, water, moisture, fertility, shade, windShelter, veg, dryFuel, fire, struct, flora, plantFlags, plantStage, species, ash, wear, paved } = world;
  const b = r * ACC_K;
  for (let k = 0; k < ACC_K; k++) acc[b + k] = 0;
  for (let s = 0; s < NSP; s++) spAcc[r * NSP + s] = 0;
  const sleepMoisture = REGION_CONFIG.SLEEP_MOISTURE;
  const springOn = world.springAwakened;
  const sx = world.springX ?? -99, sy = world.springY ?? -99;
  const rockShelter = world._rockShelter, dryShelter = world._dryShelter, bioShelter = world._bioShelter;
  let alive = 0;

  for (let cy = y0; cy < y1; cy++) {
    for (let cx = x0; cx < x1; cx++) {
      const i = cy * size + cx;
      const isValley = mat[i] !== MAT.ROCK || baseHmap[i] <= 2.2;
      const fl = flora ? flora[i] : FLORA.NONE;
      if (!alive && !(mat[i] === MAT.ROCK && hmap[i] > 2.2) && (
        water[i] > 0.005 || fire[i] > 0.01 || fl !== FLORA.NONE || veg[i] > 0.01 || dryFuel[i] > 0.01 ||
        ash[i] > 0.005 || moisture[i] > sleepMoisture || struct[i] !== STRUCT.NONE || (wear && wear[i] > 0) || (paved && paved[i] === 1)
      )) alive = 1;
      if (fl === FLORA.DRY_TREE) acc[b + A.DRY_TREES]++;
      else if (fl === FLORA.DRY_BUSH) acc[b + A.DRY_BUSHES]++;

      if (isValley) {
        acc[b + A.VALLEY]++;
        acc[b + A.MOISTURE] += moisture[i];
        if (water[i] > 0.12) {
          acc[b + A.WATER]++;
          if (hmap[i] < baseHmap[i] - 0.12) acc[b + A.SWALE]++;
          if (springOn && Math.hypot(cx - sx, cy - sy) > 2.2) {
            acc[b + A.CANAL]++;
            acc[b + A.CANAL_SHELTER] += Math.min(1, Math.max(windShelter[i], shade[i]));
          }
        }
        const hasLivingFlora = fl === FLORA.GRASS || fl === FLORA.BUSH || fl === FLORA.TREE;
        const rockSh = rockShelter ? rockShelter[i] : 0;
        const drySh = dryShelter ? dryShelter[i] : 0;
        const bioSh = bioShelter ? bioShelter[i] : 0;
        const bioWindbreak = windShelter ? Math.max(bioSh, windShelter[i] - rockSh - drySh) : bioSh;
        if (
          hasLivingFlora ||
          (fertility && fertility[i] >= 0.15) ||
          (shade && shade[i] > 0.12) ||
          bioWindbreak > 0.12
        ) {
          acc[b + A.SPONGE]++;
        }
        const isLivingOrLegacy = !flora || fl === FLORA.NONE || hasLivingFlora;
        if (veg[i] >= 0.15 && isLivingOrLegacy) {
          acc[b + A.VEG]++;
          if (flora) {
            if (fl === FLORA.TREE) acc[b + A.TREES]++;
            else if (fl === FLORA.BUSH) acc[b + A.BUSHES]++;
            else if (fl === FLORA.GRASS) acc[b + A.GRASS]++;
            if (fl === FLORA.TREE || fl === FLORA.BUSH) {
              // plantas lenhosas que já se firmaram, pesadas pelo porte (a muda não conta)
              const stage = plantStage ? plantStage[i] : 2;
              acc[b + A.WOODY] += (fl === FLORA.TREE ? 1 : 0.5) * (stage >= 2 ? 1 : (stage === 1 ? 0.5 : 0));
              const sp = speciesFor(fl, species ? species[i] : 0);
              spAcc[r * NSP + sp.id]++;
              acc[b + A.SP_REGEN] += sp.aquiferRegen;
            }
          }
        }
        if ((fl === FLORA.TREE || fl === FLORA.BUSH) && plantFlags) {
          const flags = plantFlags[i];
          if ((flags & 2) !== 0) acc[b + A.BLOOM]++;
          if ((flags & 4) !== 0) acc[b + A.FRUIT]++;
        }
        if (dryFuel[i] > 0.15) acc[b + A.DRY_FUEL]++;
      }
      if (fire[i] > 0.05) acc[b + A.FIRES]++;
      if (struct[i] === STRUCT.HUT) acc[b + A.HUTS]++;
    }
  }
  acc[b + A.ALIVE] = alive;
}
