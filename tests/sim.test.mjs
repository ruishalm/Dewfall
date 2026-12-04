import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWorld,
  MAT,
  STRUCT,
  FLORA,
  TOOLS,
  computeWaterTableH,
  recomputeCoverFields,
  recomputeStats
} from '../src/sim/world.js';
import {
  applyTool,
  stepWorld,
  restUntilDawn,
  igniteCell,
  harvestNaturalProp,
  awakenSpring,
  tryAutoRefillAt
} from '../src/sim/step.js';
import { serializeRemains } from '../src/sim/remains.js';
import { createSaveStore, CHECKPOINT_KEY } from '../src/services/save-store.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k)
  };
}

function clearAllSponge(world) {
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

test('1. Basin creation + wadi 4 deep pools & riffles + dunes >= +0.20 + Stone Well + computeWaterTableH + RNG', () => {
  assert.deepEqual(TOOLS, ['water', 'seed', 'tree', 'harvest', 'campfire', 'hut']);
  assert.equal(TOOLS.includes('dig'), false);
  assert.equal(TOOLS.includes('fill'), false);

  assert.ok(Math.abs(computeWaterTableH(0.28) - (-0.7916)) < 0.001);
  assert.ok(Math.abs(computeWaterTableH(0.50) - (-0.565)) < 0.001);
  assert.ok(Math.abs(computeWaterTableH(0.85) - (-0.2045)) < 0.001);
  assert.ok(Math.abs(computeWaterTableH(1.0) - (-0.05)) < 0.001);

  const w1 = createWorld({ size: 48, seed: 42 });
  const w2 = createWorld({ size: 48, seed: 42 });
  const w3 = createWorld({ size: 48, seed: 99 });

  assert.equal(w1.size, 48);
  assert.equal(w1.seed, 42);
  assert.equal(w1.springAwakened, false);
  assert.equal(w1.springActive, false);
  assert.equal(w1.aquiferHp, 30);
  assert.ok(Math.abs(w1.waterTableH - computeWaterTableH(0.30)) < 1e-6);
  assert.equal(w1.struct[w1.wellY * w1.size + w1.wellX], STRUCT.WELL);
  assert.ok(w1.water[w1.wellY * w1.size + (w1.wellX + 1)] > 0.2, 'Well trickle should start damp');
  assert.ok(w1.stats.treeCount >= 1 && w1.stats.bushCount >= 1 && w1.stats.grassCount >= 1, 'Well rim should seed all 3 flora layers');
  assert.ok(w1.stats.spongeCells > 0, 'Starter oasis should populate spongeCells');

  // Verify wadi relief has 4 separated deep pool pockets (-0.92..-0.82), intermediate riffles (-0.48..-0.38), and dunes >= +0.20
  let deepPoolCells = 0;
  let riffleCells = 0;
  let duneCells = 0;
  const deepRows = new Set();
  for (let y = 0; y < w1.size; y++) {
    for (let x = 0; x < w1.size; x++) {
      const i = y * w1.size + x;
      if (w1.mat[i] === MAT.ROCK) continue;
      const h = w1.hmap[i];
      if (h >= -0.95 && h <= -0.80) {
        deepPoolCells++;
        deepRows.add(Math.floor(y / 6));
      } else if (h >= -0.52 && h <= -0.35) {
        riffleCells++;
      } else if (h >= 0.20) {
        duneCells++;
      }
    }
  }
  assert.ok(deepPoolCells >= 4, `Expected >= 4 deep pool cells, got ${deepPoolCells}`);
  assert.ok(deepRows.size >= 4, `Expected 4 distinct deep pools along wadi, got ${deepRows.size}`);
  assert.ok(riffleCells >= 4, `Expected intermediate riffle cells, got ${riffleCells}`);
  assert.ok(duneCells > 100, `Expected desert dunes/plateau >= +0.20, got ${duneCells}`);

  // Deterministic RNG
  assert.deepEqual(w1.mat, w2.mat);
  assert.deepEqual(w1.hmap, w2.hmap);
  assert.notDeepEqual(w1.hmap, w3.hmap);
});

test('2. Removed dig/fill tools return { ok: false, reason: "removed_tool" } without altering hmap', () => {
  const world = createWorld({ size: 32, seed: 42 });
  const tx = 10;
  const ty = 12;
  const idx = ty * world.size + tx;
  const hBefore = world.hmap[idx];

  const digRes = applyTool(world, 'dig', tx, ty);
  assert.equal(digRes.ok, false);
  assert.equal(digRes.reason, 'removed_tool');
  assert.equal(world.hmap[idx], hBefore);

  const fillRes = applyTool(world, 'fill', tx, ty);
  assert.equal(fillRes.ok, false);
  assert.equal(fillRes.reason, 'removed_tool');
  assert.equal(world.hmap[idx], hBefore);
});

test('3. Living Water Table: medium aquifer fills deep pools, high connects wadi stream without flooding dunes, and drop drains riffles', () => {
  const world = createWorld({ size: 48, seed: 42 });
  world.weatherOverride = 'dry';

  const deepIndices = [];
  const riffleIndices = [];
  const duneIndices = [];

  for (let y = 0; y < world.size; y++) {
    for (let x = 0; x < world.size; x++) {
      const i = y * world.size + x;
      if (world.mat[i] === MAT.ROCK || world.struct[i] === STRUCT.WELL) continue;
      if (Math.hypot(x - world.wellX, y - world.wellY) <= 2.6) continue;
      if (Math.hypot(x - world.springX, y - world.springY) <= 2.5) continue;
      const h = world.hmap[i];
      if (h <= -0.80) deepIndices.push(i);
      else if (h >= -0.48 && h <= -0.36) riffleIndices.push(i);
      else if (h >= 0.20) duneIndices.push(i);
    }
  }
  assert.ok(deepIndices.length >= 4 && riffleIndices.length >= 4 && duneIndices.length > 50);

  // Medium aquifer (50% -> waterTableH ~ -0.565): deep pools fill, riffles & dunes stay dry
  world.aquiferHp = 50;
  for (let s = 0; s < 16; s++) {
    world.aquiferHp = 50;
    stepWorld(world, 0.25);
  }
  assert.ok(Math.abs(world.waterTableH - computeWaterTableH(0.50)) < 0.01);
  const filledPoolsMed = deepIndices.filter((i) => world.water[i] > 0.15).length;
  const wetRifflesMed = riffleIndices.filter((i) => world.water[i] > 0.10).length;
  const wetDunesMed = duneIndices.filter((i) => world.water[i] > 0.02).length;
  assert.equal(filledPoolsMed, deepIndices.length, 'All deep wadi pools should fill at 50% aquifer');
  assert.equal(wetRifflesMed, 0, 'Intermediate riffles should stay dry at 50% aquifer');
  assert.equal(wetDunesMed, 0, 'Dunes >= +0.20 must never flood at 50% aquifer');

  // High aquifer (85% -> waterTableH ~ -0.204): connects riffles into continuous stream, dunes STILL dry
  for (let s = 0; s < 16; s++) {
    world.aquiferHp = 85;
    stepWorld(world, 0.25);
  }
  const wetRifflesHigh = riffleIndices.filter((i) => world.water[i] > 0.12).length;
  const wetDunesHigh = duneIndices.filter((i) => world.water[i] > 0.02).length;
  assert.equal(wetRifflesHigh, riffleIndices.length, 'Riffles should connect with water at 85% aquifer');
  assert.equal(wetDunesHigh, 0, 'Dunes >= +0.20 must NEVER flood even at 85%+ aquifer');

  // Dropping aquifer back down to 35% drains riffles smoothly while keeping deep pockets wet
  for (let s = 0; s < 24; s++) {
    world.aquiferHp = 35;
    stepWorld(world, 0.25);
  }
  const wetRifflesDropped = riffleIndices.filter((i) => world.water[i] > 0.08).length;
  assert.equal(wetRifflesDropped, 0, 'Riffles above waterTableH should drain smoothly when aquifer drops');
});

test('4. Hydrophobic Sponge Rain: dead sand does not flood or recharge aquifer; living sponge cells strongly recharge aquiferHp; dry dead desert decays', () => {
  const wDeadRain = createWorld({ size: 32, seed: 42 });
  const wLivingRain = createWorld({ size: 32, seed: 42 });
  const wDeadDry = createWorld({ size: 32, seed: 42 });

  clearAllSponge(wDeadRain);
  clearAllSponge(wDeadDry);

  // Ignite a dead sand scrub patch to verify rain extinguishes fire even on hydrophobic dead sand
  const fireIdx = 18 * wDeadRain.size + 10;
  wDeadRain.dryFuel[fireIdx] = 0.8;
  wDeadRain.fire[fireIdx] = 0.9;

  // Populate living oasis sponge cells in wLivingRain
  for (let y = 16; y <= 20; y++) {
    for (let x = 8; x <= 14; x++) {
      const i = y * wLivingRain.size + x;
      if (wLivingRain.mat[i] === MAT.ROCK || wLivingRain.struct[i] !== STRUCT.NONE) continue;
      if ((x + y) % 3 === 0) {
        wLivingRain.flora[i] = FLORA.TREE;
        wLivingRain.veg[i] = 0.85;
      } else if ((x + y) % 2 === 0) {
        wLivingRain.flora[i] = FLORA.BUSH;
        wLivingRain.veg[i] = 0.65;
      } else {
        wLivingRain.flora[i] = FLORA.GRASS;
        wLivingRain.veg[i] = 0.45;
      }
      wLivingRain.fertility[i] = 0.45;
      wLivingRain.moisture[i] = 0.35;
    }
  }
  recomputeCoverFields(wLivingRain);
  recomputeStats(wLivingRain);

  wDeadRain.aquiferHp = 28;
  wLivingRain.aquiferHp = 28;
  wDeadDry.aquiferHp = 35;

  wDeadRain.weatherOverride = 'rain';
  wLivingRain.weatherOverride = 'rain';
  wDeadDry.weatherOverride = 'dry';

  const startMoistDead = wDeadRain.moisture[18 * wDeadRain.size + 12];

  for (let s = 0; s < 32; s++) {
    stepWorld(wDeadRain, 0.25);
    stepWorld(wLivingRain, 0.25);
    stepWorld(wDeadDry, 0.25);
  }

  assert.equal(wDeadRain.fire[fireIdx], 0, 'Rain on dead sand should extinguish fire');
  assert.ok(wDeadRain.moisture[18 * wDeadRain.size + 12] > startMoistDead, 'Rain on dead sand should lightly moisten surface');
  assert.ok(wDeadRain.stats.waterRatio < 0.05, `Dead desert rain must not flood (waterRatio=${wDeadRain.stats.waterRatio})`);
  assert.equal(wDeadRain.water[18 * wDeadRain.size + 12], 0, 'Flat/dune dead sand must not accumulate standing water');
  assert.ok(wDeadRain.aquiferHp <= 29, `Dead desert rain should yield near-zero aquifer recharge (got ${wDeadRain.aquiferHp})`);

  assert.ok(wLivingRain.stats.spongeCells >= 25, 'Living oasis should register spongeCells');
  assert.ok(wLivingRain.aquiferHp > wDeadRain.aquiferHp + 8, `Living sponge oasis should recharge aquiferHp strongly (${wLivingRain.aquiferHp} vs ${wDeadRain.aquiferHp})`);

  assert.ok(wDeadDry.aquiferHp < 35, `Dry dead desert should slowly decay aquiferHp toward basal low level (got ${wDeadDry.aquiferHp})`);
});

test('5. Spring awakening (manual & natural >= 75), canal drain (bare vs tree-sheltered), and bucket refill at Well & natural water', () => {
  // Natural awakening when aquiferHp >= 75
  const wNat = createWorld({ size: 32, seed: 42 });
  wNat.aquiferHp = 75;
  wNat.weatherOverride = 'dew';
  stepWorld(wNat, 0.25);
  assert.equal(wNat.springAwakened, true, 'Spring should awaken naturally at aquiferHp >= 75');
  assert.equal(wNat.springActive, true);

  // Manual awakenSpring + canal drain comparison
  const wBare = createWorld({ size: 32, seed: 42 });
  const wSheltered = createWorld({ size: 32, seed: 42 });

  awakenSpring(wBare);
  awakenSpring(wSheltered);
  assert.ok(wBare.aquiferHp >= 80, 'awakenSpring should elevate aquiferHp enough to connect the wadi stream');

  const cx = wBare.springX;
  for (let y = wBare.springY + 3; y <= wBare.springY + 16; y++) {
    if (y >= wBare.size - 2) break;
    const i = y * wBare.size + cx;
    wBare.hmap[i] = -0.6;
    wBare.water[i] = 0.5;
    wSheltered.hmap[i] = -0.6;
    wSheltered.water[i] = 0.5;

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

  // Bucket refill: Stone Well AND any natural water cell (water > 0.10)
  wBare.bucketWater = 1;
  wBare.aquiferHp = 40;
  const farRefill = tryAutoRefillAt(wBare, 4, 26);
  assert.equal(farRefill.refilled, false, 'Should not refill far from well/water');

  const wellRefill = tryAutoRefillAt(wBare, wBare.wellX, wBare.wellY);
  assert.equal(wellRefill.refilled, true, 'Should auto-refill near Stone Well');
  assert.equal(wellRefill.added, wBare.bucketMax - 1);
  assert.equal(wBare.bucketWater, wBare.bucketMax);
  assert.ok(wBare.aquiferHp < 40, 'Refilling at Well should draw from aquiferHp');

  // Natural wadi pool cell away from well
  const natX = 6;
  const natY = 22;
  wBare.water[natY * wBare.size + natX] = 0.25;
  wBare.bucketWater = 0;
  const naturalAuto = tryAutoRefillAt(wBare, natX, natY);
  assert.equal(naturalAuto.refilled, true, 'tryAutoRefillAt should refill at natural water cell (> 0.10)');
  assert.equal(wBare.bucketWater, wBare.bucketMax);

  wBare.bucketWater = 2;
  const naturalTool = applyTool(wBare, 'water', natX, natY);
  assert.equal(naturalTool.ok, true);
  assert.equal(naturalTool.action, 'refill');
  assert.equal(wBare.bucketWater, wBare.bucketMax);
});

test('6. Spontaneous FLORA.GRASS on moist fertile soil + campfire stone ring blocks sparks', () => {
  const world = createWorld({ size: 32, seed: 42 });
  world.weatherOverride = 'dew';
  world.timeOfDay = 8.0;

  // Prepare a 4x4 moist fertile patch with no existing flora
  for (let y = 18; y <= 21; y++) {
    for (let x = 8; x <= 11; x++) {
      const i = y * world.size + x;
      world.flora[i] = FLORA.NONE;
      world.veg[i] = 0;
      world.dryFuel[i] = 0;
      world.struct[i] = STRUCT.NONE;
      world.water[i] = 0;
      world.moisture[i] = 0.75;
      world.fertility[i] = 0.75;
    }
  }

  for (let s = 0; s < 40; s++) {
    for (let y = 18; y <= 21; y++) {
      for (let x = 8; x <= 11; x++) {
        world.moisture[y * world.size + x] = 0.75;
      }
    }
    stepWorld(world, 0.25);
  }

  let sprouted = 0;
  for (let y = 18; y <= 21; y++) {
    for (let x = 8; x <= 11; x++) {
      if (world.flora[y * world.size + x] === FLORA.GRASS) sprouted++;
    }
  }
  assert.ok(sprouted >= 1, 'FLORA.GRASS should sprout spontaneously on moist fertile soil');

  // Campfire creation + stone ring upgrade via campfire tool
  const cx = 10;
  const cy = 24;
  const cIdx = cy * world.size + cx;
  world.wood = 4;
  world.stone = 2;
  world.water[cIdx] = 0;

  const fireRes = applyTool(world, 'campfire', cx, cy);
  assert.equal(fireRes.ok, true);
  assert.equal(fireRes.action, 'campfire');
  assert.equal(world.struct[cIdx], STRUCT.CAMPFIRE);
  assert.equal(world.wood, 2);

  // Re-applying campfire with stone >= 1 builds protective stone ring (consumes 1 stone, not wood)
  const ringRes = applyTool(world, 'campfire', cx, cy);
  assert.equal(ringRes.ok, true);
  assert.equal(ringRes.action, 'ring_campfire');
  assert.equal(world.struct[cIdx], STRUCT.CAMPFIRE_RINGED);
  assert.equal(world.stone, 1);
  assert.equal(world.wood, 2);

  // Ringed campfire emits no sparks even under strong wind
  world.windOverride = true;
  world.windAngle = 0;
  world.windStrength = 0.95;
  world.dryFuel[cIdx + 1] = 1.0;
  world.moisture[cIdx + 1] = 0;
  for (let s = 0; s < 20; s++) {
    stepWorld(world, 0.25);
  }
  assert.equal(world.fire[cIdx + 1], 0, 'Ringed campfire must not emit sparks');
});

test('7. Shelter protection, wind-advected fire & wet firebreak, and ash -> fertility composting', () => {
  const world = createWorld({ size: 32, seed: 42 });
  world.windOverride = true;
  world.windAngle = 0;
  world.windStrength = 3.0;

  const y = 15;
  for (let x = 5; x <= 20; x++) {
    world.mat[y * world.size + x] = MAT.FERTILE;
    world.dryFuel[y * world.size + x] = 1.0;
    world.water[y * world.size + x] = 0.0;
    world.moisture[y * world.size + x] = 0.0;
  }

  // Wet firebreak at x=15
  world.water[y * world.size + 15] = 0.5;
  world.moisture[y * world.size + 15] = 0.8;
  world.dryFuel[y * world.size + 15] = 0.0;

  world.fire[y * world.size + 10] = 1.0;
  world.dryFuel[y * world.size + 11] = 1.0;

  for (let i = 0; i < 20; i++) {
    stepWorld(world, 0.25);
  }

  assert.ok(world.fire[y * world.size + 11] > 0 || world.ash[y * world.size + 11] > 0, 'Fire should spread downwind');
  assert.equal(world.fire[y * world.size + 15], 0, 'Fire should not burn wet firebreak');

  // Ash -> fertility composting with water tool
  const ax = 16;
  const ay = 16;
  const aIdx = ay * world.size + ax;
  world.mat[aIdx] = MAT.ASH;
  world.ash[aIdx] = 0.5;
  world.fire[aIdx] = 1.0;
  world.fertility[aIdx] = 0.2;
  world.bucketWater = 5;
  const waterRes = applyTool(world, 'water', ax, ay);
  assert.equal(waterRes.ok, true);
  assert.equal(waterRes.action, 'water');
  assert.equal(world.fire[aIdx], 0);
  assert.ok(world.fertility[aIdx] > 0.2);

  // Tree shelter check
  const tx = 8;
  const ty = 22;
  const tIdx = ty * world.size + tx;
  world.flora[tIdx] = FLORA.TREE;
  world.veg[tIdx] = 0.90;
  recomputeCoverFields(world);
  assert.ok(world.windShelter[tIdx + 1] > 0.4, 'Mature tree should cast leeward windShelter');
});

test('8. Flora layers, harvest/chopping yields, restUntilDawn, serializeRemains, and save-store waterTableH fallback', () => {
  const world = createWorld({ size: 32, seed: 42 });
  const x = 10;
  const y = 18;
  const idx = y * world.size + x;

  world.moisture[idx] = 0.5;
  world.moisture[idx + 1] = 0.5;
  world.seeds = 10;
  assert.equal(applyTool(world, 'seed', x, y).ok, true);
  assert.equal(world.flora[idx], FLORA.BUSH);

  assert.equal(applyTool(world, 'tree', x + 1, y).ok, true);
  assert.equal(world.flora[idx + 1], FLORA.TREE);

  world.veg[idx + 1] = 0.90;
  world.wood = 0;
  world.seeds = 0;
  const treeRes = applyTool(world, 'harvest', x + 1, y);
  assert.equal(treeRes.ok, true);
  assert.equal(world.flora[idx + 1], FLORA.STUMP);
  assert.equal(world.wood, 3);
  assert.equal(world.seeds, 2);

  const stumpRes = applyTool(world, 'harvest', x + 1, y);
  assert.equal(stumpRes.ok, true);
  assert.equal(world.flora[idx + 1], FLORA.NONE);
  assert.equal(world.wood, 4);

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
  rawPayload.aquiferHp = 50;
  storage.setItem(CHECKPOINT_KEY, JSON.stringify(rawPayload));
  const migrated = store.loadCheckpoint();
  assert.ok(migrated);
  assert.ok(Math.abs(migrated.waterTableH - computeWaterTableH(0.50)) < 1e-4);
  assert.ok(Math.abs(migrated.aquiferRatio - 0.50) < 1e-4);
});
