/**
 * Abertura contínua do DewKeeper.
 *
 * Em vez de criar o Guardião e "puff, jogo", a entrada num vale novo é
 * uma cena só: o mapa inteiro (minimapa assado pela engine) aproxima
 * até o oásis, dissolve para o jogo vivo já afastado, a câmera desce
 * girando até o Guardião, ele acorda com uma fala e só então HUD +
 * cartão do tutorial entram. Pulável a qualquer momento (botão, toque
 * ou tecla) e curta para quem prefere movimento reduzido.
 */

export const OPENING_DURATION_MS = 8200;
export const OPENING_REDUCED_MS = 1400;

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
// easeInOut suave: a câmera acelera devagar e assenta sem tranco.
const ease = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
const seg = (ms, from, to) => ease((ms - from) / (to - from));

export function shouldPlayOpening(world, { isNew = false } = {}) {
  return Boolean(
    isNew &&
    world?.tutorial?.active &&
    !world.tutorial.completed &&
    !world.tutorial.skipped &&
    !world.tutorial.openingSeen
  );
}

/**
 * Linha do tempo pura da cena (testável sem DOM).
 * Retorna o estado visual para um instante `ms`.
 */
export function openingFrameAt(ms, { reducedMotion = false } = {}) {
  if (reducedMotion) {
    const t = clamp01(ms / OPENING_REDUCED_MS);
    return {
      done: ms >= OPENING_REDUCED_MS,
      mapScale: 1,
      mapOpacity: 1 - t,
      blackOpacity: 1 - t,
      caption: t < 0.7 ? 0 : -1,
      zoom: 1,
      turn: Math.PI * 0.25,
      letterbox: 0,
      wake: ms >= OPENING_REDUCED_MS * 0.55,
      revealHud: ms >= OPENING_REDUCED_MS
    };
  }
  const t = Math.max(0, ms);
  // 0–0,9s: preto abre sobre o mapa inteiro.
  // 0,7–5,2s: mapa aproxima do oásis (duas marchas, sem corte).
  // 4,8–6,5s: mapa dissolve pro jogo vivo afastado; câmera gira.
  // 6,2s: Guardião acorda (fala). 6,5–8,2s: zoom final, barras somem,
  // HUD/tutorial entram no fim.
  const mapZoom = seg(t, 700, 5200);
  const liveIn = seg(t, 4800, 6500);
  const settle = seg(t, 6500, OPENING_DURATION_MS);
  return {
    done: t >= OPENING_DURATION_MS,
    mapScale: lerp(1.02, 4.8, mapZoom),
    mapOpacity: 1 - liveIn,
    blackOpacity: 1 - seg(t, 0, 900),
    caption: t < 3000 ? 0 : t < 6000 ? 1 : t < 7800 ? 2 : -1,
    zoom: t < 4800 ? 0.38 : lerp(lerp(0.38, 0.72, liveIn), 1, settle),
    turn: lerp(0, Math.PI * 0.25, seg(t, 4800, 7600)),
    letterbox: seg(t, 0, 700) * (1 - seg(t, 7000, 8200)),
    wake: t >= 6200,
    revealHud: t >= 7600
  };
}

const CAPTIONS = [
  'Um vale seco, esperando.',
  'No meio dele, uma nascente.',
  'E alguém acordando ao lado dela.'
];

/**
 * Toca a cena. `onCamera(zoom, turn)` dirige a câmera viva,
 * `onWake()` faz o Guardião falar, `onRevealHud()` libera HUD/tutorial
 * e `onDone({ skipped })` fecha. Retorna { skip, cancel }.
 */
