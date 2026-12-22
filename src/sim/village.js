/**
 * DewKeeper Village, Crops, Workshops, Fauna & Caravans (Bloco D — GDD §7.1, §7.3, §7.10, §7.11, §8).
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */
import { FLORA, MAT, STRUCT, SPECIES, addSeeds, speciesByKey } from './world.js';
import { CLOCK_SECONDS_PER_DAY, getBiosphereEra } from './flora.js';
import { pruneAt, FIREWOOD_CONFIG } from './firewood.js';
import { tramplePass, wakeTileRegion, wearStage, WEAR_STAGE, BRIDGE_CONFIG } from './trample.js';
import { findPath } from './pathfind.js';
import { hash2i } from './rng.js';
import { claimModularLot, findNextModularLot, findOrganicModularSpot, isNpcBuildSpotClearOfOasis, nearestRoadRotation, NPC_OASIS_MIN_BUILD_DISTANCE } from './city-grid.js';
import { placeHutAmenities } from './step.js';
import { advanceHutUpgrade, hasVillageBuilder } from './house-upgrades.js';
import { villagerHasTech } from './tech-tree.js';
import { pickUniqueCatalogEntry, getCatalogEntry, checkSpawnRequirement } from './villager-catalog.js';
import { getAvailableStock } from './interiors.js';
import { faunaById, CAT_VARIANTS, CHICKEN_VARIANTS } from './fauna-catalog.js';
import { stepVisitors } from './visitors.js';
import { stepCaravanSystem, executeCaravanDeal } from './commerce.js';
import { canDirectorAllowArrival, recordDirectorArrival } from './npc-director.js';

export const VILLAGE_COSTS = {
  crop: { wood: 1, stone: 0 },
  kiln: { wood: 2, stone: 3 },
  oven: { wood: 1, stone: 4 },
  smith: { wood: 3, stone: 4 }
};

/**
 * Plant a dedicated crop bed (STRUCT.CROP), separate from environmental flora (Bloco D1).
 */
export function plantCrop(world, x, y) {
  const { size, mat, water, moisture, struct, flora, crops } = world;
  if (x < 0 || y < 0 || x >= size || y >= size) return { ok: false, action: 'bounds', message: 'Fora do mapa.' };
  const idx = y * size + x;
  if ((world.wood || 0) < VILLAGE_COSTS.crop.wood) {
    return { ok: false, action: 'no_wood', message: 'Precisa 1 🪵 para cercar o canteiro.' };
  }
  if (struct[idx] !== STRUCT.NONE || mat[idx] === MAT.ROCK || water[idx] >= 0.20) {
    return { ok: false, action: 'blocked', message: 'Terreno impróprio para canteiro.' };
  }
  if (moisture[idx] < 0.15) {
    return { ok: false, action: 'dry', message: 'Regue o chão antes de abrir o canteiro.' };
  }
  world.wood -= VILLAGE_COSTS.crop.wood;
  struct[idx] = STRUCT.CROP;
  if (flora) flora[idx] = FLORA.NONE;
  world.veg[idx] = 0.20;
  world.dryFuel[idx] = 0;
  if (crops) crops[idx] = 0.08;
  wakeTileRegion(world, idx);
  return { ok: true, action: 'crop', message: 'Canteiro plantado! Regue para colher comida ou palha.' };
}

/**
 * Harvest a ripe crop bed (crops[idx] >= 1.0): normal gives food + straw; `asStraw` gives mulch + straw (Bloco D1).
 */
export function harvestCrop(world, x, y, { asStraw = false } = {}) {
  const { size, struct, crops, cropMulch, moisture } = world;
  if (x < 0 || y < 0 || x >= size || y >= size) return { ok: false, action: 'bounds', message: 'Fora do mapa.' };
  const idx = y * size + x;
  if (struct[idx] !== STRUCT.CROP || !crops || crops[idx] < 1.0) {
    return { ok: false, action: 'not_ready', message: 'Canteiro ainda crescendo.' };
  }
  const toolBonus = (world.tools || 0) > 0 ? 1 : 0;
  crops[idx] = 0.10;
  if (asStraw) {
    const strawGot = 3 + toolBonus;
    world.straw = (world.straw || 0) + strawGot;
    if (cropMulch) cropMulch[idx] = 1;
    // Cobertura morta segura umidade no canteiro e vizinhos
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const nx = x + ox, ny = y + oy;
        if (nx >= 0 && ny >= 0 && nx < size && ny < size) {
          const ni = ny * size + nx;
          moisture[ni] = Math.min(1, moisture[ni] + 0.12);
        }
      }
    }
    return { ok: true, action: 'harvest_crop_straw', straw: strawGot, message: `Cobertura morta! +${strawGot} 🌾 palha` };
  }
  const foodGot = 3 + toolBonus;
  world.food = (world.food || 0) + foodGot;
  world.straw = (world.straw || 0) + 1;
  return { ok: true, action: 'harvest_crop', food: foodGot, straw: 1, message: `Colheita! +${foodGot} 🫐 comida +1 🌾` };
}

/**
 * Build a village workshop: kiln (Carvoaria), oven (Forno), or smith (Ferreiro) (Bloco D2).
 */
export function buildWorkshop(world, kind, x, y) {
  const cost = VILLAGE_COSTS[kind];
  const stMap = { kiln: STRUCT.KILN, oven: STRUCT.OVEN, smith: STRUCT.SMITH };
  const names = { kiln: 'Carvoaria', oven: 'Forno', smith: 'Ferreiro' };
  const stCode = stMap[kind];
  if (!cost || !stCode) return { ok: false, action: 'unknown', message: 'Oficina desconhecida.' };
  const { size, mat, water, struct, flora } = world;
  if (x < 0 || y < 0 || x >= size || y >= size) return { ok: false, action: 'bounds', message: 'Fora do mapa.' };
  const idx = y * size + x;
  if ((world.wood || 0) < cost.wood || (world.stone || 0) < cost.stone) {
    return { ok: false, action: 'no_resources', message: `Precisa ${cost.stone} 🪨 e ${cost.wood} 🪵.` };
  }
  if (struct[idx] !== STRUCT.NONE || mat[idx] === MAT.ROCK || water[idx] >= 0.15) {
    return { ok: false, action: 'blocked', message: `Terreno impróprio para ${names[kind]}.` };
  }
  world.wood -= cost.wood;
  world.stone -= cost.stone;
  struct[idx] = stCode;
  if (flora) flora[idx] = FLORA.NONE;
  world.veg[idx] = 0;
  world.dryFuel[idx] = 0;
  wakeTileRegion(world, idx);
  return { ok: true, action: kind, message: `${names[kind]} construída!` };
}

/**
 * Advance crop growth on active regions (Bloco D1).
 */
export function stepCrops(world, ecoDt) {
  const { size, struct, crops, cropMulch, moisture, fertility } = world;
  if (!crops || ecoDt <= 0) return;
  const isNightFrost = ((world.timeOfDay >= 21.0 || world.timeOfDay < 5.5) && world.weather !== 'rain');
  const spans = world._activeSpans;
  const RS = world.regionSize;
  for (let y = 0; y < size; y++) {
    const span = spans ? spans[(y / RS) | 0] : [0, size];
    const row = y * size;
    for (let k = 0; k < span.length; k += 2) {
      for (let x = span[k]; x < span[k + 1]; x++) {
        const i = row + x;
        if (struct[i] !== STRUCT.CROP) continue;
        const mulched = cropMulch && cropMulch[i] === 1;
        if (mulched && moisture[i] < 0.30) {
          moisture[i] = Math.min(0.30, moisture[i] + 0.015 * ecoDt);
        }
        let frostProtected = mulched;
        if (isNightFrost && !frostProtected) {
          for (let oy = -3; oy <= 3 && !frostProtected; oy++) {
            const ny = y + oy;
            if (ny < 0 || ny >= size) continue;
            for (let ox = -3; ox <= 3; ox++) {
              const nx = x + ox;
              if (nx < 0 || nx >= size) continue;
              const ni = ny * size + nx;
              const st = struct[ni];
              const d = Math.hypot(ox, oy);
              if (((st === STRUCT.CAMPFIRE || st === STRUCT.CAMPFIRE_RINGED || st === STRUCT.HUT) && d <= 3.5) ||
                  (world.water && world.water[ni] > 0.08 && d <= 3.0)) {
                frostProtected = true;
                break;
              }
            }
          }
        }
        if (isNightFrost && !frostProtected) {
          crops[i] = Math.max(0, crops[i] - 0.012 * ecoDt);
        } else if (moisture[i] >= 0.18) {
          const rate = (0.018 + 0.025 * fertility[i]) * (mulched ? 1.25 : 1.0);
          crops[i] = Math.min(1.0, crops[i] + rate * ecoDt);
        }
      }
    }
  }
}

function collectStructCells(world, targetStruct) {
  const out = [];
  const { size, struct } = world;
  for (let i = 0; i < struct.length; i++) {
    if (struct[i] === targetStruct) out.push({ idx: i, x: i % size, y: (i / size) | 0 });
  }
  return out;
}

