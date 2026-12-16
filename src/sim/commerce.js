/**
 * Dewfall Caravan Commerce, Named Recurring Merchants, Bargaining, and Recruitment.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */

import { STRUCT, MAT, addSeeds, speciesByKey } from './world.js';
import { getBiosphereEra } from './flora.js';
import { CLOCK_SECONDS_PER_DAY } from './firewood.js';
import { hash2i } from './rng.js';
import { ensureNpcDialogueState, recordNpcMemory, adjustNpcAffinity } from './npc-dialogue.js';
import {
  COLLECTIBLE_CATALOG,
  collectibleById,
  ensureCollectiblesState,
  grantCollectible
} from './collectibles.js';

export const MERCHANT_CATALOG = [
  {
    id: 'm_zahir',
    name: 'Zahir',
    title: 'Mateiro das Rotas',
    archetype: 'botany',
    icon: '🌿',
    mbti: 'ENFP',
    species: 'wolf',
    greeting: 'Trago mudas resistentes, raízes raras e histórias de cada oásis do sul!',
    appearance: {
      species: 'wolf',
      skin: '#C49460',
      hairColor: '#4A3728',
      hairStyle: 'short',
      hat: 'flower_crown',
      hatColor: '#3F6212',
      outfitColor: '#3F6212',
      pantsColor: '#3B2A1E',
      accent: '#F5E2C4',
      name: 'Zahir',
      mbti: 'ENFP'
    }
  },
  {
    id: 'm_darius',
    name: 'Darius',
    title: 'Mestre Forjador',
    archetype: 'crafts',
    icon: '⚒️',
    mbti: 'ISTJ',
    species: 'horned',
    greeting: 'Minério bom, bronze polido e lâmpadas que não se apagam no vento.',
    appearance: {
      species: 'horned',
      skin: '#B8816C',
      hairColor: '#2C1D14',
      hairStyle: 'short',
      hat: 'cap',
      hatColor: '#57534E',
      outfitColor: '#7C2D12',
      pantsColor: '#292524',
      accent: '#E7D8C0',
      name: 'Darius',
      mbti: 'ISTJ'
    }
  },
  {
    id: 'm_samira',
    name: 'Samira',
    title: 'Mercadora de Víveres',
    archetype: 'provisions',
    icon: '🍞',
    mbti: 'ESFJ',
    species: 'pigkin',
    greeting: 'Pão fresco, farinha temperada e provisões para manter o vale animado!',
    appearance: {
      species: 'pigkin',
      skin: '#F4B6BA',
      hairColor: '#5A3825',
      hairStyle: 'bun',
      hat: 'straw_hat',
      hatColor: '#E2BC68',
      outfitColor: '#B45309',
      pantsColor: '#5C4033',
      accent: '#F98C9B',
      name: 'Samira',
      mbti: 'ESFJ'
    }
  },
  {
    id: 'm_kaelia',
    name: 'Kaelia',
    title: 'Curadora de Relíquias',
    archetype: 'curios',
    icon: '🏺',
    mbti: 'INFJ',
    species: 'human',
    greeting: 'Cada peça antiga guarda a memória de um vale que floresceu antes deste.',
    appearance: {
      species: 'human',
      skin: '#C88D60',
      hairColor: '#1C1917',
      hairStyle: 'long',
      hat: 'turban',
      hatColor: '#0F766E',
      outfitColor: '#6D28D9',
      pantsColor: '#1E3A5F',
      accent: '#E2BC68',
      name: 'Kaelia',
      mbti: 'INFJ'
    }
  },
  {
    id: 'm_tariq',
    name: 'Tariq',
    title: 'Tecelão Errante',
    archetype: 'textiles',
    icon: '🧶',
    mbti: 'ISFP',
    species: 'lizard',
    greeting: 'Fios tingidos ao pôr do sol, tapetes macios e sedas leves contra a areia.',
    appearance: {
      species: 'lizard',
      skin: '#5CA460',
      hairColor: '#5A3825',
      hairStyle: 'short',
      hat: 'bandana',
      hatColor: '#991B1B',
      outfitColor: '#1E40AF',
      pantsColor: '#475569',
      accent: '#D9B344',
      name: 'Tariq',
      mbti: 'ISFP'
    }
  },
  {
    id: 'm_bram',
    name: 'Bram',
    title: 'Canteiro Viajante',
    archetype: 'masonry',
    icon: '🪨',
    mbti: 'ESTP',
    species: 'horned',
    greeting: 'Pedra firme, calcário entalhado e blocos prontos para erguer qualquer praça!',
    appearance: {
      species: 'horned',
      skin: '#D6A894',
      hairColor: '#8C5230',
      hairStyle: 'curly',
      hat: 'none',
      hatColor: '#57534E',
      outfitColor: '#57534E',
      pantsColor: '#3B2A1E',
      accent: '#D6C3A5',
      name: 'Bram',
      mbti: 'ESTP'
    }
  }
];

