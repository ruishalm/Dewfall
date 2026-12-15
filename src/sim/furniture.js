/**
 * Catálogo de Móveis, Conforto e Capacidade por Nível de Casa.
 * Pure ES Module — zero DOM dependencies.
 */

import { getHutLevel } from './house-upgrades.js';

export const FURNITURE_CATALOG = {
  straw_bed: { id: 'straw_bed', name: 'Caminha de Palha', icon: '🛏️', comfort: 1, w: 2, h: 1, isBed: true, cost: { straw: 2 } },
  wood_bed: { id: 'wood_bed', name: 'Cama de Madeira', icon: '🛏️', comfort: 3, w: 2, h: 1, isBed: true, cost: { wood: 4, straw: 2 } },
  plush_bed: { id: 'plush_bed', name: 'Cama Acolchoada', icon: '🛌', comfort: 5, w: 2, h: 1, isBed: true, cost: { wood: 6, straw: 5 } },
  stool: { id: 'stool', name: 'Banquinho', icon: '🪑', comfort: 1, w: 1, h: 1, cost: { wood: 1 } },
  table: { id: 'table', name: 'Mesinha Rústica', icon: '🪵', comfort: 2, w: 1, h: 1, cost: { wood: 3 } },
  armchair: { id: 'armchair', name: 'Poltrona', icon: '🛋️', comfort: 3, w: 1, h: 1, cost: { wood: 4, straw: 2 } },
  rug: { id: 'rug', name: 'Tapete do Oásis', icon: '🧶', comfort: 2, w: 2, h: 1, walkable: true, cost: { straw: 3 } },
  plant_pot: { id: 'plant_pot', name: 'Vaso com Planta', icon: '🪴', comfort: 2, w: 1, h: 1, cost: { stone: 1, seeds: 1 } },
  lantern: { id: 'lantern', name: 'Lanterna de Mesa', icon: '🏮', comfort: 2, w: 1, h: 1, cost: { stone: 2, firewood: 1 } },
  chest: { id: 'chest', name: 'Baú de Madeira', icon: '🧰', comfort: 2, w: 1, h: 1, cost: { wood: 4 } },
  bookshelf: { id: 'bookshelf', name: 'Estante', icon: '📚', comfort: 3, w: 2, h: 1, researchBonus: 0.05, cost: { wood: 5, straw: 2 } }
};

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
      { kind: 'straw_bed', x: 1, y: 1 },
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
    const spec = FURNITURE_CATALOG[item.kind];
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
  const spec = FURNITURE_CATALOG[kind];
  if (!world || !spec) return { ok: false, reason: 'Móvel inválido.' };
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
    const itSpec = it.kind === 'hearth' ? { w: 1, h: 1, walkable: false } : FURNITURE_CATALOG[it.kind];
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
    const sp = FURNITURE_CATALOG[it.kind];
    if (!sp) return false;
    return x >= it.x && x < it.x + sp.w && y >= it.y && y < it.y + sp.h;
  });
  if (idx < 0) return { ok: false, reason: 'Nenhum móvel removível aqui.' };
  const [removed] = list.splice(idx, 1);
  const spec = FURNITURE_CATALOG[removed.kind];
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
