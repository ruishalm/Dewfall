/**
 * Persistence store for Dewfall world checkpoints and collapsed-era remains.
 * Structured around a clean storage-agnostic contract so Firebase Firestore
 * can plug into the same interface later.
 */

import { FLORA, computeWaterTableH, recomputeCoverFields, recomputeStats } from '../sim/world.js';

export const CHECKPOINT_KEY = 'dewfall_checkpoint_v1';
export const REMAINS_KEY = 'dewfall_remains_v1';

const FLOAT_FIELDS = [
  'hmap',
  'baseHmap',
  'water',
  'moisture',
  'fertility',
  'ash',
  'veg',
  'dryFuel',
  'fire',
  'shade',
  'windShelter'
];

const UINT8_FIELDS = ['struct', 'mat', 'flora'];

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
    wood: world.wood ?? 0,
    stone: world.stone ?? 0,
    lastEvent: world.lastEvent ?? null,
    collapsed: Boolean(world.collapsed),
    collapseReason: world.collapseReason ?? null,
    stats: world.stats ? { ...world.stats } : {},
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

function rehydrateWorld(data) {
  if (!data || typeof data !== 'object') return null;
  const size = data.size | 0;
  if (size <= 0 || size > 512) return null;
  const n = size * size;

  for (const key of FLOAT_FIELDS) {
    if (!Array.isArray(data[key]) || data[key].length !== n) return null;
  }
  for (const key of UINT8_FIELDS) {
    if (key === 'flora') continue;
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
    wellX: Number.isFinite(data.wellX) ? data.wellX : Math.floor(size * 0.5),
    wellY: Number.isFinite(data.wellY) ? data.wellY : Math.floor(size * 0.30),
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
    wood: Number.isFinite(data.wood) ? data.wood : 0,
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
      swaleWaterCells: 0,
      spongeCells: 0,
      aquiferRatio,
      ...(data.stats && typeof data.stats === 'object' ? data.stats : {})
    },
    worldFacts: Array.isArray(data.worldFacts) ? [...data.worldFacts] : [],
    _stepCount: 0,
    _waterDelta: new Float32Array(n),
    _moistDelta: new Float32Array(n),
    _fireDelta: new Float32Array(n)
  };

  for (const key of FLOAT_FIELDS) {
    world[key] = rehydrateFloatArray(data[key], n);
  }
  for (const key of UINT8_FIELDS) {
    if (key === 'flora') continue;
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

  recomputeCoverFields(world);
  recomputeStats(world);

  return world;
}

/**
 * Create a localStorage-backed persistence store for checkpoints and era remains.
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
      const payload = serializeWorld(world);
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
      const parsed = JSON.parse(raw);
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

  return {
    saveCheckpoint,
    loadCheckpoint,
    saveRemains,
    loadRemains,
    clearSave
  };
}
