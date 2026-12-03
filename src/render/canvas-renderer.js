/**
 * Crisp Pixel-Art 2.5D Canvas 2D Mobile-First Renderer for Dewfall.
 *
 * Renders terrain, hydrology, ecology, structures, day/night firelight,
 * weather particles, and touch/mouse camera controls.
 */

import { MAT, STRUCT } from '../sim/world.js';

const PX_PER_CELL = 8;
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 3.5;

// 4x4 Bayer dithering matrix normalized to [0..15]
const BAYER4 = new Uint8Array([
   0,  8,  2, 10,
  12,  4, 14,  6,
   3, 11,  1,  9,
  15,  7, 13,  5
]);

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function wrap(v, max) {
  if (max <= 0) return 0;
  const r = v % max;
  return r < 0 ? r + max : r;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2u(x, y, salt = 0) {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(salt, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/**
 * Compute smooth day/night atmospheric tint and darkness factor from timeOfDay [0..24).
 */
function computeDayNightMood(timeOfDay) {
  const t = ((timeOfDay % 24) + 24) % 24;

  // Dawn golden-rose glow: peaks around 6.3, fades out by 7.8
  // Dusk copper-violet glow: builds 16.8..18.2, transitions to deep blue night by 19.8
  // Night: 20..5
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  let nightFactor = 0;

  if (t < 4.8) {
    // Deep calm night
    r = 10; g = 18; b = 46; a = 0.56;
    nightFactor = 1.0;
  } else if (t < 6.2) {
    // Night -> golden dawn
    const k = smoothstep(4.8, 6.2, t);
    r = lerp(10, 245, k);
    g = lerp(18, 165, k);
    b = lerp(46, 88, k);
    a = lerp(0.56, 0.16, k);
    nightFactor = 1.0 - k * 0.78;
  } else if (t < 7.8) {
    // Golden dawn -> clear morning
    const k = smoothstep(6.2, 7.8, t);
    r = 250; g = 175; b = 96;
    a = lerp(0.16, 0.0, k);
    nightFactor = lerp(0.22, 0.0, k);
  } else if (t < 16.5) {
    // Clear sun
    r = 0; g = 0; b = 0; a = 0;
    nightFactor = 0;
  } else if (t < 18.4) {
    // Clear afternoon -> warm dusk
    const k = smoothstep(16.5, 18.4, t);
    r = 232; g = 112; b = 64;
    a = lerp(0.0, 0.24, k);
    nightFactor = lerp(0.0, 0.35, k);
  } else if (t < 20.0) {
    // Warm dusk -> deep blue night
    const k = smoothstep(18.4, 20.0, t);
    r = lerp(232, 10, k);
    g = lerp(112, 18, k);
    b = lerp(64, 46, k);
    a = lerp(0.24, 0.56, k);
    nightFactor = lerp(0.35, 1.0, k);
  } else {
    // Calm deep blue night
    r = 10; g = 18; b = 46; a = 0.56;
    nightFactor = 1.0;
  }

  return { r: Math.round(r), g: Math.round(g), b: Math.round(b), a, nightFactor };
}

/**
 * Create a crisp pixel-art 2.5D Canvas 2D renderer with mobile-first touch/mouse camera controls.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {() => object|null} getWorld
 * @param {{ onCellTap?: (gx: number, gy: number) => void, onCellHover?: (gx: number|null, gy: number|null) => void }} [callbacks]
 */
export function createCanvasRenderer(canvas, getWorld, { onCellTap, onCellHover } = {}) {
  const ctx = canvas.getContext('2d', { alpha: false });
  canvas.style.touchAction = 'none';

  let worldSize = getWorld?.()?.size || 64;
  let worldPxSize = worldSize * PX_PER_CELL;

  // Offscreen crisp world pixel-art canvas (size * 8)
  const offCanvas = document.createElement('canvas');
  const offCtx = offCanvas.getContext('2d', { willReadFrequently: false });
  let imgData = null;

  // Offscreen lighting layer (half-res of offCanvas for smooth radial glow cutouts)
  const lightCanvas = document.createElement('canvas');
  const lightCtx = lightCanvas.getContext('2d');
  const LIGHT_SCALE = 0.5; // 4 px per cell

  function ensureOffscreenBuffers(size) {
    if (imgData && worldSize === size) return;
    worldSize = size;
    worldPxSize = size * PX_PER_CELL;
    offCanvas.width = worldPxSize;
    offCanvas.height = worldPxSize;
    offCtx.imageSmoothingEnabled = false;
    imgData = offCtx.createImageData(worldPxSize, worldPxSize);

    lightCanvas.width = Math.max(1, Math.round(worldPxSize * LIGHT_SCALE));
    lightCanvas.height = Math.max(1, Math.round(worldPxSize * LIGHT_SCALE));
  }

  ensureOffscreenBuffers(worldSize);

  // Viewport & Camera state
  let viewW = 360;
  let viewH = 640;
  let dpr = 1;
  let baseScale = 1;
  let zoom = 1;
  let camX = 0;
  let camY = 0;
  let cameraInitialized = false;
  let panMode = false;

  // Hover & tap tracking
  let hoveredCell = null; // { gx, gy } | null
  let lastHoverKey = null;
  let lastTapKey = null;

  // Active pointers for unified touch/mouse pan, pinch-zoom, and tap/drag
  const pointers = new Map();
  let wasPinching = false;
  let prevPinchDist = 0;
  let prevPinchCx = 0;
  let prevPinchCy = 0;

  // Preallocated particle systems
  const MAX_WORLD_PARTICLES = 160;
  const worldParticles = Array.from({ length: MAX_WORLD_PARTICLES }, () => ({
    active: false,
    kind: 0, // 0 = ember, 1 = smoke
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 0,
    maxLife: 1
  }));
  let worldParticleCursor = 0;

  function spawnWorldParticle(kind, x, y, vx, vy, maxLife) {
    const p = worldParticles[worldParticleCursor];
    worldParticleCursor = (worldParticleCursor + 1) % MAX_WORLD_PARTICLES;
    p.active = true;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.life = 0;
    p.maxLife = maxLife;
  }

  const MAX_WIND_STREAKS = 26;
  const windStreaks = Array.from({ length: MAX_WIND_STREAKS }, (_, i) => ({
    x: hash2u(i, 1, 7) * 1000,
    y: hash2u(i, 2, 13) * 1000,
    len: 18 + hash2u(i, 3, 29) * 32,
    speed: 0.75 + hash2u(i, 4, 41) * 0.65,
    alpha: 0.08 + hash2u(i, 5, 53) * 0.10
  }));

  const MAX_DUST_GRAINS = 96;
  const dustGrains = Array.from({ length: MAX_DUST_GRAINS }, (_, i) => ({
    x: hash2u(i, 6, 61) * 1000,
    y: hash2u(i, 7, 73) * 1000,
    size: hash2u(i, 8, 83) > 0.72 ? 2.5 : 1.5,
    speed: 0.8 + hash2u(i, 9, 97) * 0.9,
    tone: hash2u(i, 10, 107)
  }));

  const MAX_RAINDROPS = 110;
  const raindrops = Array.from({ length: MAX_RAINDROPS }, (_, i) => ({
    x: hash2u(i, 11, 113) * 1000,
    y: hash2u(i, 12, 127) * 1000,
    len: 7 + hash2u(i, 13, 137) * 7,
    speed: 320 + hash2u(i, 14, 149) * 140
  }));

  const MAX_SPLASHES = 28;
  const splashes = Array.from({ length: MAX_SPLASHES }, (_, i) => ({
    x: hash2u(i, 15, 163),
    y: hash2u(i, 16, 179),
    phase: hash2u(i, 17, 191)
  }));

  let lastNowMs = 0;

  function getScale() {
    return baseScale * zoom;
  }

  function clampCamera() {
    const s = getScale();
    const mapW = worldPxSize * s;
    const mapH = worldPxSize * s;
    const marginX = Math.min(viewW * 0.65, mapW * 0.75);
    const marginY = Math.min(viewH * 0.65, mapH * 0.75);
    const minX = -mapW + (viewW - marginX);
    const maxX = marginX;
    const minY = -mapH + (viewH - marginY);
    const maxY = marginY;
    camX = clamp(camX, Math.min(minX, maxX), Math.max(minX, maxX));
    camY = clamp(camY, Math.min(minY, maxY), Math.max(minY, maxY));
  }

  function computeBaseScale() {
    if (viewW <= 0 || viewH <= 0 || worldPxSize <= 0) return 1;
    // Leave subtle breathing room on mobile & desktop while filling the screen well
    return Math.min(viewW, viewH) / worldPxSize * 0.96;
  }

  function resetCamera() {
    baseScale = computeBaseScale();
    zoom = 1;
    const s = getScale();
    camX = (viewW - worldPxSize * s) * 0.5;
    camY = (viewH - worldPxSize * s) * 0.5;
    cameraInitialized = true;
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const w = canvas.clientWidth || rect.width || 360;
    const h = canvas.clientHeight || rect.height || 640;
    const nextDpr = Math.min(2, window.devicePixelRatio || 1);

    const prevCenterWorldX = cameraInitialized ? (viewW * 0.5 - camX) / getScale() : worldPxSize * 0.5;
    const prevCenterWorldY = cameraInitialized ? (viewH * 0.5 - camY) / getScale() : worldPxSize * 0.5;

    viewW = w;
    viewH = h;
    dpr = nextDpr;

    const targetW = Math.max(1, Math.round(w * dpr));
    const targetH = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    baseScale = computeBaseScale();
    if (!cameraInitialized) {
      resetCamera();
    } else {
      const s = getScale();
      camX = viewW * 0.5 - prevCenterWorldX * s;
      camY = viewH * 0.5 - prevCenterWorldY * s;
      clampCamera();
    }
  }

  function setPanMode(enabled) {
    panMode = Boolean(enabled);
    canvas.style.cursor = panMode ? 'grab' : 'crosshair';
  }

  function screenToCell(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const s = getScale();
    const wx = (sx - camX) / s;
    const wy = (sy - camY) / s;
    const gx = Math.floor(wx / PX_PER_CELL);
    const gy = Math.floor(wy / PX_PER_CELL);
    if (gx < 0 || gy < 0 || gx >= worldSize || gy >= worldSize) return null;
    return { gx, gy };
  }

  function zoomAt(screenX, screenY, nextZoom) {
    const oldScale = getScale();
    zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
    const newScale = getScale();
    if (oldScale > 0) {
      const wx = (screenX - camX) / oldScale;
      const wy = (screenY - camY) / oldScale;
      camX = screenX - wx * newScale;
      camY = screenY - wy * newScale;
    }
    clampCamera();
  }

  function updateHoverFromEvent(e) {
    const cell = screenToCell(e.clientX, e.clientY);
    const key = cell ? `${cell.gx},${cell.gy}` : null;
    hoveredCell = cell;
    if (key !== lastHoverKey) {
      lastHoverKey = key;
      if (onCellHover) {
        if (cell) onCellHover(cell.gx, cell.gy);
        else onCellHover(null, null);
      }
    }
    return cell;
  }

  function triggerTapIfNew(cell) {
    if (!cell || !onCellTap) return;
    const key = `${cell.gx},${cell.gy}`;
    if (key !== lastTapKey) {
      lastTapKey = key;
      onCellTap(cell.gx, cell.gy);
    }
  }

  function getPinchMetrics() {
    const pts = Array.from(pointers.values());
    const a = pts[0];
    const b = pts[1];
    const cx = (a.x + b.x) * 0.5;
    const cy = (a.y + b.y) * 0.5;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    return { cx, cy, dist };
  }

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    e.preventDefault();

    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported in test/synthetic contexts
    }

    const isPanBtn = e.button === 1 || e.button === 2;
    pointers.set(e.pointerId, {
      x: e.clientX,
      y: e.clientY,
      isPan: panMode || isPanBtn
    });

    if (pointers.size >= 2) {
      wasPinching = true;
      lastTapKey = null;
      const m = getPinchMetrics();
      prevPinchCx = m.cx;
      prevPinchCy = m.cy;
      prevPinchDist = Math.max(10, m.dist);
      return;
    }

    wasPinching = false;
    const entry = pointers.get(e.pointerId);
    if (entry.isPan) {
      if (panMode) canvas.style.cursor = 'grabbing';
      return;
    }

    const cell = updateHoverFromEvent(e);
    triggerTapIfNew(cell);
  }

  function onPointerMove(e) {
    const entry = pointers.get(e.pointerId);

    if (!entry) {
      // Hover tracking without pressed buttons (desktop mouse)
      if (pointers.size === 0) {
        updateHoverFromEvent(e);
      }
      return;
    }

    const dx = e.clientX - entry.x;
    const dy = e.clientY - entry.y;
    entry.x = e.clientX;
    entry.y = e.clientY;

    if (pointers.size >= 2) {
      wasPinching = true;
      const m = getPinchMetrics();
      const rect = canvas.getBoundingClientRect();
      const anchorX = m.cx - rect.left;
      const anchorY = m.cy - rect.top;

      // Anchor pan to centroid delta first, then scale around centroid
      camX += m.cx - prevPinchCx;
      camY += m.cy - prevPinchCy;

      const dist = Math.max(10, m.dist);
      if (prevPinchDist > 0) {
        const factor = dist / prevPinchDist;
        zoomAt(anchorX, anchorY, zoom * factor);
      } else {
        clampCamera();
      }

      prevPinchCx = m.cx;
      prevPinchCy = m.cy;
      prevPinchDist = dist;
      return;
    }

    const isRightOrMiddle = (e.buttons & 2) !== 0 || (e.buttons & 4) !== 0;
    if (entry.isPan || panMode || isRightOrMiddle) {
      camX += dx;
      camY += dy;
      clampCamera();
      return;
    }

    if (wasPinching) return;

    const cell = updateHoverFromEvent(e);
    triggerTapIfNew(cell);
  }

  function onPointerUpOrCancel(e) {
    pointers.delete(e.pointerId);
    try {
      if (canvas.hasPointerCapture?.(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    if (pointers.size >= 2) {
      const m = getPinchMetrics();
      prevPinchCx = m.cx;
      prevPinchCy = m.cy;
      prevPinchDist = Math.max(10, m.dist);
      return;
    }

    if (pointers.size === 0) {
      wasPinching = false;
      lastTapKey = null;
      canvas.style.cursor = panMode ? 'grab' : 'crosshair';
    }
  }

  function onPointerLeave() {
    if (pointers.size === 0 && lastHoverKey !== null) {
      hoveredCell = null;
      lastHoverKey = null;
      if (onCellHover) onCellHover(null, null);
    }
  }

  function onWheel(e) {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = Math.exp(-e.deltaY * 0.0014);
    zoomAt(sx, sy, zoom * factor);
  }

  function onContextMenu(e) {
    e.preventDefault();
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUpOrCancel);
  canvas.addEventListener('pointercancel', onPointerUpOrCancel);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', onContextMenu);

  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(canvas);
  }
  window.addEventListener('resize', resize);

  resize();

  // ---------------------------------------------------------------------------
  // Terrain Pixel-Buffer Pass (offscreen ImageData, 8x8 px per cell)
  // ---------------------------------------------------------------------------
  function renderTerrainBuffer(world, nowMs) {
    const size = world.size;
    ensureOffscreenBuffers(size);

    const data = imgData.data;
    const stride = worldPxSize * 4;
    const {
      hmap, water, moisture, fertility, ash, shade, windShelter, mat,
      springX, springY, springActive, windAngle
    } = world;

    const cosW = Math.cos(windAngle);
    const sinW = Math.sin(windAngle);
    const tSec = nowMs * 0.001;
    const waterFrame = Math.floor(tSec * 4.5);
    const springPulse = (Math.sin(tSec * 5.2) + 1) * 0.5;

    for (let gy = 0; gy < size; gy++) {
      const rowOff = gy * size;
      const pyBase = gy * PX_PER_CELL;

      for (let gx = 0; gx < size; gx++) {
        const i = rowOff + gx;
        const m = mat[i];
        const h = hmap[i];
        const moist = moisture[i];
        const fert = fertility[i];
        const ashVal = ash[i];
        const sh = shade[i];
        const ws = windShelter[i];
        const wDepth = water[i];

        const hSouth = gy + 1 < size ? hmap[i + size] : h;
        const hNorth = gy - 1 >= 0 ? hmap[i - size] : h;
        const cliffDrop = h - hSouth;
        const ridgeRise = h - hNorth;
        const isSpringCore = Math.abs(gx - springX) <= 1 && Math.abs(gy - springY) <= 1;

        // Check if water cell borders dry land for subtle shoreline rim
        let waterBorder = false;
        if (m === MAT.WATER) {
          if (
            (gy > 0 && mat[i - size] !== MAT.WATER) ||
            (gy + 1 < size && mat[i + size] !== MAT.WATER) ||
            (gx > 0 && mat[i - 1] !== MAT.WATER) ||
            (gx + 1 < size && mat[i + 1] !== MAT.WATER)
          ) {
            waterBorder = true;
          }
        }

        const shadeAlpha = sh > 0.1 ? clamp(0.14 + sh * 0.14, 0.15, 0.28) : 0;
        const pxBase = gx * PX_PER_CELL;

        for (let ly = 0; ly < PX_PER_CELL; ly++) {
          const py = pyBase + ly;
          let pIdx = py * stride + pxBase * 4;
          const bayerRow = (py & 3) * 4;

          for (let lx = 0; lx < PX_PER_CELL; lx++) {
            const px = pxBase + lx;
            const bayer = BAYER4[bayerRow + (px & 3)] / 16;
            const grain = hash2u(px, py, 19);

            let r = 214;
            let g = 178;
            let b = 119;

            if (m === MAT.ROCK) {
              // Layered warm basalt / sandstone rim
              const strata = Math.sin((py + h * 3.1) * 0.55) * 0.5 + 0.5;
              const elevBoost = clamp((h - 3.2) * 0.25, -0.1, 0.35);
              if (cliffDrop > 0.25 && ly >= (cliffDrop > 1.1 ? 5 : 6)) {
                // Southern cliff-face shadow
                const deepCliff = ly === 7 || cliffDrop > 1.3;
                r = deepCliff ? 64 : 84;
                g = deepCliff ? 53 : 70;
                b = deepCliff ? 46 : 60;
              } else if (ridgeRise > 0.25 && ly <= 1) {
                // Warm sunlit sandstone top rim
                r = 172; g = 151; b = 127;
              } else {
                const warmTone = strata * 0.6 + bayer * 0.4 + elevBoost;
                if (warmTone > 0.65) {
                  r = 152; g = 132; b = 110;
                } else if (warmTone > 0.35) {
                  r = 132; g = 113; b = 94;
                } else {
                  r = 110; g = 94; b = 78;
                }
              }
              if (grain > 0.90) {
                r -= 10; g -= 9; b -= 8;
              }
            } else if (m === MAT.WATER) {
              // Crisp turquoise shallow stream/spring
              const deep = wDepth > 0.85;
              const mid = wDepth > 0.32;
              if (waterBorder && ((ly === 0 && gy > 0 && mat[i - size] !== MAT.WATER) ||
                  (lx === 0 && gx > 0 && mat[i - 1] !== MAT.WATER))) {
                // Crisp shallow turquoise bank highlight
                r = 14; g = 116; b = 144;
              } else if (deep) {
                r = 8; g = 145; b = 178; // #0891B2
              } else if (mid) {
                r = bayer > 0.5 ? 20 : 14;
                g = bayer > 0.5 ? 184 : 165;
                b = bayer > 0.5 ? 212 : 196;
              } else {
                r = 34; g = 211; b = 238; // #22D3EE shallow sparkle
              }

              // Animated shimmer pixels in trenches
              const flowWave = hash2u((px + waterFrame) >> 1, (py - (waterFrame >> 1)) >> 0, 211);
              if (flowWave > 0.91 && wDepth > 0.08) {
                r = 165; g = 243; b = 252; // #A5F3FC
              }

              // Bubbling highlight on spring center
              if (isSpringCore && springActive !== false) {
                const distSq = (px - (springX * PX_PER_CELL + 4)) ** 2 + (py - (springY * PX_PER_CELL + 4)) ** 2;
                const ringR = 2.5 + springPulse * 4.5;
                if (Math.abs(Math.sqrt(distSq) - ringR) < 0.95 || (distSq < 4 && grain > 0.55)) {
                  r = 224; g = 249; b = 255;
                }
              }
            } else if (m === MAT.WET_SAND) {
              // Noticeably darker damp umber-ochre (#8D6B44 / #7B5B38)
              const dampMix = clamp(moist, 0.25, 1);
              const alt = bayer + (grain - 0.5) * 0.25 > 0.52;
              r = alt ? 141 : 126;
              g = alt ? 107 : 94;
              b = alt ? 68 : 58;
              if (dampMix > 0.72) {
                r -= 12; g -= 10; b -= 7;
              }
            } else if (m === MAT.FERTILE) {
              // Rich dark loamy humus (#4E3A26 / #5A442B)
              const rich = bayer + clamp(fert * 0.4, 0, 0.35);
              if (grain > 0.88) {
                r = 60; g = 43; b = 27;
              } else if (rich > 0.55) {
                r = 90; g = 68; b = 43; // #5A442B
              } else {
                r = 78; g = 58; b = 38; // #4E3A26
              }
            } else if (m === MAT.ASH) {
              // Char-grey speckled soot (#4B4947 / #625F5B)
              if (grain > 0.82) {
                r = 52; g = 50; b = 48;
              } else if (bayer > 0.5) {
                r = 98; g = 95; b = 91; // #625F5B
              } else {
                r = 75; g = 73; b = 71; // #4B4947
              }
            } else {
              // MAT.SAND: warm sun-baked golden/ochre (#D6B277 / #C9A366) + height & wind ripples
              const ripplePhase = (px * cosW + py * sinW) * 0.65 + (grain - 0.5) * 0.3;
              const ripple = (Math.sin(ripplePhase) * 0.5 + 0.5) * (1 - clamp(ws, 0, 0.85));
              const elev = clamp(h * 0.18, -0.15, 0.22);
              const tone = bayer * 0.65 + ripple * 0.35 + elev;

              if (tone > 0.62) {
                r = 219; g = 184; b = 126;
              } else if (tone > 0.30) {
                r = 214; g = 178; b = 119; // #D6B277
              } else {
                r = 201; g = 163; b = 102; // #C9A366
              }

              // Subtle southern micro-slope darkening on sand dunes
              if (cliffDrop > 0.16 && ly === 7) {
                r -= 14; g -= 12; b -= 9;
              }

              // Smooth organic moisture darkening before WET_SAND threshold
              if (moist > 0.08) {
                const mBlend = clamp((moist - 0.08) * 1.4, 0, 0.55);
                r = Math.round(lerp(r, 141, mBlend));
                g = Math.round(lerp(g, 107, mBlend));
                b = Math.round(lerp(b, 68, mBlend));
              }
            }

            // Ash speckles on non-ash tiles
            if (m !== MAT.ASH && m !== MAT.WATER && ashVal > 0.06) {
              const aThresh = 1 - clamp(ashVal * 0.8, 0, 0.72);
              if (grain > aThresh) {
                r = Math.round(lerp(r, 78, 0.72));
                g = Math.round(lerp(g, 75, 0.72));
                b = Math.round(lerp(b, 72, 0.72));
              }
            }

            // Shaded cells: cool transparent dusk shadow overlay rgba(14, 18, 28, 0.20)
            if (shadeAlpha > 0) {
              r = Math.round(lerp(r, 14, shadeAlpha));
              g = Math.round(lerp(g, 18, shadeAlpha));
              b = Math.round(lerp(b, 28, shadeAlpha));
            }

            data[pIdx] = clamp(r, 0, 255);
            data[pIdx + 1] = clamp(g, 0, 255);
            data[pIdx + 2] = clamp(b, 0, 255);
            data[pIdx + 3] = 255;

            pIdx += 4;
          }
        }
      }
    }

    offCtx.putImageData(imgData, 0, 0);
  }

  // ---------------------------------------------------------------------------
  // Flora, Structures & Fire 2.5D Pixel Sprites (drawn onto offCtx at 8x8/cell)
  // ---------------------------------------------------------------------------
  function renderWorldSprites(world, nowMs, dtSec, nightFactor) {
    const { size, veg, dryFuel, fire, struct, shade, windAngle, windStrength, dewPulseActive, timeOfDay } = world;
    const tSec = nowMs * 0.001;
    const isDawnDew = Boolean(dewPulseActive) || (timeOfDay >= 5.5 && timeOfDay <= 7.2);
    const sway = Math.round(Math.sin(tSec * (2.2 + windStrength * 3.0)) * (windStrength > 0.45 ? 1 : 0));
    const cosW = Math.cos(windAngle);
    const sinW = Math.sin(windAngle);

    for (let gy = 0; gy < size; gy++) {
      const rowOff = gy * size;
      const cy = gy * PX_PER_CELL;

      for (let gx = 0; gx < size; gx++) {
        const i = rowOff + gx;
        const cx = gx * PX_PER_CELL;
        const st = struct[i];
        const v = veg[i];
        const df = dryFuel[i];
        const f = fire[i];
        const cellRand = hash2u(gx, gy, 307);

        // 1. Dry golden-straw grass tufts (distinct from lush green living flora)
        if (df > 0.1) {
          const offsetX = v > 0.1 ? 2 : 0;
          const bx = cx + 1 + offsetX;
          const by = cy + 6;
          offCtx.fillStyle = 'rgba(20, 14, 10, 0.22)';
          offCtx.fillRect(bx, by, 4, 1);

          offCtx.fillStyle = '#A16207';
          offCtx.fillRect(bx + 1, by - 1, 2, 1);
          offCtx.fillStyle = '#CA8A04';
          offCtx.fillRect(bx + sway, by - 2, 1, 2);
          offCtx.fillRect(bx + 2, by - 2, 1, 2);
          if (df > 0.38) {
            offCtx.fillStyle = '#EAB308';
            offCtx.fillRect(bx + 1 + sway, by - 3, 1, 2);
            if (df > 0.65) {
              offCtx.fillRect(bx + 3 + sway, by - 3, 1, 1);
            }
          }
        }

        // 2. Living flora (2.5D top-down pixel sprites with base shadow)
        if (v > 0.05) {
          const ox = cellRand > 0.5 ? 1 : 0;
          if (v <= 0.22) {
            // Tiny green sprout (2px)
            offCtx.fillStyle = 'rgba(14, 18, 12, 0.25)';
            offCtx.fillRect(cx + 3 + ox, cy + 6, 2, 1);
            offCtx.fillStyle = '#22C55E';
            offCtx.fillRect(cx + 3 + ox, cy + 5, 1, 1);
            offCtx.fillStyle = '#4ADE80';
            offCtx.fillRect(cx + 4 + ox, cy + 4, 1, 1);
          } else if (v <= 0.48) {
            // Leafy tuft
            offCtx.fillStyle = 'rgba(14, 18, 12, 0.28)';
            offCtx.fillRect(cx + 2, cy + 6, 4, 1);
            offCtx.fillStyle = '#15803D';
            offCtx.fillRect(cx + 2, cy + 4, 4, 2);
            offCtx.fillStyle = '#22C55E';
            offCtx.fillRect(cx + 2 + sway, cy + 3, 3, 2);
            offCtx.fillStyle = '#86EFAC';
            offCtx.fillRect(cx + 3 + sway, cy + 3, 1, 1);
          } else if (v <= 0.75) {
            // Desert bush
            offCtx.fillStyle = 'rgba(14, 18, 12, 0.30)';
            offCtx.fillRect(cx + 2, cy + 6, 5, 2);
            offCtx.fillStyle = '#14532D';
            offCtx.fillRect(cx + 1, cy + 3, 6, 3);
            offCtx.fillStyle = '#16A34A';
            offCtx.fillRect(cx + 2, cy + 2, 4, 3);
            offCtx.fillStyle = '#4ADE80';
            offCtx.fillRect(cx + 2, cy + 2, 2, 1);
          } else {
            // Canopy tree casting top-down crown & base shadow
            offCtx.fillStyle = 'rgba(12, 16, 14, 0.36)';
            offCtx.fillRect(cx + 2, cy + 6, 5, 2);
            // Trunk
            offCtx.fillStyle = '#6B4423';
            offCtx.fillRect(cx + 3, cy + 5, 2, 2);
            // Layered 2.5D canopy crown
            offCtx.fillStyle = '#14532D';
            offCtx.fillRect(cx + 1, cy + 1, 6, 4);
            offCtx.fillRect(cx + 2, cy, 4, 5);
            offCtx.fillStyle = '#16A34A';
            offCtx.fillRect(cx + 1, cy, 5, 3);
            offCtx.fillStyle = '#4ADE80';
            offCtx.fillRect(cx + 2, cy, 3, 2);
          }
        }

        // 3. Dawn cyan dew sparkles on shaded or vegetated cells
        if (isDawnDew && (shade[i] > 0.1 || v > 0.18)) {
          const twinkle = Math.sin(tSec * 4.2 + cellRand * 19.0);
          if (twinkle > 0.45) {
            const sx = cx + 1 + Math.floor(hash2u(gx, gy, 401) * 6);
            const sy = cy + 1 + Math.floor(hash2u(gx, gy, 409) * 5);
            offCtx.fillStyle = twinkle > 0.8 ? '#E0F2FE' : '#67E8F9';
            offCtx.fillRect(sx, sy, 1, 1);
          }
        }

        // 4. Structures
        if (st === STRUCT.WINDBREAK) {
          // Faint sheltered leeward cue along wind direction
          const leeX = Math.round(cosW * 2);
          const leeY = Math.round(sinW * 2);
          offCtx.fillStyle = 'rgba(18, 16, 20, 0.16)';
          offCtx.fillRect(cx + 1 + leeX, cy + 2 + leeY, 6, 5);

          // Crossed wooden stick fence slats + base shadow
          offCtx.fillStyle = 'rgba(20, 14, 10, 0.30)';
          offCtx.fillRect(cx + 1, cy + 6, 6, 1);
          offCtx.fillStyle = '#543922';
          offCtx.fillRect(cx + 1, cy + 2, 1, 5);
          offCtx.fillRect(cx + 6, cy + 2, 1, 5);
          offCtx.fillStyle = '#785335';
          offCtx.fillRect(cx, cy + 3, 8, 1);
          offCtx.fillRect(cx + 1, cy + 5, 6, 1);
          offCtx.fillStyle = '#A17449';
          offCtx.fillRect(cx + 2, cy + 2, 1, 3);
          offCtx.fillRect(cx + 4, cy + 2, 1, 3);
          offCtx.fillRect(cx + 3, cy + 3, 2, 1);
        } else if (st === STRUCT.CAMPFIRE || st === STRUCT.CAMPFIRE_RINGED) {
          // Base shadow
          offCtx.fillStyle = 'rgba(15, 10, 8, 0.35)';
          offCtx.fillRect(cx + 1, cy + 6, 6, 1);

          if (st === STRUCT.CAMPFIRE_RINGED) {
            // Stone circle around logs
            offCtx.fillStyle = '#4B5563';
            offCtx.fillRect(cx + 1, cy + 2, 6, 5);
            offCtx.fillStyle = '#9CA3AF';
            offCtx.fillRect(cx + 2, cy + 1, 1, 1);
            offCtx.fillRect(cx + 5, cy + 1, 1, 1);
            offCtx.fillRect(cx + 1, cy + 4, 1, 1);
            offCtx.fillRect(cx + 6, cy + 4, 1, 1);
            offCtx.fillStyle = '#6B7280';
            offCtx.fillRect(cx + 2, cy + 6, 4, 1);
          }

          // Crossed wood logs
          offCtx.fillStyle = '#4A2E16';
          offCtx.fillRect(cx + 2, cy + 4, 4, 2);
          offCtx.fillStyle = '#784B2A';
          offCtx.fillRect(cx + 2, cy + 5, 1, 1);
          offCtx.fillRect(cx + 5, cy + 5, 1, 1);

          // Dancing flame
          const flicker = Math.floor(tSec * 10 + cellRand * 7) % 3;
          offCtx.fillStyle = '#EA580C';
          offCtx.fillRect(cx + 2, cy + 3, 4, 2);
          offCtx.fillStyle = '#F97316';
          offCtx.fillRect(cx + 3, cy + 2 - (flicker === 1 ? 1 : 0), 2, 3);
          offCtx.fillStyle = '#FACC15';
          offCtx.fillRect(cx + 3 + (flicker === 2 ? 1 : 0), cy + 2, 1, 2);
          offCtx.fillStyle = '#FEF9C3';
          offCtx.fillRect(cx + 3, cy + 3, 1, 1);

          if (Math.random() < dtSec * 3.5) {
            spawnWorldParticle(
              0,
              cx + 3.5 + (Math.random() - 0.5) * 2,
              cy + 2,
              cosW * (3 + windStrength * 7) + (Math.random() - 0.5) * 2,
              -8 - Math.random() * 6 + sinW * 2,
              0.55 + Math.random() * 0.45
            );
          }
        } else if (st === STRUCT.HUT) {
          // Base shadow
          offCtx.fillStyle = 'rgba(12, 10, 8, 0.38)';
          offCtx.fillRect(cx + 1, cy + 7, 7, 1);
          // Mud walls
          offCtx.fillStyle = '#6D5137';
          offCtx.fillRect(cx + 1, cy + 4, 6, 3);
          offCtx.fillStyle = '#856547';
          offCtx.fillRect(cx + 2, cy + 4, 4, 3);
          // Straw thatched conical roof
          offCtx.fillStyle = '#A17A42';
          offCtx.fillRect(cx, cy + 2, 8, 3);
          offCtx.fillStyle = '#C29B61';
          offCtx.fillRect(cx + 1, cy + 1, 6, 3);
          offCtx.fillStyle = '#DFBD81';
          offCtx.fillRect(cx + 2, cy, 4, 2);
          // Doorway notch (glows warmly at dusk/night)
          offCtx.fillStyle = nightFactor > 0.15 ? '#F59E0B' : '#24170F';
          offCtx.fillRect(cx + 3, cy + 5, 2, 2);
          if (nightFactor > 0.15) {
            offCtx.fillStyle = '#FDE68A';
            offCtx.fillRect(cx + 3, cy + 6, 1, 1);
          }
        } else if (st === STRUCT.RUIN_HUT) {
          // Charred broken clay walls & rubble
          offCtx.fillStyle = 'rgba(12, 10, 8, 0.30)';
          offCtx.fillRect(cx + 1, cy + 6, 6, 1);
          offCtx.fillStyle = '#292524';
          offCtx.fillRect(cx + 2, cy + 3, 4, 3);
          offCtx.fillStyle = '#57534E';
          offCtx.fillRect(cx + 1, cy + 2, 2, 4);
          offCtx.fillRect(cx + 5, cy + 3, 2, 3);
          offCtx.fillStyle = '#44403C';
          offCtx.fillRect(cx + 2, cy + 5, 3, 1);
          offCtx.fillRect(cx + 6, cy + 6, 1, 1);
        } else if (st === STRUCT.RUIN_FIRE) {
          // Black ring of cold ash & charred stones (Vestígios)
          offCtx.fillStyle = '#27272A';
          offCtx.fillRect(cx + 2, cy + 2, 4, 4);
          offCtx.fillStyle = '#18181B';
          offCtx.fillRect(cx + 3, cy + 3, 2, 2);
          offCtx.fillStyle = '#52525B';
          offCtx.fillRect(cx + 2, cy + 2, 1, 1);
          offCtx.fillRect(cx + 5, cy + 2, 1, 1);
          offCtx.fillRect(cx + 2, cy + 5, 1, 1);
          offCtx.fillRect(cx + 5, cy + 5, 1, 1);
        }

        // 5. Active wildfire flames + rising smoke/embers advected along windAngle
        if (f > 0.05) {
          const intensity = clamp(f, 0.05, 1.5);
          const fl = Math.floor(tSec * 12 + cellRand * 13) % 4;
          const hPx = Math.max(2, Math.round(2 + intensity * 3.5));

          offCtx.fillStyle = '#DC2626';
          offCtx.fillRect(cx + 1, cy + 5 - Math.min(3, hPx - 1), 6, Math.min(4, hPx));
          offCtx.fillStyle = '#F97316';
          offCtx.fillRect(cx + 2, cy + 5 - hPx, 4, hPx);
          offCtx.fillStyle = '#FACC15';
          offCtx.fillRect(cx + 2 + (fl & 1), cy + 5 - Math.max(1, hPx - 1), 2, Math.max(1, hPx - 1));
          if (intensity > 0.35) {
            offCtx.fillStyle = '#FEF08A';
            offCtx.fillRect(cx + 3, cy + 4 - (fl >> 1), 2, 2);
          }

          if (Math.random() < dtSec * (4 + intensity * 8)) {
            const isSmoke = Math.random() < 0.58;
            spawnWorldParticle(
              isSmoke ? 1 : 0,
              cx + 2 + Math.random() * 4,
              cy + 2,
              cosW * (6 + windStrength * 14) + (Math.random() - 0.5) * 3,
              -9 - Math.random() * 7 + sinW * (3 + windStrength * 6),
              isSmoke ? 0.9 + Math.random() * 0.7 : 0.45 + Math.random() * 0.35
            );
          }
        }
      }
    }

    // Update & draw world-space smoke/ember particles onto offCtx
    for (let k = 0; k < MAX_WORLD_PARTICLES; k++) {
      const p = worldParticles[k];
      if (!p.active) continue;
      p.life += dtSec;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      const t = p.life / p.maxLife;
      const px = Math.round(p.x);
      const py = Math.round(p.y);
      if (px < 0 || py < 0 || px >= worldPxSize || py >= worldPxSize) continue;

      if (p.kind === 0) {
        offCtx.fillStyle = t < 0.5 ? '#FDE047' : '#FB923C';
        offCtx.fillRect(px, py, 1, 1);
      } else {
        const alpha = (1 - t) * 0.52;
        offCtx.fillStyle = `rgba(82, 78, 74, ${alpha.toFixed(2)})`;
        offCtx.fillRect(px, py, t > 0.4 ? 2 : 1, t > 0.4 ? 2 : 1);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Day/Night + Firelight Glow Overlay
  // ---------------------------------------------------------------------------
  function renderDayNightAndFirelight(world, nowMs, mood) {
    const { size, struct, fire, weather } = world;
    const scale = getScale();
    const tSec = nowMs * 0.001;

    // Combine weather haze with day/night mood
    let tintR = mood.r;
    let tintG = mood.g;
    let tintB = mood.b;
    let tintA = mood.a;

    if (weather === 'sandstorm') {
      const stormA = 0.16;
      const sumA = tintA + stormA;
      if (sumA > 0) {
        tintR = Math.round((tintR * tintA + 196 * stormA) / sumA);
        tintG = Math.round((tintG * tintA + 138 * stormA) / sumA);
        tintB = Math.round((tintB * tintA + 66 * stormA) / sumA);
        tintA = Math.min(0.68, tintA + stormA * 0.65);
      }
    } else if (weather === 'rain') {
      const rainA = 0.14;
      const sumA = tintA + rainA;
      if (sumA > 0) {
        tintR = Math.round((tintR * tintA + 22 * rainA) / sumA);
        tintG = Math.round((tintG * tintA + 34 * rainA) / sumA);
        tintB = Math.round((tintB * tintA + 54 * rainA) / sumA);
        tintA = Math.min(0.68, tintA + rainA * 0.6);
      }
    }

    // Collect firelight emitters once
    const emitters = [];
    for (let gy = 0; gy < size; gy++) {
      const rowOff = gy * size;
      for (let gx = 0; gx < size; gx++) {
        const i = rowOff + gx;
        const st = struct[i];
        const f = fire[i];
        if (st === STRUCT.CAMPFIRE) {
          emitters.push({ gx, gy, radius: 3.8, warm: 0.42, flicker: hash2u(gx, gy, 503) });
        } else if (st === STRUCT.CAMPFIRE_RINGED) {
          emitters.push({ gx, gy, radius: 3.4, warm: 0.36, flicker: hash2u(gx, gy, 509) });
        } else if (st === STRUCT.HUT && mood.nightFactor > 0.12) {
          emitters.push({ gx, gy, radius: 2.7, warm: 0.28 * mood.nightFactor, flicker: hash2u(gx, gy, 521) });
        } else if (f > 0.05) {
          emitters.push({ gx, gy, radius: 2.0 + clamp(f, 0, 1.2) * 2.4, warm: 0.40 * clamp(f, 0.2, 1), flicker: hash2u(gx, gy, 541) });
        }
      }
    }

    const drawX = camX;
    const drawY = camY;
    const drawSize = worldPxSize * scale;

    if (tintA > 0.01) {
      const lw = lightCanvas.width;
      const lh = lightCanvas.height;
      const lCell = PX_PER_CELL * LIGHT_SCALE;

      lightCtx.globalCompositeOperation = 'source-over';
      lightCtx.clearRect(0, 0, lw, lh);
      lightCtx.fillStyle = `rgba(${tintR}, ${tintG}, ${tintB}, ${tintA.toFixed(3)})`;
      lightCtx.fillRect(0, 0, lw, lh);

      if (emitters.length > 0) {
        lightCtx.globalCompositeOperation = 'destination-out';
        for (let k = 0; k < emitters.length; k++) {
          const em = emitters[k];
          const pulse = 1 + Math.sin(tSec * 9.5 + em.flicker * 20) * 0.06;
          const cx = (em.gx + 0.5) * lCell;
          const cy = (em.gy + 0.5) * lCell;
          const rad = em.radius * lCell * pulse;
          const grad = lightCtx.createRadialGradient(cx, cy, rad * 0.12, cx, cy, rad);
          grad.addColorStop(0, 'rgba(0, 0, 0, 0.96)');
          grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.55)');
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          lightCtx.fillStyle = grad;
          lightCtx.beginPath();
          lightCtx.arc(cx, cy, rad, 0, Math.PI * 2);
          lightCtx.fill();
        }
      }

      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(lightCanvas, drawX, drawY, drawSize, drawSize);
      ctx.restore();
    }

    // Warm additive firelight halo over surrounding terrain at dusk/night or intense fire
    if (emitters.length > 0 && (mood.nightFactor > 0.08 || tintA > 0.12)) {
      const cellScreen = PX_PER_CELL * scale;
      const darkBoost = clamp(0.35 + mood.nightFactor * 0.65, 0.35, 1.0);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let k = 0; k < emitters.length; k++) {
        const em = emitters[k];
        const pulse = 1 + Math.sin(tSec * 11 + em.flicker * 17) * 0.07;
        const sx = camX + (em.gx + 0.5) * cellScreen;
        const sy = camY + (em.gy + 0.5) * cellScreen;
        const rad = em.radius * cellScreen * 0.92 * pulse;
        const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, rad);
        grad.addColorStop(0, `rgba(255, 168, 68, ${(em.warm * darkBoost).toFixed(3)})`);
        grad.addColorStop(0.5, `rgba(234, 88, 12, ${(em.warm * 0.36 * darkBoost).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(234, 88, 12, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // ---------------------------------------------------------------------------
  // Wind Streaks & Weather Overlays (Viewport Space)
  // ---------------------------------------------------------------------------
  function renderWeatherAndWind(world, nowMs, dtSec) {
    const { windAngle, windStrength, weather } = world;
    const cosW = Math.cos(windAngle);
    const sinW = Math.sin(windAngle);

    // 1. Delicate drifting wind streaks
    const windSpeed = 45 + windStrength * 145;
    const windOpacityMul = weather === 'sandstorm' ? 1.45 : clamp(0.45 + windStrength * 0.85, 0.35, 1.2);
    ctx.save();
    ctx.lineWidth = 1;
    for (let i = 0; i < MAX_WIND_STREAKS; i++) {
      const s = windStreaks[i];
      s.x = wrap(s.x + cosW * windSpeed * s.speed * dtSec, viewW);
      s.y = wrap(s.y + sinW * windSpeed * s.speed * dtSec, viewH);
      const alpha = s.alpha * windOpacityMul;
      ctx.strokeStyle = weather === 'sandstorm'
        ? `rgba(245, 200, 120, ${alpha.toFixed(3)})`
        : `rgba(245, 239, 230, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x + cosW * s.len, s.y + sinW * s.len);
      ctx.stroke();
    }

    // 2. Sandstorm: fast angled amber grain particles + drifting dust band
    if (weather === 'sandstorm') {
      const dustSpeed = 165 + windStrength * 230;
      for (let i = 0; i < MAX_DUST_GRAINS; i++) {
        const g = dustGrains[i];
        g.x = wrap(g.x + cosW * dustSpeed * g.speed * dtSec, viewW);
        g.y = wrap(g.y + sinW * dustSpeed * g.speed * dtSec, viewH);
        ctx.fillStyle = g.tone > 0.65
          ? 'rgba(253, 224, 155, 0.55)'
          : g.tone > 0.3
            ? 'rgba(217, 154, 72, 0.52)'
            : 'rgba(180, 114, 42, 0.45)';
        ctx.fillRect(Math.round(g.x), Math.round(g.y), Math.ceil(g.size), Math.ceil(g.size * 0.8));
      }
    }

    // 3. Rain: slanted crisp cyan-blue raindrops along windAngle + puddle splashes
    if (weather === 'rain') {
      const rainDx = cosW * (60 + windStrength * 140);
      const rainDy = 260 + Math.abs(sinW) * 80;
      const norm = Math.hypot(rainDx, rainDy) || 1;
      const ux = rainDx / norm;
      const uy = rainDy / norm;

      ctx.lineWidth = 1.25;
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.62)';
      ctx.beginPath();
      for (let i = 0; i < MAX_RAINDROPS; i++) {
        const d = raindrops[i];
        d.x = wrap(d.x + ux * d.speed * dtSec, viewW);
        d.y = wrap(d.y + uy * d.speed * dtSec, viewH);
        const x0 = d.x;
        const y0 = d.y;
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 - ux * d.len, y0 - uy * d.len);
      }
      ctx.stroke();

      // Tiny puddle ring splashes inside the basin viewport
      const s = getScale();
      const mapW = worldPxSize * s;
      const mapH = worldPxSize * s;
      const tSec = nowMs * 0.001;
      ctx.lineWidth = 1;
      for (let i = 0; i < MAX_SPLASHES; i++) {
        const sp = splashes[i];
        const age = (tSec * 1.8 + sp.phase) % 1;
        const sx = camX + sp.x * mapW;
        const sy = camY + sp.y * mapH;
        if (sx < -10 || sy < -10 || sx > viewW + 10 || sy > viewH + 10) continue;
        const rad = 1.5 + age * Math.max(4, s * 3.5);
        const alpha = (1 - age) * 0.48;
        ctx.strokeStyle = `rgba(165, 243, 252, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(sx, sy, rad, rad * 0.55, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Hover / Selected Tile Highlight
  // ---------------------------------------------------------------------------
  function renderHoverHighlight() {
    if (!hoveredCell) return;
    const s = getScale();
    const cellPx = PX_PER_CELL * s;
    const x = camX + hoveredCell.gx * cellPx;
    const y = camY + hoveredCell.gy * cellPx;

    ctx.save();
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.7)';
    ctx.lineWidth = Math.max(1.5, Math.min(2.5, cellPx * 0.1));
    ctx.strokeRect(x + 0.5, y + 0.5, cellPx - 1, cellPx - 1);

    ctx.fillStyle = 'rgba(94, 234, 212, 0.14)';
    ctx.fillRect(x, y, cellPx, cellPx);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Main Render Loop Entry Point
  // ---------------------------------------------------------------------------
  function render(nowMs = performance.now()) {
    const world = getWorld ? getWorld() : null;
    const dtSec = lastNowMs > 0 ? clamp((nowMs - lastNowMs) * 0.001, 0.001, 0.1) : 0.016;
    lastNowMs = nowMs;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#17130F';
    ctx.fillRect(0, 0, viewW, viewH);

    if (!world) return;

    const mood = computeDayNightMood(world.timeOfDay ?? 12);

    renderTerrainBuffer(world, nowMs);
    renderWorldSprites(world, nowMs, dtSec, mood.nightFactor);

    const scale = getScale();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(offCanvas, camX, camY, worldPxSize * scale, worldPxSize * scale);

    renderDayNightAndFirelight(world, nowMs, mood);
    renderWeatherAndWind(world, nowMs, dtSec);
    renderHoverHighlight();
  }

  function destroy() {
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUpOrCancel);
    canvas.removeEventListener('pointercancel', onPointerUpOrCancel);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('resize', resize);
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    pointers.clear();
  }

  return {
    render,
    resize,
    setPanMode,
    resetCamera,
    screenToCell,
    destroy
  };
}