function findSelfBuildHutSpot(world, job = 'keeper') {
  // Aldeão escolhe o lugar orgânico pelo score (anel do oásis, vizinhos,
  // lote encostado, trilha, terreno e ofício), sempre com recuo mínimo.
  // A grade de quarteirões vira reserva se nenhum lugar orgânico passar
  // nas travas duras; visitante/refugiado continuam na expansão modular.
  const organic = findOrganicModularSpot(world, job);
  if (organic) return organic;
  const expansion = findNextModularLot(world, job);
  if (expansion) return expansion;
  const { size, struct, mat, water, flora } = world;
  const cx = world.wellX ?? Math.floor(size * 0.48);
  const cy = world.wellY ?? Math.floor(size * 0.46);
  let best = null;
  let bestScore = -Infinity;
  for (let y = 5; y < size - 5; y++) {
    for (let x = 5; x < size - 5; x++) {
      const idx = y * size + x;
      if (struct[idx] !== STRUCT.NONE || mat[idx] === MAT.ROCK || water[idx] >= 0.12) continue;
      if (world.suggestedPath?.[idx] === 1 || world.paved?.[idx] === 1 || (world.wear?.[idx] || 0) >= 3) continue;
      if (flora && flora[idx] !== FLORA.NONE && flora[idx] !== FLORA.GRASS) continue;
      const distWell = Math.hypot(x - cx, y - cy);
      // Reserva também respeita o recuo: nada de cabana colada no oásis
      // só porque a grade modular não encaixou.
      if (!isNpcBuildSpotClearOfOasis(world, x, y) || distWell > 42) continue;
      let insideLot = false;
      if (Array.isArray(world.lots)) {
        for (const lot of world.lots) {
          if (!Array.isArray(lot?.modules)) continue;
          if (lot.modules.some((mod) => x >= mod.x && x < mod.x + 7 && y >= mod.y && y < mod.y + 7)) {
            insideLot = true;
            break;
          }
        }
      }
      if (insideLot) continue;
      let nearHut = false;
      let onRoad = false;
      let nearRoad = false;
      let alignedLot = false;
      for (let oy = -21; oy <= 21; oy++) {
        for (let ox = -21; ox <= 21; ox++) {
          const nx = x + ox, ny = y + oy;
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          const ni = ny * size + nx;
          const d = Math.hypot(ox, oy);
          if (struct[ni] === STRUCT.HUT) {
            if (d < 7.0) nearHut = true;
            else if ((Math.abs(ox) % 7 === 0 && oy === 0) || (Math.abs(oy) % 7 === 0 && ox === 0)) alignedLot = true;
          }
          const isRoadTile = world.suggestedPath?.[ni] === 1 || (world.wear?.[ni] || 0) >= 8 || world.paved?.[ni] === 1;
          if (isRoadTile && d <= 3.2) onRoad = true;
          if (isRoadTile && d > 3.2 && d <= 5.2) nearRoad = true;
        }
      }
      if (nearHut || onRoad) continue;
      const score = (nearRoad ? 14 : 0) + (alignedLot ? 10 : 0)
        - Math.abs(distWell - (NPC_OASIS_MIN_BUILD_DISTANCE + 3));
      if (score > bestScore) {
        bestScore = score;
        best = { x, y, idx };
      }
    }
  }
  return best;
}

function findDryPlantTarget(world, onlyTrees = false) {
  const { size, flora, moisture, veg, mat, plantHp } = world;
  if (!flora) return null;
  let best = null;
  let bestUrgency = Infinity;
  for (let y = 2; y < size - 2; y++) {
    for (let x = 2; x < size - 2; x++) {
      const i = y * size + x;
      const fl = flora[i];
      if (onlyTrees && fl !== FLORA.TREE) continue;
      if ((fl === FLORA.TREE || fl === FLORA.BUSH) && mat[i] !== MAT.ROCK && veg[i] > 0) {
        const hpMax = fl === FLORA.TREE ? 150 : 105;
        const hpRatio = plantHp ? (plantHp[i] / hpMax) : 1;
        if (hpRatio < 0.72 || moisture[i] < 0.24) {
          const score = hpRatio + moisture[i] * 0.5;
          if (score < bestUrgency) {
            bestUrgency = score;
            best = { x, y, idx: i };
          }
        }
      }
    }
  }
  return best;
}

function findLumberjackTarget(world) {
  const { size, flora } = world;
  if (!flora) return null;
  const thirsty = findDryPlantTarget(world, true);
  if (thirsty) return { ...thirsty, action: 'water' };
  for (let i = 0; i < flora.length; i++) {
    if (flora[i] === FLORA.DRY_TREE) {
      return { x: i % size, y: (i / size) | 0, idx: i, action: 'clear_dry' };
    }
  }
  for (let i = 0; i < flora.length; i++) {
    if (flora[i] === FLORA.TREE && (world.plantStage?.[i] ?? 0) >= 2 && (!world.fruitTimer || world.fruitTimer[i] >= FIREWOOD_CONFIG.PRUNE_COOLDOWN_DAYS * 30)) {
      return { x: i % size, y: (i / size) | 0, idx: i, action: 'prune' };
    }
  }
  return null;
}

function findMasonTarget(world) {
  if (getAvailableStock(world, 'stone') < 1) return null;
  const { size, paved, bridgeWear, bridgePaved } = world;
  for (let i = 0; i < size * size; i++) {
    if (bridgeWear && bridgeWear[i] >= 60 && (!bridgePaved || bridgePaved[i] === 0)) {
      return { x: i % size, y: (i / size) | 0, idx: i, kind: 'bridge' };
    }
    if (wearStage(world, i) === WEAR_STAGE.ROAD && (!paved || paved[i] === 0)) {
      return { x: i % size, y: (i / size) | 0, idx: i, kind: 'road' };
    }
  }
  return null;
}

function findFarmerTarget(world, cropBeds) {
  if (!cropBeds || cropBeds.length === 0) return null;
  for (let i = 0; i < cropBeds.length; i++) {
    const c = cropBeds[i];
    if (world.crops && world.crops[c.idx] >= 1.0) return { ...c, action: 'harvest' };
  }
  for (let i = 0; i < cropBeds.length; i++) {
    const c = cropBeds[i];
    if (world.moisture && world.moisture[c.idx] < 0.35) return { ...c, action: 'water' };
  }
  if (getAvailableStock(world, 'straw') >= 1 && world.cropMulch) {
    for (let i = 0; i < cropBeds.length; i++) {
      const c = cropBeds[i];
      if (world.cropMulch[c.idx] === 0) return { ...c, action: 'mulch' };
    }
  }
  return { ...cropBeds[0], action: 'tend' };
}

function findWaterCarrierTarget(world) {
  const pots = collectStructCells(world, STRUCT.WATER_POT);
  for (let i = 0; i < pots.length; i++) {
    const p = pots[i];
    if (!world.potWater || world.potWater[p.idx] < 0.65) return { ...p, action: 'refill_pot' };
  }
  const dry = findDryPlantTarget(world, false);
  if (dry) return { ...dry, action: 'water_plant' };
  return null;
}

function findCarpenterTarget(world) {
  if (getAvailableStock(world, 'wood') < 1) return null;
  const { size, water, bridgeWear, bridgePaved, mat } = world;
  for (let i = 0; i < size * size; i++) {
    if (water[i] >= 0.12 && mat[i] !== MAT.ROCK && (!bridgePaved || bridgePaved[i] === 0)) {
      const bw = bridgeWear ? bridgeWear[i] : 0;
      if (bw < BRIDGE_CONFIG.WOOD_AT) {
        return { x: i % size, y: (i / size) | 0, idx: i, action: 'bridge' };
      }
    }
  }
  return null;
}

function findPlanterTarget(world) {
  const { size, flora, moisture, struct, mat, water } = world;
  if (!flora) return null;
  if ((world.seeds || 0) > 6) {
    const wx = world.wellX ?? Math.floor(size * 0.48);
    const wy = world.wellY ?? Math.floor(size * 0.46);
    for (let y = 4; y < size - 4; y += 2) {
      for (let x = 4; x < size - 4; x += 2) {
        const i = y * size + x;
        if (struct[i] !== STRUCT.NONE || flora[i] !== FLORA.NONE || mat[i] === MAT.ROCK || water[i] >= 0.12) continue;
        if (world.suggestedPath?.[i] === 1 || world.paved?.[i] === 1 || (world.wear?.[i] || 0) >= 3) continue;
        if (Math.hypot(x - wx, y - wy) < 6) continue;
        if (moisture[i] >= 0.35) return { x, y, idx: i, action: 'plant' };
      }
    }
  }
  for (let i = 0; i < flora.length; i++) {
    if ((flora[i] === FLORA.BUSH || flora[i] === FLORA.TREE) && (world.plantStage?.[i] ?? 0) === 0 && moisture[i] < 0.45) {
      return { x: i % size, y: (i / size) | 0, idx: i, action: 'water_sprout' };
    }
  }
  return null;
}

