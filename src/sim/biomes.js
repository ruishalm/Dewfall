/**
 * Biomas de destino (GDD §7.12): os pincéis do Studio (Floresta, Campina, Matagal, Pedregal,
 * Praia) mais a Mata ciliar do DewKeeper. Cada tile do vale tem o bioma que ele *seria* se
 * estivesse vivo. Seco, é deserto; ao se recuperar, ganha a cobertura e as plantas do bioma.
 * O bioma decide quem nasce sozinho ali; o jogador planta qualquer espécie em qualquer lugar.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */
import { fbm2d } from './rng.js';

// ids iguais aos do "Gerar por zonas" do Studio (1..5); 6 é do DewKeeper
export const BIOME = {
  NONE: 0,
  FLORESTA: 1,
  CAMPINA: 2,
  MATAGAL: 3,
  PEDREGAL: 4,
  PRAIA: 5,
  CILIAR: 6
};

/*
 *   key, name      chave e nome mostrados ao jogador
 *   natural        espécies (keys de flora.js) que nascem sozinhas neste bioma
 *   covers         cobertura do chão quando o tile está verde: [[tipo, peso]] (tipos do Studio:
 *                  2 grama baixa, 3 alta, 4 capim, 5 flores, 6 seixos, 11 chão de floresta)
 *   swatch         cor do pincel no Studio
 */
export const BIOMES = [
  { id: BIOME.NONE, key: 'deserto', name: 'Deserto', natural: ['arbusto', 'arvore', 'algaroba', 'salgueiro', 'cipreste', 'aroeira'], covers: [[2, 1]], swatch: '#E8D3A0' },
  { id: BIOME.FLORESTA, key: 'floresta', name: 'Floresta', natural: ['arvore', 'aroeira', 'cipreste', 'arbusto'], covers: [[11, 0.55], [2, 0.3], [3, 0.15]], swatch: '#2F6B2F' },
  { id: BIOME.CAMPINA, key: 'campina', name: 'Campina', natural: ['baga'], covers: [[5, 0.6], [3, 0.4]], swatch: '#9BD45A' },
  { id: BIOME.MATAGAL, key: 'matagal', name: 'Matagal', natural: ['arbusto', 'algaroba'], covers: [[4, 0.7], [3, 0.3]], swatch: '#7D8F3A' },
  { id: BIOME.PEDREGAL, key: 'pedregal', name: 'Pedregal', natural: ['algaroba'], covers: [[6, 0.6], [4, 0.12], [2, 0.28]], swatch: '#8A8F98' },
  { id: BIOME.PRAIA, key: 'praia', name: 'Praia', natural: [], covers: [[2, 0.55], [6, 0.45]], swatch: '#F3DDA9' },
  { id: BIOME.CILIAR, key: 'ciliar', name: 'Mata ciliar', natural: ['salgueiro', 'arbusto'], covers: [[4, 0.5], [3, 0.35], [5, 0.15]], swatch: '#3E8E6A' }
];

export const BIOME_CONFIG = {
  // a praça do poço é Campina: a vila cresce ali sem a floresta invadir
  CAMPINA_WELL_RADIUS: 8,
  // beira do leito do rio (além da margem escavada) vira Mata ciliar
  CILIAR_EXTRA: 1.0,
  // ruído das zonas: acima de FLORESTA é floresta, acima de MATAGAL é matagal, abaixo é campina
  NOISE_SCALE: 0.085,
  FLORESTA_ABOVE: 0.48,
  MATAGAL_ABOVE: 0.37
};

/**
 * Bioma por id (o deserto quando desconhecido).
 * @param {number} id
 */
export function biomeById(id) {
  return BIOMES[id] || BIOMES[0];
}

/**
 * Bioma de destino da célula i, ou o deserto se o mundo não tem mapa de biomas.
 * @param {object} world
 * @param {number} i
 */
export function biomeAt(world, i) {
  return biomeById(world.biome ? world.biome[i] : 0);
}

