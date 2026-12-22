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
import { clearHutStateAt } from './house-upgrades.js';
import { discountedCost } from './player-profession.js';
import { stepOasisEvolution } from './oasis-evolution.js';
import { stepNpcDirector } from './npc-director.js';
import {
  SPECIES_LIST,
  TOOL_SPECIES,
  addSeeds,
  atStage,
  seedCount,
  SPECIES,
  speciesAt,
  speciesByKey,
  speciesFor,
  stageFromVeg,
  totalSeeds,
  ecoScale,
  lifeAgeSeconds,
  fruitIntervalSeconds,
  FRUIT_CYCLE,
  SEED_MIN_DORMANCY_DAYS,
  ECO_SECONDS_PER_DAY,
  BIOSPHERE_ERAS,
  getBiosphereEra,
  biosphereGrowthMul
} from './flora.js';
export { BIOSPHERE_ERAS, getBiosphereEra, biosphereGrowthMul } from './flora.js';
import { biomeAllows } from './biomes.js';
import {
  isTrodden,
  stepTrampleDecay,
  stepBridgeDecay,
  bridgeStage,
  isRiverbedDepression,
  BRIDGE_CONFIG,
  BRIDGE_STAGE,
  BRIDGE_NAMES,
  wakeTileRegion,
  TRAMPLE_CONFIG
} from './trample.js';
import { FIREWOOD_CONFIG, pruneAt, stepCampfireFuel, campfiresLit, CLOCK_SECONDS_PER_DAY } from './firewood.js';
export { FIREWOOD_CONFIG, pruneAt, campfiresLit, CLOCK_SECONDS_PER_DAY } from './firewood.js';
export {
  tramplePass,
  wearStage,
  isTrodden,
  wakeTileRegion,
  roadSpeedMultiplier,
  ROAD_SPEED_MULT,
  bridgeStage,
  isRiverbedDepression,
  stepBridgeDecay,
  BRIDGE_CONFIG,
  BRIDGE_STAGE,
  BRIDGE_NAMES,
  TRAMPLE_CONFIG,
  WEAR_STAGE,
  WEAR_NAMES
} from './trample.js';
import { findPath } from './pathfind.js';
export { findPath, tileMoveCost } from './pathfind.js';
import {
  VILLAGE_COSTS,
  plantCrop,
  harvestCrop,
  buildWorkshop,
  stepVillageSystems
} from './village.js';
export {
  VILLAGE_COSTS,
  plantCrop,
  harvestCrop,
  buildWorkshop,
  stepCrops,
  stepVillagers,
  stepFauna,
  collectEggsNear,
  stepCaravan,
  tradeWithCaravan,
  stepVillageSystems
} from './village.js';
export {
  MERCHANT_CATALOG,
  merchantById,
  ensureMerchantRelation,
  summonCaravanNow,
  executeCaravanDeal,
  applyMerchantChatGoodwill,
  canRecruitMerchant,
  recruitMerchant
} from './commerce.js';
export {
  COLLECTIBLE_CATALOG,
  COLLECTIBLE_CATEGORIES,
  collectibleById,
  grantCollectible,
  placeSculptureAt,
  computeVillagePrestige
} from './collectibles.js';
import {
  regionOf,
  wellRegion,
  springRegion,
  waterTableAt,
  regionWeatherName,
  syncExternalAquifer,
  drawWellAquifer,
  raiseRegionAquifer,
  resolveRegionWeather,
  stepRegionAquifers
} from './regions.js';
import { sampleWind, hash2i } from './rng.js';
import { placeSocialLotAt, placeWarehouseAt, registerPlayerHutLot, isInsideSocialLot } from './city-grid.js';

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

// what a living tree/bush turns into when it dies
const DRY_FORM = {
  [FLORA.TREE]: FLORA.DRY_TREE,
  [FLORA.BUSH]: FLORA.DRY_BUSH
};

function clearDormantSeed(world, idx) {
  if (world.dormantSeed) world.dormantSeed[idx] = 0;
  if (world.dormantTimer) world.dormantTimer[idx] = 0;
  if (world.dormantSpecies) world.dormantSpecies[idx] = 0;
}

// plantFlags: 1 já rebrotou a copa, 2 flor, 4 fruto, 8 (planta seca) morreu adulta e deixa semente,
// 16 já foi adulta (sobrevive à perda da copa)
const FLAG_DIED_ADULT = 8;
const FLAG_WAS_ADULT = 16;

/** Deixa uma semente dormente da espécie na célula (espera pelo menos SEED_MIN_DORMANCY_DAYS). */
function dropDormantSeed(world, idx, sp) {
  if (!world.dormantSeed || !world.dormantTimer) return;
  world.dormantSeed[idx] = sp.form;
  world.dormantTimer[idx] = SEED_MIN_DORMANCY_DAYS * ECO_SECONDS_PER_DAY;
  if (world.dormantSpecies) world.dormantSpecies[idx] = sp.id;
}

// chamada só quando nasce uma planta nova (plantio, muda do vento, sucessora, semente dormente)
function setSpecies(world, idx, sp) {
  if (world.species) world.species[idx] = sp.id;
  if (world.fruitTimer) world.fruitTimer[idx] = 0;
}

function hasPlantMatching(world, x, y, radius, excludeIdx, adultOnly, form = FLORA.TREE) {
  const { size, flora, plantStage, species } = world;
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
      if (flora[ni] !== form) continue;
      if (adultOnly && plantStage[ni] < speciesFor(form, species ? species[ni] : 0).stageVeg.length) continue;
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
  return hasPlantMatching(world, x, y, radius, excludeIdx, false);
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
  const bioMul = biosphereGrowthMul(world) * (world._sleepGrowthMul || 1);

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
  if (world.regionAquifer) {
    // lençol local (GDD §7.13): sobem o da nascente e o do poço, não o vale todo
    syncExternalAquifer(world);
    raiseRegionAquifer(world, springRegion(world), Math.min(aquiferMax, 80));
    raiseRegionAquifer(world, wellRegion(world), Math.min(aquiferMax, 80));
  } else {
    world.aquiferHp = Math.max(world.aquiferHp ?? 0, 80);
    world.aquiferRatio = aquiferMax > 0 ? Math.max(0, Math.min(1, world.aquiferHp / aquiferMax)) : 0;
    world.waterTableH = computeWaterTableH(world.aquiferRatio);
  }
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
    drawWellAquifer(world, 0.35 * added);
  }
  return { refilled: true, added };
}

// sementes ao derrubar uma árvore adulta: CUT_SEEDS_MIN..MAX da espécie, mais 1 se havia fruto pendurado
const CUT_SEEDS_MIN = 1;
const CUT_SEEDS_MAX = 3;
function cutTreeSeeds(world, idx, hadFruit) {
  const x = idx % world.size, y = (idx - x) / world.size;
  const span = CUT_SEEDS_MAX - CUT_SEEDS_MIN + 1;
  const n = CUT_SEEDS_MIN + Math.min(span - 1, Math.floor(hash2i(x, y, world.seed + (world.day || 0) * 31 + 977) * span));
  return n + (hadFruit ? 1 : 0);
}

function harvestTreeMessage(sp, seedsGot = sp.harvest.seeds) {
  const seeds = !seedsGot ? '' : (sp.seedPool === 'common' ? `+${seedsGot} 🌱` : `+${seedsGot} sementes de ${sp.name}`);
  return `${sp.seedPool === 'common' ? 'Árvore' : sp.name} derrubada! +${sp.harvest.wood} 🪵${seeds ? ' ' + seeds : ''}`;
}

/**
 * Pick the ripe fruit of a plant: +1 seed of its species; edible bushes also yield food (Bloco B4).
 */
function harvestFruit(world, idx, fl) {
  const sp = speciesAt(world, idx);
  const rawGot = (world.plantFlags[idx] & 4) !== 0 ? 1 : 0;
  const got = rawGot > 0 && world.playerProfession === 'botanist' ? rawGot + 1 : rawGot;
  addSeeds(world, sp, got);
  const isOasisCoco = world.oasisTreeIdx === idx;
  const edible = isOasisCoco ? 2 : (sp.edibleYield || 0);
  const foodGot = (got > 0 && edible > 0) ? edible : 0;
  if (foodGot > 0) world.food = (world.food || 0) + foodGot;
  if (world.fruitTimer) world.fruitTimer[idx] = 0;
  if (world.plantHp) world.plantHp[idx] = getPlantMaxHp(fl, sp) * 0.92;
  world.plantFlags[idx] &= ~6;
  recomputeStats(world);
  const message = isOasisCoco && foodGot > 0
    ? `Coco colhido! +${foodGot} 🫐 +${got} semente`
    : (foodGot > 0
      ? `Bagas colhidas! +${foodGot} 🫐 +${got} semente`
      : (sp.seedPool === 'common'
        ? `Fruto colhido! +${got} 🌱`
        : `Fruto colhido! +${got} semente de ${sp.name}`));
  return { ok: true, action: 'harvest_fruit', message, species: sp.key, food: foodGot };
}

const HEDGE_AXES = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1]
];

/**
 * True when (x, y) belongs to a contiguous straight or diagonal line of
 * >= ECOLOGY_CONFIG.HEDGE_LINE_MIN living HEDGE_BUSH cells (Bloco B4).
 */
export function isHedgeInLine(world, x, y) {
  const { size, flora, species } = world;
  if (!flora || !species) return false;
  const minLen = ECOLOGY_CONFIG.HEDGE_LINE_MIN || 4;
  const isHedge = (cx, cy) => {
    if (cx < 0 || cy < 0 || cx >= size || cy >= size) return false;
    const j = cy * size + cx;
    return flora[j] === FLORA.BUSH && species[j] === SPECIES.HEDGE_BUSH;
  };
  if (!isHedge(x, y)) return false;
  for (let a = 0; a < HEDGE_AXES.length; a++) {
    const [dx, dy] = HEDGE_AXES[a];
    let len = 1;
    for (let k = 1; isHedge(x + dx * k, y + dy * k); k++) len++;
    for (let k = 1; isHedge(x - dx * k, y - dy * k); k++) len++;
    if (len >= minLen) return true;
  }
  return false;
}

/**
 * Returns the T-shaped moisture target cells extending from free tips of a hedge line (>= 4).
 */
function getHedgeTipTargets(world, x, y) {
  const { size, flora, species } = world;
  if (!flora || !species) return [];
  const minLen = ECOLOGY_CONFIG.HEDGE_LINE_MIN || 4;
  const isHedge = (cx, cy) => {
    if (cx < 0 || cy < 0 || cx >= size || cy >= size) return false;
    const j = cy * size + cx;
    return flora[j] === FLORA.BUSH && species[j] === SPECIES.HEDGE_BUSH;
  };
  if (!isHedge(x, y)) return [];
  const targets = [];
  for (let a = 0; a < HEDGE_AXES.length; a++) {
    const [dx, dy] = HEDGE_AXES[a];
    let fwd = 0;
    while (isHedge(x + dx * (fwd + 1), y + dy * (fwd + 1))) fwd++;
    let bwd = 0;
    while (isHedge(x - dx * (bwd + 1), y - dy * (bwd + 1))) bwd++;
    if (1 + fwd + bwd < minLen) continue;
    // Perpendicular vector for the T crossbar
    const px = -dy;
    const py = dx;
    if (fwd === 0) {
      targets.push([x + dx, y + dy], [x + px, y + py], [x - px, y - py]);
    }
    if (bwd === 0) {
      targets.push([x - dx, y - dy], [x + px, y + py], [x - px, y - py]);
    }
  }
  return targets;
}

/**
 * Find 4-connected clusters of >= ECOLOGY_CONFIG.HYDRO_CLUSTER_MIN living HYDRO_BUSH cells.
 * Qualifying clusters self-sustain and open 1 (size 4) or 2 (size >= 5) watered core tiles.
 * @param {object} world
 * @returns {{ members: Set<number>, cores: Set<number> }}
 */
export function collectHydroClusterCores(world) {
  const members = new Set();
  const cores = new Set();
  const { size, flora, species } = world;
  if (!flora || !species) return { members, cores };
  const minCluster = ECOLOGY_CONFIG.HYDRO_CLUSTER_MIN || 4;
  const visited = new Set();
  const spans = world._activeSpans;
  const RS = world.regionSize;

  for (let y = 0; y < size; y++) {
    const span = spans ? spans[(y / RS) | 0] : [0, size];
    const row = y * size;
    for (let k = 0; k < span.length; k += 2) {
      for (let x = span[k]; x < span[k + 1]; x++) {
        const start = row + x;
        if (visited.has(start)) continue;
        if (flora[start] !== FLORA.BUSH || species[start] !== SPECIES.HYDRO_BUSH) continue;
        const cluster = [];
        const queue = [start];
        visited.add(start);
        while (queue.length > 0) {
          const cur = queue.pop();
          cluster.push(cur);
          const cx = cur % size;
          const cy = (cur / size) | 0;
          for (let d = 0; d < 4; d++) {
            const nx = cx + DIRS_4[d][0];
            const ny = cy + DIRS_4[d][1];
            if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
            const ni = ny * size + nx;
            if (visited.has(ni)) continue;
            if (flora[ni] === FLORA.BUSH && species[ni] === SPECIES.HYDRO_BUSH) {
              visited.add(ni);
              queue.push(ni);
            }
          }
        }
        if (cluster.length >= minCluster) {
          let sumX = 0, sumY = 0;
          for (const idx of cluster) {
            members.add(idx);
            sumX += idx % size;
            sumY += (idx / size) | 0;
          }
          const avgX = sumX / cluster.length;
          const avgY = sumY / cluster.length;
          cluster.sort((a, b) => {
            const da = Math.hypot((a % size) - avgX, ((a / size) | 0) - avgY);
            const db = Math.hypot((b % size) - avgX, ((b / size) | 0) - avgY);
            return da - db || a - b;
          });
          const coreCount = cluster.length >= minCluster + 1 ? 2 : 1;
          for (let c = 0; c < Math.min(coreCount, cluster.length); c++) {
            cores.add(cluster[c]);
          }
        }
      }
    }
  }
  return { members, cores };
}

