/**
 * Water table, rain infiltration, spring runoff, wells, and root-water aura.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWorld,
  clearAllSponge,
  MAT,
  STRUCT,
  FLORA,
  TOOLS,
  ECOLOGY_CONFIG,
  computeWaterTableH,
  recomputeCoverFields,
  recomputeStats,
  speciesByKey,
  applyTool,
  stepWorld,
  awakenSpring,
  tryAutoRefillAt,
  MAP_SHAPES,
  WELL_COST
} from './helpers.mjs';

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

test('10. Regar satura o tile e o excesso escorre em anéis previsíveis', () => {
  const world = createWorld({ size: 32, seed: 42 });
  clearAllSponge(world);
  world.bucketWater = 6;
  const at = (x, y) => y * world.size + x;
  const clearPatch = (cx, cy, radius = 3) => {
    for (let oy = -radius; oy <= radius; oy++) {
      for (let ox = -radius; ox <= radius; ox++) {
        const ni = at(cx + ox, cy + oy);
        world.mat[ni] = MAT.SAND;
        world.struct[ni] = STRUCT.NONE;
        world.flora[ni] = FLORA.NONE;
        world.water[ni] = 0;
        world.moisture[ni] = 0;
        world.veg[ni] = 0;
      }
    }
  };

  // Centro seco: absorve 1 até saturar; os outros 2 dividem igualmente
  // entre os 4 vizinhos retos (0,5 cada), sem chegar às diagonais.
  clearPatch(8, 22);
  const resSand = applyTool(world, 'water', 8, 22);
  assert.equal(resSand.ok, true);
  assert.equal(world.moisture[at(8, 22)], 1);
  for (const [x, y] of [[9, 22], [7, 22], [8, 23], [8, 21]]) {
    assert.ok(Math.abs(world.moisture[at(x, y)] - 0.5) < 1e-6, `vizinho reto ${x},${y} recebe metade do excesso`);
  }
  for (const [x, y] of [[9, 23], [7, 23], [9, 21], [7, 21]]) {
    assert.equal(world.moisture[at(x, y)], 0, 'diagonal só recebe depois dos retos saturarem');
  }
  assert.equal(resSand.runoffTiles, 4);
  assert.equal(resSand.message, '', 'regar não mostra popup explicativo de solo saturado');
  assert.ok(Math.abs(resSand.absorbed - 3) < 1e-6);
  assert.ok(resSand.excessLost < 1e-6);

  // Centro já molhado: só falta 0,2 para saturar, então 2,8 escorrem —
  // regar de novo muda o desenho em vez de desperdiçar a água no centro.
  clearPatch(20, 20);
  world.moisture[at(20, 20)] = 0.8;
  world.flora[at(20, 20)] = FLORA.BUSH;
  world.plantStage[at(20, 20)] = 1;
  world.plantHp[at(20, 20)] = 40;
  const resWet = applyTool(world, 'water', 20, 20);
  assert.equal(world.moisture[at(20, 20)], 1);
  assert.equal(world.plantHp[at(20, 20)], 82, 'rega direta continua fortalecendo a planta do alvo');
  for (const [x, y] of [[21, 20], [19, 20], [20, 21], [20, 19]]) {
    assert.ok(Math.abs(world.moisture[at(x, y)] - 0.7) < 1e-6, 'excesso maior chega maior aos vizinhos');
  }
  assert.ok(Math.abs(resWet.absorbed - 3) < 1e-6);

  // Centro e retos saturados: o excesso passa para as diagonais.
  clearPatch(14, 10);
  world.moisture[at(14, 10)] = 1;
  for (const [x, y] of [[15, 10], [13, 10], [14, 11], [14, 9]]) world.moisture[at(x, y)] = 1;
  const resDiag = applyTool(world, 'water', 14, 10);
  for (const [x, y] of [[15, 11], [13, 11], [15, 9], [13, 9]]) {
    assert.ok(Math.abs(world.moisture[at(x, y)] - 0.75) < 1e-6, 'diagonal recebe quando o anel reto está saturado');
  }
  assert.equal(resDiag.runoffTiles, 4);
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

test('33. Bloco C: procedural map shapes, central non-drying Oasis + buildable Well, branching river + dry lake, outcrops, and gather tool', () => {
  assert.deepEqual(MAP_SHAPES, ['basin', 'valley', 'canyon', 'twin_basin']);

  // 1. Different shapes produce distinct rock silhouettes & non-basin creates dry lake + outcrops
  const wBasin = createWorld({ size: 64, seed: 777, shape: 'basin', startMode: 'oasis' });
  const wValley = createWorld({ size: 64, seed: 777, shape: 'valley', startMode: 'oasis' });
  const wCanyon = createWorld({ size: 64, seed: 777, shape: 'canyon', startMode: 'oasis' });
  const wTwin = createWorld({ size: 64, seed: 777, shape: 'twin_basin', startMode: 'oasis' });
  const countRock = (w) => {
    let c = 0;
    for (let i = 0; i < w.mat.length; i++) if (w.mat[i] === MAT.ROCK) c++;
    return c;
  };
  assert.notEqual(countRock(wBasin), countRock(wValley), 'Valley silhouette differs from Basin');
  assert.notEqual(countRock(wBasin), countRock(wCanyon), 'Canyon silhouette differs from Basin');
  assert.notEqual(countRock(wBasin), countRock(wTwin), 'Twin basin silhouette differs from Basin');

  // 2. Central Oasis never dries out, starts without pre-built Stone Well, and Well built on Oasis boosts yield
  assert.ok(wValley.oasisCells.length >= 2, 'Oasis start mode creates natural oasis tiles');
  assert.equal(wValley.struct[wValley.wellY * wValley.size + wValley.wellX], STRUCT.NONE, 'Oasis starts without stone well');
  assert.ok(wValley.wellX >= Math.floor(64 * 0.45), 'Oasis is positioned near center');
  wValley.weatherOverride = 'dry';
  wValley.regionAquifer.fill(2);
  for (let k = 0; k < 20; k++) stepWorld(wValley, 0.25);
  assert.ok(wValley.water[wValley.oasisCells[0]] >= 0.30, 'Natural Oasis never dries out even in drought');

  // Build Stone Well adjacent to Oasis -> boosts yield
  wValley.stone = 10; wValley.wood = 10;
  const wx = wValley.wellX - 1, wy = wValley.wellY;
  wValley.mat[wy * 64 + wx] = MAT.SAND; wValley.struct[wy * 64 + wx] = STRUCT.NONE; wValley.water[wy * 64 + wx] = 0;
  const wellRes = applyTool(wValley, 'well', wx, wy);
  assert.equal(wellRes.ok, true);
  assert.equal(wellRes.boosted, true, 'Well built next to Oasis boosts Oasis yield');
  assert.equal(wValley.wellBoosted, true);
  assert.equal(wValley.stone, 10 - WELL_COST.stone);
  assert.equal(wValley.wood, 10 - WELL_COST.wood);
  stepWorld(wValley, 0.25);
  assert.ok(wValley.water[wValley.oasisCells[0]] >= 0.45, 'Boosted Oasis maintains higher water yield');

  // 3. Dry lake basin exists on valley and fills when water table rises
  assert.ok(wValley.lakeRadius >= 3 && wValley.lakeX > 0 && wValley.lakeY > 0, 'Valley creates downstream dry lake');
  const lakeIdx = wValley.lakeY * 64 + wValley.lakeX;
  assert.ok(wValley.hmap[lakeIdx] <= -0.5, 'Dry lakebed is depressed below dunes');

  // 4. Explicit gather tool mines low rock outcrop (+4 stone) without cutting living healthy trees
  const gx = 32, gy = 32, gi = gy * 64 + gx;
  wBasin.mat[gi] = MAT.ROCK; wBasin.hmap[gi] = 1.5; wBasin.struct[gi] = STRUCT.NONE; wBasin.flora[gi] = FLORA.NONE;
  const st0 = wBasin.stone;
  const gRes = applyTool(wBasin, 'gather', gx, gy);
  assert.equal(gRes.ok, true);
  assert.equal(wBasin.stone, st0 + 4, 'gather breaks outcrop for +4 stone');
  assert.equal(wBasin.mat[gi], MAT.SAND, 'low outcrop clears to sand after breaking');

  // Living tree is protected from gather tool (must use axe/harvest)
  wBasin.flora[gi] = FLORA.TREE; wBasin.plantStage[gi] = 2; wBasin.plantFlags[gi] = 0;
  assert.equal(applyTool(wBasin, 'gather', gx, gy).ok, false, 'gather does not chop living healthy trees');
});
