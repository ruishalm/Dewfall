/**
 * Grade Modular de Lotes (5x5 tiles por módulo, borda interna inclusa),
 * Oásis como Quarteirão Zero (2x2) cercado por rua de 3 tiles, e encaixe por poliominós.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */
import { MAT, STRUCT, FLORA } from './world.js';

export const MOD_SIZE = 5;
export const STREET_WIDTH = 3; // [1 recuo] + [1 caminho sugerido] + [1 recuo]

// Poliominós relativos em módulos 5x5
export const LOT_SHAPES = {
  oasis: [[0, 0], [1, 0], [0, 1], [1, 1]],
  player_hut: [[0, 0], [1, 0], [0, 1], [1, 1]],
  warehouse: [[0, 0], [1, 0], [0, 1], [1, 1]],
  smith: [[0, 0], [1, 0]],
  oven: [[0, 0], [1, 0]],
  kiln: [[0, 0], [1, 0]],
  carpenter: [[0, 0], [1, 0]],
  mason: [[0, 0], [1, 0]],
  water: [[0, 0], [0, 1]],
  lumberjack: [[0, 0], [0, 1]],
  farmer: [[0, 0], [0, 1], [1, 1]],
  planter: [[0, 0], [0, 1], [1, 1]],
  keeper: [[0, 0]],
  miner: [[0, 0]],
  forager: [[0, 0]],
  builder: [[0, 0]],
  social: [[0, 0]]
};

export function shapeForJob(job) {
  return LOT_SHAPES[job] || LOT_SHAPES.keeper;
}

/**
 * Origem do Quarteirão Zero (Oásis 2x2 = 10x10 tiles) centrado em (wellX, wellY).
 */
export function oasisLotOrigin(world) {
  const cx = world.wellX ?? Math.floor(world.size * 0.48);
  const cy = world.wellY ?? Math.floor(world.size * 0.46);
  return { x: cx - MOD_SIZE, y: cy - MOD_SIZE, w: MOD_SIZE * 2, h: MOD_SIZE * 2 };
}

/**
 * Marca a faixa central de rua sugerida (no meio dos 3 tiles de avenida) ao redor de um retângulo [bx, by, bw, bh].
 */
export function markStreetRingAroundRect(world, bx, by, bw, bh) {
  const { size, mat, hmap } = world;
  if (!world.suggestedPath) world.suggestedPath = new Uint8Array(size * size);
  const ringOffset = 2; // 1 tile recuo da borda + 1 tile até o eixo central da rua de 3 tiles
  const x0 = bx - ringOffset;
  const x1 = bx + bw - 1 + ringOffset;
  const y0 = by - ringOffset;
  const y1 = by + bh - 1 + ringOffset;

  const mark = (tx, ty) => {
    if (tx < 2 || ty < 2 || tx >= size - 2 || ty >= size - 2) return;
    const i = ty * size + tx;
    if (mat[i] === MAT.ROCK && hmap[i] > 2.2) return;
    if (world.water && world.water[i] > 0.25) return;
    world.suggestedPath[i] = 1;
  };

  for (let x = x0; x <= x1; x++) {
    mark(x, y0);
    mark(x, y1);
  }
  for (let y = y0; y <= y1; y++) {
    mark(x0, y);
    mark(x1, y);
  }
}

function isModuleAreaFree(world, mx, my) {
  const { size, struct, mat, water, flora } = world;
  if (mx < 3 || my < 3 || mx + MOD_SIZE > size - 3 || my + MOD_SIZE > size - 3) return false;
  const oas = oasisLotOrigin(world);
  // Não invade o 2x2 do Oásis nem a faixa de 3 tiles ao redor dele
  if (
    mx < oas.x + oas.w + STREET_WIDTH &&
    mx + MOD_SIZE > oas.x - STREET_WIDTH &&
    my < oas.y + oas.h + STREET_WIDTH &&
    my + MOD_SIZE > oas.y - STREET_WIDTH
  ) {
    return false;
  }
  for (let dy = 0; dy < MOD_SIZE; dy++) {
    for (let dx = 0; dx < MOD_SIZE; dx++) {
      const tx = mx + dx;
      const ty = my + dy;
      const i = ty * size + tx;
      if (struct[i] !== STRUCT.NONE) return false;
      if (mat[i] === MAT.ROCK || (water && water[i] >= 0.12)) return false;
      if (world.suggestedPath?.[i] === 1 || world.paved?.[i] === 1 || (world.wear?.[i] || 0) >= 3) return false;
      if (flora && flora[i] !== FLORA.NONE && flora[i] !== FLORA.GRASS) return false;
    }
  }
  // Garante folga mínima de 3 tiles entre cabanas de módulos separados
  for (let oy = -MOD_SIZE; oy < MOD_SIZE * 2; oy++) {
    for (let ox = -MOD_SIZE; ox < MOD_SIZE * 2; ox++) {
      const nx = mx + ox;
      const ny = my + oy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      if (struct[ny * size + nx] === STRUCT.HUT) return false;
    }
  }
  return true;
}

/**
 * Encontra o próximo lote modular 5x5 encaixado em anel ao redor do Oásis ou acompanhando ruas sugeridas.
 */
export function findNextModularLot(world, job = 'keeper') {
  const shape = shapeForJob(job);
  const oas = oasisLotOrigin(world);
  const step = MOD_SIZE + STREET_WIDTH; // 8 tiles por passo de quarteirão ou 5 dentro do quarteirão
  const wellX = world.wellX ?? Math.floor(world.size * 0.48);
  const wellY = world.wellY ?? Math.floor(world.size * 0.46);

  let best = null;
  let bestScore = -Infinity;

  // Grade alinhada ao Oásis (múltiplos de MOD_SIZE com faixas de rua de STREET_WIDTH)
  for (let qy = -3; qy <= 3; qy++) {
    for (let qx = -3; qx <= 3; qx++) {
      if (qx === 0 && qy === 0) continue;
      const baseX = oas.x + qx * step;
      const baseY = oas.y + qy * step;
      for (let ly = 0; ly < 2; ly++) {
        for (let lx = 0; lx < 2; lx++) {
          const originX = baseX + lx * MOD_SIZE;
          const originY = baseY + ly * MOD_SIZE;
          let fits = true;
          for (let k = 0; k < shape.length; k++) {
            if (!isModuleAreaFree(world, originX + shape[k][0] * MOD_SIZE, originY + shape[k][1] * MOD_SIZE)) {
              fits = false;
              break;
            }
          }
          if (!fits) continue;
          const hutX = originX + 2;
          const hutY = originY + 2;
          const distWell = Math.hypot(hutX - wellX, hutY - wellY);
          // Verifica se já encosta em alguma rua sugerida ou existente
          let nearStreet = 0;
          for (let oy = -3; oy <= MOD_SIZE + 2; oy++) {
            for (let ox = -3; ox <= MOD_SIZE + 2; ox++) {
              const tx = originX + ox, ty = originY + oy;
              if (tx < 0 || ty < 0 || tx >= world.size || ty >= world.size) continue;
              const ti = ty * world.size + tx;
              if (world.suggestedPath?.[ti] === 1 || (world.wear?.[ti] || 0) >= 8 || world.paved?.[ti] === 1) {
                nearStreet = 1;
                break;
              }
            }
            if (nearStreet) break;
          }
          const score = nearStreet * 15 - distWell;
          if (score > bestScore) {
            bestScore = score;
            best = {
              x: hutX,
              y: hutY,
              idx: hutY * world.size + hutX,
              originX,
              originY,
              shape
            };
          }
        }
      }
    }
  }
  return best;
}
