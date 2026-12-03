/**
 * World state, grid typed arrays, terrain sculpting, cover fields, and ecological statistics.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */

import { fbm2d, hash2i } from './rng.js';
import { applyRemainsToWorld } from './remains.js';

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
  WELL: 7
};

export const FLORA = {
  NONE: 0,
  GRASS: 1,
  BUSH: 2,
  TREE: 3,
  STUMP: 4
};

export const TOOLS = ['dig', 'fill', 'water', 'seed', 'tree', 'harvest', 'campfire', 'hut'];

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Create a new Dewfall valley world with deterministic terrain, spring pool, and optional era remains.
 * @param {{ size?: number, seed?: number, remains?: object|null }} [options]
 * @returns {object}
 */
export function createWorld({ size = 64, seed = 1337, remains = null } = {}) {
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
  const struct = new Uint8Array(n);
  const mat = new Uint8Array(n);

  const wellX = Math.floor(size * 0.5);
  const wellY = Math.floor(size * 0.30);
  const springX = Math.floor(size * 0.5);
  const springY = Math.floor(size * 0.16);

  // 1. Sculpt rocky outer rim around arid undulating interior valley
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const nx = (x / (size - 1)) * 2 - 1;
      const ny = (y / (size - 1)) * 2 - 1;

      const organicWarp = (fbm2d(x * 0.08, y * 0.08, seed + 3) - 0.5) * 0.22;
      const radial = Math.hypot(nx * 0.96, ny * 0.96) + organicWarp;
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
        const valleyH = -0.1 + fbm2d(x * 0.07, y * 0.07, seed + 11) * 1.1;
        const cliffH = 3.5 + fbm2d(x * 0.11, y * 0.11, seed + 17) * 1.4;
        const h = valleyH + (cliffH - valleyH) * t;
        hmap[idx] = h;
        mat[idx] = h > 2.2 ? MAT.ROCK : MAT.SAND;
      } else {
        const n1 = fbm2d(x * 0.07, y * 0.07, seed + 11);
        const n2 = fbm2d(x * 0.16, y * 0.16, seed + 29);
        const h = -0.15 + n1 * 1.15 + (n2 - 0.5) * 0.45;
        hmap[idx] = Math.max(-0.2, Math.min(1.4, h));
        mat[idx] = MAT.SAND;
      }
    }
  }

  // 2. Place Stone Well, tiny ~1-HP damp trickle, starter flora oasis, and distant dry scrub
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
        hmap[idx] = 0.35;
        mat[idx] = MAT.SAND;
        struct[idx] = STRUCT.WELL;
        water[idx] = 0;
        moisture[idx] = 0.25;
      } else if (isTrickleWater) {
        hmap[idx] = -0.35;
        water[idx] = 0.42;
        moisture[idx] = 0.65;
        mat[idx] = MAT.WATER;
      } else if (isTrickleDamp) {
        hmap[idx] = Math.max(0.12, Math.min(0.28, hmap[idx]));
        moisture[idx] = 0.45;
        mat[idx] = MAT.WET_SAND;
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
      if (!isWell && !isTrickleWater && r > 1.0 && r <= 4.2 && water[idx] <= 0.1) {
        const isAnchorGrass = (x === wellX - 1 && y === wellY) || (x === wellX - 1 && y === wellY + 1);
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

  // Deterministic starter BUSH and young TREE on the well rim
  const bushX = wellX - 2;
  const bushY = wellY + 1;
  if (bushX >= 0 && bushX < size && bushY >= 0 && bushY < size) {
    const bIdx = bushY * size + bushX;
    if (mat[bIdx] !== MAT.ROCK && mat[bIdx] !== MAT.WATER && struct[bIdx] === STRUCT.NONE) {
      flora[bIdx] = FLORA.BUSH;
      veg[bIdx] = 0.60;
      moisture[bIdx] = Math.max(moisture[bIdx], 0.36);
      fertility[bIdx] = Math.max(fertility[bIdx], 0.38);
      dryFuel[bIdx] = 0;
      mat[bIdx] = MAT.FERTILE;
    }
  }

  const treeX = wellX + 2;
  const treeY = wellY - 1;
  if (treeX >= 0 && treeX < size && treeY >= 0 && treeY < size) {
    const tIdx = treeY * size + treeX;
    if (mat[tIdx] !== MAT.ROCK && mat[tIdx] !== MAT.WATER && struct[tIdx] === STRUCT.NONE) {
      flora[tIdx] = FLORA.TREE;
      veg[tIdx] = 0.82;
      moisture[tIdx] = Math.max(moisture[tIdx], 0.38);
      fertility[tIdx] = Math.max(fertility[tIdx], 0.42);
      dryFuel[tIdx] = 0;
      mat[tIdx] = MAT.FERTILE;
    }
  }

  // Record base terrain height after initial ground + well trickle carving, before era remains
  baseHmap.set(hmap);

  const world = {
    size,
    seed,
    generation: remains ? (remains.generation || 1) + 1 : 1,
    timeOfDay: 7.5,
    day: 1,
    simTime: 0,
    windAngle: Math.PI * 0.35,
    windStrength: 0.42,
    weather: 'dry',
    weatherOverride: null,
    dewPulseActive: false,
    springAwakened: false,
    springActive: false,
    springFlowRate: 1.6,
    wellX,
    wellY,
    springX,
    springY,
    aquiferHp: 30,
    aquiferMax: 100,
    aquiferRegenRate: 0,
    aquiferDrainRate: 0,
    bucketWater: 4,
    bucketMax: 6,
    seeds: 14,
    wood: 10,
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
      swaleWaterCells: 0,
      aquiferRatio: 0.3
    },
    worldFacts: [],
    _stepCount: 0,
    _waterDelta: new Float32Array(n),
    _moistDelta: new Float32Array(n),
    _fireDelta: new Float32Array(n)
  };

  if (remains) {
    applyRemainsToWorld(world, remains);
  }

  recomputeCoverFields(world);
  recomputeStats(world);

  return world;
}

