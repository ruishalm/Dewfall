/**
 * Controle de tempo do jogador: pausa, normal e no máximo 2×.
 * Módulo puro para poder testar sem DOM.
 */
export const TIME_MODE_SPEED = { pause: 0, play: 1, fast: 2 };

export function speedForTimeMode(mode) {
  return Object.hasOwn(TIME_MODE_SPEED, mode) ? TIME_MODE_SPEED[mode] : 1;
}

export function togglePauseMode(mode) {
  return mode === 'pause' ? 'play' : 'pause';
}

/** Debug antigo (×5) não passa do teto do jogador. */
export function timeModeForSpeedMultiplier(mult) {
  if (!Number.isFinite(mult) || mult <= 0) return 'pause';
  return mult > 1 ? 'fast' : 'play';
}

/**
 * Botão direito / Esc: cancela preview de construção, escultura ou
 * ferramenta ativa e volta ao Cursor. Já no Cursor, não faz nada.
 */
export function shouldCancelTool(uiState) {
  if (!uiState) return false;
  return Boolean(uiState.placingBuild || uiState.placingSculptureId || !uiState.panMode);
}
