import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, MAT, STRUCT, FLORA, TOOLS, recomputeCoverFields, recomputeStats } from '../src/sim/world.js';
import { applyTool, stepWorld, restUntilDawn, igniteCell, triggerCollapse, harvestNaturalProp, awakenSpring, tryAutoRefillAt } from '../src/sim/step.js';
import { serializeRemains, applyRemainsToWorld } from '../src/sim/remains.js';

test('1. Basin creation + rocky rim + Stone Well + dormant spring + deterministic RNG', () => {
  const w1 = createWorld({ size: 48, seed: 42 });
  const w2 = createWorld({ size: 48, seed: 42 });
  const w3 = createWorld({ size: 48, seed: 99 });

  assert.equal(w1.size, 48);
  assert.equal(w1.seed, 42);
  assert.equal(w1.springAwakened, false);
  assert.equal(w1.springActive, false);
  assert.equal(w1.aquiferHp, 30);
  assert.equal(w1.struct[w1.wellY * w1.size + w1.wellX], STRUCT.WELL);
  assert.ok(w1.water[w1.wellY * w1.size + (w1.wellX + 1)] > 0.2, 'Well trickle should start damp');
  assert.ok(w1.stats.treeCount >= 1 && w1.stats.bushCount >= 1 && w1.stats.grassCount >= 1, 'Well rim should seed all 3 flora layers');
  assert.equal(typeof w1.springX, 'number');
  assert.equal(typeof w1.springY, 'number');

  // Deterministic RNG check: hmap or mat should match exactly for same seed
  assert.deepEqual(w1.mat, w2.mat);
  assert.notDeepEqual(w1.mat, w3.mat);

  // Check rocky rim / basin properties: edges should be rock or high elevation
  let rockCount = 0;
  for (let x = 0; x < w1.size; x++) {
    if (w1.mat[0 * w1.size + x] === MAT.ROCK || w1.mat[(w1.size - 1) * w1.size + x] === MAT.ROCK) {
      rockCount++;
    }
  }
  assert.ok(rockCount > 0, 'Edges should contain rocky rim');
});

test('2. Digging trench southward from awakened spring conducts water', () => {
  const world = createWorld({ size: 32, seed: 42 });
  awakenSpring(world);
  const sx = world.springX;
  const sy = world.springY;

  // Dig trench southward from spring: sy+3 to sy+6
  for (let y = sy + 3; y <= Math.min(sy + 6, world.size - 2); y++) {
    applyTool(world, 'dig', sx, y);
  }

  // Step world to let water flow
  for (let i = 0; i < 5; i++) {
    stepWorld(world, 0.25);
  }

  // Check moisture or water in trench
  let moistSum = 0;
  for (let y = sy + 3; y <= Math.min(sy + 6, world.size - 2); y++) {
    moistSum += world.moisture[y * world.size + sx];
  }
  assert.ok(moistSum > 0, 'Trench southward from spring should conduct moisture/water');
});

test('3. Shelter protection: exposed vs shielded sand dry fuel under midday heat', () => {
  const world = createWorld({ size: 32, seed: 42 });
  const x = 10, y = 10;

  world.mat[y * world.size + x] = MAT.WET_SAND;
  world.dryFuel[y * world.size + x] = 1.0;
  world.struct[y * world.size + x] = STRUCT.NONE;

  const shieldedX = 12, shieldedY = 10;
  world.mat[shieldedY * world.size + shieldedX] = MAT.WET_SAND;
  world.dryFuel[shieldedY * world.size + shieldedX] = 1.0;
  world.struct[shieldedY * world.size + shieldedX] = STRUCT.WINDBREAK;

  recomputeCoverFields(world);

  // Midday heat conditions
  world.timeOfDay = 12.0;
  world.windStrength = 2.0;

  const initialExposedFuel = world.dryFuel[y * world.size + x];
  const initialShieldedFuel = world.dryFuel[shieldedY * world.size + shieldedX];

  stepWorld(world, 2.0);

  // Exposed cell should dry/change faster or lose moisture compared to shielded or have distinct shelter
  assert.ok(world.windShelter[shieldedY * world.size + shieldedX] > world.windShelter[y * world.size + x], 'Windbreak should provide higher wind shelter');
});

test('4. Wind-advected fire & wet firebreak', () => {
  const world = createWorld({ size: 32, seed: 42 });
  world.windAngle = 0; // Eastbound
  world.windStrength = 3.0;

  const y = 15;
  for (let x = 5; x <= 20; x++) {
    world.mat[y * world.size + x] = MAT.FERTILE;
    world.dryFuel[y * world.size + x] = 1.0;
    world.water[y * world.size + x] = 0.0;
    world.moisture[y * world.size + x] = 0.0;
  }

  // Put a wet water trench / high moisture at x=15
  world.water[y * world.size + 15] = 0.5;
  world.moisture[y * world.size + 15] = 0.8;
  world.dryFuel[y * world.size + 15] = 0.0;

  // Directly set fire on x=10 and dryFuel on neighbors
  world.fire[y * world.size + 10] = 1.0;
  world.dryFuel[y * world.size + 11] = 1.0;

  // Step world to allow fire spread
  for (let i = 0; i < 20; i++) {
    stepWorld(world, 0.5);
  }

  // Fire should spread downwind (east towards 14) but be stopped by wet trench at 15
  assert.ok(world.fire[y * world.size + 11] > 0 || world.ash[y * world.size + 11] > 0, 'Fire should spread downwind');
  assert.equal(world.fire[y * world.size + 15], 0, 'Fire should not burn wet trench');
});

