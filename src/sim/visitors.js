/**
 * DewKeeper 1–6 Stage Visitor & Recruitment System.
 * Pure ES Module — zero DOM, Canvas, or Node-only dependencies.
 */

import { STRUCT, MAT, FLORA, SPECIES, addSeeds, speciesByKey } from './world.js';
import { pickOrGenerateTraveler } from './villager-catalog.js';
import { ensureNpcDialogueState, recordNpcMemory, adjustNpcAffinity } from './npc-dialogue.js';
import { canDirectorAllowArrival, recordDirectorArrival } from './npc-director.js';
import { findPath } from './pathfind.js';
import { hash2i } from './rng.js';

export const VISITOR_ARCHETYPES = {
  refugee: {
    id: 'refugee',
    label: 'Refugiado',
    targetStages: 1,
    staySeconds: 240,
    interests: ['asylum', 'firewood']
  },
  passerby: {
    id: 'passerby',
    label: 'De Passagem',
    targetStages: 2,
    staySeconds: 200,
    interests: ['village', 'food']
  },
  vacationer: {
    id: 'vacationer',
    label: 'Em Férias',
    targetStages: 3,
    staySeconds: 260,
    interests: ['water', 'village']
  },
  seasonal: {
    id: 'seasonal',
    label: 'Temporada',
    targetStages: 4,
    staySeconds: 320,
    interests: ['work', 'food']
  },
  artisan_picky: {
    id: 'artisan_picky',
    label: 'Artesão Exigente',
    targetStages: 6,
    staySeconds: 300,
    interests: ['work', 'firewood']
  }
};

export const VISITOR_STAGE_NAMES = [
  '',
  'Passagem',
  'Acolhimento',
  'Férias',
  'Temporada',
  'Negociando Lote',
  'Pronto p/ Morar'
];

const ARCHETYPE_CYCLE = ['passerby', 'vacationer', 'seasonal', 'artisan_picky'];

const TOPIC_KEYWORDS = {
  asylum: ['abrigo', 'asilo', 'refugio', 'tempestade', 'teto', 'morar', 'ficar', 'asylum', 'shelter', 'storm', 'refuge', 'stay'],
  firewood: ['lenha', 'madeira', 'fogo', 'fogueira', 'aquecer', 'wood', 'firewood', 'log', 'logs', 'fire', 'lena', 'madera', 'fuego'],
  food: ['comida', 'alimento', 'fome', 'despensa', 'pao', 'fruto', 'food', 'eat', 'hungry', 'pantry', 'meal', 'hambre'],
  water: ['agua', 'seca', 'chuva', 'poco', 'oasis', 'verde', 'planta', 'sede', 'water', 'drought', 'rain', 'well', 'green', 'sequia', 'lluvia', 'pozo'],
  work: ['trabalho', 'trabalha', 'oficio', 'obra', 'pesquisa', 'tech', 'ferramenta', 'construir', 'work', 'job', 'craft', 'research', 'build', 'trabajo'],
  village: ['vila', 'aldeia', 'gente', 'morador', 'vale', 'novidade', 'village', 'town', 'valley', 'news', 'folk', 'aldea', 'pueblo', 'valle']
};

function clampCoord(val, size) {
  const max = Math.max(2, (size || 64) - 3);
  return Math.max(2, Math.min(max, Math.round(val)));
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function isTilePassable(world, x, y) {
  const size = world?.size || 64;
  if (x < 0 || y < 0 || x >= size || y >= size) return false;
  const idx = y * size + x;
  if (world.mat && world.mat[idx] === MAT.ROCK && (!world.hmap || world.hmap[idx] > 2.2)) return false;
  if (world.mat && world.mat[idx] === MAT.WATER) return false;
  if (world.water && world.water[idx] > 0.35) return false;
  if (world.struct) {
    const st = world.struct[idx];
    if (st === STRUCT.HUT || st === STRUCT.WELL || st === STRUCT.WINDBREAK || st === STRUCT.CAMPFIRE || st === STRUCT.CAMPFIRE_RINGED) {
      return false;
    }
  }
  return true;
}

function isSafeCampTile(world, x, y) {
  const size = world?.size || 64;
  if (x < 2 || y < 2 || x > size - 3 || y > size - 3) return false;
  const idx = y * size + x;
  if (world.struct && world.struct[idx] !== STRUCT.NONE) return false;
  if (world.mat && (world.mat[idx] === MAT.ROCK || world.mat[idx] === MAT.WATER)) return false;
  if (world.water && world.water[idx] >= 0.12) return false;
  if (world.hmap) {
    const h = world.hmap[idx];
    if (h > 2.2) return false;
    const neighbors = [
      y * size + (x + 1),
      y * size + (x - 1),
      (y + 1) * size + x,
      (y - 1) * size + x
    ];
    for (let i = 0; i < neighbors.length; i++) {
      if (Math.abs(h - world.hmap[neighbors[i]]) > 0.65) return false;
    }
  }
  return true;
}

function allocateVisitorId(world) {
  let seq = Number.isFinite(world._visitorSeq) ? world._visitorSeq : 0;
  const usedIds = new Set();
  for (const list of [world.villagers, world.visitors]) {
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i++) {
      if (list[i]?.id !== undefined && list[i]?.id !== null) {
        usedIds.add(String(list[i].id));
      }
    }
  }
  let candidate;
  do {
    seq += 1;
    candidate = `vis_${seq}`;
  } while (usedIds.has(candidate));
  world._visitorSeq = seq;
  return candidate;
}

