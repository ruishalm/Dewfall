/**
 * Gerador de retratos pixel-art isométricos 3D (em cache) direto dos voxels das 5 espécies.
 * Garante que a "foto" no Álbum seja idêntica ao sprite do aldeão.
 */

const portraitCache = new Map();

function hexToRgb(hex) {
  const h = (hex || '#D6AE84').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function fillBox(vox, x0, x1, y0, y1, z0, z1, col) {
  for (let z = z0; z <= z1; z++) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        vox.set(`${x},${y},${z}`, { x, y, z, col });
      }
    }
  }
}

export function buildChibiVoxels(appearance) {
  const app = appearance || {};
  const species = app.species || 'human';
  const skin = hexToRgb(app.skin || '#E5B28A');
  const hair = hexToRgb(app.hairColor || '#5A3825');
  const outfit = hexToRgb(app.outfitColor || '#0F766E');
  const accent = hexToRgb(app.accent || '#E2BC68');
  const hairStyle = app.hairStyle || 'short';
  const vox = new Map();
  const put = (x, y, z, col) => vox.set(`${x},${y},${z}`, { x, y, z, col });

  // Botas (z=0..1) e pernas/túnica (z=2..10)
  fillBox(vox, 6, 7, 7, 10, 0, 1, [70, 42, 26]);
  fillBox(vox, 10, 11, 7, 10, 0, 1, [70, 42, 26]);
  fillBox(vox, 6, 11, 7, 10, 2, 10, outfit);
  fillBox(vox, 5, 12, 7, 10, 6, 10, outfit);
  fillBox(vox, 5, 12, 7, 10, 6, 6, [92, 56, 32]); // cinto
  fillBox(vox, 4, 4, 8, 9, 6, 9, skin);
  fillBox(vox, 13, 13, 8, 9, 6, 9, skin);

  // Cabeça Chibi (z=11..17)
  fillBox(vox, 5, 12, 6, 11, 11, 17, skin);
  // Dois olhinhos mais centralizados (x=7 e x=10) para aparecerem bem na projeção 3/4!
  put(7, 11, 14, [24, 18, 16]);
  put(7, 11, 15, [24, 18, 16]);
  put(10, 11, 14, [24, 18, 16]);
  put(10, 11, 15, [24, 18, 16]);

  if (species === 'human') {
    fillBox(vox, 5, 12, 5, 11, 17, 18, hair);
    if (hairStyle === 'straw_hat') {
      fillBox(vox, 3, 14, 4, 13, 18, 18, [226, 188, 104]);
      fillBox(vox, 5, 12, 6, 11, 19, 21, [202, 152, 62]);
      fillBox(vox, 5, 12, 6, 11, 19, 19, [180, 65, 45]);
    } else if (hairStyle === 'turban') {
      fillBox(vox, 4, 13, 5, 12, 17, 20, [226, 232, 240]);
      fillBox(vox, 6, 11, 6, 11, 21, 21, accent);
    } else if (hairStyle === 'bun') {
      fillBox(vox, 7, 10, 5, 8, 19, 21, hair);
    } else if (hairStyle === 'ponytail') {
      fillBox(vox, 7, 10, 3, 5, 12, 17, hair);
    } else if (hairStyle === 'curly') {
      fillBox(vox, 4, 13, 5, 12, 16, 19, hair);
    }
  } else if (species === 'wolf') {
    // Orelhas pontudas + focinho + rabinho fofo
    fillBox(vox, 5, 6, 7, 9, 18, 21, skin);
    put(5, 8, 22, skin); put(6, 8, 20, accent);
    fillBox(vox, 11, 12, 7, 9, 18, 21, skin);
    put(12, 8, 22, skin); put(11, 8, 20, accent);
    fillBox(vox, 7, 10, 12, 13, 11, 13, accent);
    put(8, 13, 13, [35, 25, 22]); put(9, 13, 13, [35, 25, 22]);
    fillBox(vox, 8, 9, 3, 6, 4, 7, skin);
    fillBox(vox, 8, 9, 2, 3, 6, 8, accent);
  } else if (species === 'pigkin') {
    // Focinho rosado + orelhinhas + rabinho enrolado
    fillBox(vox, 7, 10, 12, 13, 12, 14, accent);
    put(7, 13, 13, [140, 60, 75]); put(10, 13, 13, [140, 60, 75]);
    fillBox(vox, 4, 5, 8, 10, 17, 19, skin);
    fillBox(vox, 12, 13, 8, 10, 17, 19, skin);
    put(8, 6, 5, accent); put(9, 5, 6, accent); put(8, 4, 7, accent);
  } else if (species === 'lizard') {
    // Focinho reptiliano + crista dorsal + rabão
    fillBox(vox, 6, 11, 12, 14, 11, 14, skin);
    put(7, 14, 14, [250, 204, 21]); put(10, 14, 14, [250, 204, 21]);
    for (let z = 15; z <= 20; z++) {
      put(8, z < 18 ? 7 : 8, z, accent);
      put(9, z < 18 ? 7 : 8, z, accent);
    }
    fillBox(vox, 7, 10, 3, 6, 2, 5, skin);
    fillBox(vox, 8, 9, 0, 3, 1, 3, accent);
  } else if (species === 'horned') {
    fillBox(vox, 5, 12, 5, 11, 17, 18, hair);
    put(5, 8, 19, accent); put(4, 8, 20, accent); put(3, 8, 21, accent); put(4, 7, 22, accent);
    put(12, 8, 19, accent); put(13, 8, 20, accent); put(14, 8, 21, accent); put(13, 7, 22, accent);
    put(8, 6, 4, accent); put(8, 4, 3, accent); put(9, 3, 4, accent);
  }

  return vox;
}

export function getVillagerPortraitUrl(entry) {
  if (!entry || !entry.id) return '';
  if (portraitCache.has(entry.id)) return portraitCache.get(entry.id);
  if (typeof document === 'undefined') return '';

  const vox = buildChibiVoxels(entry.appearance);
  const items = Array.from(vox.values()).sort((a, b) => (a.x + a.y) - (b.x + b.y) || a.z - b.z);
  const grid = new Map();

  for (let i = 0; i < items.length; i++) {
    const { x, y, z, col } = items[i];
    const px = Math.round(13 + (x - y) * 0.95);
    const py = Math.round(17 + (x + y) * 0.48 - z * 0.92);
    let shade = 1.0;
    if (!vox.has(`${x + 1},${y},${z}`) && !vox.has(`${x},${y + 1},${z}`)) shade = 1.08;
    else if (!vox.has(`${x - 1},${y},${z}`) && !vox.has(`${x},${y - 1},${z}`)) shade = 0.82;
    const c = col.map((v) => Math.max(0, Math.min(255, Math.round(v * shade))));
    grid.set(`${px},${py}`, { px, py, c });
  }

  const w = 26, h = 32, scale = 2;
  const cvs = document.createElement('canvas');
  cvs.width = w * scale;
  cvs.height = h * scale;
  const ctx = cvs.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = '#201612';
  for (const { px, py } of grid.values()) {
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nx = px + dx, ny = py + dy;
      if (!grid.has(`${nx},${ny}`) && nx >= 0 && nx < w && ny >= 0 && ny < h) {
        ctx.fillRect(nx * scale, ny * scale, scale, scale);
      }
    }
  }
  for (const { px, py, c } of grid.values()) {
    if (px >= 0 && px < w && py >= 0 && py < h) {
      ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
      ctx.fillRect(px * scale, py * scale, scale, scale);
    }
  }

  const url = cvs.toDataURL('image/png');
  portraitCache.set(entry.id, url);
  return url;
}
