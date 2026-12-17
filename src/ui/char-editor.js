/**
 * Bloco A — Editor de Personagem (Guardião Chibi).
 * Modal cozy com palco 360° interativo, abas de Espécie, Cabelo & Chapéu e Roupas & Cores.
 */
import {
  SPECIES_META,
  SPECIES_HAS_HAIR,
  SKIN_BY_SPECIES,
  ACCENT_BY_SPECIES,
  HAIRS,
  OUTFITS,
  PANTS_COLORS,
  HAT_STYLES,
  HAT_COLORS,
  PLAYER_HAIR_STYLES,
  DEFAULT_PLAYER_APPEARANCE,
  DONA_FLOR_PRESET,
  MBTI_TYPES,
  normalizeAppearance
} from '../sim/villager-catalog.js';
import { renderChibiTurntableToCanvas } from '../render/portrait-renderer.js';

const HAIR_STYLE_LABELS = {
  short: 'Curto',
  ponytail: 'Rabo de Cavalo',
  bun: 'Coque',
  curly: 'Cacheado',
  long: 'Longo',
  bald: 'Careca'
};

const HAT_STYLE_LABELS = {
  none: 'Sem Chapéu',
  straw_hat: 'Chapéu de Palha',
  turban: 'Turbante',
  bandana: 'Bandana',
  cap: 'Boina / Boné',
  flower_crown: 'Coroa de Flores'
};

const TABS = [
  { id: 'species', label: '🐾 Espécie' },
  { id: 'hair', label: '💇 Cabelo' },
  { id: 'hat', label: '👒 Chapéu' },
  { id: 'clothes', label: '👕 Roupas' },
  { id: 'personality', label: '✨ Perfil' }
];

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function normalizeColor(hex) {
  return String(hex || '').trim().toUpperCase();
}

