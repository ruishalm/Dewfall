/**
 * Deterministic thermohydro simulation step, player tools, fire advection, and ecological collapse.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */

import {
  MAT,
  STRUCT,
  FLORA,
  ECOLOGY_CONFIG,
  getSoilRetention,
  getPlantMaxHp,
  getPlantRadius,
  getPlantNetworkWeight,
  computeWaterTableH,
  recomputeCoverFields,
  recomputeStats
} from './world.js';
import { sampleWind, hash2i } from './rng.js';

const DIRS_4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1]
];

const DIRS_8 = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2]
];

function clearDormantSeed(world, idx) {
  if (world.dormantSeed) world.dormantSeed[idx] = 0;
  if (world.dormantTimer) world.dormantTimer[idx] = 0;
}

function hasTreeMatching(world, x, y, radius, excludeIdx, adultOnly) {
  const { size, flora, plantStage } = world;
  if (!flora || radius <= 0) return false;
  if (adultOnly && !plantStage) return false;
  const rInt = Math.ceil(radius);
  const r2 = radius * radius;
  for (let oy = -rInt; oy <= rInt; oy++) {
    const ny = y + oy;
    if (ny < 0 || ny >= size) continue;
    const row = ny * size;
    for (let ox = -rInt; ox <= rInt; ox++) {
      if (ox * ox + oy * oy >= r2) continue;
      const nx = x + ox;
      if (nx < 0 || nx >= size) continue;
      const ni = row + nx;
      if (ni === excludeIdx) continue;
      if (flora[ni] !== FLORA.TREE) continue;
      if (adultOnly && plantStage[ni] < 2) continue;
      return true;
    }
  }
  return false;
}

/**
 * Return true if any living FLORA.TREE exists within Euclidean distance `< radius` of (x, y),
 * optionally excluding cell index `excludeIdx`.
 * @param {object} world
 * @param {number} x
 * @param {number} y
 * @param {number} radius
 * @param {number} [excludeIdx=-1]
 * @returns {boolean}
 */
export function hasLivingTreeWithin(world, x, y, radius, excludeIdx = -1) {
  return hasTreeMatching(world, x, y, radius, excludeIdx, false);
}

function updateCellMaterial(mat, water, fertility, ash, moisture, i) {
  if (mat[i] === MAT.ROCK) return;

  if (water[i] > 0.12) {
    mat[i] = MAT.WATER;
  } else if (fertility[i] > 0.28 && moisture[i] > 0.12) {
    mat[i] = MAT.FERTILE;
  } else if (ash[i] > 0.18 && fertility[i] <= 0.28) {
    mat[i] = MAT.ASH;
  } else if (moisture[i] > 0.18) {
    mat[i] = MAT.WET_SAND;
  } else {
    mat[i] = MAT.SAND;
  }
}

function isSpongeCell(world, i) {
  const fl = world.flora ? world.flora[i] : FLORA.NONE;
  const hasLivingFlora = fl === FLORA.GRASS || fl === FLORA.BUSH || fl === FLORA.TREE;
  const rockSh = world._rockShelter ? world._rockShelter[i] : 0;
  const drySh = world._dryShelter ? world._dryShelter[i] : 0;
  const bioSh = world._bioShelter ? world._bioShelter[i] : 0;
  const bioWindbreak = Math.max(bioSh, world.windShelter[i] - rockSh - drySh);
  return (
    hasLivingFlora ||
    world.fertility[i] >= 0.15 ||
    world.shade[i] > 0.12 ||
    bioWindbreak > 0.12
  );
}

/**
 * Awaken the northern rocky spring basin once the aquifer and valley greenery are ready.
 * @param {object} world
 */
export function awakenSpring(world) {
  if (!world) return;
  const { size, springX, springY, hmap, water, moisture, veg, dryFuel, struct, fire, mat, fertility, ash } = world;
  const flora = world.flora;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot(x - springX, y - springY);
      if (r > 3.2) continue;
      const i = y * size + x;
      if (r <= 2.1) {
        mat[i] = MAT.WATER;
        hmap[i] = -1.1;
        water[i] = 1.35;
        moisture[i] = 1.0;
        if (flora) flora[i] = FLORA.NONE;
        if (world.plantAge) world.plantAge[i] = 0;
        clearDormantSeed(world, i);
        veg[i] = 0;
        dryFuel[i] = 0;
        struct[i] = STRUCT.NONE;
        fire[i] = 0;
      } else if (mat[i] !== MAT.ROCK) {
        // Preserve carved wadi bed heights (< 0.25) so the spring flows straight down the wadi
        moisture[i] = Math.max(moisture[i], 0.55);
        updateCellMaterial(mat, water, fertility, ash, moisture, i);
      }
    }
  }

  const aquiferMax = world.aquiferMax ?? 100;
  world.aquiferHp = Math.max(world.aquiferHp ?? 0, 80);
  world.aquiferRatio = aquiferMax > 0 ? Math.max(0, Math.min(1, world.aquiferHp / aquiferMax)) : 0;
  world.waterTableH = computeWaterTableH(world.aquiferRatio);
  world.springAwakened = true;
  world.springActive = true;
  world.lastEvent = 'spring_awakened';

  recomputeCoverFields(world);
  recomputeStats(world);
}

/**
 * Auto-refill the player's bucket when standing/acting near the Stone Well or any natural water cell.
 * @param {object} world
 * @param {number} gx
 * @param {number} gy
 * @returns {{ refilled: boolean, added: number }}
 */
export function tryAutoRefillAt(world, gx, gy) {
  if (!world || world.collapsed || world.bucketWater >= world.bucketMax) {
    return { refilled: false, added: 0 };
  }

  const x = Math.floor(gx);
  const y = Math.floor(gy);
  const { size, water, wellX, wellY } = world;
  const nearWell = Math.hypot(gx - wellX, gy - wellY) <= 2.6;

  let nearWater = false;
  let nearTrickle = false;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const nx = x + ox;
      const ny = y + oy;
      if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
      const ni = ny * size + nx;
      if (water[ni] > 0.10) {
        nearWater = true;
        if (Math.hypot(nx - wellX, ny - wellY) <= 2.6) {
          nearTrickle = true;
        }
      }
    }
  }

  if (!nearWell && !nearWater) {
    return { refilled: false, added: 0 };
  }
  if (!nearWater && nearWell && world.aquiferHp < 1) {
    return { refilled: false, added: 0 };
  }

  const added = world.bucketMax - world.bucketWater;
  world.bucketWater = world.bucketMax;
  if ((nearWell || nearTrickle) && world.aquiferHp >= 1) {
    world.aquiferHp = Math.max(0, world.aquiferHp - 0.35 * added);
  }
  return { refilled: true, added };
}

/**
 * Apply a player tool at grid coordinates (gx, gy).
 * @param {object} world
 * @param {string} tool
 * @param {number} gx
 * @param {number} gy
 * @returns {{ ok: boolean, action?: string, reason?: string, message: string }}
 */