const RESOURCE_META = {
  wood: { icon: '🪵', label: 'Madeira' },
  firewood: { icon: '🔥', label: 'Lenha' },
  food: { icon: '🫐', label: 'Comida' },
  cookedFood: { icon: '🍞', label: 'Pão' },
  straw: { icon: '🌾', label: 'Palha' },
  stone: { icon: '🪨', label: 'Pedra' },
  charcoal: { icon: '⚫', label: 'Carvão' },
  ore: { icon: '⛏️', label: 'Minério' },
  tools: { icon: '⚒️', label: 'Ferramentas' },
  seeds_aroeira: { icon: '🌱', label: 'Sementes de Aroeira' },
  seeds_suculenta: { icon: '🌱', label: 'Sementes de Suculenta' },
  seeds_algaroba: { icon: '🌱', label: 'Sementes de Algaroba' },
  seeds_salgueiro: { icon: '🌱', label: 'Sementes de Salgueiro' }
};

const ARCHETYPE_TRADE_POOLS = {
  botany: [
    { give: 'charcoal', baseGiveQty: 2, rewardType: 'seed', want: 'seeds_aroeira', wantQty: 3 },
    { give: 'straw', baseGiveQty: 3, rewardType: 'seed', want: 'seeds_suculenta', wantQty: 3 },
    { give: 'firewood', baseGiveQty: 4, rewardType: 'seed', want: 'seeds_salgueiro', wantQty: 3 }
  ],
  crafts: [
    { give: 'cookedFood', baseGiveQty: 3, rewardType: 'resource', want: 'tools', wantQty: 1 },
    { give: 'wood', baseGiveQty: 5, rewardType: 'resource', want: 'ore', wantQty: 3 },
    { give: 'stone', baseGiveQty: 4, rewardType: 'resource', want: 'charcoal', wantQty: 3 }
  ],
  provisions: [
    { give: 'stone', baseGiveQty: 3, rewardType: 'resource', want: 'cookedFood', wantQty: 4 },
    { give: 'wood', baseGiveQty: 4, rewardType: 'resource', want: 'food', wantQty: 5 },
    { give: 'charcoal', baseGiveQty: 2, rewardType: 'seed', want: 'seeds_algaroba', wantQty: 3 }
  ],
  curios: [
    { give: 'cookedFood', baseGiveQty: 4, rewardType: 'resource', want: 'tools', wantQty: 1 },
    { give: 'food', baseGiveQty: 5, rewardType: 'resource', want: 'ore', wantQty: 3 },
    { give: 'charcoal', baseGiveQty: 2, rewardType: 'seed', want: 'seeds_suculenta', wantQty: 3 }
  ],
  textiles: [
    { give: 'food', baseGiveQty: 4, rewardType: 'resource', want: 'straw', wantQty: 6 },
    { give: 'firewood', baseGiveQty: 4, rewardType: 'resource', want: 'wood', wantQty: 5 },
    { give: 'stone', baseGiveQty: 3, rewardType: 'seed', want: 'seeds_algaroba', wantQty: 3 }
  ],
  masonry: [
    { give: 'food', baseGiveQty: 4, rewardType: 'resource', want: 'stone', wantQty: 5 },
    { give: 'wood', baseGiveQty: 4, rewardType: 'resource', want: 'ore', wantQty: 3 },
    { give: 'straw', baseGiveQty: 4, rewardType: 'resource', want: 'charcoal', wantQty: 3 }
  ]
};

