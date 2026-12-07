/**
 * Pisoteio (GDD §7.14): cada passagem marca o tile. Com uso vira picada, trilha, caminho e
 * estradinha; sem uso, as marcas somem, e quanto mais desenvolvido o estágio, mais devagar
 * (criar custa passadas, desfazer custa tempo). A estrada pavimentada vem com o Pedreiro.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */
import { FLORA } from './world.js';
import { isInsideSocialLot } from './city-grid.js';
import { regionOf, computeActiveSpans } from './regions.js';
// pisar é coisa de gente: as marcas somem no relógio do dia (como o fogo), não no da ecologia
import { CLOCK_SECONDS_PER_DAY, GAME_HOURS_PER_DAY } from './flora.js';

export const TRAMPLE_CONFIG = {
  // marcas por passagem (entrar no tile)
  PASS: 1,
  // marcas para cada estágio
  PICADA_AT: 3,
  TRAIL_AT: 8,
  PATH_AT: 30,
  ROAD_AT: 80,
  // teto das marcas: a rota muito usada acumula crédito e aguenta mais tempo largada
  MAX: 120,
  // cada passagem também marca os 4 vizinhos: o caminho alarga; a estradinha fica com 2 tiles
  SPILL_PATH: 0.25,
  SPILL_ROAD: 0.5,
  // horas de jogo sem uso antes de as marcas começarem a sumir (meio dia)
  GRACE_HOURS: 10,
  // horas de jogo de abandono para sumir uma marca, pelo estágio atual
  // (nada, picada, trilha, caminho, estradinha)
  HOURS_PER_MARK: [1, 1, 2, 4, 7],
  // quanto da grama cada passagem amassa (suave para não arrancar o jardim ao regar)
  GRASS_LOSS: 0.045
};

// multiplicador de velocidade do personagem por estágio do piso (GDD §7.14 / Bloco B2)
export const ROAD_SPEED_MULT = [1.0, 1.0, 1.0, 1.15, 1.25, 1.35];

// Pontes pelo Desejo: mesmos estágios orgânicos, com o DOBRO do tempo de decaimento dos caminhos
export const BRIDGE_CONFIG = {
  FORD_AT: 5,
  PLANK_AT: 18,
  WOOD_AT: 45,
  REINFORCED_AT: 90,
  MAX: 130,
  GRACE_HOURS: 20, // 2x TRAMPLE_CONFIG.GRACE_HOURS (10h)
  HOURS_PER_MARK: [2, 2, 4, 8, 14], // 2x TRAMPLE_CONFIG.HOURS_PER_MARK ([1, 1, 2, 4, 7])
  FLOOD_WASH_WATER: 0.55
};

export const BRIDGE_STAGE = { NONE: 0, FORD: 1, PLANK: 2, WOOD: 3, REINFORCED: 4, STONE: 5 };
export const BRIDGE_NAMES = ['', 'Vau', 'Pinguela', 'Ponte de Madeira', 'Ponte Reforçada', 'Ponte de Pedra'];
export const BRIDGE_SPEED_MULT = [1.0, 1.0, 1.05, 1.15, 1.25, 1.35];

export const WEAR_STAGE = { NONE: 0, PICADA: 1, TRAIL: 2, PATH: 3, ROAD: 4, PAVED: 5 };
export const WEAR_NAMES = ['', 'Picada', 'Trilha', 'Caminho', 'Estradinha', 'Calçada'];

function stageOfBridgeWear(w) {
  const c = BRIDGE_CONFIG;
  if (w >= c.REINFORCED_AT) return BRIDGE_STAGE.REINFORCED;
  if (w >= c.WOOD_AT) return BRIDGE_STAGE.WOOD;
  if (w >= c.PLANK_AT) return BRIDGE_STAGE.PLANK;
  if (w >= c.FORD_AT) return BRIDGE_STAGE.FORD;
  return BRIDGE_STAGE.NONE;
}

/**
 * Estágio da ponte no tile i: 0 nada, 1 vau, 2 pinguela, 3 madeira, 4 reforçada, 5 pedra.
 */
export function bridgeStage(world, i) {
  if (world.bridgePaved && world.bridgePaved[i] === 1) return BRIDGE_STAGE.STONE;
  return stageOfBridgeWear(world.bridgeWear ? world.bridgeWear[i] : 0);
}

/**
 * Detecta se (gx, gy) está em leito/depressão de rio com desnível ou água entre margens.
 */