export function applyTool(world, tool, gx, gy) {
  if (tool === 'dig' || tool === 'fill') {
    return {
      ok: false,
      reason: 'removed_tool',
      action: 'removed_tool',
      message: 'Escavação e aterramento manuais foram removidos.'
    };
  }

  const x = Math.floor(gx);
  const y = Math.floor(gy);
  const { size } = world;

  if (x < 0 || x >= size || y < 0 || y >= size) {
    return { ok: false, action: 'out_of_bounds', message: 'Fora dos limites do vale.' };
  }
  if (world.collapsed) {
    return { ok: false, action: 'collapsed', message: 'O vale colapsou.' };
  }

  const idx = y * size + x;
  const { hmap, water, moisture, fertility, ash, veg, dryFuel, fire, struct, mat } = world;
  const flora = world.flora;

  switch (tool) {
    case 'water': {
      const distWell = Math.hypot(x - world.wellX, y - world.wellY);
      const isWellTap = struct[idx] === STRUCT.WELL || distWell <= 1.5;
      const isWellTrickle = water[idx] > 0.10 && distWell <= 2.6;

      if (isWellTap || water[idx] > 0.10) {
        if (isWellTap && !isWellTrickle && water[idx] <= 0.10 && world.aquiferHp < 1) {
          return {
            ok: false,
            action: 'empty_aquifer',
            message: 'Poço sem pressão no aquífero! Aguarde recarga ou chuva.'
          };
        }
        const added = Math.max(0, world.bucketMax - world.bucketWater);
        world.bucketWater = world.bucketMax;
        if ((isWellTap || isWellTrickle) && world.aquiferHp >= 1) {
          world.aquiferHp = Math.max(0, world.aquiferHp - 0.35 * added);
          recomputeStats(world);
        }
        return {
          ok: true,
          action: 'refill',
          message: isWellTap ? 'Balde enchido no poço!' : 'Balde enchido na água natural!'
        };
      }
      if (world.bucketWater <= 0) {
        return { ok: false, action: 'empty_bucket', message: 'Balde vazio! Encha no poço ou em uma poça natural.' };
      }
      world.bucketWater -= 1;

      const { plantHp } = world;
      const applyPourToCell = (ti, amount, hpBoost) => {
        fire[ti] = 0;
        if (ash[ti] > 0.08) {
          const comp = Math.min(1, amount);
          fertility[ti] = Math.min(1, fertility[ti] + (ash[ti] * 0.9 + 0.35) * comp);
          ash[ti] = comp >= 1.0 ? 0 : Math.max(0, ash[ti] * (1 - comp));
        }
        moisture[ti] = Math.min(1, moisture[ti] + amount);
        if (plantHp && flora) {
          const tFl = flora[ti];
          if (tFl === FLORA.BUSH || tFl === FLORA.TREE) {
            const maxHp = getPlantMaxHp(tFl);
            plantHp[ti] = Math.min(maxHp * 1.72, (plantHp[ti] || 0) + hpBoost);
          }
        }
        updateCellMaterial(mat, water, fertility, ash, moisture, ti);
      };

      if (!(mat[idx] === MAT.ROCK && hmap[idx] > 2.2)) {
        applyPourToCell(idx, 1.0, 42);
      }

      const remainingPour = Math.max(0, ECOLOGY_CONFIG.WATER_POUR_AMOUNT - 1.0);
      const neighbors = [];
      let totalWeight = 0;

      for (let d = 0; d < 8; d++) {
        const ox = DIRS_8[d][0];
        const oy = DIRS_8[d][1];
        const tx = x + ox;
        const ty = y + oy;
        if (tx < 0 || tx >= size || ty < 0 || ty >= size) continue;
        const ti = ty * size + tx;
        if (mat[ti] === MAT.ROCK && hmap[ti] > 2.2) continue;

        const spatial = (Math.abs(ox) + Math.abs(oy) <= 1) ? 1.0 : 0.5;
        const ret = getSoilRetention(world, ti);
        const soilWeight = Math.max(0, ret + 2);
        const weight = spatial * soilWeight;
        if (weight > 0) {
          totalWeight += weight;
          neighbors.push({ ti, tx, ty, ox, oy, ret, weight });
        }
      }

      if (totalWeight > 0 && remainingPour > 0) {
        for (let k = 0; k < neighbors.length; k++) {
          const nb = neighbors[k];
          const share = (remainingPour * nb.weight) / totalWeight;
          applyPourToCell(nb.ti, share, 18 * share);

          if (nb.ret >= 1) {
            const tx2 = nb.tx + nb.ox;
            const ty2 = nb.ty + nb.oy;
            if (tx2 >= 0 && tx2 < size && ty2 >= 0 && ty2 < size) {
              const t2i = ty2 * size + tx2;
              if (!(mat[t2i] === MAT.ROCK && hmap[t2i] > 2.2)) {
                const trickle = 0.35 * share;
                applyPourToCell(t2i, trickle, 18 * trickle);
              }
            }
          }
        }
      }

      recomputeStats(world);
      return { ok: true, action: 'water', message: 'Solo regado e cinzas compostadas.' };
    }

    case 'seed': {
      const fl = flora ? flora[idx] : FLORA.NONE;
      const { plantHp, plantStage, plantFlags } = world;
      if ((fl === FLORA.BUSH || fl === FLORA.TREE) && plantFlags && (plantFlags[idx] & 4) !== 0) {
        const maxHp = getPlantMaxHp(fl);
        world.seeds += 2;
        if (plantHp) plantHp[idx] = maxHp * 0.92;
        plantFlags[idx] &= ~6;
        recomputeStats(world);
        return { ok: true, action: 'harvest_fruit', message: 'Frutos colhidos! +2 🌱' };
      }
      if ((fl === FLORA.BUSH || !flora) && veg[idx] >= 0.85) {
        veg[idx] = 0.20;
        if (plantStage) plantStage[idx] = 0;
        if (plantFlags) plantFlags[idx] &= ~6;
        if (plantHp) plantHp[idx] = Math.min(plantHp[idx] || 45, 45);
        if (world.plantAge) world.plantAge[idx] = 0;
        world.seeds += 2;
        world.wood += 1;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Colheita realizada! +2 sementes, +1 madeira.' };
      }
      if (struct[idx] === STRUCT.WELL || struct[idx] === STRUCT.HUT) {
        return { ok: false, action: 'blocked', message: 'Não é possível plantar sobre estruturas.' };
      }
      if (
        world.wellX !== undefined &&
        world.wellY !== undefined &&
        Math.hypot(x - world.wellX, y - world.wellY) <= ECOLOGY_CONFIG.WELL_KEEP_OUT_RADIUS
      ) {
        return { ok: false, action: 'well_clearing', message: 'Mantenha a clareira ao redor do poço livre!' };
      }
      if (mat[idx] === MAT.ROCK) {
        return { ok: false, action: 'blocked', message: 'Não é possível plantar em rocha.' };
      }
      if (water[idx] >= 0.25) {
        return { ok: false, action: 'flooded', message: 'Solo alagado demais para plantar.' };
      }
      if (fire[idx] > 0.01) {
        return { ok: false, action: 'burning', message: 'Apague o fogo antes de plantar.' };
      }
      if (moisture[idx] < 0.15) {
        return { ok: false, action: 'dry_soil', message: 'Solo seco demais! Irrigue antes de plantar.' };
      }
      if (world.seeds <= 0) {
        return { ok: false, action: 'no_seeds', message: 'Sem sementes disponíveis.' };
      }

      world.seeds -= 1;
      if (flora) flora[idx] = FLORA.BUSH;
      veg[idx] = 0.24;
      if (plantStage) plantStage[idx] = 0;
      if (plantFlags) plantFlags[idx] = 0;
      if (plantHp) plantHp[idx] = 45;
      if (world.plantAge) world.plantAge[idx] = 0;
      clearDormantSeed(world, idx);
      dryFuel[idx] = 0;
      recomputeCoverFields(world);
      recomputeStats(world);
      return { ok: true, action: 'seed', message: 'Arbusto plantado! (Quebra-vento baixo)' };
    }

    case 'tree': {
      const fl = flora ? flora[idx] : FLORA.NONE;
      const { plantHp, plantStage, plantFlags } = world;
      if ((fl === FLORA.BUSH || fl === FLORA.TREE) && plantFlags && (plantFlags[idx] & 4) !== 0) {
        const maxHp = getPlantMaxHp(fl);
        world.seeds += 2;
        if (plantHp) plantHp[idx] = maxHp * 0.92;
        plantFlags[idx] &= ~6;
        recomputeStats(world);
        return { ok: true, action: 'harvest_fruit', message: 'Frutos colhidos! +2 🌱' };
      }
      if (struct[idx] === STRUCT.WELL || struct[idx] === STRUCT.HUT) {
        return { ok: false, action: 'blocked', message: 'Não é possível plantar sobre estruturas.' };
      }
      if (
        world.wellX !== undefined &&
        world.wellY !== undefined &&
        Math.hypot(x - world.wellX, y - world.wellY) <= ECOLOGY_CONFIG.WELL_KEEP_OUT_RADIUS
      ) {
        return { ok: false, action: 'well_clearing', message: 'Mantenha a clareira ao redor do poço livre!' };
      }
      if (mat[idx] === MAT.ROCK) {
        return { ok: false, action: 'blocked', message: 'Não é possível plantar em rocha.' };
      }
      if (water[idx] >= 0.25) {
        return { ok: false, action: 'flooded', message: 'Solo alagado demais para plantar.' };
      }
      if (fire[idx] > 0.01) {
        return { ok: false, action: 'burning', message: 'Apague o fogo antes de plantar.' };
      }
      if (moisture[idx] < 0.15) {
        return { ok: false, action: 'dry_soil', message: 'Solo seco demais! Irrigue antes de plantar.' };
      }
      if (world.seeds <= 0) {
        return { ok: false, action: 'no_seeds', message: 'Sem sementes disponíveis.' };
      }
      if (hasLivingTreeWithin(world, x, y, ECOLOGY_CONFIG.TREE_NO_SPREAD_RADIUS)) {
        return {
          ok: false,
          action: 'too_close_tree',
          message: 'Muito perto de outra árvore! (Espaço mínimo: 4 tiles)'
        };
      }

      world.seeds -= 1;
      if (flora) flora[idx] = FLORA.TREE;
      veg[idx] = 0.22;
      if (plantStage) plantStage[idx] = 0;
      if (plantFlags) plantFlags[idx] = 0;
      if (plantHp) plantHp[idx] = 65;
      if (world.plantAge) world.plantAge[idx] = 0;
      clearDormantSeed(world, idx);
      dryFuel[idx] = 0;
      recomputeCoverFields(world);
      recomputeStats(world);
      return { ok: true, action: 'tree', message: 'Muda de árvore plantada! (Quebra-vento vivo)' };
    }

    case 'harvest': {
      if (struct[idx] === STRUCT.WINDBREAK || struct[idx] === STRUCT.RUIN_FIRE) {
        struct[idx] = STRUCT.NONE;
        world.wood += 1;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Madeira recuperada! +1 🪵' };
      }
      if (struct[idx] === STRUCT.RUIN_HUT) {
        struct[idx] = STRUCT.NONE;
        world.stone += 2;
        world.wood += 1;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Ruína desmontada! +2 🪨 +1 🪵' };
      }

      const fl = flora ? flora[idx] : FLORA.NONE;
      const { plantHp, plantStage, plantFlags } = world;
      const stage = plantStage ? plantStage[idx] : 0;

      if ((fl === FLORA.BUSH || fl === FLORA.TREE) && plantFlags && (plantFlags[idx] & 4) !== 0) {
        const maxHp = getPlantMaxHp(fl);
        world.seeds += 2;
        if (plantHp) plantHp[idx] = maxHp * 0.92;
        plantFlags[idx] &= ~6;
        recomputeStats(world);
        return { ok: true, action: 'harvest_fruit', message: 'Frutos colhidos! +2 🌱' };
      }
      if (fl === FLORA.DRY_TREE) {
        flora[idx] = FLORA.NONE;
        veg[idx] = 0;
        dryFuel[idx] = 0;
        if (plantHp) plantHp[idx] = 0;
        if (plantStage) plantStage[idx] = 0;
        if (plantFlags) plantFlags[idx] = 0;
        if (world.plantAge) world.plantAge[idx] = 0;
        clearDormantSeed(world, idx);
        world.wood += 1;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Árvore seca removida! +1 🪵' };
      }
      if (fl === FLORA.DRY_BUSH) {
        flora[idx] = FLORA.NONE;
        veg[idx] = 0;
        dryFuel[idx] = 0;
        if (plantHp) plantHp[idx] = 0;
        if (plantStage) plantStage[idx] = 0;
        if (plantFlags) plantFlags[idx] = 0;
        if (world.plantAge) world.plantAge[idx] = 0;
        clearDormantSeed(world, idx);
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Arbusto seco removido.' };
      }
      if (fl === FLORA.TREE) {
        if (stage >= 2 || veg[idx] >= 0.78) {
          flora[idx] = FLORA.STUMP;
          veg[idx] = 0.15;
          if (plantHp) plantHp[idx] = 0;
          if (plantStage) plantStage[idx] = 0;
          if (plantFlags) plantFlags[idx] = 0;
          if (world.plantAge) world.plantAge[idx] = 0;
          clearDormantSeed(world, idx);
          world.wood += 2;
          world.seeds += 1;
          recomputeCoverFields(world);
          recomputeStats(world);
          return { ok: true, action: 'harvest', message: 'Árvore derrubada! +2 🪵 +1 🌱' };
        }
        flora[idx] = FLORA.NONE;
        veg[idx] = 0;
        dryFuel[idx] = 0;
        if (plantHp) plantHp[idx] = 0;
        if (plantStage) plantStage[idx] = 0;
        if (plantFlags) plantFlags[idx] = 0;
        if (world.plantAge) world.plantAge[idx] = 0;
        clearDormantSeed(world, idx);
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Árvore jovem removida (só dá madeira adulta).' };
      }
      if (fl === FLORA.STUMP) {
        flora[idx] = FLORA.NONE;
        veg[idx] = 0;
        if (plantHp) plantHp[idx] = 0;
        if (plantStage) plantStage[idx] = 0;
        if (plantFlags) plantFlags[idx] = 0;
        if (world.plantAge) world.plantAge[idx] = 0;
        clearDormantSeed(world, idx);
        world.wood += 1;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Toco removido! +1 🪵' };
      }
      if (fl === FLORA.BUSH) {
        flora[idx] = FLORA.NONE;
        veg[idx] = 0;
        dryFuel[idx] = 0;
        if (plantHp) plantHp[idx] = 0;
        if (plantStage) plantStage[idx] = 0;
        if (plantFlags) plantFlags[idx] = 0;
        if (world.plantAge) world.plantAge[idx] = 0;
        clearDormantSeed(world, idx);
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Arbusto removido (frutificação dá mudas).' };
      }
      if (fl === FLORA.GRASS && veg[idx] >= 0.35) {
        veg[idx] = 0.12;
        world.seeds += 1;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Sementes de capim colhidas! +1 🌱' };
      }

      // Legacy veg fallback when flora tag is NONE or absent
      if (fl === FLORA.NONE) {
        if (veg[idx] >= 0.78) {
          veg[idx] = 0.22;
          world.wood += 3;
          world.seeds += 2;
          recomputeCoverFields(world);
          recomputeStats(world);
          return { ok: true, action: 'harvest', message: 'Árvore cortada! +3 🪵 +2 🌱' };
        }
        if (veg[idx] >= 0.45) {
          veg[idx] = 0.20;
          world.wood += 1;
          world.seeds += 2;
          recomputeCoverFields(world);
          recomputeStats(world);
          return { ok: true, action: 'harvest', message: 'Arbusto colhido! +1 🪵 +2 🌱' };
        }
        if (veg[idx] >= 0.22) {
          veg[idx] = 0.10;
          world.wood += 1;
          world.seeds += 1;
          recomputeCoverFields(world);
          recomputeStats(world);
          return { ok: true, action: 'harvest', message: 'Ramos colhidos! +1 🪵 +1 🌱' };
        }
      }

      if (mat[idx] === MAT.ROCK) {
        world.stone += 1;
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Pedra extraída da rocha! +1 🪨' };
      }
      return {
        ok: false,
        action: 'nothing_to_harvest',
        message: 'Mire em árvores, arbustos, ruínas ou rochas para coletar.'
      };
    }

    case 'windbreak': {
      if (world.wood < 1) {
        return { ok: false, action: 'no_wood', message: 'Madeira insuficiente (precisa 1).' };
      }
      if (struct[idx] === STRUCT.WELL || mat[idx] === MAT.ROCK || water[idx] >= 0.2) {
        return { ok: false, action: 'blocked', message: 'Terreno impróprio para quebra-vento.' };
      }
      world.wood -= 1;
      struct[idx] = STRUCT.WINDBREAK;
      fire[idx] = 0;
      clearDormantSeed(world, idx);
      recomputeCoverFields(world);
      recomputeStats(world);
      return { ok: true, action: 'windbreak', message: 'Quebra-vento erguido!' };
    }

    case 'campfire': {
      if (struct[idx] === STRUCT.CAMPFIRE) {
        if (world.stone < 1) {
          return { ok: false, action: 'no_stone', message: 'Pedra insuficiente para cercar a fogueira (precisa 1).' };
        }
        world.stone -= 1;
        struct[idx] = STRUCT.CAMPFIRE_RINGED;
        recomputeStats(world);
        return { ok: true, action: 'ring_campfire', message: 'Fogueira cercada com pedras! (Sem faíscas)' };
      }
      if (struct[idx] === STRUCT.CAMPFIRE_RINGED) {
        return { ok: false, action: 'already_ringed', message: 'Fogueira já está cercada com pedras.' };
      }
      if (world.wood < 2) {
        return { ok: false, action: 'no_wood', message: 'Madeira insuficiente (precisa 2).' };
      }
      if (struct[idx] === STRUCT.WELL || struct[idx] === STRUCT.HUT || mat[idx] === MAT.ROCK || water[idx] >= 0.15) {
        return { ok: false, action: 'blocked', message: 'Terreno impróprio para fogueira.' };
      }
      world.wood -= 2;
      struct[idx] = STRUCT.CAMPFIRE;
      veg[idx] = 0;
      if (flora) flora[idx] = FLORA.NONE;
      if (world.plantAge) world.plantAge[idx] = 0;
      clearDormantSeed(world, idx);
      dryFuel[idx] = 0;
      recomputeCoverFields(world);
      recomputeStats(world);
      return { ok: true, action: 'campfire', message: 'Fogueira montada! Reaplique com 1 pedra para cercá-la.' };
    }

    case 'hut': {
      if (world.wood < 3) {
        return { ok: false, action: 'no_wood', message: 'Madeira insuficiente (precisa 3).' };
      }
      if (struct[idx] === STRUCT.WELL || mat[idx] === MAT.ROCK || water[idx] >= 0.15) {
        return { ok: false, action: 'blocked', message: 'Terreno impróprio para cabana.' };
      }
      world.wood -= 3;
      struct[idx] = STRUCT.HUT;
      veg[idx] = 0;
      if (flora) flora[idx] = FLORA.NONE;
      if (world.plantAge) world.plantAge[idx] = 0;
      clearDormantSeed(world, idx);
      dryFuel[idx] = 0;
      fire[idx] = 0;
      recomputeCoverFields(world);
      recomputeStats(world);
      return { ok: true, action: 'hut', message: 'Cabana construída!' };
    }

    default:
      return { ok: false, action: 'unknown', message: `Ferramenta desconhecida: ${tool}` };
  }
}

