import { MAT, STRUCT } from './world.js';

export const OASIS_PHASES = [
  { phase: 1, name: 'Nascente Inicial', threshold: 0, dropThreshold: 0 },
  { phase: 2, name: 'LagoaExpandida', label: 'Lagoa Expandida', threshold: 0.35, dropThreshold: 0.27 },
  { phase: 3, name: 'Fonte de Pedra', label: 'Fonte de Pedra', threshold: 0.60, dropThreshold: 0.52 },
  { phase: 4, name: 'Oásis Transbordante', label: 'Oásis Transbordante', threshold: 0.85, dropThreshold: 0.77 }
];

export function computeTargetOasisPhase(world) {
  const r = Number.isFinite(world?.aquiferRatio) ? world.aquiferRatio : 0;
  let cur = Math.max(1, Math.min(4, Math.floor(world?.oasisPhase || 1)));
  // Advance
  while (cur < 4 && r >= OASIS_PHASES[cur].threshold) {
    cur++;
  }
  // Hysteresis regression only on major drop
  while (cur > 1 && r < OASIS_PHASES[cur - 1].dropThreshold) {
    cur--;
  }
  return cur;
}

export function computeCityOasisRadius(world) {
  const cx = world.wellX ?? Math.floor(world.size * 0.48);
  const cy = world.wellY ?? Math.floor(world.size * 0.46);
  let maxD = 12;
  if (Array.isArray(world.lots)) {
    for (let i = 0; i < world.lots.length; i++) {
      const lot = world.lots[i];
      if (!lot || lot.isOasis || !Array.isArray(lot.modules)) continue;
      for (let m = 0; m < lot.modules.length; m++) {
        const mod = lot.modules[m];
        const mx = mod.x + 4.5;
        const my = mod.y + 4.5;
        const d = Math.hypot(mx - cx, my - cy) + 4.5;
        if (d > maxD) maxD = d;
      }
    }
  }
  return Math.min(Math.floor(world.size * 0.46), Math.ceil(maxD + 12));
}

function isRoadOrProtected(world, idx) {
  if (!world) return false;
  if (world.paved && world.paved[idx] === 1) return true;
  if (world.suggestedPath && world.suggestedPath[idx] === 1) return true;
  if (world.wear && world.wear[idx] >= 8) return true;
  return false;
}

export function applyOasisPhaseTransition(world, newPhase, prevPhase) {
  const { size, mat, water, moisture, struct, hmap } = world;
  const cx = world.wellX ?? Math.floor(size * 0.48);
  const cy = world.wellY ?? Math.floor(size * 0.46);

  if (newPhase >= 2 && newPhase > prevPhase) {
    const waterR = newPhase >= 3 ? 3.1 : 2.3;
    const rimR = newPhase >= 3 ? 4.2 : 0;

    // Relocate inner benches outward before expanding water/stone rim in Phase 3
    if (newPhase >= 3 && world.benches) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const bx = cx + dx, by = cy + dy;
          if (bx < 1 || by < 1 || bx >= size - 1 || by >= size - 1) continue;
          const bi = by * size + bx;
          if (world.benches[bi] === 1 && Math.hypot(dx, dy) <= 4.3) {
            world.benches[bi] = 0;
          }
        }
      }
      const outerBenches = [[-5, 0], [5, 0], [0, -5], [0, 5]];
      for (let k = 0; k < outerBenches.length; k++) {
        const bx = cx + outerBenches[k][0];
        const by = cy + outerBenches[k][1];
        if (bx < 2 || by < 2 || bx >= size - 2 || by >= size - 2) continue;
        const bi = by * size + bx;
        if (struct[bi] === STRUCT.NONE && mat[bi] !== MAT.ROCK && (!water || water[bi] < 0.12)) {
          world.benches[bi] = 1;
        }
      }
    }

    const scanR = Math.ceil(Math.max(waterR, rimR)) + 1;
    for (let dy = -scanR; dy <= scanR; dy++) {
      for (let dx = -scanR; dx <= scanR; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x < 1 || y < 1 || x >= size - 1 || y >= size - 1) continue;
        const idx = y * size + x;
        if (struct[idx] !== STRUCT.NONE || mat[idx] === MAT.ROCK) continue;
        if (world.oasisTreeIdx === idx) continue;
        const d = Math.hypot(dx, dy);
        if (d <= waterR) {
          hmap[idx] = -0.32;
          mat[idx] = MAT.WATER;
          water[idx] = Math.max(water[idx], 0.42);
          moisture[idx] = Math.max(moisture[idx], 0.78);
          if (Array.isArray(world.oasisCells) && !world.oasisCells.includes(idx)) {
            world.oasisCells.push(idx);
          }
        } else if (rimR > 0 && d <= rimR) {
          if (!world.paved) world.paved = new Uint8Array(size * size);
          world.paved[idx] = 1;
          moisture[idx] = Math.max(moisture[idx], 0.5);
        }
      }
    }
  }

  world.oasisPhase = newPhase;
  if (newPhase > prevPhase) {
    const info = OASIS_PHASES[newPhase - 1];
    world.lastOasisToast = `🌊 Oásis evoluiu para Fase ${newPhase}: ${info.label || info.name}!`;
  }
}

export function stepOasisEvolution(world, dt, ecoDt) {
  if (!world || world.startMode !== 'oasis') return;
  const prevPhase = Math.max(1, Math.min(4, Math.floor(world.oasisPhase || 1)));
  const targetPhase = computeTargetOasisPhase(world);
  if (targetPhase !== prevPhase) {
    applyOasisPhaseTransition(world, targetPhase, prevPhase);
  } else {
    world.oasisPhase = prevPhase;
  }

  const phase = world.oasisPhase;
  if (phase < 2) return;

  const { size, mat, water, moisture, struct } = world;
  const cx = world.wellX ?? Math.floor(size * 0.48);
  const cy = world.wellY ?? Math.floor(size * 0.46);

  // Fase 2+: área regada do oásis expande para ~2.5x (raio 7.5 cobrindo a praça)
  // Fase 4: expande até o raio da cidade construída + 12 tiles
  const wetRadius = phase >= 4 ? computeCityOasisRadius(world) : (phase >= 3 ? 9.5 : 7.5);
  const rCeil = Math.ceil(wetRadius);
  const stepRate = (phase >= 4 ? 0.10 : 0.14) * ecoDt;

  for (let dy = -rCeil; dy <= rCeil; dy++) {
    const y = cy + dy;
    if (y < 1 || y >= size - 1) continue;
    for (let dx = -rCeil; dx <= rCeil; dx++) {
      const x = cx + dx;
      if (x < 1 || x >= size - 1) continue;
      const d = Math.hypot(dx, dy);
      if (d > wetRadius) continue;
      const idx = y * size + x;
      if (mat[idx] === MAT.ROCK || water[idx] > 0.25) continue;
      if (isRoadOrProtected(world, idx)) continue;
      const targetM = d <= 7.5 ? 0.40 : 0.30;
      if (moisture[idx] < targetM) {
        moisture[idx] = Math.min(targetM, moisture[idx] + stepRate);
      }
    }
  }

  // Fase 4: mantém todos os vasinhos das casas cheios automaticamente
  if (phase >= 4 && world.potWater) {
    for (let pi = 0; pi < struct.length; pi++) {
      if (struct[pi] === STRUCT.WATER_POT && world.potWater[pi] < 1.0) {
        world.potWater[pi] = 1.0;
      }
    }
  }
}
