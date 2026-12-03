/**
 * Deterministic thermohydro simulation step, player tools, fire advection, and ecological collapse.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */

import { MAT, STRUCT, recomputeCoverFields, recomputeStats } from './world.js';
import { sampleWind, hash2i } from './rng.js';

const DIRS_4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1]
];

const DIRS_8 = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2]
];

function updateCellMaterial(mat, water, fertility, ash, moisture, i) {
  if (mat[i] === MAT.ROCK) return;

  if (water[i] > 0.12) {
    mat[i] = MAT.WATER;
  } else if (fertility[i] > 0.28 && moisture[i] > 0.12) {
    mat[i] = MAT.FERTILE;
  } else if (ash[i] > 0.18 && fertility[i] <= 0.28) {
    mat[i] = MAT.ASH;
  } else if (moisture[i] > 0.18) {
    mat[i] = MAT.WET_SAND;
  } else {
    mat[i] = MAT.SAND;
  }
}

/**
 * Apply a player tool at grid coordinates (gx, gy).
 * @param {object} world
 * @param {string} tool
 * @param {number} gx
 * @param {number} gy
 * @returns {{ ok: boolean, action: string, message: string }}
 */
export function applyTool(world, tool, gx, gy) {
  const x = Math.floor(gx);
  const y = Math.floor(gy);
  const { size } = world;

  if (x < 0 || x >= size || y < 0 || y >= size) {
    return { ok: false, action: 'out_of_bounds', message: 'Fora dos limites do vale.' };
  }
  if (world.collapsed) {
    return { ok: false, action: 'collapsed', message: 'O vale colapsou.' };
  }

  const idx = y * size + x;
  const { hmap, water, moisture, fertility, ash, veg, dryFuel, fire, struct, mat } = world;

  switch (tool) {
    case 'dig': {
      if (mat[idx] === MAT.ROCK && hmap[idx] > 2.2) {
        return { ok: false, action: 'blocked', message: 'Rocha firme demais para cavar.' };
      }
      const salvagedWood = veg[idx] >= 0.50 ? 1 : 0;
      if (salvagedWood > 0) {
        world.wood += salvagedWood;
      }
      hmap[idx] = Math.max(-2.0, hmap[idx] - 0.65);
      veg[idx] = 0;
      dryFuel[idx] = 0;
      fire[idx] = 0;
      const hadCoverStruct = struct[idx] === STRUCT.WINDBREAK || struct[idx] === STRUCT.HUT;
      if (struct[idx] !== STRUCT.HUT) {
        struct[idx] = STRUCT.NONE;
      }

      // Immediately seed trickle if any 4-neighbor holds water
      for (let d = 0; d < 4; d++) {
        const nx = x + DIRS_4[d][0];
        const ny = y + DIRS_4[d][1];
        if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
        const ni = ny * size + nx;
        if (water[ni] > 0.15) {
          water[idx] = Math.max(water[idx], 0.25);
          moisture[idx] = Math.max(moisture[idx], 0.5);
          break;
        }
      }

      updateCellMaterial(mat, water, fertility, ash, moisture, idx);
      if (hadCoverStruct || salvagedWood > 0) recomputeCoverFields(world);
      recomputeStats(world);
      return {
        ok: true,
        action: 'dig',
        message: salvagedWood > 0 ? 'Valeta escavada (+1 🪵 recuperada).' : 'Valeta escavada.'
      };
    }

    case 'fill': {
      if (struct[idx] === STRUCT.CAMPFIRE && world.stone > 0) {
        world.stone -= 1;
        struct[idx] = STRUCT.CAMPFIRE_RINGED;
        recomputeStats(world);
        return { ok: true, action: 'ring_campfire', message: 'Fogueira cercada com pedras! (Sem faíscas)' };
      }
      if (mat[idx] === MAT.ROCK && hmap[idx] > 2.2) {
        return { ok: false, action: 'blocked', message: 'Não é possível aterrar sobre rocha alta.' };
      }
      hmap[idx] = Math.min(4.0, hmap[idx] + 0.6);
      water[idx] = Math.max(0, water[idx] - 0.8);
      if (water[idx] < 0.12) water[idx] = 0;
      fire[idx] = 0;
      if (mat[idx] === MAT.WATER || mat[idx] === MAT.ASH) {
        mat[idx] = MAT.SAND;
      }
      updateCellMaterial(mat, water, fertility, ash, moisture, idx);
      recomputeStats(world);
      return { ok: true, action: 'fill', message: 'Terreno aterrado com areia.' };
    }

    case 'water': {
      if (water[idx] > 0.15) {
        world.bucketWater = world.bucketMax;
        return { ok: true, action: 'refill', message: 'Balde enchido na água!' };
      }
      if (world.bucketWater <= 0) {
        return { ok: false, action: 'empty_bucket', message: 'Balde vazio! Encha em uma poça ou canal.' };
      }
      world.bucketWater -= 1;

      const targets = [[x, y]];
      for (let d = 0; d < 4; d++) {
        targets.push([x + DIRS_4[d][0], y + DIRS_4[d][1]]);
      }

      for (let t = 0; t < targets.length; t++) {
        const tx = targets[t][0];
        const ty = targets[t][1];
        if (tx < 0 || tx >= size || ty < 0 || ty >= size) continue;
        const ti = ty * size + tx;
        if (mat[ti] === MAT.ROCK && hmap[ti] > 2.2) continue;

        fire[ti] = 0;
        if (ash[ti] > 0.08) {
          fertility[ti] = Math.min(1, fertility[ti] + ash[ti] * 0.9 + 0.35);
          ash[ti] = 0;
        }
        moisture[ti] = Math.min(1, moisture[ti] + 0.85);
        updateCellMaterial(mat, water, fertility, ash, moisture, ti);
      }

      recomputeStats(world);
      return { ok: true, action: 'water', message: 'Solo regado e cinzas compostadas.' };
    }

    case 'seed': {
      if (veg[idx] >= 0.85) {
        veg[idx] = 0.35;
        world.seeds += 2;
        world.wood += 1;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Colheita realizada! +2 sementes, +1 madeira.' };
      }
      if (world.seeds <= 0) {
        return { ok: false, action: 'no_seeds', message: 'Sem sementes disponíveis.' };
      }
      if (mat[idx] === MAT.ROCK) {
        return { ok: false, action: 'blocked', message: 'Não é possível plantar em rocha.' };
      }
      if (water[idx] >= 0.25) {
        return { ok: false, action: 'flooded', message: 'Solo alagado demais para plantar.' };
      }
      if (fire[idx] > 0.01) {
        return { ok: false, action: 'burning', message: 'Apague o fogo antes de plantar.' };
      }
      if (moisture[idx] < 0.15) {
        return { ok: false, action: 'dry_soil', message: 'Solo seco demais! Irrigue antes de plantar.' };
      }

      world.seeds -= 1;
      veg[idx] = Math.max(veg[idx], 0.28);
      dryFuel[idx] = Math.max(0, dryFuel[idx] - 0.3);
      recomputeCoverFields(world);
      recomputeStats(world);
      return { ok: true, action: 'seed', message: 'Semente plantada!' };
    }

    case 'harvest': {
      if (struct[idx] === STRUCT.WINDBREAK || struct[idx] === STRUCT.RUIN_FIRE) {
        struct[idx] = STRUCT.NONE;
        world.wood += 1;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Madeira recuperada! +1 🪵' };
      }
      if (struct[idx] === STRUCT.RUIN_HUT) {
        struct[idx] = STRUCT.NONE;
        world.stone += 2;
        world.wood += 1;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Ruína desmontada! +2 🪨 +1 🪵' };
      }
      if (veg[idx] >= 0.78) {
        veg[idx] = 0.22;
        world.wood += 3;
        world.seeds += 2;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Árvore cortada! +3 🪵 +2 🌱' };
      }
      if (veg[idx] >= 0.45) {
        veg[idx] = 0.20;
        world.wood += 1;
        world.seeds += 2;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Arbusto colhido! +1 🪵 +2 🌱' };
      }
      if (veg[idx] >= 0.22) {
        veg[idx] = 0.10;
        world.wood += 1;
        world.seeds += 1;
        recomputeCoverFields(world);
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Ramos colhidos! +1 🪵 +1 🌱' };
      }
      if (mat[idx] === MAT.ROCK) {
        world.stone += 1;
        recomputeStats(world);
        return { ok: true, action: 'harvest', message: 'Pedra extraída da rocha! +1 🪨' };
      }
      return {
        ok: false,
        action: 'nothing_to_harvest',
        message: 'Mire em árvores, arbustos, ruínas ou rochas para coletar.'
      };
    }

    case 'windbreak': {
      if (world.wood < 1) {
        return { ok: false, action: 'no_wood', message: 'Madeira insuficiente (precisa 1).' };
      }
      if (mat[idx] === MAT.ROCK || water[idx] >= 0.2) {
        return { ok: false, action: 'blocked', message: 'Terreno impróprio para quebra-vento.' };
      }
      world.wood -= 1;
      struct[idx] = STRUCT.WINDBREAK;
      fire[idx] = 0;
      recomputeCoverFields(world);
      recomputeStats(world);
      return { ok: true, action: 'windbreak', message: 'Quebra-vento erguido!' };
    }

    case 'campfire': {
      if (world.wood < 2) {
        return { ok: false, action: 'no_wood', message: 'Madeira insuficiente (precisa 2).' };
      }
      if (mat[idx] === MAT.ROCK || water[idx] >= 0.15) {
        return { ok: false, action: 'blocked', message: 'Terreno impróprio para fogueira.' };
      }
      world.wood -= 2;
      struct[idx] = STRUCT.CAMPFIRE;
      recomputeStats(world);
      return { ok: true, action: 'campfire', message: 'Fogueira montada! Use Aterrar com pedra para cercá-la.' };
    }

    case 'hut': {
      if (world.wood < 3) {
        return { ok: false, action: 'no_wood', message: 'Madeira insuficiente (precisa 3).' };
      }
      if (mat[idx] === MAT.ROCK || water[idx] >= 0.15) {
        return { ok: false, action: 'blocked', message: 'Terreno impróprio para cabana.' };
      }
      world.wood -= 3;
      struct[idx] = STRUCT.HUT;
      veg[idx] = 0;
      dryFuel[idx] = 0;
      fire[idx] = 0;
      recomputeCoverFields(world);
      recomputeStats(world);
      return { ok: true, action: 'hut', message: 'Cabana construída!' };
    }

    default:
      return { ok: false, action: 'unknown', message: `Ferramenta desconhecida: ${tool}` };
  }
}

