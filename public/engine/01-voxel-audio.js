    // =========================================================================
    // ENGINE: CONSTRUTOR DE SLICE SHEETS (Base-36 / RLE) & ÁUDIO RETRO
    // =========================================================================
    function decodeRLERow(row) {
      return row.indexOf('*') !== -1
        ? row.replace(/\*([0-9a-z])(\d+);/g, (_, ch, n) => ch.repeat(+n))
        : row;
    }

    // Folha de fatias em atlas: cada camada guarda só a caixa ocupada (+1px de margem transparente),
    // empacotada em prateleiras em folhas de até SHEET_MAX px. Modelo grande (casa 220², árvore 160³)
    // caberia mal numa folha só (limite de canvas) e gastaria memória com camadas quase vazias.
    // Interface: { sheet, sheets, rects, count, w, h }; desenhe com drawSlice (sheet = primeira folha, compat).
    const SHEET_MAX = 4096;
    const _palRgbaCache = new Map();
    function palRgba(hex) {
      let v = _palRgbaCache.get(hex);
      if (v !== undefined) return v;
      v = 0;
      const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex).trim());
      if (m) {
        let s = m[1];
        if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
        const n = parseInt(s, 16);
        v = ((255 << 24) | ((n & 0xff) << 16) | (n & 0xff00) | ((n >> 16) & 0xff)) >>> 0; // ABGR (little-endian)
      } else if (typeof document !== 'undefined') {
        const c = document.createElement('canvas'); c.width = c.height = 1;
        const g = c.getContext('2d'); g.fillStyle = hex; g.fillRect(0, 0, 1, 1);
        const d = g.getImageData(0, 0, 1, 1).data;
        v = ((d[3] << 24) | (d[2] << 16) | (d[1] << 8) | d[0]) >>> 0;
      }
      _palRgbaCache.set(hex, v);
      return v;
    }

    function buildSliceSheet(data, pal) {
      const cnt = data.length;
      const h = data[0].length;
      const w = decodeRLERow(data[0][0]).length;
      const colors = new Uint32Array(pal.length);
      for (let i = 1; i < pal.length; i++) colors[i] = palRgba(pal[i]);
      // 1) decodifica as camadas (índice de cor) e acha a caixa ocupada de cada uma
      const layers = new Array(cnt);
      const boxes = new Array(cnt);
      for (let z = 0; z < cnt; z++) {
        const idx = new Uint8Array(w * h);
        let x0 = w, x1 = -1, y0 = h, y1 = -1;
        const rows = data[z];
        for (let y = 0; y < h; y++) {
          const row = decodeRLERow(rows[y]);
          const base = y * w;
          const str = typeof row === 'string';
          for (let x = 0; x < w; x++) {
            let val;
            if (str) {
              const c = row.charCodeAt(x);
              if (c === 48) continue; // '0'
              val = c <= 57 ? c - 48 : (c <= 90 ? c - 55 : c - 87); // 0-9, A-Z, a-z
            } else {
              val = parseInt(row[x], 36); // linha em array (formato antigo)
            }
            if (!(val > 0 && val < pal.length) || !colors[val]) continue;
            idx[base + x] = val;
            if (x < x0) x0 = x; if (x > x1) x1 = x;
            if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
        }
        layers[z] = idx;
        boxes[z] = x1 < 0 ? null : { x0: Math.max(0, x0 - 1), y0: Math.max(0, y0 - 1), x1: Math.min(w - 1, x1 + 1), y1: Math.min(h - 1, y1 + 1) };
      }
      // 2) empacota em prateleiras
      const rects = new Array(cnt).fill(null);
      const pages = [];
      let page = null;
      const newPage = () => { page = { W: 0, H: 0, x: 0, y: 0, rowH: 0 }; pages.push(page); };
      for (let z = 0; z < cnt; z++) {
        const b = boxes[z];
        if (!b) continue;
        const rw = b.x1 - b.x0 + 1, rh = b.y1 - b.y0 + 1;
        if (!page) newPage();
        if (page.x + rw > SHEET_MAX) { page.y += page.rowH; page.x = 0; page.rowH = 0; }
        if (page.y + rh > SHEET_MAX) { newPage(); }
        rects[z] = { s: pages.length - 1, x: page.x, y: page.y, w: rw, h: rh, ox: b.x0, oy: b.y0 };
        page.x += rw;
        if (rh > page.rowH) page.rowH = rh;
        if (page.x > page.W) page.W = page.x;
        if (page.y + page.rowH > page.H) page.H = page.y + page.rowH;
      }
      if (!pages.length) pages.push({ W: 1, H: 1 });
      // 3) pinta cada folha com ImageData
      const sheets = pages.map((pg) => {
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, pg.W);
        cv.height = Math.max(1, pg.H);
        return cv;
      });
      const imgs = sheets.map((cv) => cv.getContext('2d').createImageData(cv.width, cv.height));
      const pxs = imgs.map((img) => new Uint32Array(img.data.buffer));
      for (let z = 0; z < cnt; z++) {
        const r = rects[z];
        if (!r) continue;
        const px = pxs[r.s], SW = sheets[r.s].width, idx = layers[z];
        for (let y = 0; y < r.h; y++) {
          const src = (r.oy + y) * w + r.ox, dst = (r.y + y) * SW + r.x;
          for (let x = 0; x < r.w; x++) { const v = idx[src + x]; if (v) px[dst + x] = colors[v]; }
        }
      }
      sheets.forEach((cv, i) => cv.getContext('2d').putImageData(imgs[i], 0, 0));
      return { sheet: sheets[0], sheets, rects, count: cnt, w, h };
    }

    // Desenha a fatia z do modelo com o canto da grade em (dx, dy) (atlas de caixas ou folha em faixa antiga).
    function drawSlice(g, model, z, dx, dy) {
      if (model.rects) {
        const r = model.rects[z];
        if (r) g.drawImage(model.sheets[r.s], r.x, r.y, r.w, r.h, dx + r.ox, dy + r.oy, r.w, r.h);
      } else {
        g.drawImage(model.sheet, z * model.w, 0, model.w, model.h, dx, dy, model.w, model.h);
      }
    }

    let audioCtx = null;
    function playTone(freq, endFreq, dur, type = 'sine', gainVal = 0.08) {
      try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), audioCtx.currentTime + dur);
        g.gain.setValueAtTime(gainVal, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
        osc.connect(g);
        g.connect(audioCtx.destination);
        osc.start();
        osc.stop(audioCtx.currentTime + dur);
      } catch (e) {}
    }
    const sfxJump = () => playTone(310, 620, 0.14, 'triangle', 0.08);
    const sfxLand = () => playTone(160, 85, 0.07, 'sine', 0.05);
    const sfxBlocked = () => playTone(180, 110, 0.11, 'square', 0.04);
    const sfxCollect = () => {
      playTone(523.25, 783.99, 0.12, 'triangle', 0.09);
      setTimeout(() => playTone(783.99, 1046.5, 0.18, 'triangle', 0.09), 90);
    };
    const sfxDiscover = () => {
      playTone(440, 659.25, 0.12, 'sine', 0.07);
      setTimeout(() => playTone(659.25, 880, 0.16, 'sine', 0.07), 85);
    };
    const sfxChop = () => {
      playTone(210, 75, 0.09, 'triangle', 0.10);
      setTimeout(() => playTone(140, 55, 0.07, 'square', 0.05), 20);
    };
    const sfxCrumble = () => {
      playTone(135, 48, 0.18, 'sawtooth', 0.09);
      setTimeout(() => playTone(95, 40, 0.22, 'triangle', 0.08), 55);
    };
    const sfxShallowStep = () => {
      playTone(420, 240, 0.055, 'sine', 0.035);
      playTone(680, 380, 0.04, 'triangle', 0.02);
    };

