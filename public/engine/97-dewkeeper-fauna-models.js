/**
 * DewKeeper 3D Voxel Fauna Models (v0.9.3)
 * Classic browser script exposing:
 *   window.__DEWKEEPER_FAUNA_MODELS__ = { has3dModel(kind), getModelKey(kind, variant), ensureModel(kind, variant) }
 */
(function (global) {
  'use strict';

  var SUPPORTED_KINDS = {
    cat: true,
    chicken: true,
    fennec: true,
    hare: true,
    heron: true,
    turtle: true,
    armadillo: true,
    owl: true,
    frog: true,
    songbird: true,
    lizard: true
  };

  var DEFAULT_VARIANTS = {
    cat: 'calico',
    chicken: 'white'
  };

  var DARK_ACCENT = [59, 34, 25]; // #3B2219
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

  function hexToU32(hex) {
    if (!hex || typeof hex !== 'string') return 0;
    if (hex.indexOf('rgba') === 0 || hex === 'transparent') return 0;
    if (hex.charAt(0) === '#') {
      var clean = hex.slice(1);
      if (clean.length === 3) {
        clean = clean.charAt(0) + clean.charAt(0) + clean.charAt(1) + clean.charAt(1) + clean.charAt(2) + clean.charAt(2);
      }
      var n = parseInt(clean, 16);
      if (isNaN(n)) return 0;
      return packRGBA((n >> 16) & 255, (n >> 8) & 255, n & 255, 255);
    }
    return 0;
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

  function parseSliceRow(row) {
    if (Array.isArray(row)) return row;
    if (typeof row !== 'string') return [];
    if (row.indexOf(',') !== -1) return row.split(',');
    return row;
  }

  function parseCellVal(row, x) {
    if (typeof row === 'string') {
      var ch = row.charCodeAt(x);
      if (ch === 48 || isNaN(ch)) return 0; // '0'
      if (ch <= 57) return ch - 48;
      if (ch <= 90) return ch - 55;
      return ch - 87;
    }
    var raw = row[x];
    if (!raw || raw === '0' || raw === 0) return 0;
    var num = typeof raw === 'number' ? raw : parseInt(raw, 36);
    return isNaN(num) ? 0 : num;
  }

  function createSheetCanvas(w, h, count, bufOut) {
    if (typeof document === 'undefined') return null;
    var sheet = document.createElement('canvas');
    sheet.width = w * count;
    sheet.height = h;
    var ctx = sheet.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    var img = ctx.createImageData(sheet.width, h);
    var buf = new Uint32Array(img.data.buffer);
    if (bufOut) bufOut(buf, sheet.width);
    ctx.putImageData(img, 0, 0);
    return { sheet: sheet, count: count, w: w, h: h };
  }

  function buildCatModel(variant) {
    if (typeof document === 'undefined') return null;
    var petData = global.__DEWKEEPER_PET_DATA__;
    if (!petData || !petData.CAT_BODY_SLICES || !petData.CAT_SKINS) return null;

    var pal = petData.CAT_SKINS[variant] || petData.CAT_SKINS.calico;
    if (!pal) return null;

    var bodySlices = petData.CAT_BODY_SLICES;
    var pawSlices = petData.CAT_PAW_SLICES || [];
    var count = bodySlices.length; // 16
    var w = 32;
    var h = 32;
    var palU32 = new Uint32Array(pal.length);
    for (var i = 1; i < pal.length; i++) {
      palU32[i] = hexToU32(pal[i]);
    }

    var buildCatFrame = function (pose) {
      return createSheetCanvas(w, h, count, function (buf, stride) {
        var diagA = pose;      // back-left + front-right
        var diagB = -pose;     // back-right + front-left
        var pawPlacements = [
          { px: 10, py: 11 + diagA },
          { px: 17, py: 11 + diagB },
          { px: 10, py: 19 + diagB },
          { px: 17, py: 19 + diagA }
        ];

        for (var z = 0; z < count; z++) {
          var xOff = z * w;
          var rows = bodySlices[z];
          if (rows) {
            for (var y = 0; y < h && y < rows.length; y++) {
              var row = parseSliceRow(rows[y]);
              var rowLen = row.length;
              var dstRow = y * stride + xOff;
              for (var x = 0; x < w && x < rowLen; x++) {
                var val = parseCellVal(row, x);
                if (val > 0 && val < palU32.length && palU32[val]) {
                  buf[dstRow + x] = palU32[val];
                }
              }
            }
          }

          if ((z === 0 || z === 1) && pawSlices[z]) {
            var pawRows = pawSlices[z];
            for (var p = 0; p < pawPlacements.length; p++) {
              var spot = pawPlacements[p];
              for (var py = 0; py < pawRows.length; py++) {
                var dy = spot.py + py;
                if (dy < 0 || dy >= h) continue;
                var pawRow = parseSliceRow(pawRows[py]);
                for (var px = 0; px < pawRow.length; px++) {
                  var dx = spot.px + px;
                  if (dx < 0 || dx >= w) continue;
                  var pv = parseCellVal(pawRow, px);
                  if (pv > 0 && pv < palU32.length && palU32[pv]) {
                    buf[dy * stride + xOff + dx] = palU32[pv];
                  }
                }
              }
            }
          }
        }
      });
    };

    var idle = buildCatFrame(0);
    if (!idle) return null;
    var strideA = buildCatFrame(1) || idle;
    var strideB = buildCatFrame(-1) || idle;
    var idleRef = { sheet: idle.sheet, count: count, w: w, h: h };
    return {
      sheet: idle.sheet,
      count: count,
      w: w,
      h: h,
      walkFrames: [idleRef, strideA, strideB]
    };
  }

  function buildChickenModel(variant) {
    if (typeof document === 'undefined') return null;
    var petData = global.__DEWKEEPER_PET_DATA__;
    if (!petData || !petData.CHICKEN_SLICES || !petData.CHICKEN_SKINS) return null;

    var pal = petData.CHICKEN_SKINS[variant] || petData.CHICKEN_SKINS.white;
    if (!pal) return null;

    var slices = petData.CHICKEN_SLICES;
    var count = slices.length; // 16
    var w = petData.CHICKEN_WIDTH || 24;
    var h = petData.CHICKEN_HEIGHT || 24;
    var palU32 = new Uint32Array(pal.length);
    for (var i = 1; i < pal.length; i++) {
      palU32[i] = hexToU32(pal[i]);
    }

    var buildChickenFrame = function (pose) {
      return createSheetCanvas(w, h, count, function (buf, stride) {
        for (var z = 0; z < count; z++) {
          var xOff = z * w;
          var rows = slices[z];
          if (!rows) continue;
          var isFootSlice = z <= 3;
          for (var y = 0; y < h && y < rows.length; y++) {
            var row = parseSliceRow(rows[y]);
            var rowLen = row.length;
            var dxShift = isFootSlice && pose !== 0 ? (y < 12 ? pose : -pose) : 0;
            var dstRow = y * stride + xOff;
            for (var x = 0; x < w && x < rowLen; x++) {
              var val = parseCellVal(row, x);
              if (val > 0 && val < palU32.length && palU32[val]) {
                var tx = x + dxShift;
                if (tx >= 0 && tx < w) {
                  buf[dstRow + tx] = palU32[val];
                }
              }
            }
          }
        }
      });
    };

    var idle = buildChickenFrame(0);
    if (!idle) return null;
    var strideA = buildChickenFrame(1) || idle;
    var strideB = buildChickenFrame(-1) || idle;
    var idleRef = { sheet: idle.sheet, count: count, w: w, h: h };
    return {
      sheet: idle.sheet,
      count: count,
      w: w,
      h: h,
      walkFrames: [idleRef, strideA, strideB]
    };
  }

  function createVoxelBag(w, h, count) {
    var voxels = new Map();
    var maxZ = Math.max(1, count - 1);

    function set(x, y, z, rgb, shadeByZ) {
      var xi = Math.round(x);
      var yi = Math.round(y);
      var zi = Math.round(z);
      if (xi < 0 || xi >= w || yi < 0 || yi >= h || zi < 0 || zi >= count) return;
      var useShade = shadeByZ !== false;
      var factor = useShade ? (0.86 + 0.14 * (zi / maxZ)) : 1;
      var r = Math.min(255, Math.max(0, Math.round(rgb[0] * factor)));
      var g = Math.min(255, Math.max(0, Math.round(rgb[1] * factor)));
      var b = Math.min(255, Math.max(0, Math.round(rgb[2] * factor)));
      voxels.set(zi * w * h + yi * w + xi, [r, g, b]);
    }

    function box(x0, y0, z0, x1, y1, z1, rgbOrFn) {
      var xa = Math.max(0, Math.round(Math.min(x0, x1)));
      var xb = Math.min(w - 1, Math.round(Math.max(x0, x1)));
      var ya = Math.max(0, Math.round(Math.min(y0, y1)));
      var yb = Math.min(h - 1, Math.round(Math.max(y0, y1)));
      var za = Math.max(0, Math.round(Math.min(z0, z1)));
      var zb = Math.min(count - 1, Math.round(Math.max(z0, z1)));
      var isFn = typeof rgbOrFn === 'function';
      for (var z = za; z <= zb; z++) {
        for (var y = ya; y <= yb; y++) {
          for (var x = xa; x <= xb; x++) {
            var c = isFn ? rgbOrFn(x, y, z) : rgbOrFn;
            if (c) set(x, y, z, c, true);
          }
        }
      }
    }

    function ellip(cx, cy, cz, rx, ry, rz, rgbOrFn) {
      var x0 = Math.max(0, Math.floor(cx - rx));
      var x1 = Math.min(w - 1, Math.ceil(cx + rx));
      var y0 = Math.max(0, Math.floor(cy - ry));
      var y1 = Math.min(h - 1, Math.ceil(cy + ry));
      var z0 = Math.max(0, Math.floor(cz - rz));
      var z1 = Math.min(count - 1, Math.ceil(cz + rz));
      var isFn = typeof rgbOrFn === 'function';
      for (var z = z0; z <= z1; z++) {
        var dz = (z - cz) / (rz || 1);
        for (var y = y0; y <= y1; y++) {
          var dy = (y - cy) / (ry || 1);
          for (var x = x0; x <= x1; x++) {
            var dx = (x - cx) / (rx || 1);
            var d = dx * dx + dy * dy + dz * dz;
            if (d <= 1.0) {
              var c = isFn ? rgbOrFn(x, y, z, dx, dy, dz, d) : rgbOrFn;
              if (c) set(x, y, z, c, true);
            }
          }
        }
      }
    }

    function toSheetObj() {
      return createSheetCanvas(w, h, count, function (buf, stride) {
        var wh = w * h;
        voxels.forEach(function (rgb, idx) {
          var z = Math.floor(idx / wh);
          var rem = idx - z * wh;
          var y = Math.floor(rem / w);
          var x = rem - y * w;
          buf[y * stride + z * w + x] = packRGBA(rgb[0], rgb[1], rgb[2], 255);
        });
      });
    }

    return {
      w: w,
      h: h,
      count: count,
      set: set,
      box: box,
      ellip: ellip,
      toSheetObj: toSheetObj
    };
  }

  function buildPoseModel(w, h, count, buildFn) {
    if (typeof document === 'undefined') return null;
    var makeFrame = function (pose) {
      var bag = createVoxelBag(w, h, count);
      buildFn(bag, pose);
      return bag.toSheetObj();
    };
    var idle = makeFrame(0);
    if (!idle) return null;
    var strideA = makeFrame(1) || idle;
    var strideB = makeFrame(-1) || idle;
    var idleRef = { sheet: idle.sheet, count: count, w: w, h: h };
    return {
      sheet: idle.sheet,
      count: count,
      w: w,
      h: h,
      walkFrames: [idleRef, strideA, strideB]
    };
  }

  function buildFennecModel() {
    var ORANGE = [232, 134, 62];
    var ORANGE_LIGHT = [242, 162, 92];
    var CREAM = [253, 240, 213];
    var EAR_PINK = [242, 162, 171];

    return buildPoseModel(14, 14, 16, function (bag, pose) {
      // 4 legs z=0..3 with alternating diagonal stride
      var dA = pose;
      var dB = -pose;
      var legs = [
        [4, 4 + dA],
        [8, 4 + dB],
        [4, 9 + dB],
        [8, 9 + dA]
      ];
      for (var i = 0; i < legs.length; i++) {
        var lx = legs[i][0];
        var ly = legs[i][1];
        bag.box(lx, ly, 0, lx + 1, ly + 1, 0, CREAM);
        bag.box(lx, ly, 1, lx + 1, ly + 1, 3, ORANGE);
      }

      // Rounded orange-cream torso z=3..8
      bag.ellip(6.5, 6.5, 5.5, 3.3, 3.8, 2.7, function (x, y, z) {
        if (z <= 4 || (y >= 9 && z <= 6)) return CREAM;
        return z >= 7 ? ORANGE_LIGHT : ORANGE;
      });

      // Fluffy upturned tail z=5..11
      bag.box(6, 2, 5, 7, 3, 6, ORANGE);
      bag.ellip(6.5, 2.0, 8.2, 1.8, 1.5, 1.9, ORANGE_LIGHT);
      bag.box(6, 1, 10, 7, 2, 11, CREAM);

      // Neck & head z=7..12
      bag.box(5, 8, 7, 8, 10, 8, ORANGE);
      bag.ellip(6.5, 9.5, 9.8, 3.0, 2.6, 2.2, function (x, y, z) {
        if (z <= 8 && y >= 10) return CREAM;
        if ((x <= 4 || x >= 9) && y >= 9 && z <= 10) return CREAM;
        return z >= 11 ? ORANGE_LIGHT : ORANGE;
      });

      // Snout & facial accents
      bag.box(6, 11, 8, 7, 12, 9, CREAM);
      bag.set(6, 13, 9, DARK_ACCENT);
      bag.set(7, 13, 9, DARK_ACCENT);
      bag.set(4, 11, 10, DARK_ACCENT);
      bag.set(9, 11, 10, DARK_ACCENT);

      // Tall dark-tipped inner-pink upright ears z=12..15
      for (var z = 12; z <= 14; z++) {
        var wOff = z === 14 ? 1 : 2;
        bag.box(3, 8, z, 3 + wOff, 9, z, function (x, y) {
          return (y === 9 && x === 4) ? EAR_PINK : ORANGE;
        });
        bag.box(10 - wOff, 8, z, 10, 9, z, function (x, y) {
          return (y === 9 && x === 9) ? EAR_PINK : ORANGE;
        });
      }
      bag.box(3, 8, 15, 4, 8, 15, DARK_ACCENT);
      bag.box(9, 8, 15, 10, 8, 15, DARK_ACCENT);
    });
  }

  function buildHareModel() {
    var FUR = [168, 114, 62];
    var FUR_LIGHT = [194, 140, 82];
    var CREAM = [254, 243, 199];
    var EAR_PINK = [242, 168, 178];

    return buildPoseModel(12, 12, 15, function (bag, pose) {
      // Hind & front paws z=0..2
      var hindDy = pose;
      var frontDy = -pose;
      bag.box(3, 3 + hindDy, 0, 4, 5 + hindDy, 1, CREAM);
      bag.box(7, 3 + hindDy, 0, 8, 5 + hindDy, 1, CREAM);
      bag.box(3, 3 + hindDy, 2, 4, 4 + hindDy, 2, FUR);
      bag.box(7, 3 + hindDy, 2, 8, 4 + hindDy, 2, FUR);

      bag.box(4, 7 + frontDy, 0, 4, 8 + frontDy, 2, CREAM);
      bag.box(7, 7 + frontDy, 0, 7, 8 + frontDy, 2, CREAM);

      // Plump haunches z=2..7
      bag.ellip(5.5, 4.8, 4.5, 3.2, 3.0, 2.6, function (x, y, z) {
        if (z <= 3 && y >= 6) return CREAM;
        return z >= 6 ? FUR_LIGHT : FUR;
      });

      // Fluffy cream tail z=3..5
      bag.box(5, 1, 3, 6, 2, 5, CREAM);

      // Torso & lifted head z=6..10
      bag.ellip(5.5, 6.2, 6.8, 2.5, 2.6, 1.6, function (x, y, z) {
        return y >= 8 && z <= 7 ? CREAM : FUR;
      });
      bag.ellip(5.5, 7.6, 8.8, 2.5, 2.4, 1.9, function (x, y, z) {
        if (y >= 9 && z <= 8) return CREAM;
        return z >= 10 ? FUR_LIGHT : FUR;
      });
      bag.set(3, 8, 9, DARK_ACCENT);
      bag.set(8, 8, 9, DARK_ACCENT);
      bag.set(5, 10, 8, DARK_ACCENT);
      bag.set(6, 10, 8, DARK_ACCENT);

      // Tall rabbit ears z=11..14
      for (var z = 11; z <= 14; z++) {
        bag.set(3, 6, z, FUR);
        bag.set(4, 6, z, FUR);
        bag.set(3, 7, z, z <= 13 ? EAR_PINK : FUR_LIGHT);
        bag.set(4, 7, z, z <= 13 ? EAR_PINK : FUR_LIGHT);

        bag.set(7, 6, z, FUR);
        bag.set(8, 6, z, FUR);
        bag.set(7, 7, z, z <= 13 ? EAR_PINK : FUR_LIGHT);
        bag.set(8, 7, z, z <= 13 ? EAR_PINK : FUR_LIGHT);
      }
    });
  }

  function buildHeronModel() {
    var LEG_SLATE = [71, 85, 105];
    var WHITE = [244, 247, 251];
    var SLATE_WING = [148, 163, 184];
    var DARK_SLATE = [51, 65, 85];
    var BEAK_GOLD = [245, 158, 11];

    return buildPoseModel(14, 14, 22, function (bag, pose) {
      // Slender dark legs z=0..7
      var lDy = pose;
      var rDy = -pose;
      bag.box(4, 6 + lDy, 0, 5, 7 + lDy, 0, LEG_SLATE);
      bag.box(8, 6 + rDy, 0, 9, 7 + rDy, 0, LEG_SLATE);
      bag.box(5, 6 + lDy, 1, 5, 6 + lDy, 4, LEG_SLATE);
      bag.box(8, 6 + rDy, 1, 8, 6 + rDy, 4, LEG_SLATE);
      bag.box(5, 6, 5, 5, 6, 7, LEG_SLATE);
      bag.box(8, 6, 5, 8, 6, 7, LEG_SLATE);

      // Rounded slate-white torso z=7..12
      bag.ellip(6.5, 5.8, 9.5, 3.3, 3.7, 2.7, function (x, y, z) {
        if (y <= 2 && z >= 9) return DARK_SLATE;
        if (Math.abs(x - 6.5) >= 2.2 && z >= 8) return SLATE_WING;
        return WHITE;
      });
      bag.box(5, 1, 9, 8, 2, 10, DARK_SLATE);

      // S-curved neck z=12..18
      bag.box(6, 8, 12, 7, 9, 13, WHITE);
      bag.box(6, 7, 14, 7, 8, 15, WHITE);
      bag.box(6, 8, 16, 7, 9, 18, WHITE);

      // Crested head & golden beak z=18..21
      bag.box(5, 8, 18, 8, 10, 20, WHITE);
      bag.box(6, 8, 21, 7, 9, 21, DARK_SLATE);
      bag.box(6, 6, 20, 7, 7, 21, DARK_SLATE); // trailing crest
      bag.set(5, 10, 19, DARK_ACCENT);
      bag.set(8, 10, 19, DARK_ACCENT);
      bag.box(6, 11, 18, 7, 13, 19, BEAK_GOLD);
    });
  }

  function buildTurtleModel() {
    var SKIN = [101, 163, 13];
    var SKIN_LIGHT = [132, 204, 22];
    var SHELL_OLIVE = [63, 98, 18];
    var SHELL_MOSS = [101, 138, 34];
    var SHELL_GROOVE = [44, 68, 14];
    var SHELL_RIM = [161, 132, 72];

    return buildPoseModel(14, 14, 11, function (bag, pose) {
      // 4 green legs z=0..3
      var dA = pose;
      var dB = -pose;
      var legs = [
        [3, 3 + dA],
        [9, 3 + dB],
        [3, 8 + dB],
        [9, 8 + dA]
      ];
      for (var i = 0; i < legs.length; i++) {
        bag.box(legs[i][0], legs[i][1], 0, legs[i][0] + 1, legs[i][1] + 1, 3, SKIN);
      }
      bag.box(6, 1, 2, 7, 2, 3, SKIN);

      // Thick domed olive/moss scuted shell z=2..10
      bag.ellip(6.5, 6.0, 2.5, 4.9, 4.9, 1.2, SHELL_RIM);
      bag.ellip(6.5, 6.0, 3.0, 4.6, 4.8, 7.1, function (x, y, z) {
        if (z < 2) return null;
        if (z === 2) return SHELL_RIM;
        var gx = Math.abs(x - 6.5);
        var gy = Math.abs(y - 6.0);
        if ((Math.round(gx) % 2 === 0 && Math.round(gy) % 2 === 0) || z === 6) {
          return SHELL_GROOVE;
        }
        return (x + y + z) % 3 === 0 ? SHELL_MOSS : SHELL_OLIVE;
      });

      // Lifted head z=4..7
      bag.box(5, 10, 3, 8, 11, 5, SKIN);
      bag.box(5, 11, 4, 8, 13, 7, SKIN_LIGHT);
      bag.set(5, 12, 6, DARK_ACCENT);
      bag.set(8, 12, 6, DARK_ACCENT);
    });
  }

  function buildArmadilloModel() {
    var TERRA = [168, 88, 52];
    var TERRA_DARK = [118, 54, 32];
    var CREAM_BAND = [230, 210, 184];
    var SKIN = [214, 178, 148];

    return buildPoseModel(14, 14, 11, function (bag, pose) {
      // 4 short legs z=0..2
      var dA = pose;
      var dB = -pose;
      bag.box(4, 4 + dA, 0, 5, 5 + dA, 2, SKIN);
      bag.box(8, 4 + dB, 0, 9, 5 + dB, 2, SKIN);
      bag.box(4, 8 + dB, 0, 5, 9 + dB, 2, SKIN);
      bag.box(8, 8 + dA, 0, 9, 9 + dA, 2, SKIN);

      // Tall banded terracotta/cream domed shell z=2..10
      bag.ellip(6.5, 6.2, 2.8, 4.4, 4.6, 7.3, function (x, y, z) {
        if (z < 2) return null;
        if (z === 2) return TERRA_DARK;
        if (y === 5 || y === 7 || y === 9) return CREAM_BAND;
        if (y === 4 || y === 6 || y === 8) return TERRA_DARK;
        return TERRA;
      });

      // Pointed snout, ears & curled tail z=2..4
      bag.box(5, 10, 3, 8, 11, 5, SKIN);
      bag.box(6, 11, 2, 7, 13, 4, SKIN);
      bag.set(6, 13, 3, DARK_ACCENT);
      bag.set(7, 13, 3, DARK_ACCENT);
      bag.set(5, 11, 5, DARK_ACCENT);
      bag.set(8, 11, 5, DARK_ACCENT);
      bag.set(4, 10, 6, TERRA);
      bag.set(9, 10, 6, TERRA);

      bag.box(6, 0, 2, 7, 2, 4, function (x, y, z) {
        return y === 1 ? CREAM_BAND : TERRA_DARK;
      });
    });
  }

  function buildOwlModel() {
    var BROWN = [120, 66, 36];
    var DARK_BROWN = [84, 42, 22];
    var BUFF = [226, 200, 162];
    var GOLD = [250, 204, 21];
    var AMBER = [245, 158, 11];

    return buildPoseModel(12, 12, 16, function (bag, pose) {
      // Talons z=0..1
      bag.box(3, 5, 0, 4, 7, 1, AMBER);
      bag.box(7, 5, 0, 8, 7, 1, AMBER);

      // Plump upright feathered body z=2..9
      bag.ellip(5.5, 5.5, 5.6, 3.8, 3.4, 4.0, function (x, y, z) {
        if (y >= 7 && Math.abs(x - 5.5) <= 2.2) {
          return (x + z) % 2 === 0 ? BUFF : BROWN;
        }
        if (Math.abs(x - 5.5) >= 2.6) return DARK_BROWN;
        return BROWN;
      });
      bag.box(4, 1, 2, 7, 2, 4, DARK_BROWN);

      // Wing flare on flight/walk frames
      if (pose !== 0) {
        var wingZ = pose > 0 ? 6 : 4;
        bag.box(0, 4, wingZ, 1, 6, wingZ + 2, DARK_BROWN);
        bag.box(10, 4, wingZ, 11, 6, wingZ + 2, DARK_BROWN);
      }

      // Large round head z=9..13 with golden eyes
      bag.ellip(5.5, 5.8, 11.2, 3.8, 3.4, 2.4, function (x, y, z) {
        if (y >= 8 && z >= 10 && z <= 12) return BUFF;
        return BROWN;
      });
      bag.box(3, 9, 11, 4, 9, 12, GOLD);
      bag.box(7, 9, 11, 8, 9, 12, GOLD);
      bag.set(4, 9, 11, DARK_ACCENT);
      bag.set(7, 9, 11, DARK_ACCENT);
      bag.box(5, 10, 10, 6, 10, 11, AMBER);

      // Ear tufts z=14..15
      bag.box(2, 6, 14, 3, 7, 15, DARK_BROWN);
      bag.box(8, 6, 14, 9, 7, 15, DARK_BROWN);
    });
  }

  function buildFrogModel() {
    var LIME = [132, 204, 22];
    var GREEN = [34, 197, 94];
    var EMERALD = [21, 128, 61];
    var BELLY = [254, 240, 138];
    var GOLD = [250, 204, 21];

    return buildPoseModel(12, 12, 10, function (bag, pose) {
      // Crouched hind & front legs z=0..3
      var dA = pose;
      var dB = -pose;
      bag.box(1, 2 + dA, 0, 3, 5 + dA, 3, EMERALD);
      bag.box(8, 2 + dB, 0, 10, 5 + dB, 3, EMERALD);
      bag.box(3, 8 + dB, 0, 4, 9 + dB, 2, GREEN);
      bag.box(7, 8 + dA, 0, 8, 9 + dA, 2, GREEN);

      // Chunky lime/emerald torso z=2..7
      bag.ellip(5.5, 5.8, 4.5, 3.6, 3.8, 2.6, function (x, y, z) {
        if (z <= 3 && y >= 6) return BELLY;
        return z >= 6 ? LIME : GREEN;
      });
      bag.box(3, 8, 3, 8, 10, 6, GREEN);
      bag.box(4, 10, 4, 7, 10, 4, DARK_ACCENT);

      // Raised golden/dark dorsal eyes z=8..9
      bag.box(3, 7, 7, 4, 8, 9, LIME);
      bag.box(7, 7, 7, 8, 8, 9, LIME);
      bag.set(3, 8, 8, GOLD);
      bag.set(8, 8, 8, GOLD);
      bag.set(3, 8, 9, DARK_ACCENT);
      bag.set(8, 8, 9, DARK_ACCENT);
    });
  }

  function buildSongbirdModel() {
    var YELLOW = [250, 204, 21];
    var BROWN = [138, 92, 52];
    var DARK_WING = [94, 58, 32];
    var WHITE = [248, 250, 252];
    var BEAK = [245, 158, 11];
    var LEG = [120, 90, 60];

    return buildPoseModel(10, 10, 11, function (bag, pose) {
      // Legs z=0..1
      bag.box(3, 4, 0, 3, 5, 1, LEG);
      bag.box(6, 4, 0, 6, 5, 1, LEG);

      // Plump yellow-breasted body & brown wings z=2..6
      bag.ellip(4.5, 4.5, 4.0, 3.0, 3.0, 2.2, function (x, y, z) {
        if (y >= 5) return YELLOW;
        if (Math.abs(x - 4.5) >= 2.0) return DARK_WING;
        return BROWN;
      });

      if (pose !== 0) {
        var wz = pose > 0 ? 5 : 3;
        bag.box(0, 3, wz, 1, 5, wz + 1, DARK_WING);
        bag.box(8, 3, wz, 9, 5, wz + 1, DARK_WING);
      }

      // Dark-capped head & beak z=6..9
      bag.ellip(4.5, 5.5, 7.5, 2.3, 2.2, 1.8, function (x, y, z) {
        if (z >= 8) return DARK_ACCENT;
        if (z === 7 && y >= 5 && (x <= 3 || x >= 6)) return WHITE;
        return YELLOW;
      });
      bag.set(3, 7, 7, DARK_ACCENT);
      bag.set(6, 7, 7, DARK_ACCENT);
      bag.box(4, 8, 7, 5, 9, 7, BEAK);

      // Cocked tail z=4..10
      bag.box(4, 1, 4, 5, 2, 5, BROWN);
      bag.box(4, 0, 6, 5, 1, 8, DARK_WING);
      bag.box(4, 0, 9, 5, 0, 10, DARK_ACCENT);
    });
  }

  function buildLizardModel() {
    var OLIVE = [101, 163, 13];
    var AMBER = [161, 130, 42];
    var CREST = [234, 179, 8];
    var BELLY = [234, 212, 160];

    return buildPoseModel(12, 14, 8, function (bag, pose) {
      // Splayed legs z=0..2
      var dA = pose;
      var dB = -pose;
      bag.box(1, 4 + dA, 0, 3, 5 + dA, 2, OLIVE);
      bag.box(8, 4 + dB, 0, 10, 5 + dB, 2, OLIVE);
      bag.box(1, 8 + dB, 0, 3, 9 + dB, 2, OLIVE);
      bag.box(8, 8 + dA, 0, 10, 9 + dA, 2, OLIVE);

      // Thick olive-amber torso & S-tail z=1..5
      bag.ellip(5.5, 7.0, 3.0, 2.5, 3.1, 2.1, function (x, y, z) {
        if (z <= 1) return BELLY;
        return z >= 4 ? AMBER : OLIVE;
      });
      bag.box(5, 3, 2, 6, 4, 3, OLIVE);
      bag.box(4, 2, 1, 5, 2, 2, AMBER);
      bag.box(4, 1, 1, 6, 1, 2, OLIVE);
      bag.box(6, 0, 1, 7, 0, 1, CREST);

      // Lifted head & bright dorsal crest z=4..7
      bag.box(4, 10, 3, 7, 11, 5, OLIVE);
      bag.box(5, 12, 4, 6, 13, 5, AMBER);
      bag.set(4, 11, 5, DARK_ACCENT);
      bag.set(7, 11, 5, DARK_ACCENT);
      bag.set(5, 13, 4, DARK_ACCENT);
      bag.set(6, 13, 4, DARK_ACCENT);

      // Bright dorsal crest along spine & crown
      for (var y = 5; y <= 11; y += 2) {
        var cz = y >= 10 ? 6 : 5;
        bag.box(5, y, cz, 6, y, cz + 1, CREST);
      }
    });
  }

  var WILDLIFE_BUILDERS = {
    fennec: buildFennecModel,
    hare: buildHareModel,
    heron: buildHeronModel,
    turtle: buildTurtleModel,
    armadillo: buildArmadilloModel,
    owl: buildOwlModel,
    frog: buildFrogModel,
    songbird: buildSongbirdModel,
    lizard: buildLizardModel
  };

  function has3dModel(kind) {
    return !!SUPPORTED_KINDS[kind];
  }

  function getModelKey(kind, variant) {
    var def = DEFAULT_VARIANTS[kind] || 'default';
    return 'fauna_' + kind + '_' + (variant || def);
  }

  function ensureModel(kind, variant) {
    if (!has3dModel(kind)) return null;
    if (typeof document === 'undefined') return null;

    var key = getModelKey(kind, variant);
    if (modelCache[key]) {
      return storeModel(key, modelCache[key]);
    }
    if (typeof window !== 'undefined' && window.customAvatarModels && window.customAvatarModels[key]) {
      return storeModel(key, window.customAvatarModels[key]);
    }

    var built = null;
    if (kind === 'cat') {
      built = buildCatModel(variant);
    } else if (kind === 'chicken') {
      built = buildChickenModel(variant);
    } else if (WILDLIFE_BUILDERS[kind]) {
      built = WILDLIFE_BUILDERS[kind]();
    }

    if (!built) return null;
    return storeModel(key, built);
  }

  global.__DEWKEEPER_FAUNA_MODELS__ = {
    has3dModel: has3dModel,
    getModelKey: getModelKey,
    ensureModel: ensureModel
  };
})(typeof window !== 'undefined' ? window : globalThis);
