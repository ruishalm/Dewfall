/**
 * DewKeeper Entry Point — wires simulation, Canvas 2D renderer, adaptive Web Audio,
 * mobile-first HUD, and local checkpoint/remains persistence.
 */

import './ui/styles.css';
import { isDevMode } from './dev-mode.js';
import { initPixelIcons } from './ui/icons.js';
import {
  createWorld,
  FLORA,
  MAT,
  STRUCT,
  ECOLOGY_CONFIG,
  previewPlantNetwork,
  getSoilRetention,
  PLANTABLE_SPECIES,
  speciesByKey,
  seedCount,
  totalSeeds,
  recomputeCoverFields,
  recomputeStats
} from './sim/world.js';
import { biomeAt, biomeAllows } from './sim/biomes.js';
import { serializeRemains } from './sim/remains.js';
import { getBiosphereEra } from './sim/flora.js';
import { requestHutUpgrade, getHutLevel, findLotForHut, MAX_HOUSE_LEVEL } from './sim/house-upgrades.js';
import { attemptVillagerResearch, teachTechToApprentice } from './sim/tech-tree.js';
import { saveGuardianProfile } from './services/auth-service.js';
import { canEnterStructure, isShopStruct } from './sim/interiors.js';
import { createInteriorView } from './render/interior-view.js';
import {
  applyTool,
  awakenSpring,
  canPlaceHutAt,
  playerHutBuildStatus,
  harvestNaturalProp,
  hasLivingTreeWithin,
  igniteCell,
  plantBlockReason,
  restUntilDawn,
  stepWorld,
  tramplePass,
  hutFireSpot,
  FIREWOOD_CONFIG,
  wearStage,
  WEAR_NAMES,
  bridgeStage,
  BRIDGE_NAMES,
  isRiverbedDepression,
  roadSpeedMultiplier,
  findPath,
  wellNoTreeRadius,
  inWellNoTreeZone,
  tradeWithCaravan,
  triggerCollapse,
  tryAutoRefillAt
} from './sim/step.js';
import { spawnVillagerForTest, collectEggsNear } from './sim/village.js';
import { createEngine3dAdapter } from './render/engine3d-adapter.js';
import { createDewKeeperAudio } from './audio/dewkeeper-audio.js';
import { createHud } from './ui/hud.js';
import { createLandingHub } from './ui/landing.js';
import { createCharEditorModal } from './ui/char-editor.js';
import { createSaveStore, loadGuardianAppearancePreset, saveGuardianAppearancePreset } from './services/save-store.js';
import { saveProfileSlot } from './services/cloud-saves.js';
import { isProfessionUnlocked, setPlayerProfession } from './sim/player-profession.js';
import { discoverFauna, faunaById } from './sim/fauna-catalog.js';
import { getLocale, getLocalAiEnabled, onLocaleChange, t } from './i18n/locale.js';
import {
  ensureNpcDialogueState,
  adjustNpcAffinity,
  recordNpcMemory,
  buildInitialChipsForNpc
} from './sim/npc-dialogue.js';
import {
  acceptVisitorAsResident,
  declineVisitorMoveIn,
  applyVisitorChatProgress,
  getVisitorBadgeInfo,
  shelterRefugee,
  spawnTutorialRui
} from './sim/visitors.js';
import { notifyTutorial, skipTutorial, skipEpilogue } from './sim/tutorial.js';
import { createTutorialCard } from './ui/tutorial-card.js';
import { createDialogueProvider } from './ai/dialogue-provider.js';
import { createNpcChat } from './ui/npc-chat.js';
import {
  summonCaravanNow,
  executeCaravanDeal,
  applyMerchantChatGoodwill,
  recruitMerchant,
  ensureMerchantRelation
} from './sim/commerce.js';
import { placeSculptureAt, collectibleById } from './sim/collectibles.js';
import { createCaravanModal } from './ui/caravan-modal.js';
import { runWithLoading } from './ui/loading-screen.js';
import { TIME_MODE_SPEED, shouldCancelTool, timeModeForSpeedMultiplier, togglePauseMode } from './ui/time-controls.js';
import { registerBackHandler, syncBackNavigation } from './ui/back-navigation.js';
import { playOpeningCinematic, shouldPlayOpening } from './ui/opening-cinematic.js';

// tiles da simulação: a grade da engine (index.html) dividida por 4 (1080 → 270)
const WORLD_SIZE = Math.round((window.__WORLD_CFG__?.gridW || 256) / 4);
// Ritmo Lab 40x é ferramenta de dev: só com ?dev=1. Jogador comum joga no ritmo do jogo.
const DEV_MODE = isDevMode();
if (DEV_MODE) document.body.classList.add('dev-mode');
// minimapa colapsável no toque (principalmente mobile, onde ele é pequeno)
document.getElementById('minimapCard')?.addEventListener('click', (e) => {
  e.currentTarget.classList.toggle('collapsed');
});
const DEFAULT_PACE = DEV_MODE ? 'lab' : 'jogo';
const DEFAULT_SEED = 1337;

const ACTION_SFX = {
  water: 'water',
  refill: 'water',
  seed: 'seed',
  tree: 'seed',
  plant: 'seed',
  harvest: 'build',
  prune: 'build',
  twigs: 'build',
  windbreak: 'build',
  suggest_path: 'build',
  pave: 'build',
  bridge_plank: 'build',
  well: 'build',
  crop: 'build',
  kiln: 'build',
  oven: 'build',
  smith: 'build',
  gather: 'harvest',
  harvest_crop: 'seed',
  harvest_crop_straw: 'build',
  caravan_trade: 'build',
  dismantle: 'build',
  harvest_fruit: 'seed',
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
// save de um mapa de outro tamanho (ex.: o vale 64 de antes do mapão): começa um vale novo
if (world && world.size !== WORLD_SIZE) world = null;
if (!world) {
  const savedRemains = store.loadRemains();
  world = createWorld({
    size: WORLD_SIZE,
    seed: DEFAULT_SEED,
    remains: savedRemains,
    pace: DEFAULT_PACE,
    startMode: 'oasis',
    tutorial: true,
    playerAppearance: loadGuardianAppearancePreset()
  });
} else {
  if (!DEV_MODE) world.pace = 'jogo';
  recomputeCoverFields(world);
  recomputeStats(world);
}

// Plantar works within this many tiles of the player (Chebyshev); farther, the player walks first
const PLANT_REACH = 2;

// swatch colours of the seed drawer (leaf colour of each species' model)
const SPECIES_SWATCH = {
  arbusto: '#3E8E3A',
  baga: '#A855F7',
  cerca_viva: '#15803D',
  suculenta: '#0D9488',
  arvore: '#2D6A4F',
  algaroba: '#9AAF55',
  salgueiro: '#8CBF5A',
  cipreste: '#1F4D3A',
  aroeira: '#DC2650'
};

const uiState = {
  activeTool: 'water',
  plantSpecies: 'algaroba',
  // Machado: 'prune' (podar, lenha sem matar) ou 'harvest' (derrubar)
  axeMode: 'prune',
  // Construir: o que está escolhido ('hut', 'campfire', 'windbreak', 'pave') e o giro (0..3)
  buildKind: 'hut',
  buildRot: 0,
  waypointAnchor: null,
  valleyShape: 'basin',
  panMode: false,
  placingBuild: false,
  placementCell: null,
  placementValid: false,
  speed: 1,
  timeMode: 'play', // 'pause' | 'play' | 'fast' (máximo 2×)
  playerMoving: false,
  audioEnabled: false,
  placingSculptureId: null
};

const canvas = document.getElementById('viewport');
const hudRoot = document.getElementById('hudRoot');

// Abertura contínua (vale novo): enquanto a cena roda, a simulação
// espera — o tutorial nasce no fim dela, não durante.
let openingActive = false;
let openingHandle = null;

function maybePlayOpening({ isNew = false } = {}) {
  if (!shouldPlayOpening(world, { isNew }) || openingActive) return false;
  openingActive = true;
  document.body.classList.add('opening-active');
  renderer?.setOpeningCamera?.(0.58, Math.PI * 0.16);
  // Dois frames para a engine desenhar o minimapa do vale novo antes
  // de fotografá-lo para o plano do mapa inteiro.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!openingActive) return;
    let mapImageUrl = renderer?.getOpeningMapImageUrl?.(world) || '';
    if (!mapImageUrl) {
      try {
        mapImageUrl = document.getElementById('minimapCanvas')?.toDataURL('image/png') || '';
      } catch { mapImageUrl = ''; }
    }
    const size = world?.size || WORLD_SIZE;
    const oasisX = (world?.wellX ?? world?.springX ?? size * 0.48) / size;
    const oasisY = (world?.wellY ?? world?.springY ?? size * 0.48) / size;
    openingHandle = playOpeningCinematic({
      mapImageUrl,
      oasis: { x: oasisX, y: oasisY },
      onCamera: (zoom, turn) => renderer?.setOpeningCamera?.(zoom, turn),
      onWake: () => {
        renderer?.wakeGuardian?.('Onde...? O vale chamou.');
        audio.playSfx('dew');
      },
      onRevealHud: () => {
        document.body.classList.remove('opening-active');
        syncHud();
      },
      onDone: () => {
        openingActive = false;
        openingHandle = null;
        document.body.classList.remove('opening-active');
        if (world?.tutorial) world.tutorial.openingSeen = true;
        syncHud();
        scheduleSaveCheckpoint(world);
      }
    });
  }));
  return true;
}

const audio = createDewKeeperAudio();

function syncAudioButton() {
  const btnAudio = hudRoot?.querySelector('#btnAudio');
  if (btnAudio) {
    btnAudio.textContent = audio.isMuted() ? '🔇' : '🔊';
  }
}

function buildHudSnapshot(w) {
  return {
    pace: w.pace,
    generation: w.generation,
    biosphereEra: getBiosphereEra(w),
    day: w.day,
    timeOfDay: w.timeOfDay,
    weather: w.weather,
    windAngle: w.windAngle,
    windStrength: w.windStrength,
    cameraTurn: window.__DEWKEEPER_3D__?.getDebugSnapshot?.()?.turn ?? (Math.PI * 0.25),
    greenRatio: w.stats?.greenRatio ?? 0,
    sandRisk: w.stats?.sandRisk ?? 1,
    avgHumidity: w.stats?.avgMoisture ?? 0,
    fireCount: w.stats?.activeFires ?? 0,
    hutCount: w.stats?.hutCount ?? 0,
    collapsed: w.collapsed,
    aquiferHp: w.aquiferHp ?? 30,
    aquiferMax: w.aquiferMax ?? 100,
    aquiferRegenRate: w.aquiferRegenRate ?? 0,
    aquiferDrainRate: w.aquiferDrainRate ?? 0,
    springAwakened: Boolean(w.springAwakened),
    springActive: Boolean(w.springActive),
    treeCount: w.stats?.treeCount ?? 0,
    bushCount: w.stats?.bushCount ?? 0,
    villagerCount: Array.isArray(w.villagers) ? w.villagers.length : 0,
    housingStatus: playerHutBuildStatus(w),
    villagers: Array.isArray(w.villagers) ? w.villagers : [],
    discoveredVillagers: Array.isArray(w.discoveredVillagers) ? w.discoveredVillagers : [],
    discoveredFauna: Array.isArray(w.discoveredFauna) ? w.discoveredFauna : [],
    discoveredCollectibles: Array.isArray(w.discoveredCollectibles) ? w.discoveredCollectibles : [],
    collectibleInventory: w.collectibleInventory || {},
    socialArt: Array.isArray(w.socialArt) ? w.socialArt : [],
    merchantRelations: w.merchantRelations || {},
    recruitedMerchants: Array.isArray(w.recruitedMerchants) ? w.recruitedMerchants : [],
    playerProfession: w.playerProfession || null,
    // recursos no topo p/ o HUD conferir custo de pesquisa e estoque
    wood: w.wood ?? 0, stone: w.stone ?? 0, food: w.food ?? 0,
    firewood: w.firewood ?? 0, straw: w.straw ?? 0, ore: w.ore ?? 0,
    seeds: totalSeeds(w), bucketWater: w.bucketWater ?? 0,
    professionUnlocked: isProfessionUnlocked(w),
    caravan: w.caravan ? { ...w.caravan } : null,
    caravanScreen: (typeof window !== 'undefined' && window.__DEWKEEPER_CARAVAN_SCREEN__) ? window.__DEWKEEPER_CARAVAN_SCREEN__ : null,
    resources: {
      bucketWater: w.bucketWater,
      bucketMax: w.bucketMax,
      seeds: totalSeeds(w),
      wood: w.wood,
      firewood: w.firewood ?? 0,
      firesLit: w.firesLit !== false,
      stone: w.stone,
      food: w.food ?? 0,
      eggs: w.eggs ?? 0,
      cookedFood: w.cookedFood ?? 0,
      straw: w.straw ?? 0,
      charcoal: w.charcoal ?? 0,
      tools: w.tools ?? 0
    },
    seedDrawer: PLANTABLE_SPECIES
      .filter((sp) => sp.key !== 'arbusto')
      .map((sp) => ({
        key: sp.key,
        name: sp.name,
        group: sp.form === FLORA.BUSH ? 'bushes' : 'trees',
        role: sp.role || (sp.form === FLORA.BUSH ? 'Arbusto' : 'Comum'),
        blurb: sp.blurb || (sp.form === FLORA.BUSH
          ? 'Quebra-vento baixo; fecha rede com as árvores.'
          : 'A árvore de sempre: bosque, sombra e madeira. Usa as sementes comuns.'),
        color: SPECIES_SWATCH[sp.key] || '#4ADE80',
        count: seedCount(w, sp)
      }))
  };
}

