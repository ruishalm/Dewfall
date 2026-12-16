/**
 * Player profession definitions, unlock checks, assignment, and cost discounts.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */

import { getBiosphereEra } from './flora.js';

export const PLAYER_PROFESSIONS = {
  botanist: {
    id: 'botanist',
    name: 'Botânico',
    icon: '🌿',
    perk: '+1 semente na colheita e +25% crescimento em solo úmido'
  },
  architect: {
    id: 'architect',
    name: 'Arquiteto',
    icon: '🏗️',
    perk: '-1 🪵/🪨 (mín. 1) em obras, pontes e melhorias de casa'
  },
  artisan: {
    id: 'artisan',
    name: 'Artesão',
    icon: '⚒️',
    perk: '+1 recurso extra ao coletar pedras, cactos, lenha e pedreira'
  },
  water_keeper: {
    id: 'water_keeper',
    name: 'Guardião das Águas',
    icon: '💧',
    perk: 'Balde 2× maior (12 usos) e +35% raio/umidade ao regar'
  }
};

export const PLAYER_PROFESSION_LIST = Object.values(PLAYER_PROFESSIONS);

export function getPlayerProfessionMeta(id) {
  return PLAYER_PROFESSIONS[id] || null;
}

export function isProfessionUnlocked(world) {
  if (!world) return false;
  if (world.playerProfession) return true;
  if (getBiosphereEra(world).era >= 2) return true;
  if ((world.day || 1) >= 2) return true;
  if (world.hutLevel && Array.prototype.some.call(world.hutLevel, (lv) => lv >= 1)) {
    return true;
  }
  return false;
}

export function setPlayerProfession(world, profId) {
  if (!world) {
    return { ok: false, reason: 'Mundo inválido' };
  }
  if (profId !== null && !PLAYER_PROFESSIONS[profId]) {
    return { ok: false, reason: 'Profissão inválida' };
  }

  world.playerProfession = profId;
  world.bucketMax = profId === 'water_keeper' ? 12 : 6;
  if (profId === 'water_keeper') {
    world.bucketWater = Math.min(world.bucketMax, (world.bucketWater || 0) + 2);
  } else {
    world.bucketWater = Math.min(world.bucketWater || 0, world.bucketMax);
  }

  return { ok: true, profession: getPlayerProfessionMeta(profId) };
}

export function discountedCost(world, baseCost) {
  if (!baseCost || typeof baseCost !== 'object') {
    return {};
  }
  const out = { ...baseCost };
  if (world?.playerProfession !== 'architect') {
    return out;
  }
  for (const key of Object.keys(out)) {
    if (typeof out[key] === 'number' && out[key] > 1) {
      out[key] = Math.max(1, out[key] - 1);
    }
  }
  return out;
}
