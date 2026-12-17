import { STRUCT } from './world.js';
import { discountedCost } from './player-profession.js';

export const HOUSE_STAGES = [
  {
    level: 0,
    key: 'tent_straw',
    name: 'Tenda de Palha',
    icon: '⛺',
    enterable: false,
    potCapacity: 1.0,
    fireFuelMult: 1.0,
    stallTier: 0,
    stallName: 'Tendinha Simples',
    cost: null,
    workSeconds: 0,
    requiresBuilder: false
  },
  {
    level: 1,
    key: 'hut_straw',
    name: 'Cabana de Palha',
    icon: '🛖',
    enterable: true,
    potCapacity: 1.2,
    fireFuelMult: 0.9,
    stallTier: 0,
    stallName: 'Tendinha Simples',
    cost: { wood: 3, straw: 4 },
    workSeconds: 18,
    requiresBuilder: false
  },
  {
    level: 2,
    key: 'house_wood',
    name: 'Casa de Madeira',
    icon: '🪵',
    enterable: true,
    potCapacity: 1.4,
    fireFuelMult: 0.75,
    stallTier: 1,
    stallName: 'Tendinha Melhorada',
    cost: { wood: 8, stone: 3 },
    workSeconds: 28,
    requiresBuilder: true
  },
  {
    level: 3,
    key: 'house_adobe',
    name: 'Casa de Adobe',
    icon: '🧱',
    enterable: true,
    potCapacity: 1.65,
    fireFuelMult: 0.6,
    stallTier: 1,
    stallName: 'Tendinha Melhorada',
    cost: { straw: 8, bucketWater: 2, wood: 4, stone: 2 },
    workSeconds: 36,
    requiresBuilder: true
  },
  {
    level: 4,
    key: 'house_stone',
    name: 'Casa de Pedra',
    icon: '🏰',
    enterable: true,
    potCapacity: 2.0,
    fireFuelMult: 0.45,
    stallTier: 2,
    stallName: 'Lojinha Entrável',
    cost: { stone: 12, wood: 6, straw: 4 },
    workSeconds: 48,
    requiresBuilder: true
  }
];

export const MAX_HOUSE_LEVEL = HOUSE_STAGES.length - 1;

export function getHouseStage(level) {
  const lv = Math.max(0, Math.min(MAX_HOUSE_LEVEL, Math.floor(Number(level) || 0)));
  return HOUSE_STAGES[lv];
}

export function getHutLevel(world, hutIdx) {
  if (!world || hutIdx < 0 || !world.hutLevel) return 0;
  return Math.max(0, Math.min(MAX_HOUSE_LEVEL, world.hutLevel[hutIdx] || 0));
}

export function getHutUpgrade(world, hutIdx) {
  if (!world || !Array.isArray(world.hutUpgrades)) return null;
  return world.hutUpgrades.find((u) => u && u.hutIdx === hutIdx) || null;
}

export function hasVillageBuilder(world) {
  if (!world || !Array.isArray(world.villagers)) return false;
  return world.villagers.some((v) => v && v.job === 'builder');
}

export function findLotForHut(world, hutIdx) {
  if (!world || !Array.isArray(world.lots)) return null;
  return world.lots.find((l) => l && l.hutIdx === hutIdx) || null;
}

export function getStallTierForHut(world, hutIdx) {
  return getHouseStage(getHutLevel(world, hutIdx)).stallTier;
}

export function getStallTierAt(world, stallIdx) {
  if (!world || !Array.isArray(world.lots) || stallIdx < 0) return 0;
  const sx = stallIdx % world.size;
  const sy = (stallIdx / world.size) | 0;
  for (let i = 0; i < world.lots.length; i++) {
    const lot = world.lots[i];
    if (!lot || lot.hutIdx < 0 || !Array.isArray(lot.modules)) continue;
    for (let m = 0; m < lot.modules.length; m++) {
      const mod = lot.modules[m];
      if (sx >= mod.x && sx < mod.x + 9 && sy >= mod.y && sy < mod.y + 9) {
        return getStallTierForHut(world, lot.hutIdx);
      }
    }
  }
  return 0;
}

