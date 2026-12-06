import test from 'node:test';
import assert from 'node:assert/strict';
import {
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
  plantFormOf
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
  HUT_DOOR_DIR,
  wellNoTreeRadius,
  inWellNoTreeZone,
  plantBlockReason,
  PAVE_COST
} from '../src/sim/step.js';
import { serializeRemains } from '../src/sim/remains.js';
import { createSaveStore, CHECKPOINT_KEY, unpackNumberArray } from '../src/services/save-store.js';

// as taxas da simulação foram calibradas no ritmo do Lab; os testes rodam nele
// os testes antigos medem mecanismos sem bioma; o teste 24 cobre os biomas (keepBiomes)
const createWorld = (opts = {}) => {
  const w = createWorldAtPace({ pace: 'lab', ...opts });
  if (!opts.keepBiomes) w.biome = null;
  return w;
};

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
  assert.deepEqual(TOOLS, ['water', 'plant', 'harvest', 'campfire', 'hut']);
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
  // a chuva enche o lençol devagar (teto de RAIN_REGEN_MAX por segundo; GDD §7.16)
  assert.ok(wLivingRain.aquiferHp > wDeadRain.aquiferHp + 1.5, `Living sponge oasis should recharge aquiferHp (${wLivingRain.aquiferHp} vs ${wDeadRain.aquiferHp})`);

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

  // o canal drena o lençol das regiões por onde passa (GDD §7.13)
  const canalDrain = (w) => w.regionStats.drain.reduce((a, b) => a + b, 0);
  assert.ok(canalDrain(wBare) > canalDrain(wSheltered), 'Unsheltered canals should drain aquifer faster than tree-sheltered canals');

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
  world.firewood = 4;
  world.stone = 2;
  world.water[cIdx] = 0;

  const fireRes = applyTool(world, 'campfire', cx, cy);
  assert.equal(fireRes.ok, true);
  assert.equal(fireRes.action, 'campfire');
  assert.equal(world.struct[cIdx], STRUCT.CAMPFIRE);
  assert.equal(world.firewood, 2, 'a campfire costs 2 lenha');
  assert.equal(world.wood, 4, 'and no tora');

  // Re-applying campfire returns already_campfire and does NOT consume stone or wood
  const reRes = applyTool(world, 'campfire', cx, cy);
  assert.equal(reRes.ok, false);
  assert.equal(reRes.action, 'already_campfire');
  assert.equal(world.struct[cIdx], STRUCT.CAMPFIRE);
  assert.equal(world.stone, 2);
  assert.equal(world.firewood, 2);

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
  assert.equal(world.flora[expIdx], FLORA.NONE, 'Exposed sprout should freeze during prolonged night frost (a dried sprout vanishes)');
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

test('19. Wave 1: Tree inner circle (4 tiles) blocks close planting & maturation, and 360-degree dynamic wind rotates across quadrants', () => {
  // 1. Planting within < 4 tiles of a living tree fails with too_close_tree without spending seeds; >= 4 succeeds
  const world = createWorld({ size: 32, seed: 42 });
  clearAllSponge(world);

  const tx = 12;
  const ty = 19;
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

  // Sandstorm gale should reach > 0.70 in a bare, insecure valley (GDD §7.12)
  wWind.flora.fill(FLORA.NONE); wWind.veg.fill(0); recomputeStats(wWind); wWind.regionSafetyPeak.fill(0);
  wWind.weatherOverride = 'sandstorm';
  let maxSandstormWind = 0;
  for (let s = 0; s < 40; s++) {
    stepWorld(wWind, dt);
    if (wWind.windStrength > maxSandstormWind) maxSandstormWind = wWind.windStrength;
  }
  assert.ok(maxSandstormWind > 0.70, `Sandstorm wind should reach strong gale > 0.70 (got ${maxSandstormWind})`);
});

