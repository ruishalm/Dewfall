/**
 * Simulação localizada (GDD §7.13): o vale é dividido em regiões de REGION_CONFIG.SIZE tiles.
 * Cada região tem o seu lençol freático, o seu clima e pode dormir.
 *   - lençol por região: recarrega com as plantas e o solo-esponja dela e passa um pouco de água
 *     por baixo da terra para as vizinhas (AQUIFER_FLOW). Onde se mexe, sobe; longe, fica seco.
 *   - clima por região: chuva, orvalho e areia dependem do verde em volta (a região e as 8 vizinhas),
 *     não do mapa todo. O jogador vê o clima da região onde está (world.focusX/Y).
 *   - deserto estável dorme: região sem água, planta, fogo, cinza, umidade ou estrutura não é
 *     simulada. Acorda quando algo chega (água, umidade, semente, fogo, o jogador).
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */
/**
 * Tempestade de areia condicionada à segurança do ambiente (GDD §7.12), agora por região:
 * segurança = verde+água / GREEN_SAFE + lenhosas firmadas / alvo (árvore adulta 1, jovem 0,5;
 * arbusto adulto 0,5, jovem 0,25; muda 0), contados na região e nas 8 vizinhas (peso
 * NEIGHBOR_WEIGHT). O alvo é 1 planta a cada CELLS_PER_WOODY tiles (mínimo WOODY_MIN).
 * Cada região lembra a maior segurança que já teve (MEMORY dela).
 */
export const SAND_STORM_CONFIG = {
  GREEN_SAFE: 0.15,
  CELLS_PER_WOODY: 250,
  WOODY_MIN: 6,
  MEMORY: 0.85,
  // risco abaixo disto: sem tempestade
  RISK_NONE: 0.25
};

export const REGION_CONFIG = {
  // lado da região em tiles da simulação (mapa 64 → 4×4 regiões; mapa 270 → 17×17)
  SIZE: 16,
  // fração da diferença de lençol que passa para cada vizinha por segundo de ecologia
  AQUIFER_FLOW: 0.004,
  // peso de cada vizinha no verde em volta (a própria região pesa 1)
  NEIGHBOR_WEIGHT: 0.5,
  // umidade acima disto mantém a região acordada
  SLEEP_MOISTURE: 0.06,
  // margem: a região fica acordada se o lençol chega a esta distância do ponto mais baixo dela
  SLEEP_TABLE_MARGIN: 0.05,
  // canal de água "de graça" por região antes de drenar o lençol
  CANAL_FREE: 2,
  // abaixo desta fração de solo-esponja a região é deserto ralo (o lençol cai mais rápido)
  SPARSE_SPONGE_FRACTION: 0.03,
  // região verde: chove quando a onda do clima passa disto (sin > 0,6 ≈ 30% do tempo); senão, orvalho
  RAIN_CYCLE_ABOVE: 0.6,
  // quanto a chuva recarrega o lençol: fração do que o solo vivo absorve e o teto por segundo
  RAIN_RECHARGE_SHARE: 0.25,
  RAIN_REGEN_MAX: 0.6,
  // árvore puxando água do lençol para o chão da copa: HP de lençol por unidade de umidade
  LIFT_COST: 0.15
};

export const WEATHER_NAMES = ['dry', 'sandstorm', 'dew', 'rain'];
const WEATHER_ID = { dry: 0, sandstorm: 1, dew: 2, rain: 3 };

/**
 * Cria as regiões do mundo (lençol, clima, memória de segurança, estado de sono).
 * @param {object} world mundo com size, hmap, mat, aquiferHp, wellX/Y, springX/Y
 * @param {object} MAT materiais da simulação
 */
