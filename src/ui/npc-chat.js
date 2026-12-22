/**
 * DewKeeper Tibia-Style Bottom-Left Proximity NPC Chat UI
 * Path: src/ui/npc-chat.js
 */
import { t, getLocale, onLocaleChange, getLocalAiEnabled } from '../i18n/locale.js';
import { registerBackHandler, syncBackNavigation } from './back-navigation.js';

const MAX_LOG_MESSAGES = 30;
const MAX_CHIPS = 3;
const MOBILE_BREAKPOINT_PX = 720;
const CHAT_SIZE_STORAGE_KEY = 'dewfall_chat_size_v1';

function loadChatSizePreference() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(CHAT_SIZE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function saveChatSizePreference(state) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CHAT_SIZE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors (e.g. private mode / quota)
  }
}

const SPECIES_EMOJI = Object.freeze({
  human: '🧑',
  wolf: '🐺',
  pigkin: '🐷',
  lizard: '🦎',
  horned: '🦌'
});

function formatTime(ts) {
  const date = ts instanceof Date ? ts : new Date(ts || Date.now());
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' });
  } catch {
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
}

function normalizeProgressPct(progress) {
  if (typeof progress !== 'number' || !Number.isFinite(progress)) return null;
  const pct = progress <= 1 && progress >= 0 ? Math.round(progress * 100) : Math.round(progress);
  return Math.max(0, Math.min(100, pct));
}

function getSpeciesIcon(species) {
  return SPECIES_EMOJI[species] || '🧑';
}

function buildNearbySignature(list) {
  return list
    .map((npc) => {
      const aff = npc.affinity ?? 0;
      return `${npc.id}|${npc.name ?? ''}|${npc.title ?? ''}|${npc.species ?? ''}|${npc.job ?? ''}|${aff}`;
    })
    .join(';;');
}

/**
 * Create the compact proximity NPC chat panel and mobile/minimized toggle button.
 *
 * @param {object} [options]
 * @param {HTMLElement} [options.parent]
 * @param {(payload: { npcId: string, text: string }) => void} [options.onSendMessage]
 * @param {(payload: { npcId: string, chip: { id?: string, label?: string, text?: string, action?: string } }) => void} [options.onChipAction]
 */