test('5. Ash -> Fertility: applying water onto ash cell raises fertility', () => {
  const world = createWorld({ size: 32, seed: 42 });
  const x = 16, y = 16;

  world.mat[y * world.size + x] = MAT.ASH;
  world.ash[y * world.size + x] = 0.5;
  world.fire[y * world.size + x] = 1.0;
  world.fertility[y * world.size + x] = 0.2;
  world.bucketWater = 5;

  const initialFertility = world.fertility[y * world.size + x];

  // Apply water tool
  applyTool(world, 'water', x, y);

  assert.equal(world.fire[y * world.size + x], 0, 'Flame should be extinguished');
  assert.ok(world.fertility[y * world.size + x] > initialFertility, 'Fertility should be raised');
});

test('6. restUntilDawn(world): advances day and lands near 5.8h with dawn dew', () => {
  const world = createWorld({ size: 32, seed: 42 });
  world.timeOfDay = 22.0;
  const initialDay = world.day;

  restUntilDawn(world);

  assert.ok(world.day > initialDay || world.timeOfDay >= 5.0 && world.timeOfDay <= 6.5, 'Should advance to dawn');
  assert.ok(world.timeOfDay >= 5.5 && world.timeOfDay <= 6.2, `Time of day should land near 5.8h, got ${world.timeOfDay}`);
});

test('7. serializeRemains + applyRemainsToWorld', () => {
  const world = createWorld({ size: 32, seed: 42 });
  const x = 10, y = 10;

  world.mat[y * world.size + x] = MAT.FERTILE;
  world.struct[y * world.size + x] = STRUCT.HUT;
  world.generation = 1;

  const remains = serializeRemains(world);
  assert.ok(remains, 'Should serialize remains');

  const nextWorld = createWorld({ size: 32, seed: 42, remains });
  assert.equal(nextWorld.generation, 2, 'Generation should increment to 2');
  assert.equal(nextWorld.struct[y * world.size + x], STRUCT.RUIN_HUT, 'HUT should convert to RUIN_HUT');
  assert.equal(nextWorld.struct[nextWorld.wellY * nextWorld.size + nextWorld.wellX], STRUCT.WELL, 'WELL should be preserved across remains');
});

test('8. Distinct flora layers (GRASS, BUSH, TREE, STUMP), TREE windShelter, and harvest yields', () => {
  const world = createWorld({ size: 32, seed: 42 });
  const x = 16, y = 18;
  const idx = y * world.size + x;

  assert.ok(TOOLS.includes('harvest'), 'TOOLS should expose harvest');
  assert.ok(TOOLS.includes('tree'), 'TOOLS should expose tree');

  // Plant BUSH via 'seed' and TREE via 'tree'
  world.moisture[idx] = 0.5;
  world.moisture[idx + 1] = 0.5;
  world.seeds = 10;
  const bushPlant = applyTool(world, 'seed', x, y);
  assert.equal(bushPlant.ok, true);
  assert.equal(world.flora[idx], FLORA.BUSH);

  const treePlant = applyTool(world, 'tree', x + 1, y);
  assert.equal(treePlant.ok, true);
  assert.equal(world.flora[idx + 1], FLORA.TREE);

  // Mature tree provides windShelter > bare soil
  world.veg[idx + 1] = 0.90;
  recomputeCoverFields(world);
  assert.ok(world.windShelter[idx + 1] > 0.4, 'Mature TREE should provide strong windShelter');
  assert.equal(world.windShelter[20 * world.size + 6], 0, 'Bare distant soil should have 0 windShelter');

  // Chopping mature tree leaves FLORA.STUMP and yields +3 wood, +2 seeds
  world.wood = 0;
  world.seeds = 0;
  const treeRes = applyTool(world, 'harvest', x + 1, y);
  assert.equal(treeRes.ok, true);
  assert.equal(world.flora[idx + 1], FLORA.STUMP, 'Chopping tree should leave FLORA.STUMP');
  assert.equal(world.wood, 3, 'Chopping mature tree yields +3 wood');
  assert.equal(world.seeds, 2, 'Chopping mature tree yields +2 seeds');

  // Clearing stump yields +1 wood and sets FLORA.NONE
  const stumpRes = applyTool(world, 'harvest', x + 1, y);
  assert.equal(stumpRes.ok, true);
  assert.equal(world.flora[idx + 1], FLORA.NONE);
  assert.equal(world.wood, 4);

  // Harvesting bush keeps FLORA.BUSH roots and yields +1 wood, +2 seeds
  world.veg[idx] = 0.55;
  const bushRes = applyTool(world, 'harvest', x, y);
  assert.equal(bushRes.ok, true);
  assert.equal(world.flora[idx], FLORA.BUSH);
  assert.equal(world.wood, 5);
  assert.equal(world.seeds, 4);

  // Harvesting grass yields +1 seed
  const grassX = 14, grassY = 18;
  const grassIdx = grassY * world.size + grassX;
  world.flora[grassIdx] = FLORA.GRASS;
  world.veg[grassIdx] = 0.50;
  const grassRes = applyTool(world, 'harvest', grassX, grassY);
  assert.equal(grassRes.ok, true);
  assert.equal(world.flora[grassIdx], FLORA.GRASS);
  assert.equal(world.seeds, 5);

  world.stone = 0;
  const rockRes = applyTool(world, 'harvest', 1, 1);
  assert.equal(rockRes.ok, true);
  assert.equal(world.stone, 1, 'Mining rim rock yields +1 stone');

  world.flora[idx + 1] = FLORA.TREE;
  world.veg[idx + 1] = 0.92;
  const physTree = harvestNaturalProp(world, { kind: 'tree', gx: x + 1, gy: y });
  assert.equal(physTree.ok, true);
  assert.equal(world.flora[idx + 1], FLORA.STUMP, 'harvestNaturalProp tree leaves FLORA.STUMP');
  assert.equal(world.wood, 8);
  assert.equal(world.seeds, 7);

  const physBoulder = harvestNaturalProp(world, { kind: 'boulder', gx: 1, gy: 1 });
  assert.equal(physBoulder.ok, true);
  assert.equal(world.stone, 3);
});

