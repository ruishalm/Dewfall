/**
 * DewKeeper NPC Arrival Director & World-Awareness Gossip Engine.
 * Paces visitors, storm refugees, and caravans, and seeds contextual memories.
 * Pure ES Module — zero DOM, Canvas, or Node-only dependencies.
 */

import { hash2i } from './rng.js';
import { recordNpcMemory } from './npc-dialogue.js';
import { STRUCT } from './world.js';

/**
 * Ritmo de chegadas (decisão do Rui, dez/2026): o começo é solidão.
 * - Primeiro visitante/morador só com oásis mínimo: 45 tiles vivos e
 *   8 árvores/arbustos (contagem absoluta, não % — o mapa é grande),
 *   ou evento equivalente (nascente despertada / oásis fase 2+), e nunca no dia 1.
 * - Nunca mais de um estrangeiro por vez: visitante, refugiado, morador
 *   recém-chegado e caravana contam juntos.
 * - Mercador só depois do dia 10 (dia 11+) e com vila mínima:
 *   3 moradores e 3 cabanas.
 * - Entre uma chegada e outra, pelo menos um dia de relógio (600s).
 * Saves antigos não quebram: quem já está no vale fica; só as próximas
 * chegadas esperam o ritmo novo.
 */
export const ARRIVAL_PACING = {
  minVegCount: 45,
  minWoodyCount: 8,
  earliestVisitorDay: 2,
  merchantAfterDay: 10,
  merchantMinVillagers: 3,
  merchantMinHuts: 3,
  secondsBetweenArrivals: 600
};

export function hasForeignGuest(world) {
  const visitors = Array.isArray(world?.visitors) ? world.visitors : [];
  return visitors.length > 0 || Boolean(world?.caravan?.active);
}

export function hasMinimumOasis(world) {
  if (!world) return false;
  if (world.springAwakened || (world.oasisPhase || 1) >= 2) return true;
  const stats = world.stats || {};
  const woody = (stats.treeCount || 0) + (stats.bushCount || 0);
  return (stats.vegCount || 0) >= ARRIVAL_PACING.minVegCount && woody >= ARRIVAL_PACING.minWoodyCount;
}


/**
 * Ensures world.director exists with default pacing state.
 * @param {object} world
 * @returns {{ lastArrivalTime: number, lastStormRefugeeDay: number, gossipTimer: number }}
 */
export function ensureDirectorState(world) {
  const defaults = {
    lastArrivalTime: -999,
    lastStormRefugeeDay: -10,
    gossipTimer: 75
  };
  if (!world || typeof world !== 'object') return defaults;
  if (!world.director || typeof world.director !== 'object') {
    world.director = { ...defaults };
    return world.director;
  }
  if (!Number.isFinite(world.director.lastArrivalTime)) {
    world.director.lastArrivalTime = defaults.lastArrivalTime;
  }
  if (!Number.isFinite(world.director.lastStormRefugeeDay)) {
    world.director.lastStormRefugeeDay = defaults.lastStormRefugeeDay;
  }
  if (!Number.isFinite(world.director.gossipTimer)) {
    world.director.gossipTimer = defaults.gossipTimer;
  }
  return world.director;
}

/**
 * Checks whether the director allows a new arrival of the given kind ('refugee' | 'visitor' | 'caravan').
 * @param {object} world
 * @param {string} kind
 * @returns {boolean}
 */
export function canDirectorAllowArrival(world, kind) {
  if (!world || typeof world !== 'object') return false;
  const d = ensureDirectorState(world);
  const simTime = Number.isFinite(world.simTime) ? world.simTime : 0;
  const day = Number.isFinite(world.day) ? world.day : 1;

  // Um estrangeiro por vez, contando visitante, refugiado e caravana.
  if (hasForeignGuest(world)) return false;
  // Respiro entre chegadas: solidão também entre uma visita e outra.
  if (d.lastArrivalTime >= 0 && simTime - d.lastArrivalTime < ARRIVAL_PACING.secondsBetweenArrivals) return false;

  if (kind === 'refugee') {
    if (world.weather !== 'sandstorm' && world.weather !== 'storm') return false;
    // Refugiado de tempestade é o evento equivalente: pode vir sem oásis
    // mínimo, mas não no primeiro dia de solidão absoluta sem abrigo.
    if (day < ARRIVAL_PACING.earliestVisitorDay && (world.stats?.hutCount || 0) < 1) return false;
    if (day - d.lastStormRefugeeDay < 2) return false;
    const roll = hash2i(world.seed || 1337, day * 31 + Math.floor(simTime / 40), 73);
    return roll < 0.30;
  }

  if (kind === 'visitor' || kind === 'resident') {
    if (day < ARRIVAL_PACING.earliestVisitorDay) return false;
    if (!hasMinimumOasis(world)) return false;
    return true;
  }

  if (kind === 'caravan') {
    if (day <= ARRIVAL_PACING.merchantAfterDay) return false;
    const villagers = Array.isArray(world.villagers) ? world.villagers.length : 0;
    if (villagers < ARRIVAL_PACING.merchantMinVillagers) return false;
    if ((world.stats?.hutCount || 0) < ARRIVAL_PACING.merchantMinHuts) return false;
    return true;
  }

  return false;
}

