/**
 * Dewfall Mobile-First HUD & Collapse Modal Controller
 * Path: C:\github\Dewfall\src\ui\hud.js
 */

export function createHud(rootEl, handlers = {}) {
  if (!rootEl) {
    throw new Error('createHud requires a valid rootEl element');
  }

  // Ensure rootEl has proper base styling or class if needed, or clear content
  rootEl.id = rootEl.id || 'hudRoot';

  // Build structure inside rootEl matching styles.css 100%
  rootEl.innerHTML = `
    <!-- Top Bar -->
    <div class="hud-top">
      <div class="hud-top-row">
        <div class="hud-pills">
          <span class="pill pill-era" id="pillEra">Era 1 · Dia 1</span>
          <span class="pill pill-clock" id="pillClock">☀️ 06:00</span>
          <span class="pill pill-weather" id="pillWeather">☀️ Seca</span>
          <span class="pill pill-wind" id="pillWind" title="Direção e intensidade do vento">
            <span class="wind-arrow" id="windArrow">➤</span>
            <span id="windLabel">Brisa</span>
          </span>
          <span class="pill pill-green" id="pillGreen">🌿 0%</span>
          <span class="pill pill-aquifer" id="pillAquifer" title="HP do Lençol Freático">💧 Poço 30%</span>
        </div>
        <div class="hud-actions">
          <button class="btn-icon" id="btnRotL" title="Girar Câmera 45° Esquerda" aria-label="Girar Câmera Esquerda">⟲</button>
          <button class="btn-icon" id="btnRotR" title="Girar Câmera 45° Direita" aria-label="Girar Câmera Direita">⟳</button>
          <button class="btn-icon" id="btnCenterCam" title="Centralizar Câmera" aria-label="Centralizar Câmera">🧭</button>
          <button class="btn-icon" id="btnAudio" title="Alternar Som" aria-label="Alternar Som">🔊</button>
          <button class="btn-icon" id="btnDebug" title="Alternar Painel Debug" aria-label="Alternar Painel Debug">🛠️</button>
          <button class="link-pill" id="btnPace" title="Ritmo da natureza: Jogo (lento) ou Lab (12× mais rápido). O dia dura o mesmo." aria-label="Alternar ritmo">⏱️ Lab 12×</button>
          <a class="link-pill" href="/music-lab.html" target="_blank" rel="noopener">🎵 Lab</a>
        </div>
      </div>
      <div class="hud-resources" id="hudResources">
        <span class="res-chip"><span class="res-icon">💧</span><span id="resWater">0/100</span></span>
        <span class="res-chip"><span class="res-icon">🌱</span><span id="resSeeds">0</span></span>
        <span class="res-chip"><span class="res-icon">🪵</span><span id="resWood">0</span></span>
        <span class="res-chip"><span class="res-icon">🪨</span><span id="resStone">0</span></span>
      </div>
    </div>

    <!-- Collapsible Debug Drawer -->
    <div class="debug-drawer hidden" id="debugDrawer">
      <div style="font-size: 12px; font-weight: 700; color: #E8C07D; margin-bottom: 2px;">Painel de Depuração & Testes</div>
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
        <button class="debug-btn" data-speed="1">×1</button>
        <button class="debug-btn" data-speed="5">×5</button>
      </div>
      <div style="font-size: 11px; color: rgba(245,239,230,0.7); margin-top: 4px; margin-bottom: 4px;">Ações de Teste:</div>
      <div class="debug-row">
        <button class="debug-btn" id="btnAwakenSpring">🌊 Despertar Fonte</button>
        <button class="debug-btn" id="btnSparkTest">🔥 Faísca</button>
        <button class="debug-btn" id="btnSimCollapse">💀 Colapso</button>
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

    <!-- Mobile Touch D-Pad + Jump Overlay -->
    <div class="touch-pad" id="touchPad">
      <div class="touch-dpad">
        <div></div>
        <button class="touch-key" data-key="KeyW" aria-label="Andar Norte">▲</button>
        <div></div>
        <button class="touch-key" data-key="KeyA" aria-label="Andar Oeste">◀</button>
        <button class="touch-key" data-key="KeyS" aria-label="Andar Sul">▼</button>
        <button class="touch-key" data-key="KeyD" aria-label="Andar Leste">▶</button>
      </div>
      <button class="touch-jump" id="btnTouchJump" aria-label="Pular">PULAR</button>
    </div>

    <!-- Bottom Thumb Toolbar -->
    <div class="hud-bottom">
      <div class="seed-drawer hidden" id="seedDrawer">
        <div class="seed-drawer-head">
          <span class="seed-drawer-title">Sementes</span>
          <span class="seed-drawer-hint">planta até 2 tiles de você</span>
        </div>
        <div class="seed-list" id="seedList" role="listbox" aria-label="Sementes disponíveis"></div>
        <div class="seed-blurb" id="seedBlurb"></div>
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
        <button class="tool-btn" data-tool="harvest" title="Corta árvores/arbustos secos e recolhe troncos ou frutos">
          <span class="tool-icon">🪓</span>
          <span class="tool-label">Cortar</span>
        </button>
        <button class="tool-btn" data-tool="campfire" title="Aquece brotos à noite e gera cinzas férteis (2 madeira)">
          <span class="tool-icon">🔥</span>
          <span class="tool-label">Fogueira</span>
        </button>
        <button class="tool-btn" data-tool="hut" title="Cabana rústica: estabiliza solo ao redor (≥ 0) e protege do vento">
          <span class="tool-icon">🛖</span>
          <span class="tool-label">Cabana</span>
        </button>
        <button class="tool-btn" id="btnPan" title="Girar / Olhar Câmera">
          <span class="tool-icon">👁️</span>
          <span class="tool-label">Girar</span>
        </button>
        <button class="tool-btn" id="btnDawn" title="Amanhecer">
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
  `;

  // Cached DOM references for high-performance updates
  const refs = {
    pillEra: rootEl.querySelector('#pillEra'),
    pillClock: rootEl.querySelector('#pillClock'),
    pillWeather: rootEl.querySelector('#pillWeather'),
    pillWind: rootEl.querySelector('#pillWind'),
    windArrow: rootEl.querySelector('#windArrow'),
    windLabel: rootEl.querySelector('#windLabel'),
    pillGreen: rootEl.querySelector('#pillGreen'),
    pillAquifer: rootEl.querySelector('#pillAquifer'),
    resWater: rootEl.querySelector('#resWater'),
    resSeeds: rootEl.querySelector('#resSeeds'),
    resWood: rootEl.querySelector('#resWood'),
    resStone: rootEl.querySelector('#resStone'),
    btnAudio: rootEl.querySelector('#btnAudio'),
    btnPace: rootEl.querySelector('#btnPace'),
    btnRotL: rootEl.querySelector('#btnRotL'),
    btnRotR: rootEl.querySelector('#btnRotR'),
    btnCenterCam: rootEl.querySelector('#btnCenterCam'),
    btnDebug: rootEl.querySelector('#btnDebug'),
    debugDrawer: rootEl.querySelector('#debugDrawer'),
    hudToast: rootEl.querySelector('#hudToast'),
    toolBar: rootEl.querySelector('#toolBar'),
    plantBadge: rootEl.querySelector('#plantBadge'),
    seedDrawer: rootEl.querySelector('#seedDrawer'),
    seedList: rootEl.querySelector('#seedList'),
    seedBlurb: rootEl.querySelector('#seedBlurb'),
    btnPan: rootEl.querySelector('#btnPan'),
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
    btnSaveNow: rootEl.querySelector('#btnSaveNow'),
    btnResetNewDebug: rootEl.querySelector('#btnResetNewDebug'),
    debugWeatherRow: rootEl.querySelector('#debugWeatherRow'),
    debugSpeedRow: rootEl.querySelector('#debugSpeedRow')
  };

  // State trackers for efficient rendering & event management
  let activeTool = null;
  let isPanActive = false;
  let isDebugOpen = false;
  let toastTimer = null;
  let isDrawerOpen = false;
  let seedEntries = [];
  let seedListKey = '';
  let selectedSpecies = null;

  // Event Listeners setup
  // 1. Tool Selection (delegated on toolBar)
  refs.toolBar.addEventListener('click', (e) => {
    const toolBtn = e.target.closest('.tool-btn[data-tool]');
    if (toolBtn) {
      const tool = toolBtn.getAttribute('data-tool');
      // Plantar abre a gaveta; tocar de novo nela fecha
      if (tool === 'plant') setDrawerOpen(activeTool === 'plant' ? !isDrawerOpen : true);
      else setDrawerOpen(false);
      setActiveTool(tool);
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
    isDrawerOpen = Boolean(open);
    refs.seedDrawer.classList.toggle('hidden', !isDrawerOpen);
    if (isDrawerOpen) showBlurb(selectedSpecies);
  }

  function showBlurb(key) {
    const entry = seedEntries.find((s) => s.key === key);
    refs.seedBlurb.textContent = entry ? `${entry.name} · ${entry.role}: ${entry.blurb}` : '';
  }

  function renderSeedList(force = false) {
    const key = seedEntries.map((s) => `${s.key}:${s.count}`).join('|') + `#${selectedSpecies}`;
    if (!force && key === seedListKey) return;
    seedListKey = key;
    refs.seedList.innerHTML = seedEntries.map((s) => `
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

  // Touch Pad D-Pad & Jump wire
  const touchPadEl = rootEl.querySelector('#touchPad');
  if (touchPadEl) {
    touchPadEl.querySelectorAll('.touch-key[data-key]').forEach(keyBtn => {
      const key = keyBtn.getAttribute('data-key');
      keyBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (handlers.onTouchKey) handlers.onTouchKey(key, true);
      });
      keyBtn.addEventListener('pointerup', (e) => {
        if (handlers.onTouchKey) handlers.onTouchKey(key, false);
      });
      keyBtn.addEventListener('pointercancel', (e) => {
        if (handlers.onTouchKey) handlers.onTouchKey(key, false);
      });
      keyBtn.addEventListener('pointerleave', (e) => {
        if (handlers.onTouchKey) handlers.onTouchKey(key, false);
      });
    });

    const btnTouchJump = touchPadEl.querySelector('#btnTouchJump');
    if (btnTouchJump) {
      btnTouchJump.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (handlers.onTouchJump) handlers.onTouchJump();
      });
    }
  }

  // 5. Debug Drawer Toggle Button
  refs.btnDebug.addEventListener('click', () => {
    isDebugOpen = !isDebugOpen;
    refs.debugDrawer.classList.toggle('hidden', !isDebugOpen);
    refs.btnDebug.classList.toggle('active', isDebugOpen);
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
    refs.toolBar.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
      if (btn.getAttribute('data-tool') === tool) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });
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

    if (hours >= 5 && hours < 8) icon = '🌅';
    else if (hours >= 8 && hours < 17) icon = '☀️';
    else if (hours >= 17 && hours < 20) icon = '🌇';
    else icon = '🌙';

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
      if (refs.pillEra) {
        refs.pillEra.textContent = `Era ${generation} · Dia ${day}`;
      }

      if (refs.pillClock) {
        refs.pillClock.textContent = formatClock(world.timeOfDay ?? 0.25);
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
        const label = lab ? '⏱️ Lab 12×' : '⏱️ Jogo';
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
        refs.pillAquifer.textContent = aquiferLabel;
        refs.pillAquifer.classList.toggle('awakened', Boolean(world.springAwakened || aquiferRatio >= 0.72));
        refs.pillAquifer.classList.toggle('critical', aquiferRatio < 0.32);
      }

      // 2. Resources
      const res = world.resources || world.inventory || {};
      const bucketWater = res.water ?? res.bucketWater ?? 0;
      const bucketMax = res.waterMax ?? res.bucketMax ?? 100;
      const seeds = res.seeds ?? 0;
      const wood = res.wood ?? 0;
      const stone = res.stone ?? 0;

      if (refs.resWater) refs.resWater.textContent = `${bucketWater}/${bucketMax}`;
      if (refs.resSeeds) refs.resSeeds.textContent = `${seeds}`;
      if (refs.resWood) refs.resWood.textContent = `${wood}`;
      if (refs.resStone) refs.resStone.textContent = `${stone}`;

      // 2b. Seed drawer (Plantar)
      if (Array.isArray(world.seedDrawer)) {
        seedEntries = world.seedDrawer;
        if (uiState.plantSpecies !== undefined) selectedSpecies = uiState.plantSpecies;
        renderSeedList();
      }

      // 3. UI State sync (active tool or pan if provided in uiState)
      if (uiState.activeTool !== undefined && uiState.activeTool !== activeTool) {
        setActiveTool(uiState.activeTool);
        if (uiState.activeTool !== 'plant') setDrawerOpen(false);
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

    openSeedDrawer() {
      setDrawerOpen(true);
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

    destroy() {
      if (toastTimer) clearTimeout(toastTimer);
      rootEl.innerHTML = '';
    }
  };
}
