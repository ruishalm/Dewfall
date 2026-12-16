/**
 * Modelos voxel sprite-stacking para o Diorama de Interiores do DewKeeper.
 * Formato compatível com stampModelSlice / slice-sheet da engine: { sheet, w, h, count }.
 */

const MODEL_CACHE = new Map();

const COMMON_PAL = [
  'rgba(0,0,0,0)',
  '#1E1410',             // 1: recuo escuro / ferro muito escuro
  '#4A2B17', '#7C4B2A', '#B27848', // 2..4: madeira escura, média, clara
  '#6E675F', '#9B9388', '#CEC6B8', // 5..7: pedra sombra, média, luz
  '#9C361C', '#CE4F2B', '#F0835A', // 8..10: tecido terracota / cobertor quente
  '#F5ECD8',             // 11: creme / travesseiro / papel
  '#0D9488', '#2DD4BF',  // 12..13: turquesa (cobertor / água / vidro)
  '#F97316', '#FEF08A',  // 14..15: fogo / lanterna / ouro
  '#2E7D32', '#66BB6A',  // 16..17: folhagem verde
  '#EAB308', '#64748B',  // 18..19: palha/pão dourado, aço cinza
  '#CBD5E1', '#F472B6',  // 20..21: aço brilhante, flor/doce
  '#9A6040', '#C7895E', '#E5C6A2' // 22..24: barro/adobe sombra, médio, claro
];

function makeVol(w, h, count) {
  return Array.from({ length: count }, () => new Uint8Array(w * h));
}

function createHelper(vol, w, h, count) {
  const cx = (w - 1) * 0.5;
  const cy = (h - 1) * 0.5;
  const put = (x, y, z, c) => {
    const ix = Math.round(x), iy = Math.round(y), iz = Math.round(z);
    if (ix < 0 || ix >= w || iy < 0 || iy >= h || iz < 0 || iz >= count) return;
    vol[iz][iy * w + ix] = c;
  };
  const box = (x0, x1, y0, y1, z0, z1, cFn) => {
    const ix0 = Math.max(0, Math.round(x0)), ix1 = Math.min(w - 1, Math.round(x1));
    const iy0 = Math.max(0, Math.round(y0)), iy1 = Math.min(h - 1, Math.round(y1));
    const iz0 = Math.max(0, Math.round(z0)), iz1 = Math.min(count - 1, Math.round(z1));
    const isFn = typeof cFn === 'function';
    for (let z = iz0; z <= iz1; z++) {
      const sl = vol[z];
      for (let y = iy0; y <= iy1; y++) {
        for (let x = ix0; x <= ix1; x++) {
          const val = isFn ? cFn(x, y, z) : cFn;
          if (val > 0) sl[y * w + x] = val;
        }
      }
    }
  };
  const disc = (ox, oy, z0, z1, rOut, rIn, cFn) => {
    const ix0 = Math.max(0, Math.floor(ox - rOut)), ix1 = Math.min(w - 1, Math.ceil(ox + rOut));
    const iy0 = Math.max(0, Math.floor(oy - rOut)), iy1 = Math.min(h - 1, Math.ceil(oy + rOut));
    const iz0 = Math.max(0, Math.round(z0)), iz1 = Math.min(count - 1, Math.round(z1));
    const isFn = typeof cFn === 'function';
    for (let z = iz0; z <= iz1; z++) {
      const sl = vol[z];
      for (let y = iy0; y <= iy1; y++) {
        for (let x = ix0; x <= ix1; x++) {
          const d = Math.hypot(x - ox, y - oy);
          if (d <= rOut && d >= rIn) {
            const val = isFn ? cFn(x, y, z, d) : cFn;
            if (val > 0) sl[y * w + x] = val;
          }
        }
      }
    }
  };
  const ellip = (ox, oy, oz, rx, ry, rz, cFn) => {
    const ix0 = Math.max(0, Math.floor(ox - rx)), ix1 = Math.min(w - 1, Math.ceil(ox + rx));
    const iy0 = Math.max(0, Math.floor(oy - ry)), iy1 = Math.min(h - 1, Math.ceil(oy + ry));
    const iz0 = Math.max(0, Math.floor(oz - rz)), iz1 = Math.min(count - 1, Math.ceil(oz + rz));
    const isFn = typeof cFn === 'function';
    for (let z = iz0; z <= iz1; z++) {
      const sl = vol[z];
      for (let y = iy0; y <= iy1; y++) {
        for (let x = ix0; x <= ix1; x++) {
          const nx = (x - ox) / rx, ny = (y - oy) / ry, nz = (z - oz) / rz;
          if (nx * nx + ny * ny + nz * nz <= 1.0) {
            const val = isFn ? cFn(x, y, z, nx, ny, nz) : cFn;
            if (val > 0) sl[y * w + x] = val;
          }
        }
      }
    }
  };
  const tone3 = (mid, x, y, z, ox = cx, oy = cy, oz = 6) => {
    const l = (x - ox) * 0.45 + (y - oy) * 0.55 + (z - oz) * 0.25;
    return l > 1.2 ? mid + 1 : (l < -1.2 ? mid - 1 : mid);
  };
  return { put, box, disc, ellip, tone3, cx, cy };
}

