/**
 * Flora life forms, ecology constants, and the species table.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 *
 * `world.flora[i]` holds the life form and its state (living, dry, stump).
 * `world.species[i]` says which species that plant is. A species belongs to one
 * form (FLORA.TREE or FLORA.BUSH) and keeps its id through DRY_* and STUMP, so a
 * stump regrows, and a dry plant leaves a dormant seed, of the same species.
 * A cell with no species id (old saves, tests that set `flora` directly) uses the
 * default species of its form, so the simulation behaves exactly as before.
 */

export const FLORA = {
  NONE: 0,
  GRASS: 1,
  BUSH: 2,
  TREE: 3,
  STUMP: 4,
  DRY_BUSH: 5,
  DRY_TREE: 6
};

export const ECOLOGY_CONFIG = {
  GROVE_STABILITY_TARGET: 15,
  TREE_WEIGHT: 5,
  YOUNG_TREE_WEIGHT: 3,
  BUSH_WEIGHT: 2,
  SPROUT_WEIGHT: 0.5,
  TREE_RADIUS: 6,
  TREE_NO_SPREAD_RADIUS: 4,
  YOUNG_TREE_RADIUS: 3.5,
  BUSH_RADIUS: 3.5,
  BUSH_NO_SPREAD_RADIUS: 2.5,
  TREE_EDGE_NEIGHBOR_LIMIT: 3,
  BUSH_LIFESPAN: 420,
  // árvore e arbusto não nascem sozinhos perto de cabana/poço (a grama baixa nasce)
  CLEARING_KEEP_OUT_RADIUS: 4,
  WELL_KEEP_OUT_RADIUS: 7,
  WELL_NO_TREE_RADIUS: 10,
  // o jogador não planta colado no poço (acesso à água)
  WELL_PLANT_CLEARING_RADIUS: 3.5,
  DRY_WINDBREAK_RADIUS: 1,
  HEDGE_LINE_MIN: 4,
  HYDRO_CLUSTER_MIN: 4,
  HUT_STABILIZE_RADIUS: 3,
  CAMPFIRE_WARMTH_RADIUS: 3.5,
  // árvore adulta e saudável puxa água do lençol para o chão das raízes (GDD §7.16):
  // segura a umidade em FLOOR_MIN + FLOOR_PER_AQUIFER × (lençol da região, 0..1), a RATE por segundo
  // (o mínimo passa de 0,25, a umidade em que a grama nasce: a árvore faz o seu halo verde)
  TREE_LIFT_FLOOR_MIN: 0.26,
  TREE_LIFT_FLOOR_PER_AQUIFER: 0.14,
  TREE_LIFT_RATE: 0.03,
  // só perto do tronco (a raiz de algumas espécies vai a 7 tiles; o halo não)
  TREE_LIFT_RADIUS: 2.5,
  // abaixo desta fração de lençol na região não há o que puxar
  TREE_LIFT_MIN_AQUIFER: 0.03,
  // e só com a vida acima desta fração do máximo
  TREE_LIFT_MIN_HP: 0.35,
  // chuva em areia morta escorre: molha só até aqui (abaixo do que acorda a região)
  DEAD_SAND_RAIN_MOISTURE: 0.05,
  WATER_POUR_AMOUNT: 3.0,
  BUSH_MAX_HP: 100,
  TREE_MAX_HP: 150,
  DRY_BUSH_DECAY: 270,
  DRY_TREE_DECAY: 540,
  DORMANT_SEED_LIFESPAN: 540,
  DORMANT_GERMINATE_MOISTURE: 0.32
};

/*
 * Ritmo (GDD §7.12). A base é o ritmo do jogo; o Lab multiplica a velocidade da ecologia
 * (sede, chuva, seca, aquífero, crescimento, idade). O dia (luz, clima) dura o mesmo nos dois.
 * As taxas desta tabela foram calibradas no Lab: por isso a ecologia anda a PACE[pace] / LAB_SPEED.
 */
export const PACE = { jogo: 1, lab: 40 };
export const LAB_SPEED = PACE.lab;
/**
 * Relógio do dia (GDD §7.17): 20 horas de jogo (10 de sol, 10 de noite), 30 s reais por hora,
 * um ciclo de 600 s. Por baixo, world.timeOfDay continua num relógio solar de 24 h (o céu da
 * engine e os limiares da simulação); o HUD mostra as horas na escala de 20.
 */
