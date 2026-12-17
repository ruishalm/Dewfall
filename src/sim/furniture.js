/**
 * Catálogo de Móveis, Conforto e Capacidade por Nível de Casa.
 * Pure ES Module — zero DOM dependencies.
 */

import { getHutLevel } from './house-upgrades.js';
import { COLLECTIBLE_CATALOG } from './collectibles.js';

export const FURNITURE_CATALOG = {
  straw_bed: { id: 'straw_bed', name: 'Caminha de Palha', icon: '🛏️', scope: 'home', comfort: 1, w: 2, h: 1, isBed: true, cost: { straw: 2 } },
  wood_bed: { id: 'wood_bed', name: 'Cama de Madeira', icon: '🛏️', scope: 'home', comfort: 3, w: 2, h: 1, isBed: true, cost: { wood: 4, straw: 2 } },
  plush_bed: { id: 'plush_bed', name: 'Cama Acolchoada', icon: '🛌', scope: 'home', comfort: 5, w: 2, h: 1, isBed: true, cost: { wood: 6, straw: 5 } },
  stool: { id: 'stool', name: 'Banquinho', icon: '🪑', scope: 'shared', comfort: 1, w: 1, h: 1, cost: { wood: 1 } },
  table: { id: 'table', name: 'Mesinha Rústica', icon: '🪵', scope: 'shared', comfort: 2, w: 1, h: 1, cost: { wood: 3 } },
  armchair: { id: 'armchair', name: 'Poltrona', icon: '🛋️', scope: 'home', comfort: 3, w: 1, h: 1, cost: { wood: 4, straw: 2 } },
  rug: { id: 'rug', name: 'Tapete do Oásis', icon: '🧶', scope: 'shared', comfort: 2, w: 2, h: 1, walkable: true, cost: { straw: 3 } },
  plant_pot: { id: 'plant_pot', name: 'Vaso com Planta', icon: '🪴', scope: 'shared', comfort: 2, w: 1, h: 1, cost: { stone: 1, seeds: 1 } },
  lantern: { id: 'lantern', name: 'Lanterna de Mesa', icon: '🏮', scope: 'shared', comfort: 2, w: 1, h: 1, cost: { stone: 2, firewood: 1 } },
  chest: { id: 'chest', name: 'Baú de Madeira', icon: '🧰', scope: 'shared', comfort: 2, w: 1, h: 1, cost: { wood: 4 } },
  bookshelf: { id: 'bookshelf', name: 'Estante', icon: '📚', scope: 'home', comfort: 3, w: 2, h: 1, researchBonus: 0.05, cost: { wood: 5, straw: 2 } }
};

export const SHOP_FURNITURE_CATALOG = {
  shop_counter: { id: 'shop_counter', name: 'Balcão de Loja', icon: '🧾', scope: 'shop', comfort: 2, w: 2, h: 1, cost: { wood: 4 } },
  display_crate: { id: 'display_crate', name: 'Caixote Expositor', icon: '📦', scope: 'shop', comfort: 1, w: 1, h: 1, cost: { wood: 2 } },
  storage_barrel: { id: 'storage_barrel', name: 'Barril de Estoque', icon: '🛢️', scope: 'shop', comfort: 1, w: 1, h: 1, cost: { wood: 2 } },
  weapon_rack: { id: 'weapon_rack', name: 'Suporte de Armas', icon: '⚔️', scope: 'shop', prof: 'smith', comfort: 3, w: 2, h: 1, cost: { wood: 3, stone: 2 } },
  pastry_shelf: { id: 'pastry_shelf', name: 'Vitrine de Pães', icon: '🥐', scope: 'shop', prof: 'oven', comfort: 3, w: 2, h: 1, cost: { wood: 3, straw: 1 } },
  coal_sacks: { id: 'coal_sacks', name: 'Sacos de Carvão', icon: '⚫', scope: 'shop', prof: 'kiln', comfort: 2, w: 1, h: 1, cost: { straw: 2, firewood: 1 } },
  marble_pillar: { id: 'marble_pillar', name: 'Pedestal Esculpido', icon: '🏛️', scope: 'shop', prof: 'mason', comfort: 3, w: 1, h: 1, cost: { stone: 4 } },
  plank_rack: { id: 'plank_rack', name: 'Rack de Tábuas', icon: '🪚', scope: 'shop', prof: 'carpenter', comfort: 3, w: 2, h: 1, cost: { wood: 4 } },
  hay_bale_int: { id: 'hay_bale_int', name: 'Fardo de Feno', icon: '🌾', scope: 'shop', prof: 'warehouse', comfort: 1, w: 1, h: 1, cost: { straw: 2 } }
};