/**
 * Ignite dry fuel or a flammable structure at (gx, gy).
 * @param {object} world
 * @param {number} gx
 * @param {number} gy
 * @param {number} [intensity=0.85]
 * @returns {boolean}
 */
export function igniteCell(world, gx, gy, intensity = 0.85) {
  const x = Math.floor(gx);
  const y = Math.floor(gy);
  const { size } = world;
  if (x < 0 || x >= size || y < 0 || y >= size) return false;
  if (world.collapsed) return false;

  const idx = y * size + x;
  const { water, moisture, mat, dryFuel, struct, veg, fire } = world;
  if (mat[idx] === MAT.ROCK || mat[idx] === MAT.WATER) return false;
  if (water[idx] > 0.08 || moisture[idx] > 0.35) return false;

  const flammable =
    dryFuel[idx] > 0.05 ||
    struct[idx] === STRUCT.HUT ||
    struct[idx] === STRUCT.WINDBREAK;

  if (flammable) {
    fire[idx] = Math.max(fire[idx], Math.min(1, intensity));
    recomputeStats(world);
    return true;
  }

  if (veg[idx] > 0.1 && moisture[idx] < 0.1) {
    dryFuel[idx] = Math.max(dryFuel[idx], veg[idx] * 0.5);
    veg[idx] *= 0.5;
    fire[idx] = Math.max(fire[idx], Math.min(1, intensity));
    recomputeStats(world);
    return true;
  }

  return false;
}

