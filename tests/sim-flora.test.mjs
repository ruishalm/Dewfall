/**
 * Flora layers, seed species, crown shyness, connected networks, and biomes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWorld,
  createMemoryStorage,
  clearAllSponge,
  lifeAgeSeconds,
  fruitIntervalSeconds,
  SEED_MIN_DORMANCY_DAYS,
  ECO_SECONDS_PER_DAY,
  BIOME,
  biomeAllows,
  computeDestinationBiomes,
  MAT,
  STRUCT,
  FLORA,
  ECOLOGY_CONFIG,
  computeWaterTableH,
  getPlantRadius,
  previewPlantNetwork,
  recomputeCoverFields,
  recomputeStats,
  SPECIES,
  speciesAt,
  speciesById,
  speciesByKey,
  seedCount,
  totalSeeds,
  PLANTABLE_SPECIES,
  STARTING_SEED_BANK,
  plantFormOf,
  applyTool,
  stepWorld,
  restUntilDawn,
  igniteCell,
  harvestNaturalProp,
  canNaturallySproutAt,
  countNearbyLivingFlora,
  wellNoTreeRadius,
  inWellNoTreeZone,
  isHedgeInLine,
  collectHydroClusterCores,
  serializeRemains,
  createSaveStore,
  CHECKPOINT_KEY,
  unpackNumberArray
} from './helpers.mjs';

test('8. Flora layers, harvest/chopping yields, restUntilDawn, serializeRemains, and save-store waterTableH fallback', () => {
  const world = createWorld({ size: 32, seed: 42 });
  const x = 10;
  const y = 19;
  const idx = y * world.size + x;

  world.moisture[idx] = 0.5;
  world.moisture[idx + 1] = 0.5;
  world.seeds = 10;
  assert.equal(applyTool(world, 'seed', x, y).ok, true);
  assert.equal(world.flora[idx], FLORA.BUSH);

  assert.equal(applyTool(world, 'tree', x + 1, y).ok, true);
  assert.equal(world.flora[idx + 1], FLORA.TREE);

  world.veg[idx + 1] = 0.90;
  world.plantStage[idx + 1] = 2;
  world.wood = 0;
  world.seeds = 0;
  const treeRes = applyTool(world, 'harvest', x + 1, y);
  assert.equal(treeRes.ok, true);
  assert.equal(world.flora[idx + 1], FLORA.STUMP);
  assert.equal(world.wood, 2);
  assert.ok(world.seeds >= 1 && world.seeds <= 3, `cutting an adult tree gives 1-3 seeds (got ${world.seeds})`);

  const fw0 = world.firewood;
  const stumpRes = applyTool(world, 'harvest', x + 1, y);
  assert.equal(stumpRes.ok, true);
  assert.equal(world.flora[idx + 1], FLORA.NONE);
  assert.equal(world.wood, 2, 'a stump gives lenha, not tora');
  assert.equal(world.firewood, fw0 + 1);
  world.wood = 3;

  const physTree = harvestNaturalProp(world, { kind: 'tree', gx: x + 1, gy: y });
  assert.equal(physTree.ok, true);
  assert.equal(world.flora[idx + 1], FLORA.STUMP);

  // restUntilDawn advances day and lands near 5.8h
  world.timeOfDay = 22.0;
  const initialDay = world.day;
  restUntilDawn(world);
  assert.ok(world.day > initialDay);
  assert.ok(world.timeOfDay >= 5.5 && world.timeOfDay <= 6.2);

  // serializeRemains preserves structures as ruins
  world.struct[idx] = STRUCT.HUT;
  const remains = serializeRemains(world);
  const nextWorld = createWorld({ size: 32, seed: 42, remains });
  assert.equal(nextWorld.generation, 2);
  assert.equal(nextWorld.struct[idx], STRUCT.RUIN_HUT);

  // save-store roundtrip + legacy checkpoint missing waterTableH fallback
  const storage = createMemoryStorage();
  const store = createSaveStore({ storage });
  world.aquiferHp = 60;
  recomputeStats(world);
  assert.equal(store.saveCheckpoint(world), true);
  const loaded = store.loadCheckpoint();
  assert.ok(loaded);
  assert.ok(Math.abs(loaded.waterTableH - computeWaterTableH(0.60)) < 1e-4);

  // Simulate legacy save without waterTableH or aquiferRatio
  const rawPayload = JSON.parse(storage.getItem(CHECKPOINT_KEY));
  delete rawPayload.waterTableH;
  delete rawPayload.aquiferRatio;
  delete rawPayload.regionAquifer; // save de antes das regiões: um lençol só
  rawPayload.aquiferHp = 50;
  storage.setItem(CHECKPOINT_KEY, JSON.stringify(rawPayload));
  const migrated = store.loadCheckpoint();
  assert.ok(migrated);
  assert.ok(Math.abs(migrated.waterTableH - computeWaterTableH(0.50)) < 1e-4);
  assert.ok(Math.abs(migrated.aquiferRatio - 0.50) < 1e-4);
});

test('11. Lone tree drought cycle: 1st death -> regrown sprout, 2nd death -> DRY_TREE windbreak (non-sponge) + dry harvest', () => {
  const world = createWorld({ size: 32, seed: 42 });
  clearAllSponge(world);
  world.weatherOverride = 'dry';
  world.windOverride = true;
  world.windAngle = 0;
  world.windStrength = 0.6;
  world.timeOfDay = 12.0;

  const tx = 7;
  const ty = 14;
  const tIdx = ty * world.size + tx;
  world.flora[tIdx] = FLORA.TREE;
  world.veg[tIdx] = 0.85;
  world.plantStage[tIdx] = 2;
  world.plantHp[tIdx] = 12;
  world.plantFlags[tIdx] = 0;
  recomputeCoverFields(world);
  recomputeStats(world);

  // Step through 1st fatal drought -> regrown sprout
  for (let s = 0; s < 30; s++) {
    stepWorld(world, 0.25);
    if ((world.plantFlags[tIdx] & 1) !== 0) break;
  }
  assert.equal(world.flora[tIdx], FLORA.TREE, '1st drought on adult tree should leave regrown sprout');
  assert.equal(world.plantStage[tIdx], 0);
  assert.equal(world.plantFlags[tIdx] & 1, 1);
  assert.ok(world.plantHp[tIdx] > 0);

  // Step through 2nd fatal drought -> DRY_TREE
  for (let s = 0; s < 80; s++) {
    stepWorld(world, 0.25);
    if (world.flora[tIdx] === FLORA.DRY_TREE) break;
  }
  assert.equal(world.flora[tIdx], FLORA.DRY_TREE, '2nd drought should turn regrown tree into DRY_TREE');
  assert.equal(world.plantHp[tIdx], 0);
  assert.ok(world.dryFuel[tIdx] >= 0.8);
  assert.equal(world.stats.dryTreeCount, 1);
  assert.equal(world.stats.treeCount, 0);

  // DRY_TREE maintains 1-tile windShelter (0.55) without counting as living sponge
  assert.ok(world.windShelter[tIdx + 1] >= 0.54, 'DRY_TREE should provide 1-tile windbreak');
  assert.equal(world.stats.spongeCells, 0, 'DRY_TREE must NOT inflate spongeCells');

  world.aquiferHp = 28;
  world.weatherOverride = 'rain';
  for (let s = 0; s < 16; s++) {
    stepWorld(world, 0.25);
  }
  assert.ok(world.aquiferHp <= 28.5, 'DRY_TREE must NOT recharge aquifer like a living sponge');

  // Harvest DRY_TREE (+2 lenha) and DRY_BUSH (+1 lenha), no tora and no seeds
  world.wood = 0;
  world.firewood = 0;
  world.seeds = 0;
  const chopTree = applyTool(world, 'harvest', tx, ty);
  assert.equal(chopTree.ok, true);
  assert.equal(world.flora[tIdx], FLORA.NONE);
  assert.equal(world.wood, 0);
  assert.equal(world.firewood, 2);
  assert.equal(world.seeds, 0);

  const bx = 18;
  const by = 14;
  const bIdx = by * world.size + bx;
  world.flora[bIdx] = FLORA.DRY_BUSH;
  world.dryFuel[bIdx] = 0.75;
  world.veg[bIdx] = 0.25;
  const chopBush = applyTool(world, 'harvest', bx, by);
  assert.equal(chopBush.ok, true);
  assert.equal(world.flora[bIdx], FLORA.NONE);
  assert.equal(world.wood, 0);
  assert.equal(world.firewood, 3);
  assert.equal(world.seeds, 0);
});

test('12. Connected plant networks (3 trees = 15, 1 tree + 5 bushes = 15) survive drought stably', () => {
  // Network A: 3 adult trees (5*3 = 15) within distance <= 8
  const wTrees = createWorld({ size: 32, seed: 42 });
  clearAllSponge(wTrees);
  wTrees.weatherOverride = 'dry';
  wTrees.timeOfDay = 12.0;

  const treeCoords = [[10, 14], [16, 14], [22, 14]];
  for (const [x, y] of treeCoords) {
    for (let oy = -2; oy <= 2; oy++) {
      for (let ox = -2; ox <= 2; ox++) {
        const ni = (y + oy) * wTrees.size + (x + ox);
        wTrees.moisture[ni] = 0.35;
        wTrees.fertility[ni] = 0.45;
      }
    }
    const i = y * wTrees.size + x;
    wTrees.flora[i] = FLORA.TREE;
    wTrees.veg[i] = 0.85;
    wTrees.plantStage[i] = 2;
    wTrees.plantHp[i] = 110;
  }
  recomputeCoverFields(wTrees);
  recomputeStats(wTrees);

  assert.equal(wTrees.networkScore[14 * wTrees.size + 16], 15);
  assert.equal(wTrees.stats.stableGroveCount, 1);

  for (let s = 0; s < 40; s++) {
    stepWorld(wTrees, 0.25);
  }
  for (const [x, y] of treeCoords) {
    const i = y * wTrees.size + x;
    assert.equal(wTrees.flora[i], FLORA.TREE);
    assert.ok(wTrees.plantHp[i] >= 105, `Connected grove tree should stay stable (hp=${wTrees.plantHp[i]})`);
  }

  // Network B: 1 adult tree (5) + 5 adult bushes (2*5 = 10) = 15 within distance <= 6
  const wMixed = createWorld({ size: 32, seed: 42 });
  clearAllSponge(wMixed);
  wMixed.weatherOverride = 'dry';
  wMixed.timeOfDay = 12.0;

  const center = [16, 16];
  const bushOffsets = [[4, 0], [-4, 0], [0, 4], [0, -4], [3, 3]];
  for (let oy = -4; oy <= 4; oy++) {
    for (let ox = -4; ox <= 4; ox++) {
      const ni = (center[1] + oy) * wMixed.size + (center[0] + ox);
      wMixed.moisture[ni] = 0.35;
      wMixed.fertility[ni] = 0.45;
    }
  }
  const cIdx = center[1] * wMixed.size + center[0];
  wMixed.flora[cIdx] = FLORA.TREE;
  wMixed.veg[cIdx] = 0.85;
  wMixed.plantStage[cIdx] = 2;
  wMixed.plantHp[cIdx] = 110;

  for (const [ox, oy] of bushOffsets) {
    const bi = (center[1] + oy) * wMixed.size + (center[0] + ox);
    wMixed.flora[bi] = FLORA.BUSH;
    wMixed.veg[bi] = 0.60;
    wMixed.plantStage[bi] = 1;
    wMixed.plantHp[bi] = 75;
  }
  recomputeCoverFields(wMixed);
  recomputeStats(wMixed);

  assert.equal(wMixed.networkScore[cIdx], 15);
  assert.equal(wMixed.stats.stableGroveCount, 1);

  for (let s = 0; s < 40; s++) {
    stepWorld(wMixed, 0.25);
  }
  assert.ok(wMixed.plantHp[cIdx] >= 105, `Mixed grove tree should stabilize (hp=${wMixed.plantHp[cIdx]})`);
  for (const [ox, oy] of bushOffsets) {
    const bi = (center[1] + oy) * wMixed.size + (center[0] + ox);
    assert.ok(wMixed.plantHp[bi] >= 70, `Mixed grove bush should stabilize (hp=${wMixed.plantHp[bi]})`);
  }
});

test('13. Overflow lifecycle (bloom -> fruit -> wind dispersal captured by DRY_BUSH), fruit harvest, and save-store v0.4 fallback', () => {
  const world = createWorld({ size: 32, seed: 42 });
  clearAllSponge(world);
  world.weatherOverride = 'rain';
  world.windOverride = true;
  world.windAngle = 0;
  world.windStrength = 0.7;

  const bx = 10;
  const by = 24; // fora do afastamento do poço (11,10), raio 7
  const bIdx = by * world.size + bx;
  world.flora[bIdx] = FLORA.BUSH;
  world.veg[bIdx] = 0.65;
  world.plantStage[bIdx] = 1;
  world.plantHp[bIdx] = 106; // >= 1.05 * 100 -> blooming

  // Place DRY_BUSH downwind at (bx + 4, by) so seed captures at (bx + 3, by)
  const barrierIdx = by * world.size + (bx + 4);
  world.flora[barrierIdx] = FLORA.DRY_BUSH;
  world.dryFuel[barrierIdx] = 0.75;
  world.veg[barrierIdx] = 0.25;
  recomputeCoverFields(world);

  // the fruit clock (GDD §7.12): blooms just before, then the fruit ripens; water overflow doesn't matter
  const bushI = fruitIntervalSeconds(speciesByKey('arbusto'));
  world.fruitTimer[bIdx] = bushI * 0.9;
  stepWorld(world, 0.1);
  assert.equal(world.plantFlags[bIdx] & 2, 2, 'Adult bush blooms just before its fruit');

  world.fruitTimer[bIdx] = bushI;
  stepWorld(world, 0.1);
  assert.equal(world.plantFlags[bIdx] & 4, 4, 'Adult bush fruits when its interval is up');

  world.seeds = 0;
  const fruitRes = applyTool(world, 'seed', bx, by);
  assert.equal(fruitRes.ok, true);
  assert.equal(fruitRes.action, 'harvest_fruit');
  assert.equal(world.seeds, 1, 'one fruit is one seed (GDD §7.12)');
  assert.equal(world.flora[bIdx], FLORA.BUSH, 'Fruit harvest should keep plant alive');
  assert.equal(world.plantFlags[bIdx] & 6, 0, 'Fruit harvest should clear bloom/fruit bits');

  // an unpicked fruit falls downwind as a dormant seed, captured by the DRY_BUSH at (bx + 4, by)
  world.fruitTimer[bIdx] = bushI * 1.3;
  stepWorld(world, 0.25);
  const capturedIdx = by * world.size + (bx + 3);
  assert.equal(world.dormantSeed[capturedIdx], FLORA.BUSH, 'Fallen fruit should be captured adjacent to DRY_BUSH barrier');
  assert.equal(world.flora[capturedIdx], FLORA.NONE, 'it waits in the ground; no sprout appears at once');
  assert.ok(world.fruitTimer[bIdx] < 1, 'the fruit clock restarts');

  // Save-store roundtrip + v0.4 fallback missing v0.5 arrays
  const storage = createMemoryStorage();
  const store = createSaveStore({ storage });
  assert.equal(store.saveCheckpoint(world), true);
  const raw = JSON.parse(storage.getItem(CHECKPOINT_KEY));
  // arrays grandes vão compactados (mapa 1080) e voltam iguais
  assert.equal(raw.plantHp.$packed, 'f32rle');
  assert.deepEqual(unpackNumberArray(raw.plantStage), Array.from(world.plantStage));

  delete raw.plantHp;
  delete raw.plantStage;
  delete raw.plantFlags;
  delete raw.networkScore;
  storage.setItem(CHECKPOINT_KEY, JSON.stringify(raw));

  const migrated = store.loadCheckpoint();
  assert.ok(migrated, 'Legacy checkpoint missing v0.5 ecology arrays should still load');
  assert.equal(migrated.flora[bIdx], FLORA.BUSH);
  assert.equal(migrated.plantStage[bIdx], 1);
  assert.ok(migrated.plantHp[bIdx] >= 30);
});

test('15. v0.5.1 balance: wood only from adult trees, zero wood/seeds from bushes/young trees, and waterside sprout survival', () => {
  const world = createWorld({ size: 32, seed: 42 });
  clearAllSponge(world);

  // 1. DRY_BUSH and non-fruiting BUSH yield 0 wood and 0 seeds
  const dryBushIdx = 10 * world.size + 10;
  world.flora[dryBushIdx] = FLORA.DRY_BUSH;
  world.veg[dryBushIdx] = 0.25;
  world.dryFuel[dryBushIdx] = 0.75;
  world.wood = 0;
  world.seeds = 0;
  const dryBushRes = applyTool(world, 'harvest', 10, 10);
  assert.equal(dryBushRes.ok, true);
  assert.equal(world.flora[dryBushIdx], FLORA.NONE);
  assert.equal(world.wood, 0);
  assert.equal(world.seeds, 0);

  const bushIdx = 10 * world.size + 12;
  world.flora[bushIdx] = FLORA.BUSH;
  world.veg[bushIdx] = 0.65;
  world.plantStage[bushIdx] = 1;
  world.plantFlags[bushIdx] = 0; // not fruiting
  world.plantHp[bushIdx] = 80;
  const bushRes = applyTool(world, 'harvest', 12, 10);
  assert.equal(bushRes.ok, true);
  assert.equal(world.flora[bushIdx], FLORA.NONE);
  assert.equal(world.wood, 0);
  assert.equal(world.seeds, 0);

  // 2. FLORA.TREE stage 0 and stage 1 yield 0 wood & 0 seeds; only stage 2 yields +2 wood (+1 seed)
  const sapIdx = 12 * world.size + 10;
  world.flora[sapIdx] = FLORA.TREE;
  world.veg[sapIdx] = 0.22;
  world.plantStage[sapIdx] = 0;
  world.plantHp[sapIdx] = 65;
  const sapRes = applyTool(world, 'harvest', 10, 12);
  assert.equal(sapRes.ok, true);
  assert.equal(world.flora[sapIdx], FLORA.NONE);
  assert.equal(world.wood, 0);
  assert.equal(world.seeds, 0);

  const youngIdx = 12 * world.size + 12;
  world.flora[youngIdx] = FLORA.TREE;
  world.veg[youngIdx] = 0.55;
  world.plantStage[youngIdx] = 1;
  world.plantHp[youngIdx] = 90;
  const youngRes = applyTool(world, 'harvest', 12, 12);
  assert.equal(youngRes.ok, true);
  assert.equal(world.flora[youngIdx], FLORA.NONE);
  assert.equal(world.wood, 0);
  assert.equal(world.seeds, 0);

  const adultIdx = 12 * world.size + 14;
  world.flora[adultIdx] = FLORA.TREE;
  world.veg[adultIdx] = 0.85;
  world.plantStage[adultIdx] = 2;
  world.plantHp[adultIdx] = 150;
  const adultRes = applyTool(world, 'harvest', 14, 12);
  assert.equal(adultRes.ok, true);
  assert.equal(world.flora[adultIdx], FLORA.STUMP);
  assert.equal(world.wood, 2);
  assert.ok(world.seeds >= 1 && world.seeds <= 3, `cutting an adult tree gives 1-3 seeds (got ${world.seeds})`);

  // 3. Sprout planted 1 tile away from water (> 0.10) maintains/gains plantHp and stays alive
  const wBank = createWorld({ size: 32, seed: 42 });
  clearAllSponge(wBank);
  wBank.weatherOverride = 'dry';
  wBank.timeOfDay = 23.0; // even during night frost

  const wx = 15;
  const wy = 16;
  const wIdx = wy * wBank.size + wx;
  wBank.hmap[wIdx] = -0.9;
  wBank.water[wIdx] = 0.45;
  wBank.aquiferHp = 60;

  const spX = 16;
  const spY = 16;
  const spIdx = spY * wBank.size + spX;
  wBank.flora[spIdx] = FLORA.TREE;
  wBank.veg[spIdx] = 0.22;
  wBank.plantStage[spIdx] = 0;
  wBank.plantHp[spIdx] = 65;
  wBank.moisture[spIdx] = 0.50;
  recomputeCoverFields(wBank);
  recomputeStats(wBank);

  const initialHp = wBank.plantHp[spIdx];
  for (let s = 0; s < 40; s++) {
    wBank.water[wIdx] = 0.45;
    stepWorld(wBank, 0.25);
  }
  assert.equal(wBank.flora[spIdx], FLORA.TREE, 'Waterside sprout must remain alive');
  assert.ok(wBank.plantHp[spIdx] >= initialHp, `Waterside sprout should maintain/gain HP (before=${initialHp}, after=${wBank.plantHp[spIdx]})`);
});

test('16. v0.5.2 Crown Shyness (4/2.5), pathMask/WELL/HUT keep-out, and core vs edge tree dispersal brake', () => {
  assert.equal(ECOLOGY_CONFIG.TREE_RADIUS, 6);
  assert.equal(ECOLOGY_CONFIG.TREE_NO_SPREAD_RADIUS, 4);
  assert.equal(ECOLOGY_CONFIG.YOUNG_TREE_RADIUS, 3.5);
  assert.equal(ECOLOGY_CONFIG.BUSH_RADIUS, 3.5);
  assert.equal(ECOLOGY_CONFIG.BUSH_NO_SPREAD_RADIUS, 2.5);
  assert.equal(ECOLOGY_CONFIG.TREE_EDGE_NEIGHBOR_LIMIT, 3);
  assert.equal(ECOLOGY_CONFIG.BUSH_LIFESPAN, 420);
  assert.equal(ECOLOGY_CONFIG.CLEARING_KEEP_OUT_RADIUS, 4);
  assert.equal(ECOLOGY_CONFIG.WELL_KEEP_OUT_RADIUS, 7);
  assert.equal(ECOLOGY_CONFIG.WELL_PLANT_CLEARING_RADIUS, 3.5);

  assert.equal(getPlantRadius(FLORA.TREE, 2), 6);
  assert.equal(getPlantRadius(FLORA.TREE, 1), 3.5);
  assert.equal(getPlantRadius(FLORA.BUSH, 1), 3.5);

  const world = createWorld({ size: 32, seed: 42 });
  clearAllSponge(world);

  // Preview exposes noSpreadRadius
  assert.equal(previewPlantNetwork(world, 16, 16, 'tree').noSpreadRadius, 4);
  assert.equal(previewPlantNetwork(world, 16, 16, 'seed').noSpreadRadius, 2.5);

  // 1. Crown shyness radii for TREE (< 4 blocked, >= 4 allowed) and BUSH (< 2.5 blocked, >= 2.5 allowed)
  const tCenter = 16 * world.size + 16;
  world.flora[tCenter] = FLORA.TREE;
  world.veg[tCenter] = 0.85;
  world.plantStage[tCenter] = 2;
  assert.equal(canNaturallySproutAt(world, 19, 16, FLORA.TREE), false, 'Distance 3 < TREE_NO_SPREAD_RADIUS (4) must reject');
  assert.equal(canNaturallySproutAt(world, 20, 16, FLORA.TREE), true, 'Distance 4 == TREE_NO_SPREAD_RADIUS (4) is allowed');

  const bCenter = 24 * world.size + 8; // fora do afastamento do poço (11,10), raio 7
  world.flora[bCenter] = FLORA.BUSH;
  world.veg[bCenter] = 0.60;
  world.plantStage[bCenter] = 1;
  assert.equal(canNaturallySproutAt(world, 10, 24, FLORA.BUSH), false, 'Distance 2 < BUSH_NO_SPREAD_RADIUS (2.5) must reject');
  assert.equal(canNaturallySproutAt(world, 10, 25, FLORA.BUSH), false, 'Distance ~2.24 < BUSH_NO_SPREAD_RADIUS (2.5) must reject');
  assert.equal(canNaturallySproutAt(world, 11, 24, FLORA.BUSH), true, 'Distance 3 >= BUSH_NO_SPREAD_RADIUS (2.5) is allowed');

  // 2. pathMask, WELL keep-out, and HUT keep-out
  world.pathMask[16 * world.size + 21] = 1;
  assert.equal(canNaturallySproutAt(world, 21, 16, FLORA.TREE), false, 'pathMask=1 must block TREE sprout');
  assert.equal(canNaturallySproutAt(world, 21, 16, FLORA.BUSH), false, 'pathMask=1 must block BUSH sprout');

  // WELL_KEEP_OUT_RADIUS (7) blocks natural bush sprouting (trees also respect wellNoTreeRadius); the player can't plant within WELL_PLANT_CLEARING_RADIUS (3.5)
  const wellFree = (dx, dy) => { const j = (world.wellY + dy) * world.size + world.wellX + dx; world.flora[j] = 0; world.mat[j] = 3; world.water[j] = 0; world.struct[j] = 0; };
  for (const [dx, dy] of [[2, 0], [0, -3], [3, 1], [6, 2], [-8, 0], [0, 8], [0, 9]]) wellFree(dx, dy);
  assert.equal(canNaturallySproutAt(world, world.wellX + 2, world.wellY, FLORA.BUSH), false, 'Within WELL_KEEP_OUT_RADIUS of WELL must block');
  assert.equal(canNaturallySproutAt(world, world.wellX, world.wellY - 3, FLORA.BUSH), false, 'Distance 3 <= WELL_KEEP_OUT_RADIUS (7) must block');
  assert.equal(canNaturallySproutAt(world, world.wellX + 6, world.wellY + 2, FLORA.TREE), false, 'Distance ~6.3 <= WELL_KEEP_OUT_RADIUS (7) must block');
  assert.equal(canNaturallySproutAt(world, world.wellX - 8, world.wellY, FLORA.BUSH), true, 'Distance 8 > WELL_KEEP_OUT_RADIUS (7) is allowed for BUSH');
  assert.equal(canNaturallySproutAt(world, world.wellX, world.wellY + 8, FLORA.TREE), false, 'Distance 8 <= wellNoTreeRadius(32) blocks TREE');
  assert.equal(canNaturallySproutAt(world, world.wellX, world.wellY + 9, FLORA.TREE), true, 'Distance 9 > wellNoTreeRadius(32) is allowed for TREE');

  world.seeds = 5;
  world.moisture[world.wellY * world.size + (world.wellX - 3)] = 0.5;
  world.moisture[(world.wellY + 3) * world.size + world.wellX] = 0.5;
  world.moisture[world.wellY * world.size + (world.wellX - 4)] = 0.5;
  world.moisture[(world.wellY + 4) * world.size + world.wellX] = 0.5;
  world.moisture[(world.wellY + 9) * world.size + world.wellX] = 0.5;
  const blockedSeedWell = applyTool(world, 'seed', world.wellX - 3, world.wellY);
  assert.equal(blockedSeedWell.ok, false);
  assert.equal(blockedSeedWell.action, 'well_clearing');
  const blockedTreeWell = applyTool(world, 'tree', world.wellX, world.wellY + 3);
  assert.equal(blockedTreeWell.ok, false);
  assert.equal(blockedTreeWell.action, 'well_clearing');
  const blockedTreeZone = applyTool(world, 'tree', world.wellX, world.wellY + 4);
  assert.equal(blockedTreeZone.ok, false);
  assert.equal(blockedTreeZone.action, 'well_no_tree');
  assert.equal(world.seeds, 5, 'Blocked well-clearing planting must not spend seeds');
  assert.equal(applyTool(world, 'seed', world.wellX - 4, world.wellY).ok, true, 'Manual seed at >= 4 tiles from WELL should succeed');
  assert.equal(applyTool(world, 'tree', world.wellX, world.wellY + 9).ok, true, 'Manual tree outside wellNoTreeRadius should succeed');

  world.wood = 10;
  assert.equal(applyTool(world, 'hut', 20, 20).ok, true);
  assert.equal(canNaturallySproutAt(world, 24, 20, FLORA.TREE), false, 'Within CLEARING_KEEP_OUT_RADIUS (4) of HUT must block');
  assert.equal(canNaturallySproutAt(world, 25, 20, FLORA.TREE), true, 'Distance 5 > CLEARING_KEEP_OUT_RADIUS (4) of HUT is allowed');

  // 3. Core tree (>= 3 tree neighbors within TREE_RADIUS=6) throttles dispersal while edge tree disperses 4..7 tiles downwind
  const wGrove = createWorld({ size: 40, seed: 42 });
  clearAllSponge(wGrove);
  wGrove.weatherOverride = 'rain';
  wGrove.windOverride = true;
  wGrove.windAngle = 0;
  wGrove.windStrength = 0.7;

  // Moisten & fertilize grove + downwind landing strip
  for (let y = 10; y <= 32; y++) {
    for (let x = 6; x <= 32; x++) {
      const idx = y * wGrove.size + x;
      wGrove.moisture[idx] = 0.65;
      wGrove.fertility[idx] = 0.65;
    }
  }

  // Core tree at (12, 18) with 3 neighbors within radius 6: (8, 18), (12, 14), (12, 22)
  const coreCoords = [
    [12, 18],
    [8, 18],
    [12, 14],
    [12, 22]
  ];
  for (const [tx, ty] of coreCoords) {
    const idx = ty * wGrove.size + tx;
    wGrove.flora[idx] = FLORA.TREE;
    wGrove.veg[idx] = 0.88;
    wGrove.plantStage[idx] = 2;
    wGrove.plantHp[idx] = 120;
  }
  const coreIdx = 18 * wGrove.size + 12;
  const treeInterval = fruitIntervalSeconds(speciesByKey('arvore'));
  wGrove.fruitTimer[coreIdx] = treeInterval * 1.3;

  // Edge tree isolated at (10, 29) (< 3 neighbors) with overflow HP
  const edgeIdx = 29 * wGrove.size + 10;
  wGrove.flora[edgeIdx] = FLORA.TREE;
  wGrove.veg[edgeIdx] = 0.88;
  wGrove.plantStage[edgeIdx] = 2;
  wGrove.plantHp[edgeIdx] = ECOLOGY_CONFIG.TREE_MAX_HP;
  wGrove.fruitTimer[edgeIdx] = treeInterval * 1.3;

  recomputeCoverFields(wGrove);
  recomputeStats(wGrove);

  assert.equal(countNearbyLivingFlora(wGrove, 12, 18, ECOLOGY_CONFIG.TREE_RADIUS, FLORA.TREE), 3);
  assert.equal(countNearbyLivingFlora(wGrove, 10, 29, ECOLOGY_CONFIG.TREE_RADIUS, FLORA.TREE), 0);

  stepWorld(wGrove, 0.25);

  // Core tree's fruit rots in place: no seed downwind at 4..7 tiles (16..19, 18)
  for (let x = 16; x <= 19; x++) {
    assert.equal(wGrove.dormantSeed[18 * wGrove.size + x], 0, `Core tree must not drop a seed at (${x}, 18)`);
  }

  // Edge tree MUST disperse 1 sprout 4..7 tiles downwind (14..17, 29)
  let edgeSprouts = 0;
  for (let x = 14; x <= 17; x++) {
    const si = 29 * wGrove.size + x;
    if (wGrove.dormantSeed[si] === FLORA.TREE) {
      edgeSprouts++;
    }
  }
  assert.equal(edgeSprouts, 1, 'Edge tree (< 3 neighbors) should drop 1 seed 4..7 tiles downwind');
});

test('17. Finite Bush Lifecycle (plantAge >= BUSH_LIFESPAN): the old bush dries and leaves a seed when it rots', () => {
  const world = createWorld({ size: 32, seed: 42 });
  clearAllSponge(world);
  world.weatherOverride = 'rain';
  world.windOverride = true;
  world.windAngle = 0;
  world.windStrength = 0.6;

  // Healthy adult bush near end of lifespan at (10, 16)
  const bx = 10;
  const by = 16;
  const bIdx = by * world.size + bx;
  world.flora[bIdx] = FLORA.BUSH;
  world.veg[bIdx] = 0.65;
  world.plantStage[bIdx] = 1;
  world.plantHp[bIdx] = 75;
  world.plantFlags[bIdx] = 6;
  world.plantAge[bIdx] = ECOLOGY_CONFIG.BUSH_LIFESPAN - 0.1;

  // Unhealthy adult bush near end of lifespan at (10, 23) -> dies without successor
  const ux = 10;
  const uy = 23;
  const uIdx = uy * world.size + ux;
  world.flora[uIdx] = FLORA.BUSH;
  world.veg[uIdx] = 0.60;
  world.plantStage[uIdx] = 1;
  world.plantHp[uIdx] = 20; // < 35
  world.plantAge[uIdx] = ECOLOGY_CONFIG.BUSH_LIFESPAN - 0.1;

  recomputeCoverFields(world);
  recomputeStats(world);

  stepWorld(world, 0.25);

  // Healthy bush turned into DRY_BUSH with reset stats
  assert.equal(world.flora[bIdx], FLORA.DRY_BUSH);
  assert.equal(world.dryFuel[bIdx], 0.75);
  assert.equal(world.veg[bIdx], 0.25);
  assert.equal(world.plantHp[bIdx], 0);
  assert.ok(world.plantStage[bIdx] >= 1, 'a dead adult stays standing at its size');
  assert.equal(world.plantFlags[bIdx], 8, 'marked as a dead adult (leaves a seed when it rots)');
  assert.equal(world.plantAge[bIdx], 0);

  // no successor sprout any more (GDD §7.12): the dead adult leaves a dormant seed when it rots
  let successorCount = 0;
  for (let y = by - 5; y <= by + 5; y++) for (let x = bx - 5; x <= bx + 5; x++) {
    if (!(x === bx && y === by) && world.flora[y * world.size + x] === FLORA.BUSH) successorCount++;
  }
  assert.equal(successorCount, 0, 'no successor sprout appears');
  const succIdx = bIdx;
  assert.equal(world.flora[uIdx], FLORA.DRY_BUSH, 'an unhealthy old bush also dries');
  world.plantAge[bIdx] = speciesByKey('arbusto').dry.decay - 0.1;
  stepWorld(world, 0.25);
  assert.equal(world.dormantSeed[bIdx], FLORA.BUSH, 'the dead adult bush leaves a seed when it rots');

  // save-store roundtrip & fallback for plantAge / pathMask
  world.pathMask[16 * world.size + 20] = 1;
  world.plantAge[succIdx] = 123.5;
  const storage = createMemoryStorage();
  const store = createSaveStore({ storage });
  assert.equal(store.saveCheckpoint(world), true);
  const loaded = store.loadCheckpoint();
  assert.ok(loaded);
  assert.equal(loaded.pathMask[16 * world.size + 20], 1);
  assert.ok(Math.abs(loaded.plantAge[succIdx] - 123.5) < 0.01);

  const raw = JSON.parse(storage.getItem(CHECKPOINT_KEY));
  delete raw.plantAge;
  delete raw.pathMask;
  storage.setItem(CHECKPOINT_KEY, JSON.stringify(raw));
  const legacyLoaded = store.loadCheckpoint();
  assert.ok(legacyLoaded, 'Legacy checkpoint missing plantAge/pathMask should still load');
  assert.equal(legacyLoaded.plantAge[succIdx], 0);
  assert.equal(legacyLoaded.pathMask[16 * world.size + 20], 0);
});

test('18. v0.5.3 AFK Day-1 Valley Does Not Self-Prosper over 2 full days (360s) with zero player actions', () => {
  const w = createWorld({ size: 64, seed: 1337 });
  const dt = 0.25;
  const steps = Math.round(360 / dt); // 1440 steps = 360s simulated (2 full game days)
  for (let s = 0; s < steps; s++) {
    stepWorld(w, dt);
  }
  assert.ok(w.stats.treeCount <= 2, `AFK valley must not explode trees (got ${w.stats.treeCount})`);
  assert.ok(w.stats.bushCount <= 2, `AFK valley must not explode bushes (got ${w.stats.bushCount})`);
  assert.equal(w.springAwakened, false, 'AFK valley must not self-awaken spring');
  assert.ok(w.aquiferHp <= 28, `AFK valley must not self-recharge aquifer (got ${w.aquiferHp})`);
});

test('20. Wave 2: Dried flora decay, dormant seed bank (desert bloom), natural forest litter fertility, and save-store fallback', () => {
  assert.equal(ECOLOGY_CONFIG.DRY_BUSH_DECAY, 270);
  assert.equal(ECOLOGY_CONFIG.DRY_TREE_DECAY, 540);
  assert.equal(ECOLOGY_CONFIG.DORMANT_SEED_LIFESPAN, 540);
  assert.equal(ECOLOGY_CONFIG.DORMANT_GERMINATE_MOISTURE, 0.32);

  // 1. DRY_BUSH decay in dry vs sandstorm (2.5x faster), fertility boost (+0.16), dormant germination & expiry
  const wBush = createWorld({ size: 32, seed: 42 });
  clearAllSponge(wBush);
  wBush.weatherOverride = 'dry';
  wBush.timeOfDay = 12.0;

  const dryIdx = 20 * wBush.size + 8;
  wBush.flora[dryIdx] = FLORA.DRY_BUSH;
  wBush.plantFlags[dryIdx] = 8; // adulta morta: deixa semente ao apodrecer
  wBush.veg[dryIdx] = 0.25;
  wBush.dryFuel[dryIdx] = 0.75;
  wBush.plantAge[dryIdx] = 0;

  const stormIdx = 10 * wBush.size + 20;
  wBush.flora[stormIdx] = FLORA.DRY_BUSH;
  wBush.plantFlags[stormIdx] = 8; // adulta morta: deixa semente ao apodrecer
  wBush.veg[stormIdx] = 0.25;
  wBush.dryFuel[stormIdx] = 0.75;
  wBush.plantAge[stormIdx] = 0;

  // Step 10s in dry weather: plantAge increases by 10
  for (let s = 0; s < 40; s++) stepWorld(wBush, 0.25);
  assert.ok(Math.abs(wBush.plantAge[dryIdx] - 10) < 0.01);

  // Step 10s in sandstorm: plantAge increases 2.5x faster (+25)
  wBush.weatherOverride = 'sandstorm';
  for (let s = 0; s < 40; s++) stepWorld(wBush, 0.25);
  assert.ok(Math.abs(wBush.plantAge[stormIdx] - 35) < 0.01, `Sandstorm should decay 2.5x faster (got ${wBush.plantAge[stormIdx]})`);

  // Advance stormIdx past DRY_BUSH_DECAY (270)
  wBush.plantAge[stormIdx] = ECOLOGY_CONFIG.DRY_BUSH_DECAY - 0.5;
  stepWorld(wBush, 0.25); // +0.625 in sandstorm -> decays!
  assert.equal(wBush.flora[stormIdx], FLORA.NONE);
  assert.equal(wBush.veg[stormIdx], 0);
  assert.equal(wBush.dryFuel[stormIdx], 0);
  assert.equal(wBush.plantAge[stormIdx], 0);
  assert.ok(Math.abs(wBush.fertility[stormIdx] - 0.16) < 0.01, `DRY_BUSH decay should add +0.16 fertility (got ${wBush.fertility[stormIdx]})`);
  assert.equal(wBush.dormantSeed[stormIdx], FLORA.BUSH);
  assert.equal(wBush.dormantTimer[stormIdx], SEED_MIN_DORMANCY_DAYS * ECO_SECONDS_PER_DAY, 'a fallen seed waits at least a day');

  // While dry (moisture < 0.32), the dormant seed waits indefinitely (GDD §7.12)
  wBush.weatherOverride = 'dry';
  wBush.moisture[stormIdx] = 0.05;
  wBush.dormantTimer[stormIdx] = 0.20;
  stepWorld(wBush, 0.25);
  assert.equal(wBush.dormantSeed[stormIdx], FLORA.BUSH, 'a dormant seed does not expire');
  assert.equal(wBush.dormantTimer[stormIdx], 0);
  assert.equal(wBush.flora[stormIdx], FLORA.NONE);

  // When moisture >= DORMANT_GERMINATE_MOISTURE (0.32), dormant BUSH germinates
  wBush.plantAge[dryIdx] = ECOLOGY_CONFIG.DRY_BUSH_DECAY - 0.1;
  stepWorld(wBush, 0.25);
  assert.equal(wBush.flora[dryIdx], FLORA.NONE);
  assert.equal(wBush.dormantSeed[dryIdx], FLORA.BUSH);

  wBush.weatherOverride = 'rain';
  wBush.dormantTimer[dryIdx] = 0; // já esperou o mínimo
  wBush.moisture[dryIdx] = ECOLOGY_CONFIG.DORMANT_GERMINATE_MOISTURE + 0.05;
  recomputeStats(wBush); // a região acorda com a umidade (GDD §7.13), como depois de uma ferramenta
  stepWorld(wBush, 0.25);
  assert.equal(wBush.flora[dryIdx], FLORA.BUSH, 'Moist dormant bush seed should bloom into FLORA.BUSH');
  assert.equal(wBush.plantStage[dryIdx], 0);
  assert.ok(Math.abs(wBush.veg[dryIdx] - 0.20) < 0.01);
  assert.ok(wBush.plantHp[dryIdx] >= 40);
  assert.equal(wBush.plantFlags[dryIdx], 1);
  assert.equal(wBush.dormantSeed[dryIdx], 0);
  assert.equal(wBush.dormantTimer[dryIdx], 0);

  // 2. DRY_TREE decay after DRY_TREE_DECAY, fertility +0.22, dormant TREE seed respecting TREE_NO_SPREAD_RADIUS
  const wTree = createWorld({ size: 32, seed: 42 });
  clearAllSponge(wTree);
  wTree.weatherOverride = 'dry';
  wTree.timeOfDay = 12.0;

  const isoDryTreeIdx = 26 * wTree.size + 14; // areia, fora do afastamento do poço (11,10), raio 7
  wTree.flora[isoDryTreeIdx] = FLORA.DRY_TREE;
  wTree.plantFlags[isoDryTreeIdx] = 8; // adulta morta: deixa semente ao apodrecer
  wTree.veg[isoDryTreeIdx] = 0.35;
  wTree.dryFuel[isoDryTreeIdx] = 0.85;
  wTree.plantAge[isoDryTreeIdx] = ECOLOGY_CONFIG.DRY_TREE_DECAY - 0.1;

  // Crowded DRY_TREE within < TREE_NO_SPREAD_RADIUS (dist = 3) of a living tree
  const livingNeighborIdx = 20 * wTree.size + 10;
  wTree.flora[livingNeighborIdx] = FLORA.TREE;
  wTree.veg[livingNeighborIdx] = 0.85;
  wTree.plantStage[livingNeighborIdx] = 2;
  wTree.plantHp[livingNeighborIdx] = 150;

  const crowdedDryTreeIdx = 20 * wTree.size + 13;
  wTree.flora[crowdedDryTreeIdx] = FLORA.DRY_TREE;
  wTree.plantFlags[crowdedDryTreeIdx] = 8; // adulta morta: deixa semente ao apodrecer
  wTree.veg[crowdedDryTreeIdx] = 0.35;
  wTree.dryFuel[crowdedDryTreeIdx] = 0.85;
  wTree.plantAge[crowdedDryTreeIdx] = ECOLOGY_CONFIG.DRY_TREE_DECAY - 0.1;

  stepWorld(wTree, 0.25);

  assert.equal(wTree.flora[isoDryTreeIdx], FLORA.NONE);
  assert.ok(Math.abs(wTree.fertility[isoDryTreeIdx] - 0.22) < 0.01);
  assert.equal(wTree.dormantSeed[isoDryTreeIdx], FLORA.TREE);

  assert.equal(wTree.flora[crowdedDryTreeIdx], FLORA.NONE);
  assert.ok(Math.abs(wTree.fertility[crowdedDryTreeIdx] - 0.22) < 0.01);
  assert.equal(wTree.dormantSeed[crowdedDryTreeIdx], 0, 'Crowded DRY_TREE inside TREE_NO_SPREAD_RADIUS must not leave dormant TREE seed');

  // Germinate isolated dormant TREE seed on rain/moisture
  wTree.weatherOverride = 'rain';
  wTree.dormantTimer[isoDryTreeIdx] = 0; // já esperou o mínimo
  wTree.moisture[isoDryTreeIdx] = ECOLOGY_CONFIG.DORMANT_GERMINATE_MOISTURE + 0.08;
  const wellDormantIdx = (wTree.wellY - 3) * wTree.size + wTree.wellX;
  wTree.dormantSeed[wellDormantIdx] = FLORA.BUSH;
  wTree.dormantTimer[wellDormantIdx] = 100;
  wTree.moisture[wellDormantIdx] = ECOLOGY_CONFIG.DORMANT_GERMINATE_MOISTURE + 0.08;
  stepWorld(wTree, 0.25);
  assert.equal(wTree.flora[isoDryTreeIdx], FLORA.TREE, 'Isolated dormant tree seed should germinate when moist');
  assert.equal(wTree.plantStage[isoDryTreeIdx], 0);
  assert.ok(Math.abs(wTree.veg[isoDryTreeIdx] - 0.22) < 0.01);
  assert.equal(wTree.dormantSeed[isoDryTreeIdx], 0);
  assert.equal(wTree.dormantTimer[isoDryTreeIdx], 0);
  assert.equal(wTree.flora[wellDormantIdx], FLORA.NONE, 'Dormant seed inside WELL_KEEP_OUT_RADIUS must not germinate');

  // Save-store roundtrip & legacy fallback for dormantSeed / dormantTimer
  const checkIdx = 6 * wTree.size + 6;
  wTree.dormantSeed[checkIdx] = FLORA.BUSH;
  wTree.dormantTimer[checkIdx] = 321.5;
  const storage = createMemoryStorage();
  const store = createSaveStore({ storage });
  assert.equal(store.saveCheckpoint(wTree), true);
  const loaded = store.loadCheckpoint();
  assert.ok(loaded);
  assert.equal(loaded.dormantSeed[checkIdx], FLORA.BUSH);
  assert.ok(Math.abs(loaded.dormantTimer[checkIdx] - 321.5) < 0.01);

  const raw = JSON.parse(storage.getItem(CHECKPOINT_KEY));
  delete raw.dormantSeed;
  delete raw.dormantTimer;
  storage.setItem(CHECKPOINT_KEY, JSON.stringify(raw));
  const legacyLoaded = store.loadCheckpoint();
  assert.ok(legacyLoaded, 'Legacy checkpoint missing dormantSeed/dormantTimer should still load');
  assert.equal(legacyLoaded.dormantSeed[checkIdx], 0);
  assert.equal(legacyLoaded.dormantTimer[checkIdx], 0);

  // 3. Natural forest litter fertility: hydrated living tree/bush enriches adjacent fertility toward 0.36 so FLORA.GRASS can sprout
  const wLitter = createWorld({ size: 32, seed: 42 });
  clearAllSponge(wLitter);
  wLitter.weatherOverride = 'rain';
  wLitter.timeOfDay = 12.0;

  const tX = 16;
  const tY = 16;
  const tIdx = tY * wLitter.size + tX;
  wLitter.flora[tIdx] = FLORA.TREE;
  wLitter.veg[tIdx] = 0.85;
  wLitter.plantStage[tIdx] = 2;
  wLitter.plantHp[tIdx] = 130;

  const bX = 24;
  const bY = 16;
  const bIdx = bY * wLitter.size + bX;
  wLitter.flora[bIdx] = FLORA.BUSH;
  wLitter.veg[bIdx] = 0.65;
  wLitter.plantStage[bIdx] = 1;
  wLitter.plantHp[bIdx] = 80;

  recomputeCoverFields(wLitter);
  recomputeStats(wLitter);

  const treeNeighbor2Idx = tY * wLitter.size + (tX + 2);
  const bushNeighbor1Idx = bY * wLitter.size + (bX + 1);

  for (let s = 0; s < 240; s++) {
    wLitter.plantHp[tIdx] = 130;
    wLitter.plantHp[bIdx] = 80;
    for (let oy = -2; oy <= 2; oy++) {
      for (let ox = -2; ox <= 2; ox++) {
        wLitter.moisture[(tY + oy) * wLitter.size + (tX + ox)] = 0.65;
        wLitter.moisture[(bY + oy) * wLitter.size + (bX + ox)] = 0.65;
      }
    }
    stepWorld(wLitter, 0.25);
  }

  // Note: 240 * 0.25 = 60s -> +0.24 fertility (or grass may already have sprouted and consumed a tiny bit)
  assert.ok(wLitter.fertility[treeNeighbor2Idx] >= 0.18 && wLitter.fertility[treeNeighbor2Idx] <= 0.36, `Tree litter should enrich radius-2 fertility toward 0.36 (got ${wLitter.fertility[treeNeighbor2Idx]})`);
  assert.ok(wLitter.fertility[bushNeighbor1Idx] >= 0.18 && wLitter.fertility[bushNeighbor1Idx] <= 0.36, `Bush litter should enrich radius-1 fertility toward 0.36 (got ${wLitter.fertility[bushNeighbor1Idx]})`);

  let grassAroundTree = 0;
  for (let oy = -2; oy <= 2; oy++) {
    for (let ox = -2; ox <= 2; ox++) {
      if (ox === 0 && oy === 0) continue;
      if (wLitter.flora[(tY + oy) * wLitter.size + (tX + ox)] === FLORA.GRASS) {
        grassAroundTree++;
      }
    }
  }
  assert.ok(grassAroundTree > 0, 'Natural forest litter fertility should allow FLORA.GRASS to sprout naturally around hydrated grove');
});

test('21. Species table: every plant carries a species id that survives stump, drought, dormancy and saves', () => {
  const treeSp = speciesById(SPECIES.COMMON_TREE);
  const bushSp = speciesById(SPECIES.COMMON_BUSH);
  assert.equal(treeSp.form, FLORA.TREE);
  assert.equal(bushSp.form, FLORA.BUSH);
  // the table reproduces the documented constants
  assert.equal(treeSp.maxHp, ECOLOGY_CONFIG.TREE_MAX_HP);
  assert.equal(treeSp.noSpreadRadius, ECOLOGY_CONFIG.TREE_NO_SPREAD_RADIUS);
  assert.equal(lifeAgeSeconds(bushSp), ECOLOGY_CONFIG.BUSH_LIFESPAN);

  // 1. starter plants and planted plants get explicit ids
  const w = createWorld({ size: 64, seed: 1337 });
  const n = w.size * w.size;
  for (let i = 0; i < n; i++) {
    if (w.flora[i] === FLORA.TREE) assert.equal(w.species[i], SPECIES.COMMON_TREE);
    if (w.flora[i] === FLORA.BUSH) assert.equal(w.species[i], SPECIES.COMMON_BUSH);
  }
  const tx = w.wellX - 10;
  const ty = w.wellY + 12;
  const tIdx = ty * w.size + tx;
  w.moisture[tIdx] = 0.6;
  assert.equal(applyTool(w, 'tree', tx, ty).ok, true);
  assert.equal(w.species[tIdx], SPECIES.COMMON_TREE);
  const bx = w.wellX - 8;
  const by = w.wellY + 6;
  const bIdx = by * w.size + bx;
  w.moisture[bIdx] = 0.6;
  assert.equal(applyTool(w, 'seed', bx, by).ok, true);
  assert.equal(w.species[bIdx], SPECIES.COMMON_BUSH);

  // 2. missing or mismatched ids fall back to the form's default species
  w.species[bIdx] = 0;
  assert.equal(speciesAt(w, bIdx), bushSp);
  w.species[bIdx] = SPECIES.COMMON_TREE;
  assert.equal(speciesAt(w, bIdx), bushSp, 'a tree id on a bush cell must not make it a tree');
  w.species[bIdx] = SPECIES.COMMON_BUSH;
  assert.equal(plantFormOf(FLORA.STUMP), FLORA.TREE);
  assert.equal(plantFormOf(FLORA.DRY_BUSH), FLORA.BUSH);

  // 3. cutting an adult tree pays the species' harvest and leaves a stump with the same id
  const savedHarvest = treeSp.harvest;
  try {
    treeSp.harvest = { wood: 5, seeds: 3 };
    w.veg[tIdx] = 0.85;
    w.plantStage[tIdx] = 2;
    const wood0 = w.wood;
    const seeds0 = w.seeds;
    const res = applyTool(w, 'harvest', tx, ty);
    assert.equal(res.ok, true);
    assert.equal(w.wood - wood0, 5, 'harvest yield must come from the species table');
    const got = w.seeds - seeds0;
    assert.ok(got >= 1 && got <= 3, `cutting gives 1-3 seeds of the species (got ${got})`);
    assert.equal(res.message, `Árvore derrubada! +5 🪵 +${got} 🌱`);
  } finally {
    treeSp.harvest = savedHarvest;
  }
  assert.equal(w.flora[tIdx], FLORA.STUMP);
  assert.equal(w.species[tIdx], SPECIES.COMMON_TREE);

  // 4. a dry bush crumbles into a dormant seed of its species, which germinates into that species
  const dIdx = (w.wellY + 12) * w.size + (w.wellX + 2);
  w.flora[dIdx] = FLORA.DRY_BUSH;
  w.plantFlags[dIdx] = 8; // adulta morta: deixa semente ao apodrecer
  w.species[dIdx] = SPECIES.COMMON_BUSH;
  w.plantAge[dIdx] = ECOLOGY_CONFIG.DRY_BUSH_DECAY - 0.1;
  stepWorld(w, 0.25);
  assert.equal(w.flora[dIdx], FLORA.NONE);
  assert.equal(w.dormantSeed[dIdx], FLORA.BUSH);
  assert.equal(w.dormantSpecies[dIdx], SPECIES.COMMON_BUSH);
  w.moisture[dIdx] = 0.9;
  w.water[dIdx] = 0;
  w.fire[dIdx] = 0;
  w.dormantTimer[dIdx] = 0; // já esperou o mínimo
  stepWorld(w, 0.25);
  assert.equal(w.flora[dIdx], FLORA.BUSH, 'dormant seed should germinate in moist soil');
  assert.equal(w.species[dIdx], SPECIES.COMMON_BUSH);
  assert.equal(w.dormantSpecies[dIdx], 0);

  // 5. after a long wet run every plant the simulation spawned (dispersal, successors,
  //    germination, stump regrowth) carries an explicit id matching its form
  const wRun = createWorld({ size: 64, seed: 4242 });
  // a few adults with ripe fruit (fruit now comes every few days, not from overflow)
  for (const [ox, oy, key] of [[8, 4, 'arvore'], [-8, 6, 'arvore'], [6, -7, 'arbusto'], [-6, -6, 'arbusto'], [12, 10, 'arbusto']]) {
    const s = speciesByKey(key), j = (wRun.wellY + oy) * wRun.size + wRun.wellX + ox;
    wRun.mat[j] = MAT.FERTILE; wRun.struct[j] = 0;
    wRun.flora[j] = s.form; wRun.species[j] = s.id; wRun.veg[j] = 0.9; wRun.plantStage[j] = s.stageVeg.length; wRun.plantHp[j] = s.maxHp;
    wRun.fruitTimer[j] = fruitIntervalSeconds(s) * 1.2;
  }
  wRun.weatherOverride = 'rain';
  for (let k = 0; k < 1200; k++) stepWorld(wRun, 0.25);
  wRun.weatherOverride = null;
  for (let k = 0; k < 1200; k++) stepWorld(wRun, 0.25);
  let plants = 0;
  for (let i = 0; i < n; i++) {
    const form = plantFormOf(wRun.flora[i]);
    if (form === FLORA.NONE) continue;
    plants++;
    assert.notEqual(wRun.species[i], 0, `plant at ${i} (flora ${wRun.flora[i]}) has no species id`);
    assert.equal(speciesById(wRun.species[i]).form, form);
  }
  assert.ok(plants > 10, `expected the valley to grow plants, got ${plants}`);

  // 6. saves keep species ids; older saves without them load with the default species
  const storage = createMemoryStorage();
  const store = createSaveStore({ storage });
  assert.equal(store.saveCheckpoint(w), true);
  const loaded = store.loadCheckpoint();
  assert.equal(loaded.species[bIdx], SPECIES.COMMON_BUSH);
  assert.equal(loaded.species[tIdx], SPECIES.COMMON_TREE);
  const raw = JSON.parse(storage.getItem(CHECKPOINT_KEY));
  delete raw.species;
  delete raw.dormantSpecies;
  storage.setItem(CHECKPOINT_KEY, JSON.stringify(raw));
  const legacy = store.loadCheckpoint();
  assert.ok(legacy, 'checkpoint without species should still load');
  assert.equal(legacy.species[bIdx], 0);
  assert.equal(speciesAt(legacy, bIdx), bushSp);
});

test('22. The four species: Plantar tool, seed bank per species, and what makes each one different', () => {
  const w = createWorld({ size: 64, seed: 1337 });
  const size = w.size;
  // a clean patch of sand, far from the well and from other plants
  const clear = (cx, cy, r) => {
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        const i = y * size + x;
        w.flora[i] = FLORA.NONE;
        w.species[i] = 0;
        w.struct[i] = STRUCT.NONE;
        w.mat[i] = MAT.SAND;
        w.water[i] = 0;
        w.fire[i] = 0;
        w.veg[i] = 0;
        w.dryFuel[i] = 0;
        w.moisture[i] = 0.5;
      }
    }
  };
  const cx = w.wellX + 14;
  const cy = w.wellY + 12;
  clear(cx, cy, 9);
  const at = (x, y) => y * size + x;

  // 1. the drawer lists the common pair plus the four; the valley starts with seeds of each
  assert.deepEqual(PLANTABLE_SPECIES.map((sp) => sp.key), ['arbusto', 'baga', 'cerca_viva', 'suculenta', 'arvore', 'algaroba', 'salgueiro', 'cipreste', 'aroeira']);
  for (const key of ['algaroba', 'salgueiro', 'cipreste', 'aroeira']) {
    assert.equal(seedCount(w, speciesByKey(key)), STARTING_SEED_BANK[key]);
    assert.equal(speciesByKey(key).form, FLORA.TREE);
  }
  assert.equal(seedCount(w, speciesByKey('arbusto')), w.seeds, 'common bush and tree share world.seeds');
  assert.equal(seedCount(w, speciesByKey('arvore')), w.seeds);
  const bankTotal = Object.values(STARTING_SEED_BANK).reduce((a, b) => a + b, 0);
  assert.equal(totalSeeds(w), w.seeds + bankTotal);

  // 2. Plantar spends the chosen species' seed and tags the cell with it
  assert.equal(applyTool(w, 'plant', cx, cy, {}).action, 'no_species');
  const commonSeeds = w.seeds;
  let res = applyTool(w, 'plant', cx, cy, { species: 'aroeira' });
  assert.equal(res.ok, true, res.message);
  assert.equal(w.flora[at(cx, cy)], FLORA.TREE);
  assert.equal(w.species[at(cx, cy)], SPECIES.AROEIRA);
  assert.equal(w.seedBank.aroeira, STARTING_SEED_BANK.aroeira - 1);
  assert.equal(w.seeds, commonSeeds, 'a special species does not spend common seeds');
  assert.equal(applyTool(w, 'plant', cx, cy, { species: 'algaroba' }).action, 'occupied');
  res = applyTool(w, 'plant', cx - 6, cy - 6, { species: 'arbusto' });
  assert.equal(res.ok, true, res.message);
  assert.equal(w.seeds, commonSeeds - 1);
  assert.equal(w.species[at(cx - 6, cy - 6)], SPECIES.COMMON_BUSH);

  // 3. per-species seed counts: running out of one does not block the others
  w.seedBank.cipreste = 0;
  assert.equal(applyTool(w, 'plant', cx + 5, cy, { species: 'cipreste' }).action, 'no_seeds');
  w.seedBank.cipreste = 2;

  // 4. Algaroba takes in almost-dry soil where the common tree can't
  w.moisture[at(cx + 5, cy)] = 0.10;
  assert.equal(applyTool(w, 'plant', cx + 5, cy, { species: 'arvore' }).action, 'dry_soil');
  assert.equal(applyTool(w, 'plant', cx + 5, cy, { species: 'algaroba' }).ok, true);

  // 5. Salgueiro only takes within 3 tiles of open water
  assert.equal(applyTool(w, 'plant', cx, cy + 5, { species: 'salgueiro' }).action, 'needs_water');
  w.water[at(cx + 2, cy + 6)] = 0.3;
  assert.equal(applyTool(w, 'plant', cx, cy + 5, { species: 'salgueiro' }).ok, true);
  assert.equal(w.species[at(cx, cy + 5)], SPECIES.SALGUEIRO);

  // 6. Cipreste rows: its spacing is 3 tiles, not 4
  assert.equal(applyTool(w, 'plant', cx - 6, cy + 3, { species: 'cipreste' }).ok, true);
  assert.equal(applyTool(w, 'plant', cx - 3, cy + 3, { species: 'cipreste' }).ok, true, 'a cipreste 3 tiles away is allowed');
  assert.equal(applyTool(w, 'plant', cx - 3, cy + 6, { species: 'arvore' }).action, 'too_close_tree', 'the common tree still keeps 4');

  // 7. fruit and cuts pay seeds of the plant's own species
  const ai = at(cx + 5, cy);
  w.plantStage[ai] = 2;
  w.veg[ai] = 0.9;
  w.plantFlags[ai] |= 6;
  const alg0 = w.seedBank.algaroba;
  res = applyTool(w, 'harvest', cx + 5, cy);
  assert.equal(res.action, 'harvest_fruit');
  assert.equal(w.seedBank.algaroba, alg0 + 1, 'one fruit is one seed');
  assert.equal(w.seeds, commonSeeds - 1, 'fruit of a special species does not add common seeds');
  const ri = at(cx, cy);
  w.plantStage[ri] = 2;
  w.veg[ri] = 0.9;
  const wood0 = w.wood;
  const aro0 = w.seedBank.aroeira;
  res = applyTool(w, 'harvest', cx, cy);
  assert.equal(res.ok, true);
  assert.equal(w.wood - wood0, 5, 'aroeira gives 5 wood');
  assert.ok(w.seedBank.aroeira - aro0 >= 1 && w.seedBank.aroeira - aro0 <= 3, 'cutting an aroeira gives 1-3 aroeira seeds');
  assert.equal(w.flora[ri], FLORA.STUMP);

  // 8. an aroeira stump resprouts faster than a common one
  const ci = at(cx - 6, cy - 2);
  w.flora[ci] = FLORA.STUMP;
  w.species[ci] = SPECIES.COMMON_TREE;
  w.veg[ci] = 0.15;
  for (let k = 0; k < 8; k++) {
    w.moisture[ri] = 0.8;
    w.moisture[ci] = 0.8;
    stepWorld(w, 0.25);
  }
  assert.ok(w.veg[ri] > w.veg[ci] + 0.03, `aroeira stump ${w.veg[ri]} vs common ${w.veg[ci]}`);

  // 9. resin: a living cipreste catches fire in dry soil, a common tree does not
  const pi = at(cx - 6, cy + 3);
  const ti = at(cx - 3, cy + 6);
  w.flora[ti] = FLORA.TREE;
  w.species[ti] = SPECIES.COMMON_TREE;
  w.veg[ti] = 0.6;
  w.veg[pi] = 0.6;
  for (const i of [pi, ti]) { w.moisture[i] = 0.2; w.water[i] = 0; w.dryFuel[i] = 0; w.fire[i] = 0; }
  assert.equal(igniteCell(w, cx - 3, cy + 6), false, 'a living common tree does not burn in 0.2 moisture');
  assert.equal(igniteCell(w, cx - 6, cy + 3), true, 'a cipreste does');
  w.fire[pi] = 0;

  // 10. the seed bank survives saves; older saves get the starting bank
  const storage = createMemoryStorage();
  const store = createSaveStore({ storage });
  assert.equal(store.saveCheckpoint(w), true);
  assert.deepEqual(store.loadCheckpoint().seedBank, w.seedBank);
  const raw = JSON.parse(storage.getItem(CHECKPOINT_KEY));
  delete raw.seedBank;
  storage.setItem(CHECKPOINT_KEY, JSON.stringify(raw));
  assert.deepEqual(store.loadCheckpoint().seedBank, STARTING_SEED_BANK);
});

test('24. Destination biomes (Studio brushes): Campina at the well, Mata ciliar on the wadi, who sprouts where', () => {
  const w = createWorld({ size: 64, seed: 1337, keepBiomes: true });
  assert.equal(w.biome.length, 64 * 64);
  const at = (x, y) => w.biome[y * w.size + x];
  assert.equal(at(w.wellX, w.wellY + 3), BIOME.CAMPINA, 'the well square is Campina');
  assert.equal(at(w.springX, w.springY), BIOME.CILIAR, 'the spring is Mata ciliar');
  let rock = 0, rockPedregal = 0;
  const count = {};
  for (let i = 0; i < w.biome.length; i++) {
    count[w.biome[i]] = (count[w.biome[i]] || 0) + 1;
    if (w.mat[i] === MAT.ROCK) { rock++; if (w.biome[i] === BIOME.PEDREGAL) rockPedregal++; }
  }
  assert.equal(rock, rockPedregal, 'rock is Pedregal');
  for (const b of [BIOME.FLORESTA, BIOME.MATAGAL, BIOME.CAMPINA, BIOME.CILIAR]) assert.ok(count[b] > 80, 'every biome has room: ' + b);
  assert.deepEqual(Array.from(computeDestinationBiomes(createWorld({ size: 64, seed: 1337, keepBiomes: true }), MAT)), Array.from(w.biome), 'deterministic');

  // quem nasce sozinho onde
  const idxOf = (b) => w.biome.findIndex((v, i) => v === b && w.mat[i] !== MAT.ROCK);
  const sp = (k) => speciesByKey(k);
  assert.equal(biomeAllows(w, idxOf(BIOME.CAMPINA), sp('arvore')), false, 'no tree sprouts in Campina');
  assert.equal(biomeAllows(w, idxOf(BIOME.CAMPINA), sp('arbusto')), false);
  assert.equal(biomeAllows(w, idxOf(BIOME.FLORESTA), sp('aroeira')), true);
  assert.equal(biomeAllows(w, idxOf(BIOME.FLORESTA), sp('algaroba')), false, 'algaroba is a Matagal tree');
  assert.equal(biomeAllows(w, idxOf(BIOME.MATAGAL), sp('algaroba')), true);
  assert.equal(biomeAllows(w, idxOf(BIOME.CILIAR), sp('salgueiro')), true, 'salgueiro owns the riverbank');
  assert.equal(biomeAllows(w, idxOf(BIOME.CILIAR), sp('aroeira')), false);
  const ci = idxOf(BIOME.CAMPINA);
  w.moisture[ci] = 0.6; w.flora[ci] = 0; w.struct[ci] = 0;
  assert.equal(canNaturallySproutAt(w, ci % w.size, Math.floor(ci / w.size), FLORA.TREE, sp('arvore')), false);

  // o jogador planta qualquer espécie em qualquer bioma
  const fi = w.biome.findIndex((v, i) => v === BIOME.CAMPINA && w.mat[i] !== MAT.ROCK && !inWellNoTreeZone(w, i % 64, Math.floor(i / 64)));
  const fx = fi % 64, fy = Math.floor(fi / 64);
  w.moisture[fi] = 0.6; w.water[fi] = 0; w.flora[fi] = 0;
  w.seedBank.aroeira = 3;
  assert.equal(applyTool(w, 'plant', fx, fy, { species: 'aroeira' }).ok, true, 'the player plants anywhere');
});

test('32. Bloco B4: 3 specialized bushes (Baga food, Cerca-viva line self-sustain, Suculenta cluster micro-oasis)', () => {
  const w = createWorld({ size: 64, seed: 1337 });
  const S = w.size;
  for (let oy = -10; oy <= 10; oy++) for (let ox = -10; ox <= 10; ox++) {
    const j = (44 + oy) * S + 44 + ox;
    w.mat[j] = MAT.SAND; w.struct[j] = STRUCT.NONE; w.flora[j] = FLORA.NONE;
    w.water[j] = 0; w.moisture[j] = 0; w.veg[j] = 0; w.fertility[j] = 0;
  }

  // 1. FOOD_BUSH ('baga') yields +2 food + 1 seed on fruit harvest & persists in save-store
  const bagaSp = speciesByKey('baga');
  assert.equal(bagaSp.id, SPECIES.FOOD_BUSH);
  const fIdx = 44 * S + 40;
  w.flora[fIdx] = FLORA.BUSH; w.species[fIdx] = bagaSp.id; w.plantStage[fIdx] = 1; w.veg[fIdx] = 0.8;
  w.plantHp[fIdx] = bagaSp.maxHp; w.plantFlags[fIdx] = 4; // ripe fruit
  const food0 = w.food;
  const res = applyTool(w, 'plant', 40, 44, { species: 'baga' });
  assert.equal(res.ok, true);
  assert.equal(w.food, food0 + 2, 'Harvesting Baga fruit grants +2 food');
  const store = createSaveStore({ storage: createMemoryStorage() });
  store.saveCheckpoint(w);
  const loaded = store.loadCheckpoint();
  assert.equal(loaded.food, w.food, 'food persists across save/load');

  // 2. HEDGE_BUSH ('cerca_viva'): line of 4 self-sustains in dry desert; isolated 3 drains
  const hedgeSp = speciesByKey('cerca_viva');
  for (let k = 0; k < 4; k++) {
    const hi = 40 * S + (40 + k);
    w.flora[hi] = FLORA.BUSH; w.species[hi] = hedgeSp.id; w.plantStage[hi] = 1; w.veg[hi] = 0.8; w.plantHp[hi] = 60;
  }
  const soloH = 50 * S + 36;
  w.flora[soloH] = FLORA.BUSH; w.species[soloH] = hedgeSp.id; w.plantStage[soloH] = 1; w.veg[soloH] = 0.8; w.plantHp[soloH] = 60;
  assert.equal(isHedgeInLine(w, 41, 40), true, '4 aligned hedges form a self-sustaining line');
  assert.equal(isHedgeInLine(w, 36, 50), false, '1 isolated hedge is not a line');

  // 3. HYDRO_BUSH ('suculenta'): 2x2 cluster (4) self-sustains and opens watered core tile
  const hydroSp = speciesByKey('suculenta');
  for (const [hx, hy] of [[46, 46], [47, 46], [46, 47], [47, 47]]) {
    const hi = hy * S + hx;
    w.flora[hi] = FLORA.BUSH; w.species[hi] = hydroSp.id; w.plantStage[hi] = 1; w.veg[hi] = 0.8; w.plantHp[hi] = 60;
  }
  w.weatherOverride = 'dry';
  recomputeCoverFields(w); recomputeStats(w);
  const clusters = collectHydroClusterCores(w);
  assert.equal(clusters.members.size, 4);
  assert.equal(clusters.cores.size, 1);

  for (let k = 0; k < 30; k++) stepWorld(w, 0.25);
  assert.ok(w.plantHp[40 * S + 41] >= 60, 'Aligned 4-hedge line self-sustains HP in drought');
  assert.ok(w.plantHp[soloH] < 58, 'Isolated hedge loses HP in drought');
  const coreIdx = [...clusters.cores][0];
  assert.ok(w.moisture[coreIdx] >= 0.55, `Suculenta cluster waters core moisture (${w.moisture[coreIdx].toFixed(2)})`);
  assert.ok(w.moisture[coreIdx + 1] >= 0.30, `Suculenta cluster opens adjacent watered tile (${w.moisture[coreIdx + 1].toFixed(2)})`);
});
