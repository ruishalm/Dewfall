/**
 * DewKeeper Internationalization (i18n) & Local AI Preference Store.
 * Zero-dependency ES module safe for both browser and Node.js test environments.
 */

const LANG_STORAGE_KEY = 'dewfall_lang_v1';
const LOCAL_AI_STORAGE_KEY = 'dewfall_local_ai_v2';
const DEFAULT_LOCALE = 'pt-BR';

/**
 * Supported locale codes in display order.
 * @type {readonly ['pt-BR', 'en', 'es']}
 */
export const SUPPORTED_LOCALES = Object.freeze(['pt-BR', 'en', 'es']);

/**
 * Short UI labels for each supported locale.
 * @type {Readonly<Record<'pt-BR' | 'en' | 'es', string>>}
 */
export const LOCALE_LABELS = Object.freeze({
  'pt-BR': 'PT-BR',
  en: 'EN',
  es: 'ES'
});

const LANGUAGE_NAMES = Object.freeze({
  'pt-BR': 'Portuguese (Brazilian)',
  en: 'English',
  es: 'Spanish'
});

/**
 * Translation dictionaries keyed by locale code.
 * @type {Record<'pt-BR' | 'en' | 'es', Record<string, string>>}
 */
const DICTIONARIES = {
  'pt-BR': {
    'landing.langLabel': 'Idioma',
    'landing.aiLabel': 'IA Local (NPCs)',
    'landing.aiHint': 'Gera falas vivas localmente no navegador; se desligada, usa falas clássicas da vila.',
    'landing.aiHintMobile': 'No celular, a IA local começa desligada para evitar travamentos por falta de memória. O modo clássico responde na hora!',
    'landing.aiMobileConfirm': 'No celular, a IA local (~350MB) pode fechar o navegador por falta de memória. Deseja ativar mesmo assim?',
    'landing.aiOn': 'Ativada',
    'landing.aiOff': 'Desativada',
    'landing.controlsLabel': 'Controles',
    'landing.controlsMove': 'WASD — Andar',
    'landing.controlsInteract': 'F — Interagir/Comércio',
    'landing.controlsRotate': 'R — Rotacionar',
    'landing.controlsChat': 'Enter — Chat',

    'chat.title': 'Conversa na Vila',
    'chat.noOneNear': 'Aproxime-se de um morador para conversar.',
    'chat.placeholder': 'Diga algo ao morador...',
    'chat.send': 'Enviar',
    'chat.toggleOpen': 'Abrir conversa',
    'chat.toggleClose': 'Fechar conversa',
    'chat.talkingTo': 'Conversando com {name}',
    'chat.affinity': 'Afinidade',
    'chat.aiReady': 'IA local pronta',
    'chat.aiLoading': 'Carregando IA local...',
    'chat.aiFallback': 'Modo clássico',
    'chat.aiOff': 'IA desligada',
    'chat.you': 'Você',
    'chat.hintsEnter': 'Enter para enviar',

    'chat.chip.greet': 'Oi! Tudo bem?',
    'chat.chip.askVillage': 'Como está a vila?',
    'chat.chip.askWork': 'No que está trabalhando?',
    'chat.chip.giveFirewood': 'Dar 1 lenha',
    'chat.chip.giveFood': 'Dar 1 comida',
    'chat.chip.praise': 'Bom trabalho!',
    'chat.chip.askNews': 'Alguma novidade?',
    'chat.chip.bye': 'Até logo!',

    'chat.feedback.gaveFirewood': 'Você entregou 1 lenha para {name}.',
    'chat.feedback.noFirewood': 'Você não tem lenha suficiente.',
    'chat.feedback.gaveFood': 'Você entregou 1 comida para {name}.',
    'chat.feedback.noFood': 'Você não tem comida suficiente.'
  },

  en: {
    'landing.langLabel': 'Language',
    'landing.aiLabel': 'Local AI (NPCs)',
    'landing.aiHint': 'Generates lively dialogue locally in your browser; when off, uses classic village lines.',
    'landing.aiHintMobile': 'On mobile, local AI starts off to avoid out-of-memory crashes. Classic mode replies instantly!',
    'landing.aiMobileConfirm': 'On mobile, local AI (~350MB) may crash the browser due to memory limits. Enable anyway?',
    'landing.aiOn': 'On',
    'landing.aiOff': 'Off',
    'landing.controlsLabel': 'Controls',
    'landing.controlsMove': 'WASD — Move',
    'landing.controlsInteract': 'F — Interact/Trade',
    'landing.controlsRotate': 'R — Rotate',
    'landing.controlsChat': 'Enter — Chat',

    'chat.title': 'Village Chat',
    'chat.noOneNear': 'Move closer to a villager to talk.',
    'chat.placeholder': 'Say something to the villager...',
    'chat.send': 'Send',
    'chat.toggleOpen': 'Open chat',
    'chat.toggleClose': 'Close chat',
    'chat.talkingTo': 'Talking to {name}',
    'chat.affinity': 'Affinity',
    'chat.aiReady': 'Local AI ready',
    'chat.aiLoading': 'Loading local AI...',
    'chat.aiFallback': 'Classic mode',
    'chat.aiOff': 'AI off',
    'chat.you': 'You',
    'chat.hintsEnter': 'Press Enter to send',

    'chat.chip.greet': 'Hi! How are you?',
    'chat.chip.askVillage': 'How is the village?',
    'chat.chip.askWork': 'What are you working on?',
    'chat.chip.giveFirewood': 'Give 1 firewood',
    'chat.chip.giveFood': 'Give 1 food',
    'chat.chip.praise': 'Great job!',
    'chat.chip.askNews': 'Any news?',
    'chat.chip.bye': 'See you later!',

    'chat.feedback.gaveFirewood': 'You gave 1 firewood to {name}.',
    'chat.feedback.noFirewood': 'You do not have enough firewood.',
    'chat.feedback.gaveFood': 'You gave 1 food to {name}.',
    'chat.feedback.noFood': 'You do not have enough food.'
  },

  es: {
    'landing.langLabel': 'Idioma',
    'landing.aiLabel': 'IA Local (Aldeanos)',
    'landing.aiHint': 'Genera diálogos vivos localmente en tu navegador; si está desactivada, usa líneas clásicas de la aldea.',
    'landing.aiHintMobile': 'En móvil, la IA local inicia apagada para evitar cierres por memoria. ¡El modo clásico responde al instante!',
    'landing.aiMobileConfirm': 'En móvil, la IA local (~350MB) puede cerrar el navegador por falta de memoria. ¿Activar de todos modos?',
    'landing.aiOn': 'Activada',
    'landing.aiOff': 'Desactivada',
    'landing.controlsLabel': 'Controles',
    'landing.controlsMove': 'WASD — Moverse',
    'landing.controlsInteract': 'F — Interactuar/Comercio',
    'landing.controlsRotate': 'R — Rotar',
    'landing.controlsChat': 'Enter — Chat',

    'chat.title': 'Charla de la Aldea',
    'chat.noOneNear': 'Acércate a un aldeano para conversar.',
    'chat.placeholder': 'Dile algo al aldeano...',
    'chat.send': 'Enviar',
    'chat.toggleOpen': 'Abrir charla',
    'chat.toggleClose': 'Cerrar charla',
    'chat.talkingTo': 'Hablando con {name}',
    'chat.affinity': 'Afinidad',
    'chat.aiReady': 'IA local lista',
    'chat.aiLoading': 'Cargando IA local...',
    'chat.aiFallback': 'Modo clásico',
    'chat.aiOff': 'IA desactivada',
    'chat.you': 'Tú',
    'chat.hintsEnter': 'Enter para enviar',

    'chat.chip.greet': '¡Hola! ¿Cómo estás?',
    'chat.chip.askVillage': '¿Cómo está la aldea?',
    'chat.chip.askWork': '¿En qué estás trabajando?',
    'chat.chip.giveFirewood': 'Dar 1 leña',
    'chat.chip.giveFood': 'Dar 1 comida',
    'chat.chip.praise': '¡Buen trabajo!',
    'chat.chip.askNews': '¿Alguna novedad?',
    'chat.chip.bye': '¡Hasta luego!',

    'chat.feedback.gaveFirewood': 'Le diste 1 leña a {name}.',
    'chat.feedback.noFirewood': 'No tienes suficiente leña.',
    'chat.feedback.gaveFood': 'Le diste 1 comida a {name}.',
    'chat.feedback.noFood': 'No tienes suficiente comida.'
  }
};