/**
 * Grant resources when a physical 3D prop (tree, bush, ruin, boulder) is chopped/crumbled in the world.
 * @param {object} world
 * @param {{ kind: string, gx?: number, gy?: number }} info
 * @returns {{ ok: boolean, action: string, message: string }}
 */
export function harvestNaturalProp(world, { kind, gx = 0, gy = 0 } = {}) {
  if (!world || world.collapsed) {
    return { ok: false, action: 'collapsed', message: '' };
  }
  const { size, veg, struct } = world;
  const x = Math.max(0, Math.min(size - 1, Math.floor(gx)));
  const y = Math.max(0, Math.min(size - 1, Math.floor(gy)));
  const idx = y * size + x;

  if (kind === 'tree') {
    veg[idx] = Math.min(veg[idx], 0.22);
    world.wood += 3;
    world.seeds += 2;
    recomputeCoverFields(world);
    recomputeStats(world);
    return { ok: true, action: 'harvest', message: 'Árvore derrubada! +3 🪵 +2 🌱' };
  }
  if (kind === 'bush') {
    veg[idx] = Math.min(veg[idx], 0.20);
    world.wood += 1;
    world.seeds += 2;
    recomputeCoverFields(world);
    recomputeStats(world);
    return { ok: true, action: 'harvest', message: 'Arbusto colhido! +1 🪵 +2 🌱' };
  }
  if (kind === 'ruin') {
    struct[idx] = STRUCT.NONE;
    world.stone += 2;
    world.wood += 1;
    recomputeCoverFields(world);
    recomputeStats(world);
    return { ok: true, action: 'harvest', message: 'Ruína quebrada! +2 🪨 +1 🪵' };
  }
  if (kind === 'boulder') {
    world.stone += 2;
    recomputeStats(world);
    return { ok: true, action: 'harvest', message: 'Pedra coletada! +2 🪨' };
  }
  return { ok: false, action: 'unknown', message: '' };
}