export function createNpcChat({
  parent = typeof document !== 'undefined' ? document.body : null,
  onSendMessage,
  onChipAction
} = {}) {
  if (!parent) {
    throw new Error('createNpcChat requires a valid parent DOM element');
  }

  let nearbyNpcs = [];
  let lastNearbySignature = '';
  let activeNpcId = null;
  let clearedAfterWalkAway = false;
  let destroyed = false;
  let isCollapsed = true;
  let isHovered = false;
  let idleTimer = null;
  const IDLE_CLOSE_MS = 16000;

  /** @type {Map<string, Array<{ senderName: string | null, isPlayer: boolean, text: string, source: string | null, timestamp: number }>>} */
  const logsByNpc = new Map();

  /** @type {Map<string, Array<{ id?: string, label?: string, text?: string, action?: string }>>} */
  const chipsByNpc = new Map();

  /** @type {Map<string, number>} */
  const unreadByNpc = new Map();

  let aiState = {
    status: getLocalAiEnabled() ? 'fallback' : 'off',
    progress: null,
    device: '',
    enabled: getLocalAiEnabled()
  };

  // Collapsed floating badge button
  const collapsedBtnEl = document.createElement('button');
  collapsedBtnEl.type = 'button';
  collapsedBtnEl.className = 'npc-chat-collapsed-btn';

  const collapsedIconEl = document.createElement('span');
  collapsedIconEl.className = 'npc-chat-collapsed-icon';
  collapsedIconEl.textContent = '💬';

  const collapsedBadgeEl = document.createElement('span');
  collapsedBadgeEl.className = 'npc-chat-badge hidden';

  collapsedBtnEl.append(collapsedIconEl, collapsedBadgeEl);

  // Main expanded chat panel
  const panelEl = document.createElement('section');
  panelEl.className = 'npc-chat-panel size-normal';
  panelEl.setAttribute('aria-live', 'polite');

  const resizeHandleEl = document.createElement('div');
  resizeHandleEl.className = 'npc-chat-resize-handle';
  resizeHandleEl.setAttribute('aria-hidden', 'true');
  resizeHandleEl.title = 'Arrastar para redimensionar';

  // 1. Header (2 rows: topbar + dedicated NPC targets bar)
  const headerEl = document.createElement('header');
  headerEl.className = 'npc-chat-header';

  const topbarEl = document.createElement('div');
  topbarEl.className = 'npc-chat-topbar';

  const titleEl = document.createElement('span');
  titleEl.className = 'npc-chat-title';
  const countEl = document.createElement('small');
  countEl.className = 'npc-chat-count';
  titleEl.append(document.createTextNode('💬 Conversa '), countEl);

  const headerMetaEl = document.createElement('div');
  headerMetaEl.className = 'npc-chat-header-controls';

  const aiPillEl = document.createElement('span');
  aiPillEl.className = 'npc-chat-ai-pill';

  const sizeBtnEl = document.createElement('button');
  sizeBtnEl.type = 'button';
  sizeBtnEl.className = 'npc-chat-size-btn';
  sizeBtnEl.textContent = '⤢';

  const collapseBtnEl = document.createElement('button');
  collapseBtnEl.type = 'button';
  collapseBtnEl.className = 'npc-chat-collapse-btn';
  collapseBtnEl.textContent = '−';

  headerMetaEl.append(aiPillEl, sizeBtnEl, collapseBtnEl);
  topbarEl.append(titleEl, headerMetaEl);

  const targetsEl = document.createElement('div');
  targetsEl.className = 'npc-chat-targets';

  headerEl.append(topbarEl, targetsEl);

  // 2. Log
  const logEl = document.createElement('div');
  logEl.className = 'npc-chat-log';

  // 3. Contextual chips
  const chipsEl = document.createElement('div');
  chipsEl.className = 'npc-chat-chips hidden';

  // 4. Input row
  const inputRowEl = document.createElement('div');
  inputRowEl.className = 'npc-chat-input-row';

  const inputEl = document.createElement('input');
  inputEl.type = 'text';
  inputEl.className = 'npc-chat-input';
  inputEl.maxLength = 240;
  inputEl.autocomplete = 'off';
  inputEl.spellcheck = false;

  const sendBtnEl = document.createElement('button');
  sendBtnEl.type = 'button';
  sendBtnEl.className = 'npc-chat-send';

  inputRowEl.append(inputEl, sendBtnEl);
  panelEl.append(resizeHandleEl, headerEl, logEl, chipsEl, inputRowEl);
  parent.append(panelEl, collapsedBtnEl);

  let sizeMode = 'normal';
  let resizeDrag = null;

  function clampCustomSize(w, h) {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const newW = Math.max(320, Math.min(vw - 28, 680, Math.round(w)));
    const newH = Math.max(240, Math.min(Math.round(vh * 0.75), Math.round(h)));
    return { w: newW, h: newH };
  }

  function updateSizeButton() {
    const isLarge = sizeMode === 'large';
    sizeBtnEl.textContent = isLarge ? '⤡' : '⤢';
    const titleText = isLarge
      ? 'Tamanho da janela: Grande'
      : (sizeMode === 'compact'
        ? 'Tamanho da janela: Compacto'
        : (sizeMode === 'custom'
          ? 'Tamanho da janela: Personalizado'
          : 'Tamanho da janela: Normal'));
    sizeBtnEl.title = titleText;
    sizeBtnEl.setAttribute('aria-label', titleText);
  }

  function applySizePreset(mode, { persist = true } = {}) {
    const valid = mode === 'large' || mode === 'compact' ? mode : 'normal';
    sizeMode = valid;
    panelEl.style.width = '';
    panelEl.style.height = '';
    panelEl.classList.remove('size-compact', 'size-normal', 'size-large');
    panelEl.classList.add(`size-${valid}`);
    updateSizeButton();
    if (persist) {
      saveChatSizePreference({ mode: valid });
    }
  }

  function applyCustomSize(w, h, { persist = false } = {}) {
    const clamped = clampCustomSize(w, h);
    sizeMode = 'custom';
    panelEl.classList.remove('size-compact', 'size-normal', 'size-large');
    panelEl.style.width = `${clamped.w}px`;
    panelEl.style.height = `${clamped.h}px`;
    updateSizeButton();
    if (persist) {
      saveChatSizePreference({ mode: 'custom', w: clamped.w, h: clamped.h });
    }
  }

  function restoreSavedSize() {
    const saved = loadChatSizePreference();
    const isMobile = typeof window !== 'undefined' && window.innerWidth <= MOBILE_BREAKPOINT_PX;
    if (saved?.mode === 'custom' && Number.isFinite(Number(saved.w)) && Number.isFinite(Number(saved.h)) && !isMobile) {
      applyCustomSize(Number(saved.w), Number(saved.h), { persist: false });
      return;
    }
    if (saved?.mode === 'large') {
      applySizePreset('large', { persist: false });
      return;
    }
    if (saved?.mode === 'compact' && !isMobile) {
      applySizePreset('compact', { persist: false });
      return;
    }
    applySizePreset('normal', { persist: false });
  }

  function getActiveNpc() {
    if (activeNpcId === null || activeNpcId === undefined) return null;
    return nearbyNpcs.find((npc) => npc.id === activeNpcId) || null;
  }

  function getTotalUnread() {
    let total = 0;
    for (const count of unreadByNpc.values()) {
      total += count;
    }
    return total;
  }

  function renderCollapsedState() {
    panelEl.classList.toggle('hidden', isCollapsed);
    collapsedBtnEl.classList.toggle('hidden', !isCollapsed);
    collapsedBtnEl.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
    collapseBtnEl.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');

    const unread = getTotalUnread();
    const nearbyCount = nearbyNpcs.length;
    const badgeCount = unread > 0 ? unread : nearbyCount;

    collapsedBtnEl.classList.toggle('has-unread', unread > 0);
    collapsedBtnEl.classList.toggle('has-nearby', nearbyCount > 0);

    if (badgeCount > 0) {
      collapsedBadgeEl.textContent = unread > 99 ? '99+' : String(badgeCount);
      collapsedBadgeEl.classList.remove('hidden');
    } else {
      collapsedBadgeEl.textContent = '';
      collapsedBadgeEl.classList.add('hidden');
    }
  }

  function renderAiPill() {
    const enabled = aiState.enabled !== undefined ? Boolean(aiState.enabled) : getLocalAiEnabled();
    const rawStatus = String(aiState.status || '').toLowerCase();

    aiPillEl.classList.remove('is-ready', 'is-loading', 'is-fallback', 'is-off');

    if (!enabled || rawStatus === 'off' || rawStatus === 'disabled') {
      aiPillEl.classList.add('is-off');
      aiPillEl.dataset.status = 'off';
      aiPillEl.textContent = t('chat.aiOff');
      aiPillEl.title = t('chat.aiOff');
      return;
    }

    if (rawStatus === 'loading' || rawStatus === 'downloading' || rawStatus === 'warming') {
      const pct = normalizeProgressPct(aiState.progress);
      aiPillEl.classList.add('is-loading');
      aiPillEl.dataset.status = 'loading';
      aiPillEl.textContent = pct !== null ? `⚡ IA ${pct}%` : t('chat.aiLoading');
      aiPillEl.title = t('chat.aiLoading');
      return;
    }

    if (rawStatus === 'ready') {
      aiPillEl.classList.add('is-ready');
      aiPillEl.dataset.status = 'ready';
      aiPillEl.textContent = `⚡ ${t('chat.aiReady')}`;
      aiPillEl.title = aiState.device ? `${t('chat.aiReady')} (${aiState.device})` : t('chat.aiReady');
      return;
    }

    aiPillEl.classList.add('is-fallback');
    aiPillEl.dataset.status = 'fallback';
    aiPillEl.textContent = t('chat.aiFallback');
    aiPillEl.title = t('chat.aiFallback');
  }

  function renderTargets() {
    targetsEl.replaceChildren();
    countEl.textContent = nearbyNpcs.length > 0 ? `(${nearbyNpcs.length} perto)` : '';

    if (nearbyNpcs.length === 0) {
      const emptyEl = document.createElement('span');
      emptyEl.className = 'npc-chat-empty';
      emptyEl.textContent = t('chat.noOneNear');
      targetsEl.appendChild(emptyEl);
      return;
    }

    for (const npc of nearbyNpcs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'npc-chat-target';
      const isActive = npc.id === activeNpcId;
      btn.classList.toggle('active', isActive);
      btn.dataset.npcId = String(npc.id);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');

      const unread = unreadByNpc.get(npc.id) || 0;
      if (unread > 0) {
        btn.classList.add('has-unread');
      }

      const iconEl = document.createElement('span');
      iconEl.className = 'npc-chat-target-species';
      iconEl.textContent = getSpeciesIcon(npc.species);

      const nameEl = document.createElement('span');
      nameEl.className = 'npc-chat-target-name';
      nameEl.textContent = npc.name || npc.title || String(npc.id);

      const metaParts = [];
      if (npc.job) metaParts.push(String(npc.job));
      const affinityVal = Number.isFinite(Number(npc.affinity)) ? Math.round(Number(npc.affinity)) : null;

      btn.append(iconEl, nameEl);

      if (metaParts.length > 0) {
        const jobEl = document.createElement('span');
        jobEl.className = 'npc-chat-target-job';
        jobEl.textContent = metaParts.join(' · ');
        btn.appendChild(jobEl);
      }

      if (affinityVal !== null) {
        const affEl = document.createElement('span');
        affEl.className = 'npc-chat-target-affinity';
        affEl.textContent = `♥ ${affinityVal}`;
        affEl.title = `${t('chat.affinity')}: ${affinityVal}`;
        btn.appendChild(affEl);
      }

      const titleBits = [npc.name, npc.title, npc.job].filter(Boolean);
      if (affinityVal !== null) titleBits.push(`${t('chat.affinity')} ♥ ${affinityVal}`);
      btn.title = titleBits.join(' · ');

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (activeNpcId !== npc.id) {
          activeNpcId = npc.id;
          clearedAfterWalkAway = false;
        }
        unreadByNpc.delete(npc.id);
        renderAll();
      });

      targetsEl.appendChild(btn);
    }
  }

  function renderLog() {
    logEl.replaceChildren();

    if (activeNpcId === null || activeNpcId === undefined) {
      return;
    }

    const activeNpc = getActiveNpc();
    const entries = logsByNpc.get(activeNpcId) || [];

    for (const entry of entries) {
      const itemEl = document.createElement('div');
      itemEl.className = `npc-chat-msg ${entry.isPlayer ? 'is-player' : 'is-npc'}`;

      const headEl = document.createElement('div');
      headEl.className = 'npc-chat-msg-head';

      const senderEl = document.createElement('span');
      senderEl.className = 'npc-chat-msg-sender';
      senderEl.textContent = entry.isPlayer
        ? (entry.senderName || t('chat.you'))
        : (entry.senderName || activeNpc?.name || 'NPC');

      const metaEl = document.createElement('span');
      metaEl.className = 'npc-chat-msg-meta';

      const timeStr = formatTime(entry.timestamp);
      if (timeStr) {
        const timeEl = document.createElement('span');
        timeEl.className = 'npc-chat-msg-time';
        timeEl.textContent = timeStr;
        metaEl.appendChild(timeEl);
      }

      if (entry.source) {
        const srcNorm = String(entry.source).toLowerCase();
        if (srcNorm === 'llm' || srcNorm === 'ai' || srcNorm === 'local_ai') {
          const srcEl = document.createElement('span');
          srcEl.className = 'npc-chat-msg-source';
          srcEl.textContent = '⚡';
          srcEl.title = String(entry.source);
          metaEl.appendChild(srcEl);
        }
      }

      headEl.append(senderEl, metaEl);

      const textEl = document.createElement('div');
      textEl.className = 'npc-chat-msg-text';
      textEl.textContent = entry.text;

      itemEl.append(headEl, textEl);
      logEl.appendChild(itemEl);
    }

    logEl.scrollTop = logEl.scrollHeight;
  }

  function renderChips() {
    chipsEl.replaceChildren();

    if (activeNpcId === null || activeNpcId === undefined) {
      chipsEl.classList.add('hidden');
      return;
    }

    const chips = (chipsByNpc.get(activeNpcId) || []).slice(0, MAX_CHIPS);
    if (chips.length === 0) {
      chipsEl.classList.add('hidden');
      return;
    }

    chipsEl.classList.remove('hidden');

    for (const chip of chips) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'npc-chat-chip';
      if (chip.id !== undefined) btn.dataset.chipId = String(chip.id);
      if (chip.action !== undefined) btn.dataset.chipAction = String(chip.action);
      btn.textContent = String(chip.label ?? chip.text ?? '');

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (activeNpcId === null || activeNpcId === undefined) return;
        const targetId = activeNpcId;
        if (typeof onChipAction === 'function') {
          onChipAction({ npcId: targetId, chip });
        } else if (!chip.action && chip.text) {
          onSendMessage?.({ npcId: targetId, text: String(chip.text) });
        }
        resetIdleTimer();
      });

      chipsEl.appendChild(btn);
    }
  }

  function renderInputState() {
    const activeNpc = getActiveNpc();
    const hasTarget = Boolean(activeNpc);
    inputEl.disabled = !hasTarget;
    sendBtnEl.disabled = !hasTarget;
    inputEl.placeholder = hasTarget
      ? t('chat.talkingTo', { name: activeNpc.name || activeNpc.title || '' })
      : (nearbyNpcs.length > 0 ? t('chat.placeholder') : t('chat.noOneNear'));
    sendBtnEl.textContent = t('chat.send');
    collapseBtnEl.title = t('chat.toggleClose');
    collapseBtnEl.setAttribute('aria-label', t('chat.toggleClose'));
    collapsedBtnEl.title = t('chat.toggleOpen');
    collapsedBtnEl.setAttribute('aria-label', t('chat.toggleOpen'));
    panelEl.setAttribute('aria-label', t('chat.title'));
  }

  function renderAll() {
    if (destroyed) return;
    renderCollapsedState();
    renderTargets();
    renderAiPill();
    renderLog();
    renderChips();
    renderInputState();
  }

  function clearIdleTimer() {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }

  function resetIdleTimer() {
    clearIdleTimer();
    if (destroyed || isCollapsed) return;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (destroyed || isCollapsed) return;
      if (isInputFocused() || isHovered) {
        resetIdleTimer();
        return;
      }
      setCollapsed(true);
    }, IDLE_CLOSE_MS);
    idleTimer.unref?.();
  }

  function setCollapsed(nextCollapsed) {
    isCollapsed = Boolean(nextCollapsed);
    if (!isCollapsed && activeNpcId !== null && activeNpcId !== undefined) {
      unreadByNpc.delete(activeNpcId);
    }
    if (isCollapsed) {
      clearIdleTimer();
    } else {
      resetIdleTimer();
    }
    renderCollapsedState();
    renderTargets();
    syncBackNavigation();
  }

  function submitCurrentInput() {
    const text = inputEl.value.trim();
    if (!text) return false;
    if (activeNpcId === null || activeNpcId === undefined) return false;
    const targetId = activeNpcId;
    inputEl.value = '';
    onSendMessage?.({ npcId: targetId, text });
    if (typeof document !== 'undefined' && document.activeElement === inputEl) {
      inputEl.blur();
    }
    resetIdleTimer();
    return true;
  }

  // Event listeners
  function handleCollapsedClick(e) {
    e.stopPropagation();
    setCollapsed(false);
  }

  function handleCollapseClick(e) {
    e.stopPropagation();
    if (document.activeElement === inputEl) {
      inputEl.blur();
    }
    setCollapsed(true);
  }

  function handleSendClick(e) {
    e.stopPropagation();
    submitCurrentInput();
  }

  function handleInputKeyDown(e) {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!submitCurrentInput()) {
        inputEl.blur();
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      inputEl.blur();
      setCollapsed(true);
    }
  }

  function handlePanelMouseEnter() {
    isHovered = true;
    clearIdleTimer();
  }

  function handlePanelMouseLeave() {
    isHovered = false;
    resetIdleTimer();
  }

  function handleInputBlur() {
    resetIdleTimer();
  }

  function handleInputFocus() {
    clearIdleTimer();
  }

  function handleInputKeyUpOrPress(e) {
    e.stopPropagation();
  }

  function stopCanvasPointerLeak(e) {
    e.stopPropagation();
  }

  function handleSizeToggleClick(e) {
    e.stopPropagation();
    const isMobile = typeof window !== 'undefined' && window.innerWidth <= MOBILE_BREAKPOINT_PX;
    let nextMode;
    if (isMobile) {
      nextMode = sizeMode === 'large' ? 'normal' : 'large';
    } else if (sizeMode === 'normal') {
      nextMode = 'large';
    } else if (sizeMode === 'large') {
      nextMode = 'compact';
    } else {
      nextMode = 'normal';
    }
    applySizePreset(nextMode, { persist: true });
    resetIdleTimer();
  }

  function handleResizePointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    resizeHandleEl.setPointerCapture?.(e.pointerId);
    resizeDrag = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startW: panelEl.offsetWidth,
      startH: panelEl.offsetHeight
    };
    clearIdleTimer();
  }

  function handleResizePointerMove(e) {
    if (!resizeDrag || (e.pointerId !== undefined && e.pointerId !== resizeDrag.pointerId)) return;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const newW = Math.max(320, Math.min(vw - 28, 680, resizeDrag.startW + (e.clientX - resizeDrag.startX)));
    const newH = Math.max(240, Math.min(Math.round(vh * 0.75), resizeDrag.startH + (resizeDrag.startY - e.clientY)));
    sizeMode = 'custom';
    panelEl.classList.remove('size-compact', 'size-normal', 'size-large');
    panelEl.style.width = `${Math.round(newW)}px`;
    panelEl.style.height = `${Math.round(newH)}px`;
    updateSizeButton();
  }

  function finishResizeDrag(e) {
    if (!resizeDrag || (e.pointerId !== undefined && e.pointerId !== resizeDrag.pointerId)) return;
    const pid = resizeDrag.pointerId;
    resizeDrag = null;
    try {
      if (resizeHandleEl.hasPointerCapture?.(pid)) {
        resizeHandleEl.releasePointerCapture(pid);
      } else {
        resizeHandleEl.releasePointerCapture?.(pid);
      }
    } catch {
      // Ignore if capture already released
    }
    const w = Math.round(parseFloat(panelEl.style.width) || panelEl.offsetWidth);
    const h = Math.round(parseFloat(panelEl.style.height) || panelEl.offsetHeight);
    saveChatSizePreference({ mode: 'custom', w, h });
    resetIdleTimer();
  }

  collapsedBtnEl.addEventListener('click', handleCollapsedClick);
  collapsedBtnEl.addEventListener('pointerdown', stopCanvasPointerLeak);
  collapsedBtnEl.addEventListener('mousedown', stopCanvasPointerLeak);

  sizeBtnEl.addEventListener('click', handleSizeToggleClick);
  sizeBtnEl.addEventListener('pointerdown', stopCanvasPointerLeak);
  sizeBtnEl.addEventListener('mousedown', stopCanvasPointerLeak);

  resizeHandleEl.addEventListener('pointerdown', handleResizePointerDown);
  resizeHandleEl.addEventListener('mousedown', stopCanvasPointerLeak);
  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', handleResizePointerMove);
    window.addEventListener('pointerup', finishResizeDrag);
    window.addEventListener('pointercancel', finishResizeDrag);
  }

  collapseBtnEl.addEventListener('click', handleCollapseClick);
  sendBtnEl.addEventListener('click', handleSendClick);

  inputEl.addEventListener('keydown', handleInputKeyDown);
  inputEl.addEventListener('keyup', handleInputKeyUpOrPress);
  inputEl.addEventListener('keypress', handleInputKeyUpOrPress);
  inputEl.addEventListener('blur', handleInputBlur);
  inputEl.addEventListener('focus', handleInputFocus);

  panelEl.addEventListener('pointerdown', stopCanvasPointerLeak);
  panelEl.addEventListener('mousedown', stopCanvasPointerLeak);
  panelEl.addEventListener('wheel', stopCanvasPointerLeak, { passive: true });
  panelEl.addEventListener('mouseenter', handlePanelMouseEnter);
  panelEl.addEventListener('mouseleave', handlePanelMouseLeave);

  const unsubscribeLocale = onLocaleChange(() => {
    updateTexts();
  });

  /**
   * Update nearby NPCs within proximity (`<= 5.5` tiles).
   * @param {Array<{ id: string, name?: string, title?: string, species?: string, job?: string, affinity?: number }>} list
   */
  function setNearbyNpcs(list) {
    if (destroyed) return;
    const nextList = Array.isArray(list) ? list.filter((item) => item && item.id !== undefined && item.id !== null) : [];
    const nextSig = buildNearbySignature(nextList);

    const prevActiveId = activeNpcId;
    const stillNearby = prevActiveId !== null && prevActiveId !== undefined
      ? nextList.some((npc) => npc.id === prevActiveId)
      : false;

    let nextActiveId = prevActiveId;
    if (nextList.length === 0) {
      nextActiveId = null;
      clearedAfterWalkAway = false;
    } else if (!stillNearby) {
      if (prevActiveId !== null && prevActiveId !== undefined) {
        // Active NPC walked away while others remain nearby: clear target gently
        nextActiveId = null;
        clearedAfterWalkAway = true;
      } else if (!clearedAfterWalkAway) {
        // No target selected yet: auto-select closest
        nextActiveId = nextList[0].id;
      }
    }

    if (nextSig === lastNearbySignature && nextActiveId === prevActiveId) {
      return;
    }

    nearbyNpcs = nextList;
    lastNearbySignature = nextSig;
    activeNpcId = nextActiveId;

    if (!isCollapsed && activeNpcId !== null && activeNpcId !== undefined) {
      unreadByNpc.delete(activeNpcId);
    }

    renderCollapsedState();
    renderTargets();
    renderLog();
    renderChips();
    renderInputState();
  }

  /**
   * Append a message to a specific NPC's conversation log.
   * @param {object} msg
   * @param {string} msg.npcId
   * @param {string} [msg.senderName]
   * @param {boolean} [msg.isPlayer]
   * @param {string} msg.text
   * @param {string} [msg.source]
   * @param {number|Date} [msg.timestamp]
   */
  function appendMessage({ npcId, senderName = null, isPlayer = false, text = '', source = null, timestamp = Date.now() } = {}) {
    if (destroyed) return;
    if (npcId === undefined || npcId === null) return;
    const cleanText = String(text ?? '').trim();
    if (!cleanText) return;

    const existing = logsByNpc.get(npcId) || [];
    const nextLog = existing.concat({
      senderName: senderName ? String(senderName) : null,
      isPlayer: Boolean(isPlayer),
      text: cleanText,
      source: source ? String(source) : null,
      timestamp: timestamp instanceof Date ? timestamp.getTime() : Number(timestamp) || Date.now()
    });

    if (nextLog.length > MAX_LOG_MESSAGES) {
      nextLog.splice(0, nextLog.length - MAX_LOG_MESSAGES);
    }
    logsByNpc.set(npcId, nextLog);

    if (!isPlayer && (isCollapsed || npcId !== activeNpcId)) {
      unreadByNpc.set(npcId, (unreadByNpc.get(npcId) || 0) + 1);
      renderCollapsedState();
      renderTargets();
    }

    if (npcId === activeNpcId) {
      renderLog();
    }
    if (!isCollapsed) {
      resetIdleTimer();
    }
  }

  /**
   * Store and render up to 3 contextual quick-reply chips for an NPC.
   * @param {string} npcId
   * @param {Array<{ id?: string, label?: string, text?: string, action?: string }>} chips
   */
  function setChips(npcId, chips) {
    if (destroyed) return;
    if (npcId === undefined || npcId === null) return;
    const normalized = Array.isArray(chips) ? chips.slice(0, MAX_CHIPS) : [];
    chipsByNpc.set(npcId, normalized);
    if (npcId === activeNpcId) {
      renderChips();
    }
  }

  /**
   * Update the header AI status pill.
   * @param {{ status?: string, progress?: number | null, device?: string, enabled?: boolean }} [nextState]
   */
  function setAiState({ status, progress = null, device = '', enabled } = {}) {
    if (destroyed) return;
    aiState = {
      status: status !== undefined ? status : aiState.status,
      progress: progress !== undefined ? progress : aiState.progress,
      device: device !== undefined ? device : aiState.device,
      enabled: enabled !== undefined ? enabled : aiState.enabled
    };
    renderAiPill();
  }

  /**
   * Expand the chat panel if collapsed and focus the text input.
   */
  function focusInput() {
    if (destroyed) return;
    if (isCollapsed) {
      setCollapsed(false);
    }
    if ((activeNpcId === null || activeNpcId === undefined) && nearbyNpcs.length > 0) {
      activeNpcId = nearbyNpcs[0].id;
      clearedAfterWalkAway = false;
      unreadByNpc.delete(activeNpcId);
      renderAll();
    }
    if (!inputEl.disabled) {
      inputEl.focus();
    } else {
      resetIdleTimer();
    }
  }

  /**
   * Whether the chat text input currently holds DOM focus.
   * @returns {boolean}
   */
  function isInputFocused() {
    return typeof document !== 'undefined' && document.activeElement === inputEl;
  }

  /**
   * Refresh all localized strings in the chat UI.
   */
  function updateTexts() {
    if (destroyed) return;
    renderAll();
  }

  /**
   * Unsubscribe listeners and remove DOM nodes.
   */
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    unregisterBackHandler();
    clearIdleTimer();
    resizeDrag = null;
    unsubscribeLocale();
    collapsedBtnEl.removeEventListener('click', handleCollapsedClick);
    collapsedBtnEl.removeEventListener('pointerdown', stopCanvasPointerLeak);
    collapsedBtnEl.removeEventListener('mousedown', stopCanvasPointerLeak);
    sizeBtnEl.removeEventListener('click', handleSizeToggleClick);
    sizeBtnEl.removeEventListener('pointerdown', stopCanvasPointerLeak);
    sizeBtnEl.removeEventListener('mousedown', stopCanvasPointerLeak);
    resizeHandleEl.removeEventListener('pointerdown', handleResizePointerDown);
    resizeHandleEl.removeEventListener('mousedown', stopCanvasPointerLeak);
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointermove', handleResizePointerMove);
      window.removeEventListener('pointerup', finishResizeDrag);
      window.removeEventListener('pointercancel', finishResizeDrag);
    }
    collapseBtnEl.removeEventListener('click', handleCollapseClick);
    sendBtnEl.removeEventListener('click', handleSendClick);
    inputEl.removeEventListener('keydown', handleInputKeyDown);
    inputEl.removeEventListener('keyup', handleInputKeyUpOrPress);
    inputEl.removeEventListener('keypress', handleInputKeyUpOrPress);
    inputEl.removeEventListener('blur', handleInputBlur);
    inputEl.removeEventListener('focus', handleInputFocus);
    panelEl.removeEventListener('pointerdown', stopCanvasPointerLeak);
    panelEl.removeEventListener('mousedown', stopCanvasPointerLeak);
    panelEl.removeEventListener('wheel', stopCanvasPointerLeak);
    panelEl.removeEventListener('mouseenter', handlePanelMouseEnter);
    panelEl.removeEventListener('mouseleave', handlePanelMouseLeave);
    panelEl.remove();
    collapsedBtnEl.remove();
    logsByNpc.clear();
    chipsByNpc.clear();
    unreadByNpc.clear();
  }

  // Voltar do Android recolhe o chat expandido em vez de sair.
  const unregisterBackHandler = registerBackHandler('npc-chat', {
    priority: 20,
    isOpen: () => !destroyed && !isCollapsed,
    close: () => setCollapsed(true)
  });

  // Initial render
  restoreSavedSize();
  renderAll();

  return {
    setNearbyNpcs,
    appendMessage,
    setChips,
    setAiState,
    focusInput,
    isInputFocused,
    updateTexts,
    destroy,
    getActiveNpcId: () => activeNpcId,
    setCollapsed
  };
}