export function isRiverbedDepression(world, gx, gy) {
  const { size, hmap, water } = world;
  if (!hmap || gx < 0 || gy < 0 || gx >= size || gy >= size) return false;
  const i = gy * size + gx;
  if (water && water[i] > 0.05) return true;
  if (hmap[i] <= 0.12) return true;
  const h = hmap[i];
  const ewDip = gx > 0 && gx < size - 1 && hmap[i - 1] >= h + 0.25 && hmap[i + 1] >= h + 0.25;
  const nsDip = gy > 0 && gy < size - 1 && hmap[i - size] >= h + 0.25 && hmap[i + size] >= h + 0.25;
  return ewDip || nsDip;
}

/**
 * Multiplicador de velocidade de caminhada no tile (gx, gy): +15% Caminho, +25% Estradinha, +35% Calçada/Ponte.
 * @param {object} world
 * @param {number} gx
 * @param {number} gy
 * @returns {number}
 */
export function roadSpeedMultiplier(world, gx, gy) {
  if (!world || gx < 0 || gy < 0 || gx >= world.size || gy >= world.size) return 1.0;
  const i = Math.floor(gy) * world.size + Math.floor(gx);
  const bs = bridgeStage(world, i);
  if (bs > 0) return BRIDGE_SPEED_MULT[bs] ?? 1.0;
  const st = wearStage(world, i);
  return ROAD_SPEED_MULT[st] ?? 1.0;
}

const HOUR_SECONDS = CLOCK_SECONDS_PER_DAY / GAME_HOURS_PER_DAY;

function stageOfWear(w) {
  const c = TRAMPLE_CONFIG;
  if (w >= c.ROAD_AT) return WEAR_STAGE.ROAD;
  if (w >= c.PATH_AT) return WEAR_STAGE.PATH;
  if (w >= c.TRAIL_AT) return WEAR_STAGE.TRAIL;
  if (w >= c.PICADA_AT) return WEAR_STAGE.PICADA;
  return WEAR_STAGE.NONE;
}

/**
 * Estágio do pisoteio no tile i: 0 nada, 1 picada, 2 trilha, 3 caminho, 4 estradinha.
 * @param {object} world
 * @param {number} i
 */
export function wearStage(world, i) {
  if (world.paved && world.paved[i] === 1) return WEAR_STAGE.PAVED;
  return stageOfWear(world.wear ? world.wear[i] : 0);
}

/**
 * O tile é chão de passagem (trilha da caravana ou pisoteio a partir da trilha)? Ali nada nasce
 * sozinho. A picada é só mato amassado: ainda nasce.
 * @param {object} world
 * @param {number} i
 */
export function isTrodden(world, i) {
  return (world.pathMask && world.pathMask[i] === 1) ||
    (world.paved !== undefined && world.paved !== null && world.paved[i] === 1) ||
    (world.wear !== undefined && world.wear !== null && world.wear[i] >= TRAMPLE_CONFIG.TRAIL_AT);
}

/**
 * Acorda a região do tile i (o chão mudou e precisa aparecer).
 * @param {object} world
 * @param {number} i
 */
export function wakeTileRegion(world, i) {
  if (!world.regionActive) return;
  const x = i % world.size, y = (i - x) / world.size;
  const r = regionOf(world, x, y);
  if (!world.regionActive[r]) {
    world.regionActive[r] = 1;
    computeActiveSpans(world);
  }
}

function addWear(world, i, amount) {
  const c = TRAMPLE_CONFIG;
  let effAmount = amount;
  // jardim úmido sob copa resiste ao desgaste casual antes de virar trilha
  if (
    world.wear[i] < c.TRAIL_AT &&
    world.flora && world.flora[i] === FLORA.GRASS &&
    world.moisture && world.moisture[i] >= 0.25 &&
    world.shade && world.shade[i] >= 0.15
  ) {
    effAmount *= 0.5;
  }
  world.wear[i] = Math.min(c.MAX, world.wear[i] + effAmount);
  // pisou: a folga recomeça
  if (world.wearIdle) world.wearIdle[i] = 0;
  // a grama amassada some aos poucos
  if (world.flora && world.flora[i] === FLORA.GRASS) {
    world.veg[i] = Math.max(0, world.veg[i] - c.GRASS_LOSS * effAmount);
    if (world.veg[i] < 0.05) {
      world.veg[i] = 0;
      world.flora[i] = FLORA.NONE;
    }
  }
  // a região acorda na hora (as marcas precisam sumir com o tempo e aparecer no chão)
  wakeTileRegion(world, i);
}

/**
 * Alguém passou pelo tile (gx, gy): uma marca de pisoteio; no caminho e na estradinha, os
 * vizinhos também.
 * @param {object} world
 * @param {number} gx
 * @param {number} gy
 * @param {number} [marks] marcas desta passagem (a carroça, no futuro, marca mais)
 * @returns {number} estágio do tile depois da passagem
 */
