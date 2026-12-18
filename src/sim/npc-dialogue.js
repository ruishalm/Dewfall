/**
 * DewKeeper NPC Dialogue Engine
 * - Per-NPC Micro-RAG memory ring buffer (max 10 concise entries)
 * - Proactive topic selection from live world state
 * - Strictly contextual quick-reply chips (2-3 per turn)
 * - Instant multilingual replies (pt-BR / en / es) with personality flavor
 * - Compact prompt builder for local LLM (Qwen2.5-0.5B-Instruct)
 *
 * Pure ES Module — zero DOM or Node-only dependencies.
 */

import { getLocale, getLocaleLanguageName } from '../i18n/locale.js';

export const MAX_NPC_MEMORIES = 10;
const MAX_MEMORY_CHARS = 90;
const DEFAULT_AFFINITY = 10;

const VALID_MBTI_RE = /^[EI][NS][FT][JP]$/;

const STOPWORDS = new Set([
  'a', 'o', 'os', 'as', 'um', 'uma', 'de', 'da', 'do', 'das', 'dos', 'em', 'na', 'no',
  'e', 'ou', 'que', 'com', 'por', 'para', 'pra', 'se', 'eu', 'tu', 'vc', 'voce', 'ele',
  'ela', 'nos', 'aqui', 'ali', 'ta', 'esta', 'estao', 'tem', 'ter', 'vai', 'oi', 'ola',
  'the', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'is', 'are', 'be',
  'hi', 'hey', 'hello', 'you', 'we', 'i', 'it', 'this', 'that', 'my', 'your',
  'el', 'la', 'los', 'las', 'un', 'una', 'y', 'o', 'en', 'con', 'por', 'para', 'es',
  'hola', 'yo', 'tu', 'su', 'mi', 'esta', 'hay', 'como'
]);

const TOPIC_SYNONYMS = {
  firewood: ['lenha', 'madeira', 'fogo', 'fogueira', 'wood', 'firewood', 'log', 'logs', 'fire', 'lena', 'madera', 'fuego'],
  food: ['comida', 'alimento', 'fome', 'despensa', 'pao', 'fruto', 'food', 'eat', 'hungry', 'pantry', 'meal', 'hambre', 'despensa'],
  water: ['agua', 'seca', 'chuva', 'poco', 'oasis', 'verde', 'planta', 'water', 'drought', 'rain', 'well', 'green', 'sequia', 'lluvia', 'pozo'],
  work: ['trabalho', 'trabalha', 'oficio', 'obra', 'pesquisa', 'tech', 'fazendo', 'work', 'job', 'craft', 'research', 'build', 'trabajo', 'oficio', 'investigacion'],
  village: ['vila', 'aldeia', 'gente', 'morador', 'vale', 'novidade', 'village', 'town', 'valley', 'news', 'folk', 'aldea', 'pueblo', 'valle', 'noticias']
};

const GREETING_PATTERNS = [
  /^(o+i+|o+l[aá]+|e\s*a[ií]+|eai+|opa+|salve+|fala+|a+o+b+a+|tudo\s+bem|td\s+bem)\b/i,
  /^(bom\s+dia|boa\s+tarde|boa\s+noite)\b/i,
  /^(hi+|hello+|hey+|howdy+|greetings|good\s+(morning|afternoon|evening))\b/i,
  /^(hola+|buenas+|buenos\s+d[ií]as|buenas\s+tardes|buenas\s+noches|qu[eé]\s+tal|c[oó]mo\s+est[aá]s)\b/i
];

export function buildGreetingChips(locale) {
  const loc = resolveSafeLocale(locale);
  if (loc === 'en') {
    return [
      { id: 'greet_hi', label: 'Hi!', text: 'Hi!' },
      { id: 'greet_hello', label: 'Hello!', text: 'Hello!' },
      { id: 'greet_howdy', label: 'Howdy!', text: 'Howdy!' }
    ];
  }
  if (loc === 'es') {
    return [
      { id: 'greet_hola', label: '¡Hola!', text: '¡Hola!' },
      { id: 'greet_buenas', label: '¡Buenas!', text: '¡Buenas!' },
      { id: 'greet_quetal', label: '¿Qué tal?', text: '¿Qué tal?' }
    ];
  }
  return [
    { id: 'greet_oi', label: 'Oi!', text: 'Oi!' },
    { id: 'greet_ola', label: 'Olá!', text: 'Olá!' },
    { id: 'greet_aoba', label: 'Aooobaaa!', text: 'Aooobaaa!' }
  ];
}

/**
 * Micro-RAG do Rui (epílogo do tutorial): fatos do jogo que ele ensina.
 * Recuperação por palavra-chave; alimenta a resposta determinística e o
 * prompt do LLM local. Ele sempre fecha oferecendo a próxima pergunta.
 */
export const TUTORIAL_GUIDE_KNOWLEDGE = [
  { keys: ['balde', 'encher', 'agua', 'poco', 'bucket', 'water', 'well'], fact: 'Encher o balde são 2 toques: ferramenta Água, depois o poço ou uma poça. Regar perto do poço mantém a umidade e ajuda tudo a brotar.' },
  { keys: ['plantar', 'semente', 'anel', 'verde', 'vermelho', 'plant', 'seed'], fact: 'Plante onde o anel ficar verde: verde pode, vermelho não pode. Plantas vizinhas formam rede e protegem umas às outras do vento e da seca.' },
  { keys: ['cabana', 'construir', 'madeira', 'hut', 'build', 'wood'], fact: 'Cabana custa 3 de madeira e já vem com fogueirinha na porta. Madeira vem podando ou colhendo árvores e arbustos maduros.' },
  { keys: ['dormir', 'noite', 'amanhecer', 'descansar', 'sleep', 'night'], fact: 'Dormir até o amanhecer faz a natureza crescer 2× durante a noite e o orvalho da manhã molha a terra.' },
  { keys: ['visitante', 'morador', 'vila', 'gente', 'visitor', 'villager'], fact: 'Visitante só aparece com oásis mínimo e nunca no primeiro dia: o começo é solidão. Um estrangeiro por vez, e quem fica constrói a própria cabana.' },
  { keys: ['mercador', 'caravana', 'trocar', 'merchant', 'caravan'], fact: 'Mercador só depois do dia 10, com vila mínima de 3 moradores e 3 cabanas. Antes disso, o vale se vira sozinho.' },
  { keys: ['comida', 'fome', 'colher', 'fruto', 'food', 'harvest'], fact: 'Comida vem de frutos maduros, canteiros e ovos. Colher arbusto maduro também rende sementes e madeira.' },
  { keys: ['lenha', 'fogueira', 'fogo', 'firewood', 'fire'], fact: 'Lenha vem podando árvores adultas ou juntando gravetos. Fogueira aquece brotos à noite e a cinza vira terra fértil.' },
  { keys: ['nascente', 'fonte', 'aquifero', 'spring', 'aquifer'], fact: 'Cuidando da água e do verde, o lençol freático sobe e um dia a nascente desperta, conectando o rio.' },
  { keys: ['tempo', 'pausar', 'rapido', 'velocidade', 'pause', 'speed'], fact: 'Dá pra pausar e acelerar até 2× nos botões do relógio. Visita, caravana ou fogo voltam o tempo ao normal sozinhos.' },
  { keys: ['objetivo', 'ganhar', 'jogo', 'fazer', 'goal', 'win'], fact: 'Não tem pressa nem derrota rápida: transformar a bacia árida num ecossistema vivo, no seu ritmo. O vale responde ao cuidado.' }
];

export function retrieveGuideFacts(query = '', limit = 3) {
  const tokens = tokenize(query);
  const scored = TUTORIAL_GUIDE_KNOWLEDGE
    .map((entry, idx) => ({
      fact: entry.fact,
      idx,
      score: entry.keys.filter((k) => tokens.includes(k)).length
    }))
    .filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.slice(0, Math.max(0, limit)).map((e) => e.fact);
}

const SPECIES_LABELS = {
  'pt-BR': { human: 'humano', wolf: 'lobinho', pigkin: 'porquinho', lizard: 'lagarto', horned: 'chifrudo' },
  en: { human: 'human', wolf: 'wolfkin', pigkin: 'pigkin', lizard: 'lizardfolk', horned: 'horned kin' },
  es: { human: 'humano', wolf: 'lobezno', pigkin: 'cerdito', lizard: 'lagarto', horned: 'astado' }
};

