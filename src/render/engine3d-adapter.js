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
export function createEngine3dAdapter(canvas, getWorld, { onCellTap, onCellHover, onHarvestProp, onCancelTool, onPickupLog: initialOnPickupLog } = {}) {
  let panMode = false;
  let fullSynced = false;
  let pickupLogCb = typeof initialOnPickupLog === 'function' ? initialOnPickupLog : null;
  const pointers = new Map();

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
      const hit = pickAt(e);
      if (hit) onCellHover?.(hit.gx, hit.gy, { pointerType: e.pointerType, phase: 'down', shiftKey: Boolean(e.shiftKey) });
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
        const hit = pickAt(e);
        if (hit) onCellHover?.(hit.gx, hit.gy, { pointerType: e.pointerType, phase: 'drag', shiftKey: Boolean(e.shiftKey) });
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
  }

  function rotateCamera(deltaRad) {
    getBridge()?.rotateCamera(deltaRad);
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
    getBridge()?.clearHoverPreview?.();
    getBridge()?.setOnHarvestProp?.(null);
    getBridge()?.setOnPickupLog?.(null);
    pickupLogCb = null;
    pointers.clear();
  }

  return {
    syncFull,
    syncStep,
    triggerToolFx,
    setPanMode,
    rotateCamera,
    resetCamera,
    setTouchKey,
    triggerJump,
    setHoverPreview,
    clearHoverPreview,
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
