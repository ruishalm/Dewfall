/**
 * Lista aprovada (dez/2026): ritmo de chegadas, tempo pausa/2× e
 * cancelamento de ferramenta.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, STRUCT, recomputeStats } from '../src/sim/world.js';
import {
  ARRIVAL_PACING,
  canDirectorAllowArrival,
  hasForeignGuest,
  hasMinimumOasis,
  recordDirectorArrival
} from '../src/sim/npc-director.js';
import { spawnVisitor, acceptVisitorAsResident, stepVisitors } from '../src/sim/visitors.js';
import { stepCaravanSystem } from '../src/sim/commerce.js';
import {
  TIME_MODE_SPEED,
  speedForTimeMode,
  togglePauseMode,
  timeModeForSpeedMultiplier,
  shouldCancelTool
} from '../src/ui/time-controls.js';

function oasisWorld() {
  const w = createWorld({ size: 64, seed: 4242, startMode: 'oasis' });
  w.day = 2;
  w.simTime = 700;
  w.oasisPhase = 2;
  return w;
}

test('solidão no começo: sem visitante no dia 1 nem sem oásis mínimo', () => {
  const w = createWorld({ size: 64, seed: 4242, startMode: 'oasis' });
  assert.equal(hasMinimumOasis(w), false);
  assert.equal(canDirectorAllowArrival(w, 'visitor'), false);
  w.day = 5;
  w.simTime = 5000;
  assert.equal(canDirectorAllowArrival(w, 'visitor'), false, 'sem verde mínimo, ninguém aparece');
  w.stats = { ...w.stats, vegCount: ARRIVAL_PACING.minVegCount, treeCount: 5, bushCount: 3 };
  assert.equal(hasMinimumOasis(w), true);
  assert.equal(canDirectorAllowArrival(w, 'visitor'), true);
});

test('um estrangeiro por vez: visitante bloqueia caravana e outro visitante', () => {
  const w = oasisWorld();
  w.day = 12;
  w.villagers = [{ id: 1 }, { id: 2 }, { id: 3 }];
  w.stats = { ...w.stats, hutCount: 3 };
  assert.equal(canDirectorAllowArrival(w, 'caravan'), true);
  w.visitors = [{ id: 'vis_1' }];
  assert.equal(hasForeignGuest(w), true);
  assert.equal(canDirectorAllowArrival(w, 'caravan'), false);
  assert.equal(canDirectorAllowArrival(w, 'visitor'), false);
  w.visitors = [];
  w.caravan = { active: true };
  assert.equal(canDirectorAllowArrival(w, 'visitor'), false, 'caravana acampada bloqueia visitante');
});

test('mercador só depois do dia 10 e com vila mínima', () => {
  const w = oasisWorld();
  w.day = 10;
  w.villagers = [{ id: 1 }, { id: 2 }, { id: 3 }];
  w.stats = { ...w.stats, hutCount: 3 };
  assert.equal(canDirectorAllowArrival(w, 'caravan'), false, 'dia 10 ainda não');
  w.day = 11;
  assert.equal(canDirectorAllowArrival(w, 'caravan'), true);
  w.villagers = [{ id: 1 }, { id: 2 }];
  assert.equal(canDirectorAllowArrival(w, 'caravan'), false, 'vila mínima: 3 moradores');
  w.villagers.push({ id: 3 });
  w.stats = { ...w.stats, hutCount: 2 };
  assert.equal(canDirectorAllowArrival(w, 'caravan'), false, 'vila mínima: 3 cabanas');

  // sistema da caravana respeita o diretor mesmo com cooldown zerado
  const early = oasisWorld();
  early.caravan = { active: false, cooldown: 0, stayTimer: 0, x: early.wellX, y: early.wellY, offerIdx: 0 };
  stepCaravanSystem(early, 1);
  assert.equal(early.caravan.active, false);
});

test('respiro de um dia entre chegadas', () => {
  const w = oasisWorld();
  recordDirectorArrival(w, 'visitor', 'Alguém');
  w.visitors = [];
  assert.equal(canDirectorAllowArrival(w, 'visitor'), false);
  w.simTime += ARRIVAL_PACING.secondsBetweenArrivals;
  assert.equal(canDirectorAllowArrival(w, 'visitor'), true);
});

test('morador constrói a própria casa quando não há cabana de acolhida', () => {
  const w = oasisWorld();
  const visitor = spawnVisitor(w, { archetype: 'passerby' });
  const before = w.struct.filter((s) => s === STRUCT.HUT).length;
  const res = acceptVisitorAsResident(w, visitor.id);
  assert.equal(res.ok, true);
  assert.equal(res.selfBuilt, true);
  assert.equal(w.struct[res.hutIdx], STRUCT.HUT);
  assert.equal(w.struct.filter((s) => s === STRUCT.HUT).length, before + 1);
  assert.equal(w.villagers.some((v) => v.id === res.villager.id && v.homeIdx === res.hutIdx), true);
  recomputeStats(w);
  assert.ok(w.stats.hutCount >= 1);
});

test('visitante que volta espera se já houver estrangeiro', () => {
  const w = oasisWorld();
  w.visitors = [{ id: 'vis_9', name: 'Quem já está', campX: 10, campY: 10 }];
  w.returningVisitors = [{ catalogId: 'x', name: 'Quem volta', returnDay: 2, archetype: 'passerby' }];
  stepVisitors(w, 0.5);
  assert.equal(w.returningVisitors.length, 1, 'continua esperando, não some');
  assert.equal(w.visitors.length, 1);
});

test('tempo: pausa, normal e teto de 2×', () => {
  assert.deepEqual(TIME_MODE_SPEED, { pause: 0, play: 1, fast: 2 });
  assert.equal(speedForTimeMode('fast'), 2);
  assert.equal(speedForTimeMode('turbo'), 1);
  assert.equal(togglePauseMode('play'), 'pause');
  assert.equal(togglePauseMode('pause'), 'play');
  assert.equal(timeModeForSpeedMultiplier(5), 'fast', 'debug antigo não passa de 2×');
  assert.equal(timeModeForSpeedMultiplier(0), 'pause');
});

test('cancelamento: Esc/botão direito volta ao Cursor, no Cursor não faz nada', () => {
  assert.equal(shouldCancelTool({ placingBuild: true, panMode: false }), true);
  assert.equal(shouldCancelTool({ placingSculptureId: 'a', panMode: false }), true);
  assert.equal(shouldCancelTool({ panMode: false }), true, 'ferramenta ativa cancela');
  assert.equal(shouldCancelTool({ panMode: true }), false, 'já no Cursor');
  assert.equal(shouldCancelTool(null), false);
});