const JOB_LABELS = {
  'pt-BR': {
    builder: 'construtor',
    woodcutter: 'lenhador',
    lumberjack: 'lenhador',
    forager: 'coletor',
    farmer: 'agricultor',
    waterer: 'aguador',
    water: 'aguador',
    researcher: 'pesquisador',
    mason: 'pedreiro',
    miner: 'minerador',
    carpenter: 'carpinteiro',
    planter: 'plantador',
    caretaker: 'zelador',
    oven: 'padeiro',
    smith: 'ferreiro',
    keeper: 'vigia',
    homemaker: 'cuidador do lar',
    resident: 'morador',
    generalist: 'ajudante da vila'
  },
  en: {
    builder: 'builder',
    woodcutter: 'woodcutter',
    lumberjack: 'lumberjack',
    forager: 'forager',
    farmer: 'farmer',
    waterer: 'water bearer',
    water: 'water bearer',
    researcher: 'researcher',
    mason: 'stonemason',
    miner: 'miner',
    carpenter: 'carpenter',
    planter: 'planter',
    caretaker: 'caretaker',
    oven: 'baker',
    smith: 'blacksmith',
    keeper: 'watchkeeper',
    homemaker: 'homemaker',
    resident: 'villager',
    generalist: 'village helper'
  },
  es: {
    builder: 'constructor',
    woodcutter: 'leñador',
    lumberjack: 'leñador',
    forager: 'recolector',
    farmer: 'agricultor',
    waterer: 'aguador',
    water: 'aguador',
    researcher: 'investigador',
    mason: 'albañil',
    miner: 'minero',
    carpenter: 'carpintero',
    planter: 'sembrador',
    caretaker: 'cuidador',
    oven: 'panadero',
    smith: 'herrero',
    keeper: 'vigilante',
    homemaker: 'cuidador del hogar',
    resident: 'aldeano',
    generalist: 'ayudante de la aldea'
  }
};

function resolveSafeLocale(locale) {
  const raw = typeof locale === 'string' && locale.trim() ? locale.trim() : getLocale();
  const lower = String(raw || '').toLowerCase();
  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  if (lower === 'es' || lower.startsWith('es-')) return 'es';
  if (lower === 'pt' || lower.startsWith('pt-')) return 'pt-BR';
  return 'pt-BR';
}

function clampAffinity(value) {
  const n = Number.isFinite(value) ? Math.round(value) : DEFAULT_AFFINITY;
  return n < 0 ? 0 : n > 100 ? 100 : n;
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function tokenize(value) {
  const clean = normalizeText(value);
  if (!clean) return [];
  return clean
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 2 && !STOPWORDS.has(tok));
}

function sanitizeMemoryText(text) {
  if (typeof text !== 'string' && typeof text !== 'number') return '';
  const collapsed = String(text).replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  if (collapsed.length <= MAX_MEMORY_CHARS) return collapsed;
  return `${collapsed.slice(0, MAX_MEMORY_CHARS - 1).trimEnd()}…`;
}

function readWorldSnapshot(world) {
  const w = world && typeof world === 'object' ? world : {};
  const res = w.resources && typeof w.resources === 'object' ? w.resources : null;

  const wood = res?.wood !== undefined
    ? Number(res.wood)
    : (w.firewood !== undefined ? Number(w.firewood) : (w.wood !== undefined ? Number(w.wood) : 99));

  const food = res?.food !== undefined
    ? Number(res.food)
    : ((w.food !== undefined || w.cookedFood !== undefined)
        ? Number(w.food || 0) + Number(w.cookedFood || 0)
        : 99);

  const water = res?.water !== undefined
    ? Number(res.water)
    : (w.bucketWater !== undefined ? Number(w.bucketWater) : 99);

  const stone = res?.stone !== undefined
    ? Number(res.stone)
    : (w.stone !== undefined ? Number(w.stone) : null);

  const greenRatio = w.greenRatio ?? w.biosphere?.greenRatio ?? w.stats?.greenRatio ?? 1;

  const isNight = w.isNight !== undefined
    ? Boolean(w.isNight)
    : (Number.isFinite(w.timeOfDay) ? (w.timeOfDay >= 18 || w.timeOfDay < 6) : false);

  const villagerCount = Array.isArray(w.villagers)
    ? w.villagers.length
    : (Number.isFinite(w.village?.population) ? w.village.population : 0);

  const biome = w.biomeName || (typeof w.biome === 'string' ? w.biome : null) || w.climate || w.season || (w.startMode === 'oasis' ? 'oasis' : null);
  const day = Number.isFinite(w.day) ? w.day : 1;

  return {
    wood: Number.isFinite(wood) ? wood : 99,
    food: Number.isFinite(food) ? food : 99,
    water: Number.isFinite(water) ? water : 99,
    stone: Number.isFinite(stone) ? stone : null,
    greenRatio: Number.isFinite(greenRatio) ? greenRatio : 1,
    isNight,
    villagerCount,
    biome,
    day
  };
}

export function ensureNpcDialogueState(npc) {
  if (!npc || typeof npc !== 'object') return npc;
  if (!Array.isArray(npc.memories)) {
    npc.memories = [];
  }
  npc.affinity = Number.isFinite(npc.affinity) ? clampAffinity(npc.affinity) : DEFAULT_AFFINITY;
  return npc;
}

export function recordNpcMemory(npc, text, { kind = 'chat', day = 0, weight = 1 } = {}) {
  const clean = sanitizeMemoryText(text);
  if (!clean || !npc || typeof npc !== 'object') return null;

  ensureNpcDialogueState(npc);
  const entry = {
    text: clean,
    kind: typeof kind === 'string' && kind ? kind : 'chat',
    day: Number.isFinite(day) ? day : 0,
    weight: Number.isFinite(weight) ? weight : 1
  };
  npc.memories.push(entry);
  if (npc.memories.length > MAX_NPC_MEMORIES) {
    npc.memories = npc.memories.slice(-MAX_NPC_MEMORIES);
  }
  return entry;
}

export function adjustNpcAffinity(npc, delta) {
  const shift = Number.isFinite(delta) ? delta : 0;
  if (!npc || typeof npc !== 'object') {
    return clampAffinity(DEFAULT_AFFINITY + shift);
  }
  ensureNpcDialogueState(npc);
  npc.affinity = clampAffinity(npc.affinity + shift);
  return npc.affinity;
}

export function getMbtiCompatibility(mbtiA, mbtiB) {
  const a = String(mbtiA || '').trim().toUpperCase();
  const b = String(mbtiB || '').trim().toUpperCase();
  if (!VALID_MBTI_RE.test(a) || !VALID_MBTI_RE.test(b)) {
    return { score: 0, label: 'neutral' };
  }

  let score = 0;
  score += a[1] === b[1] ? 2 : -1; // N/S worldview alignment
  score += a[2] === b[2] ? 2 : -1; // F/T empathy/logic alignment
  score += a[0] === b[0] ? 1 : 0;  // E/I social energy
  score += a[3] === b[3] ? 1 : 0;  // J/P pacing

  let label = 'neutral';
  if (score >= 4) label = 'high';
  else if (score >= 1) label = 'good';
  else if (score < 0) label = 'tense';

  return { score, label };
}

