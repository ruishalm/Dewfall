/**
 * Biomas de destino (GDD §7.12): os pincéis do Studio (Floresta, Campina, Matagal, Pedregal,
 * Praia) mais a Mata ciliar do Dewfall. Cada tile do vale tem o bioma que ele *seria* se
 * estivesse vivo. Seco, é deserto; ao se recuperar, ganha a cobertura e as plantas do bioma.
 * O bioma decide quem nasce sozinho ali; o jogador planta qualquer espécie em qualquer lugar.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */
import { fbm2d } from './rng.js';

// ids iguais aos do "Gerar por zonas" do Studio (1..5); 6 é do Dewfall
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
  { id: BIOME.CAMPINA, key: 'campina', name: 'Campina', natural: [], covers: [[5, 0.6], [3, 0.4]], swatch: '#9BD45A' },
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
 * Pontos do leito seco (wadi) do vale, iguais aos que createWorld escava.
 * @param {number} size
 * @param {number} springX
 * @param {number} springY
 * @returns {number[][]}
 */
export function wadiPoints(size, springX, springY) {
  return [
    [springX, springY],
    [springX + Math.max(3.5, size * 0.08), size * 0.25],
    [springX + Math.max(4.5, size * 0.10), size * 0.36],
    [springX + Math.max(1.5, size * 0.04), size * 0.49],
    [size * 0.46, size * 0.66],
    [size * 0.56, size * 0.83]
  ];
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
  const pts = wadiPoints(size, world.springX, world.springY);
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