export const CLOCK_SECONDS_PER_DAY = 600;
export const GAME_HOURS_PER_DAY = 20;
/** Horas do relógio de jogo (0..20) a partir do relógio solar (0..24). */
export function gameHourOf(solarHour) {
  return (solarHour * GAME_HOURS_PER_DAY) / 24;
}
/** Segundos de ecologia (no relógio das taxas) que cabem num dia de jogo no ritmo do jogo. */
export const ECO_SECONDS_PER_DAY = CLOCK_SECONDS_PER_DAY / LAB_SPEED;

/**
 * Fator da ecologia para o ritmo do mundo: 1 no Lab, 1/12 no jogo.
 * @param {object} world
 * @returns {number}
 */
export function ecoScale(world) {
  const mult = PACE[world.pace] ?? PACE.jogo;
  return mult / LAB_SPEED;
}

export const BIOSPHERE_ERAS = [
  { era: 1, name: 'Semente no Pó',      minGreenPct: 0,  growthMul: 10.0 },
  { era: 2, name: 'Broto da Esperança', minGreenPct: 3,  growthMul: 6.0  },
  { era: 3, name: 'Oásis Desperto',     minGreenPct: 8,  growthMul: 4.0  },
  { era: 4, name: 'Mata Ciliar',        minGreenPct: 16, growthMul: 2.5  },
  { era: 5, name: 'Vale Verdejante',    minGreenPct: 28, growthMul: 1.5  },
  { era: 6, name: 'Santuário Vivo',     minGreenPct: 45, growthMul: 1.0  }
];

export function getBiosphereEra(world) {
  const ratio = world?.stats?.greenRatio ?? 0;
  const pct = ratio * 100;
  let current = BIOSPHERE_ERAS[0];
  for (let i = 1; i < BIOSPHERE_ERAS.length; i++) {
    if (pct >= BIOSPHERE_ERAS[i].minGreenPct) current = BIOSPHERE_ERAS[i];
  }
  return current;
}

export function biosphereGrowthMul(world) {
  if (!world || world.pace === 'lab') return 1.0;
  return getBiosphereEra(world).growthMul;
}

export const SPECIES = {
  NONE: 0,
  COMMON_BUSH: 1,
  COMMON_TREE: 2,
  ALGAROBA: 3,
  SALGUEIRO: 4,
  CIPRESTE: 5,
  AROEIRA: 6,
  FOOD_BUSH: 7,
  HEDGE_BUSH: 8,
  HYDRO_BUSH: 9
};

