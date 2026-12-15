import { STRUCT } from './world.js';
import { getHouseStage, getHutLevel, getStallTierAt, findLotForHut } from './house-upgrades.js';
import { FURNITURE_CATALOG, ensureHouseFurniture, computeHouseComfort } from './furniture.js';

const SHOP_META = {
  [STRUCT.SMITH]: { key: 'smith', title: 'Lojinha do Ferramenteiro', icon: '⚒️', benchLabel: 'Bigorna & Forja', accent: '#F97316' },
  [STRUCT.OVEN]: { key: 'oven', title: 'Padaria / Forno', icon: '🍞', benchLabel: 'Forno de Pão', accent: '#F59E0B' },
  [STRUCT.KILN]: { key: 'kiln', title: 'Carvoaria', icon: '⚫', benchLabel: 'Caieira Fechada', accent: '#78716C' },
  [STRUCT.MASON_STALL]: { key: 'mason', title: 'Oficina do Pedreiro', icon: '🧱', benchLabel: 'Bancada de Cantaria', accent: '#A8A29E' },
  [STRUCT.CARPENTER_STALL]: { key: 'carpenter', title: 'Marcenaria', icon: '🪚', benchLabel: 'Cavalete & Serra', accent: '#D97706' }
};

const HOUSE_THEMES = {
  1: { floorA: '#B89764', floorB: '#A88754', wall: '#8C6D3F', wallDark: '#5C4424', trim: '#7A4E2E' },
  2: { floorA: '#8B5A36', floorB: '#7D4E2D', wall: '#6E4226', wallDark: '#422616', trim: '#94603C' },
  3: { floorA: '#C79E74', floorB: '#B88F65', wall: '#D6AE84', wallDark: '#9E724E', trim: '#73472B' },
  4: { floorA: '#8D857B', floorB: '#7F776E', wall: '#A89F94', wallDark: '#6B635B', trim: '#5E5852' }
};

export function isShopStruct(st) {
  return Boolean(SHOP_META[st]);
}

export function canEnterStructure(world, idx) {
  if (!world || !world.struct || idx < 0 || idx >= world.struct.length) {
    return { ok: false, reason: 'Local inválido.' };
  }
  const st = world.struct[idx];
  if (st === STRUCT.HUT) {
    const lv = getHutLevel(world, idx);
    if (lv < 1) {
      return { ok: false, reason: 'A Tenda de Palha (Nv. 0) não tem interior. Melhore para Cabana de Palha!' };
    }
    return { ok: true, kind: 'house', idx, level: lv };
  }
  if (st === STRUCT.WAREHOUSE) {
    return { ok: true, kind: 'warehouse', idx };
  }
  if (SHOP_META[st]) {
    const tier = getStallTierAt(world, idx);
    if (tier < 2) {
      return { ok: false, reason: 'Evolua a casa deste ofício até Nv. 4 para abrir a Lojinha Entrável.' };
    }
    return { ok: true, kind: 'shop', idx, structType: st };
  }
  return { ok: false, reason: 'Esta estrutura não possui interior.' };
}

export function buildWarehouseShelves(world) {
  const w = world || {};
  const specs = [
    {
      id: 'wood',
      label: 'Madeira & Lenha',
      icon: '🪵',
      items: [
        { key: 'wood', name: 'Madeira', qty: Math.floor(w.wood || 0), color: '#92400E' },
        { key: 'firewood', name: 'Lenha', qty: Math.floor(w.firewood || 0), color: '#B45309' }
      ],
      cap: 40
    },
    {
      id: 'stone',
      label: 'Pedra & Minério',
      icon: '🪨',
      items: [
        { key: 'stone', name: 'Pedra', qty: Math.floor(w.stone || 0), color: '#78716C' },
        { key: 'ore', name: 'Minério', qty: Math.floor(w.ore || 0), color: '#64748B' }
      ],
      cap: 40
    },
    {
      id: 'food',
      label: 'Comida & Pão',
      icon: '🍞',
      items: [
        { key: 'food', name: 'Comida', qty: Math.floor(w.food || 0), color: '#65A30D' },
        { key: 'cookedFood', name: 'Pão', qty: Math.floor(w.cookedFood || 0), color: '#F59E0B' }
      ],
      cap: 40
    },
    {
      id: 'flora',
      label: 'Palha & Sementes',
      icon: '🌾',
      items: [
        { key: 'straw', name: 'Palha', qty: Math.floor(w.straw || 0), color: '#EAB308' },
        { key: 'seeds', name: 'Sementes', qty: Math.floor(w.seeds || 0), color: '#4D7C0F' }
      ],
      cap: 40
    },
    {
      id: 'tools',
      label: 'Ferramentas',
      icon: '⚒️',
      items: [
        { key: 'tools', name: 'Ferramentas', qty: Math.floor(w.tools || 0), color: '#94A3B8' }
      ],
      cap: 20
    }
  ];

  return specs.map((s) => {
    const total = s.items.reduce((acc, it) => acc + it.qty, 0);
    return {
      ...s,
      total,
      fillRatio: Math.max(0, Math.min(1, total / s.cap))
    };
  });
}

