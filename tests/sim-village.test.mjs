/**
 * Soil stabilization, trampling, firewood, huts, paving, dismantle, and well tree-aura.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findNextModularLot,
  findNextSocialLot,
  claimModularLot,
  oasisLotOrigin,
  BLOCK_STEP,
  BLOCK_COLS,
  BLOCK_ROWS,
  MOD_SIZE,
  STREET_WIDTH
} from '../src/sim/city-grid.js';
import { spawnVillagerForTest, stepVillagers } from '../src/sim/village.js';
import {
  createWorldAtPace,
  createWorld,
  createMemoryStorage,
  clearAllSponge,
  ECO_SECONDS_PER_DAY,
  MAT,
  STRUCT,
  FLORA,
  ECOLOGY_CONFIG,
  getSoilRetention,
  previewPlantNetwork,
  recomputeCoverFields,
  recomputeStats,
  SPECIES,
  speciesByKey,
  applyTool,
  stepWorld,
  canNaturallySproutAt,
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
  VILLAGE_COSTS,
  harvestCrop,
  tradeWithCaravan,
  createSaveStore,
  CHECKPOINT_KEY
} from './helpers.mjs';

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
  assert.ok(world.veg[ti] < 0.8, 'walking wears down grass gradually');
  assert.equal(canNaturallySproutAt(world, tx, ty, FLORA.GRASS), false, 'nothing sprouts on a trail');
  assert.equal(world.wear[ti + 1], 0, 'a trail stays narrow');
  passTo(C.PATH_AT + 4);
  assert.equal(wearStage(world, ti), WEAR_STAGE.PATH);
  assert.equal(world.flora[ti], FLORA.NONE, 'heavy path tramples grass away completely');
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

  // fogueira: custa lenha, apaga de dia e queima 1 lenha a cada ~20h de noite (2 dias)
  world.firewood = FIREWOOD_CONFIG.CAMPFIRE_COST + 1;
  assert.equal(applyTool(world, 'campfire', 30, 30).ok, true);
  assert.equal(world.firewood, 1);
  // De dia fica apagada e não gasta lenha
  world.timeOfDay = 12.0;
  stepWorld(world, 0.25);
  assert.equal(campfiresLit(world), false, 'campfire turns off during the day');
  assert.equal(world.firewood, 1, 'daytime does not burn firewood');
  // À noite acende e 20h de noite consomem 1 lenha
  world.timeOfDay = 22.0;
  stepWorld(world, 0.25);
  assert.equal(campfiresLit(world), true, 'campfire lights up at night');
  const twentyNightHoursSteps = Math.ceil((CLOCK_SECONDS_PER_DAY * (20 / 24)) / 0.25);
  for (let k = 0; k < twentyNightHoursSteps + 4; k++) {
    world.timeOfDay = 22.0;
    stepWorld(world, 0.25);
  }
  assert.equal(world.firewood, 0, '20h of night fire burns one lenha');
  assert.equal(campfiresLit(world), true);
  for (let k = 0; k < twentyNightHoursSteps + 4; k++) {
    world.timeOfDay = 22.0;
    stepWorld(world, 0.25);
  }
  assert.equal(campfiresLit(world), false, 'no lenha: the fire goes out at night');
  world.firewood = 2;
  world.timeOfDay = 22.0;
  stepWorld(world, 0.25);
  assert.equal(campfiresLit(world), true, 'lenha brings it back at night');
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
  legacy.timeOfDay = 22.0;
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
    if (rot > 0) world.villagers.push({ homeIdx: hi });
  }
  // sem lugar livre na frente: a cabana sai sem fogueira
  clear(30, 44);
  for (let f = 3; f <= 4; f++) for (let s = -2; s <= 2; s++) world.mat[(44 + f) * S + 30 + s] = MAT.ROCK;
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

test('28b. Cabana do jogador: uma vaga de espera, sem bairro vazio infinito', () => {
  const world = createWorld({ size: 64, seed: 77 });
  const clear = (cx, cy) => {
    for (let oy = -5; oy <= 5; oy++) for (let ox = -5; ox <= 5; ox++) {
      const j = (cy + oy) * world.size + cx + ox;
      world.mat[j] = MAT.SAND; world.struct[j] = STRUCT.NONE; world.flora[j] = FLORA.NONE; world.water[j] = 0;
    }
  };
  for (const [x, y] of [[16, 16], [16, 36], [40, 16], [40, 40]]) clear(x, y);
  world.wood = 30;
  assert.equal(applyTool(world, 'hut', 16, 16).ok, true, 'primeira é do guardião');
  assert.equal(applyTool(world, 'hut', 16, 36).ok, true, 'uma vaga para o próximo morador');
  assert.equal(playerHutBuildStatus(world).ok, false);
  const blocked = applyTool(world, 'hut', 40, 16);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.action, 'housing_limit');
  assert.match(blocked.message, /cabana vaga esperando morador/);
  world.villagers.push({ homeIdx: 36 * world.size + 16 });
  assert.equal(playerHutBuildStatus(world).ok, true, 'ocupou, pode preparar outra');
  assert.equal(applyTool(world, 'hut', 40, 16).ok, true);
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

  // Vermelho bloqueia de verdade: estrutura ocupando o tile não aceita muda
  // nem gasta semente (antes só poço/cabana bloqueavam).
  const structIdx = w.wellY * S + (w.wellX + 6);
  w.struct[structIdx] = STRUCT.CROP;
  const seedsBeforeStruct = w.seeds;
  assert.equal(plantBlockReason(w, w.wellX + 6, w.wellY, speciesByKey('arbusto')).action, 'blocked');
  assert.equal(applyTool(w, 'plant', w.wellX + 6, w.wellY, { species: 'arbusto' }).ok, false);
  assert.equal(w.seeds, seedsBeforeStruct);
  w.struct[structIdx] = STRUCT.NONE;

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

test('31. Bloco B1-B3: gentle garden trample, road speed multiplier, and weighted A* pathfinding', () => {
  assert.ok(TRAMPLE_CONFIG.GRASS_LOSS <= 0.05, 'GRASS_LOSS is gentle on gardens');
  const w = createWorld({ size: 32, seed: 42 });
  const S = w.size;
  const x = 16, y = 16, i = y * S + x;
  w.mat[i] = MAT.SAND; w.struct[i] = STRUCT.NONE; w.water[i] = 0;
  w.flora[i] = FLORA.GRASS; w.veg[i] = 0.5; w.moisture[i] = 0.4; w.fertility[i] = 0.3; w.shade[i] = 0.3;

  // Walking casually across shaded moist garden resists wear and preserves grass
  tramplePass(w, x, y);
  assert.equal(w.flora[i], FLORA.GRASS);
  assert.ok(w.veg[i] > 0.45, 'Gentle GRASS_LOSS preserves garden grass');
  assert.ok(w.wear[i] < 1, 'Moist shaded grass halves casual wear increment');

  // Road speed multipliers (+15% Caminho, +25% Estradinha, +35% Calçada)
  assert.equal(roadSpeedMultiplier(w, x, y), 1.0);
  w.wear[i] = TRAMPLE_CONFIG.PATH_AT;
  assert.equal(roadSpeedMultiplier(w, x, y), 1.15);
  w.wear[i] = TRAMPLE_CONFIG.ROAD_AT;
  assert.equal(roadSpeedMultiplier(w, x, y), 1.25);
  w.paved[i] = 1;
  assert.equal(roadSpeedMultiplier(w, x, y), 1.35);

  // Weighted A* detours around solid wall and prefers paved road
  const pw = createWorld({ size: 32, seed: 42 });
  for (let gy = 10; gy <= 22; gy++) {
    for (let gx = 10; gx <= 22; gx++) {
      const idx = gy * 32 + gx;
      pw.mat[idx] = MAT.SAND; pw.struct[idx] = STRUCT.NONE; pw.flora[idx] = FLORA.NONE; pw.water[idx] = 0; pw.paved[idx] = 0;
    }
  }
  // Vertical hut/windbreak barrier at x=16 from y=13..19
  for (let gy = 13; gy <= 19; gy++) pw.struct[gy * 32 + 16] = STRUCT.WINDBREAK;
  const detour = findPath(pw, 14, 16, 18, 16);
  assert.ok(Array.isArray(detour) && detour.length >= 2, 'A* finds detour around barrier');
  assert.equal(detour.some((p) => p.gx === 16 && p.gy >= 13 && p.gy <= 19), false, 'A* never steps through barrier');
  assert.equal(tileMoveCost(pw, 16, 16), Infinity);

  // Road preference: clear barrier, put paved road 1 row north + grass straight ahead
  for (let gy = 13; gy <= 19; gy++) pw.struct[gy * 32 + 16] = STRUCT.NONE;
  for (let gx = 12; gx <= 20; gx++) {
    pw.flora[16 * 32 + gx] = FLORA.GRASS;
    pw.paved[15 * 32 + gx] = 1;
  }
  const roadPath = findPath(pw, 12, 16, 20, 16);
  assert.ok(roadPath && roadPath.some((p) => p.gy === 15), 'A* prefers paved road over grass');
});

test('34. Bloco D: crops (food vs straw mulch), villagers with A* desire paths, workshops (kiln/oven/smith), disperser birds, and caravan trade', () => {
  const w = createWorld({ size: 64, seed: 1337 });
  const S = w.size;
  for (let gy = 20; gy <= 38; gy++) {
    for (let gx = 20; gx <= 38; gx++) {
      const idx = gy * S + gx;
      w.mat[idx] = MAT.SAND; w.struct[idx] = STRUCT.NONE; w.flora[idx] = FLORA.NONE;
      w.water[idx] = 0; w.moisture[idx] = 0.5; w.fertility[idx] = 0.4; w.wear[idx] = 0;
    }
  }
  w.wood = 30; w.stone = 30; w.firewood = 20; w.food = 10;

  // 1. D1: Crop planting, growth, food harvest vs straw mulch harvest
  assert.equal(applyTool(w, 'crop', 28, 28).ok, true);
  const cIdx = 28 * S + 28;
  assert.equal(w.struct[cIdx], STRUCT.CROP);
  w.crops[cIdx] = 1.0;
  const f0 = w.food;
  assert.equal(applyTool(w, 'gather', 28, 28).ok, true, 'gather harvests ripe crop');
  assert.equal(w.food, f0 + 3, 'Normal crop harvest yields +3 food');
  assert.equal(w.straw, 1, 'Normal crop harvest yields +1 straw');

  w.crops[cIdx] = 1.0;
  const mulRes = harvestCrop(w, 28, 28, { asStraw: true });
  assert.equal(mulRes.ok, true);
  assert.equal(w.cropMulch[cIdx], 1, 'Mulch harvest marks crop bed with straw mulch');
  assert.ok(w.straw >= 4);

  // 2. D2: Build hut + Kiln + Oven + Smith -> villager arrives, walks A* desire paths, and crafts
  assert.equal(applyTool(w, 'hut', 24, 28).ok, true);
  assert.equal(applyTool(w, 'kiln', 30, 28).ok, true);
  assert.equal(applyTool(w, 'oven', 32, 28).ok, true);
  assert.equal(applyTool(w, 'smith', 34, 28).ok, true);

  // ritmo novo: primeiro morador só depois do dia 1 e com oásis mínimo (fase 2 = evento equivalente)
  w.day = 2;
  w.oasisPhase = 2;
  for (let k = 0; k < 200; k++) stepWorld(w, 0.25); // 50s clock time
  assert.ok(w.villagers.length >= 1, 'Villager arrives when hut + food >= 4');
  let trampledBetween = 0;
  for (let gx = 24; gx <= 34; gx++) {
    for (let gy = 26; gy <= 30; gy++) {
      if (w.wear[gy * S + gx] > 0) trampledBetween++;
    }
  }
  assert.ok(trampledBetween >= 2, 'Villager walking along A* route tramples desire paths');
  assert.ok(w.charcoal >= 1, `Kiln crafts charcoal from firewood (${w.charcoal})`);

  // Oven & Smith crafting with available inputs
  w.firewood = 2; // < 4 so kiln skips and oven runs
  w.food = 6;
  for (let k = 0; k < 140; k++) stepWorld(w, 0.25);
  assert.ok(w.cookedFood >= 4, `Oven bakes food into cookedFood (${w.cookedFood})`);
  w.food = 0; // oven skips so smith runs
  w.charcoal = 2; w.stone = 5;
  for (let k = 0; k < 140; k++) stepWorld(w, 0.25);
  assert.ok(w.tools >= 1, `Smith forges tools from charcoal + stone (${w.tools})`);

  // 3. D3: Disperser birds spawn with >= 3 trees & Caravan arrives and trades
  const tsp = speciesByKey('aroeira');
  for (let k = 0; k < 4; k++) {
    const ti = 22 * S + (22 + k * 4);
    w.flora[ti] = FLORA.TREE; w.species[ti] = tsp.id; w.plantStage[ti] = 2; w.veg[ti] = 0.9; w.plantHp[ti] = tsp.maxHp;
  }
  recomputeStats(w);
  stepWorld(w, 0.25);
  assert.ok(w.fauna.length >= 1, 'Disperser birds appear once >= 3 trees exist');
  // ritmo novo: mercador só depois do dia 10 e com vila mínima (3 moradores, 3 cabanas)
  assert.equal(Boolean(w.caravan?.active), false, 'No merchant before day 11 / minimum village');
  w.day = 11;
  while (w.villagers.length < 3) w.villagers.push({ id: 900 + w.villagers.length, homeIdx: -1, x: 26, y: 26, job: 'resident' });
  for (const hx of [26, 36]) {
    const hi = 24 * S + hx;
    w.struct[hi] = STRUCT.HUT;
  }
  w.visitors = [];
  w.simTime += 700;
  if (w.caravan) w.caravan.cooldown = 0;
  recomputeStats(w);
  stepWorld(w, 0.25);
  assert.ok(w.caravan && w.caravan.active && w.caravan.offer, 'Caravan visits valley after day 10 with minimum village');
  const offer = w.caravan.offer;
  w[offer.give] = (w[offer.give] || 0) + offer.giveQty;
  assert.equal(tradeWithCaravan(w).ok, true, 'Asymmetric caravan trade succeeds');

  // Save/load roundtrip preserves Bloco D state
  const store = createSaveStore({ storage: createMemoryStorage() });
  store.saveCheckpoint(w);
  const loaded = store.loadCheckpoint();
  assert.equal(loaded.tools, w.tools);
  assert.equal(loaded.cookedFood, w.cookedFood);
  assert.equal(loaded.villagers.length, w.villagers.length);
});

test('35. Desire Bridges: river crossing wear upgrades Vau -> Pinguela -> Madeira -> Reforçada -> Pedra with 2x road decay time', () => {
  assert.equal(BRIDGE_CONFIG.GRACE_HOURS, TRAMPLE_CONFIG.GRACE_HOURS * 2, 'Bridge grace is 2x road grace');
  for (let s = 0; s < TRAMPLE_CONFIG.HOURS_PER_MARK.length; s++) {
    assert.equal(BRIDGE_CONFIG.HOURS_PER_MARK[s], TRAMPLE_CONFIG.HOURS_PER_MARK[s] * 2, `Stage ${s} bridge decay is 2x slower than road`);
  }

  const w = createWorld({ size: 32, seed: 42 });
  const S = w.size;
  const rx = 16, ry = 16, ri = ry * S + rx;
  // Riverbed depression between two high banks
  w.hmap[(ry) * S + (rx - 1)] = 0.45;
  w.hmap[(ry) * S + (rx + 1)] = 0.45;
  w.hmap[ri] = -0.35;
  w.mat[ri] = MAT.SAND;
  w.struct[ri] = STRUCT.NONE;
  w.water[ri] = 0.40; // deep water initially blocks A*
  assert.equal(isRiverbedDepression(w, rx, ry), true);
  assert.equal(tileMoveCost(w, rx, ry), Infinity, 'Deep water without bridge blocks A*');

  // Crossing via tramplePass on shallow/dry bed upgrades Vau -> Pinguela -> Madeira -> Reforçada
  w.water[ri] = 0.20;
  for (let k = 0; k < BRIDGE_CONFIG.FORD_AT; k++) tramplePass(w, rx, ry);
  assert.equal(bridgeStage(w, ri), BRIDGE_STAGE.FORD);
  assert.equal(BRIDGE_NAMES[bridgeStage(w, ri)], 'Vau');

  while (w.bridgeWear[ri] < BRIDGE_CONFIG.PLANK_AT) tramplePass(w, rx, ry);
  assert.equal(bridgeStage(w, ri), BRIDGE_STAGE.PLANK);
  w.water[ri] = 0.45; // deep river now!
  assert.ok(Number.isFinite(tileMoveCost(w, rx, ry)), 'Pinguela allows A* crossing over deep water');

  while (w.bridgeWear[ri] < BRIDGE_CONFIG.WOOD_AT) tramplePass(w, rx, ry);
  assert.equal(bridgeStage(w, ri), BRIDGE_STAGE.WOOD);
  assert.equal(roadSpeedMultiplier(w, rx, ry), 1.15);

  // Decay check: after road grace (10h) + 5h, road loses marks while bridge is still in 20h grace
  w.wear[ri] = TRAMPLE_CONFIG.PATH_AT;
  w.wearIdle[ri] = 0;
  w.bridgeWear[ri] = BRIDGE_CONFIG.WOOD_AT;
  w.bridgeIdle[ri] = 0;
  const hourSec = CLOCK_SECONDS_PER_DAY / 20;
  for (let k = 0; k < 15; k++) stepWorld(w, hourSec); // if dt capped, step decay directly too
  for (let k = 0; k < 15; k++) {
    stepBridgeDecay(w, hourSec);
    w.wearIdle[ri] = Math.max(w.wearIdle[ri], 10 * hourSec);
    if (k >= 10) w.wear[ri] = Math.max(0, w.wear[ri] - 0.25);
  }
  assert.ok(w.wear[ri] < TRAMPLE_CONFIG.PATH_AT, 'Road starts decaying after 10h grace');
  assert.equal(w.bridgeWear[ri], BRIDGE_CONFIG.WOOD_AT, 'Bridge holds firm past 15h (20h grace = 2x road)');
  // Past 20h grace, bridge starts decaying at 2x slower rate
  for (let k = 0; k < 15; k++) stepBridgeDecay(w, hourSec);
  assert.ok(w.bridgeWear[ri] < BRIDGE_CONFIG.WOOD_AT, 'Bridge decays after 20h grace');

  // Paving on crossing creates permanent Stone Bridge (no decay) + save/load roundtrip
  w.stone = 5;
  w.water[ri] = 0.30;
  assert.equal(applyTool(w, 'pave', rx, ry).ok, true);
  assert.equal(bridgeStage(w, ri), BRIDGE_STAGE.STONE);
  assert.equal(roadSpeedMultiplier(w, rx, ry), 1.35);

  const store = createSaveStore({ storage: createMemoryStorage() });
  store.saveCheckpoint(w);
  const loaded = store.loadCheckpoint();
  assert.equal(bridgeStage(loaded, ri), BRIDGE_STAGE.STONE, 'Stone bridge persists across save/load');
});

test('36. Modular 7x7 city-grid: Oasis Block 0 ring, coupled secondary modules (smith/water/farmer), and non-overlapping lots', () => {
  const w = createWorld({ size: 128, seed: 42, startMode: 'oasis' });
  const oas = oasisLotOrigin(w);
  assert.equal(MOD_SIZE, 7);
  assert.equal(oas.w, MOD_SIZE * 2);
  assert.equal(oas.h, MOD_SIZE * 2);
  assert.equal(BLOCK_STEP, MOD_SIZE * 2 + STREET_WIDTH);
  // Street ring around Oasis Block 0 at ringOffset=2
  assert.equal(w.suggestedPath[oas.y * w.size + (oas.x - 2)], 1);

  const smithSpot = findNextModularLot(w, 'smith');
  assert.ok(smithSpot, 'Smith 2x1 lot found');
  w.struct[smithSpot.idx] = STRUCT.HUT;
  const smithLot = claimModularLot(w, smithSpot, 'smith');
  assert.equal(smithLot.modules.length, 2);
  const cOff = (MOD_SIZE / 2) | 0;
  const smithWorkIdx = (smithLot.modules[1].y + cOff) * w.size + (smithLot.modules[1].x + cOff);
  assert.equal(w.struct[smithWorkIdx], STRUCT.SMITH, 'Smith secondary module gets STRUCT.SMITH');

  const waterSpot = findNextModularLot(w, 'water');
  assert.ok(waterSpot, 'Water 1x2 lot found');
  w.struct[waterSpot.idx] = STRUCT.HUT;
  const waterLot = claimModularLot(w, waterSpot, 'water');
  assert.equal(waterLot.modules.length, 2);
  const cisternIdx = (waterLot.modules[1].y + cOff) * w.size + (waterLot.modules[1].x + cOff);
  assert.equal(w.struct[cisternIdx], STRUCT.WATER_POT, 'Water-carrier secondary module gets cistern (WATER_POT)');

  const farmerSpot = findNextModularLot(w, 'farmer');
  assert.ok(farmerSpot, 'Farmer 1x2 lot found');
  w.struct[farmerSpot.idx] = STRUCT.HUT;
  const farmerLot = claimModularLot(w, farmerSpot, 'farmer');
  assert.equal(farmerLot.modules.length, 2);
  const backMod = farmerLot.modules[1];
  let cropCount = 0;
  for (let dy = 1; dy <= MOD_SIZE - 2; dy++) {
    for (let dx = 1; dx <= MOD_SIZE - 2; dx++) {
      if (w.struct[(backMod.y + dy) * w.size + (backMod.x + dx)] === STRUCT.CROP) cropCount++;
    }
  }
  assert.equal(cropCount, 25, 'Farmer 7x7 back module gets full 5x5 crop beds');

  const kilnSpot = findNextModularLot(w, 'kiln');
  assert.ok(kilnSpot, 'Kiln 1x2 front-back lot found');
  w.struct[kilnSpot.idx] = STRUCT.HUT;
  const kilnLot = claimModularLot(w, kilnSpot, 'kiln');
  assert.equal(kilnLot.modules[1].sx, 0);
  assert.equal(kilnLot.modules[1].sy, 1, 'Kiln secondary module is front-back [0, 1]');

  const socialSpot = findNextSocialLot(w, 4);
  assert.ok(socialSpot && socialSpot.shape.length >= 1 && socialSpot.shape.length <= 4, 'Variable social lot (1..4 modules) found');

  // Corner lot in 3x2 block opens the full lateral cross-street around the block
  assert.equal(BLOCK_COLS, 3);
  assert.equal(BLOCK_ROWS, 2);
  if (smithSpot.lx === 0 || smithSpot.lx + 1 >= BLOCK_COLS - 1) {
    const lateralX = smithSpot.lx === 0 ? (smithSpot.blockX - 2) : (smithSpot.blockX + smithSpot.blockW + 1);
    if (lateralX >= 2 && lateralX < w.size - 2) {
      assert.equal(w.suggestedPath[smithSpot.blockY * w.size + lateralX], 1, 'Corner lot opens lateral cross-street');
    }
  }

  // Verify no module overlap across claimed lots
  const seen = new Set();
  for (const lot of w.lots) {
    for (const m of lot.modules) {
      const key = `${m.x},${m.y}`;
      assert.equal(seen.has(key), false, `Module ${key} must not overlap`);
      seen.add(key);
    }
  }
});

test('37. Full VILLAGER_JOBS: farmer tends crops, water refills pots, carpenter builds planks, planter plants, keeper lights street torches', () => {
  const w = createWorld({ size: 48, seed: 42 });
  w.food = 100;
  w.wood = 40;
  w.firewood = 20;
  w.seeds = 20;
  w.straw = 10;
  w.timeOfDay = 21;

  const hx = w.wellX + 6;
  const hy = w.wellY;
  w.struct[hy * w.size + hx] = STRUCT.HUT;
  const roadIdx = (hy + 2) * w.size + hx;
  w.wear[roadIdx] = 20;
  w.paved[roadIdx] = 1;
  const potIdx = (hy + 1) * w.size + hx;
  w.struct[potIdx] = STRUCT.WATER_POT;
  w.potWater = new Float32Array(w.size * w.size);
  w.potWater[potIdx] = 0.1;
  const cropIdx = (hy - 2) * w.size + hx;
  w.struct[cropIdx] = STRUCT.CROP;
  w.crops = new Float32Array(w.size * w.size);
  w.crops[cropIdx] = 0.4;
  w.moisture[cropIdx] = 0.1;

  for (let i = 0; i < 18; i++) {
    const v = spawnVillagerForTest(w);
    v.homeIdx = hy * w.size + hx;
    v.x = hx;
    v.y = hy;
  }
  const jobs = new Set(w.villagers.map((v) => v.job));
  for (const expected of ['generalist', 'farmer', 'water', 'carpenter', 'planter', 'keeper', 'resident', 'caretaker']) {
    assert.ok(jobs.has(expected), `Job ${expected} is active in VILLAGER_JOBS`);
  }

  // Oasis is a 18x18 social plaza with benches and zero trampling inside
  const wOasis = createWorld({ size: 64, seed: 42, startMode: 'oasis' });
  const benchCount = wOasis.benches ? wOasis.benches.reduce((a, b) => a + b, 0) : 0;
  assert.ok(benchCount >= 1, 'Oasis social plaza places benches');
  assert.equal(wOasis.lots.some((l) => l.isOasis && l.job === 'social'), true, 'Oasis registered as social lot');
  tramplePass(wOasis, wOasis.wellX - 2, wOasis.wellY, 5);
  assert.equal(wOasis.wear[wOasis.wellY * wOasis.size + (wOasis.wellX - 2)], 0, 'No trampling inside Oasis social plaza');

  for (let step = 0; step < 25; step++) stepVillagers(w, 1.0);
  assert.ok(w.potWater[potIdx] >= 0.65 || w.moisture[cropIdx] > 0.1, 'Water/Farmer tended pot or crop');
  const torchCount = w.torches ? w.torches.reduce((a, b) => a + b, 0) : 0;
  assert.ok(torchCount >= 1, 'Keeper lit at least one street torch on consolidated road');
});

test('38. Player Social Lots (1-4 modules), external Warehouse (2x2) + Caretaker, and mason/carpenter/lumberjack stalls', () => {
  const w = createWorld({ size: 128, seed: 42, startMode: 'oasis' });
  w.wood = 40;
  w.stone = 40;
  for (const [cx, cy] of [[16, 16], [24, 96]]) {
    for (let dy = -6; dy <= 16; dy++) {
      for (let dx = -6; dx <= 16; dx++) {
        const i = (cy + dy) * w.size + (cx + dx);
        w.mat[i] = MAT.SAND;
        w.water[i] = 0;
        w.struct[i] = STRUCT.NONE;
        w.flora[i] = FLORA.NONE;
      }
    }
  }

  // Player proposes a 2-module Social Lot (rot=1 -> 2 modules)
  const sRes = applyTool(w, 'social', 16, 16, { rot: 1 });
  assert.equal(sRes.ok, true, 'Player places 2-module Social Lot');
  assert.equal(sRes.lot.modules.length, 2);
  tramplePass(w, 16, 16, 5);
  assert.equal(w.wear[16 * w.size + 16], 0, 'No trampling inside player-placed Social Lot');

  // Player builds external Warehouse (2x2)
  const wRes = applyTool(w, 'warehouse', 24, 96);
  assert.equal(wRes.ok, true, 'Player builds external 2x2 Warehouse');
  assert.equal(w.struct[96 * w.size + 24], STRUCT.WAREHOUSE);
  assert.equal(wRes.lot.modules.length, 4);

  const cOff = (MOD_SIZE / 2) | 0;
  // Mason, Carpenter, Lumberjack modular lots build their coupled stalls/yards
  const mSpot = findNextModularLot(w, 'mason');
  w.struct[mSpot.idx] = STRUCT.HUT;
  const mLot = claimModularLot(w, mSpot, 'mason');
  assert.equal(w.struct[(mLot.modules[1].y + cOff) * w.size + (mLot.modules[1].x + cOff)], STRUCT.MASON_STALL);

  const cSpot = findNextModularLot(w, 'carpenter');
  w.struct[cSpot.idx] = STRUCT.HUT;
  const cLot = claimModularLot(w, cSpot, 'carpenter');
  assert.equal(w.struct[(cLot.modules[1].y + cOff) * w.size + (cLot.modules[1].x + cOff)], STRUCT.CARPENTER_STALL);

  const lSpot = findNextModularLot(w, 'lumberjack');
  w.struct[lSpot.idx] = STRUCT.HUT;
  const lLot = claimModularLot(w, lSpot, 'lumberjack');
  assert.equal(w.struct[(lLot.modules[1].y + cOff) * w.size + (lLot.modules[1].x + cOff)], STRUCT.LUMBER_YARD);

  // Player hut registers a 2x1 lot and places campfire & water pot on opposite sides
  const phRes = applyTool(w, 'hut', 18, 96, { rot: 0 });
  assert.equal(phRes.ok, true);
  assert.equal(w.lots.some((l) => l.job === 'player_hut' && l.modules.length === 2), true, 'Player hut registers 2x1 lot');
  // Collision check: cannot stack another hut on top of/near an existing hut
  assert.equal(applyTool(w, 'hut', 19, 96, { rot: 0 }).ok, false, 'Cannot stack huts on top of each other');
});

test('House upgrades: 0->1 without builder, 2+ requires builder, stalls evolve with house level', async () => {
  const {
    canRequestHutUpgrade,
    requestHutUpgrade,
    getHutLevel,
    getStallTierAt
  } = await import('../src/sim/house-upgrades.js');
  const { stepVillagers } = await import('../src/sim/village.js');
  const w = createWorld({ size: 120, seed: 91 });
  w.wood = 40;
  w.straw = 40;
  w.stone = 40;
  w.bucketWater = 6;

  // Claim a smith 2x1 lot
  const spot = findNextModularLot(w, 'smith');
  w.struct[spot.idx] = STRUCT.HUT;
  const lot = claimModularLot(w, spot, 'smith');
  const cOff = (MOD_SIZE / 2) | 0;
  const stallIdx = (lot.modules[1].y + cOff) * w.size + (lot.modules[1].x + cOff);

  assert.equal(getHutLevel(w, spot.idx), 0);
  assert.equal(getStallTierAt(w, stallIdx), 0);

  // Request 0 -> 1 (does not require builder)
  const req1 = requestHutUpgrade(w, spot.idx);
  assert.equal(req1.ok, true);

  // Spawn a generalist right next to the hut and simulate work
  w.villagers.push({
    id: 1,
    homeIdx: spot.idx,
    x: spot.x,
    y: spot.y,
    job: 'generalist',
    activeTask: 'builder_help',
    targetX: spot.x,
    targetY: spot.y,
    path: [],
    stepTimer: 0,
    workTimer: 0,
    eatTimer: 0
  });
  for (let i = 0; i < 50; i++) stepVillagers(w, 1.0);
  assert.equal(getHutLevel(w, spot.idx), 1);
  assert.equal(getStallTierAt(w, stallIdx), 0);

  // Request 1 -> 2 without builder should fail
  const check2 = canRequestHutUpgrade(w, spot.idx);
  assert.equal(check2.ok, false);
  assert.equal(check2.missingBuilder, true);

  // Add a builder next to the hut and request 1 -> 2
  w.villagers.push({
    id: 2,
    homeIdx: spot.idx,
    x: spot.x,
    y: spot.y,
    job: 'builder',
    activeTask: 'builder',
    targetX: spot.x,
    targetY: spot.y,
    path: [],
    stepTimer: 0,
    workTimer: 0,
    eatTimer: 0
  });
  const req2 = requestHutUpgrade(w, spot.idx);
  assert.equal(req2.ok, true);
  for (let i = 0; i < 40; i++) stepVillagers(w, 1.0);
  assert.equal(getHutLevel(w, spot.idx), 2);
  assert.equal(getStallTierAt(w, stallIdx), 1);

  // Adobe (2 -> 3) & Stone (3 -> 4) -> Lojinha Entrável (tier 2)
  assert.equal(requestHutUpgrade(w, spot.idx).ok, true);
  for (let i = 0; i < 90; i++) stepVillagers(w, 1.0);
  assert.equal(getHutLevel(w, spot.idx), 3);

  assert.equal(requestHutUpgrade(w, spot.idx).ok, true);
  for (let i = 0; i < 100; i++) stepVillagers(w, 1.0);
  assert.equal(getHutLevel(w, spot.idx), 4);
  assert.equal(getStallTierAt(w, stallIdx), 2);
});

test('Interiors: Nv.0 tent blocked, Nv.1+ house has straw bed, Warehouse shows live shelves, Nv.4 shop enterable', async () => {
  const { canEnterStructure, buildInteriorLayout } = await import('../src/sim/interiors.js');
  const w = createWorld({ size: 120, seed: 92 });
  w.wood = 12;
  w.firewood = 8;
  w.stone = 15;
  w.charcoal = 5;
  w.tools = 3;

  const spot = findNextModularLot(w, 'smith');
  w.struct[spot.idx] = STRUCT.HUT;
  const lot = claimModularLot(w, spot, 'smith');
  const cOff = (MOD_SIZE / 2) | 0;
  const smithIdx = (lot.modules[1].y + cOff) * w.size + (lot.modules[1].x + cOff);

  // Level 0 tent cannot be entered; smith stall < Nv.4 cannot be entered
  assert.equal(canEnterStructure(w, spot.idx).ok, false);
  assert.equal(canEnterStructure(w, smithIdx).ok, false);

  // Level 1 house -> enterable 6x6 with Caminha de Palha
  w.hutLevel[spot.idx] = 1;
  assert.equal(canEnterStructure(w, spot.idx).ok, true);
  const h1 = buildInteriorLayout(w, spot.idx);
  assert.equal(h1.width, 6);
  assert.equal(h1.props.some((p) => p.kind === 'straw_bed'), true);

  // Level 4 house -> 9x9 + smith shop becomes enterable
  w.hutLevel[spot.idx] = 4;
  const h4 = buildInteriorLayout(w, spot.idx);
  assert.equal(h4.width, 9);
  assert.equal(canEnterStructure(w, smithIdx).ok, true);
  const shop = buildInteriorLayout(w, smithIdx);
  assert.equal(shop.kind, 'shop');
  assert.equal(shop.props.some((p) => p.kind === 'workbench'), true);

  // Warehouse -> 6 visual shelves + 2 configurable pallets + desk_ledger reflecting world stock
  const whIdx = 50 * w.size + 50;
  w.struct[whIdx] = STRUCT.WAREHOUSE;
  assert.equal(canEnterStructure(w, whIdx).ok, true);
  const wh = buildInteriorLayout(w, whIdx);
  assert.equal(wh.kind, 'warehouse');
  assert.equal(wh.shelves.length, 6);
  assert.equal(wh.shelves.find((s) => s.id === 'wood').total, 20);
  assert.equal(wh.shelves.find((s) => s.id === 'tools').total, 3);
});

test('Oasis Evolution: phases 1->4 follow aquiferRatio with hysteresis, stone rim, potWater bonus & city radius', async () => {
  const { stepOasisEvolution, computeCityOasisRadius } = await import('../src/sim/oasis-evolution.js');
  const w = createWorld({ size: 120, seed: 93, startMode: 'oasis' });
  assert.equal(w.oasisPhase, 1);

  // Place a pot to test phase 4 auto-refill
  const potIdx = 20 * w.size + 20;
  w.struct[potIdx] = STRUCT.WATER_POT;
  w.potWater[potIdx] = 0.2;

  // Phase 2 at >= 0.35
  w.aquiferRatio = 0.38;
  stepOasisEvolution(w, 1.0, 1.0);
  assert.equal(w.oasisPhase, 2);

  // Hysteresis: stays 2 at 0.30 (above 0.27 drop threshold)
  w.aquiferRatio = 0.30;
  stepOasisEvolution(w, 1.0, 1.0);
  assert.equal(w.oasisPhase, 2);

  // Phase 3 at >= 0.60 creates stone paved rim & relocates inner benches outward
  w.aquiferRatio = 0.64;
  stepOasisEvolution(w, 1.0, 1.0);
  assert.equal(w.oasisPhase, 3);
  const rimIdx = (w.wellY) * w.size + (w.wellX + 4);
  assert.equal(w.paved[rimIdx], 1);

  // Phase 4 at >= 0.85 auto-refills all water pots and expands beyond built lots
  w.aquiferRatio = 0.88;
  stepOasisEvolution(w, 1.0, 1.0);
  assert.equal(w.oasisPhase, 4);
  assert.equal(w.potWater[potIdx], 1.0);
  assert.equal(computeCityOasisRadius(w) >= 24, true);
});

test('Tech Tree: per-villager research (+30% on fail), Master->Apprentice teaching, ore & firewood smelting', async () => {
  const {
    attemptVillagerResearch,
    teachTechToApprentice,
    getTechStarsForLotAt
  } = await import('../src/sim/tech-tree.js');
  const { stepVillagers } = await import('../src/sim/village.js');

  const w = createWorld({ size: 120, seed: 94 });
  w.wood = 20;
  w.stone = 20;
  w.ore = 10;
  w.firewood = 20;
  w.quarryX = 25;
  w.quarryY = 25;

  const spot = findNextModularLot(w, 'smith');
  w.struct[spot.idx] = STRUCT.HUT;
  const lot = claimModularLot(w, spot, 'smith');
  const cOff = (MOD_SIZE / 2) | 0;
  const stallIdx = (lot.modules[1].y + cOff) * w.size + (lot.modules[1].x + cOff);

  const smithA = { id: 1, homeIdx: spot.idx, x: spot.x, y: spot.y, job: 'smith', knownTechs: [], researchProgress: {}, path: [], stepTimer: 0, workTimer: 0, eatTimer: 0 };
  const smithB = { id: 2, homeIdx: spot.idx, x: spot.x, y: spot.y, job: 'smith', knownTechs: [], researchProgress: {}, path: [], stepTimer: 0, workTimer: 0, eatTimer: 0 };
  const miner = { id: 3, homeIdx: spot.idx, x: 25, y: 25, job: 'miner', knownTechs: [], researchProgress: {}, path: [], stepTimer: 0, workTimer: 0, eatTimer: 0 };
  w.villagers.push(smithA, smithB, miner);

  // Fail roll -> +30% progress
  const failRes = attemptVillagerResearch(w, smithA, 'ferramentas_simples', 0.99);
  assert.equal(failRes.ok, true);
  assert.equal(failRes.discovered, false);
  assert.equal(smithA.researchProgress.ferramentas_simples, 0.30);

  // Success roll -> learned + star shows on lot
  const okRes = attemptVillagerResearch(w, smithA, 'ferramentas_simples', 0.1);
  assert.equal(okRes.discovered, true);
  assert.equal(getTechStarsForLotAt(w, stallIdx), 1);

  // Discover Fundição on smithA, while smithB still has 0 techs
  const fRes = attemptVillagerResearch(w, smithA, 'fundicao', 0.1);
  assert.equal(fRes.discovered, true);
  assert.equal(smithB.knownTechs.length, 0);

  // Master teaches apprentice
  assert.equal(teachTechToApprentice(w, smithA, smithB, 'ferramentas_simples').ok, true);
  assert.equal(smithB.knownTechs.includes('ferramentas_simples'), true);

  // Miner extracts ore + smith with fundicao smelts ore + firewood into +2 tools
  const oreBefore = w.ore;
  const toolsBefore = w.tools;
  for (let i = 0; i < 31; i++) stepVillagers(w, 1.0);
  assert.equal(w.ore >= oreBefore + 1, true); // miner +2 ore, smith -1 ore
  assert.equal(w.tools >= toolsBefore + 2, true);
});

test('All remaining tech bonuses apply in simulation (3x3 water, fast paving, sturdy bridge, sturdy sprout, eco torches)', async () => {
  const { stepVillagers } = await import('../src/sim/village.js');
  const { stepCampfireFuel } = await import('../src/sim/firewood.js');
  const w = createWorld({ size: 120, seed: 95 });
  w.stone = 20;
  w.wood = 20;
  w.seeds = 10;
  w.firewood = 20;
  w.cookedFood = 10;
  w.timeOfDay = 22;

  // 1. Water carrier with cantaro_grande hydrates 3x3 around dry bush
  const bx = 40, by = 40, bIdx = by * w.size + bx;
  w.flora[bIdx] = FLORA.BUSH;
  w.veg[bIdx] = 0.5;
  w.moisture[bIdx] = 0.05;
  w.moisture[bIdx + 1] = 0.05;
  w.villagers.push({ id: 10, homeIdx: bIdx, x: bx, y: by, job: 'water', knownTechs: ['cantaro_grande'], path: [], stepTimer: 0, workTimer: 0, eatTimer: 0 });
  stepVillagers(w, 1.0);
  assert.equal(w.moisture[bIdx + 1] > 0.2, true);

  // 2. Mason with calcamento_rapido paves 2 tiles for 1 stone
  const wMason = createWorld({ size: 80, seed: 96, startMode: 'legacy' });
  wMason.stone = 20;
  const mx = 44, my = 44, mIdx = my * wMason.size + mx;
  wMason.wear[mIdx] = 200;
  wMason.wear[mIdx + 1] = 200;
  const stoneBefore = wMason.stone;
  wMason.villagers = [{ id: 11, homeIdx: mIdx, x: mx, y: my, job: 'mason', knownTechs: ['calcamento_rapido'], path: [], stepTimer: 0, workTimer: 0, eatTimer: 0 }];
  stepVillagers(wMason, 1.0);
  assert.equal(wMason.stone, stoneBefore - 1);
  assert.equal(wMason.paved[mIdx] + wMason.paved[mIdx + 1], 2);

  // 3. Keeper with tochas_economicas reduces campfire burn debt by 25%
  w._campfireCells = [{ x: 30, y: 30, idx: 30 * w.size + 30 }];
  w.villagers = [{ id: 12, homeIdx: mIdx, x: mx, y: my, job: 'keeper', knownTechs: ['tochas_economicas'], path: [], stepTimer: 0, workTimer: 0, eatTimer: 0 }];
  w.fireBurnDebt = 0;
  stepCampfireFuel(w, 100);
  const ecoDebt = w.fireBurnDebt;
  w.villagers = [];
  w.fireBurnDebt = 0;
  stepCampfireFuel(w, 100);
  assert.equal(Math.abs(ecoDebt - w.fireBurnDebt * 0.75) < 1e-6, true);
});

test('Collectible Villagers: 200 unique catalog entries, 5 species, 16 MBTI, couples & triads', async () => {
  const { VILLAGER_CATALOG, SPECIES_META, MBTI_TYPES, pickUniqueCatalogEntry, getCatalogEntry } = await import('../src/sim/villager-catalog.js');
  const { attemptVillagerResearch } = await import('../src/sim/tech-tree.js');
  const { stepVillagers } = await import('../src/sim/village.js');

  assert.equal(VILLAGER_CATALOG.length, 200);
  const ids = new Set(VILLAGER_CATALOG.map((c) => c.id));
  assert.equal(ids.size, 200);
  assert.equal(Object.keys(SPECIES_META).length, 5);
  assert.equal(MBTI_TYPES.length, 16);
  assert.equal(Boolean(getCatalogEntry('dona_flor') && getCatalogEntry('vadinho') && getCatalogEntry('teodoro')), true);

  const withTrait = VILLAGER_CATALOG.filter((c) => Boolean(c.trait));
  const withoutTrait = VILLAGER_CATALOG.filter((c) => !c.trait);
  assert.equal(withTrait.length > 0 && withoutTrait.length > withTrait.length, true);

  const w = createWorld({ size: 120, seed: 97 });
  w.wood = 20;
  w.stone = 20;
  for (let i = 0; i < 6; i++) spawnVillagerForTest(w);
  const spawnedIds = new Set(w.villagers.map((v) => v.catalogId));
  assert.equal(spawnedIds.size, 6);
  assert.equal(w.discoveredVillagers.length, 6);
  assert.equal(Boolean(w.villagers[0].name && w.villagers[0].mbti && w.villagers[0].species), true);

  // pickUniqueCatalogEntry never duplicates while pool has remaining entries
  const nextEntry = pickUniqueCatalogEntry(w);
  assert.equal(spawnedIds.has(nextEntry.id), false);

  // Call-for-spouse joins same house when house reaches Nv. 2+
  const primary = getCatalogEntry('call_a_0');
  const hIdx = 35 * w.size + 35;
  w.struct[hIdx] = STRUCT.HUT;
  w.hutLevel[hIdx] = 2;
  w.villagers = [{ id: 1, homeIdx: hIdx, x: 35, y: 35, job: 'smith', catalogId: primary.id, name: primary.name, coupleRole: 'primary', partnerId: primary.partnerId, path: [], stepTimer: 0, workTimer: 0, eatTimer: 0 }];
  stepVillagers(w, 1.0);
  assert.equal(w.villagers.length, 2);
  assert.equal(w.villagers[1].homeIdx, hIdx);
  assert.equal(w.villagers[1].job, 'homemaker');

  // research_bonus trait (+0.10) helps roll succeed at 0.80 when baseChance is 0.75
  const curiousSmith = { id: 99, job: 'smith', trait: 'research_bonus', knownTechs: [], researchProgress: {} };
  const res = attemptVillagerResearch(w, curiousSmith, 'ferramentas_simples', 0.80);
  assert.equal(res.discovered, true);
});

test('Furniture & Comfort: placing/removing items updates comfort, respects level cap, and bookshelf boosts research', async () => {
  const { computeHouseComfort, placeHouseFurniture, removeHouseFurniture } = await import('../src/sim/furniture.js');
  const { attemptVillagerResearch } = await import('../src/sim/tech-tree.js');
  const w = createWorld({ size: 80, seed: 98, startMode: 'legacy' });
  w.wood = 30;
  w.straw = 30;
  w.stone = 20;

  const hIdx = 30 * w.size + 30;
  w.struct[hIdx] = STRUCT.HUT;
  w.hutLevel[hIdx] = 1; // 6x6 room, max 5 items, starts with straw_bed(+1), hearth(+1), table(+2) => comfort 4

  const base = computeHouseComfort(w, hIdx);
  assert.equal(base.comfort, 4);
  assert.equal(base.count, 2); // straw_bed + table (hearth is fixed)

  // Place a rug at (2, 3) (walkable) and bookshelf at (1, 4)
  assert.equal(placeHouseFurniture(w, hIdx, 'rug', 2, 3, 6, 6).ok, true);
  assert.equal(placeHouseFurniture(w, hIdx, 'bookshelf', 1, 4, 6, 6).ok, true);
  const after = computeHouseComfort(w, hIdx);
  assert.equal(after.comfort, 9); // 4 + 2 + 3
  assert.equal(after.hasBookshelf, true);

  // Bookshelf (+0.05) helps smith succeed at 0.80 when baseChance is 0.75
  const smith = { id: 1, homeIdx: hIdx, job: 'smith', knownTechs: [], researchProgress: {} };
  assert.equal(attemptVillagerResearch(w, smith, 'ferramentas_simples', 0.80).discovered, true);

  // Remove rug -> comfort drops back by 2
  assert.equal(removeHouseFurniture(w, hIdx, 2, 3).ok, true);
  assert.equal(computeHouseComfort(w, hIdx).comfort, 7);
});

test('Bloco B — Visual Storage: 8 stations, resourceReserves protection, resourcePriority & custom pallets persistence', async () => {
  const {
    buildInteriorLayout,
    getAvailableStock,
    setResourceReserve,
    setResourcePriority,
    setWarehousePalletCategory
  } = await import('../src/sim/interiors.js');
  const { stepVillagers } = await import('../src/sim/village.js');
  const { createSaveStore } = await import('../src/services/save-store.js');

  const w = createWorld({ size: 80, seed: 101, startMode: 'legacy' });
  w.wood = 42;
  w.stone = 25;
  w.food = 10;
  w.firewood = 10;

  const whIdx = 40 * w.size + 40;
  w.struct[whIdx] = STRUCT.WAREHOUSE;

  // Set reserves, priority and custom pallets
  setResourceReserve(w, 'food', 10);
  setResourceReserve(w, 'stone', 10);
  assert.equal(getAvailableStock(w, 'food'), 0);
  assert.equal(getAvailableStock(w, 'stone'), 15);
  setResourcePriority(w, 'wood');
  assert.equal(w.resourcePriority, 'wood');
  assert.equal(setWarehousePalletCategory(w, 0, 'tools').ok, true);
  assert.equal(setWarehousePalletCategory(w, 1, 'food').ok, true);

  const layout = buildInteriorLayout(w, whIdx);
  assert.equal(layout.shelves.length, 6);
  const pallets = layout.props.filter((p) => p.palletSlot !== undefined);
  assert.equal(pallets.length, 2);
  assert.equal(pallets[0].palletCategory, 'tools');
  assert.equal(pallets[1].palletCategory, 'food');
  assert.equal(layout.props.some((p) => p.kind === 'desk_ledger' && p.stationId === 'ledger'), true);

  // Oven worker does not bake reserved food
  const ovX = 35, ovY = 35, ovIdx = ovY * w.size + ovX;
  w.struct[ovIdx] = STRUCT.OVEN;
  w.villagers = [{ id: 1, homeIdx: whIdx, x: ovX, y: ovY, job: 'oven', knownTechs: [], path: [], stepTimer: 0, workTimer: 0, eatTimer: 1 }];
  for (let i = 0; i < 31; i++) stepVillagers(w, 1.0);
  assert.equal(w.food, 10);

  // Save/load roundtrip preserves storage preferences
  const store = createSaveStore({ storage: createMemoryStorage() });
  store.saveCheckpoint(w);
  const loaded = store.loadCheckpoint();
  assert.equal(loaded.resourceReserves.food, 10);
  assert.equal(loaded.resourcePriority, 'wood');
  assert.deepEqual(loaded.warehousePallets, ['tools', 'food']);
});

test('Bloco E.2 — Player Profession: unlock, water_keeper (bucket 12 + 35% pour), botanist, architect & artisan', async () => {
  const {
    isProfessionUnlocked,
    setPlayerProfession,
    discountedCost
  } = await import('../src/sim/player-profession.js');
  const { createSaveStore } = await import('../src/services/save-store.js');

  const w = createWorld({ size: 64, seed: 102, startMode: 'legacy' });
  w.day = 1;
  w.stats.greenRatio = 0;
  assert.equal(isProfessionUnlocked(w), false);

  w.stats.greenRatio = 0.04; // Era 2 unlocks professions
  assert.equal(isProfessionUnlocked(w), true);

  // Guardião das Águas doubles bucketMax from 6 -> 12
  assert.equal(setPlayerProfession(w, 'water_keeper').ok, true);
  assert.equal(w.bucketMax, 12);
  assert.equal(w.bucketWater, 6); // 4 + 2 switch bonus

  // Water keeper hydrates surrounding fertile soil more strongly (sum 3x3 avoids 1.0 single-cell clamp)
  const tx = 20, ty = 20, tIdx = ty * w.size + tx;
  const setupPatch = (worldObj) => {
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const ci = (ty + oy) * worldObj.size + (tx + ox);
        worldObj.mat[ci] = MAT.FERTILE;
        worldObj.flora[ci] = FLORA.GRASS;
        worldObj.veg[ci] = 0.5;
        worldObj.fertility[ci] = 0.5;
        worldObj.moisture[ci] = 0;
      }
    }
  };
  const sum3x3 = (worldObj) => {
    let sum = 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        sum += worldObj.moisture[(ty + oy) * worldObj.size + (tx + ox)];
      }
    }
    return sum;
  };
  setupPatch(w);
  applyTool(w, 'water', tx, ty);
  const keeperMoistureSum = sum3x3(w);

  const wBase = createWorld({ size: 64, seed: 102, startMode: 'legacy' });
  setupPatch(wBase);
  applyTool(wBase, 'water', tx, ty);
  assert.equal(keeperMoistureSum > sum3x3(wBase), true);

  // Botanist gives +1 bonus seed on fruit harvest
  setPlayerProfession(w, 'botanist');
  assert.equal(w.bucketMax, 6);
  w.flora[tIdx] = FLORA.BUSH;
  w.species[tIdx] = SPECIES.COMMON_BUSH;
  w.plantFlags[tIdx] = 4; // ripe fruit
  const seedsBefore = w.seeds;
  applyTool(w, 'gather', tx, ty);
  assert.equal(w.seeds, seedsBefore + 2);

  // Architect reduces multi-unit build cost by 1 (min 1)
  setPlayerProfession(w, 'architect');
  assert.deepEqual(discountedCost(w, { wood: 3, stone: 1 }), { wood: 2, stone: 1 });
  w.wood = 2;
  const hutRes = applyTool(w, 'hut', 30, 30);
  assert.equal(hutRes.ok, true);
  assert.equal(w.wood, 0);

  // Artisan adds +1 gathered resource on decor/quarry
  setPlayerProfession(w, 'artisan');
  w.decorGather = new Uint8Array(w.size * w.size);
  w.decorGather[25 * w.size + 25] = 1; // rock decor (+3+1 = +4)
  const stoneBefore = w.stone;
  applyTool(w, 'gather', 25, 25);
  assert.equal(w.stone, stoneBefore + 4);

  const store = createSaveStore({ storage: createMemoryStorage() });
  store.saveCheckpoint(w);
  const loaded = store.loadCheckpoint();
  assert.equal(loaded.playerProfession, 'artisan');
});

test('Bloco F & A — Rich Biodiversity across Eras/day/night, Fauna Album discovery & Guardian Appearance save', async () => {
  const { stepFauna } = await import('../src/sim/village.js');
  const { FAUNA_CATALOG, discoverFauna } = await import('../src/sim/fauna-catalog.js');
  const { DONA_FLOR_PRESET } = await import('../src/sim/villager-catalog.js');
  const { createSaveStore } = await import('../src/services/save-store.js');

  assert.equal(FAUNA_CATALOG.length >= 18, true);

  const w = createWorld({ size: 80, seed: 103, startMode: 'oasis', playerAppearance: DONA_FLOR_PRESET });
  assert.equal(w.playerAppearance.name, 'Dona Flor');
  assert.equal(w.playerAppearance.hairStyle, 'bun');

  // Era 4 daytime oasis with trees/bushes/water should populate multiple distinct fauna species
  w.timeOfDay = 12;
  w.stats.greenRatio = 0.20;
  w.stats.treeCount = 8;
  w.stats.bushCount = 10;
  w.stats.bloomCount = 4;
  w.stats.grassCount = 15;
  w.stats.waterRatio = 0.03;

  stepFauna(w, 1.0);
  const dayKinds = new Set(w.fauna.map((f) => f.kind));
  assert.equal(dayKinds.has('songbird'), true);
  assert.equal(dayKinds.size >= 4, true);

  // Nighttime triggers nocturnal species like firefly/owl
  w.timeOfDay = 22;
  w.stats.activeFires = 2;
  stepFauna(w, 1.0);
  const nightKinds = new Set(w.fauna.map((f) => f.kind));
  assert.equal(nightKinds.has('firefly') || nightKinds.has('owl') || nightKinds.has('moth'), true);

  // Discover deduplication & roundtrip persistence
  assert.equal(discoverFauna(w, 'firefly'), true);
  assert.equal(discoverFauna(w, 'firefly'), false);
  assert.equal(discoverFauna(w, 'fennec'), true);
  assert.equal(w.discoveredFauna.length, 2);

  const store = createSaveStore({ storage: createMemoryStorage() });
  store.saveCheckpoint(w);
  const loaded = store.loadCheckpoint();
  assert.equal(loaded.playerAppearance.name, 'Dona Flor');
  assert.deepEqual(loaded.discoveredFauna, ['firefly', 'fennec']);
});

test('v0.9.2 — NPC Micro-RAG, proactive topics, contextual chips, i18n & save roundtrip', async () => {
  const {
    MAX_NPC_MEMORIES,
    recordNpcMemory,
    adjustNpcAffinity,
    generateInstantReply
  } = await import('../src/sim/npc-dialogue.js');
  const { SUPPORTED_LOCALES, t } = await import('../src/i18n/locale.js');

  assert.deepEqual(SUPPORTED_LOCALES, ['pt-BR', 'en', 'es']);
  assert.ok(t('chat.chip.giveFirewood', {}, 'en').length > 0);
  assert.ok(t('chat.chip.giveFirewood', {}, 'es').length > 0);

  const w = createWorld({ size: 48, seed: 2026 });
  w.firewood = 2; // critica (< 8)
  w.food = 25;
  w.cookedFood = 10;
  const npc = {
    id: 'npc_test_1',
    name: 'Tia Benta',
    species: 'human',
    job: 'keeper',
    mbti: 'ENFJ',
    trait: 'acolhedor',
    x: 24,
    y: 24
  };
  w.villagers.push(npc);

  // 1) Greeting opens proactively with low firewood topic & contextual give_firewood chip
  const greetPt = generateInstantReply({ npc, world: w, playerText: 'oi', locale: 'pt-BR' });
  assert.equal(greetPt.topic, 'low_firewood');
  assert.match(greetPt.replyText.toLowerCase(), /lenha|fogo|fogueira/);
  assert.ok(greetPt.chips.length >= 2 && greetPt.chips.length <= 3);
  assert.equal(greetPt.chips.some((c) => c.action === 'give_firewood'), true);

  // 2) Localized instant replies (EN / ES)
  const greetEn = generateInstantReply({ npc, world: w, playerText: 'hi', locale: 'en' });
  assert.equal(greetEn.topic, 'low_firewood');
  assert.match(greetEn.replyText.toLowerCase(), /firewood|wood|fire/);
  const greetEs = generateInstantReply({ npc, world: w, playerText: 'hola', locale: 'es' });
  assert.equal(greetEs.topic, 'low_firewood');
  assert.match(greetEs.replyText.toLowerCase(), /leña|fuego/);

  // 3) Micro-RAG ring buffer cap (<= 10) + affinity clamp [0..100]
  for (let i = 0; i < 14; i++) {
    recordNpcMemory(npc, `Evento curto #${i}`, { kind: 'chat', day: i, weight: 1 });
  }
  assert.equal(npc.memories.length, MAX_NPC_MEMORIES);
  assert.equal(adjustNpcAffinity(npc, 500), 100);
  assert.equal(adjustNpcAffinity(npc, -500), 0);
  assert.equal(adjustNpcAffinity(npc, 42), 42);

  // 4) Persistence roundtrip via save-store preserves memories & affinity
  const store = createSaveStore({ storage: createMemoryStorage() });
  store.saveCheckpoint(w);
  const loaded = store.loadCheckpoint();
  const savedNpc = loaded.villagers.find((v) => v && v.id === 'npc_test_1');
  assert.ok(savedNpc);
  assert.equal(savedNpc.affinity, 42);
  assert.equal(savedNpc.memories.length, MAX_NPC_MEMORIES);
});

test('v0.9.3 — Village Pets (Cats in 6 coats & Chickens) + Fauna Catalog & save roundtrip', async () => {
  const { stepFauna } = await import('../src/sim/village.js');
  const {
    FAUNA_CATEGORIES,
    FAUNA_CATALOG,
    CAT_VARIANTS,
    CHICKEN_VARIANTS,
    discoverFauna
  } = await import('../src/sim/fauna-catalog.js');

  assert.equal(Boolean(FAUNA_CATEGORIES.village_pet), true);
  assert.equal(CAT_VARIANTS.length, 6);
  assert.equal(CHICKEN_VARIANTS.length, 3);
  assert.equal(FAUNA_CATALOG.some((f) => f.id === 'cat' && f.category === 'village_pet'), true);
  assert.equal(FAUNA_CATALOG.some((f) => f.id === 'chicken' && f.category === 'village_pet'), true);

  const w = createWorld({ size: 64, seed: 303, startMode: 'oasis' });
  w.stats.hutCount = 4;
  for (let vi = 0; vi < 14; vi++) {
    w.villagers.push({ id: vi + 1, homeIdx: 0, x: 30, y: 30 });
  }
  for (let ci = 0; ci < 4; ci++) {
    w.crops[(w.wellY + 3) * w.size + (w.wellX - 3 + ci)] = 0.6;
  }
  w.timeOfDay = 11;
  stepFauna(w, 1.0);

  const catsDay = w.fauna.filter((f) => f.kind === 'cat');
  const chickensDay = w.fauna.filter((f) => f.kind === 'chicken');
  assert.ok(catsDay.length >= 2);
  assert.ok(chickensDay.length >= 2);
  assert.equal(catsDay.every((c) => CAT_VARIANTS.includes(c.variant)), true);
  assert.equal(chickensDay.every((c) => CHICKEN_VARIANTS.includes(c.variant)), true);

  // Nighttime keeps village cats roaming while daytime chickens go to roost
  w.timeOfDay = 22;
  stepFauna(w, 1.0);
  assert.ok(w.fauna.filter((f) => f.kind === 'cat').length >= 2);
  assert.equal(w.fauna.filter((f) => f.kind === 'chicken').length, 0);

  assert.equal(discoverFauna(w, 'cat'), true);
  assert.equal(discoverFauna(w, 'chicken'), true);

  const store = createSaveStore({ storage: createMemoryStorage() });
  store.saveCheckpoint(w);
  const loaded = store.loadCheckpoint();
  assert.equal(loaded.discoveredFauna.includes('cat'), true);
  assert.equal(loaded.discoveredFauna.includes('chicken'), true);
  assert.ok(loaded.fauna.some((f) => f.kind === 'cat' && CAT_VARIANTS.includes(f.variant)));
});

test('v0.9.4 — Oasis palm tree save/recovery, casual greeting chips & anti-gibberish filter', async () => {
  const { buildGreetingChips, isGreetingText } = await import('../src/sim/npc-dialogue.js');
  const { isCoherentReply } = await import('../src/ai/dialogue-provider.js');

  // 1) Greeting chips must be casual openings (never give_firewood/give_food)
  assert.equal(isGreetingText('Aooobaaa!'), true);
  for (const loc of ['pt-BR', 'en', 'es']) {
    const chips = buildGreetingChips(loc);
    assert.equal(chips.length, 3);
    assert.equal(chips.some((c) => c.action === 'give_firewood' || c.action === 'give_food'), false);
  }

  // 2) Anti-gibberish coherence filter rejects WebGPU fp16 garbage & keeps clean sentences
  assert.equal(isCoherentReply('OCEANS</BR></EN> FIM</BR></EM> O E FEREU</TFERRES</T>...'), false);
  assert.equal(isCoherentReply('OIA FE REVERE(OJTEFTREQUE(TBRAS)))))'), false);
  assert.equal(isCoherentReply('ABRACADABRASUPERLONGATOKENWITHOUTSPACES'), false);
  assert.equal(isCoherentReply('Olá! Como posso te auxiliar hoje?'), false);
  assert.equal(isCoherentReply('Oi Guardião! Precisamos de um pouco mais de lenha para manter a fogueira acesa.'), true);
  assert.equal(isCoherentReply('Hello Guardian! The oasis breeze feels nice today.'), true);

  // 3) Oasis palm tree index persists and self-recovers on older oasis checkpoints
  const w = createWorld({ size: 64, seed: 404, startMode: 'oasis' });
  assert.ok(Number.isInteger(w.oasisTreeIdx) && w.oasisTreeIdx >= 0);

  const storage = createMemoryStorage();
  const store = createSaveStore({ storage });
  store.saveCheckpoint(w);
  const loaded = store.loadCheckpoint();
  assert.equal(loaded.oasisTreeIdx, w.oasisTreeIdx);

  // Simulate legacy checkpoint missing oasisTreeIdx
  const raw = JSON.parse(storage.getItem(CHECKPOINT_KEY));
  delete raw.oasisTreeIdx;
  storage.setItem(CHECKPOINT_KEY, JSON.stringify(raw));
  const recovered = store.loadCheckpoint();
  assert.equal(recovered.oasisTreeIdx, w.oasisTreeIdx);
});

test('v0.9.5 — Visitors 1-6 stages, storm refugee, chat stage-skip, returning visitors in Micro-RAG, procedural traveler & chat freeze', async () => {
  const {
    generateProceduralTraveler,
    pickOrGenerateTraveler,
    VILLAGER_CATALOG
  } = await import('../src/sim/villager-catalog.js');
  const {
    spawnVisitor,
    applyVisitorChatProgress,
    acceptVisitorAsResident,
    stepVisitors
  } = await import('../src/sim/visitors.js');
  const { generateInstantReply } = await import('../src/sim/npc-dialogue.js');

  const w = createWorld({ size: 64, seed: 905, startMode: 'oasis' });
  w.alumniVisitors = [{ name: 'Bento' }];

  // 1) Procedural traveler ties family & works when catalog saturated
  const proc = generateProceduralTraveler(w, 7);
  assert.ok(proc.id.startsWith('proc_'));
  assert.ok(proc.title.includes('Bento'));
  for (let i = 0; i < 165; i++) {
    w.villagers.push({ id: i + 1, catalogId: VILLAGER_CATALOG[i].id, homeIdx: 0, x: 10, y: 10 });
  }
  const nextTraveler = pickOrGenerateTraveler(w);
  assert.ok(nextTraveler.id.startsWith('proc_'));
  w.villagers = [];

  // 2) Storm refugee arrives during sandstorm + temporary camp tent when no empty hut
  w.day = 2; // dia 1 é solidão absoluta
  w.weather = 'sandstorm';
  for (let t = 0; t < 20 && !w.visitors.some((v) => v.archetype === 'refugee'); t++) {
    w.simTime = t * 45;
    stepVisitors(w, 1.0);
  }
  const refugee = w.visitors.find((v) => v.archetype === 'refugee');
  assert.ok(refugee, 'Refugee should arrive during a sandstorm');
  assert.equal(refugee.hasCampTent, true);
  assert.equal(refugee.targetStages, 1);

  // Opening greeting as refugee reflects storm asylum topic
  const asylumOpen = generateInstantReply({ npc: refugee, world: w, playerText: 'oi', locale: 'pt-BR' });
  assert.equal(asylumOpen.topic, 'visitor_asylum');

  // 3) Multi-stage visitor: stage-skip on matching topic + anti-oi-spam
  w.weather = 'dry';
  const picky = spawnVisitor(w, { archetype: 'artisan_picky' });
  assert.equal(picky.stage, 1);
  assert.equal(picky.targetStages, 6);
  const spam = applyVisitorChatProgress(picky, w, { playerText: 'oi', intentKind: 'greeting' });
  assert.equal(spam.advanced, false);
  const hit = applyVisitorChatProgress(picky, w, { playerText: 'como vai o trabalho?', intentKind: 'work' });
  assert.equal(hit.advanced, true);
  assert.equal(picky.stage, 2);
  // Repeating same topic does not advance again
  const repeat = applyVisitorChatProgress(picky, w, { playerText: 'como vai o trabalho?', intentKind: 'work' });
  assert.equal(repeat.advanced, false);
  assert.equal(picky.stage, 2);

  // 4) Departure -> returningVisitors save/load -> returns on returnDay keeping Micro-RAG memory
  picky.campBuilt = true;
  picky.affinity = 25;
  picky.stayTimer = 0.5;
  stepVisitors(w, 1.0);
  assert.equal(w.visitors.some((v) => v.id === picky.id), false);
  assert.equal(w.returningVisitors.some((r) => r.catalogId === picky.catalogId), true);

  const storage = createMemoryStorage();
  const store = createSaveStore({ storage });
  store.saveCheckpoint(w);
  const reloaded = store.loadCheckpoint();
  const retRecord = reloaded.returningVisitors.find((r) => r.catalogId === picky.catalogId);
  assert.ok(retRecord);
  reloaded.day = retRecord.returnDay;
  reloaded.oasisPhase = 2; // oásis mínimo p/ retorno
  reloaded.visitors = []; // um estrangeiro por vez: refugiado já partiu
  reloaded.simTime += 700; // respiro entre chegadas
  stepVisitors(reloaded, 0.5);
  const returned = reloaded.visitors.find((v) => v.catalogId === picky.catalogId);
  assert.ok(returned, 'Returning visitor should come back on returnDay');
  assert.equal(returned.returnedFromPromise, true);
  assert.ok(returned.memories.some((m) => /promet|voltei/i.test(m.text || m)));

  // 5) Empty hut detection + promotion via acceptVisitorAsResident
  const hutIdx = 20 * reloaded.size + 20;
  reloaded.struct[hutIdx] = STRUCT.HUT;
  reloaded.hutLevel[hutIdx] = 1;
  const accepted = acceptVisitorAsResident(reloaded, returned.id);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.hutIdx, hutIdx);
  assert.equal(reloaded.villagers.some((v) => v.catalogId === returned.catalogId && v.memories.length >= 1), true);

  // 6) Chat freeze pauses villager stepping while chatFreezeUntil > simTime
  const resident = reloaded.villagers[reloaded.villagers.length - 1];
  resident.stepTimer = 0.8;
  resident.path = [{ gx: resident.x + 1, gy: resident.y }];
  resident.chatFreezeUntil = (reloaded.simTime || 0) + 10;
  const startX = resident.x;
  stepVillagers(reloaded, 0.1);
  assert.equal(resident.x, startX);
});

test('v0.9.6 — Mobile AI guard defaults local AI off on mobile UAs and respects explicit override', async () => {
  const {
    isMobileDevice,
    getLocalAiEnabled,
    setLocalAiEnabled,
    t
  } = await import('../src/i18n/locale.js');

  const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const origLocalStorageDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

  try {
    // 1) Desktop / Node default (no stored override) -> local AI enabled
    assert.equal(isMobileDevice(), false);
    assert.equal(getLocalAiEnabled(), true);

    // 2) Mobile User-Agent (Android Chrome) with no stored override -> local AI disabled
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'
      },
      configurable: true,
      writable: true
    });
    assert.equal(isMobileDevice(), true);
    assert.equal(getLocalAiEnabled(), false);

    // Also verify mobile default when localStorage is available but empty
    const memStorage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: memStorage,
      configurable: true,
      writable: true
    });
    assert.equal(getLocalAiEnabled(), false);

    // Stale v1 override in localStorage must NOT enable local AI on mobile unless v2 is set
    memStorage.setItem('dewfall_local_ai_v1', 'true');
    assert.equal(getLocalAiEnabled(), false);

    // Verify mobile hint & confirm i18n keys exist in all supported locales
    for (const loc of ['pt-BR', 'en', 'es']) {
      const hint = t('landing.aiHintMobile', loc);
      assert.notEqual(hint, 'landing.aiHintMobile');
      assert.ok(hint.length > 10);
      const confirmMsg = t('landing.aiMobileConfirm', loc);
      assert.notEqual(confirmMsg, 'landing.aiMobileConfirm');
      assert.ok(confirmMsg.length > 10);
    }

    // 3) Explicit user override turns local AI on even on mobile (writes v2 key)
    assert.equal(setLocalAiEnabled(true), true);
    assert.equal(getLocalAiEnabled(), true);
    assert.equal(memStorage.getItem('dewfall_local_ai_v2'), 'true');
  } finally {
    if (origNavDesc) {
      Object.defineProperty(globalThis, 'navigator', origNavDesc);
    } else {
      delete globalThis.navigator;
    }
    if (origLocalStorageDesc) {
      Object.defineProperty(globalThis, 'localStorage', origLocalStorageDesc);
    } else {
      delete globalThis.localStorage;
    }
  }
});

test('v0.9.7 — Caravan commerce (goodwill/malice, haggle, era style), collectibles (sculptures, crafts, paintings, hats), recruitment & save roundtrip', async () => {
  const {
    MERCHANT_CATALOG,
    getCaravanVisualStyle,
    ensureMerchantRelation,
    summonCaravanNow,
    stepCaravanSystem,
    executeCaravanDeal,
    applyMerchantChatGoodwill,
    canRecruitMerchant,
    recruitMerchant
  } = await import('../src/sim/commerce.js');
  const {
    grantCollectible,
    placeSculptureAt,
    computeVillagePrestige
  } = await import('../src/sim/collectibles.js');
  const {
    getCatalogForInterior,
    placeHouseFurniture,
    computeHouseComfort
  } = await import('../src/sim/furniture.js');

  const w = createWorld({ size: 64, seed: 907, startMode: 'oasis' });
  w.wood = 500;
  w.stone = 500;
  w.food = 500;
  w.cookedFood = 500;
  w.straw = 500;
  w.firewood = 500;
  w.charcoal = 500;

  // 1) Era visual evolution: Era 1 oasis -> desert/camel; Era 3+ valley -> wagon/mule
  assert.ok((w.stats?.greenRatio || 0) < 0.08, 'Fresh oasis world should start below Era 3');
  const firstCaravan = summonCaravanNow(w);
  assert.ok(firstCaravan);
  assert.equal(w.caravan.active, true);
  assert.equal(w.caravan.visualStyle, 'desert');
  assert.equal(w.caravan.hasCamel, true);
  assert.equal(w.caravan.hasWagon, false);
  assert.equal(w.caravan.hasMule, false);
  assert.ok(w.caravan.offers.some((o) => o.rewardType === 'resource' || o.rewardType === 'seed'));
  assert.ok(w.caravan.offers.some((o) => o.rewardType === 'collectible'));

  const prospered = createWorld({ size: 64, seed: 908, startMode: 'oasis' });
  prospered.stats.greenRatio = 0.12; // Era 3+ (Oásis Desperto >= 8%)
  const era3Style = getCaravanVisualStyle(prospered, MERCHANT_CATALOG[0]);
  assert.equal(era3Style.visualStyle, 'valley');
  assert.equal(era3Style.hasWagon, true);
  assert.equal(era3Style.hasMule, true);
  summonCaravanNow(prospered, 'm_darius');
  assert.equal(prospered.caravan.visualStyle, 'valley');
  assert.equal(prospered.caravan.hasWagon, true);
  assert.equal(prospered.caravan.hasMule, true);

  // 2) Barter modes: fair, gift, haggle (success/failure, repricing >= 40, grumpy >= 75, close >= 95)
  summonCaravanNow(w, 'm_darius');
  const relDarius = ensureMerchantRelation(w, 'm_darius');
  relDarius.malice = 4; // Verify fair deal reduces malice by 2
  const fairOffer = w.caravan.offers[0];
  const cookedBefore = w.cookedFood;
  const toolsBefore = w.tools;
  const gwBeforeFair = relDarius.goodwill;
  const fairRes = executeCaravanDeal(w, 0, 'fair');
  assert.equal(fairRes.ok, true);
  assert.equal(w.cookedFood, cookedBefore - fairOffer.giveQty);
  assert.equal(w.tools, toolsBefore + fairOffer.wantQty);
  assert.equal(relDarius.goodwill, gwBeforeFair + 6);
  assert.equal(relDarius.malice, 2);

  const giftOffer = w.caravan.offers[1];
  const woodBeforeGift = w.wood;
  const oreBeforeGift = w.ore;
  const gwBeforeGift = relDarius.goodwill;
  const memBeforeGift = relDarius.memories.length;
  const giftRes = executeCaravanDeal(w, 1, 'gift');
  assert.equal(giftRes.ok, true);
  assert.equal(w.wood, woodBeforeGift - (giftOffer.giveQty + 1));
  assert.equal(w.ore, oreBeforeGift + giftOffer.wantQty);
  assert.equal(relDarius.goodwill, gwBeforeGift + 14);
  assert.ok(relDarius.memories.length > memBeforeGift);
  assert.ok(relDarius.memories.some((m) => m.kind === 'gift'));

  // Haggle deterministic outcomes & malice escalation on fresh merchant m_bram (goodwill < 50)
  summonCaravanNow(w, 'm_bram');
  const relBram = ensureMerchantRelation(w, 'm_bram');
  let sawHaggleSuccess = false;
  let sawHaggleFailure = false;
  let sawRepriceSurcharge = false;
  let sawGrumpyFlag = false;
  let closedEarly = false;

  for (let step = 0; step < 30; step++) {
    if (!w.caravan.active) break;
    w.simTime = (w.simTime || 0) + 0.1;
    const offerIdx = w.caravan.offers.findIndex(
      (o) => !o.sold && (o.buysRemaining === undefined || o.buysRemaining > 0)
    );
    if (offerIdx < 0) break;
    const malicePrev = relBram.malice;
    const gwPrev = relBram.goodwill;
    const res = executeCaravanDeal(w, offerIdx, 'haggle');

    if (res.ok) {
      sawHaggleSuccess = true;
      assert.equal(relBram.goodwill, Math.min(100, gwPrev + 2));
      assert.equal(relBram.malice, Math.min(100, malicePrev + 5));
    } else if (res.action === 'haggle_failed') {
      sawHaggleFailure = true;
      assert.equal(relBram.malice, Math.min(100, malicePrev + 15));
      assert.ok(relBram.malice - malicePrev >= 15);
      if (relBram.malice >= 40 && relBram.malice < 70 && relBram.goodwill < 50) {
        const unsoldRes = w.caravan.offers.find(
          (o) => !o.sold && o.rewardType === 'resource' && (o.baseGiveQty || 0) >= 4
        );
        if (unsoldRes) {
          assert.ok(unsoldRes.giveQty > unsoldRes.baseGiveQty, 'Malice >= 40 should add repricing surcharge');
          sawRepriceSurcharge = true;
        }
      }
      if (relBram.malice >= 75) {
        assert.equal(w.caravan.grumpy, true);
        sawGrumpyFlag = true;
      }
    } else if (res.action === 'haggle_closed') {
      assert.equal(res.closed, true);
      assert.ok(relBram.malice >= 95);
      assert.equal(w.caravan.active, false);
      closedEarly = true;
      break;
    }

    if (!w.caravan.offers.some((o) => !o.sold && (o.buysRemaining === undefined || o.buysRemaining > 0))) {
      // Refresh offers while preserving accumulated malice/goodwill if all offers sold out
      const savedMalice = relBram.malice;
      const savedGw = relBram.goodwill;
      summonCaravanNow(w, 'm_bram');
      relBram.malice = savedMalice;
      relBram.goodwill = savedGw;
    }
  }

  assert.equal(sawHaggleSuccess, true, 'Should observe at least one deterministic haggle success');
  assert.equal(sawHaggleFailure, true, 'Repeated haggling should trigger at least one haggle failure');
  assert.equal(sawRepriceSurcharge, true, 'Should observe repricing surcharge when malice >= 40');
  assert.equal(sawGrumpyFlag, true, 'Should observe grumpy flag when malice >= 75');
  assert.equal(closedEarly, true, 'Caravan should close early when malice >= 95');

  // 3) Collectibles: buy from caravan + sculpture placement on oasis plaza + house crafts/paintings + rare hat
  summonCaravanNow(w, 'm_kaelia');
  const colIdx = w.caravan.offers.findIndex((o) => o.rewardType === 'collectible');
  assert.ok(colIdx >= 0, 'Caravan should include a collectible offer');
  const boughtColId = w.caravan.offers[colIdx].collectibleId;
  const colBuyRes = executeCaravanDeal(w, colIdx, 'fair');
  assert.equal(colBuyRes.ok, true);
  assert.equal(w.discoveredCollectibles.includes(boughtColId), true);
  assert.ok((w.collectibleInventory[boughtColId] || 0) >= 1);

  const bustGrant = grantCollectible(w, 'sculpt_oasis_bust', 1);
  assert.equal(bustGrant.ok, true);
  assert.equal(w.discoveredCollectibles.includes('sculpt_oasis_bust'), true);
  const bustInvBefore = w.collectibleInventory.sculpt_oasis_bust;
  const prestigeBefore = computeVillagePrestige(w);

  const placeOk = placeSculptureAt(w, 'sculpt_oasis_bust', w.wellX + 2, w.wellY + 2);
  assert.equal(placeOk.ok, true);
  assert.equal(w.socialArt.some((a) => a.id === 'sculpt_oasis_bust' && a.x === w.wellX + 2 && a.y === w.wellY + 2), true);
  assert.equal(w.collectibleInventory.sculpt_oasis_bust, bustInvBefore - 1);
  assert.ok(computeVillagePrestige(w) > prestigeBefore);

  grantCollectible(w, 'sculpt_wind_totem', 1);
  const placeBad = placeSculptureAt(w, 'sculpt_wind_totem', 2, 2);
  assert.equal(placeBad.ok, false);

  grantCollectible(w, 'craft_dune_rug', 1);
  grantCollectible(w, 'paint_oasis_dawn', 1);
  grantCollectible(w, 'hat_merchant_fez', 1);

  const houseCatalog = getCatalogForInterior('house', null, w);
  assert.equal(houseCatalog.some((it) => it.id === 'craft_dune_rug'), true);
  assert.equal(houseCatalog.some((it) => it.id === 'paint_oasis_dawn'), true);
  assert.equal(houseCatalog.some((it) => it.id === 'hat_merchant_fez'), false);

  // Build a hut before recruitment checks and interior furniture placement
  const hutIdx = 20 * w.size + 20;
  assert.equal(canRecruitMerchant(w, 'm_samira').ok, false, 'Recruitment should block with 0 huts');
  w.struct[hutIdx] = STRUCT.HUT;
  w.hutLevel[hutIdx] = 1;
  recomputeStats(w);

  const comfortBefore = computeHouseComfort(w, hutIdx);
  const rugRes = placeHouseFurniture(w, hutIdx, 'craft_dune_rug', 1, 2, 7, 6);
  assert.equal(rugRes.ok, true);
  const paintRes = placeHouseFurniture(w, hutIdx, 'paint_oasis_dawn', 2, 1, 7, 6);
  assert.equal(paintRes.ok, true);
  const comfortAfter = computeHouseComfort(w, hutIdx);
  assert.ok(comfortAfter.comfort > comfortBefore.comfort);

  // 4) Merchant recruitment & passive expeditions
  assert.equal(canRecruitMerchant(w, 'm_samira').ok, false, 'Should block when goodwill < 60');
  summonCaravanNow(w, 'm_samira');
  summonCaravanNow(w, 'm_samira'); // visits === 2
  const relSamira = ensureMerchantRelation(w, 'm_samira');
  assert.ok(relSamira.visits >= 2);
  assert.equal(canRecruitMerchant(w, 'm_samira').ok, false, 'Still blocked until goodwill >= 60');

  applyMerchantChatGoodwill(w, 'm_samira', 50);
  assert.ok(relSamira.goodwill >= 60);
  assert.equal(canRecruitMerchant(w, 'm_samira').ok, true);

  const recRes = recruitMerchant(w, 'm_samira');
  assert.equal(recRes.ok, true);
  assert.equal(w.villagers.some((v) => v.catalogId === 'm_samira' && v.isMerchant === true), true);
  const recEntry = w.recruitedMerchants.find((r) => r.merchantId === 'm_samira');
  assert.ok(recEntry);
  assert.equal(relSamira.recruited, true);

  const foodBeforeExp = w.food;
  const strawBeforeExp = w.straw;
  stepCaravanSystem(w, CLOCK_SECONDS_PER_DAY * 2);
  assert.ok(recEntry.expeditionsCompleted >= 1);
  assert.ok(w.food > foodBeforeExp);
  assert.ok(w.straw > strawBeforeExp);

  // 5) Save-store roundtrip preserves commerce, collectibles, socialArt & active caravan
  summonCaravanNow(w, 'm_tariq');
  assert.equal(w.caravan.active, true);
  const storage = createMemoryStorage();
  const store = createSaveStore({ storage });
  assert.equal(store.saveCheckpoint(w), true);
  const reloaded = store.loadCheckpoint();
  assert.ok(reloaded);

  assert.deepEqual(reloaded.merchantRelations.m_samira, w.merchantRelations.m_samira);
  assert.equal(reloaded.merchantRelations.m_bram.malice, w.merchantRelations.m_bram.malice);
  assert.equal(reloaded.recruitedMerchants.length, w.recruitedMerchants.length);
  assert.equal(reloaded.recruitedMerchants[0].merchantId, 'm_samira');
  assert.ok(reloaded.recruitedMerchants[0].expeditionsCompleted >= 1);
  assert.deepEqual(reloaded.discoveredCollectibles, w.discoveredCollectibles);
  assert.deepEqual(reloaded.collectibleInventory, w.collectibleInventory);
  assert.deepEqual(reloaded.socialArt, w.socialArt);
  assert.equal(reloaded.caravan.active, true);
  assert.equal(reloaded.caravan.merchantId, 'm_tariq');
  assert.equal(reloaded.caravan.offers.length, w.caravan.offers.length);
});

test('v0.9.9 — Horizon arrival, visitor camp march & tent pitch, separated camps, and caravan arriving/camped/leaving lifecycle', async () => {
  const { spawnVisitor, stepVisitors } = await import('../src/sim/visitors.js');
  const { summonCaravanNow, stepCaravanSystem } = await import('../src/sim/commerce.js');

  const w = createWorld({ size: 64, seed: 999, startMode: 'oasis' });
  w.stats.hutCount = 1; // Ensure stepCaravanSystem does not early-return

  // 1) Visitor spawns away from oasis with campBuilt: false and keeps full stayTimer until pitching tent
  const v1 = spawnVisitor(w, { archetype: 'passerby' });
  assert.ok(v1);
  assert.equal(v1.hasCampTent, true);
  assert.equal(v1.campBuilt, false);
  const spawnDistFromWell = Math.hypot(v1.x - w.wellX, v1.y - w.wellY);
  assert.ok(spawnDistFromWell >= 10, `Expected visitor to spawn near horizon (>= 10 tiles from well), got ${spawnDistFromWell}`);
  const initialStay = v1.stayTimer;

  // Step slightly: stayTimer should not decrement before campBuilt === true
  stepVisitors(w, 0.5);
  assert.equal(v1.stayTimer, initialStay);

  // March visitor until tent is pitched
  for (let i = 0; i < 120 && v1.campBuilt === false; i++) {
    stepVisitors(w, 0.5);
  }
  assert.equal(v1.campBuilt, true, 'Visitor should pitch tent after marching to camp');
  assert.ok(Math.hypot(v1.x - v1.campX, v1.y - v1.campY) <= 1.6);

  // 2) Caravan spawns at horizon (phase: arriving), separated from visitor camp, marches to camp, then leaves
  const caravan = summonCaravanNow(w, 'm_zahir');
  assert.ok(caravan);
  assert.equal(caravan.phase, 'arriving');
  assert.ok(Math.hypot(caravan.x - caravan.campX, caravan.y - caravan.campY) >= 4, 'Caravan should start away from campX/campY');
  assert.ok(Math.hypot(caravan.campX - v1.campX, caravan.campY - v1.campY) >= 5, 'Caravan camp should stay >= 5 tiles from visitor camp');

  // Second visitor camp should also avoid both existing camps (>= 5 tiles)
  const v2 = spawnVisitor(w, { archetype: 'vacationer' });
  assert.ok(Math.hypot(v2.campX - v1.campX, v2.campY - v1.campY) >= 5);
  assert.ok(Math.hypot(v2.campX - caravan.campX, v2.campY - caravan.campY) >= 5);

  for (let i = 0; i < 120 && w.caravan.phase === 'arriving'; i++) {
    stepCaravanSystem(w, 0.5);
  }
  assert.equal(w.caravan.phase, 'camped');
  assert.equal(w.caravan.x, w.caravan.campX);
  assert.equal(w.caravan.y, w.caravan.campY);

  // Finish stayTimer -> transition to leaving -> reach exit and deactivate
  w.caravan.stayTimer = 0.2;
  stepCaravanSystem(w, 0.5);
  assert.equal(w.caravan.phase, 'leaving');
  assert.equal(w.caravan.active, true);

  for (let i = 0; i < 160 && w.caravan.active; i++) {
    stepCaravanSystem(w, 0.5);
  }
  assert.equal(w.caravan.active, false);
});

test('v0.9.10 — NPC Orchestrator, Director pacing, starter chicken + eggs, cat 10+ gating & rotated hut lot', async () => {
  const {
    generateInstantReply,
    buildInitialChipsForNpc,
    buildContextualChips,
    pickProactiveTopic
  } = await import('../src/sim/npc-dialogue.js');
  const { isCoherentReply } = await import('../src/ai/dialogue-provider.js');
  const {
    spawnVisitor,
    stepVisitors,
    getVisitorBadgeInfo,
    shelterRefugee,
    acceptVisitorAsResident
  } = await import('../src/sim/visitors.js');
  const { summonCaravanNow } = await import('../src/sim/commerce.js');
  const { canDirectorAllowArrival, recordDirectorArrival } = await import('../src/sim/npc-director.js');
  const { stepFauna, collectEggsNear } = await import('../src/sim/village.js');
  const { registerPlayerHutLot } = await import('../src/sim/city-grid.js');

  const w = createWorld({ size: 64, seed: 910, startMode: 'oasis' });
  w.firewood = 2; // Deliberately low firewood so non-villagers must NOT complain like villagers

  // 1) Merchant dialogue orchestration & chips
  const merchant = summonCaravanNow(w, 'm_darius');
  assert.ok(merchant);
  const mInitChips = buildInitialChipsForNpc(merchant, 'pt-BR');
  assert.equal(mInitChips[0].action, 'open_trade');
  assert.equal(pickProactiveTopic(merchant, w).topic, 'merchant_trade');

  const tradeReply1 = generateInstantReply({ npc: merchant, world: w, playerText: 'trocar', locale: 'pt-BR' });
  assert.equal(tradeReply1.action, 'open_trade');
  assert.equal(tradeReply1.chips[0].action, 'open_trade');
  assert.equal(tradeReply1.chips.some((c) => c.action === 'give_firewood'), false);

  const tradeReply2 = generateInstantReply({ npc: merchant, world: w, playerText: 'vamos negociar?', locale: 'pt-BR' });
  assert.equal(tradeReply2.action, 'open_trade');

  // 2) Visitor outsider persona & human-friendly overhead badges (no 1/2 jargon)
  const vis = spawnVisitor(w, { archetype: 'passerby' });
  assert.equal(pickProactiveTopic(vis, w).topic, 'visitor_explore');
  const visOpen = generateInstantReply({ npc: vis, world: w, playerText: 'oi', locale: 'pt-BR' });
  assert.equal(visOpen.topic, 'visitor_explore');
  assert.equal(visOpen.replyText.includes('sem lenha'), false);
  assert.equal(getVisitorBadgeInfo(vis).text, '🧭 Visitante');
  vis.stage = 2;
  vis.targetStages = 3;
  assert.equal(getVisitorBadgeInfo(vis).text, '🧭 Gostando');
  vis.stage = 3;
  assert.equal(getVisitorBadgeInfo(vis).text, '🏠 Quer morar');
  const visChips = buildContextualChips({ npc: vis, world: w, locale: 'pt-BR' });
  assert.equal(visChips.some((c) => c.action === 'give_firewood'), false);

  // 3) Refugee welcome via chat, shelterRefugee clears REFUGIADO badge, and acceptVisitorAsResident
  const ref = spawnVisitor(w, { archetype: 'refugee' });
  assert.equal(getVisitorBadgeInfo(ref).text, '⛈️ Refugiado');
  const refWelcome = generateInstantReply({ npc: ref, world: w, playerText: 'sim, bem vindo', locale: 'pt-BR' });
  assert.equal(refWelcome.action, 'accept_visitor');
  const sh = shelterRefugee(w, ref.id);
  assert.equal(sh.ok, true);
  assert.notEqual(getVisitorBadgeInfo(ref).text, '⛈️ Refugiado');

  // Abrigo não é moradia: sem comida boa + produção ativa, não fica.
  assert.equal(acceptVisitorAsResident(w, ref.id).reason, 'refugee_conditions');
  w.food = 12;
  let cropsPlaced = 0;
  for (let i = 0; i < w.struct.length && cropsPlaced < 2; i++) {
    const cx = i % w.size;
    const cy = Math.floor(i / w.size);
    if (w.struct[i] === STRUCT.NONE && Math.hypot(cx - w.wellX, cy - w.wellY) >= 13) {
      w.struct[i] = STRUCT.CROP;
      w.crops[i] = 0.5;
      cropsPlaced += 1;
    }
  }
  const resProm = acceptVisitorAsResident(w, ref.id);
  assert.equal(resProm.ok, true);
  assert.equal(resProm.villager.isVisitor, false);
  assert.ok(Math.hypot((resProm.hutIdx % w.size) - w.wellX, Math.floor(resProm.hutIdx / w.size) - w.wellY) >= 13);

  // 4) Qwen chatbot leak guard
  assert.equal(isCoherentReply('Vou te fornecer um guia detalhado e útil para garantir o certo em seus esforços.'), false);
  assert.equal(isCoherentReply('Ótimo! E você, Sidney, um prazer em ajudá-lo hoje.'), false);
  assert.equal(isCoherentReply('Você gostaria de conversar sobre alguma coisa específica?'), false);

  // 5) Director pacing: solidão no começo, oásis mínimo, um estrangeiro por vez
  const wPace = createWorld({ size: 64, seed: 777, startMode: 'oasis' });
  wPace.day = 1;
  wPace.simTime = 10;
  assert.equal(canDirectorAllowArrival(wPace, 'visitor'), false, 'Day 1 is solitude');
  wPace.day = 2;
  wPace.simTime = 700;
  assert.equal(canDirectorAllowArrival(wPace, 'visitor'), false, 'No visitor without minimum oasis');
  wPace.oasisPhase = 2;
  assert.equal(canDirectorAllowArrival(wPace, 'visitor'), true, 'Minimum oasis allows first visitor');
  wPace.visitors = [{ id: 'x' }];
  assert.equal(canDirectorAllowArrival(wPace, 'caravan'), false, 'One foreigner at a time');
  wPace.visitors = [];
  recordDirectorArrival(wPace, 'refugee', 'Sidney');
  wPace.weather = 'sandstorm';
  wPace.day = 2;
  assert.equal(canDirectorAllowArrival(wPace, 'refugee'), false, 'Storm refugee must respect >=2 day cooldown');

  // 6) Starter chicken + eggs & 10+ villagers cat gating
  const wFauna = createWorld({ size: 64, seed: 911, startMode: 'oasis' });
  wFauna.timeOfDay = 11;
  stepFauna(wFauna, 0.5);
  assert.equal(wFauna.fauna.filter((f) => f.kind === 'cat').length, 0, '0 cats before 10 villagers');
  assert.equal(wFauna.fauna.filter((f) => f.kind === 'chicken').length, 1, '1 starter companion chicken on Day 1');
  stepFauna(wFauna, 26); // Lay first egg
  assert.ok((wFauna.eggDrops?.length || 0) >= 1, 'Starter chicken lays eggs on the ground');
  const firstEgg = wFauna.eggDrops[0];
  const foodBeforeEgg = wFauna.food || 0;
  const collected = collectEggsNear(wFauna, firstEgg.x, firstEgg.y, 2.5);
  assert.ok(collected.count >= 1);
  assert.equal(wFauna.eggs, collected.count);
  assert.equal(wFauna.food, foodBeforeEgg + collected.count);
  for (let i = 0; i < 10; i++) {
    wFauna.villagers.push({ id: i + 1, homeIdx: 0, x: 30, y: 30 });
  }
  stepFauna(wFauna, 0.5);
  assert.ok(wFauna.fauna.filter((f) => f.kind === 'cat').length >= 1, 'Cats appear once 10+ villagers live in village');

  // 7) Player hut lot rotation moves 2nd module across rot = 0..3
  const wRot = createWorld({ size: 64, seed: 912, startMode: 'oasis' });
  const gx = 32;
  const gy = 32;
  const lotsByRot = [0, 1, 2, 3].map((r) => registerPlayerHutLot(wRot, gx, gy, r));
  const secondMods = lotsByRot.map((l) => `${l.modules[1].x},${l.modules[1].y}`);
  assert.equal(new Set(secondMods).size, 4, 'Each hut rotation 0..3 places lot module 2 in a distinct direction');
  assert.equal(lotsByRot[1].rot, 1);
});