/*
 * Species definition fields. Arrays indexed by stage are clamped to their last entry.
 *
 *   form              FLORA.TREE or FLORA.BUSH
 *   maxHp             hydration at 100% (plantHp ratio thresholds bloom/fruit/disperse use it)
 *   stageVeg[s]       veg needed to go from stage s to s+1; adultStage = stageVeg.length
 *   crowdLock         the last stage is held back (veg capped) while another adult of the
 *                     same form stands within noSpreadRadius
 *   radius[stage]     root / network reach in tiles
 *   weight[stage]     network weight toward GROVE_STABILITY_TARGET
 *   noSpreadRadius    natural sprouting keeps this distance from the same form
 *   rootPull[stage]   HP/s drawn from available soil moisture (before soil and network multipliers)
 *   thirst[stage]     HP/s lost to transpiration (before weather and network relief)
 *   recharge          HP/s gained in rain, at dawn dew (× cover), and in the dew regime
 *   frostHardyStage   stages below this lose HP to night frost unless warmed
 *   rainSponge        aquifer recharge weight per living cell during rain
 *   aquiferRegen      passive aquifer regen per counted living plant
 *   growSpeed         base veg growth per second
 *   litterRadius      leaf litter fertilises soil within this radius when healthy
 *   litterRate        fertility added per second by that litter
 *   litterCap         litter stops fertilising a cell above this fertility
 *   soilFloor         lowest soil-retention multiplier the roots suffer (0 = none; sand-tolerant > 0)
 *   bankPull          HP/s drawn when open water lies within bankReach tiles
 *   bankReach         distance to open water that counts as a riverbank
 *   resin             living plant catches fire from neighbours when its soil is dry
 *   stumpRegrowRate   veg/s a stump of this species gains toward resprouting
 *   plantRule         { minMoisture, needsWaterWithin }: where the player may plant it
 *                     (needsWaterWithin > 0: open water must lie within that many tiles)
 *   seedPool          'common': uses the shared world.seeds; otherwise world.seedBank[key]
 *   shade[stage]      { reach, base, perVeg, minVeg }: strength = base + perVeg * veg, only if veg >= minVeg
 *   shelter[stage]    same, plus `lateral` for the side cone behind the plant
 *   planted           { veg, hp } when the player plants it
 *   germinated        { veg, hp } when a dormant seed sprouts
 *   seedling          { veg, hp } when wind-dispersed overflow lands
 *   dispersal         { minStep, maxStep, neighborRadius, neighborLimit }: edge competition stops
 *                     dispersal at neighborLimit same-form neighbours within neighborRadius
 *   lifeDays          adult life in game days (ritmo do jogo); then the plant dies of old age
 *   fruitEveryDays    an adult gives one fruit every this many game days while it lives
 *                     (it blooms just before). The fruit is a seed for the player (harvest), or it
 *                     falls downwind as a dormant seed; seeds wait in the ground indefinitely
 *   lifespan          { minHp, minDist, maxDist }: kept for reference (old age needs no successor:
 *                     an adult that dies leaves a dormant seed when it rots)
 *   death             { regrow: { veg, hp } | null, dryFuel, dryVeg }: regrow = first drought death
 *                     drops back to a sprout once; then the plant dries
 *   dry               { decay, fertility, dormantNeedsClearance }: dry plant crumbles after `decay`
 *                     seconds into soil fertility, leaving a dormant seed (only away from the same
 *                     form if dormantNeedsClearance)
 *   stumpRegrowHp     HP of the sprout a stump regrows into (trees)
 *   harvest           { wood, seeds } when an adult is cut down (trees leave a stump)
 */
const COMMON_BUSH = {
  id: SPECIES.COMMON_BUSH,
  key: 'arbusto',
  name: 'Arbusto',
  form: FLORA.BUSH,
  maxHp: ECOLOGY_CONFIG.BUSH_MAX_HP,
  stageVeg: [0.45],
  crowdLock: false,
  radius: [0, ECOLOGY_CONFIG.BUSH_RADIUS],
  weight: [ECOLOGY_CONFIG.SPROUT_WEIGHT, ECOLOGY_CONFIG.BUSH_WEIGHT],
  noSpreadRadius: ECOLOGY_CONFIG.BUSH_NO_SPREAD_RADIUS,
  rootPull: [1.4, 2.2],
  thirst: [1.8, 2.6],
  recharge: { rain: 8.5, dawnDew: 2.0, dew: 0.45 },
  frostHardyStage: 2,
  rainSponge: 0.050,
  aquiferRegen: 0.011,
  growSpeed: 0.012,
  litterRadius: 1,
  litterRate: 0.004,
  litterCap: 0.36,
  soilFloor: 0,
  bankPull: 1.55,
  bankReach: 1.6,
  resin: false,
  stumpRegrowRate: 0.015,
  plantRule: { minMoisture: 0.15, needsWaterWithin: 0 },
  seedPool: 'common',
  shade: [{ reach: 1, base: 0.42, perVeg: 0.25, minVeg: 0.35 }],
  shelter: [{ reach: 2, base: 0.48, perVeg: 0.22, minVeg: 0.35, lateral: false }],
  planted: { veg: 0.24, hp: 45 },
  germinated: { veg: 0.20, hp: 45 },
  seedling: { veg: 0.22, hp: 42 },
  dispersal: { minStep: 2, maxStep: 5, neighborRadius: ECOLOGY_CONFIG.BUSH_RADIUS, neighborLimit: 3 },
  lifeDays: ECOLOGY_CONFIG.BUSH_LIFESPAN / ECO_SECONDS_PER_DAY, // 28 dias de jogo
  fruitEveryDays: 7,
  lifespan: { minHp: 35, minDist: 3, maxDist: 5 },
  death: { regrow: null, dryFuel: 0.75, dryVeg: 0.25 },
  dry: { decay: ECOLOGY_CONFIG.DRY_BUSH_DECAY, fertility: 0.16, dormantNeedsClearance: false },
  stumpRegrowHp: 0,
  harvest: { wood: 0, seeds: 0 }
};

