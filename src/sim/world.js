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
  RUIN_FIRE: 6
};

export const TOOLS = ['dig', 'fill', 'water', 'seed', 'harvest', 'windbreak', 'campfire', 'hut'];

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
  const struct = new Uint8Array(n);
  const mat = new Uint8Array(n);

  const springX = Math.floor(size * 0.5);
  const springY = Math.floor(size * 0.22);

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

  // 2. Carve natural spring pool and damp living rim
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const r = Math.hypot(x - springX, y - springY);
      if (r <= 2.4) {
        hmap[idx] = -1.1;
        water[idx] = 1.4;
        moisture[idx] = 1.0;
        mat[idx] = MAT.WATER;
      } else if (r <= 4.3 && mat[idx] !== MAT.ROCK) {
        // Gentle rim high enough to hold the pool (H_pool = 0.30) until dug
        hmap[idx] = Math.max(0.42, Math.min(0.75, hmap[idx]));
        if (r <= 3.6) {
          moisture[idx] = 0.45;
          mat[idx] = MAT.WET_SAND;
          if (hash2i(x, y, seed + 77) < 0.28) {
            veg[idx] = 0.32 + hash2i(x, y, seed + 89) * 0.22;
            fertility[idx] = 0.25;
          }
        } else {
          moisture[idx] = 0.22;
          mat[idx] = MAT.WET_SAND;
          if (hash2i(x, y, seed + 97) < 0.30) {
            dryFuel[idx] = 0.32 + hash2i(x, y, seed + 109) * 0.22;
          }
        }
      } else if (r <= 6.2 && mat[idx] !== MAT.ROCK) {
        // Sparse dry scrub on the outer spring bank to demonstrate wind/drying/fire
        if (hash2i(x, y, seed + 131) < 0.12) {
          dryFuel[idx] = 0.28 + hash2i(x, y, seed + 149) * 0.22;
        }
      }
    }
  }

  // Record base terrain height after natural spring carving, before era remains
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
    springActive: true,
    springFlowRate: 1.6,
    springX,
    springY,
    bucketWater: 3,
    bucketMax: 5,
    seeds: 14,
    wood: 10,
    stone: 8,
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
    struct,
    mat,
    stats: {
      greenRatio: 0,
      waterRatio: 0,
      dryFuelRatio: 0,
      avgMoisture: 0,
      activeFires: 0,
      vegCount: 0,
      hutCount: 0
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
      const isRock = mat[idx] === MAT.ROCK && hmap[idx] > 1.8;

      // 1. Directional shade from HUT, WINDBREAK, and mature vegetation (>= 0.45)
      let shadeReach = 0;
      let shadeStrength = 0;
      if (st === STRUCT.HUT) {
        shadeReach = 3;
        shadeStrength = 0.92;
      } else if (st === STRUCT.WINDBREAK) {
        shadeReach = 2;
        shadeStrength = 0.72;
      } else if (v >= 0.45) {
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

      // 2. Leeward wind shelter (3-5 cells along windAngle)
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
      } else if (v >= 0.60) {
        shelterReach = 3;
        shelterStrength = 0.55 + 0.30 * v;
      }

      if (shelterReach > 0) {
        if (!isRock && shelterStrength * 0.75 > windShelter[idx]) {
          windShelter[idx] = shelterStrength * 0.75;
        }
        const perpX = -wy;
        const perpY = wx;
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

          // Subtle lateral shelter cone behind huts and windbreaks
          if (st === STRUCT.HUT || st === STRUCT.WINDBREAK) {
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
  const { size, mat, baseHmap, water, moisture, veg, dryFuel, fire, struct, stats } = world;
  const n = size * size;

  let valleyCount = 0;
  let waterCells = 0;
  let vegCount = 0;
  let dryFuelCells = 0;
  let moistureSum = 0;
  let activeFires = 0;
  let hutCount = 0;

  for (let i = 0; i < n; i++) {
    const isValley = mat[i] !== MAT.ROCK || baseHmap[i] <= 2.2;
    if (isValley) {
      valleyCount++;
      moistureSum += moisture[i];
      if (water[i] > 0.12) waterCells++;
      if (veg[i] >= 0.15) vegCount++;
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
}
