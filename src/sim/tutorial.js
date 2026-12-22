/**
 * Tutorial diegético do DewKeeper (dez/2026, desenho do Rui).
 *
 * Vale novo de tutorial começa zerado de recursos: cada missão entrega o que
 * a próxima precisa (sementes, madeira, comida, lenha). Seis missões fecham
 * o tutorial; a sétima é epílogo opcional — invoca o Rui, jacarezinho de
 * roupa preta, visitante de passagem que ensina o jogo e nunca fica.
 *
 * Módulo puro: sem DOM. A UI (src/ui/tutorial-card.js) só desenha o cartão
 * e repassa eventos reais do jogo (applyTool, restUntilDawn, movimento).
 */

export const TUTORIAL_MISSIONS = [
  { id: 'walk', icon: '/icons/pata.svg', title: 'Desperte.', text: 'Caminhe pelo vale seco.' },
  { id: 'refill', icon: '/icons/agua-balde.svg', title: 'Encha o balde.', text: 'São 2 toques: Água, depois o poço.' },
  { id: 'water', icon: '/icons/gota-de-orvalho.svg', title: 'Regue a terra seca', text: 'perto do poço.', goal: 3 },
  { id: 'plant', icon: '/icons/plantar.svg', title: 'Plante', text: 'onde o anel ficar verde.' },
  { id: 'hut', icon: '/icons/cabana.svg', title: 'Construa uma cabana', text: 'antes da noite.' },
  { id: 'rest', icon: '/icons/amanhecer.svg', title: 'Descanse até o amanhecer.', text: 'A noite faz crescer 2×.' }
];

/** Recompensa ao concluir cada missão: o insumo da próxima. */
const MISSION_REWARDS = {
  walk: { food: 1 },
  refill: {},
  water: { seeds: 6, seedBank: { algaroba: 3, salgueiro: 2 }, food: 1 },
  plant: { wood: 5, firewood: 4, food: 2 },
  hut: { food: 2, firewood: 2 },
  rest: { seeds: 4, wood: 3, food: 3, firewood: 3 }
};

const REWARD_LABELS = {
  seeds: 'sementes', wood: 'madeira', firewood: 'lenha', food: 'comida', stone: 'pedra'
};

export function createTutorialState() {
  return {
    active: true,
    done: {},
    waterCount: 0,
    rewarded: {},
    anchor: null,
    epilogue: 'pending', // pending | summoned | done | skipped
    ruiId: null,
    completed: false,
    skipped: false,
    openingSeen: false
  };
}

/** Save antigo (sem campo tutorial): nasce concluído, nunca incomoda. */
export function legacyTutorialState() {
  return {
    active: false,
    done: {},
    waterCount: 0,
    rewarded: {},
    anchor: null,
    epilogue: 'skipped',
    ruiId: null,
    completed: true,
    skipped: true,
    openingSeen: true
  };
}

export function normalizeTutorialState(raw) {
  if (!raw || typeof raw !== 'object') return legacyTutorialState();
  const base = createTutorialState();
  const state = {
    ...base,
    active: Boolean(raw.active),
    done: raw.done && typeof raw.done === 'object' ? { ...raw.done } : {},
    waterCount: Number.isFinite(raw.waterCount) ? Math.max(0, Math.floor(raw.waterCount)) : 0,
    rewarded: raw.rewarded && typeof raw.rewarded === 'object' ? { ...raw.rewarded } : {},
    anchor: raw.anchor && Number.isFinite(raw.anchor.x) && Number.isFinite(raw.anchor.y)
      ? { x: raw.anchor.x, y: raw.anchor.y } : null,
    epilogue: ['pending', 'summoned', 'done', 'skipped'].includes(raw.epilogue) ? raw.epilogue : 'pending',
    ruiId: raw.ruiId ?? null,
    completed: Boolean(raw.completed),
    skipped: Boolean(raw.skipped),
    openingSeen: Boolean(raw.openingSeen)
  };
  return state;
}

/** Zera os recursos do vale novo: as quests é que abastecem. */
export function zeroTutorialResources(world) {
  if (!world) return world;
  world.bucketWater = 0;
  world.seeds = 0;
  if (world.seedBank && typeof world.seedBank === 'object') {
    for (const key of Object.keys(world.seedBank)) world.seedBank[key] = 0;
  }
  world.wood = 0;
  world.firewood = 0;
  world.food = 0;
  world.cookedFood = 0;
  world.stone = 0;
  world.straw = 0;
  world.charcoal = 0;
  world.ore = 0;
  world.tools = 0;
  world.eggs = 0;
  return world;
}