function findKeeperTorchTarget(world) {
  if (getAvailableStock(world, 'firewood') < 2) return null;
  const { size, struct, mat, paved, wear, torches } = world;
  for (let y = 3; y < size - 3; y++) {
    for (let x = 3; x < size - 3; x++) {
      const i = y * size + x;
      if (struct[i] !== STRUCT.NONE || mat[i] === MAT.ROCK) continue;
      const isRoad = (paved && paved[i] === 1) || (wear && wear[i] >= 15);
      if (!isRoad || (torches && torches[i] === 1)) continue;
      let nearTorch = false;
      if (torches) {
        for (let oy = -5; oy <= 5 && !nearTorch; oy++) {
          for (let ox = -5; ox <= 5; ox++) {
            const nx = x + ox, ny = y + oy;
            if (nx >= 0 && ny >= 0 && nx < size && ny < size && torches[ny * size + nx] === 1) {
              nearTorch = true;
              break;
            }
          }
        }
      }
      if (!nearTorch) return { x, y, idx: i };
    }
  }
  return null;
}

const SPECIALIST_JOBS = [
  'forager', 'farmer', 'water', 'lumberjack', 'builder', 'mason', 'carpenter',
  'miner', 'keeper', 'kiln', 'oven', 'smith', 'planter', 'caretaker', 'resident'
];
const VILLAGER_JOBS = ['generalist', 'generalist', 'generalist', ...SPECIALIST_JOBS];

function pickNextVillagerJob(world) {
  const count = Array.isArray(world.villagers) ? world.villagers.length : 0;
  if (count < 3) return 'generalist';
  return SPECIALIST_JOBS[(count - 3) % SPECIALIST_JOBS.length];
}

function findActiveUpgradeTarget(world, villager) {
  if (!world || !Array.isArray(world.hutUpgrades) || world.hutUpgrades.length === 0) return null;
  const isBuilder = villager?.job === 'builder';
  const villageHasBuilder = isBuilder || hasVillageBuilder(world);
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < world.hutUpgrades.length; i++) {
    const upg = world.hutUpgrades[i];
    if (!upg || world.struct[upg.hutIdx] !== STRUCT.HUT) continue;
    if (!isBuilder && upg.targetLevel >= 2 && !villageHasBuilder) continue;
    const tx = upg.hutIdx % world.size;
    const ty = (upg.hutIdx / world.size) | 0;
    const d = Math.hypot((villager?.x ?? tx) - tx, (villager?.y ?? ty) - ty);
    if (d < bestDist) {
      bestDist = d;
      best = { x: tx, y: ty, idx: upg.hutIdx, upg };
    }
  }
  return best;
}

function createVillagerRecord(world, home, job, forcedEntry = null) {
  const entry = forcedEntry || pickUniqueCatalogEntry(world);
  if (!Array.isArray(world.discoveredVillagers)) world.discoveredVillagers = [];
  if (entry?.id && !world.discoveredVillagers.includes(entry.id)) {
    world.discoveredVillagers.push(entry.id);
  }
  const finalJob = entry?.preferredJob === 'homemaker' ? 'homemaker' : job;
  return {
    id: world.villagers.length + 1,
    x: home.x,
    y: home.y,
    homeIdx: home.idx ?? (home.y * world.size + home.x),
    job: finalJob,
    activeTask: finalJob,
    targetX: world.wellX,
    targetY: world.wellY,
    path: [],
    stepTimer: 0,
    workTimer: 0,
    eatTimer: 0,
    knownTechs: [],
    researchProgress: {},
    catalogId: entry.id,
    name: entry.name,
    title: entry.title,
    gender: entry.gender,
    species: entry.species,
    mbti: entry.mbti,
    personality: entry.personality,
    rarity: entry.rarity,
    trait: entry.trait,
    quote: entry.quote,
    coupleRole: entry.coupleRole || null,
    partnerId: entry.partnerId || null,
    triadIds: entry.triadIds || null,
    appearance: entry.appearance
  };
}

function houseCapacity(world, homeIdx) {
  const lv = world?.hutLevel ? (world.hutLevel[homeIdx] || 0) : 0;
  if (lv >= 3) return 3;
  if (lv >= 2) return 2;
  return 1;
}

function processVillageCouples(world) {
  if (!world || !Array.isArray(world.villagers) || world.villagers.length === 0) return;
  const usedIds = new Set(world.villagers.map((v) => v.catalogId).filter(Boolean));

  // 1. Pares solteiros já na vila que se juntam quando uma das casas chega a Nv. 2+
  for (let i = 0; i < world.villagers.length; i++) {
    const a = world.villagers[i];
    if (!a || a.coupleRole !== 'pair' || !a.partnerId) continue;
    const b = world.villagers.find((v) => v && v.catalogId === a.partnerId);
    if (!b || a.homeIdx === b.homeIdx) continue;
    const capA = houseCapacity(world, a.homeIdx);
    const occA = world.villagers.filter((v) => v.homeIdx === a.homeIdx).length;
    if (capA >= 2 && occA < capA) {
      b.homeIdx = a.homeIdx;
      world.lastVillageToast = `💕 ${a.name} e ${b.name} foram morar juntos!`;
      break;
    }
  }

  // 2. Cônjuge por chamado (quando o parceiro já está na vila e o requisito + casa Nv.2+ estão prontos)
  for (let i = 0; i < world.villagers.length; i++) {
    const a = world.villagers[i];
    if (!a || a.coupleRole !== 'primary' || !a.partnerId || usedIds.has(a.partnerId)) continue;
    const cap = houseCapacity(world, a.homeIdx);
    const occ = world.villagers.filter((v) => v.homeIdx === a.homeIdx).length;
    if (occ >= cap) continue;
    const spouse = getCatalogEntry(a.partnerId);
    if (!spouse || !checkSpawnRequirement(world, spouse)) continue;
    const homePos = { x: a.homeIdx % world.size, y: (a.homeIdx / world.size) | 0, idx: a.homeIdx };
    world.villagers.push(createVillagerRecord(world, homePos, 'homemaker', spouse));
    usedIds.add(spouse.id);
    world.lastVillageToast = `💕 ${spouse.name} chegou para morar com ${a.name}!`;
    break;
  }
}

export function spawnVillagerForTest(world, forcedJob = null) {
  if (!Array.isArray(world.villagers)) world.villagers = [];
  const huts = collectStructCells(world, STRUCT.HUT);
  const job = forcedJob || pickNextVillagerJob(world);
  let home = huts.slice(1).find((h) => !world.villagers.some((v) => v.homeIdx === h.idx)) || null;
  if (!home) {
    const spot = findSelfBuildHutSpot(world, job);
    if (spot) {
      world.struct[spot.idx] = STRUCT.HUT;
      if (world.flora) world.flora[spot.idx] = FLORA.NONE;
      if (world.veg) world.veg[spot.idx] = 0;
      claimModularLot(world, spot, job);
      const rot = nearestRoadRotation(world, spot.x, spot.y);
      if (world.structRot) world.structRot[spot.idx] = rot;
      placeHutAmenities(world, spot.x, spot.y, rot);
      home = spot;
    } else if (huts.length > 0) {
      home = huts[0];
    } else {
      home = { x: world.wellX ?? 30, y: world.wellY ?? 29, idx: (world.wellY ?? 29) * world.size + (world.wellX ?? 30) };
    }
  }
  const v = createVillagerRecord(world, home, job);
  world.villagers.push(v);
  return v;
}

/**
 * Advance villagers: arrival (consumes 5 food + 5 wood, keeps player's 1st hut), weighted A* walking,
 * water-carrier idle fallback, daily eating, and workshop crafting (Bloco D2).
 */