let hud = null;
let renderer = null;
let tutorialCard = null;

function handleTutorialEvents(events) {
  for (const ev of events || []) {
    if (ev.message) hud?.showToast(ev.message);
    if (ev.type === 'mission_done' || ev.type === 'tutorial_complete') audio.playSfx('dew');
  }
  if (events?.length) {
    syncHud();
    scheduleSaveCheckpoint(world);
  }
}
let lastHoverCell = null;

function findHutNearCell(w, gx, gy) {
  if (!w || !w.struct) return -1;
  const x = Math.floor(gx);
  const y = Math.floor(gy);
  if (x < 0 || y < 0 || x >= w.size || y >= w.size) return -1;
  const idx = y * w.size + x;
  if (w.struct[idx] === STRUCT.HUT) return idx;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      if (ox === 0 && oy === 0) continue;
      const nx = x + ox, ny = y + oy;
      if (nx < 0 || ny < 0 || nx >= w.size || ny >= w.size) continue;
      const ni = ny * w.size + nx;
      if (w.struct[ni] === STRUCT.HUT) return ni;
    }
  }
  return -1;
}

function findEnterableNearCell(w, gx, gy, radius = 1) {
  if (!w || !w.struct) return -1;
  const x = Math.floor(gx);
  const y = Math.floor(gy);
  let bestIdx = -1;
  let bestDist = Infinity;
  for (let oy = -radius; oy <= radius; oy++) {
    for (let ox = -radius; ox <= radius; ox++) {
      const nx = x + ox, ny = y + oy;
      if (nx < 0 || ny < 0 || nx >= w.size || ny >= w.size) continue;
      const ni = ny * w.size + nx;
      const st = w.struct[ni];
      if (st === STRUCT.HUT || st === STRUCT.WAREHOUSE || isShopStruct(st)) {
        const d = Math.hypot(ox, oy);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = ni;
        }
      }
    }
  }
  return bestIdx;
}

function canApplyToolPreview(w, tool, gx, gy) {
  if (!w || w.collapsed) return false;
  const x = Math.floor(gx);
  const y = Math.floor(gy);
  if (x < 0 || x >= w.size || y < 0 || y >= w.size) return false;

  const idx = y * w.size + x;
  const st = w.struct[idx];
  const fl = w.flora ? w.flora[idx] : 0;
  const m = w.mat[idx];
  const wat = w.water[idx];
  const moist = w.moisture[idx];
  const flags = w.plantFlags ? w.plantFlags[idx] : 0;
  const stage = w.plantStage ? w.plantStage[idx] : 0;
  const isFruiting = (fl === FLORA.BUSH || fl === FLORA.TREE) && (flags & 4) !== 0;
  const inWellKeepOut =
    w.wellX !== undefined &&
    w.wellY !== undefined &&
    Math.hypot(x - w.wellX, y - w.wellY) <= ECOLOGY_CONFIG.WELL_PLANT_CLEARING_RADIUS;
  const canPlant =
    !inWellKeepOut &&
    (w.inventory?.seeds ?? w.seeds ?? 0) > 0 &&
    m !== MAT.ROCK &&
    st !== STRUCT.WELL &&
    st !== STRUCT.HUT &&
    wat < 0.25 &&
    w.fire[idx] <= 0.01 &&
    moist >= 0.15;

  switch (tool) {
    case 'water': {
      const distWell = Math.hypot(x - (w.wellX ?? -99), y - (w.wellY ?? -99));
      const isWellTap = st === STRUCT.WELL || distWell <= 1.5;
      const isNaturalWater = wat > 0.10;
      const canRefillAtWell = isWellTap && ((w.aquiferHp ?? 0) >= 1 || isNaturalWater);
      const canIrrigate = (w.bucketWater ?? 0) > 0 && !(m === MAT.ROCK && w.hmap[idx] > 2.2);
      return canRefillAtWell || isNaturalWater || canIrrigate;
    }
    case 'plant': {
      if (isFruiting) return true;
      if (fl !== FLORA.NONE && fl !== FLORA.GRASS) return false;
      const sp = speciesByKey(uiState.plantSpecies);
      return Boolean(sp) && plantBlockReason(w, x, y, sp) === null;
    }
    case 'seed':
      return canPlant || isFruiting || (fl === FLORA.BUSH && w.veg[idx] >= 0.85);
    case 'tree':
      if (isFruiting) return true;
      return canPlant && !inWellNoTreeZone(w, x, y) && !hasLivingTreeWithin(w, x, y, ECOLOGY_CONFIG.TREE_NO_SPREAD_RADIUS);
    case 'harvest':
      return (
        fl === FLORA.DRY_TREE ||
        fl === FLORA.DRY_BUSH ||
        isFruiting ||
        (fl === FLORA.TREE && (stage >= 1 || w.veg[idx] >= 0.42)) ||
        (fl === FLORA.BUSH && w.veg[idx] >= 0.40) ||
        fl === FLORA.STUMP ||
        (fl === FLORA.GRASS && w.veg[idx] >= 0.35) ||
        st === STRUCT.RUIN_HUT ||
        st === STRUCT.RUIN_FIRE ||
        st === STRUCT.WINDBREAK ||
        m === MAT.ROCK
      );
    case 'campfire': {
      if (st !== STRUCT.NONE) {
        return false;
      }
      return (w.firewood ?? 0) >= FIREWOOD_CONFIG.CAMPFIRE_COST && m !== MAT.ROCK && wat < 0.15;
    }
    case 'windbreak':
      return (w.wood ?? 0) >= 1 && st === STRUCT.NONE && m !== MAT.ROCK && wat < 0.2;
    case 'suggest_path':
      return !(m === MAT.ROCK && w.hmap[idx] > 2.2);
    case 'pave':
      return (w.inventory?.stone ?? w.stone ?? 0) >= 1 && m !== MAT.ROCK && st === STRUCT.NONE &&
        ((isRiverbedDepression(w, x, y) || bridgeStage(w, idx) > 0) ? (wat < 0.65 && !(w.bridgePaved && w.bridgePaved[idx] === 1)) : (wat < 0.25 && !(w.paved && w.paved[idx] === 1)));
    case 'bridge_plank':
      return (w.wood ?? 0) >= 1 && m !== MAT.ROCK && st === STRUCT.NONE && isRiverbedDepression(w, x, y);
    case 'well':
      return (w.stone ?? 0) >= 4 && (w.wood ?? 0) >= 2 && st === STRUCT.NONE && !(m === MAT.ROCK && w.hmap[idx] > 2.2);
    case 'crop':
      return (w.wood ?? 0) >= 1 && st === STRUCT.NONE && m !== MAT.ROCK && wat < 0.20 && moist >= 0.15;
    case 'kiln':
      return (w.stone ?? 0) >= 3 && (w.wood ?? 0) >= 2 && st === STRUCT.NONE && m !== MAT.ROCK && wat < 0.15;
    case 'oven':
      return (w.stone ?? 0) >= 4 && (w.wood ?? 0) >= 1 && st === STRUCT.NONE && m !== MAT.ROCK && wat < 0.15;
    case 'smith':
      return (w.stone ?? 0) >= 4 && (w.wood ?? 0) >= 3 && st === STRUCT.NONE && m !== MAT.ROCK && wat < 0.15;
    case 'gather':
      return (
        st === STRUCT.QUARRY ||
        (st === STRUCT.CROP && w.crops && w.crops[idx] >= 1.0) ||
        m === MAT.ROCK ||
        fl === FLORA.DRY_TREE ||
        fl === FLORA.DRY_BUSH ||
        fl === FLORA.STUMP ||
        isFruiting ||
        st === STRUCT.RUIN_HUT ||
        st === STRUCT.RUIN_FIRE ||
        ((fl === FLORA.NONE || fl === FLORA.GRASS) && st === STRUCT.NONE && w.fertility[idx] >= FIREWOOD_CONFIG.TWIG_MIN_FERTILITY)
      );
    case 'dismantle':
      return (st !== STRUCT.NONE && st !== STRUCT.WELL) || Boolean(w.paved && w.paved[idx] === 1) || Boolean(w.bridgePaved && w.bridgePaved[idx] === 1);
    case 'prune':
      // podar árvore adulta, gravetos debaixo de árvores, plantas secas, tocos e frutos
      return fl === FLORA.TREE || fl === FLORA.DRY_TREE || fl === FLORA.DRY_BUSH || fl === FLORA.STUMP || isFruiting ||
        ((fl === FLORA.NONE || fl === FLORA.GRASS) && st === STRUCT.NONE && w.fertility[idx] >= FIREWOOD_CONFIG.TWIG_MIN_FERTILITY);
    case 'hut': {
      const woodCount = w.inventory?.wood ?? w.wood ?? 0;
      const soilOk = getSoilRetention(w, idx) >= -2;
      return soilOk && woodCount >= 3 && canPlaceHutAt(w, x, y) && playerHutBuildStatus(w).ok;
    }
    case 'social':
    case 'warehouse': {
      const woodNeed = tool === 'warehouse' ? 6 : 2;
      const stoneNeed = tool === 'warehouse' ? 6 : 1;
      if ((w.wood ?? 0) < woodNeed || (w.stone ?? 0) < stoneNeed) return false;
      const half = tool === 'warehouse' ? 5 : (uiState.buildRot >= 2 ? 5 : 3);
      for (let oy = -half; oy < half; oy++) {
        for (let ox = -half; ox < half; ox++) {
          const nx = x + ox, ny = y + oy;
          if (nx < 0 || ny < 0 || nx >= w.size || ny >= w.size) return false;
          const ni = ny * w.size + nx;
          if (w.struct[ni] !== STRUCT.NONE || w.mat[ni] === MAT.ROCK || w.water[ni] >= 0.12) return false;
        }
      }
      return true;
    }
    default:
      return true;
  }
}

