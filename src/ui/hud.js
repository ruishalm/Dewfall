/**
 * DewKeeper Mobile-First HUD & Collapse Modal Controller
 * Path: C:\github\Dewfall\src\ui\hud.js
 */
import {
  HOUSE_STAGES,
  getHouseStage,
  getHutLevel,
  getHutUpgrade,
  findLotForHut,
  canRequestHutUpgrade,
  formatUpgradeCost,
  hasVillageBuilder
} from '../sim/house-upgrades.js';
import {
  TECH_DEFINITIONS,
  getTechsForJob,
  villagerHasTech,
  getNextResearchableTech,
  formatTechCost,
  canAttemptResearch,
  findVillagerForHut
} from '../sim/tech-tree.js';
import {
  VILLAGER_CATALOG,
  TRAIT_META,
  SPECIES_META,
  RARITY_META,
  getRequirementHint
} from '../sim/villager-catalog.js';
import { getVillagerPortraitUrl } from '../render/portrait-renderer.js';
import { computeHouseComfort } from '../sim/furniture.js';
import { PLAYER_PROFESSION_LIST, getPlayerProfessionMeta, discountedCost } from '../sim/player-profession.js';
import { FAUNA_CATALOG, FAUNA_CATEGORIES } from '../sim/fauna-catalog.js';
import {
  COLLECTIBLE_CATALOG,
  COLLECTIBLE_CATEGORIES,
  collectibleById,
  computeVillagePrestige,
  hasCollectible
} from '../sim/collectibles.js';

// ferramentas com gaveta
const DRAWER_TOOLS = ['plant', 'axe', 'build', 'dismantle', 'pave'];

// botão da barra a que cada ferramenta pertence
function toolGroup(tool) {
  if (tool === 'prune' || tool === 'harvest') return 'axe';
  if (tool === 'hut' || tool === 'campfire' || tool === 'windbreak' || tool === 'pave' || tool === 'bridge_plank' || tool === 'well' || tool === 'crop' || tool === 'kiln' || tool === 'oven' || tool === 'smith' || tool === 'social' || tool === 'warehouse' || tool === 'dismantle') return 'build';
  return tool;
}

const AXE_OPTIONS = [
  { key: 'prune', icon: '🌿', name: 'Podar', role: 'lenha sem matar',
    blurb: 'Poda árvore adulta (o próximo fruto demora mais) ou junta gravetos debaixo dela. Plantas secas e tocos viram lenha.' },
  { key: 'harvest', icon: '🪓', name: 'Derrubar', role: 'tora + sementes',
    blurb: 'Derruba árvore adulta: tora, galhos (lenha) e 1 a 3 sementes. Também tira pedra da rocha.' }
];

// Construir (GDD §7.15): 5 categorias em ordem
const BUILD_CATEGORIES = [
  { id: 'hut', name: 'Moradia', items: [
    { key: 'hut', icon: '🛖', name: 'Cabana', cost: '3 🪵',
      blurb: 'Firma o solo e protege do vento, com fogueirinha na porta. Só uma vaga espera morador; R gira.' },
    { key: 'social', icon: '🪑', name: 'Lote Social', cost: '2 🪵 1 🪨',
      blurb: 'Praça pública com banquinhos e cisterna (sem pisoteio). R muda tamanho 1–4.' },
    { key: 'warehouse', icon: '🏚️', name: 'Armazém Geral', cost: '6 🪵 6 🪨',
      blurb: 'Estoque físico externo (2×2) da vila. Atrai o Zelador.' }
  ] },
  { id: 'campfire', name: 'Fogo', items: [
    { key: 'campfire', icon: '🔥', name: 'Fogueira', cost: '2 lenha',
      blurb: 'Aquece brotos à noite e solta cinza fértil. Queima 1 lenha por dia; sem lenha, apaga.' }
  ] },
  { id: 'windbreak', name: 'Proteção', items: [
    { key: 'windbreak', icon: '🪵', name: 'Quebra-vento', cost: '1 🪵',
      blurb: 'Cerca de madeira que corta o vento e a areia.' }
  ] },
  { id: 'pave', name: 'Estrada', items: [
    { key: 'suggest_path', icon: '🧭', name: 'Sugerir Caminho', cost: 'Grátis',
      blurb: 'Marca uma rota no chão; moradores priorizam e pisoteiam até virar estrada e ponte.' },
    { key: 'bridge_plank', icon: '🌉', name: 'Pinguela', cost: '1 🪵',
      blurb: 'Lança pinguela sobre o leito do rio; o uso evolui até Ponte Reforçada.' }
  ] },
  { id: 'production', name: 'Água & Roça', items: [
    { key: 'well', icon: '🪨', name: 'Poço', cost: '4 🪨 2 🪵',
      blurb: 'Puxa água do lençol longe do oásis, ou erga no próprio Oásis para aumentar o rendimento.' },
    { key: 'crop', icon: '🌾', name: 'Canteiro', cost: '1 🪵',
      blurb: 'Roça separada da flora ambiental: colha comida (+3 🫐) ou palha/cobertura morta com Coleta.' }
  ] }
];

// giro da cabana (a câmera gira, então em graus e não em setas)
const ROT_ARROWS = ['0°', '90°', '180°', '270°'];