/** @type {'pt-BR' | 'en' | 'es'} */
let memoryLocale = DEFAULT_LOCALE;
let memoryLocalAiEnabled = true;
let hasExplicitMemoryAi = false;
let storageWriteFailedLang = false;
let storageWriteFailedAi = false;

/** @type {Set<(lang: 'pt-BR' | 'en' | 'es') => void>} */
const localeSubscribers = new Set();

/** @type {Set<(enabled: boolean) => void>} */
const aiToggleSubscribers = new Set();

/**
 * Safely read a string value from `localStorage`.
 * @param {string} key
 * @returns {{ available: boolean, value: string | null }}
 */
function readStorage(key) {
  if (typeof localStorage === 'undefined') {
    return { available: false, value: null };
  }
  try {
    return { available: true, value: localStorage.getItem(key) };
  } catch {
    return { available: false, value: null };
  }
}

/**
 * Safely write a string value to `localStorage`.
 * @param {string} key
 * @param {string} value
 * @returns {boolean}
 */
function writeStorage(key, value) {
  if (typeof localStorage === 'undefined') {
    return false;
  }
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Normalize a raw locale string to one of `SUPPORTED_LOCALES`, falling back to `'pt-BR'`.
 * @param {unknown} lang
 * @returns {'pt-BR' | 'en' | 'es'}
 */
function resolveLocale(lang) {
  if (typeof lang !== 'string') return DEFAULT_LOCALE;
  const trimmed = lang.trim();
  if (SUPPORTED_LOCALES.includes(/** @type {any} */ (trimmed))) {
    return /** @type {'pt-BR' | 'en' | 'es'} */ (trimmed);
  }
  const lower = trimmed.toLowerCase();
  if (lower === 'pt' || lower.startsWith('pt-')) return 'pt-BR';
  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  if (lower === 'es' || lower.startsWith('es-')) return 'es';
  return DEFAULT_LOCALE;
}

/**
 * Get the active locale (`'pt-BR'`, `'en'`, or `'es'`).
 * @returns {'pt-BR' | 'en' | 'es'}
 */
export function getLocale() {
  const { available, value } = readStorage(LANG_STORAGE_KEY);
  if (available) {
    if (value !== null) {
      const resolved = resolveLocale(value);
      memoryLocale = resolved;
      return resolved;
    }
    return storageWriteFailedLang ? memoryLocale : DEFAULT_LOCALE;
  }
  return memoryLocale;
}

/**
 * Validate, persist, and broadcast a new active locale.
 * @param {string} lang
 * @returns {'pt-BR' | 'en' | 'es'} The resolved valid locale that was applied.
 */
export function setLocale(lang) {
  const next = resolveLocale(lang);
  memoryLocale = next;
  storageWriteFailedLang = !writeStorage(LANG_STORAGE_KEY, next);

  for (const fn of [...localeSubscribers]) {
    try {
      fn(next);
    } catch {
      // Keep notifying remaining listeners if one callback throws.
    }
  }
  return next;
}

/**
 * Subscribe to locale changes triggered by `setLocale`.
 * @param {(lang: 'pt-BR' | 'en' | 'es') => void} fn
 * @returns {() => void} Unsubscribe function.
 */
export function onLocaleChange(fn) {
  if (typeof fn !== 'function') {
    return () => {};
  }
  localeSubscribers.add(fn);
  return () => {
    localeSubscribers.delete(fn);
  };
}

/**
 * Detect whether the current environment is a mobile or tablet device.
 * Checks User-Agent first, then falls back to coarse pointer + viewport width.
 * @returns {boolean}
 */
export function isMobileDevice() {
  if (typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')) {
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      if (window.matchMedia('(pointer: coarse)').matches && window.innerWidth <= 900) {
        return true;
      }
    } catch {
      // ignore
    }
  }
  return false;
}