export function stepVillagers(world, dt) {
  if (!Array.isArray(world.villagers)) world.villagers = [];
  const huts = world._hutCells || collectStructCells(world, STRUCT.HUT);
  const totalFood = (world.food || 0) + (world.cookedFood || 0);
  world._arrivalCooldown = Math.max(0, (world._arrivalCooldown || 0) - dt);

  // A 1a cabana pertence ao jogador; novos aldeões consomem 5 comidas + 5 madeiras e erguem a própria casa
  if (huts.length >= 1 && world._arrivalCooldown <= 0 && totalFood >= 5 && (world.wood || 0) >= 5 && world.villagers.length < 40 && canDirectorAllowArrival(world, 'resident')) {
    const usedHomes = new Set(world.villagers.map((v) => v.homeIdx));
    const extraHuts = huts.slice(1);
    const job = pickNextVillagerJob(world);
    let home = extraHuts.find((h) => !usedHomes.has(h.y * world.size + h.x)) || null;
    if (!home) {
      const spot = findSelfBuildHutSpot(world, job);
      if (spot) {
        world.struct[spot.idx] = STRUCT.HUT;
        if (world.flora) world.flora[spot.idx] = FLORA.NONE;
        if (world.veg) world.veg[spot.idx] = 0;
        claimModularLot(world, spot, job);
        const rot = nearestRoadRotation(world, spot.x, spot.y);
        if (world.structRot) world.structRot[spot.idx] = rot;
        placeHutAmenities(world, spot.x, spot.y, rot);
        home = { x: spot.x, y: spot.y, idx: spot.idx };
      }
    }
    if (home) {
      // Consome 5 comidas + 5 madeiras ao chegar para evitar loop infinito
      let foodNeed = 5;
      const takeRaw = Math.min(foodNeed, world.food || 0);
      world.food = Math.max(0, (world.food || 0) - takeRaw);
      foodNeed -= takeRaw;
      if (foodNeed > 0) world.cookedFood = Math.max(0, (world.cookedFood || 0) - foodNeed);
      world.wood = Math.max(0, (world.wood || 0) - 5);
      world._arrivalCooldown = 600;

      const newbie = createVillagerRecord(world, home, job);
      world.villagers.push(newbie);
      recordDirectorArrival(world, 'resident', newbie.name);
      // 6 casais pioneiros já chegam os 2 juntos na mesma tendinha!
      if (newbie.coupleRole === 'pioneer' && newbie.partnerId) {
        const partnerEntry = getCatalogEntry(newbie.partnerId);
        if (partnerEntry && !world.villagers.some((v) => v.catalogId === partnerEntry.id)) {
          world.villagers.push(createVillagerRecord(world, home, 'homemaker', partnerEntry));
        }
      }
      // Trisal completo quando a casa Nv. 3+ comporta 3 pessoas
      if (newbie.coupleRole === 'triad' && Array.isArray(newbie.triadIds) && houseCapacity(world, newbie.homeIdx) >= 3) {
        for (const tid of newbie.triadIds) {
          if (tid !== newbie.catalogId && !world.villagers.some((v) => v.catalogId === tid)) {
            const te = getCatalogEntry(tid);
            if (te) world.villagers.push(createVillagerRecord(world, home, te.preferredJob || 'resident', te));
          }
        }
      }
    }
  }

  processVillageCouples(world);

  if (world.villagers.length === 0) return;

  const kilns = collectStructCells(world, STRUCT.KILN);
  const ovens = collectStructCells(world, STRUCT.OVEN);
  const smiths = collectStructCells(world, STRUCT.SMITH);
  const warehouses = collectStructCells(world, STRUCT.WAREHOUSE);
  const cropBeds = collectStructCells(world, STRUCT.CROP);

  const hasTravelRation = world.villagers.some((v) => v?.job === 'oven' && villagerHasTech(v, 'racao_viagem'));

  for (let k = 0; k < world.villagers.length; k++) {
    const v = world.villagers[k];
    // Trabalho contínuo de obra quando próximo a uma casa em reforma
    if (Array.isArray(world.hutUpgrades) && world.hutUpgrades.length > 0) {
      const ut = findActiveUpgradeTarget(world, v);
      if (ut && Math.hypot(v.x - ut.x, v.y - ut.y) <= 2.2) {
        const builderRate = villagerHasTech(v, 'obra_economica') ? 1.35 : 1.0;
        const traitBuildMult = v.trait === 'fast_builder' ? 1.2 : 1.0;
        const rate = (v.job === 'builder' ? builderRate : (v.activeTask === 'builder_help' ? 0.45 : 0)) * traitBuildMult;
        if (rate > 0) {
          const res = advanceHutUpgrade(world, ut.idx, dt * rate);
          if (res?.completed) {
            world.lastUpgradeToast = `${res.stage.icon} ${res.stage.name} concluída!`;
          }
        }
      }
    }
    // Daily food consumption (Ração de Viagem faz pães durarem ~33% mais)
    const eatRate = (hasTravelRation && (world.cookedFood || 0) > 0) ? 0.75 : 1.0;
    v.eatTimer = (v.eatTimer || 0) + dt * eatRate;
    if (v.eatTimer >= CLOCK_SECONDS_PER_DAY) {
      v.eatTimer -= CLOCK_SECONDS_PER_DAY;
      if ((world.cookedFood || 0) > 0) world.cookedFood -= 1;
      else if ((world.food || 0) > 0) world.food -= 1;
    }

    // Workshop / harvest routine every ~30s of clock time
    v.workTimer = (v.workTimer || 0) + dt;
    if (v.workTimer >= 30) {
      v.workTimer -= 30;
      if (v.job === 'miner' && (world.quarryX ?? -1) >= 0) {
        const deepBonus = villagerHasTech(v, 'galeria_profunda') ? 2 : 0;
        world.stone = (world.stone || 0) + 4 + deepBonus;
        world.ore = (world.ore || 0) + 2 + deepBonus;
      } else if (kilns.length > 0 && getAvailableStock(world, 'firewood') >= 4) {
        world.firewood -= 4;
        world.charcoal = (world.charcoal || 0) + 1;
      } else if (ovens.length > 0 && getAvailableStock(world, 'food') >= 2 && getAvailableStock(world, 'firewood') >= 1) {
        world.food -= 2;
        world.firewood -= 1;
        world.cookedFood = (world.cookedFood || 0) + (villagerHasTech(v, 'forno_barro') ? 6 : 4);
      } else if (smiths.length > 0 && villagerHasTech(v, 'fundicao') && getAvailableStock(world, 'ore') >= 1 && getAvailableStock(world, 'firewood') >= 1) {
        world.ore -= 1;
        world.firewood -= 1;
        world.tools = (world.tools || 0) + (villagerHasTech(v, 'tempera') ? 3 : 2);
      } else if (smiths.length > 0 && getAvailableStock(world, 'firewood') >= 1 && getAvailableStock(world, 'stone') >= 1) {
        world.firewood -= 1;
        world.stone -= 1;
        world.tools = (world.tools || 0) + 1;
      } else if (smiths.length > 0 && getAvailableStock(world, 'charcoal') >= 1 && getAvailableStock(world, 'stone') >= 1) {
        world.charcoal -= 1;
        world.stone -= 1;
        world.tools = (world.tools || 0) + 1;
      } else if (v.job === 'caretaker' && villagerHasTech(v, 'abastecimento_direto')) {
        // Abastecimento Direto: acelera o ciclo de produção das oficinas
        for (let ai = 0; ai < world.villagers.length; ai++) {
          const av = world.villagers[ai];
          if (av && ['kiln', 'oven', 'smith', 'miner'].includes(av.job)) {
            av.workTimer = (av.workTimer || 0) + 5;
          }
        }
      } else if (cropBeds.length > 0 && world.crops) {
        const ripe = cropBeds.find((c) => world.crops[c.idx] >= 1.0);
        if (ripe) harvestCrop(world, ripe.x, ripe.y);
      }
    }

    // Congela movimento se estiver conversando com o jogador
    if (v.chatFreezeUntil && (world.simTime || 0) < v.chatFreezeUntil) {
      continue;
    }

    // A* walking along village routes -> creates organic desire paths via tramplePass
    v.stepTimer = (v.stepTimer || 0) + dt;
    if (v.stepTimer >= 0.75) {
      v.stepTimer -= 0.75;
      if (!Array.isArray(v.path) || v.path.length === 0) {
        const homeX = v.homeIdx % world.size;
        const homeY = (v.homeIdx / world.size) | 0;
        const atHome = Math.hypot(v.x - homeX, v.y - homeY) <= 2;
        const destPool = [...kilns, ...ovens, ...smiths, ...cropBeds];
        let workDest = null;
        if (v.job === 'generalist') {
          // Aldeão Lato Sensu: ajuda na obra Nv.1 se houver pedido, senão 1º água, 2º prioridade/comida
          const bt = findActiveUpgradeTarget(world, v);
          if (bt && bt.upg?.targetLevel === 1) {
            workDest = bt;
            v.activeTask = 'builder_help';
          } else {
            const wt = findWaterCarrierTarget(world);
            if (wt) {
              if (Math.hypot(v.x - wt.x, v.y - wt.y) <= 1.5) {
                if (wt.action === 'refill_pot') {
                  if (!world.potWater) world.potWater = new Float32Array(world.size * world.size);
                  world.potWater[wt.idx] = 1.0;
                  if (world.moisture) world.moisture[wt.idx] = Math.min(1, world.moisture[wt.idx] + 0.30);
                } else if (world.moisture) {
                  world.moisture[wt.idx] = Math.min(1, world.moisture[wt.idx] + 0.28);
                }
              }
              workDest = wt;
              v.activeTask = 'water';
            } else {
              const prio = world.resourcePriority;
              if (prio === 'wood' && world.flora) {
                let dryIdx = -1;
                for (let di = 0; di < world.flora.length; di++) {
                  if (world.flora[di] === FLORA.DRY_TREE || world.flora[di] === FLORA.DRY_BUSH) {
                    dryIdx = di;
                    break;
                  }
                }
                if (dryIdx >= 0) {
                  const dx = dryIdx % world.size;
                  const dy = (dryIdx / world.size) | 0;
                  if (Math.hypot(v.x - dx, v.y - dy) <= 1.5) {
                    const isTree = world.flora[dryIdx] === FLORA.DRY_TREE;
                    world.flora[dryIdx] = FLORA.NONE;
                    world.veg[dryIdx] = 0;
                    if (world.dryFuel) world.dryFuel[dryIdx] = 0;
                    if (world.plantHp) world.plantHp[dryIdx] = 0;
                    if (world.plantStage) world.plantStage[dryIdx] = 0;
                    if (world.plantFlags) world.plantFlags[dryIdx] = 0;
                    world.firewood = (world.firewood || 0) + (isTree ? FIREWOOD_CONFIG.DRY_TREE : FIREWOOD_CONFIG.DRY_BUSH);
                    if (isTree) world.wood = (world.wood || 0) + 1;
                  }
                  workDest = { x: dx, y: dy, idx: dryIdx };
                  v.activeTask = 'lumberjack';
                }
              }
              if (!workDest && (prio === 'food' || prio === 'straw') && cropBeds.length > 0 && world.crops) {
                const ripe = cropBeds.find((c) => world.crops[c.idx] >= 1.0);
                if (ripe) {
                  if (Math.hypot(v.x - ripe.x, v.y - ripe.y) <= 1.5) {
                    harvestCrop(world, ripe.x, ripe.y, { asStraw: prio === 'straw' });
                  }
                  workDest = ripe;
                  v.activeTask = 'forager';
                }
              }
              if (!workDest) {
                const ft = findFarmerTarget(world, cropBeds);
                if (ft && ft.action === 'harvest') {
                  if (Math.hypot(v.x - ft.x, v.y - ft.y) <= 1.5) harvestCrop(world, ft.x, ft.y);
                  workDest = ft;
                  v.activeTask = 'forager';
                }
              }
            }
          }
        } else if (v.job === 'builder') {
          const bt = findActiveUpgradeTarget(world, v);
          if (bt) {
            workDest = bt;
            v.activeTask = 'builder';
          }
        } else if (v.job === 'miner' && (world.quarryX ?? -1) >= 0) {
          workDest = { x: world.quarryX, y: world.quarryY };
          v.activeTask = 'miner';
        } else if (v.job === 'lumberjack') {
          const lt = findLumberjackTarget(world);
          if (lt) {
            if (Math.hypot(v.x - lt.x, v.y - lt.y) <= 1.5) {
              if (lt.action === 'water') {
                world.moisture[lt.idx] = Math.min(1, world.moisture[lt.idx] + 0.35);
                if (world.plantHp) world.plantHp[lt.idx] = Math.min(200, world.plantHp[lt.idx] + 24);
              } else if (lt.action === 'clear_dry') {
                world.flora[lt.idx] = FLORA.NONE;
                world.veg[lt.idx] = 0;
                world.dryFuel[lt.idx] = 0;
                world.firewood = (world.firewood || 0) + FIREWOOD_CONFIG.DRY_TREE;
              } else if (lt.action === 'prune') {
                pruneAt(world, lt.x, lt.y);
                if (villagerHasTech(v, 'manejo_sustentavel')) {
                  world.firewood = (world.firewood || 0) + 2;
                  world.wood = (world.wood || 0) + 1;
                }
              }
            }
            workDest = lt;
            v.activeTask = 'lumberjack';
          }
        } else if (v.job === 'mason') {
          const mt = findMasonTarget(world);
          if (mt) {
            if (Math.hypot(v.x - mt.x, v.y - mt.y) <= 1.5 && getAvailableStock(world, 'stone') >= 1) {
              world.stone -= 1;
              if (mt.kind === 'bridge' && world.bridgePaved) world.bridgePaved[mt.idx] = 1;
              else if (world.paved) world.paved[mt.idx] = 1;
              if (villagerHasTech(v, 'calcamento_rapido')) {
                const extra = findMasonTarget(world);
                if (extra && extra.idx !== mt.idx) {
                  if (extra.kind === 'bridge' && world.bridgePaved) world.bridgePaved[extra.idx] = 1;
                  else if (world.paved) world.paved[extra.idx] = 1;
                }
              }
            }
            workDest = mt;
            v.activeTask = 'mason';
          }
        } else if (v.job === 'farmer') {
          const ft = findFarmerTarget(world, cropBeds);
          if (ft) {
            if (Math.hypot(v.x - ft.x, v.y - ft.y) <= 1.5) {
              if (ft.action === 'harvest') {
                harvestCrop(world, ft.x, ft.y);
                if (villagerHasTech(v, 'semente_selecionada')) world.food = (world.food || 0) + 1;
              } else if (ft.action === 'water' && world.moisture) world.moisture[ft.idx] = Math.min(1, world.moisture[ft.idx] + 0.35);
              else if (ft.action === 'mulch' && getAvailableStock(world, 'straw') >= 1 && world.cropMulch) {
                world.straw -= 1;
                world.cropMulch[ft.idx] = 1;
                if (villagerHasTech(v, 'cobertura_morta')) {
                  for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    const nx = ft.x + ox, ny = ft.y + oy;
                    if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
                    const ni = ny * world.size + nx;
                    if (world.struct[ni] === STRUCT.CROP && !world.cropMulch[ni]) {
                      world.cropMulch[ni] = 1;
                      break;
                    }
                  }
                }
              }
            }
            workDest = ft;
            v.activeTask = 'farmer';
          }
        } else if (v.job === 'water') {
          const wt = findWaterCarrierTarget(world);
          if (wt) {
            if (Math.hypot(v.x - wt.x, v.y - wt.y) <= 1.5) {
              if (wt.action === 'refill_pot') {
                if (!world.potWater) world.potWater = new Float32Array(world.size * world.size);
                world.potWater[wt.idx] = 1.0;
                if (world.moisture) world.moisture[wt.idx] = Math.min(1, world.moisture[wt.idx] + 0.35);
              } else if (world.moisture) {
                const greenBonus = v.trait === 'green_thumb' ? 0.10 : 0;
                world.moisture[wt.idx] = Math.min(1, world.moisture[wt.idx] + 0.38 + greenBonus);
                if (world.plantHp) world.plantHp[wt.idx] = Math.min(200, world.plantHp[wt.idx] + 22);
                if (villagerHasTech(v, 'cantaro_grande')) {
                  for (let oy = -1; oy <= 1; oy++) {
                    for (let ox = -1; ox <= 1; ox++) {
                      if (ox === 0 && oy === 0) continue;
                      const nx = wt.x + ox, ny = wt.y + oy;
                      if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
                      const ni = ny * world.size + nx;
                      if (world.mat[ni] !== MAT.ROCK) world.moisture[ni] = Math.min(1, world.moisture[ni] + 0.22);
                    }
                  }
                }
              }
            }
            workDest = wt;
            v.activeTask = 'water';
          }
        } else if (v.job === 'carpenter') {
          const ct = findCarpenterTarget(world);
          if (ct) {
            if (Math.hypot(v.x - ct.x, v.y - ct.y) <= 1.5 && getAvailableStock(world, 'wood') >= 1) {
              world.wood -= 1;
              if (!world.bridgeWear) world.bridgeWear = new Float32Array(world.size * world.size);
              const bridgeGain = villagerHasTech(v, 'carpintaria_leve') ? 30 : 15;
              world.bridgeWear[ct.idx] = Math.min(BRIDGE_CONFIG.MAX, (world.bridgeWear[ct.idx] || 0) + bridgeGain);
            }
            workDest = ct;
            v.activeTask = 'carpenter';
          }
        } else if (v.job === 'planter') {
          const pt = findPlanterTarget(world);
          if (pt) {
            if (Math.hypot(v.x - pt.x, v.y - pt.y) <= 1.5) {
              if (pt.action === 'plant' && (world.seeds || 0) >= 1 && world.struct[pt.idx] === STRUCT.NONE) {
                world.seeds -= 1;
                world.flora[pt.idx] = FLORA.BUSH;
                if (world.species) world.species[pt.idx] = SPECIES.COMMON_BUSH;
                const windbreakTech = villagerHasTech(v, 'quebra_vento_vivo');
                if (world.veg) world.veg[pt.idx] = windbreakTech ? 0.35 : 0.25;
                if (world.plantStage) world.plantStage[pt.idx] = 0;
                if (world.plantHp) world.plantHp[pt.idx] = windbreakTech ? 120 : 80;
              } else if (pt.action === 'water_sprout' && world.moisture) {
                world.moisture[pt.idx] = Math.min(1, world.moisture[pt.idx] + 0.35);
              }
            }
            workDest = pt;
            v.activeTask = 'planter';
          }
        } else if (v.job === 'caretaker') {
          const logisticsPool = [...warehouses, ...kilns, ...ovens, ...smiths, ...cropBeds];
          if (warehouses.length > 0 && logisticsPool.length > 0) {
            const tickSlot = Math.floor((world.timeOfDay || 0) * 3);
            workDest = (tickSlot % 2 === 0) ? warehouses[0] : logisticsPool[(v.id + tickSlot) % logisticsPool.length];
            v.activeTask = 'caretaker';
          }
        } else if (v.job === 'resident' || v.job === 'homemaker') {
          if (v.job === 'homemaker') {
            const wt = findWaterCarrierTarget(world);
            if (wt && wt.action === 'refill_pot' && Math.hypot(wt.x - homeX, wt.y - homeY) <= 5) {
              if (Math.hypot(v.x - wt.x, v.y - wt.y) <= 1.5) {
                if (!world.potWater) world.potWater = new Float32Array(world.size * world.size);
                world.potWater[wt.idx] = 1.0;
              }
              workDest = wt;
              v.activeTask = 'water';
            }
          }
          if (!workDest) {
            const socialSpots = [];
          if (world.benches) {
            for (let bi = 0; bi < world.benches.length; bi++) {
              if (world.benches[bi] === 1) socialSpots.push({ x: bi % world.size, y: (bi / world.size) | 0 });
            }
          }
          if (Array.isArray(world.lots)) {
            for (let li = 0; li < world.lots.length; li++) {
              const lot = world.lots[li];
              if (lot.job !== 'social') continue;
              for (let mi = 0; mi < lot.modules.length; mi++) {
                socialSpots.push({ x: lot.modules[mi].x + 2, y: lot.modules[mi].y + 2 });
              }
            }
          }
          if (socialSpots.length > 0 && ((v.id + Math.floor((world.timeOfDay || 0) * 4)) % 2 === 0)) {
            workDest = socialSpots[(v.id + Math.floor(world.timeOfDay || 0)) % socialSpots.length];
            v.activeTask = 'social';
          }
        }
        } else if (v.job === 'keeper' && ((world.timeOfDay ?? 12) >= 18 || (world.timeOfDay ?? 12) < 6)) {
          const tt = findKeeperTorchTarget(world);
          if (tt) {
            if (Math.hypot(v.x - tt.x, v.y - tt.y) <= 1.5 && getAvailableStock(world, 'firewood') >= 1) {
              const freeTorch = villagerHasTech(v, 'tochas_economicas') && ((tt.x + tt.y + v.id) % 2 === 0);
              if (!freeTorch) world.firewood -= 1;
              if (!world.torches) world.torches = new Uint8Array(world.size * world.size);
              world.torches[tt.idx] = 1;
            }
            workDest = tt;
            v.activeTask = 'keeper';
          } else {
            const fires = collectStructCells(world, STRUCT.CAMPFIRE);
            if (fires.length > 0) {
              workDest = fires[v.id % fires.length];
              v.activeTask = 'keeper';
            }
          }
        } else if (destPool.length > 0) {
          workDest = destPool[v.id % destPool.length];
          v.activeTask = v.job;
        }
        if (!workDest) {
          // Idle: 1º rega planta sedenta; 2º colhe fruto/canteiro maduro; 3º passeia por estradas/caminhos sugeridos
          const dryPlant = findDryPlantTarget(world, false);
          if (dryPlant) {
            if (Math.hypot(v.x - dryPlant.x, v.y - dryPlant.y) <= 1.5 && world.moisture) {
              world.moisture[dryPlant.idx] = Math.min(1, world.moisture[dryPlant.idx] + 0.35);
              if (world.plantHp) world.plantHp[dryPlant.idx] = Math.min(200, world.plantHp[dryPlant.idx] + 20);
            }
            workDest = dryPlant;
            v.activeTask = 'water';
          } else {
            let ripeTarget = null;
            if (world.plantFlags) {
              for (let ri = 0; ri < world.plantFlags.length; ri++) {
                if ((world.plantFlags[ri] & 4) !== 0 && (world.flora[ri] === FLORA.BUSH || world.flora[ri] === FLORA.TREE)) {
                  ripeTarget = { x: ri % world.size, y: (ri / world.size) | 0, idx: ri, isCrop: false };
                  break;
                }
              }
            }
            if (!ripeTarget && cropBeds.length > 0 && world.crops) {
              const rc = cropBeds.find((c) => world.crops[c.idx] >= 1.0);
              if (rc) ripeTarget = { x: rc.x, y: rc.y, idx: rc.idx, isCrop: true };
            }
            if (!ripeTarget) {
              const bt = findActiveUpgradeTarget(world, v);
              if (bt) {
                workDest = bt;
                v.activeTask = 'builder_help';
              }
            }
            if (ripeTarget) {
              if (Math.hypot(v.x - ripeTarget.x, v.y - ripeTarget.y) <= 1.5) {
                if (ripeTarget.isCrop) harvestCrop(world, ripeTarget.x, ripeTarget.y);
                else {
                  world.plantFlags[ripeTarget.idx] &= ~6;
                  world.food = (world.food || 0) + 2;
                }
              }
              workDest = ripeTarget;
              v.activeTask = 'forager';
            } else {
              // Sem nada pra regar ou colher: caminha por estradas já existentes ou caminhos sugeridos
              const roadNodes = [];
              for (let ri = 0; ri < world.size * world.size; ri++) {
                if ((world.suggestedPath?.[ri] === 1 || (world.wear?.[ri] || 0) >= 8 || world.paved?.[ri] === 1) && world.mat[ri] !== MAT.ROCK) {
                  roadNodes.push({ x: ri % world.size, y: (ri / world.size) | 0 });
                }
              }
              if (roadNodes.length > 0) {
                const pick = roadNodes[(v.id * 17 + Math.floor((world.timeOfDay || 0) * 10)) % roadNodes.length];
                workDest = pick;
              } else {
                workDest = { x: world.wellX, y: world.wellY };
              }
              v.activeTask = 'stroll';
            }
          }
        }
        const goal = atHome ? workDest : { x: homeX, y: homeY };
        v.targetX = goal.x;
        v.targetY = goal.y;
        const p = findPath(world, v.x, v.y, goal.x, goal.y, { rangeTiles: 1, maxNodes: 600 });
        v.path = Array.isArray(p) ? p : [];
      }
      if (v.path.length > 0) {
        const next = v.path[0];
        const dx = Math.sign(next.gx - v.x);
        const dy = Math.sign(next.gy - v.y);
        v.x += dx;
        v.y += dy;
        if (v.x === next.gx && v.y === next.gy) v.path.shift();
        tramplePass(world, v.x, v.y);
      }
    }
  }
}

