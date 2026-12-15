/**
 * Tech Tree Enxuta por Aldeão (conhecimento individual + ensino Mestre -> Aprendiz).
 * Pure ES Module — zero DOM dependencies.
 */

import { computeHouseComfort } from './furniture.js';

export const TECH_DEFINITIONS = {
  // Água & Terra
  cantaro_grande: {
    id: 'cantaro_grande',
    job: 'water',
    pillar: 'Água & Terra',
    name: 'Cântaro Grande',
    desc: 'Carrega mais água e hidrata 3×3 por viagem.',
    cost: { wood: 3, straw: 2 },
    baseChance: 0.65
  },
  cobertura_morta: {
    id: 'cobertura_morta',
    job: 'farmer',
    pillar: 'Água & Terra',
    name: 'Cobertura Morta',
    desc: 'Palha nos canteiros segura umidade por mais tempo.',
    cost: { straw: 4, wood: 1 },
    baseChance: 0.65
  },
  semente_selecionada: {
    id: 'semente_selecionada',
    job: 'farmer',
    pillar: 'Água & Terra',
    name: 'Semente Selecionada',
    desc: 'Canteiros rendem +1 comida extra na colheita.',
    requires: 'cobertura_morta',
    cost: { straw: 4, food: 3 },
    baseChance: 0.55
  },
  manejo_sustentavel: {
    id: 'manejo_sustentavel',
    job: 'lumberjack',
    pillar: 'Água & Terra',
    name: 'Manejo Sustentável',
    desc: 'Poda rende mais lenha sem desgastar a árvore.',
    cost: { wood: 4, firewood: 2 },
    baseChance: 0.65
  },
  quebra_vento_vivo: {
    id: 'quebra_vento_vivo',
    job: 'planter',
    pillar: 'Água & Terra',
    name: 'Quebra-vento Vivo',
    desc: 'Mudas plantadas nascem mais resistentes ao vento.',
    cost: { seeds: 3, straw: 2 },
    baseChance: 0.65
  },

  // Vila & Obra
  obra_economica: {
    id: 'obra_economica',
    job: 'builder',
    pillar: 'Vila & Obra',
    name: 'Obra Econômica',
    desc: 'Construtor trabalha 35% mais rápido nas reformas.',
    cost: { wood: 4, stone: 3 },
    baseChance: 0.60
  },
  calcamento_rapido: {
    id: 'calcamento_rapido',
    job: 'mason',
    pillar: 'Vila & Obra',
    name: 'Calçamento Rápido',
    desc: 'Pavimentação mais ágil nas vias e pontes.',
    cost: { stone: 5 },
    baseChance: 0.65
  },
  carpintaria_leve: {
    id: 'carpintaria_leve',
    job: 'carpenter',
    pillar: 'Vila & Obra',
    name: 'Carpintaria Leve',
    desc: 'Pontes de madeira mais duráveis.',
    cost: { wood: 5 },
    baseChance: 0.65
  },
  tochas_economicas: {
    id: 'tochas_economicas',
    job: 'keeper',
    pillar: 'Vila & Obra',
    name: 'Tochas Econômicas',
    desc: 'Fogueiras e tochas consomem menos lenha.',
    cost: { firewood: 5, stone: 2 },
    baseChance: 0.65
  },
  abastecimento_direto: {
    id: 'abastecimento_direto',
    job: 'caretaker',
    pillar: 'Vila & Obra',
    name: 'Abastecimento Direto',
    desc: 'Logística ágil entre Armazém e oficinas.',
    cost: { wood: 4, straw: 3 },
    baseChance: 0.65
  },

  // Forja & Despensa
  galeria_profunda: {
    id: 'galeria_profunda',
    job: 'miner',
    pillar: 'Forja & Despensa',
    name: 'Galeria Profunda',
    desc: 'Extrai +2 pedra e +2 minério extra por turno.',
    cost: { wood: 5, stone: 3 },
    baseChance: 0.60
  },
  forno_barro: {
    id: 'forno_barro',
    job: 'oven',
    pillar: 'Forja & Despensa',
    name: 'Forno de Barro',
    desc: 'Cada fornada assa +2 pães extras com a mesma lenha.',
    cost: { stone: 4, firewood: 3, straw: 2 },
    baseChance: 0.65
  },
  racao_viagem: {
    id: 'racao_viagem',
    job: 'oven',
    pillar: 'Forja & Despensa',
    name: 'Ração de Viagem',
    desc: 'Pães sustentam os aldeões por mais tempo.',
    requires: 'forno_barro',
    cost: { food: 4, firewood: 3 },
    baseChance: 0.55
  },
  ferramentas_simples: {
    id: 'ferramentas_simples',
    job: 'smith',
    pillar: 'Forja & Despensa',
    name: 'Ferramentas Simples',
    desc: 'Forja básica com pedra e madeira.',
    cost: { wood: 3, stone: 3 },
    baseChance: 0.75
  },
  fundicao: {
    id: 'fundicao',
    job: 'smith',
    pillar: 'Forja & Despensa',
    name: 'Fundição',
    desc: 'Usa minério + lenha para forjar o dobro de ferramentas.',
    requires: 'ferramentas_simples',
    cost: { ore: 3, firewood: 4 },
    baseChance: 0.55
  },
  tempera: {
    id: 'tempera',
    job: 'smith',
    pillar: 'Forja & Despensa',
    name: 'Têmpera',
    desc: 'Resfriamento com água: +1 ferramenta bônus por forja.',
    requires: 'fundicao',
    cost: { ore: 4, firewood: 4, bucketWater: 1 },
    baseChance: 0.45
  }
};

