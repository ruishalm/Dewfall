import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWorld,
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
  recomputeStats
} from '../src/sim/world.js';
import {
  applyTool,
  stepWorld,
  restUntilDawn,
  igniteCell,
  harvestNaturalProp,
  awakenSpring,
  tryAutoRefillAt,
  canNaturallySproutAt,
  countNearbyLivingFlora,
  hasLivingTreeWithin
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
  assert.equal(w1.aquiferHp, 26);
  assert.ok(Math.abs(w1.waterTableH - computeWaterTableH(0.26)) < 1e-6);
  assert.equal(w1.struct[w1.wellY * w1.size + w1.wellX], STRUCT.WELL);
  assert.ok(Math.abs(w1.wellX - w1.springX) >= 5, 'Well should sit on the west bank plateau off the river channel');
  assert.ok(w1.hmap[w1.wellY * w1.size + w1.wellX] >= 0.25, 'Well should sit on dry elevated bank');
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

test('6. Spontaneous FLORA.GRASS on moist fertile soil + campfire is safe without accidental sparks', () => {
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

  // Campfire creation + safe no-stone-ring re-application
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

  // Re-applying campfire returns already_campfire and does NOT consume stone or wood
  const reRes = applyTool(world, 'campfire', cx, cy);
  assert.equal(reRes.ok, false);
  assert.equal(reRes.action, 'already_campfire');
  assert.equal(world.struct[cIdx], STRUCT.CAMPFIRE);
  assert.equal(world.stone, 2);
  assert.equal(world.wood, 2);

  // Campfire emits zero accidental sparks even under strong wind next to dryFuel = 1.0
  world.windOverride = true;
  world.windAngle = 0;
  world.windStrength = 0.95;
  world.dryFuel[cIdx + 1] = 1.0;
  world.moisture[cIdx + 1] = 0;
  for (let s = 0; s < 20; s++) {
    stepWorld(world, 0.25);
  }
  assert.equal(world.fire[cIdx + 1], 0, 'Campfire must emit zero accidental sparks');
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
  world.plantStage[idx + 1] = 2;
  world.wood = 0;
  world.seeds = 0;
  const treeRes = applyTool(world, 'harvest', x + 1, y);
  assert.equal(treeRes.ok, true);
  assert.equal(world.flora[idx + 1], FLORA.STUMP);
  assert.equal(world.wood, 2);
  assert.equal(world.seeds, 1);

  const stumpRes = applyTool(world, 'harvest', x + 1, y);
  assert.equal(stumpRes.ok, true);
  assert.equal(world.flora[idx + 1], FLORA.NONE);
  assert.equal(world.wood, 3);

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

test('9. getSoilRetention (-2..+3) + Hut radius-3 soil stabilization & cover + previewPlantNetwork', () => {
  const world = createWorld({ size: 32, seed: 42 });
  clearAllSponge(world);

  const y = 16;
  const idxSand = y * world.size + 6;
  const idxAsh = y * world.size + 8;
  const idxFertile = y * world.size + 10;
  const idxGrassMid = y * world.size + 12;
  const idxGrassHigh = y * world.size + 14;
  const idxWater = y * world.size + 16;

  world.mat[idxAsh] = MAT.ASH;
  world.ash[idxAsh] = 0.25;

  world.mat[idxFertile] = MAT.FERTILE;
  world.fertility[idxFertile] = 0.70;

  world.flora[idxGrassMid] = FLORA.GRASS;
  world.veg[idxGrassMid] = 0.45;

  world.flora[idxGrassHigh] = FLORA.GRASS;
  world.veg[idxGrassHigh] = 0.75;

  world.water[idxWater] = 0.20;

  assert.equal(getSoilRetention(world, idxSand), -2);
  assert.equal(getSoilRetention(world, idxAsh), -1);
  assert.equal(getSoilRetention(world, idxFertile), 1);
  assert.equal(getSoilRetention(world, idxGrassMid), 1);
  assert.equal(getSoilRetention(world, idxGrassHigh), 2);
  assert.equal(getSoilRetention(world, idxWater), 3);

  // Place a HUT at (22, 16): stabilizes desert sand (-2 -> 0) and ash (-1 -> 0) within radius 3
  const hx = 22;
  const hy = 16;
  world.wood = 10;
  assert.equal(applyTool(world, 'hut', hx, hy).ok, true);

  const nearHutSand = hy * world.size + (hx + 2);
  const edgeHutSand = hy * world.size + (hx + 3);
  const farHutSand = hy * world.size + (hx + 4);
  assert.equal(getSoilRetention(world, nearHutSand), 0, 'Sand within radius 3 of Hut should stabilize to >= 0');
  assert.equal(getSoilRetention(world, edgeHutSand), 0, 'Sand at exact radius 3 of Hut should stabilize to >= 0');
  assert.equal(getSoilRetention(world, farHutSand), -2, 'Sand outside radius 3 of Hut remains -2');
  assert.ok(world.shade[nearHutSand] > 0.2, 'Hut should project shade in radius 3');
  assert.ok(world.windShelter[nearHutSand] > 0.2, 'Hut should project windShelter in radius 3');

  // previewPlantNetwork: placing a 3rd adult tree connecting two existing adult trees -> score 15 (stable)
  const t1 = 10 * world.size + 10;
  const t2 = 10 * world.size + 18;
  world.flora[t1] = FLORA.TREE;
  world.veg[t1] = 0.85;
  world.plantStage[t1] = 2;
  world.flora[t2] = FLORA.TREE;
  world.veg[t2] = 0.85;
  world.plantStage[t2] = 2;
  recomputeCoverFields(world);

  const preview = previewPlantNetwork(world, 14, 10, 'tree');
  assert.equal(preview.radius, ECOLOGY_CONFIG.TREE_RADIUS);
  assert.equal(preview.score, 15);
  assert.equal(preview.target, ECOLOGY_CONFIG.GROVE_STABILITY_TARGET);
  assert.equal(preview.stable, true);
  assert.equal(preview.links.length, 2);
});

test('10. 1-tile water pour (3.0): isolated on -2 desert sand vs lateral dispersion & trickle on +1/+2 grass', () => {
  const world = createWorld({ size: 32, seed: 42 });
  clearAllSponge(world);
  world.bucketWater = 6;

  // Case A: Bare desert (-2) around (8, 22)
  const cx = 8;
  const cy = 22;
  const cIdx = cy * world.size + cx;
  const resSand = applyTool(world, 'water', cx, cy);
  assert.equal(resSand.ok, true);
  assert.equal(world.moisture[cIdx], 1.0, 'Target cell should be soaked to 1.0');
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      if (ox === 0 && oy === 0) continue;
      const ni = (cy + oy) * world.size + (cx + ox);
      assert.equal(world.moisture[ni], 0, 'Bare -2 desert neighbors must stay dry on 1-tile pour');
    }
  }

  // Case B: Grass (+1/+2) around (20, 20) disperses laterally and trickles 1 step further
  const gx = 20;
  const gy = 20;
  const gIdx = gy * world.size + gx;
  for (let oy = -2; oy <= 2; oy++) {
    for (let ox = -2; ox <= 2; ox++) {
      const ni = (gy + oy) * world.size + (gx + ox);
      world.flora[ni] = FLORA.GRASS;
      world.veg[ni] = 0.78;
      world.moisture[ni] = 0;
    }
  }
  world.flora[gIdx] = FLORA.BUSH;
  world.plantStage[gIdx] = 1;
  world.plantHp[gIdx] = 40;

  const resGrass = applyTool(world, 'water', gx, gy);
  assert.equal(resGrass.ok, true);
  assert.equal(world.moisture[gIdx], 1.0);
  assert.equal(world.plantHp[gIdx], 82, 'Watering living bush should boost plantHp by +42');
  assert.ok(world.moisture[gIdx + 1] > 0.2, 'Grass neighbor (+2) should absorb lateral pour water');
  assert.ok(world.moisture[gIdx + 2] > 0.05, 'Good grass (+2 >= 1) should trickle gently 1 step further');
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

  // Harvest DRY_TREE (+1 wood) and DRY_BUSH (0 wood, 0 seeds)
  world.wood = 0;
  world.seeds = 0;
  const chopTree = applyTool(world, 'harvest', tx, ty);
  assert.equal(chopTree.ok, true);
  assert.equal(world.flora[tIdx], FLORA.NONE);
  assert.equal(world.wood, 1);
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
  assert.equal(world.wood, 1);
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
  const by = 16;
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

  // Step briefly to observe blooming flag
  stepWorld(world, 0.1);
  assert.equal(world.plantFlags[bIdx] & 2, 2, 'Adult bush at >= 105% HP should bloom');

  // Raise HP to fruiting (>= 132%) and test fruit harvest via harvest/seed/tree
  world.plantHp[bIdx] = 136;
  stepWorld(world, 0.1);
  assert.equal(world.plantFlags[bIdx] & 4, 4, 'Adult bush at >= 132% HP should fruit');

  world.seeds = 0;
  const fruitRes = applyTool(world, 'seed', bx, by);
  assert.equal(fruitRes.ok, true);
  assert.equal(fruitRes.action, 'harvest_fruit');
  assert.equal(world.seeds, 2);
  assert.equal(world.flora[bIdx], FLORA.BUSH, 'Fruit harvest should keep plant alive');
  assert.equal(world.plantFlags[bIdx] & 6, 0, 'Fruit harvest should clear bloom/fruit bits');

  // Raise HP to >= 160% to trigger wind seed dispersal captured by DRY_BUSH at (bx + 4, by)
  world.plantHp[bIdx] = 161;
  stepWorld(world, 0.25);
  const capturedIdx = by * world.size + (bx + 3);
  assert.equal(world.flora[capturedIdx], FLORA.BUSH, 'Wind-dispersed seed should be captured adjacent to DRY_BUSH barrier');
  assert.equal(world.plantStage[capturedIdx], 0, 'Dispersed seed should start as sprout (stage 0)');
  assert.ok(world.plantHp[bIdx] <= 100, 'Parent plant should reset HP after dispersal');

  // Save-store roundtrip + v0.4 fallback missing v0.5 arrays
  const storage = createMemoryStorage();
  const store = createSaveStore({ storage });
  assert.equal(store.saveCheckpoint(world), true);
  const raw = JSON.parse(storage.getItem(CHECKPOINT_KEY));
  assert.ok(Array.isArray(raw.plantHp) && Array.isArray(raw.plantStage));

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

test('14. Night frost drains exposed sprouts vs campfire warmth radius (3.5) and ash aura (radius 2.2)', () => {
  const world = createWorld({ size: 32, seed: 42 });
  clearAllSponge(world);
  world.weatherOverride = 'dry';
  world.timeOfDay = 23.0; // Night frost active
  world.wood = 4;

  // Exposed sprout at (8, 16)
  const expIdx = 16 * world.size + 8;
  world.flora[expIdx] = FLORA.TREE;
  world.veg[expIdx] = 0.22;
  world.plantStage[expIdx] = 0;
  world.plantHp[expIdx] = 65;

  // Warmed sprout at (22, 16), campfire at (20, 16) -> distance 2.0 <= 3.5
  const cfIdx = 16 * world.size + 20;
  assert.equal(applyTool(world, 'campfire', 20, 16).ok, true);
  const warmIdx = 16 * world.size + 22;
  world.flora[warmIdx] = FLORA.TREE;
  world.veg[warmIdx] = 0.22;
  world.plantStage[warmIdx] = 0;
  world.plantHp[warmIdx] = 65;
  recomputeCoverFields(world);

  // Run 40 steps (10s) in night frost to compare exact HP drain before exposed hits 0
  for (let s = 0; s < 40; s++) {
    stepWorld(world, 0.25);
  }
  assert.ok(
    world.plantHp[warmIdx] > world.plantHp[expIdx] + 10,
    `Campfire should protect sprout from frost drain (warm=${world.plantHp[warmIdx]}, exposed=${world.plantHp[expIdx]})`
  );

  // Run 40 more steps (20s total): exposed dies to DRY_TREE while warmed sprout survives; ash aura reaches > 0.12
  for (let s = 0; s < 40; s++) {
    stepWorld(world, 0.25);
  }
  assert.equal(world.flora[expIdx], FLORA.DRY_TREE, 'Exposed sprout should freeze/dry out during prolonged night frost');
  assert.equal(world.flora[warmIdx], FLORA.TREE, 'Warmed sprout within 3.5 radius of campfire should survive');
  assert.ok(world.plantHp[warmIdx] > 15);

  // Campfire ash aura on sand within radius 2.2 turns -2 sand into -1 ash
  const ashNearIdx = 16 * world.size + 21;
  assert.ok(world.ash[ashNearIdx] > 0.12, `Campfire should deposit ash nearby (ash=${world.ash[ashNearIdx]})`);
  assert.equal(getSoilRetention(world, ashNearIdx), -1, 'Campfire ash aura should shift desert sand from -2 to -1');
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
  assert.equal(world.seeds, 1);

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
  assert.equal(ECOLOGY_CONFIG.CLEARING_KEEP_OUT_RADIUS, 2);
  assert.equal(ECOLOGY_CONFIG.WELL_KEEP_OUT_RADIUS, 3.5);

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

  const bCenter = 16 * world.size + 8;
  world.flora[bCenter] = FLORA.BUSH;
  world.veg[bCenter] = 0.60;
  world.plantStage[bCenter] = 1;
  assert.equal(canNaturallySproutAt(world, 10, 16, FLORA.BUSH), false, 'Distance 2 < BUSH_NO_SPREAD_RADIUS (2.5) must reject');
  assert.equal(canNaturallySproutAt(world, 10, 17, FLORA.BUSH), false, 'Distance ~2.24 < BUSH_NO_SPREAD_RADIUS (2.5) must reject');
  assert.equal(canNaturallySproutAt(world, 11, 16, FLORA.BUSH), true, 'Distance 3 >= BUSH_NO_SPREAD_RADIUS (2.5) is allowed');

  // 2. pathMask, WELL keep-out, and HUT keep-out
  world.pathMask[16 * world.size + 21] = 1;
  assert.equal(canNaturallySproutAt(world, 21, 16, FLORA.TREE), false, 'pathMask=1 must block TREE sprout');
  assert.equal(canNaturallySproutAt(world, 21, 16, FLORA.BUSH), false, 'pathMask=1 must block BUSH sprout');

  // WELL is at (wellX, wellY) -> WELL_KEEP_OUT_RADIUS (3.5) blocks both natural sprouting and manual planting, while >= 4 is allowed
  assert.equal(canNaturallySproutAt(world, world.wellX + 2, world.wellY, FLORA.BUSH), false, 'Within WELL_KEEP_OUT_RADIUS of WELL must block');
  assert.equal(canNaturallySproutAt(world, world.wellX, world.wellY - 3, FLORA.BUSH), false, 'Distance 3 <= WELL_KEEP_OUT_RADIUS (3.5) of WELL must block');
  assert.equal(canNaturallySproutAt(world, world.wellX + 3, world.wellY + 1, FLORA.TREE), false, 'Distance ~3.16 <= WELL_KEEP_OUT_RADIUS (3.5) of WELL must block');
  assert.equal(canNaturallySproutAt(world, world.wellX - 4, world.wellY, FLORA.BUSH), true, 'Distance 4 > WELL_KEEP_OUT_RADIUS (3.5) of WELL is allowed');
  assert.equal(canNaturallySproutAt(world, world.wellX, world.wellY + 4, FLORA.TREE), true, 'Distance 4 > WELL_KEEP_OUT_RADIUS (3.5) of WELL is allowed');

  world.seeds = 5;
  world.moisture[world.wellY * world.size + (world.wellX - 3)] = 0.5;
  world.moisture[(world.wellY + 3) * world.size + world.wellX] = 0.5;
  world.moisture[world.wellY * world.size + (world.wellX - 4)] = 0.5;
  world.moisture[(world.wellY + 4) * world.size + world.wellX] = 0.5;
  const blockedSeedWell = applyTool(world, 'seed', world.wellX - 3, world.wellY);
  assert.equal(blockedSeedWell.ok, false);
  assert.equal(blockedSeedWell.action, 'well_clearing');
  const blockedTreeWell = applyTool(world, 'tree', world.wellX, world.wellY + 3);
  assert.equal(blockedTreeWell.ok, false);
  assert.equal(blockedTreeWell.action, 'well_clearing');
  assert.equal(world.seeds, 5, 'Blocked well-clearing planting must not spend seeds');
  assert.equal(applyTool(world, 'seed', world.wellX - 4, world.wellY).ok, true, 'Manual seed at >= 4 tiles from WELL should succeed');
  assert.equal(applyTool(world, 'tree', world.wellX, world.wellY + 4).ok, true, 'Manual tree at >= 4 tiles from WELL should succeed');

  world.wood = 10;
  assert.equal(applyTool(world, 'hut', 20, 20).ok, true);
  assert.equal(canNaturallySproutAt(world, 22, 20, FLORA.TREE), false, 'Within CLEARING_KEEP_OUT_RADIUS (2) of HUT must block');
  assert.equal(canNaturallySproutAt(world, 23, 20, FLORA.TREE), true, 'Distance 3 > CLEARING_KEEP_OUT_RADIUS (2) of HUT is allowed');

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
  wGrove.plantHp[coreIdx] = ECOLOGY_CONFIG.TREE_MAX_HP * 1.65;

  // Edge tree isolated at (10, 29) (< 3 neighbors) with overflow HP
  const edgeIdx = 29 * wGrove.size + 10;
  wGrove.flora[edgeIdx] = FLORA.TREE;
  wGrove.veg[edgeIdx] = 0.88;
  wGrove.plantStage[edgeIdx] = 2;
  wGrove.plantHp[edgeIdx] = ECOLOGY_CONFIG.TREE_MAX_HP * 1.65;

  recomputeCoverFields(wGrove);
  recomputeStats(wGrove);

  assert.equal(countNearbyLivingFlora(wGrove, 12, 18, ECOLOGY_CONFIG.TREE_RADIUS, FLORA.TREE), 3);
  assert.equal(countNearbyLivingFlora(wGrove, 10, 29, ECOLOGY_CONFIG.TREE_RADIUS, FLORA.TREE), 0);

  stepWorld(wGrove, 0.25);

  // Core tree must NOT disperse downwind at 4..7 tiles (16..19, 18) and caps HP <= 1.45 * maxHp
  for (let x = 16; x <= 19; x++) {
    assert.notEqual(wGrove.flora[18 * wGrove.size + x], FLORA.TREE, `Core tree must not spawn sprout at (${x}, 18)`);
  }
  assert.ok(wGrove.plantHp[coreIdx] <= ECOLOGY_CONFIG.TREE_MAX_HP * 1.45, 'Core tree HP should cap at <= 1.45x maxHp');

  // Edge tree MUST disperse 1 sprout 4..7 tiles downwind (14..17, 29)
  let edgeSprouts = 0;
  for (let x = 14; x <= 17; x++) {
    const si = 29 * wGrove.size + x;
    if (wGrove.flora[si] === FLORA.TREE && wGrove.plantStage[si] === 0) {
      edgeSprouts++;
    }
  }
  assert.equal(edgeSprouts, 1, 'Edge tree (< 3 neighbors) should disperse 1 sprout 4..7 tiles downwind');
});

test('17. v0.5.2 Finite Bush Lifecycle (plantAge >= BUSH_LIFESPAN): healthy bush leaves 1 spaced successor and becomes DRY_BUSH', () => {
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
  assert.equal(world.plantStage[bIdx], 0);
  assert.equal(world.plantFlags[bIdx], 0);
  assert.equal(world.plantAge[bIdx], 0);

  // Successor sprout placed 3..5 tiles away respecting BUSH_NO_SPREAD_RADIUS (2.5)
  let successorCount = 0;
  let succIdx = -1;
  for (let y = by - 5; y <= by + 5; y++) {
    for (let x = bx - 5; x <= bx + 5; x++) {
      if (x === bx && y === by) continue;
      const dist = Math.hypot(x - bx, y - by);
      const idx = y * world.size + x;
      if (world.flora[idx] === FLORA.BUSH) {
        assert.ok(dist >= ECOLOGY_CONFIG.BUSH_NO_SPREAD_RADIUS && dist <= 5.5, `Successor distance ${dist} should respect 2.5..5`);
        successorCount++;
        succIdx = idx;
      }
    }
  }
  assert.equal(successorCount, 1, 'Healthy expiring bush should leave exactly 1 successor sprout');
  assert.equal(world.plantStage[succIdx], 0);
  assert.ok(world.plantHp[succIdx] >= 45 && world.plantHp[succIdx] <= 50, `Successor sprout HP should start at 45 (got ${world.plantHp[succIdx]})`);
  assert.ok(world.veg[succIdx] >= 0.24 && world.veg[succIdx] <= 0.26, `Successor sprout veg should start around 0.24 (got ${world.veg[succIdx]})`);
  assert.equal(world.plantAge[succIdx], 0);
  assert.equal(world.plantFlags[succIdx], 0);

  // Unhealthy bush turned into DRY_BUSH with 0 successors nearby
  assert.equal(world.flora[uIdx], FLORA.DRY_BUSH);
  let unhealthySuccessors = 0;
  for (let y = uy - 5; y <= uy + 5; y++) {
    for (let x = ux - 5; x <= ux + 5; x++) {
      if (world.flora[y * world.size + x] === FLORA.BUSH) unhealthySuccessors++;
    }
  }
  assert.equal(unhealthySuccessors, 0, 'Unhealthy bush (HP < 35) must not leave a successor');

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

test('19. Wave 1: Tree inner circle (4 tiles) blocks close planting & maturation, and 360-degree dynamic wind rotates across quadrants', () => {
  // 1. Planting within < 4 tiles of a living tree fails with too_close_tree without spending seeds; >= 4 succeeds
  const world = createWorld({ size: 32, seed: 42 });
  clearAllSponge(world);

  const tx = 12;
  const ty = 16;
  const tIdx = ty * world.size + tx;
  world.flora[tIdx] = FLORA.TREE;
  world.veg[tIdx] = 0.85;
  world.plantStage[tIdx] = 2;
  world.plantHp[tIdx] = 150;

  world.moisture[ty * world.size + (tx + 3)] = 0.6;
  world.moisture[(ty + 2) * world.size + (tx + 3)] = 0.6; // dist sqrt(13) ~ 3.61 < 4
  world.moisture[ty * world.size + (tx + 4)] = 0.6; // dist 4.0 >= 4
  world.seeds = 5;

  assert.equal(hasLivingTreeWithin(world, tx + 3, ty, ECOLOGY_CONFIG.TREE_NO_SPREAD_RADIUS), true);
  assert.equal(hasLivingTreeWithin(world, tx + 4, ty, ECOLOGY_CONFIG.TREE_NO_SPREAD_RADIUS), false);

  const tooCloseCardinal = applyTool(world, 'tree', tx + 3, ty);
  assert.equal(tooCloseCardinal.ok, false);
  assert.equal(tooCloseCardinal.action, 'too_close_tree');
  assert.equal(world.seeds, 5, 'Failed too-close tree placement must not spend a seed');
  assert.equal(world.flora[ty * world.size + (tx + 3)], FLORA.NONE);

  const tooCloseDiag = applyTool(world, 'tree', tx + 3, ty + 2);
  assert.equal(tooCloseDiag.ok, false);
  assert.equal(tooCloseDiag.action, 'too_close_tree');
  assert.equal(world.seeds, 5, 'Diagonal distance ~3.61 < 4 must also be rejected without spending a seed');

  const validFar = applyTool(world, 'tree', tx + 4, ty);
  assert.equal(validFar.ok, true);
  assert.equal(validFar.action, 'tree');
  assert.equal(world.seeds, 4);
  assert.equal(world.flora[ty * world.size + (tx + 4)], FLORA.TREE);

  // 2. Young tree (stage 1) placed manually within < 4 tiles of an adult tree (stage 2) stays locked at stage 1 (veg <= 0.72)
  const wGrow = createWorld({ size: 32, seed: 42 });
  clearAllSponge(wGrow);
  wGrow.weatherOverride = 'rain';
  wGrow.windOverride = true;
  wGrow.windAngle = 0;
  wGrow.windStrength = 0.35;

  const adultIdx = 10 * wGrow.size + 10;
  wGrow.flora[adultIdx] = FLORA.TREE;
  wGrow.veg[adultIdx] = 0.88;
  wGrow.plantStage[adultIdx] = 2;
  wGrow.plantHp[adultIdx] = 150;
  wGrow.moisture[adultIdx] = 0.85;
  wGrow.fertility[adultIdx] = 0.85;

  const closeYoungIdx = 10 * wGrow.size + 13; // dist = 3 < 4
  wGrow.flora[closeYoungIdx] = FLORA.TREE;
  wGrow.veg[closeYoungIdx] = 0.70;
  wGrow.plantStage[closeYoungIdx] = 1;
  wGrow.plantHp[closeYoungIdx] = 120;
  wGrow.moisture[closeYoungIdx] = 0.85;
  wGrow.fertility[closeYoungIdx] = 0.85;

  const freeYoungIdx = 22 * wGrow.size + 10; // dist = 12 >= 4
  wGrow.flora[freeYoungIdx] = FLORA.TREE;
  wGrow.veg[freeYoungIdx] = 0.70;
  wGrow.plantStage[freeYoungIdx] = 1;
  wGrow.plantHp[freeYoungIdx] = 120;
  wGrow.moisture[freeYoungIdx] = 0.85;
  wGrow.fertility[freeYoungIdx] = 0.85;

  recomputeCoverFields(wGrow);
  recomputeStats(wGrow);

  for (let s = 0; s < 80; s++) {
    wGrow.moisture[adultIdx] = 0.85;
    wGrow.moisture[closeYoungIdx] = 0.85;
    wGrow.moisture[freeYoungIdx] = 0.85;
    wGrow.fertility[closeYoungIdx] = 0.85;
    wGrow.fertility[freeYoungIdx] = 0.85;
    stepWorld(wGrow, 0.25);
  }

  assert.equal(wGrow.plantStage[closeYoungIdx], 1, 'Young tree within < 4 tiles of adult tree must stay locked in stage 1');
  assert.ok(wGrow.veg[closeYoungIdx] <= 0.72, `Locked young tree veg must remain <= 0.72 (got ${wGrow.veg[closeYoungIdx]})`);
  assert.equal(wGrow.plantStage[freeYoungIdx], 2, 'Unobstructed young tree >= 4 tiles away should mature to stage 2');
  assert.ok(wGrow.veg[freeYoungIdx] >= 0.78);

  // 3. Over 2 simulated days (360s) without windOverride, windAngle rotates smoothly and windStrength spans calm -> breeze -> gale
  const wWind = createWorld({ size: 32, seed: 1337 });
  assert.ok(!wWind.windOverride);
  wWind.weatherOverride = 'dry';
  const dt = 0.25;
  const steps = Math.round(360 / dt); // 1440 steps = 360s simulated (2 full game days)
  let minAngle = wWind.windAngle;
  let maxAngle = wWind.windAngle;
  let minStrength = wWind.windStrength;
  let maxStrength = wWind.windStrength;

  for (let s = 0; s < steps; s++) {
    stepWorld(wWind, dt);
    assert.ok(wWind.windAngle >= 0 && wWind.windAngle < Math.PI * 2, `windAngle must stay normalized in [0, 2pi) (got ${wWind.windAngle})`);
    if (wWind.windAngle < minAngle) minAngle = wWind.windAngle;
    if (wWind.windAngle > maxAngle) maxAngle = wWind.windAngle;
    if (wWind.windStrength < minStrength) minStrength = wWind.windStrength;
    if (wWind.windStrength > maxStrength) maxStrength = wWind.windStrength;
  }

  assert.ok(maxAngle - minAngle > 0.5 || maxAngle > 5.0 || minAngle < 1.0, `Dynamic wind should vary angle across simulation (min: ${minAngle}, max: ${maxAngle})`);
  assert.ok(minStrength < 0.22, `Dry wind should include calm spells < 0.22 (got minStrength=${minStrength})`);
  assert.ok(maxStrength > 0.38, `Dry wind should include moderate breeze/gusts > 0.38 (got maxStrength=${maxStrength})`);

  // Sandstorm gale should reach > 0.70
  wWind.weatherOverride = 'sandstorm';
  let maxSandstormWind = 0;
  for (let s = 0; s < 40; s++) {
    stepWorld(wWind, dt);
    if (wWind.windStrength > maxSandstormWind) maxSandstormWind = wWind.windStrength;
  }
  assert.ok(maxSandstormWind > 0.70, `Sandstorm wind should reach strong gale > 0.70 (got ${maxSandstormWind})`);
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
  wBush.veg[dryIdx] = 0.25;
  wBush.dryFuel[dryIdx] = 0.75;
  wBush.plantAge[dryIdx] = 0;

  const stormIdx = 10 * wBush.size + 20;
  wBush.flora[stormIdx] = FLORA.DRY_BUSH;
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
  assert.equal(wBush.dormantTimer[stormIdx], ECOLOGY_CONFIG.DORMANT_SEED_LIFESPAN);

  // While dry (moisture < 0.32), dormant seed counts down and expires cleanly at 0
  wBush.weatherOverride = 'dry';
  wBush.moisture[stormIdx] = 0.05;
  wBush.dormantTimer[stormIdx] = 0.20;
  stepWorld(wBush, 0.25);
  assert.equal(wBush.dormantSeed[stormIdx], 0, 'Expired dormant seed should clear');
  assert.equal(wBush.dormantTimer[stormIdx], 0);
  assert.equal(wBush.flora[stormIdx], FLORA.NONE);

  // When moisture >= DORMANT_GERMINATE_MOISTURE (0.32), dormant BUSH germinates
  wBush.plantAge[dryIdx] = ECOLOGY_CONFIG.DRY_BUSH_DECAY - 0.1;
  stepWorld(wBush, 0.25);
  assert.equal(wBush.flora[dryIdx], FLORA.NONE);
  assert.equal(wBush.dormantSeed[dryIdx], FLORA.BUSH);

  wBush.weatherOverride = 'rain';
  wBush.moisture[dryIdx] = ECOLOGY_CONFIG.DORMANT_GERMINATE_MOISTURE + 0.05;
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

  const isoDryTreeIdx = 14 * wTree.size + 6;
  wTree.flora[isoDryTreeIdx] = FLORA.DRY_TREE;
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
