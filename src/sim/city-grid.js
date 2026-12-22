/**
 * Grade Modular de Lotes (7x7 tiles por módulo, borda interna inclusa),
 * Oásis como Quarteirão Zero (2x2) cercado por rua de 3 tiles, e encaixe por poliominós.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */
import { MAT, STRUCT, FLORA } from './world.js';
import { hash2i } from './rng.js';

export const MOD_SIZE = 7;
export const STREET_WIDTH = 3; // [1 recuo] + [1 caminho sugerido] + [1 recuo]
export const BLOCK_COLS = 3; // Quarteirões 3x2 módulos (21x14 tiles)
export const BLOCK_ROWS = 2;
export const BLOCK_STEP_X = MOD_SIZE * BLOCK_COLS + STREET_WIDTH; // 24 tiles
export const BLOCK_STEP_Y = MOD_SIZE * BLOCK_ROWS + STREET_WIDTH; // 17 tiles
export const BLOCK_STEP = BLOCK_STEP_Y; // compatibilidade com o eixo do Oásis 2x2
// Recuo da expansão dos NPCs: a praça do oásis tem 14x14 (meia-largura 7)
// e a rua ao redor ocupa mais 3 tiles. Nenhum lote/acampamento de NPC
// invade essa faixa; o centro da cabana fica a pelo menos 13 tiles do
// centro do oásis (borda do lote a 10), nunca colado na água/praça.
export const NPC_OASIS_LOT_EDGE_MIN_DISTANCE = MOD_SIZE + STREET_WIDTH; // 10
export const NPC_OASIS_MIN_BUILD_DISTANCE = NPC_OASIS_LOT_EDGE_MIN_DISTANCE + ((MOD_SIZE / 2) | 0); // 13
export const NPC_CAMP_MIN_OASIS_DISTANCE = NPC_OASIS_MIN_BUILD_DISTANCE;
export const NPC_CAMP_MIN_SEPARATION = MOD_SIZE; // um módulo entre acampamentos

// Poliominós relativos em módulos 5x5
export const LOT_SHAPES = {
  oasis: [[0, 0], [1, 0], [0, 1], [1, 1]],
  player_hut: [[0, 0], [1, 0]],
  warehouse: [[0, 0], [1, 0], [0, 1], [1, 1]],
  smith: [[0, 0], [1, 0]],
  oven: [[0, 0], [1, 0]],
  kiln: [[0, 0], [0, 1]],
  carpenter: [[0, 0], [1, 0]],
  mason: [[0, 0], [1, 0]],
  water: [[0, 0], [0, 1]],
  lumberjack: [[0, 0], [0, 1]],
  farmer: [[0, 0], [0, 1]],
  planter: [[0, 0], [0, 1]],
  generalist: [[0, 0]],
  keeper: [[0, 0]],
  miner: [[0, 0]],
  forager: [[0, 0]],
  resident: [[0, 0]],
  builder: [[0, 0]],
  social: [[0, 0]]
};

export const SOCIAL_SHAPES = {
  1: [[0, 0]],
  2: [[0, 0], [1, 0]],
  3: [[0, 0], [0, 1], [1, 1]],
  4: [[0, 0], [1, 0], [0, 1], [1, 1]]
};

export function shapeForJob(job) {
  return LOT_SHAPES[job] || LOT_SHAPES.keeper;
}

export function shapeBounds(shape) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < shape.length; i++) {
    const [sx, sy] = shape[i];
    if (sx < minX) minX = sx;
    if (sy < minY) minY = sy;
    if (sx > maxX) maxX = sx;
    if (sy > maxY) maxY = sy;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    wTiles: (maxX - minX + 1) * MOD_SIZE,
    hTiles: (maxY - minY + 1) * MOD_SIZE
  };
}

/**
 * Origem do Quarteirão Zero (Oásis 2x2 = 10x10 tiles) centrado em (wellX, wellY).
 */
export function oasisLotOrigin(world) {
  const cx = world.wellX ?? Math.floor(world.size * 0.48);
  const cy = world.wellY ?? Math.floor(world.size * 0.46);
  return { x: cx - MOD_SIZE, y: cy - MOD_SIZE, w: MOD_SIZE * 2, h: MOD_SIZE * 2 };
}

/** Distância do tile ao centro do oásis/poço, na mesma régua da expansão NPC. */
export function npcDistanceFromOasis(world, x, y) {
  const cx = world?.wellX ?? Math.floor((world?.size || 64) * 0.48);
  const cy = world?.wellY ?? Math.floor((world?.size || 64) * 0.46);
  return Math.hypot(x - cx, y - cy);
}

/** True quando o centro da construção/acampamento respeita o recuo do oásis. */
export function isNpcBuildSpotClearOfOasis(world, x, y, minDistance = NPC_OASIS_MIN_BUILD_DISTANCE) {
  return npcDistanceFromOasis(world, x, y) >= minDistance;
}

/**
 * Verifica se (gx, gy) está dentro de um Lote Social (incluindo o Oásis Quarteirão Zero)
 * para evitar pisoteio nas praças públicas.
 */