export function formatUpgradeCost(cost) {
  if (!cost) return '';
  const parts = [];
  if (cost.wood) parts.push(`${cost.wood} 🪵`);
  if (cost.straw) parts.push(`${cost.straw} 🌾`);
  if (cost.stone) parts.push(`${cost.stone} 🪨`);
  if (cost.bucketWater) parts.push(`${cost.bucketWater} 💧`);
  return parts.join('  ');
}

export function canRequestHutUpgrade(world, hutIdx) {
  if (!world || hutIdx < 0 || !world.struct || world.struct[hutIdx] !== STRUCT.HUT) {
    return { ok: false, reason: 'Não há casa neste local.' };
  }
  const active = getHutUpgrade(world, hutIdx);
  if (active) {
    return { ok: false, reason: 'Esta casa já está em obra.', active };
  }
  const curLevel = getHutLevel(world, hutIdx);
  if (curLevel >= MAX_HOUSE_LEVEL) {
    return { ok: false, reason: 'Casa já está no nível máximo!' };
  }
  const nextStage = HOUSE_STAGES[curLevel + 1];
  if (nextStage.requiresBuilder && !hasVillageBuilder(world)) {
    return {
      ok: false,
      reason: `Requer 1 Construtor na vila para ${nextStage.name}.`,
      nextStage,
      missingBuilder: true
    };
  }
  const cost = discountedCost(world, nextStage.cost || {});
  const missing = [];
  if ((world.wood || 0) < (cost.wood || 0)) missing.push(`${cost.wood} 🪵`);
  if ((world.straw || 0) < (cost.straw || 0)) missing.push(`${cost.straw} 🌾`);
  if ((world.stone || 0) < (cost.stone || 0)) missing.push(`${cost.stone} 🪨`);
  if ((world.bucketWater || 0) < (cost.bucketWater || 0)) missing.push(`${cost.bucketWater} 💧`);
  if (missing.length > 0) {
    return {
      ok: false,
      reason: `Faltam recursos: ${missing.join(', ')}`,
      nextStage,
      missingResources: missing
    };
  }
  return { ok: true, nextStage, cost };
}

export function requestHutUpgrade(world, hutIdx) {
  const check = canRequestHutUpgrade(world, hutIdx);
  if (!check.ok) return check;
  const { nextStage, cost } = check;
  if (cost.wood) world.wood = Math.max(0, (world.wood || 0) - cost.wood);
  if (cost.straw) world.straw = Math.max(0, (world.straw || 0) - cost.straw);
  if (cost.stone) world.stone = Math.max(0, (world.stone || 0) - cost.stone);
  if (cost.bucketWater) world.bucketWater = Math.max(0, (world.bucketWater || 0) - cost.bucketWater);

  if (!Array.isArray(world.hutUpgrades)) world.hutUpgrades = [];
  const upgrade = {
    hutIdx,
    targetLevel: nextStage.level,
    progress: 0,
    workNeeded: nextStage.workSeconds
  };
  world.hutUpgrades.push(upgrade);
  return {
    ok: true,
    upgrade,
    nextStage,
    message: `Obra iniciada: ${nextStage.icon} ${nextStage.name}!`
  };
}

export function advanceHutUpgrade(world, hutIdx, workDelta) {
  if (!world || !Array.isArray(world.hutUpgrades)) return null;
  const idx = world.hutUpgrades.findIndex((u) => u && u.hutIdx === hutIdx);
  if (idx < 0) return null;
  const upg = world.hutUpgrades[idx];
  upg.progress = Math.min(upg.workNeeded, (upg.progress || 0) + Math.max(0, workDelta));
  if (upg.progress >= upg.workNeeded) {
    if (!world.hutLevel) world.hutLevel = new Uint8Array(world.size * world.size);
    world.hutLevel[hutIdx] = upg.targetLevel;
    world.hutUpgrades.splice(idx, 1);
    const stage = getHouseStage(upg.targetLevel);
    return { completed: true, hutIdx, stage };
  }
  return { completed: false, hutIdx, progress: upg.progress, workNeeded: upg.workNeeded };
}

export function clearHutStateAt(world, hutIdx) {
  if (!world || hutIdx < 0) return;
  if (world.hutLevel) world.hutLevel[hutIdx] = 0;
  if (Array.isArray(world.hutUpgrades)) {
    world.hutUpgrades = world.hutUpgrades.filter((u) => u && u.hutIdx !== hutIdx);
  }
}
