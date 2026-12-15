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
    if (layout?.kind === 'house' && layout?.isPlayerHouse) {
      onSleep?.();
    }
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
    const rect = wrap.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(320, Math.floor(rect.width * dpr));
    canvas.height = Math.max(240, Math.floor(rect.height * dpr));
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

  function getLayoutTransform() {
    const w = canvas.width;
    const h = canvas.height;
    const padX = w * 0.14;
    const padY = h * 0.20;
    const tile = Math.floor(Math.min((w - padX * 2) / layout.width, (h - padY * 2) / (layout.height + 0.9)));
    const roomW = tile * layout.width;
    const roomH = tile * layout.height;
    const ox = Math.floor((w - roomW) * 0.5);
    const oy = Math.floor((h - roomH) * 0.54);
    return { tile, ox, oy, roomW, roomH };
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!active || !layout) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / Math.max(1, rect.width);
    const cx = (e.clientX - rect.left) * dpr;
    const cy = (e.clientY - rect.top) * dpr;
    const { tile, ox, oy } = getLayoutTransform();
    const gx = (cx - ox) / tile;
    const gy = (cy - oy) / tile;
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

    // Refresh live warehouse shelves from world stock
    if (layout.kind === 'warehouse' && worldRef) {
      const fresh = buildWarehouseShelves(worldRef);
      for (let i = 0; i < layout.shelves.length && i < fresh.length; i++) {
        layout.shelves[i].items = fresh[i].items;
        layout.shelves[i].total = fresh[i].total;
        layout.shelves[i].fillRatio = fresh[i].fillRatio;
      }
    }

    // Movement
    let dx = 0, dy = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) dy -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) dy += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;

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
      if (Math.abs(dx) > Math.abs(dy)) player.facing = dx > 0 ? 'right' : 'left';
      else player.facing = dy > 0 ? 'down' : 'up';
    }

    // Door exit check (only triggers after stepping away from spawn or stepping onto the mat intentionally)
    const distDoor = Math.hypot(player.x - (layout.door.x + 0.5), player.y - (layout.door.y + 0.65));
    if (distDoor > 1.05) leftDoorOnce = true;
    if (leftDoorOnce && distDoor <= 0.45) {
      exit();
      return;
    }

    // Proximity hint
    let nearLabel = '';
    for (const s of layout.shelves || []) {
      const cx = s.x + s.w * 0.5, cy = s.y + s.h * 0.5;
      if (Math.hypot(player.x - cx, player.y - cy) <= 1.65) {
        const desc = s.items.map((it) => `${it.name}: ${it.qty}`).join(' · ');
        nearLabel = `${s.icon} ${s.label} — ${desc}`;
        break;
      }
    }
    if (!nearLabel) {
      for (const p of layout.props || []) {
        const cx = p.x + p.w * 0.5, cy = p.y + p.h * 0.5;
        if (Math.hypot(player.x - cx, player.y - cy) <= 1.45) {
          nearLabel = p.label;
          break;
        }
      }
    }
    if (!nearLabel && distDoor <= 1.3) nearLabel = '🚪 Saída para o Vale (aperte E ou pise no tapete)';
    hintEl.textContent = nearLabel || 'WASD / Setas ou clique no chão para andar · Caminhe até a porta ou aperte E para sair';

    // Render room
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#140F0B';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const { tile, ox, oy, roomW, roomH } = getLayoutTransform();
    const t = layout.theme;

    // Outer frame shadow
    ctx.fillStyle = '#090705';
    ctx.fillRect(ox - 10, oy - tile * 0.8 - 10, roomW + 20, roomH + tile * 0.8 + 20);

    // Back wall
    ctx.fillStyle = t.wall;
    ctx.fillRect(ox, oy - tile * 0.7, roomW, tile * 1.55);
    ctx.fillStyle = t.wallDark;
    ctx.fillRect(ox, oy + tile * 0.72, roomW, Math.max(4, Math.floor(tile * 0.14)));

    // Timber beams on back wall
    ctx.fillStyle = t.trim;
    for (let x = 0; x <= layout.width; x += 2) {
      ctx.fillRect(ox + x * tile - 3, oy - tile * 0.7, 6, tile * 1.45);
    }

    // Floor tiles
    for (let y = 1; y < layout.height; y++) {
      for (let x = 0; x < layout.width; x++) {
        ctx.fillStyle = ((x + y) & 1) === 0 ? t.floorA : t.floorB;
        ctx.fillRect(ox + x * tile, oy + y * tile, tile, tile);
      }
    }

    // Exit mat
    const dxDoor = ox + layout.door.x * tile;
    const dyDoor = oy + layout.door.y * tile;
    ctx.fillStyle = '#7C2D12';
    ctx.fillRect(dxDoor + tile * 0.12, dyDoor + tile * 0.35, tile * 0.76, tile * 0.58);
    ctx.fillStyle = '#D97706';
    ctx.fillRect(dxDoor + tile * 0.2, dyDoor + tile * 0.43, tile * 0.6, tile * 0.42);

    // Props (tapetes primeiro, depois móveis sólidos)
    const flicker = Math.sin(nowMs * 0.012) * 0.5 + 0.5;
    const orderedProps = [...(layout.props || [])].sort((a, b) => (a.walkable ? -1 : 0) - (b.walkable ? -1 : 0));
    for (const p of orderedProps) {
      const px = ox + p.x * tile;
      const py = oy + p.y * tile;
      const pw = p.w * tile;
      const ph = p.h * tile;
      if (p.kind === 'rug') {
        ctx.fillStyle = '#991B1B';
        ctx.fillRect(px + 4, py + 4, pw - 8, ph - 8);
        ctx.fillStyle = '#D97706';
        ctx.fillRect(px + 9, py + 9, pw - 18, ph - 18);
        ctx.fillStyle = '#0F766E';
        ctx.fillRect(px + 15, py + 15, pw - 30, ph - 30);
      } else if (p.kind === 'straw_bed' || p.kind === 'wood_bed' || p.kind === 'plush_bed') {
        ctx.fillStyle = p.kind === 'plush_bed' ? '#451A03' : '#5C3820';
        ctx.fillRect(px + 4, py + 6, pw - 8, ph - 10);
        ctx.fillStyle = p.kind === 'plush_bed' ? '#991B1B' : (p.kind === 'wood_bed' ? '#0F766E' : '#CA8A04');
        ctx.fillRect(px + 8, py + 10, pw - 16, ph - 18);
        ctx.fillStyle = p.kind === 'plush_bed' ? '#DC2626' : (p.kind === 'wood_bed' ? '#14B8A6' : '#EAB308');
        ctx.fillRect(px + 10, py + 12, pw - 24, ph - 24);
        ctx.fillStyle = '#FEF3C7';
        ctx.fillRect(px + 10, py + 13, Math.max(10, tile * 0.34), ph - 26);
      } else if (p.kind === 'hearth') {
        const cx = px + pw * 0.5;
        const cy = py + ph * 0.55;
        const rad = tile * (1.35 + flicker * 0.15);
        const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad);
        grad.addColorStop(0, 'rgba(251, 146, 60, 0.36)');
        grad.addColorStop(1, 'rgba(251, 146, 60, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);

        ctx.fillStyle = '#57534E';
        ctx.fillRect(px + tile * 0.22, py + tile * 0.28, tile * 0.56, tile * 0.48);
        ctx.fillStyle = '#EA580C';
        ctx.fillRect(px + tile * 0.34, py + tile * 0.30 - flicker * 4, tile * 0.32, tile * 0.32);
        ctx.fillStyle = '#FDE047';
        ctx.fillRect(px + tile * 0.41, py + tile * 0.34 - flicker * 3, tile * 0.18, tile * 0.20);
      } else if (p.kind === 'table' || p.kind === 'counter') {
        ctx.fillStyle = '#451A03';
        ctx.fillRect(px + 6, py + 10, pw - 12, ph - 14);
        ctx.fillStyle = '#92400E';
        ctx.fillRect(px + 6, py + 6, pw - 12, ph - 18);
        ctx.fillStyle = '#B45309';
        ctx.fillRect(px + 9, py + 8, pw - 18, ph - 24);
      } else if (p.kind === 'stool') {
        ctx.fillStyle = '#5C3820';
        ctx.fillRect(px + pw * 0.28, py + ph * 0.32, pw * 0.44, ph * 0.44);
        ctx.fillStyle = '#B45309';
        ctx.fillRect(px + pw * 0.24, py + ph * 0.24, pw * 0.52, ph * 0.36);
      } else if (p.kind === 'armchair') {
        ctx.fillStyle = '#451A03';
        ctx.fillRect(px + 8, py + 8, pw - 16, ph - 14);
        ctx.fillStyle = '#B45309';
        ctx.fillRect(px + 12, py + 14, pw - 24, ph - 24);
      } else if (p.kind === 'plant_pot') {
        ctx.fillStyle = '#9A3412';
        ctx.fillRect(px + pw * 0.28, py + ph * 0.48, pw * 0.44, ph * 0.38);
        ctx.fillStyle = '#16A34A';
        ctx.fillRect(px + pw * 0.22, py + ph * 0.18, pw * 0.56, ph * 0.36);
      } else if (p.kind === 'lantern') {
        ctx.fillStyle = '#44403C';
        ctx.fillRect(px + pw * 0.32, py + ph * 0.34, pw * 0.36, ph * 0.46);
        ctx.fillStyle = '#FACC15';
        ctx.fillRect(px + pw * 0.38, py + ph * 0.40, pw * 0.24, ph * 0.26);
      } else if (p.kind === 'chest') {
        ctx.fillStyle = '#451A03';
        ctx.fillRect(px + 8, py + 12, pw - 16, ph - 18);
        ctx.fillStyle = '#92400E';
        ctx.fillRect(px + 10, py + 14, pw - 20, ph - 24);
        ctx.fillStyle = '#FBBF24';
        ctx.fillRect(px + pw * 0.44, py + ph * 0.48, pw * 0.12, 6);
      } else if (p.kind === 'bookshelf') {
        ctx.fillStyle = '#451A03';
        ctx.fillRect(px + 4, py + 4, pw - 8, ph - 8);
        ctx.fillStyle = '#78350F';
        ctx.fillRect(px + 8, py + 8, pw - 16, ph - 16);
        const colors = ['#EF4444', '#3B82F6', '#10B981', '#F59E0B', '#A855F7'];
        for (let bi = 0; bi < 6; bi++) {
          ctx.fillStyle = colors[bi % colors.length];
          ctx.fillRect(px + 11 + bi * ((pw - 24) / 6), py + 11, 6, ph - 24);
        }
      } else if (p.kind === 'workbench') {
        ctx.fillStyle = '#44403C';
        ctx.fillRect(px + 6, py + 8, pw - 12, ph - 12);
        ctx.fillStyle = p.accent || '#F59E0B';
        ctx.fillRect(px + 12, py + 12, pw - 24, ph - 24);
      }
    }

    // Warehouse Visual Shelves
    for (const s of layout.shelves || []) {
      const sx = ox + s.x * tile;
      const sy = oy + s.y * tile;
      const sw = s.w * tile;
      const sh = s.h * tile;

      // Estante de madeira
      ctx.fillStyle = '#451A03';
      ctx.fillRect(sx + 4, sy + 2, sw - 8, sh - 6);
      ctx.fillStyle = '#78350F';
      ctx.fillRect(sx + 8, sy + 6, sw - 16, sh - 14);
      // Prateleiras horizontais
      ctx.fillStyle = '#B45309';
      ctx.fillRect(sx + 8, sy + Math.floor(sh * 0.45), sw - 16, 4);
      ctx.fillRect(sx + 8, sy + sh - 12, sw - 16, 4);

      // Blocos visuais proporcionais ao estoque real!
      const slots = Math.round(s.fillRatio * 8);
      const itemA = s.items[0];
      const itemB = s.items[1] || s.items[0];
      const blockW = Math.max(6, Math.floor((sw - 24) / 4) - 3);
      const blockH = Math.max(6, Math.floor(sh * 0.24));
      for (let b = 0; b < slots; b++) {
        const row = b < 4 ? 0 : 1;
        const col = b % 4;
        const bx = sx + 12 + col * (blockW + 3);
        const by = sy + (row === 0 ? Math.floor(sh * 0.45) - blockH - 2 : sh - 12 - blockH - 2);
        const it = row === 0 ? itemA : itemB;
        ctx.fillStyle = it?.color || '#FBBF24';
        ctx.fillRect(bx, by, blockW, blockH);
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(bx, by, blockW, 2);
      }

      // Quantidade total no topo da estante
      ctx.fillStyle = 'rgba(18, 14, 10, 0.85)';
      ctx.fillRect(sx + sw * 0.5 - 22, sy - 14, 44, 15);
      ctx.fillStyle = '#FDE68A';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${s.icon} ${s.total}`, sx + sw * 0.5, sy - 3);
    }

    // Chibi Player inside room
    const px = ox + player.x * tile;
    const py = oy + player.y * tile;
    const bob = Math.abs(Math.sin(player.walkPhase)) * 3;
    const unit = Math.max(3, Math.floor(tile * 0.08));
    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(px - unit * 2.5, py - unit, unit * 5, unit * 2);
    // Body (teal tunic)
    ctx.fillStyle = '#0F766E';
    ctx.fillRect(px - unit * 2, py - unit * 5 - bob, unit * 4, unit * 4);
    // Head + hair
    ctx.fillStyle = '#FCD34D';
    ctx.fillRect(px - unit * 2, py - unit * 9 - bob, unit * 4, unit * 4);
    ctx.fillStyle = '#5C3820';
    ctx.fillRect(px - unit * 2.2, py - unit * 9.5 - bob, unit * 4.4, unit * 1.8);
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