export function isGreetingText(text) {
  const clean = normalizeText(text).replace(/[!.,?¡¿]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return false;
  if (!GREETING_PATTERNS.some((re) => re.test(clean))) return false;
  const words = clean.split(' ').filter(Boolean);
  return words.length <= 6;
}

export function getNpcRole(npc) {
  if (npc?.tutorialGuide) return 'guide';
  if (npc?.isMerchant) return 'merchant';
  if (npc?.isVisitor && npc?.archetype === 'refugee' && !npc?.sheltered) return 'refugee';
  if (npc?.isVisitor) return 'visitor';
  return 'villager';
}

export function pickProactiveTopic(npc, world) {
  const role = getNpcRole(npc);

  if (role === 'guide') {
    return { topic: 'tutorial_guide', urgent: false };
  }
  if (role === 'merchant') {
    return { topic: 'merchant_trade', urgent: false };
  }
  if (role === 'refugee') {
    return { topic: npc?.askingForHouse ? 'visitor_ask_house' : 'visitor_asylum', urgent: true };
  }
  if (role === 'visitor') {
    if (npc?.askingForHouse) {
      return { topic: 'visitor_ask_house', urgent: true };
    }
    if (npc?.returnedFromPromise) {
      return { topic: 'visitor_return', urgent: false };
    }
    return { topic: 'visitor_explore', urgent: false };
  }

  const snap = readWorldSnapshot(world);

  if (snap.wood < 8) {
    return { topic: 'low_firewood', urgent: true };
  }
  if (snap.food < 8) {
    return { topic: 'low_food', urgent: true };
  }
  if (snap.greenRatio < 0.15 || snap.water < 5) {
    return { topic: 'drought', urgent: false };
  }

  const hasJob = Boolean(npc?.job && npc.job !== 'none' && npc.job !== 'idle');
  const hasTechs = Array.isArray(npc?.knownTechs) && npc.knownTechs.length > 0;
  if (!snap.isNight && (hasJob || hasTechs)) {
    return { topic: 'work_status', urgent: false };
  }
  if (snap.isNight) {
    return { topic: 'night_rest', urgent: false };
  }

  return { topic: 'valley_mood', urgent: false };
}

function buildLiveWorldFacts(snap, locale) {
  const loc = resolveSafeLocale(locale);
  const facts = [];
  if (loc === 'en') {
    if (snap.wood < 99 || snap.food < 99) {
      const parts = [];
      if (snap.wood < 99) parts.push(`wood ${Math.round(snap.wood)}`);
      if (snap.food < 99) parts.push(`food ${Math.round(snap.food)}`);
      facts.push(`Stock: ${parts.join(', ')}.`);
    }
    if (snap.villagerCount > 0 || snap.biome) {
      const biomePart = snap.biome ? ` in ${snap.biome}` : '';
      const popPart = snap.villagerCount > 0 ? `${snap.villagerCount} villagers` : 'the valley';
      facts.push(`Village: ${popPart}${biomePart} (day ${snap.day}).`);
    }
  } else if (loc === 'es') {
    if (snap.wood < 99 || snap.food < 99) {
      const parts = [];
      if (snap.wood < 99) parts.push(`leña ${Math.round(snap.wood)}`);
      if (snap.food < 99) parts.push(`comida ${Math.round(snap.food)}`);
      facts.push(`Reservas: ${parts.join(', ')}.`);
    }
    if (snap.villagerCount > 0 || snap.biome) {
      const biomePart = snap.biome ? ` en ${snap.biome}` : '';
      const popPart = snap.villagerCount > 0 ? `${snap.villagerCount} aldeanos` : 'el valle';
      facts.push(`Aldea: ${popPart}${biomePart} (día ${snap.day}).`);
    }
  } else {
    if (snap.wood < 99 || snap.food < 99) {
      const parts = [];
      if (snap.wood < 99) parts.push(`lenha ${Math.round(snap.wood)}`);
      if (snap.food < 99) parts.push(`comida ${Math.round(snap.food)}`);
      facts.push(`Estoque: ${parts.join(', ')}.`);
    }
    if (snap.villagerCount > 0 || snap.biome) {
      const biomePart = snap.biome ? ` em ${snap.biome}` : '';
      const popPart = snap.villagerCount > 0 ? `${snap.villagerCount} moradores` : 'o vale';
      facts.push(`Vila: ${popPart}${biomePart} (dia ${snap.day}).`);
    }
  }

  if (facts.length === 0) {
    facts.push(
      loc === 'en' ? `Valley day ${snap.day}.`
        : loc === 'es' ? `Día ${snap.day} en el valle.`
        : `Dia ${snap.day} no vale.`
    );
  }
  return facts.slice(0, 2);
}

export function retrieveMicroRagFacts(npc, world, query = '', limit = 3) {
  const maxMemories = Math.max(0, Number.isFinite(limit) ? Math.floor(limit) : 3);
  const memories = Array.isArray(npc?.memories) ? npc.memories : [];
  const queryTokens = tokenize(query);

  // Expand query tokens with topic group matches for cross-term recall
  const expanded = new Set(queryTokens);
  for (const words of Object.values(TOPIC_SYNONYMS)) {
    if (queryTokens.some((t) => words.includes(t))) {
      for (const w of words) expanded.add(w);
    }
  }

  const scored = memories
    .map((m, idx) => {
      const text = typeof m === 'string' ? m : m?.text;
      if (!text) return null;
      const tokens = tokenize(text);
      let overlap = 0;
      for (const tok of tokens) {
        if (expanded.has(tok)) overlap += 3;
      }
      const recency = (idx + 1) / Math.max(1, memories.length);
      const weight = Number.isFinite(m?.weight) ? m.weight : 1;
      const score = overlap + recency * 1.5 + weight * 0.5;
      return { text, score, idx };
    })
    .filter(Boolean)
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : b.idx - a.idx));

  const topMemories = scored.slice(0, maxMemories).map((item) => item.text);
  const snap = readWorldSnapshot(world);
  const worldFacts = buildLiveWorldFacts(snap, world?.locale);

  if (npc?.tutorialGuide) {
    const guideFacts = retrieveGuideFacts(query, maxMemories);
    return [...guideFacts, ...topMemories, ...worldFacts];
  }
  return [...topMemories, ...worldFacts];
}