/**
 * Ignite dry fuel or a flammable structure at (gx, gy).
 * @param {object} world
 * @param {number} gx
 * @param {number} gy
 * @param {number} [intensity=0.85]
 * @returns {boolean}
 */
export function igniteCell(world, gx, gy, intensity = 0.85) {
  const x = Math.floor(gx);
  const y = Math.floor(gy);
  const { size } = world;
  if (x < 0 || x >= size || y < 0 || y >= size) return false;
  if (world.collapsed) return false;

  const idx = y * size + x;
  const { water, moisture, mat, dryFuel, struct, veg, fire } = world;
  if (mat[idx] === MAT.ROCK || mat[idx] === MAT.WATER) return false;
  if (water[idx] > 0.08 || moisture[idx] > 0.35) return false;

  const flammable =
    dryFuel[idx] > 0.05 ||
    struct[idx] === STRUCT.HUT ||
    struct[idx] === STRUCT.WINDBREAK;

  if (flammable) {
    fire[idx] = Math.max(fire[idx], Math.min(1, intensity));
    recomputeStats(world);
    return true;
  }

  if (veg[idx] > 0.1 && moisture[idx] < 0.1) {
    dryFuel[idx] = Math.max(dryFuel[idx], veg[idx] * 0.5);
    veg[idx] *= 0.5;
    fire[idx] = Math.max(fire[idx], Math.min(1, intensity));
    recomputeStats(world);
    return true;
  }

  return false;
}

/**
 * Grant resources when a physical 3D prop (tree, bush, ruin, boulder) is chopped/crumbled in the world.
 * @param {object} world
 * @param {{ kind: string, gx?: number, gy?: number }} info
 * @returns {{ ok: boolean, action: string, message: string }}
 */
export function harvestNaturalProp(world, { kind, gx = 0, gy = 0 } = {}) {
  if (!world || world.collapsed) {
    return { ok: false, action: 'collapsed', message: '' };
  }
  const { size, veg, struct, flora } = world;
  const x = Math.max(0, Math.min(size - 1, Math.floor(gx)));
  const y = Math.max(0, Math.min(size - 1, Math.floor(gy)));
  const idx = y * size + x;

  if (kind === 'tree') {
    if (flora) flora[idx] = FLORA.STUMP;
    veg[idx] = 0.15;
    if (world.plantHp) world.plantHp[idx] = 0;
    if (world.plantStage) world.plantStage[idx] = 0;
    if (world.plantFlags) world.plantFlags[idx] = 0;
    if (world.plantAge) world.plantAge[idx] = 0;
    clearDormantSeed(world, idx);
    world.wood += 2;
    world.seeds += 1;
    recomputeCoverFields(world);
    recomputeStats(world);
    return { ok: true, action: 'harvest', message: 'Árvore derrubada! +2 🪵 +1 🌱' };
  }
  if (kind === 'stump') {
    if (flora) flora[idx] = FLORA.NONE;
    veg[idx] = 0;
    if (world.plantHp) world.plantHp[idx] = 0;
    if (world.plantStage) world.plantStage[idx] = 0;
    if (world.plantFlags) world.plantFlags[idx] = 0;
    if (world.plantAge) world.plantAge[idx] = 0;
    clearDormantSeed(world, idx);
    world.wood += 1;
    recomputeCoverFields(world);
    recomputeStats(world);
    return { ok: true, action: 'harvest', message: 'Toco removido! +1 🪵' };
  }
  if (kind === 'bush') {
    if (flora) flora[idx] = FLORA.NONE;
    veg[idx] = 0;
    if (world.dryFuel) world.dryFuel[idx] = 0;
    if (world.plantStage) world.plantStage[idx] = 0;
    if (world.plantFlags) world.plantFlags[idx] = 0;
    if (world.plantHp) world.plantHp[idx] = 0;
    if (world.plantAge) world.plantAge[idx] = 0;
    clearDormantSeed(world, idx);
    recomputeCoverFields(world);
    recomputeStats(world);
    return { ok: true, action: 'harvest', message: 'Arbusto removido (frutificação dá mudas).' };
  }
  if (kind === 'ruin') {
    struct[idx] = STRUCT.NONE;
    world.stone += 2;
    world.wood += 1;
    recomputeCoverFields(world);
    recomputeStats(world);
    return { ok: true, action: 'harvest', message: 'Ruína quebrada! +2 🪨 +1 🪵' };
  }
  if (kind === 'boulder') {
    world.stone += 2;
    recomputeStats(world);
    return { ok: true, action: 'harvest', message: 'Pedra coletada! +2 🪨' };
  }
  return { ok: false, action: 'unknown', message: '' };
}

/**
 * Mark the valley as ecologically collapsed.
 * @param {object} world
 * @param {string} [reason='O tempo reclama seus vestígios.']
 */
export function triggerCollapse(world, reason = 'O tempo reclama seus vestígios.') {
  world.collapsed = true;
  world.collapseReason = reason;
}

function resolveWeather(world) {
  if (world.weatherOverride) {
    return world.weatherOverride;
  }
  const cover = world.stats.greenRatio + world.stats.waterRatio;
  if (cover >= 0.45) {
    const cycle = Math.sin(world.simTime * 0.09 + world.seed * 0.013);
    return cycle > 0.25 ? 'rain' : 'dew';
  }
  if (cover >= 0.15) {
    return 'dew';
  }
  const gustWave = Math.sin(world.simTime * 0.07 + world.seed * 0.017);
  if (world.timeOfDay >= 11.5 && world.timeOfDay <= 17.5 && gustWave > 0.2) {
    return 'sandstorm';
  }
  return 'dry';
}

function updateWorldFacts(world) {
  const weatherLabels = {
    dry: 'Seco e Árido',
    sandstorm: 'Tempestade de Areia',
    dew: 'Brisa e Orvalho',
    rain: 'Chuva Leve'
  };
  const { stats, generation, day, weather, dewPulseActive } = world;
  const facts = [
    `Era ${generation} · Dia ${day}`,
    `Clima: ${weatherLabels[weather] || weather}`,
    `Cobertura verde: ${Math.round(stats.greenRatio * 100)}%`,
    `Umidade do vale: ${Math.round(stats.avgMoisture * 100)}%`
  ];
  if (stats.activeFires > 0) {
    facts.push(`Focos de fogo: ${stats.activeFires}`);
  } else if (dewPulseActive) {
    facts.push('Orvalho matinal ativo');
  } else if (stats.hutCount > 0) {
    facts.push(`Cabanas erguidas: ${stats.hutCount}`);
  }
  world.worldFacts = facts;
}

