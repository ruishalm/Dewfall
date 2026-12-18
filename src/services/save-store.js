/**
 * Persistence store for DewKeeper world checkpoints and collapsed-era remains.
 * Structured around a clean storage-agnostic contract so Firebase Firestore
 * can plug into the same interface later.
 */

import { FLORA, MAT, STRUCT, STARTING_SEED_BANK, computeWaterTableH, recomputeCoverFields, recomputeStats, computeDestinationBiomes } from '../sim/world.js';
import { DEFAULT_PLAYER_APPEARANCE } from '../sim/villager-catalog.js';
import { initRegions, refreshRegionTables } from '../sim/regions.js';
import { normalizeTutorialState } from '../sim/tutorial.js';

export const CHECKPOINT_KEY = 'dewfall_checkpoint_v1';
export const REMAINS_KEY = 'dewfall_remains_v1';
export const GUARDIAN_PRESET_KEY = 'dewfall_guardian_appearance_v1';

export function loadGuardianAppearancePreset() {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_PLAYER_APPEARANCE };
    const raw = localStorage.getItem(GUARDIAN_PRESET_KEY);
    if (!raw) return { ...DEFAULT_PLAYER_APPEARANCE };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_PLAYER_APPEARANCE };
    return { ...DEFAULT_PLAYER_APPEARANCE, ...parsed };
  } catch {
    return { ...DEFAULT_PLAYER_APPEARANCE };
  }
}

export function saveGuardianAppearancePreset(app) {
  const merged = { ...DEFAULT_PLAYER_APPEARANCE, ...(app && typeof app === 'object' ? app : {}) };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(GUARDIAN_PRESET_KEY, JSON.stringify(merged));
    }
  } catch {
    // ignore storage errors
  }
  return merged;
}
export const SAVE_SLOTS = ['slot1', 'slot2', 'slot3'];
const SLOT_KEY_PREFIX = 'dewfall_slot_v1_';

const FLOAT_FIELDS = [
  'hmap',
  'baseHmap',
  'fruitTimer',
  'wear',
  'wearIdle',
  'bridgeWear',
  'bridgeIdle',
  'water',
  'moisture',
  'fertility',
  'ash',
  'veg',
  'dryFuel',
  'fire',
  'shade',
  'windShelter',
  'plantHp',
  'plantAge',
  'dormantTimer',
  'networkScore',
  'potWater',
  'waterPot'
];

const UINT8_FIELDS = ['struct', 'mat', 'flora', 'species', 'plantStage', 'plantFlags', 'dormantSeed', 'dormantSpecies', 'pathMask', 'structRot', 'hutLevel', 'paved', 'suggestedPath', 'bridgePaved', 'benches', 'torches'];

const OPTIONAL_ECOLOGY_FIELDS = new Set([
  'flora',
  'species',
  'dormantSpecies',
  'fruitTimer',
  'wear',
  'wearIdle',
  'paved',
  'potWater',
  'suggestedPath',
  'bridgeWear',
  'bridgeIdle',
  'bridgePaved',
  'structRot',
  'hutLevel',
  'plantHp',
  'plantAge',
  'dormantTimer',
  'dormantSeed',
  'networkScore',
  'plantStage',
  'plantFlags',
  'pathMask',
  'waterPot',
  'benches',
  'torches'
]);

function serializeFloatArray(arr) {
  const out = new Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    out[i] = Number.isFinite(v) ? Math.round(v * 10000) / 10000 : 0;
  }
  return out;
}

function serializeUint8Array(arr) {
  return Array.from(arr);
}

function rehydrateFloatArray(raw, length) {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const v = Number(raw[i]);
    out[i] = Number.isFinite(v) ? v : 0;
  }
  return out;
}

function rehydrateUint8Array(raw, length) {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    const v = Number(raw[i]);
    out[i] = Number.isFinite(v) ? Math.max(0, Math.min(255, v | 0)) : 0;
  }
  return out;
}