function snapToWaypoint(w, gx, gy) {
  if (!Array.isArray(w.waypoints)) return { gx, gy, wp: null };
  let best = null;
  let bestD = 1.55;
  for (let i = 0; i < w.waypoints.length; i++) {
    const wp = w.waypoints[i];
    const d = Math.hypot(wp.x - gx, wp.y - gy);
    if (d <= bestD) {
      bestD = d;
      best = wp;
    }
  }
  return best ? { gx: best.x, gy: best.y, wp: best } : { gx, gy, wp: null };
}

function refreshHoverPreview() {
  const previewCell = uiState.placingBuild ? uiState.placementCell : lastHoverCell;
  if (uiState.panMode && !uiState.placingBuild) {
    renderer?.clearHoverPreview();
  } else if (previewCell) {
    let { gx, gy } = previewCell;
    const tool = uiState.activeTool;
    let waypointPath = null;
    if (tool === 'suggest_path') {
      const snap = snapToWaypoint(world, gx, gy);
      gx = snap.gx;
      gy = snap.gy;
      if (uiState.waypointAnchor) {
        waypointPath = findPath(world, uiState.waypointAnchor.x, uiState.waypointAnchor.y, gx, gy, { maxNodes: 1500 }) || [];
      } else if (snap.wp && Array.isArray(world.waypointEdges)) {
        waypointPath = [];
        for (const edge of world.waypointEdges) {
          if ((edge.a === snap.wp.id || edge.b === snap.wp.id) && Array.isArray(edge.cells)) {
            waypointPath.push(...edge.cells);
          }
        }
      }
    }
    const valid = canApplyToolPreview(world, tool, gx, gy);
    if (uiState.placingBuild) uiState.placementValid = valid;
    const inReach = tool === 'plant' ? isWithinReach(gx, gy) : true;
    renderer?.setTouchAimState?.(!valid ? 'invalid' : inReach ? 'valid' : 'reach');
    const network = (tool === 'tree' || tool === 'seed')
      ? previewPlantNetwork(world, gx, gy, tool)
      : (tool === 'plant' ? previewPlantNetwork(world, gx, gy, uiState.plantSpecies) : null);
    const sp = tool === 'plant' ? speciesByKey(uiState.plantSpecies) : null;
    // o chão pisado tem nome: picada, trilha, caminho, estradinha (GDD §7.14)
    const groundName = bridgeStage(world, gy * world.size + gx) > 0
      ? BRIDGE_NAMES[bridgeStage(world, gy * world.size + gx)]
      : (WEAR_NAMES[wearStage(world, gy * world.size + gx)] || '');
    const speciesLabel = sp ? `${sp.name} · ${biomeAt(world, gy * world.size + gx).name}${biomeAllows(world, gy * world.size + gx, sp) ? ' 🌿' : ''}` : '';
    // cabana ou quebra-vento: mostra o giro e onde vai a fogueirinha (se cabana)
    const fireSpot = tool === 'hut' ? hutFireSpot(world, gx, gy, uiState.buildRot) : -1;
    renderer?.setHoverPreview({
      rot: ['hut', 'windbreak', 'social'].includes(tool) ? uiState.buildRot : 0,
      companion: fireSpot >= 0 ? { gx: fireSpot % world.size, gy: Math.floor(fireSpot / world.size) } : null,
      waypointAnchor: tool === 'suggest_path' ? uiState.waypointAnchor : null,
      waypointPath,
      gx,
      gy,
      tool,
      valid,
      windAngle: world.windAngle,
      network,
      wellClearingRadius: ECOLOGY_CONFIG.WELL_PLANT_CLEARING_RADIUS,
      wellNoTreeRadius: (tool === 'tree' || (tool === 'plant' && sp?.form === FLORA.TREE)) ? wellNoTreeRadius(world) : 0,
      wellNoTree: tool === 'tree' || (tool === 'plant' && sp?.form === FLORA.TREE),
      wellClearing: tool === 'tree' || tool === 'seed' || tool === 'plant',
      // espécie e bioma de destino do tile (🌿 = a espécie nasce sozinha ali)
      label: [speciesLabel, groundName, tool === 'plant' && valid && !inReach ? 'anda até lá' : ''].filter(Boolean).join(' · '),
      reach: tool === 'plant' ? PLANT_REACH : 0,
      inReach
    });
  }
}

function syncHud() {
  if (!hud) return;
  hud.update(buildHudSnapshot(world), {
    activeTool: uiState.panMode ? null : uiState.activeTool,
    isPan: uiState.panMode,
    plantSpecies: uiState.plantSpecies,
    axeMode: uiState.axeMode,
    buildKind: uiState.buildKind,
    buildRot: uiState.buildRot,
    placement: uiState.placingBuild ? {
      active: true,
      kind: uiState.buildKind,
      valid: uiState.placementValid,
      cell: uiState.placementCell
    } : { active: false },
    placingSculptureId: uiState.placingSculptureId,
    timeMode: uiState.timeMode,
    playerMoving: uiState.playerMoving
  });
  if (canvas) canvas.dataset.tool = uiState.panMode ? 'cursor' : (uiState.activeTool || 'cursor');
  tutorialCard?.render(world, { playerMoving: uiState.playerMoving });
  syncBackNavigation();
}

function isWithinReach(gx, gy) {
  const p = renderer?.getPlayerSimCell?.();
  if (!p) return true;
  return Math.max(Math.abs(p.gx - gx), Math.abs(p.gy - gy)) <= PLANT_REACH;
}

// Apply a tool result: effects, sound, HUD and toast (shared by taps and walk-then-plant)
function reportToolResult(res, gx, gy, tool, pickedLogs = 0) {
  if (res.ok) handleTutorialEvents(notifyTutorial(world, { kind: 'tool', action: res.action || tool }));
  if (res.ok) {
    renderer?.triggerToolFx(gx, gy, res.action || tool);
    renderer?.syncStep(world, 0);
    const sfx = ACTION_SFX[res.action];
    if (sfx) audio.playSfx(sfx);
    refreshHoverPreview();
    syncHud();
    if (res.message) {
      hud.showToast(pickedLogs > 0 ? `${res.message} (+${pickedLogs} 🪵 coletado!)` : res.message);
    } else if (pickedLogs > 0) {
      hud.showToast(`+${pickedLogs} 🪵 Tronco(s) coletado(s)!`);
    }
  } else if (pickedLogs > 0) {
    renderer?.triggerToolFx(gx, gy, 'harvest');
    audio.playSfx('build');
    refreshHoverPreview();
    syncHud();
    hud.showToast(`+${pickedLogs} 🪵 Tronco(s) coletado(s)!`);
  } else if (res.message) {
    hud.showToast(res.message);
  }
}

/**
 * Plantar: plant the chosen species at (gx, gy). Within reach it plants now; farther, the
 * player walks until in reach and plants on arrival. A spot that can't take the seed is
 * refused before walking, so the player never walks for nothing.
 */
function plantAt(gx, gy) {
  const species = uiState.plantSpecies;
  const sp = speciesByKey(species);
  const idx = gy * world.size + gx;
  const fl = world.flora[idx];
  const fruiting = (fl === FLORA.BUSH || fl === FLORA.TREE) && (world.plantFlags[idx] & 4) !== 0;
  if (!fruiting) {
    if (!sp) {
      hud.openSeedDrawer();
      hud.showToast('Escolha uma semente na gaveta.');
      return;
    }
    const blocked = fl !== FLORA.NONE && fl !== FLORA.GRASS
      ? { message: 'Já tem uma planta aqui.' }
      : plantBlockReason(world, gx, gy, sp);
    if (blocked) {
      hud.showToast(blocked.message);
      return;
    }
  }
  const plantNow = () => reportToolResult(applyTool(world, 'plant', gx, gy, { species }), gx, gy, 'plant');
  if (isWithinReach(gx, gy)) {
    renderer?.cancelWalk?.();
    plantNow();
    return;
  }
  const pCell = renderer?.getPlayerSimCell?.();
  const path = pCell ? findPath(world, pCell.gx, pCell.gy, gx, gy, { rangeTiles: PLANT_REACH }) : null;
  const walkCb = {
    // the engine calls back from inside its physics step: plant after that step ends
    onArrive: () => queueMicrotask(plantNow),
    onCancel: (reason) => {
      if (reason === 'blocked') hud.showToast('Não consigo chegar até lá.');
    }
  };
  const walkId = (path && path.length > 0 && renderer?.walkAlongCells)
    ? renderer.walkAlongCells(path, PLANT_REACH, walkCb)
    : renderer?.walkToCell?.(gx, gy, PLANT_REACH, walkCb);
  if (!walkId) plantNow();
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

function isNightForSleep(w) {
  const t = w?.timeOfDay ?? 12;
  return t >= 18 || t < 6;
}

function findPlayerHutCell(w) {
  if (!w || !Array.isArray(w.lots)) return null;
  const lot = w.lots.find((l) => l && l.job === 'player_hut' && l.hutIdx >= 0);
  if (!lot || w.struct?.[lot.hutIdx] !== STRUCT.HUT) return null;
  return { idx: lot.hutIdx, x: lot.hutIdx % w.size, y: (lot.hutIdx / w.size) | 0 };
}

let sleepPromptDismissedNearHut = false;

const BUILD_PLACEMENT_TOOLS = ['hut', 'social', 'warehouse', 'campfire', 'windbreak', 'bridge_plank', 'well', 'crop', 'kiln', 'oven', 'smith'];

function initialPlacementCell(kind) {
  const player = renderer?.getPlayerSimCell?.();
  const candidates = [];
  if (lastHoverCell) candidates.push(lastHoverCell);
  if (player) {
    for (let r = 2; r <= 6; r++) {
      for (let oy = -r; oy <= r; oy++) {
        for (let ox = -r; ox <= r; ox++) {
          if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) continue;
          candidates.push({ gx: player.gx + ox, gy: player.gy + oy });
        }
      }
    }
    candidates.push({ gx: player.gx + 2, gy: player.gy + 2 });
  }
  candidates.push({ gx: Math.floor(world.size / 2), gy: Math.floor(world.size / 2) });
  return candidates.find((c) => canApplyToolPreview(world, kind, c.gx, c.gy)) || candidates[0];
}

function clearBuildPlacement() {
  uiState.placingBuild = false;
  uiState.placementCell = null;
  uiState.placementValid = false;
}

function exitBuildPlacementToCursor(message = null) {
  clearBuildPlacement();
  uiState.panMode = true;
  renderer?.setPanMode(true);
  renderer?.clearHoverPreview();
  syncHud();
  if (message) hud?.showToast(message);
}

function enterBuildPlacement(kind) {
  uiState.buildKind = kind;
  uiState.activeTool = kind;
  uiState.panMode = false;
  renderer?.setPanMode(false);
  uiState.placingBuild = true;
  uiState.placementCell = initialPlacementCell(kind);
  lastHoverCell = uiState.placementCell;
  refreshHoverPreview();
  syncHud();
  hud?.showToast('Posicione o fantasma: toque/arraste, gire se precisar e confirme.');
}

function setTimeMode(mode, { toast = true } = {}) {
  if (!Object.hasOwn(TIME_MODE_SPEED, mode)) return;
  uiState.timeMode = mode;
  uiState.speed = TIME_MODE_SPEED[mode];
  if (mode === 'pause') simAccum = 0;
  syncHud();
  if (toast) {
    hud?.showToast(mode === 'pause' ? '❚❚ Tempo pausado' : mode === 'fast' ? '▶▶ Tempo acelerado (2×)' : '▶ Tempo normal');
  }
}

function cancelActiveTool(message = null) {
  if (!shouldCancelTool(uiState)) return false;
  if (uiState.placingBuild) {
    exitBuildPlacementToCursor(message || 'Construção cancelada.');
    return true;
  }
  if (uiState.placingSculptureId) {
    uiState.placingSculptureId = null;
    uiState.panMode = true;
    renderer?.setPanMode(true);
    renderer?.clearHoverPreview();
    syncHud();
    if (message) hud?.showToast(message);
    return true;
  }
  if (!uiState.panMode) {
    uiState.waypointAnchor = null;
    uiState.panMode = true;
    renderer?.setPanMode(true);
    renderer?.clearHoverPreview();
    hud?.closeDrawers?.();
    syncHud();
    if (message) hud?.showToast(message);
    return true;
  }
  return false;
}