const CHIP_COPY = {
  'pt-BR': {
    give_firewood: { id: 'give_firewood', label: 'Dar lenha', text: 'Toma um pouco de lenha pro fogo!', action: 'give_firewood' },
    give_food: { id: 'give_food', label: 'Dar comida', text: 'Trouxe comida pra ajudar na vila!', action: 'give_food' },
    ask_wood_source: { id: 'ask_wood_source', label: 'Onde achar lenha?', text: 'Onde podemos conseguir mais lenha?' },
    ask_water: { id: 'ask_water', label: 'Como está a água?', text: 'Como está a água e o verde do vale?' },
    ask_work: { id: 'ask_work', label: 'Como vai o trabalho?', text: 'Como está o seu trabalho hoje?' },
    ask_village: { id: 'ask_village', label: 'Como está a vila?', text: 'Como estão as coisas pela vila?' },
    ask_news: { id: 'ask_news', label: 'Alguma novidade?', text: 'Alguma novidade por aqui hoje?' },
    praise: { id: 'praise', label: 'Bom trabalho!', text: 'Você está fazendo um ótimo trabalho!' },
    accept_visitor: { id: 'accept_visitor', label: '🏠 Pode ficar!', text: 'Claro, pode se mudar para a cabana!', action: 'accept_visitor' },
    decline_visitor: { id: 'decline_visitor', label: '⛺ Só de visita', text: 'Fique de visita por enquanto!', action: 'decline_visitor' },
    open_trade: { id: 'open_trade', label: '🐪 Abrir Banca', text: 'Vamos negociar! Quero ver sua banca.', action: 'open_trade' },
    ask_rarities: { id: 'ask_rarities', label: '🏺 Raridades?', text: 'Que raridades você trouxe dessa vez?' },
    ask_routes: { id: 'ask_routes', label: '🗺️ Rotas?', text: 'Como andam as rotas lá fora?' },
    welcome_refugee: { id: 'welcome_refugee', label: '🏠 Pode ficar!', text: 'Seja bem-vindo, pode se abrigar aqui!', action: 'accept_visitor' },
    warm_fire: { id: 'warm_fire', label: '🔥 Fogueira', text: 'Pode se aquecer perto da fogueira!' },
    ask_storm: { id: 'ask_storm', label: '⛈️ Lá fora?', text: 'Como está a tempestade lá fora?' },
    ask_impressions: { id: 'ask_impressions', label: '🧭 Gostou daqui?', text: 'O que você está achando do vale?' },
    invite_stay: { id: 'invite_stay', label: '🏠 Venha morar!', text: 'Quer ficar morando aqui no vale?', action: 'accept_visitor' },
    ask_origin: { id: 'ask_origin', label: '🌍 De onde veio?', text: 'De onde você veio viajando?' }
  },
  en: {
    give_firewood: { id: 'give_firewood', label: 'Give firewood', text: 'Here is some firewood for the hearth!', action: 'give_firewood' },
    give_food: { id: 'give_food', label: 'Share food', text: 'I brought some food for the village!', action: 'give_food' },
    ask_wood_source: { id: 'ask_wood_source', label: 'Where to find wood?', text: 'Where can we gather more firewood?' },
    ask_water: { id: 'ask_water', label: 'How is the water?', text: 'How are the water and plants holding up?' },
    ask_work: { id: 'ask_work', label: 'How is work?', text: 'How is your work going today?' },
    ask_village: { id: 'ask_village', label: 'How is the village?', text: 'How is everyone in the village doing?' },
    ask_news: { id: 'ask_news', label: 'Any news?', text: 'Any news around the valley today?' },
    praise: { id: 'praise', label: 'Great job!', text: 'You are doing a wonderful job!' },
    accept_visitor: { id: 'accept_visitor', label: '🏠 Move in!', text: 'Yes, you can move into the empty cabin!', action: 'accept_visitor' },
    decline_visitor: { id: 'decline_visitor', label: '⛺ Just visit', text: 'Feel free to stay as a visitor for now!', action: 'decline_visitor' },
    open_trade: { id: 'open_trade', label: '🐪 Open Stall', text: 'Let us trade! Show me your stall.', action: 'open_trade' },
    ask_rarities: { id: 'ask_rarities', label: '🏺 Rarities?', text: 'What rarities did you bring this time?' },
    ask_routes: { id: 'ask_routes', label: '🗺️ Routes?', text: 'How are the desert roads out there?' },
    welcome_refugee: { id: 'welcome_refugee', label: '🏠 Stay safe!', text: 'Welcome, you can take shelter here!', action: 'accept_visitor' },
    warm_fire: { id: 'warm_fire', label: '🔥 Warm up', text: 'Feel free to warm up by the fire!' },
    ask_storm: { id: 'ask_storm', label: '⛈️ Outside?', text: 'How is the storm outside?' },
    ask_impressions: { id: 'ask_impressions', label: '🧭 Like it here?', text: 'What are your impressions of the valley?' },
    invite_stay: { id: 'invite_stay', label: '🏠 Move in?', text: 'Want to stay and live in the valley?', action: 'accept_visitor' },
    ask_origin: { id: 'ask_origin', label: '🌍 From where?', text: 'Where did you travel from?' }
  },
  es: {
    give_firewood: { id: 'give_firewood', label: 'Dar leña', text: '¡Toma un poco de leña para el fuego!', action: 'give_firewood' },
    give_food: { id: 'give_food', label: 'Dar comida', text: '¡Traje algo de comida para la aldea!', action: 'give_food' },
    ask_wood_source: { id: 'ask_wood_source', label: '¿Dónde hay leña?', text: '¿Dónde podemos conseguir más leña?' },
    ask_water: { id: 'ask_water', label: '¿Cómo está el agua?', text: '¿Cómo siguen el agua y el verde del valle?' },
    ask_work: { id: 'ask_work', label: '¿Cómo va el trabajo?', text: '¿Cómo va tu trabajo hoy?' },
    ask_village: { id: 'ask_village', label: '¿Cómo está la aldea?', text: '¿Cómo van las cosas por la aldea?' },
    ask_news: { id: 'ask_news', label: '¿Alguna novedad?', text: '¿Hay alguna novedad por aquí hoy?' },
    praise: { id: 'praise', label: '¡Buen trabajo!', text: '¡Estás haciendo un trabajo estupendo!' },
    accept_visitor: { id: 'accept_visitor', label: '🏠 ¡Quédate!', text: '¡Claro, puedes mudarte a la cabaña!', action: 'accept_visitor' },
    decline_visitor: { id: 'decline_visitor', label: '⛺ De visita', text: '¡Quédate de visita por ahora!', action: 'decline_visitor' },
    open_trade: { id: 'open_trade', label: '🐪 Abrir Puesto', text: '¡Vamos a comerciar! Quiero ver tu puesto.', action: 'open_trade' },
    ask_rarities: { id: 'ask_rarities', label: '🏺 ¿Rarezas?', text: '¿Qué rarezas trajiste esta vez?' },
    ask_routes: { id: 'ask_routes', label: '🗺️ ¿Rutas?', text: '¿Cómo siguen las rutas del desierto?' },
    welcome_refugee: { id: 'welcome_refugee', label: '🏠 ¡Quédate!', text: '¡Bienvenido, puedes refugiarte aquí!', action: 'accept_visitor' },
    warm_fire: { id: 'warm_fire', label: '🔥 Hoguera', text: '¡Puedes calentarte junto al fuego!' },
    ask_storm: { id: 'ask_storm', label: '⛈️ ¿Afuera?', text: '¿Cómo está la tormenta afuera?' },
    ask_impressions: { id: 'ask_impressions', label: '🧭 ¿Te gusta?', text: '¿Qué te parece el valle?' },
    invite_stay: { id: 'invite_stay', label: '🏠 ¡Ven a vivir!', text: '¿Quieres quedarte a vivir en el valle?', action: 'accept_visitor' },
    ask_origin: { id: 'ask_origin', label: '🌍 ¿De dónde?', text: '¿De dónde vienes viajando?' }
  }
};

export function buildInitialChipsForNpc(npc, locale) {
  const loc = resolveSafeLocale(locale);
  const copy = CHIP_COPY[loc] || CHIP_COPY['pt-BR'];
  const greet = buildGreetingChips(loc);
  const role = getNpcRole(npc);

  if (role === 'guide') {
    return [
      { id: 'guide_water', label: 'E a água?', text: 'Como cuido da água e do balde?' },
      { id: 'guide_plant', label: 'E plantar?', text: 'Como planto do jeito certo?' },
      { id: 'guide_goal', label: 'Qual o objetivo?', text: 'Qual é o objetivo do jogo?' }
    ];
  }
  if (role === 'merchant') {
    return [{ ...copy.open_trade }, { ...greet[0] }, { ...copy.ask_rarities }];
  }
  if (role === 'refugee') {
    return [{ ...greet[0] }, { ...copy.welcome_refugee }, { ...copy.ask_storm }];
  }
  if (role === 'visitor') {
    return [{ ...greet[0] }, { ...copy.ask_impressions }, { ...copy.ask_origin }];
  }
  return greet;
}

export function buildContextualChips({ npc, world, topic, locale } = {}) {
  const loc = resolveSafeLocale(locale);
  const copy = CHIP_COPY[loc] || CHIP_COPY['pt-BR'];
  const role = getNpcRole(npc);

  if (role === 'guide') {
    return [
      { id: 'guide_visitor', label: 'E os visitantes?', text: 'Quando aparecem visitantes e moradores?' },
      { id: 'guide_food', label: 'E a comida?', text: 'Como consigo comida?' },
      { id: 'guide_more', label: 'Mais uma pergunta', text: 'Tem mais alguma pergunta sobre o jogo?' }
    ];
  }
  let keys;
  if (role === 'merchant') {
    keys = ['open_trade', 'ask_rarities', 'ask_routes'];
  } else if (role === 'refugee') {
    keys = ['welcome_refugee', 'warm_fire', 'ask_storm'];
  } else if (role === 'visitor') {
    keys = npc?.askingForHouse
      ? ['accept_visitor', 'decline_visitor', 'ask_impressions']
      : ['ask_impressions', 'invite_stay', 'ask_origin'];
  } else {
    const snap = readWorldSnapshot(world);
    const activeTopic = topic || pickProactiveTopic(npc, world).topic;

    if (activeTopic === 'visitor_ask_house') {
      keys = ['accept_visitor', 'decline_visitor', 'ask_village'];
    } else if (activeTopic === 'visitor_asylum') {
      keys = npc?.hasCampTent === false ? ['accept_visitor', 'give_firewood', 'give_food'] : ['give_firewood', 'give_food', 'ask_village'];
    } else if (activeTopic === 'visitor_return') {
      keys = ['praise', 'ask_news', 'ask_village'];
    } else if (activeTopic === 'low_firewood') {
      keys = ['give_firewood', 'ask_wood_source', 'ask_village'];
    } else if (activeTopic === 'low_food') {
      keys = ['give_food', 'ask_village', 'praise'];
    } else if (activeTopic === 'drought') {
      const extra = snap.wood < 15 ? 'give_firewood' : (snap.food < 15 ? 'give_food' : 'ask_village');
      keys = ['ask_water', extra, 'praise'];
    } else if (activeTopic === 'work_status') {
      const extra = snap.wood < 15 ? 'give_firewood' : (snap.food < 15 ? 'give_food' : 'ask_news');
      keys = ['ask_work', extra, 'praise'];
    } else if (activeTopic === 'night_rest') {
      const extra = snap.wood < 15 ? 'give_firewood' : (snap.food < 15 ? 'give_food' : 'ask_village');
      keys = ['ask_news', extra, 'praise'];
    } else {
      const extra = snap.wood < 15 ? 'give_firewood' : (snap.food < 15 ? 'give_food' : 'ask_work');
      keys = ['ask_village', extra, 'praise'];
    }
  }

  return keys.slice(0, 3).map((k) => ({ ...copy[k] }));
}