function serializeWorld(world) {
  const payload = {
    version: 1,
    savedAt: Date.now(),
    size: world.size,
    seed: world.seed,
    generation: world.generation ?? 1,
    timeOfDay: world.timeOfDay ?? 7.5,
    day: world.day ?? 1,
    simTime: world.simTime ?? 0,
    windAngle: world.windAngle ?? Math.PI * 0.35,
    windStrength: world.windStrength ?? 0.42,
    weather: world.weather ?? 'dry',
    weatherOverride: world.weatherOverride ?? null,
    dewPulseActive: Boolean(world.dewPulseActive),
    springAwakened: Boolean(world.springAwakened),
    springActive: Boolean(world.springActive),
    springFlowRate: world.springFlowRate ?? 1.6,
    wellX: world.wellX,
    wellY: world.wellY,
    springX: world.springX,
    springY: world.springY,
    aquiferHp: world.aquiferHp ?? 30,
    aquiferMax: world.aquiferMax ?? 100,
    aquiferRatio: Number.isFinite(world.aquiferRatio)
      ? world.aquiferRatio
      : ((world.aquiferMax ?? 100) > 0 ? Math.max(0, Math.min(1, (world.aquiferHp ?? 30) / (world.aquiferMax ?? 100))) : 0),
    waterTableH: Number.isFinite(world.waterTableH)
      ? world.waterTableH
      : computeWaterTableH((world.aquiferMax ?? 100) > 0 ? (world.aquiferHp ?? 30) / (world.aquiferMax ?? 100) : 0),
    aquiferRegenRate: world.aquiferRegenRate ?? 0,
    aquiferDrainRate: world.aquiferDrainRate ?? 0,
    bucketWater: world.bucketWater ?? 0,
    bucketMax: world.bucketMax ?? 6,
    seeds: world.seeds ?? 0,
    seedBank: serializeSeedBank(world.seedBank),
    pace: world.pace === 'lab' ? 'lab' : 'jogo',
    // lençol e memória de segurança por região (GDD §7.13)
    regionAquifer: world.regionAquifer ? Array.from(world.regionAquifer) : null,
    regionSafetyPeak: world.regionSafetyPeak ? Array.from(world.regionSafetyPeak) : null,
    wood: world.wood ?? 0,
    firewood: world.firewood ?? 0,
    food: world.food ?? 0,
    cookedFood: world.cookedFood ?? 0,
    straw: world.straw ?? 0,
    charcoal: world.charcoal ?? 0,
    ore: world.ore ?? 0,
    tools: world.tools ?? 0,
    eggs: world.eggs ?? 0,
    eggDrops: Array.isArray(world.eggDrops) ? world.eggDrops : [],
    _eggSeq: Number.isFinite(world._eggSeq) ? world._eggSeq : 0,
    director: world.director && typeof world.director === 'object' ? { ...world.director } : null,
    villagers: Array.isArray(world.villagers) ? world.villagers : [],
    visitors: Array.isArray(world.visitors) ? world.visitors : [],
    returningVisitors: Array.isArray(world.returningVisitors) ? world.returningVisitors : [],
    alumniVisitors: Array.isArray(world.alumniVisitors) ? world.alumniVisitors : [],
    visitorSpawnCooldown: Number.isFinite(world.visitorSpawnCooldown) ? world.visitorSpawnCooldown : 120,
    discoveredVillagers: Array.isArray(world.discoveredVillagers) ? world.discoveredVillagers : [],
    discoveredFauna: Array.isArray(world.discoveredFauna) ? world.discoveredFauna : [],
    fauna: Array.isArray(world.fauna) ? world.fauna.slice(0, 40) : [],
    lots: Array.isArray(world.lots) ? world.lots : [],
    hutUpgrades: Array.isArray(world.hutUpgrades) ? world.hutUpgrades : [],
    houseFurniture: world.houseFurniture && typeof world.houseFurniture === 'object' ? world.houseFurniture : {},
    playerAppearance: world.playerAppearance && typeof world.playerAppearance === 'object'
      ? { ...DEFAULT_PLAYER_APPEARANCE, ...world.playerAppearance }
      : { ...DEFAULT_PLAYER_APPEARANCE },
    playerProfession: typeof world.playerProfession === 'string' ? world.playerProfession : null,
    resourceReserves: world.resourceReserves && typeof world.resourceReserves === 'object' ? { ...world.resourceReserves } : {},
    resourcePriority: typeof world.resourcePriority === 'string' ? world.resourcePriority : null,
    warehousePallets: Array.isArray(world.warehousePallets) && world.warehousePallets.length === 2
      ? [...world.warehousePallets]
      : ['wood', 'stone'],
    caravan: world.caravan || null,
    merchantRelations: world.merchantRelations && typeof world.merchantRelations === 'object' ? world.merchantRelations : {},
    recruitedMerchants: Array.isArray(world.recruitedMerchants) ? world.recruitedMerchants : [],
    discoveredCollectibles: Array.isArray(world.discoveredCollectibles) ? world.discoveredCollectibles : [],
    collectibleInventory: world.collectibleInventory && typeof world.collectibleInventory === 'object' ? { ...world.collectibleInventory } : {},
    socialArt: Array.isArray(world.socialArt) ? world.socialArt : [],
    shape: world.shape || 'basin',
    startMode: world.startMode || 'legacy',
    oasisPhase: world.oasisPhase || 1,
    oasisCells: Array.isArray(world.oasisCells) ? world.oasisCells : [],
    oasisTreeIdx: Number.isInteger(world.oasisTreeIdx) ? world.oasisTreeIdx : -1,
    wellBoosted: Boolean(world.wellBoosted),
    lakeX: world.lakeX ?? -1,
    lakeY: world.lakeY ?? -1,
    lakeRadius: world.lakeRadius ?? 0,
    firesLit: world.firesLit !== false,
    fireBurnDebt: world.fireBurnDebt ?? 0,
    stone: world.stone ?? 0,
    lastEvent: world.lastEvent ?? null,
    collapsed: Boolean(world.collapsed),
    collapseReason: world.collapseReason ?? null,
    stats: world.stats ? { ...world.stats } : {},
    tutorial: world.tutorial && typeof world.tutorial === 'object'
      ? JSON.parse(JSON.stringify(world.tutorial)) : null,
    worldFacts: Array.isArray(world.worldFacts) ? [...world.worldFacts] : []
  };

  for (const key of FLOAT_FIELDS) {
    if (world[key]) {
      payload[key] = serializeFloatArray(world[key]);
    }
  }
  for (const key of UINT8_FIELDS) {
    if (world[key]) {
      payload[key] = serializeUint8Array(world[key]);
    }
  }

  return payload;
}