/**
 * Mark the valley as ecologically collapsed.
 * @param {object} world
 * @param {string} [reason='O tempo reclama seus vestígios.']
 */
export function triggerCollapse(world, reason = 'O tempo reclama seus vestígios.') {
  world.collapsed = true;
  world.collapseReason = reason;
}

function resolveWeather(world) {
  if (world.weatherOverride) {
    return world.weatherOverride;
  }
  const cover = world.stats.greenRatio + world.stats.waterRatio;
  if (cover >= 0.45) {
    const cycle = Math.sin(world.simTime * 0.09 + world.seed * 0.013);
    return cycle > 0.25 ? 'rain' : 'dew';
  }
  if (cover >= 0.15) {
    return 'dew';
  }
  const gustWave = Math.sin(world.simTime * 0.07 + world.seed * 0.017);
  if (world.timeOfDay >= 11.5 && world.timeOfDay <= 17.5 && gustWave > 0.2) {
    return 'sandstorm';
  }
  return 'dry';
}

function updateWorldFacts(world) {
  const weatherLabels = {
    dry: 'Seco e Árido',
    sandstorm: 'Tempestade de Areia',
    dew: 'Brisa e Orvalho',
    rain: 'Chuva Leve'
  };
  const { stats, generation, day, weather, dewPulseActive } = world;
  const facts = [
    `Era ${generation} · Dia ${day}`,
    `Clima: ${weatherLabels[weather] || weather}`,
    `Cobertura verde: ${Math.round(stats.greenRatio * 100)}%`,
    `Umidade do vale: ${Math.round(stats.avgMoisture * 100)}%`
  ];
  if (stats.activeFires > 0) {
    facts.push(`Focos de fogo: ${stats.activeFires}`);
  } else if (dewPulseActive) {
    facts.push('Orvalho matinal ativo');
  } else if (stats.hutCount > 0) {
    facts.push(`Cabanas erguidas: ${stats.hutCount}`);
  }
  world.worldFacts = facts;
}

function stepWaterHydraulics(world, dt, weather) {
  const { size, springX, springY, hmap, water, mat, _waterDelta } = world;
  const n = size * size;

  if (world.springActive) {
    const sIdx = springY * size + springX;
    if (hmap[sIdx] <= 0.25 && mat[sIdx] !== MAT.ROCK) {
      const inflow = world.springFlowRate * dt * 0.25;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nx = springX + ox;
          const ny = springY + oy;
          if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
          const ni = ny * size + nx;
          if (mat[ni] === MAT.ROCK || hmap[ni] > 0.25) continue;
          const dist2 = ox * ox + oy * oy;
          if (dist2 <= 1 && water[ni] < 1.4) {
            water[ni] = Math.min(1.4, water[ni] + inflow * (dist2 === 0 ? 1.0 : 0.45));
          }
        }
      }
    }
  }

  if (weather === 'rain') {
    const rainWater = 0.03 * dt;
    for (let i = 0; i < n; i++) {
      if (mat[i] !== MAT.ROCK && hmap[i] < 0.0) {
        water[i] = Math.min(1.4, water[i] + rainWater);
      }
    }
  }

  _waterDelta.fill(0);
  const flowCoeff = Math.min(0.24, 0.22 * (dt / 0.1));

  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const i = row + x;
      const w = water[i];
      if (w <= 0.005) continue;

      const totalH = hmap[i] + w;
      let d0 = 0, d1 = 0, d2 = 0, d3 = 0;
      let outSum = 0;

      if (x + 1 < size) {
        const nb = i + 1;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2)) {
          const diff = totalH - (hmap[nb] + water[nb]);
          if (diff > 0.002) { d0 = diff * flowCoeff; outSum += d0; }
        }
      }
      if (x > 0) {
        const nb = i - 1;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2)) {
          const diff = totalH - (hmap[nb] + water[nb]);
          if (diff > 0.002) { d1 = diff * flowCoeff; outSum += d1; }
        }
      }
      if (y + 1 < size) {
        const nb = i + size;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2)) {
          const diff = totalH - (hmap[nb] + water[nb]);
          if (diff > 0.002) { d2 = diff * flowCoeff; outSum += d2; }
        }
      }
      if (y > 0) {
        const nb = i - size;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2)) {
          const diff = totalH - (hmap[nb] + water[nb]);
          if (diff > 0.002) { d3 = diff * flowCoeff; outSum += d3; }
        }
      }

      if (outSum > 0) {
        const maxOut = w * 0.85;
        const scale = outSum > maxOut ? maxOut / outSum : 1;
        _waterDelta[i] -= outSum * scale;
        if (d0 > 0) _waterDelta[i + 1] += d0 * scale;
        if (d1 > 0) _waterDelta[i - 1] += d1 * scale;
        if (d2 > 0) _waterDelta[i + size] += d2 * scale;
        if (d3 > 0) _waterDelta[i - size] += d3 * scale;
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const nw = water[i] + _waterDelta[i];
    water[i] = nw < 0.0005 ? 0 : nw;
  }
}