test('25. Sandstorm depends on how secure the region is, and each region remembers (GDD §7.12/§7.13)', () => {
  const countStorms = (w, seconds) => {
    let storm = 0;
    for (let t = 0; t < seconds; t += 0.5) { stepWorld(w, 0.5); if (w.weather === 'sandstorm') storm++; }
    return storm;
  };
  // bare valley: high risk, afternoons bring sand
  const bare = createWorld({ size: 64, seed: 1337 });
  stepWorld(bare, 0.1);
  assert.ok(bare.stats.sandRisk > 0.65, `bare valley should be at risk (got ${bare.stats.sandRisk})`);
  assert.ok(countStorms(bare, 720) > 0, 'a bare valley should see sandstorms');

  // a grove of 12 trees around the player: that region is safe, no sand there
  const grove = createWorld({ size: 64, seed: 1337 });
  let placed = 0;
  for (let y = 40; y < 60 && placed < 12; y += 3) for (let x = 6; x < 30 && placed < 12; x += 3) {
    const i = y * 64 + x;
    if (grove.mat[i] === MAT.ROCK || grove.water[i] > 0.05) continue;
    grove.flora[i] = FLORA.TREE; grove.veg[i] = 0.9; grove.plantStage[i] = 2; grove.plantHp[i] = 100; grove.moisture[i] = 0.6;
    placed++;
  }
  grove.focusX = 16; grove.focusY = 48;
  recomputeStats(grove);
  stepWorld(grove, 0.1);
  assert.ok(grove.stats.sandRisk < SAND_STORM_CONFIG.RISK_NONE, `a grove should make its region safe (risk ${grove.stats.sandRisk})`);
  assert.equal(countStorms(grove, 720), 0, 'no sandstorm over a secure region');

  // far from the grove the desert keeps its risk
  const far = regionOf(grove, 60, 4);
  assert.ok(grove.regionStats.risk[far] > 0.5, `a far region stays at risk (got ${grove.regionStats.risk[far]})`);

  // the region remembers: losing the grove keeps most of the safety
  const r = regionOf(grove, 16, 48);
  const peak = grove.regionSafetyPeak[r];
  for (let i = 0; i < 64 * 64; i++) if (grove.flora[i] === FLORA.TREE) { grove.flora[i] = FLORA.NONE; grove.veg[i] = 0; }
  recomputeStats(grove);
  stepWorld(grove, 0.1);
  assert.ok(grove.stats.envSafety >= peak * SAND_STORM_CONFIG.MEMORY - 1e-6, 'safety memory should hold after a loss');

  // saved and loaded
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const store = createSaveStore({ storage });
  assert.equal(store.saveCheckpoint(grove), true);
  assert.deepEqual(Array.from(store.loadCheckpoint().regionSafetyPeak), Array.from(grove.regionSafetyPeak));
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
  assert.deepEqual(PLANTABLE_SPECIES.map((sp) => sp.key), ['arbusto', 'arvore', 'algaroba', 'salgueiro', 'cipreste', 'aroeira']);
  for (const key of ['algaroba', 'salgueiro', 'cipreste', 'aroeira']) {
    assert.equal(seedCount(w, speciesByKey(key)), STARTING_SEED_BANK[key]);
    assert.equal(speciesByKey(key).form, FLORA.TREE);
  }
  assert.equal(seedCount(w, speciesByKey('arbusto')), w.seeds, 'common bush and tree share world.seeds');
  assert.equal(seedCount(w, speciesByKey('arvore')), w.seeds);
  assert.equal(totalSeeds(w), w.seeds + 12);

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

test('23. Pace (Jogo vs Lab), one fruit every few days, dormant seeds that wait, and old age (GDD §7.12)', () => {
  // ritmo: o Lab é 40x o jogo; o dia dura o mesmo
  assert.equal(PACE.lab / PACE.jogo, 40);
  const wGame = createWorldAtPace({ size: 48, seed: 7 });
  assert.equal(wGame.pace, 'jogo', 'new worlds start at game pace');
  assert.equal(ecoScale(wGame), 1 / 40);
  assert.equal(ecoScale(createWorld({ size: 16, seed: 1 })), 1);

  // a lone seedling in the desert: in the Lab it dies in well under a minute, in the game ~12x later
  const lone = (w) => {
    const x = w.wellX + 12, y = w.wellY + 10, i = y * w.size + x;
    for (let oy = -6; oy <= 6; oy++) for (let ox = -6; ox <= 6; ox++) { const j = (y + oy) * w.size + x + ox; w.flora[j] = 0; w.struct[j] = 0; w.veg[j] = 0; if (w.mat[j] === MAT.ROCK) w.mat[j] = MAT.SAND; }
    w.weatherOverride = 'dry'; w.bucketWater = w.bucketMax; applyTool(w, 'water', x, y);
    assert.equal(applyTool(w, 'plant', x, y, { species: 'arvore' }).ok, true);
    let t = 0; while (w.flora[i] === FLORA.TREE && t < 900) { stepWorld(w, 0.25); t += 0.25; }
    return t;
  };
  const tLab = lone(createWorld({ size: 48, seed: 7 }));
  const tGame = lone(createWorldAtPace({ size: 48, seed: 7 }));
  assert.ok(tLab < 60, `lab seedling should die fast (${tLab}s)`);
  assert.ok(tGame > tLab * 8, `game seedling lives much longer (${tGame}s vs ${tLab}s)`);
  const day0 = createWorldAtPace({ size: 16, seed: 1 }).timeOfDay;
  const wDay = createWorldAtPace({ size: 16, seed: 1 });
  for (let k = 0; k < 40; k++) stepWorld(wDay, 0.25);
  const wDayLab = createWorld({ size: 16, seed: 1 });
  for (let k = 0; k < 40; k++) stepWorld(wDayLab, 0.25);
  assert.ok(Math.abs((wDay.timeOfDay - day0) - (wDayLab.timeOfDay - day0)) < 1e-9, 'the day lasts the same in both paces');

  // fruto: 1 a cada fruitEveryDays enquanto viver; floresce antes; o maduro cai como semente dormente
  const w = createWorld({ size: 40, seed: 42 });
  w.biome = null; // sem biomas aqui: o teste 24 cuida deles
  const cx = 20, cy = 28, ci = cy * w.size + cx;
  for (let oy = -8; oy <= 8; oy++) for (let ox = -10; ox <= 10; ox++) {
    const j = (cy + oy) * w.size + cx + ox; w.flora[j] = 0; w.struct[j] = 0; w.veg[j] = 0; w.mat[j] = MAT.SAND; w.water[j] = 0; w.dormantSeed[j] = 0;
  }
  const tree = speciesByKey('arvore');
  assert.ok(fruitIntervalSeconds(speciesByKey('aroeira')) > fruitIntervalSeconds(tree), 'long-lived trees fruit less often');
  assert.ok(fruitIntervalSeconds(speciesByKey('salgueiro')) < fruitIntervalSeconds(tree));
  const adult = (i, sp) => { w.flora[i] = sp.form; w.species[i] = sp.id; w.veg[i] = 0.9; w.plantStage[i] = sp.stageVeg.length; w.plantHp[i] = sp.maxHp; w.plantAge[i] = 0; w.plantFlags[i] = 0; w.fruitTimer[i] = 0; };
  adult(ci, tree);
  w.weatherOverride = 'rain';
  const I = fruitIntervalSeconds(tree);
  w.fruitTimer[ci] = I * 0.5; stepWorld(w, 0.25);
  assert.equal(w.plantFlags[ci] & 6, 0, 'no flower or fruit mid-interval, however watered');
  w.fruitTimer[ci] = I * 0.9; stepWorld(w, 0.25);
  assert.equal(w.plantFlags[ci] & 6, 2, 'blooms just before the fruit');
  w.fruitTimer[ci] = I; stepWorld(w, 0.25);
  assert.equal(w.plantFlags[ci] & 4, 4, 'ripe fruit');
  // colher o fruto maduro: 1 semente e o relógio recomeça
  w.seeds = 0;
  assert.equal(applyTool(w, 'harvest', cx, cy).action, 'harvest_fruit');
  assert.equal(w.seeds, 1, 'one fruit is one seed');
  assert.ok(w.fruitTimer[ci] < 1);
  // fruto não colhido cai a favor do vento como semente dormente (não vira muda na hora)
  w.windOverride = true; w.windAngle = 0; w.windStrength = 0.6;
  let dormant0 = 0; for (let j = 0; j < w.size * w.size; j++) dormant0 += w.dormantSeed[j] ? 1 : 0;
  const trees0 = w.stats.treeCount;
  w.fruitTimer[ci] = I * 1.3; stepWorld(w, 0.25);
  let dormant1 = 0; for (let j = 0; j < w.size * w.size; j++) dormant1 += w.dormantSeed[j] ? 1 : 0;
  assert.equal(dormant1, dormant0 + 1, 'the fallen fruit is a dormant seed');
  assert.equal(w.stats.treeCount, trees0, 'no sprout appears at once');
  // derrubar a árvore adulta dá de 1 a 3 sementes dela
  const s0 = totalSeeds(w), wood0 = w.wood;
  applyTool(w, 'harvest', cx, cy);
  assert.ok(totalSeeds(w) - s0 >= 1 && totalSeeds(w) - s0 <= 3, 'the cut pays 1-3 seeds');
  assert.equal(w.wood, wood0 + tree.harvest.wood);

  // semente dormente espera indefinidamente, mesmo na seca, e brota com umidade
  const di = (cy - 6) * w.size + cx - 8;
  w.weatherOverride = 'dry';
  w.dormantSeed[di] = FLORA.TREE; w.dormantSpecies[di] = tree.id; w.dormantTimer[di] = 0; w.moisture[di] = 0;
  for (let k = 0; k < 4000; k++) { w.moisture[di] = 0; stepWorld(w, 0.25); }
  assert.equal(w.dormantSeed[di], FLORA.TREE, 'a dormant seed survives a long drought');
  w.moisture[di] = ECOLOGY_CONFIG.DORMANT_GERMINATE_MOISTURE + 0.1; w.weatherOverride = 'rain';
  stepWorld(w, 0.25);
  assert.equal(w.flora[di], FLORA.TREE, 'it sprouts when the ground is wet');

  // velhice: a árvore morre seca em pé; ao apodrecer deixa semente. Muda que seca não deixa.
  adult(ci, tree);
  w.plantAge[ci] = lifeAgeSeconds(tree) - 0.1;
  stepWorld(w, 0.25);
  assert.equal(w.flora[ci], FLORA.DRY_TREE, 'old tree dries standing');
  w.plantAge[ci] = tree.dry.decay - 0.1;
  for (let oy = -5; oy <= 5; oy++) for (let ox = -5; ox <= 5; ox++) { const j = (cy + oy) * w.size + cx + ox; if (j !== ci && (w.flora[j] === FLORA.TREE || w.flora[j] === FLORA.STUMP)) w.flora[j] = 0; }
  stepWorld(w, 0.25);
  assert.equal(w.dormantSeed[ci], FLORA.TREE, 'the dead adult leaves a seed when it rots');
  assert.equal(lifeAgeSeconds(speciesByKey('aroeira')) > lifeAgeSeconds(speciesByKey('salgueiro')), true, 'aroeira lives longer than salgueiro');

  // save: ritmo e frutos gastos sobrevivem; saves antigos voltam no ritmo do Lab
  const storage = new Map();
  const store = createSaveStore({ storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) } });
  wGame.fruitTimer[5] = 7.5;
  assert.equal(store.saveCheckpoint(wGame), true);
  const loaded = store.loadCheckpoint();
  assert.equal(loaded.pace, 'jogo');
  assert.equal(loaded.fruitTimer[5], 7.5);
  assert.deepEqual(Array.from(loaded.biome), Array.from(computeDestinationBiomes(wGame, MAT)), 'biomes come back from seed and terrain');
  const raw = JSON.parse(storage.get(CHECKPOINT_KEY));
  delete raw.pace; delete raw.fruitTimer;
  storage.set(CHECKPOINT_KEY, JSON.stringify(raw));
  const legacy = store.loadCheckpoint();
  assert.equal(legacy.pace, 'lab');
  assert.equal(legacy.fruitTimer[5], 0);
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

test('26. Trampling (GDD §7.14): picada, trilha, caminho, estradinha; the more developed, the slower it fades', () => {
  const world = createWorld({ size: 64, seed: 1337 });
  const n = world.size * world.size;
  const S = world.size;
  let ti = -1;
  for (let i = 0; i < n; i++) {
    const x = i % S, y = (i / S) | 0;
    if (x < 3 || y < 3 || x > S - 4 || y > S - 4) continue;
    if (world.mat[i] !== MAT.SAND || world.struct[i] !== STRUCT.NONE || world.water[i] > 0.01) continue;
    if (Math.hypot(x - world.wellX, y - world.wellY) < 8) continue;
    ti = i; break;
  }
  assert.ok(ti >= 0);
  const tx = ti % S, ty = (ti / S) | 0;
  world.flora[ti] = FLORA.GRASS; world.veg[ti] = 0.8; world.moisture[ti] = 0.6; world.fertility[ti] = 0.5;
  const C = TRAMPLE_CONFIG;
  const passTo = (marks) => { while (world.wear[ti] < marks) tramplePass(world, tx, ty); };

  passTo(C.PICADA_AT);
  assert.equal(wearStage(world, ti), WEAR_STAGE.PICADA, 'three passes make a picada');
  assert.equal(WEAR_NAMES[wearStage(world, ti)], 'Picada');
  assert.equal(isTrodden(world, ti), false, 'a picada is only flattened mato: things still sprout');
  passTo(C.TRAIL_AT);
  assert.equal(wearStage(world, ti), WEAR_STAGE.TRAIL, 'eight passes make a trail');
  assert.equal(world.flora[ti], FLORA.NONE, 'the grass is trampled away');
  assert.equal(canNaturallySproutAt(world, tx, ty, FLORA.GRASS), false, 'nothing sprouts on a trail');
  assert.equal(world.wear[ti + 1], 0, 'a trail stays narrow');
  passTo(C.PATH_AT + 4);
  assert.equal(wearStage(world, ti), WEAR_STAGE.PATH);
  assert.ok(world.wear[ti + 1] > 0 && world.wear[ti - S] > 0, 'a path widens to the neighbours');
  passTo(C.ROAD_AT + 10);
  assert.equal(wearStage(world, ti), WEAR_STAGE.ROAD, 'a much used path becomes an estradinha');
  for (let k = 0; k < 30; k++) tramplePass(world, tx, ty);
  assert.ok(world.wear[ti + 1] >= C.PATH_AT, 'with use an estradinha widens: the neighbours become a path');
  for (let k = 0; k < 200; k++) tramplePass(world, tx, ty);
  assert.equal(world.wear[ti], C.MAX);

  // save roundtrip; saves de antes do pisoteio carregam sem marcas
  const storage = createMemoryStorage();
  const store = createSaveStore({ storage });
  assert.equal(store.saveCheckpoint(world), true);
  const loaded = store.loadCheckpoint();
  assert.ok(Math.abs(loaded.wear[ti] - world.wear[ti]) < 0.01, 'wear survives a save');
  const raw = JSON.parse(storage.getItem(CHECKPOINT_KEY));
  delete raw.wear; delete raw.wearIdle;
  storage.setItem(CHECKPOINT_KEY, JSON.stringify(raw));
  const legacy = store.loadCheckpoint();
  assert.ok(legacy && legacy.wear && legacy.wear[ti] === 0, 'old saves load with no wear');

  // abandono: folga de meio dia; depois cada marca leva as horas do estágio
  const hour = Math.round(CLOCK_SECONDS_PER_DAY / 20 / 0.25);
  const lossIn = (marks, hours) => {
    world.wear[ti] = marks;
    world.wearIdle[ti] = C.GRACE_HOURS * CLOCK_SECONDS_PER_DAY / 20;
    for (let k = 0; k < hour * hours; k++) stepWorld(world, 0.25);
    return marks - world.wear[ti];
  };
  world.wear[ti] = 50; world.wearIdle[ti] = 0;
  for (let k = 0; k < hour * 5; k++) stepWorld(world, 0.25);
  assert.equal(world.wear[ti], 50, 'nothing fades during the grace');
  const near = (got, want, msg) => assert.ok(Math.abs(got - want) < 0.05, `${msg}: lost ${got.toFixed(3)}, want ${want}`);
  near(lossIn(10, 2), 1, 'a trail loses 1 mark per 2 hours');
  near(lossIn(50, 4), 1, 'a path loses 1 mark per 4 hours');
  near(lossIn(100, 7), 1, 'an estradinha loses 1 mark per 7 hours');
  tramplePass(world, tx, ty);
  assert.equal(world.wearIdle[ti], 0, 'a pass restarts the grace');
  world.wear[ti] = 1; world.wearIdle[ti] = 1e9;
  for (let k = 0; k < hour * 2; k++) stepWorld(world, 0.25);
  assert.equal(world.wear[ti], 0, 'unused, it fades away');
  assert.equal(isTrodden(world, ti), false, 'and the mato may come back');
});

test('27. Lenha (GDD §7.15): prune and twigs without killing, campfires burn lenha daily and go out without it', () => {
  const world = createWorld({ size: 64, seed: 1337 });
  const S = world.size;
  assert.equal(world.firewood, FIREWOOD_CONFIG.START);
  // uma árvore adulta longe do poço
  const tx = 40, ty = 40, ti = ty * S + tx;
  for (let oy = -3; oy <= 3; oy++) for (let ox = -3; ox <= 3; ox++) {
    const j = (ty + oy) * S + tx + ox;
    world.mat[j] = MAT.SAND; world.struct[j] = STRUCT.NONE; world.flora[j] = FLORA.NONE; world.water[j] = 0;
  }
  const sp = speciesByKey('arvore');
  world.flora[ti] = FLORA.TREE; world.species[ti] = sp.id;
  world.plantStage[ti] = sp.stageVeg.length; world.veg[ti] = 0.9;
  world.fruitTimer[ti] = 10 * ECO_SECONDS_PER_DAY;

  world.firewood = 0;
  const prune = applyTool(world, 'prune', tx, ty);
  assert.equal(prune.ok, true, prune.message);
  assert.equal(prune.action, 'prune');
  assert.equal(world.flora[ti], FLORA.TREE, 'pruning keeps the tree alive');
  assert.equal(world.firewood, FIREWOOD_CONFIG.PRUNE_YIELD);
  assert.equal(world.fruitTimer[ti], 0, 'the next fruit waits longer');
  assert.equal(applyTool(world, 'prune', tx, ty).action, 'pruned_recently');

  // gravetos debaixo da árvore levam um pouco da fertilidade e acabam
  const gi = ti + 1;
  world.fertility[gi] = 0.4;
  const twig = applyTool(world, 'prune', tx + 1, ty);
  assert.equal(twig.action, 'twigs');
  assert.ok(Math.abs(world.fertility[gi] - (0.4 - FIREWOOD_CONFIG.TWIG_FERTILITY_COST)) < 1e-6);
  assert.equal(applyTool(world, 'prune', tx + 1, ty).ok, true);
  assert.equal(applyTool(world, 'prune', tx + 1, ty).action, 'no_twigs', 'twigs run out');
  assert.equal(applyTool(world, 'prune', 20, 50).ok, false, 'no twigs far from trees');

  // derrubar dá tora e os galhos viram lenha
  const wood0 = world.wood, fw0 = world.firewood;
  world.fruitTimer[ti] = 0;
  assert.equal(applyTool(world, 'harvest', tx, ty).ok, true);
  assert.equal(world.wood, wood0 + sp.harvest.wood);
  assert.equal(world.firewood, fw0 + FIREWOOD_CONFIG.FELL_BRANCHES);

  // fogueira: custa lenha, queima 1 por dia, apaga sem lenha e reacende com lenha
  world.firewood = FIREWOOD_CONFIG.CAMPFIRE_COST + 1;
  assert.equal(applyTool(world, 'campfire', 30, 30).ok, true);
  assert.equal(world.firewood, 1);
  const daySteps = Math.ceil(CLOCK_SECONDS_PER_DAY / 0.25);
  for (let k = 0; k < daySteps + 4; k++) stepWorld(world, 0.25);
  assert.equal(world.firewood, 0, 'one day of fire burns one lenha');
  assert.equal(campfiresLit(world), true);
  for (let k = 0; k < daySteps + 4; k++) stepWorld(world, 0.25);
  assert.equal(campfiresLit(world), false, 'no lenha: the fire goes out');
  world.firewood = 2;
  stepWorld(world, 0.25);
  assert.equal(campfiresLit(world), true, 'lenha brings it back');
  assert.equal(world.firewood, 1);

  // save
  const storage = createMemoryStorage();
  const store = createSaveStore({ storage });
  assert.equal(store.saveCheckpoint(world), true);
  const loaded = store.loadCheckpoint();
  assert.equal(loaded.firewood, world.firewood);
  const raw = JSON.parse(storage.getItem(CHECKPOINT_KEY));
  delete raw.firewood; delete raw.firesLit; delete raw.fireBurnDebt;
  storage.setItem(CHECKPOINT_KEY, JSON.stringify(raw));
  const legacy = store.loadCheckpoint();
  assert.equal(legacy.firewood, FIREWOOD_CONFIG.START, 'old saves start with the starting lenha');
  assert.equal(campfiresLit(legacy), true);
});

test('28. Cabana (GDD §7.15): turns to face any side and comes with a little campfire by the door', () => {
  const world = createWorld({ size: 64, seed: 1337 });
  const S = world.size;
  const clear = (cx, cy) => {
    for (let oy = -5; oy <= 5; oy++) for (let ox = -5; ox <= 5; ox++) {
      const j = (cy + oy) * S + cx + ox;
      world.mat[j] = MAT.SAND; world.struct[j] = STRUCT.NONE; world.flora[j] = FLORA.NONE; world.water[j] = 0;
    }
  };
  const spots = [[44, 44], [20, 50], [50, 20], [44, 30]];
  for (let rot = 0; rot < 4; rot++) {
    const [hx, hy] = spots[rot];
    clear(hx, hy);
    world.wood = 3;
    const fw0 = world.firewood;
    const res = applyTool(world, 'hut', hx, hy, { rot });
    assert.equal(res.ok, true, res.message);
    const hi = hy * S + hx;
    assert.equal(world.struct[hi], STRUCT.HUT);
    assert.equal(world.structRot[hi], rot);
    assert.equal(world.wood, 0, 'a hut costs 3 tora');
    assert.equal(world.firewood, fw0, 'its campfire is free');
    // a fogueirinha fica na frente da porta, um pouco de lado
    const fi = hutFireSpot(world, hx, hy, rot);
    let found = -1;
    for (let j = 0; j < S * S; j++) if (world.struct[j] === STRUCT.CAMPFIRE && Math.abs(j % S - hx) <= 5 && Math.abs(((j / S) | 0) - hy) <= 5) found = j;
    assert.ok(found >= 0, 'the hut came with a campfire');
    const [dx, dy] = HUT_DOOR_DIR[rot];
    const ox = found % S - hx, oy = ((found / S) | 0) - hy;
    assert.ok(ox * dx + oy * dy >= 3, `campfire in front of the door (rot ${rot}: ${ox},${oy})`);
    assert.notEqual(fi, found, 'the spot is taken now');
  }
  // sem lugar livre na frente: a cabana sai sem fogueira
  clear(30, 44);
  for (let f = 3; f <= 4; f++) for (let s = -1; s <= 1; s++) world.mat[(44 + f) * S + 30 + s] = MAT.ROCK;
  world.wood = 3;
  const res = applyTool(world, 'hut', 30, 44, { rot: 0 });
  assert.equal(res.ok, true);
  assert.equal(hutFireSpot(world, 30, 44, 0), -1);

  // o giro vai no save; saves antigos mantêm o giro antigo
  const storage = createMemoryStorage();
  const store = createSaveStore({ storage });
  assert.equal(store.saveCheckpoint(world), true);
  assert.equal(store.loadCheckpoint().structRot[spots[3][1] * S + spots[3][0]], 3);
  const raw = JSON.parse(storage.getItem(CHECKPOINT_KEY));
  delete raw.structRot;
  storage.setItem(CHECKPOINT_KEY, JSON.stringify(raw));
  const legacy = store.loadCheckpoint();
  assert.equal(legacy.structRot[44 * S + 44], 0);
  assert.equal(legacy.structRot[44 * S + 30], (30 + 44) % 2);
});

test('29. Aura (GDD §7.16): a healthy adult tree lifts water from the aquifer to its roots; dew is a film with a cap', () => {
  const mk = (aq) => {
    const w = createWorld({ size: 64, seed: 1337 });
    const S = w.size, tx = 44, ty = 44, ti = ty * S + tx;
    for (let oy = -5; oy <= 5; oy++) for (let ox = -5; ox <= 5; ox++) {
      const j = (ty + oy) * S + tx + ox;
      w.mat[j] = MAT.SAND; w.struct[j] = STRUCT.NONE; w.flora[j] = FLORA.NONE; w.water[j] = 0; w.moisture[j] = 0; w.veg[j] = 0;
    }
    const sp = speciesByKey('aroeira');
    w.flora[ti] = FLORA.TREE; w.species[ti] = sp.id; w.plantStage[ti] = 2; w.veg[ti] = 0.9; w.plantHp[ti] = sp.maxHp;
    w.weatherOverride = 'dry';
    recomputeCoverFields(w); recomputeStats(w);
    w.regionAquifer.fill(aq);
    return { w, ti, S };
  };
  const ring = (w, ti, S) => (w.moisture[ti + 1] + w.moisture[ti - 1] + w.moisture[ti + S] + w.moisture[ti - S]) / 4;

  const full = mk(80);
  for (let k = 0; k < 40; k++) stepWorld(full.w, 0.25);
  const floor80 = ECOLOGY_CONFIG.TREE_LIFT_FLOOR_MIN + ECOLOGY_CONFIG.TREE_LIFT_FLOOR_PER_AQUIFER * 0.8;
  assert.ok(ring(full.w, full.ti, full.S) > 0.15, `roots get water from the aquifer (${ring(full.w, full.ti, full.S).toFixed(3)})`);
  assert.ok(ring(full.w, full.ti, full.S) <= floor80 + 0.12, 'but only up to the floor (plus dew)');

  const empty = mk(2);
  for (let k = 0; k < 40; k++) stepWorld(empty.w, 0.25);
  assert.ok(ring(empty.w, empty.ti, empty.S) < 0.05, 'an empty aquifer gives nothing to lift');

  // o orvalho não passa do teto: chão na sombra funda fica abaixo de 0,5 só com orvalho
  const dew = mk(2);
  dew.w.weatherOverride = 'dew';
  for (let k = 0; k < 400; k++) stepWorld(dew.w, 0.25);
  assert.ok(ring(dew.w, dew.ti, dew.S) <= 0.51, `dew is a film (${ring(dew.w, dew.ti, dew.S).toFixed(3)})`);
});

test('30. Well no-tree zone (v0.7.6), paved roads, windbreak rotation, and dismantle refunds', () => {
  // 1. wellNoTreeRadius & inWellNoTreeZone scaling and tree vs bush behavior
  assert.equal(ECOLOGY_CONFIG.WELL_NO_TREE_RADIUS, 10);
  assert.equal(wellNoTreeRadius({ size: 32 }), 8, '32x32 scales down to WELL_KEEP_OUT_RADIUS + 1 (8)');
  assert.equal(wellNoTreeRadius({ size: 270 }), 10, '270x270 caps at WELL_NO_TREE_RADIUS (10)');

  // Starter tree is forced near the well (wellX + 4) on every map size, including large maps
  const wSmall = createWorld({ size: 32, seed: 42 });
  assert.equal(wSmall.flora[(wSmall.wellY - 1) * wSmall.size + (wSmall.wellX + 4)], FLORA.TREE);
  const wLarge = createWorldAtPace({ size: 120, seed: 42 });
  const largeTreeX = wLarge.wellX + 4;
  assert.equal(wLarge.flora[(wLarge.wellY - 1) * wLarge.size + largeTreeX], FLORA.TREE);
  assert.equal(inWellNoTreeZone(wLarge, largeTreeX, wLarge.wellY - 1), true);

  const w = createWorld({ size: 64, seed: 1337 });
  const S = w.size;
  const r64 = wellNoTreeRadius(w); // min(10, floor(64 * 0.22)) = 10
  assert.equal(r64, 10);

  // Clear ring around (wellX + 5..15, wellY) so terrain/water never interferes
  for (let ox = 4; ox <= 16; ox++) {
    const j = w.wellY * S + (w.wellX + ox);
    w.mat[j] = MAT.SAND;
    w.struct[j] = STRUCT.NONE;
    w.flora[j] = FLORA.NONE;
    w.water[j] = 0;
    w.moisture[j] = 0.6;
  }

  // Distance 5: inside (WELL_PLANT_CLEARING_RADIUS, wellNoTreeRadius] -> trees blocked, bushes allowed
  assert.equal(inWellNoTreeZone(w, w.wellX + 5, w.wellY), true);
  const blockTreeSp = plantBlockReason(w, w.wellX + 5, w.wellY, speciesByKey('arvore'));
  assert.ok(blockTreeSp && blockTreeSp.action === 'well_no_tree');
  assert.equal(plantBlockReason(w, w.wellX + 5, w.wellY, FLORA.TREE).action, 'well_no_tree');
  assert.equal(plantBlockReason(w, w.wellX + 5, w.wellY, 'tree').action, 'well_no_tree');
  assert.equal(plantBlockReason(w, w.wellX + 5, w.wellY, speciesByKey('arbusto')), null);

  const seeds0 = w.seeds;
  assert.equal(applyTool(w, 'plant', w.wellX + 5, w.wellY, { species: 'arvore' }).ok, false);
  assert.equal(applyTool(w, 'tree', w.wellX + 5, w.wellY).ok, false);
  assert.equal(w.seeds, seeds0, 'Blocked well-no-tree planting must not spend seeds');
  assert.equal(applyTool(w, 'plant', w.wellX + 5, w.wellY, { species: 'arbusto' }).ok, true);
  assert.equal(w.flora[w.wellY * S + (w.wellX + 5)], FLORA.BUSH);

  // Natural sprouting & dormant germination: distance 9 (> WELL_KEEP_OUT_RADIUS, <= wellNoTreeRadius)
  assert.equal(canNaturallySproutAt(w, w.wellX + 9, w.wellY, FLORA.TREE), false);
  assert.equal(canNaturallySproutAt(w, w.wellX + 9, w.wellY, FLORA.BUSH), true);
  assert.equal(canNaturallySproutAt(w, w.wellX + 11, w.wellY, FLORA.TREE), true);

  const dormTreeIdx = w.wellY * S + (w.wellX + 9);
  const dormBushIdx = w.wellY * S + (w.wellX + 10);
  w.dormantSeed[dormTreeIdx] = FLORA.TREE;
  w.dormantSpecies[dormTreeIdx] = SPECIES.COMMON_TREE;
  w.dormantTimer[dormTreeIdx] = 0;
  w.dormantSeed[dormBushIdx] = FLORA.BUSH;
  w.dormantSpecies[dormBushIdx] = SPECIES.COMMON_BUSH;
  w.dormantTimer[dormBushIdx] = 0;
  w.weatherOverride = 'rain';
  stepWorld(w, 0.25);
  assert.equal(w.flora[dormTreeIdx], FLORA.NONE, 'Dormant tree seed must not germinate inside wellNoTreeRadius');
  assert.equal(w.flora[dormBushIdx], FLORA.BUSH, 'Dormant bush seed germinates outside WELL_KEEP_OUT_RADIUS');

  // 2. pave tool, WEAR_STAGE.PAVED, isTrodden, decay immunity, sprout blocking, and save-store roundtrip
  assert.equal(PAVE_COST.stone, 1);
  assert.equal(WEAR_STAGE.PAVED, 5);
  assert.equal(WEAR_NAMES[WEAR_STAGE.PAVED], 'Calçada');

  const px = 44;
  const py = 44;
  const pIdx = py * S + px;
  for (let oy = -2; oy <= 2; oy++) {
    for (let ox = -2; ox <= 2; ox++) {
      const j = (py + oy) * S + (px + ox);
      w.mat[j] = MAT.SAND;
      w.struct[j] = STRUCT.NONE;
      w.flora[j] = FLORA.NONE;
      w.water[j] = 0;
      w.moisture[j] = 0.6;
      w.fertility[j] = 0.5;
    }
  }
  w.stone = 0;
  assert.equal(applyTool(w, 'pave', px, py).action, 'no_stone');
  assert.equal(applyTool(w, 'pave', w.wellX, w.wellY).ok, false);

  w.stone = 2;
  const paveRes = applyTool(w, 'pave', px, py);
  assert.equal(paveRes.ok, true);
  assert.equal(paveRes.action, 'pave');
  assert.equal(paveRes.idx, pIdx);
  assert.equal(w.stone, 1);
  assert.equal(w.paved[pIdx], 1);
  assert.equal(wearStage(w, pIdx), WEAR_STAGE.PAVED);
  assert.equal(isTrodden(w, pIdx), true);
  assert.equal(applyTool(w, 'pave', px, py).action, 'already_paved');
  assert.equal(canNaturallySproutAt(w, px, py, FLORA.GRASS), false, 'Paved tile blocks natural grass');
  assert.equal(canNaturallySproutAt(w, px, py, FLORA.BUSH), false, 'Paved tile blocks natural bush');
  assert.equal(canNaturallySproutAt(w, px, py, FLORA.TREE), false, 'Paved tile blocks natural tree');

  // Survives trample decay without decaying
  const hourSteps = Math.round(CLOCK_SECONDS_PER_DAY / 20 / 0.25);
  w.wearIdle[pIdx] = 1e9;
  const wearBeforeDecay = w.wear[pIdx];
  for (let k = 0; k < hourSteps * 10; k++) stepWorld(w, 0.25);
  assert.equal(w.paved[pIdx], 1);
  assert.equal(wearStage(w, pIdx), WEAR_STAGE.PAVED);
  assert.equal(isTrodden(w, pIdx), true);
  assert.equal(w.wear[pIdx], wearBeforeDecay, 'Paved tile wear must not decay');

  // Save/load preserves paved; legacy save without paved defaults to 0
  const storage = createMemoryStorage();
  const store = createSaveStore({ storage });
  assert.equal(store.saveCheckpoint(w), true);
  const loaded = store.loadCheckpoint();
  assert.ok(loaded);
  assert.equal(loaded.paved[pIdx], 1);
  const rawSave = JSON.parse(storage.getItem(CHECKPOINT_KEY));
  delete rawSave.paved;
  storage.setItem(CHECKPOINT_KEY, JSON.stringify(rawSave));
  const legacySave = store.loadCheckpoint();
  assert.ok(legacySave);
  assert.equal(legacySave.paved[pIdx], 0);

  // 3. windbreak stores world.structRot[idx]
  const wbX = 46;
  const wbY = 44;
  const wbIdx = wbY * S + wbX;
  w.wood = 5;
  assert.equal(applyTool(w, 'windbreak', wbX, wbY, { rot: 3 }).ok, true);
  assert.equal(w.struct[wbIdx], STRUCT.WINDBREAK);
  assert.equal(w.structRot[wbIdx], 3);

  // 4. dismantle on hut, windbreak, campfire (normal & ringed), paved, well, and empty tile
  const wellDismantle = applyTool(w, 'dismantle', w.wellX, w.wellY);
  assert.equal(wellDismantle.ok, false);
  assert.equal(wellDismantle.action, 'dismantle');
  assert.equal(wellDismantle.reason, 'O Poço não pode ser desfeito');

  const emptyDismantle = applyTool(w, 'dismantle', 48, 48);
  assert.equal(emptyDismantle.ok, false);
  assert.equal(emptyDismantle.action, 'dismantle');
  assert.equal(emptyDismantle.reason, 'Nada para desfazer aqui');

  // Dismantle windbreak -> +1 wood, clears structRot
  const woodBeforeWb = w.wood;
  assert.equal(applyTool(w, 'dismantle', wbX, wbY).ok, true);
  assert.equal(w.struct[wbIdx], STRUCT.NONE);
  assert.equal(w.structRot[wbIdx], 0);
  assert.equal(w.wood, woodBeforeWb + 1);

  // Dismantle hut -> +2 wood, clears structRot
  const hX = 44;
  const hY = 48;
  const hIdx = hY * S + hX;
  for (let oy = -5; oy <= 5; oy++) for (let ox = -5; ox <= 5; ox++) {
    const j = (hY + oy) * S + (hX + ox);
    w.mat[j] = MAT.SAND; w.struct[j] = STRUCT.NONE; w.flora[j] = FLORA.NONE; w.water[j] = 0;
  }
  w.wood = 3;
  assert.equal(applyTool(w, 'hut', hX, hY, { rot: 2 }).ok, true);
  assert.equal(w.struct[hIdx], STRUCT.HUT);
  assert.equal(w.structRot[hIdx], 2);
  const woodBeforeHut = w.wood;
  assert.equal(applyTool(w, 'dismantle', hX, hY).ok, true);
  assert.equal(w.struct[hIdx], STRUCT.NONE);
  assert.equal(w.structRot[hIdx], 0);
  assert.equal(w.wood, woodBeforeHut + 2);

  // Dismantle normal campfire -> +0.25 ash, 0 wood, 0 stone
  const cfX = 48;
  const cfY = 44;
  const cfIdx = cfY * S + cfX;
  w.firewood = 5;
  w.ash[cfIdx] = 0;
  assert.equal(applyTool(w, 'campfire', cfX, cfY).ok, true);
  const woodBeforeCf = w.wood;
  const stoneBeforeCf = w.stone;
  assert.equal(applyTool(w, 'dismantle', cfX, cfY).ok, true);
  assert.equal(w.struct[cfIdx], STRUCT.NONE);
  assert.ok(Math.abs(w.ash[cfIdx] - 0.25) < 1e-6);
  assert.equal(w.wood, woodBeforeCf);
  assert.equal(w.stone, stoneBeforeCf);

  // Dismantle ringed campfire -> +0.25 ash, +1 stone, 0 wood
  const cfrX = 48;
  const cfrY = 46;
  const cfrIdx = cfrY * S + cfrX;
  w.struct[cfrIdx] = STRUCT.CAMPFIRE_RINGED;
  w.ash[cfrIdx] = 0;
  const woodBeforeCfr = w.wood;
  const stoneBeforeCfr = w.stone;
  assert.equal(applyTool(w, 'dismantle', cfrX, cfrY).ok, true);
  assert.equal(w.struct[cfrIdx], STRUCT.NONE);
  assert.ok(Math.abs(w.ash[cfrIdx] - 0.25) < 1e-6);
  assert.equal(w.wood, woodBeforeCfr);
  assert.equal(w.stone, stoneBeforeCfr + 1);

  // Dismantle paved tile -> +1 stone, paved[pIdx] = 0
  const stoneBeforePave = w.stone;
  assert.equal(applyTool(w, 'dismantle', px, py).ok, true);
  assert.equal(w.paved[pIdx], 0);
  assert.equal(w.stone, stoneBeforePave + 1);
  assert.ok(wearStage(w, pIdx) <= WEAR_STAGE.PATH);

  // 5. Lone bush lifts 0 moisture; networked bush in stable grove lifts a '+' cross of moisture
  const mkBushWorld = (withTrees) => {
    const bw = createWorld({ size: 64, seed: 1337 });
    const BS = bw.size;
    for (let oy = -8; oy <= 8; oy++) for (let ox = -8; ox <= 8; ox++) {
      const j = (44 + oy) * BS + 44 + ox;
      bw.mat[j] = MAT.SAND; bw.struct[j] = STRUCT.NONE; bw.flora[j] = FLORA.NONE;
      bw.water[j] = 0; bw.moisture[j] = 0; bw.veg[j] = 0; bw.fertility[j] = 0;
    }
    const bushSp = speciesByKey('arbusto');
    const bIdx = 44 * BS + 44;
    bw.flora[bIdx] = FLORA.BUSH; bw.species[bIdx] = bushSp.id; bw.plantStage[bIdx] = 1; bw.veg[bIdx] = 0.8; bw.plantHp[bIdx] = bushSp.maxHp;
    if (withTrees) {
      const tsp = speciesByKey('aroeira');
      for (const [tx, ty] of [[39, 44], [39, 40], [44, 39]]) {
        const ti = ty * BS + tx;
        bw.flora[ti] = FLORA.TREE; bw.species[ti] = tsp.id; bw.plantStage[ti] = 2; bw.veg[ti] = 0.9; bw.plantHp[ti] = tsp.maxHp;
      }
    }
    bw.weatherOverride = 'dry';
    recomputeCoverFields(bw); recomputeStats(bw);
    bw.regionAquifer.fill(80);
    for (let k = 0; k < 40; k++) stepWorld(bw, 0.25);
    return { bw, BS, bIdx };
  };
  const loneB = mkBushWorld(false);
  assert.ok(loneB.bw.moisture[loneB.bIdx + 1] < 0.05, 'Lone bush does not lift water from aquifer');
  const netB = mkBushWorld(true);
  const crossAvg = (netB.bw.moisture[netB.bIdx + 1] + netB.bw.moisture[netB.bIdx - 1] + netB.bw.moisture[netB.bIdx + netB.BS] + netB.bw.moisture[netB.bIdx - netB.BS]) / 4;
  assert.ok(crossAvg > 0.15, `Networked bush lifts '+' cross moisture (${crossAvg.toFixed(3)})`);
  const diagVal = netB.bw.moisture[netB.bIdx + netB.BS + 1];
  assert.ok(crossAvg > diagVal + 0.08, `Networked bush lift concentrates in '+' cross (${crossAvg.toFixed(3)}) vs diagonal (${diagVal.toFixed(3)})`);
});
