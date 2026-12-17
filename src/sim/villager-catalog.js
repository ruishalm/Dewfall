/**
 * Catálogo Colecionável de 200 Aldeões Únicos de DewKeeper.
 * - 5 Espécies (human, wolf, pigkin, lizard, horned)
 * - 16 Personalidades MBTI (sigla + apelido amigável)
 * - 4 Raridades (common, uncommon, rare, legendary) ligadas a requisitos do vale
 * - 6 Casais Pioneiros (12) + 41 Casais por Chamado (82) + 15 Pares da Vila (30) + 2 Trisais (6) + 70 Independentes = 200
 * Pure ES Module — zero DOM dependencies.
 */

export const SPECIES_META = {
  human: { id: 'human', name: 'Humano', icon: '🧑' },
  wolf: { id: 'wolf', name: 'Lobinho', icon: '🐺' },
  pigkin: { id: 'pigkin', name: 'Porquinho', icon: '🐷' },
  lizard: { id: 'lizard', name: 'Lagarto', icon: '🦎' },
  horned: { id: 'horned', name: 'Chifrudo', icon: '🦌' }
};

export const MBTI_TYPES = [
  { code: 'INTJ', label: 'Estrategista' },
  { code: 'INTP', label: 'Lógico' },
  { code: 'ENTJ', label: 'Comandante' },
  { code: 'ENTP', label: 'Inventor' },
  { code: 'INFJ', label: 'Conselheiro' },
  { code: 'INFP', label: 'Sonhador' },
  { code: 'ENFJ', label: 'Protagonista' },
  { code: 'ENFP', label: 'Entusiasta' },
  { code: 'ISTJ', label: 'Prático' },
  { code: 'ISFJ', label: 'Protetor' },
  { code: 'ESTJ', label: 'Organizador' },
  { code: 'ESFJ', label: 'Acolhedor' },
  { code: 'ISTP', label: 'Artesão' },
  { code: 'ISFP', label: 'Artista' },
  { code: 'ESTP', label: 'Aventureiro' },
  { code: 'ESFP', label: 'Animador' }
];

export const RARITY_META = {
  common: { id: 'common', label: 'Comum', icon: '⚪', order: 0 },
  uncommon: { id: 'uncommon', label: 'Incomum', icon: '🟢', order: 1 },
  rare: { id: 'rare', label: 'Raro', icon: '🔵', order: 2 },
  legendary: { id: 'legendary', label: 'Lendário', icon: '🟡', order: 3 }
};

export const TRAIT_META = {
  research_bonus: { id: 'research_bonus', label: 'Curioso (+10% pesquisa)', icon: '🔬' },
  green_thumb: { id: 'green_thumb', label: 'Mão Verde (rega extra)', icon: '🌱' },
  fast_builder: { id: 'fast_builder', label: 'Mãos Firmes (+20% obra)', icon: '🏗️' },
  swift_walker: { id: 'swift_walker', label: 'Passo Ligeiro', icon: '💨' }
};

const SPECIES_LIST = ['human', 'wolf', 'pigkin', 'lizard', 'horned'];
export const SKIN_BY_SPECIES = {
  human: ['#F6D0B1', '#E5B28A', '#C88D60', '#9A6340', '#6E4228'],
  wolf: ['#C49460', '#9E7449', '#D6B892', '#735A45', '#E5D3B3'],
  pigkin: ['#F4B6BA', '#EAA0A8', '#D98E8A', '#F7C9C4', '#C97B7E'],
  lizard: ['#5CA460', '#4A8E6E', '#82A653', '#6E9A7A', '#A3914E'],
  horned: ['#D6A894', '#B8816C', '#E0B8A8', '#9C6255', '#C49A8E']
};
export const ACCENT_BY_SPECIES = {
  human: ['#E2BC68', '#C89B54', '#A85535', '#78716C'],
  wolf: ['#F5E2C4', '#E7D1B0', '#4A3728', '#D6D3D1'],
  pigkin: ['#F98C9B', '#E06D7E', '#FBB6CE', '#D97777'],
  lizard: ['#D9B344', '#F59E0B', '#3F6212', '#EAB308'],
  horned: ['#E7D8C0', '#D6C3A5', '#57534E', '#A8A29E']
};
export const HAIRS = ['#2C1D14', '#5A3825', '#8C5230', '#C68642', '#D4C5B2', '#1C1917', '#7F1D1D', '#E2E8F0'];
export const OUTFITS = ['#0F766E', '#B45309', '#991B1B', '#3F6212', '#1E40AF', '#7C2D12', '#57534E', '#6D28D9', '#0369A1', '#BE123C', '#4D7C0F', '#854D0E'];
export const PANTS_COLORS = ['#3B2A1E', '#475569', '#1E3A5F', '#5C4033', '#3F4F3A', '#78350F', '#292524', '#854D0E', '#6B2135', '#A89F91'];
export const HAT_STYLES = ['none', 'straw_hat', 'turban', 'bandana', 'cap', 'flower_crown'];
export const HAT_COLORS = ['#E2BC68', '#E2E8F0', '#991B1B', '#0F766E', '#1E40AF', '#7C2D12', '#57534E', '#6D28D9', '#3F6212', '#F472B6'];
export const PLAYER_HAIR_STYLES = ['short', 'ponytail', 'bun', 'curly', 'long', 'bald'];
export const SPECIES_HAS_HAIR = { human: true, horned: true, wolf: false, pigkin: false, lizard: false };
export const HAIR_STYLES = ['short', 'ponytail', 'bun', 'curly', 'turban', 'straw_hat'];