function stepMoistureDiffusion(world, dt) {
  const { size, hmap, water, moisture, mat, _moistDelta } = world;
  const n = size * size;
  _moistDelta.fill(0);
  const waterDiffRate = Math.min(0.28, 0.95 * dt);
  const soilDiffRate = Math.min(0.05, 0.10 * dt);

  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const i = row + x;
      if (mat[i] === MAT.ROCK && hmap[i] > 2.2) continue;

      const hasWater = water[i] > 0.08;
      if (hasWater) {
        moisture[i] = Math.max(moisture[i], Math.min(1, 0.72 + water[i] * 0.35));
      }

      const mi = moisture[i];
      if (mi <= 0.02) continue;

      const rate = hasWater ? waterDiffRate : soilDiffRate;

      if (x + 1 < size) {
        const nb = i + 1;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2) && mi > moisture[nb]) {
          const flux = (mi - moisture[nb]) * rate;
          _moistDelta[nb] += flux;
          if (!hasWater) _moistDelta[i] -= flux * 0.25;
        }
      }
      if (x > 0) {
        const nb = i - 1;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2) && mi > moisture[nb]) {
          const flux = (mi - moisture[nb]) * rate;
          _moistDelta[nb] += flux;
          if (!hasWater) _moistDelta[i] -= flux * 0.25;
        }
      }
      if (y + 1 < size) {
        const nb = i + size;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2) && mi > moisture[nb]) {
          const flux = (mi - moisture[nb]) * rate;
          _moistDelta[nb] += flux;
          if (!hasWater) _moistDelta[i] -= flux * 0.25;
        }
      }
      if (y > 0) {
        const nb = i - size;
        if (!(mat[nb] === MAT.ROCK && hmap[nb] > 2.2) && mi > moisture[nb]) {
          const flux = (mi - moisture[nb]) * rate;
          _moistDelta[nb] += flux;
          if (!hasWater) _moistDelta[i] -= flux * 0.25;
        }
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const d = _moistDelta[i];
    if (d !== 0) {
      const m = moisture[i] + d;
      moisture[i] = m < 0 ? 0 : m > 1 ? 1 : m;
    }
  }
}