const COMMON_TREE = {
  id: SPECIES.COMMON_TREE,
  key: 'arvore',
  name: 'Árvore',
  form: FLORA.TREE,
  maxHp: ECOLOGY_CONFIG.TREE_MAX_HP,
  stageVeg: [0.42, 0.78],
  crowdLock: { checkFrom: 0.72, capVeg: 0.719999 },
  radius: [0, ECOLOGY_CONFIG.YOUNG_TREE_RADIUS, ECOLOGY_CONFIG.TREE_RADIUS],
  weight: [ECOLOGY_CONFIG.SPROUT_WEIGHT, ECOLOGY_CONFIG.YOUNG_TREE_WEIGHT, ECOLOGY_CONFIG.TREE_WEIGHT],
  noSpreadRadius: ECOLOGY_CONFIG.TREE_NO_SPREAD_RADIUS,
  rootPull: [1.5, 2.4, 3.2],
  thirst: [2.2, 3.2, 4.2],
  recharge: { rain: 11.0, dawnDew: 2.6, dew: 0.6 },
  frostHardyStage: 2,
  rainSponge: 0.075,
  aquiferRegen: 0.032,
  growSpeed: 0.0085,
  litterRadius: 2,
  litterRate: 0.004,
  litterCap: 0.36,
  soilFloor: 0,
  bankPull: 1.55,
  bankReach: 1.6,
  resin: false,
  stumpRegrowRate: 0.015,
  plantRule: { minMoisture: 0.15, needsWaterWithin: 0 },
  seedPool: 'common',
  shade: [
    { reach: 1, base: 0.25, perVeg: 0, minVeg: 0 },
    { reach: 2, base: 0.62, perVeg: 0, minVeg: 0 },
    { reach: 3, base: 0.90, perVeg: 0, minVeg: 0 }
  ],
  shelter: [
    { reach: 1, base: 0.25, perVeg: 0, minVeg: 0, lateral: false },
    { reach: 3, base: 0.62, perVeg: 0, minVeg: 0, lateral: false },
    { reach: 5, base: 0.90, perVeg: 0, minVeg: 0, lateral: true }
  ],
  planted: { veg: 0.22, hp: 65 },
  germinated: { veg: 0.22, hp: 65 },
  seedling: { veg: 0.22, hp: 60 },
  dispersal: {
    minStep: 4,
    maxStep: 7,
    neighborRadius: ECOLOGY_CONFIG.TREE_RADIUS,
    neighborLimit: ECOLOGY_CONFIG.TREE_EDGE_NEIGHBOR_LIMIT
  },
  lifeDays: 144,
  fruitEveryDays: 24,
  lifespan: { minHp: 40, minDist: 4, maxDist: 7 },
  death: { regrow: { veg: 0.22, hp: 30 }, dryFuel: 0.85, dryVeg: 0.35 },
  dry: { decay: ECOLOGY_CONFIG.DRY_TREE_DECAY, fertility: 0.22, dormantNeedsClearance: true },
  stumpRegrowHp: 35,
  harvest: { wood: 4, seeds: 1 }
};

/*
 * The four species of the valley (GDD §7.9). Each starts from the common tree and
 * changes what makes it different; numbers are a first proposal, to be tuned in the lab.
 */

