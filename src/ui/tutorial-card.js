/**
 * Cartão de missão do tutorial: discreto no topo, ícone pixel, gotas de
 * progresso, Pular em 1 toque. Colapsa pra gotinha enquanto o Guardião anda.
 */
import { TUTORIAL_MISSIONS, currentMission, tutorialProgress, epilogueAvailable } from '../sim/tutorial.js';

export function createTutorialCard({ onSkip, onSummonRui, onSkipEpilogue } = {}) {
  const el = document.createElement('section');
  el.className = 'tutorial-card hidden';
  el.setAttribute('aria-live', 'polite');
  document.getElementById('app')?.appendChild(el);

  let lastKey = '';

  function render(world, { playerMoving = false } = {}) {
    const state = world?.tutorial;
    const mission = currentMission(state);
    const epilogue = epilogueAvailable(world);
    const summoned = state?.epilogue === 'summoned';

    if (!mission && !epilogue && !summoned) {
      if (lastKey !== 'hidden') {
        lastKey = 'hidden';
        el.className = 'tutorial-card hidden';
        el.innerHTML = '';
      }
      return;
    }

    const { doneCount, total } = tutorialProgress(state);
    const water = mission?.id === 'water' ? ` (${Math.min(3, state.waterCount)}/3)` : '';
    const key = `${mission?.id || ''}|${doneCount}|${water}|${epilogue}|${summoned}|${playerMoving}`;
    if (key === lastKey) return;
    lastKey = key;

    const drops = TUTORIAL_MISSIONS.map((m) =>
      `<img class="tutorial-drop${state.done[m.id] ? ' on' : ''}" src="/icons/gota-de-orvalho.svg" alt="" aria-hidden="true">`
    ).join('');

    el.className = `tutorial-card${playerMoving && mission ? ' collapsed' : ''}`;

    if (mission) {
      el.innerHTML = `
        <img class="tutorial-icon" src="${mission.icon}" alt="" aria-hidden="true">
        <div class="tutorial-body">
          <p class="tutorial-text"><strong>${mission.title}</strong> ${mission.text}${water}</p>
          <div class="tutorial-drops" aria-label="${doneCount} de ${total} missões">${drops}</div>
        </div>
        <button class="tutorial-skip" type="button">Pular</button>`;
      el.querySelector('.tutorial-skip')?.addEventListener('click', () => onSkip?.());
      return;
    }

    if (epilogue) {
      el.innerHTML = `
        <img class="tutorial-icon" src="/icons/raca-lagarto.svg" alt="" aria-hidden="true">
        <div class="tutorial-body">
          <p class="tutorial-text"><strong>Alguém vem aí.</strong> Um jacarezinho de roupa preta quer te conhecer — só de passagem.</p>
          <div class="tutorial-drops" aria-label="${doneCount} de ${total} missões">${drops}</div>
        </div>
        <div class="tutorial-actions">
          <button class="tutorial-summon" type="button">Receber o Rui</button>
          <button class="tutorial-skip" type="button">Agora não</button>
        </div>`;
      el.querySelector('.tutorial-summon')?.addEventListener('click', () => onSummonRui?.());
      el.querySelector('.tutorial-skip')?.addEventListener('click', () => onSkipEpilogue?.());
      return;
    }

    // Rui já chamado: cartão vira sussurro até ele partir
    el.innerHTML = `
      <img class="tutorial-icon" src="/icons/raca-lagarto.svg" alt="" aria-hidden="true">
      <div class="tutorial-body">
        <p class="tutorial-text"><strong>Rui, de passagem.</strong> Chegue perto e pergunte o que quiser sobre o jogo.</p>
      </div>
      <button class="tutorial-skip" type="button">Fechar</button>`;
    el.querySelector('.tutorial-skip')?.addEventListener('click', () => onSkipEpilogue?.());
  }

  return { render, el };
}