export function buildVoxelSlices(vol, w, h, count, pal = COMMON_PAL) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return { vol, w, h, count, pal };
  }
  const sheet = document.createElement('canvas');
  sheet.width = w * count;
  sheet.height = h;
  const ctx = sheet.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const img = ctx.createImageData(sheet.width, h);
  const buf = new Uint32Array(img.data.buffer);
  const isLE = (new Uint8Array(new Uint32Array([0x11223344]).buffer))[0] === 0x44;
  const palU32 = pal.map((hex) => {
    if (!hex || hex.startsWith('rgba')) return 0;
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return isLE ? ((255 << 24) | (b << 16) | (g << 8) | r) : ((r << 24) | (g << 16) | (b << 8) | 255);
  });
  const stride = w * count;
  for (let z = 0; z < count; z++) {
    const sl = vol[z];
    const xOff = z * w;
    for (let y = 0; y < h; y++) {
      const dst = y * stride + xOff;
      const src = y * w;
      for (let x = 0; x < w; x++) {
        const v = sl[src + x];
        if (v > 0) buf[dst + x] = palU32[v] || 0;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return { sheet, w, h, count };
}

function buildBed(kind) {
  const w = 32, h = 16, count = 14;
  const vol = makeVol(w, h, count);
  const { box, ellip, tone3 } = createHelper(vol, w, h, count);
  // 4 pés de madeira encostados atrás (y = 1..12)
  for (const [lx, ly] of [[2, 1], [28, 1], [2, 11], [28, 11]]) {
    box(lx, lx + 1, ly, ly + 1, 0, 3, 2);
  }
  if (kind === 'straw_bed') {
    box(2, 29, 1, 12, 2, 4, (x, y, z) => (x <= 3 || x >= 28 || y <= 2 || y >= 11) ? 2 : 3);
    box(3, 28, 2, 11, 5, 7, (x, y, z) => ((x + y + z) % 5 === 0) ? 4 : 18);
    ellip(7, 6.5, 8.2, 3.2, 4.2, 1.5, 11);
  } else {
    const isPlush = kind === 'plush_bed';
    const topC = isPlush ? 9 : 12;
    const hiC = isPlush ? 10 : 13;
    const darkC = isPlush ? 8 : 12;
    box(2, 29, 1, 12, 3, 5, (x, y, z) => tone3(3, x, y, z, 15.5, 6.5, 4));
    // Cabeceira alta + peseira baixa
    box(2, 3, 1, 12, 4, isPlush ? 13 : 11, (x, y, z) => (z >= (isPlush ? 12 : 10) ? 4 : 2));
    box(28, 29, 1, 12, 4, 8, 2);
    // Colchão branco + cobertor colorido dobrado
    box(4, 11, 2, 11, 6, 8, 11);
    box(10, 27, 2, 11, 6, 8, (x, y, z) => (x === 10 || x === 11) ? 11 : ((z === 8 && x + y > 23) ? hiC : (y >= 10 ? darkC : topC)));
    // Travesseiros fofos
    ellip(6.5, 4.5, 9.0, 2.2, 2.0, 1.3, 11);
    if (isPlush) ellip(6.5, 8.8, 9.0, 2.2, 2.0, 1.3, 11);
  }
  return buildVoxelSlices(vol, w, h, count);
}

function buildBasicFurniture(kind) {
  if (kind === 'straw_bed' || kind === 'wood_bed' || kind === 'plush_bed') return buildBed(kind);

  if (kind === 'stool') {
    const w = 16, h = 16, count = 10;
    const vol = makeVol(w, h, count);
    const { box, disc, tone3 } = createHelper(vol, w, h, count);
    for (const [lx, ly] of [[4, 4], [10, 4], [4, 10], [10, 10]]) box(lx, lx + 1, ly, ly + 1, 0, 5, 2);
    box(5, 10, 5, 10, 3, 3, 2);
    disc(7.5, 7.5, 6, 7, 4.5, 0, (x, y, z) => (z === 7 ? tone3(3, x, y, z, 7.5, 7.5, 6) + 1 : 3));
    return buildVoxelSlices(vol, w, h, count);
  }

  if (kind === 'table' || kind === 'table_wide') {
    const w = kind === 'table_wide' ? 32 : 16, h = 16, count = 14;
    const vol = makeVol(w, h, count);
    const { put, box, tone3 } = createHelper(vol, w, h, count);
    const xR = w - 3;
    for (const [lx, ly] of [[2, 2], [xR - 1, 2], [2, 12], [xR - 1, 12]]) {
      box(lx, lx + 1, ly, ly + 1, 0, 8, 2);
    }
    box(1, w - 2, 1, 14, 9, 10, (x, y, z) => (z === 10 ? tone3(3, x, y, z, w * 0.5, 7.5, 9) : 2));
    if (kind === 'table_wide') {
      // Livro de registros aberto + tinteiro + vela
      box(9, 16, 5, 10, 11, 11, 11);
      box(12, 13, 5, 10, 11, 11, 2);
      box(21, 22, 6, 8, 11, 12, 14);
      put(21, 7, 13, 15);
    } else {
      // Bule/caneca e prato em cima da mesinha
      box(5, 8, 6, 9, 11, 11, 11);
      box(10, 11, 6, 7, 11, 13, 9);
      put(11, 6, 13, 10);
    }
    return buildVoxelSlices(vol, w, h, count);
  }

  if (kind === 'armchair') {
    const w = 16, h = 16, count = 16;
    const vol = makeVol(w, h, count);
    const { box, tone3 } = createHelper(vol, w, h, count);
    for (const [lx, ly] of [[3, 1], [11, 1], [3, 9], [11, 9]]) box(lx, lx + 1, ly, ly + 1, 0, 3, 2);
    box(3, 12, 1, 10, 3, 6, (x, y, z) => tone3(9, x, y, z, 7.5, 5.5, 5));
    box(3, 12, 1, 3, 7, 14, (x, y, z) => (y === 1 || z === 14) ? 2 : tone3(9, x, y, z, 7.5, 2, 10));
    box(2, 4, 2, 10, 5, 10, 8);
    box(11, 13, 2, 10, 5, 10, 9);
    box(5, 10, 4, 9, 7, 7, 10);
    return buildVoxelSlices(vol, w, h, count);
  }

  if (kind === 'rug') {
    const w = 32, h = 16, count = 2;
    const vol = makeVol(w, h, count);
    const { put } = createHelper(vol, w, h, count);
    for (let y = 1; y <= 14; y++) {
      for (let x = 2; x <= 29; x++) {
        const edge = x === 2 || x === 29 || y === 1 || y === 14;
        const innerBorder = x === 5 || x === 26 || y === 3 || y === 12;
        const diamond = Math.abs(x - 15.5) + Math.abs(y - 7.5) * 1.4 < 4.5;
        put(x, y, 0, edge ? 18 : (innerBorder ? 11 : (diamond ? 12 : 9)));
      }
    }
    for (let y = 2; y <= 13; y += 2) {
      put(1, y, 0, 11);
      put(30, y, 0, 11);
    }
    return buildVoxelSlices(vol, w, h, count);
  }

  if (kind === 'plant_pot') {
    const w = 16, h = 16, count = 18;
    const vol = makeVol(w, h, count);
    const { disc, ellip, put, tone3 } = createHelper(vol, w, h, count);
    for (let z = 0; z <= 6; z++) {
      const r = z <= 1 ? 2.8 : (z >= 5 ? 4.0 : 3.2 + (z - 1) * 0.22);
      disc(7.5, 7.5, z, z, r, 0, (x, y) => tone3(9, x, y, z, 7.5, 7.5, 3));
    }
    disc(7.5, 7.5, 6, 6, 3.1, 0, 2);
    ellip(7.5, 7.5, 10.5, 4.4, 4.4, 4.2, (x, y, z) => ((x + y + z) > 19 ? 17 : 16));
    ellip(6.5, 8.5, 14.2, 2.5, 2.5, 2.2, 17);
    put(8, 8, 16, 21);
    put(9, 8, 16, 15);
    return buildVoxelSlices(vol, w, h, count);
  }

  if (kind === 'lantern') {
    const w = 16, h = 16, count = 16;
    const vol = makeVol(w, h, count);
    const { box, disc, put } = createHelper(vol, w, h, count);
    disc(7.5, 7.5, 0, 1, 3.2, 0, 5);
    box(7, 8, 7, 8, 2, 14, 2);
    box(8, 11, 7, 8, 13, 14, 2);
    put(11, 8, 12, 1);
    box(10, 12, 7, 9, 9, 11, (x, y, z) => (x === 11 && y === 8) ? (z === 10 ? 15 : 14) : 1);
    put(11, 8, 10, 15);
    put(11, 8, 9, 14);
    box(10, 12, 7, 9, 8, 8, 1);
    return buildVoxelSlices(vol, w, h, count);
  }

  if (kind === 'chest') {
    const w = 16, h = 16, count = 12;
    const vol = makeVol(w, h, count);
    const { box, put, tone3 } = createHelper(vol, w, h, count);
    box(2, 13, 2, 9, 0, 7, (x, y, z) => {
      if (x === 4 || x === 11 || z === 0) return 1;
      return tone3(3, x, y, z, 7.5, 5.5, 4);
    });
    box(3, 12, 3, 8, 8, 9, (x, y, z) => (x === 4 || x === 11) ? 1 : tone3(3, x, y, z, 7.5, 5.5, 8));
    box(7, 8, 9, 9, 5, 7, 15); // fechadura dourada frente +y
    put(7, 9, 4, 18);
    return buildVoxelSlices(vol, w, h, count);
  }

  if (kind === 'bookshelf') {
    const w = 32, h = 16, count = 24;
    const vol = makeVol(w, h, count);
    const { box, ellip, tone3 } = createHelper(vol, w, h, count);
    box(2, 29, 1, 10, 0, 21, (x, y, z) => {
      const frame = x <= 3 || x >= 28 || y <= 2 || z <= 1 || z === 7 || z === 14 || z >= 20;
      if (frame) return tone3(3, x, y, z, 15.5, 5.5, 10);
      return 0;
    });
    // 3 fileiras de livrinhos coloridos
    const bookCols = [9, 12, 18, 16, 10, 21, 13];
    for (const sz of [2, 8, 15]) {
      for (let bx = 5, k = 0; bx <= 25; bx += 2, k++) {
        const bh = 3 + ((k + sz) % 2);
        const col = bookCols[(k * 3 + sz) % bookCols.length];
        box(bx, bx + 1, 4, 9, sz, sz + bh, col);
      }
    }
    // Vasinho no topo da estante
    box(22, 25, 4, 7, 21, 22, 9);
    ellip(23.5, 5.5, 23.0, 2.2, 2.0, 1.3, 17);
    return buildVoxelSlices(vol, w, h, count);
  }

  if (kind === 'craft_dune_rug' || kind === 'craft_valley_rug' || kind === 'craft_star_rug') {
    const w = 32, h = 16, count = 2;
    const vol = makeVol(w, h, count);
    const { put } = createHelper(vol, w, h, count);
    for (let y = 1; y <= 14; y++) {
      for (let x = 2; x <= 29; x++) {
        const outer = x === 2 || x === 29 || y === 1 || y === 14;
        const inner = x === 4 || x === 27 || y === 3 || y === 12;
        const dx = Math.abs(x - 15.5);
        const dy = Math.abs(y - 7.5);
        const manh = dx + dy * 1.4;
        let col = 11;
        if (kind === 'craft_dune_rug') {
          const zig = ((x + y) % 4 === 0) || ((x - y + 16) % 4 === 0);
          col = outer ? 8 : (inner ? 18 : (manh < 3.6 ? (manh < 1.8 ? 15 : 9) : (zig ? 10 : 24)));
        } else if (kind === 'craft_valley_rug') {
          const leaf = (dx < 2.2 && dy < 4.5) || (dy < 1.6 && dx < 7.5);
          col = outer ? 16 : (inner ? 11 : (manh < 3.2 ? 18 : (leaf ? 17 : 12)));
        } else {
          const star = (dx < 1.2 && dy < 5.0) || (dy < 1.0 && dx < 6.0) || (Math.abs(dx - dy * 1.3) < 1.1 && dx < 4.2);
          const cornerStar = (x === 6 || x === 25) && (y === 4 || y === 11);
          col = outer ? 19 : (inner ? 12 : (star ? (manh < 1.8 ? 15 : 18) : (cornerStar ? 15 : 1)));
        }
        put(x, y, 0, col);
      }
    }
    for (let y = 2; y <= 13; y += 2) {
      put(1, y, 0, kind === 'craft_star_rug' ? 13 : 11);
      put(30, y, 0, kind === 'craft_star_rug' ? 13 : 11);
    }
    return buildVoxelSlices(vol, w, h, count);
  }

  if (kind === 'craft_glazed_amphora') {
    const w = 16, h = 16, count = 18;
    const vol = makeVol(w, h, count);
    const { disc, box, put, tone3 } = createHelper(vol, w, h, count);
    disc(7.5, 7.5, 0, 1, 3.2, 0, 2);
    const profile = [
      2.0, 2.2, 2.8, 3.6, 4.1, 4.2, 4.1, 3.6, 2.9, 2.1, 1.8, 1.9, 2.5, 2.8, 2.6
    ];
    for (let i = 0; i < profile.length; i++) {
      const z = 2 + i;
      const r = profile[i];
      const rIn = z >= 15 ? 1.5 : 0;
      disc(7.5, 7.5, z, z, r, rIn, (x, y) => {
        if (z === 8 || z === 14) return 18;
        if (z === 15 && (x + y) % 2 === 0) return 15;
        return tone3(12, x, y, z, 7.5, 7.5, 8) >= 13 ? 13 : 12;
      });
    }
    disc(7.5, 7.5, 16, 16, 1.4, 0, 1);
    // Twin curved gold handles
    for (const hx of [3, 12]) {
      box(hx, hx, 7, 8, 9, 13, 18);
      put(hx === 3 ? 4 : 11, 7, 13, 15);
      put(hx === 3 ? 4 : 11, 8, 9, 15);
    }
    return buildVoxelSlices(vol, w, h, count);
  }

  if (kind === 'craft_amber_lamp') {
    const w = 16, h = 16, count = 16;
    const vol = makeVol(w, h, count);
    const { disc, box, ellip, put } = createHelper(vol, w, h, count);
    disc(7.5, 7.5, 0, 1, 3.6, 0, 18);
    disc(7.5, 7.5, 2, 4, 1.4, 0, 15);
    disc(7.5, 7.5, 5, 5, 3.2, 0, 1);
    // Glowing amber lantern core
    ellip(7.5, 7.5, 8.5, 2.3, 2.3, 2.8, (x, y, z) => {
      const d = Math.hypot(x - 7.5, y - 7.5, z - 8.5);
      return d < 1.6 ? 15 : 14;
    });
    // Filigree corner posts & rings
    for (const [px, py] of [[5, 5], [10, 5], [5, 10], [10, 10]]) {
      box(px, px, py, py, 5, 12, 18);
    }
    disc(7.5, 7.5, 12, 13, 3.0, 0, (x, y, z) => (z === 13 ? 18 : 1));
    disc(7.5, 7.5, 14, 14, 1.6, 0, 18);
    put(7, 7, 15, 15);
    put(8, 8, 15, 15);
    return buildVoxelSlices(vol, w, h, count);
  }

  if (kind === 'craft_oasis_divan') {
    const w = 32, h = 16, count = 14;
    const vol = makeVol(w, h, count);
    const { box, ellip, put, tone3 } = createHelper(vol, w, h, count);
    for (const [lx, ly] of [[2, 2], [28, 2], [2, 12], [28, 12]]) {
      box(lx, lx + 1, ly, ly + 1, 0, 2, 2);
    }
    // Carved wood base, backrest & armrests
    box(2, 29, 2, 13, 3, 4, (x, y, z) => tone3(3, x, y, z, 15.5, 7.5, 3));
    box(2, 29, 2, 3, 5, 11, (x, y, z) => (z === 11 ? 18 : tone3(3, x, y, z, 15.5, 2.5, 8)));
    box(2, 4, 3, 13, 5, 9, (x, y, z) => (z === 9 ? 18 : 2));
    box(27, 29, 3, 13, 5, 9, (x, y, z) => (z === 9 ? 18 : 2));
    // Lush turquoise cushions with gold/terracotta trim
    box(5, 26, 4, 12, 5, 7, (x, y, z) => {
      if (z === 7 && y === 12) return 18;
      if (z === 7 && (Math.abs(x - 15.5) + Math.abs(y - 8) < 2.6)) return 9;
      return z === 7 ? 13 : 12;
    });
    // Bolster pillows at both ends
    ellip(6.8, 7.5, 8.2, 2.0, 2.8, 1.4, (x, y, z) => z >= 9 ? 11 : 10);
    ellip(24.2, 7.5, 8.2, 2.0, 2.8, 1.4, (x, y, z) => z >= 9 ? 11 : 10);
    put(15, 3, 12, 15);
    put(16, 3, 12, 15);
    return buildVoxelSlices(vol, w, h, count);
  }

  if (
    kind === 'paint_oasis_dawn' ||
    kind === 'paint_golden_harvest' ||
    kind === 'paint_desert_stars' ||
    kind === 'paint_green_valley'
  ) {
    const w = 16, h = 16, count = 18;
    const vol = makeVol(w, h, count);
    const { box, put, tone3 } = createHelper(vol, w, h, count);
    // Easel rear legs & center strut
    box(3, 4, 5, 6, 0, 5, 2);
    box(11, 12, 5, 6, 0, 5, 2);
    box(7, 8, 3, 4, 0, 14, 2);
    box(7, 8, 4, 7, 12, 13, 3);
    // Front display ledge
    box(2, 13, 7, 10, 4, 5, 3);
    // Carved wooden frame (y=7..9, z=5..16)
    box(2, 13, 7, 9, 5, 16, (x, y, z) => {
      const isBorder = x <= 3 || x >= 12 || z <= 6 || z >= 15;
      if (!isBorder) return y <= 8 ? 2 : 0;
      const isCorner = (x <= 3 || x >= 12) && (z <= 6 || z >= 15);
      if (isCorner && y === 9) return 18;
      return tone3(3, x, y, z, 7.5, 8, 10);
    });
    // Miniature painted canvas on front face (x=4..11, y=9, z=7..14)
    for (let z = 7; z <= 14; z++) {
      for (let x = 4; x <= 11; x++) {
        let pxCol = 11;
        if (kind === 'paint_oasis_dawn') {
          if (z >= 12) pxCol = (x >= 7 && x <= 8 && z <= 13) ? 15 : 10;
          else if (z >= 10) pxCol = (x === 7 || x === 8) ? 15 : 14;
          else if (z >= 8) pxCol = (x >= 5 && x <= 9) ? 12 : 24;
          else pxCol = (x >= 6 && x <= 8) ? 13 : 23;
          if (x === 10 && z >= 9 && z <= 12) pxCol = 2;
          if ((x === 9 || x === 10 || x === 11) && (z === 13 || z === 12)) pxCol = z === 13 ? 17 : 16;
        } else if (kind === 'paint_golden_harvest') {
          if (z >= 12) pxCol = (x === 5 && z === 13) ? 11 : 13;
          else if (z >= 10) pxCol = (x >= 9 && x <= 10) ? 9 : 18;
          else if (z >= 8) pxCol = (x >= 9 && x <= 10) ? 23 : ((x + z) % 2 === 0 ? 15 : 18);
          else pxCol = (x <= 5) ? 16 : 24;
        } else if (kind === 'paint_desert_stars') {
          if (z >= 10) {
            pxCol = 1;
            if ((x === 5 && z === 13) || (x === 6 && z === 14) || (x === 6 && z === 12)) pxCol = 15;
            if ((x === 9 && z === 13) || (x === 10 && z === 11) || (x === 4 && z === 11)) pxCol = 11;
          } else if (z >= 8) {
            pxCol = x >= 7 ? 19 : 22;
          } else {
            pxCol = (x >= 6 && x <= 8) ? 12 : 23;
          }
        } else {
          // paint_green_valley
          if (z >= 12) pxCol = (x === 10 && z === 13) ? 15 : 13;
          else if (z >= 10) pxCol = (x <= 7) ? 17 : 16;
          else if (z >= 8) pxCol = (x >= 6 && x <= 8) ? 13 : 16;
          else pxCol = (x === 5 || x === 9) ? 21 : ((x >= 6 && x <= 7) ? 12 : 17);
        }
        put(x, 9, z, pxCol);
      }
    }
    return buildVoxelSlices(vol, w, h, count);
  }

  return null;
}

function buildHearthFrame(tier, frame) {
  const f = frame ? 1 : 0;
  if (tier === 2) {
    // Nv.3 Adobe: Braseiro / fogareiro esculpido em barro adobe com grelha e panela
    const w = 16, h = 16, count = 18;
    const vol = makeVol(w, h, count);
    const { box, put, ellip, tone3 } = createHelper(vol, w, h, count);
    box(1, 14, 1, 13, 0, 1, (x, y, z) => (x === 1 || x === 14 || y === 13) ? 5 : 22);
    // Anel/ferradura de barro adobe aberto para frente (+y)
    box(2, 13, 1, 11, 2, 7, (x, y, z) => {
      const inner = x >= 5 && x <= 10 && y >= 5 && y <= 11;
      if (inner) return 0;
      if (z === 7 && y >= 4) return 9;
      return y <= 3 ? 23 : tone3(23, x, y, z, 7.5, 6, 4);
    });
    // Capuz/anteparo traseiro de adobe
    box(3, 12, 1, 3, 6, 14, (x, y, z) => z >= 13 ? 24 : tone3(23, x, y, z, 7.5, 2, 10));
    box(4, 11, 1, 2, 15, 16, 22);
    // Cama de brasas + grelha de ferro + panelinha de ferro
    box(5, 10, 5, 10, 2, 3, (x, y) => ((x + y + f) % 2 === 0) ? 15 : 14);
    box(4, 11, 6, 6, 7, 7, 1);
    box(4, 11, 9, 9, 7, 7, 1);
    ellip(5.8, 7.5, 9.2, 2.0, 2.0, 1.8, (x, y, z) => z >= 10 ? 19 : 1);
    put(5, 8, 11, 11);
    // Chama estruturada 2 frames
    box(8, 10, 6, 9, 4, 8, 14);
    box(8 + f, 9 + f, 7, 8, 8, 11, 15);
    put(9, 7 + f, 12, 14);
    put(9, 8, 13 + f, 15);
    return buildVoxelSlices(vol, w, h, count);
  }

  if (tier >= 3) {
    // Nv.4 Pedra: Lareira completa de pedra encostada na parede + manto + chaminé
    const w = 16, h = 16, count = 30;
    const vol = makeVol(w, h, count);
    const { box, put, ellip, tone3 } = createHelper(vol, w, h, count);
    // Laje da lareira
    box(0, 15, 0, 12, 0, 1, (x, y, z) => (z === 1 && y >= 9) ? 7 : tone3(6, x, y, z, 7.5, 6, 1));
    // Laterais e fundo em pedra + fornalha escura
    box(1, 14, 0, 8, 2, 12, (x, y, z) => {
      const opening = x >= 4 && x <= 11 && y >= 3 && z >= 2 && z <= 9;
      if (opening) return 0;
      if (y <= 2) return tone3(5, x, y, z, 7.5, 1, 6);
      return tone3(6, x, y, z, 7.5, 5, 7);
    });
    box(3, 12, 2, 3, 2, 10, 1);
    // Lenha e fogo interno animado
    box(5, 10, 4, 7, 2, 3, 2);
    box(5, 10, 4, 7, 4, 6, (x, y, z) => ((x + z + f) % 2 === 0) ? 15 : 14);
    box(6 + f, 8 + f, 5, 6, 7, 9, 15);
    put(7, 5, 9 + f, 14);
    // Manto de madeira esculpido
    box(0, 15, 0, 10, 13, 14, (x, y, z) => (z === 14 && y >= 7) ? 4 : 3);
    // Velinha e vasinho decorativo sobre o manto
    box(2, 3, 5, 6, 15, 17, 11);
    put(3, 6, 18, 15);
    box(11, 12, 5, 6, 15, 16, 12);
    ellip(11.5, 5.5, 17.2, 1.5, 1.5, 1.2, 17);
    // Chaminé cônica rente à parede traseira
    for (let z = 15; z <= 29; z++) {
      const shrink = z >= 21 ? Math.min(2, Math.floor((z - 19) / 4)) : 0;
      const x0 = 3 + shrink, x1 = 12 - shrink;
      const y1 = Math.max(4, 6 - shrink);
      box(x0, x1, 0, y1, z, z, (x, y) => ((x + y + z) % 7 === 0) ? 5 : tone3(6, x, y, z, 7.5, 3, z));
    }
    return buildVoxelSlices(vol, w, h, count);
  }

  // Nv.1-2: Fogueira interna rústica em anel de pedras
  const w = 16, h = 16, count = 14;
  const vol = makeVol(w, h, count);
  const { disc, box, put, tone3 } = createHelper(vol, w, h, count);
  disc(7.5, 7.5, 0, 2, 6.0, 3.6, (x, y, z) => tone3(6, x, y, z, 7.5, 7.5, 1));
  disc(7.5, 7.5, 0, 0, 5.5, 0, 1);
  // Toras cruzadas
  box(4, 11, 7, 8, 1, 2, 2);
  box(7, 8, 4, 11, 1, 3, 3);
  // Chama animada
  box(6, 9, 6, 9, 3, 5, 14);
  box(6 + f, 8 + f, 7, 8, 6, 8, 15);
  put(7 + f, 8, 9, 15);
  put(7, 7, 10 + f, 14);
  return buildVoxelSlices(vol, w, h, count);
}

function buildWallTorch(frame) {
  const f = frame ? 1 : 0;
  const w = 12, h = 12, count = 14;
  const vol = makeVol(w, h, count);
  const { box, put } = createHelper(vol, w, h, count);
  // Placa de ferro na parede (y = 0..1) + suporte inclinado
  box(4, 7, 0, 1, 2, 7, 1);
  box(5, 6, 1, 4, 4, 5, 19);
  // Cabo de madeira + anel de ferro
  box(5, 6, 3, 5, 2, 7, (x, y, z) => z >= 7 ? 19 : (z <= 3 ? 2 : 3));
  // Chama 2 frames
  box(4, 7, 3, 5, 8, 10, 14);
  box(5, 6, 4, 5, 9, 12, 15);
  put(5 + f, 4, 12 + f, 14);
  put(5, 4, 13, 15);
  return buildVoxelSlices(vol, w, h, count);
}

function buildStoragePallet(cargo = 'empty', fillBucket = 3) {
  const w = 32, h = 16, count = 20;
  const vol = makeVol(w, h, count);
  const { put, box, disc, ellip, tone3 } = createHelper(vol, w, h, count);
  // Base de palete em madeira: 3 vigas + ripas com frestas
  for (const rx of [2, 15, 27]) {
    box(rx, rx + 2, 1, 14, 0, 0, 2);
  }
  for (let py = 1; py <= 13; py += 3) {
    box(1, 30, py, py + 1, 1, 1, (x, y, z) => tone3(3, x, y, z, 15.5, 7.5, 1));
  }
  const qty = cargo === 'empty' ? 0 : Math.max(0, Math.min(4, fillBucket | 0));
  if (qty <= 0) return buildVoxelSlices(vol, w, h, count);

  const tiers = qty === 1 ? 1 : (qty <= 2 ? 2 : 3);

  if (cargo === 'wood') {
    const logRowsByTier = [
      [2, 6, 10],
      [3, 7, 11],
      [5, 9],
    ];
    for (let t = 0; t < tiers; t++) {
      const z0 = 2 + t * 5;
      const x0 = 2 + t;
      const x1 = 29 - t;
      for (const ly of logRowsByTier[t]) {
        box(x0, x1, ly, ly + 3, z0, z0 + 4, (x, y, z) => {
          const edgeY = y === ly || y === ly + 3;
          const edgeZ = z === z0 || z === z0 + 4;
          if (edgeY && edgeZ) return 0;
          if (x === x0 || x === x1) return (y === ly + 1 || y === ly + 2) && z === z0 + 2 ? 3 : 4;
          if (z >= z0 + 3) return 4;
          return y === ly ? 2 : 3;
        });
      }
    }
  } else if (cargo === 'stone') {
    const drawStoneBlock = (x0, x1, y0, y1, z0, z1, baseColor, hasNugget) => {
      box(x0, x1, y0, y1, z0, z1, (x, y, z) => {
        if (x === x0 || y === y0) return baseColor - 1;
        if (z === z1) return baseColor + 1;
        return tone3(baseColor, x, y, z, (x0 + x1) * 0.5, (y0 + y1) * 0.5, z0 + 2);
      });
      if (hasNugget) {
        box(x1 - 3, x1 - 1, y0 + 1, y0 + 3, z1 - 1, z1 + 1, (x, _y, z) => (z > z1 && x === x1 - 2) ? 15 : 20);
      }
    };
    // Tier 1: blocos base de arenito/granito
    drawStoneBlock(3, 14, 2, 7, 2, 6, 23, true);
    drawStoneBlock(16, 28, 2, 8, 2, 6, 6, false);
    drawStoneBlock(4, 15, 8, 13, 2, 6, 6, false);
    drawStoneBlock(17, 27, 9, 13, 2, 6, 23, true);
    // Tier 2: blocos superiores deslocados + pepitas de minério
    if (tiers >= 2) {
      drawStoneBlock(5, 16, 3, 9, 7, 11, 6, true);
      drawStoneBlock(17, 26, 4, 11, 7, 11, 23, false);
      box(8, 11, 10, 12, 7, 10, (_x, _y, z) => z >= 9 ? 15 : 19);
    }
    // Tier 3: bloco de coroamento + veio dourado brilhante
    if (tiers >= 3) {
      drawStoneBlock(10, 22, 4, 10, 12, 16, 6, true);
      ellip(15.5, 7, 16.5, 2.2, 1.8, 1.2, (_x, _y, z) => z >= 17 ? 15 : 19);
    }
  } else if (cargo === 'food' || cargo === 'crates') {
    const isFood = cargo === 'food';
    const drawCrate = (x0, x1, y0, y1, z0, z1, topping) => {
      box(x0, x1, y0, y1, z0, z1, (x, y, z) => {
        const border = x === x0 || x === x1 || y === y0 || y === y1 || z === z0;
        if (border) return 2;
        if (z === z1) return isFood ? 3 : 4;
        return 3;
      });
      if (isFood && topping) {
        const mx = (x0 + x1) * 0.5, my = (y0 + y1) * 0.5;
        if (topping === 'bread') {
          ellip(mx - 1.5, my, z1 + 0.8, 2.2, 1.6, 1.2, 18);
          ellip(mx + 1.8, my, z1 + 0.8, 2.0, 1.5, 1.1, 4);
        } else if (topping === 'berries') {
          ellip(mx - 1.5, my - 1, z1 + 0.7, 1.8, 1.5, 1.2, 9);
          ellip(mx + 1.5, my + 0.8, z1 + 0.7, 1.8, 1.5, 1.2, 21);
          put(mx, my, z1 + 2, 17);
        } else {
          ellip(mx - 1.5, my, z1 + 0.8, 1.8, 1.6, 1.2, 17);
          ellip(mx + 1.5, my, z1 + 0.8, 1.8, 1.6, 1.2, 14);
        }
      }
    };
    // Tier 1
    drawCrate(3, 14, 2, 13, 2, 6, 'bread');
    if (isFood) {
      // Barril de mantimentos + cesta colorida
      for (let z = 2; z <= 7; z++) {
        const r = (z === 4 || z === 5) ? 4.8 : 4.2;
        disc(22.5, 7.5, z, z, r, 0, (_x, _y) => (z === 3 || z === 6) ? 1 : (z === 7 ? 18 : 3));
      }
      ellip(22.5, 7.5, 8.0, 2.5, 2.2, 1.2, (x, y) => (x + y) % 2 === 0 ? 9 : 17);
    } else {
      drawCrate(17, 28, 2, 13, 2, 6, null);
    }
    // Tier 2
    if (tiers >= 2) {
      drawCrate(4, 15, 3, 12, 7, 11, 'berries');
      drawCrate(17, 27, 3, 11, 7, 11, 'fruit');
    }
    // Tier 3
    if (tiers >= 3) {
      drawCrate(10, 21, 4, 11, 12, 16, 'bread');
      if (isFood) ellip(15.5, 7.5, 17.5, 2.0, 1.6, 1.1, 9);
    }
  } else if (cargo === 'tools') {
    const drawToolCrate = (x0, x1, y0, y1, z0, z1) => {
      box(x0, x1, y0, y1, z0, z1, (x, y, z) => (x === x0 || x === x1 || y === y0 || y === y1 || z === z0) ? 2 : (z === z1 ? 0 : 3));
      box(x0 + 2, x1 - 2, y0 + 2, y1 - 2, z0 + 1, z1 - 1, 1);
    };
    // Tier 1: caixas de ferramentas + cabos e lâminas de ferro (19, 20)
    drawToolCrate(3, 14, 2, 13, 2, 6);
    box(5, 12, 5, 6, 6, 8, 3);
    box(10, 13, 4, 7, 7, 9, 20);
    drawToolCrate(17, 28, 2, 13, 2, 6);
    box(19, 26, 7, 8, 6, 8, 4);
    box(18, 20, 5, 10, 7, 9, 19);
    // Tier 2
    if (tiers >= 2) {
      drawToolCrate(6, 17, 3, 12, 7, 11);
      box(8, 15, 6, 7, 11, 13, 2);
      box(13, 16, 5, 9, 12, 14, 20);
      box(19, 26, 4, 11, 7, 11, (x, y, z) => (x === 19 || x === 26 || y === 4 || y === 11) ? 19 : 3);
    }
    // Tier 3
    if (tiers >= 3) {
      box(10, 21, 4, 11, 12, 16, (x, y, z) => (x === 10 || x === 21 || z === 16) ? 19 : 2);
      box(12, 19, 7, 8, 17, 18, 20);
      box(14, 17, 5, 10, 17, 17, 19);
    }
  } else {
    // 'straw' / 'flora' / 'sacks'
    const isSacks = cargo === 'sacks';
    const isFlora = cargo === 'flora';
    if (isSacks) {
      const sackSpots = [
        [[8, 5, 4.2], [22, 5, 4.2], [11, 10, 4.2], [23, 10, 4.2]],
        [[10, 7, 9.2], [21, 7, 9.2]],
        [[15.5, 7.5, 14.5]],
      ];
      for (let t = 0; t < tiers; t++) {
        for (const [sx, sy, sz] of sackSpots[t]) {
          ellip(sx, sy, sz, 4.5, 3.6, 2.8, (_x, _y, z) => z >= sz + 1.5 ? 24 : 11);
          box(sx - 1, sx + 1, sy - 1, sy + 1, Math.round(sz + 2), Math.round(sz + 3), 18);
          put(sx, sy, Math.round(sz + 3.5), 2);
        }
      }
    } else {
      // Fardos de feno dourado / flora com amarração
      const drawBale = (x0, x1, y0, y1, z0, z1) => {
        box(x0, x1, y0, y1, z0, z1, (x, y, z) => {
          if (x === x0 + 2 || x === x1 - 2) return 2; // barbante/amarração
          if (z === z1 && (x + y) % 3 === 0) return 15;
          return (x + y + z) % 4 === 0 ? 4 : 18;
        });
      };
      drawBale(3, 14, 2, 12, 2, 6);
      drawBale(17, 28, 2, 12, 2, 6);
      if (tiers >= 2) {
        drawBale(5, 16, 3, 11, 7, 11);
        drawBale(17, 27, 4, 12, 7, 11);
      }
      if (tiers >= 3) {
        drawBale(9, 22, 4, 11, 12, 16);
        if (isFlora) {
          ellip(15.5, 7.5, 17, 2.5, 2.0, 1.4, 17);
          put(15, 7, 18, 21);
        }
      }
    }
  }
  return buildVoxelSlices(vol, w, h, count);
}

function buildStorageRack(fillBucket = 3) {
  const w = 32, h = 16, count = 24;
  const vol = makeVol(w, h, count);
  const { box, ellip, tone3 } = createHelper(vol, w, h, count);
  box(2, 29, 1, 10, 0, 22, (x, y, z) => {
    const post = (x <= 3 || x >= 28) && (y <= 2 || y >= 9);
    const bar = (x <= 3 || x >= 28) && (z === 7 || z === 15);
    const shelf = (y >= 1 && y <= 10) && (z <= 1 || z === 8 || z === 16 || z >= 21);
    return (post || bar || shelf) ? tone3(3, x, y, z, 15.5, 5.5, 11) : 0;
  });
  const qty = Math.max(0, Math.min(4, fillBucket | 0));
  const spots = [[5, 2], [17, 2], [5, 9], [17, 9]];
  for (let i = 0; i < qty; i++) {
    const [sx, sz] = spots[i];
    box(sx, sx + 9, 3, 9, sz, sz + 4, (x, y, z) => (x === sx || x === sx + 9 || y === 3 || y === 9) ? 2 : 4);
    if (i % 2 === 1) ellip(sx + 5, 6, sz + 5, 2.8, 2.2, 1.5, 11);
  }
  return buildVoxelSlices(vol, w, h, count);
}

function buildWorkbench(prof) {
  const w = 32, h = 16, count = 24;
  const vol = makeVol(w, h, count);
  const { put, box, disc, ellip, tone3 } = createHelper(vol, w, h, count);
  box(1, 30, 1, 12, 0, 0, 5);

  if (prof === 'smith') {
    // Forja acesa à esquerda + bigorna no cepo à direita
    box(2, 13, 1, 11, 1, 8, (x, y, z) => tone3(6, x, y, z, 7.5, 6, 4));
    box(5, 10, 8, 11, 4, 7, (_x, y, z) => (z === 4 || y < 11) ? 15 : 14);
    box(4, 11, 2, 8, 9, 22, (x, y, z) => (z >= 20 ? 1 : tone3(6, x, y, z, 7.5, 5, 15)));
    box(19, 24, 4, 9, 1, 4, 2);
    box(20, 23, 5, 8, 5, 6, 1);
    box(17, 26, 4, 9, 7, 9, (_x, _y, z) => (z === 9 ? 20 : 19));
  } else if (prof === 'oven') {
    // Forno abobadado de barro à esquerda + mesa com pães à direita
    box(2, 14, 1, 12, 1, 4, 6);
    for (let z = 5; z <= 16; z++) {
      const r = Math.max(1.8, 5.5 - Math.max(0, z - 8) * 0.55);
      disc(8, 6.5, z, z, r, 0, (x, y) => tone3(9, x, y, z, 8, 6.5, 10));
    }
    disc(8, 6.5, 17, 22, 1.8, 0.8, 8);
    box(6, 10, 9, 12, 5, 8, (_x, y, z) => (z === 5 || y < 12) ? 15 : 14);
    box(18, 29, 3, 11, 1, 7, (x, y, z) => (z === 7 ? 4 : 3));
    ellip(21, 7, 8.8, 1.8, 1.4, 1.3, 18);
    ellip(26, 7, 8.8, 1.8, 1.4, 1.3, 18);
  } else if (prof === 'kiln') {
    // Caieira de tijolinho à esquerda + pilha de carvão & lenha à direita
    for (let z = 1; z <= 17; z++) {
      const r = z <= 4 ? 6.0 : Math.max(1.8, 6.0 - Math.pow((z - 4) / 13, 1.3) * 4.2);
      disc(9, 7, z, z, r, 0, (x, y) => tone3(9, x, y, z, 9, 7, 9));
    }
    disc(9, 7, 18, 23, 2.0, 0.8, 8);
    box(7, 10, 10, 13, 1, 5, (_x, y, z) => (z <= 2 || y < 13) ? 15 : 14);
    ellip(23, 8, 3, 3.8, 3.2, 2.8, 1);
    box(20, 28, 2, 5, 1, 4, 3);
  } else if (prof === 'mason') {
    // Bancada robusta + bloco de mármore esculpido + ferramentas
    box(3, 18, 2, 11, 1, 7, (x, y, z) => (z === 7 ? 4 : tone3(3, x, y, z, 10, 6.5, 4)));
    box(6, 15, 4, 9, 8, 14, (x, y, z) => (z >= 13 ? 11 : tone3(6, x, y, z, 10, 6.5, 11)));
    box(21, 28, 3, 10, 1, 4, 7);
    box(22, 27, 4, 9, 5, 9, 11);
  } else {
    // carpenter: cavalete de marcenaria com tábua e serra metálica + pilha de tábuas
    box(3, 20, 3, 10, 1, 7, (x, y, z) => (z >= 6 ? 4 : tone3(3, x, y, z, 11, 6.5, 4)));
    box(5, 18, 5, 8, 8, 8, 18);
    box(15, 19, 9, 10, 8, 9, 20);
    box(22, 29, 2, 11, 1, 6, (_x, _y, z) => (z % 2 === 0 ? 18 : 4));
  }
  return buildVoxelSlices(vol, w, h, count);
}

function buildShopItem(kind) {
  if (kind === 'shop_counter' || kind === 'counter') {
    const w = 32, h = 16, count = 14;
    const vol = makeVol(w, h, count);
    const { box, ellip, tone3 } = createHelper(vol, w, h, count);
    box(2, 29, 3, 12, 0, 8, (x, y, z) => (x === 2 || x === 29 || y === 12) ? 2 : tone3(3, x, y, z, 15.5, 7.5, 4));
    box(1, 30, 2, 13, 9, 10, (x, y, z) => (z === 10 ? 4 : 3));
    box(6, 12, 5, 10, 11, 11, 11); // livro caixa
    ellip(22, 7.5, 11.8, 2.2, 2.0, 1.4, 15); // balança / moeda
    return buildVoxelSlices(vol, w, h, count);
  }
  if (kind === 'display_crate') {
    const w = 16, h = 16, count = 12;
    const vol = makeVol(w, h, count);
    const { box, ellip } = createHelper(vol, w, h, count);
    box(2, 13, 2, 13, 0, 6, (x, y, z) => (x === 2 || x === 13 || y === 2 || y === 13 || z === 0) ? 2 : 4);
    ellip(6, 6, 7.5, 1.8, 1.8, 1.5, 9);
    ellip(10, 8, 7.5, 1.8, 1.8, 1.5, 18);
    ellip(7, 10, 8.2, 1.6, 1.6, 1.5, 17);
    return buildVoxelSlices(vol, w, h, count);
  }
  if (kind === 'storage_barrel') {
    const w = 16, h = 16, count = 14;
    const vol = makeVol(w, h, count);
    const { disc, tone3 } = createHelper(vol, w, h, count);
    for (let z = 0; z < count; z++) {
      const bulge = Math.sin((z / (count - 1)) * Math.PI) * 1.1;
      const r = 3.8 + bulge;
      const rIn = z === count - 1 ? 3.2 : 0;
      disc(7.5, 7.5, z, z, r, rIn, (x, y) => (z === 3 || z === 10) ? 1 : tone3(3, x, y, z, 7.5, 7.5, 7));
    }
    return buildVoxelSlices(vol, w, h, count);
  }
  if (kind === 'weapon_rack') {
    const w = 32, h = 16, count = 22;
    const vol = makeVol(w, h, count);
    const { box, put } = createHelper(vol, w, h, count);
    box(2, 29, 2, 7, 0, 2, 2);
    box(3, 4, 4, 5, 2, 19, 3);
    box(27, 28, 4, 5, 2, 19, 3);
    box(3, 28, 4, 5, 17, 18, 2);
    box(3, 28, 4, 5, 8, 9, 2);
    for (const sx of [7, 13, 19, 24]) {
      box(sx, sx + 1, 5, 6, 4, 15, 20);
      box(sx - 1, sx + 2, 5, 6, 15, 16, 15);
      box(sx, sx + 1, 5, 6, 17, 19, 2);
      put(sx, 5, 3, 20);
    }
    return buildVoxelSlices(vol, w, h, count);
  }
  if (kind === 'pastry_shelf') {
    const w = 32, h = 16, count = 22;
    const vol = makeVol(w, h, count);
    const { box, ellip, tone3 } = createHelper(vol, w, h, count);
    box(2, 29, 1, 10, 0, 20, (x, y, z) => {
      const frame = x <= 3 || x >= 28 || y <= 2 || z <= 1 || z === 7 || z === 14 || z >= 19;
      return frame ? tone3(3, x, y, z, 15.5, 5.5, 10) : 0;
    });
    for (const sz of [3, 9, 15]) {
      for (const lx of [8, 15, 22]) {
        ellip(lx, 6.5, sz + 1.2, 2.2, 1.8, 1.5, sz === 15 ? 21 : 18);
      }
    }
    return buildVoxelSlices(vol, w, h, count);
  }
  if (kind === 'coal_sacks') {
    const w = 16, h = 16, count = 14;
    const vol = makeVol(w, h, count);
    const { ellip, box } = createHelper(vol, w, h, count);
    ellip(5.5, 7.5, 4.0, 3.2, 3.0, 4.2, (_x, _y, z) => (z >= 7 ? 1 : 5));
    ellip(10.5, 9.0, 3.4, 2.8, 2.8, 3.6, (_x, _y, z) => (z >= 6 ? 1 : 5));
    box(11, 12, 4, 5, 0, 12, 3);
    box(10, 13, 4, 5, 0, 2, 19);
    return buildVoxelSlices(vol, w, h, count);
  }
  if (kind === 'marble_pillar') {
    const w = 16, h = 16, count = 22;
    const vol = makeVol(w, h, count);
    const { box, disc } = createHelper(vol, w, h, count);
    box(3, 12, 3, 12, 0, 3, 6);
    box(4, 11, 4, 11, 4, 5, 11);
    disc(7.5, 7.5, 6, 17, 2.8, 0, (x, y) => ((Math.round(x) + Math.round(y)) % 2 === 0 ? 11 : 7));
    box(4, 11, 4, 11, 18, 20, 11);
    return buildVoxelSlices(vol, w, h, count);
  }
  if (kind === 'plank_rack') {
    const w = 32, h = 16, count = 18;
    const vol = makeVol(w, h, count);
    const { box } = createHelper(vol, w, h, count);
    box(3, 5, 2, 9, 0, 16, 2);
    box(26, 28, 2, 9, 0, 16, 2);
    for (const pz of [2, 7, 12]) {
      box(2, 29, 3, 8, pz, pz + 2, (_x, _y, z) => (z === pz + 2 ? 18 : 4));
    }
    return buildVoxelSlices(vol, w, h, count);
  }
  if (kind === 'hay_bale_int') {
    const w = 16, h = 16, count = 12;
    const vol = makeVol(w, h, count);
    const { box } = createHelper(vol, w, h, count);
    box(2, 13, 3, 12, 0, 8, (x, y, z) => ((x === 5 || x === 10) && (z === 0 || z === 8 || y === 3 || y === 12)) ? 3 : ((z + x) % 3 === 0 ? 4 : 18));
    return buildVoxelSlices(vol, w, h, count);
  }
  return null;
}

function buildDeskLedger() {
  const w = 32, h = 16, count = 16;
  const vol = makeVol(w, h, count);
  const { put, box, disc, tone3 } = createHelper(vol, w, h, count);
  // Pernas laterais em carvalho escuro + painel traseiro + frente de gaveta
  box(2, 5, 2, 13, 0, 8, (x, y, z) => (x === 2 || y === 2) ? 2 : tone3(3, x, y, z, 3.5, 7.5, 4));
  box(26, 29, 2, 13, 0, 8, (x, y, z) => (x === 29 || y === 2) ? 2 : tone3(3, x, y, z, 27.5, 7.5, 4));
  box(5, 26, 2, 3, 2, 8, 2);
  box(6, 25, 11, 13, 6, 8, (x, _y, z) => (z === 7 && (x === 10 || x === 21)) ? 18 : 3);
  // Tampo em carvalho rico + guarnição traseira
  box(1, 30, 1, 14, 9, 10, (x, y, z) => (z === 10 ? tone3(3, x, y, z, 15.5, 7.5, 9) : 2));
  box(2, 29, 1, 2, 11, 12, (_x, _y, z) => (z === 12 ? 4 : 2));
  // Livro-razão aberto em creme (11) com lombada dourada (18)
  box(7, 17, 5, 11, 11, 11, 18);
  box(8, 11, 5, 10, 12, 12, 11);
  box(13, 16, 5, 10, 12, 12, 11);
  box(12, 12, 5, 11, 11, 12, 18);
  put(9, 7, 12, 1);
  put(14, 8, 12, 1);
  // Tinteiro escuro (1) + pena de escrever (11)
  box(19, 21, 7, 9, 11, 12, 1);
  put(20, 8, 13, 11);
  put(21, 7, 14, 11);
  put(22, 6, 15, 11);
  // Lanterna / castiçal de latão (15, 14)
  disc(25.5, 5.5, 11, 11, 2.0, 0, 18);
  box(25, 26, 5, 6, 12, 13, 15);
  put(25, 5, 14, 14);
  put(26, 6, 14, 15);
  put(25, 6, 15, 15);
  return buildVoxelSlices(vol, w, h, count);
}

function buildWarehouseShelf(shelfId, fillBucket) {
  const w = 32, h = 16, count = 24;
  const vol = makeVol(w, h, count);
  const { put, box, disc, ellip, tone3 } = createHelper(vol, w, h, count);
  box(2, 29, 1, 10, 0, 21, (x, y, z) => {
    const frame = x <= 3 || x >= 28 || y <= 1 || z <= 1 || z === 8 || z === 15 || z >= 20;
    return frame ? tone3(3, x, y, z, 15.5, 5.5, 10) : 0;
  });

  const slots = Math.max(0, Math.min(4, fillBucket | 0));
  const shelfZs = [2, 2, 9, 9];
  const shelfXs = [5, 17, 5, 17];
  for (let s = 0; s < slots; s++) {
    const sx = shelfXs[s], sz = shelfZs[s];
    if (shelfId === 'wood') {
      box(sx, sx + 9, 3, 8, sz, sz + 4, (x, y, z) => {
        if (x === sx || x === sx + 9) return (y % 2 === 0) ? 4 : 3;
        return z % 2 === 0 ? 3 : (y % 3 === 0 ? 2 : 4);
      });
    } else if (shelfId === 'stone') {
      box(sx, sx + 8, 3, 8, sz, sz + 4, (x, _y, z) => (x > sx + 5 && z >= sz + 2) ? 19 : (z === sz + 4 ? 7 : 6));
      put(sx + 7, 5, sz + 5, 15);
    } else if (shelfId === 'charcoal') {
      if (s < 2) {
        // Sacos escuros de carvão (1, 5) nos slots inferiores
        ellip(sx + 2.5, 6, sz + 2.2, 2.5, 2.4, 2.2, (_x, _y, z) => z >= sz + 3 ? 5 : 1);
        ellip(sx + 6.8, 6, sz + 2.0, 2.4, 2.3, 2.0, (_x, _y, z) => z >= sz + 3 ? 5 : 1);
      } else {
        // Jarras de barro creme/cinzento (23, 6) nos slots superiores
        disc(sx + 2.5, 6, sz, sz + 4, 2.1, 0, (_x, _y, z) => z === sz + 4 ? 6 : 23);
        disc(sx + 7.0, 6, sz, sz + 4, 1.9, 0, (_x, _y, z) => z >= sz + 3 ? 6 : 23);
      }
    } else if (shelfId === 'food') {
      box(sx, sx + 9, 3, 8, sz, sz + 1, 2);
      ellip(sx + 2.8, 5.8, sz + 2.8, 2.3, 2.0, 1.7, 18);
      ellip(sx + 6.8, 6.0, sz + 2.8, 2.1, 2.0, 1.7, s % 2 === 0 ? 9 : 17);
      put(sx + 5, 5, sz + 4, 11);
    } else if (shelfId === 'seeds' || shelfId === 'flora') {
      // Feixes de feno dourado (18) + potes coloridos de sementes (11, 16, 9, 15)
      box(sx, sx + 4, 3, 8, sz, sz + 3, (x, _y, z) => (x === sx + 2 ? 2 : (z === sz + 3 ? 15 : 18)));
      disc(sx + 7.2, 6, sz, sz + 2, 2.0, 0, s % 2 === 0 ? 9 : 11);
      ellip(sx + 7.2, 6, sz + 3.2, 1.6, 1.5, 1.2, 16);
      put(sx + 7, 6, sz + 4, 15);
    } else {
      // 'tools' e fallback
      box(sx, sx + 9, 3, 8, sz, sz + 1, 2);
      box(sx + 1, sx + 2, 5, 6, sz + 1, sz + 5, 3);
      box(sx, sx + 5, 5, 6, sz + 4, sz + 5, 20);
      box(sx + 6, sx + 9, 4, 7, sz + 1, sz + 4, 19);
    }
  }
  return buildVoxelSlices(vol, w, h, count);
}

export function getInteriorPropModel(prop, animFrame = 0) {
  if (!prop) return null;
  const f = animFrame ? 1 : 0;
  let key = prop.kind;
  let palletBucket = 0;
  if (prop.kind === 'workbench') {
    key = 'workbench_' + (prop.prof || 'smith');
  } else if (prop.kind === 'hearth') {
    const tier = prop.hearthTier || 1;
    key = `hearth_t${tier}_${f}`;
  } else if (prop.kind === 'wall_torch') {
    key = `wall_torch_${f}`;
  } else if (prop.kind === 'storage_pallet') {
    palletBucket = prop.tier !== undefined
      ? Math.max(0, Math.min(3, prop.tier | 0))
      : Math.max(0, Math.min(4, Math.round((prop.fillRatio ?? 0.75) * 4)));
    key = `storage_pallet_${prop.cargo || 'empty'}_${palletBucket}`;
  } else if (prop.kind === 'storage_rack') {
    const bucket = Math.max(0, Math.min(4, Math.round((prop.fillRatio ?? 0.75) * 4)));
    key = `storage_rack_${bucket}`;
  } else if (prop.kind === 'table' && (prop.w || 1) >= 2) {
    key = 'table_wide';
  }
  if (MODEL_CACHE.has(key)) return MODEL_CACHE.get(key);

  let built = null;
  if (prop.kind === 'workbench') built = buildWorkbench(prop.prof || 'smith');
  else if (prop.kind === 'hearth') built = buildHearthFrame(prop.hearthTier || 1, f);
  else if (prop.kind === 'wall_torch') built = buildWallTorch(f);
  else if (prop.kind === 'storage_pallet') built = buildStoragePallet(prop.cargo || 'empty', palletBucket);
  else if (prop.kind === 'storage_rack') {
    const bucket = Math.max(0, Math.min(4, Math.round((prop.fillRatio ?? 0.75) * 4)));
    built = buildStorageRack(bucket);
  } else if (prop.kind === 'desk_ledger') built = buildDeskLedger();
  else if (prop.kind === 'table' && (prop.w || 1) >= 2) built = buildBasicFurniture('table_wide');
  else built = buildBasicFurniture(prop.kind) || buildShopItem(prop.kind);

  if (built) MODEL_CACHE.set(key, built);
  return built;
}

export function getWarehouseShelfModel(shelfId, fillRatio = 0) {
  const bucket = Math.max(0, Math.min(4, Math.round((fillRatio || 0) * 4)));
  const key = `wh_shelf_${shelfId}_${bucket}`;
  if (MODEL_CACHE.has(key)) return MODEL_CACHE.get(key);
  const built = buildWarehouseShelf(shelfId, bucket);
  if (built) MODEL_CACHE.set(key, built);
  return built;
}

export function getFallbackChibiModel() {
  const key = '__fallback_chibi__';
  if (MODEL_CACHE.has(key)) return MODEL_CACHE.get(key);
  const w = 16, h = 16, count = 22;
  const buildPose = (pose) => {
    const vol = makeVol(w, h, count);
    const { put, box, tone3, cx, cy } = createHelper(vol, w, h, count);
    const lDy = pose === -1 ? 2 : (pose === 1 ? -1 : 0);
    const rDy = pose === 1 ? 2 : (pose === -1 ? -1 : 0);
    box(5, 6, 6 + lDy, 9 + lDy, pose === -1 ? 1 : 0, 2 + (pose === -1 ? 1 : 0), 2);
    box(9, 10, 6 + rDy, 9 + rDy, pose === 1 ? 1 : 0, 2 + (pose === 1 ? 1 : 0), 2);
    box(5, 6, 6 + Math.sign(lDy), 8 + Math.sign(lDy), 3, 4, 12);
    box(9, 10, 6 + Math.sign(rDy), 8 + Math.sign(rDy), 3, 4, 12);
    box(4, 11, 5, 10, 5, 10, (x, y, z) => z === 6 ? ((y >= 9 && Math.abs(x - cx) <= 1) ? 18 : 2) : 12);
    const lArm = pose === 1 ? 1 : (pose === -1 ? -1 : 0);
    box(3, 4, 7 + lArm, 8 + lArm, 6, 9, (_x, _y, z) => z >= 8 ? 12 : 11);
    box(11, 12, 7 - lArm, 8 - lArm, 6, 9, (_x, _y, z) => z >= 8 ? 12 : 11);
    for (let z = 11; z <= 17; z++) {
      const dz = (z - 14) / 3.4;
      for (let y = 3; y <= 12; y++) {
        const dy = (y - cy) / 3.9;
        for (let x = 3; x <= 12; x++) {
          const dx = (x - cx) / 4.2;
          if (dx * dx + dy * dy + dz * dz <= 1.02) {
            vol[z][y * w + x] = (y === 11 && (x === 6 || x === 9) && (z === 13 || z === 14)) ? 1 : tone3(11, x, y, z, cx, cy, 14);
          }
        }
      }
    }
    put(6, 12, 13, 1); put(6, 12, 14, 1);
    put(9, 12, 13, 1); put(9, 12, 14, 1);
    box(2, 13, 2, 13, 17, 17, (x, y) => Math.hypot(x - cx, y - cy) <= 5.8 ? 18 : 0);
    box(4, 11, 4, 11, 18, 20, (x, y, z) => Math.hypot(x - cx, y - cy) <= (z === 20 ? 2.8 : 3.9) ? (z === 18 ? 8 : 18) : 0);
    return buildVoxelSlices(vol, w, h, count);
  };
  const idle = buildPose(0);
  idle.walkFrames = [idle, buildPose(-1), buildPose(1)];
  MODEL_CACHE.set(key, idle);
  return idle;
}