const COLLECTIBLE_COST_BY_RARITY = {
  uncommon: 4,
  rare: 6,
  legendary: 9
};

const COLLECTIBLE_GIVE_BY_ARCHETYPE = {
  botany: 'cookedFood',
  crafts: 'wood',
  provisions: 'stone',
  curios: 'cookedFood',
  textiles: 'food',
  masonry: 'wood'
};

function clamp100(val) {
  return Math.max(0, Math.min(100, Math.round(val)));
}

function formatOfferLabel(give, giveQty, rewardType, want, wantQty, collectibleSpec = null) {
  const giveMeta = RESOURCE_META[give] || { icon: '📦', label: give };
  if (rewardType === 'collectible' && collectibleSpec) {
    return `${giveQty} ${giveMeta.icon} ${giveMeta.label} → ${collectibleSpec.icon} ${collectibleSpec.name}`;
  }
  const wantMeta = RESOURCE_META[want] || { icon: '📦', label: want };
  return `${giveQty} ${giveMeta.icon} ${giveMeta.label} → ${wantQty} ${wantMeta.icon} ${wantMeta.label}`;
}

function computeAdjustedGiveQty(baseGiveQty, relation) {
  let mult = 1.0;
  const goodwill = relation?.goodwill ?? 15;
  const malice = relation?.malice ?? 0;
  if (goodwill >= 80) mult -= 0.25;
  else if (goodwill >= 50) mult -= 0.15;
  if (malice >= 70) mult += 0.35;
  else if (malice >= 40) mult += 0.20;
  return Math.max(1, Math.round(baseGiveQty * mult));
}

function repriceUnsoldOffers(offers, relation) {
  if (!Array.isArray(offers)) return;
  for (let i = 0; i < offers.length; i++) {
    const o = offers[i];
    if (!o || o.sold) continue;
    o.giveQty = computeAdjustedGiveQty(o.baseGiveQty || o.giveQty || 1, relation);
    const spec = o.collectibleId ? collectibleById(o.collectibleId) : null;
    o.label = formatOfferLabel(o.give, o.giveQty, o.rewardType, o.want, o.wantQty, spec);
  }
}

export function merchantById(id) {
  return MERCHANT_CATALOG.find((m) => m.id === id) || null;
}

export function ensureMerchantRelation(world, merchantId) {
  if (!world || !merchantId) return null;
  if (!world.merchantRelations || typeof world.merchantRelations !== 'object') {
    world.merchantRelations = {};
  }
  if (!world.merchantRelations[merchantId] || typeof world.merchantRelations[merchantId] !== 'object') {
    world.merchantRelations[merchantId] = {
      visits: 0,
      goodwill: 15,
      malice: 0,
      tradesCount: 0,
      recruited: false,
      lastVisitDay: 0,
      memories: [],
      affinity: 15
    };
  }
  const rel = world.merchantRelations[merchantId];
  if (!Number.isFinite(rel.visits)) rel.visits = 0;
  if (!Number.isFinite(rel.goodwill)) rel.goodwill = 15;
  if (!Number.isFinite(rel.malice)) rel.malice = 0;
  if (!Number.isFinite(rel.tradesCount)) rel.tradesCount = 0;
  if (!Number.isFinite(rel.lastVisitDay)) rel.lastVisitDay = 0;
  rel.recruited = Boolean(rel.recruited);
  if (!Array.isArray(rel.memories)) rel.memories = [];
  if (!Number.isFinite(rel.affinity)) rel.affinity = rel.goodwill;
  return rel;
}

export function getCaravanVisualStyle(world, merchant) {
  const era = getBiosphereEra(world)?.era || 1;
  if (era <= 2) {
    return {
      visualStyle: 'desert',
      hasCamel: true,
      hasWagon: false,
      hasMule: false
    };
  }
  return {
    visualStyle: 'valley',
    hasCamel: merchant?.archetype === 'textiles' || merchant?.archetype === 'curios',
    hasWagon: true,
    hasMule: true
  };
}

