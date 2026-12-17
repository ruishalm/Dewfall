    // =========================================================================
    // ENGINE: MODELOS DE PROPS (pack voxel genérico embutido)
    // =========================================================================
    const PROPS_DATA = (window.__VOXEL_PACKS__ && window.__VOXEL_PACKS__.PROPS_DATA) ? window.__VOXEL_PACKS__.PROPS_DATA : __PROPS_PACK__;
    const propModels = {};
    for (const [key, entry] of Object.entries(PROPS_DATA)) {
      propModels[key] = buildSliceSheet(entry.slices, entry.palette);
    }

(function buildDewKeeperProceduralProps() {
  if (typeof buildSliceSheet !== 'function') return;

  function makeVol(w, h, zc) {
    const slices = new Array(zc);
    for (let z = 0; z < zc; z++) {
      const rows = new Array(h);
      for (let y = 0; y < h; y++) rows[y] = new Array(w).fill(0);
      slices[z] = rows;
    }
    return slices;
  }

  function setVox(vol, x, y, z, col) {
    if (z < 0 || z >= vol.length) return;
    const rows = vol[z];
    if (y < 0 || y >= rows.length) return;
    const row = rows[y];
    if (x < 0 || x >= row.length) return;
    row[x] = col;
  }

  function shade3(t3, dx, dy, dz, thresh) {
    const k = thresh !== undefined ? thresh : 1.2;
    const s = dx + dy + dz * 0.65;
    if (s > k) return t3[2];
    if (s < -k) return t3[0];
    return t3[1];
  }

  function fillBox(vol, x0, y0, z0, x1, y1, z1, colOrFn) {
    const ix0 = Math.max(0, Math.round(x0)), ix1 = Math.min(vol[0][0].length - 1, Math.round(x1));
    const iy0 = Math.max(0, Math.round(y0)), iy1 = Math.min(vol[0].length - 1, Math.round(y1));
    const iz0 = Math.max(0, Math.round(z0)), iz1 = Math.min(vol.length - 1, Math.round(z1));
    const isFn = typeof colOrFn === 'function';
    for (let z = iz0; z <= iz1; z++) {
      for (let y = iy0; y <= iy1; y++) {
        for (let x = ix0; x <= ix1; x++) {
          const c = isFn ? colOrFn(x, y, z) : colOrFn;
          if (c > 0) vol[z][y][x] = c;
        }
      }
    }
  }

  function fillDisc(vol, cx, cy, z0, z1, rOut, rIn, colOrFn) {
    const w = vol[0][0].length, h = vol[0].length;
    const iz0 = Math.max(0, Math.round(z0)), iz1 = Math.min(vol.length - 1, Math.round(z1));
    const x0 = Math.max(0, Math.floor(cx - rOut)), x1 = Math.min(w - 1, Math.ceil(cx + rOut));
    const y0 = Math.max(0, Math.floor(cy - rOut)), y1 = Math.min(h - 1, Math.ceil(cy + rOut));
    const isFn = typeof colOrFn === 'function';
    for (let z = iz0; z <= iz1; z++) {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const d = Math.hypot(x - cx, y - cy);
          if (d <= rOut && d >= rIn) {
            const c = isFn ? colOrFn(x, y, z, d) : colOrFn;
            if (c > 0) vol[z][y][x] = c;
          }
        }
      }
    }
  }

  function fillEllipsoid(vol, cx, cy, cz, rx, ry, rz, colOrFn) {
    const w = vol[0][0].length, h = vol[0].length, zc = vol.length;
    const x0 = Math.max(0, Math.floor(cx - rx)), x1 = Math.min(w - 1, Math.ceil(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(h - 1, Math.ceil(cy + ry));
    const z0 = Math.max(0, Math.floor(cz - rz)), z1 = Math.min(zc - 1, Math.ceil(cz + rz));
    const isFn = typeof colOrFn === 'function';
    for (let z = z0; z <= z1; z++) {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const nx = (x - cx) / rx, ny = (y - cy) / ry, nz = (z - cz) / rz;
          if (nx * nx + ny * ny + nz * nz <= 1.0) {
            const c = isFn ? colOrFn(x, y, z, nx, ny, nz) : colOrFn;
            if (c > 0) vol[z][y][x] = c;
          }
        }
      }
    }
  }

  function buildCropBed(vol, stakeTopZ, cWood, cSoilDark, cSoilMid) {
    fillBox(vol, 1, 1, 0, 14, 14, 1, cSoilDark);
    for (let y = 2; y <= 13; y++) {
      const isFurrow = (y === 3 || y === 4 || y === 7 || y === 8 || y === 11 || y === 12);
      if (!isFurrow) {
        fillBox(vol, 2, y, 2, 13, y, 2, (x, yy) => (x + yy > 15 ? cSoilMid : cSoilDark));
      }
    }
    for (let z = 0; z <= 2; z++) {
      for (let y = 1; y <= 14; y++) {
        for (let x = 1; x <= 14; x++) {
          if (x === 1 || x === 14 || y === 1 || y === 14) {
            vol[z][y][x] = shade3(cWood, x - 7.5, y - 7.5, z - 1, 2.0);
          }
        }
      }
    }
    for (const [sx, sy] of [[1, 1], [14, 1], [1, 14], [14, 14]]) {
      fillBox(vol, sx, sy, 0, sx, sy, stakeTopZ, (x, y, z) =>
        z === stakeTopZ ? cWood[2] : shade3(cWood, x - 7.5, y - 7.5, z - 2, 1.5)
      );
    }
  }

  function buildStallShell(vol, cPostShadow, cPostLight, cFloorShadow, cFloorLight, cAwningA, cAwningB, cAwningShadow) {
    fillBox(vol, 2, 2, 0, 21, 21, 0, (x, y) => ((x + y > 24) ? cFloorLight : cFloorShadow));
    const posts = [[2, 2], [20, 2], [2, 20], [20, 20]];
    for (const [px, py] of posts) {
      fillBox(vol, px, py, 0, px + 1, py + 1, 17, (x, y, z) =>
        ((x - 11.5) + (y - 11.5) + (z - 8) * 0.4 > 0 ? cPostLight : cPostShadow)
      );
    }
    // Top tie beams
    fillBox(vol, 2, 2, 16, 21, 3, 17, cPostShadow);
    fillBox(vol, 2, 20, 16, 21, 21, 17, cPostLight);
    fillBox(vol, 2, 2, 16, 3, 21, 17, cPostShadow);
    fillBox(vol, 20, 2, 16, 21, 21, 17, cPostLight);
    // Sloped striped awning (high at back y=1, sloping down to front y=22)
    for (let y = 1; y <= 22; y++) {
      const zTop = Math.round(22.5 - ((y - 1) / 21) * 5.0);
      for (let x = 1; x <= 22; x++) {
        const stripeA = (Math.floor((x - 1) / 3) & 1) === 0;
        vol[zTop][y][x] = stripeA ? cAwningA : cAwningB;
        vol[zTop - 1][y][x] = stripeA ? cAwningShadow : cAwningA;
      }
    }
    // Scalloped front valance
    for (let x = 1; x <= 22; x++) {
      const stripeA = (Math.floor((x - 1) / 3) & 1) === 0;
      const dip = (x % 3 !== 0) ? 16 : 17;
      for (let z = dip; z <= 17; z++) {
        vol[z][22][x] = stripeA ? cAwningA : cAwningB;
      }
    }
  }

  // 1. oasis_well (28x28x32)
  {
    const w = 28, h = 28, zc = 32;
    const pal = [
      null,
      '#7D7265', '#A69887', '#CEC0AE', // 1..3 warm stone (shadow, mid, light)
      '#0D9488', '#5EEAD4',            // 4..5 oasis turquoise water
      '#5A371E', '#8C5935',            // 6..7 warm wood (shadow, mid)
      '#B84A27', '#E26D41'             // 8..9 terracotta roof (shadow, light)
    ];
    const vol = makeVol(w, h, zc);
    const cx = 13.5, cy = 13.5;
    // Plinth & solid well bottom
    fillDisc(vol, cx, cy, 0, 1, 10.6, 0, (x, y, z) => shade3([1, 2, 3], x - cx, y - cy, z, 2.5));
    fillDisc(vol, cx, cy, 2, 4, 6.8, 0, 1);
    // Circular stone well wall (r=6.8..9.6) + flared top rim (z=9..10)
    fillDisc(vol, cx, cy, 2, 8, 9.6, 6.8, (x, y, z) => {
      if (z === 5) return 1;
      return shade3([1, 2, 3], x - cx, y - cy, z - 5, 2.2);
    });
    fillDisc(vol, cx, cy, 9, 10, 10.3, 6.5, (x, y, z) => shade3([1, 2, 3], x - cx, y - cy, z - 7, 1.8));
    // Turquoise water surface inside (z=5..7)
    fillDisc(vol, cx, cy, 5, 6, 6.7, 0, 4);
    fillDisc(vol, cx, cy, 7, 7, 6.5, 0, (x, y, _z, d) =>
      (Math.abs(d - 3.2) < 0.65 || (x - cx) + (y - cy) > 3.2) ? 5 : 4
    );
    // Two sturdy wooden posts (z=0..22)
    for (const px of [5, 21]) {
      fillBox(vol, px, 12, 0, px + 1, 14, 22, (x, y, z) =>
        ((x - cx) + (y - cy) + (z - 10) * 0.35 > 0 ? 7 : 6)
      );
    }
    // Crossbar & winding handle
    fillBox(vol, 5, 13, 18, 22, 13, 19, (_x, _y, z) => (z === 19 ? 7 : 6));
    fillBox(vol, 23, 13, 18, 24, 14, 18, 6);
    fillBox(vol, 24, 14, 17, 24, 15, 18, 7);
    // Rope & hanging bucket
    fillBox(vol, 13, 13, 12, 14, 13, 18, 3);
    fillDisc(vol, 13.5, 13.5, 9, 9, 2.1, 0, 6);
    fillDisc(vol, 13.5, 13.5, 10, 12, 2.2, 1.4, (x, y, z) => (z === 11 ? 6 : (x + y > 27 ? 7 : 6)));
    setVox(vol, 13, 13, 11, 4); setVox(vol, 14, 13, 11, 5);
    setVox(vol, 13, 14, 11, 4); setVox(vol, 14, 14, 11, 4);
    // Terracotta gable roof (z=21..31) with eaves & wooden ridge beam
    for (let z = 21; z <= 31; z++) {
      const halfY = Math.max(0.8, 7.8 - (z - 21) * 0.72);
      for (let y = 0; y < h; y++) {
        const dy = y - cy;
        if (Math.abs(dy) > halfY) continue;
        for (let x = 3; x <= 24; x++) {
          if (z >= 30 && Math.abs(dy) <= 0.8) {
            vol[z][y][x] = (z === 31) ? 7 : 6;
          } else if ((x === 5 || x === 6 || x === 21 || x === 22) && Math.abs(dy) < halfY - 1.1 && z < 30) {
            vol[z][y][x] = (x > cx) ? 7 : 6;
          } else {
            const rib = (x % 3 === 0) && z < 30;
            vol[z][y][x] = (dy > 0 && !rib) ? 9 : 8;
          }
        }
      }
    }
    propModels.oasis_well = buildSliceSheet(vol, pal);
  }

  // 2. crop_plot_0 (16x16x8)
  {
    const w = 16, h = 16, zc = 8;
    const pal = [
      null,
      '#59371E', '#855331', '#AF7548', // 1..3 wood border
      '#3B2314', '#583822',            // 4..5 dark rich soil
      '#2E6F36', '#4CA64C', '#8AD462'  // 6..8 sprouts
    ];
    const vol = makeVol(w, h, zc);
    buildCropBed(vol, 3, [1, 2, 3], 4, 5);
    for (const fy of [3, 7, 11]) {
      for (const fx of [3, 6, 9, 12]) {
        setVox(vol, fx, fy, 2, 6);
        setVox(vol, fx, fy + 1, 3, 7);
        setVox(vol, fx, fy, 4, 7);
        setVox(vol, fx + 1, fy + 1, 5, 8);
        setVox(vol, fx, fy, 6, 8);
      }
    }
    propModels.crop_plot_0 = buildSliceSheet(vol, pal);
  }

  // 3. crop_plot_1 (16x16x10)
  {
    const w = 16, h = 16, zc = 10;
    const pal = [
      null,
      '#59371E', '#855331', '#AF7548', // 1..3 wood border
      '#3B2314', '#583822',            // 4..5 dark rich soil
      '#286631', '#479E48', '#80CE5E', // 6..8 leafy bushes
      '#FDE047'                        // 9 tiny yellow blossoms
    ];
    const vol = makeVol(w, h, zc);
    buildCropBed(vol, 3, [1, 2, 3], 4, 5);
    for (const fy of [3.5, 7.5, 11.5]) {
      for (const fx of [4, 8, 11.5]) {
        fillEllipsoid(vol, fx, fy, 4.6, 1.8, 1.5, 2.4, (x, y, z) => shade3([6, 7, 8], x - fx, y - fy, z - 4.5, 0.8));
        if ((Math.round(fx) + Math.round(fy)) % 3 === 0) setVox(vol, Math.round(fx), Math.round(fy), 7, 9);
      }
    }
    propModels.crop_plot_1 = buildSliceSheet(vol, pal);
  }

  // 4. crop_plot_2 (16x16x14)
  {
    const w = 16, h = 16, zc = 14;
    const pal = [
      null,
      '#4A2C1A', '#855331', '#B87D4B', // 1..3 wood border
      '#362012', '#523420',            // 4..5 dark rich soil
      '#337538', '#5BB856',            // 6..7 green leaves / stems
      '#EAB308', '#F97316'             // 8 golden wheat / bright orange pumpkins & fruits
    ];
    const vol = makeVol(w, h, zc);
    buildCropBed(vol, 4, [1, 2, 3], 4, 5);
    // Row 1 (y=3..4): tall golden wheat
    for (let fx = 3; fx <= 12; fx += 2) {
      fillBox(vol, fx, 3, 2, fx, 4, 7, 7);
      fillBox(vol, fx, 3, 8, fx, 4, 12, 8);
      setVox(vol, fx + 1, 4, 12, 8);
      setVox(vol, fx + 1, 4, 13, 8);
    }
    // Row 2 (y=7..8): leafy bushes with bright red-orange fruits
    for (const fx of [4, 8, 11.5]) {
      fillEllipsoid(vol, fx, 7.5, 5.0, 1.8, 1.5, 2.5, (x, y, z) => (x + y + z * 0.5 > fx + 10 ? 7 : 6));
      setVox(vol, Math.round(fx), 8, 6, 9);
      setVox(vol, Math.round(fx + 1), 7, 7, 9);
    }
    // Row 3 (y=11..12): plump orange pumpkins with green stems
    for (const px of [4.2, 10.5]) {
      fillEllipsoid(vol, px, 11.5, 4.2, 2.1, 1.8, 2.1, 9);
      setVox(vol, Math.round(px), 11, 7, 6);
      setVox(vol, Math.round(px), 12, 7, 7);
    }
    propModels.crop_plot_2 = buildSliceSheet(vol, pal);
  }

  // 5. cactus_saguaro (16x16x26)
  {
    const w = 16, h = 16, zc = 26;
    const pal = [
      null,
      '#3E6B48', '#5B9464', '#82BD87', '#A6D6A3', // 1..4 sage green
      '#9E8565', '#C7AE88',                       // 5..6 sandy base
      '#F472B6', '#FBCFE8', '#FACC15'             // 7..9 pink & yellow flower
    ];
    const vol = makeVol(w, h, zc);
    const cx = 7.5, cy = 7.5;
    fillDisc(vol, cx, cy, 0, 1, 4.2, 0, (x, y, z) => (x + y > 15 || z === 1 ? 6 : 5));
    // Main trunk
    for (let z = 0; z <= 22; z++) {
      const r = z < 20 ? 2.55 : (22 - z) * 0.55 + 1.1;
      fillDisc(vol, cx, cy, z, z, r, 0, (x, y) => {
        const rib = (Math.abs(x - cx) < 0.6 || Math.abs(y - cy) < 0.6) && (x + y > 15);
        return rib ? 4 : shade3([1, 2, 3], x - cx, y - cy, z - 10, 1.4);
      });
    }
    // Left arm (lower)
    fillEllipsoid(vol, 4.8, cy, 10.0, 2.4, 1.5, 1.5, (x, y, z) => shade3([1, 2, 3], x - 5, y - cy, z - 10, 1.0));
    fillDisc(vol, 3.0, cy, 10, 17, 1.65, 0, (x, y, z) =>
      (z === 17 && Math.hypot(x - 3.0, y - cy) > 1.1) ? 0 : shade3([1, 2, 3], x - 3, y - cy, z - 13, 1.0)
    );
    // Right arm (higher)
    fillEllipsoid(vol, 10.2, cy, 14.0, 2.4, 1.5, 1.5, (x, y, z) => shade3([1, 2, 3], x - 10, y - cy, z - 14, 1.0));
    fillDisc(vol, 12.5, cy, 14, 20, 1.6, 0, (x, y, z) =>
      (z === 20 && Math.hypot(x - 12.5, y - cy) > 1.1) ? 0 : shade3([1, 2, 3], x - 12.5, y - cy, z - 17, 1.0)
    );
    // Pink & yellow flower on top
    fillDisc(vol, cx, cy, 23, 24, 1.8, 0, (x, y, z) => (z === 24 && x + y > 15 ? 8 : 7));
    fillBox(vol, 7, 7, 24, 8, 8, 25, 9);
    setVox(vol, 12, 7, 21, 7);
    setVox(vol, 13, 7, 21, 8);
    propModels.cactus_saguaro = buildSliceSheet(vol, pal);
  }

  // 6. desert_scrub (14x14x10)
  {
    const w = 14, h = 14, zc = 10;
    const pal = [
      null,
      '#4D3B26', '#735B3A',            // 1..2 dry twigs
      '#5C6134', '#7F8448', '#A6A860', // 3..5 olive-dry
      '#B89B5E', '#D9BC7A', '#EFE0A8'  // 6..8 straw tips
    ];
    const vol = makeVol(w, h, zc);
    const cx = 6.5, cy = 6.5;
    fillDisc(vol, cx, cy, 0, 1, 3.2, 0, (x, y, z) => (x + y + z > 13 ? 2 : 1));
    const lobes = [
      [6.5, 6.5, 4.4, 4.3, 4.2, 3.6],
      [4.2, 7.6, 3.6, 2.7, 2.6, 2.6],
      [8.9, 5.8, 3.9, 2.7, 2.7, 2.7],
      [6.6, 8.8, 3.4, 2.6, 2.4, 2.3],
      [6.2, 4.3, 3.5, 2.5, 2.4, 2.4]
    ];
    for (const [lx, ly, lz, rx, ry, rz] of lobes) {
      fillEllipsoid(vol, lx, ly, lz, rx, ry, rz, (x, y, z, nx, ny, nz) => {
        if (nx * nx + ny * ny + nz * nz > 0.85 && (((x * 3 + y * 5 + z * 7) % 11) < 2)) return 0;
        const sun = (x - cx) + (y - cy) + (z - 4.5) * 1.4;
        if (z >= 6 || sun > 3.2) return shade3([6, 7, 8], x - cx, y - cy, z - 5, 1.8);
        return shade3([3, 4, 5], x - cx, y - cy, z - 3, 1.8);
      });
    }
    propModels.desert_scrub = buildSliceSheet(vol, pal);
  }

  // 7. coconut_palm (34x34x44)
  {
    const w = 34, h = 34, zc = 44;
    const pal = [
      null,
      '#4E311E', '#734B2F', '#996844', // 1..3 trunk bark
      '#3B2214', '#5C3822',            // 4..5 coconuts
      '#1F5C2B', '#358C43', '#5CC25E', '#8AE077' // 6..9 frond 3-green+tip gradient
    ];
    const vol = makeVol(w, h, zc);
    const baseX = 14.5, baseY = 15.5;
    let crownX = baseX, crownY = baseY;
    for (let z = 0; z <= 33; z++) {
      const t = z / 33;
      const cx = baseX + Math.sin(t * Math.PI * 0.58) * 3.6;
      const cy = baseY + Math.sin(t * Math.PI * 0.48) * 1.4;
      if (z === 33) { crownX = cx; crownY = cy; }
      const r = z < 4 ? 3.1 - z * 0.28 : (2.1 - t * 0.45);
      const ringBoost = (z % 3 === 0) ? 1.4 : -0.6;
      fillDisc(vol, cx, cy, z, z, r, 0, (x, y) =>
        shade3([1, 2, 3], x - cx, y - cy, ringBoost, 1.2)
      );
    }
    // Coconut cluster underneath crown
    for (const [ox, oy] of [[-1.6, 1.2], [1.5, 1.4], [0.2, -1.6], [1.8, -0.5]]) {
      fillEllipsoid(vol, crownX + ox, crownY + oy, 31.0, 1.5, 1.5, 1.7, (x, y, z) =>
        (x - crownX - ox) + (y - crownY - oy) + (z - 31) > 0.4 ? 5 : 4
      );
    }
    // 7 long arched fronds with 3-green gradient
    for (let a = 0; a < 7; a++) {
      const ang = a * ((Math.PI * 2) / 7) + 0.25;
      const cosA = Math.cos(ang), sinA = Math.sin(ang);
      const perpX = -sinA, perpY = cosA;
      for (let s = 0.8; s <= 13.5; s += 0.45) {
        const u = s / 13.5;
        const archZ = 33.5 + Math.sin(u * Math.PI * 0.86) * 7.6 - (u > 0.55 ? (u - 0.55) * 8.5 : 0);
        const halfW = u < 0.2 ? 1.0 : (u < 0.72 ? 1.85 : 1.85 * (1 - (u - 0.72) / 0.34));
        for (let fw = -halfW; fw <= halfW; fw += 0.5) {
          const droop = Math.abs(fw) > 1.0 ? -0.7 : 0;
          const fx = Math.round(crownX + cosA * s + perpX * fw);
          const fy = Math.round(crownY + sinA * s + perpY * fw);
          const fz = Math.round(archZ + droop);
          if (fz < 0 || fz >= zc) continue;
          let col = 7;
          if (Math.abs(fw) < 0.45 && u < 0.7) col = 6;
          else if (u > 0.74) col = (cosA + sinA > 0) ? 9 : 8;
          else if (cosA + sinA + (fz - 34) * 0.15 > 0.4) col = 8;
          setVox(vol, fx, fy, fz, col);
          if (Math.abs(fw) < 1.1) setVox(vol, fx, fy, fz - 1, col === 9 ? 8 : 6);
        }
      }
    }
    propModels.coconut_palm = buildSliceSheet(vol, pal);
  }

  // 8. quarry_cave (28x28x26)
  {
    const w = 28, h = 28, zc = 26;
    const pal = [
      null,
      '#18141A',                       // 1 deep cave interior
      '#5E5852', '#857C72', '#AEA394', // 2..4 layered slate/sandstone
      '#5C3A21', '#8B5B36',            // 5..6 timber beams
      '#292B33',                       // 7 coal pile
      '#F59E0B', '#FEF08A'             // 8..9 warm lantern glow
    ];
    const vol = makeVol(w, h, zc);
    const cx = 13.5, cy = 11.5;
    // Ground base pad
    fillBox(vol, 3, 3, 0, 24, 22, 0, (x, y) => (x + y > 26 ? 3 : 2));
    // Layered rock mound with horizontal strata
    for (let z = 1; z <= 24; z++) {
      const shrink = z < 8 ? 0 : (z - 8) * 0.42;
      const rx = 11.2 - shrink;
      const ry = 9.5 - shrink * 0.75;
      if (rx < 1.5 || ry < 1.5) continue;
      const strata = (z >> 1) % 3;
      for (let y = 2; y <= 21; y++) {
        for (let x = 2; x <= 25; x++) {
          const dx = (x - cx) / rx, dy = (y - cy) / ry;
          if (dx * dx + dy * dy > 1.0) continue;
          // Arched cave cavity opening toward +y
          const inMouthX = Math.abs(x - cx) <= 4.6;
          const mouthTop = 13.5 - Math.pow(Math.abs(x - cx) / 4.8, 2) * 5.0;
          if (y >= 11 && inMouthX && z <= mouthTop) {
            if (y <= 15) vol[z][y][x] = 1;
            continue;
          }
          const bandBias = strata === 0 ? -1.4 : (strata === 2 ? 1.4 : 0);
          vol[z][y][x] = shade3([2, 3, 4], x - cx, y - cy, bandBias, 2.4);
        }
      }
    }
    // Timber support beams at cave entrance
    fillBox(vol, 8, 18, 0, 9, 20, 12, (x, _y, z) => (x + z > 15 ? 6 : 5));
    fillBox(vol, 18, 18, 0, 19, 20, 12, (x, _y, z) => (x + z > 24 ? 6 : 5));
    fillBox(vol, 7, 18, 12, 20, 20, 14, (_x, _y, z) => (z === 14 ? 6 : 5));
    // Warm lantern at right entrance
    fillBox(vol, 19, 21, 12, 20, 22, 12, 5);
    fillBox(vol, 20, 21, 9, 20, 22, 11, 8);
    setVox(vol, 20, 22, 10, 9);
    // Stone pile (front-left) and coal pile (front-right)
    fillEllipsoid(vol, 6.2, 23.0, 1.4, 2.8, 2.4, 2.4, (x, y, z) => shade3([2, 3, 4], x - 6, y - 23, z - 1, 1.0));
    fillEllipsoid(vol, 21.0, 23.5, 1.4, 2.6, 2.2, 2.2, (_x, _y, z) => (z >= 3 ? 2 : 7));
    propModels.quarry_cave = buildSliceSheet(vol, pal);
  }

  // 9. water_pot (12x12x14)
  {
    const w = 12, h = 12, zc = 14;
    const pal = [
      null,
      '#7C361A', '#B5532B', '#DC7648', '#E8A170', // 1..4 terracotta
      '#3B1B0E',                                  // 5 inner rim shadow
      '#0D9488', '#2DD4BF', '#99F6E4'             // 6..8 glistening turquoise water
    ];
    const vol = makeVol(w, h, zc);
    const cx = 5.5, cy = 5.5;
    const radii = [2.6, 2.9, 3.6, 4.1, 4.3, 4.2, 3.9, 3.4, 2.8, 2.5, 2.5, 3.1, 3.4, 3.5];
    for (let z = 0; z < zc; z++) {
      const r = radii[z];
      const rIn = z >= 8 ? (z >= 11 ? 2.1 : 1.7) : 0;
      fillDisc(vol, cx, cy, z, z, r, rIn, (x, y) =>
        z === 13 ? 4 : shade3([1, 2, 3], x - cx, y - cy, z - 5, 1.5)
      );
    }
    // Glistening turquoise water inside (z=9..11)
    fillDisc(vol, cx, cy, 9, 10, 1.65, 0, 6);
    fillDisc(vol, cx, cy, 11, 11, 2.0, 0, (x, y) => ((x - cx) + (y - cy) > 0.8 ? 8 : 7));
    // Side handles
    for (const sx of [1, 10]) {
      fillBox(vol, sx, 5, 7, sx, 6, 11, (x, y, z) => (z === 11 || x > 5 ? 3 : 2));
      setVox(vol, sx === 1 ? 2 : 9, 5, 11, 3);
      setVox(vol, sx === 1 ? 2 : 9, 6, 11, 3);
      setVox(vol, sx === 1 ? 2 : 9, 5, 7, 2);
      setVox(vol, sx === 1 ? 2 : 9, 6, 7, 2);
    }
    propModels.water_pot = buildSliceSheet(vol, pal);
  }

  // 10. bench_wood (22x12x12)
  {
    const w = 22, h = 12, zc = 12;
    const pal = [
      null,
      '#3F3A36', '#5E5852',            // 1..2 dark iron legs
      '#59341B', '#875330', '#B87C4C', // 3..5 warm wood
      '#D9A06C'                        // 6 lit backrest top
    ];
    const vol = makeVol(w, h, zc);
    // Legs
    for (const lx of [2, 10, 18]) {
      for (const ly of [3, 8]) {
        fillBox(vol, lx, ly, 0, lx + 1, ly, 4, (x, y) => (x + y > 16 ? 2 : 1));
      }
      fillBox(vol, lx, 3, 4, lx + 1, 8, 4, 3);
    }
    // 3 clear seat plank slats
    for (const sy of [4, 6, 8]) {
      fillBox(vol, 1, sy, 5, 20, sy, 5, (x, y) => (y === 8 ? 6 : (x > 11 ? 5 : 4)));
    }
    // Armrests
    for (const ax of [1, 19]) {
      fillBox(vol, ax, 3, 6, ax + 1, 8, 7, 3);
      fillBox(vol, ax, 3, 8, ax + 1, 8, 8, (x) => (x > 10 ? 6 : 5));
    }
    // Backrest posts & slats with lit top
    for (const bx of [2, 10, 18]) {
      fillBox(vol, bx, 2, 5, bx + 1, 3, 11, 3);
    }
    fillBox(vol, 2, 2, 7, 19, 3, 8, (_x, y, z) => (y === 3 && z === 8 ? 5 : 4));
    fillBox(vol, 2, 2, 10, 19, 3, 11, (_x, _y, z) => (z === 11 ? 6 : 5));
    propModels.bench_wood = buildSliceSheet(vol, pal);
  }

  // 11. warehouse_ext (36x36x34)
  {
    const w = 36, h = 36, zc = 34;
    const pal = [
      null,
      '#2B1B12',            // 1 dark doorway/window recess
      '#6B645C', '#968D82', // 2..3 stone foundation
      '#5E3B22', '#8C5B35', // 4..5 timber beams & crates
      '#D9CBB3', '#EFE5D0', // 6..7 cream adobe & grain sacks
      '#B84A27', '#DF6D40'  // 8..9 terracotta roof
    ];
    const vol = makeVol(w, h, zc);
    const cx = 17.5, cy = 14.0;
    // Stone foundation & ground floor
    fillBox(vol, 5, 4, 0, 30, 24, 1, 2);
    fillBox(vol, 5, 4, 0, 30, 24, 4, (x, y, z) => {
      if (x >= 7 && x <= 28 && y >= 6 && y <= 22 && z >= 2) return 0;
      if (y >= 23 && x >= 14 && x <= 21 && z >= 2) return 0;
      return (x - cx) + (y - cy) + z > 2 ? 3 : 2;
    });
    // Loading step in front of doorway
    fillBox(vol, 13, 25, 0, 22, 26, 1, (_x, _y, z) => (z === 1 ? 3 : 2));
    // Cream adobe walls + timber corner/mid beams
    for (let z = 5; z <= 19; z++) {
      for (let y = 4; y <= 24; y++) {
        for (let x = 5; x <= 30; x++) {
          const outer = x <= 6 || x >= 29 || y <= 5 || y >= 23;
          if (!outer) continue;
          // Double wooden doorway
          if (y >= 23 && x >= 14 && x <= 21 && z <= 15) {
            if (x === 14 || x === 21 || z === 15) vol[z][y][x] = 4;
            else if (y === 23) vol[z][y][x] = (x === 17 || x === 18) ? 1 : 5;
            continue;
          }
          // Side windows
          if ((x <= 6 || x >= 29) && y >= 12 && y <= 15 && z >= 10 && z <= 14) {
            vol[z][y][x] = (y === 12 || y === 15 || z === 10 || z === 14) ? 4 : 1;
            continue;
          }
          const beam = ((x <= 6 || x >= 29 || x === 17 || x === 18) && (y <= 5 || y >= 23)) ||
                       ((x <= 6 || x >= 29) && (y === 4 || y === 24)) || z >= 18;
          if (beam) {
            vol[z][y][x] = ((x - cx) + (y - cy) > 0) ? 5 : 4;
          } else {
            vol[z][y][x] = ((x - cx) + (y - cy) + (z - 10) > 0) ? 7 : 6;
          }
        }
      }
    }
    // Terracotta gable roof (z=20..33) with adobe gable triangles
    for (let z = 20; z <= 33; z++) {
      const halfY = Math.max(0.8, 12.2 - (z - 20) * 0.9);
      for (let y = 0; y < h; y++) {
        const dy = y - cy;
        if (Math.abs(dy) > halfY) continue;
        for (let x = 3; x <= 32; x++) {
          if (z >= 32 && Math.abs(dy) <= 0.8) {
            vol[z][y][x] = (z === 33) ? 5 : 4;
          } else if ((x === 5 || x === 6 || x === 29 || x === 30) && Math.abs(dy) < halfY - 1.2 && z < 32) {
            vol[z][y][x] = (x > cx) ? 7 : 6;
          } else {
            const rib = (x % 3 === 0) && z < 32;
            vol[z][y][x] = (dy > 0 && !rib) ? 9 : 8;
          }
        }
      }
    }
    // Wooden crates in front-left
    fillBox(vol, 6, 26, 0, 10, 30, 4, (x, y, z) =>
      (x === 6 || x === 10 || y === 26 || y === 30 || z === 0 || z === 4) ? 4 : 5
    );
    fillBox(vol, 8, 27, 5, 11, 30, 7, (x, y, z) =>
      (x === 8 || x === 11 || y === 27 || y === 30 || z === 7) ? 4 : 5
    );
    // Grain sacks in front-right
    fillEllipsoid(vol, 25.5, 28.0, 2.0, 2.2, 2.0, 2.5, (x, y, z) => (z === 4 ? 4 : (x + y > 53 ? 7 : 6)));
    fillEllipsoid(vol, 29.0, 28.5, 1.8, 2.0, 1.8, 2.2, (x, y, z) => (z === 3 ? 4 : (x + y > 57 ? 7 : 6)));
    fillEllipsoid(vol, 27.0, 31.0, 1.6, 1.9, 1.8, 2.0, (x, y, z) => (z === 3 ? 4 : 7));
    propModels.warehouse_ext = buildSliceSheet(vol, pal);
  }

  // 12. stall_smith (24x24x24)
  {
    const w = 24, h = 24, zc = 24;
    const pal = [
      null,
      '#54351E', '#875734', // 1..2 timber
      '#5E5955', '#8A837C', // 3..4 stone forge / anvil highlight
      '#2A303B',            // 5 dark iron anvil
      '#C85028', '#F2E6D0', // 6..7 terracotta & cream awning
      '#F97316', '#FACC15'  // 8..9 glowing embers
    ];
    const vol = makeVol(w, h, zc);
    buildStallShell(vol, 1, 2, 3, 4, 6, 7, 1);
    // Stone forge (back-left)
    fillBox(vol, 3, 3, 0, 10, 10, 7, (x, y, z) => (x + y + z > 17 ? 4 : 3));
    fillBox(vol, 5, 8, 4, 8, 10, 6, (_x, y, z) => (z === 4 && y <= 9 ? 9 : 8));
    fillBox(vol, 4, 4, 8, 8, 8, 12, (x, y, z) => (x + y + z > 21 ? 4 : 3));
    fillBox(vol, 5, 5, 13, 7, 7, 16, 3);
    // Dark iron anvil (front-right)
    fillBox(vol, 15, 14, 0, 18, 17, 3, (x, y) => (x + y > 31 ? 2 : 1));
    fillBox(vol, 15, 15, 4, 17, 16, 4, 5);
    fillBox(vol, 13, 14, 5, 19, 17, 6, (_x, _y, z) => (z === 6 ? 4 : 5));
    fillBox(vol, 14, 15, 7, 18, 16, 7, 4);
    propModels.stall_smith = buildSliceSheet(vol, pal);
  }

  // 13. stall_oven (24x24x24)
  {
    const w = 24, h = 24, zc = 24;
    const pal = [
      null,
      '#54351E', '#8C5A34', // 1..2 timber
      '#A8643B', '#CF8451', // 3..4 clay oven
      '#D97706', '#F5E7CE', // 5..6 ochre & cream awning
      '#F97316', '#FACC15', // 7..8 oven glow & golden loaves
      '#78716C'             // 9 stone hearth base
    ];
    const vol = makeVol(w, h, zc);
    buildStallShell(vol, 1, 2, 9, 4, 5, 6, 3);
    // Domed clay bread oven (back-left)
    fillBox(vol, 3, 3, 0, 12, 12, 3, 9);
    for (let z = 4; z <= 13; z++) {
      const r = 5.0 - Math.max(0, z - 6) * 0.58;
      fillDisc(vol, 7.5, 7.5, z, z, r, 0, (x, y) => (x + y + z > 22 ? 4 : 3));
    }
    fillDisc(vol, 7.5, 7.5, 14, 16, 1.3, 0, 3);
    // Glowing oven mouth
    fillBox(vol, 6, 10, 4, 9, 12, 7, (_x, y, z) => (z === 4 || y <= 11 ? 8 : 7));
    // Baker's counter with golden loaves (front-right)
    fillBox(vol, 13, 12, 0, 20, 18, 6, (x, y, z) => (z === 6 || x + y > 32 ? 2 : 1));
    fillEllipsoid(vol, 15.2, 15.0, 7.2, 1.4, 1.1, 1.1, (_x, _y, z) => (z >= 8 ? 8 : 5));
    fillEllipsoid(vol, 18.2, 16.2, 7.2, 1.4, 1.1, 1.1, (_x, _y, z) => (z >= 8 ? 8 : 5));
    propModels.stall_oven = buildSliceSheet(vol, pal);
  }

  // 14. stall_kiln (24x24x24)
  {
    const w = 24, h = 24, zc = 24;
    const pal = [
      null,
      '#5E2B20', '#8F4231', '#B85A42', // 1..3 brick beehive
      '#262322', '#44403C',            // 4..5 charcoal / soot
      '#5C3A21', '#B57B48',            // 6..7 firewood & cut ends
      '#EA580C', '#FACC15'             // 8..9 glowing fire
    ];
    const vol = makeVol(w, h, zc);
    const cx = 10.5, cy = 10.0;
    fillBox(vol, 2, 2, 0, 21, 21, 0, (x, y) => (x + y > 24 ? 5 : 4));
    // Beehive brick dome
    for (let z = 1; z <= 17; z++) {
      const r = z <= 4 ? 7.2 : Math.max(2.1, 7.2 - Math.pow((z - 4) / 13, 1.35) * 5.1);
      const band = ((z % 3 === 0) ? -1.1 : 0.4);
      fillDisc(vol, cx, cy, z, z, r, 0, (x, y) => shade3([1, 2, 3], x - cx, y - cy, band, 2.0));
    }
    // Chimney
    fillDisc(vol, cx, cy, 18, 23, 2.2, 1.0, (x, y, z) => (z >= 22 ? 4 : shade3([1, 2, 3], x - cx, y - cy, 0, 1.2)));
    fillDisc(vol, cx, cy, 18, 21, 0.9, 0, 4);
    // Glowing stoking mouth
    fillBox(vol, 9, 14, 1, 12, 17, 5, (_x, y, z) => (z <= 2 || y <= 15 ? 9 : 8));
    // Charcoal pile (front-left)
    fillEllipsoid(vol, 5.2, 19.5, 1.4, 2.6, 2.4, 2.2, (_x, _y, z) => (z >= 3 ? 5 : 4));
    // Firewood stack (front-right)
    for (const [lx, lz] of [[16, 1], [19, 1], [17.5, 3.5]]) {
      fillBox(vol, lx, 15, lz, lx + 2, 20, lz + 1, (_x, y) => (y === 20 || y === 15 ? 7 : 6));
    }
    propModels.stall_kiln = buildSliceSheet(vol, pal);
  }

  // 15. stall_mason (24x24x24)
  {
    const w = 24, h = 24, zc = 24;
    const pal = [
      null,
      '#54351E', '#8C5A34',            // 1..2 timber
      '#3B526B', '#527394', '#F2E7D3', // 3..5 slate-blue & cream awning
      '#6E6A66', '#99948E', '#C7C1B8', '#E0DBD1' // 6..9 dressed stone blocks
    ];
    const vol = makeVol(w, h, zc);
    buildStallShell(vol, 1, 2, 6, 7, 4, 5, 3);
    // Stonecutting workbench (back-left)
    fillBox(vol, 4, 5, 0, 12, 12, 6, (x, y, z) => (z >= 5 || x + y > 18 ? 2 : 1));
    fillBox(vol, 5, 6, 7, 10, 10, 9, (x, y, z) => (z === 9 ? 9 : shade3([6, 7, 8], x - 7.5, y - 8, z - 7, 1.2)));
    fillBox(vol, 11, 8, 7, 11, 10, 7, 3);
    // Dressed stone blocks stacked (front-right)
    fillBox(vol, 14, 13, 0, 19, 18, 3, (x, y, z) => (z === 3 ? 9 : shade3([6, 7, 8], x - 16.5, y - 15.5, z - 1, 1.2)));
    fillBox(vol, 15, 14, 4, 18, 17, 6, (x, y, z) => (z === 6 ? 9 : shade3([6, 7, 8], x - 16.5, y - 15.5, z - 4, 1.0)));
    fillBox(vol, 14, 19, 0, 17, 21, 2, (_x, _y, z) => (z === 2 ? 8 : 7));
    propModels.stall_mason = buildSliceSheet(vol, pal);
  }

  // 16. stall_carpenter (24x24x24)
  {
    const w = 24, h = 24, zc = 24;
    const pal = [
      null,
      '#52321C', '#82512E', '#B37846', '#D9A76C', // 1..4 timber & fresh-planed planks
      '#255E37', '#37874D', '#F2E7D3',            // 5..7 forest-green & cream awning
      '#64748B'                                   // 8 steel saw
    ];
    const vol = makeVol(w, h, zc);
    buildStallShell(vol, 1, 2, 1, 2, 6, 7, 5);
    // Carpenter's workbench (back-left)
    fillBox(vol, 4, 4, 0, 13, 10, 6, (x, y, z) => (z >= 5 ? 3 : (x + y > 16 ? 2 : 1)));
    fillBox(vol, 5, 6, 7, 11, 7, 7, 4);
    fillBox(vol, 9, 8, 7, 12, 8, 7, 8);
    setVox(vol, 12, 9, 7, 2);
    // Stacked timber planks (front-right)
    for (const pz of [1, 3, 5]) {
      fillBox(vol, 13, 13, pz, 20, 19, pz + 1, (x, y, z) =>
        (x === 20 || y === 19) ? 4 : (z > pz ? 3 : 2)
      );
      fillBox(vol, 14, 13, pz + 2, 14, 19, pz + 2, 1);
      fillBox(vol, 19, 13, pz + 2, 19, 19, pz + 2, 1);
    }
    propModels.stall_carpenter = buildSliceSheet(vol, pal);
  }

  // 17. lumber_yard (24x24x18)
  {
    const w = 24, h = 24, zc = 18;
    const pal = [
      null,
      '#4D2D19', '#784829', '#A3663B', // 1..3 bark & wooden rack
      '#D9A86C', '#F0D09C',            // 4..5 bright light-wood cut ends
      '#64748B', '#CBD5E1',            // 6..7 steel axe blade
      '#8B6F47'                        // 8 woodchips base
    ];
    const vol = makeVol(w, h, zc);
    fillBox(vol, 2, 3, 0, 15, 13, 0, 8);
    // Rack skids & uprights
    fillBox(vol, 2, 3, 0, 3, 13, 1, 1);
    fillBox(vol, 14, 3, 0, 15, 13, 1, 1);
    for (const [rx, ry] of [[2, 3], [14, 3], [2, 12], [14, 12]]) {
      fillBox(vol, rx, ry, 0, rx + 1, ry + 1, 14, (x, y, z) => (x + y + z > 18 ? 3 : 2));
    }
    // Pyramid stack of logs with bright cut ends
    const logs = [
      [5.0, 3.5], [8.0, 3.5], [11.0, 3.5],
      [6.5, 6.5], [9.5, 6.5],
      [8.0, 9.5]
    ];
    for (const [ly, lz] of logs) {
      for (let z = Math.floor(lz - 1.5); z <= Math.ceil(lz + 1.5); z++) {
        for (let y = Math.floor(ly - 1.5); y <= Math.ceil(ly + 1.5); y++) {
          const d = Math.hypot(y - ly, z - lz);
          if (d > 1.55) continue;
          for (let x = 1; x <= 16; x++) {
            if (x === 1 || x === 16) {
              vol[z][y][x] = d < 0.85 ? 5 : 4;
            } else {
              vol[z][y][x] = (z > lz || y > ly) ? 2 : 1;
            }
          }
        }
      }
    }
    // Chopping stump + axe blade (front-right)
    const sx = 18.5, sy = 17.5;
    fillDisc(vol, sx, sy, 0, 1, 3.4, 0, (x, y) => (x + y > 36 ? 2 : 1));
    fillDisc(vol, sx, sy, 2, 5, 2.9, 0, (x, y) => (x + y > 36 ? 2 : 1));
    fillDisc(vol, sx, sy, 6, 6, 2.9, 0, (_x, _y, _z, d) => (d < 1.6 ? 5 : 4));
    // Axe blade & handle
    fillBox(vol, 17, 17, 7, 19, 17, 9, (_x, _y, z) => (z === 7 ? 7 : 6));
    for (let t = 0; t <= 5; t++) {
      setVox(vol, 18 + Math.round(t * 0.6), 17 + Math.round(t * 0.4), 9 + t, t > 3 ? 3 : 2);
    }
    propModels.lumber_yard = buildSliceSheet(vol, pal);
  }
})();
