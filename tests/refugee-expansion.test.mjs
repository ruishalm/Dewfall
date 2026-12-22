import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, STRUCT } from '../src/sim/world.js';
import {
  NPC_CAMP_MIN_OASIS_DISTANCE,
  NPC_CAMP_MIN_SEPARATION,
  NPC_OASIS_MIN_BUILD_DISTANCE,
  findNpcExpansionLot,
  findOrganicModularSpot,
  npcDistanceFromOasis,
  scoreOrganicModularSpot
} from '../src/sim/city-grid.js';
import { assessRefugeeStay } from '../src/sim/refugee-stay.js';
import {
  acceptVisitorAsResident,
  getVisitorBadgeInfo,
  pickCampTile,
  shelterRefugee,
  spawnVisitor,
  stepVisitors
} from '../src/sim/visitors.js';
import { summonCaravanNow } from '../src/sim/commerce.js';
import { spawnVillagerForTest } from '../src/sim/village.js';
import {
  buildContextualChips,
  buildInitialChipsForNpc,
  buildLlmMessages,
  generateInstantReply
} from '../src/sim/npc-dialogue.js';

function stormWorld() {
  const w = createWorld({ size: 64, seed: 42, startMode: 'oasis' });
  w.day = 3;
  w.weather = 'sandstorm';
  return w;
}

function addGrowingCrops(w, count = 2) {
  let placed = 0;
  for (let y = 4; y < w.size - 4 && placed < count; y++) {
    for (let x = 4; x < w.size - 4 && placed < count; x++) {
      const idx = y * w.size + x;
      if (w.struct[idx] !== STRUCT.NONE) continue;
      if (npcDistanceFromOasis(w, x, y) < NPC_OASIS_MIN_BUILD_DISTANCE) continue;
      w.struct[idx] = STRUCT.CROP;
      w.crops[idx] = 0.5;
      placed += 1;
    }
  }
  assert.equal(placed, count);
}

test('refugiado: abrigo sempre, permanência só com comida boa + produção ativa', () => {
  const w = stormWorld();
  const ref = spawnVisitor(w, { archetype: 'refugee' });
  assert.ok(npcDistanceFromOasis(w, ref.campX, ref.campY) >= NPC_CAMP_MIN_OASIS_DISTANCE);

  let assessment = assessRefugeeStay(w);
  assert.equal(assessment.canStay, false);
  assert.deepEqual(assessment.missing, ['food', 'production']);
  assert.equal(acceptVisitorAsResident(w, ref.id).reason, 'refugee_conditions');
  assert.equal(w.visitors.some((v) => v.id === ref.id), true, 'não vira morador nem some');

  const shelter = shelterRefugee(w, ref.id);
  assert.equal(shelter.ok, true);
  assert.equal(ref.archetype, 'refugee', 'identidade de refugiado não vira visitante genérico');
  assert.equal(ref.sheltered, true);
  assert.equal(getVisitorBadgeInfo(ref, w).text, '⛺ Abrigado');
  assert.match(w.lastVisitorToast, /falta estoque de comida.*produção/);

  // Só comida não basta.
  w.food = assessment.foodNeeded;
  assessment = assessRefugeeStay(w);
  assert.equal(assessment.foodGood, true);
  assert.equal(assessment.productionActive, false);
  assert.equal(acceptVisitorAsResident(w, ref.id).reason, 'refugee_conditions');

  // Só produção também não basta.
  w.food = 0;
  addGrowingCrops(w, 2);
  assessment = assessRefugeeStay(w);
  assert.equal(assessment.foodGood, false);
  assert.equal(assessment.productionActive, true);
  assert.equal(acceptVisitorAsResident(w, ref.id).reason, 'refugee_conditions');

  // Os dois juntos liberam, e a casa nasce em lote organizado com recuo.
  w.food = assessment.foodNeeded;
  assert.equal(assessRefugeeStay(w).canStay, true);
  assert.equal(getVisitorBadgeInfo(ref, w).text, '🏠 Quer morar');
  const accepted = acceptVisitorAsResident(w, ref.id);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.selfBuilt, true);
  const hutX = accepted.hutIdx % w.size;
  const hutY = Math.floor(accepted.hutIdx / w.size);
  assert.ok(npcDistanceFromOasis(w, hutX, hutY) >= NPC_OASIS_MIN_BUILD_DISTANCE);
  assert.ok(accepted.lot?.modules?.length >= 1, 'cabana registrada em lote da expansão');
});

