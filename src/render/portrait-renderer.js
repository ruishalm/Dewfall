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
  const pants = hexToRgb(app.pantsColor || '#3B2A1E');
  const accent = hexToRgb(app.accent || '#E2BC68');
  let hairStyle = app.hairStyle || 'short';
  let hat = app.hat;
  if (hat === undefined) {
    if (hairStyle === 'straw_hat' || hairStyle === 'turban') {
      hat = hairStyle;
      hairStyle = 'short';
    } else {
      hat = 'none';
    }
  }
  const hatCol = hexToRgb(app.hatColor || (hat === 'turban' ? '#E2E8F0' : '#E2BC68'));
  const hatDark = hatCol.map((v) => Math.max(0, Math.round(v * 0.78)));
  const hasHair = species === 'human' || species === 'horned';
  const vox = new Map();
  const put = (x, y, z, col) => vox.set(`${x},${y},${z}`, { x, y, z, col });

  // Botas (z=0..1), calça (z=2..5), cinto (z=6) e blusa/túnica (z=7..10)
  fillBox(vox, 6, 7, 7, 10, 0, 1, [70, 42, 26]);
  fillBox(vox, 10, 11, 7, 10, 0, 1, [70, 42, 26]);
  fillBox(vox, 6, 11, 7, 10, 2, 5, pants);
  fillBox(vox, 5, 12, 7, 10, 6, 6, [92, 56, 32]); // cinto
  fillBox(vox, 5, 12, 7, 10, 7, 10, outfit);
  fillBox(vox, 4, 4, 8, 9, 8, 9, outfit);
  fillBox(vox, 13, 13, 8, 9, 8, 9, outfit);
  fillBox(vox, 4, 4, 8, 9, 6, 7, skin);
  fillBox(vox, 13, 13, 8, 9, 6, 7, skin);

  // Cabeça Chibi (z=11..17)
  fillBox(vox, 5, 12, 6, 11, 11, 17, skin);
  // Dois olhinhos mais centralizados (x=7 e x=10) para aparecerem bem na projeção 3/4!
  put(7, 11, 14, [24, 18, 16]);
  put(7, 11, 15, [24, 18, 16]);
  put(10, 11, 14, [24, 18, 16]);
  put(10, 11, 15, [24, 18, 16]);

  // Cabelo para espécies com cabelo (Humano e Chifrudo)
  if (hasHair && hairStyle !== 'bald') {
    fillBox(vox, 5, 12, 5, 11, 17, 18, hair);
    if (hairStyle === 'bun') {
      fillBox(vox, 7, 10, 5, 8, 19, 21, hair);
    } else if (hairStyle === 'ponytail') {
      fillBox(vox, 7, 10, 3, 5, 12, 17, hair);
    } else if (hairStyle === 'curly') {
      fillBox(vox, 4, 13, 5, 12, 16, 19, hair);
    } else if (hairStyle === 'long') {
      fillBox(vox, 5, 12, 4, 6, 10, 17, hair);
      fillBox(vox, 4, 4, 6, 10, 11, 16, hair);
      fillBox(vox, 13, 13, 6, 10, 11, 16, hair);
    }
  }

  // Focinhos & caudas das espécies
  if (species === 'wolf') {
    fillBox(vox, 7, 10, 12, 13, 11, 13, accent);
    put(8, 13, 13, [35, 25, 22]); put(9, 13, 13, [35, 25, 22]);
    fillBox(vox, 8, 9, 3, 6, 4, 7, skin);
    fillBox(vox, 8, 9, 2, 3, 6, 8, accent);
  } else if (species === 'pigkin') {
    fillBox(vox, 7, 10, 12, 13, 12, 14, accent);
    put(7, 13, 13, [140, 60, 75]); put(10, 13, 13, [140, 60, 75]);
    fillBox(vox, 4, 5, 8, 10, 16, 18, skin);
    fillBox(vox, 12, 13, 8, 10, 16, 18, skin);
    put(8, 6, 5, accent); put(9, 5, 6, accent); put(8, 4, 7, accent);
  } else if (species === 'lizard') {
    fillBox(vox, 6, 11, 12, 14, 11, 14, skin);
    put(7, 14, 14, [250, 204, 21]); put(10, 14, 14, [250, 204, 21]);
    for (let z = 15; z <= 18; z++) {
      put(8, z < 17 ? 6 : 7, z, accent);
      put(9, z < 17 ? 6 : 7, z, accent);
    }
    fillBox(vox, 7, 10, 3, 6, 2, 5, skin);
    fillBox(vox, 8, 9, 0, 3, 1, 3, accent);
  } else if (species === 'horned') {
    put(8, 6, 4, accent); put(8, 4, 3, accent); put(9, 3, 4, accent);
  }

  // Chapéus universais para TODAS as 5 espécies!
  if (hat === 'straw_hat') {
    fillBox(vox, 3, 14, 4, 13, 18, 18, hatCol);
    fillBox(vox, 5, 12, 6, 11, 19, 21, hatDark);
    fillBox(vox, 5, 12, 6, 11, 19, 19, [180, 65, 45]);
  } else if (hat === 'turban') {
    fillBox(vox, 4, 13, 5, 12, 17, 20, hatCol);
    fillBox(vox, 7, 10, 12, 12, 19, 20, accent);
  } else if (hat === 'bandana') {
    fillBox(vox, 5, 12, 5, 11, 17, 18, hatCol);
    fillBox(vox, 7, 10, 3, 4, 15, 17, hatDark);
  } else if (hat === 'cap') {
    fillBox(vox, 5, 12, 5, 11, 18, 20, hatCol);
    fillBox(vox, 6, 11, 11, 13, 17, 18, hatDark);
  } else if (hat === 'flower_crown') {
    fillBox(vox, 4, 13, 5, 12, 17, 18, [46, 125, 50]);
    put(6, 12, 18, hatCol); put(11, 12, 18, hatCol);
    put(5, 8, 18, [244, 114, 182]); put(12, 8, 18, [250, 204, 21]);
    put(8, 5, 18, hatCol); put(9, 5, 18, [244, 114, 182]);
  }

  // Orelhas pontudas (wolf) e chifres (horned) sempre aparecem por cima/através do chapéu
  if (species === 'wolf') {
    fillBox(vox, 5, 6, 7, 9, 18, 21, skin);
    put(5, 8, 22, skin); put(6, 8, 20, accent);
    fillBox(vox, 11, 12, 7, 9, 18, 21, skin);
    put(12, 8, 22, skin); put(11, 8, 20, accent);
  } else if (species === 'horned') {
    put(5, 8, 19, accent); put(4, 8, 20, accent); put(3, 8, 21, accent); put(4, 7, 22, accent);
    put(12, 8, 19, accent); put(13, 8, 20, accent); put(14, 8, 21, accent); put(13, 7, 22, accent);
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

/**
 * Renderiza o Chibi voxel em qualquer ângulo 360° + pose de caminhada para o Editor de Personagem.
 * @param {HTMLCanvasElement} canvas
 * @param {object} appearance
 * @param {number} angleRad
 * @param {number} walkPhase
 */
export function renderChibiTurntableToCanvas(canvas, appearance, angleRad = 0.55, walkPhase = 0) {
  if (!canvas || typeof document === 'undefined') return;
  const vox = buildChibiVoxels(appearance);
  const w = 28;
  const h = 34;
  const cx = 8.5;
  const cy = 8.5;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const stride = Math.sin(walkPhase || 0);
  const bob = Math.abs(stride) * 0.7;

  const projected = [];
  for (const cell of vox.values()) {
    let lx = cell.x;
    let ly = cell.y;
    let lz = cell.z;
    // Pequeno balanço de pés (z<=1) e braços (x<=4 ou x>=13) ao caminhar
    if (walkPhase !== 0) {
      if (lz <= 2) {
        ly += (lx <= 8 ? 1 : -1) * stride * 1.1;
      } else if (lx <= 4 || lx >= 13) {
        ly += (lx <= 4 ? -1 : 1) * stride * 0.9;
      }
    }
    const rx = (lx - cx) * cos - (ly - cy) * sin + cx;
    const ry = (lx - cx) * sin + (ly - cy) * cos + cy;
    projected.push({ rx, ry, z: lz + bob, col: cell.col, depth: rx + ry + lz * 0.01 });
  }
  projected.sort((a, b) => a.depth - b.depth);

  const grid = new Map();
  for (let i = 0; i < projected.length; i++) {
    const p = projected[i];
    const px = Math.round(14 + (p.rx - p.ry) * 0.92);
    const py = Math.round(17 + (p.rx + p.ry) * 0.46 - p.z * 0.90);
    const shade = p.z > 14 ? 1.06 : (p.ry > p.rx ? 0.88 : 1.0);
    const c = p.col.map((v) => Math.max(0, Math.min(255, Math.round(v * shade))));
    grid.set(`${px},${py}`, { px, py, c });
  }

  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const octx = off.getContext('2d');
  octx.imageSmoothingEnabled = false;
  octx.fillStyle = '#201612';
  for (const { px, py } of grid.values()) {
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nx = px + dx;
      const ny = py + dy;
      if (!grid.has(`${nx},${ny}`) && nx >= 0 && nx < w && ny >= 0 && ny < h) {
        octx.fillRect(nx, ny, 1, 1);
      }
    }
  }
  for (const { px, py, c } of grid.values()) {
    if (px >= 0 && px < w && py >= 0 && py < h) {
      octx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
      octx.fillRect(px, py, 1, 1);
    }
  }

  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // Sombra suave no chão do palco
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(canvas.width * 0.5, canvas.height * 0.86, canvas.width * 0.22, canvas.height * 0.06, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.drawImage(off, 0, 0, w, h, 0, 0, canvas.width, canvas.height);
}