function pickSpawnPosition(world, seedNum, fallback) {
  const size = world?.size || 64;
  const wellX = Number.isFinite(world?.wellX) ? world.wellX : Math.floor(size * 0.36);
  const wellY = Number.isFinite(world?.wellY) ? world.wellY : Math.floor(size * 0.5);
  const seed = (world?.seed || 1337) + Math.floor(seedNum || 0);
  const baseAngle = hash2i(seedNum || 1, world?.day || 1, seed) * Math.PI * 2;
  const minR = Math.min(26, Math.max(10, Math.floor(size * 0.30)));
  const maxR = Math.min(36, Math.max(14, Math.floor(size * 0.42)));

  for (let attempt = 0; attempt < 16; attempt++) {
    const angle = baseAngle + (attempt * Math.PI) / 8;
    const radius = minR + hash2i(seedNum + attempt + 7, world?.day || 1, seed) * (maxR - minR);
    const sx = clampCoord(wellX + Math.cos(angle) * radius, size);
    const sy = clampCoord(wellY + Math.sin(angle) * radius, size);
    if (isTilePassable(world, sx, sy)) {
      return { x: sx, y: sy };
    }
  }
  return {
    x: clampCoord(fallback?.x ?? wellX + 3, size),
    y: clampCoord(fallback?.y ?? wellY + 3, size)
  };
}

function buildInterests(arch, entry) {
  const list = [...arch.interests];
  const pushUnique = (topic) => {
    if (topic && !list.includes(topic)) list.push(topic);
  };
  if (entry?.preferredJob && entry.preferredJob !== 'resident') {
    pushUnique('work');
  }
  if (entry?.trait === 'green_thumb') {
    pushUnique('water');
  } else if (entry?.trait === 'fast_builder' || entry?.trait === 'research_bonus') {
    pushUnique('work');
  }
  if (typeof entry?.mbti === 'string' && entry.mbti.startsWith('E')) {
    pushUnique('village');
  }
  return list;
}

function resolveTopicKey(intentKind, playerText, gaveGift) {
  const kind = String(intentKind || '').trim();
  if (kind === 'give_firewood' || kind === 'ask_wood_source' || kind === 'wood' || kind === 'firewood') return 'firewood';
  if (kind === 'give_food' || kind === 'food') return 'food';
  if (kind === 'water') return 'water';
  if (kind === 'work') return 'work';
  if (kind === 'village') return 'village';
  if (kind === 'asylum') return 'asylum';
  if (kind === 'praise') return 'praise';

  const norm = normalizeText(playerText);
  if (norm) {
    const tokens = norm.split(/[^a-z0-9]+/).filter(Boolean);
    for (const [topic, words] of Object.entries(TOPIC_KEYWORDS)) {
      if (tokens.some((t) => words.includes(t))) {
        return topic;
      }
    }
  }
  if (gaveGift) return 'gift';
  return kind || 'general';
}

function stepVisitorAlongPath(world, v, gx, gy, rangeTiles) {
  const size = world?.size || 64;
  const tx = Math.max(0, Math.min(size - 1, Math.round(gx)));
  const ty = Math.max(0, Math.min(size - 1, Math.round(gy)));

  if (!Array.isArray(v.path) || v.path.length === 0 || v.targetX !== tx || v.targetY !== ty) {
    v.targetX = tx;
    v.targetY = ty;
    let computed = null;
    if (world?.mat && world?.hmap && world?.water && world?.struct) {
      try {
        computed = findPath(world, v.x, v.y, tx, ty, { rangeTiles, maxNodes: 600 });
      } catch {
        computed = null;
      }
    }
    v.path = Array.isArray(computed) ? computed : [];
  }

  if (v.path.length > 0) {
    const next = v.path[0];
    const dx = Math.sign(next.gx - v.x);
    const dy = Math.sign(next.gy - v.y);
    v.x = Math.max(0, Math.min(size - 1, v.x + dx));
    v.y = Math.max(0, Math.min(size - 1, v.y + dy));
    if (v.x === next.gx && v.y === next.gy) {
      v.path.shift();
    }
    return;
  }

  const dx = Math.sign(tx - v.x);
  const dy = Math.sign(ty - v.y);
  const nx = Math.max(0, Math.min(size - 1, v.x + dx));
  const ny = Math.max(0, Math.min(size - 1, v.y + dy));
  if (isTilePassable(world, nx, ny)) {
    v.x = nx;
    v.y = ny;
  } else if (dx !== 0 && isTilePassable(world, Math.max(0, Math.min(size - 1, v.x + dx)), v.y)) {
    v.x = Math.max(0, Math.min(size - 1, v.x + dx));
  } else if (dy !== 0 && isTilePassable(world, v.x, Math.max(0, Math.min(size - 1, v.y + dy)))) {
    v.y = Math.max(0, Math.min(size - 1, v.y + dy));
  }
}

/**
 * Ensures visitor tracking arrays and spawn cooldown exist on the world object.
 * @param {object} world
 * @returns {object}
 */