export function isInsideSocialLot(world, gx, gy) {
  if (!world) return false;
  if (world.startMode === 'oasis' && (world.size || 0) >= 48) {
    const oas = oasisLotOrigin(world);
    if (gx >= oas.x && gx < oas.x + oas.w && gy >= oas.y && gy < oas.y + oas.h) return true;
  }
  if (Array.isArray(world.lots)) {
    for (let l = 0; l < world.lots.length; l++) {
      const lot = world.lots[l];
      if (lot.job !== 'social') continue;
      for (let m = 0; m < lot.modules.length; m++) {
        const mod = lot.modules[m];
        if (gx >= mod.x && gx < mod.x + MOD_SIZE && gy >= mod.y && gy < mod.y + MOD_SIZE) return true;
      }
    }
  }
  return false;
}

/**
 * Inicializa o Oásis como Lote Social 2x2 com banquinhos ao redor da praça d'água.
 */
export function initOasisSocialPlaza(world) {
  const { size, mat, water, struct, flora, moisture, fertility } = world;
  const oas = oasisLotOrigin(world);
  if (!Array.isArray(world.lots)) world.lots = [];
  if (!world.lots.some((l) => l.isOasis)) {
    world.lots.push({
      id: world.lots.length + 1,
      job: 'social',
      isOasis: true,
      originX: oas.x,
      originY: oas.y,
      hutIdx: -1,
      modules: [
        { x: oas.x, y: oas.y, sx: 0, sy: 0 },
        { x: oas.x + MOD_SIZE, y: oas.y, sx: 1, sy: 0 },
        { x: oas.x, y: oas.y + MOD_SIZE, sx: 0, sy: 1 },
        { x: oas.x + MOD_SIZE, y: oas.y + MOD_SIZE, sx: 1, sy: 1 }
      ]
    });
  }
  // Oásis mantém o solo e o círculo úmido natural (expansão fica para melhorias futuras)
  if (!world.benches) world.benches = new Uint8Array(size * size);
  if (!world.torches) world.torches = new Uint8Array(size * size);
  const cx = world.wellX ?? Math.floor(size * 0.48);
  const cy = world.wellY ?? Math.floor(size * 0.46);
  const benchOffsets = [[-5, 0], [5, 0]];
  for (let k = 0; k < benchOffsets.length; k++) {
    const bx = cx + benchOffsets[k][0];
    const by = cy + benchOffsets[k][1];
    if (bx < 2 || by < 2 || bx >= size - 2 || by >= size - 2) continue;
    const bi = by * size + bx;
    if (struct[bi] !== STRUCT.NONE || mat[bi] === MAT.ROCK || (water && water[bi] >= 0.12)) continue;
    if (flora && flora[bi] !== FLORA.NONE && flora[bi] !== FLORA.GRASS) continue;
    world.benches[bi] = 1;
  }
  const torchOffsets = [[-6, -6], [6, -6], [-6, 6], [6, 6]];
  for (let k = 0; k < torchOffsets.length; k++) {
    const tx = cx + torchOffsets[k][0];
    const ty = cy + torchOffsets[k][1];
    if (tx < 2 || ty < 2 || tx >= size - 2 || ty >= size - 2) continue;
    const ti = ty * size + tx;
    if (struct[ti] === STRUCT.NONE && mat[ti] !== MAT.ROCK && (!water || water[ti] < 0.12)) {
      world.torches[ti] = 1;
    }
  }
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

export function isModuleAreaFree(world, mx, my, { ignoreCampId = null } = {}) {
  const { size, struct, mat, water, flora } = world;
  if (mx < 3 || my < 3 || mx + MOD_SIZE > size - 3 || my + MOD_SIZE > size - 3) return false;
  const oas = oasisLotOrigin(world);
  // Centro do módulo também respeita o recuo mínimo do oásis.
  if (!isNpcBuildSpotClearOfOasis(world, mx + ((MOD_SIZE / 2) | 0), my + ((MOD_SIZE / 2) | 0))) return false;
  // Não invade o 2x2 do Oásis nem a faixa de 3 tiles ao redor dele
  if (
    mx < oas.x + oas.w + STREET_WIDTH &&
    mx + MOD_SIZE > oas.x - STREET_WIDTH &&
    my < oas.y + oas.h + STREET_WIDTH &&
    my + MOD_SIZE > oas.y - STREET_WIDTH
  ) {
    return false;
  }
  if (Array.isArray(world.lots)) {
    for (let l = 0; l < world.lots.length; l++) {
      const lot = world.lots[l];
      for (let m = 0; m < lot.modules.length; m++) {
        const mod = lot.modules[m];
        if (mx < mod.x + MOD_SIZE && mx + MOD_SIZE > mod.x && my < mod.y + MOD_SIZE && my + MOD_SIZE > mod.y) {
          return false;
        }
      }
    }
  }
  // Acampamento temporário já montado reserva o cantinho: outro NPC não
  // ergue lote por cima da barraca/caravana enquanto ela está ali.
  const camps = [];
  if (Array.isArray(world.visitors)) {
    for (const v of world.visitors) {
      if (String(v?.id) !== String(ignoreCampId) && Number.isFinite(v?.campX) && Number.isFinite(v?.campY)) camps.push(v);
    }
  }
  if (world.caravan?.active && Number.isFinite(world.caravan.campX) && Number.isFinite(world.caravan.campY)) {
    camps.push(world.caravan);
  }
  for (const camp of camps) {
    if (camp.campX >= mx && camp.campX < mx + MOD_SIZE && camp.campY >= my && camp.campY < my + MOD_SIZE) return false;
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
  // Garante folga mínima entre cabanas sem impedir módulos vizinhos no mesmo quarteirão 3x2
  const candCx = mx + ((MOD_SIZE / 2) | 0);
  const candCy = my + ((MOD_SIZE / 2) | 0);
  const minHutDist = MOD_SIZE - 0.5;
  const scanR = MOD_SIZE;
  for (let oy = -scanR; oy <= scanR; oy++) {
    for (let ox = -scanR; ox <= scanR; ox++) {
      const nx = candCx + ox;
      const ny = candCy + oy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      if (struct[ny * size + nx] === STRUCT.HUT && Math.hypot(ox, oy) < minHutDist) return false;
    }
  }
  return true;
}

export function blockOriginFor(oas, qx, qy) {
  const bx = qx === 0
    ? oas.x
    : (qx > 0
      ? oas.x + oas.w + STREET_WIDTH + (qx - 1) * BLOCK_STEP_X
      : oas.x + qx * BLOCK_STEP_X);
  const by = oas.y + qy * BLOCK_STEP_Y;
  return { bx, by, bw: BLOCK_COLS * MOD_SIZE, bh: BLOCK_ROWS * MOD_SIZE };
}

/**
 * Encontra o próximo lote modular 5x5 encaixado em quarteirões 2x3 (15x10) ao redor do Oásis.
 */
export function findNextModularLot(world, job = 'keeper', customShape = null, options = {}) {
  const shape = customShape || shapeForJob(job);
  const oas = oasisLotOrigin(world);
  const wellX = world.wellX ?? Math.floor(world.size * 0.48);
  const wellY = world.wellY ?? Math.floor(world.size * 0.46);

  let best = null;
  let bestScore = -Infinity;

  // Grade alinhada ao Oásis (quarteirões 3x2 de 15x10 com faixas de rua de 3 tiles)
  for (let qy = -3; qy <= 3; qy++) {
    for (let qx = -3; qx <= 3; qx++) {
      if (qx === 0 && qy === 0) continue;
      const { bx: baseX, by: baseY, bw: blockW, bh: blockH } = blockOriginFor(oas, qx, qy);
      for (let ly = 0; ly < BLOCK_ROWS; ly++) {
        for (let lx = 0; lx < BLOCK_COLS; lx++) {
          const originX = baseX + lx * MOD_SIZE;
          const originY = baseY + ly * MOD_SIZE;
          // Mantém o poliominó inteiro dentro do mesmo quarteirão 3x2
          let inBlock = true;
          for (let k = 0; k < shape.length; k++) {
            const gx = lx + shape[k][0];
            const gy = ly + shape[k][1];
            if (gx < 0 || gy < 0 || gx >= BLOCK_COLS || gy >= BLOCK_ROWS) {
              inBlock = false;
              break;
            }
          }
          if (!inBlock) continue;
          let fits = true;
          for (let k = 0; k < shape.length; k++) {
            if (!isModuleAreaFree(world, originX + shape[k][0] * MOD_SIZE, originY + shape[k][1] * MOD_SIZE, options)) {
              fits = false;
              break;
            }
          }
          if (!fits) continue;
          const hutX = originX + ((MOD_SIZE / 2) | 0);
          const hutY = originY + ((MOD_SIZE / 2) | 0);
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
          // Expansão organizada: primeiro completa o quarteirão já aberto e
          // encosta nos lotes vizinhos/rua; só depois abre frente nova longe.
          let sameBlockLots = 0;
          let adjacentModules = 0;
          if (Array.isArray(world.lots)) {
            for (const lot of world.lots) {
              if (!lot || lot.isOasis || !Array.isArray(lot.modules)) continue;
              const lotInBlock = lot.modules.some((mod) =>
                mod.x >= baseX && mod.x < baseX + blockW && mod.y >= baseY && mod.y < baseY + blockH);
              if (lotInBlock) sameBlockLots += 1;
              for (const mod of lot.modules) {
                for (const [sx, sy] of shape) {
                  const candX = originX + sx * MOD_SIZE;
                  const candY = originY + sy * MOD_SIZE;
                  const edgeAdjacent =
                    (Math.abs(mod.x - candX) === MOD_SIZE && mod.y === candY) ||
                    (Math.abs(mod.y - candY) === MOD_SIZE && mod.x === candX);
                  if (edgeAdjacent) adjacentModules += 1;
                }
              }
            }
          }
          const score = sameBlockLots * 24 + adjacentModules * 14 + nearStreet * 10 - distWell;
          if (score > bestScore) {
            bestScore = score;
            best = {
              x: hutX,
              y: hutY,
              idx: hutY * world.size + hutX,
              originX,
              originY,
              shape,
              lx,
              ly,
              blockX: baseX,
              blockY: baseY,
              blockW,
              blockH
            };
          }
        }
      }
    }
  }
  return best;
}

/**
 * Score de um lugar orgânico para cabana de aldeão.
 *
 * Não é sorteio nem grade rígida: cada origem candidata precisa passar
 * primeiro pelas travas duras (recuo do oásis, praça/rua livres, sem
 * sobrepor lote/acampamento, sem água/pedra/flora/estrada no lote e
 * cabanas a pelo menos um módulo uma da outra). Só então o score premia
 * o anel certo ao redor do oásis, vizinhança/lote encostado, acesso por
 * trilha, terreno plano/úmido/fértil e afinidade com o ofício. Assim a
 * vila cresce orgânica, mas agrupada e legível — não espalhada ao acaso
 * nem colada na praça.
 */
export function scoreOrganicModularSpot(world, job = 'keeper', originX, originY, options = {}) {
  if (!world || !Number.isFinite(originX) || !Number.isFinite(originY)) return null;
  const shape = LOT_SHAPES[job] || LOT_SHAPES.keeper;
  const { size, struct } = world;
  const half = (MOD_SIZE / 2) | 0;
  const hutX = originX + half;
  const hutY = originY + half;
  const oasisDistance = npcDistanceFromOasis(world, hutX, hutY);
  if (oasisDistance < NPC_OASIS_MIN_BUILD_DISTANCE) return null;

  for (let k = 0; k < shape.length; k++) {
    if (!isModuleAreaFree(world, originX + shape[k][0] * MOD_SIZE, originY + shape[k][1] * MOD_SIZE, options)) {
      return null;
    }
  }

  const existingHuts = options._existingHuts || (() => {
    const huts = [];
    for (let i = 0; i < struct.length; i++) {
      if (struct[i] === STRUCT.HUT) huts.push({ x: i % size, y: (i / size) | 0 });
    }
    return huts;
  })();
  let nearestHut = Infinity;
  let nearestHutPos = null;
  for (const hut of existingHuts) {
    const dist = Math.hypot(hutX - hut.x, hutY - hut.y);
    if (dist < nearestHut) {
      nearestHut = dist;
      nearestHutPos = hut;
    }
  }
  if (nearestHut < MOD_SIZE) return null;

  const bounds = shapeBounds(shape);
  const rect = {
    x0: originX + bounds.minX * MOD_SIZE,
    y0: originY + bounds.minY * MOD_SIZE,
    x1: originX + (bounds.maxX + 1) * MOD_SIZE,
    y1: originY + (bounds.maxY + 1) * MOD_SIZE
  };

  // Encostar na expansão existente vale mais que abrir um ponto isolado.
  let nearestLotGap = Infinity;
  if (Array.isArray(world.lots)) {
    for (const lot of world.lots) {
      if (!lot || lot.isOasis || !Array.isArray(lot.modules)) continue;
      for (const mod of lot.modules) {
        const dx = Math.max(mod.x - rect.x1, rect.x0 - (mod.x + MOD_SIZE), 0);
        const dy = Math.max(mod.y - rect.y1, rect.y0 - (mod.y + MOD_SIZE), 0);
        nearestLotGap = Math.min(nearestLotGap, Math.hypot(dx, dy));
      }
    }
  }

  // Terreno do próprio lote.
  let samples = 0;
  let moistureSum = 0;
  let fertilitySum = 0;
  let vegSum = 0;
  let waterSum = 0;
  let minH = Infinity;
  let maxH = -Infinity;
  for (const [sx, sy] of shape) {
    const mx = originX + sx * MOD_SIZE;
    const my = originY + sy * MOD_SIZE;
    for (let dy = 0; dy < MOD_SIZE; dy++) {
      for (let dx = 0; dx < MOD_SIZE; dx++) {
        const i = (my + dy) * size + (mx + dx);
        samples += 1;
        moistureSum += world.moisture?.[i] || 0;
        fertilitySum += world.fertility?.[i] || 0;
        vegSum += world.veg?.[i] || 0;
        waterSum += world.water?.[i] || 0;
        const h = world.hmap?.[i] || 0;
        minH = Math.min(minH, h);
        maxH = Math.max(maxH, h);
      }
    }
  }
  const moistureAvg = samples ? moistureSum / samples : 0;
  const fertilityAvg = samples ? fertilitySum / samples : 0;
  const vegAvg = samples ? vegSum / samples : 0;
  const waterAvg = samples ? waterSum / samples : 0;
  const heightRange = Number.isFinite(minH) && Number.isFinite(maxH) ? maxH - minH : 0;

  // Contexto ao redor: trilha acessível sem construir em cima dela,
  // recursos do ofício por perto e respiro ao redor da cabana.
  let nearestRoadGap = Infinity;
  let trees = 0;
  let bushes = 0;
  let rocks = 0;
  let waterCells = 0;
  let crowded = 0;
  const contextPad = 5;
  for (let y = rect.y0 - contextPad; y < rect.y1 + contextPad; y++) {
    for (let x = rect.x0 - contextPad; x < rect.x1 + contextPad; x++) {
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      const i = y * size + x;
      const inside = x >= rect.x0 && x < rect.x1 && y >= rect.y0 && y < rect.y1;
      if (world.suggestedPath?.[i] === 1 || world.paved?.[i] === 1 || (world.wear?.[i] || 0) >= 6) {
        const dx = Math.max(rect.x0 - x, x - (rect.x1 - 1), 0);
        const dy = Math.max(rect.y0 - y, y - (rect.y1 - 1), 0);
        nearestRoadGap = Math.min(nearestRoadGap, Math.hypot(dx, dy));
      }
      if (inside) continue;
      if (world.flora?.[i] === FLORA.TREE) trees += 1;
      else if (world.flora?.[i] === FLORA.BUSH) bushes += 1;
      if (world.mat?.[i] === MAT.ROCK) rocks += 1;
      if ((world.water?.[i] || 0) >= 0.12) waterCells += 1;
      if (struct[i] !== STRUCT.NONE) crowded += 1;
    }
  }

  const villagerCount = Array.isArray(world.villagers) ? world.villagers.length : 0;
  const idealOasisDistance = NPC_OASIS_MIN_BUILD_DISTANCE + 3 + Math.min(10, villagerCount * 1.25);
  const ring = 34 - Math.abs(oasisDistance - idealOasisDistance) * 2.2;
  const cohesion = !Number.isFinite(nearestHut)
    ? 0
    : (nearestHut <= 18
      ? 22 - Math.abs(nearestHut - 10) * 1.8
      : Math.max(-30, 4 - (nearestHut - 18) * 1.8));
  const lotAdjacency = !Number.isFinite(nearestLotGap)
    ? 0
    : (nearestLotGap === 0
      ? 10
      : nearestLotGap <= 3
        ? 19 - nearestLotGap * 2
        : Math.max(-18, 2 - (nearestLotGap - 3) * 1.2));
  const road = Number.isFinite(nearestRoadGap)
    ? (nearestRoadGap <= 5
      ? 16 - Math.abs(nearestRoadGap - 3) * 3
      : -Math.min(12, (nearestRoadGap - 5) * 1.5))
    : -8;
  const terrain = moistureAvg * 14 + fertilityAvg * 10 + vegAvg * 8
    - Math.abs(moistureAvg - 0.35) * 12
    - heightRange * 7
    - waterAvg * 30;

  let jobAffinity = 0;
  if (job === 'farmer' || job === 'planter') {
    jobAffinity = fertilityAvg * 18 + moistureAvg * 16;
  } else if (job === 'forager') {
    jobAffinity = Math.min(18, (trees + bushes) * 1.5) + vegAvg * 8;
  } else if (job === 'lumberjack' || job === 'carpenter') {
    jobAffinity = Math.min(18, trees * 2);
  } else if (job === 'mason' || job === 'miner') {
    jobAffinity = Math.min(16, rocks * 1.2);
  } else if (job === 'water') {
    jobAffinity = moistureAvg * 14 + Math.min(12, waterCells * 1.5);
  } else if (job === 'smith' || job === 'kiln' || job === 'oven') {
    jobAffinity = Math.max(0, 8 - vegAvg * 8) + Math.max(0, road) * 0.25;
  }

  const openness = -Math.min(12, crowded * 0.35);
  // Orgânico de verdade: agrupar sem virar fileira reta de módulos.
  // Deslocamento diagonal e uma leve mudança de ângulo ao redor do oásis
  // valem mais que empilhar cabanas na mesma linha/raio.
  let organicShape = 0;
  if (nearestHutPos) {
    const dx = hutX - nearestHutPos.x;
    const dy = hutY - nearestHutPos.y;
    if (Math.abs(dx) <= 1 || Math.abs(dy) <= 1) organicShape -= 9;
    else if (Math.abs(dx) >= 3 && Math.abs(dy) >= 3) organicShape += 5;
    const cx = world.wellX ?? Math.floor(size * 0.48);
    const cy = world.wellY ?? Math.floor(size * 0.46);
    const a1 = Math.atan2(hutY - cy, hutX - cx);
    const a2 = Math.atan2(nearestHutPos.y - cy, nearestHutPos.x - cx);
    let angleSep = Math.abs(a1 - a2) * 180 / Math.PI;
    if (angleSep > 180) angleSep = 360 - angleSep;
    if (angleSep < 12) organicShape -= 7;
    else if (angleSep <= 70) organicShape += 6;
    else if (angleSep > 120) organicShape -= 5;
  }
  const tieBreak = hash2i(
    hutX,
    hutY,
    (world.seed || 1337) + villagerCount * 97 + String(job).length * 131
  ) * 1.5;
  const breakdown = {
    ring,
    cohesion,
    lotAdjacency,
    road,
    terrain,
    jobAffinity,
    openness,
    organicShape,
    tieBreak
  };
  const score = Object.values(breakdown).reduce((sum, value) => sum + value, 0);
  return {
    score,
    breakdown,
    oasisDistance,
    nearestHut: Number.isFinite(nearestHut) ? nearestHut : null,
    nearestLotGap: Number.isFinite(nearestLotGap) ? nearestLotGap : null,
    nearestRoadGap: Number.isFinite(nearestRoadGap) ? nearestRoadGap : null,
    moistureAvg,
    fertilityAvg,
    vegAvg,
    heightRange
  };
}

/**
 * Melhor lugar orgânico por score para uma cabana de aldeão. Varre as
 * origens possíveis (passo 1 nos mapas comuns, 2 nos grandes) em vez de
 * amostrar poucos pontos: o vencedor é o melhor lugar avaliado, com as
 * travas duras do recuo/separação sempre valendo.
 */
export function findOrganicModularSpot(world, job = 'keeper', options = {}) {
  if (!world || !world.struct) return null;
  const shape = LOT_SHAPES[job] || LOT_SHAPES.keeper;
  const { size, struct } = world;
  const half = (MOD_SIZE / 2) | 0;
  const bounds = shapeBounds(shape);
  const existingHuts = [];
  for (let i = 0; i < struct.length; i++) {
    if (struct[i] === STRUCT.HUT) existingHuts.push({ x: i % size, y: (i / size) | 0 });
  }
  const scoredOptions = { ...options, _existingHuts: existingHuts };
  const step = size > 96 ? 2 : 1;
  const preferredMaxR = Math.min(46, Math.max(26, Math.floor(size * 0.48)));

  for (const maxR of [preferredMaxR, size]) {
    let best = null;
    let bestScore = -Infinity;
    for (let originY = 3; originY + bounds.hTiles <= size - 3; originY += step) {
      for (let originX = 3; originX + bounds.wTiles <= size - 3; originX += step) {
        const hutX = originX + half;
        const hutY = originY + half;
        const oasisDistance = npcDistanceFromOasis(world, hutX, hutY);
        if (oasisDistance < NPC_OASIS_MIN_BUILD_DISTANCE || oasisDistance > maxR) continue;
        const scored = scoreOrganicModularSpot(world, job, originX, originY, scoredOptions);
        if (!scored || scored.score <= bestScore) continue;
        bestScore = scored.score;
        best = {
          x: hutX,
          y: hutY,
          idx: hutY * size + hutX,
          originX,
          originY,
          shape,
          organic: true,
          score: scored.score,
          scoreBreakdown: scored.breakdown,
          oasisDistance: scored.oasisDistance,
          nearestHut: scored.nearestHut,
          nearestLotGap: scored.nearestLotGap,
          nearestRoadGap: scored.nearestRoadGap
        };
      }
    }
    if (best) return best;
  }
  return null;
}

/**
 * Próximo lote de expansão de NPC: grade de quarteirões primeiro (rua +
 * recuo do oásis), orgânico só como reserva quando a grade não encaixa.
 */
export function findNpcExpansionLot(world, job = 'keeper', options = {}) {
  return findNextModularLot(world, job, null, options) || findOrganicModularSpot(world, job, options);
}

function secondaryStructForJob(job) {
  if (job === 'smith') return STRUCT.SMITH;
  if (job === 'oven') return STRUCT.OVEN;
  if (job === 'kiln') return STRUCT.KILN;
  if (job === 'water') return STRUCT.WATER_POT;
  if (job === 'mason') return STRUCT.MASON_STALL;
  if (job === 'carpenter') return STRUCT.CARPENTER_STALL;
  if (job === 'lumberjack') return STRUCT.LUMBER_YARD;
  return 0;
}

/**
 * Registra o lote poliominó em world.lots, marca o anel de rua sugerida ao redor da área
 * e constrói a estação/roça/cisterna acoplada nos módulos secundários.
 */
export function claimModularLot(world, spot, job = 'keeper') {
  if (!spot || spot.originX === undefined || spot.originY === undefined) return null;
  const shape = spot.shape || shapeForJob(job);
  const bounds = shapeBounds(shape);
  // Rua sugerida fica só na avenida/travessa do quarteirão, nunca dando a volta dentro do lote
  if (spot.blockX !== undefined && spot.blockW !== undefined) {
    const { size, mat, hmap } = world;
    if (!world.suggestedPath) world.suggestedPath = new Uint8Array(size * size);
    const mark = (tx, ty) => {
      if (tx < 2 || ty < 2 || tx >= size - 2 || ty >= size - 2) return;
      const i = ty * size + tx;
      if ((mat[i] === MAT.ROCK && hmap[i] > 2.2) || (world.water && world.water[i] > 0.25)) return;
      world.suggestedPath[i] = 1;
    };
    const isTopRow = spot.ly === 0;
    const streetY = isTopRow ? spot.blockY - 2 : spot.blockY + spot.blockH + 1;
    const xStart = spot.originX + bounds.minX * MOD_SIZE;
    const xEnd = xStart + bounds.wTiles - 1;
    for (let x = xStart - 1; x <= xEnd + 1; x++) mark(x, streetY);
    if (spot.lx === 0) {
      for (let y = spot.blockY - 2; y <= spot.blockY + spot.blockH + 1; y++) mark(spot.blockX - 2, y);
    }
    if ((spot.lx + bounds.maxX) >= BLOCK_COLS - 1) {
      for (let y = spot.blockY - 2; y <= spot.blockY + spot.blockH + 1; y++) mark(spot.blockX + spot.blockW + 1, y);
    }
  }

  if (!Array.isArray(world.lots)) world.lots = [];
  const modules = shape.map(([sx, sy]) => ({
    x: spot.originX + sx * MOD_SIZE,
    y: spot.originY + sy * MOD_SIZE,
    sx,
    sy
  }));

  const lot = {
    id: world.lots.length + 1,
    job,
    originX: spot.originX,
    originY: spot.originY,
    hutIdx: spot.idx,
    modules
  };
  world.lots.push(lot);

  const centerOff = (MOD_SIZE / 2) | 0;
  const secondaryStruct = secondaryStructForJob(job);
  for (let m = 0; m < modules.length; m++) {
    const mod = modules[m];
    if (mod.sx === 0 && mod.sy === 0) continue;
    const cx = mod.x + centerOff;
    const cy = mod.y + centerOff;
    const cIdx = cy * world.size + cx;
    if (world.struct[cIdx] !== STRUCT.NONE) continue;

    if (secondaryStruct) {
      world.struct[cIdx] = secondaryStruct;
      if (world.flora) world.flora[cIdx] = FLORA.NONE;
      if (world.veg) world.veg[cIdx] = 0;
      if (secondaryStruct === STRUCT.WATER_POT) {
        if (!world.potWater) world.potWater = new Float32Array(world.size * world.size);
        world.potWater[cIdx] = 1.0;
        if (world.moisture) world.moisture[cIdx] = Math.max(world.moisture[cIdx], 0.55);
      }
    } else if (job === 'farmer' || job === 'planter') {
      // Fazendinha: preenche o miolo 5x5 do lote 7x7, preservando 1 tile de borda ao redor
      for (let dy = 1; dy <= MOD_SIZE - 2; dy++) {
        for (let dx = 1; dx <= MOD_SIZE - 2; dx++) {
          const fx = mod.x + dx;
          const fy = mod.y + dy;
          const fi = fy * world.size + fx;
          if (world.struct[fi] !== STRUCT.NONE) continue;
          world.struct[fi] = STRUCT.CROP;
          if (world.flora) world.flora[fi] = FLORA.NONE;
          if (world.veg) world.veg[fi] = 0;
          if (world.crops) world.crops[fi] = 0.25;
          if (world.moisture) world.moisture[fi] = Math.max(world.moisture[fi], 0.45);
        }
      }
    }
  }

  return lot;
}

/**
 * Busca lote social variado (2, 3, 4 ou 1 módulo conforme o porte da cidade) e o registra.
 */
export function findNextSocialLot(world, maxModules = 4) {
  const cap = Math.max(1, Math.min(4, maxModules | 0));
  for (let n = cap; n >= 1; n--) {
    const spot = findNextModularLot(world, 'social', SOCIAL_SHAPES[n]);
    if (spot) return spot;
  }
  return null;
}

function canPlaceModuleAt(world, mx, my) {
  const { size, struct, mat, water } = world;
  if (mx < 2 || my < 2 || mx + MOD_SIZE > size - 2 || my + MOD_SIZE > size - 2) return false;
  if (Array.isArray(world.lots)) {
    for (let l = 0; l < world.lots.length; l++) {
      const lot = world.lots[l];
      for (let m = 0; m < lot.modules.length; m++) {
        const mod = lot.modules[m];
        if (mx < mod.x + MOD_SIZE && mx + MOD_SIZE > mod.x && my < mod.y + MOD_SIZE && my + MOD_SIZE > mod.y) {
          return false;
        }
      }
    }
  }
  for (let dy = 0; dy < MOD_SIZE; dy++) {
    for (let dx = 0; dx < MOD_SIZE; dx++) {
      const i = (my + dy) * size + (mx + dx);
      if (struct[i] !== STRUCT.NONE || mat[i] === MAT.ROCK || (water && water[i] >= 0.12)) return false;
    }
  }
  return true;
}

/**
 * Jogador propõe/posiciona um Lote Social (1 a 4 módulos 5x5) com banquinhos e cisterna pública.
 */
export function placeSocialLotAt(world, gx, gy, moduleCount = 1) {
  const count = Math.max(1, Math.min(4, moduleCount | 0));
  const shape = SOCIAL_SHAPES[count];
  const centerOff = (MOD_SIZE / 2) | 0;
  const originX = gx - centerOff;
  const originY = gy - centerOff;
  for (let k = 0; k < shape.length; k++) {
    if (!canPlaceModuleAt(world, originX + shape[k][0] * MOD_SIZE, originY + shape[k][1] * MOD_SIZE)) {
      return { ok: false, action: 'blocked', message: 'Espaço ocupado ou impróprio para Lote Social.' };
    }
  }
  if ((world.wood || 0) < 2 || (world.stone || 0) < 1) {
    return { ok: false, action: 'no_resources', message: 'Precisa 2 🪵 e 1 🪨 para o Lote Social.' };
  }
  world.wood -= 2;
  world.stone -= 1;

  const bounds = shapeBounds(shape);
  markStreetRingAroundRect(
    world,
    originX + bounds.minX * MOD_SIZE,
    originY + bounds.minY * MOD_SIZE,
    bounds.wTiles,
    bounds.hTiles
  );
  if (!Array.isArray(world.lots)) world.lots = [];
  const modules = shape.map(([sx, sy]) => ({
    x: originX + sx * MOD_SIZE,
    y: originY + sy * MOD_SIZE,
    sx,
    sy
  }));
  const lot = { id: world.lots.length + 1, job: 'social', originX, originY, hutIdx: -1, modules };
  world.lots.push(lot);

  if (!world.benches) world.benches = new Uint8Array(world.size * world.size);
  if (!world.torches) world.torches = new Uint8Array(world.size * world.size);
  for (let m = 0; m < modules.length; m++) {
    const mod = modules[m];
    const cx = mod.x + centerOff;
    const cy = mod.y + centerOff;
    const cIdx = cy * world.size + cx;
    if (m === 0 && world.struct[cIdx] === STRUCT.NONE) {
      world.struct[cIdx] = STRUCT.WATER_POT;
      if (!world.potWater) world.potWater = new Float32Array(world.size * world.size);
      world.potWater[cIdx] = 1.0;
    } else if (world.torches[cIdx] === 0) {
      world.torches[cIdx] = 1;
    }
    const bIdx = cy * world.size + (cx - 2);
    if (world.struct[bIdx] === STRUCT.NONE) world.benches[bIdx] = 1;
  }
  return { ok: true, action: 'social', lot, message: `Lote Social de ${count} módulo${count > 1 ? 's' : ''} criado!` };
}

/**
 * Posiciona o Armazém Geral externo (lote modular 2x2 = 10x10) no mapa.
 */
export function placeWarehouseAt(world, gx, gy) {
  const centerOff = (MOD_SIZE / 2) | 0;
  const originX = gx - centerOff;
  const originY = gy - centerOff;
  const shape = LOT_SHAPES.warehouse;
  for (let k = 0; k < shape.length; k++) {
    if (!canPlaceModuleAt(world, originX + shape[k][0] * MOD_SIZE, originY + shape[k][1] * MOD_SIZE)) {
      return { ok: false, action: 'blocked', message: 'Espaço 2×2 · 10×10 ocupado para o Armazém.' };
    }
  }
  if ((world.wood || 0) < 6 || (world.stone || 0) < 6) {
    return { ok: false, action: 'no_resources', message: 'Precisa 6 🪵 e 6 🪨 para erguer o Armazém Geral.' };
  }
  world.wood -= 6;
  world.stone -= 6;

  const bounds = shapeBounds(shape);
  markStreetRingAroundRect(world, originX, originY, bounds.wTiles, bounds.hTiles);
  if (!Array.isArray(world.lots)) world.lots = [];
  const modules = shape.map(([sx, sy]) => ({
    x: originX + sx * MOD_SIZE,
    y: originY + sy * MOD_SIZE,
    sx,
    sy
  }));
  const wIdx = gy * world.size + gx;
  world.struct[wIdx] = STRUCT.WAREHOUSE;
  if (world.flora) world.flora[wIdx] = FLORA.NONE;
  if (world.veg) world.veg[wIdx] = 0;
  const lot = { id: world.lots.length + 1, job: 'warehouse', originX, originY, hutIdx: wIdx, modules };
  world.lots.push(lot);
  return { ok: true, action: 'warehouse', idx: wIdx, lot, message: 'Armazém Geral · 2×2 construído!' };
}

/**
 * Registra a casa do jogador como lote 2x1 (2 módulos 7x7) rotacionado conforme `rot` (0..3)
 * e marca o caminho sugerido na frente da porta.
 */
export function registerPlayerHutLot(world, gx, gy, rot = 0) {
  const centerOff = (MOD_SIZE / 2) | 0;
  const r = ((rot | 0) % 4 + 4) % 4;
  const offsetsByRot = [
    [[0, 0], [1, 0]],
    [[0, 0], [0, 1]],
    [[0, 0], [-1, 0]],
    [[0, 0], [0, -1]]
  ];
  const shape = offsetsByRot[r];
  const bounds = shapeBounds(shape);
  const baseX = gx - centerOff;
  const baseY = gy - centerOff;
  const originX = Math.max(2, Math.min(world.size - 2 - bounds.wTiles, baseX + bounds.minX * MOD_SIZE));
  const originY = Math.max(2, Math.min(world.size - 2 - bounds.hTiles, baseY + bounds.minY * MOD_SIZE));

  if (!world.suggestedPath) world.suggestedPath = new Uint8Array(world.size * world.size);
  const markPathTile = (tx, ty) => {
    if (tx < 2 || ty < 2 || tx >= world.size - 2 || ty >= world.size - 2) return;
    const ti = ty * world.size + tx;
    if (!(world.mat[ti] === MAT.ROCK && world.hmap[ti] > 2.2) && (!world.water || world.water[ti] <= 0.25)) {
      world.suggestedPath[ti] = 1;
    }
  };

  if (r === 0) {
    const frontY = Math.min(world.size - 3, originY + MOD_SIZE);
    for (let x = Math.max(2, originX - 1); x <= Math.min(world.size - 3, originX + bounds.wTiles); x++) {
      markPathTile(x, frontY);
    }
  } else if (r === 1) {
    const frontX = Math.min(world.size - 3, originX + MOD_SIZE);
    for (let y = Math.max(2, originY - 1); y <= Math.min(world.size - 3, originY + bounds.hTiles); y++) {
      markPathTile(frontX, y);
    }
  } else if (r === 2) {
    const frontY = Math.max(2, originY - 1);
    for (let x = Math.max(2, originX - 1); x <= Math.min(world.size - 3, originX + bounds.wTiles); x++) {
      markPathTile(x, frontY);
    }
  } else {
    const frontX = Math.max(2, originX - 1);
    for (let y = Math.max(2, originY - 1); y <= Math.min(world.size - 3, originY + bounds.hTiles); y++) {
      markPathTile(frontX, y);
    }
  }

  if (!Array.isArray(world.lots)) world.lots = [];
  const modules = shape.map(([sx, sy]) => {
    const lx = sx - bounds.minX;
    const ly = sy - bounds.minY;
    return {
      x: originX + lx * MOD_SIZE,
      y: originY + ly * MOD_SIZE,
      sx: lx,
      sy: ly
    };
  });
  const lot = { id: world.lots.length + 1, job: 'player_hut', rot: r, originX, originY, hutIdx: gy * world.size + gx, modules };
  world.lots.push(lot);
  return lot;
}

/**
 * Retorna a rotação (0=Sul, 1=Leste, 2=Norte, 3=Oeste) da cabana voltada para a rua mais próxima.
 */
export function nearestRoadRotation(world, hx, hy) {
  const { size } = world;
  // Ordem compatível com HUT_DOOR_DIR: 0=[0,1] Sul, 1=[1,0] Leste, 2=[0,-1] Norte, 3=[-1,0] Oeste
  const dirs = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  let bestRot = 0;
  let bestDist = Infinity;
  for (let d = 1; d <= 14; d++) {
    for (let r = 0; r < 4; r++) {
      const tx = hx + dirs[r][0] * d;
      const ty = hy + dirs[r][1] * d;
      if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
      const ti = ty * size + tx;
      if (world.suggestedPath?.[ti] === 1 || world.paved?.[ti] === 1 || (world.wear?.[ti] || 0) >= 8) {
        if (d < bestDist) {
          bestDist = d;
          bestRot = r;
        }
      }
    }
  }
  return bestRot;
}