export function buildInteriorLayout(world, idx) {
  const check = canEnterStructure(world, idx);
  if (!check.ok) return null;

  if (check.kind === 'house') {
    const lv = check.level;
    const stage = getHouseStage(lv);
    const lot = findLotForHut(world, idx);
    const width = 5 + lv; // 6, 7, 8, 9
    const height = 5 + lv;
    const door = { x: Math.floor(width / 2), y: height - 1 };
    const spawn = { x: door.x + 0.5, y: height - 1.7 };
    const rawItems = ensureHouseFurniture(world, idx);
    const props = rawItems.map((it) => {
      if (it.kind === 'hearth') {
        return { kind: 'hearth', label: 'Fogueira Interna', x: it.x, y: it.y, w: 1, h: 1, walkable: false, isBed: false };
      }
      const spec = FURNITURE_CATALOG[it.kind];
      return {
        kind: it.kind,
        label: spec ? `${spec.icon} ${spec.name} (+${spec.comfort})` : it.kind,
        x: it.x,
        y: it.y,
        w: spec?.w || 1,
        h: spec?.h || 1,
        walkable: Boolean(spec?.walkable),
        isBed: Boolean(spec?.isBed)
      };
    });
    const comfortStats = computeHouseComfort(world, idx);
    return {
      kind: 'house',
      idx,
      level: lv,
      isPlayerHouse: lot?.job === 'player_hut',
      comfortStats,
      title: `${stage.icon} ${stage.name}`,
      subtitle: `${lot?.job === 'player_hut' ? 'Casa do Jogador' : `Moradia · Nv. ${lv}`} · 🛋️ Conforto ${comfortStats.comfort} (${comfortStats.count}/${comfortStats.maxItems})`,
      width,
      height,
      door,
      spawn,
      theme: HOUSE_THEMES[lv] || HOUSE_THEMES[1],
      props,
      shelves: []
    };
  }

  if (check.kind === 'warehouse') {
    const width = 10;
    const height = 8;
    const shelves = buildWarehouseShelves(world);
    const shelfPositions = [
      { x: 1, y: 1, w: 2, h: 1 },
      { x: 4, y: 1, w: 2, h: 1 },
      { x: 7, y: 1, w: 2, h: 1 },
      { x: 1, y: 4, w: 2, h: 1 },
      { x: 7, y: 4, w: 2, h: 1 }
    ];
    const placedShelves = shelves.map((s, i) => ({
      ...s,
      ...shelfPositions[i]
    }));
    const door = { x: 5, y: height - 1 };
    return {
      kind: 'warehouse',
      idx,
      title: '🏚️ Armazém Geral',
      subtitle: 'Estantes visuais do estoque da vila',
      width,
      height,
      door,
      spawn: { x: 5.0, y: height - 1.7 },
      theme: { floorA: '#8B7355', floorB: '#7C6549', wall: '#A89F94', wallDark: '#5E5852', trim: '#6E4226' },
      props: [
        { kind: 'table', label: 'Livro de Registros', x: 4, y: 4, w: 2, h: 1 }
      ],
      shelves: placedShelves
    };
  }

  // Lojinha Entrável (shop)
  const meta = SHOP_META[check.structType];
  const width = 8;
  const height = 7;
  const door = { x: 4, y: height - 1 };
  return {
    kind: 'shop',
    idx,
    structType: check.structType,
    title: `${meta.icon} ${meta.title}`,
    subtitle: 'Lojinha Entrável (Nv. 4)',
    width,
    height,
    door,
    spawn: { x: 4.0, y: height - 1.7 },
    theme: { floorA: '#9E7E5B', floorB: '#8F704E', wall: '#C7BDAE', wallDark: '#78716C', trim: '#6E4226' },
    props: [
      { kind: 'workbench', label: meta.benchLabel, accent: meta.accent, x: 1, y: 1, w: 2, h: 1 },
      { kind: 'counter', label: 'Balcão da Lojinha', x: 4, y: 2, w: 3, h: 1 },
      { kind: 'hearth', label: 'Braseiro', x: 6, y: 1, w: 1, h: 1 }
    ],
    shelves: []
  };
}