function stepEvapAndGrowth(world, dt, weather, isDawnDew, batchRest) {
  const {
    size, seed, springX, springY,
    hmap, water, moisture, fertility, ash, veg, dryFuel, fire,
    shade, windShelter, struct, mat
  } = world;

  const windStride = 4;
  const gw = Math.ceil(size / windStride) + 1;
  if (!world._windSpeedGrid || world._windSpeedGrid.length !== gw * gw) {
    world._windSpeedGrid = new Float32Array(gw * gw);
  }
  const windGrid = world._windSpeedGrid;
  if (!batchRest || (world._stepCount & 3) === 0) {
    for (let gy = 0; gy < gw; gy++) {
      const wy = gy * windStride;
      for (let gx = 0; gx < gw; gx++) {
        windGrid[gy * gw + gx] = sampleWind(gx * windStride, wy, world.simTime, world.windAngle, world.windStrength).speed;
      }
    }
  }

  const sunPhase = (world.timeOfDay - 6.0) / 14.0;
  const sunFactor = (sunPhase > 0 && sunPhase < 1) ? Math.sin(sunPhase * Math.PI) : 0.04;
  const sandstormMul = weather === 'sandstorm' ? 1.55 : (weather === 'rain' ? 0.15 : 1.0);
  const dewRegimeMul = weather === 'dew' ? 1.45 : 1.0;
  const timeBucket = Math.floor(world.simTime * 2);

  let coverDirty = false;
  let needFirePass = false;

  for (let y = 0; y < size; y++) {
    const row = y * size;
    const wyCell = (y >> 2) * gw;
    for (let x = 0; x < size; x++) {
      const i = row + x;
      if (mat[i] === MAT.ROCK && hmap[i] > 2.2) continue;
      if (fire[i] > 0.05 || struct[i] === STRUCT.CAMPFIRE || ash[i] > 0.005) {
        needFirePass = true;
      }

      const localWindSpeed = windGrid[wyCell + (x >> 2)];
      const shelterMul = (1 - 0.65 * shade[i]) * (1 - 0.60 * windShelter[i]);

      if (weather === 'rain') {
        fire[i] = Math.max(0, fire[i] - 2.5 * dt);
        moisture[i] = Math.min(1, moisture[i] + 0.28 * dt);
      }

      if (isDawnDew && (shade[i] > 0 || windShelter[i] > 0.2)) {
        const dewBoost = (0.045 + 0.045 * shade[i] + 0.035 * windShelter[i]) * dewRegimeMul * dt;
        moisture[i] = Math.min(1, moisture[i] + dewBoost);
      } else if (weather === 'dew' && (shade[i] > 0.1 || veg[i] > 0.25)) {
        moisture[i] = Math.min(1, moisture[i] + 0.01 * dt);
      }

      const evapRate = (0.004 + 0.015 * sunFactor + 0.014 * localWindSpeed) * shelterMul * sandstormMul;
      if (water[i] > 0) {
        const dxS = x - springX;
        const dyS = y - springY;
        if (!(world.springActive && dxS * dxS + dyS * dyS <= 2.25)) {
          water[i] = Math.max(0, water[i] - evapRate * 0.25 * dt);
        }
      }
      if (water[i] <= 0.08) {
        let mLoss = evapRate * dt;
        if (weather === 'sandstorm') {
          mLoss += 0.008 * (1 - windShelter[i]) * dt;
        }
        moisture[i] = Math.max(0, moisture[i] - mLoss);
      }

      if (veg[i] > 0.01) {
        if (moisture[i] < 0.08 && veg[i] > 0.05) {
          const dryRate = 0.045 * (0.4 + 0.6 * sunFactor + 0.5 * localWindSpeed) * shelterMul * dt;
          const lost = Math.min(veg[i], dryRate);
          veg[i] -= lost;
          dryFuel[i] = Math.min(1, dryFuel[i] + lost * 0.95);
          if (veg[i] < 0.02) veg[i] = 0;
        } else if (moisture[i] >= 0.20 && fire[i] <= 0.01) {
          const prevV = veg[i];
          const growth = 0.035 * (1 + 1.5 * fertility[i]) * (0.5 + 0.5 * moisture[i]) * dt;
          veg[i] = Math.min(1, prevV + growth);
          fertility[i] = Math.max(0, fertility[i] - growth * 0.08);
          if ((prevV < 0.45 && veg[i] >= 0.45) || (prevV < 0.60 && veg[i] >= 0.60)) {
            coverDirty = true;
          }

          if (veg[i] >= 0.90) {
            const h = hash2i(x, y, timeBucket + seed);
            if (h < 0.08 * dt) {
              const d = DIRS_4[((h * 1000) | 0) & 3];
              const nx = x + d[0];
              const ny = y + d[1];
              if (nx >= 0 && nx < size && ny >= 0 && ny < size) {
                const ni = ny * size + nx;
                if (
                  mat[ni] !== MAT.ROCK &&
                  water[ni] < 0.2 &&
                  veg[ni] < 0.02 &&
                  moisture[ni] >= 0.22 &&
                  fire[ni] <= 0.01 &&
                  struct[ni] === STRUCT.NONE
                ) {
                  veg[ni] = 0.15;
                }
              }
            } else if (h > 1 - 0.02 * dt && world.seeds < 50) {
              world.seeds += 1;
            }
          }
        }
      }
    }
  }

  return { coverDirty, needFirePass };
}