export function playOpeningCinematic({
  mapImageUrl = '',
  oasis = { x: 0.48, y: 0.48 },
  onCamera,
  onWake,
  onRevealHud,
  onDone
} = {}) {
  if (typeof document === 'undefined') {
    onCamera?.(1, Math.PI * 0.25);
    onRevealHud?.();
    onDone?.({ skipped: true });
    return { skip() {}, cancel() {} };
  }

  const reducedMotion = Boolean(
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
  const duration = reducedMotion ? OPENING_REDUCED_MS : OPENING_DURATION_MS;

  const root = document.createElement('div');
  root.className = 'opening-cinematic';
  root.dataset.testid = 'opening-cinematic';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Abertura do vale');
  root.innerHTML = `
    <div class="opening-map-wrap" aria-hidden="true">
      ${mapImageUrl ? `<img class="opening-map" alt="" draggable="false">` : ''}
      <div class="opening-vignette"></div>
    </div>
    <div class="opening-black" aria-hidden="true"></div>
    <div class="opening-bar opening-bar-top" aria-hidden="true"></div>
    <div class="opening-bar opening-bar-bottom" aria-hidden="true"></div>
    <p class="opening-caption" aria-live="polite"></p>
    <button type="button" class="opening-skip">Pular abertura</button>`;
  const mapWrapEl = root.querySelector('.opening-map-wrap');
  const mapEl = root.querySelector('.opening-map');
  if (mapEl) {
    mapEl.src = mapImageUrl;
    const ox = Math.max(0, Math.min(1, oasis.x)) * 100;
    const oy = Math.max(0, Math.min(1, oasis.y)) * 100;
    mapEl.style.transformOrigin = `${ox}% ${oy}%`;
  }
  const blackEl = root.querySelector('.opening-black');
  const captionEl = root.querySelector('.opening-caption');
  const bars = [...root.querySelectorAll('.opening-bar')];
  document.body.appendChild(root);
  document.body.classList.add('opening-active');

  let raf = 0;
  let finished = false;
  let woke = false;
  let revealed = false;
  let lastCaption = -2;
  const startedAt = performance.now();

  function cleanup() {
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey, true);
    root.remove();
    document.body.classList.remove('opening-active');
  }

  function finish(skipped) {
    if (finished) return;
    finished = true;
    // Pular não pode deixar a câmera torta/afastada: assenta no normal.
    onCamera?.(1, Math.PI * 0.25);
    if (!woke) { woke = true; onWake?.(); }
    if (!revealed) { revealed = true; onRevealHud?.(); }
    cleanup();
    onDone?.({ skipped });
  }

  function onKey(ev) {
    // Durante a cena, tecla nenhuma vaza pro jogo (andar/pausar/ferramenta).
    ev.preventDefault();
    ev.stopPropagation();
    finish(true);
  }
  window.addEventListener('keydown', onKey, true);
  root.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    finish(true);
  });

  function frame(now) {
    if (finished) return;
    const ms = now - startedAt;
    const f = openingFrameAt(ms, { reducedMotion });
    if (mapEl) {
      mapEl.style.transform = `scale(${f.mapScale.toFixed(4)})`;
    }
    // o wrap inteiro (mapa + fundo + vinheta) dissolve pro jogo vivo
    mapWrapEl.style.opacity = String(f.mapOpacity);
    blackEl.style.opacity = String(f.blackOpacity);
    for (const bar of bars) bar.style.transform = `scaleY(${f.letterbox.toFixed(4)})`;
    if (f.caption !== lastCaption) {
      lastCaption = f.caption;
      captionEl.textContent = f.caption >= 0 ? CAPTIONS[f.caption] : '';
      captionEl.classList.remove('opening-caption-in');
      // reinicia a animação de entrada da legenda
      void captionEl.offsetWidth;
      if (f.caption >= 0) captionEl.classList.add('opening-caption-in');
    }
    onCamera?.(f.zoom, f.turn);
    if (f.wake && !woke) { woke = true; onWake?.(); }
    if (f.revealHud && !revealed) { revealed = true; onRevealHud?.(); }
    if (f.done || ms >= duration) {
      finish(false);
      return;
    }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  return {
    skip: () => finish(true),
    cancel: () => {
      if (finished) return;
      finished = true;
      cleanup();
    }
  };
}