export const DEFAULT_PLAYER_APPEARANCE = {
  species: 'human',
  skin: '#F2C9A0',
  hairColor: '#5B3A22',
  hairStyle: 'short',
  hat: 'straw_hat',
  hatColor: '#E2BC68',
  outfitColor: '#2F6E7E',
  pantsColor: '#3B2A1E',
  accent: '#E2BC68',
  skinCustom: false,
  accentCustom: false,
  name: 'Guardião',
  mbti: 'ENFP'
};

export const DONA_FLOR_PRESET = {
  species: 'human',
  skin: '#F6D0B1',
  hairColor: '#5A3825',
  hairStyle: 'bun',
  hat: 'none',
  hatColor: '#E2BC68',
  outfitColor: '#991B1B',
  pantsColor: '#5C4033',
  accent: '#E2BC68',
  name: 'Dona Flor',
  mbti: 'ESFJ'
};

export function normalizeAppearance(app) {
  const raw = app && typeof app === 'object' ? app : {};
  const merged = { ...DEFAULT_PLAYER_APPEARANCE, ...raw };
  if (raw.hat === undefined && (raw.hairStyle === 'straw_hat' || raw.hairStyle === 'turban')) {
    merged.hat = raw.hairStyle;
    merged.hairStyle = 'short';
    merged.hatColor = raw.hatColor || (raw.hairStyle === 'turban' ? '#E2E8F0' : '#E2BC68');
  }
  if (!HAT_STYLES.includes(merged.hat)) merged.hat = 'none';
  if (!PLAYER_HAIR_STYLES.includes(merged.hairStyle)) merged.hairStyle = 'short';
  const isHexColor = (value) => /^#[0-9A-Fa-f]{6}$/.test(String(value || ''));
  merged.skinCustom = Boolean(merged.skinCustom && isHexColor(merged.skin));
  merged.accentCustom = Boolean(merged.accentCustom && isHexColor(merged.accent));
  if (!isHexColor(merged.skin)) {
    merged.skin = DEFAULT_PLAYER_APPEARANCE.skin;
    merged.skinCustom = false;
  }
  if (!isHexColor(merged.accent)) {
    merged.accent = DEFAULT_PLAYER_APPEARANCE.accent;
    merged.accentCustom = false;
  }
  return merged;
}

function countStats(world) {
  if (!world) return { trees: 0, bushes: 0, bridges: 0, paved: 0, social: 0, h2: 0, h3: 0, h4: 0 };
  const trees = world.stats?.treeCount ?? world.treeCount ?? 0;
  const bushes = world.stats?.bushCount ?? world.bushCount ?? 0;
  let paved = 0, bridges = 0;
  if (world.paved) for (let i = 0; i < world.paved.length; i++) if (world.paved[i] === 1) paved++;
  if (world.bridgePaved) for (let i = 0; i < world.bridgePaved.length; i++) if (world.bridgePaved[i] === 1) bridges++;
  else if (world.bridgeWear) for (let i = 0; i < world.bridgeWear.length; i++) if (world.bridgeWear[i] >= 15) { bridges++; break; }
  const lots = Array.isArray(world.lots) ? world.lots : [];
  const social = lots.filter((l) => l && l.job === 'social' && !l.isOasis).length;
  let h2 = 0, h3 = 0, h4 = 0;
  if (world.hutLevel) {
    for (let i = 0; i < world.hutLevel.length; i++) {
      const lv = world.hutLevel[i] || 0;
      if (lv >= 2) h2++;
      if (lv >= 3) h3++;
      if (lv >= 4) h4++;
    }
  }
  return { trees, bushes, bridges, paved, social, h2, h3, h4 };
}

