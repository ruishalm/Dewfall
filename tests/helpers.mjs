import { createWorld as createWorldAtPace, FLORA, MAT, STRUCT, recomputeCoverFields, recomputeStats } from '../src/sim/world.js';
export {
  createWorld as createWorldAtPace,
  lifeAgeSeconds,
  fruitIntervalSeconds,
  SEED_MIN_DORMANCY_DAYS,
  ECO_SECONDS_PER_DAY,
  BIOME,
  biomeAllows,
  computeDestinationBiomes,
  ecoScale,
  PACE,
  MAT,
  STRUCT,
  FLORA,
  TOOLS,
  ECOLOGY_CONFIG,
  computeWaterTableH,
  getSoilRetention,
  getPlantMaxHp,
  getPlantRadius,
  getPlantNetworkWeight,
  recomputePlantNetworks,
  previewPlantNetwork,
  recomputeCoverFields,
  recomputeStats,
  SAND_STORM_CONFIG,
  regionOf,
  SPECIES,
  speciesAt,
  speciesById,
  speciesByKey,
  seedCount,
  totalSeeds,
  PLANTABLE_SPECIES,
  STARTING_SEED_BANK,
  plantFormOf,
  MAP_SHAPES,
  MAP_SHAPE_LABELS
} from '../src/sim/world.js';
export {
  applyTool,
  stepWorld,
  restUntilDawn,
  igniteCell,
  harvestNaturalProp,
  awakenSpring,
  tryAutoRefillAt,
  canNaturallySproutAt,
  countNearbyLivingFlora,
  hasLivingTreeWithin,
  tramplePass,
  wearStage,
  isTrodden,
  TRAMPLE_CONFIG,
  WEAR_STAGE,
  WEAR_NAMES,
  FIREWOOD_CONFIG,
  CLOCK_SECONDS_PER_DAY,
  campfiresLit,
  hutFireSpot,
  playerHutBuildStatus,
  HUT_DOOR_DIR,
  wellNoTreeRadius,
  inWellNoTreeZone,
  plantBlockReason,
  PAVE_COST,
  WELL_COST,
  roadSpeedMultiplier,
  ROAD_SPEED_MULT,
  bridgeStage,
  isRiverbedDepression,
  stepBridgeDecay,
  BRIDGE_CONFIG,
  BRIDGE_STAGE,
  BRIDGE_NAMES,
  findPath,
  tileMoveCost,
  isHedgeInLine,
  collectHydroClusterCores,
  VILLAGE_COSTS,
  harvestCrop,
  tradeWithCaravan
} from '../src/sim/step.js';
export { serializeRemains } from '../src/sim/remains.js';
export { createSaveStore, CHECKPOINT_KEY, unpackNumberArray } from '../src/services/save-store.js';

// as taxas da simulação foram calibradas no ritmo do Lab; os testes rodam nele
// os testes antigos medem mecanismos sem bioma; o teste 24 cobre os biomas (keepBiomes)
export const createWorld = (opts = {}) => {
  const w = createWorldAtPace({ pace: 'lab', ...opts });
  if (!opts.keepBiomes) w.biome = null;
  return w;
};

export function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k)
  };
}

export function clearAllSponge(world) {
  const n = world.size * world.size;
  world.flora.fill(FLORA.NONE);
  world.veg.fill(0);
  world.fertility.fill(0);
  world.dryFuel.fill(0);
  world.fire.fill(0);
  world.water.fill(0);
  world.moisture.fill(0);
  for (let i = 0; i < n; i++) {
    if (world.struct[i] === STRUCT.HUT || world.struct[i] === STRUCT.WINDBREAK) {
      world.struct[i] = STRUCT.NONE;
    }
    if (world.mat[i] !== MAT.ROCK) {
      world.mat[i] = MAT.SAND;
    }
  }
  recomputeCoverFields(world);
  recomputeStats(world);
}