function collectFaunaHabitatBuckets(world) {
  const buckets = {
    water: [],
    shore: [],
    floraFlower: [],
    grassBush: [],
    sandRock: [],
    fireHut: [],
    tree: []
  };
  const { size, mat, water, moisture, struct, flora, plantFlags, fire, torches } = world;
  if (!size) return buckets;
  const step = size > 64 ? 2 : 1;
  const cap = 32;
  for (let y = 2; y < size - 2; y += step) {
    for (let x = 2; x < size - 2; x += step) {
      const i = y * size + x;
      const wVal = water ? water[i] : 0;
      const mVal = mat ? mat[i] : MAT.SAND;
      const st = struct ? struct[i] : STRUCT.NONE;
      const fl = flora ? flora[i] : FLORA.NONE;
      const pos = { x, y };

      if (wVal >= 0.16 && mVal !== MAT.ROCK && buckets.water.length < cap) {
        buckets.water.push(pos);
      } else if (wVal < 0.16 && mVal !== MAT.ROCK) {
        let nearWater = moisture ? moisture[i] >= 0.45 : false;
        if (!nearWater && water) {
          for (let oy = -2; oy <= 2 && !nearWater; oy++) {
            const ny = y + oy;
            if (ny < 0 || ny >= size) continue;
            for (let ox = -2; ox <= 2; ox++) {
              const nx = x + ox;
              if (nx < 0 || nx >= size) continue;
              if (water[ny * size + nx] >= 0.10) {
                nearWater = true;
                break;
              }
            }
          }
        }
        if (nearWater && buckets.shore.length < cap) buckets.shore.push(pos);
      }

      if ((st === STRUCT.CROP || fl === FLORA.BUSH || fl === FLORA.TREE || (plantFlags && (plantFlags[i] & 2) !== 0)) && buckets.floraFlower.length < cap) {
        buckets.floraFlower.push(pos);
      }
      if ((fl === FLORA.GRASS || fl === FLORA.BUSH || fl === FLORA.TREE) && buckets.grassBush.length < cap) {
        buckets.grassBush.push(pos);
      }
      if (fl === FLORA.TREE && buckets.tree.length < cap) {
        buckets.tree.push(pos);
      }
      if (st === STRUCT.NONE && wVal < 0.08 && (fl === FLORA.NONE || mVal === MAT.ROCK || mVal === MAT.SAND) && buckets.sandRock.length < cap) {
        buckets.sandRock.push(pos);
      }
      if ((st === STRUCT.CAMPFIRE || st === STRUCT.CAMPFIRE_RINGED || st === STRUCT.HUT || (fire && fire[i] > 0) || (torches && torches[i] === 1)) && buckets.fireHut.length < cap) {
        buckets.fireHut.push(pos);
      }
    }
  }
  return buckets;
}