function serializeSeedBank(bank) {
  const out = {};
  if (!bank || typeof bank !== 'object') return out;
  for (const [key, n] of Object.entries(bank)) {
    if (typeof key === 'string' && Number.isFinite(n) && n >= 0) out[key] = Math.floor(n);
  }
  return out;
}

function rehydrateWorld(data) {
  if (!data || typeof data !== 'object') return null;
  const size = data.size | 0;
  if (size <= 0 || size > 512) return null;
  const n = size * size;

  for (const key of FLOAT_FIELDS) {
    if (OPTIONAL_ECOLOGY_FIELDS.has(key)) continue;
    if (!Array.isArray(data[key]) || data[key].length !== n) return null;
  }
  for (const key of UINT8_FIELDS) {
    if (OPTIONAL_ECOLOGY_FIELDS.has(key)) continue;
    if (!Array.isArray(data[key]) || data[key].length !== n) return null;
  }

  const aquiferHp = Number.isFinite(data.aquiferHp) ? data.aquiferHp : 30;
  const aquiferMax = Number.isFinite(data.aquiferMax) ? data.aquiferMax : 100;
  const aquiferRatio = Number.isFinite(data.aquiferRatio)
    ? Math.max(0, Math.min(1, data.aquiferRatio))
    : (aquiferMax > 0 ? Math.max(0, Math.min(1, aquiferHp / aquiferMax)) : 0);
  const waterTableH = Number.isFinite(data.waterTableH)
    ? data.waterTableH
    : computeWaterTableH(aquiferRatio);

  const world = {
    size,
    seed: Number.isFinite(data.seed) ? data.seed : 1337,
    generation: Number.isFinite(data.generation) ? data.generation : 1,
    timeOfDay: Number.isFinite(data.timeOfDay) ? data.timeOfDay : 7.5,
    day: Number.isFinite(data.day) ? data.day : 1,
    simTime: Number.isFinite(data.simTime) ? data.simTime : 0,
    windAngle: Number.isFinite(data.windAngle) ? data.windAngle : Math.PI * 0.35,
    windStrength: Number.isFinite(data.windStrength) ? data.windStrength : 0.42,
    weather: typeof data.weather === 'string' ? data.weather : 'dry',
    weatherOverride: typeof data.weatherOverride === 'string' ? data.weatherOverride : null,
    dewPulseActive: Boolean(data.dewPulseActive),
    springAwakened: Boolean(data.springAwakened),
    springActive: data.springAwakened !== undefined ? Boolean(data.springActive) : data.springActive !== false,
    springFlowRate: Number.isFinite(data.springFlowRate) ? data.springFlowRate : 1.6,
    wellX: Number.isFinite(data.wellX) ? data.wellX : Math.floor(size * 0.36),
    wellY: Number.isFinite(data.wellY) ? data.wellY : Math.floor(size * 0.32),
    springX: Number.isFinite(data.springX) ? data.springX : Math.floor(size * 0.5),
    springY: Number.isFinite(data.springY) ? data.springY : Math.floor(size * 0.16),
    aquiferHp,
    aquiferMax,
    aquiferRatio,
    waterTableH,
    aquiferRegenRate: Number.isFinite(data.aquiferRegenRate) ? data.aquiferRegenRate : 0,
    aquiferDrainRate: Number.isFinite(data.aquiferDrainRate) ? data.aquiferDrainRate : 0,
    bucketWater: Number.isFinite(data.bucketWater) ? data.bucketWater : 0,
    bucketMax: Number.isFinite(data.bucketMax) ? data.bucketMax : 6,
    seeds: Number.isFinite(data.seeds) ? data.seeds : 0,
    // saves from before the species seeds get the starting bank
    seedBank: data.seedBank && typeof data.seedBank === 'object'
      ? serializeSeedBank(data.seedBank)
      : { ...STARTING_SEED_BANK },
    // ritmo (v0.6.2): saves antigos foram jogados na velocidade do Lab
    pace: data.pace === 'jogo' ? 'jogo' : 'lab',
    wood: Number.isFinite(data.wood) ? data.wood : 0,
    // lenha (v0.7.4): saves antigos começam com a lenha inicial
    firewood: Number.isFinite(data.firewood) ? data.firewood : 6,
    food: Number.isFinite(data.food) ? data.food : 0,
    cookedFood: Number.isFinite(data.cookedFood) ? data.cookedFood : 0,
    straw: Number.isFinite(data.straw) ? data.straw : 0,
    charcoal: Number.isFinite(data.charcoal) ? data.charcoal : 0,
    ore: Number.isFinite(data.ore) ? data.ore : 0,
    tools: Number.isFinite(data.tools) ? data.tools : 0,
    eggs: Number.isFinite(data.eggs) ? data.eggs : 0,
    eggDrops: Array.isArray(data.eggDrops) ? data.eggDrops : [],
    _eggSeq: Number.isFinite(data._eggSeq) ? data._eggSeq : 0,
    director: data.director && typeof data.director === 'object' ? { ...data.director } : null,
    villagers: Array.isArray(data.villagers) ? data.villagers : [],
    visitors: Array.isArray(data.visitors) ? data.visitors : [],
    returningVisitors: Array.isArray(data.returningVisitors) ? data.returningVisitors : [],
    alumniVisitors: Array.isArray(data.alumniVisitors) ? data.alumniVisitors : [],
    visitorSpawnCooldown: Number.isFinite(data.visitorSpawnCooldown) ? data.visitorSpawnCooldown : 120,
    discoveredVillagers: Array.isArray(data.discoveredVillagers) ? data.discoveredVillagers : [],
    discoveredFauna: Array.isArray(data.discoveredFauna) ? data.discoveredFauna : [],
    lots: Array.isArray(data.lots) ? data.lots : [],
    hutUpgrades: Array.isArray(data.hutUpgrades) ? data.hutUpgrades : [],
    houseFurniture: data.houseFurniture && typeof data.houseFurniture === 'object' ? data.houseFurniture : {},
    playerAppearance: data.playerAppearance && typeof data.playerAppearance === 'object'
      ? { ...DEFAULT_PLAYER_APPEARANCE, ...data.playerAppearance }
      : { ...DEFAULT_PLAYER_APPEARANCE },
    playerProfession: typeof data.playerProfession === 'string' ? data.playerProfession : null,
    resourceReserves: data.resourceReserves && typeof data.resourceReserves === 'object' ? { ...data.resourceReserves } : {},
    resourcePriority: typeof data.resourcePriority === 'string' ? data.resourcePriority : null,
    warehousePallets: Array.isArray(data.warehousePallets) && data.warehousePallets.length === 2
      ? [...data.warehousePallets]
      : ['wood', 'stone'],
    fauna: Array.isArray(data.fauna) ? data.fauna : [],
    caravan: data.caravan || null,
    merchantRelations: data.merchantRelations && typeof data.merchantRelations === 'object' ? data.merchantRelations : {},
    recruitedMerchants: Array.isArray(data.recruitedMerchants) ? data.recruitedMerchants : [],
    discoveredCollectibles: Array.isArray(data.discoveredCollectibles) ? data.discoveredCollectibles : [],
    collectibleInventory: data.collectibleInventory && typeof data.collectibleInventory === 'object' ? { ...data.collectibleInventory } : {},
    socialArt: Array.isArray(data.socialArt) ? data.socialArt : [],
    crops: data.crops ? new Float32Array(data.crops) : new Float32Array(n),
    cropMulch: data.cropMulch ? new Uint8Array(data.cropMulch) : new Uint8Array(n),
    waterPot: data.waterPot ? new Float32Array(data.waterPot) : new Float32Array(n),
    benches: data.benches ? new Uint8Array(data.benches) : new Uint8Array(n),
    torches: data.torches ? new Uint8Array(data.torches) : new Uint8Array(n),
    shape: typeof data.shape === 'string' ? data.shape : 'basin',
    startMode: typeof data.startMode === 'string' ? data.startMode : 'legacy',
    oasisPhase: Number.isFinite(data.oasisPhase) ? data.oasisPhase : 1,
    oasisCells: Array.isArray(data.oasisCells) ? data.oasisCells : [],
    oasisTreeIdx: Number.isInteger(data.oasisTreeIdx) ? data.oasisTreeIdx : -1,
    wellBoosted: Boolean(data.wellBoosted),
    lakeX: Number.isFinite(data.lakeX) ? data.lakeX : -1,
    lakeY: Number.isFinite(data.lakeY) ? data.lakeY : -1,
    lakeRadius: Number.isFinite(data.lakeRadius) ? data.lakeRadius : 0,
    firesLit: data.firesLit !== false,
    fireBurnDebt: Number.isFinite(data.fireBurnDebt) ? data.fireBurnDebt : 0,
    stone: Number.isFinite(data.stone) ? data.stone : 0,
    lastEvent: typeof data.lastEvent === 'string' ? data.lastEvent : null,
    collapsed: Boolean(data.collapsed),
    collapseReason: typeof data.collapseReason === 'string' ? data.collapseReason : null,
    stats: {
      greenRatio: 0,
      waterRatio: 0,
      dryFuelRatio: 0,
      avgMoisture: 0,
      activeFires: 0,
      vegCount: 0,
      hutCount: 0,
      treeCount: 0,
      bushCount: 0,
      grassCount: 0,
      dryTreeCount: 0,
      dryBushCount: 0,
      bloomCount: 0,
      fruitCount: 0,
      stableGroveCount: 0,
      swaleWaterCells: 0,
      spongeCells: 0,
      aquiferRatio,
      ...(data.stats && typeof data.stats === 'object' ? data.stats : {})
    },
    worldFacts: Array.isArray(data.worldFacts) ? [...data.worldFacts] : [],
    // save antigo sem tutorial: concluído, nunca incomoda
    tutorial: normalizeTutorialState(data.tutorial),
    _stepCount: 0,
    _waterDelta: new Float32Array(n),
    _moistDelta: new Float32Array(n),
    _fireDelta: new Float32Array(n),
    _hutCells: [],
    _campfireCells: [],
    _stableGroveCount: 0
  };

  for (const key of FLOAT_FIELDS) {
    if (OPTIONAL_ECOLOGY_FIELDS.has(key)) continue;
    world[key] = rehydrateFloatArray(data[key], n);
  }
  for (const key of UINT8_FIELDS) {
    if (OPTIONAL_ECOLOGY_FIELDS.has(key)) continue;
    world[key] = rehydrateUint8Array(data[key], n);
  }

  // Graceful migration fallback if an older checkpoint lacks flora
  if (Array.isArray(data.flora) && data.flora.length === n) {
    world.flora = rehydrateUint8Array(data.flora, n);
  } else {
    const flora = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const v = world.veg[i];
      if (v >= 0.72) flora[i] = FLORA.TREE;
      else if (v >= 0.35) flora[i] = FLORA.BUSH;
      else if (v >= 0.15) flora[i] = FLORA.GRASS;
    }
    world.flora = flora;
  }

  // Recover oasis coconut palm index for pre-fix oasis saves so it never turns into a pine tree on reload
  if ((!Number.isInteger(world.oasisTreeIdx) || world.oasisTreeIdx < 0) && world.startMode === 'oasis' && world.flora) {
    const candX = world.wellX + 4;
    const candY = world.wellY - 1;
    const candIdx = (candX >= 0 && candX < size && candY >= 0 && candY < size) ? (candY * size + candX) : -1;
    if (candIdx >= 0 && world.flora[candIdx] === FLORA.TREE) {
      world.oasisTreeIdx = candIdx;
    } else {
      let bestIdx = -1;
      let bestDist2 = Infinity;
      for (let oy = -6; oy <= 6; oy++) {
        const yy = world.wellY + oy;
        if (yy < 0 || yy >= size) continue;
        for (let ox = -6; ox <= 6; ox++) {
          const xx = world.wellX + ox;
          if (xx < 0 || xx >= size) continue;
          const ti = yy * size + xx;
          if (world.flora[ti] === FLORA.TREE) {
            const d2 = ox * ox + oy * oy;
            if (d2 < bestDist2) {
              bestDist2 = d2;
              bestIdx = ti;
            }
          }
        }
      }
      world.oasisTreeIdx = bestIdx;
    }
  }

  // Graceful migration fallback for v0.5 plant ecology arrays
  if (Array.isArray(data.plantStage) && data.plantStage.length === n) {
    world.plantStage = rehydrateUint8Array(data.plantStage, n);
  } else {
    const plantStage = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const fl = world.flora[i];
      const v = world.veg[i];
      if (fl === FLORA.TREE) {
        plantStage[i] = v >= 0.78 ? 2 : (v >= 0.42 ? 1 : 0);
      } else if (fl === FLORA.BUSH) {
        plantStage[i] = v >= 0.45 ? 1 : 0;
      }
    }
    world.plantStage = plantStage;
  }

  if (Array.isArray(data.plantHp) && data.plantHp.length === n) {
    world.plantHp = rehydrateFloatArray(data.plantHp, n);
  } else {
    const plantHp = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const fl = world.flora[i];
      const v = world.veg[i];
      if (fl === FLORA.TREE) {
        plantHp[i] = Math.max(40, Math.round(v * 140));
      } else if (fl === FLORA.BUSH) {
        plantHp[i] = Math.max(30, Math.round(v * 100));
      }
    }
    world.plantHp = plantHp;
  }

  if (Array.isArray(data.plantFlags) && data.plantFlags.length === n) {
    world.plantFlags = rehydrateUint8Array(data.plantFlags, n);
  } else {
    world.plantFlags = new Uint8Array(n);
  }

  if (Array.isArray(data.plantAge) && data.plantAge.length === n) {
    world.plantAge = rehydrateFloatArray(data.plantAge, n);
  } else {
    world.plantAge = new Float32Array(n);
  }

  if (Array.isArray(data.dormantSeed) && data.dormantSeed.length === n) {
    world.dormantSeed = rehydrateUint8Array(data.dormantSeed, n);
  } else {
    world.dormantSeed = new Uint8Array(n);
  }

  // species ids (v0.6): older saves have none, so every plant uses its form's default species
  world.species = Array.isArray(data.species) && data.species.length === n
    ? rehydrateUint8Array(data.species, n)
    : new Uint8Array(n);
  world.dormantSpecies = Array.isArray(data.dormantSpecies) && data.dormantSpecies.length === n
    ? rehydrateUint8Array(data.dormantSpecies, n)
    : new Uint8Array(n);
  // tempo até o próximo fruto (v0.6.2): saves antigos começam do zero
  // pisoteio (v0.7.3): saves antigos começam sem marcas
  world.wear = Array.isArray(data.wear) && data.wear.length === n
    ? rehydrateFloatArray(data.wear, n)
    : new Float32Array(n);
  world.wearIdle = Array.isArray(data.wearIdle) && data.wearIdle.length === n
    ? rehydrateFloatArray(data.wearIdle, n)
    : new Float32Array(n);
  world.fruitTimer = Array.isArray(data.fruitTimer) && data.fruitTimer.length === n
    ? rehydrateFloatArray(data.fruitTimer, n)
    : new Float32Array(n);
  // cabana virada (v0.7.4): saves antigos mantêm o giro de antes, que vinha da posição
  if (Array.isArray(data.structRot) && data.structRot.length === n) {
    world.structRot = rehydrateUint8Array(data.structRot, n);
  } else {
    world.structRot = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (world.struct[i] === STRUCT.HUT) world.structRot[i] = ((i % size) + ((i / size) | 0)) % 2;
    }
  }
  world.hutLevel = Array.isArray(data.hutLevel) && data.hutLevel.length === n
    ? rehydrateUint8Array(data.hutLevel, n)
    : new Uint8Array(n);
  world.paved = Array.isArray(data.paved) && data.paved.length === n
    ? rehydrateUint8Array(data.paved, n)
    : new Uint8Array(n);
  world.potWater = Array.isArray(data.potWater) && data.potWater.length === n
    ? rehydrateFloatArray(data.potWater, n)
    : new Float32Array(n);
  world.suggestedPath = Array.isArray(data.suggestedPath) && data.suggestedPath.length === n
    ? rehydrateUint8Array(data.suggestedPath, n)
    : new Uint8Array(n);
  world.bridgeWear = Array.isArray(data.bridgeWear) && data.bridgeWear.length === n
    ? rehydrateFloatArray(data.bridgeWear, n)
    : new Float32Array(n);
  world.bridgeIdle = Array.isArray(data.bridgeIdle) && data.bridgeIdle.length === n
    ? rehydrateFloatArray(data.bridgeIdle, n)
    : new Float32Array(n);
  world.bridgePaved = Array.isArray(data.bridgePaved) && data.bridgePaved.length === n
    ? rehydrateUint8Array(data.bridgePaved, n)
    : new Uint8Array(n);
  // bioma de destino: sai da semente e do terreno, então é recalculado ao carregar
  world.biome = computeDestinationBiomes(world, MAT);

  if (Array.isArray(data.dormantTimer) && data.dormantTimer.length === n) {
    world.dormantTimer = rehydrateFloatArray(data.dormantTimer, n);
  } else {
    world.dormantTimer = new Float32Array(n);
  }

  if (Array.isArray(data.pathMask) && data.pathMask.length === n) {
    world.pathMask = rehydrateUint8Array(data.pathMask, n);
  } else {
    world.pathMask = new Uint8Array(n);
  }

  if (Array.isArray(data.networkScore) && data.networkScore.length === n) {
    world.networkScore = rehydrateFloatArray(data.networkScore, n);
  } else {
    world.networkScore = new Float32Array(n);
  }

  // regiões (GDD §7.13): saves antigos têm um lençol só, que vale para todas
  initRegions(world, MAT);
  if (Array.isArray(data.regionAquifer) && data.regionAquifer.length === world.regionAquifer.length) {
    world.regionAquifer.set(data.regionAquifer.map((v) => (Number.isFinite(v) ? v : aquiferHp)));
  }
  if (Array.isArray(data.regionSafetyPeak) && data.regionSafetyPeak.length === world.regionSafetyPeak.length) {
    world.regionSafetyPeak.set(data.regionSafetyPeak.map((v) => (Number.isFinite(v) ? v : 0)));
  } else if (Number.isFinite(data.envSafetyPeak)) {
    world.regionSafetyPeak.fill(data.envSafetyPeak);
  }
  refreshRegionTables(world);

  recomputeCoverFields(world);
  recomputeStats(world);

  return world;
}