export const REQUIREMENT_PRESETS = {
  none: { hint: 'Chega naturalmente com comida e madeira', check: () => true },
  trees8: { hint: 'Requer 8+ árvores vivas no vale', check: (w, s) => s.trees >= 8 },
  trees20: { hint: 'Requer 20+ árvores vivas no vale', check: (w, s) => s.trees >= 20 },
  trees40: { hint: 'Requer 40+ árvores vivas (bosque maduro)', check: (w, s) => s.trees >= 40 },
  bushes10: { hint: 'Requer 10+ arbustos no vale', check: (w, s) => s.bushes >= 10 },
  water35: { hint: 'Requer lençol freático ≥ 35%', check: (w) => (w?.aquiferRatio ?? 0) >= 0.35 },
  water65: { hint: 'Requer lençol freático ≥ 65%', check: (w) => (w?.aquiferRatio ?? 0) >= 0.65 },
  oasis2: { hint: 'Requer Oásis na Fase 2+', check: (w) => (w?.oasisPhase || 1) >= 2 },
  oasis3: { hint: 'Requer Oásis na Fase 3+ (Fonte de Pedra)', check: (w) => (w?.oasisPhase || 1) >= 3 },
  oasis4: { hint: 'Requer Oásis na Fase 4 (Transbordante)', check: (w) => (w?.oasisPhase || 1) >= 4 },
  bridges1: { hint: 'Requer pelo menos 1 ponte construída', check: (w, s) => s.bridges >= 1 },
  bridges3: { hint: 'Requer 3+ trechos de ponte de pedra', check: (w, s) => s.bridges >= 3 },
  paved15: { hint: 'Requer 15+ tiles de rua calçada', check: (w, s) => s.paved >= 15 },
  paved50: { hint: 'Requer 50+ tiles de calçada na cidade', check: (w, s) => s.paved >= 50 },
  social1: { hint: 'Requer 1+ Lote Social construído', check: (w, s) => s.social >= 1 },
  social3: { hint: 'Requer 3+ Lotes Sociais na cidade', check: (w, s) => s.social >= 3 },
  house2: { hint: 'Requer casa Nv. 2+ (Madeira ou superior)', check: (w, s) => s.h2 >= 1 },
  house3: { hint: 'Requer casa Nv. 3+ (Adobe ou Pedra)', check: (w, s) => s.h3 >= 1 },
  house4: { hint: 'Requer 2+ casas Nv. 4 (Pedra)', check: (w, s) => s.h4 >= 2 }
};

export function checkSpawnRequirement(world, entry, cachedStats = null) {
  const req = REQUIREMENT_PRESETS[entry?.reqKey || 'none'] || REQUIREMENT_PRESETS.none;
  const stats = cachedStats || countStats(world);
  return req.check(world, stats);
}

export function getRequirementHint(entry) {
  const req = REQUIREMENT_PRESETS[entry?.reqKey || 'none'] || REQUIREMENT_PRESETS.none;
  return req.hint;
}

function makeAppearance(idx, species) {
  const skins = SKIN_BY_SPECIES[species] || SKIN_BY_SPECIES.human;
  const accents = ACCENT_BY_SPECIES[species] || ACCENT_BY_SPECIES.human;
  return {
    species,
    skin: skins[idx % skins.length],
    accent: accents[(idx * 3) % accents.length],
    hairStyle: HAIR_STYLES[(idx * 5 + 1) % HAIR_STYLES.length],
    hairColor: HAIRS[(idx * 3 + 2) % HAIRS.length],
    outfitColor: OUTFITS[(idx * 7 + 3) % OUTFITS.length]
  };
}

function makePerson(idx, opts) {
  const species = opts.species || SPECIES_LIST[idx % SPECIES_LIST.length];
  const mbti = MBTI_TYPES[(opts.mbtiIdx ?? idx) % MBTI_TYPES.length];
  const rarity = opts.rarity || 'common';
  const reqKey = opts.reqKey || 'none';
  return {
    id: opts.id,
    name: opts.name,
    title: opts.title,
    gender: opts.gender || ((idx & 1) === 0 ? 'F' : 'M'),
    species,
    mbti: mbti.code,
    mbtiLabel: mbti.label,
    personality: `${mbti.code} · ${mbti.label}`,
    rarity,
    reqKey,
    trait: opts.trait || null,
    quote: opts.quote,
    coupleRole: opts.coupleRole || null, // 'pioneer' | 'primary' | 'spouse' | 'pair' | 'triad'
    partnerId: opts.partnerId || null,
    spouseReqKey: opts.spouseReqKey || null,
    triadIds: opts.triadIds || null,
    preferredJob: opts.preferredJob || null,
    appearance: makeAppearance(idx, species)
  };
}