/** True when open water lies within `radius` tiles of (x, y). */
function hasOpenWaterWithin(world, x, y, radius) {
  const { size, water } = world;
  const rInt = Math.ceil(radius);
  const r2 = radius * radius;
  for (let oy = -rInt; oy <= rInt; oy++) {
    const ny = y + oy;
    if (ny < 0 || ny >= size) continue;
    for (let ox = -rInt; ox <= rInt; ox++) {
      if (ox * ox + oy * oy > r2) continue;
      const nx = x + ox;
      if (nx < 0 || nx >= size) continue;
      if (water[ny * size + nx] > 0.10) return true;
    }
  }
  return false;
}

export const PAVE_COST = { stone: 1 };
export const WELL_COST = { stone: 4, wood: 2 };

const DISMANTLE_REFUND = {
  [STRUCT.HUT]: { name: 'Cabana', f: true, wood: 2, stone: 0, ash: 0 },
  [STRUCT.WINDBREAK]: { name: 'Quebra-vento', f: false, wood: 1, stone: 0, ash: 0 },
  [STRUCT.CAMPFIRE]: { name: 'Fogueira', f: true, wood: 0, stone: 0, ash: 0.25 },
  [STRUCT.CAMPFIRE_RINGED]: { name: 'Fogueira', f: true, wood: 0, stone: 1, ash: 0.25 },
  [STRUCT.CROP]: { name: 'Canteiro', f: false, wood: 1, stone: 0, ash: 0 },
  [STRUCT.KILN]: { name: 'Carvoaria', f: true, wood: 1, stone: 2, ash: 0.2 },
  [STRUCT.OVEN]: { name: 'Forno', f: false, wood: 1, stone: 3, ash: 0 },
  [STRUCT.SMITH]: { name: 'Ferreiro', f: false, wood: 2, stone: 3, ash: 0 },
  [STRUCT.WAREHOUSE]: { name: 'Armazém', f: false, wood: 4, stone: 4, ash: 0 }
};

function clampStructRot(rot) {
  return ((rot | 0) % 4 + 4) % 4;
}

/**
 * Radius around the Well where trees cannot be planted or sprout naturally,
 * scaled on tiny test maps and capped at ECOLOGY_CONFIG.WELL_NO_TREE_RADIUS.
 * @param {object} world
 * @returns {number}
 */
export function wellNoTreeRadius(world) {
  const cfg = ECOLOGY_CONFIG.WELL_NO_TREE_RADIUS || 10;
  return Math.min(cfg, Math.max((ECOLOGY_CONFIG.WELL_KEEP_OUT_RADIUS || 7) + 1, Math.floor((world.size || 0) * 0.22)));
}

/**
 * Return true when (x, y) lies inside the Well's bush/grass-only keep-out radius for trees.
 * @param {object} world
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
export function inWellNoTreeZone(world, x, y) {
  return world.wellX !== undefined && world.wellY !== undefined &&
    Math.hypot(x - world.wellX, y - world.wellY) <= wellNoTreeRadius(world);
}

/**
 * Why a species cannot be planted at (x, y), or null if it can. Spends nothing.
 * @param {object} world
 * @param {number} x
 * @param {number} y
 * @param {object|number|string} sp
 * @returns {{ ok: false, action: string, reason?: string, message: string }|null}
 */