function pickFaunaSpawnPos(world, kind, buckets, idSeed) {
  const { size } = world;
  const orderMap = {
    cat: ['fireHut', 'grassBush', 'sandRock'],
    chicken: ['fireHut', 'grassBush', 'sandRock'],
    fish: ['water'],
    frog: ['shore', 'water'],
    turtle: ['shore', 'water'],
    dragonfly: ['shore', 'water'],
    heron: ['shore', 'water'],
    butterfly: ['floraFlower', 'grassBush'],
    bee: ['floraFlower', 'grassBush'],
    ladybug: ['grassBush', 'floraFlower'],
    grasshopper: ['grassBush', 'floraFlower'],
    hare: ['grassBush', 'floraFlower'],
    lizard: ['sandRock', 'grassBush'],
    beetle: ['sandRock', 'grassBush'],
    snake: ['sandRock', 'grassBush'],
    armadillo: ['sandRock', 'grassBush'],
    fennec: ['tree', 'sandRock'],
    moth: ['fireHut'],
    owl: ['tree', 'grassBush'],
    firefly: ['shore', 'grassBush', 'floraFlower']
  };
  const keys = orderMap[kind] || ['sandRock', 'grassBush'];
  for (let k = 0; k < keys.length; k++) {
    const pool = buckets[keys[k]];
    if (pool && pool.length > 0) {
      const idx = Math.floor(hash2i(idSeed, k + 7, (world.seed || 1) + 1301) * pool.length);
      return pool[idx];
    }
  }
  if (kind === 'fish') return null;
  const wx = world.wellX ?? Math.floor(size / 2);
  const wy = world.wellY ?? Math.floor(size / 2);
  const ox = Math.round((hash2i(idSeed, 11, (world.seed || 1) + 1307) - 0.5) * 6);
  const oy = Math.round((hash2i(idSeed, 13, (world.seed || 1) + 1319) - 0.5) * 6);
  return {
    x: Math.max(2, Math.min(size - 3, wx + ox)),
    y: Math.max(2, Math.min(size - 3, wy + oy))
  };
}