// Pioneira: planta em solo quase seco, aguenta areia e aduba em volta; sombra fraca, pouca madeira.
const ALGAROBA = {
  ...COMMON_TREE,
  id: SPECIES.ALGAROBA,
  key: 'algaroba',
  name: 'Algaroba',
  role: 'Pioneira',
  blurb: 'Pega em solo quase seco e na areia, e aduba a terra em volta. Sombra fraca, pouca madeira.',
  maxHp: 130,
  stageVeg: [0.42, 0.74],
  crowdLock: { checkFrom: 0.68, capVeg: 0.679999 },
  radius: [0, 4, 7],
  weight: [0.5, 3, 4],
  rootPull: [1.6, 2.5, 3.0],
  thirst: [1.1, 1.9, 2.6],
  recharge: { rain: 9.0, dawnDew: 2.2, dew: 0.5 },
  frostHardyStage: 1,
  rainSponge: 0.060,
  aquiferRegen: 0.020,
  growSpeed: 0.0058,
  litterRate: 0.009,
  litterCap: 0.5,
  soilFloor: 0.95,
  shade: [
    { reach: 1, base: 0.15, perVeg: 0, minVeg: 0 },
    { reach: 2, base: 0.35, perVeg: 0, minVeg: 0 },
    { reach: 2, base: 0.50, perVeg: 0, minVeg: 0 }
  ],
  shelter: [
    { reach: 1, base: 0.20, perVeg: 0, minVeg: 0, lateral: false },
    { reach: 2, base: 0.45, perVeg: 0, minVeg: 0, lateral: false },
    { reach: 4, base: 0.65, perVeg: 0, minVeg: 0, lateral: true }
  ],
  planted: { veg: 0.22, hp: 90 },
  germinated: { veg: 0.22, hp: 90 },
  seedling: { veg: 0.22, hp: 85 },
  death: { regrow: { veg: 0.22, hp: 40 }, dryFuel: 0.80, dryVeg: 0.35 },
  dry: { decay: 540, fertility: 0.30, dormantNeedsClearance: true },
  stumpRegrowHp: 40,
  plantRule: { minMoisture: 0, needsWaterWithin: 0 },
  growMinMoisture: 0.14,
  seedPool: 'algaroba',
  lifeDays: 96,
  fruitEveryDays: 12,
  harvest: { wood: 2, seeds: 2 }
};

// Água: puxa muita água e recarrega o aquífero; cresce rápido, tem sede alta e só pega perto de água.
const SALGUEIRO = {
  ...COMMON_TREE,
  id: SPECIES.SALGUEIRO,
  key: 'salgueiro',
  name: 'Salgueiro',
  role: 'Água',
  blurb: 'Recarrega o aquífero e cresce rápido. Tem muita sede: só pega a até 3 tiles de água.',
  maxHp: 160,
  stageVeg: [0.40, 0.74],
  crowdLock: { checkFrom: 0.68, capVeg: 0.679999 },
  radius: [0, 4, 6],
  rootPull: [2.4, 3.6, 4.6],
  thirst: [3.0, 4.4, 5.8],
  recharge: { rain: 13.0, dawnDew: 3.0, dew: 0.7 },
  rainSponge: 0.120,
  aquiferRegen: 0.080,
  growSpeed: 0.0125,
  bankPull: 2.4,
  bankReach: 2.5,
  shade: [
    { reach: 1, base: 0.30, perVeg: 0, minVeg: 0 },
    { reach: 2, base: 0.68, perVeg: 0, minVeg: 0 },
    { reach: 3, base: 0.92, perVeg: 0, minVeg: 0 }
  ],
  shelter: [
    { reach: 1, base: 0.20, perVeg: 0, minVeg: 0, lateral: false },
    { reach: 2, base: 0.50, perVeg: 0, minVeg: 0, lateral: false },
    { reach: 4, base: 0.75, perVeg: 0, minVeg: 0, lateral: true }
  ],
  planted: { veg: 0.24, hp: 75 },
  germinated: { veg: 0.24, hp: 75 },
  seedling: { veg: 0.24, hp: 70 },
  dry: { decay: 420, fertility: 0.22, dormantNeedsClearance: true },
  stumpRegrowHp: 45,
  plantRule: { minMoisture: 0.15, needsWaterWithin: 3 },
  seedPool: 'salgueiro',
  lifeDays: 72,
  fruitEveryDays: 10,
  harvest: { wood: 4, seeds: 1 }
};

