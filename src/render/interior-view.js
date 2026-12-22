import {
  buildInteriorLayout,
  buildWarehouseShelves,
  PALLET_CATEGORIES,
  PALLET_CATEGORY_META,
  setResourceReserve,
  setResourcePriority,
  setWarehousePalletCategory
} from '../sim/interiors.js';
import {
  getCatalogForInterior,
  formatFurnitureCost,
  canPlaceFurniture,
  placeHouseFurniture,
  removeHouseFurniture,
  canPlaceShopFurniture,
  placeShopFurniture,
  removeShopFurniture
} from '../sim/furniture.js';
import {
  getInteriorPropModel,
  getWarehouseShelfModel,
  getFallbackChibiModel
} from './interior-voxel-models.js';
import { registerBackHandler, syncBackNavigation } from '../ui/back-navigation.js';

export function createInteriorView(containerEl, { onExit, onSleep, onMutate } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'interior-overlay hidden';
  wrap.innerHTML = `
    <div class="interior-topbar">
      <div class="interior-heading">
        <span class="interior-title" id="intTitle">Interior</span>
        <span class="interior-sub" id="intSub"></span>
      </div>
      <div class="interior-top-actions">
        <button class="btn-secondary interior-exit-btn hidden" id="btnInteriorSleep">🛏️ Dormir</button>
        <button class="btn-secondary interior-exit-btn hidden" id="btnInteriorFurnish">🛋️ Mobiliar</button>
        <button class="btn-secondary interior-exit-btn" id="btnInteriorExit">⬅️ Sair para o Vale</button>
      </div>
    </div>
    <div class="interior-furnish-bar hidden" id="intFurnishBar"></div>
    <canvas class="interior-canvas" id="interiorCanvas"></canvas>
    <div class="int-wh-card hidden" id="intWarehouseCard"></div>
    <div class="interior-hint" id="intHint">WASD / Setas ou clique no chão para andar · Caminhe até a porta ou aperte F para sair</div>
  `;
  containerEl.appendChild(wrap);

  const canvas = wrap.querySelector('#interiorCanvas');
  const ctx = canvas.getContext('2d');
  const titleEl = wrap.querySelector('#intTitle');
  const subEl = wrap.querySelector('#intSub');
  const hintEl = wrap.querySelector('#intHint');
  const exitBtn = wrap.querySelector('#btnInteriorExit');
  const furnishBtn = wrap.querySelector('#btnInteriorFurnish');
  const sleepBtn = wrap.querySelector('#btnInteriorSleep');
  const furnishBar = wrap.querySelector('#intFurnishBar');
  const warehouseCard = wrap.querySelector('#intWarehouseCard');

  let active = false;
  let layout = null;
  let worldRef = null;
  let currentIdx = -1;
  let furnishMode = false;
  let selectedFurnKind = 'wood_bed';
  let hoverTile = null;
  let selectedStationId = null;
  let selectedLastDist = Infinity;
  let dismissedStationId = null;
  let activeStationId = null;
  let lastWhCardSig = '';
  let player = { x: 3, y: 4, facingAng: 0, walkPhase: 0, isWalking: false };
  let cam = { x: 3.5, y: 3.5 };
  let walkTarget = null;
  let leftDoorOnce = false;
  const keys = new Set();

  // Offscreen buffers para sprite-stacking crisp com contorno #3B2219
  const lowCanvas = document.createElement('canvas');
  const lowCtx = lowCanvas.getContext('2d');
  const entCanvas = document.createElement('canvas');
  entCanvas.width = 96;
  entCanvas.height = 96;
  const entCtx = entCanvas.getContext('2d');
  const silCanvas = document.createElement('canvas');
  silCanvas.width = 96;
  silCanvas.height = 96;
  const silCtx = silCanvas.getContext('2d');

  const TILE_VOX = 16;
  const SQUASH = 0.65;
  const ROT_ANGLE = Math.PI * 0.25;
  const COS_A = Math.cos(ROT_ANGLE);
  const SIN_A = Math.sin(ROT_ANGLE);

  exitBtn.addEventListener('click', () => exit());

  function isEditableInterior() {
    return layout && (layout.kind === 'house' || layout.kind === 'shop');
  }

  function refreshLayout() {
    if (!worldRef || currentIdx < 0) return;
    const nextLayout = buildInteriorLayout(worldRef, currentIdx);
    if (!nextLayout) return;
    layout = nextLayout;
    titleEl.textContent = layout.title;
    subEl.textContent = layout.subtitle;
    const editable = isEditableInterior();
    furnishBtn.classList.toggle('hidden', !editable);
    furnishBtn.textContent = layout.kind === 'shop' ? '🏪 Mobiliar Loja' : '🛋️ Mobiliar';
    const isNight = (worldRef?.timeOfDay ?? 12) >= 18 || (worldRef?.timeOfDay ?? 12) < 6;
    sleepBtn.classList.toggle('hidden', !(layout.kind === 'house' && layout.isPlayerHouse));
    sleepBtn.disabled = !isNight;
    sleepBtn.textContent = isNight ? '🛏️ Dormir (2× noite)' : '🌙 Só à noite';
    sleepBtn.title = isNight ? 'Dormir até o amanhecer (crescimento 2× na noite)' : 'Só é possível dormir durante a noite (após 15h)';
    const catalog = getCatalogForInterior(layout.kind, layout.profKey, worldRef);
    if (selectedFurnKind !== '__remove' && !catalog.some((c) => c.id === selectedFurnKind)) {
      selectedFurnKind = catalog[0]?.id || '__remove';
    }
    if (furnishMode) renderFurnishBar();
  }

  function renderFurnishBar() {
    if (!furnishBar || !isEditableInterior()) return;
    const items = getCatalogForInterior(layout.kind, layout.profKey, worldRef);
    const statTag = (it) => (layout.kind === 'house' ? `+${it.comfort} · ` : '');
    furnishBar.innerHTML = items.map((it) => {
      const costText = formatFurnitureCost(it.cost) || (it.isCollectible ? 'Coleção' : '');
      return `
      <button class="furn-chip${selectedFurnKind === it.id ? ' active' : ''}" data-furn-kind="${it.id}" title="${it.name}">
        <span>${it.icon} ${it.name}</span>
        <small>${statTag(it)}${costText}</small>
      </button>
    `;
    }).join('') + `
      <button class="furn-chip remove${selectedFurnKind === '__remove' ? ' active' : ''}" data-furn-kind="__remove" title="Remover item clicado">
        <span>🗑️ Remover</span>
        <small>50% volta</small>
      </button>
    `;
  }

  function setFurnishMode(next) {
    furnishMode = Boolean(next);
    furnishBtn?.classList.toggle('active', furnishMode);
    furnishBar?.classList.toggle('hidden', !furnishMode);
    if (furnishMode) renderFurnishBar();
    syncBackNavigation();
  }

  furnishBtn?.addEventListener('click', () => {
    if (!isEditableInterior()) return;
    setFurnishMode(!furnishMode);
  });

  sleepBtn?.addEventListener('click', () => {
    if (layout?.kind === 'house' && layout?.isPlayerHouse) {
      const tod = worldRef?.timeOfDay ?? 12;
      if (tod >= 18 || tod < 6) onSleep?.();
      else hintEl.textContent = '☀️ Só é possível dormir durante a noite (após 15h).';
    }
  });

  furnishBar?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-furn-kind]');
    if (!btn) return;
    selectedFurnKind = btn.dataset.furnKind;
    renderFurnishBar();
  });

  function getWarehouseStations() {
    if (!layout || layout.kind !== 'warehouse') return [];
    const stations = [];
    for (const s of layout.shelves || []) {
      stations.push({ kind: 'shelf', stationId: s.stationId || s.id, data: s });
    }
    for (const p of layout.props || []) {
      if (p.palletSlot !== undefined) {
        stations.push({ kind: 'pallet', stationId: p.stationId || `pallet_${p.palletSlot}`, data: p });
      } else if (p.stationId === 'ledger') {
        stations.push({ kind: 'ledger', stationId: 'ledger', data: p });
      }
    }
    return stations;
  }

  function findWarehouseStationAt(gx, gy) {
    const pad = 0.2;
    for (const st of getWarehouseStations()) {
      const b = st.data;
      if (gx >= b.x - pad && gx <= b.x + b.w + pad && gy >= b.y - pad && gy <= b.y + b.h + pad) {
        return st;
      }
    }
    return null;
  }

  function getStationCenterDist(px, py, b) {
    return Math.hypot(px - (b.x + b.w * 0.5), py - (b.y + b.h * 0.5));
  }

  function getStationBoxDist(px, py, b) {
    const cx = Math.max(b.x, Math.min(b.x + b.w, px));
    const cy = Math.max(b.y, Math.min(b.y + b.h, py));
    return Math.hypot(px - cx, py - cy);
  }

  function findNearbyWarehouseStation() {
    let best = null;
    let bestDist = Infinity;
    for (const st of getWarehouseStations()) {
      const b = st.data;
      const centerDist = getStationCenterDist(player.x, player.y, b);
      const boxDist = getStationBoxDist(player.x, player.y, b);
      if (centerDist <= 1.65 || (b.w >= 3 && boxDist <= 0.85)) {
        const rank = Math.min(centerDist, boxDist + 0.5);
        if (rank < bestDist) {
          bestDist = rank;
          best = st;
        }
      }
    }
    return best;
  }

  function renderWarehouseCard(station, force = false) {
    if (!warehouseCard) return;
    const wasHidden = warehouseCard.classList.contains('hidden');
    if (!station || layout?.kind !== 'warehouse' || !worldRef) {
      activeStationId = null;
      lastWhCardSig = '';
      warehouseCard.classList.add('hidden');
      if (!wasHidden) syncBackNavigation();
      return;
    }

    activeStationId = station.stationId;
    warehouseCard.classList.remove('hidden');
    if (wasHidden) syncBackNavigation();

    if (station.kind === 'shelf') {
      const s = station.data;
      const sig = `shelf:${s.stationId}:${s.items.map((it) => `${it.key}=${it.qty}/${it.reserve}/${it.priority ? 1 : 0}`).join(',')}`;
      if (!force && sig === lastWhCardSig) return;
      lastWhCardSig = sig;
      warehouseCard.innerHTML = `
        <div class="int-wh-head">
          <span class="int-wh-title">${s.icon} ${s.label}</span>
          <button class="int-wh-close" type="button" data-wh-close aria-label="Fechar">✕</button>
        </div>
        <div class="int-wh-items">
          ${s.items.map((it) => `
            <div class="int-wh-item">
              <div class="int-wh-item-row">
                <span class="int-wh-item-name">${it.name}: <strong>${it.qty}</strong>/${s.cap}</span>
                <span class="int-wh-res-label">🔒 Reserva: ${it.reserve}</span>
              </div>
              <div class="int-wh-controls">
                <button class="int-wh-btn" type="button" data-wh-res-delta="-5" data-wh-key="${it.key}"${it.reserve <= 0 ? ' disabled' : ''}>-5</button>
                <button class="int-wh-btn" type="button" data-wh-res-delta="5" data-wh-key="${it.key}">+5</button>
                <button class="int-wh-prio${it.priority ? ' active' : ''}" type="button" data-wh-prio="${it.key}">${it.priority ? '⭐ Prioritário' : '🏷️ Priorizar'}</button>
              </div>
            </div>
          `).join('')}
        </div>
      `;
      return;
    }

    if (station.kind === 'pallet') {
      const p = station.data;
      const sig = `pallet:${p.stationId}:${p.palletCategory}:${p.tier}:${p.qty}`;
      if (!force && sig === lastWhCardSig) return;
      lastWhCardSig = sig;
      warehouseCard.innerHTML = `
        <div class="int-wh-head">
          <span class="int-wh-title">${p.label} (Carga Nv. ${p.tier}/3 · ${p.qty} un.)</span>
          <button class="int-wh-close" type="button" data-wh-close aria-label="Fechar">✕</button>
        </div>
        <div class="int-wh-pallets">
          ${PALLET_CATEGORIES.map((cat) => {
            const meta = PALLET_CATEGORY_META[cat];
            const isActive = cat === p.palletCategory;
            return `<button class="furn-chip int-wh-chip${isActive ? ' active' : ''}" type="button" data-wh-pallet-slot="${p.palletSlot}" data-wh-pallet-cat="${cat}">${meta.icon} ${meta.label}</button>`;
          }).join('')}
        </div>
      `;
      return;
    }

    const shelves = buildWarehouseShelves(worldRef);
    const itemNames = {};
    let totalQty = 0;
    for (const s of shelves) {
      totalQty += s.total;
      for (const it of s.items) itemNames[it.key] = it.name;
    }
    const reserves = Object.entries(worldRef.resourceReserves || {}).filter(([, v]) => v > 0);
    const prioKey = worldRef.resourcePriority || null;
    const prioLabel = prioKey ? (itemNames[prioKey] || prioKey) : 'Nenhuma';
    const sig = `ledger:${shelves.map((s) => s.total).join(',')}:${reserves.map(([k, v]) => `${k}=${v}`).join(',')}:${prioKey || ''}`;
    if (!force && sig === lastWhCardSig) return;
    lastWhCardSig = sig;
    warehouseCard.innerHTML = `
      <div class="int-wh-head">
        <span class="int-wh-title">📖 Mesa do Zelador — Resumo do Estoque</span>
        <button class="int-wh-close" type="button" data-wh-close aria-label="Fechar">✕</button>
      </div>
      <div class="int-wh-ledger">
        <div class="int-wh-summary-row">
          <span>📦 Total em Estantes: <strong>${totalQty}</strong> un.</span>
          <span>⭐ Prioridade: <strong>${prioLabel}</strong></span>
        </div>
        <div class="int-wh-shelf-pills">
          ${shelves.map((s) => `<span class="int-wh-pill">${s.icon} ${s.total}/${s.cap}</span>`).join('')}
        </div>
        <div class="int-wh-reserves-row">
          🔒 Reservas ativas: ${reserves.length ? reserves.map(([k, v]) => `<span class="int-wh-pill">${itemNames[k] || k}: ${v}</span>`).join(' ') : '<span>Nenhuma</span>'}
        </div>
      </div>
    `;
  }

  function closeWarehouseCard() {
    dismissedStationId = activeStationId;
    selectedStationId = null;
    selectedLastDist = Infinity;
    renderWarehouseCard(null);
    syncBackNavigation();
  }

  warehouseCard?.addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-wh-close]');
    if (closeBtn) {
      closeWarehouseCard();
      return;
    }
    if (!worldRef || layout?.kind !== 'warehouse') return;

    const targetId = selectedStationId || activeStationId;
    const resBtn = e.target.closest('[data-wh-res-delta]');
    if (resBtn) {
      const key = resBtn.dataset.whKey;
      const delta = Number(resBtn.dataset.whResDelta) || 0;
      const cur = Math.floor(worldRef.resourceReserves?.[key] || 0);
      setResourceReserve(worldRef, key, Math.max(0, cur + delta));
      refreshLayout();
      const st = getWarehouseStations().find((x) => x.stationId === targetId);
      renderWarehouseCard(st, true);
      onMutate?.();
      return;
    }

    const prioBtn = e.target.closest('[data-wh-prio]');
    if (prioBtn) {
      const key = prioBtn.dataset.whPrio;
      setResourcePriority(worldRef, key);
      refreshLayout();
      const st = getWarehouseStations().find((x) => x.stationId === targetId);
      renderWarehouseCard(st, true);
      onMutate?.();
      return;
    }

    const palletBtn = e.target.closest('[data-wh-pallet-cat]');
    if (palletBtn) {
      const slot = Number(palletBtn.dataset.whPalletSlot);
      const cat = palletBtn.dataset.whPalletCat;
      setWarehousePalletCategory(worldRef, slot, cat);
      refreshLayout();
      const st = getWarehouseStations().find((x) => x.stationId === targetId);
      renderWarehouseCard(st, true);
      onMutate?.();
    }
  });

  function isBlocked(nx, ny) {
    if (!layout) return true;
    const r = 0.28;
    if (nx - r < 0.1 || ny - r < 0.98 || nx + r > layout.width - 0.1 || ny + r > layout.height - 0.05) {
      return true;
    }
    const solids = [...(layout.props || []).filter((p) => !p.walkable), ...(layout.shelves || [])];
    for (let i = 0; i < solids.length; i++) {
      const s = solids[i];
      if (nx + r > s.x + 0.08 && nx - r < s.x + s.w - 0.08 && ny + r > s.y + 0.12 && ny - r < s.y + s.h - 0.05) {
        return true;
      }
    }
    return false;
  }

  function enter(world, idx) {
    const nextLayout = buildInteriorLayout(world, idx);
    if (!nextLayout) return false;
    worldRef = world;
    currentIdx = idx;
    layout = nextLayout;
    furnishMode = false;
    hoverTile = null;
    selectedStationId = null;
    selectedLastDist = Infinity;
    dismissedStationId = null;
    activeStationId = null;
    lastWhCardSig = '';
    warehouseCard?.classList.add('hidden');
    if (warehouseCard) warehouseCard.innerHTML = '';
    furnishBtn?.classList.remove('active');
    furnishBar?.classList.add('hidden');
    player = { x: layout.spawn.x, y: layout.spawn.y, facingAng: Math.PI, walkPhase: 0, isWalking: false };
    cam = { x: layout.width * 0.5, y: layout.height * 0.52 };
    walkTarget = null;
    leftDoorOnce = false;
    keys.clear();
    refreshLayout();
    active = true;
    wrap.classList.remove('hidden');
    resize();
    syncBackNavigation();
    return true;
  }

  function exit() {
    if (!active) return;
    active = false;
    layout = null;
    walkTarget = null;
    hoverTile = null;
    selectedStationId = null;
    selectedLastDist = Infinity;
    dismissedStationId = null;
    activeStationId = null;
    lastWhCardSig = '';
    warehouseCard?.classList.add('hidden');
    if (warehouseCard) warehouseCard.innerHTML = '';
    keys.clear();
    wrap.classList.add('hidden');
    syncBackNavigation();
    onExit?.();
  }

  function resize() {
    if (!active) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(320, Math.floor((rect.width || wrap.clientWidth || 720) * dpr));
    canvas.height = Math.max(240, Math.floor((rect.height || 460) * dpr));
  }

  function setKey(code, pressed) {
    if (!active) return false;
    if (pressed) keys.add(code);
    else keys.delete(code);
    if (pressed && code === 'KeyF') {
      const distDoor = Math.hypot(player.x - (layout.door.x + 0.5), player.y - (layout.door.y + 0.5));
      if (distDoor <= 1.6) {
        exit();
        return true;
      }
      if (layout.kind === 'house' && layout.isPlayerHouse) {
        const nearBed = (layout.props || []).some((p) => p.isBed && Math.hypot(player.x - (p.x + p.w * 0.5), player.y - (p.y + p.h * 0.5)) <= 1.6);
        if (nearBed) {
          const tod = worldRef?.timeOfDay ?? 12;
          if (tod >= 18 || tod < 6) onSleep?.();
          else hintEl.textContent = '☀️ Só é possível dormir durante a noite (após 15h).';
          return true;
        }
      }
    }
    return false;
  }

  // Escala close-up fixa em pixel-art: ~24–28px low-res equivalentes com zoom nítido e pan suave
  function getViewMetrics() {
    const cw = Math.max(320, canvas.width);
    const ch = Math.max(240, canvas.height);
    const targetLowH = 192;
    const scale = Math.max(2, Math.floor(ch / targetLowH));
    const lowW = Math.ceil(cw / scale);
    const lowH = Math.ceil(ch / scale);
    const footX = lowW * 0.5;
    const footY = lowH * 0.56;
    return { cw, ch, scale, lowW, lowH, footX, footY };
  }

  function worldToLow(gx, gy, gz, m) {
    const dx = (gx - cam.x) * TILE_VOX;
    const dy = (gy - cam.y) * TILE_VOX;
    return {
      x: m.footX + (dx * COS_A - dy * SIN_A),
      y: m.footY + (dx * SIN_A + dy * COS_A) * SQUASH - gz * TILE_VOX
    };
  }

  function screenToIso(sx, sy, m) {
    const lx = sx / m.scale;
    const ly = sy / m.scale;
    const rx = (lx - m.footX) / TILE_VOX;
    const ry = (ly - m.footY) / (TILE_VOX * SQUASH);
    const gx = cam.x + (rx * COS_A + ry * SIN_A);
    const gy = cam.y + (ry * COS_A - rx * SIN_A);
    return { gx, gy };
  }

  function pointerToIso(e) {
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / Math.max(1, rect.width);
    const sx = (e.clientX - rect.left) * dpr;
    const sy = (e.clientY - rect.top) * dpr;
    const m = getViewMetrics();
    return screenToIso(sx, sy, m);
  }

  function checkPlacementAt(tx, ty) {
    if (!layout || !worldRef) return { ok: false, w: 1, h: 1 };
    if (selectedFurnKind === '__remove') {
      return { ok: true, w: 1, h: 1, isRemove: true };
    }
    const catalog = getCatalogForInterior(layout.kind, layout.profKey, worldRef);
    const spec = catalog.find((it) => it.id === selectedFurnKind);
    const sw = spec?.w || 1, sh = spec?.h || 1;
    if (layout.kind === 'house') {
      const c = canPlaceFurniture(worldRef, currentIdx, selectedFurnKind, tx, ty, layout.width, layout.height);
      return { ok: c.ok, reason: c.reason, w: sw, h: sh };
    }
    const fixedBoxes = [
      ...(layout.props || []).filter((p) => p.fixed),
      ...(layout.shelves || [])
    ];
    const c = canPlaceShopFurniture(worldRef, currentIdx, layout.profKey, selectedFurnKind, tx, ty, layout.width, layout.height, fixedBoxes);
    return { ok: c.ok, reason: c.reason, w: sw, h: sh };
  }

  canvas.addEventListener('pointermove', (e) => {
    if (!active || !layout) return;
    const { gx, gy } = pointerToIso(e);
    const tx = Math.floor(gx), ty = Math.floor(gy);
    if (tx >= 0 && tx < layout.width && ty >= 1 && ty < layout.height) {
      hoverTile = { x: tx, y: ty };
    } else {
      hoverTile = null;
    }
  });

  canvas.addEventListener('pointerleave', () => {
    hoverTile = null;
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (!active || !layout) return;
    const { gx, gy } = pointerToIso(e);

    if (furnishMode && isEditableInterior() && worldRef) {
      const tx = Math.floor(gx), ty = Math.floor(gy);
      let res;
      if (layout.kind === 'house') {
        res = selectedFurnKind === '__remove'
          ? removeHouseFurniture(worldRef, currentIdx, tx, ty)
          : placeHouseFurniture(worldRef, currentIdx, selectedFurnKind, tx, ty, layout.width, layout.height);
      } else {
        const fixedBoxes = [
          ...(layout.props || []).filter((p) => p.fixed),
          ...(layout.shelves || [])
        ];
        res = selectedFurnKind === '__remove'
          ? removeShopFurniture(worldRef, currentIdx, layout.profKey, tx, ty)
          : placeShopFurniture(worldRef, currentIdx, layout.profKey, selectedFurnKind, tx, ty, layout.width, layout.height, fixedBoxes);
      }
      hintEl.textContent = res.message || res.reason || '';
      if (res.ok) {
        refreshLayout();
        onMutate?.();
      }
      return;
    }
    if (!furnishMode && layout.kind === 'warehouse') {
      const hit = findWarehouseStationAt(gx, gy);
      if (hit) {
        selectedStationId = hit.stationId;
        selectedLastDist = getStationCenterDist(player.x, player.y, hit.data);
        dismissedStationId = null;
        renderWarehouseCard(hit, true);
        return;
      }
    }
    if (gx >= 0 && gx <= layout.width && gy >= 0.85 && gy <= layout.height) {
      walkTarget = { x: gx, y: gy };
    }
  });

  function shadeHex(hex, delta) {
    if (!hex || hex[0] !== '#' || hex.length < 7) return hex || '#888888';
    const clamp = (v) => Math.max(0, Math.min(255, v | 0));
    const r = clamp(parseInt(hex.slice(1, 3), 16) + delta);
    const g = clamp(parseInt(hex.slice(3, 5), 16) + delta);
    const b = clamp(parseInt(hex.slice(5, 7), 16) + delta);
    return `rgb(${r},${g},${b})`;
  }

  // Bloco 3D isométrico para relevo rústico nas paredes internas
  function drawWallBlock(x0, x1, y0, y1, z0, z1, colTop, colFront, colSide, m) {
    // Topo
    drawLowQuad(
      worldToLow(x0, y0, z1, m), worldToLow(x1, y0, z1, m),
      worldToLow(x1, y1, z1, m), worldToLow(x0, y1, z1, m),
      colTop
    );
    // Face frontal (+y)
    drawLowQuad(
      worldToLow(x0, y1, z1, m), worldToLow(x1, y1, z1, m),
      worldToLow(x1, y1, z0, m), worldToLow(x0, y1, z0, m),
      colFront
    );
    // Face lateral (+x)
    drawLowQuad(
      worldToLow(x1, y0, z1, m), worldToLow(x1, y1, z1, m),
      worldToLow(x1, y1, z0, m), worldToLow(x1, y0, z0, m),
      colSide
    );
  }

  function drawWallRelief(W, H, wallH, t, windows, m) {
    const style = t.wallStyle || 'rough_wood';
    const rough = t.wallRoughness ?? 0.5;
    const nyWall = 0.96;
    const hCell = (a, b, s) => (((a * 374761393 + b * 668265263 + s * 2147483647) >>> 0) % 100) / 100;
    const hitsWin = (x0, x1, z0, z1) => windows.some((w) => x1 > w.x0 - 0.12 && x0 < w.x1 + 0.12 && z1 > 0.68 && z0 < 1.54);

    if (style === 'smooth_stone' || rough <= 0.05) {
      // Parede lisa de pedra aparelhada: apenas rejuntes sutis
      lowCtx.strokeStyle = 'rgba(42, 36, 30, 0.16)';
      lowCtx.lineWidth = 1;
      for (const hz of [0.65, 1.15, 1.65]) {
        const a = worldToLow(0, nyWall, hz, m), b = worldToLow(W, nyWall, hz, m);
        lowCtx.beginPath(); lowCtx.moveTo(a.x, a.y); lowCtx.lineTo(b.x, b.y); lowCtx.stroke();
        const c = worldToLow(0, H, hz, m);
        lowCtx.beginPath(); lowCtx.moveTo(a.x, a.y); lowCtx.lineTo(c.x, c.y); lowCtx.stroke();
      }
      return;
    }

    const colHiN = shadeHex(t.wall, 20), colMidN = shadeHex(t.wall, -10), colSideN = shadeHex(t.wall, -34);
    const colHiW = shadeHex(t.wallDark, 18), colMidW = shadeHex(t.wallDark, -12), colSideW = shadeHex(t.wallDark, -28);
    const colRecess = 'rgba(26, 15, 9, 0.36)';

    if (style === 'adobe') {
      // Casa Nv.3 (Adobe) & Padaria: blocos de barro irregulares em fiadas alternadas
      const scaleD = rough <= 0.4 ? 0.65 : 1.0;
      const aHiN = shadeHex(t.wall, 16), aMidN = shadeHex(t.wall, -12), aSideN = shadeHex(t.wall, -30);
      const aHiW = shadeHex(t.wallDark, 16), aMidW = shadeHex(t.wallDark, -12), aSideW = shadeHex(t.wallDark, -30);
      const adobeMortar = 'rgba(82, 52, 30, 0.30)';
      const rows = 6;
      const stepZ = (wallH - 0.30) / rows;
      for (let r = 0; r < rows; r++) {
        const z0 = 0.27 + r * stepZ;
        const z1 = z0 + stepZ - 0.03;
        const stag = (r & 1) ? 0.24 : 0;
        for (let bx = stag; bx < W; bx += 0.5) {
          const x0 = Math.max(0, bx);
          const x1 = Math.min(W, bx + 0.48);
          if (x1 - x0 < 0.18 || hitsWin(x0, x1, z0, z1)) continue;
          const v = hCell(Math.round(bx * 2), r, 11);
          if (v < 0.22) {
            drawLowQuad(
              worldToLow(x0, nyWall, z1, m), worldToLow(x1, nyWall, z1, m),
              worldToLow(x1, nyWall, z0, m), worldToLow(x0, nyWall, z0, m),
              adobeMortar
            );
          } else if (v > 0.44) {
            const d = (v > 0.78 ? 0.15 : 0.09) * scaleD;
            drawWallBlock(x0, x1, nyWall, nyWall + d, z0, z1, aHiN, v > 0.78 ? aHiN : aMidN, aSideN, m);
          }
        }
        for (let by = 1 + stag; by < H; by += 0.5) {
          const y0 = Math.max(1, by);
          const y1 = Math.min(H, by + 0.48);
          if (y1 - y0 < 0.18) continue;
          const v = hCell(r, Math.round(by * 2), 23);
          if (v < 0.22) {
            drawLowQuad(
              worldToLow(0, y0, z1, m), worldToLow(0, y1, z1, m),
              worldToLow(0, y1, z0, m), worldToLow(0, y0, z0, m),
              adobeMortar
            );
          } else if (v > 0.44) {
            const d = (v > 0.78 ? 0.15 : 0.09) * scaleD;
            drawWallBlock(0, d, y0, y1, z0, z1, aHiW, aSideW, aMidW, m);
          }
        }
      }
      if (rough > 0.4) {
        for (let tx = 0.2; tx < W - 0.3; tx += 0.75) {
          if (hitsWin(tx, tx + 0.35, wallH - 0.2, wallH + 0.1)) continue;
          if (hCell(Math.round(tx * 4), 9, 31) > 0.42) {
            drawWallBlock(tx, tx + 0.34, nyWall - 0.08, nyWall + 0.12, wallH - 0.04, wallH + 0.12, shadeHex(t.trim, 16), t.trim, shadeHex(t.trim, -14), m);
          }
        }
        drawWallBlock(0, 0.24, nyWall - 0.06, nyWall + 0.20, 0.0, wallH + 0.10, shadeHex(t.trim, 14), t.trim, shadeHex(t.trim, -16), m);
      }
      return;
    }

    if (style === 'rustic_straw') {
      // Casa Nv.1 & Nv.2: feixes verticais trançados de palha/junco dourada (zero blocos/tijolos)
      const strawCols = ['#DEC06B', '#C79B46', '#9E7630'];
      const strawWest = ['#C4A154', '#AA8238', '#866224'];
      const reedGap = 'rgba(58, 38, 16, 0.32)';

      // Feixes verticais na parede norte (x = 0..W)
      for (let rx = 0, i = 0; rx < W - 0.05; rx += 0.25, i++) {
        const x1 = Math.min(W, rx + 0.22);
        const h1 = hCell(i, 3, 41);
        const zTop = wallH - 0.04 - (h1 < 0.25 ? 0.10 : 0);
        if (!hitsWin(rx, x1, 0.28, zTop)) {
          if (h1 < 0.20) {
            drawLowQuad(
              worldToLow(rx, nyWall, zTop, m), worldToLow(rx + 0.10, nyWall, zTop, m),
              worldToLow(rx + 0.10, nyWall, 0.26, m), worldToLow(rx, nyWall, 0.26, m),
              reedGap
            );
          } else {
            const d = 0.04 + hCell(i, 7, 43) * 0.09;
            const cFront = strawCols[i % 3];
            const cTop = '#E8CE7E';
            const cSide = strawCols[Math.min(2, (i % 3) + 1)];
            const segMid = 0.92 + (h1 - 0.5) * 0.35;
            if (!hitsWin(rx, x1, 0.26, segMid)) {
              drawWallBlock(rx, x1, nyWall, nyWall + d, 0.26, segMid, cTop, cFront, cSide, m);
            }
            const d2 = 0.04 + hCell(i, 11, 47) * 0.09;
            if (!hitsWin(rx, x1, segMid + 0.03, zTop)) {
              drawWallBlock(rx, x1, nyWall, nyWall + d2, segMid + 0.03, zTop, cTop, strawCols[(i + 1) % 3], cSide, m);
            }
          }
        }
        // Tufos desgrenhados de palha no topo
        if (!hitsWin(rx, x1, wallH - 0.08, wallH + 0.14) && hCell(i, 19, 53) > 0.30) {
          const tTop = wallH + 0.04 + hCell(i, 23, 59) * 0.10;
          drawWallBlock(rx, rx + 0.20, nyWall - 0.04, nyWall + 0.11, wallH - 0.08, tTop, '#E8CE7E', strawCols[i % 2], strawCols[2], m);
        }
      }

      // Feixes verticais na parede oeste (y = 1..H)
      for (let ry = 1, j = 0; ry < H - 0.05; ry += 0.25, j++) {
        const y1 = Math.min(H, ry + 0.22);
        const h1 = hCell(5, j, 61);
        const zTop = wallH - 0.04 - (h1 < 0.25 ? 0.10 : 0);
        if (h1 < 0.20) {
          drawLowQuad(
            worldToLow(0, ry, zTop, m), worldToLow(0, ry + 0.10, zTop, m),
            worldToLow(0, ry + 0.10, 0.26, m), worldToLow(0, ry, 0.26, m),
            reedGap
          );
        } else {
          const d = 0.04 + hCell(9, j, 67) * 0.09;
          const segMid = 0.94 + (h1 - 0.5) * 0.35;
          drawWallBlock(0, d, ry, y1, 0.26, segMid, '#D1AF60', strawWest[2], strawWest[j % 3], m);
          const d2 = 0.04 + hCell(13, j, 71) * 0.09;
          drawWallBlock(0, d2, ry, y1, segMid + 0.03, zTop, '#D1AF60', strawWest[2], strawWest[(j + 1) % 3], m);
        }
        if (hCell(17, j, 73) > 0.32) {
          const tTop = wallH + 0.04 + hCell(21, j, 79) * 0.10;
          drawWallBlock(-0.04, 0.11, ry, ry + 0.20, wallH - 0.08, tTop, '#D1AF60', strawWest[2], strawWest[j % 2], m);
        }
      }

      // Ripas horizontais de amarração da palha (cipó / bambu)
      for (const lz of [0.78, 1.52]) {
        for (let sx = 0; sx < W; sx += 0.45) {
          const x1 = Math.min(W, sx + 0.45);
          if (hitsWin(sx, x1, lz, lz + 0.08)) continue;
          drawWallBlock(sx, x1, nyWall, nyWall + 0.08, lz, lz + 0.08, shadeHex(t.trim, 14), t.trim, shadeHex(t.trim, -14), m);
        }
        drawWallBlock(0, 0.08, 1, H, lz, lz + 0.08, shadeHex(t.trim, 10), shadeHex(t.trim, -14), t.trim, m);
      }

      // Estacas verticais grossas de madeira nos cantos e a cada 3 tiles
      drawWallBlock(0, 0.20, nyWall - 0.04, nyWall + 0.18, 0.0, wallH + 0.06, shadeHex(t.trim, 16), t.trim, shadeHex(t.trim, -16), m);
      for (let vx = 3; vx < W; vx += 3) {
        drawWallBlock(vx - 0.08, vx + 0.10, nyWall, nyWall + 0.14, 0.0, wallH + 0.04, shadeHex(t.trim, 14), t.trim, shadeHex(t.trim, -14), m);
      }
      for (let vy = 3; vy < H; vy += 3) {
        drawWallBlock(0, 0.14, vy - 0.08, vy + 0.10, 0.0, wallH + 0.04, shadeHex(t.trim, 12), shadeHex(t.trim, -14), t.trim, m);
      }
      return;
    }

    // barn_wood (Celeiro): ripas verticais com leve relevo + vigas fortes
    for (let bx = 0; bx < W; bx += 0.5) {
      if (hitsWin(bx, bx + 0.48, 0.3, wallH - 0.1)) continue;
      if (hCell(Math.round(bx * 2), 1, 71) > 0.52) {
        drawWallBlock(bx, bx + 0.44, nyWall, nyWall + 0.05, 0.26, wallH - 0.04, colHiN, colMidN, colSideN, m);
      }
    }
    for (let by = 1; by < H; by += 0.5) {
      if (hCell(1, Math.round(by * 2), 73) > 0.52) {
        drawWallBlock(0, 0.05, by, by + 0.44, 0.26, wallH - 0.04, colHiW, colSideW, colMidW, m);
      }
    }
    // Vigas estruturais do celeiro
    for (let vx = 3; vx < W; vx += 3) {
      drawWallBlock(vx - 0.1, vx + 0.12, nyWall, nyWall + 0.10, 0.0, wallH, shadeHex(t.trim, 12), t.trim, shadeHex(t.trim, -12), m);
    }
  }

  function drawLowQuad(p0, p1, p2, p3, fill, stroke = null) {
    lowCtx.beginPath();
    lowCtx.moveTo(p0.x, p0.y);
    lowCtx.lineTo(p1.x, p1.y);
    lowCtx.lineTo(p2.x, p2.y);
    lowCtx.lineTo(p3.x, p3.y);
    lowCtx.closePath();
    lowCtx.fillStyle = fill;
    lowCtx.fill();
    if (stroke) {
      lowCtx.strokeStyle = stroke;
      lowCtx.lineWidth = 1;
      lowCtx.stroke();
    }
  }

  function pickChibiFrame(baseModel, isWalking, phase) {
    if (!baseModel || !Array.isArray(baseModel.walkFrames) || baseModel.walkFrames.length < 3 || !isWalking) {
      return { model: baseModel, bobVox: 0 };
    }
    const s = Math.sin(phase || 0);
    if (s > 0.30) return { model: baseModel.walkFrames[1], bobVox: 0.7 };
    if (s < -0.30) return { model: baseModel.walkFrames[2], bobVox: 0.7 };
    return { model: baseModel.walkFrames[0], bobVox: 0 };
  }

  // Renderiza um modelo voxel slice-sheet com contorno #3B2219 em torno de (gx, gy, gz)
  function drawVoxelEntity(model, gx, gy, gz, angle, scaleMul, m) {
    if (!model || !model.sheet || !model.count) return;
    const screenPos = worldToLow(gx, gy, gz, m);
    const ew = entCanvas.width;
    const eh = entCanvas.height;
    const cx = ew * 0.5;
    const cy = eh - 14;

    entCtx.clearRect(0, 0, ew, eh);
    entCtx.imageSmoothingEnabled = false;
    const ox = model.w * 0.5;
    const oy = model.h * 0.5;
    const finalAngle = ROT_ANGLE + angle;

    for (let z = 0; z < model.count; z++) {
      entCtx.save();
      entCtx.translate(cx, cy - z * scaleMul);
      entCtx.scale(scaleMul, SQUASH * scaleMul);
      entCtx.rotate(finalAngle);
      entCtx.drawImage(model.sheet, z * model.w, 0, model.w, model.h, -ox, -oy, model.w, model.h);
      entCtx.restore();
    }

    silCtx.globalCompositeOperation = 'source-over';
    silCtx.clearRect(0, 0, ew, eh);
    silCtx.drawImage(entCanvas, 0, 0);
    silCtx.globalCompositeOperation = 'source-in';
    silCtx.fillStyle = '#3B2219';
    silCtx.fillRect(0, 0, ew, eh);
    silCtx.globalCompositeOperation = 'source-over';

    const dx = Math.round(screenPos.x - cx);
    const dy = Math.round(screenPos.y - cy);
    lowCtx.drawImage(silCanvas, dx - 1, dy);
    lowCtx.drawImage(silCanvas, dx + 1, dy);
    lowCtx.drawImage(silCanvas, dx, dy - 1);
    lowCtx.drawImage(silCanvas, dx, dy + 1);
    lowCtx.drawImage(entCanvas, dx, dy);
  }

  function drawFloorTile(x, y, style, theme, m) {
    const p0 = worldToLow(x, y, 0, m);
    const p1 = worldToLow(x + 1, y, 0, m);
    const p2 = worldToLow(x + 1, y + 1, 0, m);
    const p3 = worldToLow(x, y + 1, 0, m);
    const hash = ((x * 73856093) ^ (y * 19349663)) >>> 0;

    if (style === 'plank' || style === 'barn') {
      // Tábuas corridas sem xadrez (alternância suave por faixa y + detalhe de prancha)
      const col = (y % 2 === 0) ? theme.floorA : theme.floorB;
      drawLowQuad(p0, p1, p2, p3, col, 'rgba(42, 22, 10, 0.14)');
      // Veio longitudinal de tábua
      const midA = worldToLow(x, y + 0.5, 0, m);
      const midB = worldToLow(x + 1, y + 0.5, 0, m);
      lowCtx.strokeStyle = 'rgba(42, 22, 10, 0.16)';
      lowCtx.lineWidth = 1;
      lowCtx.beginPath();
      lowCtx.moveTo(midA.x, midA.y);
      lowCtx.lineTo(midB.x, midB.y);
      lowCtx.stroke();
    } else if (style === 'straw') {
      const col = (hash % 3 === 0) ? theme.floorB : theme.floorA;
      drawLowQuad(p0, p1, p2, p3, col, 'rgba(92, 68, 36, 0.14)');
      if ((hash & 3) === 0) {
        const c = worldToLow(x + 0.35, y + 0.5, 0, m);
        lowCtx.fillStyle = 'rgba(240, 200, 110, 0.25)';
        lowCtx.fillRect(Math.round(c.x), Math.round(c.y), 4, 1);
      }
    } else if (style === 'adobe') {
      const col = ((x + y * 2) % 3 === 0) ? theme.floorB : theme.floorA;
      drawLowQuad(p0, p1, p2, p3, col, 'rgba(110, 72, 42, 0.15)');
    } else {
      // Pedra / Lajotas suaves sem alto contraste
      const col = (hash % 4 === 0) ? theme.floorB : theme.floorA;
      drawLowQuad(p0, p1, p2, p3, col, 'rgba(45, 40, 36, 0.18)');
    }
  }

  function updateAndRender(dt, nowMs) {
    if (!active || !layout) return;

    if (layout.kind === 'warehouse' && worldRef) {
      const fresh = buildWarehouseShelves(worldRef);
      for (let i = 0; i < layout.shelves.length && i < fresh.length; i++) {
        layout.shelves[i].items = fresh[i].items;
        layout.shelves[i].total = fresh[i].total;
        layout.shelves[i].fillRatio = fresh[i].fillRatio;
      }
      for (const p of layout.props || []) {
        if (p.palletSlot !== undefined) {
          p.qty = Math.floor(worldRef[p.stockKey] || 0);
          p.tier = p.qty >= 30 ? 3 : (p.qty >= 15 ? 2 : (p.qty > 0 ? 1 : 0));
          p.fillRatio = Math.max(0, Math.min(1, p.qty / 35));
        } else if (p.stockKey) {
          const cap = p.stockKey === 'tools' ? 15 : (p.stockKey === 'seeds' ? 25 : 30);
          p.fillRatio = Math.max(0, Math.min(1, (worldRef[p.stockKey] || 0) / cap));
        }
      }
    }

    // Movimento do jogador em coordenadas de sala (direção alinhada ao isométrico 45°)
    let sx = 0, sy = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) { sx -= 1; sy -= 1; }
    if (keys.has('KeyS') || keys.has('ArrowDown')) { sx += 1; sy += 1; }
    if (keys.has('KeyA') || keys.has('ArrowLeft')) { sx -= 1; sy += 1; }
    if (keys.has('KeyD') || keys.has('ArrowRight')) { sx += 1; sy -= 1; }

    if (sx !== 0 || sy !== 0) {
      walkTarget = null;
    } else if (walkTarget) {
      const tx = walkTarget.x - player.x;
      const ty = walkTarget.y - player.y;
      const d = Math.hypot(tx, ty);
      if (d <= 0.14) walkTarget = null;
      else { sx = tx / d; sy = ty / d; }
    }

    const moving = sx !== 0 || sy !== 0;
    player.isWalking = moving;
    if (moving) {
      const len = Math.hypot(sx, sy);
      const speed = 1.75; // metade de 3,5: mesmo ritmo contemplativo do mapa externo
      const nx = sx / len, ny = sy / len;
      const vx = nx * speed * dt;
      const vy = ny * speed * dt;
      if (!isBlocked(player.x + vx, player.y)) player.x += vx;
      if (!isBlocked(player.x, player.y + vy)) player.y += vy;
      player.walkPhase += dt * 5.5; // cadência proporcional à velocidade cortada pela metade
      const targetAng = Math.atan2(ny, nx) - Math.PI * 0.5;
      let da = targetAng - player.facingAng;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      player.facingAng += da * Math.min(1, dt * 12);
    } else {
      player.walkPhase = 0;
    }

    // Câmera com pan suave seguindo o jogador
    const m = getViewMetrics();
    const roomFits = (layout.width + layout.height) * 12 < Math.min(m.lowW, m.lowH * 1.4);
    const goalCamX = roomFits ? layout.width * 0.5 : (player.x * 0.72 + layout.width * 0.5 * 0.28);
    const goalCamY = roomFits ? layout.height * 0.52 : (player.y * 0.72 + layout.height * 0.52 * 0.28);
    const camLerp = Math.min(1, dt * 7);
    cam.x += (goalCamX - cam.x) * camLerp;
    cam.y += (goalCamY - cam.y) * camLerp;

    const distDoor = Math.hypot(player.x - (layout.door.x + 0.5), player.y - (layout.door.y + 0.65));
    if (distDoor > 1.05) leftDoorOnce = true;
    if (leftDoorOnce && distDoor <= 0.45) {
      exit();
      return;
    }

    let activeStation = null;
    if (layout.kind === 'warehouse') {
      const stations = getWarehouseStations();
      if (selectedStationId) {
        const sel = stations.find((st) => st.stationId === selectedStationId) || null;
        if (!sel) {
          selectedStationId = null;
        } else {
          const d = getStationCenterDist(player.x, player.y, sel.data);
          if (d < selectedLastDist) selectedLastDist = d;
          else if (moving && d > 3.5 && d > selectedLastDist + 0.5) selectedStationId = null;
          if (selectedStationId) activeStation = sel;
        }
      }
      if (!activeStation) {
        const nearby = findNearbyWarehouseStation();
        if (dismissedStationId && (!nearby || nearby.stationId !== dismissedStationId)) {
          dismissedStationId = null;
        }
        if (nearby && nearby.stationId !== dismissedStationId) {
          activeStation = nearby;
        }
      }
      renderWarehouseCard(activeStation, false);
    } else {
      renderWarehouseCard(null);
    }

    let nearLabel = '';
    for (const s of layout.shelves || []) {
      const scx = s.x + s.w * 0.5, scy = s.y + s.h * 0.5;
      if (Math.hypot(player.x - scx, player.y - scy) <= 1.65) {
        nearLabel = `${s.icon} ${s.label} — ${s.items.map((it) => `${it.name}: ${it.qty}`).join(' · ')}`;
        break;
      }
    }
    if (!nearLabel) {
      for (const p of layout.props || []) {
        const pcx = p.x + p.w * 0.5, pcy = p.y + p.h * 0.5;
        if (Math.hypot(player.x - pcx, player.y - pcy) <= 1.45) {
          nearLabel = p.label + (p.isBed && layout.isPlayerHouse ? ' (aperte E para dormir)' : '');
          break;
        }
      }
    }
    if (!nearLabel && distDoor <= 1.3) nearLabel = '🚪 Saída para o Vale (aperte E ou pise no tapete)';
    if (furnishMode && hoverTile) {
      const chk = checkPlacementAt(hoverTile.x, hoverTile.y);
      hintEl.textContent = chk.isRemove
        ? `🗑️ Clique em (${hoverTile.x}, ${hoverTile.y}) para remover item`
        : (chk.ok ? `✅ Clique em (${hoverTile.x}, ${hoverTile.y}) para colocar` : `⛔ ${chk.reason}`);
    } else if (!furnishMode) {
      hintEl.textContent = nearLabel || 'WASD / Setas ou clique no chão para andar · Caminhe até a porta ou aperte E para sair';
    }

    // Resize low-res buffer se necessário
    if (lowCanvas.width !== m.lowW || lowCanvas.height !== m.lowH) {
      lowCanvas.width = m.lowW;
      lowCanvas.height = m.lowH;
    }

    // Fundo ambiente quente
    lowCtx.imageSmoothingEnabled = false;
    const bgGrad = lowCtx.createRadialGradient(m.footX, m.footY, 12, m.footX, m.footY, Math.max(m.lowW, m.lowH) * 0.65);
    bgGrad.addColorStop(0, '#271D15');
    bgGrad.addColorStop(1, '#120D09');
    lowCtx.fillStyle = bgGrad;
    lowCtx.fillRect(0, 0, m.lowW, m.lowH);

    const t = layout.theme;
    const W = layout.width;
    const H = layout.height;
    const wallH = 2.15;
    const baseDepth = 0.36;
    const nyWall = 0.96;

    // 1) Base espessa de maquete sob o piso (cutaway 3D)
    drawLowQuad(
      worldToLow(0, H, 0, m), worldToLow(W, H, 0, m),
      worldToLow(W, H, -baseDepth, m), worldToLow(0, H, -baseDepth, m),
      t.baseboard || '#4A3828', '#221510'
    );
    drawLowQuad(
      worldToLow(W, nyWall, 0, m), worldToLow(W, H, 0, m),
      worldToLow(W, H, -baseDepth, m), worldToLow(W, nyWall, -baseDepth, m),
      '#3B281B', '#221510'
    );

    // 2) Paredes em L (com espessura no topo e rodapé)
    // Parede traseira esquerda (y = nyWall, x = 0..W)
    drawLowQuad(
      worldToLow(0, nyWall, wallH, m), worldToLow(W, nyWall, wallH, m),
      worldToLow(W, nyWall, 0, m), worldToLow(0, nyWall, 0, m),
      t.wall, '#2A1B12'
    );
    drawLowQuad(
      worldToLow(0, nyWall, 0.25, m), worldToLow(W, nyWall, 0.25, m),
      worldToLow(W, nyWall, 0, m), worldToLow(0, nyWall, 0, m),
      t.baseboard || t.trim
    );
    // Moldura superior parede y=nyWall
    drawLowQuad(
      worldToLow(0, 0.72, wallH, m), worldToLow(W, 0.72, wallH, m),
      worldToLow(W, nyWall, wallH, m), worldToLow(0, nyWall, wallH, m),
      t.trim, '#2A1B12'
    );

    // Parede traseira direita (x = 0, y = nyWall..H)
    drawLowQuad(
      worldToLow(0, nyWall, wallH, m), worldToLow(0, H, wallH, m),
      worldToLow(0, H, 0, m), worldToLow(0, nyWall, 0, m),
      t.wallDark, '#2A1B12'
    );
    drawLowQuad(
      worldToLow(0, nyWall, 0.25, m), worldToLow(0, H, 0.25, m),
      worldToLow(0, H, 0, m), worldToLow(0, nyWall, 0, m),
      t.baseboard || t.trim
    );
    drawLowQuad(
      worldToLow(-0.22, 0.72, wallH, m), worldToLow(0, 0.72, wallH, m),
      worldToLow(0, H, wallH, m), worldToLow(-0.22, H, wallH, m),
      t.trim, '#2A1B12'
    );

    const windows = W >= 14
      ? [{ x0: 3.4, x1: 4.65 }, { x0: 11.4, x1: 12.65 }]
      : [{ x0: Math.max(1.4, Math.floor(W * 0.5) - 0.5), x1: Math.max(1.4, Math.floor(W * 0.5) - 0.5) + 1.25 }];

    // Vigas verticais rústicas e relevo voxel 3D nas paredes
    if (t.wallStyle !== 'smooth_stone' && t.wallStyle !== 'barn_wood') {
      for (let vx = 0; vx <= W; vx += 3) {
        const a = worldToLow(vx, nyWall, wallH, m);
        const b = worldToLow(vx, nyWall, 0, m);
        lowCtx.strokeStyle = t.trim;
        lowCtx.lineWidth = 2;
        lowCtx.beginPath();
        lowCtx.moveTo(a.x, a.y);
        lowCtx.lineTo(b.x, b.y);
        lowCtx.stroke();
      }
    }
    drawWallRelief(W, H, wallH, t, windows, m);

    // Janela(s) embutida(s) na parede de trás (mostrando céu lá fora)
    const tod = worldRef?.timeOfDay ?? 12;
    const isNight = tod >= 18 || tod < 6;
    const skyCol = isNight ? '#1E293B' : ((tod >= 16.5 || tod < 7.5) ? '#FBBF24' : '#7DD3FC');
    for (const win of windows) {
      drawLowQuad(
        worldToLow(win.x0 - 0.08, nyWall, 1.48, m), worldToLow(win.x1 + 0.08, nyWall, 1.48, m),
        worldToLow(win.x1 + 0.08, nyWall, 0.72, m), worldToLow(win.x0 - 0.08, nyWall, 0.72, m),
        t.trim, '#221510'
      );
      drawLowQuad(
        worldToLow(win.x0, nyWall, 1.40, m), worldToLow(win.x1, nyWall, 1.40, m),
        worldToLow(win.x1, nyWall, 0.80, m), worldToLow(win.x0, nyWall, 0.80, m),
        skyCol
      );
      const wMidX = (win.x0 + win.x1) * 0.5;
      lowCtx.strokeStyle = t.trim;
      lowCtx.lineWidth = 1;
      const wTop = worldToLow(wMidX, nyWall, 1.40, m), wBot = worldToLow(wMidX, nyWall, 0.80, m);
      const wL = worldToLow(win.x0, nyWall, 1.10, m), wR = worldToLow(win.x1, nyWall, 1.10, m);
      lowCtx.beginPath();
      lowCtx.moveTo(wTop.x, wTop.y); lowCtx.lineTo(wBot.x, wBot.y);
      lowCtx.moveTo(wL.x, wL.y); lowCtx.lineTo(wR.x, wR.y);
      lowCtx.stroke();
    }

    // 3) Piso texturizado sem xadrez
    const fStyle = t.floorStyle || 'plank';
    for (let y = 1; y < H; y++) {
      for (let x = 0; x < W; x++) {
        drawFloorTile(x, y, fStyle, t, m);
      }
    }

    // Feixe de luz suave vindo das janelas no chão
    if (!isNight) {
      for (const win of windows) {
        drawLowQuad(
          worldToLow(win.x0, 1.0, 0.01, m), worldToLow(win.x1, 1.0, 0.01, m),
          worldToLow(win.x1 + 0.5, 2.75, 0.01, m), worldToLow(win.x0 + 0.5, 2.75, 0.01, m),
          'rgba(254, 240, 175, 0.14)'
        );
      }
    }

    // Tapete acolhedor de saída na porta
    drawLowQuad(
      worldToLow(layout.door.x + 0.12, layout.door.y + 0.28, 0.02, m),
      worldToLow(layout.door.x + 0.88, layout.door.y + 0.28, 0.02, m),
      worldToLow(layout.door.x + 0.88, layout.door.y + 0.92, 0.02, m),
      worldToLow(layout.door.x + 0.12, layout.door.y + 0.92, 0.02, m),
      t.roofAccent || '#CE4F2B', '#3B2219'
    );

    const animFrame = Math.floor(nowMs / 240) & 1;
    const lightSources = [];

    // Tochas fixadas na parede (renderizadas sobre a parede antes das entidades no chão)
    const torchModel = getInteriorPropModel({ kind: 'wall_torch' }, animFrame);
    for (const tc of layout.torches || []) {
      if (tc.wall === 'north') {
        if (torchModel) drawVoxelEntity(torchModel, tc.pos, nyWall + 0.04, (tc.z || 1.38) - 0.45, 0, 1, m);
        lightSources.push({ x: tc.pos, y: 1.15, z: tc.z || 1.38, radius: 34 });
      } else if (tc.wall === 'west') {
        if (torchModel) drawVoxelEntity(torchModel, 0.05, tc.pos, (tc.z || 1.38) - 0.45, -Math.PI * 0.5, 1, m);
        lightSources.push({ x: 0.25, y: tc.pos, z: tc.z || 1.38, radius: 34 });
      }
    }

    // 4) Tapetes walkable no chão
    for (const p of layout.props || []) {
      if (p.kind !== 'rug') continue;
      const rugModel = getInteriorPropModel(p);
      if (rugModel) drawVoxelEntity(rugModel, p.x + p.w * 0.5, p.y + p.h * 0.5, 0, 0, 1, m);
    }

    // Ghost Preview no modo Mobiliar
    if (furnishMode && hoverTile) {
      const chk = checkPlacementAt(hoverTile.x, hoverTile.y);
      const x0 = hoverTile.x + 0.05, y0 = hoverTile.y + 0.05;
      const x1 = hoverTile.x + chk.w - 0.05, y1 = hoverTile.y + chk.h - 0.05;
      drawLowQuad(
        worldToLow(x0, y0, 0.04, m), worldToLow(x1, y0, 0.04, m),
        worldToLow(x1, y1, 0.04, m), worldToLow(x0, y1, 0.04, m),
        chk.ok ? 'rgba(34, 197, 94, 0.38)' : 'rgba(239, 68, 68, 0.42)',
        chk.ok ? '#4ADE80' : '#F87171'
      );
    }

    // Destaque dourado na estação selecionada/próxima do Celeiro
    if (layout.kind === 'warehouse' && activeStation) {
      const b = activeStation.data;
      const pad = 0.08;
      drawLowQuad(
        worldToLow(b.x - pad, b.y - pad, 0.03, m),
        worldToLow(b.x + b.w + pad, b.y - pad, 0.03, m),
        worldToLow(b.x + b.w + pad, b.y + b.h + pad, 0.03, m),
        worldToLow(b.x - pad, b.y + b.h + pad, 0.03, m),
        'rgba(250, 204, 21, 0.22)',
        '#FBBF24'
      );
    }

    // 5) Ordenação por profundidade de móveis, estantes e personagem Chibi
    const drawList = [];

    for (const p of layout.props || []) {
      if (p.kind === 'rug') continue;
      const pcx = p.x + p.w * 0.5;
      const pcy = p.y + p.h * 0.5;
      drawList.push({ kind: 'prop', data: p, cx: pcx, cy: pcy, depth: pcx + pcy });
      if (p.kind === 'hearth' || p.kind === 'lantern' || (p.kind === 'workbench' && (p.prof === 'smith' || p.prof === 'oven' || p.prof === 'kiln'))) {
        lightSources.push({ x: pcx, y: pcy, z: p.kind === 'lantern' ? 0.7 : 0.45, radius: p.kind === 'lantern' ? 32 : 42 });
      }
    }

    for (const s of layout.shelves || []) {
      const scx = s.x + s.w * 0.5;
      const scy = s.y + s.h * 0.5;
      drawList.push({ kind: 'shelf', data: s, cx: scx, cy: scy, depth: scx + scy });
    }

    drawList.push({ kind: 'player', cx: player.x, cy: player.y, depth: player.x + player.y });
    drawList.sort((a, b) => a.depth - b.depth);

    const baseAvatar = (typeof window !== 'undefined' && window.customAvatarModels?.custom_char_chibi) || getFallbackChibiModel();
    const shelfLabels = [];

    for (const item of drawList) {
      if (item.kind === 'player') {
        const sh = worldToLow(player.x, player.y, 0.01, m);
        lowCtx.fillStyle = 'rgba(18, 10, 6, 0.34)';
        lowCtx.beginPath();
        lowCtx.ellipse(sh.x, sh.y, 6, 3.8, 0, 0, Math.PI * 2);
        lowCtx.fill();
        const pick = pickChibiFrame(baseAvatar, player.isWalking, player.walkPhase);
        drawVoxelEntity(pick.model, player.x, player.y, (pick.bobVox / TILE_VOX), player.facingAng, 1, m);
      } else if (item.kind === 'shelf') {
        const s = item.data;
        const drawX = item.cx - (s.x === 0 ? 0.14 : 0);
        const drawY = item.cy - (s.y === 1 ? 0.15 : 0);
        const sh = worldToLow(drawX, drawY, 0.01, m);
        lowCtx.fillStyle = 'rgba(18, 10, 6, 0.28)';
        lowCtx.beginPath();
        lowCtx.ellipse(sh.x, sh.y, 12, 6, 0, 0, Math.PI * 2);
        lowCtx.fill();
        const sModel = getWarehouseShelfModel(s.id, s.fillRatio);
        if (sModel) drawVoxelEntity(sModel, drawX, drawY, 0, 0, 1, m);
        const lblPos = worldToLow(drawX, drawY, 1.65, m);
        shelfLabels.push({ x: lblPos.x, y: lblPos.y, text: `${s.icon} ${s.total}` });
      } else {
        const p = item.data;
        let rot = p.rot || 0;
        if (!p.rot && p.x === 0 && p.y > 1 && p.w === 1 && p.h === 1 && (p.kind === 'armchair' || p.kind === 'chest' || p.kind === 'stool' || p.kind === 'table')) {
          rot = -Math.PI * 0.5;
        }
        let drawX = item.cx;
        let drawY = item.cy;
        if (p.y === 1) {
          drawY -= (p.kind === 'hearth' && p.hearthTier === 3) ? 0.22 : 0.14;
        }
        if (p.x === 0) {
          drawX -= (p.w === 1 ? 0.15 : 0.08);
        }
        const sh = worldToLow(drawX, drawY, 0.01, m);
        const rx = p.w >= 2 ? 12 : 7;
        lowCtx.fillStyle = 'rgba(18, 10, 6, 0.26)';
        lowCtx.beginPath();
        lowCtx.ellipse(sh.x, sh.y, rx, rx * 0.55, 0, 0, Math.PI * 2);
        lowCtx.fill();
        const pModel = getInteriorPropModel(p, animFrame);
        if (pModel) drawVoxelEntity(pModel, drawX, drawY, 0, rot, 1, m);
      }
    }

    // 6) Iluminação quente pulsante (lareiras, forjas e lanternas)
    if (lightSources.length > 0) {
      lowCtx.save();
      lowCtx.globalCompositeOperation = 'lighter';
      const pulse = 0.9 + Math.sin(nowMs * 0.008) * 0.1;
      for (const ls of lightSources) {
        const sp = worldToLow(ls.x, ls.y, ls.z, m);
        const rad = ls.radius * pulse;
        const g = lowCtx.createRadialGradient(sp.x, sp.y, 1, sp.x, sp.y, rad);
        g.addColorStop(0, 'rgba(255, 190, 95, 0.26)');
        g.addColorStop(0.5, 'rgba(249, 115, 22, 0.10)');
        g.addColorStop(1, 'rgba(249, 115, 22, 0)');
        lowCtx.fillStyle = g;
        lowCtx.beginPath();
        lowCtx.arc(sp.x, sp.y, rad, 0, Math.PI * 2);
        lowCtx.fill();
      }
      lowCtx.restore();
    }

    // Upscale nítido para o canvas principal + tags crisp do Celeiro
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, m.cw, m.ch);
    ctx.drawImage(lowCanvas, 0, 0, m.lowW, m.lowH, 0, 0, m.lowW * m.scale, m.lowH * m.scale);

    for (const sl of shelfLabels) {
      const sx = Math.round(sl.x * m.scale);
      const sy = Math.round(sl.y * m.scale);
      ctx.fillStyle = 'rgba(20, 14, 10, 0.88)';
      ctx.fillRect(sx - 24, sy - 11, 48, 16);
      ctx.strokeStyle = 'rgba(232, 192, 125, 0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx - 24, sy - 11, 48, 16);
      ctx.fillStyle = '#FDE68A';
      ctx.font = 'bold 11px "Standard Type Squat", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(sl.text, sx, sy + 1);
    }
  }

  // Voltar do Android: fecha card/barra do interior antes de sair dele.
  registerBackHandler('interior-warehouse-card', {
    priority: 37,
    isOpen: () => active && Boolean(warehouseCard && !warehouseCard.classList.contains('hidden')),
    close: closeWarehouseCard
  });
  registerBackHandler('interior-furnish', {
    priority: 36,
    isOpen: () => active && furnishMode,
    close: () => setFurnishMode(false)
  });
  registerBackHandler('interior', {
    priority: 10,
    isOpen: () => active,
    close: exit
  });

  return {
    enter,
    exit,
    resize,
    setKey,
    updateAndRender,
    isActive: () => active
  };
}