/**
 * Recompute directional shade and leeward wind-shelter cover fields across the grid.
 * @param {object} world
 */
export function recomputeCoverFields(world) {
  const { size, shade, windShelter, struct, veg, mat, hmap, windAngle, timeOfDay } = world;
  const flora = world.flora;
  shade.fill(0);
  windShelter.fill(0);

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

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const st = struct[idx];
      const v = veg[idx];
      const fl = flora ? flora[idx] : FLORA.NONE;
      const isRock = mat[idx] === MAT.ROCK && hmap[idx] > 1.8;

      // 1. Directional shade from HUT, WINDBREAK (legacy), TREE, and BUSH
      let shadeReach = 0;
      let shadeStrength = 0;
      if (st === STRUCT.HUT) {
        shadeReach = 3;
        shadeStrength = 0.92;
      } else if (st === STRUCT.WINDBREAK) {
        shadeReach = 2;
        shadeStrength = 0.72;
      } else if (fl === FLORA.TREE && v >= 0.40) {
        shadeReach = v >= 0.75 ? 3 : 2;
        shadeStrength = 0.55 + 0.35 * v;
      } else if (fl === FLORA.BUSH && v >= 0.35) {
        shadeReach = 1;
        shadeStrength = 0.42 + 0.25 * v;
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

      // 2. Leeward wind shelter (2-5 cells along windAngle)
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
      } else if (fl === FLORA.TREE && v >= 0.40) {
        shelterReach = v >= 0.75 ? 5 : 3;
        shelterStrength = 0.65 + 0.27 * v;
      } else if (fl === FLORA.BUSH && v >= 0.35) {
        shelterReach = 2;
        shelterStrength = 0.48 + 0.22 * v;
      } else if (!flora && v >= 0.60) {
        shelterReach = 3;
        shelterStrength = 0.55 + 0.30 * v;
      }

      if (shelterReach > 0) {
        if (!isRock && shelterStrength * 0.75 > windShelter[idx]) {
          windShelter[idx] = shelterStrength * 0.75;
        }
        const perpX = -wy;
        const perpY = wx;
        const hasLateralCone =
          st === STRUCT.HUT ||
          st === STRUCT.WINDBREAK ||
          (fl === FLORA.TREE && v >= 0.75);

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
              }
            }
          }
        }
      }
    }
  }
}

/**
 * Recompute aggregate ecological and structural statistics in world.stats.
 * @param {object} world
 */
export function recomputeStats(world) {
  const { size, mat, hmap, baseHmap, water, moisture, veg, dryFuel, fire, struct, flora, stats } = world;
  const n = size * size;

  let valleyCount = 0;
  let waterCells = 0;
  let vegCount = 0;
  let dryFuelCells = 0;
  let moistureSum = 0;
  let activeFires = 0;
  let hutCount = 0;
  let treeCount = 0;
  let bushCount = 0;
  let grassCount = 0;
  let swaleWaterCells = 0;

  for (let i = 0; i < n; i++) {
    const isValley = mat[i] !== MAT.ROCK || baseHmap[i] <= 2.2;
    if (isValley) {
      valleyCount++;
      moistureSum += moisture[i];
      if (water[i] > 0.12) {
        waterCells++;
        if (hmap[i] < baseHmap[i] - 0.12) {
          swaleWaterCells++;
        }
      }
      if (veg[i] >= 0.15) {
        vegCount++;
        if (flora) {
          const fl = flora[i];
          if (fl === FLORA.TREE) treeCount++;
          else if (fl === FLORA.BUSH) bushCount++;
          else if (fl === FLORA.GRASS) grassCount++;
        }
      }
      if (dryFuel[i] > 0.15) dryFuelCells++;
    }
    if (fire[i] > 0.05) activeFires++;
    if (struct[i] === STRUCT.HUT) hutCount++;
  }

  const denom = valleyCount > 0 ? valleyCount : n;
  stats.greenRatio = vegCount / denom;
  stats.waterRatio = waterCells / denom;
  stats.dryFuelRatio = dryFuelCells / denom;
  stats.avgMoisture = moistureSum / denom;
  stats.activeFires = activeFires;
  stats.vegCount = vegCount;
  stats.hutCount = hutCount;
  stats.treeCount = treeCount;
  stats.bushCount = bushCount;
  stats.grassCount = grassCount;
  stats.swaleWaterCells = swaleWaterCells;
  stats.aquiferRatio = world.aquiferMax > 0 ? world.aquiferHp / world.aquiferMax : 0;
}