test('chat do refugiado separa abrigo temporário de ficar de vez', () => {
  const w = stormWorld();
  const ref = spawnVisitor(w, { archetype: 'refugee' });

  const greeting = generateInstantReply({ npc: ref, world: w, playerText: 'oi', locale: 'pt-BR' });
  assert.equal(greeting.topic, 'visitor_asylum');
  assert.match(greeting.replyText, /abrigar perto do fogo até passar/);
  assert.match(greeting.replyText, /Não quero pesar na despensa/);
  assert.ok(greeting.chips.some((c) => c.action === 'shelter_refugee'));
  assert.equal(greeting.chips.some((c) => c.action === 'accept_visitor'), false);
  assert.ok(buildInitialChipsForNpc(ref, 'pt-BR', w).some((c) => c.action === 'shelter_refugee'));

  const earlyInvite = generateInstantReply({
    npc: ref,
    world: w,
    playerText: 'pode ficar de vez',
    locale: 'pt-BR'
  });
  assert.equal(earlyInvite.action, 'accept_visitor');
  assert.match(earlyInvite.replyText, /ainda não dá pra ficar de vez/);
  assert.match(earlyInvite.replyText, /estoque de comida bom \(0\/12\) e produção/);

  shelterRefugee(w, ref.id);
  const conditions = generateInstantReply({
    npc: ref,
    world: w,
    playerText: 'o que falta pra ficar?',
    locale: 'pt-BR'
  });
  assert.equal(conditions.topic, 'visitor_sheltered_waiting');
  assert.match(conditions.replyText, /só posso me abrigar da tempestade/);
  assert.match(conditions.usedFacts[0], /ficar de vez ainda não dá/);
  assert.equal(buildContextualChips({ npc: ref, world: w, locale: 'pt-BR' })
    .some((c) => c.action === 'accept_visitor'), false);

  const llm = buildLlmMessages({ npc: ref, world: w, playerText: 'oi', locale: 'pt-BR' });
  assert.match(llm[0].content, /Não prometa morar de vez/);

  w.food = 12;
  addGrowingCrops(w, 2);
  const eligible = generateInstantReply({ npc: ref, world: w, playerText: 'oi', locale: 'pt-BR' });
  assert.equal(eligible.topic, 'visitor_ask_house');
  assert.match(eligible.replyText, /dá pra eu ficar de vez/);
  assert.ok(eligible.chips.some((c) => c.action === 'accept_visitor'));
});

test('refugiado abrigado não parte na tempestade e volta com a mesma regra', () => {
  const w = stormWorld();
  const ref = spawnVisitor(w, { archetype: 'refugee' });
  shelterRefugee(w, ref.id);
  ref.campBuilt = true;
  ref.stayTimer = 0.1;
  stepVisitors(w, 1);
  assert.equal(w.visitors.some((v) => v.id === ref.id), true, 'não é posto pra fora na tempestade');
  assert.ok(ref.stayTimer >= 30);

  w.weather = 'dry';
  ref.stayTimer = 0.1;
  stepVisitors(w, 1);
  assert.equal(w.visitors.some((v) => v.id === ref.id), false);
  const returning = w.returningVisitors.find((v) => v.catalogId === ref.catalogId);
  assert.ok(returning);
  assert.equal(returning.stormRefugee, true);
  assert.equal(returning.sheltered, true);
  assert.match(returning.promiseText, /despensa e a produção/);
});