export function buildCaravanOffers(world, merchant, relation) {
  const safeMerchant = merchant || MERCHANT_CATALOG[0];
  const rel = relation || ensureMerchantRelation(world, safeMerchant.id) || { goodwill: 15, malice: 0 };
  const pool = ARCHETYPE_TRADE_POOLS[safeMerchant.archetype] || ARCHETYPE_TRADE_POOLS.botany;
  const offers = [];

  for (let i = 0; i < pool.length; i++) {
    const entry = pool[i];
    const giveQty = computeAdjustedGiveQty(entry.baseGiveQty, rel);
    offers.push({
      id: `${safeMerchant.id}_res_${i}`,
      give: entry.give,
      giveQty,
      baseGiveQty: entry.baseGiveQty,
      rewardType: entry.rewardType,
      want: entry.want,
      wantQty: entry.wantQty,
      label: formatOfferLabel(entry.give, giveQty, entry.rewardType, entry.want, entry.wantQty),
      sold: false,
      buysRemaining: 2
    });
  }

  const discovered = new Set(Array.isArray(world?.discoveredCollectibles) ? world.discoveredCollectibles : []);
  const matchingCollectibles = COLLECTIBLE_CATALOG.filter((it) => it.merchantOrigin === safeMerchant.archetype);
  const unowned = matchingCollectibles.filter((it) => !discovered.has(it.id));
  const owned = matchingCollectibles.filter((it) => discovered.has(it.id));
  const prioritized = [...unowned, ...owned];

  const daySeed = (world?.day || 1) + (rel.visits || 0);
  const picked = [];
  if (prioritized.length > 0) {
    const startIdx = unowned.length > 0
      ? Math.abs(daySeed) % unowned.length
      : Math.abs(daySeed) % prioritized.length;
    picked.push(prioritized[startIdx]);
    if (prioritized.length > 1) {
      const secondPool = unowned.length > 1 ? unowned : prioritized;
      const secondIdx = (startIdx + 1) % secondPool.length;
      if (secondPool[secondIdx] && secondPool[secondIdx].id !== picked[0].id) {
        picked.push(secondPool[secondIdx]);
      }
    }
  }

  const collectibleGive = COLLECTIBLE_GIVE_BY_ARCHETYPE[safeMerchant.archetype] || 'cookedFood';
  for (let i = 0; i < picked.length; i++) {
    const item = picked[i];
    const baseGiveQty = COLLECTIBLE_COST_BY_RARITY[item.rarity] || 5;
    const giveQty = computeAdjustedGiveQty(baseGiveQty, rel);
    offers.push({
      id: `${safeMerchant.id}_col_${item.id}`,
      give: collectibleGive,
      giveQty,
      baseGiveQty,
      rewardType: 'collectible',
      want: item.id,
      wantQty: 1,
      collectibleId: item.id,
      rarity: item.rarity,
      label: formatOfferLabel(collectibleGive, giveQty, 'collectible', item.id, 1, item),
      sold: false,
      buysRemaining: 1
    });
  }

  return offers;
}

function findCaravanCampTile(world) {
  const size = world?.size || 64;
  const wx = world?.wellX ?? Math.floor(size * 0.48);
  const wy = world?.wellY ?? Math.floor(size * 0.46);

  for (let dist = 5; dist <= 9; dist++) {
    for (let dy = -4; dy <= 4; dy++) {
      for (const sign of [1, -1]) {
        const x = wx + sign * dist;
        const y = wy + dy;
        if (x < 2 || y < 2 || x > size - 3 || y > size - 3) continue;
        const idx = y * size + x;
        if (world.struct && world.struct[idx] !== STRUCT.NONE) continue;
        if (world.mat && (world.mat[idx] === MAT.ROCK || world.mat[idx] === MAT.WATER)) continue;
        if (world.water && world.water[idx] >= 0.15) continue;
        return { x, y };
      }
    }
  }

  return {
    x: Math.max(2, Math.min(size - 3, wx + 3)),
    y: Math.max(2, Math.min(size - 3, wy + 3))
  };
}

