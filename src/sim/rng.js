/**
 * Deterministic PRNG, spatial integer hashing, 2D FBM value noise, and wind turbulence sampling.
 * Pure ES Module — zero DOM, window, or Canvas dependencies.
 */

/**
 * Create a deterministic 32-bit PRNG returning numbers in [0, 1).
 * @param {number} seed
 * @returns {() => number}
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function nextRandom() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fast deterministic integer coordinate hash returning [0, 1).
 * @param {number} x
 * @param {number} y
 * @param {number} [seed=1337]
 * @returns {number}
 */
export function hash2i(x, y, seed = 1337) {
  let h = (
    Math.imul(x | 0, 374761393) +
    Math.imul(y | 0, 668265263) +
    Math.imul(seed | 0, 1442695041)
  ) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function valueNoise2d(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;

  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);

  const n00 = hash2i(ix, iy, seed);
  const n10 = hash2i(ix + 1, iy, seed);
  const n01 = hash2i(ix, iy + 1, seed);
  const n11 = hash2i(ix + 1, iy + 1, seed);

  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return nx0 + (nx1 - nx0) * v;
}

/**
 * Smooth deterministic 2D fractal Brownian motion (3 octaves of value noise) in [0, 1].
 * @param {number} x
 * @param {number} y
 * @param {number} [seed=1337]
 * @returns {number}
 */
export function fbm2d(x, y, seed = 1337) {
  const o1 = valueNoise2d(x, y, seed) * 0.5;
  const o2 = valueNoise2d(x * 2.0, y * 2.0, seed + 101) * 0.25;
  const o3 = valueNoise2d(x * 4.0, y * 4.0, seed + 202) * 0.125;
  const val = (o1 + o2 + o3) / 0.875;
  return val < 0 ? 0 : val > 1 ? 1 : val;
}

/**
 * Sample local wind vector combining global direction/strength with spatial curl/gust turbulence.
 * @param {number} wx World/grid X coordinate
 * @param {number} wy World/grid Y coordinate
 * @param {number} simTime Simulation elapsed time in seconds
 * @param {number} windAngle Global wind angle in radians
 * @param {number} windStrength Global wind strength [0..1+]
 * @returns {{ wx: number, wy: number, speed: number }}
 */
export function sampleWind(wx, wy, simTime, windAngle, windStrength) {
  if (windStrength <= 0) {
    return { wx: 0, wy: 0, speed: 0 };
  }

  const baseX = Math.cos(windAngle) * windStrength;
  const baseY = Math.sin(windAngle) * windStrength;

  // Curl-like spatial eddies + moving gust front
  const nx = fbm2d(wx * 0.08 + simTime * 0.12, wy * 0.08 - simTime * 0.07, 7919) - 0.5;
  const ny = fbm2d(wx * 0.08 - simTime * 0.09 + 31.7, wy * 0.08 + simTime * 0.11 + 17.3, 104729) - 0.5;
  const gust = 0.75 + 0.5 * fbm2d(wx * 0.05 - simTime * 0.15, wy * 0.05 + simTime * 0.08, 4999);

  const turbScale = 0.45 * windStrength;
  const vx = baseX * gust + nx * turbScale;
  const vy = baseY * gust + ny * turbScale;

  return {
    wx: vx,
    wy: vy,
    speed: Math.hypot(vx, vy)
  };
}