function stepWaterTable(world, dt) {
  const { size, springX, springY, wellX, wellY, hmap, water, mat, struct } = world;
  const aquiferMax = world.aquiferMax ?? 100;
  const aquiferRatio = aquiferMax > 0 ? Math.max(0, Math.min(1, (world.aquiferHp ?? 0) / aquiferMax)) : 0;
  world.aquiferRatio = aquiferRatio;
  const wt = computeWaterTableH(aquiferRatio);
  world.waterTableH = wt;

  const riseRate = Math.min(1, 1.45 * dt);
  const fallRate = Math.min(1, 0.70 * dt);

  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const i = row + x;
      if (mat[i] === MAT.ROCK || struct[i] === STRUCT.WELL) continue;

      const isWellTrickle =
        wellX !== undefined &&
        wellY !== undefined &&
        x === wellX + 1 &&
        y === wellY &&
        !world.springAwakened &&
        world.aquiferHp >= 3;
      const dxS = x - springX;
      const dyS = y - springY;
      const inSpringPool =
        world.springAwakened &&
        world.springActive &&
        (dxS * dxS + dyS * dyS <= 4.5);

      if (hmap[i] < wt) {
        const target = Math.min(0.85, (wt - hmap[i]) + 0.06);
        if (water[i] < target) {
          water[i] += (target - water[i]) * riseRate;
        } else if (water[i] > target && !inSpringPool) {
          water[i] += (target - water[i]) * fallRate;
        }
      } else if (water[i] > 0 && !isWellTrickle && !inSpringPool) {
        const bareHighSand = hmap[i] >= 0.05 && !isSpongeCell(world, i);
        const drain = bareHighSand
          ? Math.max(0.18, water[i] * 1.4) * dt
          : Math.max(0.06, water[i] * 0.65) * dt;
        water[i] = Math.max(0, water[i] - drain);
        if (water[i] < 0.0005) water[i] = 0;
      }
    }
  }
}

function stepWaterHydraulics(world, dt, weather) {
  const { size, springX, springY, wellX, wellY, hmap, water, mat, _waterDelta } = world;
  const n = size * size;

  stepWaterTable(world, dt);

  if (!world.springAwakened && world.aquiferHp >= 3 && wellX !== undefined && wellY !== undefined) {
    const tx = wellX + 1;
    const ty = wellY;
    if (tx >= 0 && tx < size && ty >= 0 && ty < size) {
      const ti = ty * size + tx;
      if (mat[ti] !== MAT.ROCK && water[ti] < 0.42) {
        water[ti] = Math.min(0.42, water[ti] + 0.25 * dt);
      }
    }
  }

  if (world.springAwakened && world.springActive) {
    const sIdx = springY * size + springX;
    if (hmap[sIdx] <= 0.25 && mat[sIdx] !== MAT.ROCK) {
      const pressure = Math.min(1.0, (world.aquiferHp ?? 0) / 35);
      const inflow = world.springFlowRate * pressure * dt * 0.25;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nx = springX + ox;
          const ny = springY + oy;
          if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
          const ni = ny * size + nx;
          if (mat[ni] === MAT.ROCK || hmap[ni] > 0.25) continue;
          const dist2 = ox * ox + oy * oy;
          if (dist2 <= 1 && water[ni] < 1.4) {
            water[ni] = Math.min(1.4, water[ni] + inflow * (dist2 === 0 ? 1.0 : 0.45));
          }
        }
      }
    }
  }

  if (weather === 'rain') {
    const rainWater = 0.011 * dt;
    for (let i = 0; i < n; i++) {
      if (mat[i] === MAT.ROCK) continue;
      // Hydrophobic desert sand does not accumulate standing flood water;
      // only deep wadi pool bottoms (<= -0.78) or living sponge cells catch minimal surface moisture.
      const isDeepPocket = hmap[i] <= -0.78;
      if (!isDeepPocket && !isSpongeCell(world, i)) continue;
      const cap = isDeepPocket ? 0.18 : 0.04;
      if (water[i] < cap) {
        water[i] = Math.min(cap, water[i] + rainWater);
      }
    }
  }

  _waterDelta.fill(0);
  const flowCoeff = Math.min(0.24, 0.22 * (dt / 0.1));

  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const i = row + x;
      const w = water[i];
      if (w <= 0.002) continue;

      const totalH = hmap[i] + w;
      let d0 = 0, d1 = 0, d2 = 0, d3 = 0;
      let outSum = 0;

      if (x + 1 < size) {
        const nb = i + 1;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2)) {
          const diff = totalH - (hmap[nb] + water[nb]);
          if (diff > 0.002) { d0 = diff * flowCoeff; outSum += d0; }
        }
      }
      if (x > 0) {
        const nb = i - 1;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2)) {
          const diff = totalH - (hmap[nb] + water[nb]);
          if (diff > 0.002) { d1 = diff * flowCoeff; outSum += d1; }
        }
      }
      if (y + 1 < size) {
        const nb = i + size;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2)) {
          const diff = totalH - (hmap[nb] + water[nb]);
          if (diff > 0.002) { d2 = diff * flowCoeff; outSum += d2; }
        }
      }
      if (y > 0) {
        const nb = i - size;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2)) {
          const diff = totalH - (hmap[nb] + water[nb]);
          if (diff > 0.002) { d3 = diff * flowCoeff; outSum += d3; }
        }
      }

      if (outSum > 0) {
        const maxOut = w * 0.85;
        const scale = outSum > maxOut ? maxOut / outSum : 1;
        _waterDelta[i] -= outSum * scale;
        if (d0 > 0) _waterDelta[i + 1] += d0 * scale;
        if (d1 > 0) _waterDelta[i - 1] += d1 * scale;
        if (d2 > 0) _waterDelta[i + size] += d2 * scale;
        if (d3 > 0) _waterDelta[i - size] += d3 * scale;
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const nw = water[i] + _waterDelta[i];
    water[i] = nw < 0.0005 ? 0 : nw;
  }

  if (world.outflowMask) {
    const om = world.outflowMask;
    for (let i = 0; i < n; i++) {
      if (om[i] === 1 && water[i] > 0) {
        water[i] = Math.max(0, water[i] - Math.max(0.20, water[i] * 1.6) * dt);
      }
    }
  }
}

function stepMoistureDiffusion(world, dt) {
  const { size, hmap, water, moisture, mat, _moistDelta } = world;
  const n = size * size;
  _moistDelta.fill(0);
  const waterDiffRate = Math.min(0.28, 0.95 * dt);
  const soilDiffRate = Math.min(0.05, 0.10 * dt);

  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const i = row + x;
      if (mat[i] === MAT.ROCK && hmap[i] > 2.2) continue;

      const hasWater = water[i] > 0.08;
      if (hasWater) {
        moisture[i] = Math.max(moisture[i], Math.min(1, 0.72 + water[i] * 0.35));
      }

      const mi = moisture[i];
      if (mi <= 0.02) continue;

      const rate = hasWater ? waterDiffRate : soilDiffRate;

      if (x + 1 < size) {
        const nb = i + 1;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2) && mi > moisture[nb]) {
          const flux = (mi - moisture[nb]) * rate;
          _moistDelta[nb] += flux;
          if (!hasWater) _moistDelta[i] -= flux * 0.25;
        }
      }
      if (x > 0) {
        const nb = i - 1;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2) && mi > moisture[nb]) {
          const flux = (mi - moisture[nb]) * rate;
          _moistDelta[nb] += flux;
          if (!hasWater) _moistDelta[i] -= flux * 0.25;
        }
      }
      if (y + 1 < size) {
        const nb = i + size;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2) && mi > moisture[nb]) {
          const flux = (mi - moisture[nb]) * rate;
          _moistDelta[nb] += flux;
          if (!hasWater) _moistDelta[i] -= flux * 0.25;
        }
      }
      if (y > 0) {
        const nb = i - size;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2) && mi > moisture[nb]) {
          const flux = (mi - moisture[nb]) * rate;
          _moistDelta[nb] += flux;
          if (!hasWater) _moistDelta[i] -= flux * 0.25;
        }
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const d = _moistDelta[i];
    if (d !== 0) {
      const m = moisture[i] + d;
      moisture[i] = m < 0 ? 0 : m > 1 ? 1 : m;
    }
  }
}

function hasNeighborWater(water, size, x, y) {
  for (let oy = -1; oy <= 1; oy++) {
    const ny = y + oy;
    if (ny < 0 || ny >= size) continue;
    const row = ny * size;
    for (let ox = -1; ox <= 1; ox++) {
      const nx = x + ox;
      if (nx < 0 || nx >= size) continue;
      if (water[row + nx] > 0.10) return true;
    }
  }
  return false;
}

const BUSH_SUCCESSOR_ANGLE_OFFSETS = [
  0,
  Math.PI * 0.25,
  -Math.PI * 0.25,
  Math.PI * 0.5,
  -Math.PI * 0.5,
  Math.PI * 0.75,
  -Math.PI * 0.75,
  Math.PI
];

/**
 * Check whether natural flora (TREE or BUSH) can sprout at (tx, ty),
 * enforcing terrain, pathMask trails, well/hut clearing keep-out, and crown shyness radii.
 * @param {object} world
 * @param {number} tx
 * @param {number} ty
 * @param {number} fl
 * @returns {boolean}
 */
export function canNaturallySproutAt(world, tx, ty, fl) {
  const { size, mat, water, fire, struct, flora, pathMask } = world;
  const x = Math.floor(tx);
  const y = Math.floor(ty);
  if (x < 0 || x >= size || y < 0 || y >= size) return false;

  const ni = y * size + x;
  if (mat[ni] === MAT.ROCK) return false;
  if (water[ni] >= 0.18) return false;
  if (fire[ni] > 0.01) return false;
  if (struct[ni] !== STRUCT.NONE) return false;

  const targetFl = flora ? flora[ni] : FLORA.NONE;
  if (targetFl !== FLORA.NONE && targetFl !== FLORA.GRASS) return false;
  if (pathMask && pathMask[ni] === 1) return false;

  const keepOutR = ECOLOGY_CONFIG.CLEARING_KEEP_OUT_RADIUS;
  const wellKeepOutR = ECOLOGY_CONFIG.WELL_KEEP_OUT_RADIUS || keepOutR;
  if (world.wellX !== undefined && world.wellY !== undefined) {
    if (Math.hypot(x - world.wellX, y - world.wellY) <= wellKeepOutR) return false;
  }
  const hutCells = world._hutCells;
  if (hutCells && hutCells.length > 0) {
    for (let k = 0; k < hutCells.length; k++) {
      const h = hutCells[k];
      if (Math.hypot(x - h.x, y - h.y) <= keepOutR) return false;
    }
  }

  if (flora && (fl === FLORA.TREE || fl === FLORA.BUSH)) {
    const noSpreadR = fl === FLORA.TREE
      ? ECOLOGY_CONFIG.TREE_NO_SPREAD_RADIUS
      : ECOLOGY_CONFIG.BUSH_NO_SPREAD_RADIUS;
    const rInt = Math.ceil(noSpreadR);
    const r2 = noSpreadR * noSpreadR;
    for (let oy = -rInt; oy <= rInt; oy++) {
      const ny = y + oy;
      if (ny < 0 || ny >= size) continue;
      const row = ny * size;
      for (let ox = -rInt; ox <= rInt; ox++) {
        if (ox * ox + oy * oy >= r2) continue;
        const nx = x + ox;
        if (nx < 0 || nx >= size) continue;
        if (flora[row + nx] === fl) return false;
      }
    }
  }

  return true;
}

/**
 * Count living flora cells of targetFlora within Euclidean radius of (x, y), excluding (x, y).
 * @param {object} world
 * @param {number} x
 * @param {number} y
 * @param {number} radius
 * @param {number} targetFlora
 * @returns {number}
 */
