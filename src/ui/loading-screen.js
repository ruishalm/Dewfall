/**
 * Tela de load diegética do DewKeeper.
 *
 * Mostra etapas reais do trabalho (gerar o vale, salvar, sincronizar,
 * abrir o interior) em vez de uma barra falsa: cada etapa só avança
 * quando a função dela termina, e entre uma etapa e outra cedemos um
 * frame para o navegador pintar a gota e o texto antes do próximo
 * trecho pesado. Assim o jogo nunca congela sem aviso.
 */

let overlay = null;
let titleEl = null;
let stageEl = null;
let dotsEl = null;
let activeRun = 0;

function ensureOverlay() {
  if (overlay || typeof document === 'undefined') return overlay;
  overlay = document.createElement('div');
  overlay.className = 'dew-loading hidden';
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');
  overlay.dataset.testid = 'dew-loading';
  overlay.innerHTML = `
    <div class="dew-loading-card">
      <img class="dew-loading-drop" src="/icons/gota-de-orvalho.svg" alt="" aria-hidden="true" draggable="false">
      <div class="dew-loading-title"></div>
      <div class="dew-loading-stage"></div>
      <div class="dew-loading-dots" aria-hidden="true"></div>
    </div>`;
  document.body.appendChild(overlay);
  titleEl = overlay.querySelector('.dew-loading-title');
  stageEl = overlay.querySelector('.dew-loading-stage');
  dotsEl = overlay.querySelector('.dew-loading-dots');
  return overlay;
}

function nextFrame() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    } else {
      setTimeout(resolve, 0);
    }
  });
}

export function showLoading({ title = 'DewKeeper', stage = 'Acordando o vale...' } = {}) {
  const el = ensureOverlay();
  if (!el) return;
  titleEl.textContent = title;
  stageEl.textContent = stage;
  dotsEl.innerHTML = '';
  el.classList.remove('hidden');
}

export function hideLoading() {
  activeRun += 1;
  overlay?.classList.add('hidden');
}

export function isLoadingVisible() {
  return Boolean(overlay && !overlay.classList.contains('hidden'));
}

/**
 * Roda as etapas em sequência mostrando a tela de load.
 * @param {{ title?: string, stages: Array<{ label: string, run: () => any }> }} opts
 * @returns {Promise<any>} resultado da última etapa
 */
export async function runWithLoading({ title = 'DewKeeper', stages = [] } = {}) {
  const el = ensureOverlay();
  const runId = ++activeRun;
  if (!el || stages.length === 0) {
    let result;
    for (const stage of stages) result = await stage.run();
    return result;
  }
  titleEl.textContent = title;
  dotsEl.innerHTML = stages.map(() => '<span class="dew-loading-dot"></span>').join('');
  const dots = [...dotsEl.children];
  el.classList.remove('hidden');
  let result;
  try {
    for (let i = 0; i < stages.length; i++) {
      if (runId !== activeRun) break;
      stageEl.textContent = stages[i].label;
      dots.forEach((dot, j) => {
        dot.classList.toggle('done', j < i);
        dot.classList.toggle('current', j === i);
      });
      // pinta a etapa antes de executar o trecho pesado dela
      await nextFrame();
      result = await stages[i].run();
      await nextFrame();
    }
    dots.forEach((dot) => {
      dot.classList.add('done');
      dot.classList.remove('current');
    });
    return result;
  } finally {
    if (runId === activeRun) el.classList.add('hidden');
  }
}
