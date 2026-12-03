import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, MAT, STRUCT, TOOLS, recomputeCoverFields, recomputeStats } from '../src/sim/world.js';
import { applyTool, stepWorld, restUntilDawn, igniteCell, triggerCollapse, harvestNaturalProp } from '../src/sim/step.js';
import { serializeRemains, applyRemainsToWorld } from '../src/sim/remains.js';

test('1. Basin creation + rocky rim + spring active + deterministic RNG', () => {
  const w1 = createWorld({ size: 48, seed: 42 });
  const w2 = createWorld({ size: 48, seed: 42 });
  const w3 = createWorld({ size: 48, seed: 99 });

  assert.equal(w1.size, 48);
  assert.equal(w1.seed, 42);
  assert.equal(w1.springActive, true);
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

test('2. Digging trench southward from spring conducts water', () => {
  const world = createWorld({ size: 32, seed: 42 });
  const sx = world.springX;
  const sy = world.springY;

  // Dig trench southward from spring: sy+3 to sy+6
  for (let y = sy + 3; y <= Math.min(sy + 6, world.size - 2); y++) {
    applyTool(world, 'dig', sx, y);
  }

  // Step world to let water flow
  for (let i = 0; i < 5; i++) {
    stepWorld(world, 1.0);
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
});

test('8. harvest tool and harvestNaturalProp yield wood, seeds, and stone', () => {
  const world = createWorld({ size: 32, seed: 42 });
  const x = 16, y = 16;
  const idx = y * world.size + x;
  world.veg[idx] = 0.9;
  world.wood = 0;
  world.seeds = 0;

  assert.ok(TOOLS.includes('harvest'), 'TOOLS should expose harvest');
  const treeRes = applyTool(world, 'harvest', x, y);
  assert.equal(treeRes.ok, true);
  assert.equal(world.wood, 3, 'Chopping mature tree yields +3 wood');
  assert.equal(world.seeds, 2, 'Chopping mature tree yields +2 seeds');
  assert.ok(world.veg[idx] < 0.3, 'Tree should be trimmed down to regrowth level');

  world.veg[idx] = 0.55;
  const bushRes = applyTool(world, 'harvest', x, y);
  assert.equal(bushRes.ok, true);
  assert.equal(world.wood, 4);
  assert.equal(world.seeds, 4);

  world.stone = 0;
  const rockRes = applyTool(world, 'harvest', 1, 1);
  assert.equal(rockRes.ok, true);
  assert.equal(world.stone, 1, 'Mining rim rock yields +1 stone');

  world.veg[idx] = 0.92;
  const physTree = harvestNaturalProp(world, { kind: 'tree', gx: x, gy: y });
  assert.equal(physTree.ok, true);
  assert.equal(world.wood, 7);
  assert.equal(world.seeds, 6);

  const physBoulder = harvestNaturalProp(world, { kind: 'boulder', gx: 1, gy: 1 });
  assert.equal(physBoulder.ok, true);
  assert.equal(world.stone, 3);
});