// =========================================================================
// Base nominal para construir os 200 aldeões de forma organizada e única
// =========================================================================
const CATALOG = [];
let idxCounter = 0;

// 1. 2 Trisais Lendários (6 pessoas)
const FLOR_IDS = ['dona_flor', 'vadinho', 'teodoro'];
CATALOG.push(makePerson(idxCounter++, {
  id: 'dona_flor', name: 'Dona Flor', title: 'do Fogão Doce', gender: 'F', species: 'human',
  rarity: 'legendary', reqKey: 'house3', trait: 'green_thumb',
  quote: 'Tempero bom e paciência seguram qualquer casa.', coupleRole: 'triad', triadIds: FLOR_IDS, preferredJob: 'oven'
}));
CATALOG.push(makePerson(idxCounter++, {
  id: 'vadinho', name: 'Vadinho', title: 'o Boêmio do Oásis', gender: 'M', species: 'wolf',
  rarity: 'legendary', reqKey: 'house3', trait: 'swift_walker',
  quote: 'A vida é curta demais pra dormir cedo na tenda!', coupleRole: 'triad', triadIds: FLOR_IDS, preferredJob: 'resident'
}));
CATALOG.push(makePerson(idxCounter++, {
  id: 'teodoro', name: 'Teodoro', title: 'o Metódico', gender: 'M', species: 'horned',
  rarity: 'legendary', reqKey: 'house3', trait: null,
  quote: 'Cada coisa em sua prateleira, na hora exata.', coupleRole: 'triad', triadIds: FLOR_IDS, preferredJob: 'caretaker'
}));

const BENTO_TRIO_IDS = ['bento_trisal', 'solange_trisal', 'camila_trisal'];
CATALOG.push(makePerson(idxCounter++, {
  id: 'bento_trisal', name: 'Bento', title: 'da Praça Grande', gender: 'M', species: 'pigkin',
  rarity: 'legendary', reqKey: 'house3', trait: 'fast_builder',
  quote: 'Casa grande precisa de abraço grande.', coupleRole: 'triad', triadIds: BENTO_TRIO_IDS, preferredJob: 'mason'
}));
CATALOG.push(makePerson(idxCounter++, {
  id: 'solange_trisal', name: 'Solange', title: 'das Estrelas', gender: 'F', species: 'lizard',
  rarity: 'legendary', reqKey: 'house3', trait: 'research_bonus',
  quote: 'Três cabeças pensam melhor sob a mesma sombra.', coupleRole: 'triad', triadIds: BENTO_TRIO_IDS, preferredJob: 'smith'
}));
CATALOG.push(makePerson(idxCounter++, {
  id: 'camila_trisal', name: 'Camila', title: 'do Jardim Vivo', gender: 'F', species: 'human',
  rarity: 'legendary', reqKey: 'house3', trait: null,
  quote: 'Sempre cabe mais um banco na nossa varanda.', coupleRole: 'triad', triadIds: BENTO_TRIO_IDS, preferredJob: 'homemaker'
}));