// Vento: o quebra-vento mais forte e longo, de copa estreita; a resina pega fogo mesmo viva.
const CIPRESTE = {
  ...COMMON_TREE,
  id: SPECIES.CIPRESTE,
  key: 'cipreste',
  name: 'Cipreste',
  role: 'Vento',
  blurb: 'O quebra-vento mais forte e longo. Copa estreita, dá para plantar em fila. A resina pega fogo mesmo viva.',
  maxHp: 150,
  stageVeg: [0.42, 0.80],
  crowdLock: { checkFrom: 0.74, capVeg: 0.739999 },
  radius: [0, 3, 5],
  noSpreadRadius: 3,
  rootPull: [1.4, 2.2, 3.0],
  thirst: [2.0, 2.9, 3.8],
  recharge: { rain: 10.0, dawnDew: 2.4, dew: 0.55 },
  frostHardyStage: 1,
  rainSponge: 0.060,
  aquiferRegen: 0.025,
  growSpeed: 0.0080,
  litterRadius: 1,
  resin: true,
  shade: [
    { reach: 1, base: 0.25, perVeg: 0, minVeg: 0 },
    { reach: 1, base: 0.55, perVeg: 0, minVeg: 0 },
    { reach: 1, base: 0.80, perVeg: 0, minVeg: 0 }
  ],
  shelter: [
    { reach: 1, base: 0.30, perVeg: 0, minVeg: 0, lateral: false },
    { reach: 4, base: 0.75, perVeg: 0, minVeg: 0, lateral: true },
    { reach: 7, base: 0.97, perVeg: 0, minVeg: 0, lateral: true }
  ],
  dispersal: { minStep: 3, maxStep: 6, neighborRadius: 5, neighborLimit: 4 },
  death: { regrow: { veg: 0.22, hp: 30 }, dryFuel: 1.0, dryVeg: 0.35 },
  dry: { decay: 600, fertility: 0.15, dormantNeedsClearance: true },
  plantRule: { minMoisture: 0.15, needsWaterWithin: 0 },
  seedPool: 'cipreste',
  lifeDays: 180,
  fruitEveryDays: 36,
  harvest: { wood: 4, seeds: 1 }
};

// Madeira: cresce devagar, aguenta muito e dá 5 de madeira; o toco rebrota rápido (manejo por corte).
const AROEIRA = {
  ...COMMON_TREE,
  id: SPECIES.AROEIRA,
  key: 'aroeira',
  name: 'Aroeira',
  role: 'Madeira',
  blurb: 'Dá 5 de madeira por corte e o toco rebrota rápido. Cresce na metade da velocidade.',
  maxHp: 210,
  stageVeg: [0.42, 0.82],
  crowdLock: { checkFrom: 0.76, capVeg: 0.759999 },
  weight: [0.5, 3, 6],
  rootPull: [1.5, 2.4, 3.4],
  thirst: [2.0, 3.0, 4.0],
  frostHardyStage: 1,
  growSpeed: 0.0045,
  shade: [
    { reach: 1, base: 0.30, perVeg: 0, minVeg: 0 },
    { reach: 2, base: 0.70, perVeg: 0, minVeg: 0 },
    { reach: 3, base: 0.95, perVeg: 0, minVeg: 0 }
  ],
  dry: { decay: 800, fertility: 0.25, dormantNeedsClearance: true },
  stumpRegrowHp: 90,
  stumpRegrowRate: 0.04,
  seedPool: 'aroeira',
  lifeDays: 300,
  fruitEveryDays: 60,
  harvest: { wood: 10, seeds: 1 }
};

// Comida (Bloco B4): arbusto de bagas que gera alimento periódico e consome umidade do solo.
const FOOD_BUSH = {
  ...COMMON_BUSH,
  id: SPECIES.FOOD_BUSH,
  key: 'baga',
  name: 'Baga',
  role: 'Comida',
  blurb: 'Arbusto frutífero: colhe +2 comida e sementes, mas consome umidade do solo.',
  seedPool: 'baga',
  fruitEveryDays: 5,
  edibleYield: 2,
  moistureDrain: 0.018,
  maxHp: 105
};