test('expansão NPC: acampamentos, caravana e cabanas respeitam recuo e separação', () => {
  const w = stormWorld();
  const visitor = spawnVisitor(w, { archetype: 'passerby' });
  assert.ok(npcDistanceFromOasis(w, visitor.campX, visitor.campY) >= NPC_CAMP_MIN_OASIS_DISTANCE);

  const caravan = summonCaravanNow(w, 'm_zahir');
  assert.ok(npcDistanceFromOasis(w, caravan.campX, caravan.campY) >= NPC_CAMP_MIN_OASIS_DISTANCE);
  assert.ok(
    Math.hypot(caravan.campX - visitor.campX, caravan.campY - visitor.campY) >= NPC_CAMP_MIN_SEPARATION,
    'caravana não monta colada no acampamento do visitante'
  );

  const nextCamp = pickCampTile(w, 99, { job: 'keeper' });
  assert.ok(npcDistanceFromOasis(w, nextCamp.x, nextCamp.y) >= NPC_CAMP_MIN_OASIS_DISTANCE);
  assert.ok(Math.hypot(nextCamp.x - visitor.campX, nextCamp.y - visitor.campY) >= NPC_CAMP_MIN_SEPARATION);
  assert.ok(Math.hypot(nextCamp.x - caravan.campX, nextCamp.y - caravan.campY) >= NPC_CAMP_MIN_SEPARATION);

  const lot = findNpcExpansionLot(w, 'farmer');
  assert.ok(lot);
  assert.ok(npcDistanceFromOasis(w, lot.x, lot.y) >= NPC_OASIS_MIN_BUILD_DISTANCE);
  for (const [sx, sy] of lot.shape) {
    const cx = lot.originX + sx * 7 + 3;
    const cy = lot.originY + sy * 7 + 3;
    assert.ok(npcDistanceFromOasis(w, cx, cy) >= NPC_OASIS_MIN_BUILD_DISTANCE);
  }
});

test('aldeões automáticos escolhem lugar orgânico por score sem colar no oásis', () => {
  const scoredWorld = createWorld({ size: 64, seed: 42, startMode: 'oasis' });
  const organic = findOrganicModularSpot(scoredWorld, 'generalist');
  assert.ok(organic, 'mapa comum 64 também tem busca orgânica, não só mapa grande');
  assert.equal(organic.organic, true);
  assert.ok(Number.isFinite(organic.score));
  assert.ok(organic.oasisDistance >= NPC_OASIS_MIN_BUILD_DISTANCE);
  for (const key of ['ring', 'cohesion', 'lotAdjacency', 'road', 'terrain', 'jobAffinity', 'organicShape']) {
    assert.ok(Number.isFinite(organic.scoreBreakdown[key]), `score explica ${key}`);
  }
  const rescored = scoreOrganicModularSpot(scoredWorld, 'generalist', organic.originX, organic.originY);
  assert.equal(rescored.score, organic.score, 'score é determinístico para o mesmo lugar');
  assert.equal(
    scoreOrganicModularSpot(scoredWorld, 'generalist', scoredWorld.wellX - 3, scoredWorld.wellY - 3),
    null,
    'lugar colado no oásis é barrado antes do score'
  );
  const w = createWorld({ size: 64, seed: 42, startMode: 'oasis' });
  const homes = [];
  for (let i = 0; i < 4; i++) {
    const villager = spawnVillagerForTest(w);
    const hx = villager.homeIdx % w.size;
    const hy = Math.floor(villager.homeIdx / w.size);
    homes.push({ hx, hy });
    assert.ok(
      npcDistanceFromOasis(w, hx, hy) >= NPC_OASIS_MIN_BUILD_DISTANCE,
      `cabana ${i} a ${npcDistanceFromOasis(w, hx, hy)} tiles do oásis`
    );
  }
  for (let i = 0; i < homes.length; i++) {
    for (let j = i + 1; j < homes.length; j++) {
      assert.ok(Math.hypot(homes[i].hx - homes[j].hx, homes[i].hy - homes[j].hy) >= 7);
    }
  }
  const npcLots = w.lots.filter((lot) => !lot.isOasis);
  assert.ok(npcLots.length >= 4, 'lugar orgânico continua registrado como lote da vila');
  const alignedPairs = homes.filter((home, i) => homes.some((other, j) =>
    j > i && (Math.abs(home.hx - other.hx) <= 1 || Math.abs(home.hy - other.hy) <= 1)));
  assert.ok(alignedPairs.length < homes.length, 'score orgânico não empilha todo mundo numa fileira reta');
});