export function summonCaravanNow(world, preferredMerchantId = null) {
  if (!world) return null;
  ensureCollectiblesState(world);
  if (!world.merchantRelations || typeof world.merchantRelations !== 'object') {
    world.merchantRelations = {};
  }
  if (!Array.isArray(world.recruitedMerchants)) {
    world.recruitedMerchants = [];
  }

  let merchant = preferredMerchantId ? merchantById(preferredMerchantId) : null;
  if (!merchant) {
    const nonRecruited = MERCHANT_CATALOG.filter((m) => !world.merchantRelations[m.id]?.recruited);
    const pool = nonRecruited.length > 0 ? nonRecruited : MERCHANT_CATALOG;
    let totalVisits = 0;
    for (const key of Object.keys(world.merchantRelations)) {
      totalVisits += world.merchantRelations[key]?.visits || 0;
    }
    const idx = Math.abs((world.day || 1) + totalVisits) % pool.length;
    merchant = pool[idx];
  }

  const rel = ensureMerchantRelation(world, merchant.id);
  rel.visits += 1;
  rel.lastVisitDay = world.day || 1;

  const { visualStyle, hasCamel, hasWagon, hasMule } = getCaravanVisualStyle(world, merchant);
  const offers = buildCaravanOffers(world, merchant, rel);
  const camp = findCaravanCampTile(world);

  world.caravan = {
    active: true,
    id: merchant.id,
    merchantId: merchant.id,
    name: merchant.name,
    merchantName: merchant.name,
    title: merchant.title,
    archetype: merchant.archetype,
    icon: merchant.icon,
    visualStyle,
    hasCamel,
    hasWagon,
    hasMule,
    stayTimer: CLOCK_SECONDS_PER_DAY * 0.6,
    cooldown: 0,
    x: camp.x,
    y: camp.y,
    grumpy: rel.malice >= 75,
    offers,
    offer: offers[0] || null,
    label: offers[0]?.label || `${merchant.name} (${merchant.title})`,
    appearance: { ...merchant.appearance },
    mbti: merchant.mbti,
    personality: merchant.mbti,
    species: merchant.species,
    isMerchant: true,
    lookAtX: null,
    lookAtY: null,
    chatFreezeUntil: 0,
    memories: rel.memories,
    affinity: rel.affinity
  };

  world.lastEvent = `${merchant.icon} Caravana de ${merchant.name} (${merchant.title}) acampou perto do oásis!`;
  return world.caravan;
}

function grantRecruitedExpeditionGoods(world, rec) {
  const archetype = rec.archetype;
  if (archetype === 'botany') {
    const sp = speciesByKey('aroeira');
    if (sp) addSeeds(world, sp, 2);
    world.wood = (world.wood || 0) + 2;
    return '2 🪵 + 2 sementes de Aroeira';
  }
  if (archetype === 'crafts') {
    world.charcoal = (world.charcoal || 0) + 2;
    world.ore = (world.ore || 0) + 1;
    return '2 ⚫ Carvão + 1 ⛏️ Minério';
  }
  if (archetype === 'provisions') {
    world.food = (world.food || 0) + 4;
    world.straw = (world.straw || 0) + 2;
    return '4 🫐 Comida + 2 🌾 Palha';
  }
  if (archetype === 'curios') {
    world.stone = (world.stone || 0) + 2;
    world.cookedFood = (world.cookedFood || 0) + 2;
    return '2 🪨 Pedra + 2 🍞 Pão';
  }
  if (archetype === 'textiles') {
    world.straw = (world.straw || 0) + 4;
    world.wood = (world.wood || 0) + 1;
    return '4 🌾 Palha + 1 🪵 Madeira';
  }
  world.stone = (world.stone || 0) + 4;
  world.ore = (world.ore || 0) + 1;
  return '4 🪨 Pedra + 1 ⛏️ Minério';
}