export function initRegions(world, MAT) {
  const { size, hmap, mat } = world;
  const S = REGION_CONFIG.SIZE;
  const rw = Math.ceil(size / S);
  const rn = rw * rw;
  world.regionSize = S;
  world.regionW = rw;
  world.regionAquifer = new Float32Array(rn).fill(world.aquiferHp ?? 26);
  world.regionSafetyPeak = new Float32Array(rn);
  world.regionWeather = new Uint8Array(rn);
  world.regionActive = new Uint8Array(rn).fill(1);
  world.regionWT = new Float32Array(rn);
  world.regionMinH = new Float32Array(rn).fill(Infinity);
  // contagens da última passada de recomputeStats (transitórias, não salvas)
  world.regionStats = {
    valley: new Float32Array(rn),
    green: new Float32Array(rn),
    water: new Float32Array(rn),
    woody: new Float32Array(rn),
    grass: new Float32Array(rn),
    sponge: new Float32Array(rn),
    speciesRegen: new Float32Array(rn),
    canalCells: new Float32Array(rn),
    canalShelter: new Float32Array(rn),
    alive: new Uint8Array(rn),
    recharge: new Float32Array(rn),
    regen: new Float32Array(rn),
    drain: new Float32Array(rn),
    safety: new Float32Array(rn),
    risk: new Float32Array(rn).fill(1),
    // umidade que as árvores puxaram do lençol neste passo (GDD §7.16)
    lift: new Float32Array(rn)
  };
  world._regionFlow = new Float32Array(rn);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (mat[i] === MAT.ROCK && hmap[i] > 2.2) continue;
      const r = ((y / S) | 0) * rw + ((x / S) | 0);
      if (hmap[i] < world.regionMinH[r]) world.regionMinH[r] = hmap[i];
    }
  }
  refreshRegionTables(world);
  world._aquiferHpSeen = world.aquiferHp;
  computeActiveSpans(world);
}

/**
 * Trechos acordados por linha de regiões: world._activeSpans[ry] = [x0, x1, x0, x1, ...]
 * (colunas de tiles, fim exclusivo; regiões vizinhas acordadas viram um trecho só).
 * Os laços da simulação andam só por esses trechos, na mesma ordem de antes.
 */
export function computeActiveSpans(world) {
  const rw = world.regionW;
  const act = world.regionActive;
  world._activeSpans = buildSpans(world, (rx, ry) => act[ry * rw + rx] === 1);
  // acordadas e as vizinhas: sombra e abrigo de quem está do lado também contam
  world._nearSpans = buildSpans(world, (rx, ry) => {
    for (let oy = -1; oy <= 1; oy++) {
      const ny = ry + oy;
      if (ny < 0 || ny >= rw) continue;
      for (let ox = -1; ox <= 1; ox++) {
        const nx = rx + ox;
        if (nx >= 0 && nx < rw && act[ny * rw + nx]) return true;
      }
    }
    return false;
  });
}

function buildSpans(world, on) {
  const S = world.regionSize, rw = world.regionW, size = world.size;
  const spans = new Array(rw);
  for (let ry = 0; ry < rw; ry++) {
    const out = [];
    for (let rx = 0; rx < rw; rx++) {
      if (!on(rx, ry)) continue;
      const x0 = rx * S, x1 = Math.min(size, (rx + 1) * S);
      if (out.length && out[out.length - 1] === x0) out[out.length - 1] = x1;
      else out.push(x0, x1);
    }
    spans[ry] = out;
  }
  return spans;
}

/** Região da célula (x, y). */
export function regionOf(world, x, y) {
  const S = world.regionSize;
  return ((y / S) | 0) * world.regionW + ((x / S) | 0);
}

/** Região do poço (o balde e o HUD "Poço %" leem o lençol dela). */
export function wellRegion(world) {
  return regionOf(world, world.wellX ?? 0, world.wellY ?? 0);
}

/** Região da nascente. */
export function springRegion(world) {
  return regionOf(world, world.springX ?? 0, world.springY ?? 0);
}