function stepFireAndAsh(world, dt) {
  const {
    size, seed, water, moisture, fertility, ash, veg, dryFuel, fire, struct, _fireDelta
  } = world;
  const n = size * size;
  const timeBucket = Math.floor(world.simTime * 2);
  let coverDirty = false;

  _fireDelta.fill(0);

  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const i = row + x;

      if (struct[i] === STRUCT.CAMPFIRE && world.windStrength >= 0.55) {
        const w = sampleWind(x, y, world.simTime, world.windAngle, world.windStrength);
        if (w.speed >= 0.50) {
          const wLen = Math.max(0.001, w.speed);
          for (let oy = -2; oy <= 2; oy++) {
            for (let ox = -2; ox <= 2; ox++) {
              if (ox === 0 && oy === 0) continue;
              const nx = x + ox;
              const ny = y + oy;
              if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
              const ni = ny * size + nx;
              if (water[ni] > 0.08 || moisture[ni] > 0.35 || dryFuel[ni] <= 0.25) continue;

              const dist = Math.hypot(ox, oy);
              const dot = (ox * w.wx + oy * w.wy) / (dist * wLen);
              if (dot > 0.35) {
                const sparkProb = (0.35 + 0.45 * dot) * dt / dist;
                if (hash2i(nx + timeBucket, ny - timeBucket, seed + 911) < sparkProb) {
                  _fireDelta[ni] = Math.max(_fireDelta[ni], 0.65);
                }
              }
            }
          }
        }
      }

      const f = fire[i];
      if (f > 0.05) {
        if (water[i] > 0.08 || moisture[i] > 0.45) {
          fire[i] = 0;
          continue;
        }

        const w = sampleWind(x, y, world.simTime, world.windAngle, world.windStrength);
        const wLen = Math.max(0.001, w.speed);

        for (let d = 0; d < 8; d++) {
          const ox = DIRS_8[d][0];
          const oy = DIRS_8[d][1];
          const dist = DIRS_8[d][2];
          const nx = x + ox;
          const ny = y + oy;
          if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
          const ni = ny * size + nx;

          if (water[ni] > 0.08 || moisture[ni] > 0.35) continue;

          const flammable =
            dryFuel[ni] > 0.12 ||
            struct[ni] === STRUCT.HUT ||
            struct[ni] === STRUCT.WINDBREAK;
          if (!flammable) continue;

          const dot = (ox * w.wx + oy * w.wy) / (dist * wLen);
          const dirWeight = Math.max(0.05, dot);
          const heat = f * dirWeight * (0.45 + 0.95 * w.speed) * 0.85 * dt / dist;
          _fireDelta[ni] += heat;
        }

        const isFlammableStruct = struct[i] === STRUCT.HUT || struct[i] === STRUCT.WINDBREAK;
        if (isFlammableStruct) {
          fire[i] = Math.min(0.95, f + 0.45 * dt);
          ash[i] = Math.min(1, ash[i] + 0.35 * dt);
          if (ash[i] >= 0.55) {
            struct[i] = struct[i] === STRUCT.HUT ? STRUCT.RUIN_HUT : STRUCT.NONE;
            coverDirty = true;
          }
        } else if (dryFuel[i] > 0.01) {
          const burn = Math.min(dryFuel[i], 0.45 * dt);
          dryFuel[i] -= burn;
          ash[i] = Math.min(1, ash[i] + burn * 0.85);
          fire[i] = Math.min(1, f + burn * 0.35);
          if (dryFuel[i] < 0.01) dryFuel[i] = 0;
        } else {
          fire[i] = Math.max(0, f - 0.45 * dt);
        }

        if (veg[i] > 0.05) {
          const scorch = Math.min(veg[i], 0.3 * dt);
          veg[i] -= scorch;
          dryFuel[i] = Math.min(1, dryFuel[i] + scorch * 0.4);
          if (veg[i] < 0.02) veg[i] = 0;
        }
      }

      if (ash[i] > 0.005 && (water[i] > 0.05 || moisture[i] > 0.40)) {
        const conv = Math.min(ash[i], 0.25 * dt);
        ash[i] -= conv;
        if (ash[i] < 0.005) ash[i] = 0;
        fertility[i] = Math.min(1, fertility[i] + conv * 1.15);
      }
    }
  }

  for (let i = 0; i < n; i++) {
    if (_fireDelta[i] > 0 && water[i] <= 0.08 && moisture[i] <= 0.35) {
      fire[i] = Math.min(1, fire[i] + _fireDelta[i]);
    }
  }

  return coverDirty;
}