// Voltar do Android cancela posicionamento em andamento (construção,
// escultura ou âncora de caminho) em vez de sair. Ferramenta comum
// selecionada não prende o voltar: sem menu, ele sai normalmente.
registerBackHandler('placement', {
  priority: 15,
  isOpen: () => Boolean(uiState.placingBuild || uiState.placingSculptureId || uiState.waypointAnchor),
  close: () => { cancelActiveTool('Posicionamento cancelado.'); }
});

function confirmBuildPlacement({ repeat = false } = {}) {
  if (!uiState.placingBuild || !uiState.placementCell) return false;
  const { gx, gy } = uiState.placementCell;
  const kind = uiState.buildKind;
  refreshHoverPreview();
  if (!uiState.placementValid) {
    hud?.showToast(kind === 'hut' && !playerHutBuildStatus(world).ok
      ? playerHutBuildStatus(world).message
      : 'Aqui não dá para construir. Mova o fantasma para um lugar verde.');
    syncHud();
    return false;
  }
  const res = applyTool(world, kind, gx, gy, { rot: uiState.buildRot });
  reportToolResult(res, gx, gy, kind);
  if (res.ok) {
    scheduleSaveCheckpoint(world);
    if (repeat) {
      // Shift segurado: continua construindo o mesmo tipo, um clique por vez.
      refreshHoverPreview();
      syncHud();
      hud?.showToast('Construído! Shift segurado: clique no próximo lugar (Esc ou botão direito cancela).');
    } else {
      exitBuildPlacementToCursor();
    }
    return true;
  }
  refreshHoverPreview();
  syncHud();
  return false;
}