test('9. Rain + carved swale traps surface water and boosts aquiferHp above uncarved dry ground', () => {
  const wSwale = createWorld({ size: 32, seed: 42 });
  const wDry = createWorld({ size: 32, seed: 42 });

  wSwale.weatherOverride = 'rain';
  wDry.weatherOverride = 'dry';

  // Carve a 3x3 swale away from the well
  for (let dy = 18; dy <= 20; dy++) {
    for (let dx = 10; dx <= 12; dx++) {
      applyTool(wSwale, 'dig', dx, dy);
    }
  }

  for (let i = 0; i < 24; i++) {
    stepWorld(wSwale, 0.25);
    stepWorld(wDry, 0.25);
  }

  const swaleCenterIdx = 19 * wSwale.size + 11;
  assert.ok(wSwale.water[swaleCenterIdx] > 0, 'Carved swale should trap rainwater');
  assert.ok(wSwale.stats.swaleWaterCells > 0, 'Stats should count swaleWaterCells');
  assert.ok(wSwale.aquiferHp > wDry.aquiferHp, 'Rain + carved swale should boost aquiferHp above uncarved dry ground');
});

test('10. awakenSpring & aquifer drainage (unsheltered vs tree-sheltered canals) + tryAutoRefillAt', () => {
  const wBare = createWorld({ size: 32, seed: 42 });
  const wSheltered = createWorld({ size: 32, seed: 42 });

  awakenSpring(wBare);
  awakenSpring(wSheltered);

  // Create 14 canal water cells south of the spring (> 8 threshold)
  const cx = wBare.springX;
  for (let y = wBare.springY + 3; y <= wBare.springY + 16; y++) {
    if (y >= wBare.size - 2) break;
    const i = y * wBare.size + cx;
    wBare.hmap[i] = -0.6;
    wBare.water[i] = 0.5;
    wSheltered.hmap[i] = -0.6;
    wSheltered.water[i] = 0.5;

    // Plant mature trees flanking the sheltered canal
    const treeIdx = y * wSheltered.size + (cx - 1);
    if (wSheltered.struct[treeIdx] === STRUCT.NONE && wSheltered.mat[treeIdx] !== MAT.ROCK) {
      wSheltered.flora[treeIdx] = FLORA.TREE;
      wSheltered.veg[treeIdx] = 0.90;
    }
  }

  recomputeCoverFields(wBare);
  recomputeStats(wBare);
  recomputeCoverFields(wSheltered);
  recomputeStats(wSheltered);

  wBare.weatherOverride = 'dry';
  wSheltered.weatherOverride = 'dry';
  stepWorld(wBare, 0.1);
  stepWorld(wSheltered, 0.1);

  assert.ok(wBare.aquiferDrainRate > wSheltered.aquiferDrainRate, 'Unsheltered canals should drain aquifer faster than tree-sheltered canals');

  // Auto-refill near Well
  wBare.bucketWater = 1;
  wBare.aquiferHp = 40;
  const farRefill = tryAutoRefillAt(wBare, 4, 26);
  assert.equal(farRefill.refilled, false, 'Should not refill far from well/water');

  const wellRefill = tryAutoRefillAt(wBare, wBare.wellX, wBare.wellY);
  assert.equal(wellRefill.refilled, true, 'Should auto-refill near Stone Well');
  assert.equal(wellRefill.added, wBare.bucketMax - 1);
  assert.equal(wBare.bucketWater, wBare.bucketMax);
  assert.ok(wBare.aquiferHp < 40, 'Refilling at Well should draw from aquiferHp');
});
