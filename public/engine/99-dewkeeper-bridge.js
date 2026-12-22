// =========================================================================
// DEWKEEPER 3D ENGINE BRIDGE (shares top-level scope with 00..09 engine scripts)
// Maps 64x64 DewKeeper simulation state into the 256x256 micro-voxel engine.
// =========================================================================
(function () {
  const CELL_SUB = 4;
  // species id (sim/flora.js SPECIES) -> modelo voxel da espécie; o fruto é `${modelo}_fruit`
  const SPECIES_TREE_MODELS = { 3: 'tree_algaroba', 4: 'tree_salgueiro', 5: 'tree_cipreste', 6: 'tree_aroeira' };
  const SPECIES_TREE_SCALE = { tree_algaroba: 1.48, tree_salgueiro: 1.52, tree_cipreste: 1.46, tree_aroeira: 1.42 };
  const DEFAULT_PLAYER_APPEARANCE = {
    species: 'human',
    skin: '#F2C9A0',
    hairColor: '#5B3A22',
    hairStyle: 'short',
    hat: 'straw_hat',
    hatColor: '#E2BC68',
    outfitColor: '#2F6E7E',
    pantsColor: '#3B2A1E',
    accent: '#E2BC68'
  };

  function setPlayerAppearance(app) {
    const merged = { ...DEFAULT_PLAYER_APPEARANCE, ...(app && typeof app === 'object' ? app : {}) };
    const model = buildSpeciesChibiSliceSheet(merged);
    if (!model) return false;
    window.customAvatarModels = window.customAvatarModels || {};
    window.customAvatarModels.custom_char_chibi = model;
    if (typeof customAvatarModels !== 'undefined') {
      customAvatarModels.custom_char_chibi = model;
    }
    if (typeof player !== 'undefined') {
      player.avatar = 'custom_char_chibi';
      player.scale = 0.96;
    }
    return true;
  }

  // O DewKeeper trata clique/R/F com as próprias ferramentas (main.js → applyTool):
  // desliga a ação embutida da engine (cortar/quebrar/arremessar).
  if (typeof ENGINE_TUNING !== 'undefined') {
    ENGINE_TUNING.builtinActions = false;
    // Mobile: arrastar é só posicionar/mirar. Girar a câmera é nos
    // botões ⟲ ⟳ do touch-pad (senão posicionar rodava a câmera junto).
    ENGINE_TUNING.touchDragRotatesCamera = false;
    // Ritmo contemplativo do DewKeeper: metade dos padrões da engine
    // (andar 124 -> 62; correr 205 -> 102,5; cadência 12/17 -> 6/8,5).
    // Fica na bridge local, fora da cópia sincronizada, para o engine:sync preservar.
    ENGINE_TUNING.playerWalkSpeed = 62;
    ENGINE_TUNING.playerSprintSpeed = 102.5;
    ENGINE_TUNING.playerWalkCadence = 6;
    ENGINE_TUNING.playerSprintCadence = 8.5;
  }
  if (typeof player !== 'undefined') {
    player.avatar = 'custom_char_chibi';
    player.scale = 0.96;
  }

  const IS_MOBILE_COARSE = typeof window !== 'undefined' && (
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
    (typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''))
  );

  const baseMicroH = new Int16Array(mw * mh);
  const baseMicroMat = new Uint8Array(mw * mh);
  const baseMicroCover = new Uint8Array(mw * mh);
  const baseMicroCliff = new Uint8Array(mw * mh);
  const wadiMask = new Uint8Array(mw * mh);
  const wadiBedMask = new Uint8Array(mw * mh);
  let activeWadiFlowSegments = [];
  let activeOasisCenter = { wx: 0, wy: 0 };
  let lastNightFireOn = null;

  let cellSigs = null;
  let propSigs = null;
  let padStructMask = null;
  let dirtyTerrainMask = null;
  const managedProps = new Map();
  const activeFireCells = [];
  let springRippleAccum = 0;
  let lastMinimapBakeMs = 0;
  let minimapDirty = false;
  let lastWorldSize = 64;
  let lastSimWorld = null;
  let lastWellX = Math.floor(64 * 0.36);
  let lastWellY = Math.floor(64 * 0.32);
  let lastSyncedWindX = NaN;
  let lastSyncedWindY = NaN;
  const npcSmoothState = new Map();
  let lastNpcSmoothMs = 0;
  const faunaSmoothState = new Map();
  let lastFaunaSmoothMs = 0;
  let caravanMerchantAng = 0;
  let caravanSmoothPos = null;
  let lastCaravanSmoothMs = 0;
  let onHarvestPropCallback = null;
  let onPickupLogCallback = null;
  // Rebake dirty fatiado: a simulação marca regiões 4×/s; assar tudo de uma
  // vez criava microquedas. Fila local (bridge não é sobrescrito no sync),
  // pedaços alinhados e orçamento curto por quadro, perto do jogador antes.
  const dirtyRebakeQueue = [];
  const dirtyRebakeKeys = new Set();
  const DIRTY_REBAKE_CHUNK = 32;
  const DIRTY_REBAKE_BUDGET_MS = 3.5;

  function enqueueDirtyRebake(mx0, my0, mx1, my1, simWorld) {
    const size = simWorld.size;
    for (let cy = Math.floor(my0 / DIRTY_REBAKE_CHUNK) * DIRTY_REBAKE_CHUNK; cy <= my1; cy += DIRTY_REBAKE_CHUNK) {
      for (let cx = Math.floor(mx0 / DIRTY_REBAKE_CHUNK) * DIRTY_REBAKE_CHUNK; cx <= mx1; cx += DIRTY_REBAKE_CHUNK) {
        const x0 = Math.max(mx0, cx), y0 = Math.max(my0, cy);
        const x1 = Math.min(mx1, cx + DIRTY_REBAKE_CHUNK - 1), y1 = Math.min(my1, cy + DIRTY_REBAKE_CHUNK - 1);
        // pula pedaço do bbox sem célula dirty (mudanças espalhadas não
        // obrigam reassar o retângulo inteiro entre elas)
        const gx0 = Math.max(0, Math.floor(x0 / CELL_SUB) - 1), gx1 = Math.min(size - 1, Math.floor(x1 / CELL_SUB) + 1);
        const gy0 = Math.max(0, Math.floor(y0 / CELL_SUB) - 1), gy1 = Math.min(size - 1, Math.floor(y1 / CELL_SUB) + 1);
        let hasDirty = false;
        for (let gy = gy0; gy <= gy1 && !hasDirty; gy++) {
          const row = gy * size;
          for (let gx = gx0; gx <= gx1; gx++) if (dirtyTerrainMask[row + gx]) { hasDirty = true; break; }
        }
        if (!hasDirty) continue;
        const key = `${cx},${cy}`;
        if (dirtyRebakeKeys.has(key)) continue;
        dirtyRebakeKeys.add(key);
        dirtyRebakeQueue.push({ x0, y0, x1, y1, key, queuedAt: performance.now() });
      }
    }
  }

  function processDirtyRebakeQueue() {
    if (dirtyRebakeQueue.length === 0) return;
    const started = performance.now();
    // fila longa não pode virar atraso eterno: orçamento cresce um pouco,
    // mas continua limitado para não devolver a microqueda.
    const budget = DIRTY_REBAKE_BUDGET_MS + Math.min(5, dirtyRebakeQueue.length / 48);
    let processed = 0;
    while (dirtyRebakeQueue.length > 0) {
      if (processed > 0 && performance.now() - started >= budget) break;
      let bestIdx = 0;
      if (typeof player !== 'undefined' && dirtyRebakeQueue.length > 1) {
        const pg = worldToGrid(player.x, player.y);
        let bestDist = Infinity;
        for (let i = 0; i < dirtyRebakeQueue.length; i++) {
          const r = dirtyRebakeQueue[i];
          const d = Math.hypot((r.x0 + r.x1) / 2 - pg.mx, (r.y0 + r.y1) / 2 - pg.my);
          if (d < bestDist) { bestDist = d; bestIdx = i; }
        }
      }
      const rect = dirtyRebakeQueue.splice(bestIdx, 1)[0];
      dirtyRebakeKeys.delete(rect.key);
      buildStandableMap(rect.x0, rect.y0, rect.x1, rect.y1);
      rebakeTerrainDirtyRect(rect.x0, rect.y0, rect.x1, rect.y1);
      processed++;
    }
  }
  const hoverPreview = {
    active: false,
    gx: 0,
    gy: 0,
    tool: 'water',
    valid: true,
    windAngle: 1.1,
    network: null,
    reach: 0,
    inReach: true,
    rot: 0,
    companion: null,
    wellX: null,
    wellY: null,
    wellClearing: false,
    wellClearingRadius: 0,
    wellNoTree: null,
    wellNoTreeRadius: 0
  };

  function setOnHarvestProp(fn) {
    onHarvestPropCallback = typeof fn === 'function' ? fn : null;
  }

  function setOnPickupLog(fn) {
    onPickupLogCallback = typeof fn === 'function' ? fn : null;
  }

  function setHoverPreview(info) {
    if (!info || info.gx === undefined || info.gy === undefined) {
      hoverPreview.active = false;
      hoverPreview.network = null;
      return;
    }
    const maxCell = Math.max(0, lastWorldSize - 1);
    hoverPreview.active = true;
    hoverPreview.gx = clampInt(Math.floor(info.gx), 0, maxCell);
    hoverPreview.gy = clampInt(Math.floor(info.gy), 0, maxCell);
    if (typeof info.tool === 'string' && info.tool.length > 0) {
      hoverPreview.tool = info.tool;
    }
    hoverPreview.valid = info.valid !== false;
    if (Number.isFinite(info.windAngle)) {
      hoverPreview.windAngle = info.windAngle;
    }
    hoverPreview.network = info.network || null;
    hoverPreview.reach = Number.isFinite(info.reach) ? info.reach : 0;
    hoverPreview.waypointAnchor = info.waypointAnchor || null;
    hoverPreview.waypointPath = Array.isArray(info.waypointPath) ? info.waypointPath : null;
    hoverPreview.label = typeof info.label === 'string' ? info.label : '';
    hoverPreview.inReach = info.inReach !== false;
    // cabana / quebra-vento: o giro (0..3) e onde vai a fogueirinha
    hoverPreview.rot = Number.isFinite(info.rot) ? info.rot : 0;
    hoverPreview.companion = info.companion || null;
    const wnt = info.wellNoTree;
    hoverPreview.wellClearing = info.wellClearing !== undefined ? info.wellClearing : false;
    hoverPreview.wellClearingRadius = Number.isFinite(info.wellClearingRadius)
      ? info.wellClearingRadius
      : (Number.isFinite(info.wellClearing) ? info.wellClearing : 0);
    hoverPreview.wellX = Number.isFinite(info.wellX)
      ? info.wellX
      : (wnt && Number.isFinite(wnt.wellX) ? wnt.wellX : (wnt && Number.isFinite(wnt.gx) ? wnt.gx : (wnt && Number.isFinite(wnt.x) ? wnt.x : null)));
    hoverPreview.wellY = Number.isFinite(info.wellY)
      ? info.wellY
      : (wnt && Number.isFinite(wnt.wellY) ? wnt.wellY : (wnt && Number.isFinite(wnt.gy) ? wnt.gy : (wnt && Number.isFinite(wnt.y) ? wnt.y : null)));
    hoverPreview.wellNoTree = wnt || null;
    hoverPreview.wellNoTreeRadius = Number.isFinite(info.wellNoTreeRadius)
      ? info.wellNoTreeRadius
      : (Number.isFinite(wnt)
        ? wnt
        : (wnt && Number.isFinite(wnt.wellNoTreeRadius)
          ? wnt.wellNoTreeRadius
          : (wnt && Number.isFinite(wnt.radius) ? wnt.radius : 0)));
  }

  function clearHoverPreview() {
    hoverPreview.active = false;
    hoverPreview.network = null;
  }

  function getPlayerSimCell(simSize = 64) {
    const size = Number.isFinite(simSize) && simSize > 0 ? Math.floor(simSize) : lastWorldSize;
    const g = worldToGrid(player.x, player.y);
    return {
      gx: clampInt(Math.floor(g.mx / CELL_SUB), 0, size - 1),
      gy: clampInt(Math.floor(g.my / CELL_SUB), 0, size - 1)
    };
  }

  function clampInt(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  // Anda até ficar a `rangeTiles` tiles da célula (gx, gy) e chama onArrive; onCancel(reason) se
  // travar, se o jogador usar o teclado ou se outro pedido substituir este.
  let activePathSeq = 0;

  function setMoveSpeedMul(mul) {
    if (typeof ENGINE_TUNING !== 'undefined') {
      ENGINE_TUNING.moveSpeedMul = Math.max(0.5, Math.min(2.0, Number(mul) || 1.0));
    }
  }

  function walkPlayerToSimCell(gx, gy, rangeTiles = 0, { onArrive, onCancel } = {}) {
    activePathSeq++;
    if (typeof walkPlayerTo !== 'function') return 0;
    const w = simCellToWorld(gx, gy);
    const cellW = CELL_SUB * VOX;
    return walkPlayerTo(w.wx, w.wy, {
      stopDist: cellW * Math.max(0.4, rangeTiles - 0.4),
      onArrive,
      onCancel
    });
  }

  // Segue uma lista de waypoints `{ gx, gy }` gerada pelo A* (Bloco B3).
  function walkPlayerAlongCells(waypoints, rangeTiles = 0, { onArrive, onCancel } = {}) {
    if (typeof walkPlayerTo !== 'function') return 0;
    if (!Array.isArray(waypoints) || waypoints.length === 0) {
      if (typeof onArrive === 'function') onArrive();
      return ++activePathSeq;
    }
    const seq = ++activePathSeq;
    const cellW = CELL_SUB * VOX;
    let stepIdx = 0;
    const goNext = () => {
      if (seq !== activePathSeq) return;
      const pt = waypoints[stepIdx];
      const isLast = stepIdx === waypoints.length - 1;
      const w = simCellToWorld(pt.gx, pt.gy);
      const stopDist = isLast
        ? cellW * Math.max(0.4, rangeTiles - 0.4)
        : cellW * 0.45;
      walkPlayerTo(w.wx, w.wy, {
        stopDist,
        onArrive: () => {
          if (seq !== activePathSeq) return;
          if (isLast) {
            if (typeof onArrive === 'function') onArrive();
          } else {
            stepIdx++;
            goNext();
          }
        },
        onCancel: (reason) => {
          if (seq !== activePathSeq) return;
          activePathSeq++;
          if (typeof onCancel === 'function') onCancel(reason);
        }
      });
    };
    goNext();
    return seq;
  }

  function cancelWalk() {
    activePathSeq++;
    return typeof cancelPlayerWalk === 'function' ? cancelPlayerWalk('host') : false;
  }

  function simCellToWorld(gx, gy) {
    return {
      wx: ((gx + 0.5) * CELL_SUB - HALF_GRID) * VOX,
      wy: ((gy + 0.5) * CELL_SUB - HALF_GRID) * VOX
    };
  }

  function isSimWater(matVal, waterVal) {
    return waterVal > 0.08;
  }

  function voxelHeightToSimH(avgH) {
    if (avgH <= 1.0) return -0.94;
    if (avgH <= 2.0) return -0.94 + (avgH - 1.0) * 0.12;
    if (avgH <= 3.0) return -0.82 + (avgH - 2.0) * 0.32;
    if (avgH <= 4.0) return -0.50 + (avgH - 3.0) * 0.12;
    if (avgH < 7.0) return -0.38 + ((avgH - 4.0) / 3.0) * (0.20833333333333334 - (-0.38));
    return Math.min(6.0, (avgH - 6) / 4.8);
  }

  function sculptOrganicValeSeco(simWorld) {
    const size = simWorld.size || 64;
    const wellX = simWorld.wellX !== undefined ? simWorld.wellX : Math.floor(size * 0.36);
    const wellY = simWorld.wellY !== undefined ? simWorld.wellY : Math.floor(size * 0.32);
    const springX = simWorld.springX !== undefined ? simWorld.springX : Math.floor(size * 0.5);
    const springY = simWorld.springY !== undefined ? simWorld.springY : Math.floor(size * 0.16);

    setWorldSeed(simWorld.seed);
    Object.assign(VOID_CFG, { border: 'island', fall: 'wall', water: 'fall', bg: 'sky' });

    hmap.fill(5);
    waterDepth.fill(0);
    matMap.fill(MAT_SAND);
    coverMap.fill(1);
    noGrassMask.fill(0);
    cliffMask.fill(0);
    shadowMask.fill(0);
    voidMask.fill(0);
    wadiMask.fill(0);
    wadiBedMask.fill(0);

    const wellW = simCellToWorld(wellX, wellY);
    const springW = simCellToWorld(springX, springY);
    activeWadiFlowSegments = [];
    activeOasisCenter = { wx: wellW.wx, wy: wellW.wy };
    if (typeof window !== 'undefined') {
      window.__DEWKEEPER_MINIMAP_META__ = {
        wadiMask,
        wadiBedMask,
        wellWx: wellW.wx,
        wellWy: wellW.wy
      };
    }
    // o desenho do vale foi feito para um mundo de ±256 unidades (grade 256); no mapão (1080)
    // posições e larguras crescem junto. Poço e nascente não: são medidos em tiles.
    const K = (HALF_GRID * VOX) / 256;
    const Hk = Math.min(1.9, 1 + Math.max(0, K - 1) * 0.28);
    const P = (pts) => pts.map(([x, y]) => [x * K, y * K]);
    const scaleH = (arr) => arr.map((v) => Math.min(TERRAIN_Z_MAX - 2, Math.round(v * Hk)));
    const hillH = (v) => Math.min(TERRAIN_Z_MAX - 2, Math.round(v * Hk));

    // Layer 1: Gentle Rolling Organic Dunes in wide buildable valley (z=8..20, all >= 8)
    for (let my = 0; my < mh; my++) {
      const wy = (my - HALF_GRID + 0.5) * VOX;
      const row = my * mw;
      const nsSlope = (1 - (wy + 220 * K) / (440 * K)) * 3.0;
      for (let mx = 0; mx < mw; mx++) {
        const wx = (mx - HALF_GRID + 0.5) * VOX;
        const distWellW = Math.hypot(wx - wellW.wx, wy - wellW.wy);
        const oasisCalm = Math.min(1, Math.max(0, (distWellW - 26 * K) / (44 * K)));
        const broadHill = fbm2dFast(wx * 0.0085, wy * 0.0085) * 5.0;
        const dunePhase = (wx * 0.019 + wy * 0.009) / K + fbm2dFast(wx * 0.011, wy * 0.011) * 2.4;
        const duneWave = (Math.sin(dunePhase) * 0.5 + 0.5) * 2.0 + fbm2dFast(wx * 0.021, wy * 0.021) * 2.0;
        const microRipple = valueNoise2d(wx * 0.045, wy * 0.045) * 0.7;
        const ewBowl = Math.min(3.8, Math.abs(wx) / (68 * K));
        const organicLift = (broadHill + duneWave + microRipple) * (0.35 + 0.65 * oasisCalm);
        hmap[row + mx] = clampInt(
          Math.round(9.5 + nsSlope * 0.65 + ewBowl * 0.65 + organicLift),
          8,
          20
        );
      }
    }

    const shape = simWorld.shape || 'basin';
    const seedNum = Number(simWorld.seed) || 1337;
    const sShiftX = ((seedNum % 37) - 18) * 1.4 * K;
    const sShiftY = (((Math.floor(seedNum / 37)) % 37) - 18) * 1.4 * K;

    // Layer 2: Narrower Perimeter Mountain Ridges preserving ~30% extra playable valley
    if (shape === 'valley') {
      pullRidge(
        P([[-232, 32], [-186, 132], [-86, 206], [42, 232]]),
        34 * K,
        scaleH([40, 52, 48, 34]),
        { warpAmp: 12, smoothK: 5, ridgeAmp: 0.25, terraceStep: 8, terraceStrength: 0.28, mat: MAT_STONE }
      );
      pullRidge(
        P([[-48, -232], [78, -206], [186, -130], [232, -22]]),
        34 * K,
        scaleH([38, 52, 48, 34]),
        { warpAmp: 12, smoothK: 5, ridgeAmp: 0.25, terraceStep: 8, terraceStrength: 0.28, mat: MAT_STONE }
      );
    } else if (shape === 'canyon') {
      pullRidge(
        P([[-226, -210], [-216, -75], [-220, 68], [-212, 205]]),
        34 * K,
        scaleH([46, 58, 52, 38]),
        { warpAmp: 12, smoothK: 5, ridgeAmp: 0.28, terraceStep: 8, terraceStrength: 0.30, mat: MAT_STONE }
      );
      pullRidge(
        P([[226, -205], [216, -70], [220, 75], [212, 208]]),
        34 * K,
        scaleH([46, 58, 52, 38]),
        { warpAmp: 12, smoothK: 5, ridgeAmp: 0.28, terraceStep: 8, terraceStrength: 0.30, mat: MAT_STONE }
      );
    } else if (shape === 'twin_basin') {
      pullRidge(
        P([[-228, -50], [-215, -152], [-145, -215], [-46, -228]]),
        34 * K,
        scaleH([38, 52, 58, 48]),
        { warpAmp: 12, smoothK: 5, ridgeAmp: 0.26, terraceStep: 8, terraceStrength: 0.28, mat: MAT_STONE }
      );
      pullRidge(
        P([[48, -226], [150, -212], [218, -142], [228, -36]]),
        34 * K,
        scaleH([48, 58, 48, 36]),
        { warpAmp: 12, smoothK: 5, ridgeAmp: 0.26, terraceStep: 8, terraceStrength: 0.28, mat: MAT_STONE }
      );
      pullRidge(
        P([[-208, 148], [-128, 212], [-28, 228]]),
        28 * K,
        scaleH([32, 40, 30]),
        { warpAmp: 10, smoothK: 4, ridgeAmp: 0.22, terraceStep: 7, terraceStrength: 0.28, mat: MAT_STONE }
      );
      pullRidge(
        P([[205, 144], [132, 212], [46, 224]]),
        26 * K,
        scaleH([30, 36, 28]),
        { warpAmp: 10, smoothK: 4, ridgeAmp: 0.20, terraceStep: 7, terraceStrength: 0.28, mat: MAT_STONE }
      );
      // Gargalo central arenoso dividindo as duas bacias
      pullHill(-55 * K + sShiftX, 42 * K, 48 * K, hillH(18.5), 1.3, 0.22, MAT_SAND, null, false);
      pullHill(62 * K + sShiftX, -38 * K, 48 * K, hillH(18.5), 1.3, 0.22, MAT_SAND, null, false);
    } else {
      pullRidge(
        P([[-228, -50], [-215, -152], [-145, -215], [-46, -228]]),
        36 * K,
        scaleH([38, 52, 62, 54]),
        { warpAmp: 12, smoothK: 5, ridgeAmp: 0.28, terraceStep: 8, terraceStrength: 0.28, mat: MAT_STONE }
      );
      pullRidge(
        P([[48, -226], [150, -212], [218, -142], [228, -36]]),
        34 * K,
        scaleH([50, 62, 48, 36]),
        { warpAmp: 12, smoothK: 5, ridgeAmp: 0.26, terraceStep: 8, terraceStrength: 0.28, mat: MAT_STONE }
      );
      pullRidge(
        P([[-208, 148], [-128, 212], [-28, 228]]),
        28 * K,
        scaleH([32, 40, 30]),
        { warpAmp: 10, smoothK: 4, ridgeAmp: 0.22, terraceStep: 7, terraceStrength: 0.28, mat: MAT_STONE }
      );
      pullRidge(
        P([[205, 144], [132, 212], [46, 224]]),
        26 * K,
        scaleH([30, 36, 28]),
        { warpAmp: 10, smoothK: 4, ridgeAmp: 0.20, terraceStep: 7, terraceStrength: 0.28, mat: MAT_STONE }
      );
    }

    // Layer 2b: Colinas suaves 100% construíveis no miolo + 3 esporões-mirantes encostados nas montanhas
    pullHill(-94 * K + sShiftX, -76 * K + sShiftY, 64 * K, hillH(19.5), 1.50, 0.22, MAT_SAND, { terraceStep: 6, terraceStrength: 0.08 }, false);
    pullHill(108 * K - sShiftX, -54 * K + sShiftY, 66 * K, hillH(20.5), 1.50, 0.22, MAT_SAND, { terraceStep: 6, terraceStrength: 0.08 }, false);
    pullHill(-82 * K + sShiftX, 108 * K - sShiftY, 62 * K, hillH(18.5), 1.45, 0.20, MAT_SAND, { terraceStep: 6, terraceStrength: 0.08 }, false);
    pullHill(98 * K - sShiftX, 114 * K - sShiftY, 60 * K, hillH(20.0), 1.45, 0.20, MAT_SAND, { terraceStep: 6, terraceStrength: 0.08 }, false);
    pullHill(42 * K + sShiftX * 0.5, -138 * K + sShiftY * 0.5, 58 * K, hillH(18.5), 1.40, 0.18, MAT_SAND, { terraceStep: 6, terraceStrength: 0.08 }, false);

    // 3 Esporões / mirantes rochosos encostados no pé das cordilheiras externas (mantendo o centro livre)
    pullHill(-174 * K + sShiftX * 0.4, 24 * K + sShiftY * 0.3, 36 * K, hillH(34.0), 1.60, 0.24, MAT_SAND, { terraceStep: 5, terraceStrength: 0.24 }, false);
    pullHill(176 * K - sShiftX * 0.4, 34 * K - sShiftY * 0.3, 36 * K, hillH(35.0), 1.60, 0.24, MAT_SAND, { terraceStep: 5, terraceStrength: 0.24 }, false);
    pullHill(-14 * K + sShiftX * 0.3, 178 * K - sShiftY * 0.25, 32 * K, hillH(31.0), 1.55, 0.22, MAT_SAND, { terraceStep: 5, terraceStrength: 0.22 }, false);

    // Layer 3: Natural Thermal & Hydraulic Erosion on Ridges/Dunes
    thermalAndHydraulicErosion(5, 240);

    for (let idx = 0; idx < mw * mh; idx++) {
      if (hmap[idx] < 8) hmap[idx] = 8;
    }

    // Layer 4: Wadi Riverbed (+ optional branch & downstream dry lake)
    const sampleSpline = (ctrl, samples = 5) => {
      if (!ctrl || ctrl.length < 3) return ctrl || [];
      const out = [];
      for (let i = 0; i < ctrl.length - 1; i++) {
        const p0 = ctrl[Math.max(0, i - 1)];
        const p1 = ctrl[i];
        const p2 = ctrl[i + 1];
        const p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
        for (let s = 0; s < samples; s++) {
          const t = s / samples, t2 = t * t, t3 = t2 * t;
          out.push([
            0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
            0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
          ]);
        }
      }
      out.push(ctrl[ctrl.length - 1]);
      return out;
    };
    const wadiPts = Array.isArray(simWorld.wadiPts) && simWorld.wadiPts.length >= 2
      ? [
          [simCellToWorld(simWorld.wadiPts[0][0], simWorld.wadiPts[0][1]).wx - 10 * K, -248 * K],
          ...simWorld.wadiPts.map(([gx, gy]) => {
            const p = simCellToWorld(gx, gy);
            return [p.wx, p.wy];
          }),
          [simCellToWorld(simWorld.wadiPts[simWorld.wadiPts.length - 1][0], simWorld.wadiPts[simWorld.wadiPts.length - 1][1]).wx + 8 * K, 248 * K]
        ]
      : sampleSpline(
          shape === 'valley'
            ? [
                [springW.wx - 22 * K, -248 * K],
                [springW.wx, springW.wy],
                [springW.wx + 32 * K, springW.wy + 70 * K],
                [wellW.wx + 76 * K, wellW.wy + 12 * K],
                [68 * K, 145 * K],
                [88 * K, 248 * K]
              ]
            : [
                [springW.wx - 10 * K + sShiftX * 0.4, -248 * K],
                [springW.wx, springW.wy],
                [springW.wx + 24 * K + sShiftX * 0.5, springW.wy + 46 * K],
                [wellW.wx + 82 * K, wellW.wy - 8 * K],
                [wellW.wx + 74 * K, wellW.wy + 48 * K],
                [18 * K + sShiftX * 0.4, 152 * K],
                [12 * K, 248 * K]
              ],
          5
        );
    const segLens = [];
    const cumLens = [0];
    let totalWadiLen = 0;
    let wMinX = Infinity, wMaxX = -Infinity, wMinY = Infinity, wMaxY = -Infinity;
    for (let k = 0; k < wadiPts.length; k++) {
      const [px, py] = wadiPts[k];
      if (px < wMinX) wMinX = px;
      if (px > wMaxX) wMaxX = px;
      if (py < wMinY) wMinY = py;
      if (py > wMaxY) wMaxY = py;
      if (k < wadiPts.length - 1) {
        const bx = wadiPts[k + 1][0], by = wadiPts[k + 1][1];
        const dx = bx - px, dy = by - py;
        const slen = Math.hypot(dx, dy) || 1;
        segLens.push(slen);
        totalWadiLen += slen;
        cumLens.push(totalWadiLen);
        activeWadiFlowSegments.push({
          ax: px, ay: py, bx, by,
          tx: dx / slen, ty: dy / slen,
          lenSq: slen * slen,
          speedBase: 26,
          isBranch: false
        });
      }
    }
    const segBend = [];
    for (let k = 0; k < wadiPts.length - 1; k++) {
      const len0 = segLens[k] || 1;
      const t0x = (wadiPts[k + 1][0] - wadiPts[k][0]) / len0;
      const t0y = (wadiPts[k + 1][1] - wadiPts[k][1]) / len0;
      if (k < wadiPts.length - 2) {
        const len1 = segLens[k + 1] || 1;
        const t1x = (wadiPts[k + 2][0] - wadiPts[k + 1][0]) / len1;
        const t1y = (wadiPts[k + 2][1] - wadiPts[k + 1][1]) / len1;
        segBend.push(t0x * t1y - t0y * t1x);
      } else {
        segBend.push(segBend.length ? segBend[segBend.length - 1] : 0);
      }
    }

    const poolCenters = [0.22, 0.43, 0.64, 0.84];
    const fordCenters = [0.32, 0.54, 0.74];
    const bankScale = Math.min(2.1, 1 + Math.max(0, K - 1) * 0.35);
    const wPad = Math.ceil(38 * bankScale);
    const maxBankSearchSq = (wPad + 8) * (wPad + 8);
    const wx0 = Math.max(0, Math.floor((wMinX - wPad) / VOX + HALF_GRID));
    const wx1 = Math.min(mw - 1, Math.ceil((wMaxX + wPad) / VOX + HALF_GRID));
    const wy0 = Math.max(0, Math.floor((wMinY - wPad) / VOX + HALF_GRID));
    const wy1 = Math.min(mh - 1, Math.ceil((wMaxY + wPad) / VOX + HALF_GRID));

    for (let my = wy0; my <= wy1; my++) {
      const wy = (my - HALF_GRID + 0.5) * VOX;
      const row = my * mw;
      for (let mx = wx0; mx <= wx1; mx++) {
        const wx = (mx - HALF_GRID + 0.5) * VOX;
        let minDSq = Infinity;
        let bestS = 0;
        let bestT = 0;
        let bestCross = 0;
        for (let s = 0; s < wadiPts.length - 1; s++) {
          const ax = wadiPts[s][0], ay = wadiPts[s][1];
          const vx = wadiPts[s + 1][0] - ax, vy = wadiPts[s + 1][1] - ay;
          const lenSq = vx * vx + vy * vy || 1;
          const t = Math.max(0, Math.min(1, ((wx - ax) * vx + (wy - ay) * vy) / lenSq));
          const cx = ax + vx * t - wx, cy = ay + vy * t - wy;
          const dSq = cx * cx + cy * cy;
          if (dSq < minDSq) {
            minDSq = dSq;
            bestS = s;
            bestT = t;
            bestCross = ((wx - ax) * vy - (wy - ay) * vx) / Math.sqrt(lenSq);
          }
        }
        if (minDSq > maxBankSearchSq) continue;
        const idx = row + mx;
        const sProgress = (cumLens[bestS] + bestT * segLens[bestS]) / Math.max(1, totalWadiLen);
        let poolBlend = 0;
        for (let k = 0; k < poolCenters.length; k++) {
          const uPool = (sProgress - poolCenters[k]) / 0.058;
          const w = Math.exp(-uPool * uPool);
          if (w > poolBlend) poolBlend = w;
        }
        let fordBlend = 0;
        for (let k = 0; k < fordCenters.length; k++) {
          const uFord = (sProgress - fordCenters[k]) / 0.045;
          const w = Math.exp(-uFord * uFord);
          if (w > fordBlend) fordBlend = w;
        }

        const coreHalfW = (7.2 + poolBlend * 3.6 - fordBlend * 1.8) * Math.min(1.45, 1 + Math.max(0, K - 1) * 0.14);
        const bend = segBend[bestS] || 0;
        const isOuterCurve = Math.abs(bend) > 0.06 && bestCross * bend < 0;
        const bankMaxW = coreHalfW + (isOuterCurve ? 16 : 26) * bankScale;
        if (minDSq > (bankMaxW + 8) * (bankMaxW + 8)) continue;

        const d = Math.sqrt(minDSq);
        const wobble = (fbm2dFast(wx * 0.020 + 3.7, wy * 0.020 - 5.1) - 0.5) * 4.8;
        const effD = d + wobble;
        if (effD > bankMaxW) continue;

        wadiMask[idx] = 1;
        const microVar = fbm2dFast(wx * 0.04, wy * 0.04) * 0.35;
        const riffleH = 3.6 + fordBlend * 0.6 + microVar;
        const poolH = 1.4 + microVar;
        const coreH = clampInt(Math.round(riffleH + (poolH - riffleH) * poolBlend), 1, 4);

        if (effD <= coreHalfW * 1.05) {
          wadiBedMask[idx] = 1;
        }
        if (effD <= coreHalfW) {
          const rimH = poolBlend > 0.45 ? clampInt(coreH + (coreH === 1 ? 1 : 0), 1, 2) : clampInt(coreH, 3, 4);
          const bankH = effD <= coreHalfW * 0.65 ? coreH : rimH;
          if (hmap[idx] > bankH) hmap[idx] = bankH;
          matMap[idx] = MAT_SAND;
          cliffMask[idx] = 0;
        } else {
          const t = (effD - coreHalfW) / Math.max(1, bankMaxW - coreHalfW);
          const s = t * t * (3 - 2 * t);
          const rimStart = poolBlend > 0.45 ? 2 : 4;
          const targetH = Math.round(rimStart * (1 - s) + Math.max(9, hmap[idx]) * s);
          if (targetH < hmap[idx]) hmap[idx] = targetH;
          if (hmap[idx] < 16 && matMap[idx] === MAT_STONE) matMap[idx] = MAT_SAND;
          cliffMask[idx] = 0;
        }
      }
    }

    // Layer 4b: Dry Lake depression in 3D terrain when lakeRadius > 0 (Bloco C3)
    if (simWorld.lakeRadius > 0 && simWorld.lakeX >= 0 && simWorld.lakeY >= 0) {
      const lakeW = simCellToWorld(simWorld.lakeX, simWorld.lakeY);
      const rWorld = simWorld.lakeRadius * CELL_SUB * VOX;
      const lx0 = Math.max(0, Math.floor((lakeW.wx - rWorld - 12) / VOX + HALF_GRID));
      const lx1 = Math.min(mw - 1, Math.ceil((lakeW.wx + rWorld + 12) / VOX + HALF_GRID));
      const ly0 = Math.max(0, Math.floor((lakeW.wy - rWorld - 12) / VOX + HALF_GRID));
      const ly1 = Math.min(mh - 1, Math.ceil((lakeW.wy + rWorld + 12) / VOX + HALF_GRID));
      for (let my = ly0; my <= ly1; my++) {
        const wy = (my - HALF_GRID + 0.5) * VOX;
        const row = my * mw;
        for (let mx = lx0; mx <= lx1; mx++) {
          const wx = (mx - HALF_GRID + 0.5) * VOX;
          const d = Math.hypot(wx - lakeW.wx, wy - lakeW.wy) / Math.max(1, rWorld);
          if (d < 1.15) {
            const idx = row + mx;
            const lh = clampInt(Math.round(1.5 + d * d * 5.0), 1, 7);
            if (hmap[idx] > lh) hmap[idx] = lh;
            if (matMap[idx] === MAT_STONE) matMap[idx] = MAT_SAND;
            wadiMask[idx] = 1;
            if (d < 0.88) wadiBedMask[idx] = 1;
            cliffMask[idx] = 0;
          }
        }
      }
    }

    // Layer 4c: 2 Afluentes secos orgânicos descendo das encostas até o canal principal com margens suaves
    const joinA = wadiPts[Math.max(1, Math.floor(wadiPts.length * 0.36))] || [0, -25 * K];
    const joinB = wadiPts[Math.max(1, Math.floor(wadiPts.length * 0.64))] || [0, 35 * K];
    const clampTribX = (x) => Math.max(-205 * K, Math.min(205 * K, x));
    const clampTribY = (y) => Math.max(-185 * K, Math.min(185 * K, y));
    const seedAbs = Math.abs(Math.floor(seedNum));
    const makeMeanderTrib = (joinPt, seedOff) => {
      const side = joinPt[0] >= 0 ? 1 : -1;
      const xStart = clampTribX(side * (175 + ((seedAbs + seedOff) % 25)) * K);
      const yStart = clampTribY(joinPt[1] - (52 + ((seedAbs * 3 + seedOff) % 28)) * K);
      const dx = joinPt[0] - xStart;
      const dy = joinPt[1] - yStart;
      const len = Math.hypot(dx, dy) || 1;
      const px = -dy / len;
      const py = dx / len;
      const ctrlPts = [];
      for (let i = 0; i < 5; i++) {
        const t = i / 4;
        let cx = xStart + dx * t;
        let cy = yStart + dy * t;
        if (i > 0 && i < 4) {
          const swing = (i % 2 === 0 ? 1 : -1) * (24 + ((seedAbs + i * 17 + seedOff) % 18)) * K * Math.sin((i / 4) * Math.PI);
          cx = clampTribX(cx + px * swing);
          cy = clampTribY(cy + py * swing);
        }
        const wdx = cx - wellW.wx;
        const wdy = cy - wellW.wy;
        const wDist = Math.hypot(wdx, wdy);
        if (wDist < 28 * K) {
          if (wDist > 0.5) {
            cx = clampTribX(wellW.wx + (wdx / wDist) * 28 * K);
            cy = clampTribY(wellW.wy + (wdy / wDist) * 28 * K);
          } else {
            cx = clampTribX(wellW.wx + side * 28 * K);
          }
        }
        ctrlPts.push([cx, cy]);
      }
      return sampleSpline(ctrlPts, 6);
    };
    const tributaries = [makeMeanderTrib(joinA, 11), makeMeanderTrib(joinB, 37)];
    const coreW = 3.8 * Math.min(1.3, bankScale * 0.75);
    const bankW = coreW + 15 * bankScale;
    const tPad = Math.ceil(bankW + 6);
    for (let tb = 0; tb < tributaries.length; tb++) {
      const pts = tributaries[tb];
      let tMinX = Infinity, tMaxX = -Infinity, tMinY = Infinity, tMaxY = -Infinity;
      for (let s = 0; s < pts.length; s++) {
        if (pts[s][0] < tMinX) tMinX = pts[s][0];
        if (pts[s][0] > tMaxX) tMaxX = pts[s][0];
        if (pts[s][1] < tMinY) tMinY = pts[s][1];
        if (pts[s][1] > tMaxY) tMaxY = pts[s][1];
        if (s < pts.length - 1) {
          const ax = pts[s][0], ay = pts[s][1];
          const bx = pts[s + 1][0], by = pts[s + 1][1];
          const dx = bx - ax, dy = by - ay;
          const slen = Math.hypot(dx, dy) || 1;
          activeWadiFlowSegments.push({
            ax, ay, bx, by,
            tx: dx / slen, ty: dy / slen,
            lenSq: slen * slen,
            speedBase: 20,
            isBranch: true
          });
        }
      }
      const tx0 = clampInt(Math.floor((tMinX - tPad) / VOX + HALF_GRID), 0, mw - 1);
      const tx1 = clampInt(Math.ceil((tMaxX + tPad) / VOX + HALF_GRID), 0, mw - 1);
      const ty0 = clampInt(Math.floor((tMinY - tPad) / VOX + HALF_GRID), 0, mh - 1);
      const ty1 = clampInt(Math.ceil((tMaxY + tPad) / VOX + HALF_GRID), 0, mh - 1);
      const segCnt = Math.max(1, pts.length - 1);
      for (let my = ty0; my <= ty1; my++) {
        const wy = (my - HALF_GRID + 0.5) * VOX;
        const row = my * mw;
        for (let mx = tx0; mx <= tx1; mx++) {
          const wx = (mx - HALF_GRID + 0.5) * VOX;
          const distWell = Math.hypot(wx - wellW.wx, wy - wellW.wy);
          const wellFade = clamp01((distWell - 22 * K) / Math.max(1, 18 * K));
          if (wellFade <= 0.02) continue;

          let minD = Infinity;
          let prog = 0.5;
          for (let s = 0; s < segCnt; s++) {
            const ax = pts[s][0], ay = pts[s][1];
            const vx = pts[s + 1][0] - ax, vy = pts[s + 1][1] - ay;
            const lenSq = vx * vx + vy * vy || 1;
            const t = Math.max(0, Math.min(1, ((wx - ax) * vx + (wy - ay) * vy) / lenSq));
            const d = Math.hypot(ax + vx * t - wx, ay + vy * t - wy);
            if (d < minD) {
              minD = d;
              prog = (s + t) / segCnt;
            }
          }
          const effD = minD + (fbm2dFast(wx * 0.022, wy * 0.022) - 0.5) * 4.2;
          if (effD <= bankW) {
            const idx = row + mx;
            const curH = hmap[idx];
            // Suaviza o início na encosta e evita rasgos verticais em dunas altas
            const startTaper = clamp01(prog / 0.18);
            const carve = (2.2 + prog * 1.8) * startTaper * wellFade;
            const bedTarget = clampInt(Math.round(Math.max(4, curH - carve)), 4, curH);
            const joinFloor = prog > 0.72 ? clampInt(Math.round(5 + (1 - prog) * 10), 4, bedTarget) : bedTarget;
            if (effD <= coreW) {
              wadiMask[idx] = 1;
              if (joinFloor <= 10) wadiBedMask[idx] = 1;
              if (joinFloor < curH) hmap[idx] = joinFloor;
              if (matMap[idx] === MAT_STONE && hmap[idx] < 16) matMap[idx] = MAT_SAND;
              cliffMask[idx] = 0;
            } else {
              const s = (effD - coreW) / Math.max(1, bankW - coreW);
              const smoothS = s * s * (3 - 2 * s);
              const th = Math.round(joinFloor * (1 - smoothS) + curH * smoothS);
              wadiMask[idx] = 1;
              if (th < curH) hmap[idx] = th;
              if (matMap[idx] === MAT_STONE && hmap[idx] < 16) matMap[idx] = MAT_SAND;
              cliffMask[idx] = 0;
            }
          }
        }
      }
    }

    // Registra correnteza seguindo o wadi e afluentes + suave redemoinho no oásis
    if (typeof setWaterFlowFallback === 'function') {
      setWaterFlowFallback((wx, wy, cell, shallowScale) => {
        if (!activeWadiFlowSegments.length) return null;
        const aq = lastSimWorld && Number.isFinite(lastSimWorld.aquiferRatio) ? lastSimWorld.aquiferRatio : 0.55;
        const flowGain = 0.65 + 0.65 * Math.max(0, Math.min(1, aq));
        let bestD2 = Infinity;
        let bestSeg = null;
        let bestCx = 0;
        let bestCy = 0;
        for (let i = 0; i < activeWadiFlowSegments.length; i++) {
          const seg = activeWadiFlowSegments[i];
          const t = Math.max(0, Math.min(1, ((wx - seg.ax) * (seg.bx - seg.ax) + (wy - seg.ay) * (seg.by - seg.ay)) / seg.lenSq));
          const cx = seg.ax + (seg.bx - seg.ax) * t;
          const cy = seg.ay + (seg.by - seg.ay) * t;
          const dx = cx - wx;
          const dy = cy - wy;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestSeg = seg;
            bestCx = cx;
            bestCy = cy;
          }
        }
        if (bestSeg && bestD2 < 46 * 46) {
          const d = Math.sqrt(bestD2);
          const pull = d > 1.5 ? 0.24 : 0;
          const px = d > 1.5 ? (bestCx - wx) / d : 0;
          const py = d > 1.5 ? (bestCy - wy) / d : 0;
          const depthBoost = cell && cell.mat === MAT_SHALLOW ? 1.15 : 0.88;
          const spd = bestSeg.speedBase * flowGain * depthBoost * (0.72 + 0.28 * shallowScale);
          const vx = (bestSeg.tx + px * pull) * spd;
          const vy = (bestSeg.ty + py * pull) * spd;
          return { vx, vy, speed: Math.hypot(vx, vy) };
        }
        const odx = wx - activeOasisCenter.wx;
        const ody = wy - activeOasisCenter.wy;
        const od = Math.hypot(odx, ody);
        if (od > 2 && od < 58) {
          const swirl = 5.5 * flowGain;
          const vx = (-ody / od) * swirl * 0.75 + 2.2;
          const vy = (odx / od) * swirl * 0.75 + 1.8;
          return { vx, vy, speed: Math.hypot(vx, vy) };
        }
        return null;
      });
    }

    // Layer 6: Spring Rocky Alcove (mureta natural em arco ao norte da nascente) & Well Clearing
    const spPad = 23;
    const spX0 = Math.max(0, Math.floor((springW.wx - spPad) / VOX + HALF_GRID));
    const spX1 = Math.min(mw - 1, Math.ceil((springW.wx + spPad) / VOX + HALF_GRID));
    const spY0 = Math.max(0, Math.floor((springW.wy - spPad) / VOX + HALF_GRID));
    const spY1 = Math.min(mh - 1, Math.ceil((springW.wy + spPad) / VOX + HALF_GRID));
    for (let my = spY0; my <= spY1; my++) {
      const wy = (my - HALF_GRID + 0.5) * VOX;
      const row = my * mw;
      for (let mx = spX0; mx <= spX1; mx++) {
        const wx = (mx - HALF_GRID + 0.5) * VOX;
        const r = Math.hypot(wx - springW.wx, wy - springW.wy);
        if (r > 23) continue;
        const idx = row + mx;
        // Alcova rochosa ao norte (wy < springW.wy - 3) emoldurando a nascente
        if (wy < springW.wy - 3 && r >= 11 && r <= 22) {
          const arcT = 1 - Math.abs((r - 16.5) / 5.5);
          const nVar = fbm2dFast(wx * 0.08, wy * 0.08) * 5.0;
          const alcoveH = clampInt(Math.round(14 + arcT * 8 + nVar), 14, 24);
          if (hmap[idx] < alcoveH) hmap[idx] = alcoveH;
          matMap[idx] = MAT_STONE;
          cliffMask[idx] = r <= 14 ? 1 : 0;
          noGrassMask[idx] = 1;
          continue;
        }
        cliffMask[idx] = 0;
        if (r <= 12) {
          const targetH = clampInt(Math.round(4 + (r / 12) * 2), 4, 6);
          if (hmap[idx] > targetH) hmap[idx] = targetH;
          if (r <= 10 && matMap[idx] === MAT_STONE) matMap[idx] = MAT_SAND;
        } else if (wy >= springW.wy - 2 && r <= 18) {
          const t = (r - 12) / 6;
          const s = t * t * (3 - 2 * t);
          const capH = Math.round(6 + s * 6);
          if (hmap[idx] > capH) hmap[idx] = capH;
        }
      }
    }

    const wlPad = 24;
    const wlX0 = Math.max(0, Math.floor((wellW.wx - wlPad) / VOX + HALF_GRID));
    const wlX1 = Math.min(mw - 1, Math.ceil((wellW.wx + wlPad) / VOX + HALF_GRID));
    const wlY0 = Math.max(0, Math.floor((wellW.wy - wlPad) / VOX + HALF_GRID));
    const wlY1 = Math.min(mh - 1, Math.ceil((wellW.wy + wlPad) / VOX + HALF_GRID));
    for (let my = wlY0; my <= wlY1; my++) {
      const wy = (my - HALF_GRID + 0.5) * VOX;
      const row = my * mw;
      for (let mx = wlX0; mx <= wlX1; mx++) {
        const wx = (mx - HALF_GRID + 0.5) * VOX;
        const r = Math.hypot(wx - wellW.wx, wy - wellW.wy);
        if (r > 24) continue;
        const idx = row + mx;
        const t = Math.max(0, Math.min(1, (r - 12) / 12));
        const blend = 1 - t * t * (3 - 2 * t);
        hmap[idx] = clampInt(Math.round(hmap[idx] * (1 - blend) + 10 * blend), 8, TERRAIN_Z_MAX - 1);
        cliffMask[idx] = 0;
        if (r <= 10.5 && !(wx > wellW.wx + 4 && Math.abs(wy - wellW.wy) <= 5)) {
          matMap[idx] = MAT_PATH;
          coverMap[idx] = 9;
          noGrassMask[idx] = 1;
        }
      }
    }

    // Layer 7: Organic Floating Canyon Island Perimeter (voidMask) & Rocky Cliff Classification
    for (let my = 0; my < mh; my++) {
      const wy = (my - HALF_GRID + 0.5) * VOX;
      const row = my * mw;
      for (let mx = 0; mx < mw; mx++) {
        const wx = (mx - HALF_GRID + 0.5) * VOX;
        const idx = row + mx;
        const wp = warp2d(wx, wy, 0.011, 22);
        const rNorm = Math.hypot(wp.x / (236 * K), wp.y / (232 * K));
        if (rNorm > 1.0 || mx < 3 || my < 3 || mx >= mw - 3 || my >= mh - 3) {
          voidMask[idx] = 1;
          hmap[idx] = VOID_FLOOR_Z;
          matMap[idx] = MAT_STONE;
          coverMap[idx] = 1;
          noGrassMask[idx] = 1;
          cliffMask[idx] = 0;
        }
      }
    }

    for (let my = 1; my < mh - 1; my++) {
      const row = my * mw;
      for (let mx = 1; mx < mw - 1; mx++) {
        const idx = row + mx;
        if (voidMask[idx]) continue;
        const ch = hmap[idx];
        let maxDiff = 0;
        if (!voidMask[idx - 1]) maxDiff = Math.max(maxDiff, Math.abs(ch - hmap[idx - 1]));
        if (!voidMask[idx + 1]) maxDiff = Math.max(maxDiff, Math.abs(ch - hmap[idx + 1]));
        if (!voidMask[idx - mw]) maxDiff = Math.max(maxDiff, Math.abs(ch - hmap[idx - mw]));
        if (!voidMask[idx + mw]) maxDiff = Math.max(maxDiff, Math.abs(ch - hmap[idx + mw]));
        if (wadiMask[idx] === 1 && ch <= 8) continue;
        const isSteep = maxDiff >= 4 || (ch >= 22 && maxDiff >= 3);
        const isExtremePeak = ch >= 46;
        const isFlatStoneTop = !isSteep && !isExtremePeak && (matMap[idx] === MAT_STONE || ch >= 28);
        if (isSteep || isExtremePeak) {
          matMap[idx] = MAT_STONE;
          cliffMask[idx] = 1;
          noGrassMask[idx] = 1;
        } else if (isFlatStoneTop) {
          // Platô plano de pedra: visual rochoso, mas construível (cliffMask = 0)
          matMap[idx] = MAT_STONE;
          cliffMask[idx] = 0;
          noGrassMask[idx] = 1;
        }
      }
    }

    // Layer 8: Pebbles & Clean Sand (coverMap)
    for (let my = 0; my < mh; my++) {
      const row = my * mw;
      for (let mx = 0; mx < mw; mx++) {
        const idx = row + mx;
        if (voidMask[idx]) continue;
        const m = matMap[idx];
        if (m === MAT_PATH) {
          if (coverMap[idx] !== 9) coverMap[idx] = 1;
          noGrassMask[idx] = 1;
          continue;
        }
        if (m === MAT_STONE) {
          coverMap[idx] = 1;
          continue;
        }

        let nearTrail = false;
        if (
          (mx > 0 && matMap[idx - 1] === MAT_PATH) ||
          (mx < mw - 1 && matMap[idx + 1] === MAT_PATH) ||
          (my > 0 && matMap[idx - mw] === MAT_PATH) ||
          (my < mh - 1 && matMap[idx + mw] === MAT_PATH) ||
          (mx > 1 && matMap[idx - 2] === MAT_PATH) ||
          (mx < mw - 2 && matMap[idx + 2] === MAT_PATH) ||
          (my > 1 && matMap[idx - 2 * mw] === MAT_PATH) ||
          (my < mh - 2 && matMap[idx + 2 * mw] === MAT_PATH)
        ) {
          nearTrail = true;
        }

        if (wadiBedMask[idx] === 1 && m !== MAT_STONE) {
          // Fundo do rio seco visível mesmo sem água: cascalho, terra batida e seixos
          const bh = hash2i(mx * 3 + 17, my * 5 + 31);
          matMap[idx] = MAT_PATH;
          coverMap[idx] = bh < 0.24 ? 6 : (bh < 0.62 ? 12 : 11);
          noGrassMask[idx] = 1;
          continue;
        }

        const nearFeature = wadiMask[idx] === 1 || (hmap[idx] >= 12 && hmap[idx] <= 24) || nearTrail;
        if (wadiMask[idx] === 1 && m === MAT_SAND && hash2i(mx, my) < 0.085) {
          coverMap[idx] = 6;
        } else if (nearFeature && hash2i(mx, my) < 0.02) {
          coverMap[idx] = 6;
        } else if (m === MAT_SAND) {
          coverMap[idx] = hash2i(mx + 41, my + 73) < 0.006 ? 6 : 1;
        }
        noGrassMask[idx] = 0;
      }
    }

    baseMicroH.set(hmap);
    baseMicroMat.set(matMap);
    baseMicroCover.set(coverMap);
    baseMicroCliff.set(cliffMask);
  }

  function syncSculptToSimWorld(simWorld) {
    if (!simWorld || simWorld._sculptSynced) return;
    const size = simWorld.size;
    const wellX = simWorld.wellX !== undefined ? simWorld.wellX : Math.floor(size * 0.36);
    const wellY = simWorld.wellY !== undefined ? simWorld.wellY : Math.floor(size * 0.32);
    const springX = simWorld.springX !== undefined ? simWorld.springX : Math.floor(size * 0.5);
    const springY = simWorld.springY !== undefined ? simWorld.springY : Math.floor(size * 0.16);
    if (!simWorld.decorGather || simWorld.decorGather.length !== size * size) {
      simWorld.decorGather = new Uint8Array(size * size);
    }
    const hadExistingDecor = simWorld._decorSeeded === true;
    if (!hadExistingDecor) {
      simWorld.decorGather.fill(0);
      simWorld._decorSeeded = true;
    }

    if (!simWorld.outflowMask || simWorld.outflowMask.length !== size * size) {
      simWorld.outflowMask = new Uint8Array(size * size);
    }
    simWorld.outflowMask.fill(0);

    if (!simWorld.pathMask || simWorld.pathMask.length !== size * size) {
      simWorld.pathMask = new Uint8Array(size * size);
    }
    simWorld.pathMask.fill(0);

    const isFreshWorld = !simWorld.simTime && !simWorld._stepCount;
    const wt = Number.isFinite(simWorld.waterTableH) ? simWorld.waterTableH : -0.771;

    for (let gy = 0; gy < size; gy++) {
      const baseMy = gy * CELL_SUB;
      for (let gx = 0; gx < size; gx++) {
        const i = gy * size + gx;
        const baseMx = gx * CELL_SUB;

        let sumH = 0;
        let nonVoidCount = 0;
        let voidCount = 0;
        let rockCliffCount = 0;
        let wadiCount = 0;
        let pathCount = 0;
        let touchesVoid = false;

        for (let dy = 0; dy < CELL_SUB; dy++) {
          const my = baseMy + dy;
          if (my < 0 || my >= mh) continue;
          const rowOff = my * mw;
          for (let dx = 0; dx < CELL_SUB; dx++) {
            const mx = baseMx + dx;
            if (mx < 0 || mx >= mw) continue;
            const mIdx = rowOff + mx;
            if (voidMask[mIdx] === 1) {
              voidCount++;
            } else {
              nonVoidCount++;
              sumH += baseMicroH[mIdx];
              if (baseMicroMat[mIdx] === MAT_PATH) pathCount++;
              if (wadiMask[mIdx] === 1) wadiCount++;
              if (baseMicroCliff[mIdx] === 1) {
                rockCliffCount++;
              }
              if (
                mx === 0 || mx === mw - 1 || my === 0 || my === mh - 1 ||
                voidMask[mIdx - 1] === 1 || voidMask[mIdx + 1] === 1 ||
                voidMask[mIdx - mw] === 1 || voidMask[mIdx + mw] === 1
              ) {
                touchesVoid = true;
              }
            }
          }
        }

        simWorld.pathMask[i] = (pathCount >= 4 || (nonVoidCount > 0 && pathCount * 2 > nonVoidCount)) ? 1 : 0;

        const isWell = gx === wellX && gy === wellY;
        const isTrickle = gx === wellX + 1 && gy === wellY;
        const isSpringCore = simWorld.springAwakened && Math.hypot(gx - springX, gy - springY) <= 2.1;
        const inSpringAlcove = Math.hypot(gx - springX, gy - springY) <= 2.2;
        const avgH = nonVoidCount > 0 ? sumH / nonVoidCount : 6.0;
        const inOutflowGorge = nonVoidCount > 0 && (touchesVoid || gy >= size - 3) && avgH <= 6.5;
        const isWadiPass = wadiCount >= 4 && voidCount < 12;
        const isProtectedOpen = isWell || isTrickle || inSpringAlcove || inOutflowGorge || isWadiPass;

        if (!isProtectedOpen && (voidCount >= 8 || rockCliffCount >= 10)) {
          simWorld.mat[i] = 0;
          if (nonVoidCount === 0) {
            simWorld.baseHmap[i] = 6.0;
            simWorld.hmap[i] = 6.0;
            continue;
          }
        } else if (simWorld.mat[i] === 0) {
          simWorld.mat[i] = 1;
        }

        if (inOutflowGorge) {
          simWorld.outflowMask[i] = 1;
        }

        if (isWell || isTrickle || isSpringCore) {
          continue;
        }

        if (nonVoidCount > 0) {
          const oldDelta = simWorld.hmap[i] - (simWorld.baseHmap ? simWorld.baseHmap[i] : simWorld.hmap[i]);
          const nextBaseH = voxelHeightToSimH(avgH);
          if (simWorld.baseHmap) simWorld.baseHmap[i] = nextBaseH;
          simWorld.hmap[i] = nextBaseH + oldDelta;

          if (isFreshWorld) {
            if (simWorld.mat[i] !== 0 && simWorld.hmap[i] < wt) {
              const depth = Math.min(0.85, (wt - simWorld.hmap[i]) + 0.06);
              if (depth > simWorld.water[i]) {
                simWorld.water[i] = depth;
                simWorld.moisture[i] = Math.max(simWorld.moisture[i], Math.min(1, 0.72 + depth * 0.35));
                if (depth > 0.12) simWorld.mat[i] = 5;
              }
            } else if (simWorld.hmap[i] >= 0.05 && simWorld.water[i] > 0) {
              simWorld.water[i] = 0;
              if (simWorld.mat[i] === 5) {
                simWorld.mat[i] = simWorld.moisture[i] > 0.18 ? 2 : 1;
              }
            }
          }
        }
      }
    }

    simWorld._sculptSynced = true;
  }

  // cobertura da grama (tiles da engine): fração com grama baixa e com tufo alto/flor do bioma
  const GRASS_LOW_SHARE = 0.50;
  const GRASS_TALL_SHARE = 0.18;

  // pisoteio (GDD §7.14): mesmos limites de TRAMPLE_CONFIG em src/sim/trample.js
  // 1 picada, 2 trilha, 3 caminho, 4 estradinha, 5 calçamento
  const WEAR_STAGE_AT = [3, 8, 30, 80];
  function wearStageOf(simWorld, i) {
    if (simWorld.paved && simWorld.paved[i] === 1) return 5;
    const w = simWorld.wear ? simWorld.wear[i] : 0;
    let st = 0;
    while (st < 4 && w >= WEAR_STAGE_AT[st]) st++;
    return st;
  }

  const BRIDGE_STAGE_AT = [5, 18, 45, 90];
  function bridgeStageOf(simWorld, i) {
    if (simWorld.bridgePaved && simWorld.bridgePaved[i] === 1) return 5;
    const w = simWorld.bridgeWear ? simWorld.bridgeWear[i] : 0;
    let st = 0;
    while (st < 4 && w >= BRIDGE_STAGE_AT[st]) st++;
    return st;
  }

  let lastBridgeSig = '';
  let lastBridgeTiles = [];
  function syncBridgeDecks(simWorld) {
    if (typeof bridges === 'undefined' || typeof addArchBridge !== 'function' || !simWorld) return { changed: false };
    const bw = simWorld.bridgeWear;
    const bp = simWorld.bridgePaved;
    if (!bw && !bp) return { changed: false };
    const size = simWorld.size;
    const list = [];
    const byKey = new Map();
    for (let i = 0; i < size * size; i++) {
      const st = bridgeStageOf(simWorld, i);
      if (st >= 1) list.push([i, st]);
      if (st >= 2) {
        const gx = i % size, gy = (i / size) | 0;
        byKey.set(`${gx},${gy}`, { gx, gy, i, st });
      }
    }
    const sig = list.map(([i, st]) => `${i}:${st}`).join(',');
    if (sig === lastBridgeSig) return { changed: false };
    lastBridgeSig = sig;

    let minGx = size, minGy = size, maxGx = -1, maxGy = -1;
    const touchTile = (gx, gy) => {
      if (gx < minGx) minGx = gx;
      if (gx > maxGx) maxGx = gx;
      if (gy < minGy) minGy = gy;
      if (gy > maxGy) maxGy = gy;
    };
    for (let k = 0; k < lastBridgeTiles.length; k++) {
      touchTile(lastBridgeTiles[k] % size, (lastBridgeTiles[k] / size) | 0);
    }
    lastBridgeTiles = list.map(([i]) => i);
    for (let k = 0; k < list.length; k++) {
      touchTile(list[k][0] % size, (list[k][0] / size) | 0);
    }

    bridges.length = 0;
    const visited = new Set();
    const halfCell = CELL_SUB * VOX * 0.52;

    for (const [key, item] of byKey.entries()) {
      if (visited.has(key)) continue;

      // Agrupa tiles de ponte conectados em 8 direções (unifica travessias diagonais em uma só ponte)
      const cluster = [];
      const queue = [item];
      visited.add(key);
      let minCgx = item.gx, maxCgx = item.gx;
      let minCgy = item.gy, maxCgy = item.gy;
      let maxStage = item.st;

      while (queue.length > 0) {
        const cur = queue.shift();
        cluster.push(cur);
        if (cur.gx < minCgx) minCgx = cur.gx;
        if (cur.gx > maxCgx) maxCgx = cur.gx;
        if (cur.gy < minCgy) minCgy = cur.gy;
        if (cur.gy > maxCgy) maxCgy = cur.gy;
        if (cur.st > maxStage) maxStage = cur.st;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nk = `${cur.gx + dx},${cur.gy + dy}`;
            const nb = byKey.get(nk);
            if (nb && !visited.has(nk)) {
              visited.add(nk);
              queue.push(nb);
            }
          }
        }
      }

      const spanX = maxCgx - minCgx + 1;
      const spanY = maxCgy - minCgy + 1;
      let ewScore = 0;
      let nsScore = 0;
      for (let c = 0; c < cluster.length; c++) {
        const cgx = cluster[c].gx, cgy = cluster[c].gy, ci = cluster[c].i;
        if (cgx > 0 && simWorld.hmap[ci - 1] > simWorld.hmap[ci]) ewScore += 2;
        if (cgx < size - 1 && simWorld.hmap[ci + 1] > simWorld.hmap[ci]) ewScore += 2;
        if (cgy > 0 && simWorld.hmap[ci - size] > simWorld.hmap[ci]) nsScore += 2;
        if (cgy < size - 1 && simWorld.hmap[ci + size] > simWorld.hmap[ci]) nsScore += 2;
        if (cgx > 0 && isSimWater(simWorld.mat[ci - 1], simWorld.water[ci - 1])) ewScore--;
        if (cgx < size - 1 && isSimWater(simWorld.mat[ci + 1], simWorld.water[ci + 1])) ewScore--;
        if (cgy > 0 && isSimWater(simWorld.mat[ci - size], simWorld.water[ci - size])) nsScore--;
        if (cgy < size - 1 && isSimWater(simWorld.mat[ci + size], simWorld.water[ci + size])) nsScore--;
      }

      const ewSpan = ewScore !== nsScore ? (ewScore > nsScore) : (spanX >= spanY);
      const lo = ewSpan ? minCgx : minCgy;
      const hi = ewSpan ? maxCgx : maxCgy;
      const midOrtho = ewSpan ? Math.round((minCgy + maxCgy) * 0.5) : Math.round((minCgx + maxCgx) * 0.5);

      // Sonda até 4 tiles além de cada cabeceira para achar o topo real das margens (cânions e platôs)
      const probeBankZ = (dir) => {
        const start = dir < 0 ? lo : hi;
        let bestH = null;
        for (let step = 1; step <= 4; step++) {
          const tx = ewSpan ? start + dir * step : midOrtho;
          const ty = ewSpan ? midOrtho : start + dir * step;
          if (tx < 0 || ty < 0 || tx >= size || ty >= size) break;
          const si = ty * size + tx;
          const isWet = isSimWater(simWorld.mat[si], simWorld.water[si]);
          const cmIdx = (ty * CELL_SUB + 2) * mw + (tx * CELL_SUB + 2);
          const ch = (cmIdx >= 0 && cmIdx < baseMicroH.length) ? baseMicroH[cmIdx] : 10;
          const inBed = cmIdx >= 0 && cmIdx < wadiBedMask.length && wadiBedMask[cmIdx] === 1;
          if (!isWet && !inBed) {
            if (bestH === null || step === 1 || ch > bestH) bestH = ch;
            if (ch >= 11) return ch;
          } else if (bestH === null) {
            bestH = ch;
          }
        }
        return bestH !== null ? bestH : 10;
      };

      const zBank0 = clampInt(Math.round(probeBankZ(-1)), 7, 38);
      const zBank1 = clampInt(Math.round(probeBankZ(1)), 7, 38);
      const maxBankZ = Math.max(zBank0, zBank1);
      const bridgeBaseZ = Math.round((zBank0 + zBank1) * 0.5);

      const isDiagonalCluster = spanX >= 2 && spanY >= 2;
      const crossHalf = isDiagonalCluster
        ? Math.max(CELL_SUB * VOX * 0.55, ((ewSpan ? spanY : spanX) * CELL_SUB * VOX) * 0.45)
        : (maxStage === 2
          ? CELL_SUB * VOX * 0.24
          : (maxStage === 3 ? CELL_SUB * VOX * 0.38 : (maxStage === 4 ? CELL_SUB * VOX * 0.46 : CELL_SUB * VOX * 0.50)));
      const archH = maxStage >= 5 ? 3 : (maxStage >= 3 ? 2 : 1);
      const hasRailings = maxStage >= 4 || maxBankZ >= 14;
      const material = maxStage >= 5 ? 'stone' : 'wood';

      const wLo = simCellToWorld(minCgx, minCgy);
      const wHi = simCellToWorld(maxCgx, maxCgy);
      const endExt = maxBankZ >= 14 ? CELL_SUB * VOX * 0.45 : 0;
      const cyMid = (wLo.wy + wHi.wy) * 0.5;
      const cxMid = (wLo.wx + wHi.wx) * 0.5;

      addArchBridge({
        axis: ewSpan ? 'x' : 'y',
        xMin: ewSpan ? wLo.wx - halfCell - endExt : cxMid - crossHalf,
        xMax: ewSpan ? wHi.wx + halfCell + endExt : cxMid + crossHalf,
        yMin: ewSpan ? cyMid - crossHalf : wLo.wy - halfCell - endExt,
        yMax: ewSpan ? cyMid + crossHalf : wHi.wy + halfCell + endExt,
        baseZ: bridgeBaseZ,
        baseZ0: zBank0,
        baseZ1: zBank1,
        archH,
        stage: maxStage,
        hasRailings,
        material
      });
    }
    return { changed: true, minGx, minGy, maxGx, maxGy };
  }

  function writeSimCellToGrid(simWorld, gx, gy) {
    const size = simWorld.size;
    if (gx < 0 || gy < 0 || gx >= size || gy >= size) return;
    const i = gy * size + gx;
    const simH = simWorld.hmap[i];
    const simBaseH = simWorld.baseHmap ? simWorld.baseHmap[i] : simH;
    const simW = simWorld.water[i];
    const simVeg = simWorld.veg[i];
    const simMat = simWorld.mat[i];
    const st = simWorld.struct ? simWorld.struct[i] : 0;
    const fl = simWorld.flora ? simWorld.flora[i] : 0;
    const bStage = bridgeStageOf(simWorld, i);
    const wellX = simWorld.wellX !== undefined ? simWorld.wellX : Math.floor(size * 0.36);
    const wellY = simWorld.wellY !== undefined ? simWorld.wellY : Math.floor(size * 0.32);
    const nearWellCourtyard = Math.hypot(gx - wellX, gy - wellY) <= 1.5;
    const wearSt = (fl === 0 || fl === 1) && simMat !== 0 && simMat !== 4 ? wearStageOf(simWorld, i) : 0;

    const deltaZ = Math.round(((simH - simBaseH) || 0) * 4.8);
    const wetCell = isSimWater(simMat, simW);

    let adjWater = false;
    if (gx > 0 && isSimWater(simWorld.mat[i - 1], simWorld.water[i - 1])) adjWater = true;
    else if (gx < size - 1 && isSimWater(simWorld.mat[i + 1], simWorld.water[i + 1])) adjWater = true;
    else if (gy > 0 && isSimWater(simWorld.mat[i - size], simWorld.water[i - size])) adjWater = true;
    else if (gy < size - 1 && isSimWater(simWorld.mat[i + size], simWorld.water[i + size])) adjWater = true;

    const flowerSlot = (Math.floor(gx / 8) + Math.floor(gy / 8)) % 6;
    const biomeId = simWorld.biome ? simWorld.biome[i] : 0;

    const baseMx = gx * CELL_SUB;
    const baseMy = gy * CELL_SUB;

    const hasRoadConn = (ni, kind) => {
      if (ni < 0 || ni >= size * size) return false;
      const nst = simWorld.struct ? simWorld.struct[ni] : 0;
      const isStructDest = nst === 4 || nst === 7 || (nst >= 9 && nst <= 17);
      if (kind === 'paved') {
        return Boolean(
          (simWorld.paved && simWorld.paved[ni] === 1) ||
          (simWorld.bridgePaved && simWorld.bridgePaved[ni] === 1) ||
          nst === 7 || nst === 4 || nst === 14
        );
      }
      if (kind === 'suggested') {
        return Boolean(
          (simWorld.suggestedPath && simWorld.suggestedPath[ni] === 1) ||
          wearStageOf(simWorld, ni) >= 2 ||
          simWorld.mat[ni] === 4 ||
          isStructDest
        );
      }
      return Boolean(
        wearStageOf(simWorld, ni) >= 1 ||
        simWorld.mat[ni] === 4 ||
        bridgeStageOf(simWorld, ni) >= 1 ||
        (simWorld.suggestedPath && simWorld.suggestedPath[ni] === 1) ||
        isStructDest
      );
    };
    const connFor = (kind) => ({
      n: gy > 0 && hasRoadConn(i - size, kind),
      s: gy < size - 1 && hasRoadConn(i + size, kind),
      w: gx > 0 && hasRoadConn(i - 1, kind),
      e: gx < size - 1 && hasRoadConn(i + 1, kind)
    });
    const trodConn = wearSt > 0 ? connFor('trod') : null;
    const pavedConn = wearSt === 5 ? connFor('paved') : null;
    const sugConn = (wearSt === 0 && simWorld.suggestedPath && simWorld.suggestedPath[i] === 1) ? connFor('suggested') : null;

    const nbMatch = (ni, mode) => {
      if (ni < 0 || ni >= size * size) return false;
      const nm = simWorld.mat[ni];
      const nfl = simWorld.flora ? simWorld.flora[ni] : 0;
      const nw = simWorld.water[ni];
      if (mode === 'road') return nm === 4;
      if (mode === 'grass') return nfl >= 1 || nm === 3;
      if (mode === 'fertile') return nm === 3 || nfl >= 1;
      if (mode === 'wet') return nm === 2 || nm === 3 || nfl >= 1 || isSimWater(nm, nw);
      return false;
    };
    const isSoftEdge = (dx, dy, mode) => {
      let diff = false;
      if (dx === 0 && !nbMatch(gx > 0 ? i - 1 : -1, mode)) diff = true;
      else if (dx === CELL_SUB - 1 && !nbMatch(gx < size - 1 ? i + 1 : -1, mode)) diff = true;
      if (dy === 0 && !nbMatch(gy > 0 ? i - size : -1, mode)) diff = true;
      else if (dy === CELL_SUB - 1 && !nbMatch(gy < size - 1 ? i + size : -1, mode)) diff = true;
      return diff;
    };

    for (let dy = 0; dy < CELL_SUB; dy++) {
      const my = baseMy + dy;
      if (my < 0 || my >= mh) continue;
      const rowOff = my * mw;
      for (let dx = 0; dx < CELL_SUB; dx++) {
        const mx = baseMx + dx;
        if (mx < 0 || mx >= mw) continue;
        const mIdx = rowOff + mx;

        if (voidMask[mIdx] === 1) continue;
        if (typeof biomeMap !== 'undefined') biomeMap[mIdx] = biomeId;

        const bH = baseMicroH[mIdx];
        const bMat = baseMicroMat[mIdx];
        const bCov = baseMicroCover[mIdx];
        const edgeFade = hash2i(mx * 7 + 19, my * 11 + 37) < 0.45;

        if (st === 7) {
          hmap[mIdx] = clampInt(bH + deltaZ, -2, TERRAIN_Z_MAX - 1);
          matMap[mIdx] = MAT_STONE;
          cliffMask[mIdx] = 0;
          coverMap[mIdx] = 1;
          noGrassMask[mIdx] = 1;
          waterDepth[mIdx] = 0;
        } else if (baseMicroCliff[mIdx] === 1) {
          const h = clampInt(bH + deltaZ, Z_MIN, TERRAIN_Z_MAX - 1);
          hmap[mIdx] = h;
          matMap[mIdx] = MAT_STONE;
          cliffMask[mIdx] = 1;
          coverMap[mIdx] = 1;
          noGrassMask[mIdx] = 1;
          waterDepth[mIdx] = 0;
        } else if (wetCell) {
          const isDeepWater = simW > 0.35;
          const surfLift = isDeepWater
            ? Math.round(simW * 2.2)
            : Math.max(0, Math.round((simW - 0.08) * 2.5));
          const surfZ = Math.max(-2, bH + Math.min(0, deltaZ) + surfLift);
          const isStepStone = bStage === 1 && (((dx === 1 || dx === 2) && (dy === 0 || dy === 3)) || ((dy === 1 || dy === 2) && (dx === 0 || dx === 3)));
          if (isStepStone) {
            hmap[mIdx] = clampInt(surfZ + 1, 1, TERRAIN_Z_MAX - 1);
            matMap[mIdx] = MAT_STONE;
            coverMap[mIdx] = 6;
            waterDepth[mIdx] = 0;
            cliffMask[mIdx] = 0;
            noGrassMask[mIdx] = 1;
          } else {
            const wd = isDeepWater
              ? Math.max(3, Math.min(12, Math.round(simW * 6 + 2)))
              : Math.max(1, Math.min(4, Math.round(simW * 6 + 1)));
            hmap[mIdx] = surfZ;
            waterDepth[mIdx] = wd;
            matMap[mIdx] = isDeepWater ? MAT_WATER : MAT_SHALLOW;
            cliffMask[mIdx] = 0;
            coverMap[mIdx] = 1;
            noGrassMask[mIdx] = 1;
          }
        } else {
          const isStepStone = bStage === 1 && (((dx === 1 || dx === 2) && (dy === 0 || dy === 3)) || ((dy === 1 || dy === 2) && (dx === 0 || dx === 3)));
          if (isStepStone) {
            hmap[mIdx] = clampInt(bH + deltaZ + 1, 1, TERRAIN_Z_MAX - 1);
            waterDepth[mIdx] = 0;
            matMap[mIdx] = MAT_STONE;
            coverMap[mIdx] = 6;
            cliffMask[mIdx] = 0;
            noGrassMask[mIdx] = 1;
            continue;
          }
          hmap[mIdx] = clampInt(bH + deltaZ, -2, TERRAIN_Z_MAX - 1);
          waterDepth[mIdx] = 0;

          if (nearWellCourtyard && bMat === MAT_PATH && bCov === 9 && simMat !== 5 && fl === 0) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 9;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (simMat === 4 && !(edgeFade && isSoftEdge(dx, dy, 'road'))) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 8;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (wearSt === 5) {
            const edgeFree =
              (dx === 0 && !pavedConn.w) ||
              (dx === CELL_SUB - 1 && !pavedConn.e) ||
              (dy === 0 && !pavedConn.n) ||
              (dy === CELL_SUB - 1 && !pavedConn.s);
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = edgeFree ? 15 : 9;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (wearSt >= 1 && bMat !== MAT_STONE && isTrodCell(wearSt, dx, dy, mx, my, trodConn)) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = wearSt === 4 ? 13 : (wearSt === 3 ? 6 : (wearSt === 2 ? 12 : 11));
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (sugConn && bMat !== MAT_STONE && isSuggestedCell(dx, dy, mx, my, sugConn)) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 14;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (fl === 4 || fl === 3 || fl === 2) {
            matMap[mIdx] = MAT_GRASS;
            coverMap[mIdx] = hash2i(mx + 313, my + 719) < 0.42 ? 11 : 2;
            noGrassMask[mIdx] = 0;
            cliffMask[mIdx] = 0;
          } else if (fl === 1 && !(edgeFade && isSoftEdge(dx, dy, 'grass'))) {
            matMap[mIdx] = MAT_GRASS;
            noGrassMask[mIdx] = 0;
            cliffMask[mIdx] = 0;
            // a grama é sobretudo o tile pintado de verde (cobertura 1, sem tufo). Um pouco vira grama
            // baixa; tufos altos, capim e flores do bioma só salpicados, quando a grama está crescida
            const gh = hash2i(mx + 911, my + 377);
            const bCover = biomeId ? biomeCoverFor(biomeId, mx, my, flowerSlot) : 0;
            if (wearSt === 1) {
              // picada: o mato amassado, sem tufo
              coverMap[mIdx] = 1;
            } else if (simVeg >= 0.60 && gh < GRASS_TALL_SHARE) {
              coverMap[mIdx] = bCover || (adjWater ? 4 : (simVeg >= 0.70 ? 5 | (flowerSlot << 4) : 3));
            } else if (gh < GRASS_TALL_SHARE + GRASS_LOW_SHARE) {
              coverMap[mIdx] = 2;
            } else {
              coverMap[mIdx] = 1;
            }
          } else if (simMat === 3 && !(edgeFade && isSoftEdge(dx, dy, 'fertile'))) {
            matMap[mIdx] = MAT_GRASS;
            coverMap[mIdx] = hash2i(mx + 211, my + 503) < 0.55 ? 2 : 11;
            noGrassMask[mIdx] = 0;
            cliffMask[mIdx] = 0;
          } else if (simMat === 2 && !(edgeFade && isSoftEdge(dx, dy, 'wet'))) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 7;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (simMat === 0) {
            matMap[mIdx] = MAT_STONE;
            coverMap[mIdx] = hash2i(mx, my) < 0.06 ? 6 : 1;
            noGrassMask[mIdx] = 1;
          } else if (simMat === 1) {
            if (wearSt === 0 && fl === 0 && wadiBedMask[mIdx] === 1) {
              matMap[mIdx] = MAT_PATH;
              coverMap[mIdx] = bCov || 11;
              noGrassMask[mIdx] = 1;
              cliffMask[mIdx] = 0;
            } else if (wearSt === 0 && fl === 0 && bMat === MAT_STONE) {
              matMap[mIdx] = MAT_STONE;
              coverMap[mIdx] = 1;
              noGrassMask[mIdx] = 1;
              cliffMask[mIdx] = baseMicroCliff[mIdx];
            } else {
              matMap[mIdx] = MAT_SAND;
              noGrassMask[mIdx] = 0;
              coverMap[mIdx] = (bCov === 6 ? 6 : 1);
              cliffMask[mIdx] = 0;
            }
          } else if (bMat === MAT_PATH) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = bCov === 9 ? 9 : 1;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (bMat === MAT_STONE) {
            matMap[mIdx] = MAT_STONE;
            coverMap[mIdx] = 1;
            noGrassMask[mIdx] = 1;
            if (deltaZ < 0) cliffMask[mIdx] = 0;
          } else {
            matMap[mIdx] = MAT_SAND;
            noGrassMask[mIdx] = 0;
            coverMap[mIdx] = (bCov === 4 ? 1 : (bCov || 1));
            cliffMask[mIdx] = 0;
          }
        }
      }
    }
  }

  function isPadStruct(st) {
    return st === 4 || st === 7 || st === 14 || (st >= 9 && st <= 17);
  }

  const QUARRY_DIRS = [
    { ang: 0, dx: 0, dy: 1 },
    { ang: Math.PI * 0.5, dx: -1, dy: 0 },
    { ang: Math.PI, dx: 0, dy: -1 },
    { ang: Math.PI * 1.5, dx: 1, dy: 0 }
  ];

  function quarryFacingDir(gx, gy) {
    const cx = clampInt(gx * CELL_SUB + 2, 0, mw - 1);
    const cy = clampInt(gy * CELL_SUB + 2, 0, mh - 1);
    let best = QUARRY_DIRS[0];
    let bestScore = -Infinity;
    for (let k = 0; k < QUARRY_DIRS.length; k++) {
      const d = QUARRY_DIRS[k];
      const fx = clampInt(cx + d.dx * 10, 0, mw - 1);
      const fy = clampInt(cy + d.dy * 10, 0, mh - 1);
      const bx = clampInt(cx - d.dx * 10, 0, mw - 1);
      const by = clampInt(cy - d.dy * 10, 0, mh - 1);
      const fIdx = fy * mw + fx;
      const bIdx = by * mw + bx;
      if (voidMask[fIdx] === 1) continue;
      // Aponta a boca para o lado mais baixo/aberto (evita encosta alta ou leito do rio se houver melhor)
      const score = (baseMicroH[bIdx] - baseMicroH[fIdx]) - (wadiMask[fIdx] === 1 ? 6 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = d;
      }
    }
    return best;
  }

  // Terraplenagem suave sob cada construção para que colinas orgânicas nunca deixem casas flutuando
  // e para embutir a mina (st === 12) na rocha do terreno
  function levelPadForStruct(simWorld, gx, gy) {
    if (!simWorld || !simWorld.struct) return null;
    const size = simWorld.size;
    if (gx < 0 || gy < 0 || gx >= size || gy >= size) return null;
    const i = gy * size + gx;
    const st = (simWorld.struct[i] || 0) & 15;
    if (!isPadStruct(st)) return null;

    const baseMx = gx * CELL_SUB;
    const baseMy = gy * CELL_SUB;
    const cx = baseMx + CELL_SUB * 0.5;
    const cy = baseMy + CELL_SUB * 0.5;

    if (st === 12) {
      const dir = quarryFacingDir(gx, gy);
      const frontMx = clampInt(Math.round(cx + dir.dx * 5), 0, mw - 1);
      const frontMy = clampInt(Math.round(cy + dir.dy * 5), 0, mh - 1);
      const frontH = voidMask[frontMy * mw + frontMx] ? 10 : baseMicroH[frontMy * mw + frontMx];
      const padZ = clampInt(frontH, 8, TERRAIN_Z_MAX - 8);
      const rx0 = Math.max(0, Math.floor(cx - 13));
      const ry0 = Math.max(0, Math.floor(cy - 13));
      const rx1 = Math.min(mw - 1, Math.ceil(cx + 13));
      const ry1 = Math.min(mh - 1, Math.ceil(cy + 13));

      for (let my = ry0; my <= ry1; my++) {
        const rowOff = my * mw;
        for (let mx = rx0; mx <= rx1; mx++) {
          const mIdx = rowOff + mx;
          if (voidMask[mIdx] === 1 || wadiMask[mIdx] === 1 || waterDepth[mIdx] > 0) continue;
          const dx = mx + 0.5 - cx;
          const dy = my + 0.5 - cy;
          const r = Math.hypot(dx, dy);
          if (r > 13.0) continue;
          const dot = (dx * dir.dx + dy * dir.dy);
          if (dot >= 1.5 && r <= 9.5) {
            // Patamar limpo na boca da caverna e saída dos trilhos
            hmap[mIdx] = padZ;
            cliffMask[mIdx] = 0;
          } else if (dot < 2.0 && r <= 12.0) {
            // Encosta de pedra abraçando as costas e laterais da mina
            const k = Math.max(0, 1 - r / 12.0);
            const backBias = clamp01((2.0 - dot) / 7.5);
            const rockTop = clampInt(Math.round(padZ + (13 * k + 3) * backBias), padZ, TERRAIN_Z_MAX - 2);
            if (rockTop > hmap[mIdx]) hmap[mIdx] = rockTop;
            if (rockTop >= padZ + 3) {
              matMap[mIdx] = MAT_STONE;
              noGrassMask[mIdx] = 1;
            }
          }
        }
      }
      return { mx0: rx0, my0: ry0, mx1: rx1, my1: ry1, padZ };
    }

    let sum = 0;
    let cnt = 0;
    for (let dy = 0; dy < CELL_SUB; dy++) {
      const my = baseMy + dy;
      if (my < 0 || my >= mh) continue;
      for (let dx = 0; dx < CELL_SUB; dx++) {
        const mx = baseMx + dx;
        if (mx < 0 || mx >= mw) continue;
        const mIdx = my * mw + mx;
        if (voidMask[mIdx] === 1) continue;
        sum += baseMicroH[mIdx];
        cnt++;
      }
    }
    const padZ = clampInt(cnt > 0 ? Math.round(sum / cnt) : 10, 8, TERRAIN_Z_MAX - 2);
    const innerR = st === 14 ? 13.0 : (st === 4 ? 10.0 : 7.5);
    const outerR = innerR + 4.5;
    const mx0 = Math.max(0, Math.floor(cx - outerR));
    const my0 = Math.max(0, Math.floor(cy - outerR));
    const mx1 = Math.min(mw - 1, Math.ceil(cx + outerR));
    const my1 = Math.min(mh - 1, Math.ceil(cy + outerR));

    for (let my = my0; my <= my1; my++) {
      const rowOff = my * mw;
      for (let mx = mx0; mx <= mx1; mx++) {
        const mIdx = rowOff + mx;
        if (voidMask[mIdx] === 1 || wadiMask[mIdx] === 1 || waterDepth[mIdx] > 0 || baseMicroCliff[mIdx] === 1) continue;
        const r = Math.hypot(mx + 0.5 - cx, my + 0.5 - cy);
        if (r <= innerR) {
          hmap[mIdx] = padZ;
          cliffMask[mIdx] = 0;
        } else if (r <= outerR) {
          const u = (r - innerR) / (outerR - innerR);
          const s = u * u * (3 - 2 * u);
          hmap[mIdx] = clampInt(Math.round(padZ * (1 - s) + hmap[mIdx] * s), 8, TERRAIN_Z_MAX - 2);
          cliffMask[mIdx] = 0;
        }
      }
    }

    const entry = managedProps.get(i);
    if (entry && entry.items) {
      for (let k = 0; k < entry.items.length; k++) {
        const it = entry.items[k];
        if (it) it.wz = (typeof getHeightAt === 'function' ? getHeightAt(it.wx, it.wy) : null) ?? padZ;
      }
    }
    return { mx0, my0, mx1, my1, padZ };
  }

  function levelAllBuildingPads(simWorld) {
    if (!simWorld || !simWorld.struct) return;
    const size = simWorld.size;
    for (let gy = 0; gy < size; gy++) {
      for (let gx = 0; gx < size; gx++) {
        if (isPadStruct(simWorld.struct[gy * size + gx])) {
          levelPadForStruct(simWorld, gx, gy);
        }
      }
    }
  }

  function trodAxisDist(dx, dy, mx, my, conn) {
    const c = conn || { n: true, s: true, w: true, e: true };
    const lx = dx - 1.5;
    const ly = dy - 1.5;
    // Meandro contínuo em coordenadas de mundo (mx, my) para evitar trilhas em linha reta rígida
    const shiftY = Math.sin(mx * 0.24 + 0.7) * 0.58 + Math.cos(mx * 0.11 - 0.4) * 0.36;
    const shiftX = Math.sin(my * 0.24 - 0.5) * 0.58 + Math.cos(my * 0.11 + 0.9) * 0.36;

    // Distância ao miolo arredondado (suaviza curvas em L e pontas)
    let d = Math.hypot(lx - shiftX * 0.35, ly - shiftY * 0.35);

    // Braços conectados N/S/L/O seguindo o meandro contínuo
    if (c.w && lx <= 0.25) d = Math.min(d, Math.abs(ly - shiftY * 0.85));
    if (c.e && lx >= -0.25) d = Math.min(d, Math.abs(ly - shiftY * 0.85));
    if (c.n && ly <= 0.25) d = Math.min(d, Math.abs(lx - shiftX * 0.85));
    if (c.s && ly >= -0.25) d = Math.min(d, Math.abs(lx - shiftX * 0.85));

    // Preenchimento orgânico da curva interna quando 2 lados adjacentes conectam
    if ((c.n && c.w && lx <= 0 && ly <= 0) ||
        (c.n && c.e && lx >= 0 && ly <= 0) ||
        (c.s && c.w && lx <= 0 && ly >= 0) ||
        (c.s && c.e && lx >= 0 && ly >= 0)) {
      d = Math.min(d, Math.hypot(lx, ly) * 0.72);
    }
    return d;
  }

  // Auto-tiling conectado e orgânico pelos 4 vizinhos (N/S/L/O) para pisoteio e rua sugerida
  function isTrodCell(wearSt, dx, dy, mx, my, conn = null) {
    const h = hash2i(mx + 4241, my + 1777);
    const d = trodAxisDist(dx, dy, mx, my, conn);
    const wVar = Math.sin(mx * 0.31 + my * 0.27) * 0.24 + (h - 0.5) * 0.36;
    if (wearSt >= 4) return d <= 1.72 + wVar;
    if (wearSt === 3) return d <= 1.38 + wVar;
    if (wearSt === 2) return d <= 1.02 + wVar;
    return d <= 0.88 + wVar && h < 0.62;
  }

  function isSuggestedCell(dx, dy, mx, my, conn = null) {
    const d = trodAxisDist(dx, dy, mx, my, conn);
    return d <= 0.72 && (((mx + my) & 1) === 0);
  }

  function removeManagedProp(key) {
    const entry = managedProps.get(key);
    if (!entry) return;
    managedProps.delete(key);
    const items = entry.items;
    for (let k = 0; k < items.length; k++) {
      const item = items[k];
      const pi = props.indexOf(item);
      if (pi >= 0) props.splice(pi, 1);
      const fi = foliageProps.indexOf(item);
      if (fi >= 0) foliageProps.splice(fi, 1);
      if (item.solidCollider) {
        const sci = propColliders.indexOf(item.solidCollider);
        if (sci >= 0) propColliders.splice(sci, 1);
      }
      if (item.platCollider) {
        const pci = platformColliders.indexOf(item.platCollider);
        if (pci >= 0) platformColliders.splice(pci, 1);
      }
    }
    invalidateShelter();
  }

  function spawnManaged(key, gx, gy, specs) {
    if (!specs || !specs.length) return;
    const { wx, wy } = simCellToWorld(gx, gy);
    const items = [];
    for (let k = 0; k < specs.length; k++) {
      const spec = specs[k];
      const before = props.length;
      addProp(spec.modelKey, wx + (spec.ox || 0), wy + (spec.oy || 0), {
        allowOnPath: true,
        allowInWater: false,
        scale: spec.scale,
        angle: spec.angle
      });
      const item = props.length > before ? props[props.length - 1] : null;
      if (item) {
        // árvore seca não é folhagem, mas tem copa alta: a engine faz o fade dela também
        if (spec.modelKey === 'dead_tree') item.canopy = true;
        if (!spec.harvestKind) {
          item.destr = null;
        } else {
          const dMeta = DESTRUCTIBLE_META[spec.modelKey] || {
            mode: 'chop',
            hp: 2,
            zCut: 8,
            drops: 2,
            dropKey: 'wood_log',
            bestTool: 'tool_axe',
            colors: ['#2D6A4F', '#6B4226']
          };
          const hp = spec.hp || dMeta.hp || 2;
          const drops = spec.drops !== undefined ? spec.drops : (dMeta.drops ?? 0);
          const dropKey = drops > 0 ? (spec.dropKey !== undefined ? spec.dropKey : dMeta.dropKey) : undefined;
          item.destr = { ...dMeta, maxHp: hp, hp, drops, dropKey, hitFlash: 0, chopped: false };
          if (!dropKey) delete item.destr.dropKey;
          item._dewkeeperHarvest = { kind: spec.harvestKind, gx, gy, key };
          if (spec.shatterOnCrumble) {
            item.shatterOnCrumble = true;
          }
        }
        if (spec.isFire !== undefined) {
          item.isFire = spec.isFire;
        }
        if (spec.light) {
          item.light = spec.light;
        }
        if (spec.lights) {
          item.lights = spec.lights;
        }
        if (spec.smoke) {
          item.smoke = spec.smoke;
        }
        if (spec.wzOffset) {
          item.baseZ += spec.wzOffset;
          item.topZ += spec.wzOffset;
          if (item.wz !== undefined) item.wz += spec.wzOffset;
        }
        items.push(item);
      }
    }
    if (items.length > 0) {
      managedProps.set(key, { items });
      invalidateShelter();
    }
  }

  const HOUSE_MAT_PALETTES = {
    0: [
      'rgba(0,0,0,0)',
      '#24140E', // 1: interior
      '#4F2E1A', // 2: madeira escura
      '#845230', // 3: madeira média
      '#785826', // 4: lona/palha sombra
      '#9E7634', // 5: lona/palha base
      '#C49648', // 6: lona/palha luz
      '#8F692B', // 7: cobertura sombra
      '#BC8F3D', // 8: cobertura base
      '#E2BC68', // 9: cobertura luz
      '#F59E0B', // 10: lanterna âmbar
      '#FEF08A', // 11: lanterna núcleo
      '#6B635B', // 12: pedra sombra
      '#8E8478', // 13: pedra luz
      '#3E8E3A', // 14: folhagem
      '#FAF0DF'  // 15: listra creme / tapete
    ],
    1: [
      'rgba(0,0,0,0)',
      '#24140E', '#4D2E1D', '#7A4E2E',
      '#8F683A', '#B58952', '#D8AE76', // parede adobe/caniço
      '#9E7324', '#CCA033', '#F0C754', // telhado palha dourada
      '#F59E0B', '#FEF08A',
      '#6B635B', '#8E8478',
      '#3E8E3A', '#F43F5E'             // florzinha coral
    ],
    2: [
      'rgba(0,0,0,0)',
      '#24140E', '#472614', '#7A4829',
      '#824E2D', '#A86B43', '#CC8E63', // parede madeira cedro
      '#8F3222', '#BE4A34', '#DE735B', // telhado terracota
      '#F59E0B', '#FEF08A',
      '#6B635B', '#8E8478',
      '#3E8E3A', '#FAF0DF'             // reboco enxaimel / listra creme
    ],
    3: [
      'rgba(0,0,0,0)',
      '#24140E', '#4D2E1D', '#7D5132',
      '#C7AE8B', '#E5D3B6', '#F7ECDA', // parede reboco oásis creme
      '#1E6B7B', '#2F8FA3', '#5CB4C4', // telhado turquesa oásis
      '#F59E0B', '#FEF08A',
      '#7C746B', '#A89F94',
      '#3E8E3A', '#FAF0DF'             // listra creme / flor
    ],
    4: [
      'rgba(0,0,0,0)',
      '#1E1916', '#473021', '#754C30',
      '#7A7269', '#A39A8F', '#C9C1B6', // alvenaria calcário claro
      '#3B526B', '#557291', '#7C9AB8', // telhado ardósia-azul
      '#F59E0B', '#FEF08A',
      '#5E5852', '#8E8478',
      '#3E8E3A', '#FAF0DF'             // detalhe creme / ouro
    ]
  };

  function resolveHouseSpec(level, vIdx, overrideOpts = null) {
    const lv = Math.max(0, Math.min(4, Math.floor(Number(level) || 0)));
    const idx = Math.abs(Math.floor(Number(vIdx) || 0));
    let spec;
    if (lv === 0) {
      const styles = ['plain', 'striped', 'bell', 'bicolor'];
      spec = { level: 0, plan: 'tent', wallStyle: styles[idx % styles.length], roof: 'cone', entry: 'flap', extra: 'poles' };
    } else if (lv === 1) {
      const round = (idx % 2 === 0);
      spec = {
        level: 1,
        plan: round ? 'round' : 'square',
        wallStyle: round ? 'adobe' : 'reed',
        roof: round ? 'thatch_dome' : ((idx >> 1) % 2 === 0 ? 'gable' : 'hip'),
        entry: ((idx >> 2) % 2 === 0) ? 'steps' : 'porch',
        extra: ((idx >> 1) % 2 === 0) ? 'flowerbox' : 'woodpile'
      };
    } else if (lv === 2) {
      const plans = ['square', 'wide'];
      const walls = ['plank', 'timber', 'plank'];
      const roofs = ['gable', 'hip'];
      const entries = ['porch', 'awning'];
      spec = {
        level: 2,
        plan: plans[idx % 2],
        wallStyle: walls[idx % 3],
        roof: roofs[(idx >> 1) % 2],
        entry: entries[(idx >> 2) % 2],
        extra: (idx % 2 === 0) ? 'chimney_flower' : 'chimney_wood'
      };
    } else if (lv === 3) {
      const plans = ['wide', 'L'];
      const roofs = ['hip', 'gable', 'parapet'];
      const entries = ['arch_porch', 'awning'];
      spec = {
        level: 3,
        plan: plans[idx % 2],
        wallStyle: 'plaster',
        roof: roofs[(idx >> 1) % 3],
        entry: entries[(idx >> 2) % 2],
        extra: 'lantern_flower'
      };
    } else {
      const plans = ['L', 'loft'];
      const roofs = ['hip', 'gable', 'parapet'];
      const entries = ['arch_porch', 'balcony'];
      spec = {
        level: 4,
        plan: plans[idx % 2],
        wallStyle: 'stone',
        roof: roofs[(idx >> 1) % 3],
        entry: entries[(idx >> 2) % 2],
        extra: 'chimney_lantern'
      };
    }
    if (overrideOpts && typeof overrideOpts === 'object') {
      Object.assign(spec, overrideOpts);
    }
    return spec;
  }

  function buildModularHouseRaw(level, vIdx = 0, overrideOpts = null) {
    const spec = resolveHouseSpec(level, vIdx, overrideOpts);
    const lv = spec.level;
    const pal = HOUSE_MAT_PALETTES[lv] || HOUSE_MAT_PALETTES[1];

    if (lv === 0) {
      const w = 44, h = 44, count = 34;
      const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
      const cx = (w - 1) * 0.5, cy = (h - 1) * 0.5;
      const isBell = spec.wallStyle === 'bell';
      const isStriped = spec.wallStyle === 'striped';
      const isBicolor = spec.wallStyle === 'bicolor';

      for (let z = 0; z < count; z++) {
        const sl = vol[z];
        const t = Math.min(1, z / 27);
        const flare = isBell ? Math.pow(Math.max(0, 1 - t * 2.5), 2) * 2.2 : 0;
        const outerR = z <= 27 ? Math.max(1.4, 13.8 * (1 - t * 0.88) + flare) : 0;
        const innerR = Math.max(0, outerR - 2.4);

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dx = x - cx, dy = y - cy;
            const r = Math.hypot(dx, dy);
            const adx = Math.abs(dx);
            const idx = y * w + x;
            // Base de pedrinhas ao redor do pé da tenda
            if (z === 0 && r <= 14.8 && r >= 12.2 && ((Math.floor(Math.atan2(dy, dx) * 6) & 1) === 0)) {
              sl[idx] = (dx + dy > 0) ? 13 : 12;
              continue;
            }
            if (z <= 1 && r < 11.2) {
              sl[idx] = (r < 6.0) ? 15 : 1; // tapetinho acolhedor na entrada
              continue;
            }
            if (z > 27) continue;
            if (r > outerR || r < innerR) continue;
            // Abertura frontal (+y) em arco triangular
            if (dy > 2 && adx <= Math.max(0, 4.6 * (1 - z / 18)) && z <= 16) continue;

            const ang = Math.atan2(dy, dx);
            const pole = (Math.abs(Math.sin(ang * 3)) > 0.94 && r >= outerR - 1.3);
            if (pole) {
              sl[idx] = (dx + dy > 0) ? 3 : 2;
            } else if (z <= 2) {
              sl[idx] = 4; // borda inferior sombreada
            } else if (isStriped && (Math.floor((ang + Math.PI) * 3.0) & 1) === 0 && z < 23) {
              sl[idx] = (dx + dy > 0) ? 15 : 9;
            } else if (isBicolor && z >= 18) {
              sl[idx] = (dx + dy > 0) ? 15 : 9;
            } else {
              const light = (dx + dy) * 0.08 + t * 0.25;
              sl[idx] = light > 0.42 ? 9 : (light < -0.35 ? 7 : 8);
            }
          }
        }
      }
      // Estacas cruzadas saindo no topo (z = 26..32) + abas laterais na porta + lanterninha
      for (let z = 25; z <= 32; z++) {
        const dz = z - 25;
        for (let k = 0; k < 3; k++) {
          const ang = (k * Math.PI) / 3 + 0.3;
          const px = Math.round(cx + Math.cos(ang) * (1.2 + dz * 0.25));
          const py = Math.round(cy + Math.sin(ang) * (1.2 + dz * 0.25));
          if (px >= 0 && px < w && py >= 0 && py < h) vol[z][py * w + px] = (z >= 30) ? 3 : 2;
        }
      }
      for (let z = 2; z <= 14; z++) {
        const openX = 4.6 * (1 - z / 18) + 0.6;
        for (const sx of [-1, 1]) {
          const fx = Math.round(cx + sx * openX);
          const fy = Math.round(cy + Math.sqrt(Math.max(0, 12.2 * 12.2 - openX * openX)));
          if (fx >= 0 && fx < w && fy >= 0 && fy < h) vol[z][fy * w + fx] = 15;
        }
      }
      // Lanterninha no topo da entrada
      vol[16][Math.round(cy + 10) * w + Math.round(cx)] = 10;
      vol[15][Math.round(cy + 10) * w + Math.round(cx)] = 11;
      return { vol, w, h, count, pal, halfW: 13.5, halfD: 13.5, spec };
    }

    if (spec.plan === 'round') {
      const w = 48, h = 48, count = 46;
      const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
      const cx = (w - 1) * 0.5, cy = (h - 1) * 0.5;
      const innerR = 9.8;
      const wallTop = 21;

      for (let z = 0; z <= wallTop; z++) {
        const sl = vol[z];
        const outerR = z <= 3 ? 15.0 : 13.8;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
            const idx = y * w + x;
            if (z <= 1 && r < innerR) { sl[idx] = 1; continue; }
            if (z === wallTop && r <= outerR) { sl[idx] = 4; continue; } // laje de teto fechada
            if (r < innerR || r > outerR) continue;
            if (z <= 3) {
              sl[idx] = (dx + dy > 0) ? 13 : 12;
            } else if (z >= wallTop - 1) {
              sl[idx] = 4; // AO sob o beiral
            } else if (z === 4) {
              sl[idx] = 2; // frechal base
            } else {
              sl[idx] = (dx + dy > 1.5) ? 6 : ((dx + dy < -2.0) ? 4 : 5);
            }
          }
        }
      }
      // Porta de madeira maciça recuada (+y) + batente + maçaneta
      for (let z = 2; z <= 17; z++) {
        const sl = vol[z];
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dx = x - cx, dy = y - cy;
            if (dy <= 8.5) continue;
            const adx = Math.abs(dx), r = Math.hypot(dx, dy);
            if (adx > 4.4 || r > 14.5) continue;
            const idx = y * w + x;
            if (z >= 15 || adx >= 3.2) {
              sl[idx] = (dx + dy > 0 && z > 15) ? 3 : 2;
            } else if (r <= 12.6) {
              const knob = (z === 8 || z === 9) && dx >= 1.0 && dx <= 1.9 && r >= 11.6;
              sl[idx] = knob ? 11 : 3;
            } else {
              sl[idx] = 0; // recuo frontal da porta
            }
          }
        }
      }
      // Janelas laterais (±x) com peitoril e vidro quente
      for (let z = 9; z <= 15; z++) {
        const sl = vol[z];
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dx = x - cx, dy = y - cy;
            const adx = Math.abs(dx), ady = Math.abs(dy);
            if (adx < 8.5 || ady > 2.8) continue;
            const r = Math.hypot(dx, dy), idx = y * w + x;
            if (z === 9 && r >= 11.0 && r <= 14.8) { sl[idx] = 3; continue; }
            if (z >= 10 && r >= 11.0 && r <= 14.0) {
              if (z === 10 || z === 15 || ady >= 2.0) sl[idx] = 2;
              else if (r > 13.0) sl[idx] = 0;
              else if (z === 12 || ady < 0.55) sl[idx] = 2;
              else sl[idx] = (z === 13 && ady <= 1.2) ? 11 : 10;
            }
          }
        }
      }
      // Entrada ancorada em r = 14
      if (spec.entry === 'porch') {
        for (let z = 0; z <= 18; z++) {
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const dx = x - cx, dy = y - cy;
              if (dy < 13.0 || dy > 19.2 || Math.abs(dx) > 5.8) continue;
              const idx = y * w + x;
              if (z <= 1 && Math.abs(dx) <= 4.5 && dy <= 18.0) vol[z][idx] = (dx + dy > 0) ? 13 : 12;
              if (z >= 2 && z <= 16 && Math.hypot(Math.abs(dx) - 4.4, dy - 18.0) <= 0.9) vol[z][idx] = 2;
              const topZ = Math.round(20 - (dy - 13.0) * 0.65);
              if (z >= topZ - 2 && z <= topZ && Math.hypot(dx, dy) > 13.5) {
                vol[z][idx] = (z === topZ - 2) ? 2 : ((dx + dy > 0) ? 9 : 8);
              }
            }
          }
        }
      } else {
        for (let z = 0; z <= 1; z++) {
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const dx = x - cx, dy = y - cy;
              if (dy >= 13.5 && dy <= 17.5 && Math.abs(dx) <= 4.6) {
                vol[z][y * w + x] = (dx + dy > 0) ? 13 : 12;
              }
            }
          }
        }
      }
      // Telhado abaulado de palha em 3 camadas (z = 20..44)
      for (let z = 20; z < count; z++) {
        const sl = vol[z];
        const t = Math.min(1, (z - 20) / 22);
        const tierPhase = (z - 20) % 7;
        const flare = Math.pow(Math.max(0, 1 - t * 3.0), 2) * 2.2 + (z <= 39 && tierPhase === 0 ? 1.0 : 0);
        const baseR = 3.2 + 14.2 * Math.pow(Math.max(0, 1 - t), 0.68) + flare;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy), idx = y * w + x;
            if (z <= 21 && r < 13.8) continue;
            if (z >= 42 && r >= 1.8 && r <= 3.0) { sl[idx] = (dx + dy > 0) ? 3 : 2; continue; }
            if (z >= 42) continue;
            const ang = Math.atan2(dy, dx);
            const effR = baseR + 0.5 * Math.sin(ang * 12 + Math.floor((z - 20) / 7) * 1.4) * (1 - t * 0.5);
            if (r > effR) continue;
            if (z <= 21 && r > 14.6) sl[idx] = 7;
            else if (z <= 39 && tierPhase === 6) sl[idx] = 7;
            else {
              const light = (dx + dy) / Math.max(4, r) + (z >= 36 ? 0.3 : 0);
              sl[idx] = light > 0.35 ? 9 : (light < -0.4 ? 7 : 8);
            }
          }
        }
      }
      return { vol, w, h, count, pal, halfW: 14.5, halfD: 14.5, spec };
    }

    // Plantas retangulares e multi-ala (square, wide, L, loft)
    const sizeByLv = {
      1: { w: 48, h: 48, count: 46, wallTop: 21, doorH: 15 },
      2: { w: 52, h: 52, count: 50, wallTop: 23, doorH: 16 },
      3: { w: 54, h: 54, count: 52, wallTop: 24, doorH: 17 },
      4: { w: 56, h: 56, count: 56, wallTop: 25, doorH: 17 }
    }[lv];
    const { w, h, count } = sizeByLv;
    const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
    const cx = (w - 1) * 0.5, cy = (h - 1) * 0.5;

    let wings;
    if (spec.plan === 'square') {
      const hs = lv === 1 ? 11.5 : 13.0;
      wings = [{ x0: -hs, x1: hs, y0: -hs + 1, y1: hs - 1, wallTop: sizeByLv.wallTop, isMain: true }];
    } else if (spec.plan === 'wide') {
      const hw = lv >= 3 ? 16.0 : 15.0;
      wings = [{ x0: -hw, x1: hw, y0: -11.5, y1: 11.5, wallTop: sizeByLv.wallTop, isMain: true }];
    } else if (spec.plan === 'L') {
      const wt = sizeByLv.wallTop;
      wings = [
        { x0: -15.5, x1: 10.5, y0: -10.5, y1: 11.5, wallTop: wt, isMain: true },
        { x0: 1.5, x1: 16.5, y0: -12.5, y1: 2.5, wallTop: wt, isMain: false }
      ];
    } else {
      // 'loft': corpo principal + 2º piso recuado com teto próprio
      wings = [
        { x0: -15.5, x1: 15.5, y0: -11.5, y1: 11.5, wallTop: 23, isMain: true },
        { x0: -14.5, x1: 0.5, y0: -11.0, y1: 1.5, wallTop: 36, isMain: false }
      ];
    }
    const main = wings[0];
    const doorX = Math.round((main.x0 + main.x1) * 0.5);
    const doorHalfW = spec.entry === 'arch_porch' ? 3.5 : 3.2;
    const doorH = sizeByLv.doorH;

    const inWing = (wg, dx, dy, pad = 0) => (
      dx >= wg.x0 - pad && dx <= wg.x1 + pad && dy >= wg.y0 - pad && dy <= wg.y1 + pad
    );
    const maxWallTopAt = (dx, dy, pad = 0) => {
      let wt = -1;
      for (let i = 0; i < wings.length; i++) {
        if (inWing(wings[i], dx, dy, pad) && wings[i].wallTop > wt) wt = wings[i].wallTop;
      }
      return wt;
    };
    const isCornerOfAny = (dx, dy) => {
      for (let i = 0; i < wings.length; i++) {
        const wg = wings[i];
        if (!inWing(wg, dx, dy, 0)) continue;
        if ((dx <= wg.x0 + 1.6 || dx >= wg.x1 - 1.6) && (dy <= wg.y0 + 1.6 || dy >= wg.y1 - 1.6)) return true;
      }
      return false;
    };
    const roofOv = spec.roof === 'parapet' ? 0.5 : 2.5;
    const roofPitch = 0.90;
    const maxRoofH = spec.roof === 'parapet' ? 5 : 14;
    const roofProfile = (wg, dx, dy) => {
      if (!inWing(wg, dx, dy, roofOv)) return -1;
      if (spec.roof === 'parapet') return 4.5;
      const sx = wg.x1 - wg.x0, sy = wg.y1 - wg.y0;
      const alongX = sx >= sy;
      const hs = (alongX ? sy : sx) * 0.5;
      const d = alongX ? Math.abs(dy - (wg.y0 + wg.y1) * 0.5) : Math.abs(dx - (wg.x0 + wg.x1) * 0.5);
      const e = alongX ? Math.min(dx - wg.x0, wg.x1 - dx) : Math.min(dy - wg.y0, wg.y1 - dy);
      const k = hs + roofOv - d;
      if (k < 0) return -1;
      const raw = spec.roof === 'hip' ? roofPitch * Math.max(0, Math.min(k, e + roofOv)) : roofPitch * k;
      return Math.min(maxRoofH, raw);
    };
    const roofTopAt = (dx, dy) => {
      let top = -1;
      for (let i = 0; i < wings.length; i++) {
        const r = roofProfile(wings[i], dx, dy);
        if (r >= 0) {
          const rz = Math.round(wings[i].wallTop + r);
          if (rz > top) top = rz;
        }
      }
      return top;
    };

    const wallColorAt = (dx, dy, z, wt) => {
      if (z <= 3) return (Math.floor((dx + dy) / 2) & 1) === 0 ? 13 : 12;
      if (z >= wt - 1) return 4; // AO sob o beiral
      if (isCornerOfAny(dx, dy)) return 2;
      if (spec.wallStyle === 'timber') {
        if (z === 4 || z % 10 === 0) return 2;
        return 15; // painéis creme entre vigas escuras
      }
      if (spec.wallStyle === 'stone') {
        if (z % 4 === 0) return 4;
        return (dx + dy > 0) ? 6 : 5;
      }
      if (spec.wallStyle === 'plank' || spec.wallStyle === 'reed') {
        if (z % 4 === 0) return 2;
        return (dx + dy > 0) ? 6 : 5;
      }
      // plaster liso
      return (dx + dy > 2) ? 6 : ((dx + dy < -3) ? 4 : 5);
    };

    const roofColorAt = (dx, dy, dz, z) => {
      if (spec.roof === 'parapet') return (dx + dy > 0) ? 9 : 7;
      const rib = (Math.floor((dx + 24) / 3) & 1) === 0;
      return (dx + dy > 0) ? (rib ? 9 : 8) : ((dz % 3 === 0) ? 7 : 8);
    };

    // 1. Paredes espessas (3 voxels), lajes fechadas e telhados encaixados por ala
    const maxPossibleZ = Math.min(count - 1, (wings[1]?.wallTop || sizeByLv.wallTop) + maxRoofH + 2);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx, dy = y - cy;
        const wt = maxWallTopAt(dx, dy, 0);
        const wtPlinth = maxWallTopAt(dx, dy, 0.8);
        const inner = maxWallTopAt(dx, dy, -3.0) > 0;
        const rt = roofTopAt(dx, dy);

        for (let z = 0; z <= maxPossibleZ; z++) {
          let c = 0;
          if (z <= 3 && wtPlinth > 0) {
            if (z <= 1 && inner) c = 1;
            else if (!inner) c = (Math.floor((dx + dy) / 2) & 1) === 0 ? 13 : 12;
          } else if (wt > 0 && z <= wt) {
            if (z === wt) c = 4; // laje fechada
            else if (!inner) c = wallColorAt(dx, dy, z, wt);
          }

          if (rt >= 0 && z <= rt) {
            if (spec.roof === 'parapet') {
              const onRim = maxWallTopAt(dx, dy, 0.5) > 0 && maxWallTopAt(dx, dy, -1.6) < 0;
              const isEaveBeam = wt > 0 && z === wt && (Math.abs(dx) % 5 < 1.1 || Math.abs(dy) % 5 < 1.1);
              if (wt > 0 && z === wt) c = 8;
              else if (wt < 0 && z === maxWallTopAt(dx, dy, 2.0) && ((Math.abs(Math.round(dx)) % 5 === 0) || (Math.abs(Math.round(dy)) % 5 === 0))) c = 2; // vigas saindo da parede
              else if (onRim && z > wt) {
                const crenel = (z >= rt - 1) && (((Math.floor((dx + 24) / 2) + Math.floor((dy + 24) / 2)) % 3) === 0);
                if (!crenel) c = roofColorAt(dx, dy, z - wt, z);
              } else if (isEaveBeam) c = 2;
            } else {
              // Telhado com espessura sólida de 2.5 voxels e caibros no beiral
              const aboveAnyWall = wt > 0 && z >= wt;
              const isEave = wt < 0 && z >= rt - 2 && rt >= sizeByLv.wallTop;
              if (aboveAnyWall || isEave) {
                if (z >= rt - 2 || aboveAnyWall) {
                  const dz = wt > 0 ? z - wt : 0;
                  if (dz === 0 && wt < 0 && (Math.abs(Math.round(dy)) % 4 === 0 || Math.abs(Math.round(dx)) % 4 === 0)) {
                    c = 2; // caibros no beiral
                  } else {
                    c = roofColorAt(dx, dy, dz, z);
                  }
                }
              }
            }
          }
          if (c > 0) vol[z][y * w + x] = c;
        }
      }
    }

    // 2. Porta frontal de madeira maciça recuada 1 voxel (+y de main)
    for (let z = 2; z <= doorH; z++) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx, dy = y - cy;
          if (dy < main.y1 - 3.2 || dy > main.y1 + 0.2) continue;
          const adx = Math.abs(dx - doorX);
          if (adx > doorHalfW) continue;
          const idx = y * w + x;
          if (spec.entry === 'arch_porch' && z >= doorH - 3 && adx > (doorHalfW - (z - (doorH - 3)) * 0.7)) {
            vol[z][idx] = 2;
          } else if (adx >= doorHalfW - 0.9 || z >= doorH - 1) {
            vol[z][idx] = 2;
          } else if (dy <= main.y1 - 1.2) {
            const knob = (z === 8 || z === 9) && dx >= doorX + 1.0 && dx <= doorX + 1.8 && dy >= main.y1 - 2.1;
            vol[z][idx] = knob ? 11 : 3;
          } else {
            vol[z][idx] = 0;
          }
        }
      }
    }

    // 3. Janelas na fachada frontal (+y) e nas laterais (±x) + floreiras opcionais
    const carveWindow = (wxCenter, wyWall, axis, hasFlowerbox) => {
      for (let z = 8; z <= 14; z++) {
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dx = x - cx, dy = y - cy;
            const idx = y * w + x;
            if (axis === 'front') {
              const adx = Math.abs(dx - wxCenter);
              if (adx > 2.4 || dy < wyWall - 3.0 || dy > wyWall + 1.1) continue;
              if (z === 8) { if (dy >= wyWall - 1.5) vol[z][idx] = 3; continue; }
              if (dy > wyWall + 0.1) continue;
              if (z === 9 || z === 14 || adx >= 1.6) vol[z][idx] = 2;
              else if (dy > wyWall - 0.9) vol[z][idx] = 0;
              else if (z === 11 || adx < 0.45) vol[z][idx] = 2;
              else vol[z][idx] = (z === 12 && adx <= 0.9) ? 11 : 10;
            } else {
              const ady = Math.abs(dy - wyWall);
              const sideSign = wxCenter < 0 ? -1 : 1;
              const distOut = (dx - wxCenter) * sideSign;
              if (ady > 2.4 || distOut < -3.0 || distOut > 1.1) continue;
              if (z === 8) { if (distOut >= -1.5) vol[z][idx] = 3; continue; }
              if (distOut > 0.1) continue;
              if (z === 9 || z === 14 || ady >= 1.6) vol[z][idx] = 2;
              else if (distOut > -0.9) vol[z][idx] = 0;
              else if (z === 11 || ady < 0.45) vol[z][idx] = 2;
              else vol[z][idx] = (z === 12 && ady <= 0.9) ? 11 : 10;
            }
          }
        }
      }
      if (hasFlowerbox) {
        for (let z = 7; z <= 9; z++) {
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const dx = x - cx, dy = y - cy;
              if (axis === 'front') {
                if (Math.abs(dx - wxCenter) <= 2.1 && dy >= wyWall + 0.2 && dy <= wyWall + 1.6) {
                  vol[z][y * w + x] = z === 7 ? 2 : (z === 9 && Math.abs(dx - wxCenter) <= 1.2 ? 15 : 14);
                }
              } else {
                const sideSign = wxCenter < 0 ? -1 : 1;
                const distOut = (dx - wxCenter) * sideSign;
                if (Math.abs(dy - wyWall) <= 2.1 && distOut >= 0.2 && distOut <= 1.6) {
                  vol[z][y * w + x] = z === 7 ? 2 : (z === 9 && Math.abs(dy - wyWall) <= 1.2 ? 15 : 14);
                }
              }
            }
          }
        }
      }
    };

    const hasFlowers = String(spec.extra).includes('flower');
    const frontSpan = main.x1 - main.x0;
    if (frontSpan >= 25) {
      if (doorX - 8.2 >= main.x0 + 3.0) carveWindow(doorX - 8.2, main.y1, 'front', hasFlowers);
      if (doorX + 8.2 <= main.x1 - 3.0) carveWindow(doorX + 8.2, main.y1, 'front', hasFlowers);
    }
    const sideWinY = Math.round((main.y0 + main.y1) * 0.5);
    carveWindow(main.x0, sideWinY, 'side', false);
    if (spec.plan !== 'L') {
      carveWindow(main.x1, sideWinY, 'side', hasFlowers);
    } else if (wings[1]) {
      carveWindow(wings[1].x1, Math.round((wings[1].y0 + wings[1].y1) * 0.5), 'side', hasFlowers);
    }

    // 4. Entradas ancoradas em main.y1
    const yFront = main.y1;
    if (spec.entry === 'steps') {
      for (let z = 0; z <= 1; z++) {
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dx = x - cx, dy = y - cy;
            if (dy > yFront && dy <= yFront + 3.5 && Math.abs(dx - doorX) <= 4.4) {
              vol[z][y * w + x] = (dx + dy > 0) ? 13 : 12;
            }
          }
        }
      }
    } else if (spec.entry === 'porch' || spec.entry === 'arch_porch' || spec.entry === 'balcony') {
      const porchD = 5.4;
      const porchW = 5.2;
      for (let z = 0; z <= doorH + 3; z++) {
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dx = x - cx, dy = y - cy;
            if (dy <= yFront || dy > yFront + porchD + 0.5 || Math.abs(dx - doorX) > porchW + 0.5) continue;
            const idx = y * w + x;
            if (z <= 1 && dy <= yFront + porchD) {
              vol[z][idx] = (dx + dy > 0) ? 13 : 12;
            } else if (z >= 2 && z <= doorH + 1 && Math.abs(Math.abs(dx - doorX) - 4.2) <= 0.7 && dy >= yFront + porchD - 1.4) {
              vol[z][idx] = 2;
            } else {
              const tAw = (dy - yFront) / porchD;
              const topZ = Math.round((doorH + 3) - 3.0 * tAw);
              if (z >= topZ - 1 && z <= topZ) {
                vol[z][idx] = (z === topZ - 1) ? 2 : ((dx + dy > 0) ? 9 : 8);
              }
            }
          }
        }
      }
      // Sacada no 2º piso quando for 'loft' + 'balcony'
      if (spec.plan === 'loft' && spec.entry === 'balcony' && wings[1]) {
        const bz = wings[0].wallTop;
        const bx0 = wings[1].x0 + 1, bx1 = wings[1].x1 - 1;
        const by0 = wings[1].y1, by1 = main.y1 - 0.5;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dx = x - cx, dy = y - cy;
            if (dx < bx0 || dx > bx1 || dy < by0 || dy > by1) continue;
            const rail = dy >= by1 - 1.1 || dx <= bx0 + 1.1 || dx >= bx1 - 1.1;
            if (rail) {
              for (let z = bz + 1; z <= bz + 5; z++) {
                if (z < count && (z === bz + 5 || (Math.round(dx) % 2 === 0 && Math.round(dy) % 2 === 0))) {
                  vol[z][y * w + x] = z === bz + 5 ? 3 : 2;
                }
              }
            }
          }
        }
      }
    } else if (spec.entry === 'awning') {
      const awD = 4.6, awW = 5.4;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx, dy = y - cy;
          if (dy <= yFront || dy > yFront + awD || Math.abs(dx - doorX) > awW) continue;
          const tAw = (dy - yFront) / awD;
          const topZ = Math.round((doorH + 2) - 2.6 * tAw);
          const stripe = (Math.floor((dx - doorX + 10) / 2) & 1) === 0;
          for (let z = topZ - 1; z <= topZ; z++) {
            if (z >= 0 && z < count) {
              vol[z][y * w + x] = (z === topZ - 1) ? 2 : (stripe ? 15 : 8);
            }
          }
        }
      }
    }

    // 5. Extras ancorados (lanterna, chaminé acima do telhado real, lenha lateral)
    if (String(spec.extra).includes('lantern')) {
      const lx = Math.round(cx + doorX + doorHalfW + 1.5);
      const ly = Math.round(cy + yFront + 1.2);
      if (lx >= 0 && lx < w && ly >= 0 && ly < h) {
        vol[14][ly * w + lx] = 2;
        vol[13][ly * w + lx] = 10;
        vol[12][ly * w + lx] = 11;
      }
    }
    if (String(spec.extra).includes('wood')) {
      for (let z = 1; z <= 4; z++) {
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dx = x - cx, dy = y - cy;
            if (dx >= main.x0 - 2.4 && dx < main.x0 && Math.abs(dy + 3) <= 3.2) {
              vol[z][y * w + x] = (z % 2 === 0) ? 2 : 3;
            }
          }
        }
      }
    }
    if (String(spec.extra).includes('chimney') && spec.roof !== 'parapet') {
      const chX = main.x0 + 5.0, chY = main.y0 + 5.0;
      const chTop = Math.min(count - 1, Math.max(sizeByLv.wallTop + 6, roofTopAt(chX, chY) + 5));
      for (let z = sizeByLv.wallTop - 2; z <= chTop; z++) {
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dx = x - cx, dy = y - cy;
            if (Math.abs(dx - chX) <= 1.8 && Math.abs(dy - chY) <= 1.8) {
              if (z === chTop && Math.abs(dx - chX) <= 0.7 && Math.abs(dy - chY) <= 0.7) continue;
              vol[z][y * w + x] = z >= chTop - 1 ? 12 : ((z % 3 === 0) ? 12 : 13);
            }
          }
        }
      }
    }

    const halfW = Math.max(Math.abs(main.x0), Math.abs(main.x1), wings[1] ? Math.abs(wings[1].x1) : 0);
    const halfD = Math.max(Math.abs(main.y0), Math.abs(main.y1), wings[1] ? Math.abs(wings[1].y0) : 0);
    return { vol, w, h, count, pal, halfW, halfD, spec };
  }

  function buildModularHouseModel(level, vIdx = 0, overrideOpts = null) {
    if (typeof buildSliceSheetFromVoxels !== 'function') return null;
    const raw = buildModularHouseRaw(level, vIdx, overrideOpts);
    const sheet = buildSliceSheetFromVoxels(raw.vol, raw.w, raw.h, raw.count, raw.pal);
    if (!sheet) return null;
    sheet.halfW = raw.halfW;
    sheet.halfD = raw.halfD;
    sheet.spec = raw.spec;
    return sheet;
  }

  const PROF_STATION_KEYS = ['smith', 'oven', 'kiln', 'mason', 'carpenter', 'lumber'];
  const PROF_STATION_PALETTES = {
    smith: [
      'rgba(0,0,0,0)',
      '#221510', // 1: interior/recuo
      '#4B2B17', '#7D4D2C', '#B47A4C', // 2..4: madeira
      '#544E4A', '#7B736C', '#A49B92', // 5..7: pedra escura / ardósia quente
      '#9C361C', '#CE4F2B', '#EB7952', // 8..10: terracota vivo
      '#F5E9D3', // 11: faixa creme
      '#282E38', '#7E8A9C', // 12..13: ferro escuro e claro
      '#F97316', '#FEF08A', // 14..15: brasa / lanterna
      '#D97706', '#CBD5E1'  // 16..17: cobre/ouro de cabo, aço brilhante
    ],
    oven: [
      'rgba(0,0,0,0)',
      '#221510',
      '#4B2B17', '#7D4D2C', '#B47A4C',
      '#C7AE8B', '#E5D3B6', '#F7ECDA', // 5..7: reboco creme aconchegante
      '#A86214', '#DC8620', '#F5B44B', // 8..10: ocre dourado
      '#F5E9D3',
      '#6B655E', '#9E968C', // 12..13: pedra base
      '#F97316', '#FEF08A',
      '#EAB308', '#DC2626'  // 16..17: pão dourado, frutas/cobertura vermelha
    ],
    kiln: [
      'rgba(0,0,0,0)',
      '#221510',
      '#4B2B17', '#7D4D2C', '#B47A4C',
      '#6A3022', '#964734', '#BE654D', // 5..7: tijolinho queimado
      '#5B281E', '#8A3E2E', '#B45B46', // 8..10: telha ferrugem/queimada
      '#F5E9D3',
      '#262322', '#4A4542', // 12..13: carvão / fuligem
      '#F97316', '#FEF08A',
      '#D9A86C', '#1C1917'  // 16..17: lenha cortada clara, carvão intenso
    ],
    mason: [
      'rgba(0,0,0,0)',
      '#221510',
      '#4B2B17', '#7D4D2C', '#B47A4C',
      '#7E7972', '#A9A39A', '#D2CCC2', // 5..7: pedra lavrada clara
      '#2E465E', '#486A8C', '#7499BF', // 8..10: azul-ardósia
      '#F5E9D3',
      '#6B655E', '#9E968C', // 12..13: pedra base / granito
      '#F97316', '#FEF08A',
      '#EAE6DF', '#4D7C0F'  // 16..17: mármore claro, musgo/detalhe
    ],
    carpenter: [
      'rgba(0,0,0,0)',
      '#221510',
      '#593319', '#8C552E', '#C4874E', // 2..4: madeira mel estrutural
      '#824E2D', '#A86B43', '#CC8E63', // 5..7: tábuas madeira mel
      '#1E5430', '#317D49', '#5BAF70', // 8..10: verde-floresta
      '#F5E9D3',
      '#282E38', '#7E8A9C', // 12..13: ferro ferramenta
      '#F97316', '#FEF08A',
      '#E5BC86', '#64748B'  // 16..17: tábua aplainada clara, aço serra
    ],
    lumber: [
      'rgba(0,0,0,0)',
      '#221510',
      '#472915', '#734627', '#A86D42', // 2..4: madeira rústica
      '#5E3A22', '#875634', '#B37B4E', // 5..7: tronco/tábua rústica
      '#6D3B1D', '#9A5830', '#C4804E', // 8..10: cedro quente
      '#F5E9D3',
      '#282E38', '#7E8A9C', // 12..13: ferro machado
      '#F97316', '#FEF08A',
      '#E6BE86', '#CBD5E1'  // 16..17: miolo de tora claro, lâmina de aço
    ]
  };

  function buildProfessionShopRaw(prof, tier = 0) {
    const pKey = PROF_STATION_PALETTES[prof] ? prof : 'smith';
    const t = Math.max(0, Math.min(2, Math.floor(Number(tier) || 0)));
    const pal = PROF_STATION_PALETTES[pKey];
    const dims = t === 0 ? { w: 26, h: 26, count: 24, halfW: 10, halfD: 10 }
      : (t === 1 ? { w: 30, h: 30, count: 28, halfW: 12, halfD: 12 }
      : { w: 42, h: 42, count: 36, halfW: 15, halfD: 15 });
    const { w, h, count, halfW, halfD } = dims;
    const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
    const cx = (w - 1) * 0.5, cy = (h - 1) * 0.5;

    const put = (x, y, z, c) => {
      const ix = Math.round(x), iy = Math.round(y), iz = Math.round(z);
      if (ix < 0 || ix >= w || iy < 0 || iy >= h || iz < 0 || iz >= count) return;
      vol[iz][iy * w + ix] = c;
    };
    const box = (x0, x1, y0, y1, z0, z1, cFn) => {
      const ix0 = Math.max(0, Math.round(x0)), ix1 = Math.min(w - 1, Math.round(x1));
      const iy0 = Math.max(0, Math.round(y0)), iy1 = Math.min(h - 1, Math.round(y1));
      const iz0 = Math.max(0, Math.round(z0)), iz1 = Math.min(count - 1, Math.round(z1));
      const isFn = typeof cFn === 'function';
      for (let z = iz0; z <= iz1; z++) {
        const sl = vol[z];
        for (let y = iy0; y <= iy1; y++) {
          for (let x = ix0; x <= ix1; x++) {
            const val = isFn ? cFn(x, y, z) : cFn;
            if (val > 0) sl[y * w + x] = val;
          }
        }
      }
    };
    const disc = (ox, oy, z0, z1, rOut, rIn, cFn) => {
      const ix0 = Math.max(0, Math.floor(ox - rOut)), ix1 = Math.min(w - 1, Math.ceil(ox + rOut));
      const iy0 = Math.max(0, Math.floor(oy - rOut)), iy1 = Math.min(h - 1, Math.ceil(oy + rOut));
      const iz0 = Math.max(0, Math.round(z0)), iz1 = Math.min(count - 1, Math.round(z1));
      const isFn = typeof cFn === 'function';
      for (let z = iz0; z <= iz1; z++) {
        const sl = vol[z];
        for (let y = iy0; y <= iy1; y++) {
          for (let x = ix0; x <= ix1; x++) {
            const d = Math.hypot(x - ox, y - oy);
            if (d <= rOut && d >= rIn) {
              const val = isFn ? cFn(x, y, z, d) : cFn;
              if (val > 0) sl[y * w + x] = val;
            }
          }
        }
      }
    };
    const ellip = (ox, oy, oz, rx, ry, rz, cFn) => {
      const ix0 = Math.max(0, Math.floor(ox - rx)), ix1 = Math.min(w - 1, Math.ceil(ox + rx));
      const iy0 = Math.max(0, Math.floor(oy - ry)), iy1 = Math.min(h - 1, Math.ceil(oy + ry));
      const iz0 = Math.max(0, Math.floor(oz - rz)), iz1 = Math.min(count - 1, Math.ceil(oz + rz));
      const isFn = typeof cFn === 'function';
      for (let z = iz0; z <= iz1; z++) {
        const sl = vol[z];
        for (let y = iy0; y <= iy1; y++) {
          for (let x = ix0; x <= ix1; x++) {
            const nx = (x - ox) / rx, ny = (y - oy) / ry, nz = (z - oz) / rz;
            if (nx * nx + ny * ny + nz * nz <= 1.0) {
              const val = isFn ? cFn(x, y, z, nx, ny, nz) : cFn;
              if (val > 0) sl[y * w + x] = val;
            }
          }
        }
      }
    };
    const tone3 = (midIdx, x, y, z, ox = cx, oy = cy, oz = 8) => {
      const l = (x - ox) * 0.45 + (y - oy) * 0.55 + (z - oz) * 0.25;
      return l > 1.3 ? midIdx + 1 : (l < -1.3 ? midIdx - 1 : midIdx);
    };
    const stripeCloth = (u, style, x, y, z) => {
      if (style === 'patched') {
        const b = ((Math.floor(u / 3) + Math.floor(y / 3)) % 3);
        return b === 0 ? 8 : (b === 1 ? 9 : 11);
      }
      const odd = (Math.floor((u + 90) / 3) & 1) === 1;
      if (style === 'plain') return tone3(9, x, y, z, cx, cy, 18);
      return odd ? 11 : (x + y > w ? 10 : 9);
    };
    const drawAwning = (x0, x1, y0, y1, zBack, zFront, style = 'stripes') => {
      for (let y = y0; y <= y1; y++) {
        const u = (y - y0) / Math.max(1, y1 - y0);
        const zTop = Math.round(zBack + (zFront - zBack) * u);
        for (let x = x0; x <= x1; x++) {
          const c = stripeCloth(x - x0, style, x, y, zTop);
          put(x, y, zTop, c);
          put(x, y, zTop - 1, c === 11 ? 9 : 8);
        }
      }
      // Sanefa ondulada frontal
      for (let x = x0; x <= x1; x++) {
        const c = stripeCloth(x - x0, style, x, y1, zFront);
        const dip = ((x - x0) % 4 < 2) ? 2 : 1;
        for (let d = 1; d <= dip; d++) put(x, y1, zFront - d, c);
      }
    };
    const drawTiedCurtains = (xL, xR, y0, y1, zBot, zTop) => {
      for (const sx of [xL, xR]) {
        for (let z = zBot; z <= zTop; z++) {
          const t = (z - zBot) / Math.max(1, zTop - zBot);
          const span = Math.round(2 + t * (y1 - y0 - 2));
          for (let y = y0; y <= y0 + span; y++) {
            put(sx, y, z, ((y - y0) % 3 === 0) ? 8 : 9);
          }
        }
        put(sx, y0 + 2, zBot + 3, 2);
      }
    };
    const drawLantern = (bx, by, bz, armDx) => {
      // Braço preso na madeira + lanterna pendurada conectada
      const ax0 = Math.min(bx, bx + armDx), ax1 = Math.max(bx, bx + armDx);
      box(ax0, ax1, by, by, bz + 2, bz + 2, 2);
      put(bx, by, bz + 1, 12);
      put(bx, by, bz, 15);
      put(bx, by, bz - 1, 14);
      put(bx, by, bz - 2, 12);
    };
    const drawSignboard = (x0, x1, yFront, zTop, iconFn) => {
      // Placa presa na viga superior (zTop) pendendo para baixo
      box(x0, x1, yFront, yFront, zTop - 4, zTop - 1, (x, _y, z) => (
        (x === x0 || x === x1 || z === zTop - 1 || z === zTop - 4) ? 2 : 4
      ));
      put(x0 + 1, yFront, zTop, 12);
      put(x1 - 1, yFront, zTop, 12);
      if (iconFn) iconFn(x0, x1, yFront + 1, zTop);
    };
    const drawGableRoof = (x0, x1, y0, y1, zBase, ridgeDir = 'x', ribStep = 3) => {
      const mid = ridgeDir === 'x' ? (y0 + y1) * 0.5 : (x0 + x1) * 0.5;
      const halfSpan = ridgeDir === 'x' ? (y1 - y0) * 0.5 : (x1 - x0) * 0.5;
      const peakH = Math.max(4, Math.round(halfSpan * 0.72));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const dist = Math.abs((ridgeDir === 'x' ? y : x) - mid);
          const zRoof = Math.min(count - 1, zBase + Math.round((1 - dist / Math.max(1, halfSpan)) * peakH));
          const isRidge = dist <= 0.65;
          if (isRidge) {
            put(x, y, zRoof, 4);
            if (zRoof - 1 >= zBase) put(x, y, zRoof - 1, 2);
          } else {
            const coord = ridgeDir === 'x' ? x : y;
            const rib = (coord % ribStep === 0);
            const lit = (x - cx) + (y - cy) > 0;
            put(x, y, zRoof, rib ? 8 : (lit ? 10 : 9));
            if (zRoof - 1 >= zBase) put(x, y, zRoof - 1, 8);
          }
        }
      }
    };
    const drawHipRoof = (x0, x1, y0, y1, zBase, peakH = 8) => {
      const mx = (x0 + x1) * 0.5, my = (y0 + y1) * 0.5;
      const hx = Math.max(1, (x1 - x0) * 0.5), hy = Math.max(1, (y1 - y0) * 0.5);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const u = Math.max(Math.abs(x - mx) / hx, Math.abs(y - my) / hy);
          const zRoof = Math.min(count - 1, zBase + Math.round((1 - u) * peakH));
          const isCap = u < 0.16;
          put(x, y, zRoof, isCap ? 4 : (((x + y) % 4 === 0) ? 8 : ((x - mx) + (y - my) > 0 ? 10 : 9)));
          if (zRoof - 1 >= zBase) put(x, y, zRoof - 1, 8);
        }
      }
    };

    const drawWeaponRack = (x0, x1, y, zBase) => {
      box(x0, x1, y, y, zBase, zBase + 1, 2);
      for (let x = x0 + 1; x <= x1 - 1; x += 2) {
        put(x, y, zBase + 2, 16);
        box(x, x, y, y, zBase + 3, zBase + 6, 17);
      }
    };
    const drawAnvil = (ax, ay, zBase) => {
      box(ax, ax + 2, ay, ay + 2, zBase, zBase + 2, (x, y) => tone3(3, x, y, zBase + 1, ax + 1, ay + 1, zBase + 1));
      box(ax, ax + 2, ay + 1, ay + 1, zBase + 3, zBase + 3, 12);
      box(ax - 1, ax + 3, ay, ay + 2, zBase + 4, zBase + 5, (_x, _y, z) => (z === zBase + 5 ? 13 : 12));
      put(ax + 4, ay + 1, zBase + 5, 17);
    };
    const drawForge = (x0, x1, y0, y1, zBase, hearthH, chimTop) => {
      box(x0, x1, y0, y1, zBase, zBase + hearthH, (x, y, z) => tone3(6, x, y, z, (x0 + x1) * 0.5, (y0 + y1) * 0.5, zBase + 3));
      const mx = Math.round((x0 + x1) * 0.5);
      box(mx - 1, mx + 1, y1 - 2, y1, zBase + 3, zBase + 5, (_x, y, z) => (z === zBase + 3 || y < y1 ? 15 : 14));
      box(x0 + 1, x1 - 1, y0 + 1, y1 - 1, zBase + hearthH + 1, zBase + hearthH + 5, (x, y, z) => tone3(6, x, y, z, mx, y0 + 2, zBase + hearthH + 2));
      box(mx - 1, mx + 1, y0 + 1, y0 + 3, zBase + hearthH + 6, chimTop, (x, y, z) => (
        (z === chimTop && x === mx && y === y0 + 2) ? 1 : (z >= chimTop - 1 ? 12 : tone3(6, x, y, z, mx, y0 + 2, chimTop - 3))
      ));
    };
    const drawDomedOven = (ox, oy, zBase, rBase, domeH, chimTop) => {
      box(ox - rBase, ox + rBase, oy - rBase, oy + rBase, zBase, zBase + 3, (x, y, z) => tone3(12, x, y, z, ox, oy, zBase + 1));
      for (let z = zBase + 4; z <= zBase + 4 + domeH; z++) {
        const u = Math.max(0, (z - (zBase + 5)) / Math.max(1, domeH));
        const r = Math.max(1.4, rBase * (1 - u * 0.68));
        disc(ox, oy, z, z, r, 0, (x, y) => tone3(9, x, y, z, ox, oy, zBase + 6));
      }
      disc(ox, oy, zBase + 4 + domeH + 1, chimTop, 1.5, 0.7, (x, y, z) => (z >= chimTop - 1 ? 12 : 8));
      // Boca quente da fornalha (+y)
      box(ox - 2, ox + 1, oy + rBase - 2, oy + rBase, zBase + 4, zBase + 7, (x, y, z) => {
        if (x === ox - 2 || x === ox + 1 || z === zBase + 7) return 8;
        return (z === zBase + 4 || y < oy + rBase) ? 15 : 14;
      });
    };
    const drawLoaves = (x0, x1, y0, y1, zSurf) => {
      for (let lx = x0 + 1.5; lx <= x1 - 1.2; lx += 3.2) {
        const ly = (y0 + y1) * 0.5;
        ellip(lx, ly, zSurf + 0.8, 1.3, 1.1, 1.1, (_x, _y, z) => (z >= zSurf + 1 ? 16 : 9));
      }
    };
    const drawLogsPile = (x0, x1, yBase, zBase, rows = 2) => {
      for (let row = 0; row < rows; row++) {
        const countRow = rows - row;
        const zC = zBase + 1 + row * 2.5;
        for (let k = 0; k < countRow; k++) {
          const yC = yBase + row * 1.5 + k * 3.0;
          for (let z = Math.floor(zC - 1.4); z <= Math.ceil(zC + 1.4); z++) {
            for (let y = Math.floor(yC - 1.4); y <= Math.ceil(yC + 1.4); y++) {
              const d = Math.hypot(y - yC, z - zC);
              if (d > 1.45) continue;
              for (let x = x0; x <= x1; x++) {
                if (x === x0 || x === x1) put(x, y, z, d < 0.75 ? 16 : 4);
                else put(x, y, z, (z > zC || y > yC) ? 3 : 2);
              }
            }
          }
        }
      }
    };

    // =========================================================================
    // TIER 0: TENDINHA SIMPLES (26x26x24)
    // =========================================================================
    if (t === 0) {
      box(3, 22, 3, 22, 0, 0, (x, y) => ((x + y) > 25 ? 13 : 12));
      if (pKey === 'smith') {
        for (const [px, py, pt] of [[3, 3, 18], [21, 3, 18], [3, 19, 14], [21, 19, 14]]) box(px, px + 1, py, py + 1, 0, pt, 2);
        box(3, 4, 3, 20, 14, 15, 2);
        box(21, 22, 3, 20, 14, 15, 3);
        drawAwning(3, 22, 3, 20, 19, 14, 'patched');
        drawForge(4, 10, 4, 10, 1, 6, 20);
        drawAnvil(15, 15, 1);
      } else if (pKey === 'oven') {
        drawDomedOven(7, 8, 1, 4.3, 8, 18);
        box(14, 20, 14, 20, 1, 5, (x, y, z) => (z === 5 ? 4 : tone3(3, x, y, z, 17, 17, 3)));
        drawLoaves(14, 20, 15, 19, 6);
        for (const [px, py, pt] of [[13, 12, 16], [21, 12, 16], [13, 21, 14], [21, 21, 14]]) box(px, px, py, py, 0, pt, 2);
        drawAwning(12, 22, 12, 22, 17, 14, 'plain');
      } else if (pKey === 'kiln') {
        for (let z = 1; z <= 16; z++) {
          const r = z <= 3 ? 6.2 : Math.max(1.8, 6.2 - Math.pow((z - 3) / 13, 1.3) * 4.4);
          disc(10.5, 10.0, z, z, r, 0, (x, y) => tone3(6, x, y, z, 10.5, 10, 8));
        }
        disc(10.5, 10.0, 17, 21, 2.0, 0.9, (x, y, z) => (z >= 20 ? 12 : tone3(6, x, y, z, 10.5, 10, 18)));
        box(9, 12, 14, 16, 1, 5, (_x, y, z) => (z <= 2 || y <= 15 ? 15 : 14));
        ellip(5.5, 19.5, 1.8, 2.5, 2.2, 2.0, (_x, _y, z) => (z >= 3 ? 13 : 12));
        drawLogsPile(15, 21, 16, 1, 2);
      } else if (pKey === 'mason') {
        for (const [px, py, pt] of [[4, 4, 18], [20, 4, 18], [4, 18, 15], [20, 18, 15]]) box(px, px + 1, py, py + 1, 0, pt, 2);
        drawAwning(3, 22, 3, 20, 19, 15, 'patched');
        box(5, 12, 6, 12, 1, 6, (x, y, z) => (z >= 5 ? 4 : tone3(3, x, y, z, 8, 9, 3)));
        box(6, 10, 7, 10, 7, 9, (x, y, z) => (z === 9 ? 16 : tone3(6, x, y, z, 8, 8, 8)));
        box(15, 20, 14, 19, 1, 3, (x, y, z) => (z === 3 ? 16 : tone3(6, x, y, z, 17, 16, 2)));
        box(16, 19, 15, 18, 4, 6, 7);
      } else if (pKey === 'carpenter') {
        for (const [px, py, pt] of [[4, 4, 18], [20, 4, 18], [4, 18, 15], [20, 18, 15]]) box(px, px + 1, py, py + 1, 0, pt, 2);
        drawAwning(3, 22, 3, 20, 19, 15, 'plain');
        box(5, 13, 6, 11, 1, 6, (x, y, z) => (z >= 5 ? 4 : tone3(3, x, y, z, 9, 8, 3)));
        box(6, 12, 8, 9, 7, 7, 16);
        box(10, 13, 10, 10, 7, 7, 13);
        box(15, 21, 14, 19, 1, 2, 3);
        box(15, 21, 14, 19, 3, 4, 16);
      } else { // lumber
        box(4, 20, 4, 19, 0, 0, 6);
        box(4, 15, 5, 13, 1, 1, 2);
        drawLogsPile(4, 15, 6, 1, 2);
        disc(19, 17, 1, 5, 2.8, 0, (x, y) => tone3(3, x, y, 3, 19, 17, 3));
        disc(19, 17, 6, 6, 2.8, 0, 16);
        box(18, 20, 17, 17, 7, 9, (_x, _y, z) => (z === 7 ? 17 : 13));
        for (let k = 0; k <= 4; k++) put(19 + Math.round(k * 0.5), 17, 9 + k, k > 2 ? 4 : 3);
      }
      return { vol, w, h, count, pal, halfW, halfD };
    }

    // =========================================================================
    // TIER 1: BARRACA EQUIPADA (30x30x28) - ESTILO STUDIO
    // =========================================================================
    if (t === 1) {
      box(3, 26, 3, 26, 0, 1, (x, y, z) => (z === 0 ? 12 : ((x + y) > 30 ? 13 : 6)));
      if (pKey === 'kiln') {
        // Caieira robusta à esquerda + telheiro com balcão de carvão/lenha à direita
        for (let z = 2; z <= 19; z++) {
          const r = z <= 5 ? 6.6 : Math.max(2.0, 6.6 - Math.pow((z - 5) / 14, 1.35) * 4.6);
          disc(9.5, 11.5, z, z, r, 0, (x, y) => tone3(6, x, y, z, 9.5, 11.5, 10));
        }
        disc(9.5, 11.5, 20, 26, 2.2, 0.9, (x, y, z) => (z >= 25 ? 12 : tone3(6, x, y, z, 9.5, 11.5, 22)));
        box(8, 11, 16, 18, 2, 6, (_x, y, z) => (z <= 3 || y <= 17 ? 15 : 14));
        for (const [px, py] of [[16, 4], [25, 4], [16, 23], [25, 23]]) box(px, px + 1, py, py + 1, 1, 19, 2);
        box(16, 26, 4, 5, 18, 19, 2);
        box(16, 26, 23, 24, 18, 19, 3);
        drawAwning(15, 27, 3, 25, 24, 19, 'stripes');
        // Balcão frontal com sacos de carvão
        box(17, 25, 18, 23, 2, 7, (x, y, z) => (z === 7 ? 4 : tone3(3, x, y, z, 21, 20, 4)));
        ellip(19.5, 20.5, 9.0, 1.6, 1.5, 2.0, 12);
        ellip(23.0, 20.5, 9.0, 1.6, 1.5, 2.0, 17);
        drawLogsPile(17, 25, 7, 2, 2);
        drawLantern(26, 25, 15, -1);
      } else if (pKey === 'lumber') {
        // Telheiro aberto de duas águas sobre pilha piramidal de 6 toras + cepo + lanterna
        for (const [px, py] of [[4, 4], [24, 4], [4, 22], [24, 22]]) box(px, px + 1, py, py + 1, 1, 18, 2);
        box(4, 25, 4, 5, 17, 18, 2);
        box(4, 25, 22, 23, 17, 18, 3);
        drawGableRoof(3, 26, 3, 24, 18, 'x', 3);
        box(5, 18, 6, 16, 2, 2, 2);
        drawLogsPile(5, 18, 7, 2, 3);
        disc(22, 18, 2, 6, 3.0, 0, (x, y) => tone3(3, x, y, 4, 22, 18, 4));
        disc(22, 18, 7, 7, 3.0, 0, 16);
        box(21, 23, 18, 18, 8, 10, (_x, _y, z) => (z === 8 ? 17 : 13));
        for (let k = 0; k <= 5; k++) put(22 + Math.round(k * 0.5), 18, 10 + k, k > 3 ? 4 : 3);
        drawLantern(26, 23, 15, -1);
      } else {
        // Barraca padrão rica do Studio (smith, oven, mason, carpenter)
        for (const [px, py] of [[4, 4], [24, 4], [4, 24], [24, 24]]) box(px, px + 1, py, py + 1, 1, 19, 2);
        box(4, 25, 4, 5, 18, 19, 2);
        box(4, 25, 24, 25, 18, 19, 3);
        box(4, 5, 4, 25, 18, 19, 2);
        box(24, 25, 4, 25, 18, 19, 3);
        drawAwning(3, 26, 3, 26, 25, 19, 'stripes');
        drawTiedCurtains(3, 26, 4, 16, 9, 18);
        // Balcão frontal de atendimento (+y)
        box(6, 23, 19, 24, 2, 7, (x, y, z) => (z === 7 ? 4 : tone3(3, x, y, z, 15, 22, 4)));
        drawLantern(25, 26, 16, -1);
        drawSignboard(12, 17, 25, 18, (x0, _x1, yf, zt) => {
          put(x0 + 2, yf, zt - 2, pKey === 'smith' ? 17 : (pKey === 'oven' ? 16 : (pKey === 'mason' ? 11 : 16)));
          put(x0 + 3, yf, zt - 2, pKey === 'smith' ? 16 : 9);
        });

        if (pKey === 'smith') {
          drawForge(5, 13, 5, 13, 2, 7, 26);
          drawWeaponRack(7, 15, 21, 8);
          drawAnvil(19, 20, 8);
        } else if (pKey === 'oven') {
          drawDomedOven(10, 10, 2, 5.2, 9, 24);
          drawLoaves(7, 18, 20, 23, 8);
          ellip(20.5, 21.5, 9.2, 1.5, 1.5, 1.4, (_x, _y, z) => (z >= 10 ? 17 : 16)); // torta
          ellip(21.0, 13.0, 3.6, 2.0, 2.0, 2.5, 11); // saco farinha
        } else if (pKey === 'mason') {
          box(6, 14, 6, 13, 2, 7, (x, y, z) => (z >= 6 ? 4 : tone3(3, x, y, z, 10, 9, 4)));
          disc(10, 9.5, 8, 14, 2.2, 0, (x, y, z) => (z === 8 || z === 14 ? 16 : tone3(6, x, y, z, 10, 9.5, 11)));
          // Balcão com blocos de mármore e cinzel
          box(8, 12, 20, 23, 8, 10, (x, y, z) => (z === 10 ? 16 : tone3(6, x, y, z, 10, 21, 9)));
          box(15, 19, 20, 23, 8, 9, 13);
          box(20, 22, 21, 21, 8, 8, 17);
        } else if (pKey === 'carpenter') {
          box(6, 15, 6, 12, 2, 7, (x, y, z) => (z >= 6 ? 4 : tone3(3, x, y, z, 10, 9, 4)));
          box(7, 14, 8, 10, 8, 8, 16);
          box(12, 15, 11, 11, 8, 8, 17);
          // Balcão com caixote e pilhas de tábuas aplainadas
          box(7, 12, 20, 23, 8, 11, (x, y, z) => (x === 7 || x === 12 || y === 20 || y === 23 || z === 11) ? 2 : 16);
          box(15, 22, 20, 23, 8, 10, (_x, _y, z) => (z % 2 === 0 ? 16 : 4));
        }
      }
      return { vol, w, h, count, pal, halfW, halfD };
    }

    // =========================================================================
    // TIER 2: LOJINHA ENTRÁVEL TEMÁTICA (42x42x36)
    // =========================================================================
    // Base do terreno do lote + embasamento de pedra
    box(4, 37, 5, 37, 0, 0, (x, y) => ((x + y) > 42 ? 13 : 12));

    if (pKey === 'lumber') {
      // Serraria Coberta aberta na frente com vigas grossas e estoque alto de toras
      box(6, 35, 6, 32, 0, 1, (x, y) => tone3(3, x, y, 1, 20, 19, 1));
      for (const [px, py] of [[6, 6], [20, 6], [33, 6], [6, 26], [33, 26]]) {
        box(px, px + 2, py, py + 2, 1, 20, (x, y, z) => tone3(3, x, y, z, px + 1, py + 1, 10));
      }
      // Parede dos fundos e meias paredes laterais
      box(7, 34, 6, 7, 2, 19, (x, y, z) => (z % 3 === 0 ? 2 : tone3(6, x, y, z, 20, 6, 10)));
      box(6, 7, 6, 26, 2, 10, (x, y, z) => tone3(6, x, y, z, 6, 16, 6));
      box(34, 35, 6, 26, 2, 10, (x, y, z) => tone3(6, x, y, z, 34, 16, 6));
      box(6, 35, 6, 28, 19, 20, 2);
      drawGableRoof(4, 37, 4, 29, 20, 'x', 3);
      // Estoque de toras interno (esquerda e direita)
      drawLogsPile(9, 21, 10, 2, 3);
      drawLogsPile(23, 32, 10, 2, 2);
      // Cavalete comprido de serragem na frente + tora meio cortada + cepo com machado
      box(9, 24, 29, 34, 1, 6, (x, y, z) => (z === 6 ? 4 : tone3(3, x, y, z, 16, 31, 3)));
      drawLogsPile(10, 23, 30, 7, 1);
      box(16, 16, 29, 34, 7, 10, 17); // serra grande atravessada
      disc(30, 32, 1, 6, 3.2, 0, (x, y) => tone3(3, x, y, 4, 30, 32, 4));
      disc(30, 32, 7, 7, 3.2, 0, 16);
      box(29, 31, 32, 32, 8, 10, (_x, _y, z) => (z === 8 ? 17 : 13));
      for (let k = 0; k <= 5; k++) put(30 + Math.round(k * 0.5), 32, 10 + k, k > 3 ? 4 : 3);
      drawLantern(33, 29, 17, -1);
      return { vol, w, h, count, pal, halfW, halfD };
    }

    // Corpo principal da Lojinha Entrável (x=9..34, y=6..26, z=1..19)
    const xL = 9, xR = 34, yB = 6, yF = 26, wallTop = 19;
    // Embasamento e piso interno
    box(xL, xR, yB, yF, 1, 3, (x, y, z) => tone3(12, x, y, z, 21, 16, 2));
    box(xL + 2, xR - 2, yB + 2, yF - 2, 1, 2, 1);
    box(xL + 1, xR - 1, yF + 1, yF + 8, 0, 1, (x, y) => ((x + y) % 2 === 0 ? 13 : 12)); // alpendre frontal

    // Paredes, quinas em madeira, porta larga entrável (x=18..25, y=25..26, z=2..14) e janelas laterais
    for (let z = 4; z <= wallTop; z++) {
      for (let y = yB; y <= yF; y++) {
        for (let x = xL; x <= xR; x++) {
          const outer = x <= xL + 1 || x >= xR - 1 || y <= yB + 1 || y >= yF - 1;
          if (!outer) continue;
          // Entrada ampla aberta (+y)
          if (y >= yF - 1 && x >= 18 && x <= 25 && z <= 14) {
            if (x === 18 || x === 25 || z === 14) {
              // Arco de pedra no pedreiro, viga de madeira nas outras
              put(x, y, z, pKey === 'mason' ? 16 : 2);
            } else {
              put(x, yB + 2, z, 1);
            }
            continue;
          }
          // Arco chanfrado para mason
          if (pKey === 'mason' && y >= yF - 1 && (x === 19 || x === 24) && z === 13) {
            put(x, y, z, 16);
            continue;
          }
          // Janelas laterais com moldura
          if ((x <= xL + 1 || x >= xR - 1) && y >= 14 && y <= 18 && z >= 9 && z <= 13) {
            const frame = y === 14 || y === 18 || z === 9 || z === 13;
            put(x, y, z, frame ? 2 : 1);
            continue;
          }
          // Vitrine da janela frontal esquerda (x=12..15, z=8..13)
          if (y >= yF - 1 && x >= 12 && x <= 15 && z >= 8 && z <= 13) {
            const frame = x === 12 || x === 15 || z === 8 || z === 13;
            put(x, y, z, frame ? 2 : 15);
            continue;
          }
          const isBeam = ((x <= xL + 1 || x >= xR - 1) && (y <= yB + 1 || y >= yF - 1)) || z >= wallTop - 1;
          if (isBeam) {
            put(x, y, z, pKey === 'mason' ? tone3(12, x, y, z, 21, 16, 12) : tone3(3, x, y, z, 21, 16, 12));
          } else {
            const band = (pKey === 'kiln' || pKey === 'mason') && (z % 4 === 0);
            put(x, y, z, band ? 5 : tone3(6, x, y, z, 21, 16, 11));
          }
        }
      }
    }

    // Telhado principal
    if (pKey === 'mason') drawHipRoof(xL - 2, xR + 2, yB - 2, yF + 2, wallTop + 1, 9);
    else drawGableRoof(xL - 2, xR + 2, yB - 2, yF + 2, wallTop + 1, 'x', 3);

    // Toldo frontal da vitrine sobre o alpendre (+y) + postes frontais + placa + lanterna
    for (const px of [10, 32]) box(px, px + 1, yF + 7, yF + 8, 1, 14, 2);
    drawAwning(10, 34, yF, yF + 9, 18, 14, 'stripes');
    drawSignboard(19, 24, yF + 9, 14, (x0, _x1, yf, zt) => {
      put(x0 + 2, yf, zt - 2, pKey === 'oven' ? 16 : (pKey === 'smith' ? 17 : 11));
      put(x0 + 3, yf, zt - 2, pKey === 'smith' ? 16 : 9);
    });
    drawLantern(27, yF + 1, 12, -1);

    // Detalhes temáticos exclusivos de cada profissão no Tier 2
    if (pKey === 'smith') {
      // Forja lateral esquerda integrada com chaminé alta até z=35
      drawForge(4, 11, 11, 21, 1, 8, 35);
      // Alpendre frontal: rack de armas (esquerda) e bigorna (direita)
      drawWeaponRack(11, 17, yF + 3, 2);
      drawAnvil(29, yF + 3, 2);
    } else if (pKey === 'oven') {
      // Forno abobadado de barro/tijolo acoplado na lateral esquerda
      drawDomedOven(6, 17, 1, 4.5, 9, 27);
      // Vitrine frontal (esquerda e direita da entrada) com balcão cheio de pães e tortas
      box(11, 16, yF + 2, yF + 7, 2, 7, (x, y, z) => (z === 7 ? 4 : tone3(3, x, y, z, 13, yF + 4, 4)));
      drawLoaves(11, 16, yF + 3, yF + 6, 8);
      box(27, 33, yF + 2, yF + 7, 2, 7, (x, y, z) => (z === 7 ? 4 : tone3(3, x, y, z, 30, yF + 4, 4)));
      drawLoaves(27, 33, yF + 3, yF + 6, 8);
      ellip(30, yF + 5, 9.2, 1.5, 1.5, 1.4, (_x, _y, z) => (z >= 10 ? 17 : 16));
    } else if (pKey === 'kiln') {
      // Forno colmeia grande integrado na lateral esquerda com chaminé dupla até z=35
      for (let z = 1; z <= 22; z++) {
        const r = z <= 6 ? 5.6 : Math.max(1.8, 5.6 - Math.pow((z - 6) / 16, 1.35) * 3.8);
        disc(6.5, 16.5, z, z, r, 0, (x, y) => tone3(6, x, y, z, 6.5, 16.5, 12));
      }
      disc(6.5, 16.5, 23, 34, 2.1, 0.8, (x, y, z) => (z >= 33 ? 12 : tone3(6, x, y, z, 6.5, 16.5, 28)));
      box(28, 30, 10, 12, wallTop + 2, 34, (x, y, z) => (z >= 33 ? 12 : tone3(6, x, y, z, 29, 11, 26))); // 2ª chaminé
      box(5, 8, 20, 22, 2, 6, (_x, y, z) => (z <= 3 || y <= 21 ? 15 : 14));
      // Sacos de carvão e lenha seca no alpendre
      ellip(13.5, yF + 4.5, 3.8, 2.0, 1.8, 2.6, 12);
      ellip(16.5, yF + 5.5, 3.4, 1.8, 1.6, 2.2, 17);
      drawLogsPile(27, 34, yF + 2, 2, 3);
    } else if (pKey === 'mason') {
      // Bancada de escultura com coluna de mármore + pilha de blocos lavrados
      box(11, 17, yF + 2, yF + 7, 2, 7, (x, y, z) => (z >= 6 ? 4 : tone3(3, x, y, z, 14, yF + 4, 4)));
      disc(14, yF + 4.5, 8, 14, 2.0, 0, (x, y, z) => (z === 8 || z === 14 ? 16 : tone3(6, x, y, z, 14, yF + 4.5, 11)));
      box(27, 33, yF + 2, yF + 7, 2, 5, (x, y, z) => (z === 5 ? 16 : tone3(6, x, y, z, 30, yF + 4, 3)));
      box(28, 32, yF + 3, yF + 6, 6, 8, (x, y, z) => (z === 8 ? 16 : 7));
      put(31, yF + 6, 9, 17); // detalhe musgo/ornamento
    } else if (pKey === 'carpenter') {
      // Prateleira com tábuas aplainadas à esquerda + caixotes prontos e cavalete à direita
      box(11, 17, yF + 2, yF + 7, 2, 8, (x, y, z) => (z % 3 === 2 ? 4 : 16));
      box(27, 32, yF + 2, yF + 6, 2, 6, (x, y, z) => (x === 27 || x === 32 || y === yF + 2 || y === yF + 6 || z === 6) ? 2 : 16);
      box(28, 33, yF + 3, yF + 7, 7, 10, (x, y, z) => (x === 28 || x === 33 || z === 10) ? 2 : 4);
      put(30, yF + 7, 11, 17); // serra apoiada
    }

    return { vol, w, h, count, pal, halfW, halfD };
  }

  function buildProfessionShopModel(prof, tier = 0) {
    if (typeof buildSliceSheetFromVoxels !== 'function') return null;
    const raw = buildProfessionShopRaw(prof, tier);
    const sheet = buildSliceSheetFromVoxels(raw.vol, raw.w, raw.h, raw.count, raw.pal);
    if (!sheet) return null;
    sheet.halfW = raw.halfW;
    sheet.halfD = raw.halfD;
    sheet.prof = prof;
    sheet.tier = tier;
    return sheet;
  }

  // Lojinha Entrável (compatibilidade legada apontando para Ferraria Tier 2)
  function buildShopBoothModel() {
    return buildProfessionShopModel('smith', 2);
  }

  const LANDMARK_PALETTES = {
    warehouse: [
      'rgba(0,0,0,0)',
      '#1D120D', // 1: interior escuro do galpão
      '#472815', '#784828', '#B07544', // 2..4: vigas, portões, caixotes
      '#7E3022', '#A84431', '#CC6049', // 5..7: tábuas de celeiro (madeira-terracota rústica)
      '#36414D', '#4F5E6E', '#728599', // 8..10: telhado gambrel em ardósia pesada
      '#EFE4CF', // 11: moldura / friso em X / cúpula
      '#5B554E', '#8C8379', // 12..13: pedra base rústica
      '#F97316', '#FEF08A', // 14..15: lanterna quente
      '#D9A526', '#242A33'  // 16..17: feno dourado, ferro de aros/dobradiças
    ],
    quarry: [
      'rgba(0,0,0,0)',
      '#141118', // 1: caverna profunda
      '#4A2B16', '#7B4B2A', '#AD7346', // 2..4: vigas/dormentes de madeira
      '#57504A', '#80766D', '#ACA193', // 5..7: rocha em estratos arenito
      '#3E3A39', '#635E5C', '#8C8682', // 8..10: xisto / rocha escura topo
      '#DFD9CE', // 11: calcário/quartzo claro
      '#242830', '#64748B', // 12..13: trilho / ferro / carvão
      '#F97316', '#FEF08A', // 14..15: lanterna quente
      '#EAB308', '#94A3B8'  // 16..17: ouro/cobre, minério aço brilhante
    ],
    oasis: [
      'rgba(0,0,0,0)',
      '#0B6E69', // 1: água profunda
      '#4E2E19', '#82512E', '#B87D4B', // 2..4: madeira
      '#766D62', '#A69A8A', '#D6CBBA', // 5..7: pedra arenito/mármore
      '#A64022', '#D66038', '#F08A5D', // 8..10: telha terracota
      '#F4EFE4', // 11: mármore branco-creme
      '#14B8A6', '#99F6E4', // 12..13: água turquesa média e espuma brilhante
      '#F59E0B', '#FEF08A', // 14..15: ouro / lanterna quente
      '#358C43', '#F472B6'  // 16..17: folhagem verde e flor lótus
    ]
  };

  function buildLandmarkRaw(kind, phase = 1) {
    const k = LANDMARK_PALETTES[kind] ? kind : 'oasis';
    const ph = Math.max(1, Math.min(4, Math.floor(Number(phase) || 1)));
    const pal = LANDMARK_PALETTES[k];
    const dims = k === 'warehouse'
      ? { w: 46, h: 46, count: 40, halfW: 16, halfD: 16 }
      : (k === 'quarry'
        ? { w: 36, h: 36, count: 32, halfW: 13.5, halfD: 13.5 }
        : (ph === 1 ? { w: 28, h: 28, count: 26, halfW: 8.5, halfD: 8.5 }
          : (ph === 2 ? { w: 32, h: 32, count: 34, halfW: 9.5, halfD: 9.5 }
            : (ph === 3 ? { w: 36, h: 36, count: 38, halfW: 11.5, halfD: 11.5 }
              : { w: 40, h: 40, count: 42, halfW: 13.0, halfD: 13.0 }))));
    const { w, h, count, halfW, halfD } = dims;
    const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
    const cx = (w - 1) * 0.5, cy = (h - 1) * 0.5;

    const put = (x, y, z, c) => {
      const ix = Math.round(x), iy = Math.round(y), iz = Math.round(z);
      if (ix < 0 || ix >= w || iy < 0 || iy >= h || iz < 0 || iz >= count) return;
      vol[iz][iy * w + ix] = c;
    };
    const box = (x0, x1, y0, y1, z0, z1, cFn) => {
      const ix0 = Math.max(0, Math.round(x0)), ix1 = Math.min(w - 1, Math.round(x1));
      const iy0 = Math.max(0, Math.round(y0)), iy1 = Math.min(h - 1, Math.round(y1));
      const iz0 = Math.max(0, Math.round(z0)), iz1 = Math.min(count - 1, Math.round(z1));
      const isFn = typeof cFn === 'function';
      for (let z = iz0; z <= iz1; z++) {
        const sl = vol[z];
        for (let y = iy0; y <= iy1; y++) {
          for (let x = ix0; x <= ix1; x++) {
            const val = isFn ? cFn(x, y, z) : cFn;
            if (val > 0) sl[y * w + x] = val;
          }
        }
      }
    };
    const disc = (ox, oy, z0, z1, rOut, rIn, cFn) => {
      const ix0 = Math.max(0, Math.floor(ox - rOut)), ix1 = Math.min(w - 1, Math.ceil(ox + rOut));
      const iy0 = Math.max(0, Math.floor(oy - rOut)), iy1 = Math.min(h - 1, Math.ceil(oy + rOut));
      const iz0 = Math.max(0, Math.round(z0)), iz1 = Math.min(count - 1, Math.round(z1));
      const isFn = typeof cFn === 'function';
      for (let z = iz0; z <= iz1; z++) {
        const sl = vol[z];
        for (let y = iy0; y <= iy1; y++) {
          for (let x = ix0; x <= ix1; x++) {
            const d = Math.hypot(x - ox, y - oy);
            if (d <= rOut && d >= rIn) {
              const val = isFn ? cFn(x, y, z, d) : cFn;
              if (val > 0) sl[y * w + x] = val;
            }
          }
        }
      }
    };
    const ellip = (ox, oy, oz, rx, ry, rz, cFn) => {
      const ix0 = Math.max(0, Math.floor(ox - rx)), ix1 = Math.min(w - 1, Math.ceil(ox + rx));
      const iy0 = Math.max(0, Math.floor(oy - ry)), iy1 = Math.min(h - 1, Math.ceil(oy + ry));
      const iz0 = Math.max(0, Math.floor(oz - rz)), iz1 = Math.min(count - 1, Math.ceil(oz + rz));
      const isFn = typeof cFn === 'function';
      for (let z = iz0; z <= iz1; z++) {
        const sl = vol[z];
        for (let y = iy0; y <= iy1; y++) {
          for (let x = ix0; x <= ix1; x++) {
            const nx = (x - ox) / rx, ny = (y - oy) / ry, nz = (z - oz) / rz;
            if (nx * nx + ny * ny + nz * nz <= 1.0) {
              const val = isFn ? cFn(x, y, z, nx, ny, nz) : cFn;
              if (val > 0) sl[y * w + x] = val;
            }
          }
        }
      }
    };
    const tone3 = (midIdx, x, y, z, ox = cx, oy = cy, oz = 8) => {
      const l = (x - ox) * 0.45 + (y - oy) * 0.55 + (z - oz) * 0.25;
      return l > 1.3 ? midIdx + 1 : (l < -1.3 ? midIdx - 1 : midIdx);
    };
    const drawLantern = (bx, by, bz, armDx) => {
      const ax0 = Math.min(bx, bx + armDx), ax1 = Math.max(bx, bx + armDx);
      box(ax0, ax1, by, by, bz + 2, bz + 2, 2);
      put(bx, by, bz + 1, 17);
      put(bx, by, bz, 15);
      put(bx, by, bz - 1, 14);
      put(bx, by, bz - 2, 17);
    };

    // =========================================================================
    // 1. ARMAZÉM GERAL — CELEIRO / GALPÃO GAMBREL (46x46x40)
    // =========================================================================
    if (k === 'warehouse') {
      const xL = 9, xR = 33, yB = 6, yF = 31, wallTop = 16;
      const mx = 21.0;
      const gambrelZ = (x) => {
        const ax = Math.abs(x - mx);
        if (ax <= 7.0) return Math.round(27 + (1 - ax / 7.0) * 6);
        return Math.round(16 + Math.max(0, 1 - (ax - 7.0) / 7.0) * 11);
      };

      // Terreno base, fundação de pedra rústica e piso interno/carga
      box(4, 41, 4, 41, 0, 0, (x, y) => ((x + y) > 45 ? 13 : 12));
      box(xL, xR, yB, yF, 1, 3, (x, y, z) => tone3(13, x, y, z, mx, 18, 2) - (z === 1 ? 1 : 0));
      box(xL + 2, xR - 2, yB + 2, yF - 2, 1, 2, 1);
      // Rampa/plataforma de tábuas na entrada (+y) e base do puxadinho à direita
      box(11, 31, yF + 1, 37, 1, 1, (x) => ((x % 3 === 0) ? 2 : 3));
      box(34, 40, 10, 29, 1, 1, (x, y) => ((x + y) % 4 === 0 ? 12 : 13));

      // Carga visível dentro do celeiro (caixotes e feno ao fundo do vão aberto)
      box(16, 20, 23, 27, 2, 7, (x, y, z) => (x === 16 || x === 20 || z === 7) ? 2 : 16);
      box(22, 26, 23, 27, 2, 6, (x, y, z) => (x === 22 || x === 26 || z === 6) ? 2 : 4);

      // Paredes verticais de tábuas do celeiro (z=4..16) + portão duplo enorme aberto (x=15..27)
      for (let z = 4; z <= wallTop; z++) {
        for (let y = yB; y <= yF; y++) {
          for (let x = xL; x <= xR; x++) {
            const outer = x <= xL + 1 || x >= xR - 1 || y <= yB + 1 || y >= yF - 1;
            if (!outer) continue;
            // Portão duplo de carga aberto (x=15..27, z=2..15)
            if (y >= yF - 1 && x >= 15 && x <= 27 && z <= 15) {
              if (x === 15 || x === 27 || z === 15) put(x, y, z, 11);
              else put(x, yB + 2, z, 1);
              continue;
            }
            // Frestas altas de ventilação nas laterais (estilo celeiro, não janelas de casa)
            if ((x <= xL + 1 || x >= xR - 1) && ((y >= 12 && y <= 14) || (y >= 22 && y <= 24)) && z >= 11 && z <= 14) {
              const trim = (y === 12 || y === 14 || y === 22 || y === 24) && z === 14;
              put(x, y, z, trim ? 11 : 1);
              continue;
            }
            const isCorner = ((x <= xL + 1 || x >= xR - 1) && (y <= yB + 1 || y >= yF - 1)) || z === wallTop;
            if (isCorner) {
              put(x, y, z, tone3(3, x, y, z, mx, 18, 10));
            } else {
              const seam = (x === 12 || x === 18 || x === 24 || x === 30 || y === 11 || y === 17 || y === 23 || y === 28);
              put(x, y, z, seam ? 5 : tone3(6, x, y, z, mx, 18, 10));
            }
          }
        }
      }

      // Empenas frontais e traseiras até o contorno do telhado gambrel + sótão de feno frontal
      for (const yWall of [yB, yB + 1, yF - 1, yF]) {
        for (let x = xL; x <= xR; x++) {
          const zTop = gambrelZ(x) - 1;
          for (let z = wallTop + 1; z <= zTop; z++) {
            // Sótão de feno na empena frontal (x=18..24, z=19..25)
            if (yWall >= yF - 1 && x >= 18 && x <= 24 && z >= 19 && z <= 25) {
              if (x === 18 || x === 24 || z === 19 || z === 25) put(x, yWall, z, 11);
              else if (z <= 21) put(x, yWall, z, 16);
              else put(x, yWall - 2, z, 1);
              continue;
            }
            const edgeTrim = (z >= zTop - 1) || (x === xL || x === xR);
            put(x, yWall, z, edgeTrim ? 11 : ((x % 3 === 0) ? 5 : tone3(6, x, yWall, z, mx, 18, 22)));
          }
        }
      }
      // Feno dourado transbordando para fora do peitoril do sótão (em y=32)
      box(19, 23, yF + 1, yF + 1, 19, 21, (x, _y, z) => (z === 21 && (x & 1) ? 0 : 16));

      // Telhado Gambrel em ardósia pesada (cumeeira correndo ao longo de y=4..33)
      for (let y = yB - 2; y <= yF + 2; y++) {
        for (let x = 7; x <= 35; x++) {
          const zr = Math.min(count - 1, gambrelZ(x));
          const isRidge = Math.abs(x - mx) <= 0.6;
          if (isRidge) {
            put(x, y, zr, 11);
            put(x, y, zr - 1, 2);
          } else {
            const rib = (y % 3 === 0);
            const lit = (x - mx) + (y - 18) > 0;
            put(x, y, zr, rib ? 8 : (lit ? 10 : 9));
            put(x, y, zr - 1, 8);
          }
        }
      }

      // Cúpula clássica de ventilação no topo do celeiro (x=18..24, y=16..22, z=32..39)
      for (let z = 32; z <= 35; z++) {
        for (let y = 16; y <= 22; y++) {
          for (let x = 18; x <= 24; x++) {
            const outer = x === 18 || x === 24 || y === 16 || y === 22;
            if (!outer) continue;
            const corner = (x === 18 || x === 24) && (y === 16 || y === 22);
            put(x, y, z, (corner || z === 32 || z === 35) ? 11 : 1);
          }
        }
      }
      for (let z = 36; z <= 38; z++) {
        const half = 4.2 - (z - 36) * 1.3;
        for (let y = 15; y <= 23; y++) {
          for (let x = 17; x <= 25; x++) {
            if (Math.max(Math.abs(x - mx), Math.abs(y - 19)) <= half) {
              put(x, y, z, (x + y) > 40 ? 10 : 9);
            }
          }
        }
      }
      put(21, 19, 39, 17);

      // Viga de guindaste na ponta frontal da cumeeira + corda + fardo de feno içado
      box(20, 22, yF, 36, 30, 31, 2);
      box(21, 21, 35, 35, 24, 29, 11);
      box(19, 23, 34, 36, 20, 23, (x, y, z) => (z === 21 || z === 22) && (x === 19 || x === 23) ? 2 : 16);

      // Duas folhas enormes do portão abertas para fora (com moldura creme e travessa em X)
      for (const [gx0, gx1] of [[13, 14], [28, 29]]) {
        for (let z = 2; z <= 14; z++) {
          for (let y = yF + 1; y <= yF + 5; y++) {
            const dy = y - (yF + 1);
            const border = z === 2 || z === 14 || y === yF + 1 || y === yF + 5;
            const diagX = Math.abs(dy * 2.5 - (z - 2)) < 1.4 || Math.abs((4 - dy) * 2.5 - (z - 2)) < 1.4;
            box(gx0, gx1, y, y, z, z, (border || diagX) ? 11 : 6);
          }
        }
      }
      drawLantern(12, yF + 1, 12, 1);

      // Puxadinho lateral aberto de carga à direita (x=34..41, y=10..29)
      for (const py of [11, 20, 28]) box(40, 41, py, py + 1, 1, 12, 2);
      box(40, 41, 10, 29, 11, 12, 2);
      for (let x = 33; x <= 42; x++) {
        const zp = Math.round(15 - (x - 33) * 0.38);
        for (let y = 10; y <= 29; y++) {
          put(x, y, zp, (y % 3 === 0) ? 8 : 9);
          put(x, y, zp - 1, 8);
        }
      }
      // Fardos de feno dourado, barris com aros e caixotes sob o puxadinho
      box(35, 39, 12, 16, 2, 5, (x, _y, z) => (z === 3 && (x % 2 === 0)) ? 4 : 16);
      box(35, 38, 13, 15, 6, 8, (x, _y, z) => (z === 7 && (x % 2 === 0)) ? 4 : 16);
      for (const [bx, by] of [[36.5, 20.5], [36.5, 24.5]]) {
        disc(bx, by, 2, 7, 1.8, 0, (x, y, z) => (z === 3 || z === 6) ? 17 : tone3(3, x, y, z, bx, by, 4));
      }
      box(35, 39, 26, 29, 2, 6, (x, y, z) => (x === 35 || x === 39 || y === 26 || y === 29 || z === 6) ? 2 : 4);

      // Caixotes e barris de despacho na frente-esquerda (x=5..10, y=28..35)
      box(5, 10, 28, 33, 1, 5, (x, y, z) => (x === 5 || x === 10 || y === 28 || y === 33 || z === 5) ? 2 : 4);
      disc(7.5, 36.0, 1, 6, 1.9, 0, (x, y, z) => (z === 2 || z === 5) ? 17 : tone3(3, x, y, z, 7.5, 36, 3));
      return { vol, w, h, count, pal, halfW, halfD };
    }

    // =========================================================================
    // 2. MINA / PEDREIRA (36x36x32)
    // =========================================================================
    if (k === 'quarry') {
      box(3, 32, 3, 32, 0, 0, (x, y) => ((x + y) > 35 ? 7 : 5));
      const mcx = 17.5, mcy = 14.5;
      // Maciço rochoso em estratos naturais + túnel escavado em arco (+y)
      for (let z = 1; z <= 29; z++) {
        const shrink = z < 9 ? 0 : (z - 9) * 0.48;
        const rx = 14.2 - shrink;
        const ry = 11.8 - shrink * 0.78;
        if (rx < 1.6 || ry < 1.6) continue;
        const strata = (z >> 1) % 3;
        for (let y = 2; y <= 27; y++) {
          for (let x = 2; x <= 33; x++) {
            const dx = (x - mcx) / rx, dy = (y - mcy) / ry;
            if (dx * dx + dy * dy > 1.0) continue;
            const inMouthX = Math.abs(x - mcx) <= 5.6;
            const mouthTop = 16.5 - Math.pow(Math.abs(x - mcx) / 5.8, 2) * 6.0;
            if (y >= 12 && inMouthX && z <= mouthTop) {
              if (y <= 17) put(x, y, z, 1);
              continue;
            }
            const mid = z >= 22 ? 9 : 6;
            const bias = strata === 0 ? -1.4 : (strata === 2 ? 1.4 : 0);
            const col = tone3(mid, x, y, z + bias, mcx, mcy, 12);
            // Pequenos veios de minério brilhante na rocha
            if (z >= 4 && z <= 14 && y >= 21 && Math.abs(x - mcx) > 6.5 && ((x * 7 + y * 11 + z * 13) % 29 === 0)) {
              put(x, y, z, ((x + z) & 1) ? 16 : 17);
            } else {
              put(x, y, z, col);
            }
          }
        }
      }
      // Pórtico de madeira estrutural na boca da mina + lanterna
      box(10, 12, 22, 24, 0, 15, (x, y, z) => tone3(3, x, y, z, 11, 23, 8));
      box(23, 25, 22, 24, 0, 15, (x, y, z) => tone3(3, x, y, z, 24, 23, 8));
      box(9, 26, 22, 24, 15, 17, (x, y, z) => (z === 17 ? 4 : tone3(3, x, y, z, mcx, 23, 16)));
      // Mãos-francesas diagonais
      for (let d = 0; d < 3; d++) {
        put(13 + d, 23, 14 - d + 2, 2);
        put(22 - d, 23, 14 - d + 2, 2);
      }
      drawLantern(24, 25, 13, -1);

      // Trilhos de ferro sobre dormentes saindo da caverna até y=33
      for (let y = 14; y <= 33; y += 3) {
        box(13, 21, y, y, 1, 1, 2);
      }
      box(14, 14, 14, 33, 2, 2, 13);
      box(20, 20, 14, 33, 2, 2, 13);

      // Carrinho de minério (minecart) sobre os trilhos (y=25..31, z=3..8) cheio de ouro & aço
      for (const wy of [26, 30]) {
        for (const wx of [14, 20]) put(wx, wy, 3, 12);
      }
      box(13, 21, 25, 31, 4, 8, (x, y, z) => {
        if (x >= 14 && x <= 20 && y >= 26 && y <= 30 && z >= 6) return 0;
        return (x === 13 || x === 21 || y === 25 || y === 31 || z === 8) ? 13 : 12;
      });
      ellip(17.5, 28.0, 7.5, 2.8, 2.4, 2.0, (x, y, z) => {
        const hsh = (x * 13 + y * 7 + z * 19) % 7;
        return hsh === 0 ? 16 : (hsh === 2 ? 17 : tone3(6, x, y, z, 17.5, 28, 7.5));
      });

      // Pilha de blocos à esquerda + picareta apoiada + monte de carvão/minério à direita
      box(4, 9, 26, 30, 1, 3, (x, y, z) => (z === 3 ? 11 : tone3(6, x, y, z, 6.5, 28, 2)));
      box(5, 8, 27, 29, 4, 6, (x, y, z) => (z === 6 ? 11 : 7));
      // Picareta encostada
      for (let k = 0; k < 6; k++) put(10, 25 + Math.floor(k * 0.4), 1 + k, 3);
      box(8, 12, 25, 25, 7, 7, 17);
      // Monte de carvão/minério à direita
      ellip(28.5, 29.0, 2.2, 3.4, 3.0, 2.6, (x, y, z) => ((x + y + z) % 5 === 0 ? 16 : (z >= 3 ? 13 : 12)));
      return { vol, w, h, count, pal, halfW, halfD };
    }

    // =========================================================================
    // 3. POÇO / OÁSIS EVOLUTIVO (FASE 1 -> FASE 4)
    // =========================================================================
    if (ph === 1) {
      // Fase 1: Nascente Inicial (28x28x26)
      disc(cx, cy, 0, 1, 8.6, 0, (x, y, z) => tone3(6, x, y, z, cx, cy, 0.5));
      disc(cx, cy, 2, 4, 5.2, 0, 1);
      // Anel de pedras rústicas irregulares (z=2..8)
      for (let z = 2; z <= 8; z++) {
        disc(cx, cy, z, z, 8.2, 5.1, (x, y) => {
          if (z === 8 && ((x * 5 + y * 7) % 5 < 2)) return 0;
          return tone3(6, x, y, z, cx, cy, 5);
        });
      }
      // Água turquesa reluzente
      disc(cx, cy, 4, 5, 5.1, 0, 1);
      disc(cx, cy, 6, 6, 5.0, 0, (x, y, _z, d) => (Math.abs(d - 2.4) < 0.7 || (x - cx) + (y - cy) > 2.2 ? 13 : 12));
      // Postes simples de madeira + sarilho + corda + baldinho
      for (const px of [6, 20]) box(px, px + 1, 13, 14, 1, 19, (x, y, z) => tone3(3, x, y, z, cx, cy, 10));
      box(6, 21, 13, 13, 17, 18, (_x, _y, z) => (z === 18 ? 4 : 3));
      box(13, 14, 13, 13, 11, 17, 7); // corda
      disc(cx, cy, 9, 11, 1.9, 1.2, 2);
      disc(cx, cy, 8, 8, 1.8, 0, 2);
      disc(cx, cy, 10, 10, 1.2, 0, 12);
      // Tufinhos verdes na base
      for (const [fx, fy] of [[5, 18], [21, 9], [19, 21]]) {
        ellip(fx, fy, 2.0, 1.8, 1.8, 1.4, 16);
      }
      return { vol, w, h, count, pal, halfW, halfD };
    }

    if (ph === 2) {
      // Fase 2: Poço Coberto (32x32x34)
      disc(cx, cy, 0, 1, 10.6, 0, (x, y, z) => tone3(6, x, y, z, cx, cy, 0.5));
      disc(cx, cy, 2, 4, 6.2, 0, 1);
      disc(cx, cy, 2, 8, 9.2, 6.2, (x, y, z) => (z === 5 ? 5 : tone3(6, x, y, z, cx, cy, 5)));
      disc(cx, cy, 9, 10, 10.0, 6.0, (x, y, z) => tone3(6, x, y, z, cx, cy, 8));
      disc(cx, cy, 5, 6, 6.1, 0, 1);
      disc(cx, cy, 7, 7, 6.0, 0, (x, y, _z, d) => (Math.abs(d - 3.0) < 0.7 || (x - cx) + (y - cy) > 2.8 ? 13 : 12));
      for (const px of [7, 23]) box(px, px + 1, 15, 16, 1, 22, (x, y, z) => tone3(3, x, y, z, cx, cy, 12));
      box(7, 24, 15, 15, 18, 19, (_x, _y, z) => (z === 19 ? 4 : 3));
      box(25, 26, 15, 16, 17, 19, 2); // manivela
      box(15, 16, 15, 15, 12, 18, 11);
      disc(cx, cy, 9, 9, 2.0, 0, 2);
      disc(cx, cy, 10, 12, 2.1, 1.3, 3);
      disc(cx, cy, 11, 11, 1.3, 0, 13);
      // Telhado duas águas em terracota
      for (let z = 21; z <= 32; z++) {
        const halfY = Math.max(0.8, 8.2 - (z - 21) * 0.72);
        for (let y = 0; y < h; y++) {
          const dy = y - cy;
          if (Math.abs(dy) > halfY) continue;
          for (let x = 5; x <= 26; x++) {
            if (z >= 31 && Math.abs(dy) <= 0.8) put(x, y, z, z === 32 ? 4 : 2);
            else if ((x === 7 || x === 8 || x === 23 || x === 24) && Math.abs(dy) < halfY - 1.1 && z < 31) put(x, y, z, 3);
            else put(x, y, z, (dy > 0 && x % 3 !== 0) ? 10 : 9);
          }
        }
      }
      // Potinho e flores na base
      disc(7, 23, 2, 5, 1.8, 0.8, 9);
      disc(7, 23, 4, 4, 0.9, 0, 12);
      ellip(24, 23, 2.2, 2.0, 1.8, 1.4, 16);
      put(24, 24, 3, 17);
      return { vol, w, h, count, pal, halfW, halfD };
    }

    if (ph === 3) {
      // Fase 3: Fonte de Pedra (36x36x38)
      disc(cx, cy, 0, 1, 12.8, 0, (x, y, z) => tone3(6, x, y, z, cx, cy, 1));
      disc(cx, cy, 2, 2, 11.4, 0, (x, y) => tone3(7, x, y, 2, cx, cy, 2));
      // Bacia octogonal/redonda + água
      disc(cx, cy, 3, 7, 10.6, 8.2, (x, y, z) => tone3(6, x, y, z, cx, cy, 5));
      disc(cx, cy, 8, 8, 11.0, 8.0, 11);
      disc(cx, cy, 3, 5, 8.1, 0, 1);
      disc(cx, cy, 6, 6, 8.1, 0, (x, y, _z, d) => (Math.abs(d - 4.4) < 0.8 || (x - cx) + (y - cy) > 3.5 ? 13 : 12));
      // Pilar central da fonte com jatos de água
      disc(cx, cy, 3, 13, 2.4, 0, (x, y, z) => tone3(6, x, y, z, cx, cy, 8));
      disc(cx, cy, 10, 11, 4.0, 0, 11);
      disc(cx, cy, 12, 12, 3.4, 0, 13);
      for (const [dx, dy] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) {
        box(cx + dx, cx + dx, cy + dy, cy + dy, 7, 11, 13);
      }
      // 4 pilares de pedra nos cantos + 2 lanternas quentes
      for (const [px, py] of [[10, 10], [24, 10], [10, 24], [24, 24]]) {
        box(px, px + 1, py, py + 1, 3, 23, (x, y, z) => tone3(6, x, y, z, cx, cy, 13));
      }
      drawLantern(10, 26, 17, 0);
      drawLantern(25, 26, 17, 0);
      // Cúpula/telhado piramidal em terracota/creme com pináculo dourado
      for (let z = 24; z <= 35; z++) {
        const u = (z - 24) / 11;
        const half = Math.max(1.0, 10.2 * (1 - u));
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const m = Math.max(Math.abs(x - cx), Math.abs(y - cy));
            if (m <= half) {
              put(x, y, z, (x + y) % 4 === 0 ? 11 : ((x - cx) + (y - cy) > 0 ? 10 : 9));
            }
          }
        }
      }
      box(17, 18, 17, 18, 35, 37, (_x, _y, z) => (z === 37 ? 15 : 14));
      // Floreiras ao redor da base
      for (const [fx, fy] of [[7, 25], [28, 25], [7, 10], [28, 10]]) {
        ellip(fx, fy, 2.8, 2.0, 2.0, 1.6, 16);
        put(fx, fy, 4, 17);
      }
      return { vol, w, h, count, pal, halfW, halfD };
    }

    // Fase 4: Oásis Transbordante - Santuário Monumental (40x40x42)
    disc(cx, cy, 0, 1, 15.2, 0, (x, y, z) => tone3(6, x, y, z, cx, cy, 1));
    disc(cx, cy, 2, 2, 13.8, 0, 11);
    // Grande bacia em mármore & arenito
    disc(cx, cy, 3, 7, 12.8, 10.2, (x, y, z) => (z === 7 ? 11 : tone3(7, x, y, z, cx, cy, 5)));
    disc(cx, cy, 3, 5, 10.1, 0, 1);
    disc(cx, cy, 6, 6, 10.1, 0, (x, y, _z, d) => (Math.abs(d - 6.0) < 0.8 || (x - cx) + (y - cy) > 4.0 ? 13 : 12));
    // Vitórias-régias e flores de lótus na água
    for (const [lx, ly] of [[13, 22], [26, 21], [15, 14], [25, 15]]) {
      disc(lx, ly, 6, 6, 1.8, 0, 16);
      put(lx, ly, 7, 17);
    }
    // Torre central em 2 taças transbordando 4 cascatas
    disc(cx, cy, 3, 18, 2.6, 0, 11);
    disc(cx, cy, 11, 12, 5.2, 0, (x, y, z) => (z === 12 ? 11 : tone3(7, x, y, z, cx, cy, 11)));
    disc(cx, cy, 13, 13, 4.4, 0, 13);
    disc(cx, cy, 16, 17, 3.2, 0, 11);
    disc(cx, cy, 18, 18, 2.6, 0, 13);
    for (const [dx, dy] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) {
      box(cx + dx, cx + dx, cy + dy, cy + dy, 7, 13, 13);
      put(cx + Math.round(dx * 0.6), cy + Math.round(dy * 0.6), 17, 13);
    }
    // 4 colunas com capitéis dourados e arcos
    for (const [px, py] of [[11, 11], [27, 11], [11, 27], [27, 27]]) {
      box(px, px + 1, py, py + 1, 3, 24, 11);
      box(px, px + 1, py, py + 1, 23, 24, 14);
    }
    box(11, 28, 11, 12, 25, 26, 11);
    box(11, 28, 27, 28, 25, 26, 11);
    box(11, 12, 11, 28, 25, 26, 11);
    box(27, 28, 11, 28, 25, 26, 11);
    // 4 lanternas quentes nos cantos
    for (const [lx, ly] of [[10, 10], [29, 10], [10, 29], [29, 29]]) {
      put(lx, ly, 24, 17);
      put(lx, ly, 23, 15);
      put(lx, ly, 22, 14);
    }
    // Cúpula turquesa e ouro coroando o Santuário (z=27..41)
    for (let z = 27; z <= 38; z++) {
      const u = (z - 27) / 11;
      const r = Math.max(1.2, 11.4 * Math.cos(u * Math.PI * 0.46));
      disc(cx, cy, z, z, r, 0, (x, y) => {
        if (z === 27 || z === 38) return 14;
        const rib = (Math.abs(x - cx) < 0.7 || Math.abs(y - cy) < 0.7);
        return rib ? 14 : ((x - cx) + (y - cy) > 2 ? 13 : 12);
      });
    }
    box(19, 20, 19, 20, 39, 41, (_x, _y, z) => (z === 41 ? 15 : 14));
    // Jardins externos
    for (const [fx, fy] of [[7, 27], [32, 27], [7, 12], [32, 12]]) {
      ellip(fx, fy, 3.0, 2.3, 2.3, 1.8, 16);
      put(fx, fy, 5, 17);
    }
    return { vol, w, h, count, pal, halfW, halfD };
  }

  function buildLandmarkModel(kind, phase = 1) {
    if (typeof buildSliceSheetFromVoxels !== 'function') return null;
    const raw = buildLandmarkRaw(kind, phase);
    const sheet = buildSliceSheetFromVoxels(raw.vol, raw.w, raw.h, raw.count, raw.pal);
    if (!sheet) return null;
    sheet.halfW = raw.halfW;
    sheet.halfD = raw.halfD;
    sheet.landmarkKind = kind;
    sheet.phase = phase;
    return sheet;
  }

  // quebra-vento (GDD §7.15): uma cerca de varas trançadas, um tile de comprido; vizinhas se emendam
  function buildWindbreakModel() {
    if (typeof buildSliceSheetFromVoxels !== 'function') return null;
    const w = 16;
    const h = 8;
    const count = 16;
    const paletteHex = [
      'rgba(0,0,0,0)',
      '#3B2616', // 1: estaca, sombra
      '#5E3D22', // 2: estaca
      '#7F5631', // 3: estaca, luz / ponta
      '#6E5634', // 4: vara trançada, sombra
      '#9A7A4A', // 5: vara trançada
      '#BFA06A', // 6: vara trançada, luz
      '#8A7442', // 7: palha seca, sombra
      '#C2A55E', // 8: palha seca
      '#5A4A36'  // 9: terra amontoada no pé
    ];
    const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
    const set = (x, y, z, c) => {
      if (x < 0 || y < 0 || z < 0 || x >= w || y >= h || z >= count) return;
      vol[z][y * w + x] = c;
    };
    const hash = (x, y, z) => (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0) % 97 / 97;
    const y0 = 3; // o painel ocupa y0 e y0 + 1
    // terra amontoada no pé, com palha
    for (let x = 0; x < w; x++) {
      for (let y = y0 - 1; y <= y0 + 2; y++) {
        const r = hash(x, y, 1);
        if ((y === y0 - 1 || y === y0 + 2) && r < 0.35) continue;
        set(x, y, 0, r < 0.3 ? 8 : 9);
      }
    }
    // painel de varas: faixas de 2 de altura que passam na frente e atrás das estacas
    for (let z = 1; z <= 11; z++) {
      const band = (z - 1) >> 1;
      const top = ((z - 1) & 1) === 1;
      for (let x = 1; x <= 14; x++) {
        // a borda de cima fica irregular
        if (z === 11 && hash(x, 0, z) < 0.4) continue;
        const front = (((x >> 1) + band) & 1) === 0;
        set(x, y0, z, front ? (top ? 6 : 5) : (top ? 5 : 4));
        set(x, y0 + 1, z, front ? 4 : (top ? 5 : 4));
      }
    }
    // estacas finas que furam o topo
    for (const x of [3, 5, 10, 12]) {
      const top = 12 + Math.floor(hash(x, 2, 3) * 2);
      for (let z = 11; z <= top; z++) set(x, y0 + (x & 1), z, z === top ? 3 : 2);
    }
    // mourões 2×2 nas pontas e no meio
    for (const px of [0, 7, 14]) {
      const top = px === 7 ? 14 : 15;
      for (let z = 0; z <= top; z++) {
        for (let dx = 0; dx < 2; dx++) {
          for (let dy = 0; dy < 2; dy++) {
            if (z === top && (dx + dy) > 0) continue;
            set(px + dx, y0 + dy, z, z === top ? 3 : (dx === 0 && dy === 0 ? 3 : (dy === 1 ? 1 : 2)));
          }
        }
      }
    }
    // tufos de palha seca encostados no pé
    for (const [x, y, hh] of [[2, y0 - 1, 2], [4, y0 + 2, 3], [9, y0 - 1, 3], [12, y0 + 2, 2], [11, y0 - 1, 1]]) {
      for (let z = 1; z <= hh; z++) set(x, y, z, z === hh ? 8 : 7);
    }
    return buildSliceSheetFromVoxels(vol, w, h, count, paletteHex);
  }

  function initWave3ModelsAndMeta() {
    if (typeof propModels === 'undefined') return;

    const tentModel = buildModularHouseModel(0, 0);
    if (tentModel) propModels.hut_tent_0 = tentModel;
    const hutModel = buildModularHouseModel(1, 0);
    if (hutModel) propModels.desert_hut = hutModel;
    for (let pi = 0; pi < PROF_STATION_KEYS.length; pi++) {
      const prof = PROF_STATION_KEYS[pi];
      for (let tier = 0; tier <= 2; tier++) {
        const m = buildProfessionShopModel(prof, tier);
        if (m) propModels['prof_station_' + prof + '_t' + tier] = m;
      }
    }
    // Aliases legados atualizados para o padrão novo
    for (const legacyProf of ['smith', 'oven', 'kiln', 'mason', 'carpenter']) {
      if (propModels['prof_station_' + legacyProf + '_t1']) {
        propModels['stall_' + legacyProf] = propModels['prof_station_' + legacyProf + '_t1'];
      }
    }
    if (propModels.prof_station_lumber_t1) propModels.lumber_yard = propModels.prof_station_lumber_t1;
    if (propModels.prof_station_smith_t2) propModels.shop_booth = propModels.prof_station_smith_t2;
    const warehouseNew = buildLandmarkModel('warehouse', 1);
    if (warehouseNew) propModels.warehouse_ext = warehouseNew;
    const quarryNew = buildLandmarkModel('quarry', 1);
    if (quarryNew) propModels.quarry_cave = quarryNew;
    for (let ph = 1; ph <= 4; ph++) {
      const om = buildLandmarkModel('oasis', ph);
      if (om) propModels['oasis_well_p' + ph] = om;
    }
    if (propModels.oasis_well_p2) propModels.oasis_well = propModels.oasis_well_p2;
    const windbreakModel = buildWindbreakModel();
    if (windbreakModel) {
      propModels.windbreak_fence = windbreakModel;
    }

    // fogueira apagada (GDD §7.15): o mesmo modelo, a brasa vira carvão e a chama some
    const packs = window.__VOXEL_PACKS__ && window.__VOXEL_PACKS__.PROPS_DATA;
    const fireEntry = packs && packs.campfire;
    if (fireEntry && typeof buildSliceSheet === 'function') {
      const pal = fireEntry.palette.slice();
      if (pal.length >= 10) {
        pal[7] = '#3A2F2A';
        pal[8] = 'rgba(0,0,0,0)';
        pal[9] = 'rgba(0,0,0,0)';
        propModels.campfire_out = buildSliceSheet(fireEntry.slices, pal);
      }
    }

    const studio = window.__VOXEL_PACKS__ && window.__VOXEL_PACKS__.DEWKEEPER_STUDIO;
    const playerModel = buildSpeciesChibiSliceSheet(DEFAULT_PLAYER_APPEARANCE);
    if (playerModel) {
      window.customAvatarModels = window.customAvatarModels || {};
      window.customAvatarModels.custom_char_chibi = playerModel;
      if (typeof customAvatarModels !== 'undefined') {
        customAvatarModels.custom_char_chibi = playerModel;
      }
    }
    if (studio && typeof buildSliceSheet === 'function') {
      if (studio.char_chibi && Array.isArray(studio.char_chibi.slices) && Array.isArray(studio.char_chibi.palette)) {
        const chibiModel = buildSliceSheet(studio.char_chibi.slices, studio.char_chibi.palette);
        window.customAvatarModels = window.customAvatarModels || {};
        if (!window.customAvatarModels.custom_char_chibi) {
          window.customAvatarModels.custom_char_chibi = chibiModel;
          if (typeof customAvatarModels !== 'undefined') {
            customAvatarModels.custom_char_chibi = chibiModel;
          }
        }
        // Variações chibi para aldeões: cabelos e roupas diferentes
        const npcVariants = [
          { hair: ['#181414', '#2B2422', '#4D423E'], tunic: ['#1D4E2B', '#2E7D44', '#58B070'] }, // 0: cabelo preto, túnica verde
          { hair: ['#6E2414', '#A83A1E', '#D96B43'], tunic: ['#6B4423', '#9B683B', '#C7925E'] }, // 1: ruivo, túnica couro
          { hair: ['#8C6824', '#C99B3B', '#EED078'], tunic: ['#3B425E', '#5A658C', '#8996BD'] }, // 2: loiro, túnica azul-ardósia
          { hair: ['#4E5561', '#7B8494', '#AEB6C4'], tunic: ['#5E2B22', '#944335', '#C26A5B'] }, // 3: grisalho, túnica ferrugem
          { hair: ['#2B1810', '#4A2B1D', '#754834'], tunic: ['#7A4914', '#B57024', '#E09D4B'] }, // 4: castanho escuro, túnica âmbar
          { hair: ['#5A381E', '#8A5A36', '#BA865D'], tunic: ['#374151', '#525E70', '#7E8C9E'] }, // 5: castanho claro, túnica cinza
          { hair: ['#1F1B24', '#393242', '#645A73'], tunic: ['#78350F', '#B45309', '#F59E0B'] }, // 6: escuro, túnica ocre
          { hair: ['#752E1E', '#B54B33', '#E37C64'], tunic: ['#6B5B45', '#9C876A', '#C9B496'] }  // 7: acobreado, túnica linho
        ];
        for (let vi = 0; vi < npcVariants.length; vi++) {
          const vPal = studio.char_chibi.palette.slice();
          const spec = npcVariants[vi];
          vPal[4] = spec.hair[0]; vPal[5] = spec.hair[1]; vPal[6] = spec.hair[2];
          vPal[7] = spec.tunic[0]; vPal[8] = spec.tunic[1]; vPal[9] = spec.tunic[2];
          const vModel = buildSliceSheet(studio.char_chibi.slices, vPal);
          const vKey = `custom_npc_${vi}`;
          window.customAvatarModels[vKey] = vModel;
          if (typeof customAvatarModels !== 'undefined') customAvatarModels[vKey] = vModel;
        }
      }

      const studioFlora = [
        { propKey: 'dead_tree', studioKey: 'flora_seca', kind: 'dead_tree' },
        { propKey: 'dry_bush', studioKey: 'flora_arbusto_seco', kind: 'dry_bush' },
        { propKey: 'bush_green', studioKey: 'flora_arbusto', kind: 'bush' },
        { propKey: 'bush_bloom', studioKey: 'flora_arbusto_flor', kind: 'bush' },
        { propKey: 'bush_fruit', studioKey: 'flora_arbusto_frut', kind: 'bush' },
        { propKey: 'pine_tree_fruit', studioKey: 'flora_pinheiro_frut', kind: 'pine_tree_fruit' },
        // árvore comum florida (prefixo tree_: queda e folhas pelas cores da copa)
        { propKey: 'tree_comum_flor', studioKey: 'flora_pinheiro_flor', kind: 'tree' }
      ];
      // as 4 espécies (sim/flora.js): adulta e com fruto
      for (const sp of ['algaroba', 'salgueiro', 'cipreste', 'aroeira']) {
        studioFlora.push({ propKey: `tree_${sp}`, studioKey: `flora_${sp}`, kind: 'tree' });
        studioFlora.push({ propKey: `tree_${sp}_fruit`, studioKey: `flora_${sp}_frut`, kind: 'tree' });
      }

      for (let idx = 0; idx < studioFlora.length; idx++) {
        const spec = studioFlora[idx];
        const e = studio[spec.studioKey];
        if (!e || !Array.isArray(e.slices) || !Array.isArray(e.palette)) continue;

        propModels[spec.propKey] = buildSliceSheet(e.slices, e.palette);

        if (typeof PROP_COLLIDER_META !== 'undefined') {
          PROP_COLLIDER_META[spec.propKey] = {
            mode: 'solid',
            // trunkR mede até as raízes espalhadas no chão; o colisor fica só no tronco
            r: spec.kind === 'tree' ? Math.min(5, Math.max(2.5, e.trunkR || 4)) : Math.max(2.5, e.trunkR || 4),
            h: e.count,
            shadowR: Math.max(6, (e.crownR || 8) * 0.75)
          };
        }

        const isTreeKind = spec.kind === 'pine_tree_fruit' || spec.kind === 'tree';
        if (typeof FOLIAGE_META !== 'undefined' && (spec.kind === 'bush' || isTreeKind)) {
          const isTree = isTreeKind;
          FOLIAGE_META[spec.propKey] = {
            isFoliage: true,
            rigidity: isTree ? 0.62 : 0.25,
            windScale: isTree ? 3.2 : 2.6,
            pushRadius: Math.max(10, (e.crownR || 8) * 0.7),
            pushStrength: isTree ? 3.5 : 6.5,
            leafColors: e.palette.slice(4, 8).filter(Boolean)
          };
        }

        if (typeof DESTRUCTIBLE_META !== 'undefined') {
          if (spec.kind === 'dead_tree') {
            DESTRUCTIBLE_META[spec.propKey] = {
              mode: 'chop',
              hp: 2,
              zCut: Math.max(4, Math.round(e.count * 0.12)),
              drops: 1,
              dropKey: 'wood_log',
              bestTool: 'tool_axe',
              colors: e.palette.slice(1, 4)
            };
          } else if (spec.kind === 'dry_bush') {
            DESTRUCTIBLE_META[spec.propKey] = {
              mode: 'trim',
              hp: 1,
              drops: 0,
              bestTool: 'tool_hoe',
              colors: e.palette.slice(1, 4)
            };
          } else if (spec.kind === 'bush') {
            DESTRUCTIBLE_META[spec.propKey] = {
              mode: 'trim',
              hp: 2,
              drops: 0,
              bestTool: 'tool_hoe',
              colors: e.palette.slice(4, 9).filter(Boolean)
            };
          } else if (isTreeKind) {
            DESTRUCTIBLE_META[spec.propKey] = {
              mode: 'chop',
              hp: 3,
              zCut: Math.max(4, Math.round(e.count * 0.12)),
              drops: 2,
              dropKey: 'wood_log',
              bestTool: 'tool_axe',
              colors: e.palette.slice(1, 12).filter(Boolean)
            };
          }
        }
      }
    }

    // Wave 3b: Cozy Nature & Village Micro-Props (substitui legados studio/props-data)
    const cozyProps = (typeof DewKeeperNatureProps !== 'undefined' && typeof buildSliceSheetFromVoxels === 'function')
      ? DewKeeperNatureProps.buildAll(buildSliceSheetFromVoxels)
      : null;
    if (cozyProps) {
      for (const [key, entry] of Object.entries(cozyProps)) {
        if (!entry || !entry.model) continue;
        propModels[key] = entry.model;
        const m = entry.meta || {};
        if (typeof FOLIAGE_META !== 'undefined' && (m.kind === 'tree' || m.kind === 'bush' || m.kind === 'scrub')) {
          FOLIAGE_META[key] = {
            isFoliage: true,
            rigidity: m.kind === 'tree' ? 0.62 : (m.kind === 'scrub' ? 0.28 : 0.35),
            windScale: m.kind === 'tree' ? 2.8 : 2.0,
            pushRadius: m.crownR || (m.kind === 'tree' ? 12 : 7),
            pushStrength: m.kind === 'tree' ? 2.5 : 4.0,
            leafColors: m.leafColors || ['#52934B', '#7BC066']
          };
        }
        if (typeof DESTRUCTIBLE_META !== 'undefined') {
          const colors = (m.chopColors && m.chopColors.length)
            ? m.chopColors
            : (entry.raw && Array.isArray(entry.raw.pal) ? entry.raw.pal.slice(1).filter(Boolean) : ['#6B4C38', '#52934B']);
          if (DESTRUCTIBLE_META[key]) {
            DESTRUCTIBLE_META[key].colors = colors;
            if (m.zCut) DESTRUCTIBLE_META[key].zCut = m.zCut;
          } else if (m.kind === 'tree' || m.kind === 'dead_tree' || m.kind === 'stump' || m.kind === 'cactus') {
            DESTRUCTIBLE_META[key] = {
              mode: 'chop',
              hp: m.kind === 'tree' ? 3 : 2,
              zCut: m.zCut || 4,
              drops: Array.isArray(m.drops) ? m.drops.length : 1,
              dropKey: 'wood_log',
              bestTool: 'tool_axe',
              colors
            };
          }
        }
      }
    }

    if (typeof PROP_COLLIDER_META !== 'undefined') {
      PROP_COLLIDER_META.desert_hut = { mode: 'box', halfW: 15.5, halfD: 15.5, h: 45, shadowR: 22 };
      PROP_COLLIDER_META.hut_tent_0 = { mode: 'box', halfW: 13.5, halfD: 13.5, h: 34, shadowR: 18 };
      PROP_COLLIDER_META.hut_straw_1 = { mode: 'box', halfW: 14.5, halfD: 14.5, h: 40, shadowR: 20 };
      PROP_COLLIDER_META.hut_wood_2 = { mode: 'box', halfW: 14.5, halfD: 14.5, h: 44, shadowR: 21 };
      PROP_COLLIDER_META.hut_stone_4 = { mode: 'box', halfW: 15.5, halfD: 15.5, h: 38, shadowR: 22 };
      PROP_COLLIDER_META.shop_booth = { mode: 'box', halfW: 15.0, halfD: 15.0, h: 36, shadowR: 21 };
      for (let pi = 0; pi < PROF_STATION_KEYS.length; pi++) {
        const prof = PROF_STATION_KEYS[pi];
        PROP_COLLIDER_META['prof_station_' + prof + '_t0'] = { mode: 'box', halfW: 10.0, halfD: 10.0, h: 24, shadowR: 13 };
        PROP_COLLIDER_META['prof_station_' + prof + '_t1'] = { mode: 'box', halfW: 12.0, halfD: 12.0, h: 28, shadowR: 16 };
        PROP_COLLIDER_META['prof_station_' + prof + '_t2'] = { mode: 'box', halfW: 15.0, halfD: 15.0, h: 36, shadowR: 21 };
      }
      PROP_COLLIDER_META.windbreak_fence = { mode: 'box', halfW: 7.5, halfD: 1.5, h: 13, shadowR: 7 };
      PROP_COLLIDER_META.oasis_well_p1 = { mode: 'solid', r: 8.5, h: 26, shadowR: 13 };
      PROP_COLLIDER_META.oasis_well_p2 = { mode: 'solid', r: 9.5, h: 34, shadowR: 16 };
      PROP_COLLIDER_META.oasis_well_p3 = { mode: 'solid', r: 11.5, h: 38, shadowR: 19 };
      PROP_COLLIDER_META.oasis_well_p4 = { mode: 'solid', r: 13.0, h: 42, shadowR: 22 };
      PROP_COLLIDER_META.oasis_well = PROP_COLLIDER_META.oasis_well_p2;
      PROP_COLLIDER_META.coconut_palm = { mode: 'solid', r: 3.5, h: 44, shadowR: 16 };
      PROP_COLLIDER_META.quarry_cave = { mode: 'box', halfW: 13.5, halfD: 13.5, h: 32, shadowR: 18 };
      PROP_COLLIDER_META.warehouse_ext = { mode: 'box', halfW: 16.0, halfD: 16.0, h: 40, shadowR: 23 };
      PROP_COLLIDER_META.stall_smith = PROP_COLLIDER_META.prof_station_smith_t1;
      PROP_COLLIDER_META.stall_oven = PROP_COLLIDER_META.prof_station_oven_t1;
      PROP_COLLIDER_META.stall_kiln = PROP_COLLIDER_META.prof_station_kiln_t1;
      PROP_COLLIDER_META.stall_mason = PROP_COLLIDER_META.prof_station_mason_t1;
      PROP_COLLIDER_META.stall_carpenter = PROP_COLLIDER_META.prof_station_carpenter_t1;
      PROP_COLLIDER_META.lumber_yard = PROP_COLLIDER_META.prof_station_lumber_t1;
      PROP_COLLIDER_META.bench_wood = { mode: 'box', halfW: 8.5, halfD: 4.0, h: 12, shadowR: 7 };
      PROP_COLLIDER_META.water_pot = { mode: 'solid', r: 4.0, h: 14, shadowR: 5 };
      PROP_COLLIDER_META.cactus_saguaro = { mode: 'solid', r: 3.8, h: 26, shadowR: 7 };
      PROP_COLLIDER_META.desert_scrub = { mode: 'none', r: 3.0, h: 10, shadowR: 5 };
      PROP_COLLIDER_META.crop_plot_0 = { mode: 'none', r: 4.0, h: 8, shadowR: 5 };
      PROP_COLLIDER_META.crop_plot_1 = { mode: 'none', r: 4.0, h: 10, shadowR: 5 };
      PROP_COLLIDER_META.crop_plot_2 = { mode: 'none', r: 4.0, h: 14, shadowR: 6 };
      PROP_COLLIDER_META.street_torch = { mode: 'solid', r: 2.5, h: 22, shadowR: 4 };
      PROP_COLLIDER_META.campfire = { mode: 'solid', r: 4.8, h: 16, shadowR: 6 };
      PROP_COLLIDER_META.campfire_out = { mode: 'solid', r: 4.8, h: 10, shadowR: 6 };
      PROP_COLLIDER_META.tree_stump = { mode: 'solid', r: 3.6, h: 10, shadowR: 5 };
      PROP_COLLIDER_META.dead_tree = { mode: 'solid', r: 3.0, h: 24, shadowR: 6 };
      PROP_COLLIDER_META.coconut_palm = { mode: 'solid', r: 3.0, h: 32, shadowR: 9 };
      for (const tk of ['tree_algaroba', 'tree_salgueiro', 'tree_cipreste', 'tree_aroeira']) {
        PROP_COLLIDER_META[tk] = { mode: 'solid', r: 3.4, h: 28, shadowR: 9 };
        PROP_COLLIDER_META[tk + '_fruit'] = { mode: 'solid', r: 3.4, h: 28, shadowR: 9 };
      }
      for (const bk of ['bush_green', 'bush_bloom', 'bush_fruit', 'dry_bush']) {
        PROP_COLLIDER_META[bk] = { mode: 'none', r: 3.2, h: 12, shadowR: 6 };
      }
    }

    if (typeof FOLIAGE_META !== 'undefined') {
      if (!FOLIAGE_META.coconut_palm) {
        FOLIAGE_META.coconut_palm = {
          isFoliage: true,
          rigidity: 0.58,
          windScale: 3.6,
          pushRadius: 12,
          pushStrength: 3.2,
          leafColors: ['#276B33', '#3AA14A', '#5EC464']
        };
      }
      if (!FOLIAGE_META.desert_scrub) {
        FOLIAGE_META.desert_scrub = {
          isFoliage: true,
          rigidity: 0.25,
          windScale: 2.2,
          pushRadius: 7,
          pushStrength: 4.5,
          leafColors: ['#7E7946', '#9B9458', '#C2A55E']
        };
      }
    }

    if (typeof DESTRUCTIBLE_META !== 'undefined' && DESTRUCTIBLE_META.pine_tree) {
      DESTRUCTIBLE_META.pine_tree.drops = 2;
    }
  }

  initWave3ModelsAndMeta();

  // fogueira acesa ou apagada (sem lenha na vila)
  function shadeHex(hex, mul) {
    if (!hex || typeof hex !== 'string' || hex[0] !== '#') return '#CCCCCC';
    const n = parseInt(hex.slice(1), 16);
    if (!Number.isFinite(n)) return '#CCCCCC';
    const r0 = (n >> 16) & 255;
    const g0 = (n >> 8) & 255;
    const b0 = n & 255;
    // Leve deslocamento quente na luz e frio na sombra (como rampa OKLab)
    const warm = mul > 1 ? 8 : (mul < 1 ? -6 : 0);
    const cool = mul < 1 ? 8 : (mul > 1 ? -4 : 0);
    const clamp8 = (v) => Math.max(0, Math.min(255, Math.round(v)));
    const r = clamp8(r0 * mul + warm);
    const g = clamp8(g0 * mul);
    const b = clamp8(b0 * mul + cool);
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }

  function buildSpeciesChibiSliceSheet(app, opts = {}) {
    if (typeof buildSliceSheetFromVoxels !== 'function' || !app) return null;
    const w = 16, h = 16, count = 22;
    const sp = app.species || 'human';
    let hs = app.hairStyle || 'short';
    let hat = app.hat;
    if (hat === undefined) {
      if (hs === 'straw_hat' || hs === 'turban') {
        hat = hs;
        hs = 'short';
      } else {
        hat = 'none';
      }
    }
    const skinM = app.skin || '#E5B28A';
    const hairM = app.hairColor || '#5A3825';
    const outM = app.outfitColor || '#0F766E';
    const accM = app.accent || '#E2BC68';
    const pantsM = app.pantsColor || '#3B2A1E';
    const hatM = app.hatColor || (hat === 'turban' ? '#E2E8F0' : '#E2BC68');
    const pal = [
      'rgba(0,0,0,0)',
      '#181210',             // 1: olhos
      '#3B2314',             // 2: botas / cinto sombra
      '#6E4226',             // 3: botas / cinto luz
      shadeHex(skinM, 0.78), // 4: pele sombra
      skinM,                 // 5: pele base
      shadeHex(skinM, 1.12), // 6: pele luz
      shadeHex(hairM, 0.74), // 7: cabelo sombra
      hairM,                 // 8: cabelo base
      shadeHex(hairM, 1.18), // 9: cabelo luz
      shadeHex(outM, 0.75),  // 10: roupa sombra
      outM,                  // 11: roupa base
      shadeHex(outM, 1.18),  // 12: roupa luz
      shadeHex(accM, 0.78),  // 13: detalhe/chifre/cauda sombra
      accM,                  // 14: detalhe/chifre/cauda base
      shadeHex(accM, 1.15),  // 15: detalhe/chifre/cauda luz
      '#E2BC68',             // 16: fivela
      '#B4412D',             // 17: fita chapéu / nariz porquinho
      '#E2E8F0',             // 18: branco neutro
      '#FACC15',             // 19: olho lagarto / ouro
      '#F48FB1',             // 20: bochechinha / orelha interna
      shadeHex(pantsM, 0.78), // 21: calça sombra
      pantsM,                 // 22: calça base
      shadeHex(pantsM, 1.15), // 23: calça luz
      shadeHex(hatM, 0.76),   // 24: chapéu sombra
      hatM,                   // 25: chapéu base
      shadeHex(hatM, 1.15),   // 26: chapéu luz
      '#2E7D32'               // 27: folhas coroa de flores
    ];
    const cx = 7.5, cy = 7.5;
    const tone = (baseIdx, x, y, z, zMid = 8) => {
      const l = (x - cx) * 0.45 + (y - cy) * 0.55 + (z - zMid) * 0.25;
      return l > 1.1 ? baseIdx + 1 : (l < -1.1 ? baseIdx - 1 : baseIdx);
    };

    const buildPose = (pose) => {
      const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
      const put = (x, y, z, c) => {
        const ix = Math.round(x), iy = Math.round(y), iz = Math.round(z);
        if (ix >= 0 && ix < w && iy >= 0 && iy < h && iz >= 0 && iz < count) {
          vol[iz][iy * w + ix] = c;
        }
      };
      const fill = (x0, x1, y0, y1, z0, z1, cFn) => {
        for (let z = z0; z <= z1; z++) {
          if (z < 0 || z >= count) continue;
          const sl = vol[z];
          for (let y = y0; y <= y1; y++) {
            if (y < 0 || y >= h) continue;
            for (let x = x0; x <= x1; x++) {
              if (x < 0 || x >= w) continue;
              const val = typeof cFn === 'function' ? cFn(x, y, z) : cFn;
              if (val > 0) sl[y * w + x] = val;
            }
          }
        }
      };

      const lFootDy = pose === -1 ? 2 : (pose === 1 ? -1 : 0);
      const rFootDy = pose === 1 ? 2 : (pose === -1 ? -1 : 0);
      const lFootDz = pose === -1 ? 1 : 0;
      const rFootDz = pose === 1 ? 1 : 0;
      const lLegShift = Math.sign(lFootDy);
      const rLegShift = Math.sign(rFootDy);

      // Botinhas (2 slices z=0..1) e perninhas (z=2..5) proporcionais ao Editor
      fill(5, 6, 6 + lFootDy, 9 + lFootDy, lFootDz, 1 + lFootDz, (_x, y, z) => (z === 1 + lFootDz && y === 9 + lFootDy) ? 3 : 2);
      fill(9, 10, 6 + rFootDy, 9 + rFootDy, rFootDz, 1 + rFootDz, (_x, y, z) => (z === 1 + rFootDz && y === 9 + rFootDy) ? 3 : 2);
      fill(5, 6, 6 + lLegShift, 8 + lLegShift, 2, 5, (x, y, z) => tone(22, x, y, z, 4));
      fill(9, 10, 6 + rLegShift, 8 + rLegShift, 2, 5, (x, y, z) => tone(22, x, y, z, 4));

      // Túnica arredondada (z = 6..10) + cinto em z = 6 + fivela na frente (+y)
      fill(4, 11, 5, 10, 6, 10, (x, y, z) => {
        const dx = x - cx, dy = y - cy;
        if (Math.abs(dx) >= 3.3 && Math.abs(dy) >= 2.3) return 0;
        if (z === 6) return (y >= 9 && Math.abs(dx) <= 1.0) ? 16 : 2;
        if (z === 10 && y >= 9 && Math.abs(dx) <= 1.0) return tone(5, x, y, z, 10);
        return tone(11, x, y, z, 8);
      });

      // Bracinhos arredondados em balanço oposto às pernas (z = 6..9)
      const lArmDy = pose === 1 ? 1 : (pose === -1 ? -1 : 0);
      const rArmDy = -lArmDy;
      fill(3, 4, 7 + lArmDy, 8 + lArmDy, 6, 9, (x, y, z) => (z >= 8 ? tone(11, x, y, z, 8) : tone(5, x, y, z, 7)));
      fill(11, 12, 7 + rArmDy, 8 + rArmDy, 6, 9, (x, y, z) => (z >= 8 ? tone(11, x, y, z, 8) : tone(5, x, y, z, 7)));

      // Cabeça elipsoide fofa (z = 11..17) mais cheinha para casar com o Editor
      for (let z = 11; z <= 17; z++) {
        const dz = (z - 14.0) / 3.7;
        for (let y = 3; y <= 12; y++) {
          const dy = (y - cy) / 4.2;
          for (let x = 3; x <= 12; x++) {
            const dx = (x - cx) / 4.4;
            if (dx * dx + dy * dy + dz * dz <= 1.08) {
              let c = tone(5, x, y, z, 14);
              if (y === 11 && (x === 6 || x === 9) && (z === 13 || z === 14)) {
                c = 1;
              } else if ((sp === 'human' || sp === 'pigkin') && y === 10 && z === 13 && (x === 5 || x === 10)) {
                c = 20;
              }
              vol[z][y * w + x] = c;
            }
          }
        }
      }
      // Volume +1px nos olhos pretos em y = 12 para eliminar flicker sem ficar amarelo no lagarto
      {
        put(6, 12, 13, 1); put(6, 12, 14, 1);
        put(9, 12, 13, 1); put(9, 12, 14, 1);
      }

      // Cabelo para human e horned (exceto bald)
      if ((sp === 'human' || sp === 'horned') && hs !== 'bald') {
        for (let z = 13; z <= 18; z++) {
          const dz = (z - 14.4) / 3.8;
          for (let y = 3; y <= 11; y++) {
            const dy = (y - cy) / 4.3;
            for (let x = 3; x <= 12; x++) {
              const dx = (x - cx) / 4.5;
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 <= 1.08 && (z >= 16 || y <= 6 || (z === 15 && (x <= 4 || x >= 11)))) {
                vol[z][y * w + x] = tone(8, x, y, z, 16);
              }
            }
          }
        }
        if (hs === 'bun') {
          fill(6, 9, 3, 5, 17, 20, (x, y, z) => tone(8, x, y, z, 18));
        } else if (hs === 'ponytail') {
          fill(6, 9, 2, 4, 11, 16, (x, y, z) => tone(8, x, y, z, 14));
        } else if (hs === 'curly') {
          fill(3, 12, 3, 11, 15, 19, (x, y, z) => Math.hypot(x - cx, y - cy) <= 4.8 && (z >= 17 || y <= 7 || x <= 4 || x >= 11) ? tone(8, x, y, z, 17) : 0);
        } else if (hs === 'long') {
          fill(4, 11, 3, 5, 10, 17, (x, y, z) => tone(8, x, y, z, 14));
          fill(3, 4, 6, 8, 11, 15, (x, y, z) => tone(8, x, y, z, 13));
          fill(11, 12, 6, 8, 11, 15, (x, y, z) => tone(8, x, y, z, 13));
        }
      }

      // Traços corporais e faciais de cada espécie (sem orelhas/chifres que atravessam chapéus)
      if (sp === 'wolf') {
        fill(7, 8, 11, 12, 11, 12, 14);
        put(7, 13, 12, 1); put(8, 13, 12, 1);
        fill(7, 8, 2, 4, 4, 7, (x, y, z) => z >= 6 ? 15 : 5);
      } else if (sp === 'pigkin') {
        fill(6, 9, 11, 12, 11, 12, 15);
        fill(7, 8, 12, 13, 11, 12, 15);
        put(7, 13, 12, 17); put(8, 13, 12, 17);
        fill(3, 4, 7, 9, 16, 18, 4); fill(11, 12, 7, 9, 16, 18, 6);
        put(7, 4, 5, 14); put(8, 3, 6, 15);
      } else if (sp === 'lizard') {
        // Focinho largo com 2 narinas amarelas e cauda robusta coerente com o Editor
        fill(5, 10, 11, 13, 11, 13, (x, y, z) => tone(5, x, y, z, 12));
        put(6, 13, 13, 19); put(9, 13, 13, 19);
        for (let z = 15; z <= 17; z++) { put(7, z < 17 ? 5 : 6, z, 14); put(8, z < 17 ? 5 : 6, z, 15); }
        fill(6, 9, 2, 5, 2, 5, (x, y, z) => tone(5, x, y, z, 3));
        fill(7, 8, 0, 2, 1, 3, 14);
      } else if (sp === 'horned') {
        put(7, 4, 4, 14); put(8, 3, 3, 13);
      }

      // Chapéus universais para TODAS as 5 espécies
      if (hat && hat !== 'none') {
        if (hat === 'straw_hat') {
          fill(2, 13, 2, 13, 17, 17, (x, y) => Math.hypot(x - cx, y - cy) <= 5.8 ? 25 : 0);
          fill(4, 11, 4, 11, 18, 20, (x, y, z) => Math.hypot(x - cx, y - cy) <= (z === 20 ? 2.8 : 3.9) ? (z === 18 ? 17 : tone(25, x, y, z, 19)) : 0);
        } else if (hat === 'turban') {
          fill(3, 12, 3, 12, 16, 19, (x, y, z) => Math.hypot(x - cx, y - cy) <= 4.6 ? tone(25, x, y, z, 18) : 0);
          put(7, 11, 18, 14); put(8, 11, 18, 14); put(7, 11, 19, 15);
        } else if (hat === 'bandana') {
          fill(3, 12, 3, 11, 15, 18, (x, y, z) => Math.hypot(x - cx, y - cy) <= 4.4 && z >= 16 ? tone(25, x, y, z, 17) : 0);
          fill(6, 9, 2, 4, 13, 16, () => 24);
        } else if (hat === 'cap') {
          fill(3, 12, 3, 11, 16, 19, (x, y, z) => Math.hypot(x - cx, y - cy) <= 4.5 && z >= 17 ? tone(25, x, y, z, 18) : 0);
          fill(5, 10, 10, 13, 16, 17, 24);
        } else if (hat === 'flower_crown') {
          fill(3, 12, 3, 12, 16, 17, (x, y) => { const r = Math.hypot(x - cx, y - cy); return (r >= 3.3 && r <= 4.8) ? 27 : 0; });
          put(5, 11, 17, 25); put(10, 11, 17, 25); put(4, 7, 17, 20); put(11, 7, 17, 19); put(7, 4, 17, 25); put(8, 4, 17, 20);
        }
      }

      // Orelhas de lobo e chifres estampados DEPOIS dos chapéus para atravessá-los
      if (sp === 'wolf') {
        fill(4, 5, 6, 8, 17, 20, (x, y, z) => z === 20 ? 6 : 5);
        fill(10, 11, 6, 8, 17, 20, (x, y, z) => z === 20 ? 6 : 5);
        put(5, 8, 19, 20); put(10, 8, 19, 20);
      } else if (sp === 'horned') {
        put(4, 7, 17, 14); put(3, 7, 18, 14); put(2, 7, 19, 15); put(3, 6, 20, 15);
        put(11, 7, 17, 14); put(12, 7, 18, 14); put(13, 7, 19, 15); put(12, 6, 20, 15);
      }
      return buildSliceSheetFromVoxels(vol, w, h, count, pal);
    };

    const idleSheet = buildPose(0);
    if (!idleSheet) return null;
    if (opts && opts.lazyWalk) {
      idleSheet.walkFrames = [idleSheet, idleSheet, idleSheet];
      setTimeout(() => {
        const stepLSheet = buildPose(-1);
        const stepRSheet = buildPose(1);
        if (stepLSheet && stepRSheet) {
          idleSheet.walkFrames = [idleSheet, stepLSheet, stepRSheet];
        }
      }, 50);
      return idleSheet;
    }
    const stepLSheet = buildPose(-1);
    const stepRSheet = buildPose(1);
    idleSheet.walkFrames = [idleSheet, stepLSheet || idleSheet, stepRSheet || idleSheet];
    return idleSheet;
  }

  function isNightFireWindow(simWorld) {
    if (!simWorld || simWorld.firesLit === false) return false;
    const tod = simWorld.timeOfDay ?? 12;
    return tod >= 18 || tod < 6;
  }

  function campfireKey(simWorld) {
    return (!isNightFireWindow(simWorld) && typeof propModels !== 'undefined' && propModels.campfire_out)
      ? 'campfire_out'
      : 'campfire';
  }

  function houseModelKeyForLevel(level, cellIdx = 0) {
    const lv = Math.max(0, Math.min(4, Math.floor(Number(level) || 0)));
    const countVariants = IS_MOBILE_COARSE ? (lv === 0 ? 1 : 3) : (lv === 0 ? 4 : 12);
    const vIdx = ((Math.abs(cellIdx) * 2654435761) >>> 0) % countVariants;
    const varKey = `hut_lv${lv}_v${vIdx}`;
    if (typeof propModels !== 'undefined') {
      if (!propModels[varKey]) {
        const built = buildModularHouseModel(lv, vIdx);
        if (built) {
          propModels[varKey] = built;
          if (typeof PROP_COLLIDER_META !== 'undefined') {
            const hw = Math.max(12.5, (built.halfW || 15.0) - 0.5);
            const hd = Math.max(12.5, (built.halfD || 15.0) - 0.5);
            PROP_COLLIDER_META[varKey] = {
              mode: 'box',
              halfW: hw,
              halfD: hd,
              h: built.count || 42,
              shadowR: Math.round(Math.hypot(hw, hd))
            };
          }
        }
      }
      if (propModels[varKey]) return varKey;
    }
    return (typeof propModels !== 'undefined' && propModels.hut_tent_0) ? 'hut_tent_0' : 'desert_hut';
  }

  function stallTierAtCell(simWorld, gx, gy) {
    if (!simWorld || !Array.isArray(simWorld.lots)) return 0;
    for (let i = 0; i < simWorld.lots.length; i++) {
      const lot = simWorld.lots[i];
      if (!lot || lot.hutIdx < 0 || !Array.isArray(lot.modules)) continue;
      for (let m = 0; m < lot.modules.length; m++) {
        const mod = lot.modules[m];
        if (gx >= mod.x && gx < mod.x + 9 && gy >= mod.y && gy < mod.y + 9) {
          const lv = simWorld.hutLevel ? (simWorld.hutLevel[lot.hutIdx] || 0) : 0;
          return lv >= 4 ? 2 : (lv >= 2 ? 1 : 0);
        }
      }
    }
    return 0;
  }

  function syncCellProp(simWorld, gx, gy) {
    const size = simWorld.size;
    const i = gy * size + gx;
    removeManagedProp(i);

    const cxMx = gx * CELL_SUB + 2;
    const cyMy = gy * CELL_SUB + 2;
    if (cxMx < 0 || cyMy < 0 || cxMx >= mw || cyMy >= mh || voidMask[cyMy * mw + cxMx] === 1) return;

    const st = simWorld.struct[i];
    const fl = simWorld.flora ? simWorld.flora[i] : 0;
    const v = simWorld.veg[i];
    const m = simWorld.mat[i];
    const w = simWorld.water[i];
    if (isSimWater(m, w)) return;

    if (st === 7) {
      const phase = Math.max(1, Math.min(4, Math.floor(simWorld.oasisPhase || 1)));
      const pKey = 'oasis_well_p' + phase;
      const wellModel = (typeof propModels !== 'undefined' && propModels[pKey])
        ? pKey
        : ((typeof propModels !== 'undefined' && propModels.oasis_well) ? 'oasis_well' : 'stone_lantern');
      const wellSpec = { modelKey: wellModel, scale: 1.0, isFire: false, harvestKind: null };
      if (phase >= 3 && simWorld.firesLit !== false) {
        wellSpec.light = {
          z: 20,
          radius: phase >= 4 ? 46 : 34,
          color: phase >= 4 ? [190, 240, 230] : [255, 205, 130]
        };
      }
      spawnManaged(i, gx, gy, [wellSpec]);
    } else if (st === 4) {
      const lv = simWorld.hutLevel ? (simWorld.hutLevel[i] || 0) : 0;
      const hutKey = (typeof propModels !== 'undefined') ? houseModelKeyForLevel(lv, i) : 'stone_lantern';
      const isPlayerHut = Array.isArray(simWorld.lots) && simWorld.lots.some((l) => l && l.job === 'player_hut' && l.hutIdx === i);
      const baseRot = (simWorld.structRot ? simWorld.structRot[i] & 3 : (gx + gy) % 2) * (Math.PI * 0.5);
      // Casas dos aldeões em 4 direções cardinais (90°) para manter fachadas e contornos nítidos
      const organicRot = isPlayerHut ? baseRot : ((((i * 2654435761) >>> 24) & 3) * (Math.PI * 0.5));
      const houseSpec = { modelKey: hutKey, scale: 1.0, angle: organicRot };
      if (simWorld.firesLit !== false) {
        if (lv === 0) {
          houseSpec.light = { ox: 0, oy: 7, z: 9, radius: 22, color: [255, 198, 118], flicker: true, warmCore: true };
        } else if (lv === 1) {
          houseSpec.lights = [
            { ox: -4, oy: 9, z: 11, radius: 25, color: [255, 206, 128], flicker: false, warmCore: true },
            { ox: 4, oy: 9, z: 11, radius: 25, color: [255, 206, 128], flicker: false, warmCore: true }
          ];
        } else {
          const wr = lv >= 4 ? 36 : 30;
          houseSpec.lights = [
            { ox: -5, oy: 10, z: 13, radius: wr, color: [255, 208, 132], flicker: false, warmCore: true },
            { ox: 5, oy: 10, z: 13, radius: wr, color: [255, 208, 132], flicker: false, warmCore: true }
          ];
          houseSpec.smoke = {
            ox: 6, oy: -4,
            z: lv >= 4 ? 38 : (lv >= 3 ? 34 : 30),
            rate: lv >= 3 ? 2.1 : 1.5,
            color: '#E8E0D6',
            size: 2
          };
        }
      }
      const specs = [houseSpec];
      if (Array.isArray(simWorld.hutUpgrades) && simWorld.hutUpgrades.some((u) => u && u.hutIdx === i)) {
        specs.push({ modelKey: 'hay_bale', scale: 0.45, ox: 3.4, oy: -2.0 });
      }
      spawnManaged(i, gx, gy, specs);
    } else if (st === 1) {
      // de dia apaga (06h-19h); à noite (19h-06h) acende se houver lenha
      const nightOn = isNightFireWindow(simWorld);
      spawnManaged(i, gx, gy, [
        {
          modelKey: campfireKey(simWorld),
          scale: 0.78,
          isFire: nightOn,
          light: nightOn ? { z: 9, radius: 38, color: [255, 184, 88], flicker: true, warmCore: true } : null,
          smoke: nightOn ? { ox: 0, oy: 0, z: 13, rate: 2.6, color: '#DDD5CC', size: 2 } : null
        }
      ]);
    } else if (st === 2) {
      const nightOn = isNightFireWindow(simWorld);
      const specs = [{
        modelKey: campfireKey(simWorld),
        scale: 0.78,
        isFire: nightOn,
        light: nightOn ? { z: 9, radius: 38, color: [255, 184, 88], flicker: true, warmCore: true } : null,
        smoke: nightOn ? { ox: 0, oy: 0, z: 13, rate: 2.6, color: '#DDD5CC', size: 2 } : null
      }];
      for (let b = 0; b < 5; b++) {
        const ang = (b * Math.PI * 2) / 5 + 0.35;
        specs.push({
          modelKey: 'boulder_large',
          scale: 0.22,
          angle: ang,
          ox: Math.cos(ang) * 3.4,
          oy: Math.sin(ang) * 3.4
        });
      }
      spawnManaged(i, gx, gy, specs);
    } else if (st === 3) {
      const fenceKey = (typeof propModels !== 'undefined' && propModels.windbreak_fence) ? 'windbreak_fence' : 'hay_bale';
      spawnManaged(i, gx, gy, [
        // a cerca corre na direção de structRot (0: leste-oeste, 1: norte-sul, ...)
        { modelKey: fenceKey, scale: 1.0, angle: (simWorld.structRot ? simWorld.structRot[i] & 3 : 0) * (Math.PI * 0.5) }
      ]);
    } else if (st === 5) {
      spawnManaged(i, gx, gy, [
        { modelKey: 'boulder_large', scale: 0.72, harvestKind: 'ruin', hp: 2 },
        { modelKey: 'tree_stump', scale: 0.75, ox: 3.5, oy: 2.2, harvestKind: null }
      ]);
    } else if (st === 6) {
      spawnManaged(i, gx, gy, [
        { modelKey: 'tree_stump', scale: 0.82 }
      ]);
    } else if (st === 8) {
      const growth = simWorld.crops ? simWorld.crops[i] : 0.2;
      const mulched = simWorld.cropMulch && simWorld.cropMulch[i] === 1;
      const specs = [];
      if (mulched) specs.push({ modelKey: 'hay_bale', scale: 0.42, ox: -4.8, oy: -2.2 });
      const plotKey = growth >= 0.85 ? 'crop_plot_2' : (growth >= 0.45 ? 'crop_plot_1' : 'crop_plot_0');
      specs.push({
        modelKey: (typeof propModels !== 'undefined' && propModels[plotKey]) ? plotKey : (growth >= 0.85 ? 'bush_berry' : 'flower_tuft'),
        scale: 0.95
      });
      spawnManaged(i, gx, gy, specs);
    } else if (st === 9 || st === 10 || st === 11 || st === 15 || st === 16 || st === 17) {
      const PROF_BY_STRUCT = {
        9: 'kiln',
        10: 'oven',
        11: 'smith',
        15: 'mason',
        16: 'carpenter',
        17: 'lumber'
      };
      const prof = PROF_BY_STRUCT[st];
      const tier = stallTierAtCell(simWorld, gx, gy);
      const angle = (simWorld.structRot ? (simWorld.structRot[i] & 3) : 0) * (Math.PI * 0.5);
      const stationKey = 'prof_station_' + prof + '_t' + tier;
      const legacyKey = prof === 'lumber' ? 'lumber_yard' : ('stall_' + prof);
      const modelKey = (typeof propModels !== 'undefined' && propModels[stationKey])
        ? stationKey
        : ((typeof propModels !== 'undefined' && propModels[legacyKey]) ? legacyKey : 'boulder_large');
      const hasWarmLight = simWorld.firesLit !== false && (tier >= 1 || prof === 'smith' || prof === 'oven' || prof === 'kiln');
      const spec = { modelKey, scale: 1.0, angle };
      if (hasWarmLight) {
        spec.light = {
          z: tier >= 2 ? 16 : 12,
          radius: tier >= 2 ? 40 : 30,
          color: [255, 192, 108],
          flicker: (prof === 'smith' || prof === 'oven' || prof === 'kiln'),
          warmCore: true
        };
      }
      if (simWorld.firesLit !== false && (prof === 'smith' || prof === 'oven' || prof === 'kiln')) {
        spec.smoke = { ox: -4, oy: -4, z: tier >= 2 ? 26 : 18, rate: 2.6, color: '#D8D2CA', size: 2 };
      }
      spawnManaged(i, gx, gy, [spec]);
    } else if (st === 12) {
      const qModel = (typeof propModels !== 'undefined' && propModels.quarry_cave) ? 'quarry_cave' : 'boulder_large';
      const qAngle = quarryFacingDir(gx, gy).ang;
      const qSpec = { modelKey: qModel, scale: 1.0, angle: qAngle, harvestKind: 'quarry', wzOffset: -2 };
      if (simWorld.firesLit !== false) {
        qSpec.light = { z: 14, radius: 28, color: [255, 188, 100], flicker: true, warmCore: true };
      }
      spawnManaged(i, gx, gy, [qSpec]);
    } else if (st === 13) {
      const pModel = (typeof propModels !== 'undefined' && propModels.water_pot) ? 'water_pot' : 'stone_lantern';
      spawnManaged(i, gx, gy, [
        { modelKey: pModel, scale: 0.85 }
      ]);
    } else if (st === 14) {
      const wModel = (typeof propModels !== 'undefined' && propModels.warehouse_ext) ? 'warehouse_ext' : 'desert_hut';
      const wAngle = (simWorld.structRot ? (simWorld.structRot[i] & 3) : 0) * (Math.PI * 0.5);
      const wSpec = { modelKey: wModel, scale: 1.0, angle: wAngle };
      if (simWorld.firesLit !== false) {
        wSpec.light = { z: 16, radius: 42, color: [255, 198, 118] };
      }
      spawnManaged(i, gx, gy, [wSpec]);
    } else if (st === 0 && simWorld.torches && simWorld.torches[i] === 1) {
      const tModel = (typeof propModels !== 'undefined' && propModels.street_torch) ? 'street_torch' : 'stone_lantern';
      const tSpec = { modelKey: tModel, scale: 0.88, isFire: simWorld.firesLit !== false };
      if (simWorld.firesLit !== false) {
        tSpec.light = { z: 18, radius: 32, color: [255, 200, 115], flicker: true, warmCore: true };
      }
      spawnManaged(i, gx, gy, [tSpec]);
    } else if (st === 0 && simWorld.benches && simWorld.benches[i] === 1) {
      const bModel = (typeof propModels !== 'undefined' && propModels.bench_wood) ? 'bench_wood' : 'windbreak_fence';
      const ox = simWorld.wellX ?? Math.floor(size * 0.48);
      const oy = simWorld.wellY ?? Math.floor(size * 0.46);
      const dOasis = Math.hypot(gx - ox, gy - oy);
      const bAngle = dOasis <= 10 ? (Math.atan2(oy - gy, ox - gx) - Math.PI * 0.5) : 0;
      spawnManaged(i, gx, gy, [
        { modelKey: bModel, scale: 0.92, angle: bAngle }
      ]);
    } else if (st === 0 && m !== 0) {
      const h = ((gx * 73856093 ^ gy * 19349663) >>> 0);
      const rawStage = simWorld.plantStage ? simWorld.plantStage[i] : 0;
      const flags = simWorld.plantFlags ? simWorld.plantFlags[i] : 0;
      const hasModel = (k) => typeof propModels !== 'undefined' && Boolean(propModels[k]);
      if (simWorld.flora) {
        const speciesModel = fl === 3 && simWorld.species ? SPECIES_TREE_MODELS[simWorld.species[i]] : null;
        if (fl === 3 && simWorld.oasisTreeIdx === i && hasModel('coconut_palm')) {
          const stage = Math.max(rawStage, v >= 0.78 ? 2 : (v >= 0.42 ? 1 : 0));
          const pScale = stage === 0 ? 0.48 : (stage === 1 ? 0.94 : 1.46);
          spawnManaged(i, gx, gy, [{ modelKey: 'coconut_palm', scale: pScale, harvestKind: stage >= 2 ? 'tree' : null, hp: 2, drops: 2, dropKey: 'wood_log' }]);
        } else if (fl === 3 && speciesModel && hasModel(speciesModel)) {
          // espécies do vale: o broto e a jovem são a adulta em escala menor
          const stage = Math.max(rawStage, v >= 0.78 ? 2 : (v >= 0.42 ? 1 : 0));
          if (stage === 0) {
            spawnManaged(i, gx, gy, [{ modelKey: speciesModel, scale: 0.46, harvestKind: null }]);
          } else if (stage === 1) {
            spawnManaged(i, gx, gy, [{ modelKey: speciesModel, scale: 0.90, harvestKind: null }]);
          } else {
            const fruitKey = `${speciesModel}_fruit`;
            const modelKey = (flags & 4) !== 0 && hasModel(fruitKey) ? fruitKey : speciesModel;
            spawnManaged(i, gx, gy, [{ modelKey, scale: SPECIES_TREE_SCALE[speciesModel] || 1.46, harvestKind: 'tree', hp: 2, drops: 2, dropKey: 'wood_log' }]);
          }
        } else if (fl === 3) {
          const stage = Math.max(rawStage, v >= 0.78 ? 2 : (v >= 0.42 ? 1 : 0));
          if (stage === 0) {
            spawnManaged(i, gx, gy, [{ modelKey: 'pine_tree', scale: 0.48, harvestKind: null }]);
          } else if (stage === 1) {
            spawnManaged(i, gx, gy, [{ modelKey: 'pine_tree', scale: 0.92, harvestKind: null }]);
          } else {
            let modelKey = 'pine_tree';
            let scale = 1.45;
            if ((flags & 4) !== 0) {
              modelKey = hasModel('pine_tree_fruit') ? 'pine_tree_fruit' : 'pine_tree';
              scale = 1.45;
            } else if ((flags & 2) !== 0) {
              modelKey = hasModel('tree_comum_flor') ? 'tree_comum_flor' : 'pine_tree';
              scale = 1.45;
            }
            spawnManaged(i, gx, gy, [{ modelKey, scale, harvestKind: 'tree', hp: 2, drops: 2, dropKey: 'wood_log' }]);
          }
        } else if (fl === 6) {
          // árvore seca do tamanho que tinha: jovem fica pequena, adulta grande
          const modelKey = hasModel('dead_tree') ? 'dead_tree' : 'pine_tree';
          const dryScale = rawStage >= 2 ? 1.0 : 0.55;
          spawnManaged(i, gx, gy, [{ modelKey, scale: dryScale, angle: (h % 360) * (Math.PI / 180), harvestKind: 'dry_tree', hp: rawStage >= 2 ? 2 : 1, drops: 1, dropKey: 'wood_log' }]);
        } else if (fl === 2) {
          const stage = Math.max(rawStage, v >= 0.45 ? 1 : 0);
          if (stage === 0) {
            const modelKey = hasModel('bush_green') ? 'bush_green' : 'bush_berry';
            spawnManaged(i, gx, gy, [{ modelKey, scale: 0.62, harvestKind: 'bush', hp: 1 }]);
          } else {
            let modelKey = hasModel('bush_green') ? 'bush_green' : 'bush_berry';
            let scale = 0.95;
            if ((flags & 4) !== 0) {
              modelKey = hasModel('bush_fruit') ? 'bush_fruit' : 'bush_berry';
              scale = 1.0;
            } else if ((flags & 2) !== 0) {
              modelKey = hasModel('bush_bloom') ? 'bush_bloom' : 'bush_berry';
              scale = 1.0;
            }
            spawnManaged(i, gx, gy, [{ modelKey, scale, harvestKind: 'bush', hp: 1 }]);
          }
        } else if (fl === 5) {
          const modelKey = hasModel('dry_bush') ? 'dry_bush' : 'bush_berry';
          spawnManaged(i, gx, gy, [{ modelKey, scale: rawStage >= 1 ? 1.0 : 0.62, angle: (h % 360) * (Math.PI / 180), harvestKind: 'dry_bush', hp: 1, drops: 0 }]);
        } else if (fl === 4) {
          spawnManaged(i, gx, gy, [{ modelKey: 'tree_stump', scale: 0.82, harvestKind: 'stump', hp: 1 }]);
        } else if (fl === 1) {
          // tufos 3D só de vez em quando: o chão verde é o tile pintado
          if (v >= 0.85 && h % 37 === 0) {
            const modelKey = hasModel('grass_tuft_tall') ? 'grass_tuft_tall' : 'flower_tuft';
            spawnManaged(i, gx, gy, [{ modelKey, scale: 0.72 }]);
          } else if (v >= 0.60 && h % 53 === 0) {
            const modelKey = hasModel('grass_tuft_short') ? 'grass_tuft_short' : 'flower_tuft';
            spawnManaged(i, gx, gy, [{ modelKey, scale: 0.68 }]);
          }
        }
      } else {
        if (v > 0.80 && h % 5 === 0) {
          spawnManaged(i, gx, gy, [{ modelKey: 'pine_tree', scale: 1.0, harvestKind: 'tree', hp: 2 }]);
        } else if (v > 0.52 && h % 3 === 0) {
          spawnManaged(i, gx, gy, [{ modelKey: 'bush_berry', scale: 1.0, harvestKind: 'bush', hp: 1 }]);
        } else if (v > 0.30 && h % 4 === 0) {
          spawnManaged(i, gx, gy, [{ modelKey: 'flower_tuft', scale: 0.85 }]);
        }
      }
    }
  }

  function encodeWaterSig(w) {
    if (w <= 0.08) return 0;
    if (w <= 0.22) return 1;
    if (w <= 0.35) return 2;
    return Math.min(15, 3 + Math.floor((w - 0.35) * 12));
  }

  function cellSignature(simWorld, i) {
    const matVal = simWorld.mat[i] & 7;
    const structVal = simWorld.struct[i] & 15;
    const hVal = clampInt(Math.round(simWorld.hmap[i] * 4), -8, 32) + 8;
    const waterVal = encodeWaterSig(simWorld.water[i]);
    const vegVal = Math.min(7, Math.round(simWorld.veg[i] * 5));
    const fuelVal = Math.min(3, Math.round(simWorld.dryFuel[i] * 3));
    const fireVal = simWorld.fire[i] > 0.05 ? 1 : 0;
    const floraVal = simWorld.flora ? (simWorld.flora[i] & 7) : 0;
    const wearValRaw = wearStageOf(simWorld, i);
    const wearVal = (wearValRaw === 0 && simWorld.suggestedPath && simWorld.suggestedPath[i] === 1) ? 6 : (wearValRaw & 7);
    const pavedVal = (simWorld.paved && simWorld.paved[i] === 1) ? 1 : 0;
    const bridgeVal = Math.min(3, bridgeStageOf(simWorld, i)) & 3;
    return (
      matVal |
      (structVal << 3) |
      (hVal << 7) |
      (waterVal << 13) |
      (vegVal << 17) |
      (fuelVal << 20) |
      (fireVal << 22) |
      (floraVal << 23) |
      (wearVal << 26) |
      (pavedVal << 29) |
      (bridgeVal << 30)
    ) >>> 0;
  }

  function propSignature(simWorld, i) {
    const stRaw = simWorld.struct[i] || 0;
    const st = stRaw & 15;
    const structHi = (stRaw >> 4) & 1;
    const m = simWorld.mat[i];
    const w = simWorld.water[i];
    const wet = isSimWater(m, w) ? 1 : 0;
    const v = simWorld.veg[i];
    const floraVal = simWorld.flora ? (simWorld.flora[i] & 7) : 0;
    const vegTier = stRaw === 0 ? Math.min(7, Math.round(v * 5)) : 0;
    const rockFlag = m === 0 ? 1 : 0;
    const hVal = clampInt(Math.round(simWorld.hmap[i] * 4), -8, 32) + 8;
    const stageVal = simWorld.plantStage ? (simWorld.plantStage[i] & 3) : 0;
    const flagsVal = simWorld.plantFlags ? ((simWorld.plantFlags[i] & 6) >> 1) : 0;
    const speciesVal = simWorld.species ? (simWorld.species[i] & 15) : 0;
    const rotVal = simWorld.structRot ? (simWorld.structRot[i] & 3) : 0;
    const litVal = (stRaw === 1 || stRaw === 2) && !isNightFireWindow(simWorld) ? 1 : 0;
    const oasisPh = stRaw === 7 ? ((Math.max(1, Math.min(4, Math.floor(simWorld.oasisPhase || 1))) - 1) & 3) : 0;
    return (
      st |
      (floraVal << 4) |
      (vegTier << 7) |
      (wet << 10) |
      (rockFlag << 11) |
      (hVal << 12) |
      (stageVal << 18) |
      (flagsVal << 20) |
      (speciesVal << 22) |
      (rotVal << 26) |
      (litVal << 28) |
      (structHi << 29) |
      (oasisPh << 30)
    ) >>> 0;
  }

  function scatterDesertDecor(simWorld) {
    const size = simWorld.size;
    const wellX = simWorld.wellX !== undefined ? simWorld.wellX : Math.floor(size * 0.36);
    const wellY = simWorld.wellY !== undefined ? simWorld.wellY : Math.floor(size * 0.32);
    const springX = simWorld.springX !== undefined ? simWorld.springX : Math.floor(size * 0.5);
    const springY = simWorld.springY !== undefined ? simWorld.springY : Math.floor(size * 0.16);
    if (!simWorld.decorGather || simWorld.decorGather.length !== size * size) {
      simWorld.decorGather = new Uint8Array(size * size);
    }
    const hadExistingDecor = simWorld._decorSeeded === true;
    if (!hadExistingDecor) {
      simWorld.decorGather.fill(0);
      simWorld._decorSeeded = true;
    }

    const hasCellVoid = (gx, gy) => {
      const baseMx = gx * CELL_SUB;
      const baseMy = gy * CELL_SUB;
      for (let dy = 0; dy < CELL_SUB; dy++) {
        const my = baseMy + dy;
        if (my < 0 || my >= mh) return true;
        const row = my * mw;
        for (let dx = 0; dx < CELL_SUB; dx++) {
          const mx = baseMx + dx;
          if (mx < 0 || mx >= mw || voidMask[row + mx] === 1) return true;
        }
      }
      return false;
    };

    const isEligible = (gx, gy) => {
      if (gx < 2 || gy < 2 || gx >= size - 2 || gy >= size - 2) return false;
      if (hasCellVoid(gx, gy)) return false;
      const i = gy * size + gx;
      if (simWorld.struct[i] !== 0 || isSimWater(simWorld.mat[i], simWorld.water[i])) return false;
      if (simWorld.flora && simWorld.flora[i] !== 0) return false;
      if (Math.hypot(gx - wellX, gy - wellY) < 5) return false;
      if (Math.hypot(gx - springX, gy - springY) < 4) return false;
      return true;
    };

    const placed = [];
    const isTooClose = (gx, gy, minDist) => {
      for (let p = 0; p < placed.length; p++) {
        if (Math.hypot(gx - placed[p].gx, gy - placed[p].gy) < minDist) return true;
      }
      return false;
    };

    let decorIdx = 0;

    // 1. 1 wood_sign beside the caravan path southeast entrance
    const signTargetGx = Math.round(size * 0.68);
    const signTargetGy = Math.round(size * 0.64);
    let signCell = null;
    if (isEligible(signTargetGx, signTargetGy)) {
      signCell = { gx: signTargetGx, gy: signTargetGy };
    } else {
      for (let r = 1; r <= 4 && !signCell; r++) {
        for (let dy = -r; dy <= r && !signCell; dy++) {
          for (let dx = -r; dx <= r && !signCell; dx++) {
            const gx = signTargetGx + dx;
            const gy = signTargetGy + dy;
            if (isEligible(gx, gy)) signCell = { gx, gy };
          }
        }
      }
    }
    if (signCell) {
      placed.push(signCell);
      spawnManaged(99999, signCell.gx, signCell.gy, [
        { modelKey: 'wood_sign', scale: 0.90, angle: -Math.PI * 0.25, harvestKind: null }
      ]);
    }

    // 2. 2 driftwood tree_stump along dry desert terrain
    const stumpTargets = [
      [Math.round(size * 0.54), Math.round(size * 0.56)],
      [Math.round(size * 0.44), Math.round(size * 0.68)]
    ];
    for (let t = 0; t < stumpTargets.length; t++) {
      const [tx, ty] = stumpTargets[t];
      let chosen = null;
      for (let r = 0; r <= 6 && !chosen; r++) {
        for (let dy = -r; dy <= r && !chosen; dy++) {
          for (let dx = -r; dx <= r && !chosen; dx++) {
            const gx = tx + dx;
            const gy = ty + dy;
            if (!isEligible(gx, gy) || isTooClose(gx, gy, 6)) continue;
            const mIdx = (gy * CELL_SUB + 2) * mw + (gx * CELL_SUB + 2);
            if (baseMicroH[mIdx] <= 11 && baseMicroMat[mIdx] === MAT_SAND) {
              chosen = { gx, gy };
            }
          }
        }
      }
      if (chosen) {
        placed.push(chosen);
        const cellIdx = chosen.gy * size + chosen.gx;
        if (!hadExistingDecor || simWorld.decorGather[cellIdx] !== 0) {
          simWorld.decorGather[cellIdx] = 4;
          spawnManaged(100000 + cellIdx, chosen.gx, chosen.gy, [
            {
              modelKey: 'tree_stump',
              scale: 0.82,
              angle: hash2i(chosen.gx + 23, chosen.gy + 41) * Math.PI * 2,
              harvestKind: 'stump',
              hp: 1
            }
          ]);
        }
      }
    }

    // 4. ~22 varied boulder_large props nestled around canyon foothills, mesas, and wadi bends
    const boulderCandidates = [];
    for (let gy = 2; gy < size - 2; gy++) {
      for (let gx = 2; gx < size - 2; gx++) {
        if (!isEligible(gx, gy)) continue;
        const mIdx = (gy * CELL_SUB + 2) * mw + (gx * CELL_SUB + 2);
        const h = baseMicroH[mIdx];
        const m = baseMicroMat[mIdx];
        const cov = baseMicroCover[mIdx];
        if (m === MAT_PATH) continue;

        const isFoothillOrMesa = (m === MAT_STONE && h >= 10 && h <= 24) || (h >= 9 && h <= 16);
        const isWadiBend = h <= 7 && (cov === 6 || (Math.abs(gx - wellX) <= 7 && gy >= springY + 3 && gy <= size - 10));
        if (isFoothillOrMesa || isWadiBend) {
          boulderCandidates.push({ gx, gy, score: hash2i(gx + 13, gy + 29) });
        }
      }
    }
    boulderCandidates.sort((a, b) => a.score - b.score);

    const areaScale = Math.max(1, Math.min(5.5, ((size / 64) * (size / 64)) * 0.55));
    const maxBoulders = Math.round(22 * areaScale);
    let boulderCount = 0;
    for (let c = 0; c < boulderCandidates.length && boulderCount < maxBoulders; c++) {
      const cand = boulderCandidates[c];
      if (isTooClose(cand.gx, cand.gy, 6)) continue;
      placed.push(cand);
      const cellIdx = cand.gy * size + cand.gx;
      const scale = 0.28 + hash2i(cand.gx + 19, cand.gy + 37) * 0.52;
      const angle = hash2i(cand.gx + 71, cand.gy + 13) * Math.PI * 2;
      if (!hadExistingDecor || simWorld.decorGather[cellIdx] !== 0) {
        simWorld.decorGather[cellIdx] = 1;
        spawnManaged(100000 + cellIdx, cand.gx, cand.gy, [
          {
            modelKey: 'boulder_large',
            scale,
            angle,
            harvestKind: 'boulder',
            hp: 2,
            shatterOnCrumble: true
          }
        ]);
      }
      boulderCount++;
    }

    // 5. Cactos saguaro & arbustos secos de deserto nas dunas secas (vida visual e coletáveis desde o minuto 1)
    if (typeof propModels !== 'undefined' && (propModels.cactus_saguaro || propModels.desert_scrub)) {
      const dryCandidates = [];
      for (let gy = 3; gy < size - 3; gy++) {
        for (let gx = 3; gx < size - 3; gx++) {
          if (!isEligible(gx, gy)) continue;
          const mIdx = (gy * CELL_SUB + 2) * mw + (gx * CELL_SUB + 2);
          if (baseMicroMat[mIdx] === MAT_SAND && baseMicroH[mIdx] <= 14 && !wadiMask[mIdx]) {
            dryCandidates.push({ gx, gy, score: hash2i(gx * 3 + 41, gy * 5 + 83) });
          }
        }
      }
      dryCandidates.sort((a, b) => a.score - b.score);

      const maxCacti = Math.round(9 * areaScale);
      const maxScrubs = Math.round(18 * areaScale);
      let cactiCount = 0;
      let scrubCount = 0;
      for (let c = 0; c < dryCandidates.length && (cactiCount < maxCacti || scrubCount < maxScrubs); c++) {
        const cand = dryCandidates[c];
        if (isTooClose(cand.gx, cand.gy, 5)) continue;
        const cellIdx = cand.gy * size + cand.gx;
        const hChoice = hash2i(cand.gx + 101, cand.gy + 211);
        if (cactiCount < maxCacti && propModels.cactus_saguaro && hChoice < 0.36) {
          placed.push(cand);
          if (!hadExistingDecor || simWorld.decorGather[cellIdx] !== 0) {
            simWorld.decorGather[cellIdx] = 2;
            spawnManaged(100000 + cellIdx, cand.gx, cand.gy, [
              {
                modelKey: 'cactus_saguaro',
                scale: 0.72 + hash2i(cand.gx + 7, cand.gy + 11) * 0.33,
                angle: Math.floor(hash2i(cand.gx + 53, cand.gy + 97) * 4) * (Math.PI * 0.5),
                harvestKind: null
              }
            ]);
          }
          cactiCount++;
        } else if (scrubCount < maxScrubs && propModels.desert_scrub) {
          placed.push(cand);
          if (!hadExistingDecor || simWorld.decorGather[cellIdx] !== 0) {
            simWorld.decorGather[cellIdx] = 3;
            spawnManaged(100000 + cellIdx, cand.gx, cand.gy, [
              {
                modelKey: 'desert_scrub',
                scale: 0.75 + hash2i(cand.gx + 17, cand.gy + 23) * 0.35,
                angle: hash2i(cand.gx + 31, cand.gy + 61) * Math.PI * 2,
                harvestKind: null
              }
            ]);
          }
          scrubCount++;
        }
      }
    }
  }

  function syncDecorGatherCleared(simWorld) {
    if (!simWorld || !simWorld.decorGather) return;
    const dg = simWorld.decorGather;
    for (const key of managedProps.keys()) {
      if (typeof key === 'number' && key >= 100000) {
        const ci = key - 100000;
        if (ci >= 0 && ci < dg.length && dg[ci] === 0) {
          removeManagedProp(key);
        }
      }
    }
  }

  function findGroundedSpawnCell(simWorld, startGx, startGy) {
    const size = simWorld.size;
    const isGood = (gx, gy) => {
      if (gx < 2 || gy < 2 || gx >= size - 2 || gy >= size - 2) return false;
      const { wx, wy } = simCellToWorld(gx, gy);
      const cell = getCellAt(wx, wy);
      return !!(cell && !cell.isVoid && !isWetMat(cell.mat) && cell.standable && cell.h < 22);
    };
    if (isGood(startGx, startGy)) return { gx: startGx, gy: startGy };
    for (let r = 1; r <= 6; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const gx = startGx + dx;
          const gy = startGy + dy;
          if (isGood(gx, gy)) return { gx, gy };
        }
      }
    }
    return { gx: clampInt(startGx, 2, size - 3), gy: clampInt(startGy, 2, size - 3) };
  }

  function syncEnvironment(simWorld) {
    if (!simWorld) return;
    setTimeOfDay(simWorld.timeOfDay ?? 12);
    const nightFireNow = isNightFireWindow(simWorld);
    if (lastNightFireOn !== null && lastNightFireOn !== nightFireNow && simWorld.struct) {
      const size = simWorld.size;
      for (let gy = 0; gy < size; gy++) {
        const row = gy * size;
        for (let gx = 0; gx < size; gx++) {
          const i = row + gx;
          const st = (simWorld.struct[i] || 0) & 15;
          if (st === 1 || st === 2) {
            syncCellProp(simWorld, gx, gy);
            if (propSigs) propSigs[i] = propSignature(simWorld, i);
          }
        }
      }
    }
    lastNightFireOn = nightFireNow;
    const w = simWorld.weather;
    setWeather(
      {
        rain: w === 'rain' ? 0.85 : 0,
        sandstorm: w === 'sandstorm' ? 0.90 : 0,
        dewMist: (w === 'dew' || simWorld.dewPulseActive) ? (simWorld.dewPulseActive ? 0.75 : 0.45) : 0
      },
      1.8
    );
    const strength = Number.isFinite(simWorld.windStrength) ? simWorld.windStrength : 0.25;
    ENGINE_TUNING.windMul = 0.10 + strength * 1.85;
    const ang = Number.isFinite(simWorld.windAngle) ? simWorld.windAngle : 0.44;
    const wx = Math.cos(ang);
    const wy = Math.sin(ang);
    if (
      typeof customWindVx !== 'undefined' &&
      typeof customWindVy !== 'undefined' &&
      (Number.isNaN(lastSyncedWindX) || Math.abs(wx - lastSyncedWindX) > 0.03 || Math.abs(wy - lastSyncedWindY) > 0.03)
    ) {
      // Cancel 06-fluids-weather.js base ESE drift (~1.01, ~0.47) and steer cleanly in 360°
      customWindVx.fill(wx * 1.35 - 1.01);
      customWindVy.fill(wy * 1.35 - 0.47);
      lastSyncedWindX = wx;
      lastSyncedWindY = wy;
    }
  }

  // ---------- biomas de destino (sim/biomes.js; GDD §7.12) ----------
  // O tile verde ganha a cobertura do seu bioma (as mesmas receitas dos pincéis do Studio);
  // o rótulo vai para o biomeMap da engine (consulta de célula, nome do lugar).
  let biomeTable = null;
  function setBiomeTable(table) {
    if (!Array.isArray(table) || !table.length) return;
    biomeTable = table;
    if (typeof BIOME_KEYS !== 'undefined' && BIOME_KEYS.length === 0) {
      for (const b of table) { BIOME_KEYS.push(b.key); BIOME_NAMES.push(b.name); }
    }
  }
  function biomeCoverFor(biomeId, mx, my, flowerSlot) {
    const b = biomeTable && biomeTable[biomeId];
    if (!b || !b.covers || !b.covers.length) return 0;
    const h = hash2i(mx * 3 + 17, my * 5 + 29);
    let acc = 0;
    for (const [t, w] of b.covers) {
      acc += w;
      if (h < acc) return t === 5 ? (5 | (flowerSlot << 4)) : t;
    }
    const t = b.covers[0][0];
    return t === 5 ? (5 | (flowerSlot << 4)) : t;
  }

  function syncFullWorld(simWorld) {
    if (!simWorld) return;
    lastSimWorld = simWorld;
    const size = simWorld.size;
    lastWorldSize = size;
    lastWellX = simWorld.wellX !== undefined ? simWorld.wellX : Math.floor(size * 0.36);
    lastWellY = simWorld.wellY !== undefined ? simWorld.wellY : Math.floor(size * 0.32);
    const n = size * size;

    props.length = 0;
    foliageProps.length = 0;
    propColliders.length = 0;
    platformColliders.length = 0;
    debrisDrops.length = 0;
    particles.length = 0;
    waterSprings.length = 0;
    managedProps.clear();
    activeFireCells.length = 0;
    dirtyRebakeQueue.length = 0;
    dirtyRebakeKeys.clear();
    springRippleAccum = 0;

    shadowMask.fill(0);
    setDayLength(0);
    sculptOrganicValeSeco(simWorld);
    if (!simWorld._sculptSynced) {
      syncSculptToSimWorld(simWorld);
    }

    cellSigs = new Uint32Array(n);
    propSigs = new Uint32Array(n);
    padStructMask = new Uint8Array(n);
    dirtyTerrainMask = new Uint8Array(n);

    for (let gy = 0; gy < size; gy++) {
      for (let gx = 0; gx < size; gx++) {
        const i = gy * size + gx;
        writeSimCellToGrid(simWorld, gx, gy);
        cellSigs[i] = cellSignature(simWorld, i);
        propSigs[i] = propSignature(simWorld, i);
        padStructMask[i] = isPadStruct(simWorld.struct[i]) ? 1 : 0;
      }
    }

    levelAllBuildingPads(simWorld);
    lastBridgeSig = '';
    lastBridgeTiles = [];
    syncBridgeDecks(simWorld);

    for (let gy = 0; gy < size; gy++) {
      for (let gx = 0; gx < size; gx++) {
        syncCellProp(simWorld, gx, gy);
      }
    }

    scatterDesertDecor(simWorld);

    const springWorld = simCellToWorld(simWorld.springX, simWorld.springY);
    waterSprings.push({ wx: springWorld.wx, wy: springWorld.wy, z: getHeightAt(springWorld.wx, springWorld.wy) ?? 5 });

    syncEnvironment(simWorld);
    buildStandableMap();
    rebuildShelterIndex();
    bakeTerrainSlices();
    if (typeof initFlowStreaks === 'function') initFlowStreaks();
    bakeMinimapBase();
    minimapDirty = false;
    lastMinimapBakeMs = performance.now();

    if (typeof player !== 'undefined') {
      player.avatar = 'custom_char_chibi';
      player.scale = 0.96;
    }
    const anchorX = simWorld.wellX !== undefined ? simWorld.wellX : simWorld.springX;
    const anchorY = simWorld.wellY !== undefined ? simWorld.wellY : simWorld.springY;
    const spawnGx = clampInt(anchorX - 2, 3, size - 4);
    const spawnGy = clampInt(anchorY + 3, 3, size - 4);
    const safeCell = findGroundedSpawnCell(simWorld, spawnGx, spawnGy);
    const spawnW = simCellToWorld(safeCell.gx, safeCell.gy);
    setPlayerSpawn(spawnW.wx, spawnW.wy, 'Vale Seco');
    teleportToWorld(spawnW.wx, spawnW.wy);

    turn = Math.PI * 0.25;
    targetTurn = Math.PI * 0.25;
    setCamZoom(1.0);
  }

  function syncDirty(simWorld, opts = null) {
    if (!simWorld) return;
    lastSimWorld = simWorld;
    // opts.spans: só estes trechos de tiles por linha de regiões (o resto do mapa dorme)
    const spans = opts && opts.spans && opts.regionSize ? opts.spans : null;
    const spanRS = spans ? opts.regionSize : 0;
    const size = simWorld.size;
    lastWorldSize = size;
    lastWellX = simWorld.wellX !== undefined ? simWorld.wellX : Math.floor(size * 0.36);
    lastWellY = simWorld.wellY !== undefined ? simWorld.wellY : Math.floor(size * 0.32);
    const n = size * size;
    if (!cellSigs || cellSigs.length !== n || !propSigs || propSigs.length !== n) {
      syncFullWorld(simWorld);
      return;
    }
    syncDecorGatherCleared(simWorld);

    dirtyTerrainMask.fill(0);
    let terrainChanged = false;
    let waterChanged = false;
    let propsChanged = false;
    let minGx = size;
    let minGy = size;
    let maxGx = -1;
    let maxGy = -1;

    const markTerrainDirty = (gx, gy) => {
      if (gx < 0 || gy < 0 || gx >= size || gy >= size) return;
      dirtyTerrainMask[gy * size + gx] = 1;
      if (gx < minGx) minGx = gx;
      if (gx > maxGx) maxGx = gx;
      if (gy < minGy) minGy = gy;
      if (gy > maxGy) maxGy = gy;
    };

    const HEIGHT_WATER_MAT_MASK = (7 | (63 << 7) | (15 << 13)) >>> 0;
    const ROAD_DIRTY_MASK = ((7 << 26) | (1 << 29)) >>> 0;

    const fullRow = [0, size];
    for (let gy = 0; gy < size; gy++) {
      const span = spans ? (spans[(gy / spanRS) | 0] || fullRow) : fullRow;
      for (let k = 0; k < span.length; k += 2) for (let gx = span[k]; gx < span[k + 1]; gx++) {
        const i = gy * size + gx;
        const nextCellSig = cellSignature(simWorld, i);
        const prevCellSig = cellSigs[i];
        if (nextCellSig !== prevCellSig) {
          cellSigs[i] = nextCellSig;
          terrainChanged = true;
          const diff = (nextCellSig ^ prevCellSig) >>> 0;
          if ((diff & (15 << 13)) !== 0 || (nextCellSig & 7) === 5 || (prevCellSig & 7) === 5) {
            waterChanged = true;
          }
          if ((diff & HEIGHT_WATER_MAT_MASK) !== 0) {
            for (let oy = -1; oy <= 1; oy++) {
              for (let ox = -1; ox <= 1; ox++) {
                markTerrainDirty(gx + ox, gy + oy);
              }
            }
          } else {
            markTerrainDirty(gx, gy);
            if ((diff & ROAD_DIRTY_MASK) !== 0) {
              markTerrainDirty(gx - 1, gy);
              markTerrainDirty(gx + 1, gy);
              markTerrainDirty(gx, gy - 1);
              markTerrainDirty(gx, gy + 1);
            }
          }
        }

        const nextPropSig = propSignature(simWorld, i);
        if (nextPropSig !== propSigs[i]) {
          propSigs[i] = nextPropSig;
          const nowPad = isPadStruct(simWorld.struct[i]) ? 1 : 0;
          if (nowPad || padStructMask[i]) {
            padStructMask[i] = nowPad;
            terrainChanged = true;
            for (let oy = -4; oy <= 4; oy++) {
              for (let ox = -4; ox <= 4; ox++) {
                markTerrainDirty(gx + ox, gy + oy);
              }
            }
          }
          syncCellProp(simWorld, gx, gy);
          propsChanged = true;
        }
      }
    }

    const brSync = syncBridgeDecks(simWorld);
    if (brSync && brSync.changed && brSync.maxGx >= brSync.minGx) {
      terrainChanged = true;
      for (let by = brSync.minGy; by <= brSync.maxGy; by++) {
        for (let bx = brSync.minGx; bx <= brSync.maxGx; bx++) {
          markTerrainDirty(bx, by);
        }
      }
    }

    if (terrainChanged) {
      for (let gy = minGy; gy <= maxGy; gy++) {
        const row = gy * size;
        for (let gx = minGx; gx <= maxGx; gx++) {
          if (dirtyTerrainMask[row + gx]) {
            writeSimCellToGrid(simWorld, gx, gy);
          }
        }
      }
      if (waterChanged && typeof computeWaterfallDrops === 'function') {
        computeWaterfallDrops();
      }
      let mx0 = clampInt(minGx * CELL_SUB - 2, 0, mw - 1);
      let my0 = clampInt(minGy * CELL_SUB - 2, 0, mh - 1);
      let mx1 = clampInt((maxGx + 1) * CELL_SUB + 1, 0, mw - 1);
      let my1 = clampInt((maxGy + 1) * CELL_SUB + 1, 0, mh - 1);
      const pGx0 = Math.max(0, minGx - 4);
      const pGx1 = Math.min(size - 1, maxGx + 4);
      const pGy0 = Math.max(0, minGy - 4);
      const pGy1 = Math.min(size - 1, maxGy + 4);
      for (let py = pGy0; py <= pGy1; py++) {
        for (let px = pGx0; px <= pGx1; px++) {
          const padInfo = levelPadForStruct(simWorld, px, py);
          if (padInfo) {
            if (padInfo.mx0 < mx0) mx0 = padInfo.mx0;
            if (padInfo.my0 < my0) my0 = padInfo.my0;
            if (padInfo.mx1 > mx1) mx1 = padInfo.mx1;
            if (padInfo.my1 > my1) my1 = padInfo.my1;
          }
        }
      }
      enqueueDirtyRebake(mx0, my0, mx1, my1, simWorld);
    }

    if (propsChanged) {
      invalidateShelter();
      rebuildShelterIndex();
    }

    if (terrainChanged || propsChanged) {
      minimapDirty = true;
    }

    const now = performance.now();
    if (minimapDirty && now - lastMinimapBakeMs >= 1500) {
      bakeMinimapBase();
      minimapDirty = false;
      lastMinimapBakeMs = now;
    }
  }

  function stepDewKeeperFx(simWorld, dt) {
    if (!simWorld) return;
    processDirtyRebakeQueue();
    const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0.016;

    if (simWorld.springAwakened) {
      springRippleAccum += stepDt;
      if (springRippleAccum >= 0.35) {
        springRippleAccum %= 0.35;
        const sp = simCellToWorld(simWorld.springX, simWorld.springY);
        injectWaterRipple(sp.wx, sp.wy, 0.7, 2);
      }
    } else if (simWorld.aquiferHp >= 3 && simWorld.wellX !== undefined && simWorld.wellY !== undefined) {
      springRippleAccum += stepDt;
      if (springRippleAccum >= 0.5) {
        springRippleAccum %= 0.5;
        const wp = simCellToWorld(simWorld.wellX + 1, simWorld.wellY);
        injectWaterRipple(wp.wx, wp.wy, 0.35, 1);
      }
    }

    for (let i = 0; i < props.length; i++) {
      const item = props[i];
      if (item._dewkeeperHarvest && !item._harvestReported && item.destr && item.destr.chopped) {
        item._harvestReported = true;
        if (onHarvestPropCallback) {
          onHarvestPropCallback(item._dewkeeperHarvest);
        }
      }
    }

    for (let i = debrisDrops.length - 1; i >= 0; i--) {
      const d = debrisDrops[i];
      if (!d || d.modelKey !== 'wood_log' || d._picked || d.carried) continue;
      d.scale = Math.min(d.scale || 0.75, 0.75);
      d._age = (d._age || 0) + stepDt;
      if (d._age < 0.30) continue;

      const dx = player.x - d.x;
      const dy = player.y - d.y;
      let dist = Math.hypot(dx, dy);
      const canPullVel = d._age >= 0.45 || Math.abs(d.vz || 0) < 40;
      if (dist <= 44 && dist > 12 && canPullVel) {
        const pullStep = Math.min(dist, stepDt * 145);
        const inv = dist > 0.001 ? 1 / dist : 0;
        d.x += dx * inv * pullStep;
        d.y += dy * inv * pullStep;
        d.vx = dx * inv * 32;
        d.vy = dy * inv * 32;
        dist = Math.hypot(player.x - d.x, player.y - d.y);
      }

      if (dist <= 12 && !d._picked) {
        d._picked = true;
        debrisDrops.splice(i, 1);
        if (particles.length < 220) {
          spawnParticles(
            d.x,
            d.y,
            (d.z || player.z) + 3,
            6,
            ['#8C5A37', '#C6986B', '#E7C9A9'],
            22,
            { grav: 90, vz: 20, life: 0.45 }
          );
        }
        if (typeof playTone === 'function') {
          playTone(460, 690, 0.08, 'triangle', 0.045);
        }
        onPickupLogCallback?.({ modelKey: 'wood_log', amount: 1 });
      } else if (d._age >= 9.0 && !d._picked) {
        d._picked = true;
        debrisDrops.splice(i, 1);
        if (particles.length < 220) {
          spawnParticles(
            d.x,
            d.y,
            (d.z || player.z) + 3,
            4,
            ['#8C5A37', '#C6986B', '#E7C9A9'],
            16,
            { grav: 75, vz: 16, life: 0.40 }
          );
        }
        onPickupLogCallback?.({ modelKey: 'wood_log', amount: 1 });
      }
    }

    activeFireCells.length = 0;
    const { size, fire } = simWorld;
    const n = size * size;
    for (let i = 0; i < n; i++) {
      const f = fire[i];
      if (f > 0.05) {
        const gx = i % size;
        const gy = (i / size) | 0;
        const { wx, wy } = simCellToWorld(gx, gy);
        const gz = getHeightAt(wx, wy);
        const fireZ = gz !== null ? gz : 6;
        activeFireCells.push({ wx, wy, z: fireZ, intensity: f });

        if (particles.length < 220 && Math.random() < Math.min(1, stepDt * 14)) {
          spawnParticles(
            wx + (Math.random() - 0.5) * 5,
            wy + (Math.random() - 0.5) * 5,
            fireZ + 2,
            1,
            ['#F97316', '#FACC15', '#EF4444'],
            10,
            { grav: -28, vz: 22 + Math.random() * 14, life: 0.45 + Math.random() * 0.35 }
          );
          if (particles.length < 220 && Math.random() < 0.55) {
            spawnParticles(
              wx + (Math.random() - 0.5) * 4,
              wy + (Math.random() - 0.5) * 4,
              fireZ + 4,
              1,
              ['#78716C', '#A8A29E', '#57534E'],
              8,
              { grav: -16, vz: 16 + Math.random() * 10, life: 0.6 + Math.random() * 0.4 }
            );
          }
        }
      }
    }
  }

  onEngine('renderSlice', (evt) => {
    if (activeFireCells.length === 0) return;
    const z = evt.z;
    for (let i = 0; i < activeFireCells.length; i++) {
      const fc = activeFireCells[i];
      if (Math.round(fc.z) + 2 !== z) continue;
      if (fc.wx < evt.minVisWx || fc.wx > evt.maxVisWx || fc.wy < evt.minVisWy || fc.wy > evt.maxVisWy) continue;
      const fp = project(fc.wx, fc.wy, z);
      const flick = 0.85 + Math.sin(fluidTime * 15 + fc.wx * 0.4 + fc.wy * 0.3) * 0.15;
      const r = (4.5 + fc.intensity * 3.5) * flick;
      lowCtx.save();
      lowCtx.fillStyle = `rgba(255, 168, 52, ${(0.34 * fc.intensity).toFixed(3)})`;
      lowCtx.beginPath();
      lowCtx.arc(fp.x, fp.y, r, 0, Math.PI * 2);
      lowCtx.fill();
      lowCtx.fillStyle = `rgba(255, 232, 128, ${(0.55 * fc.intensity).toFixed(3)})`;
      lowCtx.beginPath();
      lowCtx.arc(fp.x, fp.y - 0.5, r * 0.45, 0, Math.PI * 2);
      lowCtx.fill();
      lowCtx.restore();
    }
  });

  function pickSimCellAtScreen(clientX, clientY, simSize = 64) {
    const rect = canvas.getBoundingClientRect();
    const px = rect.width > 0 ? ((clientX - rect.left) / rect.width) * LOW_W : 0;
    const py = rect.height > 0 ? ((clientY - rect.top) / rect.height) * LOW_H : 0;
    const cosA = Math.cos(turn);
    const sinA = Math.sin(turn);

    // Bloco C5: Entity Picking — testa silhueta projetada dos props (árvores, arbustos, pedras, cabanas)
    // ordenados de frente para trás (maior screen Y) antes do raycast de terreno.
    if (typeof project === 'function' && managedProps.size > 0) {
      let bestHit = null;
      let bestDepthY = -Infinity;
      for (const [cellKey, entry] of managedProps.entries()) {
        if (!entry || !Array.isArray(entry.items)) continue;
        for (let k = 0; k < entry.items.length; k++) {
          const item = entry.items[k];
          if (!item || !item.harvestKind) continue;
          const sc = item.scale || 1.0;
          const p = project(item.wx, item.wy, item.wz || 0);
          if (!p) continue;
          const isTree = item.harvestKind === 'tree' || item.harvestKind === 'dry_tree';
          const halfW = (isTree ? 11 : 7) * sc * camZoom;
          const boxH = (isTree ? 28 : 14) * sc * camZoom;
          if (Math.abs(px - p.x) <= halfW && py >= p.y - boxH && py <= p.y + 4 * camZoom) {
            if (p.y > bestDepthY) {
              bestDepthY = p.y;
              const gx = clampInt(cellKey % simSize, 0, simSize - 1);
              const gy = clampInt((cellKey / simSize) | 0, 0, simSize - 1);
              bestHit = {
                gx,
                gy,
                mx: clampInt(Math.floor((gx + 0.5) * CELL_SUB), 0, mw - 1),
                my: clampInt(Math.floor((gy + 0.5) * CELL_SUB), 0, mh - 1),
                entityHit: true,
                harvestKind: item.harvestKind
              };
            }
          }
        }
      }
      if (bestHit) return bestHit;
    }

    for (let z = 56; z >= -12; z -= 1.0) {
      const g = unprojectToGrid(px, py, z, cosA, sinA);
      const mx = Math.floor(g.gx);
      const my = Math.floor(g.gy);
      if (mx >= 0 && mx < mw && my >= 0 && my < mh) {
        const mIdx = my * mw + mx;
        if (!voidMask[mIdx] && hmap[mIdx] >= z) {
          return {
            gx: clampInt(Math.floor(mx / CELL_SUB), 0, simSize - 1),
            gy: clampInt(Math.floor(my / CELL_SUB), 0, simSize - 1),
            mx,
            my
          };
        }
      }
    }

    const fb = unprojectToGrid(px, py, 6, cosA, sinA);
    const mx = clampInt(Math.floor(fb.gx), 0, mw - 1);
    const my = clampInt(Math.floor(fb.gy), 0, mh - 1);
    return {
      gx: clampInt(Math.floor(mx / CELL_SUB), 0, simSize - 1),
      gy: clampInt(Math.floor(my / CELL_SUB), 0, simSize - 1),
      mx,
      my
    };
  }

  function rotateCamera(deltaRad) {
    if (Number.isFinite(deltaRad)) {
      targetTurn += deltaRad;
    }
  }

  // Abertura contínua: a cena (src/ui/opening-cinematic.js) dirige zoom
  // e giro quadro a quadro, do vale afastado até o Guardião. Fica na
  // bridge local para o engine:sync não apagar.
  let lastOpeningZoom = null;
  function setOpeningCamera(zoom, turnRad) {
    if (Number.isFinite(turnRad)) {
      turn = turnRad;
      targetTurn = turnRad;
    }
    // setCamZoom chama handleResize (limpa o canvas): só muda em degraus,
    // nunca quadro a quadro, senão a cena pisca/apaga entre renders.
    if (Number.isFinite(zoom) && (lastOpeningZoom === null || Math.abs(zoom - lastOpeningZoom) >= 0.03 || zoom === 1)) {
      lastOpeningZoom = zoom;
      setCamZoom(zoom);
    }
  }

  function wakeGuardian(text) {
    if (typeof playerSay === 'function') {
      playerSay(text || 'Onde...? O vale chamou.', 260);
    }
  }

  // Plano do mapa inteiro da abertura: desenha a base do minimapa num
  // canvas próprio, porque no mobile o minimapa nasce colapsado e o
  // canvas visível fica em branco (drawMinimap nem roda escondido).
  function getOpeningMapImageUrl(simWorld) {
    try {
      if (typeof mmBase === 'undefined' || !mmBase) return '';
      const out = document.createElement('canvas');
      out.width = 432;
      out.height = 432;
      const c = out.getContext('2d');
      c.imageSmoothingEnabled = false;
      c.drawImage(mmBase, 0, 0, out.width, out.height);
      if (simWorld && simWorld.size) {
        const ox = ((simWorld.wellX ?? simWorld.springX ?? simWorld.size * 0.48) / simWorld.size) * out.width;
        const oy = ((simWorld.wellY ?? simWorld.springY ?? simWorld.size * 0.48) / simWorld.size) * out.height;
        c.fillStyle = '#5CE1E6';
        c.beginPath();
        c.arc(ox, oy, 7, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#FFF4D2';
        c.lineWidth = 2.5;
        c.stroke();
      }
      return out.toDataURL('image/png');
    } catch {
      return '';
    }
  }

  function resetCamera(simWorld) {
    setCamZoom(1.0);
    if (typeof player !== 'undefined') {
      player.avatar = 'custom_char_chibi';
      player.scale = 0.96;
    }
    targetTurn = Math.PI * 0.25;
    if (simWorld) {
      const size = simWorld.size;
      const anchorX = simWorld.wellX !== undefined ? simWorld.wellX : simWorld.springX;
      const anchorY = simWorld.wellY !== undefined ? simWorld.wellY : simWorld.springY;
      const spawnGx = clampInt(anchorX - 2, 3, size - 4);
      const spawnGy = clampInt(anchorY + 3, 3, size - 4);
      const safeCell = findGroundedSpawnCell(simWorld, spawnGx, spawnGy);
      const spawnW = simCellToWorld(safeCell.gx, safeCell.gy);
      setPlayerSpawn(spawnW.wx, spawnW.wy, 'Vale Seco');
    }
    resetPlayerToSpawn();
  }

  function swingToolAt(gx, gy, tool) {
    const { wx, wy } = simCellToWorld(gx, gy);
    const dx = wx - player.x;
    const dy = wy - player.y;
    if (dx * dx + dy * dy > 0.001) {
      player.selfAngle = Math.atan2(-dx, dy);
    }

    if (
      tool === 'harvest' ||
      tool === 'campfire' ||
      tool === 'ring_campfire' ||
      tool === 'hut'
    ) {
      equipTool('tool_axe', true);
    } else {
      equipTool('tool_hoe', true);
    }
    swingTimer = 0.22;

    if (tool === 'harvest') {
      const cellKey = Math.floor(gy) * lastWorldSize + Math.floor(gx);
      const entry = managedProps.get(cellKey);
      if (entry && entry.items) {
        for (let k = 0; k < entry.items.length; k++) {
          const tree = entry.items[k];
          if (
            tree &&
            !tree.destroyed &&
            (tree.modelKey === 'dead_tree' ||
              tree.modelKey === 'pine_tree' ||
              tree.modelKey === 'pine_tree_fruit' ||
              tree.modelKey === 'sakura_oak' ||
              String(tree.modelKey).startsWith('tree_'))
          ) {
            if ((tree.scale || 0) < 0.80) {
              if (particles.length < 220) {
                spawnParticles(
                  tree.wx,
                  tree.wy,
                  (tree.wz || player.z) + 4,
                  8,
                  ['#40916C', '#74C69D', '#6B4226'],
                  24,
                  { isLeaf: true, grav: 60, vz: 22, life: 0.5 }
                );
              }
              break;
            }
            const rawLen = Math.hypot(dx, dy);
            const fdx = rawLen > 0.001 ? dx / rawLen : -Math.sin(player.selfAngle || 0);
            const fdy = rawLen > 0.001 ? dy / rawLen : Math.cos(player.selfAngle || 0);
            const fallColors = tree.modelKey === 'sakura_oak'
              ? ['#F9A8D4', '#F472B6', '#FBCFE8', '#6B4226']
              : (tree.modelKey === 'dead_tree'
                ? ['#3A2618', '#593D28', '#75533A', '#916E52']
                : (tree.modelKey === 'pine_tree_fruit'
                  ? ['#2D6A4F', '#40916C', '#F59E0B', '#6B4226']
                  : (FOLIAGE_META[tree.modelKey]?.leafColors?.length
                    ? [...FOLIAGE_META[tree.modelKey].leafColors.slice(0, 3), '#6B4226']
                    : ['#2D6A4F', '#40916C', '#6B4226', '#8C5A37'])));
            fallingBodies.push({
              model: tree.model,
              wx: tree.wx,
              wy: tree.wy,
              baseZ: tree.wz,
              zCut: tree.modelKey === 'sakura_oak' ? 10 : 8,
              selfAngle: tree.selfAngle,
              scale: tree.scale,
              dx: fdx,
              dy: fdy,
              phi: 0.08,
              omega: 0.55,
              colors: fallColors,
              drops: tree.modelKey === 'dead_tree' ? 1 : 2,
              dropKey: 'wood_log'
            });
            if (typeof sfxChop === 'function') sfxChop();
            if (particles.length < 220) {
              spawnParticles(
                tree.wx,
                tree.wy,
                (tree.wz || player.z) + 6,
                10,
                fallColors,
                34,
                { grav: 120, vz: 26, life: 0.55 }
              );
            }
            break;
          }
        }
      }
    }

    const gz = getHeightAt(wx, wy);
    const pz = (gz !== null ? gz : player.z) + 2;
    let colors = ['#FFFDF8', '#FDE68A', '#CBD5E1'];
    let opts = { grav: 160, vz: 28, life: 0.42 };

    if (tool === 'water' || tool === 'refill') {
      colors = ['#7DD3FC', '#E0F2FE', '#38BDF8'];
      injectWaterRipple(wx, wy, 0.8, 2);
    } else if (tool === 'harvest') {
      colors = ['#6B4226', '#8C5A37', '#40916C', '#74C69D'];
      opts = { isLeaf: true, grav: 56, vz: 26, life: 0.72 };
    } else if (tool === 'seed' || tool === 'tree' || tool === 'plant') {
      colors = ['#4ADE80', '#22C55E', '#FACC15'];
      opts = { isLeaf: true, grav: 48, vz: 22, life: 0.65 };
    } else if (tool === 'hut') {
      colors = ['#D97706', '#B45309', '#FDE68A'];
    } else if (tool === 'campfire' || tool === 'ring_campfire') {
      colors = ['#F97316', '#FACC15', '#94A3B8'];
    }

    if (particles.length < 220) {
      spawnParticles(wx, wy, pz, 8, colors, 28, opts);
    }
  }

  function setTouchKey(code, pressed) {
    keys[code] = !!pressed;
  }

  function triggerJump() {
    player.jumpBuffer = 0.14;
  }

  function getDebugSnapshot() {
    return {
      fps: currentFps,
      player: { x: player.x, y: player.y, z: player.z },
      hour: SKY.hour,
      weather: { ...SKY.weather },
      props: props.length,
      turn
    };
  }

  function projectCellDiamond(cx, cy) {
    const x0 = (cx * CELL_SUB - HALF_GRID) * VOX;
    const x1 = ((cx + 1) * CELL_SUB - HALF_GRID) * VOX;
    const y0 = (cy * CELL_SUB - HALF_GRID) * VOX;
    const y1 = ((cy + 1) * CELL_SUB - HALF_GRID) * VOX;
    const cWx = (x0 + x1) * 0.5;
    const cWy = (y0 + y1) * 0.5;
    const gz = getHeightAt(cWx, cWy);
    const surfZ = gz !== null ? gz : 6;
    const z = surfZ + 0.25;
    return {
      centerP: project(cWx, cWy, surfZ),
      corners: [
        project(x0, y0, z),
        project(x1, y0, z),
        project(x1, y1, z),
        project(x0, y1, z)
      ]
    };
  }

  function strokeFillDiamond(corners, fillStyle, strokeStyle, lineWidth) {
    ctx.beginPath();
    ctx.moveTo(corners[0].x * pixelScale, corners[0].y * pixelScale);
    for (let k = 1; k < 4; k++) {
      ctx.lineTo(corners[k].x * pixelScale, corners[k].y * pixelScale);
    }
    ctx.closePath();
    if (fillStyle) {
      ctx.fillStyle = fillStyle;
      ctx.fill();
    }
    if (strokeStyle) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth || 2;
      ctx.stroke();
    }
  }

  function collectLogsNearCell(gx, gy, radiusWorld = 24) {
    const { wx, wy } = simCellToWorld(gx, gy);
    const r = Number.isFinite(radiusWorld) && radiusWorld > 0 ? radiusWorld : 24;
    let count = 0;
    for (let i = debrisDrops.length - 1; i >= 0; i--) {
      const d = debrisDrops[i];
      if (!d || d.modelKey !== 'wood_log' || d._picked || d.carried) continue;
      if (Math.hypot(d.x - wx, d.y - wy) <= r) {
        d._picked = true;
        debrisDrops.splice(i, 1);
        count++;
        if (particles.length < 220) {
          spawnParticles(
            d.x,
            d.y,
            (d.z || player.z) + 3,
            6,
            ['#8C5A37', '#C6986B', '#E7C9A9'],
            22,
            { grav: 90, vz: 20, life: 0.45 }
          );
        }
      }
    }
    if (count > 0 && typeof playTone === 'function') {
      playTone(460, 690, 0.08, 'triangle', 0.045);
    }
    return { count };
  }

  const GHOST_MODEL_SPECS = {
    hut: { key: 'hut_tent_0', scale: 1.0 },
    campfire: { key: 'campfire', scale: 0.62 },
    windbreak: { key: 'windbreak_fence', scale: 1.0 },
    bridge_plank: { key: 'windbreak_fence', scale: 0.85 },
    well: { key: 'stone_lantern', scale: 0.88 },
    crop: { key: 'bush_berry', scale: 0.82 },
    kiln: { key: 'stall_kiln', scale: 0.96 },
    oven: { key: 'stall_oven', scale: 0.98 },
    smith: { key: 'stall_smith', scale: 1.0 },
    warehouse: { key: 'warehouse_ext', scale: 1.12 },
    social: { key: 'bench_wood', scale: 0.85 },
    tree: { key: 'pine_tree', scale: 1.0 },
    seed: { key: 'bush_green', scale: 0.95 }
  };

  function drawRadiusHalo(cx, cy, radius, fillStyle, strokeStyle, opts) {
    if (!Number.isFinite(radius) || radius <= 0) return;
    const cWx = ((cx + 0.5) * CELL_SUB - HALF_GRID) * VOX;
    const cWy = ((cy + 0.5) * CELL_SUB - HALF_GRID) * VOX;
    const gz = getHeightAt(cWx, cWy);
    const surfZ = gz !== null && gz !== undefined ? gz : 6;
    const z = surfZ + 0.45;
    const radiusWorld = radius * CELL_SUB * VOX;
    const segments = Math.max(40, Math.min(96, Math.round(radius * 3)));

    ctx.save();
    ctx.beginPath();
    for (let k = 0; k <= segments; k++) {
      const a = (k / segments) * Math.PI * 2;
      const p = project(cWx + Math.cos(a) * radiusWorld, cWy + Math.sin(a) * radiusWorld, z);
      const sx = p.x * pixelScale;
      const sy = p.y * pixelScale;
      if (k === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    if (opts && Array.isArray(opts.lineDash)) {
      ctx.setLineDash(opts.lineDash);
    }
    if (fillStyle) {
      ctx.fillStyle = fillStyle;
      ctx.fill();
    }
    if (strokeStyle) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = (opts && Number.isFinite(opts.lineWidth)) ? opts.lineWidth : 2.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawOverlayBadge(text, anchorX, anchorY, bgColor, borderColor, textColor) {
    ctx.save();
    const maxW = typeof viewW === 'number' && viewW > 0 ? viewW : 800;
    const maxH = typeof viewH === 'number' && viewH > 0 ? viewH : 600;
    const padX = 9;
    const bh = 24;
    // Rótulo longo (espécie · bioma · anda até lá · rede) não pode vazar da
    // tela no celular: encolhe a fonte e, se ainda não couber, trunca.
    let fontPx = 12;
    let label = String(text);
    ctx.font = `600 ${fontPx}px "Standard Type Squat", system-ui, -apple-system, sans-serif`;
    while (fontPx > 9 && ctx.measureText(label).width + padX * 2 > maxW - 16) {
      fontPx -= 0.5;
      ctx.font = `600 ${fontPx}px "Standard Type Squat", system-ui, -apple-system, sans-serif`;
    }
    while (label.length > 4 && ctx.measureText(label).width + padX * 2 > maxW - 16) {
      label = label.slice(0, -2).trimEnd() + '…';
    }
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width;
    const bw = Math.round(tw + padX * 2);
    const bx = Math.max(8, Math.min(maxW - bw - 8, Math.round(anchorX - bw * 0.5)));
    const by = Math.max(8, Math.min(maxH - bh - 8, Math.round(anchorY - bh)));

    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.beginPath();
    ctx.roundRect(bx + 1, by + 2, bw, bh, 7);
    ctx.fill();

    ctx.fillStyle = bgColor;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = textColor;
    ctx.fillText(label, bx + padX, by + bh * 0.5 + 0.5);
    ctx.restore();
  }

  window.__STUDIO_OVERLAY__ = function () {
    if (typeof ctx === 'undefined' || !ctx) return;

    ctx.save();
    try {
      if (hoverPreview.active) {
        const { gx, gy, tool, valid, windAngle, network } = hoverPreview;
      // 0. Alcance do jogador (Plantar): anel em volta do personagem
      if (hoverPreview.reach > 0) {
        const pc = getPlayerSimCell(lastWorldSize);
        drawRadiusHalo(pc.gx, pc.gy, hoverPreview.reach + 0.5, null,
          hoverPreview.inReach ? 'rgba(94, 234, 212, 0.75)' : 'rgba(94, 234, 212, 0.40)',
          { lineWidth: 1.5, lineDash: [2, 5] });
      }

      // 1a. Well keeping-out / clearing halo & tree-exclusion boundary
      const isBushPlant = tool === 'seed' || (
        tool === 'plant' &&
        (hoverPreview.label.startsWith('Arbusto') || (network && network.radius > 0 && network.radius < 4.5))
      );
      const isTreeHover = tool === 'tree' || (tool === 'plant' && !isBushPlant);
      if (tool === 'tree' || tool === 'seed' || tool === 'plant' || hoverPreview.wellClearing || hoverPreview.wellNoTree || hoverPreview.wellNoTreeRadius > 0) {
        const wx = Number.isFinite(hoverPreview.wellX) ? hoverPreview.wellX : lastWellX;
        const wy = Number.isFinite(hoverPreview.wellY) ? hoverPreview.wellY : lastWellY;
        const clearingR = hoverPreview.wellClearingRadius > 0
          ? hoverPreview.wellClearingRadius
          : (hoverPreview.wellNoTreeRadius > 0 && hoverPreview.wellNoTreeRadius <= 5 && !hoverPreview.wellNoTree
            ? hoverPreview.wellNoTreeRadius
            : 3.5);
        const drawSquareHalo = (cx, cy, minOff, maxOff, fillStyle, strokeStyle, lineWidth = 1.8, lineDash = [6, 4]) => {
          const c0 = projectCellDiamond(cx + minOff, cy + minOff).corners[0];
          const c1 = projectCellDiamond(cx + maxOff, cy + minOff).corners[1];
          const c2 = projectCellDiamond(cx + maxOff, cy + maxOff).corners[2];
          const c3 = projectCellDiamond(cx + minOff, cy + maxOff).corners[3];
          ctx.save();
          ctx.setLineDash(lineDash);
          if (fillStyle) {
            ctx.fillStyle = fillStyle;
            ctx.beginPath();
            ctx.moveTo(c0.x * pixelScale, c0.y * pixelScale);
            ctx.lineTo(c1.x * pixelScale, c1.y * pixelScale);
            ctx.lineTo(c2.x * pixelScale, c2.y * pixelScale);
            ctx.lineTo(c3.x * pixelScale, c3.y * pixelScale);
            ctx.closePath();
            ctx.fill();
          }
          ctx.strokeStyle = strokeStyle;
          ctx.lineWidth = lineWidth;
          ctx.beginPath();
          ctx.moveTo(c0.x * pixelScale, c0.y * pixelScale);
          ctx.lineTo(c1.x * pixelScale, c1.y * pixelScale);
          ctx.lineTo(c2.x * pixelScale, c2.y * pixelScale);
          ctx.lineTo(c3.x * pixelScale, c3.y * pixelScale);
          ctx.closePath();
          ctx.stroke();
          ctx.restore();
        };
        if (hoverPreview.wellClearing !== false && (hoverPreview.wellClearing || tool === 'tree' || tool === 'seed' || tool === 'plant')) {
          drawSquareHalo(wx, wy, -3, 3, 'rgba(248, 113, 113, 0.08)', 'rgba(248, 113, 113, 0.65)', 1.6, [4, 4]);
        }
        const noTreeR = hoverPreview.wellNoTreeRadius > 5
          ? hoverPreview.wellNoTreeRadius
          : (hoverPreview.wellNoTree
            ? (hoverPreview.wellNoTreeRadius > 0 ? hoverPreview.wellNoTreeRadius : Math.max(7, Math.round(lastWorldSize * (10 / 270))))
            : 0);
        if (!isBushPlant && (isTreeHover || hoverPreview.wellNoTree) && noTreeR > 0) {
          // Área quadrada do Oásis 18x18 (2x2 módulos de 9x9)
          drawSquareHalo(wx, wy, -9, 8, null, 'rgba(249, 115, 22, 0.88)', 2.0, [7, 5]);
        }
      }

      // 1. Ecological radius ring for tree / seed / hut / campfire
      if (tool === 'tree' || tool === 'seed' || tool === 'plant') {
        const netRadius = network?.radius ?? (tool === 'tree' ? 6 : 3.5);
        const noSpreadRadius = network?.noSpreadRadius ?? (tool === 'tree' ? 4 : 2.5);
        const stable = Boolean(network?.stable);
        // A cor do círculo é o contrato com o toque e com o tutorial
        // ("plante onde o anel ficar verde"): verde = lugar válido,
        // tracejado quando está fora do alcance (tocar anda até lá e
        // planta na chegada); vermelho = inválido e bloqueia de verdade.
        // Âmbar aqui fazia o anel "nunca ficar verde" no uso normal,
        // porque quase todo alvo válido começa longe do personagem.
        const plantState = !valid ? 'invalid' : hoverPreview.inReach === false ? 'reach' : 'valid';
        const ringFill = plantState === 'invalid'
          ? 'rgba(248, 113, 113, 0.16)'
          : (stable ? 'rgba(74, 222, 128, 0.18)' : 'rgba(74, 222, 128, 0.12)');
        const ringStroke = plantState === 'invalid' ? '#F87171' : '#4ADE80';
        drawRadiusHalo(gx, gy, netRadius, ringFill, ringStroke,
          { lineWidth: 3, lineDash: plantState === 'reach' ? [7, 5] : [] });
        drawRadiusHalo(
          gx,
          gy,
          noSpreadRadius,
          null,
          plantState === 'invalid' ? 'rgba(254, 202, 202, 0.85)' : 'rgba(187, 247, 208, 0.85)',
          { lineWidth: 2, lineDash: [4, 4] }
        );
      } else if (tool === 'hut') {
        drawRadiusHalo(gx, gy, 3, 'rgba(245, 158, 11, 0.13)', 'rgba(245, 158, 11, 0.85)');
      } else if (tool === 'campfire') {
        drawRadiusHalo(gx, gy, 3.5, 'rgba(251, 146, 60, 0.12)', 'rgba(251, 146, 60, 0.82)');
      }

      // 1b. Grid isométrica visível ao redor do cursor ao plantar/construir/agir + lote pontilhado da cabana / 5x5 suculenta
      const showGridTools = new Set([
        'plant', 'tree', 'seed', 'hut', 'social', 'warehouse', 'campfire', 'windbreak', 'crop', 'mulch',
        'well', 'kiln', 'oven', 'smith', 'suggest_path', 'bridge_plank', 'pave',
        'dismantle', 'water', 'harvest', 'gather'
      ]);
      if (showGridTools.has(tool)) {
        for (let oy = -4; oy <= 4; oy++) {
          for (let ox = -4; ox <= 4; ox++) {
            const tx = gx + ox, ty = gy + oy;
            if (tx < 0 || ty < 0 || tx >= lastWorldSize || ty >= lastWorldSize) continue;
            const dist = Math.max(Math.abs(ox), Math.abs(oy));
            const alpha = Math.max(0.14, 0.46 - dist * 0.08);
            const cell = projectCellDiamond(tx, ty);
            strokeFillDiamond(cell.corners, null, `rgba(54, 38, 22, ${alpha.toFixed(2)})`, 1.15);
          }
        }
        if (tool === 'plant' && typeof hoverPreview.label === 'string' && hoverPreview.label.startsWith('Suculenta')) {
          for (let oy = -2; oy <= 2; oy++) {
            for (let ox = -2; ox <= 2; ox++) {
              const tx = gx + ox, ty = gy + oy;
              if (tx < 0 || ty < 0 || tx >= lastWorldSize || ty >= lastWorldSize) continue;
              const cell = projectCellDiamond(tx, ty);
              strokeFillDiamond(cell.corners, 'rgba(56, 189, 248, 0.14)', 'rgba(56, 189, 248, 0.45)', 1.0);
            }
          }
        }
        if (tool === 'hut') {
          const r = ((hoverPreview.rot || 0) % 4 + 4) % 4;
          const mod2Offsets = [[9, 0], [0, 9], [-9, 0], [0, -9]];
          const doorDirs = [[0, 1], [1, 0], [0, -1], [-1, 0]];
          const doorDir = doorDirs[r];
          const drawLotBox = (cx, cy, strokeCol) => {
            const c0 = projectCellDiamond(cx - 4, cy - 4).corners[0];
            const c1 = projectCellDiamond(cx + 4, cy - 4).corners[1];
            const c2 = projectCellDiamond(cx + 4, cy + 4).corners[2];
            const c3 = projectCellDiamond(cx - 4, cy + 4).corners[3];
            ctx.save();
            ctx.setLineDash([5, 4]);
            ctx.strokeStyle = strokeCol;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(c0.x * pixelScale, c0.y * pixelScale);
            ctx.lineTo(c1.x * pixelScale, c1.y * pixelScale);
            ctx.lineTo(c2.x * pixelScale, c2.y * pixelScale);
            ctx.lineTo(c3.x * pixelScale, c3.y * pixelScale);
            ctx.closePath();
            ctx.stroke();
            ctx.restore();
          };
          drawLotBox(gx, gy, valid ? 'rgba(251, 191, 36, 0.85)' : 'rgba(248, 113, 113, 0.75)');
          const hasPlayerLot = lastSimWorld && Array.isArray(lastSimWorld.lots) && lastSimWorld.lots.some((l) => l.job === 'player_hut');
          if (!hasPlayerLot) {
            drawLotBox(gx + mod2Offsets[r][0], gy + mod2Offsets[r][1], valid ? 'rgba(94, 234, 212, 0.75)' : 'rgba(248, 113, 113, 0.60)');
          }
          if (typeof simCellToWorld === 'function' && typeof project === 'function') {
            const sideX = -doorDir[1];
            const sideY = doorDir[0];
            const baseW = simCellToWorld(gx + doorDir[0] * 0.56, gy + doorDir[1] * 0.56);
            const tipW = simCellToWorld(gx + doorDir[0] * 1.12, gy + doorDir[1] * 1.12);
            const leftW = simCellToWorld(gx + doorDir[0] * 0.56 + sideX * 0.28, gy + doorDir[1] * 0.56 + sideY * 0.28);
            const rightW = simCellToWorld(gx + doorDir[0] * 0.56 - sideX * 0.28, gy + doorDir[1] * 0.56 - sideY * 0.28);
            const doorGz = ((typeof getHeightAt === 'function' ? getHeightAt(baseW.wx, baseW.wy) : 6) ?? 6) + 0.55;
            const tipP = project(tipW.wx, tipW.wy, doorGz);
            const leftP = project(leftW.wx, leftW.wy, doorGz);
            const rightP = project(rightW.wx, rightW.wy, doorGz);
            if (tipP && leftP && rightP) {
              ctx.save();
              ctx.beginPath();
              ctx.moveTo(tipP.x * pixelScale, tipP.y * pixelScale);
              ctx.lineTo(leftP.x * pixelScale, leftP.y * pixelScale);
              ctx.lineTo(rightP.x * pixelScale, rightP.y * pixelScale);
              ctx.closePath();
              ctx.fillStyle = valid ? '#FACC15' : '#F87171';
              ctx.strokeStyle = '#451A03';
              ctx.lineWidth = 1.6;
              ctx.fill();
              ctx.stroke();
              ctx.restore();
            }
          }
          if (lastSimWorld && lastSimWorld.struct) {
            const S = lastSimWorld.size || 64;
            for (let hi = 0; hi < lastSimWorld.struct.length; hi++) {
              if (lastSimWorld.struct[hi] === 4) {
                drawLotBox(hi % S, (hi / S) | 0, 'rgba(245, 239, 230, 0.42)');
              }
            }
          }
        }
      }

      // 2. Primary hovered tile diamond (gx, gy) — water is strictly 1-tile in v0.5
      const mainTile = projectCellDiamond(gx, gy);
      const isDismantle = tool === 'dismantle';
      const primaryStroke = tool === 'water'
        ? (valid ? '#38BDF8' : '#F87171')
        : (isDismantle
          ? (valid ? '#FB923C' : '#F87171')
          : (valid ? '#4ADE80' : '#F87171'));
      const primaryFill = tool === 'water'
        ? (valid ? 'rgba(56, 189, 248, 0.28)' : 'rgba(248, 113, 113, 0.24)')
        : (isDismantle
          ? (valid ? 'rgba(251, 146, 60, 0.32)' : 'rgba(248, 113, 113, 0.16)')
          : (valid ? 'rgba(74, 222, 128, 0.22)' : 'rgba(248, 113, 113, 0.24)'));
      strokeFillDiamond(mainTile.corners, primaryFill, primaryStroke, isDismantle && valid ? 2.6 : 2.2);
      if (isDismantle && valid) {
        const c = mainTile.corners;
        ctx.save();
        ctx.strokeStyle = 'rgba(254, 215, 170, 0.90)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(c[0].x * pixelScale, c[0].y * pixelScale);
        ctx.lineTo(c[2].x * pixelScale, c[2].y * pixelScale);
        ctx.moveTo(c[1].x * pixelScale, c[1].y * pixelScale);
        ctx.lineTo(c[3].x * pixelScale, c[3].y * pixelScale);
        ctx.stroke();
        ctx.restore();
      }

      // 3. Luminous dotted network links from (gx, gy) to neighbors
      if ((tool === 'tree' || tool === 'seed' || tool === 'plant') && Array.isArray(network?.links) && network.links.length > 0) {
        const sx = mainTile.centerP.x * pixelScale;
        const sy = mainTile.centerP.y * pixelScale;
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.lineCap = 'round';
        ctx.strokeStyle = !valid ? 'rgba(248, 113, 113, 0.88)' : 'rgba(74, 222, 128, 0.92)';
        ctx.lineWidth = 2;
        for (let k = 0; k < network.links.length; k++) {
          const nb = network.links[k];
          const nbTile = projectCellDiamond(nb.x, nb.y);
          const nx = nbTile.centerP.x * pixelScale;
          const ny = nbTile.centerP.y * pixelScale;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(nx, ny);
          ctx.stroke();

          ctx.fillStyle = !valid ? '#FCA5A5' : '#86EFAC';
          ctx.beginPath();
          ctx.arc(nx, ny, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 3b. Cabana: a fogueirinha que vem junto, na frente da porta
      const comp = hoverPreview.companion;
      if (tool === 'hut' && comp && typeof getPropImpostor === 'function' && typeof propModels !== 'undefined' && propModels.campfire) {
        const cTile = projectCellDiamond(comp.gx, comp.gy);
        strokeFillDiamond(cTile.corners, 'rgba(251, 191, 36, 0.20)', '#FBBF24', 1.6);
        const cm = propModels.campfire;
        const cImp = getPropImpostor(cm, 0, 0.62, Math.ceil(cm.count * 0.62), cm.count - 1, true);
        if (cImp && cImp.canvas) {
          ctx.globalAlpha = 0.6;
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(cImp.canvas, (cTile.centerP.x - cImp.ax) * pixelScale, (cTile.centerP.y - cImp.ay) * pixelScale,
            cImp.W * pixelScale, cImp.H * pixelScale);
          ctx.globalAlpha = 1.0;
        }
      }

      // 4. Ghost voxel miniature preview
      let badgeAnchorX = mainTile.centerP.x * pixelScale;
      let badgeAnchorY = mainTile.centerP.y * pixelScale - 26;
      const ghostSpec = GHOST_MODEL_SPECS[tool];
      if (ghostSpec && typeof getPropImpostor === 'function') {
        const model = ghostSpec.key === 'pine_tree'
          ? ((typeof pineTreeVariants !== 'undefined' && pineTreeVariants && pineTreeVariants[0]) || propModels.pine_tree)
          : (typeof propModels !== 'undefined' ? propModels[ghostSpec.key] : null);
        if (model) {
          const imp = getPropImpostor(
            model,
            (tool === 'hut' || tool === 'windbreak') ? (hoverPreview.rot || 0) * Math.PI * 0.5 : 0,
            ghostSpec.scale,
            Math.ceil(model.count * ghostSpec.scale),
            model.count - 1,
            true
          );
          if (imp && imp.canvas) {
            const centerP = mainTile.centerP;
            ctx.globalAlpha = 0.62;
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(
              imp.canvas,
              (centerP.x - imp.ax) * pixelScale,
              (centerP.y - imp.ay) * pixelScale,
              imp.W * pixelScale,
              imp.H * pixelScale
            );
            ctx.globalAlpha = 1.0;
            badgeAnchorY = (centerP.y - imp.ay) * pixelScale - 8;

            if (!valid) {
              const bx = centerP.x * pixelScale;
              const by = centerP.y * pixelScale;
              ctx.strokeStyle = '#EF4444';
              ctx.lineWidth = 2.5;
              ctx.beginPath();
              ctx.ellipse(bx, by, 8 * pixelScale, 4.5 * pixelScale, 0, 0, Math.PI * 2);
              ctx.stroke();
            }
          }
        }
      }

      // 5. Compact CSS-pixel badge above the 3D ghost
      if (tool === 'tree' || tool === 'seed' || tool === 'plant') {
        const rawScore = network?.score ?? (tool === 'tree' ? 5 : 2);
        const scoreStr = Number.isInteger(rawScore) ? String(rawScore) : rawScore.toFixed(1);
        const target = network?.target ?? 15;
        const stable = Boolean(network?.stable);
        const prefix = hoverPreview.label ? `${hoverPreview.label} · ` : '';
        const label = prefix + (stable ? `🌿 Rede: ${scoreStr}/${target} ✓ Seca` : `🌿 Rede: ${scoreStr}/${target}`);
        drawOverlayBadge(
          label,
          badgeAnchorX,
          badgeAnchorY,
          stable ? 'rgba(6, 78, 59, 0.90)' : 'rgba(120, 53, 15, 0.90)',
          stable ? '#34D399' : '#FBBF24',
          stable ? '#ECFDF5' : '#FEF3C7'
        );
      } else if (tool === 'hut') {
        drawOverlayBadge('🛖 Solo ≥ 0', badgeAnchorX, badgeAnchorY, 'rgba(120, 53, 15, 0.90)', '#F59E0B', '#FEF3C7');
      } else if (tool === 'campfire') {
        drawOverlayBadge('🔥 Calor Noturno', badgeAnchorX, badgeAnchorY, 'rgba(124, 45, 18, 0.90)', '#FB923C', '#FFEDD5');
      } else if (tool === 'dismantle' && valid) {
        const dismantleLabel = hoverPreview.label ? `🔨 Desmontar · ${hoverPreview.label}` : '🔨 Desmontar';
        drawOverlayBadge(dismantleLabel, badgeAnchorX, badgeAnchorY, 'rgba(124, 45, 18, 0.90)', '#FB923C', '#FFEDD5');
      } else if (hoverPreview.label) {
        // o nome do chão (picada, trilha...) nas outras ferramentas
        drawOverlayBadge(hoverPreview.label, badgeAnchorX, badgeAnchorY, 'rgba(41, 32, 24, 0.90)', '#C8A27A', '#F5EFE6');
      }

      // 5b. Sem balão de ferramenta: no PC o cursor já é a ferramenta e não tapa o alvo.
      }

      // 5d. Barrinhas de progresso sobre casas em reforma/upgrade
      if (lastSimWorld && Array.isArray(lastSimWorld.hutUpgrades) && lastSimWorld.hutUpgrades.length > 0 && typeof isoProject === 'function') {
        ctx.save();
        for (let ui = 0; ui < lastSimWorld.hutUpgrades.length; ui++) {
          const upg = lastSimWorld.hutUpgrades[ui];
          if (!upg) continue;
          const hx = upg.hutIdx % lastSimWorld.size;
          const hy = (upg.hutIdx / lastSimWorld.size) | 0;
          const wx = (hx + 0.5 - lastSimWorld.size * 0.5) * CELL_WORLD_SCALE;
          const wy = (hy + 0.5 - lastSimWorld.size * 0.5) * CELL_WORLD_SCALE;
          const wz = lastSimWorld.hmap ? lastSimWorld.hmap[upg.hutIdx] * TERRAIN_HEIGHT_SCALE : 0;
          const p = isoProject(wx, wy, wz + 28, camYaw, camTilt, camX, camY, camZ);
          if (!p) continue;
          const px = p.x * pixelScale;
          const py = p.y * pixelScale;
          const ratio = Math.max(0, Math.min(1, (upg.progress || 0) / Math.max(1, upg.workNeeded || 1)));
          const bw = 44, bh = 7;
          ctx.fillStyle = 'rgba(20, 16, 12, 0.85)';
          ctx.fillRect(px - bw * 0.5 - 1, py - 1, bw + 2, bh + 2);
          ctx.fillStyle = '#F59E0B';
          ctx.fillRect(px - bw * 0.5, py, bw * ratio, bh);
        }
        ctx.restore();
      }

      // 6. Moradores, aves dispersoras e caravana do Bloco D projetados no mundo
      // 5c. Cerquinha baixa de gravetos nos cantos dos lotes construídos e pedrinhas nos cantos de lotes sociais/Oásis
      if (lastSimWorld && Array.isArray(lastSimWorld.lots)) {
        ctx.save();
        const drawPost = (pt) => {
          const px = pt.x * pixelScale;
          const py = pt.y * pixelScale;
          ctx.fillStyle = '#451A03';
          ctx.fillRect(px - 2.5, py - 7, 5, 8);
          ctx.fillStyle = '#B45309';
          ctx.fillRect(px - 1.5, py - 6, 3, 6);
        };
        const drawRail = (pA, pB) => {
          const ax = pA.x * pixelScale, ay = (pA.y - 3) * pixelScale;
          const bx = pB.x * pixelScale, by = (pB.y - 3) * pixelScale;
          ctx.strokeStyle = '#451A03';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.strokeStyle = '#D97706';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.stroke();
        };
        for (let li = 0; li < lastSimWorld.lots.length; li++) {
          const lot = lastSimWorld.lots[li];
          if (!Array.isArray(lot.modules) || lot.modules.length === 0) continue;
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (let mi = 0; mi < lot.modules.length; mi++) {
            const m = lot.modules[mi];
            if (m.x < minX) minX = m.x;
            if (m.y < minY) minY = m.y;
            if (m.x + 8 > maxX) maxX = m.x + 8;
            if (m.y + 8 > maxY) maxY = m.y + 8;
          }
          const isSocial = lot.job === 'social';
          if (isSocial) {
            const pebbles = [
              [minX, minY], [minX + 1, minY], [minX, minY + 1],
              [maxX + 1, minY], [maxX, minY], [maxX + 1, minY + 1],
              [maxX + 1, maxY + 1], [maxX, maxY + 1], [maxX + 1, maxY],
              [minX, maxY + 1], [minX + 1, maxY + 1], [minX, maxY]
            ];
            for (let pi = 0; pi < pebbles.length; pi++) {
              const pt = projectCellDiamond(pebbles[pi][0], pebbles[pi][1]).corners[0];
              const px = pt.x * pixelScale;
              const py = pt.y * pixelScale;
              ctx.fillStyle = pi % 3 === 0 ? '#94A3B8' : '#CBD5E1';
              ctx.strokeStyle = '#334155';
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.ellipse(px, py, pi % 3 === 0 ? 3.5 : 2.5, pi % 3 === 0 ? 2.2 : 1.7, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          }
        }
        ctx.restore();
      }
      if (lastSimWorld && typeof project === 'function') {
        const drawnBadges = [];
        const drawNonOverlappingBadge = (text, px, py, bg, border, fg) => {
          let by = py;
          for (let tries = 0; tries < 4; tries++) {
            const collides = drawnBadges.some((b) => Math.abs(px - b.x) < 92 && Math.abs(by - b.y) < 26);
            if (!collides) break;
            by -= 26;
          }
          drawnBadges.push({ x: px, y: by });
          drawOverlayBadge(text, px, by, bg, border, fg);
        };
        const drawWorldTag = (gx, gy, label, bg, border) => {
          const wp = simCellToWorld(gx, gy);
          const gz = getHeightAt(wp.wx, wp.wy) ?? 6;
          const sp = project(wp.wx, wp.wy, gz + 6);
          if (!sp) return;
          drawOverlayBadge(label, sp.x * pixelScale, sp.y * pixelScale, bg, border, '#F8FAFC');
        };
        const npcList = [];
        const JOB_ICON = { generalist: '🧑‍🌾', forager: '🌾', farmer: '🌱', resident: '🏠', caretaker: '📦', social: '🪑', stroll: '🚶', kiln: '⚫', oven: '🍞', smith: '⚒️', miner: '⛏️', water: '💧', mason: '🧱', carpenter: '🪚', lumberjack: '🪓', planter: '🌿', keeper: '🕯️', builder: '🏗️' };
        const allHumans = [
          ...(Array.isArray(lastSimWorld.villagers) ? lastSimWorld.villagers : []),
          ...(Array.isArray(lastSimWorld.visitors) ? lastSimWorld.visitors : [])
        ];
        if (allHumans.length > 0) {
          const nowMs = performance.now();
          const dtNpc = lastNpcSmoothMs ? Math.min(0.05, Math.max(0.001, (nowMs - lastNpcSmoothMs) * 0.001)) : 0.016;
          lastNpcSmoothMs = nowMs;
          const seenKeys = new Set();
          let bakedThisFrame = 0;
          for (let k = 0; k < allHumans.length; k++) {
            const v = allHumans[k];
            if (!v || !Number.isFinite(v.x) || !Number.isFinite(v.y)) continue;
            const key = v.id !== undefined ? String(v.id) : (v.catalogId || ('idx_' + k));
            seenKeys.add(key);
            const targetW = simCellToWorld(v.x, v.y);
            let vis = npcSmoothState.get(key);
            if (!vis) {
              vis = { x: targetW.wx, y: targetW.wy, ang: 0, walkPhase: k * 1.7, walkHold: 0 };
              npcSmoothState.set(key, vis);
            }
            if (!Number.isFinite(vis.x) || !Number.isFinite(vis.y)) { vis.x = targetW.wx; vis.y = targetW.wy; }
            const dx = targetW.wx - vis.x;
            const dy = targetW.wy - vis.y;
            let dist = Math.hypot(dx, dy);
            if (dist > 48) {
              vis.x = targetW.wx;
              vis.y = targetW.wy;
              dist = 0;
            } else if (dist > 0.08) {
              const speed = dist > 10 ? dist * 1.85 : 11.4;
              const step = Math.min(dist, speed * dtNpc);
              vis.x += (dx / dist) * step;
              vis.y += (dy / dist) * step;
              vis.walkPhase += step * 0.85;
              vis.walkHold = 0.14;
              const targetAng = Math.atan2(dy, dx) - Math.PI * 0.5;
              let dAng = targetAng - vis.ang;
              while (dAng > Math.PI) dAng -= Math.PI * 2;
              while (dAng < -Math.PI) dAng += Math.PI * 2;
              vis.ang += dAng * Math.min(1, dtNpc * 11);
            } else {
              vis.walkHold = Math.max(0, (vis.walkHold || 0) - dtNpc);
              if (vis.walkHold <= 0) vis.walkPhase = 0;
            }
            const isChatFrozen = Boolean(v.chatFreezeUntil && (lastSimWorld.simTime || 0) < v.chatFreezeUntil);
            if (isChatFrozen && Number.isFinite(v.lookAtX) && Number.isFinite(v.lookAtY)) {
              const lookW = simCellToWorld(v.lookAtX, v.lookAtY);
              const ldx = lookW.wx - vis.x;
              const ldy = lookW.wy - vis.y;
              if (Math.hypot(ldx, ldy) > 0.5) {
                const targetAng = Math.atan2(ldy, ldx) - Math.PI * 0.5;
                let dAng = targetAng - vis.ang;
                while (dAng > Math.PI) dAng -= Math.PI * 2;
                while (dAng < -Math.PI) dAng += Math.PI * 2;
                vis.ang += dAng * Math.min(1, dtNpc * 14);
              }
            }
            const moving = !isChatFrozen && (dist > 0.2 || (vis.walkHold > 0 && Array.isArray(v.path) && v.path.length > 0));
            const gz = (typeof getHeightAt === 'function' ? getHeightAt(vis.x, vis.y) : 7) ?? 7;
            const JOB_AVATAR = { generalist: 0, forager: 0, farmer: 0, resident: 7, caretaker: 2, lumberjack: 0, mason: 5, carpenter: 5, builder: 2, miner: 4, smith: 3, keeper: 6, planter: 6, water: 2, oven: 7, kiln: 1 };
            const varIdx = (v.job && JOB_AVATAR[v.job] !== undefined) ? JOB_AVATAR[v.job] : (k % 8);
            let avatarKey = `custom_npc_${varIdx}`;
            if (v.catalogId && v.appearance && typeof window.customAvatarModels === 'object') {
              const catKey = `custom_cat_${v.catalogId}`;
              if (!window.customAvatarModels[catKey] && bakedThisFrame < 1) {
                bakedThisFrame++;
                const m = buildSpeciesChibiSliceSheet(v.appearance, { lazyWalk: true });
                if (m) {
                  window.customAvatarModels[catKey] = m;
                  if (typeof customAvatarModels !== 'undefined') customAvatarModels[catKey] = m;
                }
              }
              if (window.customAvatarModels[catKey]) avatarKey = catKey;
            }
            npcList.push({
              x: vis.x,
              y: vis.y,
              z: gz,
              scale: 0.92,
              avatar: avatarKey,
              walkPhase: moving ? vis.walkPhase : 0,
              onGround: true,
              isWalking: moving,
              selfAngle: vis.ang
            });
            if (v.isVisitor) {
              let badgeTxt = '🧭 Visitante';
              let badgeBorder = '#38BDF8';
              if (v.archetype === 'refugee' && !v.sheltered) {
                badgeTxt = '⛈️ Refugiado';
                badgeBorder = '#F87171';
              } else if (v.askingForHouse || ((v.stage || 1) >= (v.targetStages || 1))) {
                badgeTxt = '🏠 Quer morar';
                badgeBorder = '#4ADE80';
              } else if ((v.stage || 1) >= 2 || (v.affinity || 10) >= 25) {
                badgeTxt = '🧭 Gostando';
                badgeBorder = '#38BDF8';
              }
              const spTag = project(vis.x, vis.y, gz + 18);
              if (spTag) {
                drawNonOverlappingBadge(badgeTxt, spTag.x * pixelScale, spTag.y * pixelScale, 'rgba(38, 26, 16, 0.88)', badgeBorder, '#FEF3C7');
              }
              if (v.hasCampTent && v.campBuilt !== false && Number.isFinite(v.campX) && Number.isFinite(v.campY)) {
                const tentKey = houseModelKeyForLevel(0, 0);
                if (tentKey) {
                  const campW = simCellToWorld(v.campX, v.campY);
                  const campGz = (typeof getHeightAt === 'function' ? getHeightAt(campW.wx, campW.wy) : 7) ?? 7;
                  npcList.push({
                    x: campW.wx,
                    y: campW.wy,
                    z: campGz,
                    scale: 0.52,
                    avatar: tentKey,
                    walkPhase: 0,
                    onGround: true,
                    isWalking: false,
                    selfAngle: 0
                  });
                }
              }
            }
            // Nome/cargo dos aldeões fica apenas na caixa de inspeção/diálogo para não tampar o rosto
          }
          for (const oldKey of npcSmoothState.keys()) {
            if (!seenKeys.has(oldKey)) npcSmoothState.delete(oldKey);
          }
          // Estrelinhas nas tendas/oficinas (ou cabanas) dos profissionais que dominam técnicas
          if (Array.isArray(lastSimWorld.lots)) {
            for (let li = 0; li < lastSimWorld.lots.length; li++) {
              const lot = lastSimWorld.lots[li];
              if (!lot || lot.hutIdx < 0 || !Array.isArray(lot.modules)) continue;
              const owner = lastSimWorld.villagers.find((v) => v && v.homeIdx === lot.hutIdx);
              const stars = Array.isArray(owner?.knownTechs) ? owner.knownTechs.length : 0;
              if (stars <= 0) continue;
              const targetMod = lot.modules.length > 1 ? lot.modules[1] : lot.modules[0];
              const sx = targetMod.x + 4;
              const sy = targetMod.y + 4;
              drawWorldTag(sx, sy, '★'.repeat(stars), 'rgba(24, 18, 12, 0.88)', '#FBBF24');
            }
          }
        }
        if (Array.isArray(lastSimWorld.fauna)) {
          const nowFaunaMs = performance.now();
          const dtFauna = lastFaunaSmoothMs ? Math.min(0.05, Math.max(0.001, (nowFaunaMs - lastFaunaSmoothMs) * 0.001)) : 0.016;
          lastFaunaSmoothMs = nowFaunaMs;
          const nowT = nowFaunaMs * 0.006;
          const fm = typeof window !== 'undefined' ? window.__DEWKEEPER_FAUNA_MODELS__ : null;
          const FAUNA_3D_SCALE = {
            cat: 0.56,
            chicken: 0.52,
            fennec: 0.68,
            hare: 0.58,
            heron: 0.72,
            turtle: 0.58,
            armadillo: 0.58,
            owl: 0.60,
            frog: 0.48,
            songbird: 0.52,
            lizard: 0.54
          };
          const seenFaunaKeys = new Set();
          let faunaBakedThisFrame = 0;
          for (let k = 0; k < lastSimWorld.fauna.length; k++) {
            const b = lastSimWorld.fauna[k];
            if (!b) continue;
            const kind = b.kind || 'songbird';
            if (fm && fm.has3dModel(kind)) {
              const fKey = b.id !== undefined ? String(b.id) : (`f_${kind}_${k}`);
              seenFaunaKeys.add(fKey);
              const targetW = simCellToWorld(b.x, b.y);
              let fVis = faunaSmoothState.get(fKey);
              if (!fVis) {
                fVis = { x: targetW.wx, y: targetW.wy, ang: (k * 1.3) % (Math.PI * 2), walkPhase: k * 1.4, walkHold: 0 };
                faunaSmoothState.set(fKey, fVis);
              }
              const fdx = targetW.wx - fVis.x;
              const fdy = targetW.wy - fVis.y;
              let fDist = Math.hypot(fdx, fdy);
              if (fDist > 42) {
                fVis.x = targetW.wx;
                fVis.y = targetW.wy;
                fDist = 0;
              } else if (fDist > 0.06) {
                const fSpeed = fDist > 10 ? fDist * 1.7 : 9.6;
                const fStep = Math.min(fDist, fSpeed * dtFauna);
                fVis.x += (fdx / fDist) * fStep;
                fVis.y += (fdy / fDist) * fStep;
                fVis.walkPhase += fStep * 1.1;
                fVis.walkHold = 0.16;
                const tAng = Math.atan2(fdy, fdx) - Math.PI * 0.5;
                let dAng = tAng - fVis.ang;
                while (dAng > Math.PI) dAng -= Math.PI * 2;
                while (dAng < -Math.PI) dAng += Math.PI * 2;
                fVis.ang += dAng * Math.min(1, dtFauna * 10);
              } else {
                fVis.walkHold = Math.max(0, (fVis.walkHold || 0) - dtFauna);
                if (fVis.walkHold <= 0) fVis.walkPhase = 0;
              }
              const mKey = fm.getModelKey(kind, b.variant);
              const existing = typeof window.customAvatarModels === 'object' ? window.customAvatarModels[mKey] : null;
              if (!existing && faunaBakedThisFrame < 1) {
                faunaBakedThisFrame++;
                fm.ensureModel(kind, b.variant);
              }
              const readyModel = typeof window.customAvatarModels === 'object' ? window.customAvatarModels[mKey] : null;
              if (readyModel) {
                const fGz = (typeof getHeightAt === 'function' ? getHeightAt(fVis.x, fVis.y) : 6) ?? 6;
                const flightZ = (kind === 'songbird' || kind === 'owl') ? (10.5 + Math.sin(nowT * 0.45 + k) * 2.0) : 0;
                const hop3d = (kind === 'frog' || kind === 'hare') ? Math.max(0, Math.sin(nowT * 1.3 + k * 1.7)) * 2.2 : 0;
                const fMoving = fDist > 0.14 || fVis.walkHold > 0;
                npcList.push({
                  x: fVis.x,
                  y: fVis.y,
                  z: fGz + flightZ + hop3d,
                  scale: FAUNA_3D_SCALE[kind] || 0.55,
                  avatar: mKey,
                  walkPhase: fMoving ? fVis.walkPhase : 0,
                  onGround: flightZ === 0,
                  isWalking: fMoving,
                  selfAngle: fVis.ang
                });
                continue;
              }
            }
            const wp = simCellToWorld(b.x, b.y);
            const gz = getHeightAt(wp.wx, wp.wy) ?? 6;
            const flap = Math.sin(nowT + k * 2.1);
            const isFlyer = kind === 'songbird' || kind === 'owl' || kind === 'heron';
            const isBugFlyer = kind === 'butterfly' || kind === 'bee' || kind === 'dragonfly' || kind === 'firefly' || kind === 'moth';
            const isSwimmer = kind === 'fish';
            const hopZ = (kind === 'frog' || kind === 'hare' || kind === 'grasshopper')
              ? Math.max(0, Math.sin(nowT * 1.4 + k * 1.7)) * 3.8 : 0;
            const hoverZ = isSwimmer
              ? (gz + 0.6)
              : isFlyer
                ? (gz + (kind === 'heron' ? 4.5 : 9) + Math.sin(nowT * 0.45 + k) * 1.6)
                : isBugFlyer
                  ? (gz + 3.5 + Math.sin(nowT * 0.9 + k * 1.3) * 1.4)
                  : (gz + 0.8 + hopZ);

            const shP = isSwimmer ? null : project(wp.wx, wp.wy, gz + 0.5);
            const bdP = project(wp.wx, wp.wy, hoverZ);
            if (shP) {
              ctx.fillStyle = 'rgba(20, 15, 10, 0.22)';
              ctx.beginPath();
              ctx.ellipse(shP.x * pixelScale, shP.y * pixelScale, kind === 'fennec' || kind === 'heron' ? 4.2 : 2.8, 1.6, 0, 0, Math.PI * 2);
              ctx.fill();
            }
            if (!bdP) continue;
            const bx = Math.round(bdP.x * pixelScale);
            const by = Math.round(bdP.y * pixelScale);
            const wy = Math.round(flap * 2.4);

            if (kind === 'firefly' || kind === 'moth') {
              const glow = 0.55 + 0.45 * Math.sin(nowT * 1.6 + k * 2.3);
              ctx.fillStyle = kind === 'firefly' ? `rgba(217, 249, 157, ${(0.28 * glow).toFixed(2)})` : `rgba(253, 230, 138, ${(0.22 * glow).toFixed(2)})`;
              ctx.beginPath();
              ctx.arc(bx, by, 5, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = kind === 'firefly' ? '#D9F99D' : '#FDE68A';
              ctx.fillRect(bx - 1, by - 1, 2, 2);
              if (kind === 'moth') {
                ctx.fillStyle = '#92400E';
                ctx.fillRect(bx - 3, by - 1 + Math.round(wy * 0.5), 2, 2);
                ctx.fillRect(bx + 1, by - 1 + Math.round(wy * 0.5), 2, 2);
              }
            } else if (kind === 'butterfly') {
              const wingCols = ['#F472B6', '#FBBF24', '#38BDF8'];
              ctx.fillStyle = wingCols[(b.id || k) % wingCols.length];
              ctx.fillRect(bx - 3, by - 2 + wy, 2, 3);
              ctx.fillRect(bx + 2, by - 2 + wy, 2, 3);
              ctx.fillStyle = '#1E1B18';
              ctx.fillRect(bx, by - 1, 1, 3);
            } else if (kind === 'bee') {
              ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
              ctx.fillRect(bx - 2, by - 2 + Math.round(flap * 1.5), 2, 2);
              ctx.fillRect(bx + 1, by - 2 + Math.round(flap * 1.5), 2, 2);
              ctx.fillStyle = '#FACC15';
              ctx.fillRect(bx - 1, by, 3, 2);
              ctx.fillStyle = '#18181B';
              ctx.fillRect(bx, by, 1, 2);
            } else if (kind === 'dragonfly') {
              ctx.fillStyle = '#BAE6FD';
              ctx.fillRect(bx - 3, by - 1 + Math.round(wy * 0.6), 3, 1);
              ctx.fillRect(bx + 1, by - 1 + Math.round(wy * 0.6), 3, 1);
              ctx.fillStyle = '#06B6D4';
              ctx.fillRect(bx - 1, by, 4, 1);
            } else if (kind === 'ladybug' || kind === 'beetle' || kind === 'grasshopper') {
              ctx.fillStyle = kind === 'ladybug' ? '#DC2626' : (kind === 'beetle' ? '#312E81' : '#84CC16');
              ctx.fillRect(bx - 1, by - 1, kind === 'grasshopper' ? 3 : 2, 2);
              ctx.fillStyle = '#18181B';
              ctx.fillRect(bx + 1, by - 1, 1, 1);
            } else if (kind === 'fish') {
              const swim = Math.round(Math.sin(nowT * 1.8 + k) * 1.5);
              ctx.fillStyle = (k % 2 === 0) ? '#FB923C' : '#38BDF8';
              ctx.fillRect(bx - 2 + swim, by, 3, 2);
              ctx.fillStyle = '#FDE68A';
              ctx.fillRect(bx - 3 + swim, by, 1, 2);
            } else if (kind === 'frog') {
              ctx.fillStyle = '#16A34A';
              ctx.fillRect(bx - 2, by - 1, 4, 2);
              ctx.fillStyle = '#BEF264';
              ctx.fillRect(bx - 1, by - 2, 1, 1);
              ctx.fillRect(bx + 1, by - 2, 1, 1);
            } else if (kind === 'turtle') {
              ctx.fillStyle = '#3F6212';
              ctx.fillRect(bx - 2, by - 2, 4, 3);
              ctx.fillStyle = '#A3E635';
              ctx.fillRect(bx + 2, by - 1, 2, 1);
            } else if (kind === 'lizard' || kind === 'snake') {
              ctx.fillStyle = kind === 'snake' ? '#4D7C0F' : '#A16207';
              ctx.fillRect(bx - 3, by, 5, 1);
              ctx.fillStyle = kind === 'snake' ? '#84CC16' : '#65A30D';
              ctx.fillRect(bx + 1, by - 1, 2, 1);
            } else if (kind === 'armadillo') {
              ctx.fillStyle = '#92400E';
              ctx.fillRect(bx - 2, by - 2, 4, 3);
              ctx.fillStyle = '#D6D3D1';
              ctx.fillRect(bx - 1, by - 1, 2, 1);
            } else if (kind === 'hare') {
              ctx.fillStyle = '#A16207';
              ctx.fillRect(bx - 2, by - 2, 4, 3);
              ctx.fillStyle = '#FEF3C7';
              ctx.fillRect(bx, by - 4, 1, 2);
              ctx.fillRect(bx + 1, by - 4, 1, 2);
            } else if (kind === 'heron') {
              ctx.fillStyle = '#475569';
              ctx.fillRect(bx, by, 1, 3);
              ctx.fillStyle = '#F8FAFC';
              ctx.fillRect(bx - 2, by - 2, 4, 2);
              ctx.fillRect(bx + 1, by - 5, 1, 3);
              ctx.fillStyle = '#F59E0B';
              ctx.fillRect(bx + 2, by - 5, 2, 1);
            } else if (kind === 'fennec') {
              ctx.fillStyle = '#EA580C';
              ctx.fillRect(bx - 2, by - 2, 5, 3);
              ctx.fillStyle = '#FEF3C7';
              ctx.fillRect(bx - 4, by - 2, 2, 2); // rabinho fofo
              ctx.fillRect(bx + 1, by - 4, 1, 2); // orelhões
              ctx.fillRect(bx + 2, by - 4, 1, 2);
            } else {
              // songbird & owl
              ctx.fillStyle = kind === 'owl' ? '#78350F' : '#3B2219';
              ctx.fillRect(bx - 4, by - 1 + wy, 3, 2);
              ctx.fillRect(bx + 2, by - 1 + wy, 3, 2);
              ctx.fillStyle = kind === 'owl' ? '#D6B892' : '#FEF3C7';
              ctx.fillRect(bx - 1, by - 1, 3, 2);
              ctx.fillStyle = kind === 'owl' ? '#FDE047' : '#F59E0B';
              ctx.fillRect(bx + 1, by, 2, 1);
            }
          }
          for (const oldFKey of faunaSmoothState.keys()) {
            if (!seenFaunaKeys.has(oldFKey)) faunaSmoothState.delete(oldFKey);
          }
        }
        // Esculturas de Arte Social colocadas no mundo (socialArt)
        const cm = typeof window !== 'undefined' ? window.DewKeeperCaravanModels : null;
        if (cm && Array.isArray(lastSimWorld.socialArt) && lastSimWorld.socialArt.length > 0) {
          let artBakedThisFrame = 0;
          for (let ai = 0; ai < lastSimWorld.socialArt.length; ai++) {
            const art = lastSimWorld.socialArt[ai];
            if (!art || !art.id || !Number.isFinite(art.x) || !Number.isFinite(art.y)) continue;
            const scKey = cm.getSculptureKey(art.id);
            if (!scKey) continue;
            let scModel = typeof window.customAvatarModels === 'object' ? window.customAvatarModels[scKey] : null;
            if (!scModel && artBakedThisFrame < 1) {
              artBakedThisFrame++;
              scModel = cm.ensureSculptureModel(art.id);
            }
            if (scModel) {
              const aw = simCellToWorld(art.x, art.y);
              const artGz = (typeof getHeightAt === 'function' ? getHeightAt(aw.wx, aw.wy) : 7) ?? 7;
              npcList.push({
                x: aw.wx,
                y: aw.wy,
                z: artGz,
                scale: 0.9,
                avatar: scKey,
                walkPhase: 0,
                onGround: true,
                isWalking: false,
                selfAngle: 0
              });
            }
          }
        }

        // Acampamento 3D da Caravana (Tenda + Animais/Carroça + Mercador Chibi)
        let caravanCenterW = null;
        let caravanGz = 7;
        let caravanMerchPos = null;
        let caravanMerchGz = 7;
        const c = lastSimWorld.caravan;
        if (!c || !c.active || !Number.isFinite(c.x) || !Number.isFinite(c.y)) {
          caravanSmoothPos = null;
          lastCaravanSmoothMs = 0;
        } else {
          const nowMs = performance.now();
          const dtCaravan = lastCaravanSmoothMs ? Math.min(0.05, Math.max(0.001, (nowMs - lastCaravanSmoothMs) * 0.001)) : 0.016;
          lastCaravanSmoothMs = nowMs;
          const targetCaravanW = simCellToWorld(c.x, c.y);
          if (!caravanSmoothPos || !Number.isFinite(caravanSmoothPos.x) || !Number.isFinite(caravanSmoothPos.y)) {
            caravanSmoothPos = { x: targetCaravanW.wx, y: targetCaravanW.wy, ang: 0, walkPhase: 0, walkHold: 0 };
          }
          const cdx = targetCaravanW.wx - caravanSmoothPos.x;
          const cdy = targetCaravanW.wy - caravanSmoothPos.y;
          let dist = Math.hypot(cdx, cdy);
          if (dist > 48) {
            caravanSmoothPos.x = targetCaravanW.wx;
            caravanSmoothPos.y = targetCaravanW.wy;
            dist = 0;
          } else if (dist > 0.08) {
            const speed = dist > 10 ? dist * 1.85 : 11.4;
            const step = Math.min(dist, speed * dtCaravan);
            caravanSmoothPos.x += (cdx / dist) * step;
            caravanSmoothPos.y += (cdy / dist) * step;
            caravanSmoothPos.walkPhase += step * 0.85;
            caravanSmoothPos.walkHold = 0.14;
            const targetAng = Math.atan2(cdy, cdx) - Math.PI * 0.5;
            let dAng = targetAng - caravanSmoothPos.ang;
            while (dAng > Math.PI) dAng -= Math.PI * 2;
            while (dAng < -Math.PI) dAng += Math.PI * 2;
            caravanSmoothPos.ang += dAng * Math.min(1, dtCaravan * 11);
          } else {
            caravanSmoothPos.walkHold = Math.max(0, (caravanSmoothPos.walkHold || 0) - dtCaravan);
            if (caravanSmoothPos.walkHold <= 0) caravanSmoothPos.walkPhase = 0;
          }
          const caravanMoving = dist > 0.15 || caravanSmoothPos.walkHold > 0;
          caravanCenterW = { wx: caravanSmoothPos.x, wy: caravanSmoothPos.y };
          caravanGz = (typeof getHeightAt === 'function' ? getHeightAt(caravanSmoothPos.x, caravanSmoothPos.y) : 7) ?? 7;
          const isCamped = !c.phase || c.phase === 'camped';
          const arch = c.archetype || 'botany';
          const visualStyle = c.visualStyle || 'desert';
          const campT = nowMs * 0.002;
          const fwdX = -Math.sin(caravanSmoothPos.ang);
          const fwdY = Math.cos(caravanSmoothPos.ang);
          const sideX = -fwdY;
          const sideY = fwdX;
          let caravanBakedThisFrame = 0;

          const ensureCaravanCached = (kind) => {
            if (!cm) return null;
            const mKey = cm.getCaravanKey(kind, arch);
            if (!mKey) return null;
            const existing = typeof window.customAvatarModels === 'object' ? window.customAvatarModels[mKey] : null;
            if (existing) return mKey;
            if (caravanBakedThisFrame < 2) {
              caravanBakedThisFrame++;
              if (cm.ensureCaravanModel(kind, arch)) return mKey;
            }
            return null;
          };

          if (isCamped) {
            if (hoverPreview.active && Math.hypot(hoverPreview.gx - c.x, hoverPreview.gy - c.y) <= 3.8) {
              const rx = Math.round(c.x);
              const ry0 = Math.round(c.y);
              const ry1 = Math.round(c.y + 1);
              if (rx >= 0 && rx < lastWorldSize) {
                if (ry0 >= 0 && ry0 < lastWorldSize) {
                  strokeFillDiamond(projectCellDiamond(rx, ry0).corners, 'rgba(250, 204, 21, 0.16)', '#FACC15', 1.8);
                }
                if (ry1 >= 0 && ry1 < lastWorldSize) {
                  strokeFillDiamond(projectCellDiamond(rx, ry1).corners, 'rgba(250, 204, 21, 0.16)', '#FACC15', 1.8);
                }
              }
            }
            const tentKey = ensureCaravanCached('tent');
            if (tentKey) {
              const tentGz = (typeof getHeightAt === 'function' ? getHeightAt(caravanSmoothPos.x, caravanSmoothPos.y) : caravanGz) ?? caravanGz;
              npcList.push({
                x: caravanSmoothPos.x,
                y: caravanSmoothPos.y,
                z: tentGz,
                scale: 0.98,
                avatar: tentKey,
                walkPhase: 0,
                onGround: true,
                isWalking: false,
                selfAngle: 0
              });
            }
          }

          if (visualStyle === 'desert' || c.hasCamel) {
            const camelKey = ensureCaravanCached('camel');
            if (camelKey) {
              const cx = isCamped ? (caravanSmoothPos.x - 22) : (caravanSmoothPos.x - fwdX * 14 + sideX * 4);
              const cy = isCamped ? (caravanSmoothPos.y + 12) : (caravanSmoothPos.y - fwdY * 14 + sideY * 4);
              const cGz = (typeof getHeightAt === 'function' ? getHeightAt(cx, cy) : caravanGz) ?? caravanGz;
              npcList.push({
                x: cx,
                y: cy,
                z: cGz,
                scale: 1.02,
                avatar: camelKey,
                walkPhase: (!isCamped && caravanMoving) ? caravanSmoothPos.walkPhase : 0,
                onGround: true,
                isWalking: !isCamped && caravanMoving,
                selfAngle: isCamped ? (-0.95 + Math.sin(campT * 1.1) * 0.05) : caravanSmoothPos.ang
              });
            }
          }

          if (visualStyle === 'valley' || c.hasWagon) {
            const wagonKey = ensureCaravanCached('wagon');
            if (wagonKey) {
              const wx = isCamped ? (caravanSmoothPos.x + 22) : (caravanSmoothPos.x - fwdX * 26);
              const wy = isCamped ? (caravanSmoothPos.y - 8) : (caravanSmoothPos.y - fwdY * 26);
              const wGz = (typeof getHeightAt === 'function' ? getHeightAt(wx, wy) : caravanGz) ?? caravanGz;
              npcList.push({
                x: wx,
                y: wy,
                z: wGz,
                scale: 0.95,
                avatar: wagonKey,
                walkPhase: (!isCamped && caravanMoving) ? caravanSmoothPos.walkPhase : 0,
                onGround: true,
                isWalking: !isCamped && caravanMoving,
                selfAngle: isCamped ? 0.28 : caravanSmoothPos.ang
              });
            }
            const muleKey = ensureCaravanCached('mule');
            if (muleKey) {
              const mx = isCamped ? (caravanSmoothPos.x + 24) : (caravanSmoothPos.x - fwdX * 13);
              const my = isCamped ? (caravanSmoothPos.y + 14) : (caravanSmoothPos.y - fwdY * 13);
              const mGz = (typeof getHeightAt === 'function' ? getHeightAt(mx, my) : caravanGz) ?? caravanGz;
              npcList.push({
                x: mx,
                y: my,
                z: mGz,
                scale: 0.88,
                avatar: muleKey,
                walkPhase: (!isCamped && caravanMoving) ? caravanSmoothPos.walkPhase : 0,
                onGround: true,
                isWalking: !isCamped && caravanMoving,
                selfAngle: isCamped ? (0.95 + Math.sin(campT * 1.25 + 1.4) * 0.05) : caravanSmoothPos.ang
              });
            }
          }

          // Mercador Chibi 3D ao lado da esteira de escambo (ou liderando a marcha)
          const merchX = isCamped ? (caravanSmoothPos.x - 8) : (caravanSmoothPos.x + fwdX * 4);
          const merchY = isCamped ? (caravanSmoothPos.y + 14) : (caravanSmoothPos.y + fwdY * 4);
          caravanMerchPos = { wx: merchX, wy: merchY };
          caravanMerchGz = (typeof getHeightAt === 'function' ? getHeightAt(merchX, merchY) : caravanGz) ?? caravanGz;
          const merchKey = `custom_merchant_${c.merchantId || 'caravan'}`;
          let merchAvatar = 'custom_npc_7';
          if (c.appearance && typeof window.customAvatarModels === 'object') {
            if (!window.customAvatarModels[merchKey] && caravanBakedThisFrame < 2) {
              caravanBakedThisFrame++;
              const mm = buildSpeciesChibiSliceSheet(c.appearance, { lazyWalk: true });
              if (mm) {
                window.customAvatarModels[merchKey] = mm;
                if (typeof customAvatarModels !== 'undefined') customAvatarModels[merchKey] = mm;
              }
            }
            if (window.customAvatarModels[merchKey]) merchAvatar = merchKey;
          }
          if (isCamped) {
            let targetMerchAng = 0;
            if (Number.isFinite(c.lookAtX) && Number.isFinite(c.lookAtY)) {
              const lookW = simCellToWorld(c.lookAtX, c.lookAtY);
              const ldx = lookW.wx - merchX;
              const ldy = lookW.wy - merchY;
              if (Math.hypot(ldx, ldy) > 0.5) {
                targetMerchAng = Math.atan2(ldy, ldx) - Math.PI * 0.5;
              }
            }
            let dMerchAng = targetMerchAng - caravanMerchantAng;
            while (dMerchAng > Math.PI) dMerchAng -= Math.PI * 2;
            while (dMerchAng < -Math.PI) dMerchAng += Math.PI * 2;
            caravanMerchantAng += dMerchAng * 0.2;
          } else {
            caravanMerchantAng = caravanSmoothPos.ang;
          }
          npcList.push({
            x: merchX,
            y: merchY,
            z: caravanMerchGz,
            scale: 0.92,
            avatar: merchAvatar,
            walkPhase: (!isCamped && caravanMoving) ? caravanSmoothPos.walkPhase : 0,
            onGround: true,
            isWalking: !isCamped && caravanMoving,
            selfAngle: isCamped ? caravanMerchantAng : caravanSmoothPos.ang
          });
        }

        window.__DEWKEEPER_NPCS__ = npcList;

        const rawPlayerCell = lastSimWorld._playerCell || (typeof getPlayerSimCell === 'function' ? getPlayerSimCell(lastWorldSize) : null);
        const playerCellX = rawPlayerCell ? (Number.isFinite(rawPlayerCell.gx) ? rawPlayerCell.gx : rawPlayerCell.x) : NaN;
        const playerCellY = rawPlayerCell ? (Number.isFinite(rawPlayerCell.gy) ? rawPlayerCell.gy : rawPlayerCell.y) : NaN;

        // Ovos de galinha no chão (eggDrops)
        if (Array.isArray(lastSimWorld.eggDrops) && lastSimWorld.eggDrops.length > 0) {
          const ps = Math.max(1, pixelScale);
          let nearestEgg = null;
          let nearestEggDist = Infinity;
          ctx.save();
          for (let ei = 0; ei < lastSimWorld.eggDrops.length; ei++) {
            const egg = lastSimWorld.eggDrops[ei];
            if (!egg) continue;
            const ex = Number.isFinite(egg.x) ? egg.x : egg.gx;
            const ey = Number.isFinite(egg.y) ? egg.y : egg.gy;
            if (!Number.isFinite(ex) || !Number.isFinite(ey)) continue;
            const ew = simCellToWorld(ex, ey);
            const eggGz = (typeof getHeightAt === 'function' ? getHeightAt(ew.wx, ew.wy) : 7) ?? 7;
            const spEgg = project(ew.wx, ew.wy, eggGz + 0.6);
            if (!spEgg) continue;
            const cx = spEgg.x * pixelScale;
            const cy = spEgg.y * pixelScale;
            const eyPx = cy - 2.4 * ps;

            ctx.fillStyle = 'rgba(59, 34, 25, 0.30)';
            ctx.beginPath();
            ctx.ellipse(cx, cy + 0.5 * ps, 3.0 * ps, 1.4 * ps, 0, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#3B2219';
            ctx.beginPath();
            ctx.ellipse(cx, eyPx, 2.7 * ps, 3.3 * ps, 0, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#FEF3C7';
            ctx.beginPath();
            ctx.ellipse(cx, eyPx, 2.0 * ps, 2.6 * ps, 0, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#FFFBEB';
            ctx.beginPath();
            ctx.ellipse(cx - 0.35 * ps, eyPx - 0.45 * ps, 1.45 * ps, 1.85 * ps, 0, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(
              Math.round(cx - 0.9 * ps),
              Math.round(eyPx - 1.5 * ps),
              Math.max(1, Math.round(0.9 * ps)),
              Math.max(1, Math.round(0.9 * ps))
            );

            if (Number.isFinite(playerCellX) && Number.isFinite(playerCellY)) {
              const d = Math.hypot(ex - playerCellX, ey - playerCellY);
              if (d <= 2.8 && d < nearestEggDist) {
                nearestEggDist = d;
                nearestEgg = { px: cx, py: eyPx - 3.6 * ps };
              }
            }
          }
          ctx.restore();
          if (nearestEgg) {
            drawNonOverlappingBadge(
              '🥚 [F] Pegar',
              nearestEgg.px,
              nearestEgg.py - 4,
              'rgba(38, 26, 16, 0.90)',
              '#FACC15',
              '#FFFBEB'
            );
          }
        }

        if (c && c.active && caravanCenterW) {
          const canvasW = typeof viewW === 'number' && viewW > 0 ? viewW : (typeof canvas !== 'undefined' && canvas ? (canvas.clientWidth || canvas.width || 800) : 800);
          const canvasH = typeof viewH === 'number' && viewH > 0 ? viewH : (typeof canvas !== 'undefined' && canvas ? (canvas.clientHeight || canvas.height || 600) : 600);
          const proj = project(caravanCenterW.wx, caravanCenterW.wy, caravanGz + 12);
          const sx = proj ? proj.x * pixelScale : -9999;
          const sy = proj ? proj.y * pixelScale : -9999;
          const onScreen = Boolean(proj && sx >= 16 && sx <= canvasW - 16 && sy >= 56 && sy <= canvasH - 72);
          const angleRad = Math.atan2(sy - canvasH * 0.5, sx - canvasW * 0.5);
          window.__DEWKEEPER_CARAVAN_SCREEN__ = {
            active: true,
            onScreen,
            sx,
            sy,
            angleRad,
            x: c.x,
            y: c.y,
            phase: c.phase || 'camped',
            merchantName: c.merchantName || 'Caravana',
            icon: c.icon || '🐪',
            archetype: c.archetype || 'botany',
            visualStyle: c.visualStyle || 'desert'
          };
          if (onScreen && caravanMerchPos) {
            const mTag = project(caravanMerchPos.wx, caravanMerchPos.wy, caravanMerchGz + 18);
            if (mTag) {
              const merchLabel = c.merchantName || 'Caravana';
              const caravanBadgeTxt = c.phase === 'arriving'
                ? `${c.icon || '🐪'} ${merchLabel} (chegando)`
                : (c.phase === 'leaving'
                  ? `${c.icon || '🐪'} ${merchLabel} (partindo)`
                  : `${c.icon || '🐪'} ${merchLabel}`);
              drawNonOverlappingBadge(
                caravanBadgeTxt,
                mTag.x * pixelScale,
                mTag.y * pixelScale,
                'rgba(120, 53, 15, 0.90)',
                '#FBBF24',
                '#FEF3C7'
              );
            }
          }
          if ((!c.phase || c.phase === 'camped') && Number.isFinite(playerCellX) && Number.isFinite(playerCellY)) {
            if (Math.hypot(playerCellX - c.x, playerCellY - c.y) <= 4.2) {
              const rugWx = caravanCenterW.wx;
              const rugWy = caravanCenterW.wy + 12;
              const rugGz = (typeof getHeightAt === 'function' ? getHeightAt(rugWx, rugWy) : caravanGz) ?? caravanGz;
              const rugTag = project(rugWx, rugWy, rugGz + 10);
              if (rugTag) {
                drawNonOverlappingBadge(
                  '🐪 [F] Abrir Banca',
                  rugTag.x * pixelScale,
                  rugTag.y * pixelScale,
                  'rgba(120, 53, 15, 0.94)',
                  '#FACC15',
                  '#FEF3C7'
                );
              }
            }
          }
        } else {
          window.__DEWKEEPER_CARAVAN_SCREEN__ = { active: false };
        }
        // Bandeirinhas de Waypoint (Sugerir Caminho) + fantasminha A*
        if (hoverPreview.active && Array.isArray(hoverPreview.waypointPath)) {
          for (let wi = 0; wi < hoverPreview.waypointPath.length; wi++) {
            const wc = hoverPreview.waypointPath[wi];
            const tile = projectCellDiamond(wc.gx, wc.gy);
            strokeFillDiamond(tile.corners, 'rgba(250, 204, 21, 0.28)', 'rgba(250, 204, 21, 0.88)', 1.6);
          }
        }
        if (Array.isArray(lastSimWorld.waypoints)) {
          for (let wi = 0; wi < lastSimWorld.waypoints.length; wi++) {
            const wp = lastSimWorld.waypoints[wi];
            const isActive = hoverPreview?.waypointAnchor && hoverPreview.waypointAnchor.x === wp.x && hoverPreview.waypointAnchor.y === wp.y;
            drawWorldTag(wp.x, wp.y, '🚩', isActive ? 'rgba(180, 83, 9, 0.95)' : 'rgba(30, 41, 59, 0.88)', isActive ? '#FBBF24' : '#F59E0B');
          }
        }
        if (hoverPreview.active && hoverPreview?.waypointAnchor && !(lastSimWorld.waypoints || []).some((w) => w.x === hoverPreview.waypointAnchor.x && w.y === hoverPreview.waypointAnchor.y)) {
          drawWorldTag(hoverPreview.waypointAnchor.x, hoverPreview.waypointAnchor.y, '🚩', 'rgba(180, 83, 9, 0.95)', '#FBBF24');
        }
        // Balãozinho de sede apenas quando a planta estiver crítica (< 35%) para não poluir o cenário
        if (lastSimWorld.flora && lastSimWorld.plantHp) {
          const S = lastSimWorld.size || 64;
          let thirstShown = 0;
          for (let pi = 0; pi < lastSimWorld.flora.length && thirstShown < 16; pi++) {
            const pfl = lastSimWorld.flora[pi];
            if (pfl !== 2 && pfl !== 3) continue;
            const maxEst = pfl === 3 ? 150 : 105;
            const ratio = lastSimWorld.plantHp[pi] / maxEst;
            if (ratio < 0.35) {
              const px = pi % S;
              const py = (pi / S) | 0;
              drawWorldTag(px, py, '💧!', 'rgba(153, 27, 27, 0.92)', '#FCA5A5');
              thirstShown++;
            }
          }
        }
        // Balões de fala 3D estilo quadrinhos/Tibia acima dos aldeões
        if (Array.isArray(lastSimWorld.npcSpeeches) && lastSimWorld.npcSpeeches.length > 0) {
          const nowSpeechMs = performance.now();
          ctx.save();
          ctx.font = 'bold 10px "StandardType", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          for (let si = 0; si < lastSimWorld.npcSpeeches.length; si++) {
            const spItem = lastSimWorld.npcSpeeches[si];
            if (!spItem || !spItem.text || (spItem.untilMs && nowSpeechMs > spItem.untilMs)) continue;
            const smooth = spItem.npcId !== undefined ? npcSmoothState.get(String(spItem.npcId)) : null;
            const wp = smooth ? { wx: smooth.x, wy: smooth.y } : simCellToWorld(spItem.x || 0, spItem.y || 0);
            const gz = (typeof getHeightAt === 'function' ? getHeightAt(wp.wx, wp.wy) : 6) ?? 6;
            const scr = project(wp.wx, wp.wy, gz + 18);
            if (!scr) continue;
            const cx = Math.round(scr.x * pixelScale);
            const cy = Math.round(scr.y * pixelScale);
            const words = String(spItem.text).trim().split(/\s+/);
            const lines = [];
            let cur = '';
            for (let wi = 0; wi < words.length && lines.length < 2; wi++) {
              const cand = cur ? `${cur} ${words[wi]}` : words[wi];
              if (cand.length > 34 && cur) {
                lines.push(cur);
                cur = words[wi];
              } else {
                cur = cand;
              }
            }
            if (cur && lines.length < 2) lines.push(cur);
            if (lines.length === 0) continue;
            if (lines.length === 2 && words.join(' ').length > lines[0].length + lines[1].length + 2) {
              lines[1] = `${lines[1].slice(0, 31)}...`;
            }
            let maxW = 0;
            for (let li = 0; li < lines.length; li++) {
              maxW = Math.max(maxW, ctx.measureText(lines[li]).width);
            }
            const padX = 8;
            const padY = 5;
            const lineH = 12;
            const bw = Math.min(220, Math.round(maxW + padX * 2));
            const bh = lines.length * lineH + padY * 2;
            const bx = Math.round(cx - bw * 0.5);
            const by = Math.round(cy - bh - 6);
            ctx.fillStyle = spItem.isPlayer ? '#FEF3C7' : '#FFFDF5';
            ctx.strokeStyle = spItem.isPlayer ? '#B45309' : '#451A03';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.roundRect(bx, by, bw, bh, 6);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(cx - 4, by + bh);
            ctx.lineTo(cx, by + bh + 5);
            ctx.lineTo(cx + 4, by + bh);
            ctx.closePath();
            ctx.fillStyle = spItem.isPlayer ? '#FEF3C7' : '#FFFDF5';
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#1E1B18';
            for (let li = 0; li < lines.length; li++) {
              ctx.fillText(lines[li], cx, by + padY + lineH * (li + 0.5));
            }
          }
          ctx.restore();
        }
      }
    } finally {
      ctx.globalAlpha = 1.0;
      ctx.restore();
    }
  };

  window.__DEWKEEPER_3D__ = {
    ready: true,
    setBiomeTable,
    syncFullWorld,
    syncDirty,
    syncEnvironment,
    stepDewKeeperFx,
    pickSimCellAtScreen,
    rotateCamera,
    setOpeningCamera,
    wakeGuardian,
    getOpeningMapImageUrl,
    resetCamera,
    swingToolAt,
    setTouchKey,
    triggerJump,
    getDebugSnapshot,
    setOnHarvestProp,
    harvestPropNearCell(gx, gy, radiusTiles = 2.6) {
      if (typeof props === 'undefined' || !Array.isArray(props)) return false;
      const center = simCellToWorld(gx, gy);
      const maxDist = radiusTiles * CELL_SUB * VOX;
      let bestIdx = -1;
      let bestDist = maxDist;
      for (let i = 0; i < props.length; i++) {
        const p = props[i];
        if (!p || !p._dewkeeperHarvest) continue;
        const k = p._dewkeeperHarvest.kind;
        if (k !== 'boulder' && k !== 'stump' && k !== 'dry_tree' && k !== 'dry_bush' && k !== 'ruin') continue;
        const dWorld = Math.hypot(p.x - center.wx, p.y - center.wy);
        const dGrid = (p._dewkeeperHarvest.gx !== undefined && p._dewkeeperHarvest.gy !== undefined)
          ? Math.hypot(p._dewkeeperHarvest.gx - gx, p._dewkeeperHarvest.gy - gy) * CELL_SUB * VOX
          : dWorld;
        const d = Math.min(dWorld, dGrid);
        if (d <= bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      if (bestIdx < 0) return false;
      const item = props[bestIdx];
      const info = { ...item._dewkeeperHarvest };
      props.splice(bestIdx, 1);
      if (info.key !== undefined && managedProps.has(info.key)) {
        managedProps.delete(info.key);
        invalidateShelter();
      }
      if (onHarvestPropCallback) onHarvestPropCallback(info);
      return true;
    },
    setOnPickupLog,
    collectLogsNearCell,
    setHoverPreview,
    clearHoverPreview,
    getPlayerSimCell,
    walkPlayerToSimCell,
    walkPlayerAlongCells,
    setMoveSpeedMul,
    cancelWalk,
    setPlayerAppearance
  };
})();
