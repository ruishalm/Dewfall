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

export const OPENING_DURATION_MS = 9800;
export const OPENING_REDUCED_MS = 1400;

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
// Smootherstep (quintic): aceleração e assentamento bem mais macios
// que o smoothstep cúbico, sem tranco no começo nem no fim.
const ease = (t) => {
  const x = clamp01(t);
  return x * x * x * (x * (x * 6 - 15) + 10);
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
  // Cena longa e macia, sem zoom/giro brusco:
  // 0–1,4s: preto abre sobre o mapa inteiro.
  // 0,6–6,2s: mapa aproxima devagar do oásis (escala logarítmica,
  // velocidade percebida constante; teto menor que antes).
  // 5,2–7,6s: dissolve longo pro jogo vivo, já perto do enquadramento
  // final; câmera gira só ~16° no total, bem devagar.
  // 7,6s: Guardião acorda. 7,2–9,8s: assentamento final, barras
  // somem e HUD/tutorial entram no fim.
  const mapZoom = seg(t, 600, 6200);
  const liveIn = seg(t, 5200, 7600);
  const settle = seg(t, 7200, OPENING_DURATION_MS);
  return {
    done: t >= OPENING_DURATION_MS,
    mapScale: Math.exp(lerp(Math.log(1.02), Math.log(3.1), mapZoom)),
    mapOpacity: 1 - liveIn,
    blackOpacity: 1 - seg(t, 0, 1400),
    caption: t < 3600 ? 0 : t < 7000 ? 1 : t < 9200 ? 2 : -1,
    zoom: lerp(lerp(0.58, 0.82, liveIn), 1, settle),
    turn: lerp(Math.PI * 0.16, Math.PI * 0.25, seg(t, 4800, 9400)),
    letterbox: seg(t, 0, 1000) * (1 - seg(t, 8200, OPENING_DURATION_MS)),
    wake: t >= 7600,
    revealHud: t >= 9000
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
