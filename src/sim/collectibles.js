/**
 * Collectibles Catalog, Inventory, Oasis Social Art Placement, and Village Prestige.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */

import { STRUCT, MAT } from './world.js';
import { isInsideSocialLot } from './city-grid.js';

export const COLLECTIBLE_CATEGORIES = [
  { id: 'sculpture', label: 'Esculturas', icon: '🗿' },
  { id: 'craft', label: 'Artesanatos', icon: '🧶' },
  { id: 'painting', label: 'Quadros', icon: '🖼️' },
  { id: 'hat', label: 'Chapéus Raros', icon: '👒' }
];

export const COLLECTIBLE_CATALOG = [
  // 5 Esculturas (exterior)
  {
    id: 'sculpt_oasis_bust',
    icon: '🗿',
    name: 'Busto da Nascente',
    category: 'sculpture',
    rarity: 'uncommon',
    merchantOrigin: 'masonry',
    prestige: 4,
    desc: 'Busto entalhado em pedra calcária do oásis.'
  },
  {
    id: 'sculpt_wind_totem',
    icon: '🌬️',
    name: 'Totem do Vento',
    category: 'sculpture',
    rarity: 'uncommon',
    merchantOrigin: 'botany',
    prestige: 4,
    desc: 'Madeira de aroeira com sinos que cantam na brisa.'
  },
  {
    id: 'sculpt_mosaic_fountain',
    icon: '⛲',
    name: 'Fonte de Mosaico',
    category: 'sculpture',
    rarity: 'rare',
    merchantOrigin: 'curios',
    prestige: 6,
    desc: 'Bacia turquesa decorada com azulejos antigos.'
  },
  {
    id: 'sculpt_clay_obelisk',
    icon: '🏺',
    name: 'Obelisco de Argila',
    category: 'sculpture',
    rarity: 'rare',
    merchantOrigin: 'masonry',
    prestige: 6,
    desc: 'Monólito de adobe vitrificado ao sol.'
  },
  {
    id: 'sculpt_sun_monument',
    icon: '☀️',
    name: 'Monumento do Sol Vivo',
    category: 'sculpture',
    rarity: 'legendary',
    merchantOrigin: 'curios',
    prestige: 10,
    desc: 'Símbolo dourado da prosperidade do vale.'
  },

  // 6 Artesanatos Únicos (interior)
  {
    id: 'craft_dune_rug',
    icon: '🧶',
    name: 'Tapete das Dunas',
    category: 'craft',
    rarity: 'uncommon',
    merchantOrigin: 'textiles',
    comfort: 4,
    w: 2,
    h: 1,
    walkable: true,
    desc: 'Tapete tecido em tons de ocre e terracota.'
  },
  {
    id: 'craft_valley_rug',
    icon: '🌸',
    name: 'Tapete Floral do Vale',
    category: 'craft',
    rarity: 'rare',
    merchantOrigin: 'botany',
    comfort: 5,
    w: 2,
    h: 1,
    walkable: true,
    desc: 'Tapeçaria bordada com folhas e flores silvestres.'
  },
  {
    id: 'craft_star_rug',
    icon: '✨',
    name: 'Tapete Estrelado',
    category: 'craft',
    rarity: 'legendary',
    merchantOrigin: 'textiles',
    comfort: 6,
    w: 2,
    h: 1,
    walkable: true,
    desc: 'Trama índigo com fios dourados que lembram o céu noturno.'
  },
  {
    id: 'craft_glazed_amphora',
    icon: '🏺',
    name: 'Ânfora Esmaltada',
    category: 'craft',
    rarity: 'uncommon',
    merchantOrigin: 'crafts',
    comfort: 3,
    w: 1,
    h: 1,
    walkable: false,
    desc: 'Cerâmica turquesa pintada à mão.'
  },
  {
    id: 'craft_amber_lamp',
    icon: '🪔',
    name: 'Luminária de Âmbar',
    category: 'craft',
    rarity: 'rare',
    merchantOrigin: 'crafts',
    comfort: 4,
    w: 1,
    h: 1,
    walkable: false,
    desc: 'Lâmpada de latão e âmbar que aquece o ambiente.'
  },
  {
    id: 'craft_oasis_divan',
    icon: '🛋️',
    name: 'Divã do Oásis',
    category: 'craft',
    rarity: 'legendary',
    merchantOrigin: 'curios',
    comfort: 6,
    w: 2,
    h: 1,
    walkable: false,
    desc: 'Sofá baixo com almofadas bordadas de seda.'
  },

  // 4 Quadros (interior)
  {
    id: 'paint_oasis_dawn',
    icon: '🖼️',
    name: 'Amanhecer no Oásis',
    category: 'painting',
    rarity: 'uncommon',
    merchantOrigin: 'curios',
    comfort: 3,
    w: 1,
    h: 1,
    walkable: false,
    desc: 'Tela em tons mornos retratando a primeira luz na nascente.'
  },
  {
    id: 'paint_golden_harvest',
    icon: '🖼️',
    name: 'Colheita Dourada',
    category: 'painting',
    rarity: 'rare',
    merchantOrigin: 'provisions',
    comfort: 4,
    w: 1,
    h: 1,
    walkable: false,
    desc: 'Pintura vibrante de canteiros e espigas ao pôr do sol.'
  },
  {
    id: 'paint_desert_stars',
    icon: '🖼️',
    name: 'Noite nas Dunas',
    category: 'painting',
    rarity: 'rare',
    merchantOrigin: 'textiles',
    comfort: 4,
    w: 1,
    h: 1,
    walkable: false,
    desc: 'Quadro noturno com céu profundo e lua crescente.'
  },
  {
    id: 'paint_green_valley',
    icon: '🖼️',
    name: 'Vale Florescido',
    category: 'painting',
    rarity: 'legendary',
    merchantOrigin: 'botany',
    comfort: 6,
    w: 1,
    h: 1,
    walkable: false,
    desc: 'Obra-prima celebrando o deserto transformado em bosque.'
  },

  // 3 Chapéus Raros (unlockable for Guardian appearance)
  {
    id: 'hat_merchant_fez',
    icon: '👳',
    name: 'Turbante do Mercador',
    category: 'hat',
    rarity: 'uncommon',
    merchantOrigin: 'curios',
    hatStyle: 'turban',
    desc: 'Turbante nobre adornado com broche dourado.'
  },
  {
    id: 'hat_oasis_crown',
    icon: '👑',
    name: 'Coroa de Flores do Oásis',
    category: 'hat',
    rarity: 'rare',
    merchantOrigin: 'botany',
    hatStyle: 'flower_crown',
    desc: 'Tiara viva tecida com flores raras das rotas.'
  },
  {
    id: 'hat_nomad_bandana',
    icon: '🧣',
    name: 'Bandana dos Ventos',
    category: 'hat',
    rarity: 'rare',
    merchantOrigin: 'textiles',
    hatStyle: 'bandana',
    desc: 'Tecido leve tingido contra tempestades de areia.'
  }
];