/**
 * Get whether local browser AI for NPCs is enabled (defaults to `!isMobileDevice()`).
 * When no explicit preference is stored, returns `false` on mobile devices and `true` on desktop.
 * @returns {boolean}
 */
export function getLocalAiEnabled() {
  const { available, value } = readStorage(LOCAL_AI_STORAGE_KEY);
  if (available) {
    if (value !== null) {
      const parsed = value !== 'false' && value !== '0';
      memoryLocalAiEnabled = parsed;
      return parsed;
    }
    return storageWriteFailedAi && hasExplicitMemoryAi ? memoryLocalAiEnabled : !isMobileDevice();
  }
  return hasExplicitMemoryAi ? memoryLocalAiEnabled : !isMobileDevice();
}

/**
 * Persist the local AI preference and notify subscribers registered via `onAiToggleChange`.
 * @param {boolean} enabled
 * @returns {boolean} The normalized boolean state that was persisted.
 */
export function setLocalAiEnabled(enabled) {
  const next =
    enabled !== false &&
    enabled !== 'false' &&
    enabled !== '0' &&
    enabled !== 0 &&
    Boolean(enabled);

  memoryLocalAiEnabled = next;
  hasExplicitMemoryAi = true;
  storageWriteFailedAi = !writeStorage(LOCAL_AI_STORAGE_KEY, next ? 'true' : 'false');

  for (const fn of [...aiToggleSubscribers]) {
    try {
      fn(next);
    } catch {
      // Keep notifying remaining listeners if one callback throws.
    }
  }
  return next;
}

