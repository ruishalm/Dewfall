    // =========================================================================
    // WORKER DE BLOCOS: gera os atlas do terreno fora da thread principal (sem trancos ao andar).
    // O Worker guarda uma cópia dos dados do mundo: tudo após bakeTerrainSlices, só o retângulo nos pincéis.
    // Resultado velho (dados mudaram depois do pedido) é descartado pelo carimbo de sequência.
    // Sem Worker (arquivo local, testes, navegador sem OffscreenCanvas) tudo continua síncrono.
    // =========================================================================
    const TW = { w: null, state: 'off', seq: 0, fullSeq: 0, dirtyFull: true, stamps: new Map(), pending: new Set(), since: new Map(), inFlight: 0, done: 0 };
    const TW_MAX_IN_FLIGHT = 3;  // pedidos na fila do Worker (pouco: a prioridade muda quando a câmera anda)
    const TW_WAIT_MS = 250;      // bloco visível esperando mais que isso é gerado aqui mesmo

    function twArrays() {
      const a = { hmap, caveFloor, caveCeil, waterDepth, waterfallDropMask, matMap, shadowMask, noGrassMask };
      if (typeof voidMask !== 'undefined') a.voidMask = voidMask;
      if (typeof coverMap !== 'undefined') a.coverMap = coverMap;
      if (typeof sunOccH !== 'undefined') { a.sunOccH = sunOccH; a.sunOccA = sunOccA; }
      return a;
    }
    function twState() {
      return {
        seed: WORLD_SEED,
        bridges: typeof bridges !== 'undefined' ? bridges.map((b) => Object.assign({}, b)) : [],
        voidCfg: typeof VOID_CFG !== 'undefined' ? Object.assign({}, VOID_CFG) : null,
        flowers: FLOWER_PALETTES.map((p) => (p ? p.slice() : null)),
        origin: typeof WORLD_OX !== 'undefined' ? [WORLD_OX, WORLD_OY] : [0, 0],
        sunOccTop: typeof sunOccTop !== 'undefined' ? sunOccTop : 0
      };
    }
    function twStop() {
      if (TW.w) TW.w.terminate();
      TW.w = null; TW.state = 'none'; TW.pending.clear(); TW.inFlight = 0;
    }
    // Jogo exportado em .html único: os scripts estão embutidos (data-src); o Worker é montado em Blobs.
    const TW_LIBS = ['00-math-noise.js', '00-world-config.js', '02-slice-baker.js', '02b-void.js', '03-terrain-sculptor.js', '00c-world-grid.js', '02e-sun-shade.js'];
    function twInlineUrls() {
      if (!window.__BAKE_WORKER_INLINE__ || typeof document === 'undefined' || typeof Blob === 'undefined') return null;
      const byName = (n) => [...document.querySelectorAll('script[data-src]')].find((el) => el.dataset.src.endsWith(n) && (n !== '02-slice-baker.js' || el.dataset.src.includes('engine/')));
      const libs = TW_LIBS.map(byName);
      const wk = document.querySelector('script[type="text/plain"][data-src$="bake-worker.js"]');
      if (libs.some((el) => !el) || !wk) return null;
      // um Blob só (file:// não deixa o Worker importar outro Blob): config + bibliotecas + código do Worker
      const pre = 'self.window=self;self.__IS_STUDIO__=true;self.__WORLD_CFG__=' + JSON.stringify({ gridW: mw, gridH: mh, vox: VOX }) + ';';
      const code = [pre].concat(libs.map((el) => el.textContent), [wk.textContent]).join(';\u000a');
      return { libs: 'inline', worker: URL.createObjectURL(new Blob([code], { type: 'text/javascript' })) };
    }
    function twStart() {
      if (TW.state !== 'off') return TW.state === 'on';
      TW.state = 'none';
      if (typeof window === 'undefined' || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return false;
      const inline = twInlineUrls();
      // jogo exportado ainda carregando os scripts embutidos: tenta de novo no próximo pedido
      if (window.__BAKE_WORKER_INLINE__ && !inline) { TW.state = document.readyState === 'loading' ? 'off' : 'none'; return false; }
      const url = inline ? inline.worker : window.__BAKE_WORKER_URL__;
      if (!url) return false;
      try { TW.w = new Worker(url); } catch (e) { return false; }
      TW.w.onmessage = twMessage;
      TW.w.onerror = (e) => { console.warn('[blocos] Worker desligado:', e.message || e); twStop(); };
      TW.w.postMessage({ type: 'init', cfg: { gridW: mw, gridH: mh, vox: VOX }, libs: inline ? inline.libs : undefined });
      TW.state = 'on';
      TW.dirtyFull = true;
      return true;
    }
    function twSendSync() {
      TW.dirtyFull = false;
      const arrays = {}, transfer = [];
      for (const [name, src] of Object.entries(twArrays())) { const c = src.slice(); arrays[name] = c; transfer.push(c.buffer); }
      TW.w.postMessage({ type: 'sync', arrays, ...twState() }, transfer);
    }
    function twMessage(e) {
      const m = e.data;
      if (m.type === 'error') { console.warn('[blocos] erro no Worker:', m.message); twStop(); return; }
      if (m.type !== 'tile') return;
      const k = tileKey(m.tx, m.ty);
      TW.pending.delete(k);
      TW.inFlight = Math.max(0, TW.inFlight - 1);
      const cur = tileCache.get(k);
      // já existe: só troca se o que está na tela tem sol velho e este veio com o sol atual
      const upgrade = cur && cur.sunKey !== bakeSunKey() && m.sunKey === bakeSunKey();
      if (m.seq < TW.fullSeq || m.seq < (TW.stamps.get(k) || 0) || (cur && !upgrade)) { if (m.bmp) m.bmp.close(); return; }
      installTile(m.tx, m.ty, m.meta, m.W, m.H, m.bmp || null, m.sunKey ?? null);
      TW.since.delete(k);
      TW.done++;
    }

    // chamado pelo bakeTerrainSlices: o mundo todo mudou (o envio é feito no próximo pedido)
    function tileWorkerSync() {
      TW.fullSeq = ++TW.seq;
      TW.stamps.clear();
      TW.dirtyFull = true;
    }
    // chamado nos pincéis: manda só o retângulo alterado e marca os blocos que leem essas células
    function tileWorkerPatch(x0, y0, x1, y1) {
      if (TW.state !== 'on') return;
      const seq = ++TW.seq;
      const tx0 = Math.max(0, Math.floor((x0 - 2) / TILE)), ty0 = Math.max(0, Math.floor((y0 - 2) / TILE));
      const tx1 = Math.floor((x1 + 2) / TILE), ty1 = Math.floor((y1 + 2) / TILE);
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) TW.stamps.set(tileKey(tx, ty), seq);
      if (TW.dirtyFull) return; // o envio completo pendente já leva estes dados
      const w = x1 - x0 + 1, h = y1 - y0 + 1, arrays = {}, transfer = [];
      for (const [name, src] of Object.entries(twArrays())) {
        const out = new src.constructor(w * h);
        for (let y = 0; y < h; y++) out.set(src.subarray((y0 + y) * mw + x0, (y0 + y) * mw + x0 + w), y * w);
        arrays[name] = out; transfer.push(out.buffer);
      }
      TW.w.postMessage({ type: 'patch', x0, y0, w, h, arrays, ...twState() }, transfer);
    }
    // prepareVisibleTiles: pede ao Worker os blocos que faltam (visíveis primeiro, depois o anel).
    // Devolve false sem Worker (o chamador gera tudo aqui, como antes).
    function tileWorkerRequest(missing, ring, t0, stale = []) {
      if (!twStart()) return false;
      if (TW.dirtyFull) twSendSync();
      const now = performance.now();
      const since = new Map();
      for (const [tx, ty] of missing) {
        const k = tileKey(tx, ty);
        const s0 = TW.since.has(k) ? TW.since.get(k) : now;
        if (now - s0 > TW_WAIT_MS && performance.now() - t0 < TILE_MS_BUDGET) { bakeTile(tx, ty); continue; }
        since.set(k, s0);
      }
      TW.since = since;
      const sun = typeof BAKE_SUN !== 'undefined' ? BAKE_SUN : null;
      for (const list of [missing, stale, ring]) for (const [tx, ty] of list) {
        if (TW.inFlight >= TW_MAX_IN_FLIGHT) return true;
        const k = tileKey(tx, ty);
        if (TW.pending.has(k)) continue;
        if (list !== stale && tileCache.has(k)) continue;
        TW.pending.add(k);
        TW.inFlight++;
        TW.w.postMessage({ type: 'bake', tx, ty, seq: TW.seq, sun });
      }
      return true;
    }