function getPersonalityFlavor(npc, locale) {
  const loc = resolveSafeLocale(locale);
  const mbti = String(npc?.mbti || '').toUpperCase();
  const trait = npc?.trait || '';
  const isWarm = mbti.includes('F') || trait === 'green_thumb';
  const isPragmatic = mbti.includes('T') || trait === 'fast_builder';
  const isCurious = mbti.includes('N') || trait === 'research_bonus';

  if (loc === 'en') {
    if (trait === 'green_thumb') return 'Every sprout counts right now.';
    if (trait === 'fast_builder') return 'Let us keep our hands moving.';
    if (trait === 'research_bonus') return 'I have been testing a few ideas.';
    if (isWarm) return 'Good to see you nearby!';
    if (isPragmatic) return 'Better sort it out early.';
    if (isCurious) return 'I noticed a shift in the valley.';
    return '';
  }
  if (loc === 'es') {
    if (trait === 'green_thumb') return 'Cada brote cuenta ahora mismo.';
    if (trait === 'fast_builder') return 'Mejor manos a la obra.';
    if (trait === 'research_bonus') return 'He estado probando algunas ideas.';
    if (isWarm) return '¡Qué alegría verte por aquí!';
    if (isPragmatic) return 'Conviene resolverlo cuanto antes.';
    if (isCurious) return 'Noté un cambio en el valle.';
    return '';
  }
  if (trait === 'green_thumb') return 'Cada broto faz diferença agora.';
  if (trait === 'fast_builder') return 'Bora manter as mãos firmes.';
  if (trait === 'research_bonus') return 'Andei testando umas ideias novas.';
  if (isWarm) return 'Que bom te ver por perto!';
  if (isPragmatic) return 'Melhor resolver logo.';
  if (isCurious) return 'Reparei num detalhe novo no vale.';
  return '';
}

function getJobLabel(npc, locale) {
  const loc = resolveSafeLocale(locale);
  const table = JOB_LABELS[loc] || JOB_LABELS['pt-BR'];
  const key = String(npc?.job || 'generalist').toLowerCase();
  return table[key] || key;
}

function getSpeciesLabel(npc, locale) {
  const loc = resolveSafeLocale(locale);
  const table = SPECIES_LABELS[loc] || SPECIES_LABELS['pt-BR'];
  const key = String(npc?.species || 'human').toLowerCase();
  return table[key] || key;
}

function hasAnyWord(tokens, list) {
  return tokens.some((t) => list.includes(t));
}

function detectPlayerIntent(playerText, isGreeting, role = 'villager') {
  const clean = normalizeText(playerText);
  if (!clean || isGreeting) {
    return { kind: 'greeting' };
  }

  const spaced = clean.replace(/[-_]+/g, ' ');
  const tokens = clean.split(/[^a-z0-9]+/).filter(Boolean);

  if (role === 'merchant') {
    if (
      clean === 'open_trade' ||
      hasAnyWord(tokens, [
        'trocar', 'troca', 'negociar', 'negociacao', 'comercio', 'banca', 'tapete',
        'comprar', 'vender', 'ofertas', 'mercadoria', 'itens',
        'trade', 'barter', 'shop', 'buy', 'sell', 'rug', 'carpet', 'stall',
        'comerciar', 'intercambiar', 'puesto', 'alfombra'
      ])
    ) {
      return { kind: 'open_trade', action: 'open_trade' };
    }
    if (
      hasAnyWord(tokens, [
        'raridade', 'raridades', 'obra', 'arte', 'colecao', 'trouxe', 'especial',
        'rare', 'rarities', 'curios', 'art', 'rareza', 'rarezas', 'trajiste'
      ])
    ) {
      return { kind: 'merchant_rarities' };
    }
    if (
      hasAnyWord(tokens, [
        'rota', 'rotas', 'estrada', 'deserto', 'viagem',
        'route', 'routes', 'road', 'roads', 'travel', 'desert',
        'rutas', 'camino', 'desierto'
      ])
    ) {
      return { kind: 'merchant_routes' };
    }
  }

  if (role === 'refugee' || role === 'visitor') {
    const isDecline =
      clean === 'decline_visitor' ||
      spaced.includes('de visita') ||
      spaced.includes('as a visitor') ||
      spaced.includes('just visit');
    const acceptPhrases = [
      'bem vindo', 'bem vido', 'bemvido', 'pode ficar', 'pode entrar',
      'fica aqui', 'mora aqui', 'ficar morando', 'venha morar', 'move in',
      'accept visitor'
    ];
    const acceptTokens = [
      'sim', 'claro', 'acolho', 'mude', 'abrigo', 'abrigar', 'cabana',
      'yes', 'welcome', 'stay',
      'si', 'bienvenido', 'quedate', 'quedarte', 'refugiarte'
    ];
    if (!isDecline && (clean === 'accept_visitor' || acceptPhrases.some((p) => spaced.includes(p)) || hasAnyWord(tokens, acceptTokens))) {
      return { kind: 'accept_visitor', action: 'accept_visitor' };
    }
  }

  if (role === 'visitor') {
    if (
      spaced.includes('onde veio') ||
      spaced.includes('where from') ||
      (hasAnyWord(tokens, ['where', 'donde', 'onde']) && hasAnyWord(tokens, ['from', 'veio', 'vienes', 'viniste'])) ||
      hasAnyWord(tokens, [
        'achou', 'achando', 'gostando', 'origem', 'impressao',
        'impressions', 'origin', 'opinion', 'parece', 'viajando'
      ])
    ) {
      return { kind: 'visitor_impressions' };
    }
  }

  if (role === 'refugee') {
    if (
      hasAnyWord(tokens, [
        'tempestade', 'fora', 'fogueira', 'aquecer',
        'storm', 'warm', 'outside',
        'tormenta', 'fuego', 'calentarte', 'afuera', 'abrigo'
      ])
    ) {
      return { kind: 'refugee_storm' };
    }
  }

  const isGiving = hasAnyWord(tokens, ['give', 'toma', 'tome', 'trouxe', 'ten', 'traje', 'aqui', 'here', 'dar', 'entregar', 'compartilhar', 'share']);
  const isAskingSource = hasAnyWord(tokens, ['onde', 'where', 'donde', 'source', 'fonte', 'achar', 'conseguir', 'find', 'gather']);
  const isPraise = hasAnyWord(tokens, ['parabens', 'obrigado', 'obrigada', 'otimo', 'bom', 'legal', 'incrivel', 'thank', 'thanks', 'great', 'good', 'wonderful', 'awesome', 'gracias', 'buen', 'estupendo', 'genial'])
    || clean === 'praise';

  if (clean === 'give_firewood' || (hasAnyWord(tokens, TOPIC_SYNONYMS.firewood) && isGiving)) {
    return { kind: 'give_firewood' };
  }
  if (clean === 'give_food' || (hasAnyWord(tokens, TOPIC_SYNONYMS.food) && isGiving)) {
    return { kind: 'give_food' };
  }
  if (hasAnyWord(tokens, TOPIC_SYNONYMS.firewood)) {
    return { kind: isAskingSource ? 'ask_wood_source' : 'wood' };
  }
  if (hasAnyWord(tokens, TOPIC_SYNONYMS.food)) {
    return { kind: 'food' };
  }
  if (hasAnyWord(tokens, TOPIC_SYNONYMS.water)) {
    return { kind: 'water' };
  }
  if (hasAnyWord(tokens, TOPIC_SYNONYMS.work)) {
    return { kind: 'work' };
  }
  if (isPraise) {
    return { kind: 'praise' };
  }
  if (hasAnyWord(tokens, TOPIC_SYNONYMS.village)) {
    return { kind: 'village' };
  }
  return { kind: 'general' };
}

