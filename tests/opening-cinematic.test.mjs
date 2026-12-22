import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  OPENING_DURATION_MS,
  openingFrameAt,
  shouldPlayOpening
} from '../src/ui/opening-cinematic.js';
import { createTutorialState, normalizeTutorialState } from '../src/sim/tutorial.js';

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const landing = readFileSync(new URL('../src/ui/landing.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');
const bridge = readFileSync(new URL('../public/engine/99-dewkeeper-bridge.js', import.meta.url), 'utf8');

test('abertura só em vale novo com tutorial ativo e cena não vista', () => {
  const world = { tutorial: createTutorialState() };
  assert.equal(shouldPlayOpening(world, { isNew: true }), true);
  assert.equal(shouldPlayOpening(world, { isNew: false }), false);
  world.tutorial.openingSeen = true;
  assert.equal(shouldPlayOpening(world, { isNew: true }), false);
  world.tutorial.openingSeen = false;
  world.tutorial.skipped = true;
  assert.equal(shouldPlayOpening(world, { isNew: true }), false);
});

test('openingSeen persiste na normalização do save', () => {
  assert.equal(createTutorialState().openingSeen, false);
  assert.equal(normalizeTutorialState({ active: true, openingSeen: true }).openingSeen, true);
  assert.equal(normalizeTutorialState(null).openingSeen, true);
});

test('linha do tempo: mapa inteiro -> oásis -> jogo vivo -> Guardião acorda', () => {
  const start = openingFrameAt(0);
  assert.equal(start.mapScale < 1.1, true);
  assert.equal(start.blackOpacity, 1);
  assert.equal(start.caption, 0);
  assert.equal(start.revealHud, false);

  const mapZoom = openingFrameAt(5000);
  assert.equal(mapZoom.mapScale > 2 && mapZoom.mapScale < 3.1, true);
  assert.equal(mapZoom.mapOpacity, 1);
  assert.equal(mapZoom.caption, 1);

  const dissolve = openingFrameAt(6800);
  assert.equal(dissolve.mapOpacity < 0.6, true);
  assert.equal(dissolve.zoom > 0.58 && dissolve.zoom < 0.82, true);
  assert.equal(dissolve.turn > Math.PI * 0.16 && dissolve.turn < Math.PI * 0.25, true);
  assert.equal(dissolve.wake, false);

  const wake = openingFrameAt(8000);
  assert.equal(wake.wake, true);
  assert.equal(wake.caption, 2);

  const end = openingFrameAt(OPENING_DURATION_MS);
  assert.equal(end.done, true);
  assert.equal(end.zoom, 1);
  assert.equal(end.turn, Math.PI * 0.25);
  assert.equal(end.letterbox, 0);
  assert.equal(end.revealHud, true);
});

test('abertura suave: sem salto de zoom, giro ou escala do mapa', () => {
  let prev = openingFrameAt(0);
  for (let ms = 100; ms <= OPENING_DURATION_MS; ms += 100) {
    const f = openingFrameAt(ms);
    assert.ok(Math.abs(f.zoom - prev.zoom) < 0.02, `zoom saltou em ${ms}ms`);
    assert.ok(Math.abs(f.turn - prev.turn) < 0.012, `giro saltou em ${ms}ms`);
    assert.ok(f.mapScale / prev.mapScale < 1.04, `mapa saltou em ${ms}ms`);
    prev = f;
  }
  // giro total pequeno: começa perto do ângulo final
  assert.ok(openingFrameAt(0).turn > Math.PI * 0.15);
  assert.ok(openingFrameAt(OPENING_DURATION_MS).mapScale <= 3.1);
});

test('movimento reduzido: cena curta, sem zoom de mapa', () => {
  const mid = openingFrameAt(700, { reducedMotion: true });
  assert.equal(mid.mapScale, 1);
  assert.equal(mid.zoom, 1);
  assert.equal(openingFrameAt(1400, { reducedMotion: true }).done, true);
});

test('fiação: vale novo marca isNew, save antigo não; simulação espera a cena', () => {
  assert.match(landing, /onEnterWorld\?\.\(freshWorld, slotId, slotName, \{ isNew: true \}\)/);
  assert.match(landing, /onEnterWorld\?\.\(loaded, slotId, playName, \{ isNew: false \}\)/);
  assert.match(main, /maybePlayOpening\(\{ isNew \}\)/);
  assert.match(main, /const simDt = openingActive \? 0/);
  assert.match(main, /world\.tutorial\.openingSeen = true/);
  assert.match(bridge, /function setOpeningCamera\(zoom, turnRad\)/);
  assert.match(bridge, /function wakeGuardian\(text\)/);
  assert.match(css, /body\.opening-active #hudRoot/);
  assert.match(css, /\.opening-cinematic \{/);
});