export function countNearbyLivingFlora(world, x, y, radius, targetFlora) {
  const { size, flora } = world;
  if (!flora || radius <= 0) return 0;
  const rInt = Math.ceil(radius);
  const r2 = radius * radius;
  let count = 0;
  for (let oy = -rInt; oy <= rInt; oy++) {
    const ny = y + oy;
    if (ny < 0 || ny >= size) continue;
    const row = ny * size;
    for (let ox = -rInt; ox <= rInt; ox++) {
      if (ox === 0 && oy === 0) continue;
      if (ox * ox + oy * oy > r2) continue;
      const nx = x + ox;
      if (nx < 0 || nx >= size) continue;
      if (flora[row + nx] === targetFlora) {
        count++;
      }
    }
  }
  return count;
}

function findOverflowDispersalTarget(world, x, y, fl, minStep, maxStep) {
  const { size, flora, struct, moisture } = world;
  const wx = Math.cos(world.windAngle);
  const wy = Math.sin(world.windAngle);
  let landIdx = -1;
  let capturedByBarrier = false;
  let fallbackIdx = -1;

  for (let step = minStep; step <= maxStep; step++) {
    const tx = Math.round(x + wx * step);
    const ty = Math.round(y + wy * step);
    if (tx < 0 || tx >= size || ty < 0 || ty >= size) break;
    if (!canNaturallySproutAt(world, tx, ty, fl)) continue;

    const ti = ty * size + tx;
    let hasBarrier = false;
    for (let boy = -1; boy <= 1 && !hasBarrier; boy++) {
      const by = ty + boy;
      if (by < 0 || by >= size) continue;
      for (let box = -1; box <= 1; box++) {
        if (box === 0 && boy === 0) continue;
        const bx = tx + box;
        if (bx < 0 || bx >= size) continue;
        const bi = by * size + bx;
        const bFl = flora[bi];
        const bSt = struct[bi];
        if (
          bFl === FLORA.DRY_BUSH ||
          bFl === FLORA.DRY_TREE ||
          bFl === FLORA.BUSH ||
          bFl === FLORA.TREE ||
          bSt === STRUCT.HUT
        ) {
          hasBarrier = true;
          break;
        }
      }
    }

    if (hasBarrier) {
      landIdx = ti;
      capturedByBarrier = true;
      break;
    }
    const tSoil = getSoilRetention(world, ti);
    if (tSoil >= -1 || moisture[ti] >= 0.12) {
      fallbackIdx = ti;
    }
  }

  if (landIdx < 0 && fallbackIdx >= 0) {
    landIdx = fallbackIdx;
  }
  if (landIdx < 0) return -1;

  const lSoil = getSoilRetention(world, landIdx);
  if (capturedByBarrier || lSoil >= -1 || moisture[landIdx] >= 0.12) {
    return landIdx;
  }
  return -1;
}

function findBushSuccessorTarget(world, x, y) {
  const { size, windAngle } = world;
  for (let a = 0; a < BUSH_SUCCESSOR_ANGLE_OFFSETS.length; a++) {
    const angle = windAngle + BUSH_SUCCESSOR_ANGLE_OFFSETS[a];
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    for (let dist = 3; dist <= 5; dist++) {
      const nx = Math.round(x + ux * dist);
      const ny = Math.round(y + uy * dist);
      if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
      if (canNaturallySproutAt(world, nx, ny, FLORA.BUSH)) {
        return ny * size + nx;
      }
    }
  }
  return -1;
}

