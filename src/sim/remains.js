/**
 * Serialization and re-application of collapsed-era remains (silted trenches, ruins, ash scars).
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */

import { MAT, STRUCT } from './world.js';
import { hash2i } from './rng.js';

const MAX_TRENCHES = 1200;
const MAX_ASH_CELLS = 1500;

/**
 * Serialize a collapsed or ending world into a compact JSON-serializable remains object.
 * @param {object} world
 * @returns {{ version: number, generation: number, size: number, seed: number, trenches: Array<[number, number]>, structs: Array<[number, number]>, ashCells: Array<[number, number]> }}
 */
export function serializeRemains(world) {
  const { size, seed, hmap, baseHmap, struct, ash, dryFuel, veg, mat } = world;
  const n = size * size;

  const trenches = [];
  const structs = [];
  const ashCells = [];

  for (let i = 0; i < n; i++) {
    const x = i % size;
    const y = (i / size) | 0;

    // Player-dug trenches below original terrain height
    const delta = hmap[i] - baseHmap[i];
    if (delta < -0.15 && trenches.length < MAX_TRENCHES) {
      trenches.push([i, +delta.toFixed(2)]);
    }

    // Structures decay into ruins or sparse ash
    const st = struct[i];
    if (st === STRUCT.HUT || st === STRUCT.RUIN_HUT) {
      structs.push([i, STRUCT.RUIN_HUT]);
    } else if (st === STRUCT.CAMPFIRE || st === STRUCT.CAMPFIRE_RINGED || st === STRUCT.RUIN_FIRE) {
      structs.push([i, STRUCT.RUIN_FIRE]);
    } else if (st === STRUCT.WINDBREAK) {
      if (ashCells.length < MAX_ASH_CELLS && hash2i(x, y, seed + 503) < 0.7) {
        ashCells.push([i, 0.42]);
      }
      continue;
    }

    // Residual ash or dead/dried organic remains
    if (ashCells.length < MAX_ASH_CELLS && mat[i] !== MAT.ROCK && mat[i] !== MAT.WATER) {
      if (ash[i] > 0.12) {
        ashCells.push([i, +Math.min(1, ash[i]).toFixed(2)]);
      } else if (dryFuel[i] > 0.35 && hash2i(x, y, seed + 607) < 0.45) {
        ashCells.push([i, 0.26]);
      } else if (veg[i] > 0.45 && hash2i(x, y, seed + 709) < 0.25) {
        ashCells.push([i, 0.22]);
      }
    }
  }

  return {
    version: 1,
    generation: world.generation || 1,
    size,
    seed,
    trenches,
    structs,
    ashCells
  };
}

function mapRemainsIndex(idx, srcSize, dstSize) {
  if (!srcSize || srcSize === dstSize) {
    return idx;
  }
  const sx = idx % srcSize;
  const sy = (idx / srcSize) | 0;
  const dx = Math.min(dstSize - 1, Math.max(0, Math.round((sx / srcSize) * dstSize)));
  const dy = Math.min(dstSize - 1, Math.max(0, Math.round((sy / srcSize) * dstSize)));
  return dy * dstSize + dx;
}

/**
 * Apply serialized remains onto a newly generated world:
 * - ~65% of saved trench depth (partially silted trenches)
 * - RUIN_HUT and RUIN_FIRE structures surrounded by ash
 * - Residual ash scars on soil
 * @param {object} world
 * @param {object} remains
 */
export function applyRemainsToWorld(world, remains) {
  if (!remains || typeof remains !== 'object') return;

  const { size, hmap, ash, veg, dryFuel, fire, struct, mat } = world;
  const flora = world.flora;
  const n = size * size;
  const srcSize = remains.size || size;

  if (Array.isArray(remains.trenches)) {
    for (let k = 0; k < remains.trenches.length; k++) {
      const entry = remains.trenches[k];
      if (!Array.isArray(entry) || entry.length < 2) continue;
      const idx = mapRemainsIndex(entry[0] | 0, srcSize, size);
      const delta = Number(entry[1]);
      if (idx < 0 || idx >= n || !Number.isFinite(delta) || delta >= 0) continue;
      if (struct[idx] === STRUCT.WELL) continue;
      if (mat[idx] === MAT.ROCK && hmap[idx] > 2.2) continue;
      if (mat[idx] === MAT.WATER) continue;

      hmap[idx] = Math.max(-2.0, hmap[idx] + delta * 0.65);
      veg[idx] = 0;
      if (flora) flora[idx] = 0;
      dryFuel[idx] = 0;
    }
  }

  if (Array.isArray(remains.structs)) {
    for (let k = 0; k < remains.structs.length; k++) {
      const entry = remains.structs[k];
      if (!Array.isArray(entry) || entry.length < 2) continue;
      const idx = mapRemainsIndex(entry[0] | 0, srcSize, size);
      const rawType = entry[1] | 0;
      if (idx < 0 || idx >= n) continue;
      if (struct[idx] === STRUCT.WELL) continue;
      if (mat[idx] === MAT.WATER) continue;
      if (mat[idx] === MAT.ROCK && hmap[idx] > 2.2) continue;

      const ruinType = (rawType === STRUCT.HUT || rawType === STRUCT.RUIN_HUT)
        ? STRUCT.RUIN_HUT
        : STRUCT.RUIN_FIRE;

      struct[idx] = ruinType;
      veg[idx] = 0;
      if (flora) flora[idx] = 0;
      dryFuel[idx] = 0;
      fire[idx] = 0;

      const cx = idx % size;
      const cy = (idx / size) | 0;
      const offsets = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
      for (let o = 0; o < offsets.length; o++) {
        const nx = cx + offsets[o][0];
        const ny = cy + offsets[o][1];
        if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
        const ni = ny * size + nx;
        if (struct[ni] === STRUCT.WELL || mat[ni] === MAT.ROCK || mat[ni] === MAT.WATER) continue;
        const amt = o === 0 ? 0.45 : 0.25;
        ash[ni] = Math.min(1, Math.max(ash[ni], amt));
        mat[ni] = MAT.ASH;
      }
    }
  }

  if (Array.isArray(remains.ashCells)) {
    for (let k = 0; k < remains.ashCells.length; k++) {
      const entry = remains.ashCells[k];
      const rawIdx = Array.isArray(entry) ? (entry[0] | 0) : (entry | 0);
      const rawAmt = Array.isArray(entry) && entry.length >= 2 ? Number(entry[1]) : 0.35;
      const idx = mapRemainsIndex(rawIdx, srcSize, size);
      if (idx < 0 || idx >= n || !Number.isFinite(rawAmt)) continue;
      if (struct[idx] === STRUCT.WELL || mat[idx] === MAT.ROCK || mat[idx] === MAT.WATER) continue;

      ash[idx] = Math.min(1, Math.max(ash[idx], rawAmt * 0.85));
      if (ash[idx] > 0.18) {
        mat[idx] = MAT.ASH;
      }
    }
  }
}
