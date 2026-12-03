/**
 * Dewfall Entry Point — wires simulation, Canvas 2D renderer, adaptive Web Audio,
 * mobile-first HUD, and local checkpoint/remains persistence.
 */

import './ui/styles.css';
import { createWorld, MAT, STRUCT, recomputeCoverFields, recomputeStats } from './sim/world.js';
import { serializeRemains } from './sim/remains.js';
import { applyTool, stepWorld, restUntilDawn, igniteCell, triggerCollapse, harvestNaturalProp } from './sim/step.js';
import { createEngine3dAdapter } from './render/engine3d-adapter.js';
import { createDewfallAudio } from './audio/dewfall-audio.js';
import { createHud } from './ui/hud.js';
import { createSaveStore } from './services/save-store.js';

const WORLD_SIZE = 64;
const DEFAULT_SEED = 1337;

const ACTION_SFX = {
  dig: 'dig',
  fill: 'dig',
  water: 'water',
  refill: 'water',
  seed: 'seed',
  harvest: 'build',
  windbreak: 'build',
  campfire: 'build',
  hut: 'build',
  ring_campfire: 'build'
};

const WEATHER_LABELS = {
  dry: 'Seca',
  sandstorm: 'Tempestade de Areia',
  dew: 'Orvalho',
  rain: 'Chuva'
};

const store = createSaveStore();
let world = store.loadCheckpoint();
if (!world) {
  const savedRemains = store.loadRemains();
  world = createWorld({ size: WORLD_SIZE, seed: DEFAULT_SEED, remains: savedRemains });
} else {
  recomputeCoverFields(world);
  recomputeStats(world);
}

const uiState = {
  activeTool: 'dig',
  panMode: false,
  speed: 1,
  audioEnabled: false
};

const canvas = document.getElementById('viewport');
const hudRoot = document.getElementById('hudRoot');

const audio = createDewfallAudio();

function syncAudioButton() {
  const btnAudio = hudRoot?.querySelector('#btnAudio');
  if (btnAudio) {
    btnAudio.textContent = audio.isMuted() ? '🔇' : '🔊';
  }
}

function buildHudSnapshot(w) {
  return {
    generation: w.generation,
    day: w.day,
    timeOfDay: w.timeOfDay,
    weather: w.weather,
    greenRatio: w.stats?.greenRatio ?? 0,
    avgHumidity: w.stats?.avgMoisture ?? 0,
    fireCount: w.stats?.activeFires ?? 0,
    hutCount: w.stats?.hutCount ?? 0,
    collapsed: w.collapsed,
    resources: {
      bucketWater: w.bucketWater,
      bucketMax: w.bucketMax,
      seeds: w.seeds,
      wood: w.wood,
      stone: w.stone
    }
  };
}

let hud = null;
let renderer = null;

function syncHud() {
  if (!hud) return;
  hud.update(buildHudSnapshot(world), {
    activeTool: uiState.panMode ? null : uiState.activeTool,
    isPan: uiState.panMode
  });
}

function findSparkTarget(w) {
  const { size, dryFuel, mat, water, moisture, fire } = w;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (
        dryFuel[i] > 0.05 &&
        fire[i] <= 0.05 &&
        mat[i] !== MAT.ROCK &&
        mat[i] !== MAT.WATER &&
        water[i] <= 0.08 &&
        moisture[i] <= 0.35
      ) {
        return { x, y, seeded: false };
      }
    }
  }

  const baseX = Math.min(size - 3, Math.max(2, (w.springX ?? Math.floor(size * 0.5)) + 6));
  const baseY = Math.min(size - 3, Math.max(2, (w.springY ?? Math.floor(size * 0.22)) + 6));

  for (let r = 0; r <= 8; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = baseX + dx;
        const ty = baseY + dy;
        if (tx < 1 || tx >= size - 1 || ty < 1 || ty >= size - 1) continue;
        const i = ty * size + tx;
        if (mat[i] === MAT.ROCK || mat[i] === MAT.WATER || water[i] > 0.12) continue;
        water[i] = 0;
        moisture[i] = 0;
        dryFuel[i] = Math.max(dryFuel[i], 0.8);
        mat[i] = MAT.SAND;
        return { x: tx, y: ty, seeded: true };
      }
    }
  }

  return null;
}