// ---------------------------------------------------------------------------
// Arrays compactados no save (mapa 1080: 270×270 tiles). Cada array numérico grande vira
// { $packed: 'f32rle', n, d }: os valores em float32, com repetições seguidas em um bloco só
// (o deserto é quase tudo zero), em base64. O resto do código continua lendo arrays comuns.
// ---------------------------------------------------------------------------
const PACK_MIN_LENGTH = 256;

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Array de números → { $packed, n, d }. Blocos: L > 0 = L valores; L < 0 = o próximo valor repetido -L vezes. */
export function packNumberArray(arr) {
  const words = new Uint32Array(Float32Array.from(arr).buffer);
  const out = [];
  let i = 0;
  const n = words.length;
  while (i < n) {
    let run = 1;
    while (i + run < n && words[i + run] === words[i] && run < 0x7fffffff) run++;
    if (run >= 3) {
      out.push(-run, words[i]);
      i += run;
      continue;
    }
    // literais até a próxima repetição de 3 ou mais
    const start = i;
    while (i < n) {
      if (i + 2 < n && words[i] === words[i + 1] && words[i] === words[i + 2]) break;
      i++;
    }
    out.push(i - start);
    for (let k = start; k < i; k++) out.push(words[k]);
  }
  const buf = new Uint32Array(out.length);
  for (let k = 0; k < out.length; k++) buf[k] = out[k] >>> 0;
  return { $packed: 'f32rle', n, d: bytesToBase64(new Uint8Array(buf.buffer)) };
}