/**
 * Records an arrival timestamp/day and shares a concise world memory with up to 3 villagers.
 * @param {object} world
 * @param {string} kind
 * @param {string} [label]
 */
export function recordDirectorArrival(world, kind, label = '') {
  if (!world || typeof world !== 'object') return;
  const d = ensureDirectorState(world);
  const simTime = Number.isFinite(world.simTime) ? world.simTime : 0;
  const day = Number.isFinite(world.day) ? world.day : 1;

  d.lastArrivalTime = simTime;
  if (kind === 'refugee') {
    d.lastStormRefugeeDay = day;
  }

  let memoryText = '';
  if (kind === 'caravan') {
    memoryText = `O mercador ${label || 'da caravana'} chegou com sua caravana.`;
  } else if (kind === 'refugee') {
    memoryText = `${label || 'Um viajante'} chegou buscando abrigo da tempestade.`;
  } else if (kind === 'visitor' || kind === 'resident') {
    memoryText = `${label || 'Um viajante'} chegou para visitar o vale.`;
  }

  const villagers = Array.isArray(world.villagers) ? world.villagers : [];
  if (!memoryText || villagers.length === 0) return;

  const count = Math.min(3, villagers.length);
  const start = Math.abs(Math.floor(simTime) + day) % villagers.length;
  for (let i = 0; i < count; i++) {
    const v = villagers[(start + i) % villagers.length];
    if (v && typeof v === 'object') {
      recordNpcMemory(v, memoryText, { kind: 'world', day, weight: 1 });
    }
  }
}

/**
 * Advances the director gossip timer and periodically records a contextual world memory on one villager.
 * @param {object} world
 * @param {number} dt
 */
export function stepNpcDirector(world, dt) {
  if (!world || typeof world !== 'object') return;
  const d = ensureDirectorState(world);
  const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  d.gossipTimer -= stepDt;
  if (d.gossipTimer > 0) return;

  d.gossipTimer = 90;

  const villagers = Array.isArray(world.villagers) ? world.villagers : [];
  if (villagers.length < 2) return;

  const day = Number.isFinite(world.day) ? world.day : 1;
  const simTime = Number.isFinite(world.simTime) ? world.simTime : 0;
  const seed = world.seed || 1337;

  const vIdx = Math.floor(hash2i(seed, day * 17 + Math.floor(simTime), 59) * villagers.length) % villagers.length;
  const villager = villagers[vIdx];
  const neighbor = villagers[(vIdx + 1) % villagers.length];
  if (!villager || typeof villager !== 'object') return;

  const topics = [];
  if (world.weather === 'rain') {
    topics.push('A chuva refrescou o vale e molhou a terra.');
  } else if (world.weather === 'sandstorm' || world.weather === 'storm') {
    topics.push('O vento forte levantou muita areia hoje.');
  } else if (world.weather === 'dew') {
    topics.push('O orvalho da manhã deixou as folhas úmidas.');
  } else {
    topics.push('O sol está firme hoje pelo vale.');
  }

  let hasCrops = false;
  if (world.struct) {
    for (let i = 0; i < world.struct.length; i++) {
      if (world.struct[i] === STRUCT.CROP) {
        hasCrops = true;
        break;
      }
    }
  }
  if (hasCrops) {
    topics.push('Nossos canteiros estão crescendo aos poucos.');
  }

  if ((world.eggDrops?.length || 0) > 0) {
    topics.push('As galinhas botaram ovos frescos perto do oásis.');
  } else if ((world.eggs || 0) > 0) {
    topics.push('Já temos ovos guardados na despensa.');
  }

  if (world.caravan?.active) {
    topics.push(`A caravana de ${world.caravan.merchantName || world.caravan.name || 'mercador'} está acampada por aqui.`);
  }

  topics.push(`Conversei com ${neighbor?.name || 'um vizinho'} sobre a vila.`);

  const tIdx = Math.floor(hash2i(seed, day * 23 + Math.floor(simTime), 61) * topics.length) % topics.length;
  recordNpcMemory(villager, topics[tIdx], { kind: 'gossip', day, weight: 1 });
}