function deriveTone(npc, topic, intentKind) {
  if (topic === 'low_firewood' || topic === 'low_food') {
    if (intentKind === 'give_firewood' || intentKind === 'give_food') return 'warm';
    return 'urgent';
  }
  if (intentKind === 'praise' || (npc?.affinity ?? 10) >= 40) return 'warm';
  const mbti = String(npc?.mbti || '').toUpperCase();
  if (mbti.includes('E')) return 'cheerful';
  if (mbti.includes('T')) return 'practical';
  return 'thoughtful';
}

function buildGreetingReply({ npc, snap, topic, locale, flavor }) {
  const loc = resolveSafeLocale(locale);
  const jobLabel = getJobLabel(npc, loc);
  const pop = snap.villagerCount;
  const tail = flavor ? ` ${flavor}` : '';

  if (topic === 'merchant_trade') {
    if (loc === 'en') return `Greetings, traveler! My caravan stopped at the oasis—come inspect what I spread out on my barter rug.${tail}`;
    if (loc === 'es') return `¡Saludos, viajero! Mi caravana pasó por el oasis—ven a ver lo que tendí sobre mi alfombra de trueque.${tail}`;
    return `Saudações, viajante! Minha caravana encostou no oásis—chega mais pra dar uma olhada no meu tapete de trocas.${tail}`;
  }
  if (topic === 'visitor_explore') {
    if (loc === 'en') return `Hello there! I'm passing through on my travels—finding a green oasis like this after so much sand is refreshing.${tail}`;
    if (loc === 'es') return `¡Hola! Voy de paso en mi viaje—encontrar un oasis tan verde después de tanta arena es un descanso.${tail}`;
    return `Olá! Tô só de passagem pela estrada—encontrar um oásis verde assim depois de tanta areia renova o ânimo.${tail}`;
  }
  if (topic === 'visitor_ask_house') {
    if (loc === 'en') return `Hi! I saw an empty cabin nearby and loved the oasis. Mind if I move in for good?${tail}`;
    if (loc === 'es') return `¡Hola! Vi una cabaña libre cerca y me encantó este oasis. ¿Puedo quedarme a vivir?${tail}`;
    return `Oi! Adorei o clima do vale e queria ficar de vez — ergo minha própria cabana no meu lote, sem dar trabalho.${tail}`;
  }
  if (topic === 'visitor_asylum') {
    if (loc === 'en') return `The sandstorm nearly caught me! Mind if I warm up by your fire and take shelter here?${tail}`;
    if (loc === 'es') return `¡Casi me atrapa la tormenta de arena! ¿Puedo calentarme junto al fuego y refugiarme aquí?${tail}`;
    return `A tempestade de areia quase me pegou! Posso encostar perto do fogo pra me abrigar por aqui?${tail}`;
  }
  if (topic === 'visitor_return') {
    const promiseNote = npc?.promiseText ? ` ${npc.promiseText}` : '';
    if (loc === 'en') return `I'm back just like I promised! Still remember our chat from last time.${promiseNote}`;
    if (loc === 'es') return `¡Volví tal como lo prometí! Todavía recuerdo nuestra charla anterior.${promiseNote}`;
    return `Voltei como prometi! Ainda lembro bem da nossa conversa da última visita.${promiseNote}`;
  }

  if (topic === 'low_firewood') {
    if (loc === 'en') return `Hey! Heads up, we're running out of firewood for the hearth (${Math.round(snap.wood)} left).${tail}`;
    if (loc === 'es') return `¡Hola! Oye, casi no nos queda leña para el fuego aquí en la aldea (quedan ${Math.round(snap.wood)}).${tail}`;
    return `Oi! Olha, a gente tá quase sem lenha pro fogo aqui na vila (só ${Math.round(snap.wood)}).${tail}`;
  }
  if (topic === 'low_food') {
    if (loc === 'en') return `Hey! Our food stock is getting low (${Math.round(snap.food)} left) and folks are feeling it.${tail}`;
    if (loc === 'es') return `¡Hola! Oye, la despensa está muy baja (solo ${Math.round(snap.food)} de comida).${tail}`;
    return `Oi! A comida aqui na vila tá acabando rápido (só ${Math.round(snap.food)} no estoque).${tail}`;
  }
  if (topic === 'drought') {
    if (loc === 'en') return `Hey! The valley looks pretty dry today, so we should watch the water and sprouts.${tail}`;
    if (loc === 'es') return `¡Hola! El valle se ve bastante seco hoy, habrá que cuidar el agua y los brotes.${tail}`;
    return `Oi! O vale tá bem seco hoje, precisamos cuidar da água e dos brotos.${tail}`;
  }
  if (topic === 'work_status') {
    if (loc === 'en') return `Hey! I'm keeping busy as ${jobLabel} today.${tail}`;
    if (loc === 'es') return `¡Hola! Hoy ando ocupado con mi labor de ${jobLabel}.${tail}`;
    return `Oi! Tô firme por aqui no meu serviço de ${jobLabel}.${tail}`;
  }
  if (topic === 'night_rest') {
    if (loc === 'en') return `Evening! The valley is quiet tonight—good time to rest by the fire.${tail}`;
    if (loc === 'es') return `¡Buenas noches! La aldea está tranquila hoy, buen momento para descansar junto al fuego.${tail}`;
    return `Boa noite! A vila tá calminha agora, bom momento pra descansar perto da fogueira.${tail}`;
  }

  // valley_mood
  if (loc === 'en') {
    const popTxt = pop > 0 ? `with ${pop} neighbors around` : 'out in the valley';
    return `Hey! Things feel peaceful ${popTxt} today.${tail}`;
  }
  if (loc === 'es') {
    const popTxt = pop > 0 ? `con ${pop} vecinos por aquí` : 'en el valle';
    return `¡Hola! Se respira calma ${popTxt} hoy.${tail}`;
  }
  const popTxt = pop > 0 ? `com ${pop} moradores por perto` : 'aqui pelo vale';
  return `Oi! O clima tá bem gostoso ${popTxt} hoje.${tail}`;
}

