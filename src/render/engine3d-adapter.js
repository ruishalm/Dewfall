/**
 * Thin ES Module adapter connecting DewKeeper's Vite/ESM simulation loop
 * to the classic-script 3Dish micro-voxel engine via window.__DEWKEEPER_3D__.
 */
import { BIOMES } from '../sim/biomes.js';

/**
 * Create an adapter over the 3Dish voxel engine canvas and pointer picking.
 * @param {HTMLCanvasElement} canvas
 * @param {() => object|null} getWorld
 * @param {{ onCellTap?: (gx: number, gy: number, meta?: object) => void, onCellHover?: (gx: number, gy: number, meta?: object) => void, onHarvestProp?: (info: object) => void, onPickupLog?: (info: object) => void, onCancelTool?: () => void }} [options]
 */
export function createEngine3dAdapter(canvas, getWorld, { onCellTap, onCellHover, onHarvestProp, onCancelTool, onPickupLog: initialOnPickupLog, onViewportChange } = {}) {
  let panMode = false;
  let fullSynced = false;
  let pickupLogCb = typeof initialOnPickupLog === 'function' ? initialOnPickupLog : null;
  const pointers = new Map();

  // Rotação do celular: o evento de resize pode chegar antes de o layout
  // (100dvh, barra do navegador, safe-area) assentar, e um toque em
  // andamento guarda coordenadas da orientação antiga. Sem tratar isso,
  // posicionar algo e girar a tela aplicava o toque no tile errado e o
  // canvas ficava com o tamanho anterior. Aqui: girar cancela o toque/mira
  // em andamento (a célula já posicionada no mundo é preservada pelo main)
  // e o resize é recalculado em alguns instantes até o layout assentar.
  let viewportTimers = [];
  let viewportRaf = 0;
  let lastViewportLandscape = typeof window !== 'undefined' ? window.innerWidth >= window.innerHeight : false;
  let hostResizeObserver = null;

  function cancelActivePointers() {
    pointers.clear();
    hideTouchAim();
  }

  function scheduleViewportSettle(reason) {
    for (const t of viewportTimers) clearTimeout(t);
    viewportTimers = [];
    if (viewportRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(viewportRaf);
    const settle = () => {
      // A engine escuta window.resize para recalcular canvas/pixelScale.
      window.dispatchEvent(new Event('resize'));
      onViewportChange?.(reason);
    };
    if (typeof requestAnimationFrame === 'function') {
      viewportRaf = requestAnimationFrame(() => requestAnimationFrame(settle));
    }
    for (const delay of [60, 180, 420]) viewportTimers.push(setTimeout(settle, delay));
  }

  function handleViewportChange(reason) {
    const landscape = window.innerWidth >= window.innerHeight;
    const flipped = landscape !== lastViewportLandscape;
    lastViewportLandscape = landscape;
    if (flipped || reason === 'orientationchange') cancelActivePointers();
    onViewportChange?.(reason);
    scheduleViewportSettle(reason);
  }
  const onOrientationChange = () => handleViewportChange('orientationchange');
  const onVisualViewportResize = () => handleViewportChange('visualViewport');
  if (typeof window !== 'undefined') {
    window.addEventListener('orientationchange', onOrientationChange);
    window.visualViewport?.addEventListener?.('resize', onVisualViewportResize);
    if (typeof ResizeObserver === 'function' && canvas?.parentElement) {
      let first = true;
      hostResizeObserver = new ResizeObserver(() => {
        if (first) { first = false; return; }
        handleViewportChange('hostResize');
      });
      hostResizeObserver.observe(canvas.parentElement);
    }
  }

  function getBridge() {
    if (typeof window === 'undefined') return null;
    const bridge = window.__DEWKEEPER_3D__;
    return bridge && bridge.ready ? bridge : null;
  }

  getBridge()?.setOnHarvestProp?.(onHarvestProp);
  if (pickupLogCb) {
    getBridge()?.setOnPickupLog?.(pickupLogCb);
  }

  // No toque, o alvo fica acima do dedo para o destaque não sumir embaixo dele.
  const TOUCH_TARGET_OFFSET_Y = 52;
  function pickAt(e) {
    const bridge = getBridge();
    const world = typeof getWorld === 'function' ? getWorld() : null;
    if (!bridge || !world) return null;
    const y = e.pointerType === 'touch' ? e.clientY - TOUCH_TARGET_OFFSET_Y : e.clientY;
    return bridge.pickSimCellAtScreen(e.clientX, y, world.size);
  }


  // Mira do toque (bolinha + seta): o alvo já fica 52px acima do dedo;
  // este indicador só desenha a ligação para a pessoa ver onde está mirando.
  // Não muda mecânica nenhuma de alvo — é desenho por cima do canvas.
  let touchAim = null; // { pointerId, x, y, state: 'valid'|'reach'|'invalid' }
  let aimSvg = null;
  let aimEls = null;
  const AIM_COLORS = { valid: '#4ade80', reach: '#4ade80', invalid: '#f87171' };

  function ensureAimOverlay() {
    if (aimSvg || typeof document === 'undefined' || !canvas?.parentNode) return aimSvg;
    const NS = 'http://www.w3.org/2000/svg';
    aimSvg = document.createElementNS(NS, 'svg');
    aimSvg.setAttribute('aria-hidden', 'true');
    aimSvg.dataset.touchAim = '1';
    Object.assign(aimSvg.style, {
      position: 'fixed', inset: '0', width: '100%', height: '100%',
      pointerEvents: 'none', zIndex: '20', display: 'none'
    });
    const mk = (tag, attrs) => {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      aimSvg.appendChild(el);
      return el;
    };
    aimEls = {
      shaft: mk('line', { 'stroke-width': '3', 'stroke-linecap': 'round' }),
      head: mk('polygon', { stroke: 'rgba(0,0,0,0.55)', 'stroke-width': '1.5', 'stroke-linejoin': 'round' }),
      box: mk('rect', { width: '24', height: '24', rx: '3', 'stroke-width': '2.5' }),
      finger: mk('circle', { r: '18', fill: 'rgba(255,255,255,0.16)', 'stroke-width': '2.5' }),
      fingerDot: mk('circle', { r: '3.5' })
    };
    // No body, fora de qualquer ancestral com transform/stacking do #app/HUD.
    document.body.appendChild(aimSvg);
    return aimSvg;
  }

  function drawTouchAim() {
    if (!touchAim) { if (aimSvg) aimSvg.style.display = 'none'; return; }
    if (!ensureAimOverlay()) return;
    const color = AIM_COLORS[touchAim.state] || AIM_COLORS.invalid;
    const { x, y } = touchAim;
    const ty = y - TOUCH_TARGET_OFFSET_Y; // ponta da seta = ponto do alvo
    aimSvg.style.display = 'block';
    // haste da borda da bolinha até a base da ponta
    aimEls.shaft.setAttribute('x1', x); aimEls.shaft.setAttribute('y1', y - 18);
    aimEls.shaft.setAttribute('x2', x); aimEls.shaft.setAttribute('y2', ty + 10);
    aimEls.shaft.setAttribute('stroke', color);
    // Válido longe continua verde (contrato do tutorial); o tracejado
    // é que avisa "anda até lá".
    aimEls.shaft.setAttribute('stroke-dasharray', touchAim.state === 'reach' ? '5 4' : 'none');
    // ponta da seta apontando para o alvo
    aimEls.head.setAttribute('points', `${x},${ty - 4} ${x - 8},${ty + 11} ${x + 8},${ty + 11}`);
    aimEls.head.setAttribute('fill', color);
    // caixinha do tile alvo
    aimEls.box.setAttribute('x', x - 12); aimEls.box.setAttribute('y', ty - 12);
    aimEls.box.setAttribute('stroke', color);
    aimEls.box.setAttribute('stroke-dasharray', touchAim.state === 'reach' ? '5 4' : 'none');
    aimEls.box.setAttribute('fill', touchAim.state === 'invalid' ? 'rgba(248,113,113,0.18)' : 'rgba(74,222,128,0.18)');
    // bolinha sob o dedão
    aimEls.finger.setAttribute('cx', x); aimEls.finger.setAttribute('cy', y);
    aimEls.finger.setAttribute('stroke', color);
    aimEls.fingerDot.setAttribute('cx', x); aimEls.fingerDot.setAttribute('cy', y);
    aimEls.fingerDot.setAttribute('fill', color);
  }

  function showTouchAim(e) {
    touchAim = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, state: touchAim?.state ?? 'valid' };
    drawTouchAim();
  }

  function hideTouchAim(pointerId) {
    if (touchAim && (pointerId === undefined || touchAim.pointerId === pointerId)) {
      touchAim = null;
      drawTouchAim();
    }
  }

  // O jogo (main) diz o estado do alvo; a mira só pinta. Vermelho é só
  // lugar inválido (bloqueia). Válido é verde mesmo fora do alcance
  // (tracejado): tocar anda até lá e planta na chegada.
  function setTouchAimState(state) {
    if (touchAim) {
      touchAim.state = ['valid', 'reach', 'invalid'].includes(state) ? state : 'invalid';
      drawTouchAim();
    }
  }
  function setTouchAimValid(valid) {
    setTouchAimState(valid ? 'valid' : 'invalid');
  }

  function onContextMenu(e) {
    // Botão direito no jogo cancela a ferramenta; menu do navegador, nunca.
    e.preventDefault();
  }

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button === 2) {
      e.preventDefault();
      onCancelTool?.();
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const isMulti = pointers.size > 0;
    if (isMulti) {
      for (const entry of pointers.values()) {
        entry.multi = true;
      }
    }

    pointers.set(e.pointerId, {
      x: e.clientX,
      y: e.clientY,
      time: performance.now(),
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      maxDist: 0,
      multi: isMulti
    });
    if (!isMulti && !panMode && e.pointerType === 'touch') {
      showTouchAim(e);
      const hit = pickAt(e);
      if (hit) onCellHover?.(hit.gx, hit.gy, { pointerType: e.pointerType, phase: 'down', shiftKey: Boolean(e.shiftKey) });
      else setTouchAimValid(false);
    } else if (isMulti) {
      hideTouchAim();
    }
  }

  function onPointerMove(e) {
    const entry = pointers.get(e.pointerId);
    if (entry) {
      const dist = Math.hypot(e.clientX - entry.x, e.clientY - entry.y);
      if (dist > entry.maxDist) {
        entry.maxDist = dist;
      }
      if (!entry.multi && !panMode && e.pointerType === 'touch') {
        showTouchAim(e);
        const hit = pickAt(e);
        if (hit) onCellHover?.(hit.gx, hit.gy, { pointerType: e.pointerType, phase: 'drag', shiftKey: Boolean(e.shiftKey) });
        else setTouchAimValid(false);
      }
      return;
    }

    if (pointers.size === 0 && e.pointerType !== 'touch') {
      const hit = pickAt(e);
      if (hit) {
        onCellHover?.(hit.gx, hit.gy, { pointerType: e.pointerType, phase: 'hover', shiftKey: Boolean(e.shiftKey) });
      }
    }
  }

  function onPointerLeave() {
    // O preview de construção é estado do jogo (mobile não tem hover);
    // sair do canvas não pode apagar o fantasma posicionado.
  }

  function onPointerUp(e) {
    hideTouchAim(e.pointerId);
    const entry = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (!entry || entry.multi || panMode) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const travel = Math.max(entry.maxDist, Math.hypot(e.clientX - entry.x, e.clientY - entry.y));
    const duration = performance.now() - entry.time;
    if (travel >= 8 || duration >= 700) return;

    if (typeof onCellTap !== 'function') return;
    const hit = pickAt(e);
    if (hit) {
      onCellTap(hit.gx, hit.gy, { pointerType: e.pointerType, travel, duration, shiftKey: Boolean(e.shiftKey) });
    }
  }

  function onPointerCancel(e) {
    hideTouchAim(e.pointerId);
    pointers.delete(e.pointerId);
  }

  if (canvas) {
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('contextmenu', onContextMenu);
  }

  function syncFull(world) {
    const bridge = getBridge();
    if (!bridge || !world) return;
    bridge.setOnHarvestProp?.(onHarvestProp);
    bridge.setOnPickupLog?.(pickupLogCb);
    bridge.setBiomeTable?.(BIOMES);
    bridge.syncFullWorld(world);
    fullSynced = true;
  }

  let lastSyncedStep = -1;
  function syncStep(world, dt) {
    const bridge = getBridge();
    if (!bridge || !world) return;
    if (!fullSynced) {
      bridge.syncFullWorld(world);
      fullSynced = true;
      return;
    }
    // o mundo só muda num passo da simulação (4×/s) ou numa ferramenta (dt 0, compara tudo);
    // num passo, só as regiões acordadas e vizinhas podem ter mudado (GDD §7.13)
    const step = world._stepCount || 0;
    if (dt === 0) {
      bridge.syncDirty(world);
      lastSyncedStep = step;
    } else if (step !== lastSyncedStep) {
      bridge.syncDirty(world, { spans: world._nearSpans, regionSize: world.regionSize });
      lastSyncedStep = step;
    }
    bridge.syncEnvironment(world);
    bridge.stepDewKeeperFx(world, dt);
  }

  function triggerToolFx(gx, gy, tool) {
    getBridge()?.swingToolAt(gx, gy, tool);
  }

  function setPanMode(flag) {
    panMode = Boolean(flag);
    if (panMode) hideTouchAim();
  }

  function rotateCamera(deltaRad) {
    getBridge()?.rotateCamera(deltaRad);
  }

  function setOpeningCamera(zoom, turnRad) {
    getBridge()?.setOpeningCamera?.(zoom, turnRad);
  }

  function wakeGuardian(text) {
    getBridge()?.wakeGuardian?.(text);
  }

  function getOpeningMapImageUrl(world) {
    return getBridge()?.getOpeningMapImageUrl?.(world) || '';
  }

  function resetCamera() {
    const world = typeof getWorld === 'function' ? getWorld() : null;
    getBridge()?.resetCamera(world);
  }

  function setTouchKey(code, pressed) {
    getBridge()?.setTouchKey(code, pressed);
  }

  function triggerJump() {
    getBridge()?.triggerJump();
  }

  function getDebugSnapshot() {
    return getBridge()?.getDebugSnapshot() ?? null;
  }

  function setHoverPreview(info) {
    const bridge = getBridge();
    if (!bridge?.setHoverPreview) return;
    bridge.setHoverPreview(info ? { ...info, network: info.network ?? null } : info);
  }

  function clearHoverPreview() {
    getBridge()?.clearHoverPreview?.();
  }

  function setOnPickupLog(cb) {
    pickupLogCb = typeof cb === 'function' ? cb : null;
    getBridge()?.setOnPickupLog?.(pickupLogCb);
  }

  function collectLogsNearCell(gx, gy, radiusWorld = 24) {
    return getBridge()?.collectLogsNearCell?.(gx, gy, radiusWorld) ?? { count: 0 };
  }

  function harvestPropNearCell(gx, gy, radiusTiles = 1.8) {
    return getBridge()?.harvestPropNearCell?.(gx, gy, radiusTiles) ?? false;
  }

  function getPlayerSimCell() {
    const world = typeof getWorld === 'function' ? getWorld() : null;
    return getBridge()?.getPlayerSimCell?.(world?.size ?? 64) ?? null;
  }

  /**
   * Walk the player until it stands within `rangeTiles` of sim cell (gx, gy).
   * @returns {number} walk id (0 if the engine has no walking)
   */
  function walkToCell(gx, gy, rangeTiles, callbacks) {
    return getBridge()?.walkPlayerToSimCell?.(gx, gy, rangeTiles, callbacks) ?? 0;
  }

  function walkAlongCells(waypoints, rangeTiles, callbacks) {
    return getBridge()?.walkPlayerAlongCells?.(waypoints, rangeTiles, callbacks) ?? 0;
  }

  function setMoveSpeedMul(mul) {
    getBridge()?.setMoveSpeedMul?.(mul);
  }

  function cancelWalk() {
    return getBridge()?.cancelWalk?.() ?? false;
  }

  function setPlayerAppearance(appearance) {
    return getBridge()?.setPlayerAppearance?.(appearance) ?? false;
  }

  function destroy() {
    if (canvas) {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('contextmenu', onContextMenu);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('orientationchange', onOrientationChange);
      window.visualViewport?.removeEventListener?.('resize', onVisualViewportResize);
    }
    hostResizeObserver?.disconnect?.();
    for (const t of viewportTimers) clearTimeout(t);
    if (viewportRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(viewportRaf);
    getBridge()?.clearHoverPreview?.();
    getBridge()?.setOnHarvestProp?.(null);
    getBridge()?.setOnPickupLog?.(null);
    pickupLogCb = null;
    pointers.clear();
    hideTouchAim();
    aimSvg?.remove();
    aimSvg = null;
    aimEls = null;
  }

  return {
    syncFull,
    syncStep,
    triggerToolFx,
    setPanMode,
    rotateCamera,
    setOpeningCamera,
    wakeGuardian,
    getOpeningMapImageUrl,
    resetCamera,
    setTouchKey,
    triggerJump,
    setHoverPreview,
    clearHoverPreview,
    setTouchAimValid,
    setTouchAimState,
    setOnPickupLog,
    collectLogsNearCell,
    harvestPropNearCell,
    getPlayerSimCell,
    walkToCell,
    walkAlongCells,
    setMoveSpeedMul,
    cancelWalk,
    setPlayerAppearance,
    getDebugSnapshot,
    destroy
  };
}