export function getTechsForJob(job) {
  return Object.values(TECH_DEFINITIONS).filter((t) => t.job === job);
}

export function villagerHasTech(villager, techId) {
  return Array.isArray(villager?.knownTechs) && villager.knownTechs.includes(techId);
}

export function getNextResearchableTech(villager) {
  if (!villager) return null;
  const list = getTechsForJob(villager.job);
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (villagerHasTech(villager, t.id)) continue;
    if (t.requires && !villagerHasTech(villager, t.requires)) continue;
    return t;
  }
  return null;
}

export function formatTechCost(cost) {
  if (!cost) return '';
  const p = [];
  if (cost.wood) p.push(`${cost.wood} 🪵`);
  if (cost.stone) p.push(`${cost.stone} 🪨`);
  if (cost.ore) p.push(`${cost.ore} ⛓️`);
  if (cost.firewood) p.push(`${cost.firewood} 🔥`);
  if (cost.straw) p.push(`${cost.straw} 🌾`);
  if (cost.food) p.push(`${cost.food} 🫐`);
  if (cost.seeds) p.push(`${cost.seeds} 🌱`);
  if (cost.bucketWater) p.push(`${cost.bucketWater} 💧`);
  return p.join('  ');
}

export function canAttemptResearch(world, villager, techId) {
  const tech = TECH_DEFINITIONS[techId];
  if (!world || !villager || !tech || villager.job !== tech.job) {
    return { ok: false, reason: 'Pesquisa indisponível para este aldeão.' };
  }
  if (villagerHasTech(villager, techId)) {
    return { ok: false, reason: 'Aldeão já domina esta técnica.' };
  }
  if (tech.requires && !villagerHasTech(villager, tech.requires)) {
    const req = TECH_DEFINITIONS[tech.requires];
    return { ok: false, reason: `Requer antes: ${req?.name || tech.requires}` };
  }
  const c = tech.cost || {};
  const missing = [];
  if ((world.wood || 0) < (c.wood || 0)) missing.push(`${c.wood} 🪵`);
  if ((world.stone || 0) < (c.stone || 0)) missing.push(`${c.stone} 🪨`);
  if ((world.ore || 0) < (c.ore || 0)) missing.push(`${c.ore} ⛓️`);
  if ((world.firewood || 0) < (c.firewood || 0)) missing.push(`${c.firewood} 🔥`);
  if ((world.straw || 0) < (c.straw || 0)) missing.push(`${c.straw} 🌾`);
  if ((world.food || 0) < (c.food || 0)) missing.push(`${c.food} 🫐`);
  if ((world.seeds || 0) < (c.seeds || 0)) missing.push(`${c.seeds} 🌱`);
  if ((world.bucketWater || 0) < (c.bucketWater || 0)) missing.push(`${c.bucketWater} 💧`);
  if (missing.length > 0) {
    return { ok: false, reason: `Falta: ${missing.join(', ')}` };
  }
  return { ok: true, tech };
}

