import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const hud = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

test('sistemas separados: Diário, Vila e Guardião', () => {
  assert.match(hud, />Diário<\/span>/);
  assert.match(hud, /data-diario-tab="moradores"/);
  assert.match(hud, /data-diario-tab="fauna"/);
  assert.match(hud, /data-diario-tab="colecao"/);
  assert.match(hud, /data-vila-tab="especialistas"/);
  assert.match(hud, /data-vila-tab="estoque"/);
  assert.match(hud, /data-vila-tab="prestigio"/);
  assert.match(hud, />Profissão<\/div>/);
  assert.match(hud, />Mudar visual<\/button>/);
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
  assert.doesNotMatch(hud, /Toque para ver/);
});

test('mini-árvore por pilar com pré-requisito, custo e bloqueio escritos', () => {
  assert.match(hud, /Água & Terra/);
  assert.match(hud, /Vila & Obra/);
  assert.match(hud, /Forja & Despensa/);
  assert.match(hud, /Antes:/);
  assert.doesNotMatch(hud, /Bloqueada:/);
  assert.match(hud, /tech-chain/);
});

test('estoque com nomes visíveis e prestígio seco', () => {
  for (const name of ['Lenha', 'Pão', 'Palha', 'Minério', 'Carvão', 'Ferramentas']) {
    assert.match(hud, new RegExp(`name: '${name}'`));
  }
  assert.match(hud, /Coleção \+1 · obra na praça \+4 a \+10/);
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

test('plantio: anel verde em lugar válido mesmo longe; vermelho só inválido', () => {
  assert.match(main, /setTouchAimState\?\.\(!valid \? 'invalid' : inReach \? 'valid' : 'reach'\)/);
  assert.match(main, /anda até lá/);
  assert.match(adapter, /valid: '#4ade80', reach: '#4ade80', invalid: '#f87171'/);
  assert.match(adapter, /stroke-dasharray', touchAim\.state === 'reach'/);
  assert.match(bridge, /plantState = !valid \? 'invalid' : hoverPreview\.inReach === false \? 'reach' : 'valid'/);
  assert.match(bridge, /ringStroke = plantState === 'invalid' \? '#F87171' : '#4ADE80'/);
  assert.doesNotMatch(bridge, /ringStroke = plantState === 'valid' \? '#4ADE80' : plantState === 'reach' \? '#FBBF24'/);
  assert.doesNotMatch(bridge, /canPlantHere = valid && hoverPreview\.inReach !== false/);
});

test('tela inicial sem faixa WASD; controles dentro de Opções', () => {
  const landing = readFileSync(new URL('../src/ui/landing.js', import.meta.url), 'utf8');
  const locale = readFileSync(new URL('../src/i18n/locale.js', import.meta.url), 'utf8');
  assert.doesNotMatch(landing, /title-footer-controls/);
  assert.doesNotMatch(css, /title-footer-controls/);
  assert.match(landing, /id="landingControlsList"/);
  assert.match(landing, /landing\.controlsMove/);
  assert.match(locale, /'landing\.controlsMove': 'WASD — Andar'/);
  assert.match(locale, /'landing\.controlsInteract': 'F — Interact'/);
});

test('menu sem explicação entre parênteses nos botões', () => {
  const landing = readFileSync(new URL('../src/ui/landing.js', import.meta.url), 'utf8');
  const locale = readFileSync(new URL('../src/i18n/locale.js', import.meta.url), 'utf8');
  assert.match(landing, /id="btnOpenOptionsModal"[^>]*>OPÇÕES<\/button>/);
  assert.doesNotMatch(landing, /OPÇÕES \(|Meus Vales \(|Offline \(|Nuvem \(/);
  assert.doesNotMatch(locale, /'landing\.aiLabel': '[^']*\(/);
});

test('voltar do Android registrado nos menus principais', () => {
  const landing = readFileSync(new URL('../src/ui/landing.js', import.meta.url), 'utf8');
  const charEditor = readFileSync(new URL('../src/ui/char-editor.js', import.meta.url), 'utf8');
  const caravan = readFileSync(new URL('../src/ui/caravan-modal.js', import.meta.url), 'utf8');
  const chat = readFileSync(new URL('../src/ui/npc-chat.js', import.meta.url), 'utf8');
  const interior = readFileSync(new URL('../src/render/interior-view.js', import.meta.url), 'utf8');
  for (const id of ['landing-modal', 'hud-guardiao', 'hud-panel', 'hud-drawer', 'hud-mobile-top']) {
    assert.match(`${landing}\n${hud}`, new RegExp(`registerBackHandler\\('${id}'`));
  }
  assert.match(charEditor, /registerBackHandler\('char-editor'/);
  assert.match(caravan, /registerBackHandler\('caravan-modal'/);
  assert.match(chat, /registerBackHandler\('npc-chat'/);
  assert.match(interior, /registerBackHandler\('interior'/);
  assert.match(main, /registerBackHandler\('placement'/);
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

test('UI sem explicação entre parênteses', () => {
  const landing = readFileSync(new URL('../src/ui/landing.js', import.meta.url), 'utf8');
  assert.match(landing, />▶ CONTINUAR<\/button>/);
  assert.doesNotMatch(landing, /CONTINUAR \$\{usedCount\}|CONTINUAR \d\/3/);
  assert.doesNotMatch(landing, /CONTINUAR \(|Meus Vales \(|Nuvem \(|\(ex\.:/);
  assert.doesNotMatch(hud, /title="[^"]*\([^"]*\)"|Dormir \(|Guardião \(Era/);
  assert.doesNotMatch(main, /showToast\(`[^`]*\(\$\{/);
});


test('UI enxuta: menu seco e sem texto mastigado', () => {
  const landing = readFileSync(new URL('../src/ui/landing.js', import.meta.url), 'utf8');
  assert.match(landing, />▶ CONTINUAR<\/button>/);
  assert.match(landing, />NOVO JOGO<\/button>/);
  assert.match(landing, />COMUNIDADE<\/button>/);
  assert.match(landing, />OPÇÕES<\/button>/);
  assert.doesNotMatch(landing, /Um vale vivo|Seus 3 vales|Desperte o oásis|COMUNIDADE &|Playtest/);
  assert.doesNotMatch(hud, /Próximo passo|Toque num cartão|planta até 2 tiles|podar não mata|Prestígio é o placar/);
  assert.doesNotMatch(main, /Posicione o fantasma|Encher o balde são 2 toques|Tutorial pulado\. O vale/);
});

test('auditoria mobile: painel único, toque 44, opções touch, comunidade travada', () => {
  const landing = readFileSync(new URL('../src/ui/landing.js', import.meta.url), 'utf8');
  const editor = readFileSync(new URL('../src/ui/char-editor.js', import.meta.url), 'utf8');
  assert.match(hud, /if \(!refs\.playerProfModal\.classList\.contains\('hidden'\)\) \{ closeGuardiao\(\); return; \}/);
  assert.match(hud, /closeGuardiao\(\); closeUxPanels\(\); setOpenDrawer\(null\);/);
  assert.match(css, /\.time-btn, \.hi-close[\s\S]*?min-width: 44px; min-height: 44px/);
  assert.match(css, /\.ce-tabs \{ display: grid; grid-template-columns: repeat\(5/);
  assert.match(landing, /landing\.touchMove/);
  assert.match(landing, /el\.disabled = true/);
  assert.doesNotMatch(editor, /Arraste 360|16 Tipos MBTI|mbtiEntry\.code/);
  assert.match(hud, /Profissão abre no Dia 2/);
});