/** Região do foco (onde o jogador está; o poço se o jogo não informou). */
export function focusRegion(world) {
  const fx = Number.isFinite(world.focusX) ? world.focusX : (world.wellX ?? 0);
  const fy = Number.isFinite(world.focusY) ? world.focusY : (world.wellY ?? 0);
  const x = Math.max(0, Math.min(world.size - 1, Math.floor(fx)));
  const y = Math.max(0, Math.min(world.size - 1, Math.floor(fy)));
  return regionOf(world, x, y);
}

/** Nome do clima da região r ('dry' | 'sandstorm' | 'dew' | 'rain'). */
export function regionWeatherName(world, r) {
  return WEATHER_NAMES[world.regionWeather[r]] || 'dry';
}

/**
 * Altura do lençol na célula (x, y): interpolada entre os centros das regiões,
 * para a água não brotar em quadrados.
 */
export function waterTableAt(world, x, y) {
  const S = world.regionSize;
  const rw = world.regionW;
  const wt = world.regionWT;
  const fx = Math.max(0, Math.min(rw - 1, (x + 0.5) / S - 0.5));
  const fy = Math.max(0, Math.min(rw - 1, (y + 0.5) / S - 0.5));
  const x0 = fx | 0, y0 = fy | 0;
  const x1 = Math.min(rw - 1, x0 + 1), y1 = Math.min(rw - 1, y0 + 1);
  const tx = fx - x0, ty = fy - y0;
  const a = wt[y0 * rw + x0] + (wt[y0 * rw + x1] - wt[y0 * rw + x0]) * tx;
  const b = wt[y1 * rw + x0] + (wt[y1 * rw + x1] - wt[y1 * rw + x0]) * tx;
  return a + (b - a) * ty;
}

function waterTableFor(hp, max) {
  const r = max > 0 ? Math.max(0, Math.min(1, hp / max)) : 0;
  return -1.08 + r * 1.03; // igual a computeWaterTableH
}

/**
 * Recalcula a altura do lençol por região e espelha a região do poço nos campos antigos
 * (world.aquiferHp, aquiferRatio, waterTableH), que o HUD, o balde e o save usam.
 */
export function refreshRegionTables(world) {
  const max = world.aquiferMax ?? 100;
  const aq = world.regionAquifer;
  for (let r = 0; r < aq.length; r++) world.regionWT[r] = waterTableFor(aq[r], max);
  const w = wellRegion(world);
  world.aquiferHp = aq[w];
  world.aquiferRatio = max > 0 ? Math.max(0, Math.min(1, aq[w] / max)) : 0;
  world.waterTableH = world.regionWT[w];
  if (world.stats) world.stats.aquiferRatio = world.aquiferRatio;
  world._aquiferHpSeen = world.aquiferHp;
}

/**
 * Alguém escreveu world.aquiferHp direto (teste, depuração, save antigo): vale para o vale todo.
 * O balde usa drawWellAquifer, que mexe só na região do poço.
 */
export function syncExternalAquifer(world) {
  if (world.aquiferHp !== world._aquiferHpSeen && Number.isFinite(world.aquiferHp)) {
    world.regionAquifer.fill(world.aquiferHp);
    refreshRegionTables(world);
  }
}

/** Tira água do lençol sob o poço (balde). */
export function drawWellAquifer(world, amount) {
  syncExternalAquifer(world);
  const w = wellRegion(world);
  world.regionAquifer[w] = Math.max(0, world.regionAquifer[w] - amount);
  refreshRegionTables(world);
}

/** Garante pelo menos hp no lençol da região r. */
export function raiseRegionAquifer(world, r, hp) {
  syncExternalAquifer(world);
  world.regionAquifer[r] = Math.max(world.regionAquifer[r], hp);
  refreshRegionTables(world);
}

/**
 * Depois de recomputeStats: segurança, risco de areia e clima de cada região,
 * a partir do verde e das lenhosas da região e das 8 vizinhas.
 * Atualiza world.weather e stats.sandRisk / envSafety com a região do foco.
 */
