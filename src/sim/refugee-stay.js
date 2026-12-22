/**
 * Regra de permanência do refugiado de tempestade.
 *
 * Abrigo temporário é sempre permitido. Virar morador permanente exige
 * as duas coisas ao mesmo tempo:
 *   1. estoque de comida bom para quem já mora + quem chegaria;
 *   2. produção de comida ativa e renovável no vale.
 *
 * Mecânica e chat leem esta mesma avaliação, para o NPC não prometer
 * ficar quando o jogo ainda não deixa — nem recusar quando já deixa.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */
import { STRUCT, FLORA } from './world.js';

export const REFUGEE_STAY_RULES = {
  // "Estoque bom": pelo menos 12, e 4 por pessoa contando o refugiado.
  minFoodStock: 12,
  foodPerPerson: 4,
  minGrowingCrops: 2,
  minFruitingPlants: 3,
  minAdultFoodPlants: 6,
  minChickens: 2
};

const PRODUCER_JOBS = new Set(['farmer', 'planter', 'forager', 'oven', 'generalist']);

function finiteOrZero(value) {
  return Number.isFinite(value) ? value : 0;
}

/** Refugiado atual ou quem já foi abrigado/voltou depois da tempestade. */
export function isStormRefugee(npc) {
  return Boolean(npc && (npc.stormRefugee || npc.archetype === 'refugee'));
}

export function assessRefugeeStay(world) {
  const w = world && typeof world === 'object' ? world : {};
  const villagers = Array.isArray(w.villagers) ? w.villagers : [];
  const villagerCount = villagers.length;
  const foodStock = Math.max(0, finiteOrZero(w.food) + finiteOrZero(w.cookedFood));
  const foodNeeded = Math.max(
    REFUGEE_STAY_RULES.minFoodStock,
    (villagerCount + 1) * REFUGEE_STAY_RULES.foodPerPerson
  );
  const foodGood = foodStock >= foodNeeded;

  let cropBeds = 0;
  let growingCrops = 0;
  let ripeCrops = 0;
  let ovens = 0;
  if (w.struct) {
    for (let i = 0; i < w.struct.length; i++) {
      if (w.struct[i] === STRUCT.CROP) {
        cropBeds += 1;
        const growth = finiteOrZero(w.crops?.[i]);
        if (growth >= 1) ripeCrops += 1;
        if (growth > 0.05) growingCrops += 1;
      } else if (w.struct[i] === STRUCT.OVEN) {
        ovens += 1;
      }
    }
  }

  let fruitingPlants = 0;
  let adultFoodPlants = 0;
  if (w.flora) {
    for (let i = 0; i < w.flora.length; i++) {
      const fl = w.flora[i];
      if (fl !== FLORA.BUSH && fl !== FLORA.TREE) continue;
      if ((w.plantFlags?.[i] & 4) !== 0) fruitingPlants += 1;
      if (finiteOrZero(w.plantStage?.[i]) >= 1) adultFoodPlants += 1;
    }
  }

  const chickens = Array.isArray(w.fauna)
    ? w.fauna.filter((critter) => critter?.kind === 'chicken').length
    : 0;
  const eggDrops = Array.isArray(w.eggDrops) ? w.eggDrops.length : 0;
  const producerJobs = villagers.filter((v) => PRODUCER_JOBS.has(v?.job)).length;
  const ovenActive = ovens > 0
    && villagerCount > 0
    && finiteOrZero(w.food) >= 2
    && finiteOrZero(w.firewood) >= 1;

  const productionSignals = [];
  if (ripeCrops > 0) productionSignals.push('ripe_crops');
  if (growingCrops >= REFUGEE_STAY_RULES.minGrowingCrops) productionSignals.push('growing_crops');
  if (fruitingPlants >= REFUGEE_STAY_RULES.minFruitingPlants) productionSignals.push('fruiting_plants');
  if (adultFoodPlants >= REFUGEE_STAY_RULES.minAdultFoodPlants) productionSignals.push('adult_food_plants');
  if (chickens >= REFUGEE_STAY_RULES.minChickens || (chickens >= 1 && eggDrops > 0)) {
    productionSignals.push('chickens');
  }
  if (ovenActive) productionSignals.push('oven');
  if (
    producerJobs > 0
    && (growingCrops >= 1 || fruitingPlants >= 1 || adultFoodPlants >= 3 || chickens >= 1 || ovens > 0)
  ) {
    productionSignals.push('producer_at_work');
  }

  const productionActive = productionSignals.length > 0;
  const missing = [];
  if (!foodGood) missing.push('food');
  if (!productionActive) missing.push('production');

  return {
    canStay: foodGood && productionActive,
    foodStock,
    foodNeeded,
    foodGood,
    productionActive,
    productionSignals,
    missing,
    villagerCount,
    cropBeds,
    growingCrops,
    ripeCrops,
    fruitingPlants,
    adultFoodPlants,
    chickens,
    eggDrops,
    ovens,
    ovenActive,
    producerJobs
  };
}
