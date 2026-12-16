/**
 * Dewfall 3D Voxel Caravan & Sculpture Models (v0.9.7)
 * Classic browser script exposing:
 *   window.DewfallCaravanModels = {
 *     getCaravanKey(kind, archetype),
 *     ensureCaravanModel(kind, archetype),
 *     getSculptureKey(sculptureId),
 *     ensureSculptureModel(sculptureId)
 *   }
 */
(function (global) {
  'use strict';

  var CARAVAN_KINDS = {
    camel: true,
    mule: true,
    tent: true,
    wagon: true
  };

  var SCULPTURE_IDS = {
    sculpt_oasis_bust: true,
    sculpt_wind_totem: true,
    sculpt_mosaic_fountain: true,
    sculpt_clay_obelisk: true,
    sculpt_sun_monument: true
  };

  var ARCHETYPES = {
    botany: {
      id: 'botany',
      primary: '#16A34A',
      primaryHi: '#22C55E',
      secondary: '#FEF3C7',
      accent: '#F59E0B',
      goodsA: '#4ADE80',
      goodsB: '#C2410C',
      goodsC: '#15803D'
    },
    crafts: {
      id: 'crafts',
      primary: '#C2410C',
      primaryHi: '#EA580C',
      secondary: '#FDE68A',
      accent: '#0284C7',
      goodsA: '#EA580C',
      goodsB: '#64748B',
      goodsC: '#38BDF8'
    },
    provisions: {
      id: 'provisions',
      primary: '#D97706',
      primaryHi: '#F59E0B',
      secondary: '#FFFBEB',
      accent: '#991B1B',
      goodsA: '#F59E0B',
      goodsB: '#FDE68A',
      goodsC: '#7C2D12'
    },
    curios: {
      id: 'curios',
      primary: '#6D28D9',
      primaryHi: '#8B5CF6',
      secondary: '#FDE68A',
      accent: '#14B8A6',
      goodsA: '#C084FC',
      goodsB: '#2DD4BF',
      goodsC: '#FACC15'
    },
    textiles: {
      id: 'textiles',
      primary: '#1D4ED8',
      primaryHi: '#3B82F6',
      secondary: '#FEF3C7',
      accent: '#F59E0B',
      goodsA: '#60A5FA',
      goodsB: '#F59E0B',
      goodsC: '#1E3A8A'
    },
    masonry: {
      id: 'masonry',
      primary: '#64748B',
      primaryHi: '#94A3B8',
      secondary: '#F5ECD8',
      accent: '#D97706',
      goodsA: '#CBD5E1',
      goodsB: '#D97706',
      goodsC: '#475569'
    }
  };

  var OUTLINE_RGB = [59, 34, 25]; // #3B2219
  var modelCache = Object.create(null);

  var IS_LE = (function () {
    try {
      return (new Uint8Array(new Uint32Array([0x11223344]).buffer))[0] === 0x44;
    } catch (_) {
      return true;
    }
  })();

  function packRGBA(r, g, b, a) {
    var alpha = a === undefined ? 255 : a;
    if (IS_LE) {
      return (((alpha & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0;
    }
    return (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (alpha & 255)) >>> 0;
  }

  var OUTLINE_U32 = packRGBA(OUTLINE_RGB[0], OUTLINE_RGB[1], OUTLINE_RGB[2], 255);

  var rgbCache = Object.create(null);
  function toRgb(hexOrRgb) {
    if (Array.isArray(hexOrRgb)) return hexOrRgb;
    if (!hexOrRgb || typeof hexOrRgb !== 'string') return [214, 174, 132];
    if (rgbCache[hexOrRgb]) return rgbCache[hexOrRgb];
    var clean = hexOrRgb.charAt(0) === '#' ? hexOrRgb.slice(1) : hexOrRgb;
    if (clean.length === 3) {
      clean = clean.charAt(0) + clean.charAt(0) + clean.charAt(1) + clean.charAt(1) + clean.charAt(2) + clean.charAt(2);
    }
    var n = parseInt(clean, 16);
    var rgb = isNaN(n) ? [214, 174, 132] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    rgbCache[hexOrRgb] = rgb;
    return rgb;
  }

  function storeModel(key, model) {
    if (!model) return null;
    modelCache[key] = model;
    if (typeof window !== 'undefined') {
      window.customAvatarModels = window.customAvatarModels || {};
      window.customAvatarModels[key] = model;
    }
    if (typeof customAvatarModels !== 'undefined' && customAvatarModels) {
      customAvatarModels[key] = model;
    }
    return model;
  }

  function createCenteredBag(w, h, count, ox, oy) {
    var voxels = new Map();
    var maxZ = Math.max(1, count - 1);
    var centerX = ox !== undefined ? ox : Math.floor(w * 0.5);
    var centerY = oy !== undefined ? oy : Math.floor(h * 0.5);

    function put(lx, ly, lz, color, shadeByZ) {
      var ix = Math.round(centerX + lx);
      var iy = Math.round(centerY + ly);
      var iz = Math.round(lz);
      if (ix < 0 || ix >= w || iy < 0 || iy >= h || iz < 0 || iz >= count) return;
      var rgb = toRgb(color);
      var useShade = shadeByZ !== false;
      var factor = useShade ? (0.87 + 0.13 * (iz / maxZ)) : 1;
      var r = Math.min(255, Math.max(0, Math.round(rgb[0] * factor)));
      var g = Math.min(255, Math.max(0, Math.round(rgb[1] * factor)));
      var b = Math.min(255, Math.max(0, Math.round(rgb[2] * factor)));
      voxels.set(iz * w * h + iy * w + ix, [r, g, b]);
    }

    function box(x0, x1, y0, y1, z0, z1, colorOrFn) {
      var xa = Math.round(Math.min(x0, x1));
      var xb = Math.round(Math.max(x0, x1));
      var ya = Math.round(Math.min(y0, y1));
      var yb = Math.round(Math.max(y0, y1));
      var za = Math.round(Math.min(z0, z1));
      var zb = Math.round(Math.max(z0, z1));
      var isFn = typeof colorOrFn === 'function';
      for (var z = za; z <= zb; z++) {
        for (var y = ya; y <= yb; y++) {
          for (var x = xa; x <= xb; x++) {
            var c = isFn ? colorOrFn(x, y, z) : colorOrFn;
            if (c) put(x, y, z, c, true);
          }
        }
      }
    }

    function disc(cx, cy, z0, z1, rOut, rIn, colorOrFn) {
      var x0 = Math.floor(cx - rOut);
      var x1 = Math.ceil(cx + rOut);
      var y0 = Math.floor(cy - rOut);
      var y1 = Math.ceil(cy + rOut);
      var za = Math.round(Math.min(z0, z1));
      var zb = Math.round(Math.max(z0, z1));
      var isFn = typeof colorOrFn === 'function';
      for (var z = za; z <= zb; z++) {
        for (var y = y0; y <= y1; y++) {
          for (var x = x0; x <= x1; x++) {
            var d = Math.hypot(x - cx, y - cy);
            if (d <= rOut && d >= rIn) {
              var c = isFn ? colorOrFn(x, y, z, d) : colorOrFn;
              if (c) put(x, y, z, c, true);
            }
          }
        }
      }
    }

    function ellip(cx, cy, cz, rx, ry, rz, colorOrFn) {
      var x0 = Math.floor(cx - rx);
      var x1 = Math.ceil(cx + rx);
      var y0 = Math.floor(cy - ry);
      var y1 = Math.ceil(cy + ry);
      var z0 = Math.floor(cz - rz);
      var z1 = Math.ceil(cz + rz);
      var isFn = typeof colorOrFn === 'function';
      for (var z = z0; z <= z1; z++) {
        var dz = (z - cz) / (rz || 1);
        for (var y = y0; y <= y1; y++) {
          var dy = (y - cy) / (ry || 1);
          for (var x = x0; x <= x1; x++) {
            var dx = (x - cx) / (rx || 1);
            var d = dx * dx + dy * dy + dz * dz;
            if (d <= 1.0) {
              var c = isFn ? colorOrFn(x, y, z, dx, dy, dz, d) : colorOrFn;
              if (c) put(x, y, z, c, true);
            }
          }
        }
      }
    }

    function toSheetObj() {
      if (typeof document === 'undefined') return null;
      var sheet = document.createElement('canvas');
      sheet.width = w * count;
      sheet.height = h;
      var ctx = sheet.getContext('2d');
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = false;
      var img = ctx.createImageData(sheet.width, h);
      var buf = new Uint32Array(img.data.buffer);
      var stride = sheet.width;
      var wh = w * h;
      var occPerSlice = new Array(count);
      for (var zi = 0; zi < count; zi++) {
        occPerSlice[zi] = new Uint8Array(wh);
      }

      voxels.forEach(function (rgb, idx) {
        var z = Math.floor(idx / wh);
        var rem = idx - z * wh;
        var y = Math.floor(rem / w);
        var x = rem - y * w;
        occPerSlice[z][rem] = 1;
        buf[y * stride + z * w + x] = packRGBA(rgb[0], rgb[1], rgb[2], 255);
      });

      // 4-cardinal #3B2219 outline dilation per Z-slice
      for (var z = 0; z < count; z++) {
        var occ = occPerSlice[z];
        var xOff = z * w;
        for (var y = 0; y < h; y++) {
          var rowOff = y * w;
          var dstOff = y * stride + xOff;
          for (var x = 0; x < w; x++) {
            var cell = rowOff + x;
            if (occ[cell]) continue;
            if (
              (x > 0 && occ[cell - 1]) ||
              (x + 1 < w && occ[cell + 1]) ||
              (y > 0 && occ[cell - w]) ||
              (y + 1 < h && occ[cell + w])
            ) {
              buf[dstOff + x] = OUTLINE_U32;
            }
          }
        }
      }

      ctx.putImageData(img, 0, 0);
      return { sheet: sheet, w: w, h: h, count: count };
    }

    return {
      w: w,
      h: h,
      count: count,
      put: put,
      box: box,
      disc: disc,
      ellip: ellip,
      toSheetObj: toSheetObj
    };
  }

  function resolveArchetype(archetype) {
    return ARCHETYPES[archetype] || ARCHETYPES.botany;
  }

  function putGoodsCluster(bag, x, y, z, arch, variant) {
    if (arch.id === 'botany') {
      bag.put(x, y, z, arch.goodsB);
      bag.put(x, y, z + 1, arch.goodsA);
      if (variant) bag.put(x, y + 1, z + 1, arch.goodsC);
    } else if (arch.id === 'crafts') {
      bag.put(x, y, z, arch.goodsB);
      bag.put(x, y, z + 1, arch.goodsA);
      if (variant) bag.put(x, y + 1, z, arch.goodsC);
    } else if (arch.id === 'provisions') {
      bag.put(x, y, z, arch.goodsC);
      bag.put(x, y, z + 1, arch.goodsA);
      if (variant) bag.put(x, y + 1, z + 1, arch.goodsB);
    } else if (arch.id === 'textiles') {
      bag.put(x, y, z, arch.goodsC);
      bag.put(x, y, z + 1, arch.goodsA);
      if (variant) bag.put(x, y + 1, z, arch.goodsB);
    } else if (arch.id === 'masonry') {
      bag.put(x, y, z, arch.goodsC);
      bag.put(x, y, z + 1, arch.goodsA);
      if (variant) bag.put(x, y + 1, z, arch.goodsB);
    } else {
      bag.put(x, y, z, arch.goodsC);
      bag.put(x, y, z + 1, arch.goodsA);
      if (variant) bag.put(x, y + 1, z, arch.goodsB);
    }
  }

  function buildPoseFrames(w, h, count, ox, oy, buildFn) {
    var makeFrame = function (pose) {
      var bag = createCenteredBag(w, h, count, ox, oy);
      buildFn(bag, pose);
      return bag.toSheetObj();
    };
    var idle = makeFrame(0);
    if (!idle) return null;
    var stepA = makeFrame(1) || idle;
    var stepB = makeFrame(-1) || idle;
    var idleRef = { sheet: idle.sheet, w: w, h: h, count: count };
    return {
      sheet: idle.sheet,
      w: w,
      h: h,
      count: count,
      walkFrames: [idleRef, stepA, stepB]
    };
  }

  // =========================================================================
  // 1. Pack Camel (~18x22x18, 3-frame walk cycle)
  // =========================================================================
  function buildCamelModel(arch) {
    var fur = '#DFB17B';
    var furHi = '#ECC590';
    var furSh = '#C48F57';
    var cream = '#F6E3BC';
    var pad = '#78563A';
    var leather = '#7C4A2D';
    var leatherDk = '#5A321C';
    var brass = '#F0B85A';
    var rope = '#B45309';
    var eye = '#181210';
    var tuft = '#6B3E23';

    return buildPoseFrames(18, 22, 18, 9, 9, function (bag, pose) {
      var bob = pose === 0 ? 0 : 1;
      var legs = [
        { sx: -2, sy: 2 + pose, lift: pose > 0 ? 1 : 0 },
        { sx: 2, sy: 2 - pose, lift: pose < 0 ? 1 : 0 },
        { sx: -2, sy: -4 - pose, lift: pose < 0 ? 1 : 0 },
        { sx: 2, sy: -4 + pose, lift: pose > 0 ? 1 : 0 }
      ];
      for (var i = 0; i < legs.length; i++) {
        var l = legs[i];
        bag.box(l.sx, l.sx, l.sy, l.sy + 1, l.lift, l.lift, pad);
        bag.box(l.sx, l.sx, l.sy, l.sy, 1 + l.lift, 2 + l.lift, furSh);
        bag.put(l.sx, l.sy, 3, fur);
        bag.box(l.sx, l.sx, l.sy, l.sy, 4, 5, fur);
      }

      // Sculpted torso (z=4..9)
      bag.box(-2, 2, -4, 2, 4, 5, cream);
      bag.box(-3, 3, -5, 3, 5, 8, fur);
      bag.box(-2, 2, -4, 3, 9, 9, furHi);
      bag.box(-3, 3, -5, -4, 5, 8, furSh);

      // Prominent camel hump (z=10..13)
      bag.box(-2, 2, -3, 1, 10, 11, furHi);
      bag.box(-1, 1, -2, 0, 12, 12, furHi);
      bag.put(0, -1, 13, furHi);

      // Patterned archetype saddle blanket
      for (var y = -3; y <= 1; y++) {
        var stripeCol = (y + 10) % 2 === 0 ? arch.primary : arch.secondary;
        var trimCol = (y + 10) % 2 === 0 ? arch.accent : arch.primaryHi;
        for (var s = -1; s <= 1; s += 2) {
          var sx = s * 4;
          bag.box(sx, sx, y, y, 7, 9, stripeCol);
          bag.put(sx, y, 6, trimCol);
        }
        bag.put(-3, y, 10, stripeCol);
        bag.put(3, y, 10, stripeCol);
      }
      bag.box(-2, 2, -3, -3, 10, 10, arch.primary);
      bag.box(-2, 2, 1, 1, 10, 10, arch.secondary);

      // Leather side panniers + archetype goods
      for (var dir = -1; dir <= 1; dir += 2) {
        var px = dir * 5;
        bag.box(px, px, -3, 1, 6, 8, leather);
        bag.box(px, px, -3, 1, 6, 6, leatherDk);
        bag.put(px, -1, 7, brass);
        bag.put(px, 0, 7, brass);
        putGoodsCluster(bag, px, -2, 9, arch, true);
        putGoodsCluster(bag, px, 1, 9, arch, false);
      }

      // S-neck & head (z=6..17)
      bag.box(-1, 1, 4, 5, 6, 8, fur);
      bag.box(-1, 1, 6, 7, 7, 10, furSh);
      bag.box(-1, 1, 6, 7, 11, 13 + bob, fur);
      bag.put(0, 7, 8, cream);

      // Head + muzzle + rope halter + eyes
      var hz = 14 + (bob > 0 ? 0 : 0);
      bag.box(-2, 2, 6, 8, hz, hz + 2, furHi);
      bag.box(-1, 1, 7, 8, hz + 2, hz + 2, furHi);
      bag.put(-2, 6, hz + 3, furSh);
      bag.put(2, 6, hz + 3, furSh);
      bag.box(-1, 1, 9, 10, hz, hz + 1, cream);
      bag.put(0, 11, hz, furSh);
      bag.put(0, 11, hz + 1, eye);
      bag.put(-3, 7, hz + 1, eye);
      bag.put(3, 7, hz + 1, eye);
      bag.put(-2, 9, hz + 1, rope);
      bag.put(2, 9, hz + 1, rope);
      bag.box(-1, 1, 9, 9, hz - 1, hz - 1, rope);

      // Tail
      bag.put(0, -6, 8, furSh);
      bag.put(0, -6, 7, fur);
      bag.put(0, -7, 6, tuft);
      bag.put(0, -7, 5, tuft);
    });
  }

  // =========================================================================
  // 2. Pack Mule (~16x20x16, 3-frame walk cycle)
  // =========================================================================
  function buildMuleModel(arch) {
    var coat = '#A89078';
    var coatHi = '#BFA890';
    var coatSh = '#846D58';
    var muzzle = '#E7D8C3';
    var hoof = '#292524';
    var mane = '#3E2723';
    var wood = '#925B33';
    var woodDk = '#5C341E';
    var innerEar = '#D6A48E';
    var eye = '#181210';

    return buildPoseFrames(16, 20, 16, 8, 9, function (bag, pose) {
      var legs = [
        { sx: -2, sy: 2 + pose, lift: pose > 0 ? 1 : 0 },
        { sx: 2, sy: 2 - pose, lift: pose < 0 ? 1 : 0 },
        { sx: -2, sy: -4 - pose, lift: pose < 0 ? 1 : 0 },
        { sx: 2, sy: -4 + pose, lift: pose > 0 ? 1 : 0 }
      ];
      for (var i = 0; i < legs.length; i++) {
        var l = legs[i];
        bag.put(l.sx, l.sy, l.lift, hoof);
        bag.box(l.sx, l.sx, l.sy, l.sy, 1 + l.lift, 3, coatSh);
      }

      // Stout body (z=4..8)
      bag.box(-2, 2, -4, 2, 4, 4, muzzle);
      bag.box(-3, 3, -4, 3, 5, 7, coat);
      bag.box(-2, 2, -4, 3, 8, 8, coatHi);
      bag.box(-2, 2, -5, -5, 5, 7, coatSh);

      // Woven archetype blanket
      for (var y = -3; y <= 1; y++) {
        var col = (y + 10) % 2 === 0 ? arch.primary : arch.secondary;
        bag.box(-3, 3, y, y, 7, 9, col);
        bag.put(-3, y, 6, arch.accent);
        bag.put(3, y, 6, arch.accent);
      }

      // Wooden side crates + archetype goods
      for (var dir = -1; dir <= 1; dir += 2) {
        var cx = dir * 4;
        var ox = dir * 5;
        bag.box(cx, ox, -3, 1, 5, 7, wood);
        bag.box(ox, ox, -3, -3, 5, 7, woodDk);
        bag.box(ox, ox, 1, 1, 5, 7, woodDk);
        bag.box(ox, ox, -3, 1, 5, 5, woodDk);
        putGoodsCluster(bag, ox, -2, 8, arch, true);
        putGoodsCluster(bag, ox, 1, 8, arch, false);
      }

      // Neck & bristly mane (z=7..11)
      bag.box(-1, 1, 3, 4, 7, 10, coat);
      for (var z = 8; z <= 11; z++) {
        bag.put(0, 2 + Math.floor((z - 8) * 0.5), z, mane);
      }

      // Mule head, muzzle, protruding eyes, long ears (z=10..15)
      bag.box(-2, 2, 4, 6, 10, 12, coatHi);
      bag.box(-1, 1, 7, 8, 10, 11, muzzle);
      bag.put(0, 8, 11, mane);
      bag.put(-3, 5, 11, eye);
      bag.put(3, 5, 11, eye);
      for (var ed = -1; ed <= 1; ed += 2) {
        bag.put(ed * 2, 4, 13, coatSh);
        bag.put(ed * 2, 5, 13, innerEar);
        bag.put(ed * 2, 4, 14, coat);
        bag.put(ed * 2, 5, 14, innerEar);
        bag.put(ed * 3, 3, 15, coat);
        bag.put(ed * 3, 4, 15, mane);
      }

      // Tail
      bag.put(0, -5, 7, mane);
      bag.put(0, -5, 6, mane);
      bag.put(0, -6, 5, mane);
      bag.put(0, -6, 4, mane);
    });
  }

  // =========================================================================
  // 3. Caravan Tent + Barter Rug (26x28x22)
  // =========================================================================
  function buildTentModel(arch) {
    var wood = '#7C4A2D';
    var woodDk = '#54301B';
    var brass = '#F0B85A';
    var brassHi = '#FACC15';
    var iron = '#3F3F46';
    var lanternGlow = '#FDE047';
    var lanternWarm = '#FB923C';
    var rope = '#B45309';
    var rugBase = '#8C2D19';
    var rugCream = '#FEF3C7';

    var bag = createCenteredBag(26, 28, 22, 13, 12);

    // 4 Corner posts grounded at z=0 + tie pegs
    var posts = [[-9, -9], [9, -9], [-9, 2], [9, 2]];
    for (var i = 0; i < posts.length; i++) {
      var px = posts[i][0];
      var py = posts[i][1];
      bag.box(px, px, py, py, 0, 9, wood);
      bag.put(px, py, 9, brass);
      var pegX = px < 0 ? px - 2 : px + 2;
      var pegY = py < 0 ? py - 1 : py + 1;
      bag.put(pegX, pegY, 0, woodDk);
      bag.put(pegX, pegY, 1, rope);
    }

    // Back & side striped canvas walls
    for (var x = -8; x <= 8; x++) {
      var colX = Math.floor((x + 12) / 2) % 2 === 0 ? arch.primary : arch.secondary;
      bag.box(x, x, -9, -9, 1, 9, colX);
    }
    for (var y = -8; y <= 1; y++) {
      var colY = Math.floor((y + 12) / 2) % 2 === 0 ? arch.primary : arch.secondary;
      bag.box(-9, -9, y, y, 1, 9, colY);
      bag.box(9, 9, y, y, 1, 9, colY);
    }

    // Tied-back front curtains & valance
    for (var fx = -8; fx <= 8; fx++) {
      var colF = Math.floor((fx + 12) / 2) % 2 === 0 ? arch.primary : arch.secondary;
      bag.put(fx, 2, 9, colF);
      if (Math.abs(fx) >= 6) bag.box(fx, fx, 2, 2, 1, 8, arch.accent);
    }
    bag.box(-5, 5, 2, 2, 8, 8, arch.accent);

    // Scalloped eaves trim (z=9)
    for (var ex = -10; ex <= 10; ex += 2) {
      bag.put(ex, 3, 9, arch.accent);
      bag.put(ex, -10, 9, arch.accent);
    }
    for (var ey = -10; ey <= 3; ey += 2) {
      bag.put(-10, ey, 9, arch.accent);
      bag.put(10, ey, 9, arch.accent);
    }

    // Sloped striped pavilion roof (z=10..17)
    for (var dz = 0; dz <= 7; dz++) {
      var rz = 10 + dz;
      var rx0 = -10 + dz;
      var rx1 = 10 - dz;
      var yInset = Math.floor(dz * 0.78);
      var ry0 = -10 + yInset;
      var ry1 = 3 - yInset;
      for (var ry = ry0; ry <= ry1; ry++) {
        for (var rx = rx0; rx <= rx1; rx++) {
          if (rx === rx0 || rx === rx1 || ry === ry0 || ry === ry1 || dz === 7) {
            var stripe = Math.floor((rx + 12) / 2) % 2 === 0 ? arch.primary : arch.secondary;
            bag.put(rx, ry, rz, stripe);
          }
        }
      }
    }

    // Brass finial + pennant flag (z=17..21)
    bag.box(0, 0, -4, -3, 17, 18, brass);
    bag.box(0, 0, -3, -3, 19, 21, woodDk);
    bag.box(1, 3, -3, -3, 19, 21, arch.primary);
    bag.put(4, -3, 20, arch.accent);
    bag.put(5, -3, 20, arch.secondary);

    // Warm hanging lantern on front-left eave
    bag.put(-7, 3, 8, iron);
    bag.put(-7, 3, 7, woodDk);
    bag.put(-7, 3, 6, lanternGlow);
    bag.put(-7, 3, 5, lanternWarm);

    // Interior crates & rolled carpets
    bag.box(-6, -4, -7, -5, 0, 2, wood);
    putGoodsCluster(bag, -5, -6, 3, arch, true);
    bag.box(4, 7, -7, -6, 0, 1, arch.primaryHi);
    bag.box(5, 7, -5, -5, 0, 0, arch.secondary);

    // Unrolled Barter Rug at z=0 (y=4..13)
    for (var by = 4; by <= 13; by++) {
      for (var bx = -7; bx <= 7; bx++) {
        var rcol = rugBase;
        if (bx === -7 || bx === 7 || by === 4 || by === 13) {
          rcol = arch.primary;
        } else if (bx === -6 || bx === 6 || by === 5 || by === 12) {
          rcol = arch.accent;
        } else if (Math.abs(bx) + Math.abs(by - 8.5) <= 3) {
          rcol = Math.abs(bx) + Math.abs(by - 8.5) >= 2.5 ? rugCream : arch.secondary;
        }
        bag.put(bx, by, 0, rcol);
      }
    }
    for (var tx = -6; tx <= 6; tx += 2) {
      bag.put(tx, 3, 0, rugCream);
      bag.put(tx, 14, 0, rugCream);
    }

    // Brass balance scale on rug
    bag.box(-3, -1, 8, 8, 1, 1, woodDk);
    bag.box(-2, -2, 8, 8, 2, 4, brass);
    bag.box(-5, 1, 8, 8, 4, 4, brassHi);
    bag.put(-5, 8, 3, brass);
    bag.box(-6, -4, 7, 9, 2, 2, brassHi);
    bag.put(-5, 8, 3, arch.goodsC);
    bag.put(1, 8, 3, brass);
    bag.box(0, 2, 7, 9, 2, 2, brassHi);
    bag.put(1, 8, 3, arch.goodsA);

    // Display goods on right side of rug
    putGoodsCluster(bag, 4, 7, 1, arch, true);
    putGoodsCluster(bag, 5, 10, 1, arch, false);
    bag.put(3, 11, 1, brass);

    return bag.toSheetObj();
  }

  // =========================================================================
  // 4. Merchant Wagon (20x26x20)
  // =========================================================================
  function buildWagonModel(arch) {
    var wood = '#8C5832';
    var woodLt = '#A97046';
    var woodDk = '#5A341C';
    var iron = '#3F3F46';
    var brass = '#F0B85A';
    var sack = '#E5D0A6';
    var sackSh = '#C4AC7F';
    var rope = '#9A6324';
    var barrel = '#7C4A2D';
    var hoop = '#475569';
    var lanternGlow = '#FDE047';
    var lanternWarm = '#FB923C';

    var bag = createCenteredBag(20, 26, 20, 10, 12);

    // 4 Spoked wheels grounded at z=0..5
    var wheelPositions = [[-7, 4], [7, 4], [-7, -5], [7, -5]];
    for (var i = 0; i < wheelPositions.length; i++) {
      var wx = wheelPositions[i][0];
      var wy = wheelPositions[i][1];
      for (var dz = -2; dz <= 3; dz++) {
        for (var dy = -2; dy <= 2; dy++) {
          var d2 = dy * dy + (dz - 0.5) * (dz - 0.5);
          if (d2 >= 4.2 && d2 <= 7.5) {
            bag.put(wx, wy + dy, 2 + dz, (Math.abs(dy) + Math.abs(dz)) % 2 === 0 ? iron : woodDk);
          } else if (dy === 0 || dz === 0) {
            bag.put(wx, wy + dy, 2 + dz, wood);
          }
        }
      }
      bag.put(wx < 0 ? wx - 1 : wx + 1, wy, 3, brass);
    }

    // Axles & flatbed
    bag.box(-6, 6, 4, 4, 3, 3, woodDk);
    bag.box(-6, 6, -5, -5, 3, 3, woodDk);
    bag.box(-6, 6, -8, 6, 4, 5, wood);
    bag.box(-5, 5, 4, 6, 6, 7, woodLt);

    // Front hitch shafts (+y)
    bag.box(-3, -3, 7, 11, 4, 4, woodDk);
    bag.box(3, 3, 7, 11, 4, 4, woodDk);
    bag.box(-3, 3, 11, 11, 4, 4, wood);

    // Side posts & top rails
    for (var s = -1; s <= 1; s += 2) {
      var sx = s * 6;
      bag.box(sx, sx, -8, 6, 8, 8, woodLt);
      var postsY = [-8, -4, 0, 4, 6];
      for (var p = 0; p < postsY.length; p++) {
        bag.box(sx, sx, postsY[p], postsY[p], 6, 8, woodDk);
      }
    }
    bag.box(-6, 6, -8, -8, 6, 7, woodDk);

    // Side water barrel on left flank
    bag.box(-8, -7, -2, 1, 5, 8, barrel);
    bag.box(-8, -7, -2, -2, 5, 8, hoop);
    bag.box(-8, -7, 1, 1, 5, 8, hoop);
    bag.put(-8, 2, 6, brass);

    // Cargo crates & grain sacks
    bag.box(-5, -1, -7, -3, 6, 8, woodLt);
    bag.box(-5, -1, -7, -7, 6, 8, woodDk);
    putGoodsCluster(bag, -4, -6, 9, arch, true);
    putGoodsCluster(bag, -2, -4, 9, arch, false);

    bag.box(1, 5, -6, -2, 6, 8, sack);
    bag.box(2, 4, -5, -3, 9, 9, sackSh);
    bag.put(3, -4, 10, rope);
    bag.box(-4, 4, 0, 3, 6, 7, sack);

    // Arched striped canvas canopy (z=9..19)
    var archRows = [
      { z: 9, x: 6 }, { z: 10, x: 6 }, { z: 11, x: 6 }, { z: 12, x: 6 },
      { z: 13, x: 5 }, { z: 14, x: 5 }, { z: 15, x: 4 },
      { z: 16, x: 4 }, { z: 17, x: 3 }, { z: 18, x: 2 }, { z: 19, x: 1 }
    ];
    for (var y = -7; y <= 3; y++) {
      var isRib = y === -7 || y === 3;
      var stripe = Math.floor((y + 10) / 2) % 2 === 0 ? arch.primary : arch.secondary;
      for (var r = 0; r < archRows.length; r++) {
        var row = archRows[r];
        if (row.z <= 17) {
          bag.put(-row.x, y, row.z, isRib ? woodDk : stripe);
          bag.put(row.x, y, row.z, isRib ? woodDk : stripe);
          if (row.z >= 16) {
            bag.put(-row.x + 1, y, row.z, stripe);
            bag.put(row.x - 1, y, row.z, stripe);
          }
        } else {
          bag.box(-row.x, row.x, y, y, row.z, row.z, isRib ? woodDk : stripe);
        }
      }
    }

    // Hanging rear lantern
    bag.put(5, -9, 13, iron);
    bag.put(5, -9, 12, woodDk);
    bag.put(5, -9, 11, lanternGlow);
    bag.put(5, -9, 10, lanternWarm);

    return bag.toSheetObj();
  }

  // =========================================================================
  // 5. Exterior Social Art Sculptures
  // =========================================================================
  function buildSculptOasisBust() {
    var stoneDk = '#8C7B63';
    var stone = '#C2B295';
    var stoneHi = '#E5D8C0';
    var teal = '#0D9488';
    var tealHi = '#2DD4BF';
    var gold = '#F59E0B';
    var goldHi = '#FDE047';
    var eye = '#181210';

    var bag = createCenteredBag(16, 16, 22, 8, 8);
    // Stepped sandstone plinth (z=0..4)
    bag.box(-4, 4, -4, 4, 0, 1, stoneDk);
    bag.box(-3, 3, -3, 3, 2, 4, stone);
    bag.box(-3, 3, 3, 3, 3, 3, teal); // inlaid band
    bag.put(0, 3, 3, goldHi);

    // Sculpted shoulders & neck (z=5..9)
    bag.box(-4, 4, -2, 2, 5, 7, stone);
    bag.box(-3, 3, -1, 2, 8, 9, stoneHi);
    bag.box(-2, 2, 2, 2, 7, 8, gold); // collar trim
    bag.put(0, 2, 7, tealHi);

    // Sculpted serene head (z=10..16)
    bag.ellip(0, 0, 13, 2.8, 2.6, 3.1, function (x, y, z) {
      return z >= 15 || y >= 2 ? stoneHi : stone;
    });
    bag.put(-1, 2, 13, eye);
    bag.put(1, 2, 13, eye);
    bag.put(0, 3, 12, stoneHi); // nose

    // Ornate teal & gold oasis crest (z=16..21)
    bag.box(-3, 3, -2, 2, 16, 18, teal);
    bag.box(-3, 3, 2, 2, 16, 17, gold);
    bag.box(-2, 2, -1, 1, 19, 20, tealHi);
    bag.put(0, 2, 19, goldHi);
    bag.put(0, 1, 21, goldHi);
    return bag.toSheetObj();
  }

  function buildSculptWindTotem() {
    var stoneDk = '#64748B';
    var stoneHi = '#CBD5E1';
    var moss = '#65A30D';
    var cedarDk = '#4A2B17';
    var cedar = '#7C4A2D';
    var cedarHi = '#A97046';
    var teal = '#2DD4BF';
    var brass = '#F0B85A';
    var brassHi = '#FACC15';

    var bag = createCenteredBag(16, 16, 26, 8, 8);
    // Stone base (z=0..3)
    bag.box(-4, 4, -4, 4, 0, 1, stoneDk);
    bag.box(-3, 3, -3, 3, 2, 3, stoneHi);
    bag.put(-3, 3, 2, moss);
    bag.put(3, -2, 2, moss);

    // Tall carved cedar column (z=4..24)
    bag.box(-2, 2, -2, 2, 4, 23, function (x, y, z) {
      if (z === 8 || z === 14 || z === 20) return cedarDk;
      return y >= 1 ? cedarHi : cedar;
    });
    // Carved face tiers
    bag.put(-1, 2, 11, teal);
    bag.put(1, 2, 11, teal);
    bag.box(-1, 1, 2, 2, 9, 9, brass);
    bag.put(-1, 2, 18, brassHi);
    bag.put(1, 2, 18, brassHi);
    bag.box(-1, 1, 2, 2, 16, 16, teal);

    // Winged wind crossbeam (z=15..18)
    bag.box(-6, 6, 0, 1, 16, 17, cedarHi);
    bag.box(-6, -4, 0, 1, 18, 18, cedar);
    bag.box(4, 6, 0, 1, 18, 18, cedar);

    // Hanging brass wind chimes (z=10..15)
    for (var s = -1; s <= 1; s += 2) {
      bag.box(s * 5, s * 5, 0, 0, 12, 15, brass);
      bag.put(s * 5, 0, 11, brassHi);
      bag.box(s * 4, s * 4, 0, 0, 13, 15, brassHi);
    }

    // Crown finial (z=24..25)
    bag.box(-1, 1, -1, 1, 24, 24, brass);
    bag.put(0, 0, 25, brassHi);
    return bag.toSheetObj();
  }

  function buildSculptMosaicFountain() {
    var stoneDk = '#8C7B63';
    var stone = '#C8B48E';
    var stoneHi = '#EDE3D0';
    var teal = '#0D9488';
    var tealHi = '#2DD4BF';
    var gold = '#F59E0B';
    var water = '#0284C7';
    var waterHi = '#38BDF8';
    var spray = '#BAE6FD';
    var foam = '#FFFFFF';

    var bag = createCenteredBag(22, 22, 20, 11, 11);
    // Octagonal stone & turquoise mosaic basin (z=0..5)
    bag.disc(0, 0, 0, 1, 8.6, 0, stoneDk);
    bag.disc(0, 0, 2, 5, 8.0, 6.2, function (x, y, z) {
      if (z === 5) return stoneHi;
      if (z === 3 && ((Math.round(x + y) & 1) === 0)) return tealHi;
      if (z === 4 && (Math.abs(x) === 7 || Math.abs(y) === 7)) return gold;
      return (Math.round(x + y) & 1) === 0 ? teal : stone;
    });

    // Water pool (z=2..4)
    bag.disc(0, 0, 2, 4, 6.1, 0, function (x, y, z, d) {
      if (z < 4) return water;
      return d > 4.6 ? waterHi : water;
    });

    // Central carved pedestal + upper bowl (z=2..13)
    bag.disc(0, 0, 2, 10, 2.0, 0, function (x, y, z) {
      return z % 3 === 0 ? teal : stoneHi;
    });
    bag.disc(0, 0, 11, 12, 3.6, 0, function (x, y, z) {
      return z === 12 ? tealHi : stone;
    });
    bag.disc(0, 0, 12, 12, 2.5, 0, waterHi);

    // Central water jet plume & droplets (z=13..19)
    bag.box(0, 0, 0, 0, 13, 18, spray);
    bag.put(0, 0, 19, foam);
    bag.put(-1, 0, 17, foam);
    bag.put(1, 0, 17, foam);
    bag.put(0, -1, 16, waterHi);
    bag.put(0, 1, 16, waterHi);
    bag.put(-2, 0, 14, spray);
    bag.put(2, 0, 14, spray);
    bag.put(0, -2, 14, spray);
    bag.put(0, 2, 14, spray);
    return bag.toSheetObj();
  }

  function buildSculptClayObelisk() {
    var adobeDk = '#9A6040';
    var adobe = '#C7895E';
    var adobeHi = '#E5C6A2';
    var terra = '#C2410C';
    var terraHi = '#EA580C';
    var teal = '#0D9488';
    var tealHi = '#2DD4BF';
    var gold = '#F59E0B';
    var goldHi = '#FDE047';

    var bag = createCenteredBag(16, 16, 26, 8, 8);
    // Stepped adobe pedestal (z=0..5)
    bag.box(-5, 5, -5, 5, 0, 1, adobeDk);
    bag.box(-4, 4, -4, 4, 2, 3, adobe);
    bag.box(-3, 3, -3, 3, 4, 5, adobeHi);

    // Tapered glazed terracotta obelisk shaft (z=6..21)
    for (var z = 6; z <= 21; z++) {
      var half = z < 11 ? 2 : (z < 18 ? 1.5 : 1);
      var r = Math.floor(half);
      bag.box(-r, r, -r, r, z, z, function (x, y) {
        if (z === 9 || z === 15) return tealHi;
        if (z === 8 || z === 14) return teal;
        if (x === 0 && y === r && z % 2 === 1) return gold;
        return y >= 0 ? terraHi : terra;
      });
    }

    // Golden pyramidion cap (z=22..25)
    bag.box(-1, 1, -1, 1, 22, 23, gold);
    bag.put(0, 0, 24, goldHi);
    bag.put(0, 0, 25, goldHi);
    return bag.toSheetObj();
  }

  function buildSculptSunMonument() {
    var stoneDk = '#64748B';
    var stone = '#94A3B8';
    var stoneHi = '#CBD5E1';
    var goldDk = '#D97706';
    var gold = '#F59E0B';
    var goldHi = '#FDE047';
    var core = '#FEF08A';
    var teal = '#2DD4BF';

    var bag = createCenteredBag(18, 18, 24, 9, 9);
    // Ornate stone plinth (z=0..5)
    bag.box(-5, 5, -5, 5, 0, 1, stoneDk);
    bag.box(-4, 4, -4, 4, 2, 4, stone);
    bag.box(-4, 4, 4, 4, 3, 3, gold);
    bag.box(-3, 3, -3, 3, 5, 5, stoneHi);

    // Twin rising stone cradle brackets (z=6..10)
    bag.box(-3, -2, -1, 1, 6, 10, stone);
    bag.box(2, 3, -1, 1, 6, 10, stone);
    bag.box(-1, 1, -1, 1, 6, 8, stoneDk);

    // Radiant golden solar ring crest (z=10..21)
    var cz = 15.5;
    for (var z = 10; z <= 21; z++) {
      for (var x = -5; x <= 5; x++) {
        var d = Math.hypot(x, z - cz);
        if (d >= 3.0 && d <= 5.0) {
          bag.box(x, x, -1, 1, z, z, d >= 4.2 ? goldHi : gold);
        } else if (d < 1.6) {
          bag.box(x, x, 0, 0, z, z, d < 0.9 ? core : teal);
        }
      }
    }

    // Cardinal & diagonal solar rays
    bag.box(0, 0, 0, 0, 21, 23, goldHi);
    bag.box(-6, -6, 0, 0, 15, 16, goldHi);
    bag.box(6, 6, 0, 0, 15, 16, goldHi);
    bag.put(-5, 0, 20, goldDk);
    bag.put(5, 0, 20, goldDk);
    bag.put(-5, 0, 11, goldDk);
    bag.put(5, 0, 11, goldDk);

    return bag.toSheetObj();
  }

  var SCULPTURE_BUILDERS = {
    sculpt_oasis_bust: buildSculptOasisBust,
    sculpt_wind_totem: buildSculptWindTotem,
    sculpt_mosaic_fountain: buildSculptMosaicFountain,
    sculpt_clay_obelisk: buildSculptClayObelisk,
    sculpt_sun_monument: buildSculptSunMonument
  };

  function getCaravanKey(kind, archetype) {
    if (!CARAVAN_KINDS[kind]) return null;
    var arch = resolveArchetype(archetype);
    return 'caravan_' + kind + '_' + arch.id;
  }

  function ensureCaravanModel(kind, archetype) {
    if (!CARAVAN_KINDS[kind]) return null;
    if (typeof document === 'undefined') return null;

    var arch = resolveArchetype(archetype);
    var key = getCaravanKey(kind, arch.id);
    if (modelCache[key]) {
      return storeModel(key, modelCache[key]);
    }
    if (typeof window !== 'undefined' && window.customAvatarModels && window.customAvatarModels[key]) {
      return storeModel(key, window.customAvatarModels[key]);
    }

    var built = null;
    if (kind === 'camel') built = buildCamelModel(arch);
    else if (kind === 'mule') built = buildMuleModel(arch);
    else if (kind === 'tent') built = buildTentModel(arch);
    else if (kind === 'wagon') built = buildWagonModel(arch);

    if (!built) return null;
    return storeModel(key, built);
  }

  function getSculptureKey(sculptureId) {
    if (!SCULPTURE_IDS[sculptureId]) return null;
    return 'caravan_' + sculptureId;
  }

  function ensureSculptureModel(sculptureId) {
    if (!SCULPTURE_IDS[sculptureId]) return null;
    if (typeof document === 'undefined') return null;

    var key = getSculptureKey(sculptureId);
    if (modelCache[key]) {
      return storeModel(key, modelCache[key]);
    }
    if (typeof window !== 'undefined' && window.customAvatarModels && window.customAvatarModels[key]) {
      return storeModel(key, window.customAvatarModels[key]);
    }

    var builder = SCULPTURE_BUILDERS[sculptureId];
    var built = builder ? builder() : null;
    if (!built) return null;
    return storeModel(key, built);
  }

  global.DewfallCaravanModels = {
    getCaravanKey: getCaravanKey,
    ensureCaravanModel: ensureCaravanModel,
    getSculptureKey: getSculptureKey,
    ensureSculptureModel: ensureSculptureModel
  };
})(typeof window !== 'undefined' ? window : globalThis);