const handlers = {
  onSelectTool(tool) {
    if (!tool) return;
    uiState.activeTool = tool;
    uiState.panMode = false;
    renderer?.setPanMode(false);
    syncHud();
  },

  onTogglePan(nextPan) {
    uiState.panMode = typeof nextPan === 'boolean' ? nextPan : !uiState.panMode;
    renderer?.setPanMode(uiState.panMode);
    syncHud();
  },

  onRestDawn() {
    restUntilDawn(world);
    audio.playSfx('dew');
    syncHud();
    hud.showToast('Amanhecer no vale · orvalho condensando!');
    store.saveCheckpoint(world);
  },

  async onToggleAudio() {
    await audio.unlock();
    const nextMuted = !audio.isMuted();
    audio.setMuted(nextMuted);
    uiState.audioEnabled = !audio.isMuted();
    syncAudioButton();
  },

  onSetWeatherOverride(val) {
    world.weatherOverride = val;
    stepWorld(world, 0.016);
    syncHud();
    const label = val ? (WEATHER_LABELS[val] || val) : 'Automático';
    hud.showToast(`Clima: ${label}`);
  },

  onSetSpeed(mult) {
    uiState.speed = mult;
    hud.showToast(`Velocidade: ×${mult}`);
  },

  onSparkTest() {
    if (world.collapsed) {
      hud.showToast('O vale já colapsou.');
      return;
    }
    const target = findSparkTarget(world);
    if (!target) {
      hud.showToast('Nenhum solo seco inflamável encontrado.');
      return;
    }
    const ignited = igniteCell(world, target.x, target.y, 0.9);
    if (ignited) {
      audio.playSfx('fire');
      syncHud();
      hud.showToast(
        target.seeded
          ? 'Capim seco semeado e faísca acesa!'
          : 'Faísca acesa na vegetação seca!'
      );
    } else {
      hud.showToast('Não foi possível iniciar o fogo aqui.');
    }
  },

  onSimulateCollapse() {
    triggerCollapse(world, 'A seca venceu e o tempo reclama seus vestígios.');
    audio.playSfx('collapse');
    syncHud();
    store.saveCheckpoint(world);
  },

  onSaveNow() {
    const saved = store.saveCheckpoint(world);
    hud.showToast(saved ? 'Progresso salvo localmente!' : 'Não foi possível salvar.');
  },

  onResetNew() {
    store.clearSave();
    world = createWorld({ size: WORLD_SIZE, seed: Date.now() % 100000 });
    renderer?.syncFull(world);
    store.saveCheckpoint(world);
    syncHud();
    hud.showToast('Novo vale gerado!');
  },

  onRestartRemains() {
    const remains = serializeRemains(world);
    store.saveRemains(remains);
    world = createWorld({ size: WORLD_SIZE, seed: world.seed, remains });
    renderer?.syncFull(world);
    store.saveCheckpoint(world);
    syncHud();
    hud.showToast('Era ' + world.generation + ' iniciada sobre os vestígios!');
  },

  onRotateLeft() {
    renderer?.rotateCamera(Math.PI / 4);
  },

  onRotateRight() {
    renderer?.rotateCamera(-Math.PI / 4);
  },

  onResetView() {
    renderer?.resetCamera();
    hud?.showToast('Câmera centralizada na nascente');
  },

  onTouchKey(code, pressed) {
    renderer?.setTouchKey(code, pressed);
  },

  onTouchJump() {
    renderer?.triggerJump();
  }
};

hud = createHud(hudRoot, handlers);
syncAudioButton();

renderer = createEngine3dAdapter(canvas, () => world, {
  onCellTap(gx, gy) {
    if (uiState.panMode) return;
    if (uiState.audioEnabled) {
      audio.unlock();
    }
    const res = applyTool(world, uiState.activeTool, gx, gy);
    if (res.ok) {
      renderer?.triggerToolFx(gx, gy, res.action || uiState.activeTool);
      renderer?.syncStep(world, 0);
      const sfx = ACTION_SFX[res.action];
      if (sfx) audio.playSfx(sfx);
      syncHud();
      if (res.action !== 'dig' && res.action !== 'fill' && res.message) {
        hud.showToast(res.message);
      }
    } else if (res.message) {
      hud.showToast(res.message);
    }
  },
  onHarvestProp(info) {
    const res = harvestNaturalProp(world, info);
    if (res.ok) {
      audio.playSfx('build');
      syncHud();
      if (res.message) hud.showToast(res.message);
      renderer?.syncStep(world, 0);
      store.saveCheckpoint(world);
    }
  }
});

renderer.syncFull(world);
syncHud();

let lastTime = performance.now();
let wasCollapsed = Boolean(world.collapsed);

function frame(now) {
  const realDt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;

  if (!document.hidden) {
    const simDt = realDt * uiState.speed;
    if (simDt > 0 && !world.collapsed) {
      const substeps = Math.max(1, Math.ceil(simDt / 0.05));
      const subDt = simDt / substeps;
      for (let s = 0; s < substeps; s++) {
        stepWorld(world, subDt);
        if (world.collapsed) break;
      }
    }

    if (world.collapsed && !wasCollapsed) {
      wasCollapsed = true;
      audio.playSfx('collapse');
      store.saveCheckpoint(world);
    } else if (!world.collapsed && wasCollapsed) {
      wasCollapsed = false;
    }

    audio.update(world, realDt);
    syncHud();
    renderer.syncStep(world, realDt);
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    store.saveCheckpoint(world);
  } else {
    lastTime = performance.now();
  }
});

window.addEventListener('beforeunload', () => {
  store.saveCheckpoint(world);
});

setInterval(() => {
  store.saveCheckpoint(world);
}, 60000);

window.__DEWFALL__ = {
  getWorld: () => world,
  getStats: () => ({
    ...world.stats,
    day: world.day,
    timeOfDay: world.timeOfDay,
    generation: world.generation,
    weather: world.weather,
    collapsed: world.collapsed,
    dewPulseActive: world.dewPulseActive,
    resources: {
      bucketWater: world.bucketWater,
      seeds: world.seeds,
      wood: world.wood,
      stone: world.stone
    }
  }),
  applyTool: (t, x, y) => {
    const res = applyTool(world, t, x, y);
    if (res.ok) {
      renderer?.triggerToolFx(x, y, res.action || t);
      renderer?.syncStep(world, 0);
    }
    syncHud();
    return res;
  },
  step: (dt) => {
    stepWorld(world, dt);
    renderer?.syncStep(world, dt);
    syncHud();
  },
  restUntilDawn: () => {
    restUntilDawn(world);
    renderer?.syncStep(world, 0);
    syncHud();
  },
  igniteCell: (x, y) => {
    const ok = igniteCell(world, x, y);
    if (ok) renderer?.syncStep(world, 0);
    syncHud();
    return ok;
  },
  triggerCollapse: (r) => {
    triggerCollapse(world, r);
    renderer?.syncStep(world, 0);
    syncHud();
  },
  restartWithRemains: handlers.onRestartRemains,
  resetNew: handlers.onResetNew,
  renderer
};

window.__DEWFALL_APP__ = {
  getWorld: () => world,
  renderer,
  handlers
};