export function plantBlockReason(world, x, y, sp) {
  const { size, struct, mat, water, fire, moisture } = world;
  const idx = y * size + x;
  const spObj = typeof sp === 'string'
    ? (TOOL_SPECIES[sp] || speciesByKey(sp))
    : (sp === FLORA.TREE ? TOOL_SPECIES.tree : sp === FLORA.BUSH ? TOOL_SPECIES.seed : sp);
  if (struct[idx] !== STRUCT.NONE || (world.paved && world.paved[idx] === 1)) {
    return { ok: false, action: 'blocked', message: 'Não é possível plantar sobre estruturas.' };
  }
  if (
    world.wellX !== undefined &&
    world.wellY !== undefined &&
    Math.hypot(x - world.wellX, y - world.wellY) <= ECOLOGY_CONFIG.WELL_PLANT_CLEARING_RADIUS
  ) {
    return { ok: false, action: 'well_clearing', message: 'Mantenha a clareira ao redor do poço livre!' };
  }
  if (spObj && spObj.form === FLORA.TREE && inWellNoTreeZone(world, x, y)) {
    return {
      ok: false,
      action: 'well_no_tree',
      reason: 'well_no_tree',
      message: 'Muito perto do Poço para árvores — plante mais longe.'
    };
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
  if (moisture[idx] < spObj.plantRule.minMoisture) {
    return { ok: false, action: 'dry_soil', message: 'Solo seco demais! Irrigue antes de plantar.' };
  }
  if (spObj.plantRule.needsWaterWithin > 0 && !hasOpenWaterWithin(world, x, y, spObj.plantRule.needsWaterWithin)) {
    return {
      ok: false,
      action: 'needs_water',
      message: `${spObj.name} só pega perto de água (até ${spObj.plantRule.needsWaterWithin} tiles).`
    };
  }
  if (seedCount(world, spObj) <= 0) {
    return { ok: false, action: 'no_seeds', message: spObj.seedPool === 'common' ? 'Sem sementes disponíveis.' : `Sem sementes de ${spObj.name}.` };
  }
  if (spObj.form === FLORA.TREE && hasLivingTreeWithin(world, x, y, spObj.noSpreadRadius)) {
    return {
      ok: false,
      action: 'too_close_tree',
      message: `Muito perto de outra árvore! (Espaço mínimo: ${spObj.noSpreadRadius} tiles)`
    };
  }
  return null;
}

function plantSpecies(world, x, y, idx, sp, action, message) {
  const blocked = plantBlockReason(world, x, y, sp);
  if (blocked) return blocked;

  const { flora, veg, dryFuel, plantHp, plantStage, plantFlags } = world;
  addSeeds(world, sp, -1);
  if (flora) flora[idx] = sp.form;
  setSpecies(world, idx, sp);
  veg[idx] = sp.planted.veg;
  if (plantStage) plantStage[idx] = 0;
  if (plantFlags) plantFlags[idx] = 0;
  if (plantHp) plantHp[idx] = sp.planted.hp;
  if (world.plantAge) world.plantAge[idx] = 0;
  clearDormantSeed(world, idx);
  dryFuel[idx] = 0;
  recomputeCoverFields(world);
  recomputeStats(world);
  return { ok: true, action, message, species: sp.key };
}

/**
 * Apply a player tool at grid coordinates (gx, gy).
 * @param {object} world
 * @param {string} tool
 * @param {number} gx
 * @param {number} gy
 * @param {{ species?: string }} [opts] for 'plant': key of the species to plant
 * @returns {{ ok: boolean, action?: string, reason?: string, message: string }}
 */
export function applyTool(world, tool, gx, gy, opts = {}) {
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
  const bioMul = biosphereGrowthMul(world) * (world._sleepGrowthMul || 1);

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
          drawWellAquifer(world, 0.35 * added);
          recomputeStats(world);
        }
        return {
          ok: true,
          action: 'refill',
          message: isWellTap ? 'Balde enchido no poço!' : 'Balde enchido na água natural!'
        };
      }
      if (world.bucketWater <= 0) {
        return { ok: false, action: 'empty_bucket', message: 'Balde vazio! São 2 toques: ferramenta Água e depois o poço ou uma poça natural.' };
      }
      if (struct[idx] === STRUCT.WATER_POT) {
        world.bucketWater -= 1;
        if (!world.potWater) world.potWater = new Float32Array(size * size);
        world.potWater[idx] = 1.0;
        recomputeStats(world);
        return { ok: true, action: 'water', message: 'Vaso d\'água enchido! Irriga todo o terreno ao redor.' };
      }
      world.bucketWater -= 1;

      const { plantHp } = world;
      // Regar é previsível: o tile alvo absorve só até saturar (umidade 1) e
      // o excesso de verdade escorre para os vizinhos. Antes o alvo recebia
      // sempre +1 (desperdiçando o que já estava molhado) e os vizinhos
      // recebiam uma fração fixa por retenção, então regar de novo quase não
      // mudava o desenho da água. Agora a ordem é sempre a mesma: centro,
      // vizinhos retos, diagonais e só então o anel seguinte; dentro de cada
      // anel a água se divide igualmente, respeitando quanto falta em cada
      // tile, e o que um tile saturado não aceita continua escorrendo.
      const applyPourToCell = (ti, offered, hpBoost) => {
        const absorbed = Math.max(0, Math.min(offered, 1 - moisture[ti]));
        fire[ti] = 0;
        if (ash[ti] > 0.08) {
          const comp = Math.min(1, offered);
          fertility[ti] = Math.min(1, fertility[ti] + (ash[ti] * 0.9 + 0.35) * comp);
          ash[ti] = comp >= 1.0 ? 0 : Math.max(0, ash[ti] * (1 - comp));
        }
        moisture[ti] = Math.min(1, moisture[ti] + absorbed);
        if (plantHp && flora) {
          const tFl = flora[ti];
          if (tFl === FLORA.BUSH || tFl === FLORA.TREE) {
            const maxHp = getPlantMaxHp(tFl, speciesAt(world, ti));
            plantHp[ti] = Math.min(maxHp * 1.72, (plantHp[ti] || 0) + hpBoost);
          }
        }
        updateCellMaterial(mat, water, fertility, ash, moisture, ti);
        return absorbed;
      };
      const canAbsorbPour = (ti) => !(mat[ti] === MAT.ROCK && hmap[ti] > 2.2);

      let remainingPour = ECOLOGY_CONFIG.WATER_POUR_AMOUNT *
        (world.playerProfession === 'water_keeper' ? 1.35 : 1.0);
      let absorbedPour = 0;
      const runoffTileSet = new Set();

      if (canAbsorbPour(idx)) {
        // A primeira unidade é a rega direta (planta/fogo/cinza do alvo);
        // se o solo já estava perto de saturar, o resto dela também escorre.
        const direct = Math.min(1, remainingPour);
        const absorbed = applyPourToCell(idx, direct, 42);
        absorbedPour += absorbed;
        remainingPour -= absorbed;
      }

      const runoffRings = [
        [[1, 0], [-1, 0], [0, 1], [0, -1]],
        [[1, 1], [1, -1], [-1, 1], [-1, -1]]
      ];
      for (let radius = 2; radius <= 3; radius++) {
        const ring = [];
        for (let oy = -radius; oy <= radius; oy++) {
          for (let ox = -radius; ox <= radius; ox++) {
            if (Math.max(Math.abs(ox), Math.abs(oy)) === radius) ring.push([ox, oy]);
          }
        }
        runoffRings.push(ring);
      }

      for (const ring of runoffRings) {
        if (remainingPour <= 1e-9) break;
        let open = ring
          .map(([ox, oy]) => ({ tx: x + ox, ty: y + oy }))
          .filter(({ tx, ty }) => tx >= 0 && tx < size && ty >= 0 && ty < size)
          .map(({ tx, ty }) => ty * size + tx)
          .filter((ti) => canAbsorbPour(ti) && moisture[ti] < 1 - 1e-9);
        // Water-filling: divide igualmente; quem satura sai da divisão e a
        // sobra dele é repartida entre os que ainda têm espaço no anel.
        while (remainingPour > 1e-9 && open.length > 0) {
          const share = remainingPour / open.length;
          const stillOpen = [];
          let usedThisPass = 0;
          for (const ti of open) {
            const absorbed = applyPourToCell(ti, share, 18 * Math.min(share, 1 - moisture[ti]));
            if (absorbed > 1e-9) runoffTileSet.add(ti);
            absorbedPour += absorbed;
            usedThisPass += absorbed;
            if (moisture[ti] < 1 - 1e-9) stillOpen.push(ti);
          }
          remainingPour -= usedThisPass;
          if (usedThisPass <= 1e-9) break;
          open = stillOpen;
        }
      }

      recomputeStats(world);
      return {
        ok: true,
        action: 'water',
        absorbed: absorbedPour,
        runoffTiles: runoffTileSet.size,
        excessLost: Math.max(0, remainingPour),
        message: runoffTileSet.size > 0
          ? `Solo saturado; o excesso escorreu para ${runoffTileSet.size} tile(s) ao lado.`
          : 'Solo regado e cinzas compostadas.'
      };
    }

    case 'seed': {
      const fl = flora ? flora[idx] : FLORA.NONE;
      const { plantHp, plantStage, plantFlags } = world;
      if ((fl === FLORA.BUSH || fl === FLORA.TREE) && world.plantFlags && (world.plantFlags[idx] & 4) !== 0) {
        return harvestFruit(world, idx, fl);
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
      return plantSpecies(world, x, y, idx, TOOL_SPECIES.seed, 'seed', 'Arbusto plantado! (Quebra-vento baixo)');
    }

    case 'tree': {
      const fl = flora ? flora[idx] : FLORA.NONE;
      if ((fl === FLORA.BUSH || fl === FLORA.TREE) && world.plantFlags && (world.plantFlags[idx] & 4) !== 0) {
        return harvestFruit(world, idx, fl);
      }
      return plantSpecies(world, x, y, idx, TOOL_SPECIES.tree, 'tree', 'Muda de árvore plantada! (Quebra-vento vivo)');
    }

    // Plantar: plants the species chosen in the seed drawer (opts.species = species key)
    case 'plant': {
      const sp = speciesByKey(opts.species);
      if (!sp) {
        return { ok: false, action: 'no_species', message: 'Escolha uma semente na gaveta.' };
      }
      const fl = flora ? flora[idx] : FLORA.NONE;
      if ((fl === FLORA.BUSH || fl === FLORA.TREE) && world.plantFlags && (world.plantFlags[idx] & 4) !== 0) {
        return harvestFruit(world, idx, fl);
      }
      if (fl !== FLORA.NONE && fl !== FLORA.GRASS) {
        return { ok: false, action: 'occupied', message: 'Já tem uma planta aqui.' };
      }
      return plantSpecies(world, x, y, idx, sp, 'plant', `${sp.name} plantada! (${sp.role})`);
    }

    case 'harvest': {
      const artisanBonus = world.playerProfession === 'artisan' ? 1 : 0;
      if (struct[idx] === STRUCT.QUARRY) {
        const stoneGain = ((world.tools || 0) > 0 ? 6 : 4) + artisanBonus;
        world.stone = (world.stone || 0) + stoneGain;
        world.charcoal = (world.charcoal || 0) + 1;
        recomputeStats(world);
        return { ok: true, action: 'gather', message: `Pedreira minerada! +${stoneGain} 🪨 +1 ⚫` };
      }
      if (struct[idx] === STRUCT.WINDBREAK || struct[idx] === STRUCT.RUIN_FIRE) {
        struct[idx] = STRUCT.NONE;
        world.wood += 1;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Madeira recuperada! +1 🪵' };
      }
      if (struct[idx] === STRUCT.RUIN_HUT) {
        struct[idx] = STRUCT.NONE;
        world.stone += 4;
        world.wood += 2;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Ruína desmontada! +4 🪨 +2 🪵' };
      }

      const fl = flora ? flora[idx] : FLORA.NONE;
      const { plantHp, plantStage, plantFlags } = world;
      const stage = plantStage ? plantStage[idx] : 0;

      if ((fl === FLORA.BUSH || fl === FLORA.TREE) && world.plantFlags && (world.plantFlags[idx] & 4) !== 0) {
        return harvestFruit(world, idx, fl);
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
        world.firewood = (world.firewood || 0) + FIREWOOD_CONFIG.DRY_TREE + artisanBonus;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: `Árvore seca removida! +${FIREWOOD_CONFIG.DRY_TREE + artisanBonus} lenha` };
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
        world.firewood = (world.firewood || 0) + FIREWOOD_CONFIG.DRY_BUSH + artisanBonus;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: `Arbusto seco removido! +${FIREWOOD_CONFIG.DRY_BUSH + artisanBonus} lenha` };
      }
      if (fl === FLORA.TREE) {
        const sp = speciesAt(world, idx);
        const adultStage = sp.stageVeg.length;
        if (stage >= adultStage || veg[idx] >= sp.stageVeg[adultStage - 1]) {
          // species id stays on the stump so it regrows the same tree
          const hadFruit = ((plantFlags ? plantFlags[idx] : 0) & 4) !== 0;
          flora[idx] = FLORA.STUMP;
          veg[idx] = 0.15;
          if (plantHp) plantHp[idx] = 0;
          if (plantStage) plantStage[idx] = 0;
          if (plantFlags) plantFlags[idx] = 0;
          if (world.plantAge) world.plantAge[idx] = 0;
          clearDormantSeed(world, idx);
          world.wood += sp.harvest.wood;
          // os galhos viram lenha
          world.firewood = (world.firewood || 0) + FIREWOOD_CONFIG.FELL_BRANCHES;
          // derrubar dá de 1 a 3 sementes da espécie (+1 do fruto pendurado, se havia)
          const seedsGot = cutTreeSeeds(world, idx, hadFruit) + (world.playerProfession === 'botanist' ? 1 : 0);
          addSeeds(world, sp, seedsGot);
          recomputeCoverFields(world);
          recomputeStats(world);
          return { ok: true, action: 'harvest', message: harvestTreeMessage(sp, seedsGot), species: sp.key };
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
        world.firewood = (world.firewood || 0) + FIREWOOD_CONFIG.STUMP + artisanBonus;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: `Toco removido! +${FIREWOOD_CONFIG.STUMP + artisanBonus} lenha` };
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
        world.stone += 1 + artisanBonus;
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: `Pedra extraída da rocha! +${1 + artisanBonus} 🪨` };
      }
      return {
        ok: false,
        action: 'nothing_to_harvest',
        message: 'Mire em árvores, arbustos, ruínas ou rochas para coletar.'
      };
    }

    // Podar (machado leve): poda árvore adulta ou junta gravetos; plantas secas e tocos também viram lenha
    case 'prune': {
      const pr = pruneAt(world, x, y);
      if (pr) {
        if (pr.ok) recomputeStats(world);
        return pr;
      }
      const fl = flora ? flora[idx] : FLORA.NONE;
      const fruiting = (fl === FLORA.BUSH || fl === FLORA.TREE) && world.plantFlags && (world.plantFlags[idx] & 4) !== 0;
      if (fruiting || fl === FLORA.DRY_TREE || fl === FLORA.DRY_BUSH || fl === FLORA.STUMP ||
          struct[idx] === STRUCT.WINDBREAK || struct[idx] === STRUCT.RUIN_FIRE || struct[idx] === STRUCT.RUIN_HUT) {
        return applyTool(world, 'harvest', x, y, opts);
      }
      return { ok: false, action: 'nothing_to_prune', message: 'Pode árvores adultas ou junte gravetos debaixo delas.' };
    }

    case 'windbreak': {
      if (world.wood < 1) {
        return { ok: false, action: 'no_wood', message: 'Madeira insuficiente (precisa 1).' };
      }
      if (struct[idx] !== STRUCT.NONE || mat[idx] === MAT.ROCK || water[idx] >= 0.2) {
        return { ok: false, action: 'blocked', message: 'Terreno impróprio ou ocupado para quebra-vento.' };
      }
      world.wood -= 1;
      struct[idx] = STRUCT.WINDBREAK;
      if (world.structRot) world.structRot[idx] = clampStructRot(opts.rot);
      fire[idx] = 0;
      clearDormantSeed(world, idx);
      wakeTileRegion(world, idx);
      recomputeCoverFields(world);
      recomputeStats(world);
      return { ok: true, action: 'windbreak', message: 'Quebra-vento erguido!' };
    }

    case 'campfire': {
      if (struct[idx] === STRUCT.CAMPFIRE || struct[idx] === STRUCT.CAMPFIRE_RINGED) {
        return { ok: false, action: 'already_campfire', message: 'Já existe uma fogueira aqui.' };
      }
      const fireCost = FIREWOOD_CONFIG.CAMPFIRE_COST;
      if ((world.firewood || 0) < fireCost) {
        return { ok: false, action: 'no_firewood', message: `Lenha insuficiente (precisa ${fireCost}). Pode ou junte gravetos.` };
      }
      if (struct[idx] !== STRUCT.NONE || mat[idx] === MAT.ROCK || water[idx] >= 0.15) {
        return { ok: false, action: 'blocked', message: 'Terreno impróprio ou ocupado para fogueira.' };
      }
      world.firewood -= fireCost;
      struct[idx] = STRUCT.CAMPFIRE;
      veg[idx] = 0;
      if (flora) flora[idx] = FLORA.NONE;
      if (world.plantAge) world.plantAge[idx] = 0;
      clearDormantSeed(world, idx);
      dryFuel[idx] = 0;
      wakeTileRegion(world, idx);
      recomputeCoverFields(world);
      recomputeStats(world);
      return { ok: true, action: 'campfire', message: 'Fogueira acesa! Aquece brotos à noite e gera cinzas férteis.' };
    }

    // Cabana: vira para opts.rot (0..3, a porta) e já vem com fogueira + vaso oposto
    case 'hut': {
      const hutCost = discountedCost(world, { wood: 3 });
      if (world.wood < hutCost.wood) {
        return { ok: false, action: 'no_wood', message: `Madeira insuficiente (precisa ${hutCost.wood}).` };
      }
      if (!canPlaceHutAt(world, x, y)) {
        return { ok: false, action: 'blocked', message: 'Terreno ocupado ou muito perto de outra estrutura.' };
      }
      const housing = playerHutBuildStatus(world);
      if (!housing.ok) {
        return { ok: false, action: 'housing_limit', message: housing.message };
      }
      world.wood -= hutCost.wood;
      struct[idx] = STRUCT.HUT;
      const rot = clampStructRot(opts.rot);
      if (world.structRot) world.structRot[idx] = rot;
      const { firePos } = placeHutAmenities(world, x, y, rot);
      if ((world.lots || []).filter((l) => l.job === 'player_hut').length === 0) {
        registerPlayerHutLot(world, x, y, rot);
      }
      veg[idx] = 0;
      if (flora) flora[idx] = FLORA.NONE;
      if (world.plantAge) world.plantAge[idx] = 0;
      clearDormantSeed(world, idx);
      dryFuel[idx] = 0;
      fire[idx] = 0;
      wakeTileRegion(world, idx);
      recomputeCoverFields(world);
      recomputeStats(world);
      return {
        ok: true,
        action: 'hut',
        message: firePos >= 0 ? 'Cabana construída, com uma fogueirinha na porta!' : 'Cabana construída!'
      };
    }

    // Poço de Pedra (Bloco C2): constrói poço em área distante ou sobre o Oásis para aumentar yield
    case 'well': {
      const wellCost = discountedCost(world, WELL_COST);
      if ((world.stone || 0) < wellCost.stone || (world.wood || 0) < wellCost.wood) {
        return {
          ok: false,
          action: 'no_resources',
          message: `Precisa ${wellCost.stone} 🪨 e ${wellCost.wood} 🪵 para construir um Poço.`
        };
      }
      if (struct[idx] !== STRUCT.NONE || (mat[idx] === MAT.ROCK && hmap[idx] > 2.2)) {
        return { ok: false, action: 'blocked', message: 'Terreno impróprio para Poço.' };
      }
      const nearOasis = Array.isArray(world.oasisCells) && world.oasisCells.some((oi) => {
        const ox = oi % size, oy = (oi / size) | 0;
        return Math.hypot(ox - x, oy - y) <= 2.2;
      });
      if (!nearOasis && water[idx] >= 0.25) {
        return { ok: false, action: 'blocked', message: 'Água funda demais para construir Poço.' };
      }
      world.stone -= wellCost.stone;
      world.wood -= wellCost.wood;
      struct[idx] = STRUCT.WELL;
      if (nearOasis) {
        world.wellBoosted = true;
      }
      veg[idx] = 0;
      if (flora) flora[idx] = FLORA.NONE;
      clearDormantSeed(world, idx);
      dryFuel[idx] = 0;
      fire[idx] = 0;
      wakeTileRegion(world, idx);
      recomputeCoverFields(world);
      recomputeStats(world);
      return {
        ok: true,
        action: 'well',
        boosted: nearOasis,
        message: nearOasis
          ? 'Poço erguido no Oásis! Rendimento de água aumentado!'
          : 'Poço de pedra construído!'
      };
    }

    case 'crop': {
      const res = plantCrop(world, x, y);
      if (res.ok) {
        recomputeCoverFields(world);
        recomputeStats(world);
      }
      return res;
    }

    case 'kiln':
    case 'oven':
    case 'smith': {
      const res = buildWorkshop(world, tool, x, y);
      if (res.ok) {
        recomputeCoverFields(world);
        recomputeStats(world);
      }
      return res;
    }

    case 'social': {
      const modCount = ((opts.rot || 0) % 4) + 1;
      const res = placeSocialLotAt(world, x, y, modCount);
      if (res.ok) {
        recomputeCoverFields(world);
        recomputeStats(world);
      }
      return res;
    }

    case 'warehouse': {
      const res = placeWarehouseAt(world, x, y);
      if (res.ok) {
        recomputeCoverFields(world);
        recomputeStats(world);
      }
      return res;
    }

