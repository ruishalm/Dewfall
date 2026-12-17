import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const movement = fs.readFileSync(new URL('../public/engine/07-physics-movement.js', import.meta.url), 'utf8');
const interior = fs.readFileSync(new URL('../src/render/interior-view.js', import.meta.url), 'utf8');
const charEditor = fs.readFileSync(new URL('../src/ui/char-editor.js', import.meta.url), 'utf8');
const bridge = fs.readFileSync(new URL('../public/engine/99-dewkeeper-bridge.js', import.meta.url), 'utf8');
const tuning = fs.readFileSync(new URL('../public/engine/06-fluids-weather.js', import.meta.url), 'utf8');

test('velocidade do guardião fica na metade, com cadência proporcional', () => {
  // Engine genérica lê ENGINE_TUNING; a metade do DewKeeper mora na bridge local,
  // fora da cópia sincronizada, para o engine:sync não desfazer.
  assert.match(tuning, /playerWalkSpeed: 124,/);
  assert.match(tuning, /playerSprintSpeed: 205,/);
  assert.match(movement, /ENGINE_TUNING\.playerSprintSpeed/);
  assert.match(movement, /ENGINE_TUNING\.playerWalkCadence/);
  assert.match(bridge, /ENGINE_TUNING\.playerWalkSpeed = 62;/);
  assert.match(bridge, /ENGINE_TUNING\.playerSprintSpeed = 102\.5;/);
  assert.match(bridge, /ENGINE_TUNING\.playerWalkCadence = 6;/);
  assert.match(bridge, /ENGINE_TUNING\.playerSprintCadence = 8\.5;/);
  assert.match(interior, /const speed = 1\.75;/);
  assert.match(interior, /player\.walkPhase \+= dt \* 5\.5;/);
  assert.match(charEditor, /walkPhase \+= dt \* 3\.75;/);

  // Mapa externo padrão: 1080 células × VOX 2 = 2160 unidades de mundo.
  assert.equal(2160 / 62, 2160 / (124 / 2));
  assert.ok(Math.abs((2160 / 62) - 34.84) < 0.01, 'andar cruza o mapa em ~34,8 s');
  assert.ok(Math.abs((2160 / 102.5) - 21.07) < 0.01, 'correr cruza o mapa em ~21,1 s');
});
