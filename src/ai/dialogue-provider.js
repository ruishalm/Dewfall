/**
 * DewKeeper NPC Dialogue Provider
 * Bridges the instant deterministic Micro-RAG engine (`src/sim/npc-dialogue.js`)
 * with the optional local browser Web Worker (`src/ai/npc-llm-worker.js`).
 *
 * Safe in both browser (Web Worker) and Node.js (headless/test) environments.
 */

import { getLocale, getLocalAiEnabled, onAiToggleChange } from '../i18n/locale.js';
import { generateInstantReply, buildLlmMessages } from '../sim/npc-dialogue.js';

const DEFAULT_TIMEOUT_MS = 8000;
const MAX_REPLY_CHARS = 240;
const UNLOAD_TERMINATE_DELAY_MS = 150;

const VALID_STATUSES = new Set(['disabled', 'idle', 'loading', 'ready', 'fallback', 'error']);
const VALID_DEVICES = new Set(['webgpu', 'wasm']);

/**
 * Clamp numeric progress to 0..100.
 * @param {unknown} value
 * @returns {number | null}
 */
function normalizeProgress(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Normalize reported inference backend device.
 * @param {unknown} value
 * @returns {'webgpu' | 'wasm' | null | undefined}
 */
function normalizeDevice(value) {
  if (value === null) return null;
  if (typeof value === 'string' && VALID_DEVICES.has(value)) {
    return /** @type {'webgpu' | 'wasm'} */ (value);
  }
  return undefined;
}

/**
 * Clean and constrain an LLM reply to <= 240 chars without mid-word cuts.
 * @param {unknown} rawText
 * @param {number} [maxChars=240]
 * @returns {string}
 */
function cleanAiReply(rawText, maxChars = MAX_REPLY_CHARS) {
  if (typeof rawText !== 'string') return '';

  let text = rawText
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[`*_~]/g, '')
    .trim();

  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1).trim();
  }

  if (!text) return '';
  if (text.length <= maxChars) return text;

  const sliced = text.slice(0, maxChars).trimEnd();
  let lastSentenceEnd = -1;
  for (let i = sliced.length - 1; i >= 0; i -= 1) {
    const ch = sliced[i];
    if (ch === '.' || ch === '!' || ch === '?' || ch === '…') {
      lastSentenceEnd = i;
      break;
    }
  }

  if (lastSentenceEnd >= Math.floor(maxChars * 0.25)) {
    return sliced.slice(0, lastSentenceEnd + 1).trim();
  }

  const wordBudget = text.slice(0, Math.max(1, maxChars - 3));
  const lastSpace = wordBudget.lastIndexOf(' ');
  const base = lastSpace > 20 ? wordBudget.slice(0, lastSpace) : wordBudget;
  return `${base.trimEnd()}...`;
}

/**
 * Reject malformed HTML tags, bracket/symbol soup, and runaway uppercase/gibberish tokens
 * produced by small quantized models so we cleanly fall back to the instant engine.
 *
 * @param {string} text
 * @returns {boolean}
 */
export function isCoherentReply(text) {
  const clean = typeof text === 'string' ? text.trim() : '';
  if (clean.length < 3) return false;
  if (/como posso (te )?(ajudar|auxiliar)|estou aqui para ajudar|em que posso ajudar|posso te auxiliar|prazer em ajud[aá]-?lo|prazer em ajudar|gostaria de conversar sobre alguma coisa|alguma coisa espec[ií]fica|guia detalhado|em seus esfor[cç]os|como assistente|how can i (help|assist) you|i am here to help|pleasure to help|detailed guide|anything specific|as an ai/i.test(clean)) return false;
  if (/<\/?[a-z]/i.test(clean) || /[<>]{2,}/.test(clean)) return false;
  if (/[(){}\[\]<>\\/|]{3,}/.test(clean)) return false;
  if (/[a-zA-Z]{22,}/.test(clean)) return false;
  if (clean.length > 20 && clean === clean.toUpperCase() && !/[a-zà-öø-ÿ]/.test(clean)) return false;

  const weirdChars = clean.replace(/[A-Za-zÀ-ÖØ-öø-ÿ0-9\s.,!?;:'"…\-–—%]/g, '');
  if (weirdChars.length / clean.length > 0.22) return false;

  return true;
}

/**
 * Create a dialogue provider managing instant deterministic replies and optional local AI.
 *
 * @param {{ onStatusChange?: (state: { status: string, progress: number, device: 'webgpu' | 'wasm' | null, enabled: boolean }) => void }} [options]
 */
export function createDialogueProvider({ onStatusChange } = {}) {
  let status = getLocalAiEnabled() ? 'idle' : 'disabled';
  let progress = 0;
  /** @type {'webgpu' | 'wasm' | null} */
  let device = null;

  /** @type {Worker | null} */
  let worker = null;
  let disposed = false;
  let nextRequestId = 0;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let unloadTimer = null;

  /** @type {Map<number, { resolve: (text: string) => void, reject: (err: Error) => void, timer: ReturnType<typeof setTimeout> }>} */
  const pendingRequests = new Map();

  function getState() {
    return {
      status,
      progress,
      device,
      enabled: getLocalAiEnabled()
    };
  }

  function notifyStatus() {
    if (typeof onStatusChange !== 'function') return;
    try {
      onStatusChange(getState());
    } catch {
      // Never let UI listener errors break dialogue orchestration.
    }
  }

  function updateState(patch = {}) {
    let changed = false;

    if (typeof patch.status === 'string' && VALID_STATUSES.has(patch.status) && patch.status !== status) {
      status = patch.status;
      changed = true;
    }

    const nextProgress = normalizeProgress(patch.progress);
    if (nextProgress !== null && nextProgress !== progress) {
      progress = nextProgress;
      changed = true;
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'device')) {
      const nextDevice = normalizeDevice(patch.device);
      if (nextDevice !== undefined && nextDevice !== device) {
        device = nextDevice;
        changed = true;
      }
    }

    if (changed) {
      notifyStatus();
    }
  }

  function clearUnloadTimer() {
    if (unloadTimer !== null) {
      clearTimeout(unloadTimer);
      unloadTimer = null;
    }
  }

  function rejectAllPending(reason) {
    for (const [id, entry] of pendingRequests.entries()) {
      clearTimeout(entry.timer);
      pendingRequests.delete(id);
      entry.reject(reason);
    }
  }

  function terminateWorker() {
    if (!worker) return;
    const target = worker;
    worker = null;
    try {
      target.onmessage = null;
      target.onerror = null;
      target.onmessageerror = null;
      target.terminate();
    } catch {
      // Ignore cleanup errors on already-closed workers.
    }
  }

  function settlePending(id, isError, payload) {
    const entry = pendingRequests.get(id);
    if (!entry) return false;
    clearTimeout(entry.timer);
    pendingRequests.delete(id);
    if (isError) {
      entry.reject(payload instanceof Error ? payload : new Error(String(payload || 'Worker error')));
    } else {
      entry.resolve(typeof payload === 'string' ? payload : '');
    }
    return true;
  }

  function handleWorkerMessage(event) {
    if (disposed) return;
    const msg = event?.data;
    if (!msg || typeof msg !== 'object') return;

    const msgId = msg.id ?? msg.requestId;
    const hasPendingId = msgId !== undefined && msgId !== null && pendingRequests.has(msgId);

    if (hasPendingId) {
      if (msg.type === 'error') {
        settlePending(msgId, true, msg.error || msg.message || 'Generation failed');
        return;
      }
      if (
        msg.type === 'result' ||
        msg.type === 'generated' ||
        msg.type === 'response' ||
        msg.type === 'generate_result' ||
        typeof msg.text === 'string' ||
        typeof msg.reply === 'string'
      ) {
        const rawText = msg.text ?? msg.reply ?? msg.content ?? msg.output ?? '';
        settlePending(msgId, false, rawText);
        return;
      }
    }

    if (
      (msgId === undefined || msgId === null) &&
      pendingRequests.size === 1 &&
      (msg.type === 'result' ||
        msg.type === 'generated' ||
        msg.type === 'response' ||
        msg.type === 'generate_result')
    ) {
      const onlyId = pendingRequests.keys().next().value;
      const rawText = msg.text ?? msg.reply ?? msg.content ?? msg.output ?? '';
      settlePending(onlyId, false, rawText);
      return;
    }

    switch (msg.type) {
      case 'status': {
        if (!getLocalAiEnabled() && msg.status !== 'disabled') return;
        const nextDevice = Object.prototype.hasOwnProperty.call(msg, 'device') ? msg.device : device;
        updateState({
          status: msg.status,
          progress: msg.progress,
          device: nextDevice
        });
        if (msg.status === 'fallback' || msg.status === 'error') {
          rejectAllPending(new Error(msg.error || `Worker entered ${msg.status} state`));
        }
        break;
      }
      case 'loading': {
        if (!getLocalAiEnabled()) return;
        updateState({
          status: 'loading',
          progress: msg.progress,
          ...(Object.prototype.hasOwnProperty.call(msg, 'device') ? { device: msg.device } : {})
        });
        break;
      }
      case 'progress': {
        if (!getLocalAiEnabled()) return;
        let pct = normalizeProgress(msg.progress);
        if (pct === null && typeof msg.loaded === 'number' && typeof msg.total === 'number' && msg.total > 0) {
          pct = normalizeProgress((msg.loaded / msg.total) * 100);
        }
        updateState({
          status: status === 'ready' ? 'ready' : 'loading',
          progress: pct ?? progress
        });
        break;
      }
      case 'ready': {
        if (!getLocalAiEnabled()) return;
        updateState({
          status: 'ready',
          progress: 100,
          device: Object.prototype.hasOwnProperty.call(msg, 'device') ? msg.device : device
        });
        break;
      }
      case 'fallback': {
        rejectAllPending(new Error(msg.reason || 'Worker entered fallback mode'));
        if (getLocalAiEnabled()) {
          updateState({ status: 'fallback', device: null });
        }
        break;
      }
      case 'error': {
        rejectAllPending(new Error(msg.error || msg.message || 'Worker error'));
        if (getLocalAiEnabled() && status !== 'ready') {
          updateState({ status: 'error', device: null });
        }
        break;
      }
      case 'unloaded': {
        if (!getLocalAiEnabled()) {
          clearUnloadTimer();
          terminateWorker();
        }
        break;
      }
      default:
        break;
    }
  }

  function handleWorkerError(err) {
    if (disposed) return;
    rejectAllPending(new Error(err?.message || 'Worker execution failed'));
    terminateWorker();
    if (getLocalAiEnabled()) {
      updateState({ status: 'error', progress: 0, device: null });
    }
  }

  function ensureWorker() {
    if (disposed || !getLocalAiEnabled() || typeof Worker === 'undefined') {
      return null;
    }
    if (worker) return worker;

    try {
      const created = new Worker(new URL('./npc-llm-worker.js', import.meta.url), {
        type: 'module'
      });
      created.onmessage = handleWorkerMessage;
      created.onerror = handleWorkerError;
      created.onmessageerror = handleWorkerError;
      worker = created;
      return worker;
    } catch {
      worker = null;
      return null;
    }
  }

  /**
   * Lazily spawn the local AI Web Worker and begin preloading the model.
   * Safe to call multiple times idempotently.
   */
  function preload() {
    if (disposed) return getState();

    if (!getLocalAiEnabled()) {
      if (status !== 'disabled') {
        updateState({ status: 'disabled', progress: 0, device: null });
      }
      return getState();
    }

    clearUnloadTimer();

    if (typeof Worker === 'undefined') {
      if (status !== 'fallback') {
        updateState({ status: 'fallback', progress: 0, device: null });
      }
      return getState();
    }

    if (worker && (status === 'loading' || status === 'ready')) {
      return getState();
    }

    if (status === 'error' && worker) {
      terminateWorker();
    }

    const activeWorker = ensureWorker();
    if (!activeWorker) {
      updateState({ status: 'fallback', progress: 0, device: null });
      return getState();
    }

    updateState({ status: 'loading', progress: 0 });
    try {
      activeWorker.postMessage({ type: 'preload' });
    } catch {
      terminateWorker();
      updateState({ status: 'error', progress: 0, device: null });
    }

    return getState();
  }

  function requestWorkerGeneration(messages, timeoutMs) {
    if (!worker || status !== 'ready' || disposed) {
      return Promise.reject(new Error('Local AI worker is not ready'));
    }

    const effectiveTimeout =
      typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
        ? timeoutMs
        : DEFAULT_TIMEOUT_MS;

    const id = ++nextRequestId;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!pendingRequests.has(id)) return;
        pendingRequests.delete(id);
        reject(new Error(`Local AI generation timed out after ${effectiveTimeout}ms`));
      }, effectiveTimeout);
      timer.unref?.();

      pendingRequests.set(id, { resolve, reject, timer });

      try {
        worker.postMessage({
          type: 'generate',
          requestId: id,
          id,
          messages
        });
      } catch (err) {
        clearTimeout(timer);
        pendingRequests.delete(id);
        reject(err instanceof Error ? err : new Error('Failed to post generate message'));
      }
    });
  }

  /**
   * Ask an NPC a dialogue turn.
   * Always executes the deterministic instant engine first, and upgrades the reply
   * with local AI output only when the worker is enabled, ready, and responds cleanly in time.
   */
  async function askNpc({
    npc,
    world,
    playerText = '',
    locale,
    history = [],
    playerProfile,
    timeoutMs = DEFAULT_TIMEOUT_MS
  } = {}) {
    const resolvedLocale = locale || getLocale();
    const instant = generateInstantReply({
      npc,
      world,
      playerText,
      locale: resolvedLocale,
      playerProfile
    });

    const instantResponse = {
      text: instant.replyText,
      chips: instant.chips,
      topic: instant.topic,
      source: 'instant',
      usedFacts: instant.usedFacts,
      tone: instant.tone,
      action: instant.action || null,
      intentKind: instant.intentKind || null
    };

    if (instant.action === 'open_trade' || instant.action === 'accept_visitor' || instant.action === 'shelter_refugee') {
      return instantResponse;
    }

    if (disposed || !getLocalAiEnabled() || status !== 'ready' || !worker) {
      return instantResponse;
    }

    const messages = buildLlmMessages({
      npc,
      world,
      playerText,
      locale: resolvedLocale,
      history,
      playerProfile
    });

    try {
      const rawAiText = await requestWorkerGeneration(messages, timeoutMs);
      const aiText = cleanAiReply(rawAiText, MAX_REPLY_CHARS);
      if (aiText && isCoherentReply(aiText)) {
        return {
          text: aiText,
          chips: instant.chips,
          topic: instant.topic,
          source: 'local_ai',
          usedFacts: instant.usedFacts,
          tone: instant.tone,
          action: instant.action || null,
          intentKind: instant.intentKind || null
        };
      }
    } catch {
      // Silently fall back to deterministic instant reply on timeout or worker error.
    }

    return instantResponse;
  }

  const unsubscribeToggle = onAiToggleChange((enabled) => {
    if (disposed) return;

    if (enabled) {
      if (status === 'disabled') {
        updateState({ status: 'idle', progress: 0 });
      }
      preload();
      return;
    }

    clearUnloadTimer();
    rejectAllPending(new Error('Local AI disabled'));
    updateState({ status: 'disabled', progress: 0, device: null });

    if (worker) {
      try {
        worker.postMessage({ type: 'unload' });
      } catch {
        // Ignore postMessage failure if worker is already closing.
      }
      const unloadingWorker = worker;
      unloadTimer = setTimeout(() => {
        unloadTimer = null;
        if (worker === unloadingWorker && !getLocalAiEnabled()) {
          terminateWorker();
        }
      }, UNLOAD_TERMINATE_DELAY_MS);
      unloadTimer.unref?.();
    }
  });

  function dispose() {
    if (disposed) return;
    disposed = true;
    clearUnloadTimer();
    unsubscribeToggle();
    rejectAllPending(new Error('Dialogue provider disposed'));
    terminateWorker();
  }

  return {
    preload,
    getState,
    askNpc,
    dispose
  };
}