export function ensureVisitorArrays(world) {
  if (!world || typeof world !== 'object') return world;
  if (!Array.isArray(world.visitors)) world.visitors = [];
  if (!Array.isArray(world.returningVisitors)) world.returningVisitors = [];
  if (!Array.isArray(world.alumniVisitors)) world.alumniVisitors = [];
  if (!Number.isFinite(world.visitorSpawnCooldown)) world.visitorSpawnCooldown = 600;
  return world;
}

/**
 * Finds the first empty hut tile index, excluding the player's hut and occupied villager homes.
 * @param {object} world
 * @returns {number}
 */
export function findEmptyHutIdx(world) {
  if (!world || !world.struct) return -1;
  const excluded = new Set();

  if (Array.isArray(world.lots)) {
    for (let i = 0; i < world.lots.length; i++) {
      const l = world.lots[i];
      if (l && l.job === 'player_hut' && Number.isInteger(l.hutIdx) && l.hutIdx >= 0) {
        excluded.add(l.hutIdx);
      }
    }
  }
  if (Array.isArray(world.villagers)) {
    for (let i = 0; i < world.villagers.length; i++) {
      const v = world.villagers[i];
      if (v && Number.isInteger(v.homeIdx) && v.homeIdx >= 0) {
        excluded.add(v.homeIdx);
      }
    }
  }

  for (let idx = 0; idx < world.struct.length; idx++) {
    if (world.struct[idx] === STRUCT.HUT && !excluded.has(idx)) {
      return idx;
    }
  }
  return -1;
}

/**
 * Picks a safe, flat, non-rock, non-water empty tile outside the oasis plaza for a visitor camp tent,
 * separated from existing visitor and caravan camps.
 * @param {object} world
 * @param {number} [seedNum=0]
 * @returns {{ x: number, y: number }}
 */