function isNearWater(world, x, y, radius = 2) {
  const { size, water } = world;
  if (!water) return false;
  const cx = Math.round(x);
  const cy = Math.round(y);
  for (let oy = -radius; oy <= radius; oy++) {
    const ny = cy + oy;
    if (ny < 0 || ny >= size) continue;
    for (let ox = -radius; ox <= radius; ox++) {
      const nx = cx + ox;
      if (nx < 0 || nx >= size) continue;
      if (water[ny * size + nx] >= 0.08) return true;
    }
  }
  return false;
}

/**
 * Rich Biodiversity Fauna Engine (Bloco F) & Disperser birds (Bloco D3).
 */
export function stepFauna(world, ecoDt) {
  if (!Array.isArray(world.fauna)) world.fauna = [];
  const { size, mat, struct, flora, water, moisture, dormantSeed, dormantSpecies, dormantTimer } = world;

  let maxId = 0;
  for (let i = 0; i < world.fauna.length; i++) {
    const b = world.fauna[i];
    if (!b) continue;
    if (!b.kind) b.kind = 'songbird';
    if ((b.id || 0) > maxId) maxId = b.id;
  }

  const era = getBiosphereEra(world).era;
  const tod = world.timeOfDay ?? 12;
  const isNight = tod >= 18 || tod < 6;
  const softCap = Math.min(34, 10 + era * 4);

  const trees = world.stats?.treeCount ?? 0;
  const bushes = world.stats?.bushCount ?? 0;
  const waterCells = world.stats?.waterRatio ?? 0;
  const blooms = world.stats?.bloomCount ?? 0;
  const grass = world.stats?.grassCount ?? 0;
  const hasFire = (world.stats?.activeFires ?? 0) > 0;
  const hutCount = world.stats?.hutCount ?? 0;
  const villagerCount = Array.isArray(world.villagers) ? world.villagers.length : 0;
  let cropCount = 0;
  const cellCount = (size || 0) * (size || 0);
  for (let i = 0; i < cellCount; i++) {
    if ((world.crops && world.crops[i] > 0.05) || (struct && struct[i] === STRUCT.CROP)) {
      cropCount++;
    }
  }
  const hasCrops = cropCount > 0;

  // Despawn ambient critters (except up to 3 songbirds) whose activeTime mismatches isNight
  let keptBirds = 0;
  world.fauna = world.fauna.filter((b) => {
    if (!b) return false;
    if (b.kind === 'songbird') {
      if (keptBirds < 3) {
        keptBirds++;
        return true;
      }
      return false;
    }
    const meta = faunaById(b.kind);
    if (!meta) return false;
    if (meta.activeTime === 'day' && isNight) return false;
    if (meta.activeTime === 'night' && !isNight) return false;
    return true;
  });

  if (world.fauna.length > softCap) {
    const trimmed = [];
    let ambientAllowed = Math.max(0, softCap - keptBirds);
    for (let i = 0; i < world.fauna.length; i++) {
      const b = world.fauna[i];
      if (b.kind === 'songbird') {
        trimmed.push(b);
      } else if (ambientAllowed > 0) {
        trimmed.push(b);
        ambientAllowed--;
      }
    }
    world.fauna = trimmed;
  }

  // Maintain disperser songbirds whenever trees >= 3
  const targetBirds = trees >= 3 ? Math.min(3, Math.floor(trees / 3)) : 0;
  let birdCount = keptBirds;
  while (birdCount < targetBirds && world.fauna.length < 28) {
    maxId++;
    world.fauna.push({
      id: maxId,
      kind: 'songbird',
      x: world.wellX,
      y: world.wellY,
      vx: 0,
      vy: 0,
      phase: (maxId * 1.37) % (Math.PI * 2),
      seedTimer: 0
    });
    birdCount++;
  }

  // Ambient biodiversity targets by Era, habitat, and day/night + cozy village pets
  const desired = {
    cat: villagerCount >= 10 ? Math.min(4, 1 + Math.floor((villagerCount - 10) / 4)) : 0,
    chicken: !isNight ? (hasCrops ? Math.min(5, 1 + Math.max(1, Math.floor(cropCount / 3))) : 1) : 0,
    lizard: !isNight ? (era >= 2 ? 2 : 1) : 0,
    beetle: !isNight ? (era >= 2 ? 2 : 1) : 0,
    firefly: (isNight && (bushes + trees > 0 || waterCells > 0.002)) ? Math.min(4, 2 + Math.floor((bushes + trees) / 6)) : 0,
    moth: (isNight && (hasFire || hutCount > 0)) ? (hasFire && hutCount > 0 ? 2 : 1) : 0,
    butterfly: (era >= 2 && !isNight && (bushes > 0 || blooms > 0)) ? Math.min(3, 1 + Math.floor((bushes + blooms) / 5)) : 0,
    bee: (era >= 2 && !isNight && (blooms > 0 || hasCrops)) ? Math.min(3, 1 + Math.floor(blooms / 4) + (hasCrops ? 1 : 0)) : 0,
    dragonfly: (era >= 2 && !isNight && waterCells > 0.005) ? (waterCells > 0.015 ? 2 : 1) : 0,
    fish: (era >= 2 && waterCells > 0.008) ? (waterCells > 0.02 ? 2 : 1) : 0,
    snake: (era >= 2 && !isNight) ? 1 : 0,
    frog: (era >= 3 && waterCells > 0.005) ? (waterCells > 0.015 ? 2 : 1) : 0,
    turtle: (era >= 3 && !isNight && waterCells > 0.008) ? 1 : 0,
    ladybug: (era >= 3 && !isNight && bushes + grass > 2) ? (bushes + grass > 10 ? 2 : 1) : 0,
    grasshopper: (era >= 3 && !isNight && grass > 2) ? (grass > 10 ? 2 : 1) : 0,
    armadillo: era >= 3 ? 1 : 0,
    hare: (era >= 4 && !isNight && grass + bushes > 4) ? (grass + bushes > 14 ? 2 : 1) : 0,
    owl: (era >= 4 && isNight && trees >= 6) ? 1 : 0,
    heron: (era >= 5 && !isNight && waterCells > 0.015) ? 1 : 0,
    fennec: (era >= 5 && trees >= 8) ? 1 : 0
  };

  const counts = {};
  for (let i = 0; i < world.fauna.length; i++) {
    const knd = world.fauna[i].kind;
    counts[knd] = (counts[knd] || 0) + 1;
  }

  let buckets = null;
  const entries = Object.entries(desired);
  for (let e = 0; e < entries.length && world.fauna.length < softCap; e++) {
    const [kind, target] = entries[e];
    let have = counts[kind] || 0;
    while (have < target && world.fauna.length < softCap) {
      if (!buckets) buckets = collectFaunaHabitatBuckets(world);
      maxId++;
      const pos = pickFaunaSpawnPos(world, kind, buckets, maxId);
      if (!pos) break;
      const seedBase = (world.seed || 1) + 1361;
      const petVariant = kind === 'cat'
        ? CAT_VARIANTS[maxId % CAT_VARIANTS.length]
        : (kind === 'chicken' ? CHICKEN_VARIANTS[maxId % CHICKEN_VARIANTS.length] : undefined);
      world.fauna.push({
        id: maxId,
        kind,
        ...(petVariant ? { variant: petVariant } : {}),
        x: pos.x,
        y: pos.y,
        vx: (hash2i(maxId, 1, seedBase) - 0.5) * 0.8,
        vy: (hash2i(maxId, 2, seedBase) - 0.5) * 0.8,
        phase: hash2i(maxId, 3, seedBase) * Math.PI * 2,
        seedTimer: 0
      });
      have++;
      counts[kind] = have;
    }
  }

  if (world.fauna.length === 0 || ecoDt <= 0) return;

  const pool = [SPECIES.COMMON_BUSH, SPECIES.FOOD_BUSH, SPECIES.ALGAROBA, SPECIES.AROEIRA];
  const stepDt = Math.min(ecoDt, 1.0);
  const simTick = Math.floor((world.simTime || 0) * 2);

  for (let k = 0; k < world.fauna.length; k++) {
    const critter = world.fauna[k];
    if (critter.kind === 'songbird') {
      critter.seedTimer = (critter.seedTimer || 0) + ecoDt;
      if (critter.seedTimer >= 18) {
        critter.seedTimer = 0;
        const t = Math.floor((world.simTime || 0) * 10) + critter.id * 31;
        const rx = Math.max(4, Math.min(size - 5, Math.floor(hash2i(t, critter.id, world.seed + 901) * size)));
        const ry = Math.max(4, Math.min(size - 5, Math.floor(hash2i(critter.id, t, world.seed + 907) * size)));
        critter.x = rx;
        critter.y = ry;
        const idx = ry * size + rx;
        if (
          dormantSeed &&
          mat[idx] !== MAT.ROCK &&
          struct[idx] === STRUCT.NONE &&
          flora[idx] === FLORA.NONE &&
          moisture[idx] >= 0.22 &&
          dormantSeed[idx] === 0
        ) {
          const spId = pool[Math.floor(hash2i(rx, ry, world.seed + 919) * pool.length)];
          dormantSeed[idx] = spId === SPECIES.COMMON_BUSH || spId === SPECIES.FOOD_BUSH ? FLORA.BUSH : FLORA.TREE;
          if (dormantSpecies) dormantSpecies[idx] = spId;
          if (dormantTimer) dormantTimer[idx] = 0;
          wakeTileRegion(world, idx);
        }
      }
      continue;
    }

    critter.phase = ((critter.phase || 0) + ecoDt * 2.4) % (Math.PI * 2);
    const cid = critter.id || (k + 1);
    const h1 = hash2i(cid, simTick, (world.seed || 1) + 1409) - 0.5;
    const h2 = hash2i(simTick, cid, (world.seed || 1) + 1423) - 0.5;
    const speed = (critter.kind === 'turtle' || critter.kind === 'armadillo') ? 0.35
      : (critter.kind === 'butterfly' || critter.kind === 'bee' || critter.kind === 'dragonfly' || critter.kind === 'firefly') ? 1.15
      : (critter.kind === 'hare' || critter.kind === 'heron' || critter.kind === 'fennec') ? 1.0
      : 0.65;

    critter.vx = (critter.vx || 0) * 0.7 + h1 * speed * 0.6;
    critter.vy = (critter.vy || 0) * 0.7 + h2 * speed * 0.6;

    const curX = critter.x ?? (world.wellX ?? Math.floor(size / 2));
    const curY = critter.y ?? (world.wellY ?? Math.floor(size / 2));
    if (critter.kind === 'cat' || critter.kind === 'chicken') {
      const strolling = Math.sin((world.simTime || 0) * 0.4 + cid * 1.9) > -0.25;
      if (!strolling) {
        critter.vx *= 0.25;
        critter.vy *= 0.25;
      } else {
        const anchorX = world.wellX ?? Math.floor(size / 2);
        const anchorY = world.wellY ?? Math.floor(size / 2);
        const adx = anchorX - curX;
        const ady = anchorY - curY;
        const distAnchor = Math.hypot(adx, ady);
        if (distAnchor > 14) {
          critter.vx = (critter.vx || 0) * 0.5 + (adx / distAnchor) * 0.55;
          critter.vy = (critter.vy || 0) * 0.5 + (ady / distAnchor) * 0.55;
        }
      }
    }
    const nx = Math.max(2, Math.min(size - 3, curX + critter.vx * stepDt));
    const ny = Math.max(2, Math.min(size - 3, curY + critter.vy * stepDt));
    const nIdx = Math.round(ny) * size + Math.round(nx);

    if (critter.kind === 'fish') {
      if (water && water[nIdx] >= 0.12 && (!mat || mat[nIdx] !== MAT.ROCK)) {
        critter.x = nx;
        critter.y = ny;
      } else {
        critter.vx = -(critter.vx || 0);
        critter.vy = -(critter.vy || 0);
      }
    } else if (critter.kind === 'frog' || critter.kind === 'turtle' || critter.kind === 'dragonfly' || critter.kind === 'heron') {
      const wasNearWater = isNearWater(world, curX, curY, 3);
      if (!wasNearWater || isNearWater(world, nx, ny, 3)) {
        critter.x = nx;
        critter.y = ny;
      } else {
        critter.vx = -(critter.vx || 0);
        critter.vy = -(critter.vy || 0);
      }
    } else if (water && water[nIdx] >= 0.25 && critter.kind !== 'firefly' && critter.kind !== 'moth' && critter.kind !== 'owl') {
      critter.vx = -(critter.vx || 0);
      critter.vy = -(critter.vy || 0);
    } else {
      critter.x = nx;
      critter.y = ny;
    }

    if (critter.kind === 'chicken' && !isNight) {
      critter.eggTimer = (Number.isFinite(critter.eggTimer) ? critter.eggTimer : 24) - ecoDt;
      if (critter.eggTimer <= 0) {
        critter.eggTimer = 55;
        if (!Array.isArray(world.eggDrops)) world.eggDrops = [];
        if (world.eggDrops.length < 6) {
          const ex = Math.max(0, Math.min(size - 1, Math.round(critter.x)));
          const ey = Math.max(0, Math.min(size - 1, Math.round(critter.y)));
          const eIdx = ey * size + ex;
          const isPassableEggTile = (!mat || mat[eIdx] !== MAT.ROCK)
            && (!mat || mat[eIdx] !== MAT.WATER)
            && (!water || water[eIdx] < 0.25);
          if (isPassableEggTile) {
            world._eggSeq = (world._eggSeq || 0) + 1;
            world.eggDrops.push({
              id: world._eggSeq,
              x: ex,
              y: ey,
              day: world.day || 1
            });
          }
        }
      }
    }

    if (critter.kind === 'bee') {
      const bx = Math.max(0, Math.min(size - 1, Math.round(critter.x)));
      const by = Math.max(0, Math.min(size - 1, Math.round(critter.y)));
      let pollinated = false;
      for (let oy = -1; oy <= 1 && !pollinated; oy++) {
        const py = by + oy;
        if (py < 0 || py >= size) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const px = bx + ox;
          if (px < 0 || px >= size) continue;
          const pIdx = py * size + px;
          if (struct && struct[pIdx] === STRUCT.CROP && world.crops && world.crops[pIdx] < 1.0) {
            world.crops[pIdx] = Math.min(1.0, world.crops[pIdx] + 0.02 * ecoDt);
            pollinated = true;
            break;
          }
          if (flora && (flora[pIdx] === FLORA.BUSH || flora[pIdx] === FLORA.TREE) && world.fruitTimer) {
            world.fruitTimer[pIdx] = (world.fruitTimer[pIdx] || 0) + 0.5 * ecoDt;
            pollinated = true;
            break;
          }
        }
      }
    }
  }
}

