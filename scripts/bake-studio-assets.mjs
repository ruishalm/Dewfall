import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PIXELART_DIR = path.resolve(process.env.PIXELART_DIR || path.join(__dirname, '..', '..', 'PixelArt'));
const PIXELART_STUDIO_DIR = path.join(PIXELART_DIR, 'src', 'studio');
const OUT_FILE = path.resolve(__dirname, '..', 'public', 'assets', 'voxels', 'dewkeeper-studio-pack.js');

const STATE_FILE = path.join(PIXELART_STUDIO_DIR, '00-modeler-01-state.js');
const CHAR_FILE = path.join(PIXELART_STUDIO_DIR, '00-modeler-04-characters.js');
const FLORA_FILE = path.join(PIXELART_STUDIO_DIR, '00-modeler-07-flora.js');

function mulberry32(seed) {
  let t = seed >>> 0;
  return function () {
    t = (t + 0x6D2B79F5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function extractBetween(source, startMarker, endMarker, label) {
  const startIdx = source.indexOf(startMarker);
  if (startIdx < 0) throw new Error(`Start marker not found for ${label}: ${startMarker}`);
  const endIdx = source.indexOf(endMarker, startIdx);
  if (endIdx < 0) throw new Error(`End marker not found for ${label}: ${endMarker}`);
  return source.slice(startIdx, endIdx);
}

function createStudioSandbox() {
  const stateSrc = fs.readFileSync(STATE_FILE, 'utf8');
  const charSrc = fs.readFileSync(CHAR_FILE, 'utf8');
  const floraSrc = fs.readFileSync(FLORA_FILE, 'utf8');

  // Extract pure palette presets, grid limits, and OKLab shading helpers from upstream 00-modeler-01-state.js
  const paletteSection = extractBetween(
    stateSrc,
    'const DEFAULT_PAL =',
    'let pal = DEFAULT_PAL.slice();',
    'palette presets'
  );
  const gridSection = extractBetween(
    stateSrc,
    'const GRID_MIN =',
    'function newVolume(',
    'grid constants & clampGrid'
  );
  const oklabSection = extractBetween(
    stateSrc,
    'function parseHexRGB(',
    'function findOrAddPalColor(',
    'OKLab & shadeHex'
  );

  const sandbox = {
    Math,
    Uint8Array,
    Array,
    Object,
    JSON,
    Map,
    Set,
    Number,
    String,
    Boolean,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    document: { getElementById: () => null },
    window: {},
    pushUndo: () => {},
    renderPalette: () => {},
    drawEdit: () => {},
    say: () => {},
    palPresetEl: null,
    kindSel: null,
    destrOptsEl: null,
    msgEl: { textContent: '', style: {} },
    handEdited: false,
    voxCache: null,
    editingKey: null,
    lastGen: null,
    charSeed: 101,
    curZ: 0,
    curColor: 2,
    editPanX: 0,
    editPanY: 0,
    N: 24,
    vol: [],
    pal: [],
    mulberry32
  };

  const ctx = vm.createContext(sandbox);

  vm.runInContext(paletteSection, ctx, { filename: `${STATE_FILE}#palettes` });
  vm.runInContext(gridSection, ctx, { filename: `${STATE_FILE}#grid` });
  vm.runInContext(oklabSection, ctx, { filename: `${STATE_FILE}#oklab` });
  vm.runInContext(
    `function initVolume(size) {
      N = clampGrid(size, GRID_HARD_MAX);
      vol = Array.from({ length: N }, () => new Uint8Array(N * N));
      curZ = 0;
      editPanX = 0;
      editPanY = 0;
      voxCache = null;
      handEdited = false;
    }`,
    ctx,
    { filename: 'initVolume.js' }
  );
  vm.runInContext(charSrc, ctx, { filename: CHAR_FILE });
  vm.runInContext(floraSrc, ctx, { filename: FLORA_FILE });

  return ctx;
}

// Measure trunkR and crownR using the exact logic from 01b-flora.js:50-65
function measureRadii(slices, size) {
  const c = (size - 1) / 2;
  let trunk2 = 0;
  let crown2 = 0;
  slices.forEach((rows, z) => {
    for (let y = 0; y < rows.length; y++) {
      const row = rows[y];
      for (let x = 0; x < row.length; x++) {
        if (row[x] === '0') continue;
        const d2 = (x - c) * (x - c) + (y - c) * (y - c);
        if (z < 4 && d2 > trunk2) trunk2 = d2;
        if (d2 > crown2) crown2 = d2;
      }
    }
  });
  return {
    trunkR: Number((Math.sqrt(trunk2) + 0.5).toFixed(4)),
    crownR: Number((Math.sqrt(crown2) + 0.5).toFixed(4))
  };
}

function cropVolumeToTightSquare(vol, N) {
  let minX = N, maxX = -1;
  let minY = N, maxY = -1;
  let minZ = N, maxZ = -1;
  let nonZeroVoxels = 0;

  for (let z = 0; z < N; z++) {
    const layer = vol[z];
    for (let y = 0; y < N; y++) {
      const rowBase = y * N;
      for (let x = 0; x < N; x++) {
        const v = layer[rowBase + x];
        if (v > 0) {
          nonZeroVoxels++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (z < minZ) minZ = z;
          if (z > maxZ) maxZ = z;
        }
      }
    }
  }

  if (nonZeroVoxels === 0 || maxZ < 0) {
    throw new Error('Generated volume has zero non-empty voxels.');
  }

  // Symmetric tight square centered around (N - 1) / 2 (works cleanly for even N)
  const halfN = N / 2;
  const halfW = Math.max(
    halfN - minX,
    maxX - halfN + 1,
    halfN - minY,
    maxY - halfN + 1
  );
  const w = Math.max(2, Math.ceil(halfW) * 2);
  const h = w;
  const x0 = Math.round(halfN - w / 2);
  const y0 = Math.round(halfN - h / 2);

  // Ground at z = 0..topUsedLayer (if minZ > 0, shift down so z = 0 is grounded)
  const zStart = minZ;
  const count = maxZ - zStart + 1;

  const slices = [];
  for (let z = zStart; z <= maxZ; z++) {
    const layer = vol[z];
    const rows = [];
    for (let dy = 0; dy < h; dy++) {
      const sy = y0 + dy;
      let rowStr = '';
      for (let dx = 0; dx < w; dx++) {
        const sx = x0 + dx;
        const v = (sx >= 0 && sx < N && sy >= 0 && sy < N) ? layer[sy * N + sx] : 0;
        rowStr += v.toString(36);
      }
      rows.push(rowStr);
    }
    slices.push(rows);
  }

  return { w, h, count, nonZeroVoxels, minZ, maxZ, minX, maxX, minY, maxY, slices };
}

const ASSETS = [
  {
    key: 'char_chibi',
    N: 24,
    kind: 'char',
    opts: {
      charType: 'chibi',
      legH: 5,
      torsoW: 6,
      headS: 7,
      partMode: 'full',
      headStyle: 'short_hair',
      hatStyle: 'none',
      torsoStyle: 'tunic',
      legsStyle: 'pants',
      backStyle: 'none',
      rhandStyle: 'none',
      lhandStyle: 'none',
      colSkin: '#F2C9A0',
      colHair: '#5B3A22',
      colShirt: '#2F6E7E',
      colPants: '#3B425E',
      colEquip: '#D99338'
    },
    seed: 101
  },
  {
    key: 'flora_seca',
    N: 64,
    kind: 'tree',
    opts: { branchCount: 4, thick: 2, curve: 2, crownType: 'none', colTrunk: '#7A6A58' },
    seed: 301
  },
  {
    key: 'flora_arbusto',
    N: 24,
    kind: 'tree',
    opts: { branchCount: 3, thick: 3, curve: 0, crownType: 'bush', colTrunk: '#5C3A28', colLeaf: '#3E8E3A' },
    seed: 401
  },
  {
    key: 'flora_arbusto_flor',
    N: 24,
    kind: 'tree',
    opts: { branchCount: 2, thick: 2, curve: 0, crownType: 'bush', colTrunk: '#5C3A28', colLeaf: '#4A9A3C', colFlower: '#F9A8D4', flowerPct: 22 },
    seed: 402
  },
  {
    key: 'flora_arbusto_frut',
    N: 24,
    kind: 'tree',
    opts: { branchCount: 2, thick: 2, curve: 0, crownType: 'bush', colTrunk: '#5C3A28', colLeaf: '#2F7D32', colFruit: '#DC2626', fruitPct: 16 },
    seed: 403
  },
  {
    key: 'flora_arbusto_seco',
    N: 18,
    kind: 'tree',
    opts: { branchCount: 4, thick: 1, curve: 2, crownType: 'none', colTrunk: '#7A6A58' },
    seed: 404
  },
  {
    key: 'flora_pinheiro_frut',
    N: 64,
    kind: 'tree',
    opts: { branchCount: 2, thick: 2, curve: 0, crownType: 'cones', colTrunk: '#5E3A22', colLeaf: '#2D6A4F', colFruit: '#F59E0B', fruitPct: 16 },
    seed: 501
  },
  // a árvore comum florida: o mesmo pinheiro, com flores claras (antes virava a cerejeira da engine)
  {
    key: 'flora_pinheiro_flor',
    N: 64,
    kind: 'tree',
    opts: { branchCount: 2, thick: 2, curve: 0, crownType: 'cones', colTrunk: '#5E3A22', colLeaf: '#2D6A4F', colFlower: '#FDF0C2', flowerPct: 14 },
    seed: 501
  },
  // As 4 espécies do vale (GDD §7.9): adulta e com fruto (a semente da mesma espécie)
  // Algaroba: copa em guarda-chuva, verde-oliva acinzentado; vagens amarelas
  {
    key: 'flora_algaroba',
    N: 64,
    kind: 'tree',
    opts: { branchCount: 3, thick: 2, curve: 3, crownType: 'dome', colTrunk: '#4A3426', colLeaf: '#7A8F45' },
    seed: 601
  },
  {
    key: 'flora_algaroba_frut',
    N: 64,
    kind: 'tree',
    opts: { branchCount: 3, thick: 2, curve: 3, crownType: 'dome', colTrunk: '#4A3426', colLeaf: '#7A8F45', colFruit: '#D9B54A', fruitPct: 20 },
    seed: 601
  },
  // Salgueiro: chorão, verde claro; amentilhos claros
  {
    key: 'flora_salgueiro',
    N: 64,
    kind: 'tree',
    opts: { branchCount: 3, thick: 2, curve: 1, crownType: 'weeping', colTrunk: '#6B5A44', colLeaf: '#8CBF5A' },
    seed: 611
  },
  {
    key: 'flora_salgueiro_frut',
    N: 64,
    kind: 'tree',
    opts: { branchCount: 3, thick: 2, curve: 1, crownType: 'weeping', colTrunk: '#6B5A44', colLeaf: '#8CBF5A', colFruit: '#EDE4A6', fruitPct: 14 },
    seed: 611
  },
  // Cipreste: um tronco só, cone alto e estreito, verde escuro; pinhas marrons
  {
    key: 'flora_cipreste',
    N: 64,
    kind: 'tree',
    opts: { branchCount: 1, thick: 2, curve: 0, crownType: 'cones', colTrunk: '#4E3624', colLeaf: '#1F4D3A' },
    seed: 621
  },
  {
    key: 'flora_cipreste_frut',
    N: 64,
    kind: 'tree',
    opts: { branchCount: 1, thick: 2, curve: 0, crownType: 'cones', colTrunk: '#4E3624', colLeaf: '#1F4D3A', colFruit: '#8B5E3C', fruitPct: 10 },
    seed: 621
  },
  // Aroeira: copa densa de esferas, tronco grosso, verde escuro; frutinhos vermelhos
  {
    key: 'flora_aroeira',
    N: 64,
    kind: 'tree',
    opts: { branchCount: 4, thick: 3, curve: 1, crownType: 'spheres', colTrunk: '#5A3A28', colLeaf: '#2E5E2A' },
    seed: 631
  },
  {
    key: 'flora_aroeira_frut',
    N: 64,
    kind: 'tree',
    opts: { branchCount: 4, thick: 3, curve: 1, crownType: 'spheres', colTrunk: '#5A3A28', colLeaf: '#2E5E2A', colFruit: '#DC2650', fruitPct: 22 },
    seed: 631
  }
];

function main() {
  const ctx = createStudioSandbox();
  const pack = {};

  console.log('Baking 7 official PixelArt Studio assets...\n');

  for (const spec of ASSETS) {
    ctx.initVolume(spec.N);
    if (spec.kind === 'char') {
      ctx.generateCharacter(spec.opts, spec.seed);
    } else {
      ctx.generateModularTree(spec.opts, spec.seed);
    }

    const palette = Array.from(ctx.pal);
    const cropped = cropVolumeToTightSquare(ctx.vol, ctx.N);
    const { w, h, count, nonZeroVoxels, slices } = cropped;
    const sheetW = w * count;

    if (!(w > 0 && count > 0 && sheetW <= 4096 && nonZeroVoxels > 0)) {
      throw new Error(
        `Assertion failed for ${spec.key}: w=${w}, h=${h}, count=${count}, sheetW=${sheetW}, nonZeroVoxels=${nonZeroVoxels}`
      );
    }
    if (palette.length > 36) {
      throw new Error(`Palette exceeds base-36 limit for ${spec.key}: ${palette.length}`);
    }

    const { trunkR, crownR } = measureRadii(slices, w);

    pack[spec.key] = {
      w,
      h,
      count,
      trunkR,
      crownR,
      palette,
      slices
    };

    console.log(
      `${spec.key.padEnd(20)} | N=${String(spec.N).padStart(2)} | w=${String(w).padStart(2)} h=${String(h).padStart(2)} count=${String(count).padStart(2)} | sheetW=${String(sheetW).padStart(4)} | trunkR=${trunkR.toFixed(2).padStart(5)} crownR=${crownR.toFixed(2).padStart(5)} | voxels=${nonZeroVoxels} (minZ=${cropped.minZ})`
    );
  }

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const output =
    `// Auto-generated by scripts/bake-studio-assets.mjs from upstream PixelArt Studio generators\n` +
    `window.__VOXEL_PACKS__ = window.__VOXEL_PACKS__ || {};\n` +
    `window.__VOXEL_PACKS__.DEWKEEPER_STUDIO = ${JSON.stringify(pack)};\n`;

  fs.writeFileSync(OUT_FILE, output, 'utf8');
  console.log(`\nWrote ${OUT_FILE} (${(Buffer.byteLength(output, 'utf8') / 1024).toFixed(1)} KB)`);
}

main();