// 2. 6 Casais Pioneiros (12 pessoas: 2 H+M, 2 M+M, 2 H+H) — chegam juntos em tendinha dupla
const PIONEER_COUPLES = [
  ['bram_p', 'Bram', 'o Mãos-de-Barro', 'M', 'human', 'fast_builder', 'naila_p', 'Naila', 'da Nascente', 'F', 'wolf', 'green_thumb'],
  ['ciro_p', 'Ciro', 'da Bigorna', 'M', 'lizard', null, 'iris_p', 'Íris', 'do Orvalho', 'F', 'lizard', null],
  ['zara_p', 'Zara', 'Tecelã de Vento', 'F', 'wolf', 'research_bonus', 'lina_p', 'Lina', 'Sementeira', 'F', 'human', null],
  ['soraia_p', 'Soraia', 'do Forno', 'F', 'pigkin', null, 'amara_p', 'Amara', 'da Sombra', 'F', 'horned', null],
  ['tarek_p', 'Tarek', 'o Firme', 'M', 'horned', null, 'gael_p', 'Gael', 'das Cinzas', 'M', 'human', 'research_bonus'],
  ['orin_p', 'Orin', 'Velho Carpinteiro', 'M', 'pigkin', null, 'kael_p', 'Kael', 'das Dunas', 'M', 'wolf', null]
];
for (const c of PIONEER_COUPLES) {
  CATALOG.push(makePerson(idxCounter++, {
    id: c[0], name: c[1], title: c[2], gender: c[3], species: c[4], rarity: 'common', reqKey: 'none',
    trait: c[5], quote: `Chegamos juntos para erguer o vale.`, coupleRole: 'pioneer', partnerId: c[6]
  }));
  CATALOG.push(makePerson(idxCounter++, {
    id: c[6], name: c[7], title: c[8], gender: c[9], species: c[10], rarity: 'common', reqKey: 'none',
    trait: c[11], quote: `Onde meu amor for, eu faço nosso lar.`, coupleRole: 'pioneer', partnerId: c[0], preferredJob: 'homemaker'
  }));
}

// 3. 41 Casais por Chamado (82 pessoas: H+M, M+M, H+H e inter-espécies)
const CALL_FIRST_NAMES_F = ['Helena', 'Clara', 'Rosa', 'Lívia', 'Marina', 'Sofia', 'Eva', 'Maya', 'Tália', 'Rita', 'Carla', 'Sara', 'Juliana', 'Tânia', 'Luana', 'Simone', 'Mel', 'Vitória', 'Débora', 'Cecília', 'Raquel', 'Aline', 'Nora', 'Bia', 'Lara', 'Nádia', 'Esther', 'Alice', 'Inês', 'Paula', 'Camila', 'Flora', 'Olívia', 'Stella', 'Fátima', 'Yara', 'Dalila', 'Helga', 'Ágata', 'Beatriz', 'Diana'];
const CALL_FIRST_NAMES_M = ['Dante', 'Léo', 'Samir', 'Heitor', 'Tomás', 'Bruno', 'Elias', 'Otto', 'Caio', 'Nilo', 'Igor', 'Hugo', 'Mateus', 'Rafael', 'Davi', 'Saul', 'Enzo', 'Lucas', 'Pedro', 'Hélio', 'Tiago', 'Artur', 'Vítor', 'Cauã', 'Murilo', 'Noah', 'Diego', 'Felipe', 'Renan', 'Gustavo', 'André', 'Rodrigo', 'Breno', 'Fábio', 'Jonas', 'Danilo', 'Ivan', 'Marcos', 'Sérgio', 'Caetano', 'Mateo'];
const CALL_TITLES = ['do Moinho', 'da Pedreira', 'das Sementes', 'do Oásis', 'das Dunas', 'da Calçada', 'do Canteiro', 'da Brisa', 'do Poço', 'da Fogueira', 'do Horizonte', 'da Varanda', 'da Oficina', 'do Riacho', 'das Palmeiras'];
const CALL_REQ_POOL = [
  ['common', 'none', 'house2'],
  ['uncommon', 'trees8', 'house2'],
  ['uncommon', 'oasis2', 'social1'],
  ['uncommon', 'bridges1', 'house2'],
  ['rare', 'oasis3', 'house3'],
  ['rare', 'paved15', 'social1'],
  ['rare', 'trees20', 'water35'],
  ['legendary', 'oasis4', 'house4'],
  ['legendary', 'trees40', 'bridges3']
];