export function resolveRegionWeather(world) {
  const rw = world.regionW;
  const rs = world.regionStats;
  const NW = REGION_CONFIG.NEIGHBOR_WEIGHT;
  const SC = SAND_STORM_CONFIG;
  const override = world.weatherOverride ? WEATHER_ID[world.weatherOverride] : undefined;
  const cycle = Math.sin(world.simTime * 0.09 + world.seed * 0.013);
  const gustWave = Math.sin(world.simTime * 0.07 + world.seed * 0.017);
  const afternoon = world.timeOfDay >= 11.5 && world.timeOfDay <= 17.5;

  for (let ry = 0; ry < rw; ry++) {
    for (let rx = 0; rx < rw; rx++) {
      const r = ry * rw + rx;
      let valley = 0, cover = 0, woody = 0;
      for (let oy = -1; oy <= 1; oy++) {
        const ny = ry + oy;
        if (ny < 0 || ny >= rw) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = rx + ox;
          if (nx < 0 || nx >= rw) continue;
          const k = ny * rw + nx;
          const wgt = (ox === 0 && oy === 0) ? 1 : NW;
          valley += rs.valley[k] * wgt;
          cover += (rs.green[k] + rs.water[k]) * wgt;
          woody += rs.woody[k] * wgt;
        }
      }
      const coverRatio = valley > 0 ? cover / valley : 0;
      const woodyTarget = Math.max(SC.WOODY_MIN, valley / SC.CELLS_PER_WOODY);
      const safetyNow = Math.max(0, Math.min(1, coverRatio / SC.GREEN_SAFE + woody / woodyTarget));
      const peak = Math.max(world.regionSafetyPeak[r], safetyNow);
      world.regionSafetyPeak[r] = peak;
      const safety = Math.max(safetyNow, peak * SC.MEMORY);
      const risk = 1 - safety;
      rs.safety[r] = safety;
      rs.risk[r] = risk;

      let id;
      if (override !== undefined) id = override;
      else if (coverRatio >= 0.45) id = cycle > REGION_CONFIG.RAIN_CYCLE_ABOVE ? WEATHER_ID.rain : WEATHER_ID.dew;
      else if (coverRatio >= 0.15) id = WEATHER_ID.dew;
      else {
        const need = 0.2 + 0.8 * (1 - risk) / (1 - SC.RISK_NONE);
        id = afternoon && gustWave > need ? WEATHER_ID.sandstorm : WEATHER_ID.dry;
      }
      world.regionWeather[r] = id;
    }
  }

  const f = focusRegion(world);
  world.weather = regionWeatherName(world, f);
  world.stats.sandRisk = rs.risk[f];
  world.stats.envSafety = rs.safety[f];
  world.envSafetyPeak = world.regionSafetyPeak[f];
  return world.weather;
}

/**
 * Lençol freático de cada região (mesmas regras do lençol único de antes, com as plantas,
 * o clima e os canais da própria região), mais o fluxo subterrâneo entre vizinhas.
 * @param {object} world
 * @param {number} dt segundos de ecologia
 * @param {boolean} isDawnDew
 */