function buildIntentReply({ npc, snap, intentKind, topic, locale, usedFacts, playerProfile, role = 'villager' }) {
  const loc = resolveSafeLocale(locale);
  const jobLabel = getJobLabel(npc, loc);
  const playerName = playerProfile?.name ? String(playerProfile.name).trim() : '';
  const nameSuffix = playerName ? `, ${playerName}` : '';

  if (intentKind === 'open_trade') {
    if (loc === 'en') return `With pleasure${nameSuffix}! Take a look at what I laid out on my rug — my stall is open for you!`;
    if (loc === 'es') return `¡Con mucho gusto${nameSuffix}! Echa un vistazo a lo que tendí en mi alfombra — ¡abrí el puesto para ti!`;
    return `Com prazer${nameSuffix}! Dá uma olhada no que estendi no meu tapete — abri a banca pra você!`;
  }
  if (intentKind === 'merchant_rarities') {
    if (loc === 'en') return `I brought rare seeds, sturdy materials, and even sculptures, crafts, and paintings gathered along distant desert routes${nameSuffix}!`;
    if (loc === 'es') return `¡Traje semillas raras, materiales firmes y hasta esculturas, artesanías y pinturas de rutas lejanas del desierto${nameSuffix}!`;
    return `Trouxe sementes raras, materiais de longe e até esculturas, artesanatos e pinturas que juntei pelas rotas distantes do deserto${nameSuffix}!`;
  }
  if (intentKind === 'merchant_routes') {
    if (loc === 'en') return `The dunes shift constantly between oases, yet our caravans still find safe trails across the desert winds.`;
    if (loc === 'es') return `Las dunas cambian todo el tiempo entre oasis, pero nuestras caravanas siempre hallan senderos seguros.`;
    return `As dunas mudam o tempo todo entre um oásis e outro, mas as caravanas sempre acham boas trilhas pelo deserto.`;
  }
  if (intentKind === 'accept_visitor') {
    if (role === 'refugee') {
      if (loc === 'en') return `Thank you so much${nameSuffix}! Just staying warm by the fire out of the sandstorm already feels like home.`;
      if (loc === 'es') return `¡Muchas gracias${nameSuffix}! Poder quedarme junto al fuego lejos de la tormenta ya me da paz.`;
      return `Muito obrigado${nameSuffix}! Só de poder ficar aqui perto da fogueira longe da tempestade já me sinto acolhido.`;
    }
    if (loc === 'en') return `Really${nameSuffix}?! That makes me so happy! I will gather my pack and move into the cabin right away!`;
    if (loc === 'es') return `¿En serio${nameSuffix}?! ¡Qué alegría! ¡Tomo mis cosas y me mudo a la cabaña ahora mismo!`;
    return `Sério${nameSuffix}?! Que alegria! Vou juntar minhas coisas e me mudar pra cabana agora mesmo!`;
  }
  if (intentKind === 'visitor_impressions') {
    if (loc === 'en') return `I traveled from lands far beyond the dunes, and seeing clear water and green sprouts in this oasis lifts any traveler's heart.`;
    if (loc === 'es') return `Vengo de tierras lejanas más allá de las dunas, y ver agua limpia y brotes verdes en este oasis anima a cualquier viajero.`;
    return `Vim de terras distantes além das dunas, e ver água limpa e brotos verdes neste oásis enche qualquer viajante de esperança.`;
  }
  if (intentKind === 'refugee_storm') {
    if (loc === 'en') return `The sandstorm outside is roaring over the ridges... sitting here by the warmth of the hearth makes all the difference.`;
    if (loc === 'es') return `La tormenta de arena ruge afuera sobre las dunas... estar aquí junto al calor de la hoguera lo cambia todo.`;
    return `A tempestade de areia lá fora tá rugindo forte... ficar aqui no quentinho da fogueira faz toda a diferença.`;
  }

  if (intentKind === 'give_firewood') {
    if (loc === 'en') return `Thank you${nameSuffix}! That firewood will keep our hearths burning warm tonight.`;
    if (loc === 'es') return `¡Muchas gracias${nameSuffix}! Esa leña mantendrá el fuego encendido esta noche.`;
    return `Valeu demais${nameSuffix}! Essa lenha vai segurar nossa fogueira acesa hoje.`;
  }
  if (intentKind === 'ask_wood_source') {
    if (loc === 'en') return `Try gathering dry branches near mature trees or groves around the oasis.`;
    if (loc === 'es') return `Busca ramas secas cerca de los árboles maduros o los bosquecillos del oasis.`;
    return `Dá pra cortar ou juntar galhos perto das árvores mais antigas e do bosque.`;
  }
  if (intentKind === 'wood') {
    if (loc === 'en') return `We currently have about ${Math.round(snap.wood)} wood—${snap.wood < 8 ? 'barely enough for the fires!' : 'enough to keep steady for now.'}`;
    if (loc === 'es') return `Ahora mismo tenemos unas ${Math.round(snap.wood)} de leña—${snap.wood < 8 ? '¡casi no alcanza para el fuego!' : 'por ahora aguantamos bien.'}`;
    return `Estamos com cerca de ${Math.round(snap.wood)} de lenha—${snap.wood < 8 ? 'quase não dá pro fogo!' : 'por enquanto dá pra segurar.'}`;
  }
  if (intentKind === 'give_food') {
    if (loc === 'en') return `Bless you${nameSuffix}! Everyone in the village will appreciate this meal.`;
    if (loc === 'es') return `¡Qué alivio${nameSuffix}! Toda la aldea te agradecerá esta comida.`;
    return `Que bênção${nameSuffix}! Todo mundo na vila vai agradecer essa comida.`;
  }
  if (intentKind === 'food') {
    if (loc === 'en') return `We have around ${Math.round(snap.food)} food stored—${snap.food < 8 ? 'we need more harvests or foraging soon.' : 'the pantry looks okay for now.'}`;
    if (loc === 'es') return `Tenemos unas ${Math.round(snap.food)} raciones—${snap.food < 8 ? 'hace falta cosechar o recolectar pronto.' : 'la despensa va bien por ahora.'}`;
    return `Temos cerca de ${Math.round(snap.food)} de comida—${snap.food < 8 ? 'precisamos colher ou cozinhar logo.' : 'a despensa tá tranquila por enquanto.'}`;
  }
  if (intentKind === 'water') {
    const pct = Math.round(snap.greenRatio * 100);
    if (loc === 'en') return `The valley greenery is at ${pct}%—watering near the oasis helps everything bounce back.`;
    if (loc === 'es') return `El verdor del valle está al ${pct}%—regar cerca del oasis ayuda a que todo brote.`;
    return `O verde do vale tá em ${pct}%—regar perto do oásis ajuda tudo a brotar rápido.`;
  }
  if (intentKind === 'work') {
    const tech = Array.isArray(npc?.knownTechs) && npc.knownTechs.length > 0 ? npc.knownTechs[npc.knownTechs.length - 1] : null;
    if (loc === 'en') return tech ? `Working hard as ${jobLabel}! I've been applying what I learned with ${tech}.` : `Keeping busy as ${jobLabel} so the village runs smoothly.`;
    if (loc === 'es') return tech ? `¡Sigo firme como ${jobLabel}! Últimamente aplico lo aprendido con ${tech}.` : `Aquí sigo como ${jobLabel} para que todo marche en la aldea.`;
    return tech ? `Tô firme como ${jobLabel}! Ando aplicando o que aprendi com ${tech}.` : `Tô na lida como ${jobLabel} pra manter a vila funcionando.`;
  }
  if (intentKind === 'praise') {
    if (loc === 'en') return `That means a lot${nameSuffix}! Hearing that makes the whole day brighter.`;
    if (loc === 'es') return `¡Eso significa mucho${nameSuffix}! Me alegra el día escucharlo.`;
    return `Poxa, obrigado${nameSuffix}! Ouvir isso já anima o dia inteiro.`;
  }

  if (role === 'merchant' && (intentKind === 'village' || intentKind === 'general')) {
    if (loc === 'en') return `I just arrived with my caravan${nameSuffix}, and this oasis looks promising! Check my rug whenever you want to trade.`;
    if (loc === 'es') return `Acabo de llegar con mi caravana${nameSuffix}, ¡y este oasis se ve prometedor! Mira mi alfombra cuando quieras comerciar.`;
    return `Acabei de encostar com a caravana${nameSuffix}, e esse oásis tá crescendo bonito! Quando quiser trocar itens, minha banca tá aberta.`;
  }
  if (role === 'refugee' && (intentKind === 'village' || intentKind === 'general')) {
    if (loc === 'en') return `I just got here escaping the sandstorm${nameSuffix}—still catching my breath, mostly grateful for shelter by the fire.`;
    if (loc === 'es') return `Recién llegué huyendo de la tormenta${nameSuffix}—todavía tomo aliento y agradezco el refugio junto al fuego.`;
    return `Acabei de chegar fugindo da tempestade${nameSuffix}—ainda tô retomando o fôlego, só grato pelo abrigo perto do fogo.`;
  }
  if (role === 'visitor' && (intentKind === 'village' || intentKind === 'general')) {
    if (loc === 'en') return `I'm just passing through on my journey${nameSuffix}, admiring how green and welcoming this oasis feels.`;
    if (loc === 'es') return `Solo voy de paso en mi viaje${nameSuffix}, admirando lo verde y acogedor que se siente este oasis.`;
    return `Tô só de passagem pela viagem${nameSuffix}, reparando em como esse oásis tá verde e acolhedor.`;
  }

  if (intentKind === 'village') {
    const pop = snap.villagerCount;
    if (topic === 'low_firewood') {
      if (loc === 'en') return `We have ${pop || 'a few'} folks here, and firewood is our biggest worry right now.`;
      if (loc === 'es') return `Somos ${pop || 'unos pocos'} por aquí, y la leña es lo que más nos urge ahora.`;
      return `Somos ${pop || 'uns poucos'} por aqui, e a maior urgência agora é lenha pro fogo.`;
    }
    if (topic === 'low_food') {
      if (loc === 'en') return `Everyone is pitching in, though our food reserves are getting tight.`;
      if (loc === 'es') return `Todos ayudan como pueden, aunque la comida empieza a escasear.`;
      return `Todo mundo tá ajudando, mas o estoque de comida anda bem apertado.`;
    }
    if (loc === 'en') return `Things are lively with ${pop || 'our'} villagers—step by step the valley grows greener.`;
    if (loc === 'es') return `La aldea sigue activa con ${pop || 'nuestros'} vecinos—poco a poco el valle reverdece.`;
    return `A vila tá firme com ${pop || 'nossos'} moradores—aos poucos o vale vai ficando mais vivo.`;
  }

  // General fallback using Micro-RAG fact when available
  const memFact = Array.isArray(usedFacts) && usedFacts.length > 0 ? usedFacts[0] : '';
  if (loc === 'en') return memFact ? `I hear you${nameSuffix}. Keeps reminding me: ${memFact}` : `Good talking with you${nameSuffix}! Let me know if the village needs a hand.`;
  if (loc === 'es') return memFact ? `Te entiendo${nameSuffix}. Me hace pensar en esto: ${memFact}` : `¡Qué gusto charlar contigo${nameSuffix}! Avísame si hace falta ayuda en la aldea.`;
  return memFact ? `Faz sentido${nameSuffix}. Até lembrei disso: ${memFact}` : `Bom conversar contigo${nameSuffix}! Qualquer coisa na vila, é só chamar.`;
}