for (let i = 0; i < 41; i++) {
  // Mistura natural: H+M (~27), M+M (~7), H+H (~7)
  const pairKind = i % 6 === 1 ? 'MM' : (i % 6 === 4 ? 'HH' : 'HM');
  const gA = pairKind === 'MM' ? 'F' : (pairKind === 'HH' ? 'M' : (i % 2 === 0 ? 'F' : 'M'));
  const gB = pairKind === 'MM' ? 'F' : (pairKind === 'HH' ? 'M' : (gA === 'F' ? 'M' : 'F'));
  const nameA = gA === 'F' ? CALL_FIRST_NAMES_F[i % CALL_FIRST_NAMES_F.length] : CALL_FIRST_NAMES_M[i % CALL_FIRST_NAMES_M.length];
  const nameB = gB === 'F' ? CALL_FIRST_NAMES_F[(i + 13) % CALL_FIRST_NAMES_F.length] : CALL_FIRST_NAMES_M[(i + 17) % CALL_FIRST_NAMES_M.length];
  const spA = SPECIES_LIST[i % SPECIES_LIST.length];
  const spB = (i % 3 === 0) ? SPECIES_LIST[(i + 2) % SPECIES_LIST.length] : spA; // 1/3 inter-espécies
  const [rarity, reqKey, spouseReqKey] = CALL_REQ_POOL[i % CALL_REQ_POOL.length];
  const traitA = i % 7 === 0 ? 'research_bonus' : (i % 9 === 0 ? 'fast_builder' : null);
  const idA = `call_a_${i}`;
  const idB = `call_b_${i}`;

  CATALOG.push(makePerson(idxCounter++, {
    id: idA, name: nameA, title: CALL_TITLES[i % CALL_TITLES.length], gender: gA, species: spA,
    rarity, reqKey, trait: traitA,
    quote: `Assim que a vila estiver pronta, vou chamar ${nameB}!`,
    coupleRole: 'primary', partnerId: idB, spouseReqKey
  }));
  CATALOG.push(makePerson(idxCounter++, {
    id: idB, name: nameB, title: 'do Lar', gender: gB, species: spB,
    rarity: rarity === 'common' ? 'uncommon' : rarity, reqKey: spouseReqKey, trait: i % 10 === 0 ? 'green_thumb' : null,
    quote: `${nameA} me chamou e eu vim cuidar da nossa casa!`,
    coupleRole: 'spouse', partnerId: idA, preferredJob: 'homemaker'
  }));
}

// 4. 15 Pares que se juntam na vila (30 pessoas: H+M, M+M, H+H)
for (let i = 0; i < 15; i++) {
  const pk = i % 5 === 1 ? 'MM' : (i % 5 === 3 ? 'HH' : 'HM');
  const gA = pk === 'MM' ? 'F' : (pk === 'HH' ? 'M' : 'F');
  const gB = pk === 'MM' ? 'F' : (pk === 'HH' ? 'M' : 'M');
  const nameA = (gA === 'F' ? ['Alba', 'Brisa', 'Cora', 'Dara', 'Ema', 'Fia', 'Gabi', 'Hana', 'Iara', 'Júlia', 'Kika', 'Luma', 'Malu', 'Nina', 'Olga'] : ['Abel', 'Beto', 'Cadu', 'Dudu', 'Éder', 'Fábio', 'Guto', 'Iago', 'João', 'Kauã', 'Luan', 'Mário', 'Neto', 'Otto', 'Pietro'])[i];
  const nameB = (gB === 'F' ? ['Quitéria', 'Rute', 'Sônia', 'Talita', 'Úrsula', 'Val', 'Wanda', 'Xênia', 'Yasmin', 'Zélia', 'Amanda', 'Bruna', 'Célia', 'Duda', 'Elisa'] : ['Quico', 'Rui', 'Saulo', 'Téo', 'Uriel', 'Vasco', 'Wagner', 'Xavier', 'Yuri', 'Zeca', 'Alex', 'Breno', 'César', 'Dário', 'Estêvão'])[i];
  const spA = SPECIES_LIST[(i + 1) % SPECIES_LIST.length];
  const spB = (i % 2 === 0) ? SPECIES_LIST[(i + 3) % SPECIES_LIST.length] : spA;
  const rarity = i < 5 ? 'uncommon' : (i < 12 ? 'rare' : 'legendary');
  const reqKey = i < 5 ? 'social1' : (i < 12 ? 'oasis3' : 'house4');
  const idA = `pair_a_${i}`;
  const idB = `pair_b_${i}`;

  CATALOG.push(makePerson(idxCounter++, {
    id: idA, name: nameA, title: 'da Praça', gender: gA, species: spA, rarity, reqKey,
    trait: i % 6 === 0 ? 'swift_walker' : null,
    quote: `Quem sabe não encontro alguém especial por aqui...`,
    coupleRole: 'pair', partnerId: idB
  }));
  CATALOG.push(makePerson(idxCounter++, {
    id: idB, name: nameB, title: 'do Entardecer', gender: gB, species: spB, rarity, reqKey,
    trait: null,
    quote: `Adoro conversar nos bancos do Oásis ao pôr do sol.`,
    coupleRole: 'pair', partnerId: idA
  }));
}

