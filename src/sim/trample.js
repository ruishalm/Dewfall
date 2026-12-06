/**
 * Pisoteio (GDD §7.12/§7.14): cada passagem marca o tile. Com uso vira trilha, depois caminho mais
 * largo; sem uso, as marcas somem devagar e o mato volta. (A rua de pedra vem com o Pedreiro.)
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */
import { FLORA } from './world.js';
import { regionOf, computeActiveSpans } from './regions.js';
// pisar é coisa de gente: as marcas somem no relógio do dia (como o fogo), não no da ecologia
import { CLOCK_SECONDS_PER_DAY } from './flora.js';

export const TRAMPLE_CONFIG = {
  // marcas por passagem (entrar no tile)
  PASS: 1,
  // marcas para virar trilha e caminho
  TRAIL_AT: 8,
  PATH_AT: 30,
  // teto das marcas
  MAX: 60,
  // num caminho, cada passagem também marca os 4 vizinhos (o caminho alarga)
  SPILL: 0.25,
  // dias do relógio sem ninguém pisar antes de as marcas começarem a sumir
  GRACE_DAYS: 2,
  // marcas que somem por dia do relógio depois da folga
  DECAY_PER_DAY: 2,
  // quanto da grama cada passagem amassa
  GRASS_LOSS: 0.2
};

export const WEAR_STAGE = { NONE: 0, TRAIL: 1, PATH: 2 };

/**
 * Estágio do pisoteio no tile i: 0 nada, 1 trilha, 2 caminho.
 * @param {object} world
 * @param {number} i
 */
export function wearStage(world, i) {
  const w = world.wear ? world.wear[i] : 0;
  return w >= TRAMPLE_CONFIG.PATH_AT ? WEAR_STAGE.PATH : (w >= TRAMPLE_CONFIG.TRAIL_AT ? WEAR_STAGE.TRAIL : WEAR_STAGE.NONE);
}

/**
 * O tile é chão de passagem (trilha da caravana ou pisoteio)? Ali nada nasce sozinho.
 * @param {object} world
 * @param {number} i
 */
export function isTrodden(world, i) {
  return (world.pathMask && world.pathMask[i] === 1) ||
    (world.wear !== undefined && world.wear !== null && world.wear[i] >= TRAMPLE_CONFIG.TRAIL_AT);
}

function addWear(world, i, amount) {
  const c = TRAMPLE_CONFIG;
  world.wear[i] = Math.min(c.MAX, world.wear[i] + amount);
  // pisou: a folga recomeça
  if (world.wearIdle) world.wearIdle[i] = 0;
  // a grama amassada some aos poucos
  if (world.flora && world.flora[i] === FLORA.GRASS) {
    world.veg[i] = Math.max(0, world.veg[i] - c.GRASS_LOSS * amount);
    if (world.veg[i] < 0.05) {
      world.veg[i] = 0;
      world.flora[i] = FLORA.NONE;
    }
  }
  // a região acorda na hora (as marcas precisam sumir com o tempo e aparecer no chão)
  if (world.regionActive) {
    const x = i % world.size, y = (i - x) / world.size;
    const r = regionOf(world, x, y);
    if (!world.regionActive[r]) {
      world.regionActive[r] = 1;
      computeActiveSpans(world);
    }
  }
}

/**
 * Alguém passou pelo tile (gx, gy): uma marca de pisoteio; no caminho, os vizinhos também.
 * @param {object} world
 * @param {number} gx
 * @param {number} gy
 * @returns {number} estágio do tile depois da passagem
 */
export function tramplePass(world, gx, gy) {
  const { size } = world;
  if (!world.wear || gx < 0 || gy < 0 || gx >= size || gy >= size) return 0;
  const i = gy * size + gx;
  addWear(world, i, TRAMPLE_CONFIG.PASS);
  if (world.wear[i] >= TRAMPLE_CONFIG.PATH_AT) {
    const spill = TRAMPLE_CONFIG.SPILL * TRAMPLE_CONFIG.PASS;
    if (gx > 0) addWear(world, i - 1, spill);
    if (gx < size - 1) addWear(world, i + 1, spill);
    if (gy > 0) addWear(world, i - size, spill);
    if (gy < size - 1) addWear(world, i + size, spill);
  }
  return wearStage(world, i);
}

/**
 * Sem uso, depois da folga, as marcas somem (no relógio do dia), só nas regiões acordadas.
 * @param {object} world
 * @param {number} dt segundos do relógio do dia
 */
export function stepTrampleDecay(world, dt) {
  const wear = world.wear;
  if (!wear) return;
  if (!world.wearIdle || world.wearIdle.length !== wear.length) world.wearIdle = new Float32Array(wear.length);
  const idle = world.wearIdle;
  const grace = TRAMPLE_CONFIG.GRACE_DAYS * CLOCK_SECONDS_PER_DAY;
  const loss = (TRAMPLE_CONFIG.DECAY_PER_DAY / CLOCK_SECONDS_PER_DAY) * dt;
  const size = world.size, RS = world.regionSize, spans = world._activeSpans;
  for (let y = 0; y < size; y++) {
    const span = spans ? spans[(y / RS) | 0] : [0, size];
    const row = y * size;
    for (let k = 0; k < span.length; k += 2) {
      for (let x = span[k]; x < span[k + 1]; x++) {
        const i = row + x;
        if (wear[i] > 0) {
          if (idle[i] < grace) idle[i] += dt;
          else wear[i] = wear[i] > loss ? wear[i] - loss : 0;
        }
      }
    }
  }
}