export const COLLECTIBLE_FURNITURE_CATALOG = Object.fromEntries(
  COLLECTIBLE_CATALOG
    .filter((it) => it.category === 'craft' || it.category === 'painting')
    .map((it) => [it.id, { ...it, scope: 'home', isCollectible: true, cost: {} }])
);

export const ALL_FURNITURE_CATALOG = {
  ...FURNITURE_CATALOG,
  ...SHOP_FURNITURE_CATALOG,
  ...COLLECTIBLE_FURNITURE_CATALOG
};

function getHouseFurnitureSpec(id) {
  return FURNITURE_CATALOG[id] || COLLECTIBLE_FURNITURE_CATALOG[id] || null;
}

export function getCatalogForInterior(kind = 'house', profKey = null, world = null) {
  if (kind === 'house') {
    const base = Object.values(FURNITURE_CATALOG).filter((it) => it.scope === 'home' || it.scope === 'shared');
    if (world && Array.isArray(world.discoveredCollectibles) && world.discoveredCollectibles.length > 0) {
      const discoveredSet = new Set(world.discoveredCollectibles);
      const unlocked = Object.values(COLLECTIBLE_FURNITURE_CATALOG).filter((it) => discoveredSet.has(it.id));
      return [...base, ...unlocked];
    }
    return base;
  }
  const shared = Object.values(FURNITURE_CATALOG).filter((it) => it.scope === 'shared');
  const shop = Object.values(SHOP_FURNITURE_CATALOG).filter((it) => {
    if (kind === 'warehouse') {
      return !it.prof || it.prof === 'warehouse';
    }
    return !it.prof || it.prof === profKey;
  });
  return [...shared, ...shop];
}

export const MAX_FURNITURE_BY_LEVEL = { 0: 0, 1: 5, 2: 8, 3: 11, 4: 15 };

export function formatFurnitureCost(cost) {
  if (!cost) return '';
  const p = [];
  if (cost.wood) p.push(`${cost.wood}🪵`);
  if (cost.stone) p.push(`${cost.stone}🪨`);
  if (cost.straw) p.push(`${cost.straw}🌾`);
  if (cost.firewood) p.push(`${cost.firewood}🔥`);
  if (cost.seeds) p.push(`${cost.seeds}🌱`);
  return p.join(' ');
}

export function ensureHouseFurniture(world, hutIdx) {
  if (!world || hutIdx < 0) return [];
  if (!world.houseFurniture || typeof world.houseFurniture !== 'object') {
    world.houseFurniture = {};
  }
  const key = String(hutIdx);
  if (!Array.isArray(world.houseFurniture[key])) {
    const lv = Math.max(1, getHutLevel(world, hutIdx));
    const width = 5 + lv;
    world.houseFurniture[key] = [
      { kind: 'straw_bed', x: 0, y: 1 },
      { kind: 'hearth', x: width - 2, y: 1 },
      { kind: 'table', x: Math.floor(width / 2), y: 2 }
    ];
  }
  return world.houseFurniture[key];
}

export function computeHouseComfort(world, hutIdx) {
  const lv = getHutLevel(world, hutIdx);
  if (lv < 1) return { comfort: 0, count: 0, maxItems: 0, hasBookshelf: false };
  const list = ensureHouseFurniture(world, hutIdx);
  let comfort = 0;
  let count = 0;
  let hasBookshelf = false;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item) continue;
    if (item.kind === 'hearth') {
      comfort += 1;
      continue;
    }
    const spec = getHouseFurnitureSpec(item.kind);
    if (!spec) continue;
    count++;
    comfort += spec.comfort || 0;
    if (spec.researchBonus) hasBookshelf = true;
  }
  return {
    comfort,
    count,
    maxItems: MAX_FURNITURE_BY_LEVEL[lv] || 5,
    hasBookshelf
  };
}

