import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import {
  notifyTutorial, currentMission, epilogueAvailable, skipTutorial
} from '../src/sim/tutorial.js';
import { spawnTutorialRui, acceptVisitorAsResident, applyVisitorChatProgress, stepVisitors } from '../src/sim/visitors.js';
import { canDirectorAllowArrival } from '../src/sim/npc-director.js';
import { generateInstantReply, retrieveGuideFacts, buildInitialChipsForNpc } from '../src/sim/npc-dialogue.js';

function tutorialWorld() {
  return createWorld({ size: 64, seed: 777, startMode: 'oasis', tutorial: true });
}

test('vale novo de tutorial começa zerado de recursos', () => {
  const w = tutorialWorld();
  assert.equal(w.tutorial.active, true);
  assert.equal(w.bucketWater, 0);
  assert.equal(w.seeds, 0);
  assert.equal(w.wood, 0);
  assert.equal(w.firewood, 0);
  assert.equal(w.food, 0);
  assert.equal(w.stone, 0);
  assert.ok(Object.values(w.seedBank).every((n) => n === 0));
  assert.equal(currentMission(w.tutorial).id, 'walk');
});

test('sem tutorial pedido, mundo nasce sem missões e com recursos normais', () => {
  const w = createWorld({ size: 64, seed: 777, startMode: 'oasis' });
  assert.equal(w.tutorial.active, false);
  assert.equal(w.tutorial.completed, true);
  assert.ok(w.seeds > 0);
  assert.equal(currentMission(w.tutorial), null);
});

test('missões dão o insumo da próxima e tutorial fecha na 6', () => {
  const w = tutorialWorld();
  notifyTutorial(w, { kind: 'move', x: 10, y: 10 });
  notifyTutorial(w, { kind: 'move', x: 15, y: 10 });
  assert.equal(w.tutorial.done.walk, true);
  assert.equal(w.food, 1);

  notifyTutorial(w, { kind: 'tool', action: 'refill' });
  notifyTutorial(w, { kind: 'tool', action: 'water' });
  notifyTutorial(w, { kind: 'tool', action: 'water' });
  assert.equal(w.tutorial.done.water, undefined);
  notifyTutorial(w, { kind: 'tool', action: 'water' });
  assert.equal(w.tutorial.done.water, true);
  assert.ok(w.seeds >= 6, 'quest de regar entrega sementes pra plantar');
  assert.ok(w.seedBank.algaroba >= 3);

  notifyTutorial(w, { kind: 'tool', action: 'plant' });
  assert.ok(w.wood >= 3, 'quest de plantar entrega madeira pra cabana');

  notifyTutorial(w, { kind: 'tool', action: 'hut' });
  assert.equal(w.tutorial.completed, false, 'ainda falta descansar');
  const events = notifyTutorial(w, { kind: 'rest' });
  assert.equal(w.tutorial.completed, true);
  assert.equal(w.tutorial.active, false);
  assert.ok(events.some((e) => e.type === 'tutorial_complete'));
  assert.equal(epilogueAvailable(w), true, 'epílogo opcional liberado');
});

test('não-linear e recompensa idempotente', () => {
  const w = tutorialWorld();
  notifyTutorial(w, { kind: 'tool', action: 'plant' });
  const wood = w.wood;
  notifyTutorial(w, { kind: 'tool', action: 'plant' });
  assert.equal(w.wood, wood, 'recompensa não duplica');
  assert.equal(currentMission(w.tutorial).id, 'walk', 'cartão volta pra pendente, sem refazer');
});

test('pular encerra tudo sem epílogo', () => {
  const w = tutorialWorld();
  skipTutorial(w);
  assert.equal(w.tutorial.active, false);
  assert.equal(epilogueAvailable(w), false);
  assert.deepEqual(notifyTutorial(w, { kind: 'rest' }), []);
});

test('Rui jacaré: exceção só do epílogo, nunca fica nem entra pra vila', () => {
  const w = tutorialWorld();
  // ritmo normal continua barrando visitante no começo
  assert.equal(canDirectorAllowArrival(w, 'visitor'), false);

  const rui = spawnTutorialRui(w);
  assert.equal(rui.name, 'Rui');
  assert.equal(rui.species, 'lizard');
  assert.equal(rui.appearance.outfitColor, '#111111');
  assert.equal(rui.neverSettles, true);
  assert.equal(spawnTutorialRui(w), rui, 'não duplica');

  assert.equal(acceptVisitorAsResident(w, rui.id).ok, false);
  assert.equal(applyVisitorChatProgress(rui, w, { playerText: 'fica aqui', gaveGift: true }).readyToSettle, false);

  // partida dele não vira promessa de voltar como morador
  rui.stayTimer = 0.01;
  rui.campBuilt = true;
  stepVisitors(w, 0.5);
  assert.equal(w.visitors.some((v) => v.id === rui.id), false);
  assert.equal(w.returningVisitors.some((v) => v.name === 'Rui'), false);
  assert.equal(w.villagers.some((v) => v.name === 'Rui'), false);
});

test('micro-RAG do Rui ensina e fecha com a pergunta dele', () => {
  const w = tutorialWorld();
  const rui = spawnTutorialRui(w);
  assert.ok(retrieveGuideFacts('como encho o balde no poço?').length > 0);
  const res = generateInstantReply({ npc: rui, world: w, playerText: 'como planto onde o anel fica verde?' });
  assert.match(res.replyText, /verde/);
  assert.match(res.replyText, /Tem mais alguma pergunta sobre o jogo\?$/);
  const chips = buildInitialChipsForNpc(rui, 'pt-BR');
  assert.ok(chips.every((c) => c.action !== 'accept_visitor'), 'sem chip de convidar pra morar');
});
