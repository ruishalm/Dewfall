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