function collectDecorAt(world, idx) {
  const dg = world.decorGather ? world.decorGather[idx] : 0;
  if (!dg) return null;
  world.decorGather[idx] = 0;
  const artBonus = world.playerProfession === 'artisan' ? 1 : 0;
  if (dg === 1) {
    const stoneGot = 3 + artBonus;
    world.stone = (world.stone || 0) + stoneGot;
    return { ok: true, action: 'gather', decorCleared: idx, message: `Pedra coletada! +${stoneGot} 🪨` };
  }
  if (dg === 2) {
    const cap = world.bucketMax || 6;
    world.bucketWater = Math.min(cap, (world.bucketWater || 0) + 2 + artBonus);
    world.food = (world.food || 0) + 1;
    return { ok: true, action: 'gather', decorCleared: idx, message: `Cacto colhido! +${2 + artBonus} 💧 +1 🫐` };
  }
  if (dg === 3) {
    world.firewood = (world.firewood || 0) + 1 + artBonus;
    addSeeds(world, speciesByKey('arbusto') || SPECIES_LIST[0], 1);
    return { ok: true, action: 'gather', decorCleared: idx, message: `Moita seca colhida! +${1 + artBonus} 🔥 +1 🌱` };
  }
  if (dg === 4) {
    world.firewood = (world.firewood || 0) + 2 + artBonus;
    return { ok: true, action: 'gather', decorCleared: idx, message: `Toco recolhido! +${2 + artBonus} 🔥` };
  }
  return null;
}

    // Ferramenta explícita de Coleta / Quebra (Bloco C5): pedra, plantas secas, tocos, ruínas, frutos, canteiros, decorações e gravetos
    case 'gather': {
      if (struct[idx] === STRUCT.QUARRY) {
        return applyTool(world, 'harvest', x, y, opts);
      }
      if (struct[idx] === STRUCT.CROP && world.crops && world.crops[idx] >= 1.0) {
        const res = harvestCrop(world, x, y, { asStraw: Boolean(opts.asStraw) });
        if (res.ok) recomputeStats(world);
        return res;
      }
      const fl = flora ? flora[idx] : FLORA.NONE;
      if ((fl === FLORA.BUSH || fl === FLORA.TREE) && world.plantFlags && (world.plantFlags[idx] & 4) !== 0) {
        return harvestFruit(world, idx, fl);
      }
      if (struct[idx] === STRUCT.RUIN_HUT || struct[idx] === STRUCT.RUIN_FIRE) {
        return applyTool(world, 'harvest', x, y, opts);
      }
      if (fl === FLORA.DRY_TREE || fl === FLORA.DRY_BUSH || fl === FLORA.STUMP) {
        return applyTool(world, 'harvest', x, y, opts);
      }
      const directDecor = collectDecorAt(world, idx);
      if (directDecor) {
        recomputeStats(world);
        return directDecor;
      }
      if (mat[idx] === MAT.ROCK) {
        world.stone += 4;
        if (hmap[idx] <= 2.2) {
          mat[idx] = MAT.SAND;
          hmap[idx] = Math.min(hmap[idx], 0.45);
          wakeTileRegion(world, idx);
        }
        recomputeStats(world);
        return { ok: true, action: 'gather', message: 'Pedra quebrada! +4 🪨' };
      }
      if ((fl === FLORA.NONE || fl === FLORA.GRASS) && struct[idx] === STRUCT.NONE && fertility[idx] >= FIREWOOD_CONFIG.TWIG_MIN_FERTILITY) {
        return pruneAt(world, x, y);
      }
      // Tolerância de 1 tile para clique isométrico na base de Pedreira/Toco/Decoração
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (ox === 0 && oy === 0) continue;
          const nx = x + ox, ny = y + oy;
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          const ni = ny * size + nx;
          if (struct[ni] === STRUCT.QUARRY) return applyTool(world, 'harvest', nx, ny, opts);
          const nfl = flora ? flora[ni] : FLORA.NONE;
          if (nfl === FLORA.DRY_TREE || nfl === FLORA.DRY_BUSH || nfl === FLORA.STUMP) {
            return applyTool(world, 'harvest', nx, ny, opts);
          }
          const nearDecor = collectDecorAt(world, ni);
          if (nearDecor) {
            recomputeStats(world);
            return nearDecor;
          }
        }
      }
      return { ok: false, action: 'empty', message: 'Nada para coletar ou quebrar aqui.' };
    }

    case 'dismantle': {
      const st = struct[idx];
      if (st === STRUCT.WELL) {
        return {
          ok: false,
          action: 'dismantle',
          reason: 'O Poço não pode ser desfeito',
          message: 'O Poço não pode ser desfeito.'
        };
      }
      if (st === STRUCT.RUIN_HUT || st === STRUCT.RUIN_FIRE) {
        return applyTool(world, 'harvest', x, y, opts);
      }
      const back = DISMANTLE_REFUND[st];
      if (back) {
        struct[idx] = STRUCT.NONE;
        if (world.structRot) world.structRot[idx] = 0;
        if (st === STRUCT.CROP) {
          if (world.crops) world.crops[idx] = 0;
          if (world.cropMulch) world.cropMulch[idx] = 0;
        }
        if (st === STRUCT.HUT) {
          clearHutStateAt(world, idx);
        }
        fire[idx] = 0;
        world.wood = (world.wood || 0) + back.wood;
        world.stone = (world.stone || 0) + back.stone;
        if (back.ash) ash[idx] = Math.min(1, ash[idx] + back.ash);
        wakeTileRegion(world, idx);
        recomputeCoverFields(world);
        recomputeStats(world);
        const gain = [back.wood ? `+${back.wood} 🪵` : '', back.stone ? `+${back.stone} 🪨` : ''].filter(Boolean).join(' ');
        return {
          ok: true,
          action: 'dismantle',
          message: `${back.name} desmontad${back.f ? 'a' : 'o'}!${gain ? ' ' + gain : ''}`
        };
      }
      if (world.bridgePaved && world.bridgePaved[idx] === 1) {
        world.bridgePaved[idx] = 0;
        if (world.bridgeWear) world.bridgeWear[idx] = Math.min(world.bridgeWear[idx], BRIDGE_CONFIG.PLANK_AT);
        world.stone = (world.stone || 0) + PAVE_COST.stone;
        wakeTileRegion(world, idx);
        recomputeStats(world);
        return { ok: true, action: 'dismantle', message: `Ponte de pedra desfeita! +${PAVE_COST.stone} 🪨` };
      }
      if (world.paved && world.paved[idx] === 1) {
        world.paved[idx] = 0;
        if (world.wear) world.wear[idx] = Math.min(world.wear[idx], TRAMPLE_CONFIG.PATH_AT);
        world.stone = (world.stone || 0) + PAVE_COST.stone;
        wakeTileRegion(world, idx);
        recomputeStats(world);
        return {
          ok: true,
          action: 'dismantle',
          message: `Calçada desfeita! +${PAVE_COST.stone} 🪨`
        };
      }
      return {
        ok: false,
        action: 'dismantle',
        reason: 'Nada para desfazer aqui',
        message: 'Nada para desfazer aqui.'
      };
    }

    case 'bridge_plank': {
      if ((world.wood || 0) < 1) {
        return { ok: false, action: 'no_wood', message: 'Madeira insuficiente (precisa 1 🪵).' };
      }
      if (struct[idx] !== STRUCT.NONE || mat[idx] === MAT.ROCK) {
        return { ok: false, action: 'blocked', message: 'Aqui não dá para lançar pinguela.' };
      }
      if (!isRiverbedDepression(world, x, y)) {
        return { ok: false, action: 'blocked', message: 'Use em leito de rio ou vala.' };
      }
      if (!world.bridgeWear) world.bridgeWear = new Float32Array(size * size);
      world.wood -= 1;
      world.bridgeWear[idx] = Math.max(world.bridgeWear[idx], BRIDGE_CONFIG.PLANK_AT);
      if (world.bridgeIdle) world.bridgeIdle[idx] = 0;
      wakeTileRegion(world, idx);
      recomputeStats(world);
      return { ok: true, action: 'bridge_plank', idx, message: 'Pinguela lançada! O uso fortalece a ponte.' };
    }

    case 'suggest_path': {
      if (mat[idx] === MAT.ROCK && hmap[idx] > 2.2) {
        return { ok: false, action: 'blocked', message: 'Não é possível sugerir caminho em rocha alta.' };
      }
      if (!world.suggestedPath) world.suggestedPath = new Uint8Array(size * size);
      if (!Array.isArray(world.waypoints)) world.waypoints = [];
      if (!Array.isArray(world.waypointEdges)) world.waypointEdges = [];

      const findOrCreateWp = (wx, wy) => {
        for (let k = 0; k < world.waypoints.length; k++) {
          const wp = world.waypoints[k];
          if (Math.hypot(wp.x - wx, wp.y - wy) <= 1.5) return wp;
        }
        const wp = { id: world.waypoints.length + 1, x: wx, y: wy };
        world.waypoints.push(wp);
        return wp;
      };

      if (opts.fromX !== undefined && opts.fromY !== undefined) {
        const wpA = findOrCreateWp(Math.floor(opts.fromX), Math.floor(opts.fromY));
        const wpB = findOrCreateWp(x, y);
        const path = findPath(world, wpA.x, wpA.y, wpB.x, wpB.y, { maxNodes: 1800 });
        const cells = [];
        if (Array.isArray(path) && path.length > 0) {
          for (let k = 0; k < path.length; k++) {
            const c = path[k];
            const ci = c.gy * size + c.gx;
            if (mat[ci] !== MAT.ROCK || hmap[ci] <= 2.2) {
              world.suggestedPath[ci] = 1;
              cells.push({ gx: c.gx, gy: c.gy });
            }
          }
        }
        world.suggestedPath[wpA.y * size + wpA.x] = 1;
        world.suggestedPath[wpB.y * size + wpB.x] = 1;
        world.waypointEdges.push({ a: wpA.id, b: wpB.id, cells });
        recomputeStats(world);
        return {
          ok: true,
          action: 'suggest_path',
          message: `Caminho sugerido conectado (${cells.length} tiles)! Moradores vão seguir e pisotear.`
        };
      }

      const next = world.suggestedPath[idx] ? 0 : 1;
      world.suggestedPath[idx] = next;
      recomputeStats(world);
      return {
        ok: true,
        action: 'suggest_path',
        message: next ? 'Caminho sugerido!' : 'Sugestão de caminho removida.'
      };
    }

    case 'pave': {
      const crossing = isRiverbedDepression(world, x, y) || bridgeStage(world, idx) > 0;
      if (crossing && water[idx] < 0.65) {
        if (world.bridgePaved && world.bridgePaved[idx] === 1) {
          return { ok: false, action: 'already_paved', message: 'Já é Ponte de Pedra.' };
        }
        if ((world.stone || 0) < PAVE_COST.stone) {
          return { ok: false, action: 'no_stone', message: `Pedra insuficiente (precisa ${PAVE_COST.stone}).` };
        }
        if (struct[idx] !== STRUCT.NONE || mat[idx] === MAT.ROCK) {
          return { ok: false, action: 'blocked', message: 'Aqui não dá para erguer ponte de pedra.' };
        }
        if (!world.bridgePaved) world.bridgePaved = new Uint8Array(size * size);
        world.stone -= PAVE_COST.stone;
        world.bridgePaved[idx] = 1;
        if (world.bridgeWear) world.bridgeWear[idx] = Math.max(world.bridgeWear[idx], BRIDGE_CONFIG.REINFORCED_AT);
        wakeTileRegion(world, idx);
        recomputeStats(world);
        return { ok: true, action: 'pave', idx, message: 'Ponte de Pedra permanente assentada!' };
      }
      if (world.paved && world.paved[idx] === 1) {
        return { ok: false, action: 'already_paved', message: 'Já está calçado.' };
      }
      if ((world.stone || 0) < PAVE_COST.stone) {
        return { ok: false, action: 'no_stone', message: `Pedra insuficiente (precisa ${PAVE_COST.stone}).` };
      }
      if (struct[idx] !== STRUCT.NONE || mat[idx] === MAT.ROCK || mat[idx] === MAT.WATER || water[idx] >= 0.15) {
        return { ok: false, action: 'blocked', message: 'Aqui não dá para calçar.' };
      }
      const fl = flora ? flora[idx] : FLORA.NONE;
      if (fl !== FLORA.NONE && fl !== FLORA.GRASS) {
        return { ok: false, action: 'occupied', message: 'Tem planta aqui: limpe o chão antes.' };
      }
      if (!world.paved) world.paved = new Uint8Array(size * size);
      world.stone -= PAVE_COST.stone;
      world.paved[idx] = 1;
      veg[idx] = 0;
      if (flora) flora[idx] = FLORA.NONE;
      clearDormantSeed(world, idx);
      dryFuel[idx] = 0;
      if (world.wear) world.wear[idx] = Math.max(world.wear[idx], TRAMPLE_CONFIG.ROAD_AT);
      wakeTileRegion(world, idx);
      recomputeStats(world);
      return { ok: true, action: 'pave', idx, message: 'Calçada assentada!' };
    }

    default:
      return { ok: false, action: 'unknown', message: `Ferramenta desconhecida: ${tool}` };
  }
}