const handlers = {
  onSelectSpecies(key) {
    if (!speciesByKey(key)) return;
    clearBuildPlacement();
    uiState.plantSpecies = key;
    uiState.activeTool = 'plant';
    uiState.panMode = false;
    renderer?.setPanMode(false);
    refreshHoverPreview();
    syncHud();
  },

  onSelectTool(tool) {
    if (!tool) return;
    clearBuildPlacement();
    // os botões Machado e Construir usam o que foi escolhido na gaveta deles
    if (tool === 'axe') tool = uiState.axeMode;
    else if (tool === 'build') tool = uiState.buildKind;
    uiState.activeTool = tool;
    uiState.panMode = false;
    renderer?.setPanMode(false);
    refreshHoverPreview();
    syncHud();
    // Tutorial mobile: encher o balde são 2 toques (Água, depois poço/poça).
    if (tool === 'water' && window.matchMedia?.('(pointer: coarse)').matches) {
      let seen = false;
      try { seen = Boolean(localStorage.getItem('dewkeeper_bucket_hint_seen')); } catch {}
      if (!seen) {
        try { localStorage.setItem('dewkeeper_bucket_hint_seen', '1'); } catch {}
        hud?.showToast('Encher o balde são 2 toques: 1) ferramenta Água, 2) toque no poço ou numa poça.');
      }
    }
  },

  onSelectAxeMode(mode) {
    if (mode !== 'prune' && mode !== 'harvest') return;
    uiState.axeMode = mode;
    handlers.onSelectTool(mode);
  },

  onSelectBuild(kind) {
    if (![...BUILD_PLACEMENT_TOOLS, 'suggest_path', 'pave'].includes(kind)) return;
    if (BUILD_PLACEMENT_TOOLS.includes(kind)) {
      enterBuildPlacement(kind);
      return;
    }
    uiState.buildKind = kind;
    handlers.onSelectTool(kind);
  },

  onConfirmBuildPlacement() {
    confirmBuildPlacement();
  },

  onCancelBuildPlacement() {
    if (uiState.placingBuild) exitBuildPlacementToCursor('Construção cancelada.');
  },

  // gira a cabana ou quebra-vento 90° (tecla R ou o botão na gaveta Construir)
  onRotateBuild() {
    uiState.buildRot = (uiState.buildRot + 1) % 4;
    refreshHoverPreview();
    syncHud();
  },

  onTogglePan(nextPan) {
    if (nextPan) clearBuildPlacement();
    uiState.panMode = typeof nextPan === 'boolean' ? nextPan : !uiState.panMode;
    renderer?.setPanMode(uiState.panMode);
    refreshHoverPreview();
    syncHud();
  },

  onRestDawn() {
    if (!isNightForSleep(world)) {
      hud?.showToast('☀️ Só é possível dormir durante a noite (após 15h)!');
      return;
    }
    restUntilDawn(world);
    handleTutorialEvents(notifyTutorial(world, { kind: 'rest' }));
    hud?.hideSleepPrompt?.();
    audio.playSfx('dew');
    renderer?.syncDirty?.(world);
    syncHud();
    hud.showToast('🛏️ Você descansou até o amanhecer (crescimento 2× na noite!).');
    store.saveCheckpoint(world);
  },

  onConfirmSleep() {
    handlers.onRestDawn();
  },

  onDismissSleepPrompt() {
    sleepPromptDismissedNearHut = true;
    hud?.hideSleepPrompt?.();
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

  onTogglePace() {
    world.pace = world.pace === 'lab' ? 'jogo' : 'lab';
    store.saveCheckpoint(world);
    syncHud();
    hud.showToast(world.pace === 'lab'
      ? 'Ritmo: Lab — a natureza anda 40× mais rápido'
      : 'Ritmo: Jogo — a natureza anda no tempo de verdade');
  },

  onSetTimeMode(mode) {
    setTimeMode(mode);
  },

  onSetSpeed(mult) {
    // Debug antigo (×5) não passa do teto do jogador: pausa, normal ou 2×.
    setTimeMode(timeModeForSpeedMultiplier(mult));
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

  onAwakenSpring() {
    awakenSpring(world);
    renderer?.syncStep(world, 0);
    syncHud();
    store.saveCheckpoint(world);
  },

  onSpawnVillager() {
    const v = spawnVillagerForTest(world);
    hud.showToast(`Aldeão chegou (${v.job})!`);
    renderer?.syncStep(world, 0);
    syncHud();
    store.saveCheckpoint(world);
  },

  onSaveNow() {
    const saved = store.saveCheckpoint(world);
    hud.showToast(saved ? 'Progresso salvo localmente!' : 'Não foi possível salvar.');
  },

  onTradeCaravan() {
    if (world?.caravan?.active) {
      caravanModal.open(world);
      return;
    }
    const res = tradeWithCaravan(world);
    if (res.ok) audio.playSfx('build');
    syncHud();
    hud.showToast(res.message);
  },

  onClickCaravanPointer() {
    const c = world?.caravan;
    if (!c || !c.active) return;
    if (c.merchantId) ensureMerchantRelation(world, c.merchantId);
    const pCell = renderer?.getPlayerSimCell?.();
    const dist = pCell ? Math.hypot(pCell.gx - c.x, pCell.gy - c.y) : 0;
    if (!pCell || dist <= 7 || !renderer?.walkToCell) {
      caravanModal.open(world);
      return;
    }
    renderer.walkToCell(c.x, c.y, 4, {
      onArrive: () => caravanModal.open(world)
    });
    hud.showToast('Indo até a caravana...');
  },

  onDebugSummonCaravan() {
    const c = summonCaravanNow(world);
    if (!c) return;
    wasCaravanActive = true;
    audio.playSfx('dew');
    renderer?.syncStep(world, 0);
    syncHud();
    store.saveCheckpoint(world);
    hud.showToast(`${c.icon || '🐪'} Caravana de ${c.merchantName} (${c.title}) chegou ao vale!`);
  },

  onSelectSculpturePlacement(id) {
    uiState.placingSculptureId = id || null;
    syncHud();
    if (id) {
      hud.showToast('Clique em um Lote Social ou na Praça do Oásis para instalar a escultura (ESC cancela).');
    }
  },

  onCancelSculpturePlacement() {
    if (!uiState.placingSculptureId) return;
    uiState.placingSculptureId = null;
    syncHud();
    hud.showToast('Instalação de escultura cancelada.');
  },

  onEquipCollectibleHat(hatStyle, name) {
    if (!world) return;
    world.playerAppearance = {
      ...(world.playerAppearance || loadGuardianAppearancePreset()),
      hat: hatStyle || 'none'
    };
    renderer?.setPlayerAppearance?.(world.playerAppearance);
    saveGuardianAppearancePreset(world.playerAppearance);
    syncHud();
    store.saveCheckpoint(world);
    hud.showToast(`👒 Chapéu equipado: ${name || hatStyle}!`);
  },

  onSelectShape(shape) {
    uiState.valleyShape = shape || 'basin';
  },

  async onResetNew() {
    await runWithLoading({
      title: activeSlotName || 'Novo vale',
      stages: [
        { label: 'Gerando o terreno do vale...', run: () => {
    store.clearSave();
    world = createWorld({
      size: WORLD_SIZE,
      seed: Date.now() % 100000,
      pace: world.pace || DEFAULT_PACE,
      shape: uiState.valleyShape || 'basin',
      startMode: 'oasis',
      tutorial: true,
      playerAppearance: loadGuardianAppearancePreset()
    });
    uiState.placingSculptureId = null;
    caravanModal?.close?.();
    wasCaravanActive = Boolean(world.caravan?.active);
    renderer?.syncFull(world);
    renderer?.setPlayerAppearance?.(world.playerAppearance);
    store.saveCheckpoint(world);
    syncHud();
        } },
        { label: 'Plantando o oásis e acordando os moradores...', run: () => {} },
        { label: 'Entrando no vale...', run: () => {
          if (!maybePlayOpening({ isNew: true })) hud.showToast('Novo vale gerado com Oásis central!');
        } }
      ]
    });
  },

  async onRestartRemains() {
    await runWithLoading({
      title: activeSlotName || 'Vale',
      stages: [
        { label: 'Reerguendo o vale sobre os vestígios...', run: () => {
    const remains = serializeRemains(world);
    store.saveRemains(remains);
    world = createWorld({
      size: WORLD_SIZE,
      seed: world.seed,
      remains,
      pace: world.pace || DEFAULT_PACE,
      playerAppearance: world.playerAppearance || loadGuardianAppearancePreset()
    });
    uiState.placingSculptureId = null;
    caravanModal?.close?.();
    wasCaravanActive = Boolean(world.caravan?.active);
    renderer?.syncFull(world);
    renderer?.setPlayerAppearance?.(world.playerAppearance);
    store.saveCheckpoint(world);
    syncHud();
        } },
        { label: 'Acordando os moradores...', run: () => {} },
        { label: 'Entrando no vale...', run: () => hud.showToast('Era ' + world.generation + ' iniciada sobre os vestígios!') }
      ]
    });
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

  onOpenHub() {
    persistActiveSlot();
    activeSlotId = null;
    activeSlotName = null;
    landingHub.show();
  },

  onRequestHutUpgrade(hutIdx) {
    const res = requestHutUpgrade(world, hutIdx);
    if (res.ok) {
      audio.playSfx('build');
      hud.showToast(res.message);
      renderer?.syncStep(world, 0);
      syncHud();
      store.saveCheckpoint(world);
    } else if (res.reason) {
      hud.showToast(res.reason);
    }
  },
  onEnterStructure(idx) {
    tryEnterStructure(idx);
  },
  onDebugUpgradeAllHouses() {
    if (!world?.struct || !world?.hutLevel) return;
    let upgraded = 0;
    for (let i = 0; i < world.struct.length; i++) {
      if (world.struct[i] === STRUCT.HUT && (world.hutLevel[i] || 0) < MAX_HOUSE_LEVEL) {
        world.hutLevel[i] = (world.hutLevel[i] || 0) + 1;
        upgraded++;
      }
    }
    world.hutUpgrades = [];
    renderer?.syncStep?.(world, 0);
    syncHud();
    scheduleSaveCheckpoint(world);
    hud.showToast(upgraded > 0 ? `⬆️ ${upgraded} casa(s) evoluída(s) em +1 nível!` : 'Todas as casas já estão no Nv. 4.');
  },
  onDebugToggleInfiniteResources() {
    if (!world) return false;
    world.debugInfiniteResources = !world.debugInfiniteResources;
    if (world.debugInfiniteResources) {
      refillInfiniteResources(world);
    }
    syncHud();
    scheduleSaveCheckpoint(world);
    hud.showToast(world.debugInfiniteResources ? '♾️ Recursos infinitos ATIVADOS (9999)!' : '♾️ Recursos infinitos desativados.');
    return world.debugInfiniteResources;
  },
  onDebugSpawnJob(job) {
    const v = spawnVillagerForTest(world, job);
    renderer?.syncStep?.(world, 0);
    syncHud();
    scheduleSaveCheckpoint(world);
    hud.showToast(`🏠 ${v.name || job} (${job}) adicionado ao vale!`);
  },
  onAttemptResearch(villagerId, techId) {
    const v = Array.isArray(world.villagers) ? world.villagers.find((x) => x && x.id === villagerId) : null;
    const res = attemptVillagerResearch(world, v, techId);
    if (res.ok) {
      audio.playSfx(res.discovered ? 'dew' : 'build');
      hud.showToast(res.message);
      syncHud();
      renderer?.syncStep(world, 0);
      store.saveCheckpoint(world);
    } else if (res.reason) {
      hud.showToast(res.reason);
    }
  },
  onTeachApprentice(masterId, apprenticeId, techId) {
    const list = Array.isArray(world.villagers) ? world.villagers : [];
    const master = list.find((x) => x && x.id === masterId);
    const apprentice = list.find((x) => x && x.id === apprenticeId);
    const res = teachTechToApprentice(world, master, apprentice, techId);
    if (res.ok) {
      audio.playSfx('dew');
      hud.showToast(res.message);
      syncHud();
      renderer?.syncStep(world, 0);
      store.saveCheckpoint(world);
    } else if (res.reason) {
      hud.showToast(res.reason);
    }
  },
  onSelectPlayerProfession(profId) {
    if (!world) return;
    if (!isProfessionUnlocked(world)) {
      hud?.showToast('Evolua para a Era 2, melhore a Tenda (Nv. 1+) ou chegue ao Dia 2 para escolher uma profissão!');
      return;
    }
    const res = setPlayerProfession(world, profId);
    if (res.ok && res.profession) {
      audio.playSfx('dew');
      syncHud();
      store.saveCheckpoint(world);
      hud?.showToast(`${res.profession.icon} Profissão ativa: ${res.profession.name}!`);
    }
  },
  onOpenCharEditor() {
    charEditorModal?.open(world?.playerAppearance || loadGuardianAppearancePreset());
  },
  onTouchJump() {
    renderer?.triggerJump();
  }
};

const charEditorModal = createCharEditorModal({
  onConfirm(appearance) {
    const saved = saveGuardianAppearancePreset(appearance);
    const user = landingHub?.getUser?.() || null;
    if (user) {
      saveGuardianProfile(user, { playerAppearance: saved }).catch(() => {});
    }
    if (world) {
      world.playerAppearance = saved;
      renderer?.setPlayerAppearance?.(saved);
      if (activeSlotId) {
        store.saveCheckpoint(world);
      }
      syncHud();
      hud?.showToast(`🎨 Visual atualizado (${saved.name || 'Guardião'})!`);
    }
  }
});

hud = createHud(hudRoot, handlers);
tutorialCard = createTutorialCard({
  onSkip() {
    skipTutorial(world);
    hud?.showToast('Tutorial pulado. O vale é seu, sem sussurros.');
    syncHud();
    scheduleSaveCheckpoint(world);
  },
  onSummonRui() {
    const rui = spawnTutorialRui(world);
    if (!rui) {
      hud?.showToast('Já há um estrangeiro no vale. O Rui espera a vez dele.');
      return;
    }
    world.tutorial.epilogue = 'summoned';
    world.tutorial.ruiId = rui.id;
    if (world.lastVisitorToast) {
      hud?.showToast(world.lastVisitorToast);
      world.lastVisitorToast = null;
    }
    audio.playSfx('dew');
    renderer?.syncStep?.(world, 0);
    syncHud();
    scheduleSaveCheckpoint(world);
  },
  onSkipEpilogue() {
    if (world.tutorial?.epilogue === 'summoned') {
      world.tutorial.epilogue = 'done';
    } else {
      skipEpilogue(world);
    }
    syncHud();
    scheduleSaveCheckpoint(world);
  }
});
syncAudioButton();

const caravanModal = createCaravanModal({
  onTrade(offerIdx, mode) {
    const res = executeCaravanDeal(world, offerIdx, mode);
    if (res.ok) {
      audio.playSfx(res.collectibleId ? 'dew' : 'build');
      if (res.collectibleId) {
        const spec = collectibleById(res.collectibleId);
        hud.showToast(spec ? `✨ Colecionável obtido: ${spec.icon} ${spec.name}!` : res.message, spec ? { panel: 'diario', tab: 'colecao' } : null);
      } else {
        hud.showToast(res.message);
      }
      store.saveCheckpoint(world);
    } else {
      if (res.action === 'haggle_failed' || res.action === 'haggle_closed') {
        audio.playSfx('collapse');
        store.saveCheckpoint(world);
      }
      if (res.message) hud.showToast(res.message);
    }
    renderer?.syncStep(world, 0);
    caravanModal.update(world);
    syncHud();
  },
  onChat() {
    const c = world?.caravan;
    caravanModal.close();
    if (!c || !c.active) return;
    const pCell = renderer?.getPlayerSimCell?.();
    const dist = pCell ? Math.hypot(pCell.gx - c.x, pCell.gy - c.y) : 0;
    const openMerchantChat = () => {
      const curCell = renderer?.getPlayerSimCell?.();
      if (curCell) updateNearbyNpcChat(curCell);
      npcChat?.setCollapsed?.(false);
      npcChat?.focusInput?.();
    };
    if (pCell && dist > 5.2 && renderer?.walkToCell) {
      renderer.walkToCell(c.x, c.y, 4, { onArrive: openMerchantChat });
      hud.showToast(`Indo conversar com ${c.merchantName || 'o mercador'}...`);
    } else {
      openMerchantChat();
    }
  },
  onRecruit() {
    const res = recruitMerchant(world, world?.caravan?.merchantId);
    if (res.ok) {
      audio.playSfx('dew');
      caravanModal.close();
      renderer?.syncStep(world, 0);
      syncHud();
      store.saveCheckpoint(world);
      hud.showToast(res.message);
    } else if (res.reason) {
      hud.showToast(res.reason);
      caravanModal.update(world);
    }
  }
});

const interiorView = createInteriorView(document.body, {
  onExit: () => {
    audio.playSfx('dew');
  },
  onSleep: () => {
    if (!isNightForSleep(world)) {
      hud?.showToast('☀️ Só é possível dormir durante a noite (após 15h)!');
      return;
    }
    handlers.onRestDawn?.();
  },
  onMutate: () => {
    syncHud();
    scheduleSaveCheckpoint(world);
  }
});

function tryEnterStructure(idx) {
  if (world?.struct?.[idx] === STRUCT.HUT && getHutLevel(world, idx) === 0) {
    const lot = findLotForHut(world, idx);
    if (lot?.job === 'player_hut') {
      if (!isNightForSleep(world)) {
        hud.showToast('☀️ Só é possível dormir na tenda durante a noite (após 15h)!');
        return false;
      }
      sleepPromptDismissedNearHut = false;
      hud.showSleepPrompt?.();
      return true;
    }
  }
  const check = canEnterStructure(world, idx);
  if (!check.ok) {
    if (check.reason) hud.showToast(check.reason);
    return false;
  }
  hud.closeHouseInspector?.();
  hud.closeDrawers?.();
  let entered = false;
  runWithLoading({
    title: activeSlotName || 'DewKeeper',
    stages: [
      { label: 'Abrindo a porta...', run: () => { entered = interiorView.enter(world, idx); } },
      { label: 'Acendendo a lamparina...', run: () => { if (entered) audio.playSfx('build'); } }
    ]
  });
  return true;
}

renderer = createEngine3dAdapter(canvas, () => world, {
  onViewportChange() {
    // Girar o celular não muda a célula posicionada no mundo; só redesenha
    // preview/HUD já com o tamanho novo (o toque em andamento foi cancelado
    // no adapter para não aplicar nas coordenadas da orientação antiga).
    interiorView.resize();
    refreshHoverPreview();
    syncHud();
  },
  onCancelTool() {
    cancelActiveTool('Ferramenta cancelada.');
  },
  onCellTap(gx, gy, meta = {}) {
    if (uiState.placingBuild) {
      const previous = uiState.placementCell;
      const sameCell = previous && previous.gx === gx && previous.gy === gy;
      uiState.placementCell = { gx, gy };
      lastHoverCell = uiState.placementCell;
      refreshHoverPreview();
      syncHud();
      if (meta.pointerType === 'touch' && !sameCell) return;
      confirmBuildPlacement({ repeat: Boolean(meta.shiftKey) });
      return;
    }
    if (uiState.panMode) return;
    if (uiState.audioEnabled) {
      audio.unlock();
    }
    if (uiState.placingSculptureId) {
      const res = placeSculptureAt(world, uiState.placingSculptureId, gx, gy);
      if (res.ok) {
        uiState.placingSculptureId = null;
        audio.playSfx('build');
        renderer?.syncStep(world, 0);
        syncHud();
        store.saveCheckpoint(world);
        hud.showToast(res.message);
      } else {
        if ((world.collectibleInventory?.[uiState.placingSculptureId] || 0) <= 0) {
          uiState.placingSculptureId = null;
          syncHud();
        }
        hud.showToast(res.reason || res.message || 'Não foi possível colocar a escultura aqui.');
      }
      return;
    }
    if (world.caravan?.active && Number.isFinite(world.caravan.x) && (
      Math.hypot(gx - world.caravan.x, gy - world.caravan.y) <= 3.8 ||
      Math.hypot(gx - world.caravan.x, gy - (world.caravan.y + 1.5)) <= 2.6
    )) {
      if (world.caravan.merchantId) ensureMerchantRelation(world, world.caravan.merchantId);
      const pCell = renderer?.getPlayerSimCell?.();
      const dist = pCell ? Math.hypot(pCell.gx - world.caravan.x, pCell.gy - world.caravan.y) : 0;
      if (!pCell || dist <= 7 || !renderer?.walkToCell) {
        caravanModal.open(world);
      } else {
        renderer.walkToCell(world.caravan.x, world.caravan.y, 4, {
          onArrive: () => caravanModal.open(world)
        });
        hud.showToast(`Indo até a caravana de ${world.caravan.merchantName || 'mercador'}...`);
      }
      return;
    }
    const pickedEggs = collectEggsNear(world, gx, gy, 1.8);
    if (pickedEggs.count > 0) {
      audio.playSfx('dew');
      renderer?.syncStep(world, 0);
      syncHud();
      scheduleSaveCheckpoint(world);
      hud.showToast(`🥚 Coletou ${pickedEggs.count} ovo(s) da galinha (+${pickedEggs.count} comida)!`);
    }
    const pickupR = uiState.activeTool === 'harvest' ? 28 : 18;
    const picked = renderer?.collectLogsNearCell?.(gx, gy, pickupR);
    const pickedLogs = picked?.count > 0 ? picked.count : 0;
    if (pickedLogs > 0) {
      world.wood += pickedLogs;
      syncHud();
    }
    if (uiState.activeTool === 'plant') {
      hud.closeSeedDrawer();
      plantAt(gx, gy);
      return;
    }
    if (uiState.activeTool === 'suggest_path') {
      const snap = snapToWaypoint(world, gx, gy);
      if (!uiState.waypointAnchor) {
        uiState.waypointAnchor = { x: snap.gx, y: snap.gy };
        hud.showToast('Bandeira fixada — clique no destino (ou em outra bandeira) para sugerir a rota!');
        refreshHoverPreview();
        return;
      }
      if (uiState.waypointAnchor.x === snap.gx && uiState.waypointAnchor.y === snap.gy) {
        uiState.waypointAnchor = null;
        hud.showToast('Seleção de bandeira encerrada.');
        refreshHoverPreview();
        return;
      }
      const res = applyTool(world, 'suggest_path', snap.gx, snap.gy, {
        fromX: uiState.waypointAnchor.x,
        fromY: uiState.waypointAnchor.y
      });
      if (res.ok) uiState.waypointAnchor = { x: snap.gx, y: snap.gy };
      reportToolResult(res, snap.gx, snap.gy, 'suggest_path', pickedLogs);
      refreshHoverPreview();
      return;
    }
    if (uiState.activeTool === 'gather') {
      const hutIdx = findHutNearCell(world, gx, gy);
      if (hutIdx >= 0) {
        hud.openHouseInspector(world, hutIdx);
        return;
      }
      const enterIdx = findEnterableNearCell(world, gx, gy, 1);
      if (enterIdx >= 0) {
        tryEnterStructure(enterIdx);
        return;
      }
    }
    if (BUILD_PLACEMENT_TOOLS.includes(uiState.activeTool)) {
      uiState.buildKind = uiState.activeTool;
      uiState.placingBuild = true;
      uiState.placementCell = { gx, gy };
      lastHoverCell = uiState.placementCell;
      refreshHoverPreview();
      syncHud();
      if (meta.pointerType !== 'touch') confirmBuildPlacement({ repeat: Boolean(meta.shiftKey) });
      return;
    }
    const res = applyTool(world, uiState.activeTool, gx, gy, { rot: uiState.buildRot });
    if (uiState.activeTool === 'gather' && !res.ok && res.action === 'empty') {
      if (renderer?.harvestPropNearCell?.(gx, gy, 2.0)) return;
    }
    reportToolResult(res, gx, gy, uiState.activeTool, pickedLogs);
  },
  onCellHover(gx, gy) {
    lastHoverCell = { gx, gy };
    if (uiState.placingBuild) uiState.placementCell = { gx, gy };
    const wasValid = uiState.placementValid;
    refreshHoverPreview();
    if (uiState.placingBuild && wasValid !== uiState.placementValid) syncHud();
  },
  onHarvestProp(info) {
    const res = (info?.kind === 'dry_tree' || info?.kind === 'dry_bush')
      ? applyTool(world, 'harvest', info.gx, info.gy)
      : harvestNaturalProp(world, info);
    if (res.ok) {
      audio.playSfx('build');
      syncHud();
      if (res.message) hud.showToast(res.message);
      renderer?.syncStep(world, 0);
      scheduleSaveCheckpoint(world);
    }
  }
});

renderer.setOnPickupLog?.(({ amount = 1 } = {}) => {
  const gain = Math.max(1, Number(amount) || 1);
  world.wood += gain;
  audio.playSfx('build');
  hud.showToast(gain === 1 ? '+1 🪵 Tronco coletado!' : `+${gain} 🪵 Troncos coletados!`);
  syncHud();
  scheduleSaveCheckpoint(world);
});

renderer.syncFull(world);
renderer.setPlayerAppearance?.(world.playerAppearance);
syncHud();

// Minimapa retrátil: bolinha com N, lembra a preferência, não some andando.
(function initMinimapToggle() {
  const card = document.getElementById('minimapCard');
  if (!card) return;
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');
  let collapsed = null;
  try { collapsed = localStorage.getItem('dewkeeper_minimap_collapsed'); } catch {}
  if (collapsed === null) collapsed = window.innerWidth <= 767 ? '1' : '0';
  const apply = () => {
    const isCollapsed = collapsed === '1';
    card.classList.toggle('minimap-collapsed', isCollapsed);
    card.setAttribute('aria-expanded', String(!isCollapsed));
    card.title = isCollapsed ? 'Abrir minimapa' : 'Recolher minimapa';
    card.setAttribute('aria-label', card.title);
  };
  const toggle = () => {
    collapsed = collapsed === '1' ? '0' : '1';
    try { localStorage.setItem('dewkeeper_minimap_collapsed', collapsed); } catch {}
    apply();
  };
  card.addEventListener('click', toggle);
  card.addEventListener('keydown', (e) => {
    if (e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      toggle();
    }
  });
  apply();
})();

// Botão direito dentro do jogo nunca abre o menu do navegador.
document.getElementById('app')?.addEventListener('contextmenu', (e) => e.preventDefault());

let lastTime = performance.now();
// passo fixo da simulação (segundos de jogo) e o máximo de passos por quadro
const SIM_TICK = 0.25;
const SIM_MAX_TICKS_PER_FRAME = 8; // 2× sem espiral de atraso: o resto é descartado
let lastTrampleCell = -1;
let simAccum = 0;
let wasCollapsed = Boolean(world.collapsed);
let wasCaravanActive = Boolean(world.caravan?.active);
let refillCheckAccum = 0;
let hudSyncAccum = 0;
let lastPlayerCellKey = -1;
let lastPlayerMoveAt = 0;
let lastFireCount = 0;

function frame(now) {
  const realDt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;

  if (!document.hidden) {
    const simDt = openingActive ? 0 : realDt * uiState.speed;
    // o clima que o jogador vê é o da região onde ele está (GDD §7.13)
    const focusCell = renderer?.getPlayerSimCell?.();
    if (focusCell) {
      const moveKey = focusCell.gy * world.size + focusCell.gx;
      if (moveKey !== lastPlayerCellKey) {
        lastPlayerCellKey = moveKey;
        lastPlayerMoveAt = now;
      }
      uiState.playerMoving = now - lastPlayerMoveAt < 650;
      if (world.tutorial?.active && !world.tutorial.done?.walk) {
        handleTutorialEvents(notifyTutorial(world, { kind: 'move', x: focusCell.gx, y: focusCell.gy }));
      }
      world.focusX = focusCell.gx;
      world.focusY = focusCell.gy;
      // pisoteio: cada tile em que o jogador entra ganha uma marca (GDD §7.14)
      const cellKey = focusCell.gy * world.size + focusCell.gx;
      if (cellKey !== lastTrampleCell) {
        if (lastTrampleCell !== -1) tramplePass(world, focusCell.gx, focusCell.gy);
        lastTrampleCell = cellKey;
      }
      // bônus de velocidade em estradas/calçada (Bloco B2)
      renderer?.setMoveSpeedMul?.(roadSpeedMultiplier(world, focusCell.gx, focusCell.gy));
    }
    // a simulação anda em passos fixos de SIM_TICK (4×/s), não a cada quadro (GDD §7.13):
    // mesmo passo dos testes do laboratório e ~15× menos trabalho por segundo
    if (simDt > 0 && !world.collapsed) {
      simAccum += simDt;
      let ticks = 0;
      while (simAccum >= SIM_TICK && ticks < SIM_MAX_TICKS_PER_FRAME) {
        stepWorld(world, SIM_TICK);
        if (world.debugInfiniteResources) refillInfiniteResources(world);
        simAccum -= SIM_TICK;
        ticks++;
        if (world.collapsed) break;
      }
      // muito atrasado (aba travada, velocidade alta): descarta o resto em vez de acumular
      if (simAccum > SIM_TICK * SIM_MAX_TICKS_PER_FRAME) simAccum = 0;
    }

    const fireCount = world.stats?.activeFires || 0;
    if (fireCount > lastFireCount && uiState.timeMode === 'fast') {
      setTimeMode('play', { toast: false });
      hud.showToast('▶ Tempo normal: fogo no vale!');
    }
    lastFireCount = fireCount;

    if (world.collapsed && !wasCollapsed) {
      wasCollapsed = true;
      if (uiState.timeMode === 'fast') setTimeMode('play', { toast: false });
      audio.playSfx('collapse');
      store.saveCheckpoint(world);
    } else if (!world.collapsed && wasCollapsed) {
      wasCollapsed = false;
    }

    if (world.lastUpgradeToast) {
      hud.showToast(world.lastUpgradeToast);
      world.lastUpgradeToast = null;
      audio.playSfx('build');
      scheduleSaveCheckpoint(world);
    }

    if (world.lastOasisToast) {
      hud.showToast(world.lastOasisToast);
      world.lastOasisToast = null;
      audio.playSfx('dew');
      renderer?.syncStep?.(world, 0);
      scheduleSaveCheckpoint(world);
    }

    if (world.lastVillageToast) {
      hud.showToast(world.lastVillageToast);
      world.lastVillageToast = null;
      audio.playSfx('dew');
      scheduleSaveCheckpoint(world);
    }

    if (world.lastVisitorToast) {
      if (uiState.timeMode === 'fast') setTimeMode('play', { toast: false });
      hud.showToast(world.lastVisitorToast);
      world.lastVisitorToast = null;
      audio.playSfx('dew');
      scheduleSaveCheckpoint(world);
    }

    if (world.lastEvent === 'spring_awakened') {
      if (uiState.timeMode === 'fast') setTimeMode('play', { toast: false });
      world.lastEvent = null;
      audio.playSfx('dew');
      hud.showToast("🌊 A nascente despertou! O lençol freático encheu os poços e conectou o rio de ponta a ponta!");
      scheduleSaveCheckpoint(world);
    }

    const isCaravanActive = Boolean(world.caravan?.active);
    if (isCaravanActive && !wasCaravanActive) {
      wasCaravanActive = true;
      if (uiState.timeMode === 'fast') setTimeMode('play', { toast: false });
      hud.showToast(`🐪 Caravana de ${world.caravan.merchantName || 'Mercador'} chegou ao vale!`);
      audio.playSfx('dew');
    } else if (!isCaravanActive && wasCaravanActive) {
      wasCaravanActive = false;
    }

    refillCheckAccum += realDt;
    if (refillCheckAccum >= 0.25) {
      refillCheckAccum = 0;
      const pCell = renderer?.getPlayerSimCell?.();
      if (pCell) {
        world._playerCell = pCell;
        updateNearbyNpcChat(pCell);
        const steppedEggs = collectEggsNear(world, pCell.gx, pCell.gy, 1.1);
        if (steppedEggs.count > 0) {
          audio.playSfx('dew');
          syncHud();
          scheduleSaveCheckpoint(world);
          hud.showToast(`🥚 Coletou ${steppedEggs.count} ovo(s) da galinha (+${steppedEggs.count} comida)!`);
        }
        if (Array.isArray(world.fauna)) {
          for (let fi = 0; fi < world.fauna.length; fi++) {
            const critter = world.fauna[fi];
            if (!critter) continue;
            if (Math.hypot(critter.x - pCell.gx, critter.y - pCell.gy) <= 8) {
              const kind = critter.kind || 'songbird';
              if (discoverFauna(world, kind)) {
                const meta = faunaById(kind);
                if (meta) hud.showToast(`📖 Fauna descoberta: ${meta.icon} ${meta.name}!`, { panel: 'diario', tab: 'fauna' });
              }
            }
          }
        }
        const wasEmpty = world.bucketWater <= 0;
        const refill = tryAutoRefillAt(world, pCell.gx, pCell.gy);
        if (refill.refilled) {
          if (uiState.audioEnabled) {
            audio.playSfx('water');
          }
          if (wasEmpty) {
            hud.showToast('💧 Balde reabastecido!');
          }
          syncHud();
        }
        // Prompt automático "Deseja dormir?" ao encostar na própria cabana/tenda à noite
        if (!interiorView.isActive()) {
          const pHut = findPlayerHutCell(world);
          if (pHut) {
            const dHut = Math.hypot(pCell.gx - pHut.x, pCell.gy - pHut.y);
            if (dHut <= 2.2) {
              if (isNightForSleep(world) && !sleepPromptDismissedNearHut) {
                hud.showSleepPrompt?.();
              } else if (!isNightForSleep(world)) {
                hud.hideSleepPrompt?.();
              }
            } else if (dHut > 3.2) {
              sleepPromptDismissedNearHut = false;
              hud.hideSleepPrompt?.();
            }
          }
        } else {
          hud.hideSleepPrompt?.();
        }
      }
    }

    audio.update(world, realDt);
    hudSyncAccum += realDt;
    if (hudSyncAccum >= 0.18) {
      hudSyncAccum = 0;
      syncHud();
      if (caravanModal.isOpen()) {
        caravanModal.update(world);
      }
    }
    if (interiorView.isActive()) {
      interiorView.updateAndRender(realDt, now);
    } else {
      renderer.syncStep(world, realDt);
    }
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// atalhos: 1 Água, 2 Plantar, 3 Machado, 4 Construir
const HOTKEY_TOOLS = ['water', 'plant', 'axe', 'gather', 'build'];
const KEY_TOOL_MAP = {};
HOTKEY_TOOLS.forEach((tool, k) => {
  KEY_TOOL_MAP[`Digit${k + 1}`] = tool;
  KEY_TOOL_MAP[`Numpad${k + 1}`] = tool;
});

// Espaço pausa/retoma (captura antes do pulo da engine; botão PULAR mobile oculto).
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = e.target?.tagName || '';
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
  if (interiorView.isActive()) return;
  e.preventDefault();
  e.stopPropagation();
  if (!e.repeat) setTimeMode(togglePauseMode(uiState.timeMode));
}, true);

window.addEventListener('keydown', (e) => {
  if (e.altKey && ['Digit1', 'Digit2', 'Digit3'].includes(e.code)) {
    e.preventDefault();
    setTimeMode(e.code === 'Digit1' ? 'pause' : e.code === 'Digit2' ? 'play' : 'fast');
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = e.target?.tagName || '';
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
  if (interiorView.isActive()) {
    if (e.code === 'Escape') {
      interiorView.exit();
      return;
    }
    interiorView.setKey(e.code, true);
    return;
  }
  if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    e.preventDefault();
    npcChat?.focusInput?.();
    const pCell = renderer?.getPlayerSimCell?.();
    if (pCell) updateNearbyNpcChat(pCell);
    return;
  }
  if (e.code === 'KeyF') {
    const pCell = renderer?.getPlayerSimCell?.();
    if (pCell) {
      if (
        world.caravan?.active &&
        (!world.caravan.phase || world.caravan.phase === 'camped') &&
        Number.isFinite(world.caravan.x) &&
        Math.hypot(pCell.gx - world.caravan.x, pCell.gy - world.caravan.y) <= 4.2
      ) {
        if (world.caravan.merchantId) ensureMerchantRelation(world, world.caravan.merchantId);
        caravanModal.open(world);
        return;
      }
      const pickedEggs = collectEggsNear(world, pCell.gx, pCell.gy, 2.8);
      if (pickedEggs.count > 0) {
        audio.playSfx('dew');
        renderer?.syncStep?.(world, 0);
        syncHud();
        scheduleSaveCheckpoint(world);
        hud.showToast(`🥚 Coletou ${pickedEggs.count} ovo(s) da galinha (+${pickedEggs.count} comida)!`);
        return;
      }
      const nearIdx = findEnterableNearCell(world, pCell.gx, pCell.gy, 2);
      if (nearIdx >= 0) {
        tryEnterStructure(nearIdx);
        return;
      }
    }
  }
  if (e.code === 'Escape') {
    if (caravanModal?.isOpen?.()) {
      caravanModal.close();
      return;
    }
    if (cancelActiveTool('Ferramenta cancelada.')) return;
    hud.closeDrawers();
    hud.closeHouseInspector?.();
    return;
  }
  if (e.code === 'KeyR' && ['hut', 'windbreak', 'social'].includes(uiState.activeTool) && !uiState.panMode) {
    handlers.onRotateBuild();
    return;
  }
  const tool = KEY_TOOL_MAP[e.code] || (e.key >= '1' && e.key <= String(HOTKEY_TOOLS.length) ? HOTKEY_TOOLS[Number(e.key) - 1] : null);
  if (tool) {
    handlers.onSelectTool(tool);
    hud.openDrawerFor(tool);
  }
});

window.addEventListener('keyup', (e) => {
  if (interiorView.isActive()) interiorView.setKey(e.code, false);
});

window.addEventListener('resize', () => {
  interiorView.resize();
  if (world && hud) {
    refreshHoverPreview();
    syncHud();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (activeSlotId) store.saveCheckpoint(world);
  } else {
    lastTime = performance.now();
  }
});

let activeSlotId = null;
let activeSlotName = null;
let landingHub = null;
let saveCheckpointTimer = null;

function scheduleSaveCheckpoint(w = world, delayMs = 1500) {
  if (!w || !activeSlotId) return;
  if (saveCheckpointTimer !== null) clearTimeout(saveCheckpointTimer);
  saveCheckpointTimer = setTimeout(() => {
    saveCheckpointTimer = null;
    try {
      store.saveCheckpoint(w);
    } catch {}
  }, delayMs);
}

const chatHistoryByNpc = new Map();
const chatChipsSeeded = new Set();
const chatGreetedNpcs = new Set();

function pushNpcSpeechBubble(npcId, x, y, text, { isPlayer = false, durationMs = 4500 } = {}) {
  if (!world || !text) return;
  const nowMs = performance.now();
  const list = Array.isArray(world.npcSpeeches) ? world.npcSpeeches : [];
  const filtered = list.filter((s) => s && (!s.untilMs || s.untilMs > nowMs) && s.npcId !== npcId);
  filtered.push({
    npcId,
    x,
    y,
    text: String(text).slice(0, 140),
    isPlayer,
    untilMs: nowMs + durationMs
  });
  world.npcSpeeches = filtered.slice(-6);
}

let npcChat = null;
const dialogueProvider = createDialogueProvider({
  onStatusChange: (state) => npcChat?.setAiState?.(state)
});

function allTalkableNpcs() {
  if (!world) return [];
  const vills = Array.isArray(world.villagers) ? world.villagers : [];
  const vis = Array.isArray(world.visitors) ? world.visitors : [];
  const list = [...vills, ...vis];
  if (world.caravan && world.caravan.active && Number.isFinite(world.caravan.x)) {
    list.push(world.caravan);
  }
  return list;
}

function freezeNpcForChat(npc, pCell, seconds = 12) {
  if (!npc || !world) return;
  npc.chatFreezeUntil = (world.simTime || 0) + seconds;
  if (pCell && Number.isFinite(pCell.gx) && Number.isFinite(pCell.gy)) {
    npc.lookAtX = pCell.gx;
    npc.lookAtY = pCell.gy;
  }
}

function shelterRefugeeOnly(npc, pCell) {
  if (!npc || !npc.isVisitor) return false;
  const shRes = shelterRefugee(world, npc.id);
  if (!shRes.ok) {
    hud?.showToast('Ele já está abrigado por aqui.');
    return false;
  }
  audio.playSfx('dew');
  renderer?.syncStep?.(world, 0);
  syncHud();
  hud?.showToast(world.lastVisitorToast || `🔥 ${npc.name} foi abrigado da tempestade!`);
  world.lastVisitorToast = null;
  pushNpcSpeechBubble(
    npc.id,
    npc.x,
    npc.y,
    shRes.assessment?.canStay
      ? 'Obrigado pelo abrigo! Se quiser, já dá pra eu ficar de vez.'
      : 'Obrigado pelo abrigo até a tempestade passar!',
    { durationMs: 4500 }
  );
  // Chips mudam com o estado: abrigado sem condições não oferece
  // "ficar de vez"; abrigado com comida+produção passa a oferecer.
  npcChat?.setChips?.(npc.id, buildInitialChipsForNpc(npc, getLocale(), world));
  chatChipsSeeded.add(npc.id);
  if (pCell) updateNearbyNpcChat(pCell);
  scheduleSaveCheckpoint(world);
  return true;
}

function welcomeVisitorOrRefugee(npc, pCell) {
  if (!npc || !npc.isVisitor) return false;
  if (npc.neverSettles) {
    hud?.showToast('O Rui é só de passagem — ele não fica nem entra pra vila.');
    return false;
  }
  const resAcc = acceptVisitorAsResident(world, npc.id);
  if (resAcc.ok) {
    audio.playSfx('dew');
    renderer?.syncStep?.(world, 0);
    syncHud();
    hud?.showToast(resAcc.selfBuilt ? `🏠 ${npc.name} ergueu a própria cabana num lote da expansão e ficou no vale!` : `🏠 ${npc.name} se mudou para a cabana de acolhida!`);
    pushNpcSpeechBubble(resAcc.villager.id, resAcc.villager.x, resAcc.villager.y, 'Obrigado! Vou adorar morar aqui!', { durationMs: 4500 });
    if (pCell) updateNearbyNpcChat(pCell);
    scheduleSaveCheckpoint(world);
    return true;
  }
  if (resAcc.reason === 'refugee_conditions') {
    // Convidar pra ficar não pula a regra: abriga da tempestade e o
    // próprio toast/chat dizem o que falta pra virar morador.
    return shelterRefugeeOnly(npc, pCell);
  }
  hud?.showToast('Não achei um lote organizado livre longe da praça do oásis agora — libere espaço na expansão e tente de novo.');
  return false;
}

async function handleChatSend({ npcId, text }) {
  const npcs = allTalkableNpcs();
  const npc = npcs.find((v) => v && String(v.id) === String(npcId));
  if (!npc) return;
  ensureNpcDialogueState(npc);
  const cleanText = String(text || '').trim();
  if (!cleanText) return;

  const pCell = renderer?.getPlayerSimCell?.();
  freezeNpcForChat(npc, pCell, 12);
  npcChat?.appendMessage({
    npcId: npc.id,
    senderName: world.playerAppearance?.name || t('chat.you'),
    isPlayer: true,
    text: cleanText
  });
  if (pCell) {
    pushNpcSpeechBubble('player', pCell.gx, pCell.gy, cleanText, { isPlayer: true, durationMs: 3200 });
  }

  const history = chatHistoryByNpc.get(npc.id) || [];
  const res = await dialogueProvider.askNpc({
    npc,
    world,
    playerText: cleanText,
    locale: getLocale(),
    history,
    playerProfile: world.playerAppearance
  });

  if (npc.isVisitor && !npc.neverSettles) {
    const prog = applyVisitorChatProgress(npc, world, { playerText: cleanText, intentKind: res.intentKind || res.topic });
    if (prog?.advanced) {
      hud?.showToast(`💬 ${npc.name} se aproximou mais da vila! (${prog.stage}/${npc.targetStages})`);
    }
  }
  if (npc.isMerchant) {
    applyMerchantChatGoodwill(world, npc.merchantId || npc.id, 4);
    if (caravanModal?.isOpen?.()) caravanModal.update(world);
  }

  history.push({ role: 'user', content: cleanText });
  history.push({ role: 'assistant', content: res.text });
  chatHistoryByNpc.set(npc.id, history.slice(-6));
  chatGreetedNpcs.add(npc.id);

  npcChat?.appendMessage({
    npcId: npc.id,
    senderName: npc.name || npc.job || 'NPC',
    isPlayer: false,
    text: res.text,
    source: res.source
  });
  npcChat?.setChips(npc.id, res.chips || []);
  chatChipsSeeded.add(npc.id);
  pushNpcSpeechBubble(npc.id, npc.x, npc.y, res.text, { isPlayer: false, durationMs: 5200 });

  if (res.action === 'open_trade' && npc.isMerchant && world.caravan?.active) {
    if (world.caravan.merchantId) ensureMerchantRelation(world, world.caravan.merchantId);
    caravanModal.open(world);
  } else if (res.action === 'accept_visitor' && npc.isVisitor) {
    welcomeVisitorOrRefugee(npc, pCell);
  } else if (res.action === 'shelter_refugee' && npc.isVisitor) {
    shelterRefugeeOnly(npc, pCell);
  }

  if (pCell) updateNearbyNpcChat(pCell);
  scheduleSaveCheckpoint(world);
}

async function handleChipAction({ npcId, chip }) {
  const npcs = allTalkableNpcs();
  const npc = npcs.find((v) => v && String(v.id) === String(npcId));
  if (!npc || !chip) return;
  ensureNpcDialogueState(npc);
  const pCell = renderer?.getPlayerSimCell?.();
  freezeNpcForChat(npc, pCell, 12);

  if (chip.action === 'open_trade' && npc.isMerchant) {
    await handleChatSend({ npcId, text: chip.text || chip.label || 'Vamos negociar!' });
    return;
  }
  if (chip.action === 'accept_visitor' && npc.isVisitor) {
    welcomeVisitorOrRefugee(npc, pCell);
    return;
  }
  if (chip.action === 'shelter_refugee' && npc.isVisitor) {
    shelterRefugeeOnly(npc, pCell);
    return;
  }
  if (chip.action === 'decline_visitor' && npc.isVisitor) {
    declineVisitorMoveIn(world, npc.id);
    await handleChatSend({ npcId, text: chip.text || chip.label || '' });
    return;
  }

  let gaveGift = false;
  if (chip.action === 'give_firewood') {
    if ((world.firewood || 0) > 0) {
      world.firewood -= 1;
      gaveGift = true;
      adjustNpcAffinity(npc, 4);
      recordNpcMemory(npc, `${world.playerAppearance?.name || 'Guardião'} trouxe lenha.`, {
        kind: 'gift',
        day: world.day || 0,
        weight: 2
      });
      audio.playSfx('build');
      syncHud();
      hud?.showToast(t('chat.feedback.gaveFirewood', { name: npc.name || 'NPC' }));
    } else {
      hud?.showToast(t('chat.feedback.noFirewood'));
      return;
    }
  } else if (chip.action === 'give_food') {
    if ((world.cookedFood || 0) > 0) {
      world.cookedFood -= 1;
      gaveGift = true;
      adjustNpcAffinity(npc, 4);
      recordNpcMemory(npc, `${world.playerAppearance?.name || 'Guardião'} trouxe comida.`, {
        kind: 'gift',
        day: world.day || 0,
        weight: 2
      });
      audio.playSfx('dew');
      syncHud();
      hud?.showToast(t('chat.feedback.gaveFood', { name: npc.name || 'NPC' }));
    } else if ((world.food || 0) > 0) {
      world.food -= 1;
      gaveGift = true;
      adjustNpcAffinity(npc, 4);
      recordNpcMemory(npc, `${world.playerAppearance?.name || 'Guardião'} trouxe alimento.`, {
        kind: 'gift',
        day: world.day || 0,
        weight: 2
      });
      audio.playSfx('dew');
      syncHud();
      hud?.showToast(t('chat.feedback.gaveFood', { name: npc.name || 'NPC' }));
    } else {
      hud?.showToast(t('chat.feedback.noFood'));
      return;
    }
  }

  if (gaveGift && npc.isVisitor) {
    applyVisitorChatProgress(npc, world, { intentKind: chip.action, gaveGift: true });
  }

  await handleChatSend({ npcId, text: chip.text || chip.label || '' });
}

function updateNearbyNpcChat(pCell) {
  if (!npcChat || !world || !pCell) return;
  const all = allTalkableNpcs();
  const near = [];
  for (let i = 0; i < all.length; i++) {
    const v = all[i];
    if (!v) continue;
    const dist = Math.hypot((v.x ?? 0) - pCell.gx, (v.y ?? 0) - pCell.gy);
    if (dist <= 5.5) {
      ensureNpcDialogueState(v);
      near.push({ v, dist });
      if (npcChat.isInputFocused?.() || (v.chatFreezeUntil && (world.simTime || 0) < v.chatFreezeUntil)) {
        v.lookAtX = pCell.gx;
        v.lookAtY = pCell.gy;
      }
      if (v.isVisitor && v.pendingProactivePrompt) {
        v.pendingProactivePrompt = false;
        freezeNpcForChat(v, pCell, 14);
        chatGreetedNpcs.add(v.id);
        dialogueProvider.askNpc({
          npc: v,
          world,
          playerText: '',
          locale: getLocale(),
          playerProfile: world.playerAppearance
        }).then((opRes) => {
          npcChat?.appendMessage({
            npcId: v.id,
            senderName: v.name || 'Visitante',
            isPlayer: false,
            text: opRes.text,
            source: opRes.source
          });
          npcChat?.setChips(v.id, opRes.chips || []);
          chatChipsSeeded.add(v.id);
          pushNpcSpeechBubble(v.id, v.x, v.y, opRes.text, { isPlayer: false, durationMs: 5600 });
          npcChat?.setCollapsed?.(false);
        }).catch(() => {});
      }
    } else if (v.chatFreezeUntil && dist > 6.2) {
      v.chatFreezeUntil = 0;
    }
  }
  near.sort((a, b) => a.dist - b.dist);
  const nearNpcs = near.map(({ v }) => {
    if (!chatGreetedNpcs.has(v.id) && !chatChipsSeeded.has(v.id)) {
      npcChat.setChips(v.id, buildInitialChipsForNpc(v, getLocale(), world));
      chatChipsSeeded.add(v.id);
    }
    const roleJob = v.isMerchant
      ? (v.title || 'Mercador')
      : (v.isVisitor ? getVisitorBadgeInfo(v, world).shortJob : (v.job || ''));
    return {
      id: v.id,
      name: v.name || v.job || `NPC #${v.id}`,
      title: v.title || '',
      species: v.species || 'human',
      job: roleJob,
      affinity: v.affinity ?? 10
    };
  });
  npcChat.setNearbyNpcs(nearNpcs);
  if (npcChat.isInputFocused?.() && near.length > 0) {
    const activeId = npcChat.getActiveNpcId?.();
    const activeObj = near.find(({ v }) => String(v.id) === String(activeId))?.v || near[0].v;
    freezeNpcForChat(activeObj, pCell, 10);
  }
}

npcChat = createNpcChat({
  onSendMessage: handleChatSend,
  onChipAction: handleChipAction
});
npcChat.setAiState(dialogueProvider.getState());
if (getLocalAiEnabled()) {
  dialogueProvider.preload();
}
onLocaleChange(() => {
  chatChipsSeeded.clear();
  const pCell = renderer?.getPlayerSimCell?.();
  if (pCell) updateNearbyNpcChat(pCell);
});

let cloudSaveFailureWarned = false;
function persistActiveSlot() {
  if (!activeSlotId) return;
  store.saveCheckpoint(world);
  const user = landingHub?.getUser?.() || null;
  saveProfileSlot(user, store, activeSlotId, world, activeSlotName)
    .then((rec) => {
      if (rec?.cloudSync === 'failed' && !cloudSaveFailureWarned) {
        cloudSaveFailureWarned = true;
        hud?.showToast('Save na nuvem falhou — progresso guardado só neste aparelho.');
      }
    })
    .catch(() => {});
  if (user && Array.isArray(world?.discoveredVillagers) && world.discoveredVillagers.length > 0) {
    const merged = new Set(world.discoveredVillagers);
    if (Array.isArray(window.__DEWKEEPER_ACCOUNT_ALBUM__)) {
      window.__DEWKEEPER_ACCOUNT_ALBUM__.forEach((id) => merged.add(id));
    }
    const list = [...merged];
    window.__DEWKEEPER_ACCOUNT_ALBUM__ = list;
    saveGuardianProfile(user, { unlockedVillagers: list }).catch(() => {});
  }
}

initPixelIcons();
landingHub = createLandingHub({
  store,
  onOpenCharEditor: () => charEditorModal.open(world?.playerAppearance || loadGuardianAppearancePreset()),
  onCustomizeForNewGame: (initialAppearance, onConfirmed) => {
    const baseAppearance = initialAppearance || loadGuardianAppearancePreset();
    charEditorModal.open(baseAppearance, {
      title: '🎨 Crie seu Guardião',
      confirmLabel: '🌱 Começar no Vale',
      onComplete: (confirmed) => {
        const saved = saveGuardianAppearancePreset(confirmed);
        const user = landingHub?.getUser?.() || null;
        if (user) {
          saveGuardianProfile(user, { playerAppearance: saved }).catch(() => {});
        }
        onConfirmed?.(saved);
      }
    });
  },
  onCreateNewWorld: (pace, appearance) => createWorld({
    size: WORLD_SIZE,
    seed: Date.now() % 100000,
    pace: pace || DEFAULT_PACE,
    shape: uiState.valleyShape || 'basin',
    startMode: 'oasis',
    tutorial: true,
    playerAppearance: appearance || loadGuardianAppearancePreset()
  }),
  onEnterWorld: (loadedWorld, slotId, slotName, { isNew = false } = {}) => {
    world = loadedWorld;
    activeSlotId = slotId || 'slot1';
    activeSlotName = slotName || 'Vale #1';
    uiState.placingSculptureId = null;
    caravanModal?.close?.();
    wasCaravanActive = Boolean(world.caravan?.active);
    chatHistoryByNpc.clear();
    chatChipsSeeded.clear();
    chatGreetedNpcs.clear();
    recomputeCoverFields(world);
    recomputeStats(world);
    renderer?.syncFull(world);
    renderer?.setPlayerAppearance?.(world.playerAppearance);
    syncHud();
    if (getLocalAiEnabled()) {
      dialogueProvider.preload();
    }
    // Vale novo entra pela abertura contínua; save antigo, direto.
    if (!maybePlayOpening({ isNew })) {
      hud?.showToast(`Entrou em ${activeSlotName}!`);
    }
  }
});

window.addEventListener('beforeunload', () => {
  persistActiveSlot();
});

setInterval(() => {
  persistActiveSlot();
}, 60000);

window.__DEWKEEPER__ = {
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
      seedBank: { ...world.seedBank },
      wood: world.wood,
      firewood: world.firewood,
      stone: world.stone
    }
  }),
  applyTool: (t, x, y, opts) => {
    const res = applyTool(world, t, x, y, opts);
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
  awakenSpring: handlers.onAwakenSpring,
  restartWithRemains: handlers.onRestartRemains,
  resetNew: handlers.onResetNew,
  renderer
};

window.__DEWKEEPER_APP__ = {
  getWorld: () => world,
  renderer,
  handlers,
  isOpeningActive: () => openingActive,
  skipOpening: () => openingHandle?.skip?.()
};

function refillInfiniteResources(w) {
  if (!w) return;
  const CAP = 9999;
  w.wood = CAP;
  w.stone = CAP;
  w.straw = CAP;
  w.firewood = CAP;
  w.food = CAP;
  w.cookedFood = CAP;
  w.charcoal = CAP;
  w.ore = CAP;
  w.tools = CAP;
  w.seeds = CAP;
  w.bucketWater = Math.max(w.bucketWater || 0, w.bucketMax || 6);
  if (w.seedBank && typeof w.seedBank === 'object') {
    for (const k of Object.keys(w.seedBank)) {
      w.seedBank[k] = CAP;
    }
  }
}