// 5. 70 Independentes (Pioneiros, Especialistas e Vadios/Moradores) -> fecha exatos 200!
const SOLO_NAMES = [
  'Ronan', 'Selma', 'Mira', 'Vera', 'Átila', 'Lídia', 'Eros', 'Zeno', 'Cássia', 'Tadeu',
  'Kléber', 'Mônica', 'Gideon', 'Laís', 'Osvaldo', 'Pilar', 'Sandro', 'Teresa', 'Ulisses', 'Vânia',
  'Wilson', 'Zuleica', 'Afonso', 'Berenice', 'Clóvis', 'Denise', 'Edson', 'Fabiana', 'Geraldo', 'Hortênsia',
  'Ismael', 'Janete', 'Lázaro', 'Marlene', 'Nélson', 'Ofélia', 'Plínio', 'Rosana', 'Silas', 'Telma',
  'Valdir', 'Zilda', 'Adão', 'Celeste', 'Décio', 'Eunice', 'Flávio', 'Glória', 'Humberto', 'Irene',
  'Jairo', 'Kátia', 'Leandro', 'Miriam', 'Norberto', 'Odila', 'Patrício', 'Regina', 'Sidney', 'Tatiana',
  'Ubiratan', 'Verônica', 'Wander', 'Yolanda', 'Zaqueu', 'Aurora', 'Clemente', 'Doroteia', 'Estevão', 'Guadalupe'
];
const SOLO_TITLES = ['o Errante', 'da Duna', 'das Estrelas', 'da Sombra', 'do Vento', 'da Esquina', 'do Oásis', 'da Trilha', 'da Madrugada', 'do Vale'];
const SOLO_REQS = [
  ['common', 'none'], ['common', 'none'], ['common', 'none'],
  ['uncommon', 'bushes10'], ['uncommon', 'trees8'], ['uncommon', 'water35'], ['uncommon', 'oasis2'],
  ['rare', 'bridges1'], ['rare', 'paved15'], ['rare', 'social1'], ['rare', 'water65'],
  ['legendary', 'oasis4'], ['legendary', 'paved50'], ['legendary', 'social3']
];

for (let i = 0; i < 70; i++) {
  const [rarity, reqKey] = SOLO_REQS[i % SOLO_REQS.length];
  const sp = SPECIES_LIST[(i * 2 + 1) % SPECIES_LIST.length];
  const trait = i % 11 === 0 ? 'research_bonus' : (i % 13 === 0 ? 'green_thumb' : (i % 17 === 0 ? 'swift_walker' : null));
  CATALOG.push(makePerson(idxCounter++, {
    id: `solo_${i}`,
    name: SOLO_NAMES[i],
    title: SOLO_TITLES[i % SOLO_TITLES.length],
    gender: (i & 1) === 0 ? 'M' : 'F',
    species: sp,
    rarity,
    reqKey,
    trait,
    preferredJob: i % 4 === 0 ? 'resident' : null,
    quote: `Cada dia neste oásis traz uma história nova.`
  }));
}

export const VILLAGER_CATALOG = CATALOG;

export function getCatalogEntry(catalogId) {
  if (!catalogId) return null;
  return VILLAGER_CATALOG.find((c) => c.id === catalogId) || null;
}

/**
 * Escolhe um aldeão elegível pelos requisitos do vale que ainda não esteja na vila.
 * Cônjuges ('spouse') e membros de trisal só entram pelo chamado do parceiro ou quando o requisito do trisal bate.
 */
export function pickUniqueCatalogEntry(world, { allowCoupleJoin = true } = {}) {
  const used = new Set((world?.villagers || []).map((v) => v?.catalogId).filter(Boolean));
  const stats = countStats(world);
  const eligible = VILLAGER_CATALOG.filter((c) => {
    if (used.has(c.id)) return false;
    if (c.coupleRole === 'spouse' || c.preferredJob === 'homemaker') return false;
    if (!allowCoupleJoin && c.coupleRole === 'pioneer') return false;
    return checkSpawnRequirement(world, c, stats);
  });
  const fallbackPool = VILLAGER_CATALOG.filter((c) => !used.has(c.id) && c.coupleRole !== 'spouse' && c.preferredJob !== 'homemaker');
  const candidates = eligible.length > 0 ? eligible : (fallbackPool.length > 0 ? fallbackPool : VILLAGER_CATALOG);
  const seedOffset = Math.abs(Math.floor((world?.seed || 1) + (world?.villagers?.length || 0) * 17));
  return candidates[seedOffset % candidates.length];
}