// para onde a porta da cabana olha, por giro (0..3), em tiles da simulação
export const HUT_DOOR_DIR = [[0, 1], [-1, 0], [0, -1], [1, 0]];

/**
 * Onde vai a fogueirinha da cabana virada para rot: na frente da porta, um pouco de lado.
 * @returns {number} índice do tile, ou -1 se não há lugar
 */
export function hutFireSpot(world, x, y, rot) {
  const { size, struct, mat, water } = world;
  const [fx, fy] = HUT_DOOR_DIR[clampStructRot(rot)];
  const sx = -fy, sy = fx; // lado direito de quem sai pela porta
  const tries = [[3, 2], [4, 2], [3, -2], [4, 1], [4, -1], [4, 0]];
  for (const [f, s] of tries) {
    const tx = x + fx * f + sx * s;
    const ty = y + fy * f + sy * s;
    if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
    const ti = ty * size + tx;
    if (struct[ti] !== STRUCT.NONE || mat[ti] === MAT.ROCK || water[ti] >= 0.15) continue;
    const fl = world.flora ? world.flora[ti] : FLORA.NONE;
    if (fl !== FLORA.NONE && fl !== FLORA.GRASS) continue;
    return ti;
  }
  return -1;
}

export function canPlaceHutAt(world, x, y) {
  if (!world) return false;
  const { size, struct, mat, water } = world;
  if (x < 0 || y < 0 || x >= size || y >= size) return false;
  const idx = y * size + x;
  if (struct[idx] !== STRUCT.NONE || mat[idx] === MAT.ROCK || water[idx] >= 0.15) return false;
  if (isInsideSocialLot(world, x, y)) return false;
  for (let dy = -4; dy <= 4; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= size) continue;
    for (let dx = -4; dx <= 4; dx++) {
      const nx = x + dx;
      if (nx < 0 || nx >= size) continue;
      const st = struct[ny * size + nx];
      if (st === STRUCT.NONE) continue;
      const d = Math.hypot(dx, dy);
      if ((st === STRUCT.HUT || st === STRUCT.WAREHOUSE || st === STRUCT.WELL) && d < 5) return false;
      if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) return false;
    }
  }
  return true;
}

/**
 * Moradia do jogador: a primeira cabana é do guardião e pode ficar uma vaga
 * esperando o próximo morador (mais uma por morador/visitante sem casa).
 * Cabanas vagas antigas acima do limite são preservadas; só não nascem novas
 * até alguém ocupar uma. NPCs continuam podendo erguer a própria casa.
 */
export function playerHutBuildStatus(world) {
  if (!world?.struct) return { ok: false, vacant: 0, allowance: 0, message: 'Vale indisponível.' };
  const playerHuts = new Set((world.lots || [])
    .filter((lot) => lot?.job === 'player_hut' && Number.isInteger(lot.hutIdx) && lot.hutIdx >= 0)
    .map((lot) => lot.hutIdx));
  if (playerHuts.size === 0) {
    return { ok: true, vacant: 0, allowance: 1, message: 'A primeira cabana será a do guardião.' };
  }
  const occupied = new Set((world.villagers || [])
    .filter((v) => Number.isInteger(v?.homeIdx) && v.homeIdx >= 0)
    .map((v) => v.homeIdx));
  let vacant = 0;
  for (let idx = 0; idx < world.struct.length; idx++) {
    if (world.struct[idx] === STRUCT.HUT && !playerHuts.has(idx) && !occupied.has(idx)) vacant++;
  }
  const homeless = (world.villagers || []).filter((v) => !Number.isInteger(v?.homeIdx) || v.homeIdx < 0 || world.struct[v.homeIdx] !== STRUCT.HUT).length;
  const waitingVisitors = (world.visitors || []).filter((v) => v && (v.wantsMoveIn || v.stage >= 5)).length;
  const allowance = 1 + homeless + waitingVisitors;
  const ok = vacant < allowance;
  return {
    ok,
    vacant,
    allowance,
    message: ok
      ? 'Pode preparar uma cabana para o próximo morador.'
      : 'Já há uma cabana vaga esperando morador. Quando ela for ocupada, você pode erguer outra.'
  };
}

export function hutPotSpot(world, x, y, rot) {
  const { size, struct, mat, water } = world;
  const [fx, fy] = HUT_DOOR_DIR[clampStructRot(rot)];
  const sx = -fy, sy = fx;
  // Lado oposto da fogueira (esquerda de quem sai pela porta)
  const tries = [[3, -2], [4, -2], [2, -2], [3, -3], [4, -1]];
  for (const [f, s] of tries) {
    const tx = x + fx * f + sx * s;
    const ty = y + fy * f + sy * s;
    if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
    const ti = ty * size + tx;
    if (struct[ti] !== STRUCT.NONE || mat[ti] === MAT.ROCK || water[ti] >= 0.15) continue;
    const fl = world.flora ? world.flora[ti] : FLORA.NONE;
    if (fl !== FLORA.NONE && fl !== FLORA.GRASS) continue;
    return ti;
  }
  return -1;
}

export function placeHutAmenities(world, x, y, rot = 0) {
  const { size, struct, veg, flora } = world;
  const firePos = hutFireSpot(world, x, y, rot);
  if (firePos >= 0) placeFreeCampfire(world, firePos);
  const potPos = hutPotSpot(world, x, y, rot);
  if (potPos >= 0) {
    struct[potPos] = STRUCT.WATER_POT;
    if (!world.potWater) world.potWater = new Float32Array(size * size);
    world.potWater[potPos] = 0.6;
    veg[potPos] = 0;
    if (flora) flora[potPos] = FLORA.NONE;
    clearDormantSeed(world, potPos);
  }
  return { firePos, potPos };
}