// Cerca-viva (Bloco B4): quebra-vento vivo; planta no seco, cresce com água, funciona em linha/diagonal (4+) e umedece as pontas em T.
const HEDGE_BUSH = {
  ...COMMON_BUSH,
  id: SPECIES.HEDGE_BUSH,
  key: 'cerca_viva',
  name: 'Cerca-viva',
  role: 'Vento',
  blurb: 'Corta vento e areia · linha reta ou diagonal 4+. Planta no seco, cresce com água e umedece em T nas pontas.',
  seedPool: 'cerca_viva',
  maxHp: 115,
  plantRule: { minMoisture: 0, needsWaterWithin: 0 },
  growMinMoisture: 0.14,
  shelter: [{ reach: 4, base: 0.78, perVeg: 0.15, minVeg: 0.25, lateral: true }],
  shade: [{ reach: 1, base: 0.55, perVeg: 0.20, minVeg: 0.30 }],
  resin: false
};

// Hídrico / Suculenta (Bloco B4): reservatório vivo que segura umidade em um grid 5x5 (2 tiles ao redor).
const HYDRO_BUSH = {
  ...COMMON_BUSH,
  id: SPECIES.HYDRO_BUSH,
  key: 'suculenta',
  name: 'Suculenta',
  role: 'Água',
  blurb: 'Reservatório vivo: quando hidratada/adulta, mantém um micro-oásis úmido de 5×5 · 2 tiles em volta.',
  seedPool: 'suculenta',
  maxHp: 130,
  thirst: [1.0, 1.4],
  rainSponge: 0.095,
  aquiferRegen: 0.025,
  soilFloor: 0.45
};

const SPECIES_BY_ID = [];
for (const sp of [COMMON_BUSH, COMMON_TREE, ALGAROBA, SALGUEIRO, CIPRESTE, AROEIRA, FOOD_BUSH, HEDGE_BUSH, HYDRO_BUSH]) {
  SPECIES_BY_ID[sp.id] = sp;
}

/** All species definitions, in id order. */
export const SPECIES_LIST = SPECIES_BY_ID.filter(Boolean);

const DEFAULT_SPECIES_BY_FORM = {
  [FLORA.BUSH]: COMMON_BUSH,
  [FLORA.TREE]: COMMON_TREE
};

/** Species the legacy 'seed' and 'tree' tools place. */
export const TOOL_SPECIES = {
  seed: COMMON_BUSH,
  tree: COMMON_TREE
};

/** Species the Plantar tool offers, in drawer order. */
export const PLANTABLE_SPECIES = [
  COMMON_BUSH, FOOD_BUSH, HEDGE_BUSH, HYDRO_BUSH,
  COMMON_TREE, ALGAROBA, SALGUEIRO, CIPRESTE, AROEIRA
];

/** Seeds of each special species the valley starts with (GDD §7.9 + Bloco B4). */
export const STARTING_SEED_BANK = {
  algaroba: 3, salgueiro: 3, cipreste: 3, aroeira: 3,
  baga: 4, cerca_viva: 5, suculenta: 5
};

/**
 * Species definition by its key ('arbusto', 'algaroba', ...), or null.
 * @param {string} key
 * @returns {object|null}
 */
export function speciesByKey(key) {
  return SPECIES_LIST.find((sp) => sp.key === key) || null;
}

/**
 * Seeds the player holds for a species. The common bush and tree share world.seeds;
 * every other species has its own count in world.seedBank.
 * @param {object} world
 * @param {object} sp
 * @returns {number}
 */
export function seedCount(world, sp) {
  if (!sp) return 0;
  if (sp.seedPool === 'common') return world.seeds || 0;
  return (world.seedBank && world.seedBank[sp.seedPool]) || 0;
}

/**
 * Add (or, with a negative n, remove) seeds of a species.
 * @param {object} world
 * @param {object} sp
 * @param {number} n
 */
export function addSeeds(world, sp, n) {
  if (!sp || !n) return;
  if (sp.seedPool === 'common') {
    world.seeds = Math.max(0, (world.seeds || 0) + n);
    return;
  }
  if (!world.seedBank) world.seedBank = {};
  world.seedBank[sp.seedPool] = Math.max(0, (world.seedBank[sp.seedPool] || 0) + n);
}

/**
 * Total seeds the player holds, over every pool.
 * @param {object} world
 * @returns {number}
 */
export function totalSeeds(world) {
  let n = world.seeds || 0;
  if (world.seedBank) for (const k in world.seedBank) n += world.seedBank[k] || 0;
  return n;
}