function stepCore(world, dt, batchRest = false) {
  if (world.collapsed || dt <= 0) return;

  const { size, seed, water, moisture, fertility, ash, mat } = world;
  const n = size * size;

  world.simTime += dt;
  world.timeOfDay += (dt * 24) / 180;
  if (world.timeOfDay >= 24) {
    world.timeOfDay -= 24;
    world.day += 1;
  }

  const weather = resolveWeather(world);
  world.weather = weather;

  if (!world.windOverride) {
    world.windAngle = Math.PI * 0.35 + 0.35 * Math.sin(world.simTime * 0.025 + seed * 0.01);
    let targetWind = 0.42 + 0.14 * Math.sin(world.simTime * 0.04 + seed * 0.02);
    if (weather === 'sandstorm') targetWind += 0.32;
    else if (weather === 'dew') targetWind *= 0.82;
    else if (weather === 'rain') targetWind *= 0.72;
    world.windStrength = Math.max(0.05, Math.min(1.0, targetWind));
  }

  stepWaterHydraulics(world, dt, weather);
  stepMoistureDiffusion(world, dt);

  const isDawnDew = world.timeOfDay >= 5.5 && world.timeOfDay <= 7.0;
  world.dewPulseActive = isDawnDew;

  const evapResult = stepEvapAndGrowth(world, dt, weather, isDawnDew, batchRest);
  let coverDirty = evapResult.coverDirty;

  if (evapResult.needFirePass) {
    if (stepFireAndAsh(world, dt)) {
      coverDirty = true;
    }
  }

  if (!batchRest) {
    for (let i = 0; i < n; i++) {
      updateCellMaterial(mat, water, fertility, ash, moisture, i);
    }
  }

  world._stepCount = (world._stepCount || 0) + 1;
  if (coverDirty || (!batchRest && world._stepCount % 10 === 0)) {
    recomputeCoverFields(world);
  }
  if (!batchRest || world._stepCount % 10 === 0) {
    recomputeStats(world);
    if (!batchRest) {
      updateWorldFacts(world);
    }
  }

  if (world.day >= 2 && world.stats.vegCount === 0 && world.seeds <= 0) {
    let totalWater = 0;
    for (let i = 0; i < n; i++) {
      totalWater += water[i];
    }
    if (totalWater < 0.5) {
      triggerCollapse(world, 'Sem água, brotos ou sementes, o vale voltou ao pó.');
    }
  }
}

/**
 * Advance the thermohydro simulation by dt seconds (clamped to [0, 0.25]).
 * @param {object} world
 * @param {number} dt
 */
export function stepWorld(world, dt) {
  if (world.collapsed) return;
  const clampedDt = Math.min(0.25, Math.max(0, dt));
  if (clampedDt === 0) return;
  stepCore(world, clampedDt, false);
}

/**
 * Advance simulation in fixed 0.5s sub-steps until ~5.8h the next morning (triggering dawn dew).
 * Deterministically capped so resting across a full cycle finishes in < 20 ms.
 * @param {object} world
 */
export function restUntilDawn(world) {
  if (world.collapsed) return;

  const targetDay = world.timeOfDay < 5.75 ? world.day : world.day + 1;
  const maxSteps = 16;

  // Run fixed 0.5s sub-steps up to budget, then jump night gap to pre-dawn and finish with 0.5s dawn dew steps
  for (let s = 0; s < maxSteps; s++) {
    if (world.collapsed) break;
    if (world.day > targetDay || (world.day === targetDay && world.timeOfDay >= 5.8)) {
      break;
    }
    stepCore(world, 0.5, true);
  }

  if (!world.collapsed && (world.day < targetDay || (world.day === targetDay && world.timeOfDay < 5.8))) {
    const remainingHours = (targetDay - world.day) * 24 + (5.55 - world.timeOfDay);
    if (remainingHours > 0) {
      world.simTime += remainingHours * (180 / 24);
      world.day = targetDay;
      world.timeOfDay = 5.55;
    }
    for (let s = 0; s < 6; s++) {
      if (world.collapsed || world.timeOfDay >= 5.8) break;
      stepCore(world, 0.5, true);
    }
  }

  const { size, mat, water, fertility, ash, moisture } = world;
  const n = size * size;
  for (let i = 0; i < n; i++) {
    updateCellMaterial(mat, water, fertility, ash, moisture, i);
  }
  recomputeCoverFields(world);
  recomputeStats(world);
  updateWorldFacts(world);
}