export function currentMission(state) {
  if (!state?.active || state.completed || state.skipped) return null;
  return TUTORIAL_MISSIONS.find((m) => !state.done[m.id]) || null;
}

export function tutorialProgress(state) {
  const doneCount = TUTORIAL_MISSIONS.filter((m) => state?.done?.[m.id]).length;
  return { doneCount, total: TUTORIAL_MISSIONS.length };
}

function grantReward(world, state, missionId) {
  if (state.rewarded[missionId]) return [];
  state.rewarded[missionId] = true;
  const reward = MISSION_REWARDS[missionId] || {};
  const parts = [];
  for (const [key, amount] of Object.entries(reward)) {
    if (key === 'seedBank') {
      if (!world.seedBank || typeof world.seedBank !== 'object') world.seedBank = {};
      for (const [sp, n] of Object.entries(amount)) {
        world.seedBank[sp] = (world.seedBank[sp] || 0) + n;
      }
      parts.push('sementes especiais');
    } else if (Number.isFinite(amount) && amount > 0) {
      world[key] = (world[key] || 0) + amount;
      parts.push(`+${amount} ${REWARD_LABELS[key] || key}`);
    }
  }
  return parts;
}

function completeMission(world, state, missionId, events) {
  if (state.done[missionId]) return;
  state.done[missionId] = true;
  const mission = TUTORIAL_MISSIONS.find((m) => m.id === missionId);
  const rewardParts = grantReward(world, state, missionId);
  events.push({
    type: 'mission_done',
    missionId,
    message: rewardParts.length
      ? `${mission?.title || ''} O vale te entrega: ${rewardParts.join(', ')}.`
      : `${mission?.title || ''} Feito.`
  });
  if (TUTORIAL_MISSIONS.every((m) => state.done[m.id])) {
    state.completed = true;
    state.active = false;
    events.push({
      type: 'tutorial_complete',
      message: 'Guardião do Vale. O tutorial fecha aqui — mas alguém vem aí, se você quiser receber.'
    });
  }
}

/**
 * Recebe um evento real do jogo e avança missões (não-linear: feito
 * adiantado marca em silêncio, nunca manda refazer).
 * event: { kind:'move', x, y } | { kind:'tool', action } | { kind:'rest' }
 * Retorna lista de eventos de UI (missão concluída, tutorial fechado).
 */
export function notifyTutorial(world, event) {
  const events = [];
  const state = world?.tutorial;
  if (!state || !state.active || state.completed || state.skipped || !event) return events;

  if (event.kind === 'move' && Number.isFinite(event.x) && Number.isFinite(event.y)) {
    if (!state.anchor) {
      state.anchor = { x: event.x, y: event.y };
    } else if (!state.done.walk && Math.hypot(event.x - state.anchor.x, event.y - state.anchor.y) >= 4) {
      completeMission(world, state, 'walk', events);
    }
  } else if (event.kind === 'tool') {
    const action = event.action;
    if (action === 'refill') completeMission(world, state, 'refill', events);
    else if (action === 'water') {
      state.waterCount += 1;
      if (state.waterCount >= 3) completeMission(world, state, 'water', events);
      else events.push({ type: 'progress', missionId: 'water', message: null });
    } else if (action === 'plant' || action === 'seed' || action === 'tree') {
      completeMission(world, state, 'plant', events);
    } else if (action === 'hut') {
      completeMission(world, state, 'hut', events);
    }
  } else if (event.kind === 'rest') {
    completeMission(world, state, 'rest', events);
  }
  return events;
}

export function skipTutorial(world) {
  const state = world?.tutorial;
  if (!state) return;
  state.active = false;
  state.skipped = true;
  state.epilogue = 'skipped';
}

export function skipEpilogue(world) {
  const state = world?.tutorial;
  if (state && state.epilogue === 'pending') state.epilogue = 'skipped';
}

/** Epílogo disponível: tutorial fechado na 6 e Rui ainda não chamado. */
export function epilogueAvailable(world) {
  const state = world?.tutorial;
  return Boolean(state?.completed && !state.skipped && state.epilogue === 'pending');
}