export function stepCaravanSystem(world, dt) {
  if (!world) return;
  if (!world.merchantRelations || typeof world.merchantRelations !== 'object') {
    world.merchantRelations = {};
  }
  if (!Array.isArray(world.recruitedMerchants)) {
    world.recruitedMerchants = [];
  }
  ensureCollectiblesState(world);

  // Tick recruited merchants' periodic supply expeditions
  const period = CLOCK_SECONDS_PER_DAY * 1.1;
  for (let i = 0; i < world.recruitedMerchants.length; i++) {
    const rec = world.recruitedMerchants[i];
    if (!rec) continue;
    if (!Number.isFinite(rec.expeditionTimer)) rec.expeditionTimer = period;
    rec.expeditionTimer -= dt;
    if (rec.expeditionTimer <= 0) {
      rec.expeditionTimer += period;
      rec.expeditionsCompleted = (rec.expeditionsCompleted || 0) + 1;
      rec.totalBrought = (rec.totalBrought || 0) + 1;
      const summary = grantRecruitedExpeditionGoods(world, rec);

      const discovered = new Set(world.discoveredCollectibles || []);
      const unowned = COLLECTIBLE_CATALOG.filter(
        (it) => it.merchantOrigin === rec.archetype && !discovered.has(it.id)
      );
      const roll = hash2i(
        (world.seed || 1337) + i * 13,
        rec.expeditionsCompleted * 31 + (world.day || 1),
        97
      );
      if (unowned.length > 0 && roll < 0.45) {
        const pickIdx = Math.floor(roll * 1000) % unowned.length;
        const found = unowned[pickIdx];
        grantCollectible(world, found.id, 1);
        world.lastEvent = `🧭 ${rec.name} retornou de expedição com ${summary} e encontrou ${found.icon} ${found.name}!`;
      } else {
        world.lastEvent = `🧭 ${rec.name} trouxe suprimentos da rota: ${summary}.`;
      }
    }
  }

  const huts = world.stats?.hutCount ?? 0;
  if (huts < 1 && (world.day || 1) < 2) return;

  if (!world.caravan) {
    world.caravan = {
      active: false,
      cooldown: 0,
      stayTimer: 0,
      x: world.wellX,
      y: world.wellY,
      offerIdx: 0
    };
  }

  const c = world.caravan;
  if (c.active) {
    c.stayTimer -= dt;
    if (c.stayTimer <= 0) {
      c.active = false;
      c.cooldown = CLOCK_SECONDS_PER_DAY * 0.85;
    }
  } else {
    c.cooldown = Math.max(0, (c.cooldown || 0) - dt);
    if (c.cooldown <= 0 && (huts >= 1 || (world.day || 1) >= 2)) {
      summonCaravanNow(world);
    }
  }
}

