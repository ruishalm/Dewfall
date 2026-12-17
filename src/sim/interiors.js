import { STRUCT } from './world.js';
import { getHouseStage, getHutLevel, getStallTierAt, findLotForHut } from './house-upgrades.js';
import {
  ALL_FURNITURE_CATALOG,
  ensureHouseFurniture,
  ensureShopFurniture,
  computeHouseComfort
} from './furniture.js';

const SHOP_META = {
  [STRUCT.SMITH]: {
    key: 'smith',
    title: 'Ferraria & Oficina',
    icon: '⚒️',
    benchLabel: 'Bigorna & Forja',
    accent: '#CE4F2B',
    theme: {
      floorStyle: 'stone',
      floorA: '#7D746B',
      floorB: '#6E665E',
      wall: '#948B81',
      wallDark: '#59534E',
      wallStyle: 'smooth_stone',
      wallRoughness: 0.15,
      trim: '#4B2B17',
      baseboard: '#4A4540',
      roofAccent: '#CE4F2B'
    }
  },
  [STRUCT.OVEN]: {
    key: 'oven',
    title: 'Padaria & Forno',
    icon: '🍞',
    benchLabel: 'Forno de Pão',
    accent: '#DC8620',
    theme: {
      floorStyle: 'adobe',
      floorA: '#C8A377',
      floorB: '#B89267',
      wall: '#E5D3B6',
      wallDark: '#B39B7D',
      wallStyle: 'adobe',
      wallRoughness: 0.35,
      trim: '#6E4226',
      baseboard: '#785032',
      roofAccent: '#DC8620'
    }
  },
  [STRUCT.KILN]: {
    key: 'kiln',
    title: 'Oficina Carvoeira',
    icon: '⚫',
    benchLabel: 'Caieira Fechada',
    accent: '#964734',
    theme: {
      floorStyle: 'stone',
      floorA: '#6E635B',
      floorB: '#5E544D',
      wall: '#964734',
      wallDark: '#6A3022',
      wallStyle: 'smooth_stone',
      wallRoughness: 0.15,
      trim: '#472815',
      baseboard: '#3F3A36',
      roofAccent: '#8A3E2E'
    }
  },
  [STRUCT.MASON_STALL]: {
    key: 'mason',
    title: 'Oficina de Cantaria',
    icon: '🧱',
    benchLabel: 'Bancada de Cantaria',
    accent: '#486A8C',
    theme: {
      floorStyle: 'stone',
      floorA: '#A9A39A',
      floorB: '#989289',
      wall: '#D2CCC2',
      wallDark: '#878178',
      wallStyle: 'smooth_stone',
      wallRoughness: 0,
      trim: '#3D5773',
      baseboard: '#6B655E',
      roofAccent: '#486A8C'
    }
  },
  [STRUCT.CARPENTER_STALL]: {
    key: 'carpenter',
    title: 'Marcenaria',
    icon: '🪚',
    benchLabel: 'Cavalete & Serra',
    accent: '#317D49',
    theme: {
      floorStyle: 'plank',
      floorA: '#B5804D',
      floorB: '#9F6D3F',
      wall: '#CC8E63',
      wallDark: '#8E5A38',
      wallStyle: 'barn_wood',
      wallRoughness: 0.45,
      trim: '#4F2E1A',
      baseboard: '#593319',
      roofAccent: '#317D49'
    }
  }
};

const HOUSE_THEMES = {
  1: { floorStyle: 'straw', floorA: '#B89764', floorB: '#A88754', wall: '#B8914E', wallDark: '#826330', wallStyle: 'rustic_straw', wallRoughness: 1.0, trim: '#7A4E2E', baseboard: '#5C4424' },
  2: { floorStyle: 'straw', floorA: '#B58B52', floorB: '#A17943', wall: '#C29A52', wallDark: '#8A6932', wallStyle: 'rustic_straw', wallRoughness: 1.0, trim: '#54321B', baseboard: '#4A2B16' },
  3: { floorStyle: 'adobe', floorA: '#C79E74', floorB: '#B88F65', wall: '#E5D3B6', wallDark: '#B39B7D', wallStyle: 'adobe', wallRoughness: 0.9, trim: '#73472B', baseboard: '#8C6242' },
  4: { floorStyle: 'stone', floorA: '#9D9489', floorB: '#8C847A', wall: '#C9C1B6', wallDark: '#7C746B', wallStyle: 'smooth_stone', wallRoughness: 0, trim: '#4A3626', baseboard: '#5E5852' }
};

export const PALLET_CATEGORIES = ['wood', 'stone', 'food', 'straw', 'tools'];

export const PALLET_CATEGORY_META = {
  wood: { key: 'wood', label: 'Madeira & Lenha', icon: '🪵', cargo: 'wood' },
  stone: { key: 'stone', label: 'Pedra & Minério', icon: '🪨', cargo: 'stone' },
  food: { key: 'food', label: 'Provisões & Pão', icon: '🍞', cargo: 'food' },
  straw: { key: 'straw', label: 'Palha & Fenos', icon: '🌾', cargo: 'flora' },
  tools: { key: 'tools', label: 'Caixotes & Ferramentas', icon: '⚒️', cargo: 'crates' }
};