export function stepRegionAquifers(world, dt, isDawnDew, dewMul = isDawnDew ? 1 : 0) {
  const rw = world.regionW;
  const rn = rw * rw;
  const rs = world.regionStats;
  const aq = world.regionAquifer;
  const max = world.aquiferMax ?? 100;
  const C = REGION_CONFIG;
  const w = wellRegion(world);

  for (let r = 0; r < rn; r++) {
    const weather = regionWeatherName(world, r);
    const sponge = rs.sponge[r];
    const passiveMoistureMul = weather === 'rain' ? 1.4 : (weather === 'dew' || isDawnDew ? 1.0 : 0.35);
    const floraRegen = (
      rs.speciesRegen[r] +
      Math.min(0.22, rs.grass[r] * 0.0012) +
      Math.min(0.35, sponge * 0.0012)
    ) * passiveMoistureMul;
    const rainRegen = weather === 'rain' ? Math.min(C.RAIN_REGEN_MAX, rs.recharge[r] * C.RAIN_RECHARGE_SHARE) : 0;
    // madrugada (no Lab, espalhada pelo dia) + clima de orvalho fora da madrugada
    const dewRegen = Math.min(0.28, sponge * 0.004) * dewMul +
      (!isDawnDew && weather === 'dew' ? Math.min(0.14, sponge * 0.002) : 0);
    const regen = floraRegen + rainRegen + dewRegen;

    const hp = aq[r];
    const hpAboveBasal = Math.max(0, hp - 10);
    const weatherDecayMul =
      weather === 'rain' ? 0.12 : (weather === 'dew' ? 0.55 : (weather === 'sandstorm' ? 1.35 : 1.0));
    const sparse = rs.valley[r] > 0 && sponge / rs.valley[r] < C.SPARSE_SPONGE_FRACTION;
    const sparseDesertMul = ((weather === 'dry' || weather === 'sandstorm') && sparse) ? 1.55 : 1.0;
    const baseDecay = (hpAboveBasal > 0 ? (0.08 + 0.004 * hpAboveBasal) : 0) * weatherDecayMul * sparseDesertMul;

    const canal = rs.canalCells[r];
    const avgCanalShelter = canal > 0 ? rs.canalShelter[r] / canal : 0;
    const rainDrainMul = weather === 'rain' ? 0.10 : 1.0;
    const canalDrain = world.springAwakened
      ? Math.max(0, canal - C.CANAL_FREE) * 0.065 * (1 - 0.45 * avgCanalShelter) * rainDrainMul
      : 0;

    const drain = baseDecay + canalDrain;
    // a água que as árvores puxaram para o chão sai do lençol (já vem em unidades do passo),
    // mas só a que está acima do piso basal: árvore nenhuma seca o poço
    const lifted = rs.lift ? Math.min(rs.lift[r] * C.LIFT_COST, hpAboveBasal) : 0;
    aq[r] = Math.max(0, Math.min(max, hp + (regen - drain) * dt - lifted));
    rs.regen[r] = regen;
    rs.drain[r] = drain;
    if (r === w) {
      world.aquiferRegenRate = regen;
      world.aquiferDrainRate = drain;
    }
  }

  // água por baixo da terra: de quem tem mais para quem tem menos (vizinhas em cruz)
  const flow = world._regionFlow;
  flow.fill(0);
  const k = Math.min(0.2, C.AQUIFER_FLOW * dt);
  for (let ry = 0; ry < rw; ry++) {
    for (let rx = 0; rx < rw; rx++) {
      const r = ry * rw + rx;
      if (rx + 1 < rw) {
        const d = (aq[r] - aq[r + 1]) * k;
        flow[r] -= d; flow[r + 1] += d;
      }
      if (ry + 1 < rw) {
        const d = (aq[r] - aq[r + rw]) * k;
        flow[r] -= d; flow[r + rw] += d;
      }
    }
  }
  for (let r = 0; r < rn; r++) aq[r] = Math.max(0, Math.min(max, aq[r] + flow[r]));

  refreshRegionTables(world);
}

/**
 * Decide quais regiões dormem: acordada se tem vida, água, umidade, fogo, cinza ou estrutura
 * (contado em recomputeStats), se é a do poço ou da nascente desperta, ou se o lençol
 * chega perto do ponto mais baixo dela.
 */
export function updateRegionSleep(world) {
  const rn = world.regionW * world.regionW;
  const rs = world.regionStats;
  const w = wellRegion(world);
  const sr = springRegion(world);
  let active = 0;
  for (let r = 0; r < rn; r++) {
    const on = rs.alive[r] === 1 ||
      r === w ||
      (world.springAwakened && r === sr) ||
      world.regionWT[r] > world.regionMinH[r] - REGION_CONFIG.SLEEP_TABLE_MARGIN;
    world.regionActive[r] = on ? 1 : 0;
    if (on) active++;
  }
  world.stats.activeRegions = active;
  world.stats.totalRegions = rn;
  computeActiveSpans(world);
}