export function executeCaravanDeal(world, offerIndex = 0, mode = 'fair') {
  const c = world?.caravan;
  if (!c || !c.active) {
    return { ok: false, action: 'no_caravan', message: 'Nenhuma caravana acampada agora.' };
  }

  const offers = Array.isArray(c.offers) && c.offers.length > 0 ? c.offers : (c.offer ? [c.offer] : []);
  const offer = offers[offerIndex] || c.offer;
  if (!offer) {
    return { ok: false, action: 'no_offer', message: 'Nenhuma oferta disponível na caravana.' };
  }
  if (offer.sold || (offer.buysRemaining !== undefined && offer.buysRemaining <= 0)) {
    return { ok: false, action: 'sold_out', message: 'Esta oferta já foi esgotada.' };
  }

  const merchantId = c.merchantId || c.id || 'm_zahir';
  const rel = ensureMerchantRelation(world, merchantId);

  let costQty = offer.giveQty;
  if (mode === 'gift') {
    costQty = offer.giveQty + 1;
  } else if (mode === 'haggle') {
    costQty = Math.max(1, Math.floor(offer.giveQty * 0.8));
  }

  if ((world[offer.give] || 0) < costQty) {
    return {
      ok: false,
      action: 'no_resources',
      message: `Falta ${costQty} de ${offer.give} para a troca.`
    };
  }

  if (mode === 'haggle') {
    const chance = Math.max(0.15, Math.min(0.92, 0.58 + rel.goodwill * 0.003 - rel.malice * 0.007));
    const roll = hash2i(
      (world.seed || 1337) + rel.tradesCount * 17 + Math.floor((world.simTime || 0) * 10),
      (world.day || 1) * 31 + offerIndex * 7,
      rel.malice + rel.visits
    );
    if (roll >= chance) {
      rel.malice = clamp100(rel.malice + 15);
      recordNpcMemory({ memories: rel.memories }, 'Pechincha mal recebida na troca.', {
        kind: 'trade',
        day: world.day || 1,
        weight: 1
      });
      c.memories = rel.memories;

      if (rel.malice >= 95) {
        c.active = false;
        c.cooldown = CLOCK_SECONDS_PER_DAY;
        c.grumpy = true;
        world.lastEvent = `💢 ${c.name || 'Mercador'} perdeu a paciência com as pechinchas e levantou acampamento!`;
        return {
          ok: false,
          action: 'haggle_closed',
          mode: 'haggle',
          closed: true,
          malice: rel.malice,
          message: `${c.name || 'O mercador'} encerrou a caravana por excesso de má vontade!`
        };
      }

      c.grumpy = rel.malice >= 75;
      repriceUnsoldOffers(offers, rel);
      const nextUnsold = offers.find((o) => !o.sold && (o.buysRemaining === undefined || o.buysRemaining > 0));
      c.offer = nextUnsold || offers[0] || null;
      if (c.offer?.label) c.label = c.offer.label;
      return {
        ok: false,
        action: 'haggle_failed',
        mode: 'haggle',
        closed: false,
        malice: rel.malice,
        message: `${c.name || 'O mercador'} recusou a pechincha e ficou irritado (+15 má vontade).`
      };
    }

    rel.goodwill = clamp100(rel.goodwill + 2);
    rel.malice = clamp100(rel.malice + 5);
  } else if (mode === 'gift') {
    rel.goodwill = clamp100(rel.goodwill + 14);
    rel.malice = clamp100(rel.malice - 5);
    recordNpcMemory({ memories: rel.memories }, `Recebeu gorjeta generosa na troca (${offer.label}).`, {
      kind: 'gift',
      day: world.day || 1,
      weight: 2
    });
  } else {
    rel.goodwill = clamp100(rel.goodwill + 6);
    rel.malice = clamp100(rel.malice - 2);
  }

  rel.affinity = rel.goodwill;
  rel.tradesCount += 1;
  c.affinity = rel.affinity;
  c.memories = rel.memories;
  c.grumpy = rel.malice >= 75;

  // Deduct cost and grant reward
  world[offer.give] = (world[offer.give] || 0) - costQty;

  if (offer.rewardType === 'seed' || String(offer.want).startsWith('seeds_')) {
    const spKey = String(offer.want).startsWith('seeds_') ? offer.want.slice(6) : offer.want;
    const sp = speciesByKey(spKey);
    if (sp) addSeeds(world, sp, offer.wantQty);
    if (Number.isFinite(offer.buysRemaining)) {
      offer.buysRemaining = Math.max(0, offer.buysRemaining - 1);
      if (offer.buysRemaining <= 0) offer.sold = true;
    }
  } else if (offer.rewardType === 'collectible' && offer.collectibleId) {
    grantCollectible(world, offer.collectibleId, 1);
    offer.sold = true;
    offer.buysRemaining = 0;
  } else {
    world[offer.want] = (world[offer.want] || 0) + offer.wantQty;
    if (Number.isFinite(offer.buysRemaining)) {
      offer.buysRemaining = Math.max(0, offer.buysRemaining - 1);
      if (offer.buysRemaining <= 0) offer.sold = true;
    }
  }

  const nextUnsold = offers.find((o) => !o.sold && (o.buysRemaining === undefined || o.buysRemaining > 0));
  c.offer = nextUnsold || offers[0] || null;
  if (c.offer?.label) c.label = c.offer.label;

  return {
    ok: true,
    action: 'caravan_trade',
    mode,
    offer,
    collectibleId: offer.collectibleId || null,
    goodwill: rel.goodwill,
    malice: rel.malice,
    message: `Escambo concluído: ${offer.label}!`
  };
}

export function applyMerchantChatGoodwill(world, merchantId, delta = 4) {
  if (!world || !merchantId) return null;
  const rel = ensureMerchantRelation(world, merchantId);
  rel.goodwill = clamp100(rel.goodwill + delta);
  rel.affinity = rel.goodwill;
  if (world.caravan && (world.caravan.merchantId === merchantId || world.caravan.id === merchantId)) {
    ensureNpcDialogueState(world.caravan);
    adjustNpcAffinity(world.caravan, delta);
    world.caravan.affinity = rel.affinity;
    world.caravan.memories = rel.memories;
  }
  return rel;
}