const PROC_NAMES_F = [
  'Alba', 'Brisa', 'Carmem', 'Dália', 'Estela', 'Fernanda', 'Gema', 'Heloísa',
  'Iara', 'Joana', 'Katia', 'Leila', 'Malu', 'Naomi', 'Olga', 'Perla'
];
const PROC_NAMES_M = [
  'Ariel', 'Baltazar', 'César', 'Dário', 'Estêvão', 'Félix', 'Gaspar', 'Ícaro',
  'Joaquim', 'Lauro', 'Mário', 'Nestor', 'Otávio', 'Plauto', 'Quirino', 'Sávio'
];
const PROC_SURNAMES = [
  'do Sol', 'da Bruma', 'das Águas', 'da Rocha', 'das Flores', 'do Caminho',
  'da Tarde', 'das Dunas', 'da Fonte', 'do Orvalho', 'da Serrinha', 'do Vento'
];
const PROC_JOBS = ['forager', 'farmer', 'builder', 'water', 'mason', 'carpenter', 'miner', 'smith', 'resident'];
const PROC_TRAITS = [null, 'green_thumb', 'fast_builder', 'research_bonus', 'swift_walker'];

/**
 * Gera um viajante procedural combinando as 5 espécies, 16 MBTIs e laços familiares com ex-moradores.
 */
export function generateProceduralTraveler(world, seedNum = 0) {
  const alumni = Array.isArray(world?.alumniVisitors) ? world.alumniVisitors : [];
  const villagers = Array.isArray(world?.villagers) ? world.villagers : [];
  const seq = (world?.seed || 1337) + villagers.length * 37 + alumni.length * 53 + Math.floor(seedNum) * 97 + (world?.visitors?.length || 0) * 19;
  const idx = Math.abs(seq);
  const gender = (idx & 1) === 0 ? 'F' : 'M';
  const species = SPECIES_LIST[(idx + 2) % SPECIES_LIST.length];
  const firstName = gender === 'F'
    ? PROC_NAMES_F[idx % PROC_NAMES_F.length]
    : PROC_NAMES_M[idx % PROC_NAMES_M.length];

  const kinSource = alumni.length > 0
    ? alumni[idx % alumni.length]
    : (villagers.length > 0 && idx % 3 === 0 ? villagers[idx % villagers.length] : null);
  const title = kinSource?.name
    ? `parente de ${kinSource.name}`
    : PROC_SURNAMES[(idx * 5) % PROC_SURNAMES.length];

  const person = makePerson(idx, {
    id: `proc_${idx}_${villagers.length + alumni.length}`,
    name: firstName,
    title,
    gender,
    species,
    rarity: 'uncommon',
    reqKey: 'none',
    trait: PROC_TRAITS[idx % PROC_TRAITS.length],
    preferredJob: PROC_JOBS[(idx * 3) % PROC_JOBS.length],
    quote: kinSource?.name
      ? `Ouvi ${kinSource.name} falar muito bem deste oásis.`
      : 'Estou cruzando o deserto procurando um bom lugar para descansar.'
  });

  const hasHair = Boolean(SPECIES_HAS_HAIR[species]);
  const hat = HAT_STYLES[(idx * 2) % HAT_STYLES.length];
  person.appearance = {
    ...person.appearance,
    species,
    hairStyle: hasHair ? PLAYER_HAIR_STYLES[(idx * 3) % PLAYER_HAIR_STYLES.length] : 'short',
    hat,
    hatColor: HAT_COLORS[(idx * 5) % HAT_COLORS.length],
    pantsColor: PANTS_COLORS[(idx * 7) % PANTS_COLORS.length]
  };
  return person;
}

/**
 * Escolhe um perfil único do catálogo (excluindo moradores, visitantes ativos e quem promete voltar);
 * quando a maioria do catálogo já foi usada, aciona o gerador procedural.
 */
export function pickOrGenerateTraveler(world) {
  const used = new Set();
  for (const list of [world?.villagers, world?.visitors, world?.returningVisitors]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (item?.catalogId) used.add(item.catalogId);
    }
  }
  const pool = VILLAGER_CATALOG.filter(
    (c) => !used.has(c.id) && c.coupleRole !== 'spouse' && c.preferredJob !== 'homemaker'
  );
  if (used.size >= 160 || pool.length === 0) {
    return generateProceduralTraveler(world, (world?.day || 1) + used.size);
  }
  const seedIdx = Math.abs(Math.floor((world?.seed || 1) + (world?.day || 1) * 29 + used.size * 13));
  const stats = countStats(world);
  const eligible = pool.filter((c) => checkSpawnRequirement(world, c, stats));
  const candidates = eligible.length > 0 ? eligible : pool;
  return candidates[seedIdx % candidates.length];
}