export function generateInstantReply({ npc, world, playerText = '', locale, playerProfile } = {}) {
  const safeNpc = ensureNpcDialogueState(npc);
  const loc = resolveSafeLocale(locale);
  const role = getNpcRole(safeNpc);
  const rawText = typeof playerText === 'string' ? playerText.trim() : '';
  const greeting = isGreetingText(rawText);
  const proactive = pickProactiveTopic(safeNpc, world);
  const snap = readWorldSnapshot(world);
  const intent = detectPlayerIntent(rawText, greeting, role);

  let topic = proactive.topic;
  if (role === 'villager') {
    if (intent.kind === 'give_firewood' || intent.kind === 'ask_wood_source' || intent.kind === 'wood') {
      topic = 'low_firewood';
    } else if (intent.kind === 'give_food' || intent.kind === 'food') {
      topic = 'low_food';
    } else if (intent.kind === 'water') {
      topic = 'drought';
    } else if (intent.kind === 'work') {
      topic = 'work_status';
    } else if (intent.kind === 'village' && topic !== 'low_firewood' && topic !== 'low_food') {
      topic = 'valley_mood';
    }
  }

  const usedFacts = retrieveMicroRagFacts(safeNpc, { ...world, locale: loc }, rawText || topic, 3);
  const flavor = getPersonalityFlavor(safeNpc, loc);

  let replyText;
  if (role === 'guide') {
    const facts = retrieveGuideFacts(rawText, 2);
    const intro = greeting || !rawText
      ? 'Oi! Sou o Rui, jacarezinho de roupa preta, só de passagem. Você fechou o tutorial direitinho. '
      : '';
    const body = facts.length
      ? facts.join(' ')
      : 'Boa pergunta. O resumo é: água no balde, verde onde o anel ficar verde, cabana antes da noite e sem pressa — o vale responde ao cuidado.';
    replyText = `${intro}${body} Tem mais alguma pergunta sobre o jogo?`;
    adjustNpcAffinity(safeNpc, 1);
  } else if (intent.kind === 'greeting') {
    replyText = buildGreetingReply({ npc: safeNpc, snap, topic, locale: loc, flavor });
    adjustNpcAffinity(safeNpc, 1);
  } else {
    replyText = buildIntentReply({
      npc: safeNpc,
      snap,
      intentKind: intent.kind,
      topic,
      locale: loc,
      usedFacts,
      playerProfile,
      role
    });
    const isRelevantBoost = ['give_firewood', 'give_food', 'wood', 'food', 'water', 'work', 'open_trade', 'accept_visitor'].includes(intent.kind);
    adjustNpcAffinity(safeNpc, isRelevantBoost ? 2 : 1);
  }

  if (rawText && !(greeting && rawText.length < 18)) {
    const memoryKind = intent.kind === 'give_firewood' || intent.kind === 'give_food' ? 'gift' : 'chat';
    recordNpcMemory(safeNpc, rawText, {
      kind: memoryKind,
      day: snap.day,
      weight: intent.kind === 'give_firewood' || intent.kind === 'give_food' ? 2 : 1
    });
  }

  const chips = buildContextualChips({ npc: safeNpc, world, topic, locale: loc });
  const tone = deriveTone(safeNpc, topic, intent.kind);

  return {
    replyText,
    topic,
    chips,
    usedFacts,
    tone,
    action: intent.action || null,
    intentKind: intent.kind
  };
}

export function buildLlmMessages({ npc, world, playerText = '', locale, history = [], playerProfile } = {}) {
  const safeNpc = ensureNpcDialogueState(npc);
  const loc = resolveSafeLocale(locale);
  const langName = getLocaleLanguageName(loc);
  const role = getNpcRole(safeNpc);
  const rawText = typeof playerText === 'string' ? playerText.trim() : '';
  const greeting = !rawText || isGreetingText(rawText);
  const proactive = pickProactiveTopic(safeNpc, world);
  const facts = retrieveMicroRagFacts(safeNpc, { ...world, locale: loc }, rawText || proactive.topic, 3);

  const name = safeNpc?.name || 'Aldeão';
  const species = getSpeciesLabel(safeNpc, loc);
  const job = getJobLabel(safeNpc, loc);
  const traitPart = safeNpc?.trait ? ` You are ${safeNpc.trait}.` : '';
  const playerPart = playerProfile?.name ? ` Talking to ${playerProfile.name}.` : '';

  const roleDesc =
    role === 'guide'
      ? 'little alligator in black clothes, a passing tutorial guide in DewKeeper who teaches the game, never settles in the village, and always ends by asking if there is another question about the game'
      : role === 'merchant'
      ? 'traveling caravan merchant visiting the oasis village DewKeeper'
      : role === 'refugee'
        ? 'storm refugee seeking shelter in the oasis village DewKeeper'
        : role === 'visitor'
          ? 'traveling visitor checking out the valley in DewKeeper'
          : `${job} village resident living in the oasis village DewKeeper`;

  const personaStyle =
    role === 'guide'
      ? 'a friendly passing guide who teaches the game from the facts given and never invents rules'
      : role === 'merchant'
      ? 'a warm traveling desert merchant'
      : role === 'refugee'
        ? 'a grateful traveler escaping a sandstorm'
        : role === 'visitor'
          ? 'a curious traveler visiting the oasis'
          : 'a cozy rustic villager';

  const proactiveHint =
    role === 'merchant' && greeting
      ? ' Invite the player warmly to inspect your barter rug.'
      : role === 'refugee' && greeting
        ? ' Mention the sandstorm outside and ask to warm up by the fire.'
        : role === 'visitor' && greeting
          ? (proactive.topic === 'visitor_ask_house'
              ? ' Mention you saw an empty cabin and would love to move in.'
              : ' Share a brief traveler impression of the green oasis.')
          : greeting && proactive.topic === 'low_firewood'
            ? ' Mention briefly that firewood is running low.'
            : (greeting && proactive.topic === 'low_food'
              ? ' Mention briefly that food is running low.'
              : (greeting && proactive.topic === 'drought' ? ' Mention that the oasis needs water.' : ''));

  const cleanFact = facts[0] ? ` Context: ${facts[0]}` : '';

  const systemContent =
    `You are ${name}, a ${species} ${roleDesc}.${traitPart}${playerPart}` +
    ` Speak casually like ${personaStyle}, NEVER like an AI assistant (never say "how can I assist you", "I am here to help", or offer guides).` +
    ` Reply strictly in ${langName} using 1 or 2 natural, simple sentences. Do not use HTML tags, brackets, or gibberish.${proactiveHint}${cleanFact}`;

  const cleanHistory = Array.isArray(history)
    ? history
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
        .slice(-4)
        .map((m) => ({ role: m.role, content: m.content.trim() }))
    : [];

  const fallbackUser = loc === 'en' ? 'Hello!' : loc === 'es' ? '¡Hola!' : 'Oi!';
  const userContent = rawText || fallbackUser;

  return [
    { role: 'system', content: systemContent },
    ...cleanHistory,
    { role: 'user', content: userContent }
  ];
}