/** { $packed, n, d } → array de números. */
export function unpackNumberArray(p) {
  const bytes = base64ToBytes(p.d);
  const src = new Int32Array(bytes.buffer, 0, bytes.length >> 2);
  const words = new Uint32Array(p.n);
  let o = 0;
  for (let k = 0; k < src.length && o < p.n;) {
    const L = src[k++];
    if (L < 0) {
      words.fill(src[k++] >>> 0, o, Math.min(p.n, o - L));
      o -= L;
    } else {
      for (let j = 0; j < L; j++) words[o++] = src[k++] >>> 0;
    }
  }
  return Array.from(new Float32Array(words.buffer));
}

function packPayload(payload) {
  const out = {};
  for (const [key, value] of Object.entries(payload)) {
    out[key] = Array.isArray(value) && value.length >= PACK_MIN_LENGTH && typeof value[0] === 'number'
      ? packNumberArray(value)
      : value;
  }
  return out;
}

function unpackPayload(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  for (const [key, value] of Object.entries(payload)) {
    if (value && typeof value === 'object' && value.$packed === 'f32rle') payload[key] = unpackNumberArray(value);
  }
  return payload;
}

export function serializeWorldPacked(world) {
  return packPayload(serializeWorld(world));
}

export function rehydrateWorldPacked(rawOrObj) {
  const parsed = typeof rawOrObj === 'string' ? JSON.parse(rawOrObj) : rawOrObj;
  return rehydrateWorld(unpackPayload(parsed));
}