function stepEvapAndGrowth(world, dt, weather, isDawnDew, batchRest) {
  const {
    size, seed, springX, springY,
    hmap, baseHmap, water, moisture, fertility, ash, veg, dryFuel, fire,
    shade, windShelter, struct, mat
  } = world;
  const flora = world.flora;

  const windStride = 4;
  const gw = Math.ceil(size / windStride) + 1;
  if (!world._windSpeedGrid || world._windSpeedGrid.length !== gw * gw) {
    world._windSpeedGrid = new Float32Array(gw * gw);
  }
  const windGrid = world._windSpeedGrid;
  if (!batchRest || (world._stepCount & 3) === 0) {
    for (let gy = 0; gy < gw; gy++) {
      const wy = gy * windStride;
      for (let gx = 0; gx < gw; gx++) {
        windGrid[gy * gw + gx] = sampleWind(gx * windStride, wy, world.simTime, world.windAngle, world.windStrength).speed;
      }
    }
  }

  const sunPhase = (world.timeOfDay - 6.0) / 14.0;
  const sunFactor = (sunPhase > 0 && sunPhase < 1) ? Math.sin(sunPhase * Math.PI) : 0.04;
  const sandstormMul = weather === 'sandstorm' ? 1.55 : (weather === 'rain' ? 0.15 : 1.0);
  const dewRegimeMul = weather === 'dew' ? 1.45 : 1.0;
  const isNightFrost = (world.timeOfDay >= 21.0 || world.timeOfDay < 5.0) && weather !== 'rain';
  const timeBucket = Math.floor(world.simTime * 2);

  let coverDirty = false;
  let needFirePass = false;
  let spongeRecharge = 0;
  const wt = world.waterTableH ?? computeWaterTableH(world.aquiferRatio ?? 0.3);

  const campfireCells = world._campfireCells || [];
  const hutCells = world._hutCells || [];
  const { plantHp, plantStage, plantFlags, plantAge, networkScore } = world;

  // Campfire ash aura: gently deposits ash up to 0.30 on bare sand within radius 2.2
  for (let c = 0; c < campfireCells.length; c++) {
    const cf = campfireCells[c];
    for (let oy = -2; oy <= 2; oy++) {
      for (let ox = -2; ox <= 2; ox++) {
        if (ox * ox + oy * oy > 2.2 * 2.2) continue;
        const nx = cf.x + ox;
        const ny = cf.y + oy;
        if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
        const ni = ny * size + nx;
        if ((mat[ni] === MAT.SAND || mat[ni] === MAT.ASH) && struct[ni] === STRUCT.NONE && ash[ni] < 0.30) {
          ash[ni] = Math.min(0.30, ash[ni] + 0.008 * dt);
        }
      }
    }
  }

  for (let y = 0; y < size; y++) {
    const row = y * size;
    const wyCell = (y >> 2) * gw;
    for (let x = 0; x < size; x++) {
      const i = row + x;
      if (mat[i] === MAT.ROCK && hmap[i] > 2.2) continue;
      if (fire[i] > 0.05 || struct[i] === STRUCT.CAMPFIRE || ash[i] > 0.005) {
        needFirePass = true;
      }

      const fl = flora ? flora[i] : FLORA.NONE;
      const localWindSpeed = windGrid[wyCell + (x >> 2)];
      const shelterMul = (1 - 0.65 * shade[i]) * (1 - 0.60 * windShelter[i]);
      const sponge = isSpongeCell(world, i);

      // Organic sponge reduces evaporation up to 45% on rooted/fertile soil
      const hasRoots = fl > 0 && veg[i] > 0.05;
      const spongeBonus = Math.min(
        0.45,
        (hasRoots ? 0.28 + 0.17 * veg[i] : 0) + (fertility[i] > 0.25 ? 0.18 * fertility[i] : 0)
      );
      const spongeMul = 1 - spongeBonus;

      if (weather === 'rain') {
        fire[i] = Math.max(0, fire[i] - 2.5 * dt);
        if (sponge) {
          moisture[i] = Math.min(1, moisture[i] + 0.32 * dt);
          if (fl === FLORA.TREE) {
            spongeRecharge += 0.075;
          } else if (fl === FLORA.BUSH) {
            spongeRecharge += 0.050;
          } else if (fl === FLORA.GRASS) {
            spongeRecharge += 0.032;
          } else {
            spongeRecharge += 0.025;
          }
        } else if (hmap[i] <= -0.78) {
          moisture[i] = Math.min(0.65, moisture[i] + 0.18 * dt);
          spongeRecharge += 0.001;
        } else {
          // Dead hydrophobic desert sand: lightly moistens surface, zero aquifer recharge
          moisture[i] = Math.min(0.45, moisture[i] + 0.14 * dt);
        }
      }

      if (isDawnDew && (shade[i] > 0 || windShelter[i] > 0.2)) {
        const dewBoost = (0.045 + 0.045 * shade[i] + 0.035 * windShelter[i]) * dewRegimeMul * dt;
        moisture[i] = Math.min(1, moisture[i] + dewBoost);
      } else if (weather === 'dew' && (shade[i] > 0.1 || veg[i] > 0.25)) {
        moisture[i] = Math.min(1, moisture[i] + 0.01 * dt);
      }

      const dxS = x - springX;
      const dyS = y - springY;
      const inSpringPool = world.springAwakened && world.springActive && dxS * dxS + dyS * dyS <= 2.25;

      // Perched surface water above the water table infiltrates into moisture and recharges sponge soil
      if (water[i] > 0.005 && !inSpringPool && hmap[i] >= wt) {
        const isSwale = hmap[i] < baseHmap[i] - 0.12;
        if (isSwale || sponge) {
          const absorbed = Math.min(water[i], 0.012 * dt);
          if (absorbed > 0) {
            water[i] -= absorbed;
            moisture[i] = Math.min(1, moisture[i] + absorbed * 1.6);
            spongeRecharge += (absorbed / dt) * (sponge ? 1.5 : 0.8);
          }
        } else {
          const absorbed = Math.min(water[i], 0.025 * dt);
          if (absorbed > 0) {
            water[i] -= absorbed;
            moisture[i] = Math.min(1, moisture[i] + absorbed * 0.9);
          }
        }
      }

      const evapRate = (0.004 + 0.015 * sunFactor + 0.014 * localWindSpeed) * shelterMul * spongeMul * sandstormMul;
      if (water[i] > 0 && !inSpringPool) {
        water[i] = Math.max(0, water[i] - evapRate * 0.25 * dt);
      }
      if (water[i] <= 0.08) {
        let mLoss = evapRate * dt;
        if (weather === 'sandstorm') {
          mLoss += 0.008 * (1 - windShelter[i]) * dt;
        }
        moisture[i] = Math.max(0, moisture[i] - mLoss);
      }

      if (fl === FLORA.STUMP) {
        if (moisture[i] >= 0.35 && fire[i] <= 0.01) {
          veg[i] = Math.min(0.28, veg[i] + 0.015 * dt);
          if (veg[i] >= 0.28) {
            flora[i] = FLORA.TREE;
            if (plantStage) plantStage[i] = 0;
            if (plantFlags) plantFlags[i] = 1;
            if (plantHp) plantHp[i] = 35;
            if (plantAge) plantAge[i] = 0;
            clearDormantSeed(world, i);
            coverDirty = true;
          }
        }
      } else if (fl === FLORA.DRY_BUSH || fl === FLORA.DRY_TREE) {
        if (plantAge) {
          plantAge[i] += dt * (weather === 'sandstorm' ? 2.5 : 1.0);
          if (fl === FLORA.DRY_BUSH && plantAge[i] >= ECOLOGY_CONFIG.DRY_BUSH_DECAY) {
            flora[i] = FLORA.NONE;
            veg[i] = 0;
            dryFuel[i] = 0;
            if (plantHp) plantHp[i] = 0;
            if (plantStage) plantStage[i] = 0;
            if (plantFlags) plantFlags[i] = 0;
            plantAge[i] = 0;
            fertility[i] = Math.min(1, fertility[i] + 0.16);
            if (world.dormantSeed && world.dormantTimer) {
              world.dormantSeed[i] = FLORA.BUSH;
              world.dormantTimer[i] = ECOLOGY_CONFIG.DORMANT_SEED_LIFESPAN;
            }
            coverDirty = true;
          } else if (fl === FLORA.DRY_TREE && plantAge[i] >= ECOLOGY_CONFIG.DRY_TREE_DECAY) {
            flora[i] = FLORA.NONE;
            veg[i] = 0;
            dryFuel[i] = 0;
            if (plantHp) plantHp[i] = 0;
            if (plantStage) plantStage[i] = 0;
            if (plantFlags) plantFlags[i] = 0;
            plantAge[i] = 0;
            fertility[i] = Math.min(1, fertility[i] + 0.22);
            if (
              world.dormantSeed &&
              world.dormantTimer &&
              !hasTreeMatching(world, x, y, ECOLOGY_CONFIG.TREE_NO_SPREAD_RADIUS, i, false)
            ) {
              world.dormantSeed[i] = FLORA.TREE;
              world.dormantTimer[i] = ECOLOGY_CONFIG.DORMANT_SEED_LIFESPAN;
            }
            coverDirty = true;
          }
        }
      } else if ((fl === FLORA.BUSH || fl === FLORA.TREE) && plantHp && plantStage && plantFlags) {
        const maxHp = getPlantMaxHp(fl);
        let stage = plantStage[i];
        if (fl === FLORA.TREE) {
          let inferred = veg[i] >= 0.78 ? 2 : (veg[i] >= 0.42 ? 1 : 0);
          if (inferred >= 2 && stage < 2 && hasTreeMatching(world, x, y, ECOLOGY_CONFIG.TREE_NO_SPREAD_RADIUS, i, true)) {
            inferred = 1;
            // Slightly below 0.72 so Float32Array rounding stays <= 0.72
            veg[i] = Math.min(veg[i], 0.719999);
            coverDirty = true;
          }
          if (inferred > stage) {
            stage = inferred;
            plantStage[i] = stage;
            coverDirty = true;
          }
        } else if (fl === FLORA.BUSH && veg[i] >= 0.45 && stage < 1) {
          stage = 1;
          plantStage[i] = 1;
          coverDirty = true;
        }

        const radius = getPlantRadius(fl, stage);
        const soilScore = getSoilRetention(world, i);
        const netScore = (networkScore && networkScore[i]) || getPlantNetworkWeight(fl, stage);
        const netFactor = Math.min(1, netScore / ECOLOGY_CONFIG.GROVE_STABILITY_TARGET);

        // Check nearby water within searchR = Math.max(1.6, radius) (and up to 2.0 for frost shelter)
        const searchR = Math.max(1.6, radius);
        const scanR = Math.max(2.0, searchR);
        const scanRInt = Math.ceil(scanR);
        const scanR2 = scanR * scanR;
        let nearWaterDist = Infinity;
        for (let oy = -scanRInt; oy <= scanRInt; oy++) {
          const ny = y + oy;
          if (ny < 0 || ny >= size) continue;
          for (let ox = -scanRInt; ox <= scanRInt; ox++) {
            const d2 = ox * ox + oy * oy;
            if (d2 > scanR2) continue;
            const nx = x + ox;
            if (nx < 0 || nx >= size) continue;
            const ni = ny * size + nx;
            if (water[ni] > 0.10) {
              const dist = Math.sqrt(d2);
              if (dist < nearWaterDist) nearWaterDist = dist;
            }
          }
        }

        // Root water sampling and actual soil moisture consumption
        let availSum = 0;
        let maxAvail = 0;
        let sampleCount = 0;
        const consumeBase = 0.0028 * (1 - 0.65 * netFactor) * dt;
        const consumeRate = stage === 0 || radius <= 0
          ? consumeBase * 0.75
          : consumeBase / Math.max(1, radius * 1.75);

        if (stage === 0 || radius <= 0) {
          const avail = Math.min(1, moisture[i] + water[i] * 0.8);
          availSum = avail;
          maxAvail = avail;
          sampleCount = 1;
          const moistFloor = hasNeighborWater(water, size, x, y) ? 0.15 : 0;
          if (moisture[i] > moistFloor) {
            moisture[i] = Math.max(moistFloor, moisture[i] - consumeRate);
          }
        } else {
          const rInt = Math.ceil(radius);
          const r2 = radius * radius;
          for (let oy = -rInt; oy <= rInt; oy++) {
            const ny = y + oy;
            if (ny < 0 || ny >= size) continue;
            for (let ox = -rInt; ox <= rInt; ox++) {
              if (ox * ox + oy * oy > r2) continue;
              const nx = x + ox;
              if (nx < 0 || nx >= size) continue;
              const ni = ny * size + nx;
              if (mat[ni] === MAT.ROCK && hmap[ni] > 2.2) continue;
              const avail = Math.min(1, moisture[ni] + water[ni] * 0.8);
              availSum += avail;
              if (avail > maxAvail) maxAvail = avail;
              sampleCount++;
              const moistFloor = hasNeighborWater(water, size, nx, ny) ? 0.15 : 0;
              if (moisture[ni] > moistFloor) {
                moisture[ni] = Math.max(moistFloor, moisture[ni] - consumeRate);
              }
            }
          }
        }

        const avgAvail = sampleCount > 0 ? availSum / sampleCount : 0;
        let effectiveMoist = avgAvail * 0.65 + maxAvail * 0.35;
        let bankPull = 0;
        if (nearWaterDist <= 1.6) {
          bankPull = 1.55;
          effectiveMoist = Math.max(effectiveMoist, 0.72);
        }
        let soilRetentionMul =
          soilScore >= 2 ? 1.30 :
          soilScore === 1 ? 1.15 :
          soilScore === 0 ? 0.95 :
          soilScore === -1 ? 0.65 : 0.40;
        if (moisture[i] >= 0.45) {
          soilRetentionMul = Math.max(soilRetentionMul, 0.95);
        }
        const rootBase = fl === FLORA.TREE
          ? (stage >= 2 ? 3.2 : (stage === 1 ? 2.4 : 1.5))
          : (stage >= 1 ? 2.2 : 1.4);
        const netRootMul = 1.0 + 0.90 * netFactor;
        const rootPull = rootBase * effectiveMoist * soilRetentionMul * netRootMul;
        const canopyCondensation = 0.45 * netFactor * (stage >= 1 ? 1.0 : 0.4);

        const baseThirst = fl === FLORA.TREE
          ? (stage >= 2 ? 4.2 : (stage === 1 ? 3.2 : 2.2))
          : (stage >= 1 ? 2.6 : 1.8);
        const weatherThirstMul =
          weather === 'sandstorm' ? 1.35 :
          weather === 'rain' ? 0.10 :
          weather === 'dew' ? 0.55 : 1.0;
        const microRelief = 1 - 0.65 * netFactor;
        const thirst = baseThirst * weatherThirstMul * microRelief;

        let weatherRecharge = 0;
        if (weather === 'rain') {
          weatherRecharge = fl === FLORA.TREE ? 11.0 : 8.5;
        } else if (isDawnDew) {
          const coverBoost = 0.7 + 0.3 * Math.max(shade[i], windShelter[i]);
          weatherRecharge = (fl === FLORA.TREE ? 2.6 : 2.0) * coverBoost;
        } else if (weather === 'dew') {
          weatherRecharge = fl === FLORA.TREE ? 0.6 : 0.45;
        }

        let frostDrain = 0;
        if (isNightFrost && stage <= 1) {
          let warmed = nearWaterDist <= 2.0;
          if (!warmed) {
            for (let c = 0; c < campfireCells.length; c++) {
              const cf = campfireCells[c];
              if (Math.hypot(x - cf.x, y - cf.y) <= ECOLOGY_CONFIG.CAMPFIRE_WARMTH_RADIUS) {
                warmed = true;
                break;
              }
            }
          }
          if (!warmed) {
            for (let h = 0; h < hutCells.length; h++) {
              const ht = hutCells[h];
              if (Math.hypot(x - ht.x, y - ht.y) <= ECOLOGY_CONFIG.HUT_STABILIZE_RADIUS) {
                warmed = true;
                break;
              }
            }
          }
          if (!warmed) {
            frostDrain = 1.35;
          }
        }

        const fireDrain = fire[i] > 0.05 ? 18.0 : 0;
        const hpRate = rootPull + bankPull + canopyCondensation + weatherRecharge - thirst - frostDrain - fireDrain;
        let nextHp = plantHp[i] + hpRate * dt;
        if (hpRate > 0 && weather !== 'rain' && netScore < ECOLOGY_CONFIG.GROVE_STABILITY_TARGET) {
          nextHp = Math.min(nextHp, Math.max(plantHp[i], maxHp * 0.96));
        }
        let hp = Math.min(maxHp * 1.72, nextHp);
        plantHp[i] = hp;

        if (hp <= 0) {
          if (fl === FLORA.TREE) {
            if (stage >= 1 && (plantFlags[i] & 1) === 0) {
              plantStage[i] = 0;
              veg[i] = 0.22;
              plantFlags[i] = 1;
              plantHp[i] = 30;
              if (plantAge) plantAge[i] = 0;
              coverDirty = true;
            } else {
              flora[i] = FLORA.DRY_TREE;
              dryFuel[i] = 0.85;
              veg[i] = 0.35;
              plantHp[i] = 0;
              plantStage[i] = 0;
              plantFlags[i] = 0;
              if (plantAge) plantAge[i] = 0;
              coverDirty = true;
            }
          } else {
            flora[i] = FLORA.DRY_BUSH;
            dryFuel[i] = 0.75;
            veg[i] = 0.25;
            plantHp[i] = 0;
            plantStage[i] = 0;
            plantFlags[i] = 0;
            if (plantAge) plantAge[i] = 0;
            coverDirty = true;
          }
        } else {
          if (fl === FLORA.BUSH && stage >= 1 && plantAge) {
            plantAge[i] += dt;
            if (plantAge[i] >= ECOLOGY_CONFIG.BUSH_LIFESPAN) {
              if (hp >= 35 && fire[i] <= 0.01) {
                const succIdx = findBushSuccessorTarget(world, x, y);
                if (succIdx >= 0) {
                  flora[succIdx] = FLORA.BUSH;
                  plantStage[succIdx] = 0;
                  plantHp[succIdx] = 45;
                  veg[succIdx] = 0.24;
                  dryFuel[succIdx] = 0;
                  plantFlags[succIdx] = 0;
                  plantAge[succIdx] = 0;
                  clearDormantSeed(world, succIdx);
                  coverDirty = true;
                }
              }
              flora[i] = FLORA.DRY_BUSH;
              dryFuel[i] = 0.75;
              veg[i] = 0.25;
              plantHp[i] = 0;
              plantStage[i] = 0;
              plantFlags[i] = 0;
              plantAge[i] = 0;
              coverDirty = true;
              continue;
            }
          }

          if (fire[i] <= 0.01) {
            if (stage >= 1 && hp >= maxHp * 0.45) {
              const litterR = fl === FLORA.TREE ? 2 : 1;
              const litterR2 = litterR * litterR;
              for (let oy = -litterR; oy <= litterR; oy++) {
                const ny = y + oy;
                if (ny < 0 || ny >= size) continue;
                const nrow = ny * size;
                for (let ox = -litterR; ox <= litterR; ox++) {
                  if (ox * ox + oy * oy > litterR2) continue;
                  const nx = x + ox;
                  if (nx < 0 || nx >= size) continue;
                  const ni = nrow + nx;
                  if (
                    mat[ni] !== MAT.ROCK &&
                    (!world.pathMask || world.pathMask[ni] !== 1) &&
                    water[ni] < 0.18 &&
                    fertility[ni] < 0.36
                  ) {
                    fertility[ni] = Math.min(0.36, fertility[ni] + 0.004 * dt);
                  }
                }
              }
            }

            if (hp >= maxHp * 0.40) {
              const growRate = (1 + 1.5 * fertility[i]) * (0.5 + 0.5 * Math.max(moisture[i], hp / maxHp));
              const baseSpeed = fl === FLORA.TREE ? 0.0085 : 0.012;
              const prevV = veg[i];
              const growth = baseSpeed * growRate * dt;
              veg[i] = Math.min(1, prevV + growth);
              fertility[i] = Math.max(0, fertility[i] - growth * 0.08);

              if (fl === FLORA.BUSH && stage === 0 && veg[i] >= 0.45) {
                plantStage[i] = 1;
                stage = 1;
                coverDirty = true;
              } else if (fl === FLORA.TREE) {
                if (stage === 0 && veg[i] >= 0.42) {
                  plantStage[i] = 1;
                  stage = 1;
                  coverDirty = true;
                }
                if (stage === 1 && veg[i] >= 0.72) {
                  if (hasTreeMatching(world, x, y, ECOLOGY_CONFIG.TREE_NO_SPREAD_RADIUS, i, true)) {
                    veg[i] = Math.min(veg[i], 0.719999);
                  } else if (veg[i] >= 0.78) {
                    plantStage[i] = 2;
                    stage = 2;
                    coverDirty = true;
                  }
                }
              }
              if (
                (prevV < 0.35 && veg[i] >= 0.35) ||
                (prevV < 0.40 && veg[i] >= 0.40) ||
                (prevV < 0.75 && veg[i] >= 0.75)
              ) {
                coverDirty = true;
              }
            }

            // Adult overflow: blooming -> fruiting -> wind seed dispersal (with edge competition & crown shyness)
            const isAdult = (fl === FLORA.BUSH && stage >= 1) || (fl === FLORA.TREE && stage >= 2);
            if (isAdult) {
              const ratio = hp / maxHp;
              if (ratio >= 1.60) {
                const isTree = fl === FLORA.TREE;
                const checkR = isTree ? ECOLOGY_CONFIG.TREE_RADIUS : ECOLOGY_CONFIG.BUSH_RADIUS;
                const limit = isTree ? ECOLOGY_CONFIG.TREE_EDGE_NEIGHBOR_LIMIT : 3;
                if (countNearbyLivingFlora(world, x, y, checkR, fl) >= limit) {
                  plantHp[i] = Math.min(plantHp[i], maxHp * 1.45);
                  plantFlags[i] |= 6;
                } else {
                  const minStep = isTree ? 4 : 2;
                  const maxStep = isTree ? 7 : 5;
                  const landIdx = findOverflowDispersalTarget(world, x, y, fl, minStep, maxStep);
                  if (landIdx >= 0) {
                    flora[landIdx] = fl;
                    veg[landIdx] = 0.22;
                    dryFuel[landIdx] = 0;
                    plantStage[landIdx] = 0;
                    plantFlags[landIdx] = 0;
                    if (plantAge) plantAge[landIdx] = 0;
                    clearDormantSeed(world, landIdx);
                    plantHp[landIdx] = isTree ? 60 : 42;
                    plantHp[i] = maxHp * 0.95;
                    plantFlags[i] &= ~6;
                    coverDirty = true;
                  }
                }
              } else if (ratio >= 1.32) {
                plantFlags[i] |= 6;
              } else if (ratio >= 1.05) {
                plantFlags[i] = (plantFlags[i] | 2) & ~4;
              } else if (ratio < 0.92) {
                plantFlags[i] &= ~6;
              }
            }
          }
        }
      } else if (veg[i] > 0.01) {
        if (moisture[i] < 0.08 && veg[i] > 0.05) {
          const dryRate = 0.045 * (0.4 + 0.6 * sunFactor + 0.5 * localWindSpeed) * shelterMul * dt;
          const lost = Math.min(veg[i], dryRate);
          veg[i] -= lost;
          dryFuel[i] = Math.min(1, dryFuel[i] + lost * 0.95);
          if (veg[i] < 0.02) {
            veg[i] = 0;
            if (flora) flora[i] = FLORA.NONE;
            coverDirty = true;
          }
        } else if (fire[i] <= 0.01) {
          const growRate = (1 + 1.5 * fertility[i]) * (0.5 + 0.5 * moisture[i]);
          let baseSpeed = 0;
          if (fl === FLORA.GRASS && moisture[i] >= 0.14) {
            baseSpeed = 0.012;
          } else if (!flora && moisture[i] >= 0.20) {
            baseSpeed = 0.012;
          }

          if (baseSpeed > 0) {
            const prevV = veg[i];
            const growth = baseSpeed * growRate * dt;
            veg[i] = Math.min(1, prevV + growth);
            fertility[i] = Math.max(0, fertility[i] - growth * 0.08);
            if (
              (prevV < 0.35 && veg[i] >= 0.35) ||
              (prevV < 0.40 && veg[i] >= 0.40) ||
              (prevV < 0.75 && veg[i] >= 0.75)
            ) {
              coverDirty = true;
            }
          }

          if (veg[i] >= 0.90 && moisture[i] >= 0.20) {
            const h = hash2i(x, y, timeBucket + seed);
            if (h < 0.08 * dt) {
              const d = DIRS_4[((h * 1000) | 0) & 3];
              const nx = x + d[0];
              const ny = y + d[1];
              if (nx >= 0 && nx < size && ny >= 0 && ny < size) {
                const ni = ny * size + nx;
                if (
                  mat[ni] !== MAT.ROCK &&
                  water[ni] < 0.2 &&
                  veg[ni] < 0.02 &&
                  (!flora || flora[ni] === FLORA.NONE) &&
                  (!world.pathMask || world.pathMask[ni] !== 1) &&
                  !(
                    world.wellX !== undefined &&
                    world.wellY !== undefined &&
                    Math.hypot(nx - world.wellX, ny - world.wellY) <= 1.6
                  ) &&
                  moisture[ni] >= 0.22 &&
                  fire[ni] <= 0.01 &&
                  struct[ni] === STRUCT.NONE
                ) {
                  veg[ni] = 0.15;
                  if (flora) flora[ni] = FLORA.GRASS;
                }
              }
            } else if (h > 1 - 0.02 * dt && world.seeds < 50) {
              world.seeds += 1;
            }
          }
        }
      } else if (
        fl === FLORA.NONE &&
        world.dormantSeed &&
        world.dormantTimer &&
        world.dormantSeed[i] > 0 &&
        struct[i] === STRUCT.NONE &&
        (!world.pathMask || world.pathMask[i] !== 1) &&
        fire[i] <= 0.01 &&
        water[i] < 0.18 &&
        mat[i] !== MAT.ROCK
      ) {
        world.dormantTimer[i] -= dt;
        if (world.dormantTimer[i] <= 0) {
          clearDormantSeed(world, i);
        } else if (
          moisture[i] >= ECOLOGY_CONFIG.DORMANT_GERMINATE_MOISTURE &&
          !(
            world.wellX !== undefined &&
            world.wellY !== undefined &&
            Math.hypot(x - world.wellX, y - world.wellY) <= ECOLOGY_CONFIG.WELL_KEEP_OUT_RADIUS
          )
        ) {
          const seedType = world.dormantSeed[i];
          if (seedType === FLORA.BUSH) {
            flora[i] = FLORA.BUSH;
            veg[i] = 0.20;
            if (plantStage) plantStage[i] = 0;
            if (plantHp) plantHp[i] = 45;
            if (plantFlags) plantFlags[i] = 1;
            if (plantAge) plantAge[i] = 0;
            dryFuel[i] = 0;
            clearDormantSeed(world, i);
            coverDirty = true;
          } else if (seedType === FLORA.TREE) {
            if (!hasTreeMatching(world, x, y, ECOLOGY_CONFIG.TREE_NO_SPREAD_RADIUS, i, false)) {
              flora[i] = FLORA.TREE;
              veg[i] = 0.22;
              if (plantStage) plantStage[i] = 0;
              if (plantHp) plantHp[i] = 65;
              if (plantFlags) plantFlags[i] = 1;
              if (plantAge) plantAge[i] = 0;
              dryFuel[i] = 0;
              coverDirty = true;
            }
            clearDormantSeed(world, i);
          } else {
            clearDormantSeed(world, i);
          }
        }
      } else if (
        fl === FLORA.NONE &&
        veg[i] < 0.02 &&
        struct[i] === STRUCT.NONE &&
        (!world.pathMask || world.pathMask[i] !== 1) &&
        !(
          world.wellX !== undefined &&
          world.wellY !== undefined &&
          Math.hypot(x - world.wellX, y - world.wellY) <= 1.6
        ) &&
        water[i] < 0.18 &&
        fire[i] <= 0.01 &&
        dryFuel[i] < 0.15 &&
        moisture[i] >= 0.25 &&
        fertility[i] >= 0.18
      ) {
        const sproutChance = (0.06 + 0.18 * fertility[i]) * moisture[i] * dt;
        if (hash2i(x, y, timeBucket + seed + 313) < sproutChance) {
          if (flora) flora[i] = FLORA.GRASS;
          veg[i] = 0.16;
          dryFuel[i] = 0;
          coverDirty = true;
        }
      }
    }
  }

  return { coverDirty, needFirePass, spongeRecharge };
}