export function createCharEditorModal({ onConfirm } = {}) {
  let draft = { ...DEFAULT_PLAYER_APPEARANCE };
  let activeTab = 'species';
  let angleRad = 0.55;
  let isWalking = false;
  let walkPhase = 0;
  let idlePhase = 0;
  let rafId = 0;
  let lastFrameTs = 0;
  let isDragging = false;
  let dragStartX = 0;
  let dragStartAngle = 0;
  let activePointerId = null;
  let pendingOnComplete = null;

  const DEFAULT_TITLE = '🎨 Personalizar Guardião';
  const DEFAULT_CONFIRM_LABEL = '✓ Confirmar Guardião';

  const modal = document.createElement('div');
  modal.id = 'charEditorModal';
  modal.className = 'char-editor-backdrop hidden';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'ceModalTitle');

  modal.innerHTML = `
    <div class="char-editor-card">
      <div class="char-editor-head">
        <h2 id="ceModalTitle" class="char-editor-title">🎨 Personalizar Guardião</h2>
        <button type="button" id="ceBtnClose" class="lbtn lbtn-mini ce-close-btn" aria-label="Fechar">✕</button>
      </div>
      <div class="char-editor-body">
        <div class="char-editor-stage">
          <div class="ce-canvas-wrap">
            <canvas id="cePreviewCanvas" class="char-preview-canvas" width="180" height="204"></canvas>
            <div class="ce-stage-hint">Arraste 360°</div>
          </div>
          <div class="ce-stage-meta">
            <div class="ce-stage-actions">
              <button type="button" id="ceBtnWalk" class="lbtn lbtn-mini ce-stage-btn">🚶 Andar</button>
              <button type="button" id="ceBtnRandom" class="lbtn lbtn-mini ce-stage-btn">🎲 Aleatório</button>
              <button type="button" id="ceBtnFlor" class="lbtn lbtn-mini ce-stage-btn">🌸 Dona Flor</button>
            </div>
            <label class="ce-name-field">
              <span class="ce-name-label">Nome</span>
              <input id="ceNameInput" class="ce-name-input" type="text" maxlength="24" placeholder="Nome do Guardião" />
            </label>
            <div class="ce-mbti-preview" id="ceMbtiPreview"></div>
          </div>
        </div>
        <div class="char-editor-controls">
          <div class="ce-tabs" role="tablist">
            ${TABS.map(
              (tab) =>
                `<button type="button" class="ce-tab-btn" role="tab" data-tab="${tab.id}" aria-selected="false">${tab.label}</button>`
            ).join('')}
          </div>
          <div id="ceTabContent" class="ce-tab-content"></div>
        </div>
      </div>
      <div class="char-editor-footer">
        <button type="button" id="ceBtnCancel" class="lbtn ce-btn-cancel">Cancelar</button>
        <button type="button" id="ceBtnConfirm" class="lbtn lbtn-primary ce-btn-confirm">✓ Confirmar Guardião</button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  const canvas = modal.querySelector('#cePreviewCanvas');
  const modalTitleEl = modal.querySelector('#ceModalTitle');
  const btnClose = modal.querySelector('#ceBtnClose');
  const btnWalk = modal.querySelector('#ceBtnWalk');
  const btnRandom = modal.querySelector('#ceBtnRandom');
  const btnFlor = modal.querySelector('#ceBtnFlor');
  const nameInput = modal.querySelector('#ceNameInput');
  const mbtiPreview = modal.querySelector('#ceMbtiPreview');
  const tabButtons = Array.from(modal.querySelectorAll('.ce-tab-btn'));
  const tabContent = modal.querySelector('#ceTabContent');
  const btnCancel = modal.querySelector('#ceBtnCancel');
  const btnConfirm = modal.querySelector('#ceBtnConfirm');

  function syncWalkButton() {
    btnWalk.textContent = isWalking ? '🧍 Parar' : '🚶 Andar';
    btnWalk.classList.toggle('active', isWalking);
    btnWalk.setAttribute('aria-pressed', String(isWalking));
  }

  function renderSwatches(title, colors, selectedHex, onSelect) {
    const section = document.createElement('div');
    section.className = 'ce-section';

    const heading = document.createElement('div');
    heading.className = 'ce-section-title';
    heading.textContent = title;
    section.appendChild(heading);

    const grid = document.createElement('div');
    grid.className = 'ce-swatch-grid';

    const selectedNorm = normalizeColor(selectedHex);
    for (const hex of colors) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ce-swatch';
      if (normalizeColor(hex) === selectedNorm) {
        btn.classList.add('active');
      }
      btn.style.backgroundColor = hex;
      btn.title = hex;
      btn.setAttribute('aria-label', `${title}: ${hex}`);
      btn.setAttribute('aria-pressed', String(normalizeColor(hex) === selectedNorm));
      btn.addEventListener('click', () => {
        onSelect(hex);
        renderControls();
      });
      grid.appendChild(btn);
    }

    section.appendChild(grid);
    return section;
  }

  function renderSpeciesTab() {
    const section = document.createElement('div');
    section.className = 'ce-section';

    const heading = document.createElement('div');
    heading.className = 'ce-section-title';
    heading.textContent = 'Escolha sua Espécie';
    section.appendChild(heading);

    const grid = document.createElement('div');
    grid.className = 'ce-species-grid';

    for (const sp of Object.values(SPECIES_META)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ce-species-card';
      const isSelected = draft.species === sp.id;
      if (isSelected) btn.classList.add('active');
      btn.setAttribute('aria-pressed', String(isSelected));

      const iconEl = document.createElement('span');
      iconEl.className = 'ce-species-icon';
      iconEl.textContent = sp.icon;

      const nameEl = document.createElement('span');
      nameEl.className = 'ce-species-name';
      nameEl.textContent = sp.name;

      btn.append(iconEl, nameEl);
      btn.addEventListener('click', () => {
        const nextSpecies = sp.id;
        draft.species = nextSpecies;
        const validSkins = SKIN_BY_SPECIES[nextSpecies] || SKIN_BY_SPECIES.human;
        if (!validSkins.some((c) => normalizeColor(c) === normalizeColor(draft.skin))) {
          draft.skin = validSkins[0];
        }
        const validAccents = ACCENT_BY_SPECIES[nextSpecies] || ACCENT_BY_SPECIES.human;
        if (!validAccents.some((c) => normalizeColor(c) === normalizeColor(draft.accent))) {
          draft.accent = validAccents[0];
        }
        renderControls();
      });
      grid.appendChild(btn);
    }

    section.appendChild(grid);
    tabContent.appendChild(section);

    const speciesSkins = SKIN_BY_SPECIES[draft.species] || SKIN_BY_SPECIES.human;
    const speciesAccents = ACCENT_BY_SPECIES[draft.species] || ACCENT_BY_SPECIES.human;
    tabContent.appendChild(
      renderSwatches('Pele / Pelagem / Escamas', speciesSkins, draft.skin, (hex) => {
        draft.skin = hex;
      })
    );
    tabContent.appendChild(
      renderSwatches('Detalhes / Chifres / Cauda', speciesAccents, draft.accent, (hex) => {
        draft.accent = hex;
      })
    );
  }

  function renderOptionGrid(title, options, labels, selectedId, onSelect) {
    const section = document.createElement('div');
    section.className = 'ce-section';

    const heading = document.createElement('div');
    heading.className = 'ce-section-title';
    heading.textContent = title;
    section.appendChild(heading);

    const grid = document.createElement('div');
    grid.className = 'ce-hair-grid';

    for (const id of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ce-hair-btn';
      const isSelected = selectedId === id;
      if (isSelected) btn.classList.add('active');
      btn.setAttribute('aria-pressed', String(isSelected));
      btn.textContent = labels[id] || id;
      btn.addEventListener('click', () => {
        onSelect(id);
        renderControls();
      });
      grid.appendChild(btn);
    }

    section.appendChild(grid);
    return section;
  }

  function renderHairTab() {
    tabContent.appendChild(
      renderOptionGrid('Estilo de Cabelo', PLAYER_HAIR_STYLES, HAIR_STYLE_LABELS, draft.hairStyle, (styleId) => {
        draft.hairStyle = styleId;
      })
    );

    if (draft.hairStyle !== 'bald') {
      tabContent.appendChild(
        renderSwatches('Cor do Cabelo', HAIRS, draft.hairColor, (hex) => {
          draft.hairColor = hex;
        })
      );
    }
  }

  function renderHatTab() {
    tabContent.appendChild(
      renderOptionGrid('Chapéu / Acessório', HAT_STYLES, HAT_STYLE_LABELS, draft.hat, (hatId) => {
        draft.hat = hatId;
      })
    );

    if (draft.hat !== 'none') {
      tabContent.appendChild(
        renderSwatches('Cor do Chapéu', HAT_COLORS, draft.hatColor, (hex) => {
          draft.hatColor = hex;
        })
      );
    }
  }

  function renderClothesTab() {
    tabContent.appendChild(
      renderSwatches('Blusa / Túnica', OUTFITS, draft.outfitColor, (hex) => {
        draft.outfitColor = hex;
      })
    );
    tabContent.appendChild(
      renderSwatches('Calça / Saia', PANTS_COLORS, draft.pantsColor, (hex) => {
        draft.pantsColor = hex;
      })
    );
  }

  function renderPersonalityTab() {
    const section = document.createElement('div');
    section.className = 'ce-section';

    const heading = document.createElement('div');
    heading.className = 'ce-section-title';
    heading.textContent = 'Personalidade (16 Tipos MBTI)';
    section.appendChild(heading);

    const grid = document.createElement('div');
    grid.className = 'ce-mbti-grid';

    for (const m of MBTI_TYPES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ce-mbti-btn';
      const isSelected = draft.mbti === m.code;
      if (isSelected) btn.classList.add('active');
      btn.setAttribute('aria-pressed', String(isSelected));
      btn.innerHTML = `<strong>${m.code}</strong><span>${m.label}</span>`;
      btn.addEventListener('click', () => {
        draft.mbti = m.code;
        renderControls();
      });
      grid.appendChild(btn);
    }

    section.appendChild(grid);
    tabContent.appendChild(section);

    const speciesSkins = SKIN_BY_SPECIES[draft.species] || SKIN_BY_SPECIES.human;
    const speciesAccents = ACCENT_BY_SPECIES[draft.species] || ACCENT_BY_SPECIES.human;
    tabContent.appendChild(
      renderSwatches('Pele / Pelagem / Escamas', speciesSkins, draft.skin, (hex) => {
        draft.skin = hex;
      })
    );
    tabContent.appendChild(
      renderSwatches('Detalhes / Chifres / Cauda', speciesAccents, draft.accent, (hex) => {
        draft.accent = hex;
      })
    );
  }

  function renderControls() {
    const mbtiEntry =
      MBTI_TYPES.find((m) => m.code === draft.mbti) ||
      MBTI_TYPES.find((m) => m.code === DEFAULT_PLAYER_APPEARANCE.mbti) ||
      MBTI_TYPES[0];
    if (mbtiPreview && mbtiEntry) {
      mbtiPreview.textContent = `✨ ${mbtiEntry.code} · ${mbtiEntry.label}`;
    }

    const hasHair = Boolean(SPECIES_HAS_HAIR[draft.species]);
    if (activeTab === 'hair' && !hasHair) {
      activeTab = 'hat';
    }

    for (const btn of tabButtons) {
      if (btn.dataset.tab === 'hair') {
        btn.classList.toggle('hidden', !hasHair);
      }
      const isActive = btn.dataset.tab === activeTab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    }

    tabContent.replaceChildren();
    if (activeTab === 'species') {
      renderSpeciesTab();
    } else if (activeTab === 'hair') {
      renderHairTab();
    } else if (activeTab === 'hat') {
      renderHatTab();
    } else if (activeTab === 'clothes') {
      renderClothesTab();
    } else if (activeTab === 'personality') {
      renderPersonalityTab();
    } else {
      renderSpeciesTab();
    }
  }

  function drawPreview() {
    const displayAngle = !isDragging && !isWalking
      ? angleRad + Math.sin(idlePhase) * 0.05
      : angleRad;
    renderChibiTurntableToCanvas(
      canvas,
      draft,
      displayAngle,
      isWalking ? walkPhase : 0
    );
  }

  function tick(ts) {
    if (modal.classList.contains('hidden')) {
      rafId = 0;
      return;
    }
    if (!lastFrameTs) lastFrameTs = ts;
    const dt = Math.min(0.1, Math.max(0, (ts - lastFrameTs) / 1000));
    lastFrameTs = ts;

    if (isWalking) {
      walkPhase += dt * 3.75; // prévia no mesmo passo calmo do jogo
    } else {
      idlePhase += dt * 2.1;
    }

    drawPreview();
    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    stopLoop();
    lastFrameTs = 0;
    drawPreview();
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
      close();
    }
  }

  function open(initialAppearance, options = {}) {
    pendingOnComplete = typeof options?.onComplete === 'function' ? options.onComplete : null;
    if (modalTitleEl) {
      modalTitleEl.textContent = options?.title || DEFAULT_TITLE;
    }
    btnConfirm.textContent = options?.confirmLabel || DEFAULT_CONFIRM_LABEL;

    draft = normalizeAppearance(initialAppearance);
    if (!SPECIES_META[draft.species]) {
      draft.species = DEFAULT_PLAYER_APPEARANCE.species;
    }
    if (!draft.mbti || !MBTI_TYPES.some((m) => m.code === draft.mbti)) {
      draft.mbti = DEFAULT_PLAYER_APPEARANCE.mbti;
    }
    angleRad = 0.55;
    isWalking = false;
    walkPhase = 0;
    idlePhase = 0;
    activeTab = 'species';

    nameInput.value = draft.name || '';
    syncWalkButton();
    renderControls();

    modal.classList.remove('hidden');
    window.addEventListener('keydown', handleKeyDown);
    startLoop();
  }

  function close() {
    stopLoop();
    pendingOnComplete = null;
    if (modalTitleEl) {
      modalTitleEl.textContent = DEFAULT_TITLE;
    }
    btnConfirm.textContent = DEFAULT_CONFIRM_LABEL;
    isDragging = false;
    activePointerId = null;
    window.removeEventListener('keydown', handleKeyDown);
    modal.classList.add('hidden');
  }

  // Interação de arraste 360° no palco
  canvas.addEventListener('pointerdown', (e) => {
    isDragging = true;
    activePointerId = e.pointerId;
    dragStartX = e.clientX;
    dragStartAngle = angleRad;
    canvas.classList.add('dragging');
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignora em ambientes sem pointer capture
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!isDragging || (activePointerId !== null && e.pointerId !== activePointerId)) return;
    const dx = e.clientX - dragStartX;
    angleRad = dragStartAngle + dx * 0.022;
    drawPreview();
  });

  function endDrag(e) {
    if (!isDragging) return;
    if (activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
    isDragging = false;
    canvas.classList.remove('dragging');
    if (activePointerId !== null) {
      try {
        canvas.releasePointerCapture(activePointerId);
      } catch {
        // Ignora
      }
      activePointerId = null;
    }
  }

  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  // Botões do palco
  btnWalk.addEventListener('click', () => {
    isWalking = !isWalking;
    if (!isWalking) walkPhase = 0;
    syncWalkButton();
    drawPreview();
  });

  btnRandom.addEventListener('click', () => {
    const species = pickRandom(Object.keys(SPECIES_META));
    draft = {
      ...draft,
      species,
      skin: pickRandom(SKIN_BY_SPECIES[species]),
      accent: pickRandom(ACCENT_BY_SPECIES[species]),
      hat: pickRandom(HAT_STYLES),
      hatColor: pickRandom(HAT_COLORS),
      hairStyle: pickRandom(PLAYER_HAIR_STYLES),
      hairColor: pickRandom(HAIRS),
      outfitColor: pickRandom(OUTFITS),
      pantsColor: pickRandom(PANTS_COLORS),
      mbti: pickRandom(MBTI_TYPES).code
    };
    renderControls();
    drawPreview();
  });

  btnFlor.addEventListener('click', () => {
    draft = { ...DONA_FLOR_PRESET };
    nameInput.value = draft.name || '';
    renderControls();
    drawPreview();
  });

  nameInput.addEventListener('input', () => {
    draft.name = nameInput.value;
  });

  for (const btn of tabButtons) {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab || 'species';
      renderControls();
    });
  }

  btnClose.addEventListener('click', close);
  btnCancel.addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  btnConfirm.addEventListener('click', () => {
    const trimmedName = String(nameInput.value || draft.name || '').trim();
    const confirmed = {
      ...draft,
      name: trimmedName || DEFAULT_PLAYER_APPEARANCE.name
    };
    const cb = pendingOnComplete;
    pendingOnComplete = null;
    if (cb) {
      cb(confirmed);
    } else {
      onConfirm?.(confirmed);
    }
    close();
  });

  return { open, close, el: modal };
}
