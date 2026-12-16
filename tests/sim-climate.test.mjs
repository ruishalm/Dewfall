/**
 * Fire, frost, wind rotation, sandstorms, and jogo vs lab pacing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWorldAtPace,
  createWorld,
  clearAllSponge,
  lifeAgeSeconds,
  fruitIntervalSeconds,
  computeDestinationBiomes,
  ecoScale,
  PACE,
  MAT,
  STRUCT,
  FLORA,
  ECOLOGY_CONFIG,
  getSoilRetention,
  recomputeCoverFields,
  recomputeStats,
  SAND_STORM_CONFIG,
  regionOf,
  speciesByKey,
  totalSeeds,
  applyTool,
  stepWorld,
  hasLivingTreeWithin,
  createSaveStore,
  CHECKPOINT_KEY
} from './helpers.mjs';
import { BIOSPHERE_ERAS, getBiosphereEra } from '../src/sim/flora.js';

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

test('14. Night frost drains exposed crops only (wild sprouts stay safe) vs campfire warmth radius (3.5) and ash aura (radius 2.2)', () => {
  const world = createWorld({ size: 32, seed: 42 });
  clearAllSponge(world);
  world.weatherOverride = 'dry';
  world.timeOfDay = 23.0; // Night frost active
  world.wood = 4;

  // Exposed wild sprout at (8, 16) is NOT drained by night frost
  const expIdx = 16 * world.size + 8;
  world.flora[expIdx] = FLORA.TREE;
  world.veg[expIdx] = 0.22;
  world.plantStage[expIdx] = 0;
  world.plantHp[expIdx] = 65;

  // Exposed crop at (8, 22) vs warmed crop at (22, 16) near campfire at (20, 16)
  const expCropIdx = 22 * world.size + 8;
  world.struct[expCropIdx] = STRUCT.CROP;
  world.crops[expCropIdx] = 0.60;
  world.moisture[expCropIdx] = 0.50;

  assert.equal(applyTool(world, 'campfire', 20, 16).ok, true);
  const warmCropIdx = 16 * world.size + 22;
  world.struct[warmCropIdx] = STRUCT.CROP;
  world.crops[warmCropIdx] = 0.60;
  world.moisture[warmCropIdx] = 0.50;
  recomputeCoverFields(world);

  for (let s = 0; s < 80; s++) {
    stepWorld(world, 0.25);
  }
  assert.equal(world.flora[expIdx], FLORA.TREE, 'Wild sprout does not freeze at night');
  assert.ok(world.crops[warmCropIdx] > world.crops[expCropIdx], 'Campfire protects nearby crop from night frost while exposed crop loses growth');

  // Campfire ash aura on sand within radius 2.2 turns -2 sand into -1 ash
  const ashNearIdx = 16 * world.size + 21;
  assert.ok(world.ash[ashNearIdx] > 0.12, `Campfire should deposit ash nearby (ash=${world.ash[ashNearIdx]})`);
  assert.equal(getSoilRetention(world, ashNearIdx), -1, 'Campfire ash aura should shift desert sand from -2 to -1');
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

test('26. 6 Biosphere Eras (10x->1x), 2.5x night clock, and desert decor gathering', () => {
  assert.equal(BIOSPHERE_ERAS.length, 6);
  assert.equal(BIOSPHERE_ERAS[0].growthMul, 10.0);
  assert.equal(BIOSPHERE_ERAS[5].growthMul, 1.0);

  const w = createWorldAtPace({ size: 24, seed: 5 });
  w.stats.greenRatio = 0.01;
  assert.equal(getBiosphereEra(w).era, 1);
  assert.equal(getBiosphereEra(w).growthMul, 10.0);
  w.stats.greenRatio = 0.50;
  assert.equal(getBiosphereEra(w).era, 6);
  assert.equal(getBiosphereEra(w).growthMul, 1.0);

  // Night clock runs at 2.5x vs day clock
  const wDay = createWorld({ size: 16, seed: 1 });
  wDay.timeOfDay = 12.0;
  stepWorld(wDay, 0.25);
  const dtDay = wDay.timeOfDay - 12.0;

  const wNight = createWorld({ size: 16, seed: 1 });
  wNight.timeOfDay = 22.0;
  stepWorld(wNight, 0.25);
  const dtNight = wNight.timeOfDay - 22.0;
  assert.ok(Math.abs(dtNight / dtDay - 2.5) < 1e-6, `expected 2.5x night clock, got ${dtNight / dtDay}`);

  // Desert decor gather: boulder (+3 stone), cactus (+2 water, +1 food), scrub (+1 firewood, +1 seed), stump (+2 firewood)
  const size = w.size;
  w.decorGather = new Uint8Array(size * size);
  const cx = 10, cy = 10;
  for (let i = 0; i < 4; i++) {
    const gx = cx + i, gy = cy;
    const idx = gy * size + gx;
    w.struct[idx] = 0; w.flora[idx] = 0; w.mat[idx] = MAT.SAND;
  }
  w.stone = 0; w.bucketWater = 2; w.food = 0; w.firewood = 0;
  const seedsBefore = totalSeeds(w);
  w.decorGather[cy * size + cx] = 1;
  w.decorGather[cy * size + cx + 1] = 2;
  w.decorGather[cy * size + cx + 2] = 3;
  w.decorGather[cy * size + cx + 3] = 4;

  assert.equal(applyTool(w, 'gather', cx, cy).ok, true);
  assert.equal(w.stone, 3);
  assert.equal(applyTool(w, 'gather', cx + 1, cy).ok, true);
  assert.equal(w.bucketWater, 4);
  assert.equal(w.food, 1);
  assert.equal(applyTool(w, 'gather', cx + 2, cy).ok, true);
  assert.equal(w.firewood, 1);
  assert.equal(totalSeeds(w), seedsBefore + 1);
  assert.equal(applyTool(w, 'gather', cx + 3, cy).ok, true);
  assert.equal(w.firewood, 3);
  assert.equal(w.decorGather[cy * size + cx], 0);
});