export function tramplePass(world, gx, gy, marks = TRAMPLE_CONFIG.PASS) {
  const { size } = world;
  if (!world.wear || gx < 0 || gy < 0 || gx >= size || gy >= size) return 0;
  const i = gy * size + gx;
  if (isInsideSocialLot(world, gx, gy)) return wearStage(world, i);
  addWear(world, i, marks);
  if (world.bridgeWear && (isRiverbedDepression(world, gx, gy) || world.bridgeWear[i] > 0)) {
    world.bridgeWear[i] = Math.min(BRIDGE_CONFIG.MAX, world.bridgeWear[i] + marks);
    if (world.bridgeIdle) world.bridgeIdle[i] = 0;
  }
  const stage = wearStage(world, i);
  if (stage >= WEAR_STAGE.PATH) {
    const spill = (stage >= WEAR_STAGE.ROAD ? TRAMPLE_CONFIG.SPILL_ROAD : TRAMPLE_CONFIG.SPILL_PATH) * marks;
    if (gx > 0) addWear(world, i - 1, spill);
    if (gx < size - 1) addWear(world, i + 1, spill);
    if (gy > 0) addWear(world, i - size, spill);
    if (gy < size - 1) addWear(world, i + size, spill);
  }
  return wearStage(world, i);
}

/**
 * Sem uso, depois da folga, as marcas somem no relógio do dia, só nas regiões acordadas; cada
 * marca leva as horas do estágio em que o tile está (a estradinha desce a caminho, depois a
 * trilha, cada vez mais rápido).
 * @param {object} world
 * @param {number} dt segundos do relógio do dia
 */
export function stepTrampleDecay(world, dt) {
  const wear = world.wear;
  if (!wear) return;
  if (!world.wearIdle || world.wearIdle.length !== wear.length) world.wearIdle = new Float32Array(wear.length);
  const idle = world.wearIdle;
  const grace = TRAMPLE_CONFIG.GRACE_HOURS * HOUR_SECONDS;
  const hpm = TRAMPLE_CONFIG.HOURS_PER_MARK;
  const size = world.size, RS = world.regionSize, spans = world._activeSpans;
  for (let y = 0; y < size; y++) {
    const span = spans ? spans[(y / RS) | 0] : [0, size];
    const row = y * size;
    for (let k = 0; k < span.length; k += 2) {
      for (let x = span[k]; x < span[k + 1]; x++) {
        const i = row + x;
        if (world.paved && world.paved[i] === 1) continue;
        const w = wear[i];
        if (w <= 0) continue;
        if (idle[i] < grace) {
          idle[i] += dt;
          continue;
        }
        const st = stageOfWear(w);
        const moistRecover = (st <= WEAR_STAGE.PICADA &&
          world.moisture && world.moisture[i] >= 0.25 &&
          world.fertility && world.fertility[i] >= 0.15) ? 2.0 : 1.0;
        const loss = (dt * moistRecover) / (hpm[st] * HOUR_SECONDS);
        wear[i] = w > loss ? w - loss : 0;
      }
    }
  }
}

/**
 * Decaimento das pontes orgânicas sem uso (no relógio do dia, com o DOBRO do tempo dos caminhos).
 * Ponte de Pedra (`bridgePaved === 1`) não decai.
 * @param {object} world
 * @param {number} dt segundos do relógio do dia
 */
export function stepBridgeDecay(world, dt) {
  const bw = world.bridgeWear;
  if (!bw) return;
  if (!world.bridgeIdle || world.bridgeIdle.length !== bw.length) {
    world.bridgeIdle = new Float32Array(bw.length);
  }
  const idle = world.bridgeIdle;
  const grace = BRIDGE_CONFIG.GRACE_HOURS * HOUR_SECONDS;
  const hpm = BRIDGE_CONFIG.HOURS_PER_MARK;
  const size = world.size, RS = world.regionSize, spans = world._activeSpans;
  for (let y = 0; y < size; y++) {
    const span = spans ? spans[(y / RS) | 0] : [0, size];
    const row = y * size;
    for (let k = 0; k < span.length; k += 2) {
      for (let x = span[k]; x < span[k + 1]; x++) {
        const i = row + x;
        if (world.bridgePaved && world.bridgePaved[i] === 1) continue;
        const w = bw[i];
        if (w <= 0) continue;
        const st = stageOfBridgeWear(w);
        // Cheia forte pode desgastar vau/pinguela fraca; madeira/reforçada/pedra seguram
        if (st <= BRIDGE_STAGE.PLANK && world.water && world.water[i] > BRIDGE_CONFIG.FLOOD_WASH_WATER) {
          const wash = 1.5 * dt;
          bw[i] = w > wash ? w - wash : 0;
          continue;
        }
        if (idle[i] < grace) {
          idle[i] += dt;
          continue;
        }
        const loss = dt / (hpm[st] * HOUR_SECONDS);
        bw[i] = w > loss ? w - loss : 0;
      }
    }
  }
}