const CATALOG_BY_ID = new Map(COLLECTIBLE_CATALOG.map((item) => [item.id, item]));

export function collectibleById(id) {
  return CATALOG_BY_ID.get(id) || null;
}

export function getCollectiblesByCategory(category) {
  return COLLECTIBLE_CATALOG.filter((item) => item.category === category);
}

export function ensureCollectiblesState(world) {
  if (!world || typeof world !== 'object') return null;
  if (!Array.isArray(world.discoveredCollectibles)) {
    world.discoveredCollectibles = [];
  }
  if (!world.collectibleInventory || typeof world.collectibleInventory !== 'object') {
    world.collectibleInventory = {};
  }
  if (!Array.isArray(world.socialArt)) {
    world.socialArt = [];
  }
  return world;
}

export function grantCollectible(world, id, qty = 1) {
  const spec = collectibleById(id);
  if (!world || !spec) {
    return { ok: false, reason: 'Colecionável inválido.' };
  }
  ensureCollectiblesState(world);
  const amount = Math.max(1, Math.floor(qty || 1));
  const newlyDiscovered = !world.discoveredCollectibles.includes(id);
  if (newlyDiscovered) {
    world.discoveredCollectibles.push(id);
  }
  world.collectibleInventory[id] = (world.collectibleInventory[id] || 0) + amount;
  return {
    ok: true,
    id,
    spec,
    newlyDiscovered,
    qty: world.collectibleInventory[id]
  };
}