export function getAvailableStock(world, key) {
  return Math.max(0, Math.floor((world?.[key] || 0) - (world?.resourceReserves?.[key] || 0)));
}

export function setResourceReserve(world, key, amount) {
  if (!world || !key) return 0;
  world.resourceReserves = world.resourceReserves || {};
  const next = Math.max(0, Math.floor(Number(amount) || 0));
  world.resourceReserves[key] = next;
  return next;
}

export function setResourcePriority(world, key) {
  if (!world) return null;
  world.resourcePriority = (world.resourcePriority === key ? null : (key || null));
  return world.resourcePriority;
}

export function setWarehousePalletCategory(world, slotIdx, category) {
  if (!world) return { ok: false };
  if (!Array.isArray(world.warehousePallets) || world.warehousePallets.length !== 2) {
    world.warehousePallets = ['wood', 'stone'];
  }
  if ((slotIdx !== 0 && slotIdx !== 1) || !PALLET_CATEGORIES.includes(category)) {
    return { ok: false };
  }
  world.warehousePallets[slotIdx] = category;
  return { ok: true, pallets: world.warehousePallets };
}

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
  const makeItem = (key, name, color) => ({
    key,
    name,
    qty: Math.floor(w[key] || 0),
    reserve: Math.floor(w.resourceReserves?.[key] || 0),
    priority: w.resourcePriority === key,
    color
  });

  const specs = [
    {
      id: 'wood',
      label: 'Madeira & Lenha',
      icon: '🪵',
      items: [
        makeItem('wood', 'Madeira', '#92400E'),
        makeItem('firewood', 'Lenha', '#B45309')
      ],
      cap: 40
    },
    {
      id: 'stone',
      label: 'Pedra & Minério',
      icon: '🪨',
      items: [
        makeItem('stone', 'Pedra', '#78716C'),
        makeItem('ore', 'Minério', '#64748B')
      ],
      cap: 40
    },
    {
      id: 'charcoal',
      label: 'Carvoaria & Cinza',
      icon: '⚫',
      items: [
        makeItem('charcoal', 'Carvão', '#334155')
      ],
      cap: 25
    },
    {
      id: 'food',
      label: 'Despensa & Padaria',
      icon: '🍞',
      items: [
        makeItem('food', 'Comida', '#65A30D'),
        makeItem('cookedFood', 'Pão', '#F59E0B')
      ],
      cap: 40
    },
    {
      id: 'seeds',
      label: 'Sementes & Palha',
      icon: '🌾',
      items: [
        makeItem('straw', 'Palha', '#EAB308'),
        makeItem('seeds', 'Sementes', '#4D7C0F')
      ],
      cap: 40
    },
    {
      id: 'tools',
      label: 'Rack de Ferramentas',
      icon: '⚒️',
      items: [
        makeItem('tools', 'Ferramentas', '#94A3B8')
      ],
      cap: 20
    }
  ];

  return specs.map((s) => {
    const total = s.items.reduce((acc, it) => acc + it.qty, 0);
    return {
      ...s,
      stationId: s.id,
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
    const hearthTier = lv >= 4 ? 3 : (lv === 3 ? 2 : 1);
    const hearthLabel = hearthTier === 3 ? '🪵 Lareira de Pedra' : (hearthTier === 2 ? '🏺 Braseiro de Adobe' : '🔥 Fogueira Interna');
    const props = rawItems.map((it) => {
      if (it.kind === 'hearth') {
        return { kind: 'hearth', hearthTier, label: hearthLabel, x: it.x, y: it.y, w: 1, h: 1, walkable: false, isBed: false };
      }
      const spec = ALL_FURNITURE_CATALOG[it.kind];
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
    const winX0 = Math.max(1.4, Math.floor(width * 0.5) - 0.5);
    const torches = [
      { wall: 'north', pos: Math.max(1.15, winX0 - 0.45), z: 1.38 },
      { wall: 'west', pos: Math.min(height - 1.8, 3.2), z: 1.38 }
    ];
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
      torches,
      shelves: []
    };
  }

  if (check.kind === 'warehouse') {
    const width = 16;
    const height = 11;
    const shelves = buildWarehouseShelves(world);
    const shelfPositions = [
      { x: 1, y: 1, w: 2, h: 1 },
      { x: 4, y: 1, w: 2, h: 1 },
      { x: 7, y: 1, w: 2, h: 1 },
      { x: 10, y: 1, w: 2, h: 1 },
      { x: 13, y: 1, w: 2, h: 1 },
      { x: 1, y: 5, w: 2, h: 1 }
    ];
    const placedShelves = shelves.map((s, i) => ({
      ...s,
      ...shelfPositions[i]
    }));
    const rackAFill = Math.max(0, Math.min(1, ((world?.wood || 0) + (world?.stone || 0) + (world?.ore || 0)) / 60));
    const rackBFill = Math.max(0, Math.min(1, ((world?.food || 0) + (world?.straw || 0) + (world?.charcoal || 0)) / 60));
    const pallets = Array.isArray(world?.warehousePallets) && world.warehousePallets.length === 2
      ? world.warehousePallets
      : ['wood', 'stone'];
    const configurablePallets = [0, 1].map((slot) => {
      const cat = PALLET_CATEGORY_META[pallets[slot]] || PALLET_CATEGORY_META.wood;
      const qty = Math.floor(world?.[cat.key] || 0);
      const tier = qty >= 30 ? 3 : (qty >= 15 ? 2 : (qty > 0 ? 1 : 0));
      const fillRatio = Math.max(0, Math.min(1, qty / 35));
      return {
        kind: 'storage_pallet',
        palletSlot: slot,
        stationId: 'pallet_' + slot,
        palletCategory: cat.key,
        cargo: cat.cargo,
        stockKey: cat.key,
        qty,
        tier,
        label: `${cat.icon} Palete #${slot + 1} (${cat.label})`,
        x: slot === 0 ? 4 : 10,
        y: 6,
        w: 3,
        h: 1,
        fillRatio,
        fixed: true
      };
    });
    const door = { x: 8, y: height - 1 };
    return {
      kind: 'warehouse',
      profKey: 'warehouse',
      idx,
      title: '🪵 Armazém Celeiro',
      subtitle: 'Estantes vivas, paletes e cargas do estoque da vila',
      width,
      height,
      door,
      spawn: { x: 8.0, y: height - 1.8 },
      theme: {
        floorStyle: 'barn',
        floorA: '#9E6E46',
        floorB: '#8B5D38',
        wall: '#A84431',
        wallDark: '#7E3022',
        wallStyle: 'barn_wood',
        wallRoughness: 0.55,
        trim: '#472815',
        baseboard: '#5B554E',
        roofAccent: '#4F5E6E'
      },
      props: [
        { kind: 'storage_rack', label: '📦 Estante de Carga A', x: 0, y: 3, w: 1, h: 2, rot: -Math.PI / 2, fillRatio: rackAFill, fixed: true },
        { kind: 'storage_rack', label: '📦 Estante de Carga B', x: 0, y: 6, w: 1, h: 2, rot: -Math.PI / 2, fillRatio: rackBFill, fixed: true },
        ...configurablePallets,
        { kind: 'desk_ledger', stationId: 'ledger', label: '📖 Mesa do Zelador & Estoque', x: 13, y: 8, w: 2, h: 1, fixed: true },
        { kind: 'hay_bale_int', label: '🌾 Fardo de Feno', x: 0, y: 9, w: 1, h: 1, fixed: true },
        { kind: 'hay_bale_int', label: '🌾 Fardo de Feno', x: 15, y: 9, w: 1, h: 1, fixed: true },
        { kind: 'storage_barrel', label: '🛢️ Barris de Carga', x: 15, y: 2, w: 1, h: 1, fixed: true },
        { kind: 'storage_barrel', label: '🛢️ Barris de Reserva', x: 15, y: 3, w: 1, h: 1, fixed: true }
      ],
      torches: [
        { wall: 'north', pos: 3.5, z: 1.42 },
        { wall: 'north', pos: 12.5, z: 1.42 },
        { wall: 'west', pos: 2.3, z: 1.42 },
        { wall: 'west', pos: 8.5, z: 1.42 }
      ],
      shelves: placedShelves
    };
  }

  // Lojinha Entrável (shop)
  const meta = SHOP_META[check.structType];
  const width = 8;
  const height = 7;
  const door = { x: 4, y: height - 1 };
  const fixedProps = [
    { kind: 'workbench', prof: meta.key, label: meta.benchLabel, accent: meta.accent, x: 0, y: 1, w: 2, h: 1, fixed: true }
  ];
  const customShopItems = ensureShopFurniture(world, idx, meta.key).map((it) => {
    const spec = ALL_FURNITURE_CATALOG[it.kind];
    return {
      kind: it.kind,
      label: spec ? `${spec.icon} ${spec.name}` : it.kind,
      x: it.x,
      y: it.y,
      w: spec?.w || 1,
      h: spec?.h || 1,
      walkable: Boolean(spec?.walkable)
    };
  });
  return {
    kind: 'shop',
    profKey: meta.key,
    idx,
    structType: check.structType,
    title: `${meta.icon} ${meta.title}`,
    subtitle: 'Oficina & Lojinha Entrável (Nv. 4)',
    width,
    height,
    door,
    spawn: { x: 4.0, y: height - 1.7 },
    theme: meta.theme,
    props: [...fixedProps, ...customShopItems],
    torches: [
      { wall: 'north', pos: 2.75, z: 1.38 },
      { wall: 'west', pos: 3.0, z: 1.38 }
    ],
    shelves: []
  };
}