function stepFireAndAsh(world, dt) {
  const {
    size, seed, water, moisture, fertility, ash, veg, dryFuel, fire, struct, _fireDelta
  } = world;
  const n = size * size;
  const timeBucket = Math.floor(world.simTime * 2);
  let coverDirty = false;

  _fireDelta.fill(0);

  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const i = row + x;

      if (struct[i] === STRUCT.CAMPFIRE && world.windStrength >= 0.55) {
        const w = sampleWind(x, y, world.simTime, world.windAngle, world.windStrength);
        if (w.speed >= 0.50) {
          const wLen = Math.max(0.001, w.speed);
          for (let oy = -2; oy <= 2; oy++) {
            for (let ox = -2; ox <= 2; ox++) {
              if (ox === 0 && oy === 0) continue;
              const nx = x + ox;
              const ny = y + oy;
              if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
              const ni = ny * size + nx;
              if (water[ni] > 0.08 || moisture[ni] > 0.35 || dryFuel[ni] <= 0.25) continue;

              const dist = Math.hypot(ox, oy);
              const dot = (ox * w.wx + oy * w.wy) / (dist * wLen);
              if (dot > 0.35) {
                const sparkProb = (0.35 + 0.45 * dot) * dt / dist;
                if (hash2i(nx + timeBucket, ny - timeBucket, seed + 911) < sparkProb) {
                  _fireDelta[ni] = Math.max(_fireDelta[ni], 0.65);
                }
              }
            }
          }
        }
      }

      const f = fire[i];
      if (f > 0.05) {
        if (water[i] > 0.08 || moisture[i] > 0.45) {
          fire[i] = 0;
          continue;
        }
        clearDormantSeed(world, i);

        const w = sampleWind(x, y, world.simTime, world.windAngle, world.windStrength);
        const wLen = Math.max(0.001, w.speed);

        for (let d = 0; d < 8; d++) {
          const ox = DIRS_8[d][0];
          const oy = DIRS_8[d][1];
          const dist = DIRS_8[d][2];
          const nx = x + ox;
          const ny = y + oy;
          if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
          const ni = ny * size + nx;

          if (water[ni] > 0.08 || moisture[ni] > 0.35) continue;

          const flammable =
            dryFuel[ni] > 0.12 ||
            struct[ni] === STRUCT.HUT ||
            struct[ni] === STRUCT.WINDBREAK;
          if (!flammable) continue;

          const dot = (ox * w.wx + oy * w.wy) / (dist * wLen);
          const dirWeight = Math.max(0.05, dot);
          const heat = f * dirWeight * (0.45 + 0.95 * w.speed) * 0.85 * dt / dist;
          _fireDelta[ni] += heat;
        }

        const isFlammableStruct = struct[i] === STRUCT.HUT || struct[i] === STRUCT.WINDBREAK;
        if (isFlammableStruct) {
          fire[i] = Math.min(0.95, f + 0.45 * dt);
          ash[i] = Math.min(1, ash[i] + 0.35 * dt);
          if (ash[i] >= 0.55) {
            struct[i] = struct[i] === STRUCT.HUT ? STRUCT.RUIN_HUT : STRUCT.NONE;
            coverDirty = true;
          }
        } else if (dryFuel[i] > 0.01) {
          const burn = Math.min(dryFuel[i], 0.45 * dt);
          dryFuel[i] -= burn;
          ash[i] = Math.min(1, ash[i] + burn * 0.85);
          fire[i] = Math.min(1, f + burn * 0.35);
          if (dryFuel[i] < 0.01) dryFuel[i] = 0;
        } else {
          fire[i] = Math.max(0, f - 0.45 * dt);
        }

        if (veg[i] > 0.05) {
          const scorch = Math.min(veg[i], 0.3 * dt);
          veg[i] -= scorch;
          dryFuel[i] = Math.min(1, dryFuel[i] + scorch * 0.4);
          if (veg[i] < 0.02) {
            veg[i] = 0;
            if (world.flora) world.flora[i] = FLORA.NONE;
            if (world.plantHp) world.plantHp[i] = 0;
            if (world.plantStage) world.plantStage[i] = 0;
            if (world.plantFlags) world.plantFlags[i] = 0;
            if (world.plantAge) world.plantAge[i] = 0;
            coverDirty = true;
          }
        }
      }

      if (ash[i] > 0.005 && (water[i] > 0.05 || moisture[i] > 0.40)) {
        const conv = Math.min(ash[i], 0.25 * dt);
        ash[i] -= conv;
        if (ash[i] < 0.005) ash[i] = 0;
        fertility[i] = Math.min(1, fertility[i] + conv * 1.15);
      }
    }
  }

  for (let i = 0; i < n; i++) {
    if (_fireDelta[i] > 0 && water[i] <= 0.08 && moisture[i] <= 0.35) {
      fire[i] = Math.min(1, fire[i] + _fireDelta[i]);
    }
  }

  return coverDirty;
}

