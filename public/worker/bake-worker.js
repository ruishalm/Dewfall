// Worker de blocos do terreno: carrega o mesmo código do baker da página e monta atlas sob pedido.
// Mensagens: init {cfg} → sync {arrays, estado} → patch {retângulo} → bake {tx, ty, seq} ⇒ tile {meta, bmp}.
self.window = self;
self.__IS_STUDIO__ = true;
let booted = false;

function applyState(m) {
  setWorldSeed(m.seed);
  bridges.length = 0;
  for (const b of m.bridges || []) bridges.push(b);
  if (m.voidCfg) Object.assign(VOID_CFG, m.voidCfg);
  (m.flowers || []).forEach((p, i) => { if (p) setFlowerPalette(i, p); });
  if (m.origin && typeof setWorldOrigin === 'function') setWorldOrigin(m.origin[0], m.origin[1]);
  if (typeof m.sunOccTop === 'number') sunOccTop = m.sunOccTop;
}
function arraysByName() {
  return { hmap, caveFloor, caveCeil, waterDepth, waterfallDropMask, matMap, shadowMask, noGrassMask, voidMask, coverMap, sunOccH, sunOccA };
}

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      self.__WORLD_CFG__ = m.cfg;
      // jogo exportado em .html único: as bibliotecas já vieram no mesmo Blob; no Studio/zip, pelos caminhos
      if (m.libs !== 'inline') importScripts(
        '../engine/00-math-noise.js', '../engine/00-world-config.js', '../engine/02-slice-baker.js',
        '../engine/02b-void.js', '../engine/03-terrain-sculptor.js', '../engine/00c-world-grid.js',
        '../engine/02e-sun-shade.js'
      );
      booted = true;
      return;
    }
    if (!booted) return;
    if (m.type === 'sync') {
      const A = arraysByName();
      for (const k in m.arrays) if (A[k] && A[k].length === m.arrays[k].length) A[k].set(m.arrays[k]);
      applyState(m);
      computeWaterfallDrops();
      return;
    }
    if (m.type === 'patch') {
      const A = arraysByName();
      for (const k in m.arrays) {
        const dst = A[k], src = m.arrays[k];
        if (!dst) continue;
        for (let y = 0; y < m.h; y++) dst.set(src.subarray(y * m.w, y * m.w + m.w), (m.y0 + y) * mw + m.x0);
      }
      applyState(m);
      return;
    }
    if (m.type === 'bake') {
      const A = buildTileAtlas(m.tx, m.ty, m.sun || null);
      let bmp = null;
      if (A.atlas) {
        const oc = new OffscreenCanvas(A.W, A.H);
        oc.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(A.atlas.buffer), A.W, A.H), 0, 0);
        bmp = oc.transferToImageBitmap();
      }
      self.postMessage({ type: 'tile', tx: m.tx, ty: m.ty, seq: m.seq, sunKey: m.sun ? m.sun.key : null, meta: A.meta, W: A.W, H: A.H, bmp }, bmp ? [bmp] : []);
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err && err.stack || err) });
  }
};