/**
 * A espécie nasce sozinha nesta célula? (o jogador planta onde quiser)
 * @param {object} world
 * @param {number} i
 * @param {object} sp species definition
 * @returns {boolean}
 */
export function biomeAllows(world, i, sp) {
  if (!world.biome || !sp) return true;
  return biomeById(world.biome[i]).natural.includes(sp.key);
}

/**
 * Interpola uma polilinha de controle via Catmull-Rom spline para eliminar quinas retas.
 * @param {number[][]} ctrlPts
 * @param {number} [samplesPerSeg=6]
 * @returns {number[][]}
 */
export function sampleCatmullRom(ctrlPts, samplesPerSeg = 6) {
  if (!ctrlPts || ctrlPts.length < 2) return ctrlPts ? ctrlPts.slice() : [];
  if (ctrlPts.length === 2) return ctrlPts.slice();
  const out = [];
  const n = ctrlPts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = ctrlPts[Math.max(0, i - 1)];
    const p1 = ctrlPts[i];
    const p2 = ctrlPts[i + 1];
    const p3 = ctrlPts[Math.min(n - 1, i + 2)];
    const steps = i === n - 2 ? samplesPerSeg : samplesPerSeg;
    for (let s = 0; s < steps; s++) {
      const t = s / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x = 0.5 * (
        (2 * p1[0]) +
        (-p0[0] + p2[0]) * t +
        (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
        (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
      );
      const y = 0.5 * (
        (2 * p1[1]) +
        (-p0[1] + p2[1]) * t +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
      );
      out.push([x, y]);
    }
  }
  out.push([ctrlPts[n - 1][0], ctrlPts[n - 1][1]]);
  return out;
}

function hashSeedFloat(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Pontos suaves e sinuosos do leito seco (wadi) do vale, mantendo distância confortável do oásis.
 * @param {number} size
 * @param {number} springX
 * @param {number} springY
 * @param {{ wellX?: number, wellY?: number, seed?: number, shape?: string }} [opts]
 * @returns {number[][]}
 */
export function wadiPoints(size, springX, springY, opts = {}) {
  const wellX = opts.wellX !== undefined ? opts.wellX : size * 0.48;
  const wellY = opts.wellY !== undefined ? opts.wellY : size * 0.46;
  const seed = Number.isFinite(opts.seed) ? opts.seed : 1337;
  const shape = opts.shape || 'basin';

  // Escolhe de qual lado do oásis o rio contorna (determinístico pela seed/shape)
  const side = shape === 'valley' ? 1 : (Math.abs(Math.floor(seed)) % 2 === 0 ? 1 : -1);
  const rAmp = 0.85 + hashSeedFloat(seed + 47) * 0.35;
  const rPhase = hashSeedFloat(seed + 83) * Math.PI * 2;

  // Distância confortável do oásis: em mapas reais (>=48) afasta bem (~11-12 tiles em 64x64) sem cortar o centro
  const minClearance = size >= 48 ? Math.max(8.5, size * 0.18) : Math.max(3.5, size * 0.115);
  const detourX = Math.max(
    size * 0.16,
    Math.min(size * 0.84, wellX + side * minClearance * (1.05 + hashSeedFloat(seed + 101) * 0.18))
  );
  const swingOpp = -side * Math.max(3.5, size * 0.085) * rAmp;
  const clampX = (x) => Math.max(size * 0.14, Math.min(size * 0.86, x));

  const ctrl = [
    [springX, springY],
    [clampX(springX + side * Math.max(4.0, size * 0.10) * rAmp), size * 0.25],
    [clampX(detourX + side * size * 0.03), size * 0.37],
    [clampX(detourX + side * size * 0.045), size * 0.50],
    [clampX(wellX + side * minClearance * 0.82 + swingOpp * 0.45), size * 0.66],
    [clampX(size * 0.50 + side * size * 0.06 + Math.sin(rPhase) * size * 0.07), size * 0.84]
  ];

  const pushOutsideClearance = (pt) => {
    const dx = pt[0] - wellX;
    const dy = pt[1] - wellY;
    const dist = Math.hypot(dx, dy);
    if (dist < minClearance) {
      if (dist > 0.25) {
        const nx = dx / dist;
        const ny = dy / dist;
        pt[0] = clampX(wellX + nx * minClearance);
        pt[1] = wellY + ny * minClearance;
      } else {
        pt[0] = clampX(wellX + side * minClearance);
      }
    }
  };

  // Empurra pontos intermediários de controle para fora de minClearance antes da spline
  for (let i = 1; i < ctrl.length - 1; i++) {
    pushOutsideClearance(ctrl[i]);
  }

  const smooth = sampleCatmullRom(ctrl, 8);
  const total = smooth.length - 1 || 1;
  // Aplica meandro suave e mantém folga radial em relação ao oásis
  for (let i = 1; i < smooth.length - 1; i++) {
    const t = i / total;
    const envelope = Math.sin(Math.min(1, t) * Math.PI);
    smooth[i][0] = clampX(smooth[i][0] + Math.sin(t * Math.PI * 3.5 + rPhase) * size * 0.025 * envelope);
    pushOutsideClearance(smooth[i]);
  }

  // Média suavizadora em 2 passes para eliminar quinas em V re-assegurando minClearance
  for (let pass = 0; pass < 2; pass++) {
    const prev = smooth.map((p) => [p[0], p[1]]);
    for (let i = 1; i < smooth.length - 1; i++) {
      smooth[i][0] = clampX(0.25 * prev[i - 1][0] + 0.5 * prev[i][0] + 0.25 * prev[i + 1][0]);
      smooth[i][1] = 0.25 * prev[i - 1][1] + 0.5 * prev[i][1] + 0.25 * prev[i + 1][1];
      pushOutsideClearance(smooth[i]);
    }
  }
  return smooth;
}

function distToPolyline(x, y, pts) {
  let best = Infinity;
  for (let s = 0; s < pts.length - 1; s++) {
    const [ax, ay] = pts[s];
    const vx = pts[s + 1][0] - ax, vy = pts[s + 1][1] - ay;
    const lenSq = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / lenSq));
    const d = Math.hypot(ax + vx * t - x, ay + vy * t - y);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Gera o mapa de biomas de destino do vale (determinístico pela semente e pelo terreno inicial):
 * rocha → Pedregal; beira do leito e da nascente → Mata ciliar; praça do poço → Campina;
 * o resto em manchas de Floresta, Matagal e Campina (o mesmo critério do "Gerar por zonas").
 * @param {object} world mundo recém-criado (mat, wellX/Y, springX/Y, seed)
 * @param {object} MAT materiais da simulação
 * @returns {Uint8Array}
 */
export function computeDestinationBiomes(world, MAT) {
  const { size, seed, mat } = world;
  const out = new Uint8Array(size * size);
  const pts = wadiPoints(size, world.springX, world.springY, {
    wellX: world.wellX,
    wellY: world.wellY,
    seed: world.seed,
    shape: world.shape
  });
  const bankHalfW = Math.max(2.2, size * 0.055);
  const c = BIOME_CONFIG;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      let id;
      if (mat[i] === MAT.ROCK) id = BIOME.PEDREGAL;
      else if (distToPolyline(x, y, pts) <= bankHalfW + c.CILIAR_EXTRA ||
        Math.hypot(x - world.springX, y - world.springY) <= 3.5) id = BIOME.CILIAR;
      else if (Math.hypot(x - world.wellX, y - world.wellY) <= c.CAMPINA_WELL_RADIUS) id = BIOME.CAMPINA;
      else {
        const m = fbm2d(x * c.NOISE_SCALE + 11.1, y * c.NOISE_SCALE - 4.4, seed + 977);
        id = m > c.FLORESTA_ABOVE ? BIOME.FLORESTA : (m > c.MATAGAL_ABOVE ? BIOME.MATAGAL : BIOME.CAMPINA);
      }
      out[i] = id;
    }
  }
  return out;
}