/**
 * Subscribe to local AI toggle changes triggered by `setLocalAiEnabled`.
 * @param {(enabled: boolean) => void} fn
 * @returns {() => void} Unsubscribe function.
 */
export function onAiToggleChange(fn) {
  if (typeof fn !== 'function') {
    return () => {};
  }
  aiToggleSubscribers.add(fn);
  return () => {
    aiToggleSubscribers.delete(fn);
  };
}

/**
 * Return the human-readable English language name for a locale (for LLM prompts, etc.).
 * @param {string} [lang]
 * @returns {'Portuguese (Brazilian)' | 'English' | 'Spanish'}
 */
export function getLocaleLanguageName(lang) {
  const resolved = resolveLocale(lang || getLocale());
  return LANGUAGE_NAMES[resolved];
}

/**
 * Translate a dictionary key using `lang || getLocale()`, falling back to `'pt-BR'` and then `key`.
 * Interpolates `{varName}` tokens from `vars`.
 *
 * @param {string} key
 * @param {Record<string, string | number | boolean | null | undefined>} [vars]
 * @param {string} [lang]
 * @returns {string}
 */
export function t(key, vars, lang) {
  const targetLocale = resolveLocale(lang || getLocale());
  const dict = DICTIONARIES[targetLocale];
  const fallbackDict = DICTIONARIES[DEFAULT_LOCALE];

  let template =
    (dict && Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : undefined) ??
    (fallbackDict && Object.prototype.hasOwnProperty.call(fallbackDict, key) ? fallbackDict[key] : undefined) ??
    String(key);

  if (vars && typeof vars === 'object') {
    template = template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, token) => {
      if (!Object.prototype.hasOwnProperty.call(vars, token)) return match;
      const val = vars[token];
      return val === undefined || val === null ? match : String(val);
    });
  }

  return template;
}
