/**
 * Weighted A* grid pathfinding for player and future villagers (Bloco B3).
 * Prefers paved roads and worn paths while routing around cliffs, deep water,
 * solid structures, and moist garden patches.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */
import { FLORA, MAT, STRUCT } from './world.js';
import { wearStage, WEAR_STAGE, bridgeStage, BRIDGE_STAGE } from './trample.js';

const DIRS = [
  [1, 0, 1.0],
  [-1, 0, 1.0],
  [0, 1, 1.0],
  [0, -1, 1.0],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2]
];

const ROAD_STEP_COST = [1.0, 1.0, 0.95, 0.85, 0.75, 0.65];
const BRIDGE_STEP_COST = [1.0, 1.0, 0.95, 0.85, 0.75, 0.65];

/**
 * Step traversal cost for tile (x, y). Returns Infinity if impassable.
 * @param {object} world
 * @param {number} x
 * @param {number} y
 * @returns {number}
 */
export function tileMoveCost(world, x, y) {
  const size = world.size;
  if (x < 0 || y < 0 || x >= size || y >= size) return Infinity;
  const i = y * size + x;
  if (world.mat[i] === MAT.ROCK && world.hmap[i] > 2.2) return Infinity;
  const bs = bridgeStage(world, i);
  if (world.water[i] > 0.35 && bs < BRIDGE_STAGE.PLANK) return Infinity;
  const st = world.struct[i];
  if (
    st === STRUCT.WELL ||
    st === STRUCT.HUT ||
    st === STRUCT.WINDBREAK ||
    st === STRUCT.CAMPFIRE ||
    st === STRUCT.CAMPFIRE_RINGED
  ) {
    return Infinity;
  }

  if (bs >= BRIDGE_STAGE.PLANK) {
    const baseB = BRIDGE_STEP_COST[bs] ?? 0.95;
    return world.suggestedPath?.[i] === 1 ? baseB * 0.7 : baseB;
  }

  const ws = wearStage(world, i);
  const suggested = world.suggestedPath?.[i] === 1;
  if (ws >= WEAR_STAGE.TRAIL) {
    const baseR = ROAD_STEP_COST[ws] ?? 0.95;
    return suggested ? baseR * 0.65 : baseR;
  }
  if (suggested) return 0.42;

  const fl = world.flora ? world.flora[i] : FLORA.NONE;
  if (fl === FLORA.TREE || fl === FLORA.BUSH) return 1.65;
  if (fl === FLORA.GRASS) return 1.35;
  return 1.0;
}

class MinHeap {
  constructor() {
    this.items = [];
  }
  push(node) {
    const a = this.items;
    a.push(node);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      const tmp = a[p];
      a[p] = a[i];
      a[i] = tmp;
      i = p;
    }
  }
  pop() {
    const a = this.items;
    if (a.length === 0) return null;
    const top = a[0];
    const last = a.pop();
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      const n = a.length;
      while (true) {
        let best = i;
        const l = i * 2 + 1;
        const r = l + 1;
        if (l < n && a[l].f < a[best].f) best = l;
        if (r < n && a[r].f < a[best].f) best = r;
        if (best === i) break;
        const tmp = a[i];
        a[i] = a[best];
        a[best] = tmp;
        i = best;
      }
    }
    return top;
  }
  get size() {
    return this.items.length;
  }
}

function compressWaypoints(cells) {
  if (cells.length <= 2) return cells;
  const out = [cells[0]];
  let prevDx = cells[1].gx - cells[0].gx;
  let prevDy = cells[1].gy - cells[0].gy;
  for (let i = 1; i < cells.length - 1; i++) {
    const dx = cells[i + 1].gx - cells[i].gx;
    const dy = cells[i + 1].gy - cells[i].gy;
    if (dx !== prevDx || dy !== prevDy) {
      out.push(cells[i]);
      prevDx = dx;
      prevDy = dy;
    }
  }
  out.push(cells[cells.length - 1]);
  return out;
}

/**
 * Find a road-preferring, obstacle-avoiding path from (sx, sy) to within `rangeTiles` of (gx, gy).
 * Returns an array of `{ gx, gy }` waypoints (excluding start) or `null` if unreachable.
 * @param {object} world
 * @param {number} sx
 * @param {number} sy
 * @param {number} gx
 * @param {number} gy
 * @param {{ rangeTiles?: number, maxNodes?: number }} [opts]
 * @returns {Array<{ gx: number, gy: number }>|null}
 */
export function findPath(world, sx, sy, gx, gy, { rangeTiles = 0, maxNodes = 2500 } = {}) {
  const size = world.size;
  const x0 = Math.max(0, Math.min(size - 1, Math.floor(sx)));
  const y0 = Math.max(0, Math.min(size - 1, Math.floor(sy)));
  const tx = Math.max(0, Math.min(size - 1, Math.floor(gx)));
  const ty = Math.max(0, Math.min(size - 1, Math.floor(gy)));

  const reachSq = rangeTiles * rangeTiles;
  if ((x0 - tx) * (x0 - tx) + (y0 - ty) * (y0 - ty) <= reachSq) {
    return [];
  }
  if (rangeTiles <= 0 && !Number.isFinite(tileMoveCost(world, tx, ty))) {
    return null;
  }

  const startIdx = y0 * size + x0;
  const gScore = new Map([[startIdx, 0]]);
  const cameFrom = new Map();
  const closed = new Set();
  const open = new MinHeap();
  // Admissible heuristic scaled by minimum tile cost (0.65)
  const h = (x, y) => Math.hypot(x - tx, y - ty) * 0.65;
  open.push({ idx: startIdx, x: x0, y: y0, g: 0, f: h(x0, y0) });

  let explored = 0;
  let foundIdx = -1;

  while (open.size > 0 && explored < maxNodes) {
    const cur = open.pop();
    if (closed.has(cur.idx)) continue;
    closed.add(cur.idx);
    explored++;

    const distSq = (cur.x - tx) * (cur.x - tx) + (cur.y - ty) * (cur.y - ty);
    if (distSq <= reachSq) {
      foundIdx = cur.idx;
      break;
    }

    for (let d = 0; d < DIRS.length; d++) {
      const [dx, dy, stepLen] = DIRS[d];
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const nIdx = ny * size + nx;
      if (closed.has(nIdx)) continue;

      const c = tileMoveCost(world, nx, ny);
      if (!Number.isFinite(c)) continue;
      // Prevent diagonal corner-cutting across impassable cells
      if (dx !== 0 && dy !== 0) {
        if (!Number.isFinite(tileMoveCost(world, cur.x + dx, cur.y)) ||
            !Number.isFinite(tileMoveCost(world, cur.x, cur.y + dy))) {
          continue;
        }
      }

      const ng = cur.g + stepLen * c;
      const prevG = gScore.get(nIdx);
      if (prevG === undefined || ng < prevG) {
        gScore.set(nIdx, ng);
        cameFrom.set(nIdx, cur.idx);
        open.push({ idx: nIdx, x: nx, y: ny, g: ng, f: ng + h(nx, ny) });
      }
    }
  }

  if (foundIdx === -1) return null;

  const rev = [];
  let cur = foundIdx;
  while (cur !== startIdx && cur !== undefined) {
    rev.push({ gx: cur % size, gy: (cur / size) | 0 });
    cur = cameFrom.get(cur);
  }
  rev.reverse();
  return compressWaypoints(rev);
}
