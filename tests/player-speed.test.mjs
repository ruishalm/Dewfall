import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const movement = fs.readFileSync(new URL('../public/engine/07-physics-movement.js', import.meta.url), 'utf8');
const interior = fs.readFileSync(new URL('../src/render/interior-view.js', import.meta.url), 'utf8');
const charEditor = fs.readFileSync(new URL('../src/ui/char-editor.js', import.meta.url), 'utf8');

test('velocidade do guardião fica na metade, com cadência proporcional', () => {
  assert.match(movement, /const baseSpeed = isSprinting \? 102\.5 : 62;/);
  assert.match(movement, /player\.walkPhase \+= dt \* \(isSprinting \? 8\.5 : 6\);/);
  assert.match(interior, /const speed = 1\.75;/);
  assert.match(interior, /player\.walkPhase \+= dt \* 5\.5;/);
  assert.match(charEditor, /walkPhase \+= dt \* 3\.75;/);

  // Mapa externo padrão: 1080 células × VOX 2 = 2160 unidades de mundo.
  assert.equal(2160 / 62, 2160 / (124 / 2));
  assert.ok(Math.abs((2160 / 62) - 34.84) < 0.01, 'andar cruza o mapa em ~34,8 s');
  assert.ok(Math.abs((2160 / 102.5) - 21.07) < 0.01, 'correr cruza o mapa em ~21,1 s');
});