/**
 * Life form a flora value belongs to: TREE for trees, dry trees and stumps; BUSH for
 * bushes and dry bushes; NONE otherwise.
 * @param {number} fl
 * @returns {number}
 */
export function plantFormOf(fl) {
  if (fl === FLORA.TREE || fl === FLORA.DRY_TREE || fl === FLORA.STUMP) return FLORA.TREE;
  if (fl === FLORA.BUSH || fl === FLORA.DRY_BUSH) return FLORA.BUSH;
  return FLORA.NONE;
}

/**
 * Species definition for a flora value and a stored species id. Falls back to the form's
 * default species when the id is missing or belongs to another form.
 * @param {number} fl
 * @param {number} [id=0]
 * @returns {object|null}
 */
export function speciesFor(fl, id = 0) {
  const form = plantFormOf(fl);
  if (form === FLORA.NONE) return null;
  const def = SPECIES_BY_ID[id];
  return def && def.form === form ? def : DEFAULT_SPECIES_BY_FORM[form];
}

/**
 * Species definition of the plant at cell i, or null if the cell holds no tree or bush.
 * @param {object} world
 * @param {number} i
 * @returns {object|null}
 */
export function speciesAt(world, i) {
  const fl = world.flora ? world.flora[i] : FLORA.NONE;
  return speciesFor(fl, world.species ? world.species[i] : 0);
}

/**
 * Species definition by id, or null.
 * @param {number} id
 * @returns {object|null}
 */
export function speciesById(id) {
  return SPECIES_BY_ID[id] || null;
}

/**
 * Stage a species reaches at a given veg value (ignores the crowd lock).
 * @param {object} sp
 * @param {number} veg
 * @returns {number}
 */
export function stageFromVeg(sp, veg) {
  let stage = 0;
  while (stage < sp.stageVeg.length && veg >= sp.stageVeg[stage]) stage++;
  return stage;
}

/**
 * Value of a per-stage array, clamped to its last entry.
 * @param {Array} arr
 * @param {number} stage
 */
export function atStage(arr, stage) {
  return arr[stage < arr.length ? stage : arr.length - 1];
}

/**
 * Idade adulta (em segundos de ecologia) em que a espécie morre de velhice.
 * @param {object} sp
 * @returns {number}
 */
export function lifeAgeSeconds(sp) {
  return sp.lifeDays * ECO_SECONDS_PER_DAY;
}


/**
 * Segundos de ecologia entre um fruto e o próximo.
 * @param {object} sp
 * @returns {number}
 */
export function fruitIntervalSeconds(sp) {
  return sp.fruitEveryDays * ECO_SECONDS_PER_DAY;
}

/** O fruto maduro fica pendurado esta fração do intervalo; depois cai. A flor vem antes. */
export const FRUIT_CYCLE = { BLOOM_FROM: 0.85, FALL_AT: 1.25 };

/** Dias de jogo que uma semente caída espera, no mínimo, antes de poder brotar. */
export const SEED_MIN_DORMANCY_DAYS = 1;


/**
 * Return maximum HP for a living bush or tree.
 * @param {number} fl
 * @param {object} [sp] species definition; defaults to the form's default species
 * @returns {number}
 */
export function getPlantMaxHp(fl, sp = speciesFor(fl)) {
  if (fl !== FLORA.TREE && fl !== FLORA.BUSH) return 0;
  return sp.maxHp;
}

/**
 * Return root/network connection radius for a living bush or tree at a given stage.
 * @param {number} fl
 * @param {number} stage
 * @param {object} [sp]
 * @returns {number}
 */
export function getPlantRadius(fl, stage, sp = speciesFor(fl)) {
  if (fl !== FLORA.TREE && fl !== FLORA.BUSH) return 0;
  return atStage(sp.radius, stage);
}

/**
 * Return ecological network weight for a living bush or tree at a given stage.
 * @param {number} fl
 * @param {number} stage
 * @param {object} [sp]
 * @returns {number}
 */
export function getPlantNetworkWeight(fl, stage, sp = speciesFor(fl)) {
  if (fl !== FLORA.TREE && fl !== FLORA.BUSH) return 0;
  return atStage(sp.weight, stage);
}