/**
 * Collects all dropped chicken eggs within `radius` tiles of (gx, gy), adding them to world.eggs and world.food.
 * @param {object} world
 * @param {number} gx
 * @param {number} gy
 * @param {number} [radius=2.6]
 * @returns {{ count: number, eggs: number }}
 */
export function collectEggsNear(world, gx, gy, radius = 2.6) {
  if (!world || !Array.isArray(world.eggDrops) || world.eggDrops.length === 0) {
    return { count: 0, eggs: world?.eggs || 0 };
  }
  const r = Number.isFinite(radius) ? radius : 2.6;
  const remaining = [];
  let count = 0;
  for (let i = 0; i < world.eggDrops.length; i++) {
    const egg = world.eggDrops[i];
    if (!egg) continue;
    if (Math.hypot((egg.x ?? 0) - gx, (egg.y ?? 0) - gy) <= r) {
      count += 1;
    } else {
      remaining.push(egg);
    }
  }
  if (count > 0) {
    world.eggDrops = remaining;
    world.eggs = (world.eggs || 0) + count;
    world.food = (world.food || 0) + count;
  }
  return { count, eggs: world.eggs || 0 };
}

/**
 * Desert Caravan: visits periodically once a hut exists, offering asymmetric barter (Bloco D3).
 */
export function stepCaravan(world, dt) {
  return stepCaravanSystem(world, dt);
}

/**
 * Execute the active caravan asymmetric trade (Bloco D3).
 */
export function tradeWithCaravan(world) {
  return executeCaravanDeal(world, 0, 'fair');
}

/**
 * Combined tick for all Bloco D village systems.
 */
export function stepVillageSystems(world, dt, ecoDt) {
  stepCrops(world, ecoDt);
  stepVillagers(world, dt);
  stepFauna(world, ecoDt);
  stepCaravan(world, dt);
  stepVisitors(world, dt);
}