function stepAquifer(world, dt, weather, isDawnDew, spongeRecharge) {
  const { size, springX, springY, water, shade, windShelter, stats } = world;
  const treeCount = stats.treeCount || 0;
  const bushCount = stats.bushCount || 0;
  const grassCount = stats.grassCount || 0;
  const spongeCells = stats.spongeCells || 0;

  let canalWaterCells = 0;
  let canalShelterSum = 0;

  if (world.springAwakened) {
    for (let y = 0; y < size; y++) {
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const i = row + x;
        if (water[i] > 0.12 && Math.hypot(x - springX, y - springY) > 2.2) {
          canalWaterCells++;
          canalShelterSum += Math.min(1, Math.max(windShelter[i], shade[i]));
        }
      }
    }
  }

  const avgCanalShelter = canalWaterCells > 0 ? canalShelterSum / canalWaterCells : 0;
  const passiveMoistureMul = weather === 'rain' ? 1.4 : (weather === 'dew' || isDawnDew ? 1.0 : 0.35);
  const floraRegen = (
    treeCount * 0.032 +
    bushCount * 0.011 +
    Math.min(0.22, grassCount * 0.0012) +
    Math.min(0.35, spongeCells * 0.0012)
  ) * passiveMoistureMul;
  const rainRegen = weather === 'rain' ? Math.min(3.5, spongeRecharge) : 0;
  const dewRegen = isDawnDew
    ? Math.min(0.28, spongeCells * 0.004)
    : (weather === 'dew' ? Math.min(0.14, spongeCells * 0.002) : 0);
  const regen = floraRegen + rainRegen + dewRegen;

  const currentHp = world.aquiferHp ?? 26;
  const hpAboveBasal = Math.max(0, currentHp - 10);
  const weatherDecayMul =
    weather === 'rain' ? 0.12 : (weather === 'dew' ? 0.55 : (weather === 'sandstorm' ? 1.35 : 1.0));
  const sparseDesertMul = ((weather === 'dry' || weather === 'sandstorm') && spongeCells < 85) ? 1.55 : 1.0;
  const baseDecay = (hpAboveBasal > 0 ? (0.08 + 0.004 * hpAboveBasal) : 0) * weatherDecayMul * sparseDesertMul;

  const rainDrainMul = weather === 'rain' ? 0.10 : 1.0;
  const canalDrain = world.springAwakened
    ? Math.max(0, canalWaterCells - 8) * 0.065 * (1 - 0.45 * avgCanalShelter) * rainDrainMul
    : 0;

  const totalDrain = baseDecay + canalDrain;
  const aquiferMax = world.aquiferMax ?? 100;
  world.aquiferHp = Math.max(0, Math.min(aquiferMax, currentHp + (regen - totalDrain) * dt));
  world.aquiferRegenRate = regen;
  world.aquiferDrainRate = totalDrain;

  const aquiferRatio = aquiferMax > 0 ? Math.max(0, Math.min(1, world.aquiferHp / aquiferMax)) : 0;
  world.aquiferRatio = aquiferRatio;
  stats.aquiferRatio = aquiferRatio;
  world.waterTableH = computeWaterTableH(aquiferRatio);

  if (!world.springAwakened && Math.max(currentHp, world.aquiferHp) >= 75) {
    awakenSpring(world);
  }

  if (world.springAwakened) {
    if (world.aquiferHp <= 2) {
      world.springActive = false;
    } else if (!world.springActive && world.aquiferHp >= 12) {
      world.springActive = true;
    }
  }
}

function stepCore(world, dt, batchRest = false) {
  if (world.collapsed || dt <= 0) return;

  const { size, seed, water, moisture, fertility, ash, mat } = world;
  const n = size * size;

  world.simTime += dt;
  world.timeOfDay += (dt * 24) / 180;
  if (world.timeOfDay >= 24) {
    world.timeOfDay -= 24;
    world.day += 1;
  }

  const weather = resolveWeather(world);
  world.weather = weather;

  if (!world.windOverride) {
    const rawWindAngle = seed * 0.73 + world.simTime * 0.0085 + 0.85 * Math.sin(world.simTime * 0.0031 + seed * 0.19);
    world.windAngle = ((rawWindAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    let targetWind = 0.42 + 0.14 * Math.sin(world.simTime * 0.04 + seed * 0.02);
    if (weather === 'sandstorm') targetWind += 0.32;
    else if (weather === 'dew') targetWind *= 0.82;
    else if (weather === 'rain') targetWind *= 0.72;
    world.windStrength = Math.max(0.05, Math.min(1.0, targetWind));
  }

  stepWaterHydraulics(world, dt, weather);
  stepMoistureDiffusion(world, dt);

  const isDawnDew = world.timeOfDay >= 5.5 && world.timeOfDay <= 7.0;
  world.dewPulseActive = isDawnDew;

  const evapResult = stepEvapAndGrowth(world, dt, weather, isDawnDew, batchRest);
  let coverDirty = evapResult.coverDirty;

  if (evapResult.needFirePass) {
    if (stepFireAndAsh(world, dt)) {
      coverDirty = true;
    }
  }

  if (!batchRest) {
    for (let i = 0; i < n; i++) {
      updateCellMaterial(mat, water, fertility, ash, moisture, i);
    }
  }

  world._stepCount = (world._stepCount || 0) + 1;
  if (coverDirty || (!batchRest && world._stepCount % 10 === 0)) {
    recomputeCoverFields(world);
  }
  recomputeStats(world);
  stepAquifer(world, dt, weather, isDawnDew, evapResult.spongeRecharge);
  if (!batchRest) {
    updateWorldFacts(world);
  }

  if (
    world.day >= 2 &&
    world.stats.vegCount === 0 &&
    world.seeds <= 0 &&
    !world.springActive &&
    world.aquiferHp < 3 &&
    world.stats.waterRatio < 0.002 &&
    weather !== 'rain'
  ) {
    triggerCollapse(world, 'Sem água, brotos ou sementes, o vale voltou ao pó.');
  }
}

/**
 * Advance the thermohydro simulation by dt seconds (clamped to [0, 0.25]).
 * @param {object} world
 * @param {number} dt
 */
export function stepWorld(world, dt) {
  if (world.collapsed) return;
  const clampedDt = Math.min(0.25, Math.max(0, dt));
  if (clampedDt === 0) return;
  stepCore(world, clampedDt, false);
}

/**
 * Advance simulation in fixed 0.5s sub-steps until ~5.8h the next morning (triggering dawn dew).
 * Deterministically capped so resting across a full cycle finishes in < 20 ms.
 * @param {object} world
 */
export function restUntilDawn(world) {
  if (world.collapsed) return;

  const targetDay = world.timeOfDay < 5.75 ? world.day : world.day + 1;
  const maxSteps = 16;

  // Run fixed 0.5s sub-steps up to budget, then jump night gap to pre-dawn and finish with 0.5s dawn dew steps
  for (let s = 0; s < maxSteps; s++) {
    if (world.collapsed) break;
    if (world.day > targetDay || (world.day === targetDay && world.timeOfDay >= 5.8)) {
      break;
    }
    stepCore(world, 0.5, true);
  }

  if (!world.collapsed && (world.day < targetDay || (world.day === targetDay && world.timeOfDay < 5.8))) {
    const remainingHours = (targetDay - world.day) * 24 + (5.55 - world.timeOfDay);
    if (remainingHours > 0) {
      world.simTime += remainingHours * (180 / 24);
      world.day = targetDay;
      world.timeOfDay = 5.55;
    }
    for (let s = 0; s < 6; s++) {
      if (world.collapsed || world.timeOfDay >= 5.8) break;
      stepCore(world, 0.5, true);
    }
  }

  const { size, mat, water, fertility, ash, moisture } = world;
  const n = size * size;
  for (let i = 0; i < n; i++) {
    updateCellMaterial(mat, water, fertility, ash, moisture, i);
  }
  recomputeCoverFields(world);
  recomputeStats(world);
  updateWorldFacts(world);
}