function placeFreeCampfire(world, ti) {
  world.struct[ti] = STRUCT.CAMPFIRE;
  world.veg[ti] = 0;
  if (world.flora) world.flora[ti] = FLORA.NONE;
  if (world.plantAge) world.plantAge[ti] = 0;
  clearDormantSeed(world, ti);
  world.dryFuel[ti] = 0;
  world.fire[ti] = 0;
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
    struct[idx] === STRUCT.WINDBREAK ||
    isResinAlight(world, idx);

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
    // the 3D prop is a tree even if the sim cell changed under it: read the species as a tree
    const sp = speciesFor(FLORA.TREE, world.species ? world.species[idx] : 0);
    const hadFruit = ((world.plantFlags ? world.plantFlags[idx] : 0) & 4) !== 0;
    if (flora) flora[idx] = FLORA.STUMP;
    veg[idx] = 0.15;
    if (world.plantHp) world.plantHp[idx] = 0;
    if (world.plantStage) world.plantStage[idx] = 0;
    if (world.plantFlags) world.plantFlags[idx] = 0;
    if (world.plantAge) world.plantAge[idx] = 0;
    clearDormantSeed(world, idx);
    world.wood += sp.harvest.wood;
    const seedsGot = cutTreeSeeds(world, idx, hadFruit);
    addSeeds(world, sp, seedsGot);
    recomputeCoverFields(world);
    recomputeStats(world);
    return { ok: true, action: 'harvest', message: harvestTreeMessage(sp, seedsGot), species: sp.key };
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
    `Risco de tempestade de areia: ${Math.round((stats.sandRisk ?? 1) * 100)}%`,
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
  const RS = world.regionSize;
  const spans = world._activeSpans;

  const riseRate = Math.min(1, 1.45 * dt);
  const fallRate = Math.min(1, 0.70 * dt);

  for (let y = 0; y < size; y++) {
    const row = y * size;
    const span = spans[(y / RS) | 0];
    for (let k = 0; k < span.length; k += 2) for (let x = span[k]; x < span[k + 1]; x++) {
      const i = row + x;
      if (mat[i] === MAT.ROCK || struct[i] === STRUCT.WELL) continue;
      // lençol da região, interpolado entre as vizinhas (GDD §7.13)
      const wt = waterTableAt(world, x, y);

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

/** Chama fn(i) para cada célula das regiões acordadas e vizinhas (GDD §7.13). */
function forEachNearCell(world, fn) {
  const size = world.size, RS = world.regionSize, spans = world._nearSpans;
  for (let y = 0; y < size; y++) {
    const span = spans[(y / RS) | 0];
    const row = y * size;
    for (let k = 0; k < span.length; k += 2) {
      for (let x = span[k]; x < span[k + 1]; x++) fn(row + x);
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
      const pressure = Math.min(1.0, (world.regionAquifer[springRegion(world)] ?? 0) / 35);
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

  {
    // chove só nas regiões com clima de chuva (GDD §7.13)
    const rainWater = 0.011 * dt;
    const RS = world.regionSize, rw = world.regionW, rwx = world.regionWeather, spans = world._activeSpans;
    for (let y = 0; y < size; y++) {
    const span = spans[(y / RS) | 0];
    const rRow = ((y / RS) | 0) * rw;
    for (let k = 0; k < span.length; k += 2) for (let x = span[k]; x < span[k + 1]; x++) {
      const i = y * size + x;
      if (mat[i] === MAT.ROCK) continue;
      if (rwx[rRow + ((x / RS) | 0)] !== 3) continue;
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
  }

  _waterDelta.fill(0);
  const flowCoeff = Math.min(0.24, 0.22 * (dt / 0.1));
  // região dormindo não tem água: só os trechos acordados escoam (GDD §7.13)
  const flowSpans = world._activeSpans, flowRS = world.regionSize;

  for (let y = 0; y < size; y++) {
    const row = y * size;
    const span = flowSpans[(y / flowRS) | 0];
    for (let k = 0; k < span.length; k += 2) for (let x = span[k]; x < span[k + 1]; x++) {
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

  // a água só se move dentro das regiões acordadas e para a célula ao lado: aplica nelas e nas vizinhas
  forEachNearCell(world, (i) => {
    const nw = water[i] + _waterDelta[i];
    water[i] = nw < 0.0005 ? 0 : nw;
  });

  if (world.outflowMask) {
    const om = world.outflowMask;
    for (let i = 0; i < n; i++) {
      if (om[i] === 1 && water[i] > 0) {
        water[i] = Math.max(0, water[i] - Math.max(0.20, water[i] * 1.6) * dt);
      }
    }
  }
}

// quanto a célula que doa umidade perde do que a vizinha ganha. 1 = conserva (a água fica
// concentrada onde foi posta); antes era 0,25, e a umidade se multiplicava ao se espalhar
const MOISTURE_DONOR_LOSS = 0.6;
// fração do dia que é madrugada de orvalho (5h30–7h00)
const DAWN_FRACTION = 1.5 / 24;
// umidade por segundo de ecologia no clima de orvalho, debaixo de sombra ou mato
const DEW_WEATHER_MOISTURE = 0.01;
// o orvalho molha até DEW_CAP_BASE + DEW_CAP_SHADE × sombra (0,30 no aberto, 0,50 na sombra funda)
const DEW_CAP_BASE = 0.30;
const DEW_CAP_SHADE = 0.20;
const LIFT_R2 = ECOLOGY_CONFIG.TREE_LIFT_RADIUS * ECOLOGY_CONFIG.TREE_LIFT_RADIUS;

function stepMoistureDiffusion(world, dt) {
  const { size, hmap, water, moisture, mat, _moistDelta } = world;
  const n = size * size;
  _moistDelta.fill(0);
  const waterDiffRate = Math.min(0.28, 0.95 * dt);
  const soilDiffRate = Math.min(0.05, 0.10 * dt);
  const RS = world.regionSize, spans = world._activeSpans;

  for (let y = 0; y < size; y++) {
    const row = y * size;
    const span = spans[(y / RS) | 0];
    for (let k = 0; k < span.length; k += 2) for (let x = span[k]; x < span[k + 1]; x++) {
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
          if (!hasWater) _moistDelta[i] -= flux * MOISTURE_DONOR_LOSS;
        }
      }
      if (x > 0) {
        const nb = i - 1;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2) && mi > moisture[nb]) {
          const flux = (mi - moisture[nb]) * rate;
          _moistDelta[nb] += flux;
          if (!hasWater) _moistDelta[i] -= flux * MOISTURE_DONOR_LOSS;
        }
      }
      if (y + 1 < size) {
        const nb = i + size;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2) && mi > moisture[nb]) {
          const flux = (mi - moisture[nb]) * rate;
          _moistDelta[nb] += flux;
          if (!hasWater) _moistDelta[i] -= flux * MOISTURE_DONOR_LOSS;
        }
      }
      if (y > 0) {
        const nb = i - size;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2) && mi > moisture[nb]) {
          const flux = (mi - moisture[nb]) * rate;
          _moistDelta[nb] += flux;
          if (!hasWater) _moistDelta[i] -= flux * MOISTURE_DONOR_LOSS;
        }
      }
    }
  }

  forEachNearCell(world, (i) => {
    const d = _moistDelta[i];
    if (d !== 0) {
      const m = moisture[i] + d;
      moisture[i] = m < 0 ? 0 : m > 1 ? 1 : m;
    }
  });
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

const SUCCESSOR_ANGLE_OFFSETS = [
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
 * @param {object} [sp] species sprouting; its noSpreadRadius applies (defaults to the form's species)
 * @returns {boolean}
 */
export function canNaturallySproutAt(world, tx, ty, fl, sp = speciesFor(fl)) {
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
  if ((fl === FLORA.TREE || fl === FLORA.BUSH) && !biomeAllows(world, ni, sp)) return false;
  if (isTrodden(world, ni)) return false; // trilha da caravana ou pisoteio

  const keepOutR = ECOLOGY_CONFIG.CLEARING_KEEP_OUT_RADIUS;
  const wellKeepOutR = ECOLOGY_CONFIG.WELL_KEEP_OUT_RADIUS || keepOutR;
  if (world.wellX !== undefined && world.wellY !== undefined) {
    if (Math.hypot(x - world.wellX, y - world.wellY) <= wellKeepOutR) return false;
  }
  if (fl === FLORA.TREE && inWellNoTreeZone(world, x, y)) return false;
  const hutCells = world._hutCells;
  if (hutCells && hutCells.length > 0) {
    for (let k = 0; k < hutCells.length; k++) {
      const h = hutCells[k];
      if (Math.hypot(x - h.x, y - h.y) <= keepOutR) return false;
    }
  }

  if (flora && (fl === FLORA.TREE || fl === FLORA.BUSH)) {
    const noSpreadR = sp.noSpreadRadius;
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

function findOverflowDispersalTarget(world, x, y, fl, sp, minStep, maxStep) {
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
    if (!canNaturallySproutAt(world, tx, ty, fl, sp)) continue;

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


// dt = relógio da ecologia; realDt = relógio real (fogo)
function stepEvapAndGrowth(world, dt, isDawnDew, batchRest, realDt = dt, dewMul = isDawnDew ? 1 : 0) {
  const {
    size, seed, springX, springY,
    hmap, baseHmap, water, moisture, fertility, ash, veg, dryFuel, fire,
    shade, windShelter, struct, mat
  } = world;
  const flora = world.flora;
  const bioMul = biosphereGrowthMul(world) * (world._sleepGrowthMul || 1);

  const windStride = 4;
  const gw = Math.ceil(size / windStride) + 1;
  if (!world._windSpeedGrid || world._windSpeedGrid.length !== gw * gw) {
    world._windSpeedGrid = new Float32Array(gw * gw);
  }
  const windGrid = world._windSpeedGrid;
  if (!batchRest || (world._stepCount & 3) === 0) {
    // vento só onde a simulação anda (GDD §7.13)
    const RSw = world.regionSize, spansW = world._activeSpans;
    for (let ry = 0; ry < spansW.length; ry++) {
      const span = spansW[ry];
      if (!span.length) continue;
      const gy0 = (ry * RSw) >> 2, gy1 = (Math.min(size, (ry + 1) * RSw) - 1) >> 2;
      for (let gy = gy0; gy <= gy1; gy++) {
        const wy = gy * windStride;
        for (let k = 0; k < span.length; k += 2) {
          for (let gx = span[k] >> 2; gx <= (span[k + 1] - 1) >> 2; gx++) {
            windGrid[gy * gw + gx] = sampleWind(gx * windStride, wy, world.simTime, world.windAngle, world.windStrength).speed;
          }
        }
      }
    }
  }

  const sunPhase = (world.timeOfDay - 6.0) / 14.0;
  const sunFactor = (sunPhase > 0 && sunPhase < 1) ? Math.sin(sunPhase * Math.PI) : 0.04;
  const isNightTime = world.timeOfDay >= 21.0 || world.timeOfDay < 5.0;
  const RS = world.regionSize, rw = world.regionW, active = world.regionActive;
  const regionRecharge = world.regionStats.recharge;
  regionRecharge.fill(0);
  const regionLift = world.regionStats.lift;
  if (regionLift) regionLift.fill(0);
  const aqMax = world.aquiferMax ?? 100;
  const timeBucket = Math.floor(world.simTime * 2);

  let coverDirty = false;
  let needFirePass = false;

  // fogueira apagada (sem lenha) não aquece nem solta cinza
  const campfireCells = campfiresLit(world) ? (world._campfireCells || []) : [];
  const hutCells = world._hutCells || [];
  const hydroClusters = collectHydroClusterCores(world);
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
    const rRow = ((y / RS) | 0) * rw;
    // deserto estável dorme (GDD §7.13): só os trechos acordados
    const span = world._activeSpans[(y / RS) | 0];
    for (let k = 0; k < span.length; k += 2) for (let x = span[k]; x < span[k + 1]; x++) {
      const i = row + x;
      const rIdx = rRow + ((x / RS) | 0);
      if (mat[i] === MAT.ROCK && hmap[i] > 2.2) continue;
      // clima da região desta célula
      const weather = regionWeatherName(world, rIdx);
      const sandstormMul = weather === 'sandstorm' ? 1.55 : (weather === 'rain' ? 0.15 : 1.0);
      const dewRegimeMul = weather === 'dew' ? 1.45 : 1.0;
      const isNightFrost = isNightTime && weather !== 'rain';
      if (fire[i] > 0.05 || ash[i] > 0.005) {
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
        fire[i] = Math.max(0, fire[i] - 2.5 * realDt);
        if (sponge) {
          moisture[i] = Math.min(1, moisture[i] + 0.32 * dt);
          if (fl === FLORA.TREE || fl === FLORA.BUSH) {
            regionRecharge[rIdx] += speciesAt(world, i).rainSponge;
          } else if (fl === FLORA.GRASS) {
            regionRecharge[rIdx] += 0.032;
          } else {
            regionRecharge[rIdx] += 0.025;
          }
        } else if (hmap[i] <= -0.78) {
          moisture[i] = Math.min(0.65, moisture[i] + 0.18 * dt);
          regionRecharge[rIdx] += 0.001;
        } else {
          // areia morta é hidrofóbica: a chuva escorre, molha só a pele (não acorda a região) e não recarrega
          const cap = ECOLOGY_CONFIG.DEAD_SAND_RAIN_MOISTURE;
          if (moisture[i] < cap) moisture[i] = Math.min(cap, moisture[i] + 0.14 * dt);
        }
      }

      // orvalho é uma película: molha só até um teto, mais alto na sombra funda (GDD §7.16)
      const dewCap = DEW_CAP_BASE + DEW_CAP_SHADE * shade[i];
      if (moisture[i] < dewCap) {
        // madrugada (dewMul: 1 na madrugada; no Lab, espalhado o dia todo)
        if (dewMul > 0 && (shade[i] > 0 || windShelter[i] > 0.2)) {
          const dewBoost = (0.045 + 0.045 * shade[i] + 0.035 * windShelter[i]) * dewRegimeMul * dewMul * dt;
          moisture[i] = Math.min(dewCap, moisture[i] + dewBoost);
        }
        if (!isDawnDew && weather === 'dew' && (shade[i] > 0.1 || veg[i] > 0.25)) {
          moisture[i] = Math.min(dewCap, moisture[i] + DEW_WEATHER_MOISTURE * dt);
        }
      }

      const dxS = x - springX;
      const dyS = y - springY;
      const inSpringPool = world.springAwakened && world.springActive && dxS * dxS + dyS * dyS <= 2.25;

      // Perched surface water above the water table infiltrates into moisture and recharges sponge soil
      if (water[i] > 0.005 && !inSpringPool && hmap[i] >= waterTableAt(world, x, y)) {
        const isSwale = hmap[i] < baseHmap[i] - 0.12;
        if (isSwale || sponge) {
          const absorbed = Math.min(water[i], 0.012 * dt);
          if (absorbed > 0) {
            water[i] -= absorbed;
            moisture[i] = Math.min(1, moisture[i] + absorbed * 1.6);
            regionRecharge[rIdx] += (absorbed / dt) * (sponge ? 1.5 : 0.8);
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
          // the stump keeps its species id, so it regrows into the same tree
          const sp = speciesAt(world, i);
          veg[i] = Math.min(0.28, veg[i] + sp.stumpRegrowRate * dt);
          if (veg[i] >= 0.28) {
            flora[i] = FLORA.TREE;
            if (plantStage) plantStage[i] = 0;
            if (plantFlags) plantFlags[i] = 1;
            if (plantHp) plantHp[i] = sp.stumpRegrowHp;
            if (plantAge) plantAge[i] = 0;
            clearDormantSeed(world, i);
            coverDirty = true;
          }
        }
      } else if (fl === FLORA.DRY_BUSH || fl === FLORA.DRY_TREE) {
        if (plantAge) {
          plantAge[i] += dt * (weather === 'sandstorm' ? 2.5 : 1.0);
          const sp = speciesAt(world, i);
          if (plantAge[i] >= sp.dry.decay) {
            const diedAdult = plantFlags ? (plantFlags[i] & FLAG_DIED_ADULT) !== 0 : false;
            flora[i] = FLORA.NONE;
            veg[i] = 0;
            dryFuel[i] = 0;
            if (plantHp) plantHp[i] = 0;
            if (plantStage) plantStage[i] = 0;
            if (plantFlags) plantFlags[i] = 0;
            plantAge[i] = 0;
            fertility[i] = Math.min(1, fertility[i] + sp.dry.fertility);
            if (
              world.dormantSeed &&
              world.dormantTimer &&
              diedAdult &&
              biomeAllows(world, i, sp) &&
              (!sp.dry.dormantNeedsClearance || !hasPlantMatching(world, x, y, sp.noSpreadRadius, i, false, sp.form))
            ) {
              dropDormantSeed(world, i, sp);
            }
            coverDirty = true;
          }
        }
      } else if ((fl === FLORA.BUSH || fl === FLORA.TREE) && plantHp && plantStage && plantFlags) {
        const sp = speciesAt(world, i);
        const maxHp = sp.maxHp;
        const adultStage = sp.stageVeg.length;
        let stage = plantStage[i];
        let inferred = stageFromVeg(sp, veg[i]);
        if (
          sp.crowdLock &&
          inferred >= adultStage &&
          stage < adultStage &&
          hasPlantMatching(world, x, y, sp.noSpreadRadius, i, true, sp.form)
        ) {
          // crown shyness: hold the last stage back while another adult stands too close
          inferred = adultStage - 1;
          // capVeg sits slightly below the threshold so Float32Array rounding stays under it
          veg[i] = Math.min(veg[i], sp.crowdLock.capVeg);
          coverDirty = true;
        }
        if (inferred > stage) {
          stage = inferred;
          plantStage[i] = stage;
          coverDirty = true;
        }

        const radius = getPlantRadius(fl, stage, sp);
        const soilScore = getSoilRetention(world, i);
        const netScore = (networkScore && networkScore[i]) || getPlantNetworkWeight(fl, stage, sp);
        const netFactor = Math.min(1, netScore / ECOLOGY_CONFIG.GROVE_STABILITY_TARGET);

        // Check nearby water within searchR = Math.max(1.6, radius) (and up to 2.0 for frost shelter)
        const searchR = Math.max(1.6, radius);
        const scanR = Math.max(2.0, searchR, sp.bankReach);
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
          // árvore adulta e saudável puxa água do lençol para o chão das raízes (GDD §7.16)
          // arbusto sozinho não puxa água, mas em rede estável gera uma cruz (+) de umidade
          const inStableNet = netScore >= ECOLOGY_CONFIG.GROVE_STABILITY_TARGET;
          let liftFloor = 0;
          let liftR = 0;
          if (regionLift && plantHp[i] >= maxHp * ECOLOGY_CONFIG.TREE_LIFT_MIN_HP) {
            const aqRatio = world.regionAquifer[rIdx] / aqMax;
            if (aqRatio >= ECOLOGY_CONFIG.TREE_LIFT_MIN_AQUIFER) {
              if (fl === FLORA.TREE && stage >= 1) {
                liftFloor = ECOLOGY_CONFIG.TREE_LIFT_FLOOR_MIN + ECOLOGY_CONFIG.TREE_LIFT_FLOOR_PER_AQUIFER * aqRatio;
                liftR = ECOLOGY_CONFIG.TREE_LIFT_RADIUS;
              } else if (fl === FLORA.BUSH && inStableNet) {
                liftFloor = ECOLOGY_CONFIG.TREE_LIFT_FLOOR_MIN + ECOLOGY_CONFIG.TREE_LIFT_FLOOR_PER_AQUIFER * aqRatio;
                liftR = 1.0;
              }
            }
          }
          const liftR2 = liftR * liftR;
          const liftRate = ECOLOGY_CONFIG.TREE_LIFT_RATE * dt;
          let lifted = 0;
          const loopR = liftFloor > 0 ? Math.max(radius, liftR) : radius;
          const rInt = Math.ceil(loopR);
          const r2 = radius * radius;
          for (let oy = -rInt; oy <= rInt; oy++) {
            const ny = y + oy;
            if (ny < 0 || ny >= size) continue;
            for (let ox = -rInt; ox <= rInt; ox++) {
              const d2 = ox * ox + oy * oy;
              const inRootScan = d2 <= r2;
              const inLiftZone = liftFloor > 0 && d2 <= liftR2;
              if (!inRootScan && !inLiftZone) continue;
              const nx = x + ox;
              if (nx < 0 || nx >= size) continue;
              const ni = ny * size + nx;
              if (mat[ni] === MAT.ROCK && hmap[ni] > 2.2) continue;
              if (inRootScan) {
                const avail = Math.min(1, moisture[ni] + water[ni] * 0.8);
                availSum += avail;
                if (avail > maxAvail) maxAvail = avail;
                sampleCount++;
                const moistFloor = hasNeighborWater(water, size, nx, ny) ? 0.15 : 0;
                if (moisture[ni] > moistFloor) {
                  moisture[ni] = Math.max(moistFloor, moisture[ni] - consumeRate);
                }
              }
              if (inLiftZone && moisture[ni] < liftFloor) {
                const add = Math.min(liftFloor - moisture[ni], liftRate);
                moisture[ni] += add;
                lifted += add;
                if (inStableNet && fertility[ni] < 0.18) {
                  fertility[ni] = Math.min(0.18, fertility[ni] + 0.02 * dt);
                }
              }
            }
          }
          if (lifted > 0) regionLift[rIdx] += lifted;
        }

        const avgAvail = sampleCount > 0 ? availSum / sampleCount : 0;
        let effectiveMoist = avgAvail * 0.65 + maxAvail * 0.35;
        let bankPull = 0;
        if (nearWaterDist <= sp.bankReach) {
          bankPull = sp.bankPull;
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
        if (sp.soilFloor > soilRetentionMul) {
          // sand-tolerant roots (algaroba) don't suffer poor soil below this floor
          soilRetentionMul = sp.soilFloor;
        }
        const rootBase = atStage(sp.rootPull, stage);
        const netRootMul = 1.0 + 0.90 * netFactor;
        const rootPull = rootBase * effectiveMoist * soilRetentionMul * netRootMul;
        const canopyCondensation = 0.45 * netFactor * (stage >= 1 ? 1.0 : 0.4);

        const baseThirst = atStage(sp.thirst, stage);
        const weatherThirstMul =
          weather === 'sandstorm' ? 1.35 :
          weather === 'rain' ? 0.10 :
          weather === 'dew' ? 0.55 : 1.0;
        const microRelief = 1 - 0.65 * netFactor;
        const waitingWater = Boolean(sp.growMinMoisture) && stage === 0 && moisture[i] < sp.growMinMoisture && water[i] <= 0.02;
        const thirst = baseThirst * weatherThirstMul * microRelief * (waitingWater ? 0.12 : 1.0);

        let weatherRecharge = 0;
        if (weather === 'rain') {
          weatherRecharge = sp.recharge.rain;
        } else {
          if (dewMul > 0) {
            const coverBoost = 0.7 + 0.3 * Math.max(shade[i], windShelter[i]);
            weatherRecharge += sp.recharge.dawnDew * coverBoost * dewMul;
          }
          if (!isDawnDew && weather === 'dew') weatherRecharge += sp.recharge.dew;
        }

        // Geada noturna afeta apenas plantações (STRUCT.CROP), não flora nativa do vale
        const frostDrain = 0;

        // o fogo queima no relógio real; o resto, no da ecologia
        const fireDrain = fire[i] > 0.05 ? 18.0 : 0;
        let hpRate = rootPull + bankPull + canopyCondensation + weatherRecharge - thirst - frostDrain;
        // Cerca-viva em linha/diagonal (4+): economiza sede e umedece apenas as pontas livres em T;
        // Suculenta adulta/hidratada: reservatório 5x5; Baga: consome umidade do solo.
        if (fl === FLORA.BUSH) {
          if (sp.moistureDrain > 0 && moisture[i] > 0) {
            moisture[i] = Math.max(0, moisture[i] - sp.moistureDrain * dt);
          }
          if (sp.id === SPECIES.HEDGE_BUSH && isHedgeInLine(world, x, y)) {
            if (hpRate < 0 && frostDrain === 0) hpRate *= 0.45;
            if (veg[i] >= 0.35 && (moisture[i] >= 0.16 || water[i] > 0.02)) {
              const tips = getHedgeTipTargets(world, x, y);
              for (let t = 0; t < tips.length; t++) {
                const tx = tips[t][0];
                const ty = tips[t][1];
                if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
                const ti = ty * size + tx;
                if (mat[ti] === MAT.ROCK) continue;
                if (moisture[ti] < 0.34) moisture[ti] = Math.min(0.34, moisture[ti] + 0.06 * dt);
              }
            }
          } else if (sp.id === SPECIES.HYDRO_BUSH && (stage >= 1 || veg[i] >= 0.45) && (moisture[i] >= 0.14 || water[i] > 0.02 || hydroClusters.members.has(i))) {
            if (hpRate < 0.25 && frostDrain === 0) hpRate = 0.25;
            if (moisture[i] < 0.62) moisture[i] = Math.min(0.62, moisture[i] + 0.10 * dt);
            for (let oy = -2; oy <= 2; oy++) {
              const ny = y + oy;
              if (ny < 0 || ny >= size) continue;
              for (let ox = -2; ox <= 2; ox++) {
                if (ox === 0 && oy === 0) continue;
                const nx = x + ox;
                if (nx < 0 || nx >= size) continue;
                const ni = ny * size + nx;
                if (mat[ni] === MAT.ROCK) continue;
                const cheb = Math.max(Math.abs(ox), Math.abs(oy));
                const cap = cheb <= 1 ? 0.42 : 0.28;
                const rate = cheb <= 1 ? 0.07 : 0.04;
                if (moisture[ni] < cap) moisture[ni] = Math.min(cap, moisture[ni] + rate * dt);
              }
            }
          }
        }
        let nextHp = plantHp[i] + hpRate * dt;
        if (hpRate > 0 && weather !== 'rain' && netScore < ECOLOGY_CONFIG.GROVE_STABILITY_TARGET) {
          nextHp = Math.min(nextHp, Math.max(plantHp[i], maxHp * 0.96));
        }
        nextHp -= fireDrain * realDt;
        let hp = Math.min(maxHp * 1.72, nextHp);
        plantHp[i] = hp;

        if (hp <= 0) {
          const regrow = sp.death.regrow;
          if (regrow && stage >= 1 && (plantFlags[i] & 1) === 0) {
            // first severe drought kills the crown once: back to a sprout (flag bit 1 = already regrown)
            plantStage[i] = 0;
            veg[i] = regrow.veg;
            plantFlags[i] = 1 | FLAG_WAS_ADULT;
            plantHp[i] = regrow.hp;
            if (plantAge) plantAge[i] = 0;
            coverDirty = true;
          } else {
            const wasAdult = stage >= adultStage || (plantFlags[i] & FLAG_WAS_ADULT) !== 0;
            if (stage === 0 && !wasAdult) {
              // brotinho que seca não vira árvore morta: some e deixa um pouco de palha
              flora[i] = FLORA.NONE;
              dryFuel[i] = Math.max(dryFuel[i], 0.12);
              veg[i] = 0;
              plantHp[i] = 0;
              plantStage[i] = 0;
              plantFlags[i] = 0;
              if (plantAge) plantAge[i] = 0;
              if (world.species) world.species[i] = 0;
              coverDirty = true;
              continue;
            }
            flora[i] = DRY_FORM[sp.form];
            dryFuel[i] = sp.death.dryFuel;
            veg[i] = sp.death.dryVeg;
            plantHp[i] = 0;
            // a planta seca fica em pé do tamanho que tinha (a que já foi adulta e rebrotou, no mínimo jovem)
            plantStage[i] = Math.max(stage, wasAdult ? 1 : 0);
            // muda que seca perde a semente; adulta deixa uma ao apodrecer
            plantFlags[i] = wasAdult ? FLAG_DIED_ADULT : 0;
            if (plantAge) plantAge[i] = 0;
            coverDirty = true;
          }
        } else {
          if (sp.lifespan && stage >= adultStage && plantAge) {
            plantAge[i] += dt;
            // Arbustos são imortais por velhice (só morrem se secarem longe de água)
            if (fl !== FLORA.BUSH && plantAge[i] >= lifeAgeSeconds(sp)) {
              // morre de velhice: seca em pé e, ao apodrecer, deixa uma semente dormente
              flora[i] = DRY_FORM[sp.form];
              dryFuel[i] = sp.death.dryFuel;
              veg[i] = sp.death.dryVeg;
              plantHp[i] = 0;
              plantStage[i] = stage; // seca em pé do tamanho de adulta
              plantFlags[i] = FLAG_DIED_ADULT;
              plantAge[i] = 0;
              coverDirty = true;
              continue;
            }
          }

          if (fire[i] <= 0.01) {
            if (stage >= 1 && hp >= maxHp * 0.45) {
              const litterR = sp.litterRadius;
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
                    !isTrodden(world, ni) &&
                    water[ni] < 0.18 &&
                    fertility[ni] < sp.litterCap
                  ) {
                    fertility[ni] = Math.min(sp.litterCap, fertility[ni] + sp.litterRate * dt);
                  }
                }
              }
            }

            const hasWaterToGrow = !sp.growMinMoisture || moisture[i] >= sp.growMinMoisture || water[i] > 0.02;
            if (hp >= maxHp * 0.40 && hasWaterToGrow) {
              const growRate = (1 + 1.5 * fertility[i]) * (0.5 + 0.5 * Math.max(moisture[i], hp / maxHp));
              const prevV = veg[i];
              const botanistMul = (world.playerProfession === 'botanist' && moisture[i] >= 0.45) ? 1.25 : 1.0;
              const growth = sp.growSpeed * growRate * bioMul * botanistMul * dt;
              veg[i] = Math.min(1, prevV + growth);
              fertility[i] = Math.max(0, fertility[i] - growth * 0.08);

              // advance through stages; the last one waits on the crowd lock (crown shyness)
              for (let s = stage; s < adultStage; s++) {
                if (
                  s === adultStage - 1 &&
                  sp.crowdLock &&
                  veg[i] >= sp.crowdLock.checkFrom &&
                  hasPlantMatching(world, x, y, sp.noSpreadRadius, i, true, sp.form)
                ) {
                  veg[i] = Math.min(veg[i], sp.crowdLock.capVeg);
                  break;
                }
                if (veg[i] < sp.stageVeg[s]) break;
                plantStage[i] = s + 1;
                stage = s + 1;
                if (stage >= adultStage) plantFlags[i] |= FLAG_WAS_ADULT;
                coverDirty = true;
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
            // fruto: 1 a cada fruitEveryDays enquanto viver (GDD §7.12). Floresce antes, o fruto
            // maduro fica pendurado e depois cai a favor do vento como semente dormente.
            if (stage >= adultStage && world.fruitTimer) {
              if (hp >= maxHp * 0.6) world.fruitTimer[i] += dt;
              const interval = fruitIntervalSeconds(sp);
              const t = world.fruitTimer[i];
              if (t >= interval * FRUIT_CYCLE.FALL_AT) {
                const disp = sp.dispersal;
                // no miolo de um bosque cheio o fruto apodrece ali mesmo (só a borda avança)
                if (countNearbyLivingFlora(world, x, y, disp.neighborRadius, fl) < disp.neighborLimit) {
                  const landIdx = findOverflowDispersalTarget(world, x, y, fl, sp, disp.minStep, disp.maxStep);
                  if (landIdx >= 0) dropDormantSeed(world, landIdx, sp);
                }
                world.fruitTimer[i] = 0;
                plantFlags[i] &= ~6;
                coverDirty = true;
              } else if (t >= interval) {
                // Cerca-viva e Suculenta colhem semente automaticamente ao maturar
                if (sp.id === SPECIES.HEDGE_BUSH || sp.id === SPECIES.HYDRO_BUSH) {
                  addSeeds(world, sp, 1);
                  world.fruitTimer[i] = 0;
                  plantFlags[i] &= ~6;
                  coverDirty = true;
                } else {
                  if ((plantFlags[i] & 4) === 0) coverDirty = true;
                  plantFlags[i] |= 6;
                }
              } else if (t >= interval * FRUIT_CYCLE.BLOOM_FROM) {
                if ((plantFlags[i] & 2) === 0) coverDirty = true;
                plantFlags[i] = (plantFlags[i] | 2) & ~4;
              } else {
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
            const growth = baseSpeed * growRate * bioMul * dt;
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
                  !isTrodden(world, ni) &&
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
        veg[i] < 0.02 &&
        struct[i] === STRUCT.NONE &&
        !isTrodden(world, i) &&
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
      // semente dormente: espera no chão nu ou sob a grama e brota quando o solo umedece (GDD §7.12)
      if (
        (fl === FLORA.NONE || fl === FLORA.GRASS) &&
        world.dormantSeed &&
        world.dormantTimer &&
        world.dormantSeed[i] > 0 &&
        struct[i] === STRUCT.NONE &&
        !isTrodden(world, i) &&
        fire[i] <= 0.01 &&
        water[i] < 0.18 &&
        mat[i] !== MAT.ROCK
      ) {
        // a semente espera no chão indefinidamente (GDD §7.12); só some se a muda secar
        if (world.dormantTimer[i] > 0) {
          world.dormantTimer[i] = Math.max(0, world.dormantTimer[i] - dt);
        } else if (
          moisture[i] >= ECOLOGY_CONFIG.DORMANT_GERMINATE_MOISTURE &&
          !(
            world.wellX !== undefined &&
            world.wellY !== undefined &&
            Math.hypot(x - world.wellX, y - world.wellY) <= ECOLOGY_CONFIG.WELL_KEEP_OUT_RADIUS
          )
        ) {
          // dormantSeed holds the form (BUSH/TREE), dormantSpecies the species id
          const sp = speciesFor(world.dormantSeed[i], world.dormantSpecies ? world.dormantSpecies[i] : 0);
          if (
            sp &&
            (sp.form === FLORA.BUSH || sp.form === FLORA.TREE) &&
            !(sp.form === FLORA.TREE && inWellNoTreeZone(world, x, y)) &&
            biomeAllows(world, i, sp) &&
            (!sp.dry.dormantNeedsClearance || !hasPlantMatching(world, x, y, sp.noSpreadRadius, i, false, sp.form))
          ) {
            clearDormantSeed(world, i);
            flora[i] = sp.form;
            setSpecies(world, i, sp);
            veg[i] = sp.germinated.veg;
            if (plantStage) plantStage[i] = 0;
            if (plantHp) plantHp[i] = sp.germinated.hp;
            if (plantFlags) plantFlags[i] = 1;
            if (plantAge) plantAge[i] = 0;
            dryFuel[i] = 0;
            coverDirty = true;
          }
        }
      }
    }
  }

  return { coverDirty, needFirePass };
}

// a living resinous tree (cipreste) burns like dry fuel once its soil dries out
const RESIN_IGNITE_MOISTURE = 0.25;
function isResinAlight(world, i) {
  if (!world.flora || world.flora[i] !== FLORA.TREE || world.moisture[i] >= RESIN_IGNITE_MOISTURE) return false;
  return speciesAt(world, i).resin === true;
}

function stepFireAndAsh(world, dt) {
  const {
    size, seed, water, moisture, fertility, ash, veg, dryFuel, fire, struct, _fireDelta
  } = world;
  const n = size * size;
  const timeBucket = Math.floor(world.simTime * 2);
  let coverDirty = false;

  _fireDelta.fill(0);
  const fireRS = world.regionSize, fireSpans = world._activeSpans;

  for (let y = 0; y < size; y++) {
    const row = y * size;
    const span = fireSpans[(y / fireRS) | 0];
    for (let k = 0; k < span.length; k += 2) for (let x = span[k]; x < span[k + 1]; x++) {
      const i = row + x;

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
            struct[ni] === STRUCT.WINDBREAK ||
            isResinAlight(world, ni);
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

function stepAquifer(world, dt, isDawnDew, dewMul = isDawnDew ? 1 : 0) {
  const sr = springRegion(world);
  const springBefore = world.regionAquifer[sr];
  stepRegionAquifers(world, dt, isDawnDew, dewMul);
  const springHp = world.regionAquifer[sr];

  // a nascente desperta e seca pelo lençol da região dela (GDD §7.13)
  if (!world.springAwakened && Math.max(springBefore, springHp) >= 75) {
    awakenSpring(world);
  }
  if (world.springAwakened) {
    if (springHp <= 2) {
      world.springActive = false;
    } else if (!world.springActive && springHp >= 12) {
      world.springActive = true;
    }
  }
}

function stepCore(world, dt, batchRest = false) {
  if (world.collapsed || dt <= 0) return;

  const { size, seed, water, moisture, fertility, ash, mat } = world;
  const n = size * size;

  world.simTime += dt;
  const isNightClock = world.timeOfDay >= 18 || world.timeOfDay < 6;
  const clockMul = isNightClock ? 2.5 : 1.0;
  world.timeOfDay += (dt * clockMul * 24) / CLOCK_SECONDS_PER_DAY;
  if (world.timeOfDay >= 24) {
    world.timeOfDay -= 24;
    world.day += 1;
  }

  // alguém mexeu em world.aquiferHp por fora (teste, depuração): vale para todas as regiões
  syncExternalAquifer(world);
  // clima de cada região pelo verde em volta; world.weather é o da região do jogador
  const weather = resolveRegionWeather(world);

  if (!world.windOverride) {
    const rawWindAngle = seed * 0.73 + world.simTime * 0.0085 + 0.85 * Math.sin(world.simTime * 0.0031 + seed * 0.19);
    world.windAngle = ((rawWindAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const slowFront = 0.5 + 0.5 * Math.sin(world.simTime * 0.011 + seed * 0.31);
    const medWave = 0.5 + 0.5 * Math.sin(world.simTime * 0.037 + seed * 0.13);
    const calmDip = Math.pow(slowFront, 1.45);
    let targetWind = 0.08 + calmDip * 0.34 + medWave * 0.14; // ~0.08..0.56 normally
    // ~0.72..0.96 no vale nu; enfraquece conforme o vale se firma
    if (weather === 'sandstorm') targetWind = (0.72 + medWave * 0.24) * (0.7 + 0.3 * (world.stats.sandRisk ?? 1));
    else if (weather === 'dew') targetWind *= 0.55; // calm misty dawn
    else if (weather === 'rain') targetWind = 0.24 + medWave * 0.22; // steady rain breeze
    world.windStrength = Math.max(0.05, Math.min(1.0, targetWind));
  }

  // ritmo (GDD §7.12): água, solo, plantas e aquífero andam no relógio da ecologia;
  // dia, clima, vento e fogo, no relógio real
  const ecoDt = dt * ecoScale(world);
  stepWaterHydraulics(world, ecoDt, weather);
  // Bloco C2: Oásis natural nunca seca; Poço no Oásis aumenta rendimento + anel úmido no pé do Oásis
  if (Array.isArray(world.oasisCells) && world.oasisCells.length > 0) {
    const minW = world.wellBoosted ? 0.50 : 0.34;
    const minM = world.wellBoosted ? 0.85 : 0.68;
    const S = world.size;
    for (let k = 0; k < world.oasisCells.length; k++) {
      const oi = world.oasisCells[k];
      if (oi >= 0 && oi < world.water.length) {
        if (world.water[oi] < minW) world.water[oi] = minW;
        if (world.moisture[oi] < minM) world.moisture[oi] = minM;
        const ox0 = oi % S;
        const oy0 = (oi / S) | 0;
        for (let dy = -2; dy <= 2; dy++) {
          const ny = oy0 + dy;
          if (ny < 0 || ny >= S) continue;
          for (let dx = -2; dx <= 2; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = ox0 + dx;
            if (nx < 0 || nx >= S) continue;
            const ni = ny * S + nx;
            if (world.mat[ni] === MAT.ROCK || world.water[ni] > 0.25) continue;
            const d2 = dx * dx + dy * dy;
            const ringM = d2 <= 2 ? 0.44 : 0.32;
            if (world.moisture[ni] < ringM) world.moisture[ni] = ringM;
          }
        }
      }
    }
  }
  // Vasos d'água das cabanas: irrigam o lote todo (9x9 ao redor da cabana) + 1 tile de borda extra (11x11)
  stepOasisEvolution(world, dt, ecoDt);
  const potDrainMult = (world.oasisPhase || 1) >= 3 ? 0.5 : 1.0;
  if (world.potWater) {
    const S = world.size;
    for (let pi = 0; pi < world.struct.length; pi++) {
      if (world.struct[pi] !== STRUCT.WATER_POT || world.potWater[pi] <= 0.01) continue;
      const px0 = pi % S;
      const py0 = (pi / S) | 0;
      // Centraliza a irrigação na cabana dona do lote (ou no próprio vaso se for cisterna isolada)
      let cx = px0, cy = py0;
      let bestHutD = 4.2;
      for (let hy = Math.max(0, py0 - 3); hy <= Math.min(S - 1, py0 + 3); hy++) {
        for (let hx = Math.max(0, px0 - 3); hx <= Math.min(S - 1, px0 + 3); hx++) {
          if (world.struct[hy * S + hx] === STRUCT.HUT) {
            const d = Math.hypot(hx - px0, hy - py0);
            if (d < bestHutD) {
              bestHutD = d;
              cx = hx;
              cy = hy;
            }
          }
        }
      }
      for (let dy = -5; dy <= 5; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= S) continue;
        for (let dx = -5; dx <= 5; dx++) {
          const nx = cx + dx;
          if (nx < 0 || nx >= S) continue;
          const ni = ny * S + nx;
          if (world.mat[ni] === MAT.ROCK || world.water[ni] > 0.25) continue;
          if (world.moisture[ni] < 0.42) world.moisture[ni] = Math.min(0.42, world.moisture[ni] + 0.14 * ecoDt);
        }
      }
      world.potWater[pi] = Math.max(0, world.potWater[pi] - 0.0018 * potDrainMult * dt);
    }
  }
  stepMoistureDiffusion(world, ecoDt);
  // marcas de pisoteio e pontes orgânicas (2x mais lentas para decair) somem sem uso no relógio do dia
  stepTrampleDecay(world, dt);
  stepBridgeDecay(world, dt);
  // fogueiras queimam lenha no relógio do dia (GDD §7.15)
  stepCampfireFuel(world, dt);
  // Bloco D: roças, moradores (A* + pisoteio), oficinas, fauna dispersora e caravana
  stepVillageSystems(world, dt, ecoDt);

  const isDawnDew = world.timeOfDay >= 5.5 && world.timeOfDay <= 7.0;
  world.dewPulseActive = isDawnDew;
  // no Lab passam ~12 dias de ecologia por dia do relógio: as 12 madrugadas viram orvalho
  // espalhado (senão é uma pancada que transborda e 11 dias secos; GDD §7.16)
  const ecoDaysPerClockDay = ecoScale(world) * CLOCK_SECONDS_PER_DAY / ECO_SECONDS_PER_DAY;
  const dewMul = ecoDaysPerClockDay > 1.5 ? DAWN_FRACTION : (isDawnDew ? 1 : 0);

  const evapResult = stepEvapAndGrowth(world, ecoDt, isDawnDew, batchRest, dt, dewMul);
  let coverDirty = evapResult.coverDirty;

  if (evapResult.needFirePass) {
    if (stepFireAndAsh(world, dt)) {
      coverDirty = true;
    }
  }

  if (!batchRest) {
    const RS = world.regionSize, spans = world._activeSpans;
    for (let y = 0; y < size; y++) {
      const span = spans[(y / RS) | 0];
      for (let k = 0; k < span.length; k += 2) {
        for (let x = span[k]; x < span[k + 1]; x++) updateCellMaterial(mat, water, fertility, ash, moisture, y * size + x);
      }
    }
  }

  world._stepCount = (world._stepCount || 0) + 1;
  if (coverDirty || (!batchRest && world._stepCount % 10 === 0)) {
    recomputeCoverFields(world);
  }
  // só as regiões acordadas e as vizinhas mudam neste passo (GDD §7.13)
  recomputeStats(world, true);
  stepAquifer(world, ecoDt, isDawnDew, dewMul);
  if (!batchRest) {
    updateWorldFacts(world);
  }

  if (
    world.day >= 2 &&
    world.stats.vegCount === 0 &&
    totalSeeds(world) <= 0 &&
    !world.springActive &&
    Math.max(...world.regionAquifer) < 3 &&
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
  stepNpcDirector(world, clampedDt);
}

/**
 * Advance simulation in fixed 0.5s sub-steps until ~5.8h the next morning (triggering dawn dew).
 * Deterministically capped so resting across a full cycle finishes in < 20 ms.
 * @param {object} world
 */
export function restUntilDawn(world) {
  if (world.collapsed) return;

  const targetDay = world.timeOfDay < 6.0 ? world.day : world.day + 1;
  const remainingHours = Math.max(0.5, (targetDay - world.day) * 24 + (5.9 - world.timeOfDay));
  const nightRealSec = Math.max(4, Math.min(180, remainingHours * (CLOCK_SECONDS_PER_DAY / (24 * 2.5))));
  const nightSteps = 12;
  const stepSec = nightRealSec / nightSteps;

  world._sleepGrowthMul = 2.0;
  try {
    for (let s = 0; s < nightSteps; s++) {
      if (world.collapsed) break;
      if (world.day > targetDay || (world.day === targetDay && world.timeOfDay >= 5.9)) break;
      stepCore(world, stepSec, true);
    }
    if (!world.collapsed && (world.day < targetDay || (world.day === targetDay && world.timeOfDay < 5.9))) {
      world.day = targetDay;
      world.timeOfDay = 5.9;
    }
    for (let s = 0; s < 2; s++) {
      if (world.collapsed || world.timeOfDay >= 6.1) break;
      stepCore(world, 0.5, true);
    }
  } finally {
    world._sleepGrowthMul = 1;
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