export function canPlaceFurniture(world, hutIdx, kind, gx, gy, roomW, roomH) {
  const spec = getHouseFurnitureSpec(kind);
  if (!world || !spec || (spec.scope && spec.scope === 'shop')) return { ok: false, reason: 'Móvel inválido para residência.' };
  const lv = getHutLevel(world, hutIdx);
  if (lv < 1) return { ok: false, reason: 'Tenda não possui interior.' };
  const stats = computeHouseComfort(world, hutIdx);
  if (stats.count >= stats.maxItems) {
    return { ok: false, reason: `Limite de móveis (${stats.maxItems}) atingido para Nv. ${lv}.` };
  }
  const c = spec.cost || {};
  if ((world.wood || 0) < (c.wood || 0) || (world.stone || 0) < (c.stone || 0) ||
      (world.straw || 0) < (c.straw || 0) || (world.firewood || 0) < (c.firewood || 0) ||
      (world.seeds || 0) < (c.seeds || 0)) {
    return { ok: false, reason: `Faltam recursos (${formatFurnitureCost(c)}).` };
  }
  const x = Math.floor(gx), y = Math.floor(gy);
  if (x < 0 || y < 1 || x + spec.w > roomW || y + spec.h > roomH) {
    return { ok: false, reason: 'Fora dos limites do cômodo.' };
  }
  const doorX = Math.floor(roomW / 2), doorY = roomH - 1;
  if (x <= doorX && x + spec.w - 1 >= doorX && y <= doorY && y + spec.h - 1 >= doorY) {
    return { ok: false, reason: 'Não pode bloquear a porta.' };
  }
  const list = ensureHouseFurniture(world, hutIdx);
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    const itSpec = it.kind === 'hearth' ? { w: 1, h: 1, walkable: false } : getHouseFurnitureSpec(it.kind);
    if (!itSpec) continue;
    // Tapetes só colidem com outros tapetes; móveis sólidos só colidem com móveis sólidos
    if (Boolean(spec.walkable) !== Boolean(itSpec.walkable)) continue;
    const overlapX = x < it.x + itSpec.w && x + spec.w > it.x;
    const overlapY = y < it.y + itSpec.h && y + spec.h > it.y;
    if (overlapX && overlapY) {
      return { ok: false, reason: 'Já existe um móvel aqui.' };
    }
  }
  return { ok: true, spec };
}

export function placeHouseFurniture(world, hutIdx, kind, gx, gy, roomW, roomH) {
  const check = canPlaceFurniture(world, hutIdx, kind, gx, gy, roomW, roomH);
  if (!check.ok) return check;
  const { spec } = check;
  const c = spec.cost || {};
  if (c.wood) world.wood -= c.wood;
  if (c.stone) world.stone -= c.stone;
  if (c.straw) world.straw -= c.straw;
  if (c.firewood) world.firewood -= c.firewood;
  if (c.seeds) world.seeds -= c.seeds;

  const list = ensureHouseFurniture(world, hutIdx);
  list.push({ kind, x: Math.floor(gx), y: Math.floor(gy) });
  return {
    ok: true,
    spec,
    comfort: computeHouseComfort(world, hutIdx),
    message: `${spec.icon} ${spec.name} colocado! (+${spec.comfort} Conforto)`
  };
}

export function removeHouseFurniture(world, hutIdx, gx, gy) {
  const list = ensureHouseFurniture(world, hutIdx);
  const x = Math.floor(gx), y = Math.floor(gy);
  const idx = list.findIndex((it) => {
    if (!it || it.kind === 'hearth') return false;
    const sp = getHouseFurnitureSpec(it.kind);
    if (!sp) return false;
    return x >= it.x && x < it.x + sp.w && y >= it.y && y < it.y + sp.h;
  });
  if (idx < 0) return { ok: false, reason: 'Nenhum móvel removível aqui.' };
  const [removed] = list.splice(idx, 1);
  const spec = getHouseFurnitureSpec(removed.kind);
  if (spec?.cost) {
    if (spec.cost.wood) world.wood = (world.wood || 0) + Math.floor(spec.cost.wood / 2);
    if (spec.cost.stone) world.stone = (world.stone || 0) + Math.floor(spec.cost.stone / 2);
    if (spec.cost.straw) world.straw = (world.straw || 0) + Math.floor(spec.cost.straw / 2);
  }
  return {
    ok: true,
    removed,
    comfort: computeHouseComfort(world, hutIdx),
    message: `🗑️ ${spec?.name || 'Móvel'} removido.`
  };
}

const SHOP_SIGNATURE_ITEM = {
  smith: { kind: 'weapon_rack', x: 5, y: 1 },
  oven: { kind: 'pastry_shelf', x: 5, y: 1 },
  kiln: { kind: 'coal_sacks', x: 6, y: 1 },
  mason: { kind: 'marble_pillar', x: 6, y: 1 },
  carpenter: { kind: 'plank_rack', x: 5, y: 1 },
  warehouse: { kind: 'hay_bale_int', x: 0, y: 9 }
};

export function ensureShopFurniture(world, shopIdx, profKey = 'smith') {
  if (!world || shopIdx < 0) return [];
  if (!world.shopFurniture || typeof world.shopFurniture !== 'object') {
    world.shopFurniture = {};
  }
  const key = String(shopIdx);
  if (!Array.isArray(world.shopFurniture[key])) {
    const items = [
      { kind: 'shop_counter', x: 4, y: 3 },
      { kind: 'storage_barrel', x: 0, y: 4 }
    ];
    const sig = SHOP_SIGNATURE_ITEM[profKey];
    if (sig) items.push({ kind: sig.kind, x: sig.x, y: sig.y });
    world.shopFurniture[key] = items;
  }
  return world.shopFurniture[key];
}