export function hasCollectible(world, id) {
  return (world?.collectibleInventory?.[id] || 0) > 0;
}

export function getInteriorCollectibleItems(world) {
  const discovered = Array.isArray(world?.discoveredCollectibles) ? world.discoveredCollectibles : [];
  if (discovered.length === 0) return [];
  const discoveredSet = new Set(discovered);
  return COLLECTIBLE_CATALOG
    .filter((it) => (it.category === 'craft' || it.category === 'painting') && discoveredSet.has(it.id))
    .map((it) => ({
      ...it,
      scope: 'home',
      cost: {},
      isCollectible: true
    }));
}

export function isOasisPlazaTile(world, gx, gy) {
  if (!world || !Number.isFinite(gx) || !Number.isFinite(gy)) return false;
  const size = world.size || 64;
  const x = Math.floor(gx);
  const y = Math.floor(gy);
  if (x < 0 || y < 0 || x >= size || y >= size) return false;

  const wx = world.wellX ?? Math.floor(size * 0.48);
  const wy = world.wellY ?? Math.floor(size * 0.46);
  const inSocial = isInsideSocialLot(world, x, y);
  const nearWell = Math.hypot(x - wx, y - wy) <= 5;
  if (!inSocial && !nearWell) return false;

  const idx = y * size + x;
  if (world.mat && (world.mat[idx] === MAT.ROCK || world.mat[idx] === MAT.WATER)) return false;
  if ((world.water?.[idx] || 0) >= 0.25) return false;
  if (world.struct && world.struct[idx] !== STRUCT.NONE) return false;
  return true;
}

export function placeSculptureAt(world, collectibleId, gx, gy) {
  if (!world) return { ok: false, reason: 'Mundo inválido.' };
  ensureCollectiblesState(world);
  const spec = collectibleById(collectibleId);
  if (!spec || spec.category !== 'sculpture') {
    return { ok: false, reason: 'Este item não é uma escultura de praça.' };
  }
  if (!hasCollectible(world, collectibleId)) {
    return { ok: false, reason: `Você não possui ${spec.name} no inventário.` };
  }
  const x = Math.floor(gx);
  const y = Math.floor(gy);
  if (!isOasisPlazaTile(world, x, y)) {
    return { ok: false, reason: 'Esculturas só podem ser colocadas na praça do Oásis ou lotes sociais secos e livres.' };
  }
  if (world.socialArt.some((art) => art && art.x === x && art.y === y)) {
    return { ok: false, reason: 'Já existe uma escultura neste espaço.' };
  }

  world.collectibleInventory[collectibleId] = Math.max(0, (world.collectibleInventory[collectibleId] || 0) - 1);
  world.socialArt.push({ id: collectibleId, x, y });
  return {
    ok: true,
    spec,
    x,
    y,
    prestige: computeVillagePrestige(world),
    message: `${spec.icon} ${spec.name} instalada na praça!`
  };
}

export function computeVillagePrestige(world) {
  if (!world) return 0;
  const discoveredCount = Array.isArray(world.discoveredCollectibles) ? world.discoveredCollectibles.length : 0;
  let artPrestige = 0;
  if (Array.isArray(world.socialArt)) {
    for (let i = 0; i < world.socialArt.length; i++) {
      const art = world.socialArt[i];
      const spec = art ? collectibleById(art.id) : null;
      if (spec?.prestige) artPrestige += spec.prestige;
    }
  }
  return discoveredCount + artPrestige;
}
