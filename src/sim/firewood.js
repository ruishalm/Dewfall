/**
 * Lenha (GDD §7.15): o combustível do dia a dia, separado da tora (madeira de construir).
 * Vem sem matar árvore (poda, gravetos, plantas secas e tocos) ou dos galhos de uma árvore
 * derrubada. As fogueiras acesas gastam lenha da vila todo dia; sem lenha, elas apagam.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */
import { FLORA, STRUCT } from './world.js';
import { ECO_SECONDS_PER_DAY, CLOCK_SECONDS_PER_DAY, speciesAt } from './flora.js';

export const FIREWOOD_CONFIG = {
  // lenha no começo do jogo
  START: 6,
  // lenha para acender uma fogueira nova
  CAMPFIRE_COST: 2,
  // lenha que cada fogueira acesa gasta por dia (relógio do dia, não da ecologia)
  BURN_PER_DAY: 1,
  // poda: lenha por poda e dias de ecologia até a árvore poder ser podada de novo
  PRUNE_YIELD: 5,
  PRUNE_COOLDOWN_DAYS: 2,
  // gravetos: do chão debaixo de árvores adultas; levam um pouco da fertilidade
  TWIG_YIELD: 3,
  TWIG_RADIUS: 2,
  TWIG_MIN_FERTILITY: 0.25,
  TWIG_FERTILITY_COST: 0.12,
  // lenha de plantas secas, tocos e dos galhos de uma árvore derrubada
  DRY_TREE: 4,
  DRY_BUSH: 2,
  STUMP: 2,
  FELL_BRANCHES: 2
};

export { CLOCK_SECONDS_PER_DAY };

function isAdultTree(world, i) {
  if (!world.flora || world.flora[i] !== FLORA.TREE) return false;
  const sp = speciesAt(world, i);
  const adultStage = sp.stageVeg.length;
  const stage = world.plantStage ? world.plantStage[i] : 0;
  return stage >= adultStage || world.veg[i] >= sp.stageVeg[adultStage - 1];
}

function hasAdultTreeWithin(world, x, y, radius) {
  const { size } = world;
  for (let oy = -radius; oy <= radius; oy++) {
    const ny = y + oy;
    if (ny < 0 || ny >= size) continue;
    for (let ox = -radius; ox <= radius; ox++) {
      const nx = x + ox;
      if (nx < 0 || nx >= size || (ox === 0 && oy === 0)) continue;
      if (isAdultTree(world, ny * size + nx)) return true;
    }
  }
  return false;
}

/**
 * Podar ou juntar gravetos em (x, y), sem matar nada. Árvore adulta: poda (+lenha; a árvore
 * recomeça a contagem do próximo fruto). Chão debaixo de árvores adultas: gravetos (+lenha;
 * o chão perde um pouco da fertilidade que os galhos caídos davam).
 * @returns {{ ok: boolean, action: string, message: string }|null} null = nada a podar aqui
 */
export function pruneAt(world, x, y) {
  const { size } = world;
  const i = y * size + x;
  const c = FIREWOOD_CONFIG;
  const fl = world.flora ? world.flora[i] : FLORA.NONE;

  if (fl === FLORA.TREE) {
    if (!isAdultTree(world, i)) {
      return { ok: false, action: 'too_young', message: 'Árvore jovem demais para podar.' };
    }
    const cooldown = c.PRUNE_COOLDOWN_DAYS * ECO_SECONDS_PER_DAY;
    if (world.fruitTimer && world.fruitTimer[i] < cooldown) {
      return { ok: false, action: 'pruned_recently', message: 'Esta árvore ainda está se refazendo.' };
    }
    if (world.fruitTimer) world.fruitTimer[i] = 0;
    world.firewood = (world.firewood || 0) + c.PRUNE_YIELD;
    return { ok: true, action: 'prune', message: `Árvore podada! +${c.PRUNE_YIELD} lenha` };
  }

  if ((fl === FLORA.NONE || fl === FLORA.GRASS) && world.struct[i] === STRUCT.NONE &&
      hasAdultTreeWithin(world, x, y, c.TWIG_RADIUS)) {
    if (world.fertility[i] < c.TWIG_MIN_FERTILITY) {
      return { ok: false, action: 'no_twigs', message: 'Já não tem gravetos aqui.' };
    }
    world.fertility[i] = Math.max(0, world.fertility[i] - c.TWIG_FERTILITY_COST);
    world.firewood = (world.firewood || 0) + c.TWIG_YIELD;
    return { ok: true, action: 'twigs', message: `Gravetos juntados! +${c.TWIG_YIELD} lenha` };
  }
  return null;
}

/**
 * As fogueiras acesas queimam lenha da vila. Quando a lenha acaba, todas apagam (sem calor
 * contra a geada, sem cinza); voltam a acender quando chega lenha.
 * @param {object} world
 * @param {number} dt segundos do relógio do dia
 */
export function stepCampfireFuel(world, dt) {
  const fires = world._campfireCells ? world._campfireCells.length : 0;
  if (world.firewood === undefined) world.firewood = 0;
  const tod = world.timeOfDay ?? 22;
  const isNight = tod >= 20 || tod < 6;
  if (!isNight) {
    // De dia a fogueira apaga automaticamente e não consome lenha
    world.firesLit = false;
    return;
  }
  if (!fires) {
    world.firesLit = world.firewood > 0;
    return;
  }
  // 1 lenha mantém uma fogueira acesa por ~20h de noite (~2 dias/noites de jogo)
  const nightBurnPerHour = 1 / 20;
  const hoursDt = (dt / CLOCK_SECONDS_PER_DAY) * 24;
  const hasEcoKeeper = Array.isArray(world.villagers) &&
    world.villagers.some((v) => v?.job === 'keeper' && Array.isArray(v.knownTechs) && v.knownTechs.includes('tochas_economicas'));
  const fuelMult = hasEcoKeeper ? 0.75 : 1.0;
  world.fireBurnDebt = (world.fireBurnDebt || 0) + fires * nightBurnPerHour * fuelMult * hoursDt;
  while (world.fireBurnDebt >= 1 && world.firewood >= 1) {
    world.firewood -= 1;
    world.fireBurnDebt -= 1;
  }
  if (world.fireBurnDebt >= 1) {
    // sem lenha para a próxima: apagam e a dívida não cresce
    world.fireBurnDebt = 1;
    world.firesLit = false;
  } else {
    world.firesLit = true;
  }
}

/** As fogueiras estão acesas? (à noite e com lenha; de dia apagam) */
export function campfiresLit(world) {
  if (!world) return false;
  const tod = world.timeOfDay ?? 22;
  const isNight = tod >= 20 || tod < 6;
  return isNight && world.firesLit !== false;
}