export function canRecruitMerchant(world, merchantId) {
  const merchant = merchantById(merchantId);
  if (!world || !merchant) {
    return { ok: false, reason: 'Mercador inválido.' };
  }
  const rel = ensureMerchantRelation(world, merchantId);
  if (rel.recruited) {
    return { ok: false, reason: `${merchant.name} já foi recrutado para a vila.` };
  }
  if ((world.stats?.hutCount || 0) < 1) {
    return { ok: false, reason: 'É necessário ter pelo menos 1 cabana na vila.' };
  }
  if ((rel.goodwill || 0) < 60) {
    return { ok: false, reason: `Boa vontade insuficiente com ${merchant.name} (${rel.goodwill || 0}/60).` };
  }
  if ((rel.visits || 0) < 2 && (rel.tradesCount || 0) < 3) {
    return {
      ok: false,
      reason: `Necessita 2+ visitas (${rel.visits || 0}/2) ou 3+ trocas (${rel.tradesCount || 0}/3) com ${merchant.name}.`
    };
  }
  return { ok: true, merchant, relation: rel };
}

export function recruitMerchant(world, merchantId) {
  const check = canRecruitMerchant(world, merchantId);
  if (!check.ok) return check;

  const { merchant, relation: rel } = check;
  rel.recruited = true;

  if (!Array.isArray(world.recruitedMerchants)) {
    world.recruitedMerchants = [];
  }
  if (!world.recruitedMerchants.some((r) => r && r.merchantId === merchantId)) {
    world.recruitedMerchants.push({
      merchantId,
      name: merchant.name,
      archetype: merchant.archetype,
      expeditionTimer: CLOCK_SECONDS_PER_DAY * 0.8,
      expeditionsCompleted: 0,
      totalBrought: 0
    });
  }

  if (!Array.isArray(world.villagers)) {
    world.villagers = [];
  }
  const size = world.size || 64;
  const vx = (world.caravan?.merchantId === merchantId && Number.isFinite(world.caravan.x))
    ? world.caravan.x
    : ((world.wellX ?? Math.floor(size * 0.48)) + 3);
  const vy = (world.caravan?.merchantId === merchantId && Number.isFinite(world.caravan.y))
    ? world.caravan.y
    : ((world.wellY ?? Math.floor(size * 0.46)) + 3);
  const clampedX = Math.max(0, Math.min(size - 1, Math.floor(vx)));
  const clampedY = Math.max(0, Math.min(size - 1, Math.floor(vy)));
  const homeIdx = clampedY * size + clampedX;
  const nextId = world.villagers.reduce((mx, v) => Math.max(mx, v?.id || 0), 0) + 1;

  const villager = {
    id: nextId,
    x: vx,
    y: vy,
    homeIdx,
    job: 'merchant',
    activeTask: 'merchant',
    isMerchant: true,
    name: merchant.name,
    title: merchant.title,
    species: merchant.species,
    mbti: merchant.mbti,
    personality: `${merchant.mbti} · Mercador`,
    appearance: { ...merchant.appearance },
    catalogId: merchant.id,
    stamina: 1,
    targetX: world.wellX ?? clampedX,
    targetY: world.wellY ?? clampedY,
    path: [],
    stepTimer: 0,
    workTimer: 0,
    eatTimer: 0,
    knownTechs: [],
    researchProgress: {},
    memories: rel.memories,
    affinity: rel.affinity
  };

  world.villagers.push(villager);

  if (world.caravan && (world.caravan.merchantId === merchantId || world.caravan.id === merchantId)) {
    world.caravan.active = false;
  }

  world.lastEvent = `${merchant.icon} ${merchant.name} (${merchant.title}) se estabeleceu na vila!`;
  return {
    ok: true,
    villager,
    message: `${merchant.icon} ${merchant.name} agora mora na vila e organizará expedições!`
  };
}
