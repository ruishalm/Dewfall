import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const hud = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

test('sistemas separados: Diário do Vale, Vila e Guardião (sem Ofícios & Álbum)', () => {
  assert.match(hud, /Diário do Vale/);
  assert.match(hud, /data-diario-tab="moradores"/);
  assert.match(hud, /data-diario-tab="fauna"/);
  assert.match(hud, /data-diario-tab="colecao"/);
  assert.match(hud, /data-vila-tab="especialistas"/);
  assert.match(hud, /data-vila-tab="estoque"/);
  assert.match(hud, /data-vila-tab="prestigio"/);
  assert.match(hud, /Profissão do Guardião/);
  assert.match(hud, /Mudar visual do Guardião/);
  assert.doesNotMatch(hud, /Ofícios & Álbum|Ofícios & Coleção/);
});

test('entradas mobile fixas e rotuladas Diário/Vila/Guardião', () => {
  assert.match(hud, /id="btnMobDiario"[^>]*>📖<span>Diário<\/span>/);
  assert.match(hud, /id="btnMobVila"[^>]*>🏠<span>Vila<\/span>/);
  assert.match(hud, /id="btnMobGuardiao"[^>]*>🎭<span>Guardião<\/span>/);
  assert.doesNotMatch(css, /#btnMobInventory, #btnMobProf \{ display: none/);
});

test('dot de novidade persistente apaga ao abrir a aba certa', () => {
  assert.match(hud, /dewkeeper_ux_seen_v1/);
  assert.match(hud, /data-dot="diario"/);
  assert.match(hud, /data-dot="vila"/);
  assert.match(hud, /data-dot="guardiao"/);
  assert.match(hud, /markSeen\(diarioTab/);
  assert.match(hud, /markSeen\('pesquisa'/);
  assert.match(hud, /markSeen\('profissao'/);
});

test('toast de descoberta é clicável e abre a aba certa', () => {
  assert.match(main, /panel: 'diario', tab: 'colecao'/);
  assert.match(main, /panel: 'diario', tab: 'fauna'/);
  assert.match(hud, /Toque para ver/);
});

test('mini-árvore por pilar com pré-requisito, custo e bloqueio escritos', () => {
  assert.match(hud, /Água & Terra/);
  assert.match(hud, /Vila & Obra/);
  assert.match(hud, /Forja & Despensa/);
  assert.match(hud, /Requer antes:/);
  assert.match(hud, /Bloqueada:/);
  assert.match(hud, /tech-chain/);
});

test('estoque com nomes visíveis e prestígio explicado', () => {
  for (const name of ['Lenha', 'Pão', 'Palha', 'Minério', 'Carvão', 'Ferramentas']) {
    assert.match(hud, new RegExp(`name: '${name}'`));
  }
  assert.match(hud, /Prestígio é o placar de prosperidade/);
});

test('grade compacta, filtro de raridade com rótulo e bloqueado sem sino', () => {
  assert.match(css, /\.ux-grid \{ display: grid; grid-template-columns: repeat\(5/);
  assert.match(css, /max-width: 720px[\s\S]*?\.ux-grid \{ grid-template-columns: repeat\(3/);
  assert.match(hud, /RARITY_META\[r\]\.label/);
  assert.doesNotMatch(hud, /❔/);
  assert.match(hud, /ux-silhouette/);
});

test('painel mobile é bottom-sheet, fecha tocando fora e títulos legíveis', () => {
  assert.match(css, /max-width: 720px[\s\S]*?\.ux-panel \{[\s\S]*?bottom: 0/);
  assert.match(hud, /uxBackdrop\?\.addEventListener\('click', closeUxPanels\)/);
  assert.match(css, /--font-readable/);
  assert.match(css, /\.ux-panel, \.mob-nav-btn/);
});

const adapter = readFileSync(new URL('../src/render/engine3d-adapter.js', import.meta.url), 'utf8');
const bridge = readFileSync(new URL('../public/engine/99-dewkeeper-bridge.js', import.meta.url), 'utf8');
const movement = readFileSync(new URL('../public/engine/07-physics-movement.js', import.meta.url), 'utf8');

test('plantio: vermelho só inválido; válido fora do alcance é âmbar anda-até-lá', () => {
  assert.match(main, /setTouchAimState\?\.\(!valid \? 'invalid' : inReach \? 'valid' : 'reach'\)/);
  assert.match(main, /anda até lá/);
  assert.match(adapter, /reach: '#fbbf24'/);
  assert.match(bridge, /plantState = !valid \? 'invalid' : hoverPreview\.inReach === false \? 'reach' : 'valid'/);
  assert.doesNotMatch(bridge, /canPlantHere = valid && hoverPreview\.inReach !== false/);
});

test('rotação mobile cancela toque preso e recalcula viewport assentado', () => {
  assert.match(adapter, /orientationchange/);
  assert.match(adapter, /visualViewport/);
  assert.match(adapter, /ResizeObserver/);
  assert.match(adapter, /cancelActivePointers\(\)/);
  assert.match(adapter, /dispatchEvent\(new Event\('resize'\)\)/);
  assert.match(main, /onViewportChange\(\)[\s\S]*?refreshHoverPreview\(\)/);
  assert.match(hud, /orientationchange', resetJoystick/);
  assert.match(css, /max-height: 500px\) and \(orientation: landscape\)[\s\S]*?\.tutorial-card \{ top:/);
});

test('mobile: arrastar só posiciona; câmera gira nos botões ⟲ ⟳', () => {
  assert.match(hud, /id="btnTouchRotL"[^>]*>⟲<\/button>/);
  assert.match(hud, /id="btnTouchRotR"[^>]*>⟳<\/button>/);
  assert.match(hud, /wireTouchRotate\('#btnTouchRotL', \(\) => handlers\.onRotateLeft\?\.\(\)\)/);
  assert.match(hud, /wireTouchRotate\('#btnTouchRotR', \(\) => handlers\.onRotateRight\?\.\(\)\)/);
  assert.match(css, /\.touch-camera-btn \{[\s\S]*?width: 48px;[\s\S]*?height: 48px;/);
  // PULAR oculto no mobile; ⟲ ⟳ discretos/transparentes, reforçam ao tocar.
  assert.doesNotMatch(hud, /btnTouchJump|>PULAR<\/button>/);
  assert.doesNotMatch(css, /\.touch-jump/);
  assert.match(css, /\.touch-camera-btn \{[\s\S]*?background: rgba\(28, 22, 17, 0\.28\);[\s\S]*?border: 1px solid rgba\(232, 192, 125, 0\.22\);/);
  assert.match(css, /\.touch-camera-btn:active \{[\s\S]*?background: rgba\(232, 192, 125, 0\.45\);/);
  assert.match(bridge, /ENGINE_TUNING\.touchDragRotatesCamera = false/);
  assert.match(movement, /dragRotatesCam = e\.pointerType !== 'touch' \|\| ENGINE_TUNING\.touchDragRotatesCamera !== false/);
  assert.match(movement, /if \(dragRotatesCam\) dragCameraTurn\(dx\)/);
});