export function createHud(rootEl, handlers = {}) {
  if (!rootEl) {
    throw new Error('createHud requires a valid rootEl element');
  }

  // Ensure rootEl has proper base styling or class if needed, or clear content
  rootEl.id = rootEl.id || 'hudRoot';

  // Build structure inside rootEl matching styles.css 100%
  rootEl.innerHTML = `
    <!-- Top Bar: Two Floating Cozy Wood Islands -->
    <div class="hud-top">
      <div class="hud-mobile-bar" id="hudMobileBar">
        <div class="hud-mob-stats">
          <span class="mob-stat mob-clock" id="mobClock">☀️ 06:00</span>
          <span class="time-controls" role="group" aria-label="Controle do tempo">
            <button class="time-btn" type="button" data-time-mode="pause" title="Pausar (Espaço)" aria-label="Pausar">❚❚</button>
            <button class="time-btn active" type="button" data-time-mode="play" title="Tempo normal (Alt+2)" aria-label="Tempo normal">▶</button>
            <button class="time-btn" type="button" data-time-mode="fast" title="Acelerar até 2× (Alt+3)" aria-label="Acelerar duas vezes">▶▶</button>
          </span>
          <span class="mob-stat mob-water" id="mobWater">💧 0%</span>
          <span class="mob-stat">🪵<span id="mobWood">0</span></span>
          <span class="mob-stat">🪨<span id="mobStone">0</span></span>
          <span class="mob-stat">🫐<span id="mobFood">0</span></span>
          <span class="mob-stat">👥<span id="mobPop">0</span></span>
        </div>
        <div class="hud-mob-btns">
          <button class="btn-icon mob-btn" id="btnMobInventory" type="button" title="Estoque" aria-label="Estoque">🎒</button>
          <button class="btn-icon mob-btn" id="btnMobProf" type="button" title="Ofícios & Coleção" aria-label="Ofícios e Coleção">📜</button>
          <button class="btn-icon mob-btn hud-all-btn" id="btnMobExpand" type="button" title="Tudo: Hub, Visual, Mochila, Diário e configurações" aria-expanded="false" aria-label="Abrir gaveta com tudo">☰<span class="hud-all-label">Tudo</span></button>
        </div>
      </div>
      <div class="hud-island hud-island-left">
        <div class="hud-pills">
          <span class="pill pill-era" id="pillEra">Era 1 · Dia 1</span>
          <span class="pill pill-clock" id="pillClock">☀️ 06:00</span>
          <span class="time-controls" role="group" aria-label="Controle do tempo">
            <button class="time-btn" type="button" data-time-mode="pause" title="Pausar (Espaço ou Alt+1)" aria-label="Pausar">❚❚</button>
            <button class="time-btn active" type="button" data-time-mode="play" title="Tempo normal (Alt+2)" aria-label="Tempo normal">▶</button>
            <button class="time-btn" type="button" data-time-mode="fast" title="Acelerar até 2× (Alt+3)" aria-label="Acelerar duas vezes">▶▶</button>
          </span>
          <span class="pill pill-weather" id="pillWeather">☀️ Seca</span>
          <span class="pill pill-wind" id="pillWind" title="Direção e intensidade do vento">
            <span class="wind-arrow" id="windArrow">➤</span>
            <span id="windLabel">Brisa</span>
          </span>
          <span class="pill pill-green" id="pillGreen">🌿 0%</span>
          <span class="pill pill-aquifer" id="pillAquifer" title="HP do Lençol Freático">💧 Poço 30%</span>
        </div>
        <div class="hud-resources" id="hudResources">
          <div class="bucket-widget" id="bucketWidget" title="Balde d'Água">
            <div class="bucket-cutaway" aria-hidden="true">
              <span class="bucket-handle"></span>
              <span class="bucket-rim"></span>
              <span class="bucket-cavity">
                <span class="bucket-fill" id="bucketWaterFill" style="height: 0%">
                  <span class="bucket-wave"></span>
                </span>
              </span>
            </div>
            <div class="bucket-meta">
              <span class="bucket-pct" id="bucketPct">0%</span>
              <span class="bucket-cap" id="resWater">0/100</span>
            </div>
          </div>
          <span class="res-chip" title="Tora: madeira de construir (derrubar árvore adulta)"><span class="res-icon">🪵</span><span id="resWood">0</span></span>
          <span class="res-chip"><span class="res-icon">🪨</span><span id="resStone">0</span></span>
          <span class="res-chip" title="Comida: bagas, cocos e colheitas"><span class="res-icon">🫐</span><span id="resFood">0</span></span>
          <span class="res-chip" title="Moradores da vila"><span class="res-icon">👥</span><span id="resPop">0</span></span>
          <button class="link-pill" id="btnInventory" title="Ver estoque secundário da vila (lenha, pão, palha, minério, ferramentas)">🎒 Estoque</button>
          <button class="link-pill" id="btnProfessions" title="Ofícios, técnicas aprendidas (★) e pesquisas da vila">📜 Ofícios</button>
          <button class="link-pill" id="btnPlayerProf" title="Escolher especialidade do Guardião (Botânico, Arquiteto, Artesão ou Aguadeiro)">🎭 Profissão</button>
        </div>
      </div>
      <div class="hud-island hud-island-right">
        <div class="hud-actions">
          <button class="btn-icon" id="btnRotL" title="Girar Câmera 45° Esquerda" aria-label="Girar Câmera Esquerda">⟲</button>
          <button class="btn-icon" id="btnRotR" title="Girar Câmera 45° Direita" aria-label="Girar Câmera Direita">⟳</button>
          <button class="btn-icon" id="btnCenterCam" title="Centralizar Câmera" aria-label="Centralizar Câmera">🧭</button>
          <button class="btn-icon" id="btnAudio" title="Alternar Som" aria-label="Alternar Som">🔊</button>
          <button class="link-pill" id="btnMirror" title="Personalizar aparência do Guardião">🪞 Visual</button>
          <button class="link-pill" id="btnPace" title="Ritmo da natureza: Jogo (1 dia de natureza por dia) ou Lab (40× mais rápido). O dia dura o mesmo (10 min)." aria-label="Alternar ritmo">⏱️ Lab 40×</button>
          <button class="link-pill" id="btnHub" title="Abrir Hub: Perfil, 3 Saves e Fórum da Comunidade">🏠 Hub</button>
          <button class="btn-icon" id="btnDebug" title="Alternar Painel Debug" aria-label="Alternar Painel Debug">🛠️</button>
          <a class="btn-icon btn-icon-link" href="/music-lab.html" target="_blank" rel="noopener" title="Music Lab" aria-label="Music Lab">🎵</a>
        </div>
      </div>
      <div class="debug-drawer hidden" id="inventoryPopover" style="left:12px; right:auto; width:auto; min-width:210px;">
        <div style="font-size: 12px; font-weight: 700; color: #FDE68A; margin-bottom: 6px;">Estoque da Vila</div>
        <div style="display:flex; flex-wrap:wrap; gap:6px;">
          <span class="res-chip" id="chipFirewood" title="Lenha: fogueiras, forno e forja"><span class="res-icon">🔥</span><span id="resFirewood">0</span></span>
          <span class="res-chip" title="Pão cozido no Forno"><span class="res-icon">🍞</span><span id="resBread">0</span></span>
          <span class="res-chip" title="Palha / cobertura morta"><span class="res-icon">🌾</span><span id="resStraw">0</span></span>
          <span class="res-chip" title="Minério extraído pelo Mineiro"><span class="res-icon">⛓️</span><span id="resOre">0</span></span>
          <span class="res-chip" title="Carvão da Carvoaria"><span class="res-icon">⚫</span><span id="resCharcoal">0</span></span>
          <span class="res-chip" title="Ferramentas do Ferreiro"><span class="res-icon">⚒️</span><span id="resTools">0</span></span>
        </div>
      </div>
      <div class="debug-drawer hidden prof-popover" id="professionsPopover">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <span style="font-size:12.5px; font-weight:700; color:#FDE68A;">📜 Ofícios & Álbum</span>
          <button class="hi-close" id="btnProfClose" aria-label="Fechar">✕</button>
        </div>
        <div class="build-tabs" id="profTabs" style="margin-bottom:8px;">
          <button class="build-tab active" data-prof-tab="workers">📜 Especialistas</button>
          <button class="build-tab" data-prof-tab="album">📖 Álbum <span id="albumCountLabel">(0/200)</span></button>
          <button class="build-tab" data-prof-tab="fauna">🦋 Fauna <span id="faunaCountLabel">(0/${FAUNA_CATALOG.length})</span></button>
          <button class="build-tab" data-prof-tab="collection">🖼️ Coleção <span id="collectionCountLabel">(0/${COLLECTIBLE_CATALOG.length})</span></button>
        </div>
        <div class="prof-list" id="profList"></div>
      </div>
    </div>

    <!-- Discreet Caravan Edge Arrow -->
    <button class="caravan-pointer hidden" id="caravanPointer" type="button" title="Ir / abrir caravana acampada">
      <span class="caravan-ptr-icon" id="caravanPtrIcon">🏕️</span>
      <span class="caravan-ptr-label" id="caravanPtrLabel">Caravana</span>
      <span class="caravan-ptr-arrow" id="caravanPtrArrow">▸</span>
    </button>

    <!-- Collapsible Debug Drawer -->
    <div class="debug-drawer hidden" id="debugDrawer">
      <div class="debug-drawer-head">
        <span class="debug-drawer-title">🛠️ Depuração & Testes</span>
        <button class="hi-close debug-close-btn" id="btnDebugClose" type="button" aria-label="Fechar painel de depuração">✕</button>
      </div>
      <div style="font-size: 11px; color: rgba(245,239,230,0.7); margin-bottom: 4px;">Clima:</div>
      <div class="debug-row" id="debugWeatherRow">
        <button class="debug-btn" data-weather="null">Auto</button>
        <button class="debug-btn" data-weather="dry">Seca</button>
        <button class="debug-btn" data-weather="sandstorm">Areia</button>
        <button class="debug-btn" data-weather="dew">Orvalho</button>
        <button class="debug-btn" data-weather="rain">Chuva</button>
      </div>
      <div style="font-size: 11px; color: rgba(245,239,230,0.7); margin-top: 4px; margin-bottom: 4px;">Velocidade:</div>
      <div class="debug-row" id="debugSpeedRow">
        <button class="debug-btn" data-speed="0">❚❚ Pausa</button>
        <button class="debug-btn" data-speed="1">▶ ×1</button>
        <button class="debug-btn" data-speed="2">▶▶ ×2</button>
      </div>
      <div style="font-size: 11px; color: rgba(245,239,230,0.7); margin-top: 4px; margin-bottom: 4px;">Ações de Teste:</div>
      <div class="debug-row">
        <button class="debug-btn" id="btnAwakenSpring">🌊 Despertar Fonte</button>
        <button class="debug-btn" id="btnSparkTest">🔥 Faísca</button>
        <button class="debug-btn" id="btnSimCollapse">💀 Colapso</button>
        <button class="debug-btn" id="btnSpawnVillager">🧑 +Aldeão</button>
        <button class="debug-btn" id="btnDebugCaravan">🐪 +Caravana</button>
        <button class="debug-btn" id="btnDebugUpgradeAll" title="Sobe todas as casas em +1 nível instantaneamente">⬆️ Upar Casas +1</button>
        <button class="debug-btn" id="btnDebugInfiniteRes" title="Ativa/desativa recursos infinitos (9999) para testar construções e móveis">♾️ Recursos: OFF</button>
      </div>
      <div style="font-size: 11px; color: rgba(245,239,230,0.7); margin-top: 4px; margin-bottom: 4px;">+Construção por Profissão (Teste):</div>
      <div class="debug-row" id="debugSpawnJobs">
        <button class="debug-btn" data-spawn-job="smith">⚒️ Ferreiro</button>
        <button class="debug-btn" data-spawn-job="oven">🍞 Cozinheiro</button>
        <button class="debug-btn" data-spawn-job="kiln">⚫ Carvoeiro</button>
        <button class="debug-btn" data-spawn-job="mason">🧱 Pedreiro</button>
        <button class="debug-btn" data-spawn-job="carpenter">🪚 Carpinteiro</button>
        <button class="debug-btn" data-spawn-job="farmer">🌱 Fazendeiro</button>
        <button class="debug-btn" data-spawn-job="water">💧 Aguadeiro</button>
        <button class="debug-btn" data-spawn-job="lumberjack">🪓 Lenhador</button>
        <button class="debug-btn" data-spawn-job="builder">🏗️ Construtor</button>
        <button class="debug-btn" data-spawn-job="miner">⛏️ Mineiro</button>
        <button class="debug-btn" data-spawn-job="keeper">🕯️ Lampeiro</button>
        <button class="debug-btn" data-spawn-job="planter">🌿 Viveirista</button>
        <button class="debug-btn" data-spawn-job="caretaker">📦 Zelador</button>
        <button class="debug-btn" data-spawn-job="resident">🏠 Morador</button>
        <button class="debug-btn" data-spawn-job="generalist">🧑‍🌾 Generalista</button>
      </div>
      <div style="font-size: 11px; color: rgba(245,239,230,0.7); margin-top: 4px; margin-bottom: 4px;">Formato do Novo Vale:</div>
      <div class="debug-row" id="debugShapeRow">
        <button class="debug-btn active" data-shape="basin">Bacia</button>
        <button class="debug-btn" data-shape="valley">Vale</button>
        <button class="debug-btn" data-shape="canyon">Cânion</button>
        <button class="debug-btn" data-shape="twin_basin">Dupla</button>
      </div>
      <div class="debug-row">
        <button class="debug-btn" id="btnSaveNow">💾 Salvar</button>
        <button class="debug-btn" id="btnResetNewDebug">↺ Novo Vale</button>
      </div>
      <div style="margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(232,192,125,0.2); font-size: 11px; color: #F5EFE6; display: flex; flex-direction: column; gap: 2px;" id="debugMetrics">
        <div>Umidade média: <span id="dbgHumidity">-</span></div>
        <div>Focos de fogo: <span id="dbgFires">-</span></div>
        <div>Cabanas: <span id="dbgHuts">-</span></div>
        <div>Lençol (Regen/Drain): <span id="dbgAquifer">-</span></div>
        <div>Flora (Árvores/Arbustos): <span id="dbgFlora">-</span></div>
      </div>
    </div>

    <!-- Center Toast -->
    <div class="hud-center-toast" id="hudToast"></div>

    <!-- Night Sleep Confirmation Prompt -->
    <div class="sleep-prompt hidden" id="sleepPrompt" role="dialog" aria-label="Confirmação para dormir">
      <span class="sleep-prompt-text">🛏️ Deseja dormir até o amanhecer? <small>(crescimento 2× na noite)</small></span>
      <div class="sleep-prompt-actions">
        <button class="btn-primary" id="btnSleepConfirm" type="button">✓ Sim, dormir</button>
        <button class="btn-secondary" id="btnSleepCancel" type="button">✕ Não</button>
      </div>
    </div>

    <!-- Mobile Virtual Joystick + Jump Overlay -->
    <div class="touch-pad" id="touchPad">
      <div class="touch-joystick" id="touchJoystick" role="application" aria-label="Joystick de movimento">
        <div class="touch-joy-ring"></div>
        <div class="touch-joy-knob" id="touchJoyKnob"></div>
      </div>
      <button class="touch-jump" id="btnTouchJump" aria-label="Pular">PULAR</button>
    </div>

    <!-- Bottom Thumb Toolbar -->
    <div class="hud-bottom">
      <div class="seed-drawer house-inspector hidden" id="houseInspector">
        <div class="seed-drawer-head">
          <span class="seed-drawer-title" id="hiTitle">⛺ Tenda de Palha</span>
          <button class="hi-close" id="btnHiClose" aria-label="Fechar">✕</button>
        </div>
        <div class="hi-meta" id="hiMeta">Moradia · Nv. 0/4</div>
        <div class="hi-progress-wrap hidden" id="hiProgressWrap">
          <div class="hi-progress-bar"><div class="hi-progress-fill" id="hiProgressFill"></div></div>
          <div class="hi-progress-text" id="hiProgressText">Em obra... 0%</div>
        </div>
        <div class="hi-upgrade-box" id="hiUpgradeBox">
          <div class="hi-next-row">
            <span class="hi-next-label" id="hiNextLabel">Próximo: 🛖 Cabana de Palha</span>
            <span class="hi-cost" id="hiCost">3 🪵  4 🌾</span>
          </div>
          <div class="hi-req" id="hiReq"></div>
          <div class="hi-actions">
            <button class="btn-secondary hi-enter-btn" id="btnHiEnter">🚪 Entrar</button>
            <button class="btn-secondary hi-enter-btn hidden" id="btnHiSleep">🛏️ Dormir</button>
            <button class="btn-secondary hi-enter-btn hidden" id="btnHiMirror">🪞 Visual</button>
            <button class="btn-primary hi-upgrade-btn" id="btnHiUpgrade">Melhorar Casa</button>
          </div>
        </div>
      </div>
      <div class="seed-drawer hidden" id="seedDrawer">
        <div class="seed-drawer-head">
          <span class="seed-drawer-title">Plantar</span>
          <span class="seed-drawer-hint">planta até 2 tiles de você</span>
        </div>
        <div class="build-tabs" id="seedTabs" role="tablist">
          <button class="build-tab active" data-seed-tab="trees" role="tab" aria-selected="true">🌳 Árvores</button>
          <button class="build-tab" data-seed-tab="bushes" role="tab" aria-selected="false">🌿 Arbustos</button>
        </div>
        <div class="seed-list" id="seedList" role="listbox" aria-label="Sementes disponíveis"></div>
        <div class="seed-blurb" id="seedBlurb"></div>
      </div>
      <div class="seed-drawer hidden" id="axeDrawer">
        <div class="seed-drawer-head">
          <span class="seed-drawer-title">Machado</span>
          <span class="seed-drawer-hint">podar não mata a árvore</span>
        </div>
        <div class="seed-list" id="axeList" role="listbox" aria-label="Modo do machado"></div>
      </div>
      <div class="seed-drawer hidden" id="buildDrawer">
        <div class="seed-drawer-head">
          <span class="seed-drawer-title">Construir</span>
          <div class="build-header-actions">
            <button class="build-dismantle-btn" id="btnBuildDismantle" title="Desfazer / Destruir estrutura ou calçada">🔨 Desfazer</button>
            <button class="build-rotate" id="btnBuildRotate" title="Girar a cabana ou quebra-vento 90° (tecla R)">↻ Girar <span id="buildRotLabel">0°</span></button>
          </div>
        </div>
        <div class="build-tabs" id="buildTabs" role="tablist"></div>
        <div class="build-cats" id="buildList"></div>
        <div class="seed-blurb" id="buildBlurb"></div>
      </div>
      <div class="placement-bar hidden" id="placementBar" role="group" aria-label="Posicionar construção">
        <span class="placement-status" id="placementStatus">Toque ou arraste para posicionar</span>
        <button class="placement-btn" id="btnPlacementRotate" type="button" title="Girar construção 90° (tecla R)">↻ Girar</button>
        <button class="placement-btn placement-confirm" id="btnPlacementConfirm" type="button">✓ Confirmar</button>
        <button class="placement-btn" id="btnPlacementCancel" type="button">✕ Cancelar</button>
      </div>
      <div class="tool-bar" id="toolBar">
        <button class="tool-btn" data-tool="water" title="Rega 1 tile (3 de água) com dispersão por solo vivo; reabastece no Poço ou em água natural">
          <span class="tool-icon">💧</span>
          <span class="tool-label">Água</span>
        </button>
        <button class="tool-btn" data-tool="plant" title="Plantar: abre a gaveta de sementes. Planta até 2 tiles do personagem; mais longe, ele anda até lá. Também colhe frutos maduros.">
          <span class="tool-icon">🌱</span>
          <span class="tool-label">Plantar</span>
          <span class="tool-badge" id="plantBadge">0</span>
        </button>
        <button class="tool-btn" data-tool="axe" title="Machado: Podar (lenha sem matar) ou Derrubar (tora e sementes). Toque de novo para trocar.">
          <span class="tool-icon">🪓</span>
          <span class="tool-label" id="axeLabel">Podar</span>
        </button>
        <button class="tool-btn" data-tool="gather" title="Coleta / Quebra (tecla 5): quebra afloramentos de pedra, recolhe plantas secas, tocos, ruínas, frutos e gravetos sem derrubar árvores vivas.">
          <span class="tool-icon">⛏️</span>
          <span class="tool-label">Coleta</span>
        </button>
        <button class="tool-btn" data-tool="build" title="Construir: moradia, fogo, proteção e (com os moradores) produção" aria-label="Construir: moradia, fogo, proteção e produção">
          <span class="tool-icon" id="buildIcon">🛖</span>
          <span class="tool-label">Construir</span>
        </button>
        <button class="tool-btn" id="btnPan" title="Cursor: girar / olhar a câmera" aria-label="Cursor para girar e olhar a câmera">
          <span class="tool-icon"><img class="px-icon" src="/icons/cursor.svg" alt="" aria-hidden="true"></span>
          <span class="tool-label">Cursor</span>
        </button>
        <button class="tool-btn dev-only" id="btnDawn" title="Amanhecer (dev)" aria-label="Amanhecer (ferramenta de dev)">
          <span class="tool-icon">🌙</span>
          <span class="tool-label">Amanhecer</span>
        </button>
      </div>
    </div>

    <!-- Poetic Collapse / Vestígios Modal -->
    <div class="collapse-overlay hidden" id="collapseOverlay">
      <div class="collapse-card">
        <h2 class="collapse-title">A natureza venceu.</h2>
        <p class="collapse-message">"O tempo reclama seus vestígios."</p>
        <div class="collapse-summary" id="collapseSummary">
          Era 1 · Sobreviveu 12 dias · Verde atingiu 3%
        </div>
        <div class="collapse-actions">
          <button class="btn-primary" id="btnRestartRemains">Recomeçar neste mesmo vale</button>
          <button class="btn-secondary" id="btnResetNew">Novo Vale (Do Zero)</button>
        </div>
      </div>
    </div>

    <!-- Modal de Escolha de Profissão do Guardião (Bloco E.2) -->
    <div class="prof-modal-backdrop hidden" id="playerProfModal">
      <div class="prof-modal-card">
        <div class="prof-modal-head">
          <span>🎭 Profissão do Guardião</span>
          <button class="hi-close" id="btnPlayerProfClose" aria-label="Fechar">✕</button>
        </div>
        <div class="prof-sub" id="playerProfSubtitle">Escolha uma especialidade ativa (você pode trocar a qualquer momento).</div>
        <div class="prof-modal-grid" id="playerProfGrid"></div>
      </div>
    </div>
  `;

  // Cached DOM references for high-performance updates
  const refs = {
    hudTop: rootEl.querySelector('.hud-top'),
    mobClock: rootEl.querySelector('#mobClock'),
    mobWater: rootEl.querySelector('#mobWater'),
    mobWood: rootEl.querySelector('#mobWood'),
    mobStone: rootEl.querySelector('#mobStone'),
    mobFood: rootEl.querySelector('#mobFood'),
    mobPop: rootEl.querySelector('#mobPop'),
    btnMobInventory: rootEl.querySelector('#btnMobInventory'),
    btnMobProf: rootEl.querySelector('#btnMobProf'),
    btnMobExpand: rootEl.querySelector('#btnMobExpand'),
    timeBtns: [...rootEl.querySelectorAll('[data-time-mode]')],
    pillEra: rootEl.querySelector('#pillEra'),
    pillClock: rootEl.querySelector('#pillClock'),
    pillWeather: rootEl.querySelector('#pillWeather'),
    pillWind: rootEl.querySelector('#pillWind'),
    windArrow: rootEl.querySelector('#windArrow'),
    windLabel: rootEl.querySelector('#windLabel'),
    pillGreen: rootEl.querySelector('#pillGreen'),
    pillAquifer: rootEl.querySelector('#pillAquifer'),
    bucketWidget: rootEl.querySelector('#bucketWidget'),
    bucketWaterFill: rootEl.querySelector('#bucketWaterFill'),
    bucketPct: rootEl.querySelector('#bucketPct'),
    resWater: rootEl.querySelector('#resWater'),
    resWood: rootEl.querySelector('#resWood'),
    resStone: rootEl.querySelector('#resStone'),
    resFood: rootEl.querySelector('#resFood'),
    resBread: rootEl.querySelector('#resBread'),
    resStraw: rootEl.querySelector('#resStraw'),
    resCharcoal: rootEl.querySelector('#resCharcoal'),
    resOre: rootEl.querySelector('#resOre'),
    resTools: rootEl.querySelector('#resTools'),
    resPop: rootEl.querySelector('#resPop'),
    btnInventory: rootEl.querySelector('#btnInventory'),
    inventoryPopover: rootEl.querySelector('#inventoryPopover'),
    btnProfessions: rootEl.querySelector('#btnProfessions'),
    professionsPopover: rootEl.querySelector('#professionsPopover'),
    btnProfClose: rootEl.querySelector('#btnProfClose'),
    profTabs: rootEl.querySelector('#profTabs'),
    albumCountLabel: rootEl.querySelector('#albumCountLabel'),
    faunaCountLabel: rootEl.querySelector('#faunaCountLabel'),
    collectionCountLabel: rootEl.querySelector('#collectionCountLabel'),
    profList: rootEl.querySelector('#profList'),
    btnPlayerProf: rootEl.querySelector('#btnPlayerProf'),
    playerProfModal: rootEl.querySelector('#playerProfModal'),
    playerProfSubtitle: rootEl.querySelector('#playerProfSubtitle'),
    playerProfGrid: rootEl.querySelector('#playerProfGrid'),
    btnPlayerProfClose: rootEl.querySelector('#btnPlayerProfClose'),
    btnMirror: rootEl.querySelector('#btnMirror'),
    caravanPointer: rootEl.querySelector('#caravanPointer'),
    caravanPtrIcon: rootEl.querySelector('#caravanPtrIcon'),
    caravanPtrLabel: rootEl.querySelector('#caravanPtrLabel'),
    caravanPtrArrow: rootEl.querySelector('#caravanPtrArrow'),
    btnAudio: rootEl.querySelector('#btnAudio'),
    btnPace: rootEl.querySelector('#btnPace'),
    btnRotL: rootEl.querySelector('#btnRotL'),
    btnRotR: rootEl.querySelector('#btnRotR'),
    btnCenterCam: rootEl.querySelector('#btnCenterCam'),
    btnDebug: rootEl.querySelector('#btnDebug'),
    btnDebugClose: rootEl.querySelector('#btnDebugClose'),
    btnHub: rootEl.querySelector('#btnHub'),
    debugDrawer: rootEl.querySelector('#debugDrawer'),
    hudToast: rootEl.querySelector('#hudToast'),
    sleepPrompt: rootEl.querySelector('#sleepPrompt'),
    btnSleepConfirm: rootEl.querySelector('#btnSleepConfirm'),
    btnSleepCancel: rootEl.querySelector('#btnSleepCancel'),
    toolBar: rootEl.querySelector('#toolBar'),
    plantBadge: rootEl.querySelector('#plantBadge'),
    seedDrawer: rootEl.querySelector('#seedDrawer'),
    seedTabs: rootEl.querySelector('#seedTabs'),
    seedList: rootEl.querySelector('#seedList'),
    seedBlurb: rootEl.querySelector('#seedBlurb'),
    resFirewood: rootEl.querySelector('#resFirewood'),
    chipFirewood: rootEl.querySelector('#chipFirewood'),
    axeDrawer: rootEl.querySelector('#axeDrawer'),
    axeList: rootEl.querySelector('#axeList'),
    houseInspector: rootEl.querySelector('#houseInspector'),
    hiTitle: rootEl.querySelector('#hiTitle'),
    hiMeta: rootEl.querySelector('#hiMeta'),
    hiProgressWrap: rootEl.querySelector('#hiProgressWrap'),
    hiProgressFill: rootEl.querySelector('#hiProgressFill'),
    hiProgressText: rootEl.querySelector('#hiProgressText'),
    hiUpgradeBox: rootEl.querySelector('#hiUpgradeBox'),
    hiNextLabel: rootEl.querySelector('#hiNextLabel'),
    hiCost: rootEl.querySelector('#hiCost'),
    hiReq: rootEl.querySelector('#hiReq'),
    btnHiEnter: rootEl.querySelector('#btnHiEnter'),
    btnHiSleep: rootEl.querySelector('#btnHiSleep'),
    btnHiMirror: rootEl.querySelector('#btnHiMirror'),
    btnHiUpgrade: rootEl.querySelector('#btnHiUpgrade'),
    btnHiClose: rootEl.querySelector('#btnHiClose'),
    axeLabel: rootEl.querySelector('#axeLabel'),
    buildDrawer: rootEl.querySelector('#buildDrawer'),
    buildTabs: rootEl.querySelector('#buildTabs'),
    buildList: rootEl.querySelector('#buildList'),
    buildBlurb: rootEl.querySelector('#buildBlurb'),
    buildIcon: rootEl.querySelector('#buildIcon'),
    buildRotLabel: rootEl.querySelector('#buildRotLabel'),
    btnBuildRotate: rootEl.querySelector('#btnBuildRotate'),
    btnBuildDismantle: rootEl.querySelector('#btnBuildDismantle'),
    btnPan: rootEl.querySelector('#btnPan'),
    placementBar: rootEl.querySelector('#placementBar'),
    placementStatus: rootEl.querySelector('#placementStatus'),
    btnPlacementRotate: rootEl.querySelector('#btnPlacementRotate'),
    btnPlacementConfirm: rootEl.querySelector('#btnPlacementConfirm'),
    btnPlacementCancel: rootEl.querySelector('#btnPlacementCancel'),
    btnDawn: rootEl.querySelector('#btnDawn'),
    collapseOverlay: rootEl.querySelector('#collapseOverlay'),
    collapseSummary: rootEl.querySelector('#collapseSummary'),
    btnRestartRemains: rootEl.querySelector('#btnRestartRemains'),
    btnResetNew: rootEl.querySelector('#btnResetNew'),
    dbgHumidity: rootEl.querySelector('#dbgHumidity'),
    dbgFires: rootEl.querySelector('#dbgFires'),
    dbgHuts: rootEl.querySelector('#dbgHuts'),
    dbgAquifer: rootEl.querySelector('#dbgAquifer'),
    dbgFlora: rootEl.querySelector('#dbgFlora'),
    btnSparkTest: rootEl.querySelector('#btnSparkTest'),
    btnAwakenSpring: rootEl.querySelector('#btnAwakenSpring'),
    btnSimCollapse: rootEl.querySelector('#btnSimCollapse'),
    btnSpawnVillager: rootEl.querySelector('#btnSpawnVillager'),
    btnDebugCaravan: rootEl.querySelector('#btnDebugCaravan'),
    btnSaveNow: rootEl.querySelector('#btnSaveNow'),
    btnResetNewDebug: rootEl.querySelector('#btnResetNewDebug'),
    debugShapeRow: rootEl.querySelector('#debugShapeRow'),
    debugWeatherRow: rootEl.querySelector('#debugWeatherRow'),
    debugSpeedRow: rootEl.querySelector('#debugSpeedRow')
  };

  // State trackers for efficient rendering & event management
  let activeTool = null;
  let isPanActive = false;
  let isDebugOpen = false;
  let isInventoryOpen = false;
  let isMobileTopExpanded = false;
  let toastTimer = null;

  function setMobileTopExpanded(next) {
    isMobileTopExpanded = Boolean(next);
    refs.hudTop?.classList.toggle('mobile-expanded', isMobileTopExpanded);
    if (refs.btnMobExpand) {
      refs.btnMobExpand.innerHTML = isMobileTopExpanded ? '✕<span class="hud-all-label">Fechar</span>' : '☰<span class="hud-all-label">Tudo</span>';
      refs.btnMobExpand.setAttribute('aria-expanded', String(isMobileTopExpanded));
      refs.btnMobExpand.classList.toggle('active', isMobileTopExpanded);
    }
  }
  let isDrawerOpen = false;
  let seedEntries = [];
  let seedListKey = '';
  let seedTab = 'trees';
  let selectedSpecies = null;
  // gavetas do Machado e do Construir
  let openDrawer = null; // 'plant' | 'axe' | 'build' | null
  let axeMode = 'prune';
  let buildKind = 'hut';
  let activeBuildTab = 'hut';
  let buildRot = 0;
  let housingStatus = null;
  let placementState = null;

  // Event Listeners setup
  // 1. Tool Selection (delegated on toolBar)
  refs.toolBar.addEventListener('click', (e) => {
    const toolBtn = e.target.closest('.tool-btn[data-tool]');
    if (toolBtn) {
      const tool = toolBtn.getAttribute('data-tool');
      // Plantar, Machado e Construir abrem a gaveta deles; tocar de novo fecha
      if (DRAWER_TOOLS.includes(tool)) {
        const already = toolGroup(activeTool) === tool;
        setOpenDrawer(already && openDrawer === tool ? null : tool);
      } else {
        setOpenDrawer(null);
      }
      setActiveTool(tool === 'axe' ? axeMode : (tool === 'build' ? buildKind : tool));
      if (handlers.onSelectTool) handlers.onSelectTool(tool);
    }
  });

  // 1b. Seed drawer: escolher a espécie fecha a gaveta
  refs.seedList.addEventListener('click', (e) => {
    const card = e.target.closest('.seed-card[data-species]');
    if (!card) return;
    const key = card.getAttribute('data-species');
    selectedSpecies = key;
    renderSeedList(true);
    setDrawerOpen(false);
    if (handlers.onSelectSpecies) handlers.onSelectSpecies(key);
  });
  refs.seedList.addEventListener('pointerover', (e) => {
    const card = e.target.closest('.seed-card[data-species]');
    if (card) showBlurb(card.getAttribute('data-species'));
  });

  function setDrawerOpen(open) {
    setOpenDrawer(open ? 'plant' : (openDrawer === 'plant' ? null : openDrawer));
  }

  function setOpenDrawer(name) {
    openDrawer = name;
    rootEl.classList.toggle('drawer-open', Boolean(name));
    if (name) resetJoystickFn?.();
    isDrawerOpen = name === 'plant';
    refs.seedDrawer.classList.toggle('hidden', name !== 'plant');
    refs.axeDrawer.classList.toggle('hidden', name !== 'axe');
    refs.buildDrawer.classList.toggle('hidden', name !== 'build');
    if (name === 'plant') showBlurb(selectedSpecies);
    if (name === 'axe') renderAxeList();
    if (name === 'build') renderBuildList();
  }

  // 1c. Machado: Podar ou Derrubar
  refs.axeList.addEventListener('click', (e) => {
    const card = e.target.closest('.seed-card[data-axe]');
    if (!card) return;
    axeMode = card.getAttribute('data-axe');
    renderAxeList();
    setOpenDrawer(null);
    setActiveTool(axeMode);
    if (handlers.onSelectAxeMode) handlers.onSelectAxeMode(axeMode);
  });

  function renderAxeList() {
    refs.axeList.innerHTML = AXE_OPTIONS.map((o) => `
      <button class="seed-card${o.key === axeMode ? ' active' : ''}" data-axe="${o.key}" role="option"
        aria-selected="${o.key === axeMode}" title="${o.blurb}">
        <span class="opt-icon">${o.icon}</span>
        <span class="seed-name">${o.name}</span>
        <span class="seed-role">${o.role}</span>
      </button>`).join('');
    refs.axeLabel.textContent = (AXE_OPTIONS.find((o) => o.key === axeMode) || AXE_OPTIONS[0]).name;
  }

  // 1d. Construir: abas horizontais e categorias
  refs.buildTabs.addEventListener('click', (e) => {
    const tab = e.target.closest('.build-tab[data-tab]');
    if (!tab) return;
    activeBuildTab = tab.getAttribute('data-tab');
    renderBuildList();
  });

  refs.buildList.addEventListener('click', (e) => {
    const card = e.target.closest('.seed-card[data-build]');
    if (!card || card.classList.contains('soon') || card.disabled) return;
    buildKind = card.getAttribute('data-build');
    renderBuildList();
    setOpenDrawer(null);
    setActiveTool(buildKind);
    if (handlers.onSelectBuild) handlers.onSelectBuild(buildKind);
  });
  refs.buildList.addEventListener('pointerover', (e) => {
    const card = e.target.closest('.seed-card[data-build]');
    if (card) showBuildBlurb(card.getAttribute('data-build'));
  });
  refs.btnBuildRotate.addEventListener('click', () => {
    if (handlers.onRotateBuild) handlers.onRotateBuild();
  });
  refs.btnPlacementRotate?.addEventListener('click', () => handlers.onRotateBuild?.());
  refs.btnPlacementConfirm?.addEventListener('click', () => handlers.onConfirmBuildPlacement?.());
  refs.btnPlacementCancel?.addEventListener('click', () => handlers.onCancelBuildPlacement?.());
  refs.btnBuildDismantle.addEventListener('click', () => {
    setOpenDrawer(null);
    setActiveTool('dismantle');
    if (handlers.onSelectTool) handlers.onSelectTool('dismantle');
  });

  function buildItem(key) {
    for (const cat of BUILD_CATEGORIES) {
      const it = cat.items.find((x) => x.key === key);
      if (it) return it;
    }
    return null;
  }

  function showBuildBlurb(key) {
    const it = buildItem(key);
    if (!it) { refs.buildBlurb.textContent = ''; return; }
    const housingNote = key === 'hut' && housingStatus && !housingStatus.ok ? ` ${housingStatus.message}` : '';
    refs.buildBlurb.textContent = `${it.name}${it.cost ? ' · ' + it.cost : ''}: ${it.blurb}${housingNote}`;
  }

  function renderBuildList() {
    // Render horizontal tabs
    refs.buildTabs.innerHTML = BUILD_CATEGORIES.map((cat) => `
      <button class="build-tab${cat.id === activeBuildTab ? ' active' : ''}" data-tab="${cat.id}" role="tab" aria-selected="${cat.id === activeBuildTab}">
        ${cat.name}
      </button>`).join('');

    const currentCat = BUILD_CATEGORIES.find((c) => c.id === activeBuildTab) || BUILD_CATEGORIES[0];
    refs.buildList.innerHTML = `
      <div class="build-cat">
        <div class="seed-list">${currentCat.items.map((it) => {
          const housingBlocked = it.key === 'hut' && housingStatus && !housingStatus.ok;
          return `
          <button class="seed-card${it.key === buildKind ? ' active' : ''}${it.soon || housingBlocked ? ' soon' : ''}" data-build="${it.key}"
            ${housingBlocked ? 'disabled aria-disabled="true"' : ''}
            title="${it.name}: ${housingBlocked ? housingStatus.message : it.blurb}">
            <span class="opt-icon">${it.icon}</span>
            <span class="seed-name">${it.name}</span>
            <span class="seed-role">${housingBlocked ? '1 vaga esperando' : (it.soon ? 'em breve' : it.cost)}</span>
          </button>`;
        }).join('')}</div>
      </div>`;
    showBuildBlurb(buildKind);
    const sel = buildItem(buildKind);
    if (sel) refs.buildIcon.textContent = sel.icon;
    refs.buildRotLabel.textContent = ROT_ARROWS[buildRot] || '0°';
    refs.btnBuildRotate.disabled = !['hut', 'windbreak', 'social'].includes(buildKind);
    refs.btnBuildRotate.title = buildKind === 'social' ? 'Mudar tamanho do lote social (tecla R)' : 'Girar a cabana ou quebra-vento 90° (tecla R)';
    refs.btnBuildDismantle.classList.toggle('active', activeTool === 'dismantle');
  }

  function showBlurb(key) {
    const entry = seedEntries.find((s) => s.key === key);
    refs.seedBlurb.textContent = entry ? `${entry.name} · ${entry.role}: ${entry.blurb}` : '';
  }

  function renderSeedList(force = false) {
    const filtered = seedEntries.filter((s) => (s.group || 'trees') === seedTab);
    const key = filtered.map((s) => `${s.key}:${s.count}`).join('|') + `#${selectedSpecies}#${seedTab}`;
    if (!force && key === seedListKey) return;
    seedListKey = key;
    if (refs.seedTabs) {
      refs.seedTabs.querySelectorAll('.build-tab').forEach((btn) => {
        const active = btn.getAttribute('data-seed-tab') === seedTab;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    }
    refs.seedList.innerHTML = filtered.map((s) => `
      <button class="seed-card${s.key === selectedSpecies ? ' active' : ''}${s.count > 0 ? '' : ' empty'}"
        data-species="${s.key}" role="option" aria-selected="${s.key === selectedSpecies}"
        title="${s.name} (${s.role}): ${s.blurb}">
        <span class="seed-swatch" style="background:${s.color}"></span>
        <span class="seed-name">${s.name}</span>
        <span class="seed-role">${s.role}</span>
        <span class="seed-count">${s.count}</span>
      </button>`).join('');
    const sel = seedEntries.find((s) => s.key === selectedSpecies);
    if (refs.plantBadge) refs.plantBadge.textContent = sel ? `${sel.count}` : '0';
  }

  if (refs.seedTabs) {
    refs.seedTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.build-tab[data-seed-tab]');
      if (!btn) return;
      seedTab = btn.getAttribute('data-seed-tab') || 'trees';
      renderSeedList(true);
    });
  }
  if (refs.btnInventory && refs.inventoryPopover) {
    refs.btnInventory.addEventListener('click', () => {
      isInventoryOpen = !isInventoryOpen;
      refs.inventoryPopover.classList.toggle('hidden', !isInventoryOpen);
      refs.btnInventory.classList.toggle('active', isInventoryOpen);
      refs.btnMobInventory?.classList.toggle('active', isInventoryOpen);
    });
  }
  try {
    if (refs.btnMobExpand && !localStorage.getItem('dewkeeper_hud_drawer_hint_seen')) {
      refs.btnMobExpand.classList.add('hint-pulse');
      refs.btnMobExpand.title = 'Tudo fica aqui: Hub, Visual, Mochila, Diário e configurações';
    }
  } catch {}
  refs.btnMobExpand?.addEventListener('click', () => {
    try { localStorage.setItem('dewkeeper_hud_drawer_hint_seen', '1'); } catch {}
    refs.btnMobExpand.classList.remove('hint-pulse');
    setMobileTopExpanded(!isMobileTopExpanded);
  });
  for (const btn of refs.timeBtns || []) {
    btn.addEventListener('click', () => handlers.onSetTimeMode?.(btn.dataset.timeMode));
  }
  refs.btnMobInventory?.addEventListener('click', () => refs.btnInventory?.click());
  refs.btnMobProf?.addEventListener('click', () => refs.btnProfessions?.click());

  let isProfessionsOpen = false;
  let profTab = 'workers';
  let albumRarityFilter = 'all';
  let collectionCatFilter = 'all';
  let lastWorldForProf = null;
  let lastUiStateForProf = {};
  function getAlbumSets(world) {
    const currentSet = new Set(Array.isArray(world?.discoveredVillagers) ? world.discoveredVillagers : []);
    for (const v of world?.villagers || []) {
      if (v?.catalogId) currentSet.add(v.catalogId);
    }
    const accountSet = new Set(currentSet);
    if (Array.isArray(window.__DEWKEEPER_ACCOUNT_ALBUM__)) {
      window.__DEWKEEPER_ACCOUNT_ALBUM__.forEach((id) => accountSet.add(id));
    }
    try {
      const saved = JSON.parse(localStorage.getItem('dewfall_album_v1') || '[]');
      if (Array.isArray(saved)) saved.forEach((id) => accountSet.add(id));
      localStorage.setItem('dewfall_album_v1', JSON.stringify([...accountSet]));
    } catch {}
    return { currentSet, accountSet };
  }

  function renderProfessionsList(world) {
    if (!refs.profList || !world) return;
    lastWorldForProf = world;
    const { currentSet, accountSet } = getAlbumSets(world);
    if (refs.albumCountLabel) refs.albumCountLabel.textContent = `(${accountSet.size}/${VILLAGER_CATALOG.length})`;
    const faunaSet = new Set(Array.isArray(world.discoveredFauna) ? world.discoveredFauna : []);
    if (refs.faunaCountLabel) refs.faunaCountLabel.textContent = `(${faunaSet.size}/${FAUNA_CATALOG.length})`;
    const discoveredCol = Array.isArray(world.discoveredCollectibles) ? world.discoveredCollectibles : [];
    const discoveredColSet = new Set(discoveredCol);
    if (refs.collectionCountLabel) refs.collectionCountLabel.textContent = `(${discoveredColSet.size}/${COLLECTIBLE_CATALOG.length})`;

    if (profTab === 'collection') {
      const prestige = computeVillagePrestige(world);
      const artCount = Array.isArray(world.socialArt) ? world.socialArt.length : 0;
      const placingId = lastUiStateForProf?.placingSculptureId || null;
      const placingSpec = placingId ? collectibleById(placingId) : null;
      const prestigeBanner = `
        <div class="cm-prestige-banner">
          <span>🏛️ Prestígio da Vila: <strong>${prestige}</strong> · Obras na praça: <strong>${artCount}</strong></span>
          ${placingSpec ? `
            <div class="cm-placing-hint">
              <span>📍 Clique na Praça do Oásis ou Lote Social para instalar <strong>${placingSpec.icon} ${placingSpec.name}</strong></span>
              <button class="debug-btn" type="button" data-cancel-sculpture="1">Cancelar</button>
            </div>
          ` : ''}
        </div>
      `;
      const catFilterBar = `
        <div class="album-filters">
          <button class="debug-btn${collectionCatFilter === 'all' ? ' active' : ''}" data-collect-cat="all">Todos</button>
          ${COLLECTIBLE_CATEGORIES.map((cat) => `
            <button class="debug-btn${collectionCatFilter === cat.id ? ' active' : ''}" data-collect-cat="${cat.id}">${cat.icon} ${cat.label}</button>
          `).join('')}
        </div>
      `;
      const filteredCol = COLLECTIBLE_CATALOG.filter((item) => collectionCatFilter === 'all' || item.category === collectionCatFilter);
      const catMap = Object.fromEntries(COLLECTIBLE_CATEGORIES.map((c) => [c.id, c]));
      refs.profList.innerHTML = prestigeBanner + catFilterBar + `<div class="album-grid">${filteredCol.map((item) => {
        const unlocked = discoveredColSet.has(item.id);
        const cat = catMap[item.category] || { label: item.category, icon: '📦' };
        const rar = RARITY_META[item.rarity] || RARITY_META.uncommon;
        if (!unlocked) {
          return `
            <div class="album-card locked" title="Encontrado com mercadores">
              <div class="album-species-icon">❔</div>
              <div class="album-name">???</div>
              <div class="album-sub">${rar.icon} ${rar.label} · ${cat.icon} ${cat.label}</div>
              <div class="album-hint">Encontrado com mercadores</div>
            </div>
          `;
        }
        let actionHtml = '';
        if (item.category === 'sculpture') {
          const invCount = world.collectibleInventory?.[item.id] || 0;
          if (hasCollectible(world, item.id) && invCount > 0) {
            actionHtml = `<button class="btn-primary prof-btn" type="button" data-place-sculpture="${item.id}">🗿 Colocar na Praça (${invCount})</button>`;
          } else {
            actionHtml = '<span class="album-tag current">✓ Exposta na praça</span>';
          }
        } else if (item.category === 'craft' || item.category === 'painting') {
          actionHtml = '<span class="album-tag current">🛋️ Disponível em Mobiliar Casa</span>';
        } else if (item.category === 'hat') {
          actionHtml = `<button class="btn-secondary prof-btn" type="button" data-equip-hat="${item.hatStyle || ''}" data-equip-hat-name="${item.name}">👒 Usar no Guardião</button>`;
        }
        return `
          <div class="album-card" title="${item.desc || item.name}">
            <div class="album-species-icon">${item.icon}</div>
            <div class="album-name">${item.name}</div>
            <div class="album-sub">${cat.icon} ${cat.label} · ${rar.icon} ${rar.label}</div>
            <div class="album-hint">${item.desc || ''}</div>
            ${actionHtml}
          </div>
        `;
      }).join('')}</div>`;
      return;
    }

    if (profTab === 'fauna') {
      refs.profList.innerHTML = `<div class="album-grid">${FAUNA_CATALOG.map((f) => {
        const unlocked = faunaSet.has(f.id);
        const cat = FAUNA_CATEGORIES[f.category] || { name: f.category, icon: '🐾' };
        if (!unlocked) {
          return `
            <div class="album-card locked" title="Era ${f.minEra}+ · ${f.habitat}">
              <div class="album-species-icon">❔</div>
              <div class="album-name">???</div>
              <div class="album-sub">${cat.icon} Era ${f.minEra}+</div>
              <div class="album-hint">${f.habitat}</div>
            </div>
          `;
        }
        return `
          <div class="album-card" title="${f.role}">
            <div class="album-species-icon">${f.icon}</div>
            <div class="album-name">${f.name}</div>
            <span class="fauna-cat-badge">${cat.name}</span>
            <div class="album-sub">${f.habitat}</div>
            <div class="album-trait">${f.role}</div>
          </div>
        `;
      }).join('')}</div>`;
      return;
    }

    if (profTab === 'album') {
      const filterBar = `
        <div class="album-filters">
          <button class="debug-btn${albumRarityFilter === 'all' ? ' active' : ''}" data-rarity-filter="all">Todos</button>
          <button class="debug-btn${albumRarityFilter === 'common' ? ' active' : ''}" data-rarity-filter="common">⚪</button>
          <button class="debug-btn${albumRarityFilter === 'uncommon' ? ' active' : ''}" data-rarity-filter="uncommon">🟢</button>
          <button class="debug-btn${albumRarityFilter === 'rare' ? ' active' : ''}" data-rarity-filter="rare">🔵</button>
          <button class="debug-btn${albumRarityFilter === 'legendary' ? ' active' : ''}" data-rarity-filter="legendary">🟡</button>
        </div>
      `;
      const filtered = VILLAGER_CATALOG.filter((c) => albumRarityFilter === 'all' || c.rarity === albumRarityFilter);
      refs.profList.innerHTML = filterBar + `<div class="album-grid">${filtered.map((c) => {
        const inCurrent = currentSet.has(c.id);
        const unlocked = inCurrent || accountSet.has(c.id);
        const sp = SPECIES_META[c.species] || SPECIES_META.human;
        const rar = RARITY_META[c.rarity] || RARITY_META.common;
        const trait = c.trait ? TRAIT_META[c.trait] : null;
        if (!unlocked) {
          return `
            <div class="album-card locked" title="${getRequirementHint(c)}">
              <div class="album-species-icon">${sp.icon}</div>
              <div class="album-name">${rar.icon} ???</div>
              <div class="album-sub">${sp.name} · ${rar.label}</div>
              <div class="album-hint">${getRequirementHint(c)}</div>
            </div>
          `;
        }
        const imgUrl = getVillagerPortraitUrl(c);
        const sessionTag = inCurrent
          ? '<span class="album-tag current">🟢 Neste vale</span>'
          : '<span class="album-tag other">🟡 Outra sessão</span>';
        return `
          <div class="album-card" title="${c.quote}">
            ${imgUrl ? `<img class="album-portrait" src="${imgUrl}" alt="${c.name}" />` : `<div class="album-species-icon">${sp.icon}</div>`}
            <div class="album-name">${rar.icon} ${c.name}</div>
            <div class="album-sub">${sp.icon} ${c.title}</div>
            <div class="album-mbti">${c.personality}</div>
            ${trait ? `<div class="album-trait">${trait.icon} ${trait.label}</div>` : ''}
            ${sessionTag}
          </div>
        `;
      }).join('')}</div>`;
      return;
    }

    const villagers = Array.isArray(world.villagers) ? world.villagers : [];
    const specialists = villagers.filter((v) => v && getTechsForJob(v.job).length > 0);
    if (specialists.length === 0) {
      refs.profList.innerHTML = '<div class="prof-empty">Nenhum especialista com pesquisa ainda. Os 3 primeiros moradores são generalistas!</div>';
      return;
    }
    refs.profList.innerHTML = specialists.map((v) => {
      const known = Array.isArray(v.knownTechs) ? v.knownTechs : [];
      const stars = known.length > 0 ? `<span class="prof-stars">${'★'.repeat(known.length)}</span>` : '';
      const jobTitle = JOB_LABELS[v.job] || v.job;
      const displayName = v.name ? `${v.name} (${jobTitle})` : `${jobTitle} #${v.id}`;
      const trait = v.trait ? TRAIT_META[v.trait] : null;
      const nextTech = getNextResearchableTech(v);
      const check = nextTech ? canAttemptResearch(world, v, nextTech.id) : null;
      const prog = nextTech && v.researchProgress?.[nextTech.id]
        ? ` (${Math.round(v.researchProgress[nextTech.id] * 100)}% avanço)`
        : '';
      // Verifica se há aprendiz da mesma profissão que possa receber ensino de alguma técnica deste mestre
      const apprentice = villagers.find((o) =>
        o && o.id !== v.id && o.job === v.job &&
        known.some((tid) => !villagerHasTech(o, tid) && (!TECH_DEFINITIONS[tid]?.requires || villagerHasTech(o, TECH_DEFINITIONS[tid].requires)))
      );
      const teachableId = apprentice
        ? known.find((tid) => !villagerHasTech(apprentice, tid) && (!TECH_DEFINITIONS[tid]?.requires || villagerHasTech(apprentice, TECH_DEFINITIONS[tid].requires)))
        : null;

      return `
        <div class="prof-card">
          <div class="prof-card-head">
            <span>${displayName}</span>
            ${stars}
          </div>
          ${v.personality ? `<div class="prof-sub">${v.title || ''} · ${v.personality}${trait ? ` · ${trait.icon} ${trait.label}` : ''}</div>` : ''}
          ${known.length > 0 ? `<div class="prof-known">Domina: ${known.map((id) => TECH_DEFINITIONS[id]?.name || id).join(', ')}</div>` : ''}
          ${nextTech ? `
            <div class="prof-next">
              <div><strong>${nextTech.name}</strong>${prog} — <span class="prof-cost">${formatTechCost(nextTech.cost)}</span></div>
              <div class="prof-desc">${nextTech.desc}</div>
              <button class="btn-primary prof-btn" data-research-vid="${v.id}" data-research-tid="${nextTech.id}" ${check?.ok ? '' : 'disabled'} title="${check?.ok ? 'Tentar descobrir técnica' : check?.reason}">🔬 Pesquisar</button>
            </div>
          ` : '<div class="prof-mastered">✨ Maestria completa!</div>'}
          ${teachableId ? `
            <button class="btn-secondary prof-btn" data-teach-mid="${v.id}" data-teach-aid="${apprentice.id}" data-teach-tid="${teachableId}">🎓 Ensinar ${TECH_DEFINITIONS[teachableId]?.name} p/ ${apprentice.name || ('#' + apprentice.id)}</button>
          ` : ''}
        </div>
      `;
    }).join('');
  }

  refs.profTabs?.addEventListener('click', (e) => {
    const btn = e.target.closest('.build-tab[data-prof-tab]');
    if (!btn) return;
    profTab = btn.dataset.profTab || 'workers';
    refs.profTabs.querySelectorAll('.build-tab').forEach((b) => b.classList.toggle('active', b === btn));
    if (lastWorldForProf) renderProfessionsList(lastWorldForProf);
  });

  refs.btnProfessions?.addEventListener('click', () => {
    isProfessionsOpen = !isProfessionsOpen;
    refs.professionsPopover?.classList.toggle('hidden', !isProfessionsOpen);
    refs.btnProfessions?.classList.toggle('active', isProfessionsOpen);
    refs.btnMobProf?.classList.toggle('active', isProfessionsOpen);
    if (isProfessionsOpen && lastWorldForProf) renderProfessionsList(lastWorldForProf);
  });
  refs.btnProfClose?.addEventListener('click', () => {
    isProfessionsOpen = false;
    refs.professionsPopover?.classList.add('hidden');
    refs.btnProfessions?.classList.remove('active');
    refs.btnMobProf?.classList.remove('active');
  });
  refs.profList?.addEventListener('click', (e) => {
    const rBtn = e.target.closest('button[data-research-vid]');
    if (rBtn) {
      handlers.onAttemptResearch?.(Number(rBtn.dataset.researchVid), rBtn.dataset.researchTid);
      return;
    }
    const fBtn = e.target.closest('button[data-rarity-filter]');
    if (fBtn) {
      albumRarityFilter = fBtn.dataset.rarityFilter || 'all';
      if (lastWorldForProf) renderProfessionsList(lastWorldForProf);
      return;
    }
    const cBtn = e.target.closest('button[data-collect-cat]');
    if (cBtn) {
      collectionCatFilter = cBtn.dataset.collectCat || 'all';
      if (lastWorldForProf) renderProfessionsList(lastWorldForProf);
      return;
    }
    const placeBtn = e.target.closest('button[data-place-sculpture]');
    if (placeBtn) {
      const id = placeBtn.dataset.placeSculpture;
      isProfessionsOpen = false;
      refs.professionsPopover?.classList.add('hidden');
      refs.btnProfessions?.classList.remove('active');
      handlers.onSelectSculpturePlacement?.(id);
      return;
    }
    const cancelSculptBtn = e.target.closest('button[data-cancel-sculpture]');
    if (cancelSculptBtn) {
      handlers.onCancelSculpturePlacement?.();
      return;
    }
    const hatBtn = e.target.closest('button[data-equip-hat]');
    if (hatBtn) {
      handlers.onEquipCollectibleHat?.(hatBtn.dataset.equipHat || '', hatBtn.dataset.equipHatName || '');
      return;
    }
    const tBtn = e.target.closest('button[data-teach-mid]');
    if (tBtn) {
      handlers.onTeachApprentice?.(Number(tBtn.dataset.teachMid), Number(tBtn.dataset.teachAid), tBtn.dataset.teachTid);
    }
  });

  function renderPlayerProfModal(world) {
    if (!refs.playerProfGrid) return;
    const unlocked = Boolean(world?.professionUnlocked);
    const activeProf = world?.playerProfession || null;
    if (refs.playerProfSubtitle) {
      refs.playerProfSubtitle.textContent = unlocked
        ? 'Escolha sua especialidade ativa (trocável a qualquer momento):'
        : 'Evolua o vale para a Era 2, melhore sua tenda (Nv. 1+) ou chegue ao Dia 2 para desbloquear.';
    }
    refs.playerProfGrid.innerHTML = PLAYER_PROFESSION_LIST.map((p) => {
      const isActive = activeProf === p.id;
      return `
        <div class="prof-choice-card${isActive ? ' active' : ''}">
          <div class="prof-choice-title">${p.icon} ${p.name}</div>
          <div class="prof-choice-perk">${p.perk}</div>
          <button class="btn-primary prof-btn" data-select-pprof="${p.id}" ${unlocked ? '' : 'disabled'}>
            ${isActive ? '✓ Ativa' : (unlocked ? 'Escolher' : '🔒 Bloqueada')}
          </button>
        </div>
      `;
    }).join('');
  }

  refs.btnPlayerProf?.addEventListener('click', () => {
    if (!refs.playerProfModal) return;
    renderPlayerProfModal(lastWorldForProf);
    refs.playerProfModal.classList.remove('hidden');
  });
  refs.btnPlayerProfClose?.addEventListener('click', () => {
    refs.playerProfModal?.classList.add('hidden');
  });
  refs.playerProfModal?.addEventListener('click', (e) => {
    if (e.target === refs.playerProfModal) {
      refs.playerProfModal.classList.add('hidden');
      return;
    }
    const btn = e.target.closest('button[data-select-pprof]');
    if (btn && !btn.disabled) {
      handlers.onSelectPlayerProfession?.(btn.dataset.selectPprof);
      refs.playerProfModal.classList.add('hidden');
    }
  });

  refs.btnMirror?.addEventListener('click', () => {
    setMobileTopExpanded(false);
    handlers.onOpenCharEditor?.();
  });
  refs.btnHiMirror?.addEventListener('click', () => {
    handlers.onOpenCharEditor?.();
  });
  refs.btnSleepConfirm?.addEventListener('click', () => {
    handlers.onConfirmSleep?.();
  });
  refs.btnSleepCancel?.addEventListener('click', () => {
    handlers.onDismissSleepPrompt?.();
  });

  // 2. Pan Toggle Button
  refs.btnPan.addEventListener('click', () => {
    isPanActive = !isPanActive;
    refs.btnPan.classList.toggle('active', isPanActive);
    // When pan is active, tool selection is cleared or independent per game logic
    if (isPanActive) {
      setDrawerOpen(false);
      setActiveTool(null);
      if (handlers.onSelectTool) handlers.onSelectTool(null);
    }
    if (handlers.onTogglePan) handlers.onTogglePan(isPanActive);
  });

  // 3. Rest until Dawn Button
  refs.btnDawn.addEventListener('click', () => {
    if (handlers.onRestDawn) handlers.onRestDawn();
  });

  // ritmo da natureza (GDD §7.12)
  if (refs.btnPace) {
    refs.btnPace.addEventListener('click', () => {
      if (handlers.onTogglePace) handlers.onTogglePace();
    });
  }

  // 4. Audio Mute / Unmute Button & Camera Rotation Buttons
  let audioMuted = false;
  refs.btnAudio.addEventListener('click', () => {
    audioMuted = !audioMuted;
    refs.btnAudio.textContent = audioMuted ? '🔇' : '🔊';
    if (handlers.onToggleAudio) handlers.onToggleAudio(audioMuted);
  });

  if (refs.btnRotL) {
    refs.btnRotL.addEventListener('click', () => {
      if (handlers.onRotateLeft) handlers.onRotateLeft();
    });
  }
  if (refs.btnRotR) {
    refs.btnRotR.addEventListener('click', () => {
      if (handlers.onRotateRight) handlers.onRotateRight();
    });
  }
  if (refs.btnCenterCam) {
    refs.btnCenterCam.addEventListener('click', () => {
      if (handlers.onResetView) handlers.onResetView();
    });
  }

  // Touch Pad Virtual Joystick & Jump wire
  const touchPadEl = rootEl.querySelector('#touchPad');
  let resetJoystickFn = null;
  if (touchPadEl) {
    const joystickEl = touchPadEl.querySelector('#touchJoystick');
    const knobEl = touchPadEl.querySelector('#touchJoyKnob');
    if (joystickEl && knobEl) {
      const MAX_R = 34;
      const DEAD_R = 9;
      const AXIS_TH = 11;
      let joyPointerId = null;
      let joyOriginX = 0;
      let joyOriginY = 0;
      const activeKeys = { KeyW: false, KeyA: false, KeyS: false, KeyD: false };

      function setJoyKeys(w, a, s, d) {
        const next = { KeyW: w, KeyA: a, KeyS: s, KeyD: d };
        for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) {
          if (activeKeys[k] !== next[k]) {
            activeKeys[k] = next[k];
            handlers.onTouchKey?.(k, next[k]);
          }
        }
      }

      function updateJoyFromPoint(clientX, clientY) {
        const dx = clientX - joyOriginX;
        const dy = clientY - joyOriginY;
        const dist = Math.hypot(dx, dy);
        let cx = dx;
        let cy = dy;
        if (dist > MAX_R) {
          const scale = MAX_R / dist;
          cx *= scale;
          cy *= scale;
        }
        knobEl.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
        if (dist < DEAD_R) {
          setJoyKeys(false, false, false, false);
        } else {
          setJoyKeys(dy < -AXIS_TH, dx < -AXIS_TH, dy > AXIS_TH, dx > AXIS_TH);
        }
      }

      function resetJoystick() {
        joyPointerId = null;
        joystickEl.classList.remove('active');
        knobEl.style.transform = 'translate3d(0px, 0px, 0)';
        setJoyKeys(false, false, false, false);
      }
      resetJoystickFn = resetJoystick;

      joystickEl.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        joyPointerId = e.pointerId;
        try {
          joystickEl.setPointerCapture?.(e.pointerId);
        } catch {
          // Ignore environments without pointer capture
        }
        const rect = joystickEl.getBoundingClientRect();
        joyOriginX = rect.left + rect.width / 2;
        joyOriginY = rect.top + rect.height / 2;
        joystickEl.classList.add('active');
        updateJoyFromPoint(e.clientX, e.clientY);
      });

      joystickEl.addEventListener('pointermove', (e) => {
        if (joyPointerId === null || e.pointerId !== joyPointerId) return;
        updateJoyFromPoint(e.clientX, e.clientY);
      });

      const handleJoyEnd = (e) => {
        if (joyPointerId !== null && e.pointerId === joyPointerId) {
          resetJoystick();
        }
      };
      joystickEl.addEventListener('pointerup', handleJoyEnd);
      joystickEl.addEventListener('pointercancel', handleJoyEnd);
      joystickEl.addEventListener('lostpointercapture', handleJoyEnd);
      window.addEventListener('blur', resetJoystick);
    }

    const btnTouchJump = touchPadEl.querySelector('#btnTouchJump');
    if (btnTouchJump) {
      btnTouchJump.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (handlers.onTouchJump) handlers.onTouchJump();
      });
    }
  }

  function closeDebugDrawer() {
    isDebugOpen = false;
    refs.debugDrawer?.classList.add('hidden');
    refs.btnDebug?.classList.remove('active');
  }

  function handleHudKeydown(e) {
    if (e.key === 'Escape') {
      if (isDebugOpen) closeDebugDrawer();
      if (isMobileTopExpanded) setMobileTopExpanded(false);
    }
  }
  window.addEventListener('keydown', handleHudKeydown);

  // 5. Debug Drawer Toggle Button
  refs.btnDebug.addEventListener('click', () => {
    isDebugOpen = !isDebugOpen;
    refs.debugDrawer.classList.toggle('hidden', !isDebugOpen);
    refs.btnDebug.classList.toggle('active', isDebugOpen);
    setMobileTopExpanded(false);
  });
  refs.btnDebugClose?.addEventListener('click', closeDebugDrawer);

  if (refs.btnHub) {
    refs.btnHub.addEventListener('click', () => {
      setMobileTopExpanded(false);
      handlers.onOpenHub?.();
    });
  }

  let inspectedHutIdx = -1;
  const JOB_LABELS = {
    player_hut: 'Casa do Jogador',
    generalist: 'Aldeão Lato Sensu',
    builder: 'Construtor',
    smith: 'Ferramenteiro',
    oven: 'Cozinheiro',
    kiln: 'Carvoeiro',
    mason: 'Pedreiro',
    carpenter: 'Carpinteiro',
    lumberjack: 'Lenhador',
    farmer: 'Fazendeiro',
    planter: 'Plantador',
    water: 'Aguadeiro',
    miner: 'Mineiro',
    keeper: 'Lampeiro',
    forager: 'Coletor',
    caretaker: 'Zelador',
    resident: 'Morador',
    homemaker: 'Dono(a) de Casa'
  };

  function renderHouseInspector(world) {
    if (!refs.houseInspector || inspectedHutIdx < 0 || !world) return;
    if (!world.struct || world.struct[inspectedHutIdx] !== 4) {
      inspectedHutIdx = -1;
      refs.houseInspector.classList.add('hidden');
      return;
    }
    const level = getHutLevel(world, inspectedHutIdx);
    const curStage = getHouseStage(level);
    const lot = findLotForHut(world, inspectedHutIdx);
    const jobLabel = lot?.job ? (JOB_LABELS[lot.job] || lot.job) : 'Moradia';
    const hasWorkshop = lot && ['smith', 'oven', 'kiln', 'mason', 'carpenter'].includes(lot.job);

    if (refs.hiTitle) refs.hiTitle.textContent = `${curStage.icon} ${curStage.name} (Nv. ${level}/4)`;
    if (refs.hiMeta) {
      refs.hiMeta.textContent = hasWorkshop
        ? `${jobLabel} · ${curStage.stallName}`
        : `${jobLabel}${curStage.enterable ? ' · Entrável' : ' · Abrigo básico'}`;
    }
    if (refs.btnHiEnter) {
      refs.btnHiEnter.disabled = !curStage.enterable;
      refs.btnHiEnter.title = curStage.enterable
        ? 'Entrar no interior da casa (ou aperte E perto da porta)'
        : 'Tenda de Palha (Nv. 0) não possui interior';
    }
    const hutOwner = findVillagerForHut(world, inspectedHutIdx);
    const stars = Array.isArray(hutOwner?.knownTechs) ? hutOwner.knownTechs.length : 0;
    if (refs.hiMeta && hutOwner?.name) {
      refs.hiMeta.textContent = `${hutOwner.name}, ${hutOwner.title} (${jobLabel}) · ${hutOwner.personality}`;
    }
    if (refs.hiMeta && stars > 0) {
      refs.hiMeta.textContent += ` · ${'★'.repeat(stars)}`;
    }
    if (level >= 1 && refs.hiMeta) {
      const cStats = computeHouseComfort(world, inspectedHutIdx);
      refs.hiMeta.textContent += ` · 🛋️ Conforto ${cStats.comfort}`;
    }
    if (refs.btnHiSleep) {
      const isPlayer = lot?.job === 'player_hut';
      const canTentSleep = isPlayer && level === 0;
      const tod = world.timeOfDay ?? 12;
      const isNight = tod >= 18 || tod < 6;
      refs.btnHiSleep.classList.toggle('hidden', !canTentSleep);
      refs.btnHiSleep.disabled = !isNight;
      refs.btnHiSleep.textContent = isNight ? '🛏️ Dormir (2× noite)' : '🌙 Dormir (só à noite)';
      if (refs.btnHiEnter) {
        refs.btnHiEnter.classList.toggle('hidden', canTentSleep);
      }
      if (refs.btnHiMirror) {
        refs.btnHiMirror.classList.toggle('hidden', !isPlayer);
      }
    }

    const active = getHutUpgrade(world, inspectedHutIdx);
    if (active) {
      const targetStage = getHouseStage(active.targetLevel);
      const pct = Math.max(0, Math.min(100, Math.round(((active.progress || 0) / Math.max(1, active.workNeeded || 1)) * 100)));
      refs.hiProgressWrap?.classList.remove('hidden');
      if (refs.hiProgressFill) refs.hiProgressFill.style.width = `${pct}%`;
      if (refs.hiProgressText) {
        const needsBuilder = targetStage.requiresBuilder && !hasVillageBuilder(world);
        refs.hiProgressText.textContent = needsBuilder
          ? `Aguardando Construtor (${pct}%)`
          : `Em construção: ${targetStage.name} (${pct}%)`;
      }
      refs.hiUpgradeBox?.classList.add('hidden');
      return;
    }

    refs.hiProgressWrap?.classList.add('hidden');
    if (level >= HOUSE_STAGES.length - 1) {
      refs.hiUpgradeBox?.classList.remove('hidden');
      if (refs.hiNextLabel) refs.hiNextLabel.textContent = '✨ Nível máximo alcançado!';
      if (refs.hiCost) refs.hiCost.textContent = '';
      if (refs.hiReq) refs.hiReq.textContent = hasWorkshop ? 'Oficina evoluída para Lojinha Entrável.' : 'Proteção máxima contra frio e vento.';
      if (refs.btnHiUpgrade) refs.btnHiUpgrade.classList.add('hidden');
      return;
    }

    const check = canRequestHutUpgrade(world, inspectedHutIdx);
    const nextStage = HOUSE_STAGES[level + 1];
    refs.hiUpgradeBox?.classList.remove('hidden');
    if (refs.hiNextLabel) refs.hiNextLabel.textContent = `Próximo: ${nextStage.icon} ${nextStage.name}`;
    if (refs.hiCost) refs.hiCost.textContent = formatUpgradeCost(discountedCost(world, nextStage.cost || {}));
    if (refs.hiReq) {
      if (check.ok) {
        refs.hiReq.textContent = nextStage.requiresBuilder
          ? '👷 Construtor pronto para a obra.'
          : 'Qualquer aldeão livre pode construir.';
        refs.hiReq.classList.remove('warn');
      } else {
        refs.hiReq.textContent = check.reason;
        refs.hiReq.classList.add('warn');
      }
    }
    if (refs.btnHiUpgrade) {
      refs.btnHiUpgrade.classList.remove('hidden');
      refs.btnHiUpgrade.disabled = !check.ok;
    }
  }

  refs.btnHiClose?.addEventListener('click', () => {
    inspectedHutIdx = -1;
    refs.houseInspector?.classList.add('hidden');
  });

  refs.btnHiEnter?.addEventListener('click', () => {
    if (inspectedHutIdx >= 0) handlers.onEnterStructure?.(inspectedHutIdx);
  });

  refs.btnHiSleep?.addEventListener('click', () => {
    handlers.onRestDawn?.();
  });

  rootEl.querySelector('#btnDebugUpgradeAll')?.addEventListener('click', () => {
    handlers.onDebugUpgradeAllHouses?.();
  });

  const btnInfRes = rootEl.querySelector('#btnDebugInfiniteRes');
  btnInfRes?.addEventListener('click', () => {
    const active = handlers.onDebugToggleInfiniteResources?.();
    btnInfRes.classList.toggle('active', Boolean(active));
    btnInfRes.textContent = active ? '♾️ Recursos: ON' : '♾️ Recursos: OFF';
  });

  rootEl.querySelector('#debugSpawnJobs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-spawn-job]');
    if (btn) handlers.onDebugSpawnJob?.(btn.dataset.spawnJob);
  });

  refs.btnHiUpgrade?.addEventListener('click', () => {
    if (inspectedHutIdx >= 0) handlers.onRequestHutUpgrade?.(inspectedHutIdx);
  });

  // 6. Debug Drawer Weather overrides
  refs.debugWeatherRow.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-weather]');
    if (btn) {
      const valStr = btn.getAttribute('data-weather');
      const val = valStr === 'null' ? null : valStr;
      // update active state styles
      refs.debugWeatherRow.querySelectorAll('[data-weather]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      if (handlers.onSetWeatherOverride) handlers.onSetWeatherOverride(val);
    }
  });

  // 7. Debug Drawer Speed buttons
  refs.debugSpeedRow.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-speed]');
    if (btn) {
      const mult = parseFloat(btn.getAttribute('data-speed')) || 1;
      refs.debugSpeedRow.querySelectorAll('[data-speed]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      if (handlers.onSetSpeed) handlers.onSetSpeed(mult);
    }
  });

  // 7b. Debug Drawer Valley Shape buttons (Bloco C1)
  if (refs.debugShapeRow) {
    refs.debugShapeRow.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-shape]');
      if (btn) {
        const shape = btn.getAttribute('data-shape') || 'basin';
        refs.debugShapeRow.querySelectorAll('[data-shape]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        if (handlers.onSelectShape) handlers.onSelectShape(shape);
      }
    });
  }

  refs.caravanPointer?.addEventListener('click', () => {
    handlers.onClickCaravanPointer?.();
  });

  // 8. Debug Action Buttons
  refs.btnSparkTest.addEventListener('click', () => {
    if (handlers.onSparkTest) handlers.onSparkTest();
  });
  refs.btnAwakenSpring.addEventListener('click', () => {
    if (handlers.onAwakenSpring) handlers.onAwakenSpring();
  });
  refs.btnSimCollapse.addEventListener('click', () => {
    if (handlers.onSimulateCollapse) handlers.onSimulateCollapse();
  });
  if (refs.btnSpawnVillager) {
    refs.btnSpawnVillager.addEventListener('click', () => {
      if (handlers.onSpawnVillager) handlers.onSpawnVillager();
    });
  }
  refs.btnDebugCaravan?.addEventListener('click', () => {
    handlers.onDebugSummonCaravan?.();
  });
  refs.btnSaveNow.addEventListener('click', () => {
    if (handlers.onSaveNow) handlers.onSaveNow();
  });
  refs.btnResetNewDebug.addEventListener('click', () => {
    if (handlers.onResetNew) handlers.onResetNew();
  });

  // 9. Modal Action Buttons
  refs.btnRestartRemains.addEventListener('click', () => {
    if (handlers.onRestartRemains) handlers.onRestartRemains();
  });
  refs.btnResetNew.addEventListener('click', () => {
    if (handlers.onResetNew) handlers.onResetNew();
  });

  // Helper to set tool active visual state
  function setActiveTool(tool) {
    activeTool = tool;
    if (tool !== null) {
      isPanActive = false;
      refs.btnPan.classList.remove('active');
    }
    const group = toolGroup(tool);
    refs.toolBar.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
      if (btn.getAttribute('data-tool') === group) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });
    if (refs.btnBuildDismantle) {
      refs.btnBuildDismantle.classList.toggle('active', tool === 'dismantle');
    }
  }

  // Weather formatting helper
  function formatWeather(w) {
    switch (w) {
      case 'sandstorm': return '🌪️ Areia';
      case 'dew': return '💧 Orvalho';
      case 'rain': return '🌧️ Chuva';
      case 'dry':
      default:
        return '☀️ Seca';
    }
  }

  // Time formatting helper (e.g., world.timeOfDay 0.0 - 1.0 or hours)
  function formatClock(timeVal) {
    // Assuming timeVal is either decimal 0..1 or hours 0..24
    let hours = 6;
    let minutes = 0;
    let icon = '☀️';

    if (typeof timeVal === 'number') {
      if (timeVal <= 1.0) {
        const totalMinutes = timeVal * 24 * 60;
        hours = Math.floor(totalMinutes / 60) % 24;
        minutes = Math.floor(totalMinutes % 60);
      } else {
        hours = Math.floor(timeVal) % 24;
        minutes = Math.floor((timeVal % 1) * 60);
      }
    }

    // relógio de 20 h (GDD §7.17): o sol nasce às 5h (6 solar) e se põe às 15h (18 solar)
    const solar = hours + minutes / 60;
    const game = (solar * 20) / 24;
    if (solar >= 5.5 && solar < 7.5) icon = '🌅';
    else if (solar >= 7.5 && solar < 16.5) icon = '☀️';
    else if (solar >= 16.5 && solar < 18.0) icon = '🌇';
    else icon = '🌙';
    hours = Math.floor(game);
    minutes = Math.floor((game % 1) * 60);

    const hh = String(hours).padStart(2, '0');
    const mm = String(minutes).padStart(2, '0');
    return `${icon} ${hh}:${mm}`;
  }

  // Public HUD Controller API
  return {
    update(world = {}, uiState = {}) {
      if (!world) return;

      // 1. Top Pills
      const generation = world.generation ?? 1;
      const day = world.day ?? 1;
      const era = world.biosphereEra || { era: generation, name: 'Semente no Pó', growthMul: 10 };
      if (refs.pillEra) {
        refs.pillEra.textContent = `Era ${era.era}/6 · Dia ${day}`;
        refs.pillEra.title = `${era.name} · Crescimento ${era.growthMul}×`;
      }

      const clockText = formatClock(world.timeOfDay ?? 0.25);
      if (refs.pillClock) {
        refs.pillClock.textContent = clockText;
      }
      if (refs.mobClock) {
        refs.mobClock.textContent = clockText;
      }

      if (refs.pillWeather) {
        refs.pillWeather.textContent = formatWeather(world.weather);
        const risk = world.sandRisk;
        refs.pillWeather.title = Number.isFinite(risk)
          ? `Risco de tempestade de areia: ${Math.round(risk * 100)}% (cai conforme o vale se firma)`
          : '';
      }

      if (refs.pillWind) {
        const windAngle = Number.isFinite(world.windAngle) ? world.windAngle : 0;
        const windStrength = Number.isFinite(world.windStrength) ? world.windStrength : 0.25;
        const camTurn = Number.isFinite(world.cameraTurn) ? world.cameraTurn : Math.PI * 0.25;
        const wx = Math.cos(windAngle);
        const wy = Math.sin(windAngle);
        const sdx = wx * Math.cos(camTurn) - wy * Math.sin(camTurn);
        const sdy = (wx * Math.sin(camTurn) + wy * Math.cos(camTurn)) * 0.55;
        const deg = Math.round(Math.atan2(sdy, sdx) * (180 / Math.PI));
        if (refs.windArrow) {
          refs.windArrow.style.transform = `rotate(${deg}deg)`;
        }
        if (refs.windLabel) {
          refs.windLabel.textContent =
            windStrength < 0.20 ? 'Calmo'
              : windStrength < 0.44 ? 'Brisa'
                : windStrength < 0.68 ? 'Vento'
                  : 'Vendaval';
        }
        refs.pillWind.classList.toggle('gale', windStrength >= 0.68);
      }

      const greenRatio = typeof world.greenRatio === 'number' ? world.greenRatio : 0;
      if (refs.btnPace) {
        const lab = world.pace === 'lab';
        const label = lab ? '⏱️ Lab 40×' : '⏱️ Jogo';
        if (refs.btnPace.textContent !== label) refs.btnPace.textContent = label;
      }
      if (refs.pillGreen) {
        refs.pillGreen.textContent = `🌿 ${(greenRatio * 100).toFixed(0)}%`;
      }

      if (refs.pillAquifer) {
        const aquiferHp = world.aquiferHp ?? 30;
        const aquiferMax = world.aquiferMax ?? 100;
        const aquiferRatio = aquiferHp / Math.max(1, aquiferMax);
        const pct = Math.round(aquiferRatio * 100);
        let aquiferLabel = `💧 Poço ${pct}%`;
        if (world.springAwakened || aquiferRatio >= 0.72) {
          aquiferLabel = `🌊 Rio ${pct}%`;
        } else if (aquiferRatio >= 0.32) {
          aquiferLabel = `💧 Poços ${pct}%`;
        }
        const op = world.oasisPhase || 1;
        if (world.startMode === 'oasis') {
          aquiferLabel += ` · Oásis F${op}`;
        }
        refs.pillAquifer.textContent = aquiferLabel;
        refs.pillAquifer.classList.toggle('awakened', Boolean(world.springAwakened || aquiferRatio >= 0.72));
        refs.pillAquifer.classList.toggle('critical', aquiferRatio < 0.32);
      }

      // 2. Resources
      const res = world.resources || world.inventory || {};
      const bucketWater = res.water ?? res.bucketWater ?? 0;
      const bucketMax = res.waterMax ?? res.bucketMax ?? 100;
      const wood = res.wood ?? 0;
      const stone = res.stone ?? 0;

      if (refs.resWater) refs.resWater.textContent = `${Math.round(bucketWater)}/${Math.round(bucketMax)}`;
      const waterPct = Math.max(0, Math.min(100, Math.round((bucketWater / Math.max(1, bucketMax)) * 100)));
      if (refs.bucketWaterFill) refs.bucketWaterFill.style.height = `${waterPct}%`;
      if (refs.bucketPct) refs.bucketPct.textContent = `${waterPct}%`;
      if (refs.bucketWidget) {
        refs.bucketWidget.classList.toggle('low', waterPct <= 20);
        refs.bucketWidget.title = `Balde d'Água: ${Math.round(bucketWater)}/${Math.round(bucketMax)} (${waterPct}%)`;
      }
      if (refs.resWood) refs.resWood.textContent = `${wood}`;
      if (refs.resFirewood) refs.resFirewood.textContent = `${Math.floor(res.firewood ?? 0)}`;
      // fogueiras apagadas por falta de lenha: o chip avisa
      if (refs.chipFirewood) refs.chipFirewood.classList.toggle('out', res.firesLit === false);
      if (refs.resStone) refs.resStone.textContent = `${stone}`;
      const foodVal = Math.floor(res.food ?? 0);
      const popVal = world.villagerCount ?? 0;
      if (refs.resFood) refs.resFood.textContent = `${foodVal}`;
      if (refs.resBread) refs.resBread.textContent = `${Math.floor(res.cookedFood ?? 0)}`;
      if (refs.resStraw) refs.resStraw.textContent = `${Math.floor(res.straw ?? 0)}`;
      if (refs.resCharcoal) refs.resCharcoal.textContent = `${Math.floor(res.charcoal ?? 0)}`;
      if (refs.resOre) refs.resOre.textContent = `${Math.floor(world.ore ?? 0)}`;
      if (refs.resTools) refs.resTools.textContent = `${Math.floor(res.tools ?? 0)}`;
      if (refs.resPop) refs.resPop.textContent = `${popVal}`;
      if (refs.mobWater) refs.mobWater.textContent = `💧 ${waterPct}%`;
      if (refs.mobWood) refs.mobWood.textContent = `${wood}`;
      if (refs.mobStone) refs.mobStone.textContent = `${stone}`;
      if (refs.mobFood) refs.mobFood.textContent = `${foodVal}`;
      if (refs.mobPop) refs.mobPop.textContent = `${popVal}`;
      refs.btnMobInventory?.classList.toggle('active', isInventoryOpen);
      refs.btnMobProf?.classList.toggle('active', isProfessionsOpen);
      if (refs.caravanPointer) {
        const activeCar = Boolean(world.caravan && world.caravan.active);
        refs.caravanPointer.classList.toggle('hidden', !activeCar);
        if (activeCar) {
          const scr = world.caravanScreen || (typeof window !== 'undefined' ? window.__DEWKEEPER_CARAVAN_SCREEN__ : null);
          if (refs.caravanPtrIcon) {
            refs.caravanPtrIcon.textContent = world.caravan.visualStyle === 'desert' ? '🏕️' : '🛒';
          }
          if (refs.caravanPtrLabel) {
            refs.caravanPtrLabel.textContent = world.caravan.merchantName || world.caravan.name || 'Caravana';
          }
          if (refs.caravanPtrArrow) {
            if (scr?.active && !scr.onScreen && Number.isFinite(scr.angleRad)) {
              const deg = Math.round((scr.angleRad * 180) / Math.PI);
              refs.caravanPtrArrow.textContent = '▸';
              refs.caravanPtrArrow.style.transform = `rotate(${deg}deg)`;
            } else {
              refs.caravanPtrArrow.textContent = '●';
              refs.caravanPtrArrow.style.transform = 'none';
            }
          }
        }
      }

      if (uiState.timeMode) {
        for (const btn of refs.timeBtns || []) {
          const active = btn.dataset.timeMode === uiState.timeMode;
          btn.classList.toggle('active', active);
          btn.setAttribute('aria-pressed', String(active));
        }
      }
      rootEl.classList.toggle('player-walking', Boolean(uiState.playerMoving) && !isMobileTopExpanded);

      // 2b. Seed drawer (Plantar)
      if (Array.isArray(world.seedDrawer)) {
        seedEntries = world.seedDrawer;
        if (uiState.plantSpecies !== undefined) selectedSpecies = uiState.plantSpecies;
        renderSeedList();
      }

      // 3. UI State sync (active tool or pan if provided in uiState)
      if (uiState.activeTool !== undefined && uiState.activeTool !== activeTool) {
        setActiveTool(uiState.activeTool);
        if (openDrawer && toolGroup(uiState.activeTool) !== openDrawer) setOpenDrawer(null);
      }
      if (uiState.axeMode && uiState.axeMode !== axeMode) {
        axeMode = uiState.axeMode;
        renderAxeList();
      }
      if ((uiState.buildKind && uiState.buildKind !== buildKind) || (uiState.buildRot !== undefined && uiState.buildRot !== buildRot)) {
        buildKind = uiState.buildKind || buildKind;
        buildRot = uiState.buildRot ?? buildRot;
        renderBuildList();
      }
      if (world.housingStatus !== undefined) {
        const nextHousingKey = JSON.stringify(world.housingStatus);
        if (JSON.stringify(housingStatus) !== nextHousingKey) {
          housingStatus = world.housingStatus;
          if (openDrawer === 'build') renderBuildList();
        }
      }
      if (uiState.placement !== undefined) {
        placementState = uiState.placement;
        const placing = Boolean(placementState?.active);
        refs.placementBar?.classList.toggle('hidden', !placing);
        rootEl.classList.toggle('placing-build', placing);
        if (placing) {
          const item = buildItem(placementState.kind);
          const validText = placementState.valid ? 'lugar válido' : 'lugar inválido';
          refs.placementStatus.textContent = `${item?.name || 'Construção'} · ${validText} · toque/arraste e confirme`;
          refs.btnPlacementConfirm.disabled = !placementState.valid;
          refs.btnPlacementRotate.disabled = !['hut', 'windbreak', 'social'].includes(placementState.kind);
          refs.btnPlacementRotate.textContent = placementState.kind === 'social' ? '↻ Tamanho' : '↻ Girar';
        }
      }
      if (uiState.isPan !== undefined && uiState.isPan !== isPanActive) {
        isPanActive = uiState.isPan;
        refs.btnPan.classList.toggle('active', isPanActive);
      }

      // 4. Debug metrics update if drawer open
      if (isDebugOpen) {
        if (refs.dbgHumidity) {
          const hum = world.avgHumidity !== undefined ? `${(world.avgHumidity * 100).toFixed(1)}%` : (world.humidity !== undefined ? `${world.humidity}` : '-');
          refs.dbgHumidity.textContent = hum;
        }
        if (refs.dbgFires) {
          refs.dbgFires.textContent = world.fireCount ?? world.fires ?? 0;
        }
        if (refs.dbgHuts) {
          refs.dbgHuts.textContent = world.hutCount ?? world.huts ?? 0;
        }
        if (refs.dbgAquifer) {
          const regen = (world.aquiferRegenRate ?? 0).toFixed(1);
          const drain = (world.aquiferDrainRate ?? 0).toFixed(1);
          refs.dbgAquifer.textContent = `+${regen} / -${drain}`;
        }
        if (refs.dbgFlora) {
          const trees = world.treeCount ?? world.trees ?? 0;
          const bushes = world.bushCount ?? world.bushes ?? 0;
          refs.dbgFlora.textContent = `🌲 ${trees} / 🌿 ${bushes}`;
        }
      }

      // 4b. House Inspector, Professions & Player Profession live refresh
      lastWorldForProf = world;
      lastUiStateForProf = uiState || {};
      if (refs.btnPlayerProf) {
        const meta = getPlayerProfessionMeta(world.playerProfession);
        refs.btnPlayerProf.textContent = meta
          ? `🎭 ${meta.icon} ${meta.name}`
          : (world.professionUnlocked ? '🎭 Profissão' : '🔒 Profissão (Era 2)');
        refs.btnPlayerProf.classList.toggle('active', Boolean(meta));
      }
      if (isProfessionsOpen) renderProfessionsList(world);
      if (inspectedHutIdx >= 0 && refs.houseInspector && !refs.houseInspector.classList.contains('hidden')) {
        renderHouseInspector(world);
      }

      // 5. Collapse Modal
      const isCollapsed = Boolean(world.collapsed);
      if (refs.collapseOverlay) {
        refs.collapseOverlay.classList.toggle('visible', isCollapsed);
        refs.collapseOverlay.classList.toggle('hidden', !isCollapsed);
        if (isCollapsed) {
          const summaryText = `Era ${generation} · Sobreviveu ${day} dias · Verde atingiu ${(greenRatio * 100).toFixed(0)}%`;
          if (refs.collapseSummary) {
            refs.collapseSummary.textContent = summaryText;
          }
        }
      }
    },

    closeSeedDrawer() {
      if (isDrawerOpen) setDrawerOpen(false);
    },

    closeDrawers() {
      setOpenDrawer(null);
    },

    // atalho de teclado: abre a gaveta da ferramenta (Plantar, Machado, Construir) ou fecha as outras
    openDrawerFor(tool) {
      setOpenDrawer(DRAWER_TOOLS.includes(tool) ? tool : null);
    },

    openSeedDrawer() {
      setDrawerOpen(true);
    },

    openHouseInspector(world, hutIdx) {
      inspectedHutIdx = hutIdx;
      setOpenDrawer(null);
      refs.houseInspector?.classList.remove('hidden');
      renderHouseInspector(world);
    },

    closeHouseInspector() {
      inspectedHutIdx = -1;
      refs.houseInspector?.classList.add('hidden');
    },

    showToast(msg) {
      if (!refs.hudToast) return;
      refs.hudToast.textContent = msg;
      refs.hudToast.classList.add('visible');

      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        refs.hudToast.classList.remove('visible');
      }, 2600);
    },

    showSleepPrompt() {
      refs.sleepPrompt?.classList.remove('hidden');
    },

    hideSleepPrompt() {
      refs.sleepPrompt?.classList.add('hidden');
    },

    destroy() {
      if (toastTimer) clearTimeout(toastTimer);
      window.removeEventListener('keydown', handleHudKeydown);
      if (resetJoystickFn) window.removeEventListener('blur', resetJoystickFn);
      rootEl.innerHTML = '';
    }
  };
}
