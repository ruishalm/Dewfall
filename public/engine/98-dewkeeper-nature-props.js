/**
 * DewKeeper Cozy Nature & Village Micro-Props (v0.8.40)
 * Self-contained sprite-stacked voxel builders matching the cozy Chibi & House palette.
 * Exposes window.DewKeeperNatureProps = { buildAll(buildSliceSheetFromVoxels) }.
 */
(function (global) {
  'use strict';

  // Deterministic 32-bit integer hash for organic voxel jitter
  function hash3(x, y, z, seed) {
    var h = (x * 374761393 + y * 668265263 + z * 2147483647 + (seed || 0) * 1597334677) | 0;
    h = ((h ^ (h >>> 13)) * 1274126177) | 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function makeVol(w, h, count) {
    var vol = new Array(count);
    for (var z = 0; z < count; z++) {
      vol[z] = new Uint8Array(w * h);
    }
    return {
      w: w,
      h: h,
      count: count,
      vol: vol,
      put: function (x, y, z, c) {
        var xi = Math.round(x);
        var yi = Math.round(y);
        var zi = Math.round(z);
        if (xi < 0 || xi >= w || yi < 0 || yi >= h || zi < 0 || zi >= count) return;
        vol[zi][yi * w + xi] = c;
      },
      get: function (x, y, z) {
        var xi = Math.round(x);
        var yi = Math.round(y);
        var zi = Math.round(z);
        if (xi < 0 || xi >= w || yi < 0 || yi >= h || zi < 0 || zi >= count) return 0;
        return vol[zi][yi * w + xi];
      },
      box: function (x0, y0, z0, x1, y1, z1, c) {
        var xa = Math.max(0, Math.floor(Math.min(x0, x1)));
        var xb = Math.min(w - 1, Math.ceil(Math.max(x0, x1)));
        var ya = Math.max(0, Math.floor(Math.min(y0, y1)));
        var yb = Math.min(h - 1, Math.ceil(Math.max(y0, y1)));
        var za = Math.max(0, Math.floor(Math.min(z0, z1)));
        var zb = Math.min(count - 1, Math.ceil(Math.max(z0, z1)));
        for (var z = za; z <= zb; z++) {
          var row = vol[z];
          for (var y = ya; y <= yb; y++) {
            for (var x = xa; x <= xb; x++) {
              row[y * w + x] = typeof c === 'function' ? c(x, y, z) : c;
            }
          }
        }
      },
      disc: function (cx, cy, z, r, c) {
        var r2 = r * r;
        var ri = Math.ceil(r);
        var zi = Math.round(z);
        if (zi < 0 || zi >= count) return;
        var row = vol[zi];
        for (var dy = -ri; dy <= ri; dy++) {
          for (var dx = -ri; dx <= ri; dx++) {
            if (dx * dx + dy * dy <= r2) {
              var px = Math.round(cx + dx);
              var py = Math.round(cy + dy);
              if (px >= 0 && px < w && py >= 0 && py < h) {
                row[py * w + px] = typeof c === 'function' ? c(px, py, zi, dx, dy) : c;
              }
            }
          }
        }
      },
      ellip: function (cx, cy, cz, rx, ry, rz, cFn) {
        var x0 = Math.max(0, Math.floor(cx - rx));
        var x1 = Math.min(w - 1, Math.ceil(cx + rx));
        var y0 = Math.max(0, Math.floor(cy - ry));
        var y1 = Math.min(h - 1, Math.ceil(cy + ry));
        var z0 = Math.max(0, Math.floor(cz - rz));
        var z1 = Math.min(count - 1, Math.ceil(cz + rz));
        for (var z = z0; z <= z1; z++) {
          var dz = (z - cz) / (rz || 1);
          var row = vol[z];
          for (var y = y0; y <= y1; y++) {
            var dy = (y - cy) / (ry || 1);
            for (var x = x0; x <= x1; x++) {
              var dx = (x - cx) / (rx || 1);
              var d = dx * dx + dy * dy + dz * dz;
              if (d <= 1.0) {
                var col = typeof cFn === 'function' ? cFn(x, y, z, dx, dy, dz, d) : cFn;
                if (col) row[y * w + x] = col;
              }
            }
          }
        }
      }
    };
  }

  // Sunlit top-left-front 3-tone shading helper for foliage & organic masses
  function tone3(darkIdx, midIdx, lightIdx, x, y, z, cx, cy, cz, rx, ry, rz, seed) {
    var nx = (x - cx) / (rx || 1);
    var ny = (y - cy) / (ry || 1);
    var nz = (z - cz) / (rz || 1);
    var light = nz * 0.65 - nx * 0.25 - ny * 0.25 + (hash3(x, y, z, seed) - 0.5) * 0.28;
    if (light > 0.22) return lightIdx;
    if (light < -0.18) return darkIdx;
    return midIdx;
  }

  // Organic puff blob (clumpy foliage mass with airy rim noise)
  function puff(v, cx, cy, cz, rx, ry, rz, darkIdx, midIdx, lightIdx, seed, trimOuter) {
    var x0 = Math.max(0, Math.floor(cx - rx));
    var x1 = Math.min(v.w - 1, Math.ceil(cx + rx));
    var y0 = Math.max(0, Math.floor(cy - ry));
    var y1 = Math.min(v.h - 1, Math.ceil(cy + ry));
    var z0 = Math.max(0, Math.floor(cz - rz));
    var z1 = Math.min(v.count - 1, Math.ceil(cz + rz));
    var lim = trimOuter || 1.0;
    for (var z = z0; z <= z1; z++) {
      var dz = (z - cz) / (rz || 1);
      for (var y = y0; y <= y1; y++) {
        var dy = (y - cy) / (ry || 1);
        for (var x = x0; x <= x1; x++) {
          var dx = (x - cx) / (rx || 1);
          var jitter = (hash3(x, y, z, seed) - 0.5) * 0.24;
          var dist = dx * dx + dy * dy + dz * dz + jitter;
          if (dist <= lim) {
            v.put(x, y, z, tone3(darkIdx, midIdx, lightIdx, x, y, z, cx, cy, cz, rx, ry, rz, seed));
          }
        }
      }
    }
  }

  // Tapered organic trunk/branch segment from (x0,y0,z0,r0) to (x1,y1,z1,r1)
  function trunkSeg(v, x0, y0, z0, r0, x1, y1, z1, r1, darkIdx, midIdx, lightIdx, seed) {
    var steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)) * 2));
    for (var i = 0; i <= steps; i++) {
      var t = i / steps;
      var cx = x0 + (x1 - x0) * t;
      var cy = y0 + (y1 - y0) * t;
      var cz = z0 + (z1 - z0) * t;
      var r = r0 + (r1 - r0) * t;
      var ri = Math.ceil(r + 0.5);
      for (var dz = -1; dz <= 1; dz++) {
        var z = Math.round(cz + dz * 0.5);
        for (var dy = -ri; dy <= ri; dy++) {
          for (var dx = -ri; dx <= ri; dx++) {
            if (dx * dx + dy * dy <= r * r + 0.15) {
              var px = Math.round(cx + dx);
              var py = Math.round(cy + dy);
              var n = hash3(px, py, z, seed);
              var shade = (-dx - dy) * 0.35 + (n - 0.5) * 0.4;
              var col = shade > 0.22 ? lightIdx : shade < -0.2 ? darkIdx : midIdx;
              v.put(px, py, z, col);
            }
          }
        }
      }
    }
  }

  // Scatter fruit/flower accents onto existing foliage surface voxels
  function scatterCrownAccents(v, cIndices, paletteSetIdx, minZ, maxZ, chance, seed) {
    for (var z = minZ; z <= maxZ && z < v.count - 1; z++) {
      for (var y = 1; y < v.h - 1; y++) {
        for (var x = 1; x < v.w - 1; x++) {
          var cur = v.get(x, y, z);
          if (cur === 0) continue;
          var match = false;
          for (var k = 0; k < cIndices.length; k++) {
            if (cur === cIndices[k]) { match = true; break; }
          }
          if (!match) continue;
          // Only on visible outer rim (exposed top or side)
          var exposed = v.get(x, y, z + 1) === 0 || v.get(x + 1, y, z) === 0 || v.get(x - 1, y, z) === 0 || v.get(x, y + 1, z) === 0;
          if (exposed && hash3(x, y, z, seed) < chance) {
            v.put(x, y, z, paletteSetIdx);
          }
        }
      }
    }
  }

  // Shared root flare at ground level
  function drawRootFlare(v, cx, cy, baseR, darkIdx, midIdx, seed) {
    var dirs = [[1, 0.3], [-1, -0.2], [0.2, 1], [-0.3, -1]];
    for (var i = 0; i < dirs.length; i++) {
      var dx = dirs[i][0];
      var dy = dirs[i][1];
      trunkSeg(v, cx, cy, 2, baseR * 0.8, cx + dx * (baseR + 1.6), cy + dy * (baseR + 1.4), 0, baseR * 0.45, darkIdx, midIdx, midIdx, seed + i * 7);
    }
  }

  function countNonEmpty(v) {
    var total = 0;
    for (var z = 0; z < v.count; z++) {
      var row = v.vol[z];
      for (var i = 0; i < row.length; i++) {
        if (row[i] !== 0) total++;
      }
    }
    return total;
  }

  // ── 1. ALGAROBA (Mesquite / Umbrella Thorn) ────────────────────────────────
  function buildAlgaroba(hasFruit) {
    // Pal: 1=barkD, 2=barkM, 3=barkL, 4=leafD, 5=leafM, 6=leafL, 7=podGold, 8=podAmber
    var pal = [
      'rgba(0,0,0,0)',
      '#4A3327', '#6B4C38', '#87634B',
      '#496437', '#67894A', '#8AAF64',
      '#E2BA5A', '#F3D882'
    ];
    var v = makeVol(24, 24, 28);
    var cx = 11.5, cy = 11.5;
    drawRootFlare(v, cx, cy, 2.2, 1, 2, 11);
    trunkSeg(v, cx, cy, 0, 2.3, cx - 0.6, cy + 0.4, 9, 1.7, 1, 2, 3, 12);
    // Forking limbs for classic umbrella mesquite silhouette
    trunkSeg(v, cx - 0.6, cy + 0.4, 8, 1.5, cx - 4.2, cy - 2.0, 14, 1.0, 1, 2, 3, 13);
    trunkSeg(v, cx - 0.6, cy + 0.4, 8, 1.5, cx + 4.4, cy + 1.6, 14, 1.0, 1, 2, 3, 14);
    trunkSeg(v, cx - 0.4, cy + 0.2, 9, 1.2, cx + 0.5, cy - 4.0, 15, 0.9, 1, 2, 3, 15);
    // Wide layered flat-ish umbrella puffs
    puff(v, cx - 4.2, cy - 1.8, 17.5, 5.8, 5.2, 3.2, 4, 5, 6, 101, 0.98);
    puff(v, cx + 4.2, cy + 1.5, 17.2, 5.8, 5.4, 3.2, 4, 5, 6, 102, 0.98);
    puff(v, cx + 0.4, cy - 4.0, 18.5, 5.4, 4.8, 3.2, 4, 5, 6, 103, 0.98);
    puff(v, cx - 0.5, cy + 3.8, 18.0, 5.2, 4.8, 3.0, 4, 5, 6, 104, 0.98);
    puff(v, cx, cy, 20.0, 6.2, 5.8, 3.3, 4, 5, 6, 105, 0.95);
    if (hasFruit) {
      scatterCrownAccents(v, [5, 6], 7, 14, 24, 0.09, 111);
      scatterCrownAccents(v, [6], 8, 17, 25, 0.06, 112);
    }
    return {
      v: v, pal: pal,
      meta: {
        kind: 'tree', crownR: 13, trunkR: 3.4, h: 28, zCut: 12,
        hp: 75, dropKey: 'wood', drops: hasFruit ? ['wood', 'herb'] : ['wood'],
        leafColors: ['#67894A', '#8AAF64', '#496437'],
        chopColors: ['#6B4C38', '#87634B']
      }
    };
  }

  // ── 2. SALGUEIRO (Weeping Willow) ──────────────────────────────────────────
  function buildSalgueiro(hasFruit) {
    // Pal: 1=barkD, 2=barkM, 3=barkL, 4=leafD, 5=leafM, 6=leafL, 7=catkinGold, 8=catkinLime
    var pal = [
      'rgba(0,0,0,0)',
      '#3F2E23', '#5C4332', '#7A5B44',
      '#2E6648', '#468E62', '#6FB680',
      '#EBD06D', '#B6E07B'
    ];
    var v = makeVol(24, 24, 30);
    var cx = 11.5, cy = 11.5;
    drawRootFlare(v, cx, cy, 2.5, 1, 2, 21);
    trunkSeg(v, cx, cy, 0, 2.6, cx + 0.5, cy - 0.4, 13, 1.8, 1, 2, 3, 22);
    trunkSeg(v, cx + 0.4, cy - 0.4, 12, 1.4, cx - 2.6, cy + 1.8, 18, 1.0, 1, 2, 3, 23);
    trunkSeg(v, cx + 0.4, cy - 0.4, 12, 1.4, cx + 2.8, cy - 1.5, 18, 1.0, 1, 2, 3, 24);
    // Lush dome crown
    puff(v, cx, cy, 22.0, 7.6, 7.4, 5.0, 4, 5, 6, 201, 0.98);
    puff(v, cx - 3.2, cy + 2.0, 20.5, 4.8, 4.6, 4.0, 4, 5, 6, 202, 0.98);
    puff(v, cx + 3.0, cy - 2.0, 20.5, 4.8, 4.6, 4.0, 4, 5, 6, 203, 0.98);
    // Trailing weeping vine curtains around the perimeter
    var numStrands = 20;
    for (var s = 0; s < numStrands; s++) {
      var ang = (s / numStrands) * Math.PI * 2 + (hash3(s, 3, 7, 250) - 0.5) * 0.25;
      var rad = 6.2 + hash3(s, 1, 2, 251) * 1.8;
      var sx = Math.round(cx + Math.cos(ang) * rad);
      var sy = Math.round(cy + Math.sin(ang) * rad);
      var zBottom = 6 + Math.floor(hash3(s, 4, 5, 252) * 5);
      for (var z = 19; z >= zBottom; z--) {
        var col = z > 15 ? 5 : (hash3(sx, sy, z, 253) > 0.4 ? 4 : 6);
        v.put(sx, sy, z, col);
        if (z % 3 === 0) {
          v.put(sx + (hash3(s, z, 9, 254) > 0.5 ? 1 : -1), sy, z, 4);
        }
      }
    }
    if (hasFruit) {
      scatterCrownAccents(v, [5, 6], 8, 10, 26, 0.08, 211);
      scatterCrownAccents(v, [6], 7, 16, 27, 0.06, 212);
    }
    return {
      v: v, pal: pal,
      meta: {
        kind: 'tree', crownR: 13.5, trunkR: 3.6, h: 30, zCut: 11,
        hp: 85, dropKey: 'wood', drops: hasFruit ? ['wood', 'herb'] : ['wood'],
        leafColors: ['#468E62', '#6FB680', '#2E6648'],
        chopColors: ['#5C4332', '#7A5B44']
      }
    };
  }

  // ── 3. CIPRESTE (Cozy Tiered Conical Cypress) ─────────────────────────────
  function buildCipreste(hasFruit) {
    // Pal: 1=barkD, 2=barkM, 3=barkL, 4=leafD, 5=leafM, 6=leafL, 7=coneTerra, 8=coneGold
    var pal = [
      'rgba(0,0,0,0)',
      '#472E23', '#674333', '#845843',
      '#244C42', '#366E5E', '#57967E',
      '#BA6A3E', '#E3A456'
    ];
    var v = makeVol(20, 20, 32);
    var cx = 9.5, cy = 9.5;
    drawRootFlare(v, cx, cy, 1.9, 1, 2, 31);
    trunkSeg(v, cx, cy, 0, 2.0, cx, cy, 18, 0.9, 1, 2, 3, 32);
    // Tiered conical pine puffs tapering cleanly upward
    var tiers = [
      { z: 9, rx: 6.2, ry: 6.2, rz: 3.2 },
      { z: 13.5, rx: 5.4, ry: 5.4, rz: 3.2 },
      { z: 18, rx: 4.4, ry: 4.4, rz: 3.0 },
      { z: 22.5, rx: 3.4, ry: 3.4, rz: 2.8 },
      { z: 26.5, rx: 2.2, ry: 2.2, rz: 2.6 },
      { z: 29.5, rx: 1.2, ry: 1.2, rz: 1.8 }
    ];
    for (var i = 0; i < tiers.length; i++) {
      var t = tiers[i];
      puff(v, cx, cy, t.z, t.rx, t.ry, t.rz, 4, 5, 6, 300 + i, 0.97);
    }
    if (hasFruit) {
      scatterCrownAccents(v, [5, 6], 7, 9, 27, 0.08, 311);
      scatterCrownAccents(v, [6], 8, 12, 28, 0.05, 312);
    }
    return {
      v: v, pal: pal,
      meta: {
        kind: 'tree', crownR: 11, trunkR: 3.2, h: 32, zCut: 10,
        hp: 80, dropKey: 'wood', drops: hasFruit ? ['wood', 'herb'] : ['wood'],
        leafColors: ['#366E5E', '#57967E', '#244C42'],
        chopColors: ['#674333', '#845843']
      }
    };
  }

  // ── 4. AROEIRA (Lush Round Brazilian Shade Tree) ───────────────────────────
  function buildAroeira(hasFruit) {
    // Pal: 1=barkD, 2=barkM, 3=barkL, 4=leafD, 5=leafM, 6=leafL, 7=berryRed, 8=berryCoral
    var pal = [
      'rgba(0,0,0,0)',
      '#4E3224', '#724936', '#94634A',
      '#396B38', '#52934B', '#7BC066',
      '#D64949', '#F07864'
    ];
    var v = makeVol(24, 24, 28);
    var cx = 11.5, cy = 11.5;
    drawRootFlare(v, cx, cy, 2.3, 1, 2, 41);
    trunkSeg(v, cx, cy, 0, 2.3, cx + 0.3, cy + 0.2, 11, 1.7, 1, 2, 3, 42);
    trunkSeg(v, cx + 0.3, cy + 0.2, 9, 1.3, cx - 2.4, cy - 1.5, 14, 1.0, 1, 2, 3, 43);
    trunkSeg(v, cx + 0.3, cy + 0.2, 9, 1.3, cx + 2.5, cy + 1.8, 14, 1.0, 1, 2, 3, 44);
    // Cozy overlapping rounded foliage puffs
    puff(v, cx, cy, 17.5, 6.8, 6.8, 5.2, 4, 5, 6, 401, 0.98);
    puff(v, cx - 3.6, cy - 1.6, 16.5, 4.4, 4.4, 3.8, 4, 5, 6, 402, 0.96);
    puff(v, cx + 3.6, cy + 1.8, 16.5, 4.4, 4.4, 3.8, 4, 5, 6, 403, 0.96);
    puff(v, cx + 1.8, cy - 3.4, 18.2, 4.2, 4.0, 3.6, 4, 5, 6, 404, 0.96);
    puff(v, cx - 1.4, cy + 3.4, 18.0, 4.2, 4.2, 3.6, 4, 5, 6, 405, 0.96);
    puff(v, cx, cy - 0.3, 22.0, 4.6, 4.6, 3.4, 4, 5, 6, 406, 0.95);
    if (hasFruit) {
      scatterCrownAccents(v, [5, 6], 7, 13, 24, 0.085, 411);
      scatterCrownAccents(v, [6], 8, 15, 25, 0.055, 412);
    }
    return {
      v: v, pal: pal,
      meta: {
        kind: 'tree', crownR: 13.5, trunkR: 3.4, h: 28, zCut: 11,
        hp: 80, dropKey: 'wood', drops: hasFruit ? ['wood', 'berry'] : ['wood'],
        leafColors: ['#52934B', '#7BC066', '#396B38'],
        chopColors: ['#724936', '#94634A']
      }
    };
  }

  // ── 5. COQUEIRO (Coconut Palm) ─────────────────────────────────────────────
  function buildCoconutPalm() {
    // Pal: 1=trunkD, 2=trunkM, 3=trunkL, 4=frondD, 5=frondM, 6=frondL, 7=coconut, 8=coconutHi
    var pal = [
      'rgba(0,0,0,0)',
      '#5A402E', '#7B5941', '#9B7558',
      '#39743D', '#589D53', '#84C66E',
      '#4E321F', '#744D31'
    ];
    var v = makeVol(24, 24, 32);
    var cx = 11.5, cy = 11.5;
    // Gently curving ringed palm trunk
    var topX = cx + 1.8, topY = cy - 1.2, topZ = 24;
    for (var z = 0; z <= topZ; z++) {
      var t = z / topZ;
      var px = cx + Math.sin(t * Math.PI * 0.6) * 2.1;
      var py = cy - Math.sin(t * Math.PI * 0.5) * 1.4;
      var r = 1.9 - t * 0.65;
      var ringTone = (z % 3 === 0) ? 1 : (z % 3 === 1 ? 2 : 3);
      v.disc(px, py, z, r, function (gx, gy, gz, dx, dy) {
        if (dx + dy < -0.5 && ringTone !== 1) return 3;
        return ringTone;
      });
    }
    // Clustered coconuts nestled beneath frond hub
    var nutOffsets = [[-1.5, 0.5], [1.4, -0.6], [0.2, 1.5], [-0.4, -1.4]];
    for (var n = 0; n < nutOffsets.length; n++) {
      v.ellip(topX + nutOffsets[n][0], topY + nutOffsets[n][1], topZ - 1.2, 1.3, 1.3, 1.3, function (x, y, z, dx, dy, dz) {
        return dz > 0.2 ? 8 : 7;
      });
    }
    // 7 arching tropical palm fronds radiating cleanly
    var fronds = 7;
    for (var f = 0; f < fronds; f++) {
      var ang = (f / fronds) * Math.PI * 2 + 0.25;
      var ca = Math.cos(ang), sa = Math.sin(ang);
      var pxn = -sa, pyn = ca; // perpendicular in XY
      var len = 9.5;
      for (var s = 0; s <= 18; s++) {
        var u = s / 18;
        var dist = u * len;
        var fz = topZ + 0.8 + Math.sin(u * Math.PI * 0.85) * 3.4 - u * u * 4.4;
        var fx = topX + ca * dist;
        var fy = topY + sa * dist;
        var halfW = Math.sin(u * Math.PI) * 1.65 + 0.35;
        var wi = Math.ceil(halfW);
        for (var w = -wi; w <= wi; w++) {
          if (Math.abs(w) <= halfW) {
            var bx = fx + pxn * w;
            var by = fy + pyn * w;
            var col = w === 0 ? (u < 0.5 ? 6 : 5) : (u > 0.75 || Math.abs(w) > 1.0 ? 4 : (fz > topZ + 1.5 ? 6 : 5));
            v.put(bx, by, fz, col);
            if (Math.abs(w) <= 0.8) v.put(bx, by, fz - 0.6, 4);
          }
        }
      }
    }
    return {
      v: v, pal: pal,
      meta: {
        kind: 'tree', crownR: 12.5, trunkR: 3.0, h: 32, zCut: 16,
        hp: 75, dropKey: 'wood', drops: ['wood', 'coconut'],
        leafColors: ['#589D53', '#84C66E', '#39743D'],
        chopColors: ['#7B5941', '#9B7558']
      }
    };
  }

  // ── 6. ÁRVORE SECA (Weathered Desert Snag) ─────────────────────────────────
  function buildDeadTree() {
    // Pal: 1=barkD, 2=barkM, 3=barkL, 4=hollowD
    var pal = ['rgba(0,0,0,0)', '#4A4039', '#6B5D52', '#8F8073', '#2D2420'];
    var v = makeVol(20, 20, 24);
    var cx = 9.5, cy = 9.5;
    drawRootFlare(v, cx, cy, 2.0, 1, 2, 61);
    trunkSeg(v, cx, cy, 0, 2.1, cx - 0.8, cy + 0.5, 11, 1.4, 1, 2, 3, 62);
    // Crooked asymmetric bare branches
    trunkSeg(v, cx - 0.8, cy + 0.5, 10, 1.2, cx - 4.8, cy - 2.6, 17, 0.6, 1, 2, 3, 63);
    trunkSeg(v, cx - 3.2, cy - 1.4, 14, 0.7, cx - 5.5, cy + 0.4, 19, 0.45, 1, 2, 3, 64);
    trunkSeg(v, cx - 0.7, cy + 0.4, 11, 1.1, cx + 4.2, cy + 2.4, 18, 0.55, 1, 2, 3, 65);
    trunkSeg(v, cx + 2.2, cy + 1.5, 15, 0.65, cx + 4.8, cy - 0.8, 21, 0.4, 1, 2, 3, 66);
    trunkSeg(v, cx - 0.8, cy + 0.5, 11, 0.9, cx + 0.6, cy - 3.6, 16, 0.5, 1, 2, 3, 67);
    return {
      v: v, pal: pal,
      meta: {
        kind: 'dead_tree', crownR: 7.5, trunkR: 3.0, h: 24, zCut: 12,
        hp: 45, dropKey: 'wood', drops: ['wood'],
        leafColors: ['#8F8073', '#6B5D52'],
        chopColors: ['#6B5D52', '#8F8073']
      }
    };
  }

  // ── 7. TOCO DE ÁRVORE (Tree Stump with Rings & Moss) ───────────────────────
  function buildTreeStump() {
    // Pal: 1=barkD, 2=barkM, 3=barkL, 4=heartM, 5=heartL, 6=mossD, 7=mossL
    var pal = ['rgba(0,0,0,0)', '#4A3123', '#6B4834', '#8A6148', '#CFA676', '#E8CA9C', '#4D7C3C', '#7BB458'];
    var v = makeVol(14, 14, 10);
    var cx = 6.5, cy = 6.5;
    drawRootFlare(v, cx, cy, 2.8, 1, 2, 71);
    for (var z = 0; z <= 6; z++) {
      var r = 3.2 - z * 0.14;
      v.disc(cx, cy, z, r, function (x, y, gz, dx, dy) {
        var d = Math.sqrt(dx * dx + dy * dy);
        if (gz >= 5 && d < r - 0.85) {
          return (Math.round(d * 2) % 2 === 0) ? 5 : 4;
        }
        return (-dx - dy > 0.6) ? 3 : (dx + dy > 0.8 ? 1 : 2);
      });
    }
    // Cozy moss patch & sprouting twig on one edge
    v.ellip(cx + 2.4, cy + 1.2, 2.2, 1.3, 1.3, 1.4, function (x, y, z, dx, dy, dz) {
      return dz > 0 ? 7 : 6;
    });
    v.put(cx + 2.6, cy + 1.4, 4, 7);
    v.put(cx + 3.0, cy + 1.5, 5, 7);
    return {
      v: v, pal: pal,
      meta: {
        kind: 'stump', crownR: 4.5, trunkR: 3.6, h: 10,
        hp: 30, dropKey: 'wood', drops: ['wood'],
        chopColors: ['#6B4834', '#CFA676']
      }
    };
  }

  // ── 8-11. ARBUSTOS (Green, Bloom, Fruit, Dry) ──────────────────────────────
  function buildBush(variant) {
    // variant: 'green' | 'bloom' | 'fruit' | 'dry'
    var pal;
    if (variant === 'dry') {
      pal = ['rgba(0,0,0,0)', '#5D4830', '#876B46', '#B39362', '#CBB07D', '#6D5438', '#4A3925'];
    } else if (variant === 'bloom') {
      pal = ['rgba(0,0,0,0)', '#345D33', '#4E8646', '#79B464', '#FFF2DA', '#F4939E', '#F5D25E'];
    } else if (variant === 'fruit') {
      pal = ['rgba(0,0,0,0)', '#2D5836', '#457F49', '#6DAE65', '#C83546', '#EF5D66', '#92293D'];
    } else {
      pal = ['rgba(0,0,0,0)', '#315A32', '#4C8545', '#76B362', '#8FD075', '#5C4430', '#4A3525'];
    }
    var v = makeVol(14, 14, 12);
    var cx = 6.5, cy = 6.5;
    // Small woody core stem
    v.disc(cx, cy, 0, 1.8, 1);
    v.disc(cx, cy, 1, 1.4, 1);
    // Plump multi-lobed bush silhouette
    var seed = variant === 'dry' ? 85 : (variant === 'bloom' ? 82 : (variant === 'fruit' ? 83 : 81));
    puff(v, cx, cy, 4.8, 4.4, 4.4, 3.6, 1, 2, 3, seed, 0.98);
    puff(v, cx - 2.3, cy + 1.2, 4.2, 3.2, 3.0, 2.8, 1, 2, 3, seed + 1, 0.96);
    puff(v, cx + 2.4, cy - 1.1, 4.4, 3.2, 3.0, 2.8, 1, 2, 3, seed + 2, 0.96);
    puff(v, cx + 0.4, cy + 2.2, 4.6, 3.0, 2.8, 2.7, 1, 2, 3, seed + 3, 0.96);
    puff(v, cx - 0.3, cy - 0.4, 7.2, 3.2, 3.2, 2.3, 1, 2, 3, seed + 4, 0.95);

    if (variant === 'bloom') {
      scatterCrownAccents(v, [2, 3], 4, 3, 9, 0.08, 821);
      scatterCrownAccents(v, [2, 3], 5, 4, 10, 0.07, 822);
      scatterCrownAccents(v, [3], 6, 5, 10, 0.04, 823);
    } else if (variant === 'fruit') {
      scatterCrownAccents(v, [2, 3], 4, 3, 9, 0.085, 831);
      scatterCrownAccents(v, [3], 5, 5, 10, 0.055, 832);
    } else if (variant === 'dry') {
      scatterCrownAccents(v, [2, 3], 4, 4, 9, 0.1, 841);
    }
    var keyKind = variant === 'dry' ? 'dry_bush' : 'bush';
    return {
      v: v, pal: pal,
      meta: {
        kind: keyKind, crownR: 6.5, trunkR: 2.0, h: 12,
        hp: variant === 'dry' ? 16 : 22,
        dropKey: variant === 'fruit' ? 'berry' : (variant === 'bloom' ? 'herb' : 'wood'),
        drops: variant === 'fruit' ? ['berry'] : (variant === 'bloom' ? ['herb'] : ['wood']),
        leafColors: variant === 'dry' ? ['#876B46', '#B39362'] : ['#4C8545', '#76B362'],
        chopColors: ['#5D4830', '#4C8545']
      }
    };
  }

  // ── 12. CACTUS SAGUARO ─────────────────────────────────────────────────────
  function buildCactusSaguaro() {
    // Pal: 1=cactD, 2=cactM, 3=cactL, 4=ribD, 5=spineCream, 6=flowerPink, 7=flowerGold
    var pal = ['rgba(0,0,0,0)', '#2E5D3E', '#488758', '#73B376', '#21452E', '#F0EAD2', '#EE7B8C', '#F8D466'];
    var v = makeVol(16, 16, 26);
    var cx = 7.5, cy = 7.5;
    // Fluted main column
    for (var z = 0; z <= 22; z++) {
      var r = z > 20 ? 1.8 : 2.5;
      v.disc(cx, cy, z, r, function (x, y, gz, dx, dy) {
        if (Math.abs(dx) === 2 && Math.abs(dy) === 2) return 4; // subtle corner rib
        return (-dx - dy > 0.7 || gz > 20) ? 3 : (dx + dy > 1.0 ? 1 : 2);
      });
    }
    // Left arm curving outward & up
    trunkSeg(v, cx - 2.0, cy, 9, 1.5, cx - 4.8, cy, 9.5, 1.4, 1, 2, 3, 91);
    trunkSeg(v, cx - 4.8, cy, 9.5, 1.4, cx - 4.8, cy, 17.5, 1.3, 1, 2, 3, 92);
    // Right arm higher up
    trunkSeg(v, cx + 2.0, cy, 12, 1.5, cx + 4.8, cy, 12.5, 1.3, 1, 2, 3, 93);
    trunkSeg(v, cx + 4.8, cy, 12.5, 1.3, cx + 4.8, cy, 19.5, 1.2, 1, 2, 3, 94);
    // Tiny desert flower bud on top & spines
    v.put(cx, cy, 23, 6);
    v.put(cx + 0.5, cy, 24, 7);
    v.put(cx - 4.8, cy, 19, 5);
    v.put(cx + 4.8, cy, 21, 5);
    return {
      v: v, pal: pal,
      meta: {
        kind: 'cactus', crownR: 6.5, trunkR: 3.4, h: 26,
        hp: 35, dropKey: 'herb', drops: ['herb', 'water'],
        leafColors: ['#488758', '#73B376'],
        chopColors: ['#488758', '#2E5D3E']
      }
    };
  }

  // ── 13. DESERT SCRUB (Agave / Sage Rosette) ────────────────────────────────
  function buildDesertScrub() {
    // Pal: 1=agaveD, 2=agaveM, 3=agaveL, 4=sandD, 5=sandL
    var pal = ['rgba(0,0,0,0)', '#4A6B53', '#6C9472', '#97BF92', '#8D7455', '#C2A880'];
    var v = makeVol(14, 14, 10);
    var cx = 6.5, cy = 6.5;
    v.disc(cx, cy, 0, 3.0, 4);
    v.disc(cx, cy, 1, 2.2, 5);
    // Radiating agave blades
    var blades = 10;
    for (var b = 0; b < blades; b++) {
      var ang = (b / blades) * Math.PI * 2 + (b % 2) * 0.15;
      var steep = (b % 2 === 0) ? 0.55 : 0.95;
      var len = (b % 2 === 0) ? 5.2 : 3.8;
      trunkSeg(v, cx, cy, 1.5, 1.1, cx + Math.cos(ang) * len, cy + Math.sin(ang) * len, 1.5 + len * steep, 0.35, 1, 2, 3, 95 + b);
    }
    return {
      v: v, pal: pal,
      meta: {
        kind: 'scrub', crownR: 5.5, trunkR: 2.0, h: 10,
        hp: 14, dropKey: 'herb', drops: ['herb'],
        leafColors: ['#6C9472', '#97BF92'],
        chopColors: ['#6C9472', '#8D7455']
      }
    };
  }

  // ── 14-16. CROP PLOTS (Stages 0, 1, 2) ─────────────────────────────────────
  function buildCropPlot(stage) {
    // Pal: 1=soilD, 2=soilM, 3=soilL, 4=sproutD, 5=sproutM, 6=sproutL, 7=wheatGold, 8=pumpkinOrange, 9=rimWood
    var pal = [
      'rgba(0,0,0,0)',
      '#3B261A', '#563826', '#724D34',
      '#3B7137', '#5CA24A', '#8DD164',
      '#EAB948', '#E56D34', '#8A6340'
    ];
    var h = stage === 2 ? 14 : (stage === 1 ? 10 : 8);
    var v = makeVol(14, 14, h);
    // Raised cozy planter soil bed with 3 tilled rows
    v.box(1, 1, 0, 12, 12, 1, function (x, y, z) {
      if (x === 1 || x === 12 || y === 1 || y === 12) return 9;
      return (y % 4 === 0) ? 1 : ((x + y + z) % 2 === 0 ? 2 : 3);
    });
    v.box(2, 2, 2, 11, 11, 2, function (x, y) {
      return (y === 4 || y === 8) ? 1 : 2;
    });

    // Plant rows at y=3, y=6.5, y=10
    var rows = [3, 6.5, 10];
    var cols = [3.5, 6.5, 9.5];
    for (var r = 0; r < rows.length; r++) {
      for (var c = 0; c < cols.length; c++) {
        var px = cols[c];
        var py = rows[r];
        if (stage === 0) {
          // Tiny fresh sprouts
          v.put(px, py, 3, 5);
          v.put(px, py, 4, 6);
          if ((r + c) % 2 === 0) v.put(px + 1, py, 4, 6);
        } else if (stage === 1) {
          // Leafy growing shoots
          trunkSeg(v, px, py, 3, 0.8, px, py, 6, 0.6, 4, 5, 6, 140 + r * 3 + c);
          v.put(px - 1, py, 6, 5);
          v.put(px + 1, py, 6, 6);
          v.put(px, py - 1, 7, 6);
        } else {
          // Lush harvest: alternating golden wheat stalks & cozy pumpkins
          if ((r + c) % 2 === 0) {
            trunkSeg(v, px, py, 3, 0.8, px, py, 10, 0.6, 4, 5, 6, 150 + r * 3 + c);
            v.ellip(px, py, 11.2, 1.2, 1.2, 1.8, 7);
          } else {
            v.ellip(px, py, 4.2, 1.9, 1.9, 1.5, function (x, y, z, dx, dy, dz) {
              return dz > 0.35 ? 8 : (dx + dy < 0 ? 8 : 7);
            });
            v.put(px, py, 6, 5);
            v.put(px - 1, py + 1, 4, 4);
          }
        }
      }
    }
    return {
      v: v, pal: pal,
      meta: {
        kind: 'crop', crownR: 6.5, trunkR: 0, h: h,
        hp: 10, dropKey: stage === 2 ? 'food' : 'herb', drops: [stage === 2 ? 'food' : 'herb']
      }
    };
  }

  // ── 17-18. CAMPFIRE (Lit & Extinguished) ───────────────────────────────────
  function buildCampfire(lit) {
    // Pal: 1=stoneD, 2=stoneM, 3=stoneL, 4=charD, 5=logM, 6=ashL, 7=emberRed, 8=flameOrange, 9=flameGold, 10=flameCore
    var pal = [
      'rgba(0,0,0,0)',
      '#4A4B54', '#70727D', '#989BA6',
      '#2B201B', '#5E3D28', '#8D8C92',
      '#C83B28', '#F27428', '#FBBA3E', '#FFF3BE'
    ];
    var h = lit ? 16 : 10;
    var v = makeVol(16, 16, h);
    var cx = 7.5, cy = 7.5;
    // Circle of smooth cobblestones
    var stones = 10;
    for (var i = 0; i < stones; i++) {
      var ang = (i / stones) * Math.PI * 2;
      var sx = cx + Math.cos(ang) * 5.2;
      var sy = cy + Math.sin(ang) * 5.2;
      v.ellip(sx, sy, 1.2, 1.4, 1.4, 1.3, function (x, y, z, dx, dy, dz) {
        return dz > 0.2 ? 3 : (dx + dy > 0 ? 1 : 2);
      });
    }
    // Ash / ember bed inside ring
    v.disc(cx, cy, 0, 4.0, lit ? 7 : 4);
    v.disc(cx, cy, 1, 3.2, lit ? 7 : 6);
    // Crossed firewood logs
    trunkSeg(v, cx - 3.2, cy - 3.0, 1.5, 1.1, cx + 3.2, cy + 3.0, 3.2, 0.95, 4, 5, 5, 171);
    trunkSeg(v, cx - 3.2, cy + 3.0, 1.5, 1.1, cx + 3.2, cy - 3.0, 3.4, 0.95, 4, 5, 5, 172);
    if (lit) {
      // Warm layered dancing flame
      v.ellip(cx, cy, 5.2, 2.8, 2.8, 2.8, function (x, y, z, dx, dy, dz) {
        var r = Math.sqrt(dx * dx + dy * dy);
        if (r < 0.45 && dz < 0.2) return 10;
        if (r < 0.72) return 9;
        return 8;
      });
      v.ellip(cx - 0.3, cy + 0.2, 8.8, 1.9, 1.9, 2.5, function (x, y, z, dx, dy, dz) {
        return dz < 0 ? 9 : 8;
      });
      v.ellip(cx + 0.2, cy - 0.1, 11.6, 1.1, 1.1, 1.8, 9);
      v.put(cx + 0.4, cy, 14, 10);
      v.put(cx - 1.2, cy + 1.1, 12, 9);
    } else {
      // Small central ash pile
      v.ellip(cx, cy, 2.8, 2.1, 2.1, 1.2, 6);
    }
    return {
      v: v, pal: pal,
      meta: { kind: 'campfire', crownR: 6.5, trunkR: 4.5, h: h }
    };
  }

  // ── 19. POTE DE ÁGUA (Terracotta Amphora Jar) ─────────────────────────────
  function buildWaterPot() {
    // Pal: 1=clayD, 2=clayM, 3=clayL, 4=bandCream, 5=waterTeal, 6=waterHi, 7=rimD
    var pal = [
      'rgba(0,0,0,0)',
      '#7E3E26', '#AD5A38', '#CE7B52',
      '#EAD2AC', '#3C93A6', '#7ACBE0', '#582918'
    ];
    var v = makeVol(12, 12, 15);
    var cx = 5.5, cy = 5.5;
    // Lathe-profile terracotta amphora
    var profile = [
      2.2, 2.9, 3.6, 4.1, 4.3, 4.3, 4.1, 3.6, 2.9, 2.2, 1.9, 2.1, 2.8, 2.7
    ];
    for (var z = 0; z < profile.length; z++) {
      var rad = profile[z];
      v.disc(cx, cy, z, rad, function (x, y, gz, dx, dy) {
        var d = Math.sqrt(dx * dx + dy * dy);
        // Hollow top with cool glowing water inside
        if (gz >= 11 && d < rad - 0.85) {
          return gz === 12 ? (dx < 0 ? 6 : 5) : 0;
        }
        if (gz === 7 || gz === 8) return 4; // decorative cream band
        if (gz >= 12 && d > rad - 0.9) return (-dx - dy > 0) ? 3 : 2;
        return (-dx - dy > 0.6) ? 3 : (dx + dy > 1.0 ? 1 : 2);
      });
    }
    return {
      v: v, pal: pal,
      meta: { kind: 'prop', crownR: 4.5, trunkR: 4.0, h: 15 }
    };
  }

  // ── 20. BANCO DE MADEIRA (Wooden Village Bench) ────────────────────────────
  function buildBenchWood() {
    // Pal: 1=woodD, 2=woodM, 3=woodL, 4=ironD, 5=ironL
    var pal = ['rgba(0,0,0,0)', '#583A26', '#855839', '#AE7A52', '#35373E', '#575B66'];
    var v = makeVol(20, 12, 12);
    // Sturdy wrought-iron/dark timber end legs
    v.box(2, 2, 0, 3, 9, 4, 4);
    v.box(16, 2, 0, 17, 9, 4, 4);
    v.box(2, 3, 0, 3, 3, 4, 5);
    v.box(16, 3, 0, 17, 3, 4, 5);
    // Cross stretcher bar
    v.box(3, 5, 1, 16, 6, 1, 1);
    // Slatted wooden seat (z=5..6)
    v.box(1, 2, 5, 18, 4, 5, 2);
    v.box(1, 2, 5, 18, 3, 5, 3);
    v.box(1, 6, 5, 18, 8, 5, 2);
    v.box(1, 6, 5, 18, 7, 5, 3);
    // Backrest posts
    v.box(2, 8, 5, 3, 9, 10, 4);
    v.box(16, 8, 5, 17, 9, 10, 4);
    // Two angled wooden backrest planks
    v.box(1, 8, 7, 18, 9, 8, 2);
    v.box(1, 8, 8, 18, 8, 8, 3);
    v.box(1, 8, 10, 18, 9, 11, 2);
    v.box(1, 8, 11, 18, 8, 11, 3);
    return {
      v: v, pal: pal,
      meta: { kind: 'prop', crownR: 8.5, trunkR: 4.0, h: 12 }
    };
  }

  // ── 21. TOCHA / POSTE DE RUA (Cozy Village Street Torch) ───────────────────
  function buildStreetTorch() {
    // Pal: 1=stoneD, 2=stoneL, 3=woodD, 4=woodM, 5=woodL, 6=ironD, 7=flameOrange, 8=flameGold, 9=flameCore
    var pal = [
      'rgba(0,0,0,0)',
      '#585A63', '#878B97',
      '#4D3322', '#704B32', '#916546',
      '#2E3138',
      '#F06E26', '#FBB93B', '#FFF3BE'
    ];
    var v = makeVol(12, 12, 22);
    var cx = 5.5, cy = 5.5;
    // Small stone plinth base
    v.disc(cx, cy, 0, 2.7, 1);
    v.disc(cx, cy, 1, 2.3, 2);
    v.disc(cx, cy, 2, 1.8, 1);
    // Timber pole
    for (var z = 2; z <= 14; z++) {
      v.disc(cx, cy, z, 1.15, function (x, y, gz, dx, dy) {
        return (-dx - dy > 0.3) ? 5 : (dx + dy > 0.4 ? 3 : 4);
      });
    }
    // Iron brazier collar & cup
    v.disc(cx, cy, 14, 1.9, 6);
    v.disc(cx, cy, 15, 2.2, 6);
    v.disc(cx, cy, 16, 2.2, function (x, y, gz, dx, dy) {
      return (dx * dx + dy * dy < 1.5) ? 7 : 6;
    });
    // Dancing lantern flame atop brazier
    v.ellip(cx, cy, 17.5, 1.6, 1.6, 1.8, function (x, y, z, dx, dy, dz) {
      return (dx * dx + dy * dy < 0.35) ? 9 : 8;
    });
    v.ellip(cx, cy, 19.6, 1.0, 1.0, 1.5, 7);
    v.put(cx, cy, 21, 9);
    return {
      v: v, pal: pal,
      meta: { kind: 'prop', crownR: 3.5, trunkR: 2.5, h: 22 }
    };
  }

  function buildAll(buildSliceSheetFromVoxels) {
    if (typeof buildSliceSheetFromVoxels !== 'function') {
      throw new Error('DewKeeperNatureProps.buildAll requires buildSliceSheetFromVoxels function');
    }
    var specs = {
      tree_algaroba: buildAlgaroba(false),
      tree_algaroba_fruit: buildAlgaroba(true),
      tree_salgueiro: buildSalgueiro(false),
      tree_salgueiro_fruit: buildSalgueiro(true),
      tree_cipreste: buildCipreste(false),
      tree_cipreste_fruit: buildCipreste(true),
      tree_aroeira: buildAroeira(false),
      tree_aroeira_fruit: buildAroeira(true),
      coconut_palm: buildCoconutPalm(),
      dead_tree: buildDeadTree(),
      tree_stump: buildTreeStump(),
      bush_green: buildBush('green'),
      bush_bloom: buildBush('bloom'),
      bush_fruit: buildBush('fruit'),
      dry_bush: buildBush('dry'),
      cactus_saguaro: buildCactusSaguaro(),
      desert_scrub: buildDesertScrub(),
      crop_plot_0: buildCropPlot(0),
      crop_plot_1: buildCropPlot(1),
      crop_plot_2: buildCropPlot(2),
      campfire: buildCampfire(true),
      campfire_out: buildCampfire(false),
      water_pot: buildWaterPot(),
      bench_wood: buildBenchWood(),
      street_torch: buildStreetTorch()
    };

    var out = {};
    var keys = Object.keys(specs);
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      var s = specs[key];
      var voxelCount = countNonEmpty(s.v);
      var model = buildSliceSheetFromVoxels(s.v.vol, s.v.w, s.v.h, s.v.count, s.pal);
      out[key] = {
        model: model,
        meta: s.meta,
        voxelCount: voxelCount,
        raw: s
      };
    }
    return out;
  }

  global.DewKeeperNatureProps = {
    buildAll: buildAll
  };
})(typeof window !== 'undefined' ? window : globalThis);
