import { buildInteriorLayout, buildWarehouseShelves } from '../sim/interiors.js';
import { FURNITURE_CATALOG, formatFurnitureCost, placeHouseFurniture, removeHouseFurniture } from '../sim/furniture.js';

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
    <div class="interior-hint" id="intHint">WASD / Setas ou clique no chão para andar · Caminhe até a porta ou aperte E para sair</div>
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

  let active = false;
  let layout = null;
  let worldRef = null;
  let currentIdx = -1;
  let furnishMode = false;
  let selectedFurnKind = 'wood_bed';
  let player = { x: 3, y: 4, facing: 'down', walkPhase: 0 };
  let walkTarget = null;
  let leftDoorOnce = false;
  const keys = new Set();

  exitBtn.addEventListener('click', () => exit());

  function refreshLayout() {
    if (!worldRef || currentIdx < 0) return;
    const nextLayout = buildInteriorLayout(worldRef, currentIdx);
    if (!nextLayout) return;
    layout = nextLayout;
    titleEl.textContent = layout.title;
    subEl.textContent = layout.subtitle;
    furnishBtn.classList.toggle('hidden', layout.kind !== 'house');
    sleepBtn.classList.toggle('hidden', !(layout.kind === 'house' && layout.isPlayerHouse));
  }

  function renderFurnishBar() {
    if (!furnishBar || !layout || layout.kind !== 'house') return;
    const items = Object.values(FURNITURE_CATALOG);
    furnishBar.innerHTML = items.map((it) => `
      <button class="furn-chip${selectedFurnKind === it.id ? ' active' : ''}" data-furn-kind="${it.id}" title="${it.name} (+${it.comfort} Conforto)">
        <span>${it.icon} ${it.name}</span>
        <small>+${it.comfort} · ${formatFurnitureCost(it.cost)}</small>
      </button>
    `).join('') + `
      <button class="furn-chip remove${selectedFurnKind === '__remove' ? ' active' : ''}" data-furn-kind="__remove" title="Remover móvel clicado">
        <span>🗑️ Remover</span>
        <small>50% volta</small>
      </button>
    `;
  }

  furnishBtn?.addEventListener('click', () => {
    furnishMode = !furnishMode;
    furnishBtn.classList.toggle('active', furnishMode);
    furnishBar.classList.toggle('hidden', !furnishMode);
    if (furnishMode) renderFurnishBar();
  });

  sleepBtn?.addEventListener('click', () => {
    if (layout?.kind === 'house' && layout?.isPlayerHouse) onSleep?.();
  });

  furnishBar?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-furn-kind]');
    if (!btn) return;
    selectedFurnKind = btn.dataset.furnKind;
    renderFurnishBar();
  });

  function isBlocked(nx, ny) {
    if (!layout) return true;
    const r = 0.28;
    if (nx - r < 0.1 || ny - r < 0.85 || nx + r > layout.width - 0.1 || ny + r > layout.height - 0.05) {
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
    furnishBtn?.classList.remove('active');
    furnishBar?.classList.add('hidden');
    player = { x: layout.spawn.x, y: layout.spawn.y, facing: 'up', walkPhase: 0 };
    walkTarget = null;
    leftDoorOnce = false;
    keys.clear();
    refreshLayout();
    active = true;
    wrap.classList.remove('hidden');
    resize();
    return true;
  }

  function exit() {
    if (!active) return;
    active = false;
    layout = null;
    walkTarget = null;
    keys.clear();
    wrap.classList.add('hidden');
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
    if (pressed && code === 'KeyE') {
      const distDoor = Math.hypot(player.x - (layout.door.x + 0.5), player.y - (layout.door.y + 0.5));
      if (distDoor <= 1.6) {
        exit();
        return true;
      }
      if (layout.kind === 'house' && layout.isPlayerHouse) {
        const nearBed = (layout.props || []).some((p) => p.isBed && Math.hypot(player.x - (p.x + p.w * 0.5), player.y - (p.y + p.h * 0.5)) <= 1.6);
        if (nearBed) {
          onSleep?.();
          return true;
        }
      }
    }
    return false;
  }

  function getIsoMetrics() {
    const w = canvas.width;
    const h = canvas.height;
    const span = layout.width + layout.height;
    const tileW = Math.floor(Math.min((w * 0.80) / span, (h * 0.72) / (span * 0.5 + 3.2)));
    const tileH = Math.floor(tileW * 0.5);
    const tileZ = Math.floor(tileW * 0.85);
    const ox = Math.floor(w * 0.5 + (layout.height - layout.width) * tileW * 0.5);
    const oy = Math.floor(h * 0.5 - (layout.width + layout.height) * tileH * 0.5 + tileZ * 1.1);
    return { tileW, tileH, tileZ, ox, oy };
  }

  function isoToScreen(gx, gy, gz, m) {
    return {
      x: m.ox + (gx - gy) * m.tileW,
      y: m.oy + (gx + gy) * m.tileH - gz * m.tileZ
    };
  }

  function screenToIso(sx, sy, m) {
    const dx = (sx - m.ox) / m.tileW;
    const dy = (sy - m.oy) / m.tileH;
    return {
      gx: (dx + dy) * 0.5,
      gy: (dy - dx) * 0.5
    };
  }

  function drawIsoQuad(p0, p1, p2, p3, fill, stroke = null) {
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function drawIsoBox(x, y, z, w, d, h, topCol, leftCol, rightCol, m, stroke = 'rgba(28, 20, 14, 0.55)') {
    const t0 = isoToScreen(x, y, z + h, m);
    const t1 = isoToScreen(x + w, y, z + h, m);
    const t2 = isoToScreen(x + w, y + d, z + h, m);
    const t3 = isoToScreen(x, y + d, z + h, m);
    const b1 = isoToScreen(x + w, y, z, m);
    const b2 = isoToScreen(x + w, y + d, z, m);
    const b3 = isoToScreen(x, y + d, z, m);

    drawIsoQuad(t0, t1, t2, t3, topCol, stroke);
    drawIsoQuad(t3, t2, b2, b3, leftCol, stroke);  // front-left (+y)
    drawIsoQuad(t2, t1, b1, b2, rightCol, stroke); // front-right (+x)
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!active || !layout) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / Math.max(1, rect.width);
    const sx = (e.clientX - rect.left) * dpr;
    const sy = (e.clientY - rect.top) * dpr;
    const m = getIsoMetrics();
    const { gx, gy } = screenToIso(sx, sy, m);

    if (furnishMode && layout.kind === 'house' && worldRef) {
      const tx = Math.floor(gx), ty = Math.floor(gy);
      const res = selectedFurnKind === '__remove'
        ? removeHouseFurniture(worldRef, currentIdx, tx, ty)
        : placeHouseFurniture(worldRef, currentIdx, selectedFurnKind, tx, ty, layout.width, layout.height);
      hintEl.textContent = res.message || res.reason || '';
      if (res.ok) {
        refreshLayout();
        onMutate?.();
      }
      return;
    }
    if (gx >= 0 && gx <= layout.width && gy >= 0.8 && gy <= layout.height) {
      walkTarget = { x: gx, y: gy };
    }
  });

  function updateAndRender(dt, nowMs) {
    if (!active || !layout) return;

    if (layout.kind === 'warehouse' && worldRef) {
      const fresh = buildWarehouseShelves(worldRef);
      for (let i = 0; i < layout.shelves.length && i < fresh.length; i++) {
        layout.shelves[i].items = fresh[i].items;
        layout.shelves[i].total = fresh[i].total;
        layout.shelves[i].fillRatio = fresh[i].fillRatio;
      }
    }

    let dx = 0, dy = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) { dx -= 1; dy -= 1; }
    if (keys.has('KeyS') || keys.has('ArrowDown')) { dx += 1; dy += 1; }
    if (keys.has('KeyA') || keys.has('ArrowLeft')) { dx -= 1; dy += 1; }
    if (keys.has('KeyD') || keys.has('ArrowRight')) { dx += 1; dy -= 1; }

    if (dx !== 0 || dy !== 0) {
      walkTarget = null;
    } else if (walkTarget) {
      const tx = walkTarget.x - player.x;
      const ty = walkTarget.y - player.y;
      const d = Math.hypot(tx, ty);
      if (d <= 0.14) walkTarget = null;
      else { dx = tx / d; dy = ty / d; }
    }

    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      const speed = 3.6;
      const vx = (dx / len) * speed * dt;
      const vy = (dy / len) * speed * dt;
      if (!isBlocked(player.x + vx, player.y)) player.x += vx;
      if (!isBlocked(player.x, player.y + vy)) player.y += vy;
      player.walkPhase += dt * 10;
    }

    const distDoor = Math.hypot(player.x - (layout.door.x + 0.5), player.y - (layout.door.y + 0.65));
    if (distDoor > 1.05) leftDoorOnce = true;
    if (leftDoorOnce && distDoor <= 0.45) {
      exit();
      return;
    }

    let nearLabel = '';
    for (const s of layout.shelves || []) {
      const cx = s.x + s.w * 0.5, cy = s.y + s.h * 0.5;
      if (Math.hypot(player.x - cx, player.y - cy) <= 1.65) {
        nearLabel = `${s.icon} ${s.label} — ${s.items.map((it) => `${it.name}: ${it.qty}`).join(' · ')}`;
        break;
      }
    }
    if (!nearLabel) {
      for (const p of layout.props || []) {
        const cx = p.x + p.w * 0.5, cy = p.y + p.h * 0.5;
        if (Math.hypot(player.x - cx, player.y - cy) <= 1.45) {
          nearLabel = p.label + (p.isBed && layout.isPlayerHouse ? ' (aperte E para dormir)' : '');
          break;
        }
      }
    }
    if (!nearLabel && distDoor <= 1.3) nearLabel = '🚪 Saída para o Vale (aperte E ou pise no tapete)';
    if (!furnishMode) hintEl.textContent = nearLabel || 'WASD / Setas ou clique no chão para andar · Caminhe até a porta ou aperte E para sair';

    // Render Isometric 3D Room
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#18120D';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const m = getIsoMetrics();
    const t = layout.theme;
    const W = layout.width, H = layout.height;

    // Back L-shaped walls (gx = 0 and gy = 0.8)
    const wallH = 1.9;
    // Left-back wall (y = 0.8, x = 0..W)
    drawIsoQuad(
      isoToScreen(0, 0.8, wallH, m), isoToScreen(W, 0.8, wallH, m),
      isoToScreen(W, 0.8, 0, m), isoToScreen(0, 0.8, 0, m),
      t.wall, t.wallDark
    );
    // Right-back wall (x = 0, y = 0.8..H)
    drawIsoQuad(
      isoToScreen(0, 0.8, wallH, m), isoToScreen(0, H, wallH, m),
      isoToScreen(0, H, 0, m), isoToScreen(0, 0.8, 0, m),
      t.wallDark, t.trim
    );
    // Timber wall beams
    for (let x = 0; x <= W; x += 2) {
      const a = isoToScreen(x, 0.8, wallH, m);
      const b = isoToScreen(x, 0.8, 0, m);
      ctx.strokeStyle = t.trim;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }

    // Isometric floor tiles
    for (let y = 1; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const col = ((x + y) & 1) === 0 ? t.floorA : t.floorB;
        drawIsoQuad(
          isoToScreen(x, y, 0, m), isoToScreen(x + 1, y, 0, m),
          isoToScreen(x + 1, y + 1, 0, m), isoToScreen(x, y + 1, 0, m),
          col, 'rgba(0,0,0,0.08)'
        );
      }
    }

    // Exit mat
    drawIsoBox(layout.door.x + 0.1, layout.door.y + 0.25, 0, 0.8, 0.65, 0.05, '#D97706', '#92400E', '#78350F', m);

    // Draw walkable rugs on floor before 3D objects
    for (const p of layout.props || []) {
      if (p.kind !== 'rug') continue;
      drawIsoBox(p.x + 0.06, p.y + 0.06, 0, p.w - 0.12, p.h - 0.12, 0.04, '#991B1B', '#7F1D1D', '#7F1D1D', m);
      drawIsoBox(p.x + 0.22, p.y + 0.2, 0.04, p.w - 0.44, p.h - 0.4, 0.02, '#D97706', '#B45309', '#B45309', m);
    }

    // Depth-sorted 3D items (furniture, shelves, player)
    const flicker = Math.sin(nowMs * 0.012) * 0.5 + 0.5;
    const renderables = [];
    for (const p of layout.props || []) {
      if (p.kind === 'rug') continue;
      renderables.push({ kind: 'prop', data: p, depth: p.x + p.w * 0.5 + p.y + p.h * 0.5 });
    }
    for (const s of layout.shelves || []) {
      renderables.push({ kind: 'shelf', data: s, depth: s.x + s.w * 0.5 + s.y + s.h * 0.5 });
    }
    renderables.push({ kind: 'player', depth: player.x + player.y });
    renderables.sort((a, b) => a.depth - b.depth);

    for (const r of renderables) {
      if (r.kind === 'player') {
        const bob = Math.abs(Math.sin(player.walkPhase)) * 0.08;
        const px = player.x - 0.22, py = player.y - 0.22;
        drawIsoBox(px, py, 0.02 + bob, 0.44, 0.44, 0.46, '#14B8A6', '#0F766E', '#115E59', m);
        drawIsoBox(px - 0.02, py - 0.02, 0.48 + bob, 0.48, 0.48, 0.44, '#FCD34D', '#F59E0B', '#D97706', m);
        drawIsoBox(px - 0.03, py - 0.03, 0.88 + bob, 0.50, 0.50, 0.14, '#78350F', '#5C3820', '#451A03', m);
      } else if (r.kind === 'shelf') {
        const s = r.data;
        drawIsoBox(s.x + 0.08, s.y + 0.12, 0, s.w - 0.16, s.h - 0.24, 1.15, '#92400E', '#78350F', '#451A03', m);
        const slots = Math.round(s.fillRatio * 6);
        for (let b = 0; b < slots; b++) {
          const it = b < 3 ? s.items[0] : (s.items[1] || s.items[0]);
          const bx = s.x + 0.2 + (b % 3) * 0.52;
          const bz = b < 3 ? 0.55 : 1.15;
          drawIsoBox(bx, s.y + 0.24, bz, 0.38, 0.42, 0.30, it?.color || '#FBBF24', '#44403C', '#292524', m);
        }
        const lblPos = isoToScreen(s.x + s.w * 0.5, s.y + s.h * 0.5, 1.55, m);
        ctx.fillStyle = 'rgba(18, 14, 10, 0.86)';
        ctx.fillRect(lblPos.x - 24, lblPos.y - 12, 48, 16);
        ctx.fillStyle = '#FDE68A';
        ctx.font = 'bold 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${s.icon} ${s.total}`, lblPos.x, lblPos.y);
      } else {
        const p = r.data;
        if (p.kind === 'straw_bed' || p.kind === 'wood_bed' || p.kind === 'plush_bed') {
          const topC = p.kind === 'plush_bed' ? '#DC2626' : (p.kind === 'wood_bed' ? '#14B8A6' : '#EAB308');
          const sideC = p.kind === 'plush_bed' ? '#991B1B' : (p.kind === 'wood_bed' ? '#0F766E' : '#CA8A04');
          drawIsoBox(p.x + 0.08, p.y + 0.1, 0, p.w - 0.16, p.h - 0.2, 0.28, '#78350F', '#5C3820', '#451A03', m);
          drawIsoBox(p.x + 0.14, p.y + 0.16, 0.28, p.w - 0.28, p.h - 0.32, 0.22, topC, sideC, sideC, m);
          drawIsoBox(p.x + 0.18, p.y + 0.22, 0.50, 0.42, p.h - 0.44, 0.14, '#FEF3C7', '#E5E7EB', '#D1D5DB', m);
        } else if (p.kind === 'hearth') {
          drawIsoBox(p.x + 0.15, p.y + 0.15, 0, 0.7, 0.7, 0.32, '#78716C', '#57534E', '#44403C', m);
          drawIsoBox(p.x + 0.32, p.y + 0.32, 0.32, 0.36, 0.36, 0.28 + flicker * 0.18, '#FDE047', '#EA580C', '#C2410C', m, null);
        } else if (p.kind === 'table' || p.kind === 'counter') {
          drawIsoBox(p.x + 0.12, p.y + 0.12, 0, p.w - 0.24, p.h - 0.24, 0.56, '#B45309', '#92400E', '#78350F', m);
        } else if (p.kind === 'stool') {
          drawIsoBox(p.x + 0.25, p.y + 0.25, 0, 0.5, 0.5, 0.38, '#B45309', '#78350F', '#5C3820', m);
        } else if (p.kind === 'armchair') {
          drawIsoBox(p.x + 0.14, p.y + 0.14, 0, 0.72, 0.72, 0.42, '#B45309', '#92400E', '#78350F', m);
          drawIsoBox(p.x + 0.14, p.y + 0.14, 0.42, 0.72, 0.22, 0.42, '#92400E', '#78350F', '#451A03', m);
        } else if (p.kind === 'plant_pot') {
          drawIsoBox(p.x + 0.26, p.y + 0.26, 0, 0.48, 0.48, 0.36, '#B45309', '#9A3412', '#7C2D12', m);
          drawIsoBox(p.x + 0.20, p.y + 0.20, 0.36, 0.60, 0.60, 0.46, '#22C55E', '#16A34A', '#15803D', m);
        } else if (p.kind === 'lantern') {
          drawIsoBox(p.x + 0.30, p.y + 0.30, 0, 0.40, 0.40, 0.52, '#FACC15', '#EAB308', '#44403C', m);
        } else if (p.kind === 'chest') {
          drawIsoBox(p.x + 0.14, p.y + 0.18, 0, 0.72, 0.64, 0.52, '#B45309', '#92400E', '#78350F', m);
        } else if (p.kind === 'bookshelf') {
          drawIsoBox(p.x + 0.10, p.y + 0.12, 0, p.w - 0.20, p.h - 0.24, 1.25, '#92400E', '#78350F', '#451A03', m);
        } else if (p.kind === 'workbench') {
          drawIsoBox(p.x + 0.10, p.y + 0.14, 0, p.w - 0.20, p.h - 0.28, 0.62, p.accent || '#F59E0B', '#57534E', '#44403C', m);
        }
      }
    }
  }

  return {
    enter,
    exit,
    resize,
    setKey,
    updateAndRender,
    isActive: () => active
  };
}