/**
 * Tenta pesquisar uma técnica para um aldeão específico.
 * Se falhar, soma +30% de progresso garantido (`researchProgress[techId]`) para a próxima tentativa.
 */
export function attemptVillagerResearch(world, villager, techId, rollOverride = null) {
  const check = canAttemptResearch(world, villager, techId);
  if (!check.ok) return check;
  const { tech } = check;
  const c = tech.cost || {};
  if (c.wood) world.wood -= c.wood;
  if (c.stone) world.stone -= c.stone;
  if (c.ore) world.ore -= c.ore;
  if (c.firewood) world.firewood -= c.firewood;
  if (c.straw) world.straw -= c.straw;
  if (c.food) world.food -= c.food;
  if (c.seeds) world.seeds -= c.seeds;
  if (c.bucketWater) world.bucketWater -= c.bucketWater;

  if (!villager.researchProgress) villager.researchProgress = {};
  const bonus = villager.researchProgress[techId] || 0;
  const traitBonus = villager.trait === 'research_bonus' ? 0.10 : 0;
  const shelfBonus = (villager.homeIdx >= 0 && computeHouseComfort(world, villager.homeIdx).hasBookshelf) ? 0.05 : 0;
  const chance = Math.min(1, tech.baseChance + bonus + traitBonus + shelfBonus);
  const roll = rollOverride !== null ? rollOverride : Math.random();

  if (roll <= chance || bonus >= 0.99) {
    if (!Array.isArray(villager.knownTechs)) villager.knownTechs = [];
    villager.knownTechs.push(techId);
    delete villager.researchProgress[techId];
    return {
      ok: true,
      discovered: true,
      tech,
      message: `★ Descoberta! ${tech.name} aprendida!`
    };
  }

  const nextProgress = Math.min(1, bonus + 0.30);
  villager.researchProgress[techId] = nextProgress;
  return {
    ok: true,
    discovered: false,
    progress: nextProgress,
    tech,
    message: `Experimento falhou, mas rendeu +30% (${Math.round(nextProgress * 100)}%) em ${tech.name}!`
  };
}

/**
 * Mestre ensina uma técnica que já domina para um Aprendiz da mesma profissão.
 */
export function teachTechToApprentice(world, master, apprentice, techId) {
  if (!master || !apprentice || master.id === apprentice.id || master.job !== apprentice.job) {
    return { ok: false, reason: 'Precisa ser da mesma profissão.' };
  }
  if (!villagerHasTech(master, techId)) {
    return { ok: false, reason: 'O mestre ainda não domina esta técnica.' };
  }
  if (villagerHasTech(apprentice, techId)) {
    return { ok: false, reason: 'O aprendiz já domina esta técnica.' };
  }
  const tech = TECH_DEFINITIONS[techId];
  if (tech?.requires && !villagerHasTech(apprentice, tech.requires)) {
    const req = TECH_DEFINITIONS[tech.requires];
    return { ok: false, reason: `Aprendiz precisa primeiro de: ${req?.name || tech.requires}` };
  }
  if (!Array.isArray(apprentice.knownTechs)) apprentice.knownTechs = [];
  apprentice.knownTechs.push(techId);
  if (apprentice.researchProgress) delete apprentice.researchProgress[techId];
  return {
    ok: true,
    tech,
    message: `★ ${tech?.name || techId} ensinada ao aprendiz!`
  };
}

export function findVillagerForHut(world, hutIdx) {
  if (!world || !Array.isArray(world.villagers) || hutIdx < 0) return null;
  return world.villagers.find((v) => v && v.homeIdx === hutIdx) || null;
}

export function getTechStarsForLotAt(world, cellIdx) {
  if (!world || !Array.isArray(world.lots) || cellIdx < 0) return 0;
  const sx = cellIdx % world.size;
  const sy = (cellIdx / world.size) | 0;
  for (let i = 0; i < world.lots.length; i++) {
    const lot = world.lots[i];
    if (!lot || lot.hutIdx < 0 || !Array.isArray(lot.modules)) continue;
    for (let m = 0; m < lot.modules.length; m++) {
      const mod = lot.modules[m];
      if (sx >= mod.x && sx < mod.x + 9 && sy >= mod.y && sy < mod.y + 9) {
        const owner = findVillagerForHut(world, lot.hutIdx);
        return Array.isArray(owner?.knownTechs) ? owner.knownTechs.length : 0;
      }
    }
  }
  return 0;
}
