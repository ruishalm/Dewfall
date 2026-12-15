// =========================================================================
// DEWFALL 3D ENGINE BRIDGE (shares top-level scope with 00..09 engine scripts)
// Maps 64x64 Dewfall simulation state into the 256x256 micro-voxel engine.
// =========================================================================
(function () {
  const CELL_SUB = 4;
  // species id (sim/flora.js SPECIES) -> modelo voxel da espécie; o fruto é `${modelo}_fruit`
  const SPECIES_TREE_MODELS = { 3: 'tree_algaroba', 4: 'tree_salgueiro', 5: 'tree_cipreste', 6: 'tree_aroeira' };
  const SPECIES_TREE_SCALE = { tree_algaroba: 0.95, tree_salgueiro: 0.95, tree_cipreste: 1.0, tree_aroeira: 0.82 };
  // O Dewfall trata clique/R/F com as próprias ferramentas (main.js → applyTool):
  // desliga a ação embutida da engine (cortar/quebrar/arremessar).
  if (typeof ENGINE_TUNING !== 'undefined') ENGINE_TUNING.builtinActions = false;
  if (typeof player !== 'undefined') {
    player.avatar = 'custom_char_chibi';
    player.scale = 1.0;
  }

  const baseMicroH = new Int16Array(mw * mh);
  const baseMicroMat = new Uint8Array(mw * mh);
  const baseMicroCover = new Uint8Array(mw * mh);
  const wadiMask = new Uint8Array(mw * mh);

  let cellSigs = null;
  let propSigs = null;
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
  let onHarvestPropCallback = null;
  let onPickupLogCallback = null;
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

    const wellW = simCellToWorld(wellX, wellY);
    const springW = simCellToWorld(springX, springY);
    // o desenho do vale foi feito para um mundo de ±256 unidades (grade 256); no mapão (1080)
    // posições e larguras crescem junto. Poço e nascente não: são medidos em tiles.
    const K = (HALF_GRID * VOX) / 256;
    const P = (pts) => pts.map(([x, y]) => [x * K, y * K]);

    // Layer 1: Watershed Sloped Floor + Rolling Desert Dunes (all >= 7 so max waterTableH -0.05 never floods dunes)
    for (let my = 0; my < mh; my++) {
      const wy = (my - HALF_GRID + 0.5) * VOX;
      const row = my * mw;
      const nsSlope = (1 - (wy + 220 * K) / (440 * K)) * 3.0;
      for (let mx = 0; mx < mw; mx++) {
        const wx = (mx - HALF_GRID + 0.5) * VOX;
        const ewBowl = Math.min(3.5, Math.abs(wx) / (68 * K));
        hmap[row + mx] = clampInt(
          Math.round(7.5 + nsSlope + ewBowl + fbm2dFast(wx * 0.012, wy * 0.012) * 2.2 + valueNoise2d(wx * 0.032, wy * 0.032) * 1.0),
          7,
          16
        );
      }
    }

    const shape = simWorld.shape || 'basin';
    const seedNum = Number(simWorld.seed) || 1337;
    const sShiftX = ((seedNum % 37) - 18) * 1.4 * K;
    const sShiftY = (((Math.floor(seedNum / 37)) % 37) - 18) * 1.4 * K;

    // Layer 2: Shape-specific ridges without flat grey stone plateaus
    if (shape === 'valley') {
      // Vale Alongado NW -> SE
      pullRidge(
        P([[-225, 25], [-165, 115], [-70, 185], [35, 220]]),
        48 * K,
        [24, 30, 28, 20],
        { warpAmp: 16, smoothK: 6, ridgeAmp: 0.25, terraceStep: 8, terraceStrength: 0.40, mat: MAT_STONE }
      );
      pullRidge(
        P([[-45, -220], [65, -185], [165, -110], [220, -15]]),
        48 * K,
        [22, 30, 28, 20],
        { warpAmp: 16, smoothK: 6, ridgeAmp: 0.25, terraceStep: 8, terraceStrength: 0.40, mat: MAT_STONE }
      );
    } else if (shape === 'canyon') {
      // Cânion Aberto N <-> S com paredões leste/oeste
      pullRidge(
        P([[-205, -200], [-185, -70], [-192, 65], [-175, 195]]),
        54 * K,
        [28, 34, 30, 22],
        { warpAmp: 18, smoothK: 6, ridgeAmp: 0.28, terraceStep: 8, terraceStrength: 0.45, mat: MAT_STONE }
      );
      pullRidge(
        P([[200, -195], [182, -65], [190, 75], [175, 200]]),
        54 * K,
        [28, 34, 30, 22],
        { warpAmp: 18, smoothK: 6, ridgeAmp: 0.28, terraceStep: 8, terraceStrength: 0.45, mat: MAT_STONE }
      );
    } else if (shape === 'twin_basin') {
      // Bacia Dupla com gargalo central arenoso
      pullRidge(
        P([[-215, -45], [-195, -135], [-130, -195], [-40, -210]]),
        50 * K,
        [22, 30, 34, 28],
        { warpAmp: 18, smoothK: 6, ridgeAmp: 0.26, terraceStep: 8, terraceStrength: 0.45, mat: MAT_STONE }
      );
      pullRidge(
        P([[42, -208], [135, -190], [202, -125], [218, -30]]),
        50 * K,
        [28, 34, 28, 20],
        { warpAmp: 16, smoothK: 6, ridgeAmp: 0.26, terraceStep: 8, terraceStrength: 0.45, mat: MAT_STONE }
      );
      pullRidge(
        P([[-185, 130], [-110, 195], [-20, 212]]),
        40 * K,
        [18, 22, 16],
        { warpAmp: 14, smoothK: 5, ridgeAmp: 0.22, terraceStep: 7, terraceStrength: 0.40, mat: MAT_STONE }
      );
      pullRidge(
        P([[180, 125], [115, 195], [40, 205]]),
        36 * K,
        [16, 20, 14],
        { warpAmp: 14, smoothK: 5, ridgeAmp: 0.20, terraceStep: 7, terraceStrength: 0.40, mat: MAT_STONE }
      );
      // Gargalo central arenoso dividindo as duas bacias
      pullHill(-55 * K + sShiftX, 42 * K, 48 * K, 12.5, 1.3, 0.24, MAT_SAND, null, false);
      pullHill(62 * K + sShiftX, -38 * K, 48 * K, 12.5, 1.3, 0.24, MAT_SAND, null, false);
    } else {
      // Bacia Circular clássica (sem platô cinza plano no meio)
      pullRidge(
        P([[-215, -45], [-195, -135], [-130, -195], [-40, -210]]),
        52 * K,
        [22, 30, 36, 32],
        { warpAmp: 18, smoothK: 6, ridgeAmp: 0.28, terraceStep: 8, terraceStrength: 0.45, mat: MAT_STONE }
      );
      pullRidge(
        P([[42, -208], [135, -190], [202, -125], [218, -30]]),
        50 * K,
        [30, 36, 28, 20],
        { warpAmp: 16, smoothK: 6, ridgeAmp: 0.26, terraceStep: 8, terraceStrength: 0.45, mat: MAT_STONE }
      );
      pullRidge(
        P([[-185, 130], [-110, 195], [-20, 212]]),
        40 * K,
        [18, 22, 16],
        { warpAmp: 14, smoothK: 5, ridgeAmp: 0.22, terraceStep: 7, terraceStrength: 0.40, mat: MAT_STONE }
      );
      pullRidge(
        P([[180, 125], [115, 195], [40, 205]]),
        36 * K,
        [16, 20, 14],
        { warpAmp: 14, smoothK: 5, ridgeAmp: 0.20, terraceStep: 7, terraceStrength: 0.40, mat: MAT_STONE }
      );
    }

    // Morrinhos e platôzinhos escalonados no interior (visíveis no 3D e no minimapa)
    pullHill(-92 * K + sShiftX, -78 * K + sShiftY, 52 * K, 15.0, 1.4, 0.24, MAT_SAND, { terraceStep: 4, terraceStrength: 0.65 }, false);
    pullHill(106 * K - sShiftX, -58 * K + sShiftY, 54 * K, 16.0, 1.4, 0.24, MAT_SAND, { terraceStep: 4, terraceStrength: 0.65 }, false);
    pullHill(-78 * K + sShiftX, 108 * K - sShiftY, 52 * K, 14.0, 1.4, 0.22, MAT_SAND, { terraceStep: 4, terraceStrength: 0.65 }, false);
    pullHill(96 * K - sShiftX, 118 * K - sShiftY, 50 * K, 15.5, 1.4, 0.22, MAT_SAND, { terraceStep: 4, terraceStrength: 0.65 }, false);
    pullHill(42 * K + sShiftX * 0.5, -138 * K + sShiftY * 0.5, 40 * K, 12.0, 1.3, 0.20, MAT_SAND, { terraceStep: 4, terraceStrength: 0.55 }, false);

    // Layer 3: Natural Thermal & Hydraulic Erosion on Ridges/Dunes
    thermalAndHydraulicErosion(4, 180);

    for (let idx = 0; idx < mw * mh; idx++) {
      if (hmap[idx] < 7) hmap[idx] = 7;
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
        const slen = Math.hypot(wadiPts[k + 1][0] - px, wadiPts[k + 1][1] - py) || 1;
        segLens.push(slen);
        totalWadiLen += slen;
        cumLens.push(totalWadiLen);
      }
    }
    const poolCenters = [0.22, 0.43, 0.64, 0.84];
    const wPad = 24;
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
          }
        }
        if (minDSq > 18 * 18) continue;
        const idx = row + mx;
        wadiMask[idx] = 1;
        const sProgress = (cumLens[bestS] + bestT * segLens[bestS]) / Math.max(1, totalWadiLen);
        let poolBlend = 0;
        for (let k = 0; k < poolCenters.length; k++) {
          const uPool = (sProgress - poolCenters[k]) / 0.058;
          const w = Math.exp(-uPool * uPool);
          if (w > poolBlend) poolBlend = w;
        }
        const microVar = fbm2dFast(wx * 0.04, wy * 0.04) * 0.35;
        const riffleH = 3.6 + microVar;
        const poolH = 1.4 + microVar;
        const coreH = clampInt(Math.round(riffleH + (poolH - riffleH) * poolBlend), 1, 4);

        const d = Math.sqrt(minDSq);
        const wobble = (fbm2dFast(wx * 0.024 + 3.7, wy * 0.024 - 5.1) - 0.5) * 3.8;
        const effD = d + wobble;
        const coreHalfW = 9.0;
        if (effD <= coreHalfW) {
          const rimH = poolBlend > 0.45 ? clampInt(coreH + (coreH === 1 ? 1 : 0), 1, 2) : clampInt(coreH, 3, 4);
          const bankH = effD <= coreHalfW * 0.65 ? coreH : rimH;
          if (hmap[idx] > bankH) hmap[idx] = bankH;
          matMap[idx] = MAT_SAND;
          cliffMask[idx] = 0;
        } else if (effD <= 18) {
          const t = (effD - coreHalfW) / (18 - coreHalfW);
          const s = t * t * (3 - 2 * t);
          const rimStart = poolBlend > 0.45 ? 2 : 4;
          const targetH = Math.round(rimStart * (1 - s) + Math.max(7, hmap[idx]) * s);
          if (targetH < hmap[idx]) hmap[idx] = targetH;
          if (hmap[idx] < 10 && matMap[idx] === MAT_STONE) matMap[idx] = MAT_SAND;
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
            cliffMask[idx] = 0;
          }
        }
      }
    }

    // Layer 6: Spring Alcove & Well Clearing
    const spPad = 18;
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
        if (r > 18) continue;
        const idx = row + mx;
        cliffMask[idx] = 0;
        if (r <= 12) {
          const targetH = clampInt(Math.round(4 + (r / 12) * 2), 4, 6);
          if (hmap[idx] > targetH) hmap[idx] = targetH;
          if (r <= 10 && matMap[idx] === MAT_STONE) matMap[idx] = MAT_SAND;
        } else {
          const t = (r - 12) / 6;
          const s = t * t * (3 - 2 * t);
          const capH = Math.round(6 + s * 6);
          if (hmap[idx] > capH) hmap[idx] = capH;
        }
      }
    }

    const wlPad = 18;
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
        if (r > 18) continue;
        const idx = row + mx;
        const t = Math.max(0, Math.min(1, (r - 11) / 7));
        const blend = 1 - t * t * (3 - 2 * t);
        hmap[idx] = clampInt(Math.round(hmap[idx] * (1 - blend) + 7 * blend), 7, TERRAIN_Z_MAX - 1);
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
        if (ch >= 16 || (ch >= 11 && maxDiff >= 3)) {
          matMap[idx] = MAT_STONE;
          cliffMask[idx] = 1;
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

        const nearFeature = wadiMask[idx] === 1 || (hmap[idx] >= 10 && hmap[idx] <= 15) || nearTrail;
        if (nearFeature && hash2i(mx, my) < 0.02) {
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
  }

  function syncSculptToSimWorld(simWorld) {
    if (!simWorld || simWorld._sculptSynced) return;
    const size = simWorld.size;
    const wellX = simWorld.wellX !== undefined ? simWorld.wellX : Math.floor(size * 0.36);
    const wellY = simWorld.wellY !== undefined ? simWorld.wellY : Math.floor(size * 0.32);
    const springX = simWorld.springX !== undefined ? simWorld.springX : Math.floor(size * 0.5);
    const springY = simWorld.springY !== undefined ? simWorld.springY : Math.floor(size * 0.16);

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
              if (cliffMask[mIdx] === 1 || (baseMicroMat[mIdx] === MAT_STONE && baseMicroH[mIdx] >= 16)) {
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
  const GRASS_LOW_SHARE = 0.18;
  const GRASS_TALL_SHARE = 0.06;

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
  function syncBridgeDecks(simWorld) {
    if (typeof bridges === 'undefined' || typeof addArchBridge !== 'function' || !simWorld) return;
    const bw = simWorld.bridgeWear;
    const bp = simWorld.bridgePaved;
    if (!bw && !bp) return;
    const size = simWorld.size;
    const list = [];
    for (let i = 0; i < size * size; i++) {
      const st = bridgeStageOf(simWorld, i);
      if (st >= 2) list.push([i, st]);
    }
    const sig = list.map(([i, st]) => `${i}:${st}`).join(',');
    if (sig === lastBridgeSig) return;
    lastBridgeSig = sig;
    bridges.length = 0;
    const halfCell = CELL_SUB * VOX * 0.52;
    for (let k = 0; k < list.length; k++) {
      const [i, st] = list[k];
      const gx = i % size;
      const gy = (i / size) | 0;
      const c = simCellToWorld(gx, gy);
      const ewSpan = (gx > 0 && simWorld.hmap[i - 1] > simWorld.hmap[i]) || (gx < size - 1 && simWorld.hmap[i + 1] > simWorld.hmap[i]);
      addArchBridge({
        axis: ewSpan ? 'x' : 'y',
        xMin: c.wx - halfCell,
        xMax: c.wx + halfCell,
        yMin: c.wy - halfCell,
        yMax: c.wy + halfCell,
        baseZ: 7,
        archH: st >= 5 ? 3 : (st >= 3 ? 2 : 1)
      });
    }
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

        if (st === 7) {
          hmap[mIdx] = clampInt(bH + deltaZ, -2, TERRAIN_Z_MAX - 1);
          matMap[mIdx] = MAT_STONE;
          cliffMask[mIdx] = 0;
          coverMap[mIdx] = 1;
          noGrassMask[mIdx] = 1;
          waterDepth[mIdx] = 0;
        } else if (bMat === MAT_STONE && bH >= 16) {
          const h = clampInt(bH + deltaZ, Z_MIN, TERRAIN_Z_MAX - 1);
          hmap[mIdx] = h;
          matMap[mIdx] = MAT_STONE;
          cliffMask[mIdx] = h >= 14 ? 1 : 0;
          coverMap[mIdx] = 1;
          noGrassMask[mIdx] = 1;
          waterDepth[mIdx] = 0;
        } else if (wetCell) {
          const isDeepWater = simW > 0.35;
          const surfLift = isDeepWater
            ? Math.round(simW * 2.2)
            : Math.max(0, Math.round((simW - 0.08) * 2.5));
          const surfZ = Math.max(-2, bH + Math.min(0, deltaZ) + surfLift);
          const wd = isDeepWater
            ? Math.max(3, Math.min(12, Math.round(simW * 6 + 2)))
            : Math.max(1, Math.min(4, Math.round(simW * 6 + 1)));
          hmap[mIdx] = surfZ;
          waterDepth[mIdx] = wd;
          matMap[mIdx] = isDeepWater ? MAT_WATER : MAT_SHALLOW;
          cliffMask[mIdx] = 0;
          coverMap[mIdx] = 1;
          noGrassMask[mIdx] = 1;
        } else {
          hmap[mIdx] = clampInt(bH + deltaZ, -2, TERRAIN_Z_MAX - 1);
          waterDepth[mIdx] = 0;

          if (nearWellCourtyard && bMat === MAT_PATH && bCov === 9 && simMat !== 5 && fl === 0) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 9;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (simMat === 4) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 8;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (wearSt === 5) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 9;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (wearSt === 4 && bMat !== MAT_STONE && isTrodCell(wearSt, dx, dy, mx, my)) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 13;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (wearSt > 0 && bMat !== MAT_STONE && isTrodCell(wearSt, dx, dy, mx, my)) {
            // trilha/estrada batida distinta do solo úmido
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 12;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (simWorld.suggestedPath && simWorld.suggestedPath[i] === 1 && bMat !== MAT_STONE && isTrodCell(1, dx, dy, mx, my)) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 14;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (fl === 4 || fl === 3 || fl === 2) {
            matMap[mIdx] = MAT_GRASS;
            coverMap[mIdx] = 11;
            noGrassMask[mIdx] = 0;
            cliffMask[mIdx] = 0;
          } else if (fl === 1) {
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
          } else if (simMat === 3) {
            matMap[mIdx] = MAT_GRASS;
            coverMap[mIdx] = 11;
            noGrassMask[mIdx] = 0;
            cliffMask[mIdx] = 0;
          } else if (simMat === 2) {
            matMap[mIdx] = MAT_PATH;
            coverMap[mIdx] = 7;
            noGrassMask[mIdx] = 1;
            cliffMask[mIdx] = 0;
          } else if (simMat === 0) {
            matMap[mIdx] = MAT_STONE;
            coverMap[mIdx] = hash2i(mx, my) < 0.06 ? 6 : 1;
            noGrassMask[mIdx] = 1;
          } else if (simMat === 1) {
            matMap[mIdx] = MAT_SAND;
            noGrassMask[mIdx] = 0;
            coverMap[mIdx] = (bCov === 6 ? 6 : 1);
            cliffMask[mIdx] = 0;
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

  // qual célula da engine (dx, dy dentro do tile) vira terra batida no estágio de pisoteio dado:
  // picada, uns pontos de terra no meio; trilha, faixa no meio; caminho, quase tudo; estradinha, tudo
  function isTrodCell(wearSt, dx, dy, mx, my) {
    const h = hash2i(mx + 4241, my + 1777);
    const edge = dx === 0 || dy === 0 || dx === CELL_SUB - 1 || dy === CELL_SUB - 1;
    if (wearSt >= 4) return true;
    if (wearSt === 3) return !edge || h >= 0.15;
    if (wearSt === 2) return !edge || h < 0.25;
    return !edge && h < 0.2;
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
          item._dewfallHarvest = { kind: spec.harvestKind, gx, gy, key };
          if (spec.shatterOnCrumble) {
            item.shatterOnCrumble = true;
          }
        }
        if (spec.isFire !== undefined) {
          item.isFire = spec.isFire;
        }
        items.push(item);
      }
    }
    if (items.length > 0) {
      managedProps.set(key, { items });
      invalidateShelter();
    }
  }

  function buildDesertHutModel() {
    if (typeof buildSliceSheetFromVoxels !== 'function') return null;
    const w = 48;
    const h = 48;
    const count = 46;
    const paletteHex = [
      'rgba(0,0,0,0)',
      '#2A1712', // 1: deep doorway interior / dark under-eave shadow
      '#4D2E1D', // 2: dark timber frame / beam shadow / muntins
      '#73472B', // 3: warm carved timber: jambs, lintel, porch posts, window sill/frame, roof collar
      '#6B635B', // 4: cobblestone foundation shadow
      '#8C8275', // 5: cobblestone foundation mid/highlight & stone doorstep
      '#9E724E', // 6: adobe plaster shadow / under-eave AO
      '#BE9168', // 7: adobe plaster mid
      '#D6AE84', // 8: adobe plaster highlight
      '#946A28', // 9: thatch deep shadow / shingle lip underside
      '#BD8E3B', // 10: thatch golden mid
      '#DFB763', // 11: thatch sunlit highlight
      '#F59E0B', // 12: warm amber window glow
      '#FEF08A'  // 13: bright lantern window core
    ];
    const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
    const cx = (w - 1) * 0.5;
    const cy = (h - 1) * 0.5;
    const innerR = 10.5;

    // 1. Cobblestone plinth + doorstep (z = 0..4) & adobe walls + ring-beam (z = 5..24)
    for (let z = 0; z <= 24; z++) {
      const sl = vol[z];
      const isPlinth = z <= 4;
      const outerR = isPlinth ? 17.2 : 16.0;

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const r = Math.hypot(dx, dy);
          const adx = Math.abs(dx);
          const idx = y * w + x;
          const hash = ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0;

          // Protruding stone doorstep in front of +y door
          if (z <= 1 && dy >= 16.0 && dy <= 20.0 && adx <= 5.8) {
            sl[idx] = (hash % 4 === 0 && (dx + dy < 18 || adx > 4.9)) ? 4 : 5;
            continue;
          }

          if (z <= 1 && r < innerR) {
            sl[idx] = 1;
            continue;
          }
          if (z >= 2 && r < innerR) continue;
          if (r > outerR) continue;

          if (isPlinth) {
            const stonePhase = Math.floor((Math.atan2(dy, dx) + Math.PI) * 6.0 + (z & 1) * 0.5);
            const sHash = (hash ^ (stonePhase * 49979687)) >>> 0;
            sl[idx] = ((dx + dy < -2 && sHash % 3 !== 0) || sHash % 5 === 0) ? 4 : 5;
          } else if (z >= 23) {
            // Horizontal wooden wall-plate ring-beam
            sl[idx] = (z === 23 || dx + dy < -1.5) ? 2 : 3;
          } else if (z >= 21) {
            // Under-eave ambient occlusion band
            sl[idx] = 6;
          } else {
            // Smooth organic adobe plaster
            const light = (dx + dy) * 0.075 + ((hash % 5) - 2) * 0.11;
            sl[idx] = light > 0.45 ? 8 : (light < -0.35 ? 6 : 7);
          }
        }
      }
    }

    // 2. Cozy framed doorway on +y front wall (z = 2..20)
    for (let z = 2; z <= 20; z++) {
      const sl = vol[z];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx;
          const dy = y - cy;
          if (dy <= 9.5) continue;
          const r = Math.hypot(dx, dy);
          const adx = Math.abs(dx);
          const idx = y * w + x;

          // Door opening (z = 2..17, |dx| <= 4.2)
          if (z <= 17 && adx <= 4.2 && r <= 16.5) {
            if (dy >= 13.8) {
              sl[idx] = 0;
            } else if (z >= 3 && z <= 6 && dy >= 10.8 && dy <= 12.2 && adx <= 1.6) {
              sl[idx] = (adx <= 0.9 && z >= 4 && z <= 5) ? 12 : 2;
            } else {
              sl[idx] = 1;
            }
            continue;
          }

          // Carved wooden side jambs (|dx| = 4.2..5.8, z = 2..18, r <= 16.8)
          if (z <= 18 && adx > 4.2 && adx <= 5.8 && dy >= 11.0 && r <= 16.8) {
            sl[idx] = (dx + dy < -1 || adx >= 5.3) ? 2 : 3;
            continue;
          }

          // Heavy horizontal wooden lintel beam (z = 18..20, |dx| <= 6.8, projecting to dy = +17.5)
          if (z >= 18 && adx <= 6.8 && dy >= 12.5 && dy <= 17.5) {
            sl[idx] = (z === 18 || dx + dy < -1) ? 2 : 3;
          }
        }
      }
    }

    // 3. Two cozy recessed glowing windows (-x and +x walls, z = 9..16)
    for (let z = 9; z <= 16; z++) {
      const sl = vol[z];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const adx = Math.abs(dx);
          const ady = Math.abs(dy);
          if (adx < 9.5) continue;
          const r = Math.hypot(dx, dy);
          const idx = y * w + x;

          // Protruding wooden sill at z = 9
          if (z === 9 && ady <= 3.4 && r >= 11.5 && r <= 17.2) {
            sl[idx] = 3;
            continue;
          }

          // Window frame, muntins, and recessed glowing panes (z = 10..16, |dy| <= 2.8)
          if (z >= 10 && ady <= 2.8 && r >= 11.5 && r <= 16.2) {
            if (z === 10 || z === 16 || ady >= 2.0) {
              sl[idx] = (z === 10 || dx + dy < 0) ? 2 : 3;
            } else if (r > 14.9) {
              sl[idx] = 0;
            } else if (z === 13 || ady < 0.65) {
              sl[idx] = 2;
            } else if (r >= 13.0) {
              const isCore = (z === 12 || z === 14) && ady <= 1.55;
              sl[idx] = isCore ? 13 : 12;
            } else {
              sl[idx] = 1;
            }
          }
        }
      }
    }

    // 4. Porch posts (dx = ±5.6, dy = +19.6, z = 1..20) & sloped porch awning
    const porchPostX = [-5.6, 5.6];
    for (let z = 1; z <= 20; z++) {
      const sl = vol[z];
      for (let p = 0; p < porchPostX.length; p++) {
        const px = porchPostX[p];
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dx = x - cx;
            const dy = y - cy;
            if (Math.hypot(dx - px, dy - 19.6) <= 1.05) {
              sl[y * w + x] = (dx + dy < 0 || z % 6 === 0) ? 2 : 3;
            }
          }
        }
      }
    }

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const adx = Math.abs(dx);
        if (adx > 7.2 || dy < 15.0 || dy > 21.5) continue;
        if (Math.hypot(dx, dy) <= 15.8) continue;

        const tAwning = (dy - 15.0) / (21.5 - 15.0);
        const topZ = Math.round(24 - 4 * tAwning);
        const botZ = topZ - 2;
        const idx = y * w + x;

        for (let z = botZ; z <= topZ; z++) {
          if (z < 0 || z >= count) continue;
          if (z === botZ) {
            vol[z][idx] = 2;
          } else if (z === topZ) {
            vol[z][idx] = (dx + dy > 0 || dy > 19.2) ? 11 : 10;
          } else {
            vol[z][idx] = (adx > 6.3 || dy > 20.8) ? 9 : 10;
          }
        }
      }
    }

    // 5. Broad bell-curved 3-tier thatched roof (z = 22..45)
    for (let z = 22; z < count; z++) {
      const sl = vol[z];
      const t = Math.min(1, (z - 22) / (44 - 22));
      const domeCurve = Math.pow(Math.max(0, 1 - t), 0.68);
      const eaveFlare = Math.pow(Math.max(0, 1 - t * 3.2), 2) * 2.6;
      const tierIdx = Math.floor((z - 22) / 7);
      const tierPhase = (z - 22) % 7;
      const tierLip = tierPhase === 0 ? 1.15 : (tierPhase === 1 ? 0.55 : (tierPhase === 6 ? -0.35 : 0));
      const baseR = 3.8 + 16.0 * domeCurve + eaveFlare + (z <= 41 ? tierLip : 0);

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const r = Math.hypot(dx, dy);
          const idx = y * w + x;

          // Keep roof skirt hollow over interior/walls/ring-beam/awning
          if (z <= 24 && r < 15.2) continue;

          // Smoke-hole and raised collar rim at crown (z = 43..45)
          if (z === 45) {
            if (r >= 2.0 && r <= 3.2) {
              sl[idx] = (dx + dy < -0.4) ? 6 : 3;
            }
            continue;
          }
          if (z === 44) {
            if (r < 2.0) continue;
            if (r <= 3.2) {
              sl[idx] = (dx + dy < -0.4) ? 6 : 3;
              continue;
            }
          }
          if (z === 43 && r < 1.8) {
            sl[idx] = 1;
            continue;
          }

          const ang = Math.atan2(dy, dx);
          const tuft = 0.65 * Math.sin(ang * 14 + tierIdx * 1.7) + 0.30 * Math.cos(ang * 9 - z * 0.5);
          const effR = z === 44 ? 4.4 : baseR + tuft * (1 - t * 0.55);

          if (r > effR) continue;

          const hash = ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0;
          if (z <= 23 && r > 16.5) {
            sl[idx] = 9;
          } else if (z <= 41 && tierPhase === 6) {
            sl[idx] = 9;
          } else if (z >= 42 && r <= 4.4) {
            const weave = ((Math.floor(ang * 4 + z) & 1) === 0);
            sl[idx] = (dx + dy) / Math.max(2, r) > 0.35 ? 11 : (weave ? 10 : 9);
          } else {
            const rib = Math.sin(ang * 14 + tierIdx * 1.7);
            const light = (dx + dy) / Math.max(4, r) + (z >= 38 ? 0.35 : 0) + (tierPhase === 0 ? 0.22 : 0) + rib * 0.16 + ((hash % 5) - 2) * 0.08;
            sl[idx] = light < -0.45 ? 9 : (light > 0.42 ? 11 : 10);
          }
        }
      }
    }

    return buildSliceSheetFromVoxels(vol, w, h, count, paletteHex);
  }

  // Nível 0: Tenda de Palha (cone simples de palha com estacas de madeira e aba de entrada)
  function buildTentModel() {
    if (typeof buildSliceSheetFromVoxels !== 'function') return null;
    const w = 44, h = 44, count = 34;
    const paletteHex = [
      'rgba(0,0,0,0)',
      '#2A1712', // 1: interior escuro
      '#5C3820', // 2: estaca madeira escura
      '#8C5A34', // 3: estaca madeira clara
      '#8F692B', // 4: palha sombra
      '#BC8F3D', // 5: palha média
      '#E2BC68'  // 6: palha clara
    ];
    const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
    const cx = (w - 1) * 0.5, cy = (h - 1) * 0.5;
    for (let z = 0; z < count; z++) {
      const sl = vol[z];
      const t = z / (count - 1);
      const outerR = Math.max(1.2, 14.4 * (1 - t * 0.92));
      const innerR = Math.max(0, outerR - 2.4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx, dy = y - cy;
          const r = Math.hypot(dx, dy);
          if (r > outerR) continue;
          const adx = Math.abs(dx);
          // Abertura triangular na frente (+y)
          if (dy > 2 && adx <= Math.max(0, 4.4 * (1 - z / 18)) && z <= 16) {
            if (r >= innerR - 1.5) continue;
          }
          if (z <= 1 && r < innerR) { sl[y * w + x] = 1; continue; }
          if (r < innerR) continue;
          const ang = Math.atan2(dy, dx);
          const pole = (z <= 28 && Math.abs(Math.sin(ang * 3)) > 0.95 && r >= outerR - 1.2);
          if (pole) {
            sl[y * w + x] = (dx + dy < 0) ? 2 : 3;
          } else {
            const weave = (((x + y + z) & 1) === 0);
            const light = (dx + dy) * 0.08;
            sl[y * w + x] = light > 0.35 ? 6 : (light < -0.35 || !weave ? 4 : 5);
          }
        }
      }
    }
    return buildSliceSheetFromVoxels(vol, w, h, count, paletteHex);
  }

  // Nível 1: Cabana de Palha (paredes de caniço trançado + telhado espesso + janelinha)
  function buildStrawHutModel() {
    if (typeof buildSliceSheetFromVoxels !== 'function') return null;
    const w = 46, h = 46, count = 40;
    const paletteHex = [
      'rgba(0,0,0,0)',
      '#2A1712', // 1: interior
      '#4D2E1D', // 2: madeira escura
      '#7A4E2E', // 3: madeira média
      '#8D6B3C', // 4: parede caniço sombra
      '#B58E55', // 5: parede caniço médio
      '#946A28', // 6: palha sombra
      '#BD8E3B', // 7: palha média
      '#DFB763', // 8: palha luz
      '#F59E0B'  // 9: janelinha âmbar
    ];
    const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
    const cx = (w - 1) * 0.5, cy = (h - 1) * 0.5;
    for (let z = 0; z <= 19; z++) {
      const sl = vol[z];
      const outerR = z <= 2 ? 15.6 : 14.8;
      const innerR = 11.0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
          if (z <= 1 && r < innerR) { sl[y * w + x] = 1; continue; }
          if (r < innerR || r > outerR) continue;
          if (dy > 8 && Math.abs(dx) <= 3.6 && z >= 2 && z <= 15) {
            if (Math.abs(dx) >= 2.8 || z >= 14) sl[y * w + x] = 3;
            continue;
          }
          if (dx > 8 && Math.abs(dy) <= 2.4 && z >= 8 && z <= 13) {
            sl[y * w + x] = (Math.abs(dy) <= 1.2 && z >= 9 && z <= 12) ? 9 : 2;
            continue;
          }
          if (z <= 2 || z === 19) sl[y * w + x] = 2;
          else sl[y * w + x] = ((z + Math.floor(dx + dy)) & 1) === 0 ? 5 : 4;
        }
      }
    }
    for (let z = 19; z < count; z++) {
      const sl = vol[z];
      const t = (z - 19) / (count - 20);
      const outerR = 17.6 * (1 - t * 0.94);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
          if (r > outerR) continue;
          const light = (dx + dy) * 0.08 + t * 0.25;
          sl[y * w + x] = light > 0.4 ? 8 : (light < -0.35 ? 6 : 7);
        }
      }
    }
    return buildSliceSheetFromVoxels(vol, w, h, count, paletteHex);
  }

  // Nível 2: Casa de Madeira (paredes de tábuas, base de pedra e telhado de madeira)
  function buildWoodHouseModel() {
    if (typeof buildSliceSheetFromVoxels !== 'function') return null;
    const w = 48, h = 48, count = 44;
    const paletteHex = [
      'rgba(0,0,0,0)',
      '#24140E', // 1: interior
      '#422616', // 2: madeira escura / viga
      '#6E4226', // 3: tábuas médias
      '#94603C', // 4: tábuas claras
      '#6B635B', // 5: pedra base sombra
      '#8E8478', // 6: pedra base clara
      '#5C311B', // 7: telha madeira sombra
      '#824729', // 8: telha madeira média
      '#A8623B', // 9: telha madeira luz
      '#FBBF24'  // 10: janela iluminada
    ];
    const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
    const cx = (w - 1) * 0.5, cy = (h - 1) * 0.5;
    for (let z = 0; z <= 22; z++) {
      const sl = vol[z];
      const half = z <= 3 ? 15.2 : 14.2;
      const inner = 10.6;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx, dy = y - cy;
          const adx = Math.abs(dx), ady = Math.abs(dy);
          if (adx > half || ady > half) continue;
          if (z <= 1 && adx < inner && ady < inner) { sl[y * w + x] = 1; continue; }
          if (adx < inner && ady < inner) continue;
          // Porta na frente (+y)
          if (dy > inner - 1 && adx <= 3.8 && z >= 2 && z <= 16) {
            if (adx >= 2.9 || z >= 15) sl[y * w + x] = 2;
            continue;
          }
          // Janelas laterais
          if ((dx > inner - 1 || dx < -inner + 1) && ady <= 2.4 && z >= 9 && z <= 14) {
            sl[y * w + x] = (ady <= 1.2 && z >= 10 && z <= 13) ? 10 : 2;
            continue;
          }
          if (z <= 3) {
            sl[y * w + x] = ((Math.floor(dx + dy) + z) & 1) === 0 ? 6 : 5;
          } else if (adx >= half - 1.8 && ady >= half - 1.8) {
            sl[y * w + x] = 2; // pilares nos cantos
          } else {
            const plank = (z % 4 === 0) ? 2 : ((dx + dy > 0) ? 4 : 3);
            sl[y * w + x] = plank;
          }
        }
      }
    }
    // Telhado duas águas de madeira
    for (let z = 22; z < count; z++) {
      const sl = vol[z];
      const t = (z - 22) / (count - 23);
      const halfX = Math.max(1.2, 16.6 * (1 - t * 0.94));
      const halfY = 16.4 - t * 2.2;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx, dy = y - cy;
          if (Math.abs(dx) > halfX || Math.abs(dy) > halfY) continue;
          sl[y * w + x] = dx > 0 ? (t > 0.5 ? 9 : 8) : 7;
        }
      }
    }
    return buildSliceSheetFromVoxels(vol, w, h, count, paletteHex);
  }

  // Nível 4: Casa de Pedra (alvenaria robusta, parapeito de deserto e duas janelas)
  function buildStoneHouseModel() {
    if (typeof buildSliceSheetFromVoxels !== 'function') return null;
    const w = 48, h = 48, count = 40;
    const paletteHex = [
      'rgba(0,0,0,0)',
      '#1E1916', // 1: interior
      '#473021', // 2: porta/viga madeira
      '#6E4B32', // 3: madeira clara
      '#5E5852', // 4: pedra sombra
      '#847C73', // 5: pedra média
      '#A89F94', // 6: pedra clara / arenito
      '#C7BDAE', // 7: borda clara
      '#F59E0B', // 8: janela âmbar
      '#FEF08A'  // 9: núcleo janela
    ];
    const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
    const cx = (w - 1) * 0.5, cy = (h - 1) * 0.5;
    for (let z = 0; z < count; z++) {
      const sl = vol[z];
      const half = z <= 4 ? 16.4 : (z >= 30 ? 16.0 : 15.4);
      const inner = 11.0;
      const isRoof = z >= 27 && z <= 29;
      const isParapet = z >= 30;
      if (z >= 36) continue;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx, dy = y - cy;
          const adx = Math.abs(dx), ady = Math.abs(dy);
          if (adx > half || ady > half) continue;
          // Chaminé de pedra no canto traseiro
          if (z >= 27 && dx >= -13 && dx <= -8 && dy >= -13 && dy <= -8) {
            sl[y * w + x] = (dx + dy > -20) ? 6 : 4;
            continue;
          }
          if (isParapet) {
            if (adx < half - 2.2 && ady < half - 2.2) continue;
            // Ameias leves
            if (z >= 33 && (((Math.floor(dx + 20) + Math.floor(dy + 20)) % 5) < 2)) continue;
            sl[y * w + x] = (dx + dy > 0) ? 7 : 5;
            continue;
          }
          if (isRoof) {
            sl[y * w + x] = (z === 29) ? 6 : 3;
            continue;
          }
          if (z <= 1 && adx < inner && ady < inner) { sl[y * w + x] = 1; continue; }
          if (adx < inner && ady < inner) continue;
          // Porta em arco
          if (dy > inner - 1 && adx <= 4.0 && z >= 2 && z <= 18) {
            if (adx >= 3.0 || z >= 16) sl[y * w + x] = 2;
            continue;
          }
          // Duas janelas iluminadas
          if ((dx > inner - 1 || dx < -inner + 1) && ady <= 2.6 && z >= 10 && z <= 15) {
            sl[y * w + x] = (ady <= 1.4 && z >= 11 && z <= 14) ? (z === 12 ? 9 : 8) : 2;
            continue;
          }
          const block = ((Math.floor(dx * 0.4) + Math.floor(dy * 0.4) + Math.floor(z * 0.35)) & 1) === 0;
          const light = (dx + dy) * 0.06;
          sl[y * w + x] = light > 0.35 ? 6 : (light < -0.35 || !block ? 4 : 5);
        }
      }
    }
    return buildSliceSheetFromVoxels(vol, w, h, count, paletteHex);
  }

  // Lojinha Entrável (Tier 2 das oficinas quando a casa chega no Nv. 4)
  function buildShopBoothModel() {
    if (typeof buildSliceSheetFromVoxels !== 'function') return null;
    const w = 40, h = 40, count = 30;
    const paletteHex = [
      'rgba(0,0,0,0)',
      '#24140E', // 1: interior
      '#4F2E1A', // 2: madeira escura
      '#845230', // 3: madeira média
      '#787067', // 4: pedra base
      '#A89E92', // 5: parede clara
      '#B45309', // 6: toldo terracota/âmbar
      '#F59E0B'  // 7: lanterna / placa
    ];
    const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
    const cx = (w - 1) * 0.5, cy = (h - 1) * 0.5;
    for (let z = 0; z < count; z++) {
      const sl = vol[z];
      const half = 12.5;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx, dy = y - cy;
          const adx = Math.abs(dx), ady = Math.abs(dy);
          if (adx > half || ady > half) continue;
          if (z <= 1 && adx < 9.5 && ady < 9.5) { sl[y * w + x] = 1; continue; }
          if (z >= 22 && z <= 27) {
            const t = (z - 22) / 5;
            if (adx <= half - t * 2 && ady <= half - t * 2) sl[y * w + x] = ((Math.floor(dx + 20) & 2) === 0) ? 6 : 3;
            continue;
          }
          if (z >= 28) continue;
          if (adx < 9.8 && ady < 9.8) continue;
          // Frente aberta (+y) como entrada da lojinha
          if (dy > 8.5 && adx <= 5.5 && z >= 2 && z <= 17) continue;
          if (z <= 3) sl[y * w + x] = 4;
          else if (adx >= half - 1.6 && ady >= half - 1.6) sl[y * w + x] = 2;
          else sl[y * w + x] = z >= 19 ? 2 : 5;
        }
      }
    }
    return buildSliceSheetFromVoxels(vol, w, h, count, paletteHex);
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

    const hutModel = buildDesertHutModel();
    if (hutModel) {
      propModels.desert_hut = hutModel;
    }
    const tentModel = buildTentModel();
    if (tentModel) propModels.hut_tent_0 = tentModel;
    const strawHutModel = buildStrawHutModel();
    if (strawHutModel) propModels.hut_straw_1 = strawHutModel;
    const woodHouseModel = buildWoodHouseModel();
    if (woodHouseModel) propModels.hut_wood_2 = woodHouseModel;
    const stoneHouseModel = buildStoneHouseModel();
    if (stoneHouseModel) propModels.hut_stone_4 = stoneHouseModel;
    const shopBoothModel = buildShopBoothModel();
    if (shopBoothModel) propModels.shop_booth = shopBoothModel;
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

    const studio = window.__VOXEL_PACKS__ && window.__VOXEL_PACKS__.DEWFALL_STUDIO;
    if (studio && typeof buildSliceSheet === 'function') {
      if (studio.char_chibi && Array.isArray(studio.char_chibi.slices) && Array.isArray(studio.char_chibi.palette)) {
        const chibiModel = buildSliceSheet(studio.char_chibi.slices, studio.char_chibi.palette);
        window.customAvatarModels = window.customAvatarModels || {};
        window.customAvatarModels.custom_char_chibi = chibiModel;
        if (typeof customAvatarModels !== 'undefined') {
          customAvatarModels.custom_char_chibi = window.customAvatarModels.custom_char_chibi;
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

    if (typeof PROP_COLLIDER_META !== 'undefined') {
      PROP_COLLIDER_META.desert_hut = { mode: 'box', halfW: 15.5, halfD: 15.5, h: 45, shadowR: 22 };
      PROP_COLLIDER_META.hut_tent_0 = { mode: 'box', halfW: 13.5, halfD: 13.5, h: 34, shadowR: 18 };
      PROP_COLLIDER_META.hut_straw_1 = { mode: 'box', halfW: 14.5, halfD: 14.5, h: 40, shadowR: 20 };
      PROP_COLLIDER_META.hut_wood_2 = { mode: 'box', halfW: 14.5, halfD: 14.5, h: 44, shadowR: 21 };
      PROP_COLLIDER_META.hut_stone_4 = { mode: 'box', halfW: 15.5, halfD: 15.5, h: 38, shadowR: 22 };
      PROP_COLLIDER_META.shop_booth = { mode: 'box', halfW: 12.0, halfD: 12.0, h: 28, shadowR: 16 };
      PROP_COLLIDER_META.windbreak_fence = { mode: 'box', halfW: 7.5, halfD: 1.5, h: 13, shadowR: 7 };
      if (PROP_COLLIDER_META.campfire) PROP_COLLIDER_META.campfire_out = { ...PROP_COLLIDER_META.campfire };
    }

    if (typeof DESTRUCTIBLE_META !== 'undefined' && DESTRUCTIBLE_META.pine_tree) {
      DESTRUCTIBLE_META.pine_tree.drops = 2;
    }
  }

  initWave3ModelsAndMeta();

  // fogueira acesa ou apagada (sem lenha na vila)
  function buildSpeciesChibiSliceSheet(app) {
    if (typeof buildSliceSheetFromVoxels !== 'function' || !app) return null;
    const w = 18, h = 18, count = 24;
    const sp = app.species || 'human';
    const hs = app.hairStyle || 'short';
    const pal = [
      'rgba(0,0,0,0)',
      '#181210', // 1: olhos
      '#462A1A', // 2: botas / cinto
      app.skin || '#E5B28A', // 3: pele
      app.hairColor || '#5A3825', // 4: cabelo
      app.outfitColor || '#0F766E', // 5: roupa
      app.accent || '#E2BC68', // 6: focinho / chifre / rabo / detalhe
      '#E2BC68', // 7: palha chapéu
      '#CA983E', // 8: copa chapéu
      '#B4412D', // 9: fita chapéu
      '#E2E8F0', // 10: turbante
      '#FACC15'  // 11: olho lagarto
    ];
    const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
    const fill = (x0, x1, y0, y1, z0, z1, c) => {
      for (let z = z0; z <= z1; z++) {
        if (z < 0 || z >= count) continue;
        const sl = vol[z];
        for (let y = y0; y <= y1; y++) {
          if (y < 0 || y >= h) continue;
          for (let x = x0; x <= x1; x++) {
            if (x >= 0 && x < w) sl[y * w + x] = c;
          }
        }
      }
    };
    const put = (x, y, z, c) => {
      if (x >= 0 && x < w && y >= 0 && y < h && z >= 0 && z < count) vol[z][y * w + x] = c;
    };

    fill(6, 7, 7, 10, 0, 1, 2);
    fill(10, 11, 7, 10, 0, 1, 2);
    fill(6, 11, 7, 10, 2, 10, 5);
    fill(5, 12, 7, 10, 6, 10, 5);
    fill(5, 12, 7, 10, 6, 6, 2);
    fill(4, 4, 8, 9, 6, 9, 3);
    fill(13, 13, 8, 9, 6, 9, 3);
    fill(5, 12, 6, 11, 11, 17, 3);
    put(7, 11, 14, 1); put(7, 11, 15, 1);
    put(10, 11, 14, 1); put(10, 11, 15, 1);

    if (sp === 'human') {
      fill(5, 12, 5, 11, 17, 18, 4);
      if (hs === 'straw_hat') {
        fill(3, 14, 4, 13, 18, 18, 7);
        fill(5, 12, 6, 11, 19, 21, 8);
        fill(5, 12, 6, 11, 19, 19, 9);
      } else if (hs === 'turban') {
        fill(4, 13, 5, 12, 17, 20, 10);
        fill(6, 11, 6, 11, 21, 21, 6);
      } else if (hs === 'bun') {
        fill(7, 10, 5, 8, 19, 21, 4);
      } else if (hs === 'ponytail') {
        fill(7, 10, 3, 5, 12, 17, 4);
      } else if (hs === 'curly') {
        fill(4, 13, 5, 12, 16, 19, 4);
      }
    } else if (sp === 'wolf') {
      fill(5, 6, 7, 9, 18, 21, 3); put(5, 8, 22, 3); put(6, 8, 20, 6);
      fill(11, 12, 7, 9, 18, 21, 3); put(12, 8, 22, 3); put(11, 8, 20, 6);
      fill(7, 10, 12, 13, 11, 13, 6); put(8, 13, 13, 1); put(9, 13, 13, 1);
      fill(8, 9, 3, 6, 4, 7, 3); fill(8, 9, 2, 3, 6, 8, 6);
    } else if (sp === 'pigkin') {
      fill(7, 10, 12, 13, 12, 14, 6); put(7, 13, 13, 9); put(10, 13, 13, 9);
      fill(4, 5, 8, 10, 17, 19, 3); fill(12, 13, 8, 10, 17, 19, 3);
      put(8, 6, 5, 6); put(9, 5, 6, 6); put(8, 4, 7, 6);
    } else if (sp === 'lizard') {
      fill(6, 11, 12, 14, 11, 14, 3); put(7, 14, 14, 11); put(10, 14, 14, 11);
      for (let z = 15; z <= 20; z++) { put(8, z < 18 ? 7 : 8, z, 6); put(9, z < 18 ? 7 : 8, z, 6); }
      fill(7, 10, 3, 6, 2, 5, 3); fill(8, 9, 0, 3, 1, 3, 6);
    } else if (sp === 'horned') {
      fill(5, 12, 5, 11, 17, 18, 4);
      put(5, 8, 19, 6); put(4, 8, 20, 6); put(3, 8, 21, 6); put(4, 7, 22, 6);
      put(12, 8, 19, 6); put(13, 8, 20, 6); put(14, 8, 21, 6); put(13, 7, 22, 6);
      put(8, 6, 4, 6); put(8, 4, 3, 6); put(9, 3, 4, 6);
    }
    return buildSliceSheetFromVoxels(vol, w, h, count, pal);
  }

  function campfireKey(simWorld) {
    return simWorld.firesLit === false && typeof propModels !== 'undefined' && propModels.campfire_out ? 'campfire_out' : 'campfire';
  }

  const HOUSE_MAT_PALETTES = {
    1: ['rgba(0,0,0,0)', '#24140E', '#5C3820', '#8D6B3C', '#B58E55', '#D6B47B', '#946A28', '#BD8E3B', '#DFB763', '#F59E0B', '#6B635B', '#8E8478'],
    2: ['rgba(0,0,0,0)', '#24140E', '#422616', '#6E4226', '#94603C', '#BA8358', '#5C311B', '#824729', '#A8623B', '#FBBF24', '#6B635B', '#8E8478'],
    3: ['rgba(0,0,0,0)', '#2A1712', '#4D2E1D', '#9E724E', '#BE9168', '#D6AE84', '#946A28', '#BD8E3B', '#DFB763', '#F59E0B', '#7C746B', '#A89F94'],
    4: ['rgba(0,0,0,0)', '#1E1916', '#473021', '#5E5852', '#847C73', '#A89F94', '#6B635B', '#8E8478', '#C7BDAE', '#FEF08A', '#5E5852', '#8E8478']
  };

  function buildSlicedHouseVariant(level, vIdx) {
    if (typeof buildSliceSheetFromVoxels !== 'function' || level < 1 || level > 4) return null;
    const w = 48, h = 48, count = 46;
    const pal = HOUSE_MAT_PALETTES[level];
    const vol = Array.from({ length: count }, () => new Uint8Array(w * h));
    const cx = (w - 1) * 0.5, cy = (h - 1) * 0.5;
    const bodyType = vIdx % 5;         // 0: square+pillars, 1: wide cottage, 2: L-shape, 3: stepped loft, 4: chamfered
    const roofType = Math.floor(vIdx / 5) % 5;  // 0: parapet+beams, 1: gable+rafters, 2: hip+ribs, 3: layered dome, 4: sloped
    const doorType = (vIdx * 3) % 5;   // 0: stone steps, 1: arch, 2: porch pillars, 3: striped awning, 4: timber frame
    const detailType = (vIdx * 7) % 5; // 0: shuttered twin windows, 1: stone chimney, 2: timber beams, 3: window sill+box, 4: lantern+logs

    const wallTop = level === 4 ? 24 : 21;
    const inBody = (dx, dy, pad = 0) => {
      const adx = Math.abs(dx), ady = Math.abs(dy);
      if (bodyType === 4) return (adx <= 14.5 + pad && ady <= 14.5 + pad) && (adx + ady <= 22.5 + pad * 1.4);
      if (bodyType === 1) return adx <= 16.2 + pad && ady <= 12.2 + pad;
      if (bodyType === 2) return (adx <= 13.0 + pad && ady <= 13.0 + pad) || (dx >= 2 - pad && dx <= 17.5 + pad && dy >= -10 - pad && dy <= 4 + pad);
      return adx <= 14.0 + pad && ady <= 14.0 + pad;
    };

    for (let z = 0; z <= wallTop + 9; z++) {
      const sl = vol[z];
      const basePad = z <= 3 ? 1.1 : 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx, dy = y - cy;
          const idx = y * w + x;
          // Corpo principal com base de pedra saliente e textura voxel
          if (z <= wallTop && inBody(dx, dy, basePad)) {
            const inner = inBody(dx, dy, -3.2);
            if (z <= 1 && inner) { sl[idx] = 1; continue; }
            if (inner) continue;
            // Porta frontal (+y) recuada com batente
            const doorHalfW = doorType === 1 ? 3.8 : 3.4;
            const doorH = doorType === 1 ? 16 : 14;
            if (dy > 8.5 && Math.abs(dx) <= doorHalfW && z >= 2 && z <= doorH) {
              if (doorType === 1 && z >= 13 && Math.abs(dx) > 2.0) { sl[idx] = 2; continue; }
              if (Math.abs(dx) >= doorHalfW - 0.9 || z >= doorH - 1) sl[idx] = 2;
              continue;
            }
            // Janelas laterais com moldura e peitoril saliente
            const winSpan = detailType === 0 ? 4.4 : 2.5;
            if (Math.abs(dx) > 8.5 && Math.abs(dy) <= winSpan && z >= 8 && z <= 14) {
              if (z === 8) { sl[idx] = 2; continue; }
              const isGlass = detailType === 0 ? (Math.abs(Math.abs(dy) - 2.2) <= 1.0) : (Math.abs(dy) <= 1.2);
              if (isGlass && z >= 10 && z <= 13) { sl[idx] = 9; continue; }
              sl[idx] = 2;
              continue;
            }
            // Base de pedra xadrez
            if (z <= 3) {
              sl[idx] = ((Math.floor(dx + dy) + z) & 1) === 0 ? 11 : 10;
              continue;
            }
            // Pilares de madeira nos cantos (relevo)
            const corner = !inBody(dx + Math.sign(dx) * 1.6, dy, 0) && !inBody(dx, dy + Math.sign(dy) * 1.6, 0);
            if (corner) { sl[idx] = 2; continue; }
            // Vigas horizontais / tábuas / alvenaria texturizada
            if (z === wallTop || (z % 4 === 0) || (detailType === 2 && z === 11)) {
              sl[idx] = 2;
            } else {
              const grain = ((Math.floor(dx * 0.5) + Math.floor(dy * 0.5) + Math.floor(z * 0.5)) & 1);
              sl[idx] = (dx + dy > 0) ? (grain ? 5 : 4) : (grain ? 4 : 3);
            }
          }
          // Puxadinho/torre elevada (bodyType === 3)
          if (bodyType === 3 && z > wallTop && z <= wallTop + 8 && dx >= -13.5 && dx <= -1.5 && dy >= -13.5 && dy <= -1.5) {
            if (z === wallTop + 8 && ((Math.floor(dx + dy) & 1) === 0)) continue;
            sl[idx] = (z % 4 === 0) ? 2 : ((dx + dy > -14) ? 5 : 3);
          }
          // Chaminé de pedra com relevo (detailType === 1)
          if (detailType === 1 && z >= wallTop - 4 && z <= wallTop + 13 && dx >= 5.5 && dx <= 9.5 && dy >= -11.5 && dy <= -7.5) {
            if (z === wallTop + 13 && Math.abs(dx - 7.5) <= 0.8 && Math.abs(dy + 9.5) <= 0.8) continue;
            sl[idx] = ((Math.floor(dx + dy) + z) & 1) === 0 ? 11 : 10;
          }
        }
      }
    }

    // Peitoril saliente + floreira / lenha lateral (relevo externo)
    for (let z = 1; z <= 9; z++) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx, dy = y - cy;
          if (detailType === 3 && z === 8 && Math.abs(dx) >= 14 && Math.abs(dx) <= 15.8 && Math.abs(dy) <= 2.6) {
            vol[z][y * w + x] = 2;
          }
          if (detailType === 4 && z <= 4 && dx >= -17.2 && dx <= -14.8 && Math.abs(dy + 5) <= 3.5) {
            vol[z][y * w + x] = (z % 2 === 0) ? 2 : 3; // lenha empilhada na lateral
          }
        }
      }
    }

    // Telhados com beiral saliente, caibros e telhas em relevo
    for (let z = wallTop; z < count - 2; z++) {
      const sl = vol[z];
      const dz = z - wallTop;
      const maxDz = roofType === 0 ? 5 : (roofType === 4 ? 9 : 14);
      if (dz > maxDz) break;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx, dy = y - cy;
          const idx = y * w + x;
          const rib = ((Math.floor(dx) + Math.floor(dy) + dz) & 1) === 0;
          if (roofType === 0) {
            // Parapeito de deserto + ameias + vigas de madeira saindo da parede
            if (dz === 0 && inBody(dx, dy, 0.5)) sl[idx] = 7;
            else if (dz === 0 && (Math.abs(Math.abs(dx) - 7) <= 0.7 || Math.abs(Math.abs(dy) - 7) <= 0.7) && inBody(dx, dy, 2.2) && !inBody(dx, dy, 0.2)) {
              sl[idx] = 2; // vigas aparentes
            } else if (dz <= 4 && inBody(dx, dy, 0.5) && !inBody(dx, dy, -1.6)) {
              if (dz === 4 && ((Math.floor(dx + 20) + Math.floor(dy + 20)) % 3 === 0)) continue;
              sl[idx] = rib ? 8 : 6;
            }
          } else if (roofType === 1) {
            // Duas águas com beiral largo (+2.4) e cumeeira
            const halfX = Math.max(1.2, 17.2 - dz * 1.15);
            const halfY = 17.0 - dz * 0.14;
            if (Math.abs(dx) <= halfX && Math.abs(dy) <= halfY) {
              if (dz === 0 && (Math.abs(dy) % 4 < 1.0)) sl[idx] = 2; // caibros no beiral
              else if (Math.abs(dx) <= 1.5 && dz >= maxDz - 2) sl[idx] = 2; // cumeeira
              else sl[idx] = dx > 0 ? (rib ? 8 : 7) : (rib ? 7 : 6);
            }
          } else if (roofType === 2) {
            // Quatro águas com nervuras de telha
            const rHalf = Math.max(1.4, 17.4 - dz * 1.12);
            if (Math.abs(dx) <= rHalf && Math.abs(dy) <= rHalf) {
              const diag = Math.abs(Math.abs(dx) - Math.abs(dy)) <= 1.1;
              sl[idx] = diag ? 6 : ((dx + dy > 0) ? (rib ? 8 : 7) : (rib ? 7 : 6));
            }
          } else if (roofType === 3) {
            // Cúpula / palha em anéis
            const rad = Math.max(1.2, 17.2 * (1 - (dz / 15) * 0.92));
            if (Math.hypot(dx, dy) <= rad) {
              sl[idx] = (dz % 3 === 0) ? 6 : ((dx + dy > 0) ? 8 : 7);
            }
          } else if (roofType === 4) {
            // Telhado inclinado com beiral duplo e vigas
            const targetZ = 4.5 + (14 - dy) * 0.28;
            if (Math.abs(dx) <= 16.8 && Math.abs(dy) <= 16.8 && dz <= targetZ && dz >= targetZ - 2.4) {
              sl[idx] = (dz <= 1 && Math.abs(dx) % 5 < 1) ? 2 : ((dx + dy > 0) ? (rib ? 8 : 7) : 6);
            }
          }
        }
      }
    }

    // Alpendre / Toldo / Degraus frontais (+y)
    for (let z = 0; z <= 17; z++) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx, dy = y - cy;
          if (dy < 13 || dy > 20.5 || Math.abs(dx) > 6.5) continue;
          if ((doorType === 0 || doorType === 2) && z <= 1 && Math.abs(dx) <= 4.6 && dy <= 17.5) {
            vol[z][y * w + x] = 10; // degrau de pedra
          }
          if (doorType === 2 && z >= 2 && z <= 14 && (Math.abs(Math.abs(dx) - 4.4) <= 0.8) && dy >= 18) {
            vol[z][y * w + x] = 2; // pilares do alpendre
          }
          if ((doorType === 2 || doorType === 3) && z >= 14 && z <= 15 && dy <= 19.5) {
            vol[z][y * w + x] = doorType === 3 ? ((Math.floor(dx + 10) & 1) ? 9 : 8) : 7;
          }
          if (detailType === 4 && z >= 12 && z <= 14 && Math.abs(dx - 5.2) <= 0.7 && dy <= 15.5) {
            vol[z][y * w + x] = (z === 12) ? 9 : 2; // lanterna frontal
          }
        }
      }
    }

    return buildSliceSheetFromVoxels(vol, w, h, count, pal);
  }

  function houseModelKeyForLevel(level, cellIdx = 0) {
    const lv = Math.max(0, Math.min(4, Math.floor(Number(level) || 0)));
    if (lv === 0) {
      return (typeof propModels !== 'undefined' && propModels.hut_tent_0) ? 'hut_tent_0' : 'desert_hut';
    }
    const vIdx = ((Math.abs(cellIdx) * 2654435761) >>> 0) % 16;
    const varKey = `hut_lv${lv}_v${vIdx}`;
    if (typeof propModels !== 'undefined') {
      if (!propModels[varKey]) {
        const built = buildSlicedHouseVariant(lv, vIdx);
        if (built) {
          propModels[varKey] = built;
          if (typeof PROP_COLLIDER_META !== 'undefined') {
            PROP_COLLIDER_META[varKey] = { mode: 'box', halfW: 15.0, halfD: 15.0, h: 42, shadowR: 21 };
          }
        }
      }
      if (propModels[varKey]) return varKey;
    }
    const keys = ['hut_tent_0', 'hut_straw_1', 'hut_wood_2', 'desert_hut', 'hut_stone_4'];
    const k = keys[lv];
    return (typeof propModels !== 'undefined' && propModels[k]) ? k : 'desert_hut';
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
      const specs = [
        { modelKey: 'stone_lantern', scale: 0.88, isFire: false, harvestKind: null }
      ];
      for (let b = 0; b < 4; b++) {
        const ang = b * Math.PI * 0.5;
        specs.push({
          modelKey: 'boulder_large',
          scale: 0.38,
          angle: ang,
          ox: Math.cos(ang) * 5.0,
          oy: Math.sin(ang) * 5.0,
          harvestKind: null
        });
      }
      spawnManaged(i, gx, gy, specs);
    } else if (st === 4) {
      const lv = simWorld.hutLevel ? (simWorld.hutLevel[i] || 0) : 0;
      const hutKey = (typeof propModels !== 'undefined') ? houseModelKeyForLevel(lv, i) : 'stone_lantern';
      const isPlayerHut = Array.isArray(simWorld.lots) && simWorld.lots.some((l) => l && l.job === 'player_hut' && l.hutIdx === i);
      const baseRot = (simWorld.structRot ? simWorld.structRot[i] & 3 : (gx + gy) % 2) * (Math.PI * 0.5);
      // Casas dos aldeões giram organicamente em 8 direções (45° incluso)
      const organicRot = isPlayerHut ? baseRot : ((((i * 2654435761) >>> 24) & 7) * (Math.PI * 0.25));
      const specs = [
        { modelKey: hutKey, scale: 1.0, angle: organicRot }
      ];
      if (Array.isArray(simWorld.hutUpgrades) && simWorld.hutUpgrades.some((u) => u && u.hutIdx === i)) {
        specs.push({ modelKey: 'hay_bale', scale: 0.45, ox: 3.4, oy: -2.0 });
      }
      spawnManaged(i, gx, gy, specs);
    } else if (st === 1) {
      // de dia apaga (06h-20h); à noite (20h-06h) acende se houver lenha (GDD §7.15)
      const nightOn = simWorld.firesLit !== false && ((simWorld.timeOfDay ?? 22) >= 20 || (simWorld.timeOfDay ?? 22) < 6);
      spawnManaged(i, gx, gy, [
        { modelKey: campfireKey(simWorld), scale: 0.62, isFire: nightOn }
      ]);
    } else if (st === 2) {
      const nightOn = simWorld.firesLit !== false && ((simWorld.timeOfDay ?? 22) >= 20 || (simWorld.timeOfDay ?? 22) < 6);
      const specs = [{ modelKey: campfireKey(simWorld), scale: 0.62, isFire: nightOn }];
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
      if (mulched) specs.push({ modelKey: 'hay_bale', scale: 0.42, ox: -2.2, oy: -1.2 });
      specs.push({
        modelKey: growth >= 0.85 ? 'bush_berry' : (growth >= 0.45 ? 'grass_tuft_tall' : 'flower_tuft'),
        scale: 0.55 + Math.min(0.45, growth * 0.45)
      });
      spawnManaged(i, gx, gy, specs);
    } else if (st === 9) {
      const tier = stallTierAtCell(simWorld, gx, gy);
      const kModel = (typeof propModels !== 'undefined' && propModels.stall_kiln) ? 'stall_kiln' : 'boulder_large';
      const specs = [];
      if (tier >= 2 && propModels?.shop_booth) specs.push({ modelKey: 'shop_booth', scale: 0.98, ox: 0, oy: -1.4 });
      specs.push({ modelKey: kModel, scale: tier === 1 ? 1.06 : 0.96, ox: 0, oy: tier >= 2 ? 1.4 : 0 });
      specs.push({ modelKey: campfireKey(simWorld), scale: 0.36, isFire: simWorld.firesLit !== false, ox: 2.8, oy: 1.8 });
      if (tier === 1) specs.push({ modelKey: 'stone_lantern', scale: 0.42, ox: -2.6, oy: 2.0, isFire: simWorld.firesLit !== false });
      spawnManaged(i, gx, gy, specs);
    } else if (st === 10) {
      const tier = stallTierAtCell(simWorld, gx, gy);
      const oModel = (typeof propModels !== 'undefined' && propModels.stall_oven) ? 'stall_oven' : 'boulder_large';
      const specs = [];
      if (tier >= 2 && propModels?.shop_booth) specs.push({ modelKey: 'shop_booth', scale: 0.98, ox: 0, oy: -1.4 });
      specs.push({ modelKey: oModel, scale: tier === 1 ? 1.06 : 0.98, ox: 0, oy: tier >= 2 ? 1.4 : 0 });
      specs.push({ modelKey: 'campfire', scale: 0.36, isFire: true, ox: 2.8, oy: 1.6 });
      if (tier === 1) specs.push({ modelKey: 'stone_lantern', scale: 0.42, ox: -2.6, oy: 2.0, isFire: simWorld.firesLit !== false });
      spawnManaged(i, gx, gy, specs);
    } else if (st === 11) {
      const tier = stallTierAtCell(simWorld, gx, gy);
      const sModel = (typeof propModels !== 'undefined' && propModels.stall_smith) ? 'stall_smith' : 'stone_lantern';
      const specs = [];
      if (tier >= 2 && propModels?.shop_booth) specs.push({ modelKey: 'shop_booth', scale: 0.98, ox: 0, oy: -1.4 });
      specs.push({ modelKey: sModel, scale: tier === 1 ? 1.08 : 1.0, ox: 0, oy: tier >= 2 ? 1.4 : 0 });
      specs.push({ modelKey: 'campfire', scale: 0.36, isFire: true, ox: -2.8, oy: -1.4 });
      if (tier === 1) specs.push({ modelKey: 'stone_lantern', scale: 0.42, ox: 2.6, oy: 2.0, isFire: simWorld.firesLit !== false });
      spawnManaged(i, gx, gy, specs);
    } else if (st === 12) {
      const qModel = (typeof propModels !== 'undefined' && propModels.quarry_cave) ? 'quarry_cave' : 'boulder_large';
      spawnManaged(i, gx, gy, [
        { modelKey: qModel, scale: 1.05, harvestKind: 'quarry' }
      ]);
    } else if (st === 13) {
      const pModel = (typeof propModels !== 'undefined' && propModels.water_pot) ? 'water_pot' : 'stone_lantern';
      spawnManaged(i, gx, gy, [
        { modelKey: pModel, scale: 0.72 }
      ]);
    } else if (st === 14) {
      const wModel = (typeof propModels !== 'undefined' && propModels.warehouse_ext) ? 'warehouse_ext' : 'desert_hut';
      spawnManaged(i, gx, gy, [
        { modelKey: wModel, scale: 1.12 }
      ]);
    } else if (st === 15) {
      const tier = stallTierAtCell(simWorld, gx, gy);
      const mModel = (typeof propModels !== 'undefined' && propModels.stall_mason) ? 'stall_mason' : 'boulder_large';
      const specs = [];
      if (tier >= 2 && propModels?.shop_booth) specs.push({ modelKey: 'shop_booth', scale: 0.98, ox: 0, oy: -1.4 });
      specs.push({ modelKey: mModel, scale: tier === 1 ? 1.06 : 0.96, ox: 0, oy: tier >= 2 ? 1.4 : 0 });
      if (tier === 1) specs.push({ modelKey: 'stone_lantern', scale: 0.42, ox: -2.6, oy: 2.0, isFire: simWorld.firesLit !== false });
      spawnManaged(i, gx, gy, specs);
    } else if (st === 16) {
      const tier = stallTierAtCell(simWorld, gx, gy);
      const cModel = (typeof propModels !== 'undefined' && propModels.stall_carpenter) ? 'stall_carpenter' : 'windbreak_fence';
      const specs = [];
      if (tier >= 2 && propModels?.shop_booth) specs.push({ modelKey: 'shop_booth', scale: 0.98, ox: 0, oy: -1.4 });
      specs.push({ modelKey: cModel, scale: tier === 1 ? 1.06 : 0.96, ox: 0, oy: tier >= 2 ? 1.4 : 0 });
      if (tier === 1) specs.push({ modelKey: 'stone_lantern', scale: 0.42, ox: -2.6, oy: 2.0, isFire: simWorld.firesLit !== false });
      spawnManaged(i, gx, gy, specs);
    } else if (st === 17) {
      const lModel = (typeof propModels !== 'undefined' && propModels.lumber_yard) ? 'lumber_yard' : 'tree_stump';
      spawnManaged(i, gx, gy, [
        { modelKey: lModel, scale: 0.96 }
      ]);
    } else if (st === 0 && simWorld.torches && simWorld.torches[i] === 1) {
      spawnManaged(i, gx, gy, [
        { modelKey: 'stone_lantern', scale: 0.58, isFire: simWorld.firesLit !== false }
      ]);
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
          const pScale = stage === 0 ? 0.35 : (stage === 1 ? 0.68 : 1.05);
          spawnManaged(i, gx, gy, [{ modelKey: 'coconut_palm', scale: pScale, harvestKind: stage >= 2 ? 'tree' : null, hp: 2, drops: 2, dropKey: 'wood_log' }]);
        } else if (fl === 3 && speciesModel && hasModel(speciesModel)) {
          // espécies do vale: o broto e a jovem são a adulta em escala menor
          const stage = Math.max(rawStage, v >= 0.78 ? 2 : (v >= 0.42 ? 1 : 0));
          if (stage === 0) {
            spawnManaged(i, gx, gy, [{ modelKey: speciesModel, scale: 0.30, harvestKind: null }]);
          } else if (stage === 1) {
            spawnManaged(i, gx, gy, [{ modelKey: speciesModel, scale: 0.60, harvestKind: null }]);
          } else {
            const fruitKey = `${speciesModel}_fruit`;
            const modelKey = (flags & 4) !== 0 && hasModel(fruitKey) ? fruitKey : speciesModel;
            spawnManaged(i, gx, gy, [{ modelKey, scale: SPECIES_TREE_SCALE[speciesModel] || 1.0, harvestKind: 'tree', hp: 2, drops: 2, dropKey: 'wood_log' }]);
          }
        } else if (fl === 3) {
          const stage = Math.max(rawStage, v >= 0.78 ? 2 : (v >= 0.42 ? 1 : 0));
          if (stage === 0) {
            spawnManaged(i, gx, gy, [{ modelKey: 'pine_tree', scale: 0.32, harvestKind: null }]);
          } else if (stage === 1) {
            spawnManaged(i, gx, gy, [{ modelKey: 'pine_tree', scale: 0.65, harvestKind: null }]);
          } else {
            let modelKey = 'pine_tree';
            let scale = 1.0;
            if ((flags & 4) !== 0) {
              modelKey = hasModel('pine_tree_fruit') ? 'pine_tree_fruit' : 'pine_tree';
              scale = 1.0;
            } else if ((flags & 2) !== 0) {
              modelKey = hasModel('tree_comum_flor') ? 'tree_comum_flor' : 'pine_tree';
              scale = 1.0;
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
    const wearVal = wearStageOf(simWorld, i) & 7;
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
    const st = simWorld.struct[i] & 15;
    const m = simWorld.mat[i];
    const w = simWorld.water[i];
    const wet = isSimWater(m, w) ? 1 : 0;
    const v = simWorld.veg[i];
    const floraVal = simWorld.flora ? (simWorld.flora[i] & 7) : 0;
    const vegTier = st === 0 ? Math.min(7, Math.round(v * 5)) : 0;
    const rockFlag = m === 0 ? 1 : 0;
    const hVal = clampInt(Math.round(simWorld.hmap[i] * 4), -8, 32) + 8;
    const stageVal = simWorld.plantStage ? (simWorld.plantStage[i] & 3) : 0;
    const flagsVal = simWorld.plantFlags ? ((simWorld.plantFlags[i] & 6) >> 1) : 0;
    const speciesVal = simWorld.species ? (simWorld.species[i] & 15) : 0;
    const rotVal = simWorld.structRot ? (simWorld.structRot[i] & 3) : 0;
    const litVal = (st === 1 || st === 2) && simWorld.firesLit === false ? 1 : 0;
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
      (litVal << 28)
    ) >>> 0;
  }

  function scatterDesertDecor(simWorld) {
    const size = simWorld.size;
    const wellX = simWorld.wellX !== undefined ? simWorld.wellX : Math.floor(size * 0.36);
    const wellY = simWorld.wellY !== undefined ? simWorld.wellY : Math.floor(size * 0.32);
    const springX = simWorld.springX !== undefined ? simWorld.springX : Math.floor(size * 0.5);
    const springY = simWorld.springY !== undefined ? simWorld.springY : Math.floor(size * 0.16);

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
      spawnManaged(100000 + decorIdx++, signCell.gx, signCell.gy, [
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
        spawnManaged(100000 + decorIdx++, chosen.gx, chosen.gy, [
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

    let boulderCount = 0;
    for (let c = 0; c < boulderCandidates.length && boulderCount < 22; c++) {
      const cand = boulderCandidates[c];
      if (isTooClose(cand.gx, cand.gy, 6)) continue;
      placed.push(cand);
      const scale = 0.24 + hash2i(cand.gx + 19, cand.gy + 37) * 0.50;
      const angle = hash2i(cand.gx + 71, cand.gy + 13) * Math.PI * 2;
      spawnManaged(100000 + decorIdx++, cand.gx, cand.gy, [
        {
          modelKey: 'boulder_large',
          scale,
          angle,
          harvestKind: 'boulder',
          hp: 2,
          shatterOnCrumble: true
        }
      ]);
      boulderCount++;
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
    springRippleAccum = 0;

    shadowMask.fill(0);
    setDayLength(0);
    sculptOrganicValeSeco(simWorld);
    if (!simWorld._sculptSynced) {
      syncSculptToSimWorld(simWorld);
    }

    cellSigs = new Uint32Array(n);
    propSigs = new Uint32Array(n);
    dirtyTerrainMask = new Uint8Array(n);

    for (let gy = 0; gy < size; gy++) {
      for (let gx = 0; gx < size; gx++) {
        const i = gy * size + gx;
        writeSimCellToGrid(simWorld, gx, gy);
        cellSigs[i] = cellSignature(simWorld, i);
        propSigs[i] = propSignature(simWorld, i);
      }
    }

    for (let gy = 0; gy < size; gy++) {
      for (let gx = 0; gx < size; gx++) {
        syncCellProp(simWorld, gx, gy);
      }
    }

    scatterDesertDecor(simWorld);

    const springWorld = simCellToWorld(simWorld.springX, simWorld.springY);
    waterSprings.push({ wx: springWorld.wx, wy: springWorld.wy, z: getHeightAt(springWorld.wx, springWorld.wy) ?? 5 });

    buildStandableMap();
    rebuildShelterIndex();
    bakeTerrainSlices();
    bakeMinimapBase();
    minimapDirty = false;
    lastMinimapBakeMs = performance.now();

    if (typeof player !== 'undefined') {
      player.avatar = 'custom_char_chibi';
      player.scale = 1.0;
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

    syncEnvironment(simWorld);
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
          }
        }

        const nextPropSig = propSignature(simWorld, i);
        if (nextPropSig !== propSigs[i]) {
          propSigs[i] = nextPropSig;
          syncCellProp(simWorld, gx, gy);
          propsChanged = true;
        }
      }
    }

    if (terrainChanged) {
      syncBridgeDecks(simWorld);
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
      const mx0 = clampInt(minGx * CELL_SUB - 2, 0, mw - 1);
      const my0 = clampInt(minGy * CELL_SUB - 2, 0, mh - 1);
      const mx1 = clampInt((maxGx + 1) * CELL_SUB + 1, 0, mw - 1);
      const my1 = clampInt((maxGy + 1) * CELL_SUB + 1, 0, mh - 1);
      buildStandableMap(mx0, my0, mx1, my1);
      rebakeTerrainDirtyRect(mx0, my0, mx1, my1);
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

  function stepDewfallFx(simWorld, dt) {
    if (!simWorld) return;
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
      if (item._dewfallHarvest && !item._harvestReported && item.destr && item.destr.chopped) {
        item._harvestReported = true;
        if (onHarvestPropCallback) {
          onHarvestPropCallback(item._dewfallHarvest);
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

  function resetCamera(simWorld) {
    setCamZoom(1.0);
    if (typeof player !== 'undefined') {
      player.avatar = 'custom_char_chibi';
      player.scale = 1.0;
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
    ctx.font = '600 12px "Segoe UI", system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'middle';
    const padX = 9;
    const bh = 24;
    const tw = ctx.measureText(text).width;
    const bw = Math.round(tw + padX * 2);
    const maxW = typeof viewW === 'number' && viewW > 0 ? viewW : 800;
    const maxH = typeof viewH === 'number' && viewH > 0 ? viewH : 600;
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
    ctx.fillText(text, bx + padX, by + bh * 0.5 + 0.5);
    ctx.restore();
  }

  window.__STUDIO_OVERLAY__ = function () {
    if (!hoverPreview.active || typeof ctx === 'undefined' || !ctx) return;

    const { gx, gy, tool, valid, windAngle, network } = hoverPreview;
    ctx.save();
    try {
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
        drawRadiusHalo(
          gx,
          gy,
          netRadius,
          stable ? 'rgba(52, 211, 153, 0.13)' : 'rgba(251, 191, 36, 0.12)',
          stable ? '#34D399' : '#FBBF24'
        );
        drawRadiusHalo(
          gx,
          gy,
          noSpreadRadius,
          null,
          'rgba(226, 232, 240, 0.60)',
          { lineWidth: 1.5, lineDash: [4, 4] }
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
            drawLotBox(gx + 9, gy, valid ? 'rgba(94, 234, 212, 0.75)' : 'rgba(248, 113, 113, 0.60)');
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
        ctx.strokeStyle = network.stable ? 'rgba(52, 211, 153, 0.92)' : 'rgba(251, 191, 36, 0.88)';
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

          ctx.fillStyle = network.stable ? '#6EE7B7' : '#FDE68A';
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

      // 5b. Ícone compacto ao lado do cursor indicando a ação/ferramenta ativa
      const CURSOR_TOOL_TAG = {
        water: '💧 Regar',
        plant: '🌱 Plantar',
        tree: '🌳 Árvore',
        seed: '🌱 Semente',
        harvest: '🪓 Colher',
        gather: '🪨 Coletar',
        hut: '🛖 Cabana',
        campfire: '🔥 Fogueira',
        windbreak: '🪵 Quebra-vento',
        crop: '🌾 Canteiro',
        mulch: '🌾 Palha',
        well: '⛲ Poço',
        kiln: '⚫ Carvoaria',
        oven: '🍞 Forno',
        smith: '⚒️ Forja',
        social: '🪑 Lote Social',
        warehouse: '🏚️ Armazém',
        suggest_path: '🛤️ Estrada',
        pave: '🧱 Calçada',
        bridge_plank: '🌉 Ponte',
        dismantle: '🔨 Desmontar'
      };
      const cursorTag = CURSOR_TOOL_TAG[tool];
      if (cursorTag) {
        drawOverlayBadge(
          cursorTag,
          mainTile.centerP.x * pixelScale + 26,
          mainTile.centerP.y * pixelScale + 14,
          'rgba(24, 24, 27, 0.86)',
          valid ? '#FBBF24' : '#F87171',
          '#F8FAFC'
        );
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
          } else if (lot.job === 'player_hut') {
            const arm = 1.4;
            const lCorners = [
              [[minX, minY], [minX + arm, minY], [minX, minY + arm]],
              [[maxX + 1, minY], [maxX + 1 - arm, minY], [maxX + 1, minY + arm]],
              [[maxX + 1, maxY + 1], [maxX + 1 - arm, maxY + 1], [maxX + 1, maxY + 1 - arm]],
              [[minX, maxY + 1], [minX + arm, maxY + 1], [minX, maxY + 1 - arm]]
            ];
            for (let ci = 0; ci < lCorners.length; ci++) {
              const [c, a, b] = lCorners[ci];
              const pC = projectCellDiamond(c[0], c[1]).corners[0];
              const pA = projectCellDiamond(a[0], a[1]).corners[0];
              const pB = projectCellDiamond(b[0], b[1]).corners[0];
              drawRail(pC, pA);
              drawRail(pC, pB);
              drawPost(pA);
              drawPost(pB);
              drawPost(pC);
            }
          }
        }
        ctx.restore();
      }
      if (lastSimWorld && typeof project === 'function') {
        const drawWorldTag = (gx, gy, label, bg, border) => {
          const wp = simCellToWorld(gx, gy);
          const gz = getHeightAt(wp.wx, wp.wy) ?? 6;
          const sp = project(wp.wx, wp.wy, gz + 6);
          if (!sp) return;
          drawOverlayBadge(label, sp.x * pixelScale, sp.y * pixelScale, bg, border, '#F8FAFC');
        };
        const npcList = [];
        const JOB_ICON = { generalist: '🧑‍🌾', forager: '🌾', farmer: '🌱', resident: '🏠', caretaker: '📦', social: '🪑', stroll: '🚶', kiln: '⚫', oven: '🍞', smith: '⚒️', miner: '⛏️', water: '💧', mason: '🧱', carpenter: '🪚', lumberjack: '🪓', planter: '🌿', keeper: '🕯️', builder: '🏗️' };
        if (Array.isArray(lastSimWorld.villagers)) {
          const nowSec = performance.now() * 0.001;
          for (let k = 0; k < lastSimWorld.villagers.length; k++) {
            const v = lastSimWorld.villagers[k];
            const wPos = simCellToWorld(v.x, v.y);
            const gz = typeof groundHeightAt === 'function' ? groundHeightAt(wPos.wx, wPos.wy) : 7;
            const ang = (typeof v.targetX === 'number' && typeof v.targetY === 'number')
              ? Math.atan2(v.targetY - v.y, v.targetX - v.x) - Math.PI * 0.5
              : 0;
            const moving = Array.isArray(v.path) && v.path.length > 0;
            const JOB_AVATAR = { generalist: 0, forager: 0, farmer: 0, resident: 7, caretaker: 2, lumberjack: 0, mason: 5, carpenter: 5, builder: 2, miner: 4, smith: 3, keeper: 6, planter: 6, water: 2, oven: 7, kiln: 1 };
            const varIdx = (v.job && JOB_AVATAR[v.job] !== undefined) ? JOB_AVATAR[v.job] : (k % 8);
            let avatarKey = `custom_npc_${varIdx}`;
            if (v.catalogId && v.appearance && typeof window.customAvatarModels === 'object') {
              const catKey = `custom_cat_${v.catalogId}`;
              if (!window.customAvatarModels[catKey]) {
                const m = buildSpeciesChibiSliceSheet(v.appearance);
                if (m) {
                  window.customAvatarModels[catKey] = m;
                  if (typeof customAvatarModels !== 'undefined') customAvatarModels[catKey] = m;
                }
              }
              if (window.customAvatarModels[catKey]) avatarKey = catKey;
            }
            npcList.push({
              x: wPos.wx,
              y: wPos.wy,
              z: gz,
              scale: 0.92,
              avatar: avatarKey,
              walkPhase: moving ? (nowSec * 8 + k * 1.7) : 0,
              onGround: true,
              isWalking: moving,
              selfAngle: ang
            });
            // Nome/cargo dos aldeões fica apenas na caixa de inspeção/diálogo para não tampar o rosto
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
        window.__DEWFALL_NPCS__ = npcList;
        if (Array.isArray(lastSimWorld.fauna)) {
          for (let k = 0; k < lastSimWorld.fauna.length; k++) {
            const b = lastSimWorld.fauna[k];
            drawWorldTag(b.x, b.y, '🐦', 'rgba(6, 78, 59, 0.82)', '#6EE7B7');
          }
        }
        if (lastSimWorld.caravan && lastSimWorld.caravan.active) {
          drawWorldTag(lastSimWorld.caravan.x, lastSimWorld.caravan.y, '🐪 Caravana', 'rgba(120, 53, 15, 0.92)', '#FBBF24');
        }
        // Bandeirinhas de Waypoint (Sugerir Caminho) + fantasminha A*
        if (hoverPreview && Array.isArray(hoverPreview.waypointPath)) {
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
        if (hoverPreview?.waypointAnchor && !(lastSimWorld.waypoints || []).some((w) => w.x === hoverPreview.waypointAnchor.x && w.y === hoverPreview.waypointAnchor.y)) {
          drawWorldTag(hoverPreview.waypointAnchor.x, hoverPreview.waypointAnchor.y, '🚩', 'rgba(180, 83, 9, 0.95)', '#FBBF24');
        }
        // Balãozinho de sede progressivo nas plantas (💧 -> 💧!)
        if (lastSimWorld.flora && lastSimWorld.plantHp) {
          const S = lastSimWorld.size || 64;
          let thirstShown = 0;
          for (let pi = 0; pi < lastSimWorld.flora.length && thirstShown < 24; pi++) {
            const pfl = lastSimWorld.flora[pi];
            if (pfl !== 2 && pfl !== 3) continue;
            const maxEst = pfl === 3 ? 150 : 105;
            const ratio = lastSimWorld.plantHp[pi] / maxEst;
            if (ratio < 0.62) {
              const px = pi % S;
              const py = (pi / S) | 0;
              if (ratio < 0.35) {
                drawWorldTag(px, py, '💧!', 'rgba(153, 27, 27, 0.92)', '#FCA5A5');
              } else {
                drawWorldTag(px, py, '💧', 'rgba(12, 74, 110, 0.84)', '#7DD3FC');
              }
              thirstShown++;
            }
          }
        }
      }
    } finally {
      ctx.globalAlpha = 1.0;
      ctx.restore();
    }
  };

  window.__DEWFALL_3D__ = {
    ready: true,
    setBiomeTable,
    syncFullWorld,
    syncDirty,
    syncEnvironment,
    stepDewfallFx,
    pickSimCellAtScreen,
    rotateCamera,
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
        if (!p || !p._dewfallHarvest) continue;
        const k = p._dewfallHarvest.kind;
        if (k !== 'boulder' && k !== 'stump' && k !== 'dry_tree' && k !== 'dry_bush' && k !== 'ruin') continue;
        const dWorld = Math.hypot(p.x - center.wx, p.y - center.wy);
        const dGrid = (p._dewfallHarvest.gx !== undefined && p._dewfallHarvest.gy !== undefined)
          ? Math.hypot(p._dewfallHarvest.gx - gx, p._dewfallHarvest.gy - gy) * CELL_SUB * VOX
          : dWorld;
        const d = Math.min(dWorld, dGrid);
        if (d <= bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      if (bestIdx < 0) return false;
      const item = props[bestIdx];
      const info = { ...item._dewfallHarvest };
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
    cancelWalk
  };
})();