export function canPlaceShopFurniture(world, shopIdx, profKey, kind, gx, gy, roomW, roomH, reservedBoxes = []) {
  const allowed = getCatalogForInterior(profKey === 'warehouse' ? 'warehouse' : 'shop', profKey);
  const spec = allowed.find((it) => it.id === kind);
  if (!world || !spec) return { ok: false, reason: 'Item não disponível para este estabelecimento.' };
  const x = Math.floor(gx), y = Math.floor(gy);
  if (x < 0 || y < 1 || x + spec.w > roomW || y + spec.h > roomH) {
    return { ok: false, reason: 'Fora dos limites do cômodo.' };
  }
  const doorX = Math.floor(roomW / 2), doorY = roomH - 1;
  if (x <= doorX && x + spec.w - 1 >= doorX && y <= doorY && y + spec.h - 1 >= doorY) {
    return { ok: false, reason: 'Não pode bloquear a porta.' };
  }
  for (let i = 0; i < reservedBoxes.length; i++) {
    const rb = reservedBoxes[i];
    if (rb.walkable && !spec.walkable) continue;
    const ox = x < rb.x + rb.w && x + spec.w > rb.x;
    const oy = y < rb.y + rb.h && y + spec.h > rb.y;
    if (ox && oy) return { ok: false, reason: 'Espaço ocupado por equipamento ou estante.' };
  }
  const list = ensureShopFurniture(world, shopIdx, profKey);
  if (list.length >= 16) {
    return { ok: false, reason: 'Limite de móveis da loja (16) atingido.' };
  }
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    const itSpec = ALL_FURNITURE_CATALOG[it.kind];
    if (!itSpec) continue;
    if (Boolean(spec.walkable) !== Boolean(itSpec.walkable)) continue;
    const ox = x < it.x + itSpec.w && x + spec.w > it.x;
    const oy = y < it.y + itSpec.h && y + spec.h > it.y;
    if (ox && oy) return { ok: false, reason: 'Já existe um item aqui.' };
  }
  return { ok: true, spec };
}

export function placeShopFurniture(world, shopIdx, profKey, kind, gx, gy, roomW, roomH, reservedBoxes = []) {
  const check = canPlaceShopFurniture(world, shopIdx, profKey, kind, gx, gy, roomW, roomH, reservedBoxes);
  if (!check.ok) return check;
  const { spec } = check;
  const c = spec.cost || {};
  if ((world.wood || 0) < (c.wood || 0) || (world.stone || 0) < (c.stone || 0) ||
      (world.straw || 0) < (c.straw || 0) || (world.firewood || 0) < (c.firewood || 0) ||
      (world.seeds || 0) < (c.seeds || 0)) {
    return { ok: false, reason: `Faltam recursos (${formatFurnitureCost(c)}).` };
  }
  if (c.wood) world.wood -= c.wood;
  if (c.stone) world.stone -= c.stone;
  if (c.straw) world.straw -= c.straw;
  if (c.firewood) world.firewood -= c.firewood;
  if (c.seeds) world.seeds -= c.seeds;

  const list = ensureShopFurniture(world, shopIdx, profKey);
  list.push({ kind, x: Math.floor(gx), y: Math.floor(gy) });
  return {
    ok: true,
    spec,
    message: `${spec.icon} ${spec.name} instalado na loja!`
  };
}

export function removeShopFurniture(world, shopIdx, profKey, gx, gy) {
  const list = ensureShopFurniture(world, shopIdx, profKey);
  const x = Math.floor(gx), y = Math.floor(gy);
  const idx = list.findIndex((it) => {
    const sp = ALL_FURNITURE_CATALOG[it?.kind];
    if (!sp) return false;
    return x >= it.x && x < it.x + sp.w && y >= it.y && y < it.y + sp.h;
  });
  if (idx < 0) return { ok: false, reason: 'Nenhum item removível aqui (bancadas fixas não saem).' };
  const [removed] = list.splice(idx, 1);
  const spec = ALL_FURNITURE_CATALOG[removed.kind];
  if (spec?.cost) {
    if (spec.cost.wood) world.wood = (world.wood || 0) + Math.floor(spec.cost.wood / 2);
    if (spec.cost.stone) world.stone = (world.stone || 0) + Math.floor(spec.cost.stone / 2);
    if (spec.cost.straw) world.straw = (world.straw || 0) + Math.floor(spec.cost.straw / 2);
  }
  return {
    ok: true,
    removed,
    message: `🗑️ ${spec?.name || 'Item'} removido.`
  };
}