export function pickCampTile(world, seedNum = 0) {
  const size = world?.size || 64;
  const wellX = Number.isFinite(world?.wellX) ? world.wellX : Math.floor(size * 0.36);
  const wellY = Number.isFinite(world?.wellY) ? world.wellY : Math.floor(size * 0.5);
  const minR = Math.min(8, Math.max(5, Math.floor(size * 0.12)));
  const maxR = Math.min(14, Math.max(7, Math.floor(size * 0.22)));

  const existingCamps = [];
  if (Array.isArray(world?.visitors)) {
    for (let i = 0; i < world.visitors.length; i++) {
      const v = world.visitors[i];
      if (Number.isFinite(v?.campX) && Number.isFinite(v?.campY)) {
        existingCamps.push({ x: v.campX, y: v.campY });
      }
    }
  }
  if (world?.caravan?.active) {
    const cx = Number.isFinite(world.caravan.campX) ? world.caravan.campX : world.caravan.x;
    const cy = Number.isFinite(world.caravan.campY) ? world.caravan.campY : world.caravan.y;
    if (Number.isFinite(cx) && Number.isFinite(cy)) {
      existingCamps.push({ x: cx, y: cy });
    }
  }

  const candidates = [];
  const nearCandidates = [];
  for (let dy = -maxR; dy <= maxR; dy++) {
    for (let dx = -maxR; dx <= maxR; dx++) {
      const dist = Math.hypot(dx, dy);
      if (dist < minR || dist > maxR) continue;
      const tx = wellX + dx;
      const ty = wellY + dy;
      if (!isSafeCampTile(world, tx, ty)) continue;

      let tooClose = false;
      let exactOverlap = false;
      for (let i = 0; i < existingCamps.length; i++) {
        const d = Math.hypot(tx - existingCamps[i].x, ty - existingCamps[i].y);
        if (d < 5) {
          tooClose = true;
          if (d < 1) exactOverlap = true;
          break;
        }
      }
      if (!tooClose) {
        candidates.push({ x: tx, y: ty });
      } else if (!exactOverlap) {
        nearCandidates.push({ x: tx, y: ty });
      }
    }
  }

  const pool = candidates.length > 0 ? candidates : nearCandidates;
  if (pool.length > 0) {
    const seed = (world?.seed || 1337) + Math.floor(seedNum || 0) * 31;
    let best = pool[0];
    let bestScore = -1;
    for (let i = 0; i < pool.length; i++) {
      const c = pool[i];
      const score = hash2i(c.x, c.y, seed);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  for (let dy = -maxR - 2; dy <= maxR + 2; dy++) {
    for (let dx = -maxR - 2; dx <= maxR + 2; dx++) {
      const dist = Math.hypot(dx, dy);
      if (dist < 4 || dist > maxR + 2) continue;
      const tx = wellX + dx;
      const ty = wellY + dy;
      if (isSafeCampTile(world, tx, ty)) {
        return { x: tx, y: ty };
      }
    }
  }

  return {
    x: clampCoord(wellX + minR, size),
    y: clampCoord(wellY + 3, size)
  };
}

/**
 * Spawns a new visitor or restores a returning visitor who kept a promise.
 * @param {object} world
 * @param {{ archetype?: string, fromReturning?: object }} [options]
 * @returns {object|null}
 */
export function spawnVisitor(world, { archetype, fromReturning } = {}) {
  if (!world || typeof world !== 'object') return null;
  ensureVisitorArrays(world);

  const id = allocateVisitorId(world);
  const seq = world._visitorSeq;
  const campPos = pickCampTile(world, seq);
  const spawnPos = pickSpawnPosition(world, seq, campPos);
  const hasCampTent = findEmptyHutIdx(world) < 0;

  let visitor;

  if (fromReturning && typeof fromReturning === 'object') {
    const archetypeKey = VISITOR_ARCHETYPES[fromReturning.archetype] ? fromReturning.archetype : 'passerby';
    const arch = VISITOR_ARCHETYPES[archetypeKey];
    const targetStages = Number.isFinite(fromReturning.targetStages) ? fromReturning.targetStages : arch.targetStages;
    const stage = Number.isFinite(fromReturning.stage)
      ? Math.max(1, Math.min(targetStages, fromReturning.stage))
      : 1;

    visitor = {
      id,
      catalogId: fromReturning.catalogId || null,
      name: fromReturning.name || 'Viajante',
      title: fromReturning.title || '',
      gender: fromReturning.gender || 'F',
      species: fromReturning.species || 'human',
      appearance: fromReturning.appearance ? { ...fromReturning.appearance } : null,
      mbti: fromReturning.mbti || 'ENFP',
      personality: fromReturning.personality || '',
      rarity: fromReturning.rarity || 'uncommon',
      trait: fromReturning.trait || null,
      quote: fromReturning.quote || '',
      job: fromReturning.job || 'generalist',
      archetype: archetypeKey,
      stage,
      targetStages,
      interests: Array.isArray(fromReturning.interests) ? [...fromReturning.interests] : [...arch.interests],
      memories: Array.isArray(fromReturning.memories)
        ? fromReturning.memories.map((m) => (m && typeof m === 'object' ? { ...m } : m))
        : [],
      affinity: Number.isFinite(fromReturning.affinity) ? fromReturning.affinity : 10,
      boostedTopics: Array.isArray(fromReturning.boostedTopics) ? [...fromReturning.boostedTopics] : [],
      promiseText: fromReturning.promiseText || '',
      giftKind: fromReturning.giftKind || null,
      returnedFromPromise: true,
      stayTimer: arch.staySeconds || 240,
      askedForHouse: false,
      askingForHouse: false,
      declinedMoveIn: false,
      pendingProactivePrompt: false,
      hasCampTent,
      campBuilt: false,
      campX: campPos.x,
      campY: campPos.y,
      x: spawnPos.x,
      y: spawnPos.y,
      targetX: campPos.x,
      targetY: campPos.y,
      path: [],
      stepTimer: 0,
      isVisitor: true
    };
    ensureNpcDialogueState(visitor);

    if (visitor.giftKind === 'seeds') {
      const algaroba = speciesByKey('algaroba');
      if (algaroba) {
        addSeeds(world, algaroba, 2);
      } else if (SPECIES?.ALGAROBA !== undefined) {
        addSeeds(world, { id: SPECIES.ALGAROBA, key: 'algaroba', seedPool: 'algaroba' }, 2);
      } else {
        world.seeds = (world.seeds || 0) + 2;
      }
    }

    recordNpcMemory(visitor, 'Voltei ao vale como prometido!', {
      kind: 'promise',
      day: world.day || 1,
      weight: 2
    });
    world.lastVisitorToast = visitor.giftKind === 'seeds'
      ? `🌱 ${visitor.name} cumpriu a promessa e voltou com sementes!`
      : `🧭 ${visitor.name} cumpriu a promessa e voltou ao vale!`;
  } else {
    const entry = pickOrGenerateTraveler(world);
    const isStorm = world.weather === 'sandstorm' || world.weather === 'storm';
    const archetypeKey = (archetype && VISITOR_ARCHETYPES[archetype])
      ? archetype
      : (isStorm ? 'refugee' : ARCHETYPE_CYCLE[(seq - 1) % ARCHETYPE_CYCLE.length]);
    const arch = VISITOR_ARCHETYPES[archetypeKey];

    visitor = {
      id,
      catalogId: entry?.id || null,
      name: entry?.name || 'Viajante',
      title: entry?.title || '',
      gender: entry?.gender || 'F',
      species: entry?.species || 'human',
      appearance: entry?.appearance ? { ...entry.appearance } : null,
      mbti: entry?.mbti || 'ENFP',
      personality: entry?.personality || '',
      rarity: entry?.rarity || 'common',
      trait: entry?.trait || null,
      quote: entry?.quote || '',
      job: entry?.preferredJob || 'generalist',
      archetype: archetypeKey,
      stage: 1,
      targetStages: arch.targetStages,
      interests: buildInterests(arch, entry),
      memories: [],
      affinity: 10,
      boostedTopics: [],
      stayTimer: arch.staySeconds,
      askedForHouse: false,
      askingForHouse: false,
      declinedMoveIn: false,
      pendingProactivePrompt: false,
      hasCampTent,
      campBuilt: false,
      campX: campPos.x,
      campY: campPos.y,
      x: spawnPos.x,
      y: spawnPos.y,
      targetX: campPos.x,
      targetY: campPos.y,
      path: [],
      stepTimer: 0,
      isVisitor: true
    };
    ensureNpcDialogueState(visitor);

    world.lastVisitorToast = archetypeKey === 'refugee'
      ? `⛈️ ${visitor.name} chegou buscando abrigo!`
      : `🧭 ${visitor.name} chegou para visitar o vale!`;
  }

  world.visitors.push(visitor);
  return visitor;
}

/**
 * Epílogo do tutorial: invoca o Rui, jacarezinho de roupa preta.
 * Exceção única ao ARRIVAL_PACING — só quando o jogador chama depois de
 * fechar as 6 missões. Ele é de passagem: nunca pede moradia, nunca é
 * convidável pra vila e não promete voltar como morador.
 */
export function spawnTutorialRui(world) {
  if (!world || typeof world !== 'object') return null;
  ensureVisitorArrays(world);
  const existing = world.visitors.find((v) => v?.tutorialGuide);
  if (existing) return existing;
  if (world.visitors.length > 0 || world.caravan?.active) return null;

  const id = allocateVisitorId(world);
  const seq = world._visitorSeq;
  const campPos = pickCampTile(world, seq);
  const spawnPos = pickSpawnPosition(world, seq, campPos);

  const rui = {
    id,
    catalogId: 'rui_tutorial',
    name: 'Rui',
    title: 'o jacarezinho de passagem',
    gender: 'M',
    species: 'lizard',
    appearance: {
      species: 'lizard',
      skin: '#4A8E6E',
      accent: '#1C1917',
      hairStyle: 'bald',
      hairColor: '#1C1917',
      hat: 'none',
      hatColor: '#1C1917',
      outfitColor: '#111111',
      pantsColor: '#111111'
    },
    mbti: 'INTP',
    personality: 'INTP · o curioso da estrada',
    rarity: 'legendary',
    trait: 'research_bonus',
    quote: 'Tem mais alguma pergunta sobre o jogo?',
    job: 'generalist',
    archetype: 'passerby',
    stage: 1,
    targetStages: 99,
    interests: ['village', 'water', 'work'],
    memories: [],
    affinity: 50,
    boostedTopics: [],
    stayTimer: 900,
    askedForHouse: true,
    askingForHouse: false,
    declinedMoveIn: true,
    pendingProactivePrompt: false,
    hasCampTent: true,
    campBuilt: false,
    campX: campPos.x,
    campY: campPos.y,
    x: spawnPos.x,
    y: spawnPos.y,
    targetX: campPos.x,
    targetY: campPos.y,
    path: [],
    stepTimer: 0,
    isVisitor: true,
    tutorialGuide: true,
    neverSettles: true
  };
  ensureNpcDialogueState(rui);
  recordNpcMemory(rui, 'Sou o Rui, jacarezinho de roupa preta, só de passagem pra ensinar o jogo.', {
    kind: 'tutorial', day: world.day || 1, weight: 2
  });
  world.visitors.push(rui);
  world.lastVisitorToast = 'Um jacarezinho de roupa preta chegou ao vale: é o Rui, só de passagem.';
  return rui;
}

/**
 * Advances a visitor's recruitment stage when conversation matches their interests or includes a gift.
 * @param {object} visitor
 * @param {object} world
 * @param {{ playerText?: string, intentKind?: string, gaveGift?: boolean }} [options]
 * @returns {{ advanced: boolean, stage: number, readyToSettle: boolean }}
 */
export function applyVisitorChatProgress(visitor, world, { playerText = '', intentKind = '', gaveGift = false } = {}) {
  if (!visitor || typeof visitor !== 'object' || visitor.neverSettles) {
    return { advanced: false, stage: visitor?.stage || 0, readyToSettle: false };
  }

  ensureNpcDialogueState(visitor);
  if (!Array.isArray(visitor.boostedTopics)) visitor.boostedTopics = [];
  if (!Array.isArray(visitor.interests)) visitor.interests = [];
  if (!Number.isFinite(visitor.stage)) visitor.stage = 1;
  if (!Number.isFinite(visitor.targetStages)) {
    visitor.targetStages = VISITOR_ARCHETYPES[visitor.archetype]?.targetStages || 2;
  }

  const topicKey = resolveTopicKey(intentKind, playerText, gaveGift);

  if (visitor.boostedTopics.includes(topicKey) && !gaveGift) {
    return {
      advanced: false,
      stage: visitor.stage,
      readyToSettle: visitor.stage >= visitor.targetStages
    };
  }

  const isRefugeeMatch = visitor.archetype === 'refugee'
    && (topicKey === 'asylum' || topicKey === 'village' || topicKey === 'firewood' || topicKey === 'water');
  const matches = Boolean(gaveGift)
    || visitor.interests.includes(topicKey)
    || isRefugeeMatch
    || intentKind === 'praise';

  if (!matches) {
    return {
      advanced: false,
      stage: visitor.stage,
      readyToSettle: visitor.stage >= visitor.targetStages
    };
  }

  if (topicKey && !visitor.boostedTopics.includes(topicKey)) {
    visitor.boostedTopics.push(topicKey);
  }

  adjustNpcAffinity(visitor, gaveGift ? 20 : 14);
  const stageGain = (gaveGift && visitor.affinity >= 45) ? 2 : 1;
  visitor.stage = Math.min(visitor.targetStages, visitor.stage + stageGain);

  const memoryText = gaveGift
    ? 'Recebi um presente acolhedor no vale.'
    : `Boa conversa sobre ${topicKey} no vale.`;
  recordNpcMemory(visitor, memoryText, {
    kind: gaveGift ? 'gift' : 'chat',
    day: world?.day || 1,
    weight: gaveGift ? 2 : 1
  });

  return {
    advanced: true,
    stage: visitor.stage,
    readyToSettle: visitor.stage >= visitor.targetStages
  };
}

/**
 * Promotes a visitor to a permanent resident: uses a welcome hut if one
 * is free, otherwise the resident builds their own hut on their camp lot.
 * @param {object} world
 * @param {string|number} visitorId
 * @returns {{ ok: boolean, reason?: string, villager?: object, hutIdx?: number }}
 */
export function acceptVisitorAsResident(world, visitorId) {
  if (!world || typeof world !== 'object') return { ok: false, reason: 'invalid_world' };
  ensureVisitorArrays(world);
  if (!Array.isArray(world.villagers)) world.villagers = [];

  const idx = world.visitors.findIndex((v) => v && String(v.id) === String(visitorId));
  if (idx < 0) return { ok: false, reason: 'not_found' };
  if (world.visitors[idx].neverSettles) return { ok: false, reason: 'never_settles' };

  const size = world.size || 64;
  let hutIdx = findEmptyHutIdx(world);
  let selfBuilt = false;
  if (hutIdx < 0) {
    // Morador constrói a própria casa: sem cabana de acolhida vaga, ele
    // ergue a cabana no lote do acampamento. O Guardião prepara o vale
    // (água, verde, material), não a casa dos outros.
    const visitor0 = world.visitors[idx];
    const camp = (Number.isFinite(visitor0?.campX) && Number.isFinite(visitor0?.campY)
      && isSafeCampTile(world, visitor0.campX, visitor0.campY))
      ? { x: visitor0.campX, y: visitor0.campY }
      : pickCampTile(world, idx + 7);
    if (!isSafeCampTile(world, camp.x, camp.y)) return { ok: false, reason: 'no_lot' };
    hutIdx = camp.y * size + camp.x;
    world.struct[hutIdx] = STRUCT.HUT;
    if (world.flora) world.flora[hutIdx] = FLORA.NONE;
    if (world.veg) world.veg[hutIdx] = 0;
    if (world.hutLevel) world.hutLevel[hutIdx] = Math.max(1, world.hutLevel[hutIdx] || 0);
    selfBuilt = true;
  }

  const [visitor] = world.visitors.splice(idx, 1);
  const hutX = hutIdx % size;
  const hutY = (hutIdx / size) | 0;

  let nextId = world.villagers.length + 1;
  while (world.villagers.some((u) => u && String(u.id) === String(nextId))) {
    nextId += 1;
  }

  const villager = {
    id: nextId,
    x: Number.isFinite(visitor.x) ? visitor.x : hutX,
    y: Number.isFinite(visitor.y) ? visitor.y : hutY,
    homeIdx: hutIdx,
    job: visitor.job || 'generalist',
    activeTask: visitor.job || 'generalist',
    targetX: Number.isFinite(world.wellX) ? world.wellX : hutX,
    targetY: Number.isFinite(world.wellY) ? world.wellY : hutY,
    path: [],
    stepTimer: 0,
    workTimer: 0,
    eatTimer: 0,
    knownTechs: [],
    researchProgress: {},
    catalogId: visitor.catalogId || null,
    name: visitor.name || 'Morador',
    title: visitor.title || '',
    gender: visitor.gender || 'F',
    species: visitor.species || 'human',
    mbti: visitor.mbti || 'ENFP',
    personality: visitor.personality || '',
    rarity: visitor.rarity || 'common',
    trait: visitor.trait || null,
    quote: visitor.quote || '',
    appearance: visitor.appearance || null,
    affinity: Number.isFinite(visitor.affinity) ? visitor.affinity : 10,
    memories: Array.isArray(visitor.memories) ? visitor.memories : [],
    isVisitor: false
  };

  ensureNpcDialogueState(villager);
  recordNpcMemory(villager, 'Me mudei de vez para minha cabana!', {
    kind: 'milestone',
    day: world.day || 1,
    weight: 2
  });

  world.villagers.push(villager);

  if (!Array.isArray(world.discoveredVillagers)) world.discoveredVillagers = [];
  if (villager.catalogId && !world.discoveredVillagers.includes(villager.catalogId)) {
    world.discoveredVillagers.push(villager.catalogId);
  }

  world.lastVisitorToast = selfBuilt
    ? `🏠 ${villager.name} ergueu a própria cabana e agora mora no vale!`
    : `🏠 ${villager.name} agora é morador permanente!`;

  return { ok: true, villager, hutIdx, selfBuilt };
}

/**
 * Records that a visitor declined moving in for now so they stay as a guest.
 * @param {object} world
 * @param {string|number} visitorId
 * @returns {{ ok: boolean, reason?: string }}
 */
export function declineVisitorMoveIn(world, visitorId) {
  if (!world || typeof world !== 'object') return { ok: false, reason: 'invalid_world' };
  ensureVisitorArrays(world);

  const visitor = world.visitors.find((v) => v && String(v.id) === String(visitorId));
  if (!visitor) return { ok: false, reason: 'not_found' };

  visitor.declinedMoveIn = true;
  visitor.askingForHouse = false;
  visitor.pendingProactivePrompt = false;
  recordNpcMemory(visitor, 'Vou ficar só visitando por enquanto.', {
    kind: 'chat',
    day: world.day || 1,
    weight: 1
  });

  return { ok: true };
}

/**
 * Advances visitor arrivals, storm refugees, camp/well wandering, housing asks, and departures.
 * @param {object} world
 * @param {number} dt
 */
export function stepVisitors(world, dt) {
  if (!world || typeof world !== 'object') return;
  ensureVisitorArrays(world);

  const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const currentDay = world.day || 1;

  // 1) Returning visitors whose returnDay has arrived
  for (let i = world.returningVisitors.length - 1; i >= 0; i--) {
    const ret = world.returningVisitors[i];
    if (!ret) {
      world.returningVisitors.splice(i, 1);
      continue;
    }
    if (currentDay < (ret.returnDay || 1)) continue;
    // Quem volta também respeita um estrangeiro por vez e o respiro.
    if (!canDirectorAllowArrival(world, 'visitor')) break;
    world.returningVisitors.splice(i, 1);
    const spawned = spawnVisitor(world, { fromReturning: ret });
    if (spawned) recordDirectorArrival(world, 'visitor', spawned.name);
    break;
  }

  // 2) Storm refugee arrival
  if (canDirectorAllowArrival(world, 'refugee')) {
    const spawned = spawnVisitor(world, { archetype: 'refugee' });
    if (spawned) {
      recordDirectorArrival(world, 'refugee', spawned.name);
    }
  }

  // 3) Regular arrival cooldown
  world.visitorSpawnCooldown = Math.max(0, world.visitorSpawnCooldown - stepDt);
  if (world.visitorSpawnCooldown <= 0 && canDirectorAllowArrival(world, 'visitor')) {
    const spawned = spawnVisitor(world);
    if (spawned) {
      recordDirectorArrival(world, 'visitor', spawned.name);
    }
    world.visitorSpawnCooldown = 600;
  }

  // 4) Update active visitors
  const wellX = Number.isFinite(world.wellX) ? world.wellX : Math.floor((world.size || 64) * 0.36);
  const wellY = Number.isFinite(world.wellY) ? world.wellY : Math.floor((world.size || 64) * 0.5);
  const pCell = world._playerCell;
  const playerX = pCell ? (pCell.x ?? pCell.gx) : null;
  const playerY = pCell ? (pCell.y ?? pCell.gy) : null;
  const hasPlayer = Number.isFinite(playerX) && Number.isFinite(playerY);

  for (let i = world.visitors.length - 1; i >= 0; i--) {
    const v = world.visitors[i];
    if (!v) {
      world.visitors.splice(i, 1);
      continue;
    }

    if (v.chatFreezeUntil && (world.simTime || 0) < v.chatFreezeUntil) {
      continue;
    }

    const emptyHut = findEmptyHutIdx(world);
    v.hasCampTent = emptyHut < 0;

    const wantsToAsk = !v.neverSettles
      && !v.declinedMoveIn
      && !v.askedForHouse
      && (v.stage >= v.targetStages || v.archetype === 'refugee' || (v.affinity ?? 10) >= 30);

    if (wantsToAsk && hasPlayer) {
      const distToPlayer = Math.hypot(playerX - v.x, playerY - v.y);
      if (distToPlayer <= 4.5) {
        v.askedForHouse = true;
        v.askingForHouse = true;
        v.pendingProactivePrompt = true;
        v.path = [];
      } else {
        v.stepTimer = (v.stepTimer || 0) + stepDt;
        if (v.stepTimer >= 0.75) {
          v.stepTimer -= 0.75;
          stepVisitorAlongPath(world, v, playerX, playerY, 2);
          if (Math.hypot(playerX - v.x, playerY - v.y) <= 4.5) {
            v.askedForHouse = true;
            v.askingForHouse = true;
            v.pendingProactivePrompt = true;
            v.path = [];
          }
        }
      }
    } else if (v.hasCampTent && v.campBuilt === false) {
      const campX = Number.isFinite(v.campX) ? v.campX : wellX;
      const campY = Number.isFinite(v.campY) ? v.campY : wellY;
      if (Math.hypot(v.x - campX, v.y - campY) <= 1.6) {
        v.campBuilt = true;
        v._headingToWell = true;
        v.path = [];
      } else {
        v.stepTimer = (v.stepTimer || 0) + stepDt;
        while (v.stepTimer >= 0.42) {
          v.stepTimer -= 0.42;
          stepVisitorAlongPath(world, v, campX, campY, 1);
          if (Math.hypot(v.x - campX, v.y - campY) <= 1.6) {
            v.campBuilt = true;
            v._headingToWell = true;
            v.path = [];
            break;
          }
        }
      }
    } else {
      v.stepTimer = (v.stepTimer || 0) + stepDt;
      if (v.stepTimer >= 0.75) {
        v.stepTimer -= 0.75;
        const campX = Number.isFinite(v.campX) ? v.campX : wellX;
        const campY = Number.isFinite(v.campY) ? v.campY : wellY;
        const atWell = Math.hypot(v.x - wellX, v.y - wellY) <= 1.5;
        const atCamp = Math.hypot(v.x - campX, v.y - campY) <= 1.5;
        if (atWell) v._headingToWell = false;
        else if (atCamp) v._headingToWell = true;
        else if (v._headingToWell === undefined) v._headingToWell = true;

        const gx = v._headingToWell ? wellX : campX;
        const gy = v._headingToWell ? wellY : campY;
        stepVisitorAlongPath(world, v, gx, gy, 1);
      }
    }

    if (!v.hasCampTent || v.campBuilt !== false) {
      const fallbackStay = VISITOR_ARCHETYPES[v.archetype]?.staySeconds || 240;
      v.stayTimer = (Number.isFinite(v.stayTimer) ? v.stayTimer : fallbackStay) - stepDt;
      if (v.stayTimer <= 0) {
        world.visitors.splice(i, 1);

        if (!v.neverSettles && ((v.affinity ?? 10) >= 12 || v.archetype !== 'refugee')) {
          recordNpcMemory(v, 'Fui viajar mas prometi voltar ao vale!', {
            kind: 'promise',
            day: currentDay,
            weight: 2
          });
          const returnDay = currentDay + 2 + (Math.abs(String(v.id).length + (v.stage || 1)) % 3);
          world.returningVisitors.push({
            id: v.id,
            catalogId: v.catalogId || null,
            name: v.name,
            title: v.title || '',
            gender: v.gender || 'F',
            species: v.species || 'human',
            appearance: v.appearance ? { ...v.appearance } : null,
            mbti: v.mbti || 'ENFP',
            personality: v.personality || '',
            rarity: v.rarity || 'common',
            trait: v.trait || null,
            quote: v.quote || '',
            job: v.job || 'generalist',
            archetype: v.archetype,
            stage: Math.min(v.targetStages || 1, (v.stage || 1) + 1),
            targetStages: v.targetStages || 1,
            interests: Array.isArray(v.interests) ? [...v.interests] : [],
            memories: Array.isArray(v.memories) ? v.memories.map((m) => (m && typeof m === 'object' ? { ...m } : m)) : [],
            affinity: v.affinity ?? 10,
            boostedTopics: Array.isArray(v.boostedTopics) ? [...v.boostedTopics] : [],
            returnDay,
            promiseText: 'Volto em alguns dias trazendo sementes!',
            giftKind: 'seeds'
          });
        }

        world.alumniVisitors.push({
          id: v.id,
          catalogId: v.catalogId || null,
          name: v.name,
          title: v.title || '',
          species: v.species || 'human',
          archetype: v.archetype,
          stage: v.stage || 1,
          affinity: v.affinity ?? 10,
          day: currentDay
        });
        if (world.alumniVisitors.length > 20) {
          world.alumniVisitors = world.alumniVisitors.slice(-20);
        }
      }
    }
  }
}

/**
 * Computes UI badge label, color, and short job text for a visitor.
 * @param {object} visitor
 * @returns {{ text: string, color: string, shortJob: string }}
 */
export function getVisitorBadgeInfo(visitor) {
  if (visitor?.tutorialGuide) {
    return { text: 'Guia de passagem', color: '#A3E635', shortJob: 'Guia · só de passagem' };
  }
  if (visitor?.archetype === 'refugee' && !visitor?.sheltered) {
    return { text: '⛈️ Refugiado', color: '#F87171', shortJob: 'Refugiado' };
  }
  if (visitor?.askingForHouse || ((visitor?.stage || 1) >= (visitor?.targetStages || 1))) {
    return { text: '🏠 Quer morar', color: '#4ADE80', shortJob: 'Quer morar aqui' };
  }
  if ((visitor?.stage || 1) >= 2 || (visitor?.affinity || 10) >= 25) {
    return { text: '🧭 Gostando', color: '#38BDF8', shortJob: 'Visitante · Gostando' };
  }
  return { text: '🧭 Visitante', color: '#38BDF8', shortJob: 'Visitante' };
}

/**
 * Shelters a storm refugee at the village campfire, converting them to a friendly guest waiting for a hut.
 * @param {object} world
 * @param {string|number} visitorId
 * @returns {{ ok: boolean, reason?: string, visitor?: object }}
 */
export function shelterRefugee(world, visitorId) {
  if (!world || typeof world !== 'object') return { ok: false, reason: 'invalid_world' };
  ensureVisitorArrays(world);
  const v = world.visitors.find((item) => item && String(item.id) === String(visitorId));
  if (!v) return { ok: false, reason: 'not_found' };

  v.sheltered = true;
  v.archetype = 'passerby';
  v.stage = 1;
  v.targetStages = 1;
  v.affinity = Math.min(100, (v.affinity || 10) + 20);
  v.pendingProactivePrompt = false;

  recordNpcMemory(v, 'Fui acolhido na fogueira durante a tempestade!', {
    kind: 'asylum',
    day: world.day || 1,
    weight: 2
  });
  world.lastVisitorToast = `🔥 ${v.name} foi acolhido junto à fogueira! Construa uma cabana para ele morar.`;
  return { ok: true, visitor: v };
}