/**
 * Create a localStorage-backed persistence store for checkpoints, 3 save slots, and era remains.
 * @param {{ storage?: Storage|null }} [options]
 */
export function createSaveStore({ storage } = {}) {
  function getStorage() {
    if (storage !== undefined) return storage;
    try {
      return typeof globalThis !== 'undefined' && globalThis.localStorage
        ? globalThis.localStorage
        : null;
    } catch {
      return null;
    }
  }

  function saveCheckpoint(world) {
    if (!world) return false;
    const store = getStorage();
    if (!store) return false;
    try {
      const payload = packPayload(serializeWorld(world));
      store.setItem(CHECKPOINT_KEY, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  function loadCheckpoint() {
    const store = getStorage();
    if (!store) return null;
    try {
      const raw = store.getItem(CHECKPOINT_KEY);
      if (!raw) return null;
      const parsed = unpackPayload(JSON.parse(raw));
      return rehydrateWorld(parsed);
    } catch {
      return null;
    }
  }

  function saveRemains(remains) {
    if (!remains) return false;
    const store = getStorage();
    if (!store) return false;
    try {
      store.setItem(REMAINS_KEY, JSON.stringify(remains));
      return true;
    } catch {
      return false;
    }
  }

  function loadRemains() {
    const store = getStorage();
    if (!store) return null;
    try {
      const raw = store.getItem(REMAINS_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  function clearSave() {
    const store = getStorage();
    if (!store) return false;
    try {
      store.removeItem(CHECKPOINT_KEY);
      store.removeItem(REMAINS_KEY);
      return true;
    } catch {
      return false;
    }
  }

  function saveSlot(slotId, world, meta = {}) {
    if (!world || !SAVE_SLOTS.includes(slotId)) return false;
    const store = getStorage();
    if (!store) return false;
    try {
      const payload = serializeWorldPacked(world);
      const record = {
        slot: slotId,
        name: meta.name || `Vale ${slotId.replace('slot', '#')}`,
        day: world.day || 1,
        generation: world.generation || 1,
        villagersCount: Array.isArray(world.villagers) ? world.villagers.length : 0,
        treeCount: world.stats?.treeCount ?? 0,
        updatedAt: meta.updatedAt || new Date().toISOString(),
        payload
      };
      store.setItem(`${SLOT_KEY_PREFIX}${slotId}`, JSON.stringify(record));
      return record;
    } catch {
      return false;
    }
  }

  function loadSlot(slotId) {
    if (!SAVE_SLOTS.includes(slotId)) return null;
    const store = getStorage();
    if (!store) return null;
    try {
      const raw = store.getItem(`${SLOT_KEY_PREFIX}${slotId}`);
      if (!raw) return null;
      const record = JSON.parse(raw);
      return record?.payload ? rehydrateWorldPacked(record.payload) : null;
    } catch {
      return null;
    }
  }

  function listSlots() {
    const store = getStorage();
    return SAVE_SLOTS.map((slotId, idx) => {
      if (!store) return { slot: slotId, label: `Slot ${idx + 1}`, empty: true };
      try {
        const raw = store.getItem(`${SLOT_KEY_PREFIX}${slotId}`);
        if (!raw) return { slot: slotId, label: `Slot ${idx + 1}`, empty: true };
        const rec = JSON.parse(raw);
        return {
          slot: slotId,
          empty: false,
          name: rec.name || `Vale #${idx + 1}`,
          day: rec.day || 1,
          generation: rec.generation || 1,
          villagersCount: rec.villagersCount || 0,
          treeCount: rec.treeCount || 0,
          updatedAt: rec.updatedAt || null,
          source: 'local'
        };
      } catch {
        return { slot: slotId, label: `Slot ${idx + 1}`, empty: true };
      }
    });
  }

  function deleteSlot(slotId) {
    if (!SAVE_SLOTS.includes(slotId)) return false;
    const store = getStorage();
    if (!store) return false;
    try {
      store.removeItem(`${SLOT_KEY_PREFIX}${slotId}`);
      return true;
    } catch {
      return false;
    }
  }

  return {
    saveCheckpoint,
    loadCheckpoint,
    saveRemains,
    loadRemains,
    clearSave,
    saveSlot,
    loadSlot,
    listSlots,
    deleteSlot
  };
}
