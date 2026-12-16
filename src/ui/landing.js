/**
 * Dewfall Landing Hub: Auth/Profile + 3 Save Slots + Asynchronous Community Forum.
 */
import {
  subscribeAuth,
  signInWithGoogle,
  signInAsGuest,
  logoutUser,
  loadGuardianProfile,
  saveGuardianProfile
} from '../services/auth-service.js';
import {
  listProfileSaves,
  loadProfileSlot,
  saveProfileSlot,
  deleteProfileSlot
} from '../services/cloud-saves.js';
import {
  FORUM_CATEGORIES,
  listForumPosts,
  createForumPost,
  deleteForumPost,
  listPostReplies,
  createPostReply
} from '../services/community-service.js';
import {
  SUPPORTED_LOCALES,
  LOCALE_LABELS,
  getLocale,
  setLocale,
  getLocalAiEnabled,
  setLocalAiEnabled,
  isMobileDevice,
  t,
  onLocaleChange
} from '../i18n/locale.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

export function createLandingHub({ store, onEnterWorld, onCreateNewWorld, onOpenCharEditor }) {
  const gate = document.createElement('div');
  gate.id = 'loginGate';
  gate.className = 'login-gate';
  gate.innerHTML = `
    <div class="login-card">
      <div class="login-emblem">🌴💧</div>
      <div class="landing-badge">v0.9.8 · Playtest</div>
      <h1 class="login-title">DEWFALL</h1>
      <p class="login-sub">Desperte o oásis, cultive o vale e veja sua vila modular ganhar vida.</p>
      <div class="login-status hidden" id="loginGateStatus"></div>
      <div class="login-actions">
        <button class="lbtn lbtn-primary lbtn-lg" id="gateBtnGoogle" type="button">Entrar com Google</button>
      </div>
      <p class="login-note">Seus 3 vales ficam salvos na nuvem com sua conta Google.</p>
    </div>
  `;
  document.body.appendChild(gate);
  const bootCover = document.getElementById('bootCover');
  if (bootCover) bootCover.remove();

  const root = document.createElement('div');
  root.id = 'landingHub';
  root.className = 'landing-hub hidden';
  document.body.appendChild(root);

  let currentUser = null;
  let profile = null;
  let slots = store.listSlots();
  let posts = [];
  let activeCategory = 'all';
  let expandedPostId = null;
  let repliesMap = new Map();
  let statusMsg = '';
  let loadingForum = false;

  root.innerHTML = `
    <div class="landing-shell">
      <header class="landing-header">
        <div class="landing-brand">
          <div class="landing-badge">v0.9.8 · Playtest</div>
          <h1 class="landing-title">DEWFALL</h1>
          <p class="landing-sub">Cultive o vale. Desperte o oásis. Construa sua vila modular.</p>
        </div>
        <div class="landing-prefs" id="landingPrefs">
          <div class="landing-lang-row">
            <span class="landing-prefs-label" id="landingLangLabel"></span>
            <div class="landing-lang-group" id="landingLangGroup"></div>
          </div>
          <div class="landing-ai-toggle">
            <button type="button" class="ai-toggle-btn" id="btnToggleLocalAi" aria-pressed="true"></button>
            <span class="landing-hint landing-ai-hint" id="landingAiHint"></span>
          </div>
        </div>
        <div class="landing-auth" id="landingAuthBar"></div>
      </header>

      <div class="landing-status hidden" id="landingStatus"></div>

      <main class="landing-grid">
        <section class="landing-panel">
          <div class="landing-panel-head">
            <h2>🗺️ Seus Vales (3 Saves)</h2>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <button class="lbtn lbtn-ghost" id="btnCustGuardian" type="button">🎨 Personalizar Guardião</button>
              <span class="landing-hint" id="savesSyncHint">Local + Nuvem</span>
            </div>
          </div>
          <div class="landing-slots" id="landingSlots"></div>
        </section>

        <section class="landing-panel">
          <div class="landing-panel-head">
            <h2>💬 Comunidade & Fórum</h2>
            <button class="lbtn lbtn-ghost" id="btnRefreshForum" type="button">↻ Atualizar</button>
          </div>
          <div class="forum-cats" id="forumCats"></div>
          <form class="forum-composer" id="forumComposer">
            <div class="forum-composer-row">
              <input id="forumTitle" type="text" maxlength="90" placeholder="Título do tópico (ex.: Ideia para o Ferramenteiro)" required />
              <select id="forumCategory">
                ${FORUM_CATEGORIES.map((c) => `<option value="${c.id}">${c.label}</option>`).join('')}
              </select>
            </div>
            <textarea id="forumBody" rows="2" maxlength="1500" placeholder="Compartilhe feedback, bugs, seeds ou ideias..." required></textarea>
            <div class="forum-composer-actions">
              <span class="landing-hint" id="forumAuthNote"></span>
              <button class="lbtn lbtn-primary" type="submit">Publicar</button>
            </div>
          </form>
          <div class="forum-posts" id="forumPosts"></div>
        </section>
      </main>
    </div>
  `;

  const gateStatusEl = gate.querySelector('#loginGateStatus');
  const authBarEl = root.querySelector('#landingAuthBar');
  const langLabelEl = root.querySelector('#landingLangLabel');
  const langGroupEl = root.querySelector('#landingLangGroup');
  const btnToggleLocalAiEl = root.querySelector('#btnToggleLocalAi');
  const aiHintEl = root.querySelector('#landingAiHint');
  const statusEl = root.querySelector('#landingStatus');
  const slotsEl = root.querySelector('#landingSlots');
  const syncHintEl = root.querySelector('#savesSyncHint');
  const forumCatsEl = root.querySelector('#forumCats');
  const forumPostsEl = root.querySelector('#forumPosts');
  const forumAuthNoteEl = root.querySelector('#forumAuthNote');
  const composerEl = root.querySelector('#forumComposer');

  function renderPrefs() {
    const activeLocale = getLocale();
    const aiEnabled = getLocalAiEnabled();

    if (langLabelEl) {
      langLabelEl.textContent = t('landing.langLabel');
    }

    if (langGroupEl) {
      langGroupEl.innerHTML = SUPPORTED_LOCALES.map((loc) => {
        const isActive = loc === activeLocale;
        return `<button type="button" class="lang-pill ${isActive ? 'active' : ''}" data-locale="${esc(loc)}" aria-pressed="${isActive ? 'true' : 'false'}">${esc(LOCALE_LABELS[loc] || loc)}</button>`;
      }).join('');
    }

    if (btnToggleLocalAiEl) {
      btnToggleLocalAiEl.classList.toggle('active', aiEnabled);
      btnToggleLocalAiEl.classList.toggle('is-on', aiEnabled);
      btnToggleLocalAiEl.setAttribute('aria-pressed', aiEnabled ? 'true' : 'false');
      btnToggleLocalAiEl.textContent = `${t('landing.aiLabel')}: ${t(aiEnabled ? 'landing.aiOn' : 'landing.aiOff')}`;
    }

    if (aiHintEl) {
      aiHintEl.textContent = t(isMobileDevice() ? 'landing.aiHintMobile' : 'landing.aiHint');
    }
  }

  function setStatus(msg, isErr = false) {
    statusMsg = msg || '';
    statusEl.textContent = statusMsg;
    statusEl.classList.toggle('hidden', !statusMsg);
    statusEl.classList.toggle('is-err', Boolean(isErr));
  }

  function renderAuthBar() {
    if (!currentUser) {
      authBarEl.innerHTML = `
        <button class="lbtn lbtn-primary" id="btnGoogleLogin" type="button">Entrar com Google</button>
        <button class="lbtn lbtn-ghost" id="btnGuestLogin" type="button">Convidado</button>
      `;
      syncHintEl.textContent = 'Offline (LocalStorage)';
      forumAuthNoteEl.textContent = 'Entre com Google ou Convidado para postar.';
    } else {
      const name = profile?.displayName || currentUser.displayName || (currentUser.isAnonymous ? 'Viajante' : 'Guardião');
      authBarEl.innerHTML = `
        <div class="profile-chip">
          <span class="profile-dot"></span>
          <input class="profile-name-input" id="profileNameInput" value="${esc(name)}" maxlength="40" title="Editar apelido" />
          <button class="lbtn lbtn-mini" id="btnSaveProfile" type="button">Salvar</button>
        </div>
        ${currentUser.isAnonymous ? '<button class="lbtn lbtn-primary" id="btnLinkGoogle" type="button">Vincular Google</button>' : ''}
        <button class="lbtn lbtn-ghost" id="btnLogout" type="button">Sair</button>
      `;
      syncHintEl.textContent = currentUser.isAnonymous ? 'Nuvem (Convidado)' : 'Nuvem (Google)';
      forumAuthNoteEl.textContent = `Postando como ${name}`;
    }
  }

  function renderSlots() {
    slotsEl.innerHTML = slots.map((s, idx) => {
      if (s.empty) {
        return `
          <div class="slot-card is-empty" data-slot="${s.slot}">
            <div class="slot-top">
              <strong>Slot ${idx + 1} · Vazio</strong>
              <span class="slot-tag">Livre</span>
            </div>
            <div class="slot-new-row">
              <input class="slot-name-input" type="text" maxlength="40" placeholder="Nome do vale (ex.: Oásis Sul)" value="Vale #${idx + 1}" />
              <button class="lbtn lbtn-primary" data-action="new" data-slot="${s.slot}" type="button">Novo Vale</button>
            </div>
          </div>
        `;
      }
      return `
        <div class="slot-card" data-slot="${s.slot}">
          <div class="slot-top">
            <div>
              <strong>${esc(s.name)}</strong>
              <div class="slot-meta">Dia ${s.day} · Era ${s.generation} · 👥 ${s.villagersCount} · 🌳 ${s.treeCount}</div>
            </div>
            <span class="slot-tag ${s.source === 'cloud' ? 'is-cloud' : ''}">${s.source === 'cloud' ? '☁️ Nuvem' : '💾 Local'}</span>
          </div>
          <div class="slot-bottom">
            <span class="slot-date">${fmtDate(s.updatedAt)}</span>
            <div class="slot-actions">
              <button class="lbtn lbtn-primary" data-action="play" data-slot="${s.slot}" type="button">Jogar</button>
              <button class="lbtn lbtn-ghost" data-action="overwrite" data-slot="${s.slot}" type="button" title="Começar vale novo neste slot">Novo</button>
              <button class="lbtn lbtn-danger" data-action="delete" data-slot="${s.slot}" type="button">Excluir</button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderForumCats() {
    const all = [{ id: 'all', label: 'Todos' }, ...FORUM_CATEGORIES];
    forumCatsEl.innerHTML = all.map((c) => `
      <button type="button" class="fcat-btn ${activeCategory === c.id ? 'active' : ''}" data-cat="${c.id}">${c.label}</button>
    `).join('');
  }

  function renderForumPosts() {
    if (loadingForum) {
      forumPostsEl.innerHTML = `<div class="forum-empty">Carregando comunidade...</div>`;
      return;
    }
    if (!posts.length) {
      forumPostsEl.innerHTML = `<div class="forum-empty">Nenhum tópico ainda nessa categoria. Seja o primeiro a postar!</div>`;
      return;
    }
    forumPostsEl.innerHTML = posts.map((p) => {
      const isExpanded = expandedPostId === p.id;
      const replies = repliesMap.get(p.id) || [];
      const isOwner = currentUser && p.authorUid === currentUser.uid;
      return `
        <article class="fpost" data-post-id="${esc(p.id)}">
          <div class="fpost-head">
            <span class="fpost-cat">${esc(p.category || 'geral')}</span>
            <strong class="fpost-title">${esc(p.title)}</strong>
            ${isOwner ? `<button class="lbtn lbtn-mini lbtn-danger" data-post-action="delete" data-id="${esc(p.id)}" type="button">✕</button>` : ''}
          </div>
          <p class="fpost-body">${esc(p.body)}</p>
          <div class="fpost-foot">
            <span>por <b>${esc(p.authorName)}</b> · ${fmtDate(p.createdAt)}</span>
            <button class="lbtn lbtn-mini" data-post-action="toggle-replies" data-id="${esc(p.id)}" type="button">
              💬 ${p.replyCount || replies.length || 0} respostas
            </button>
          </div>
          ${isExpanded ? `
            <div class="freplies">
              ${replies.length === 0 ? '<div class="freply-empty">Sem respostas ainda.</div>' : replies.map((r) => `
                <div class="freply">
                  <b>${esc(r.authorName)}</b> <span>${fmtDate(r.createdAt)}</span>
                  <p>${esc(r.body)}</p>
                </div>
              `).join('')}
              <form class="freply-form" data-reply-for="${esc(p.id)}">
                <input type="text" maxlength="800" placeholder="Escrever resposta..." required />
                <button class="lbtn lbtn-mini lbtn-primary" type="submit">Responder</button>
              </form>
            </div>
          ` : ''}
        </article>
      `;
    }).join('');
  }

  async function refreshSaves() {
    slots = await listProfileSaves(currentUser, store);
    renderSlots();
  }

  async function refreshForum() {
    loadingForum = true;
    renderForumPosts();
    try {
      posts = await listForumPosts(activeCategory);
    } catch (err) {
      posts = [];
      setStatus(`Fórum indisponível offline ou aguardando publicação das regras: ${err?.message || ''}`, false);
    } finally {
      loadingForum = false;
      renderForumPosts();
    }
  }

  gate.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('button');
    if (!btn) return;
    gateStatusEl.classList.add('hidden');
    gateStatusEl.textContent = '';
    try {
      if (btn.id === 'gateBtnGoogle') await signInWithGoogle();
    } catch (err) {
      gateStatusEl.textContent = err?.message || 'Erro ao entrar.';
      gateStatusEl.classList.remove('hidden');
    }
  });

  // Auth events
  authBarEl.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('button');
    if (!btn) return;
    setStatus('');
    try {
      if (btn.id === 'btnGoogleLogin' || btn.id === 'btnLinkGoogle') {
        await signInWithGoogle();
      } else if (btn.id === 'btnGuestLogin') {
        await signInAsGuest();
      } else if (btn.id === 'btnLogout') {
        await logoutUser();
      } else if (btn.id === 'btnSaveProfile' && currentUser) {
        const input = root.querySelector('#profileNameInput');
        const nextName = input?.value?.trim();
        if (nextName) {
          profile = { ...(profile || {}), ...(await saveGuardianProfile(currentUser, { displayName: nextName })) };
          renderAuthBar();
          setStatus('Apelido salvo no perfil!');
        }
      }
    } catch (err) {
      setStatus(err?.message || 'Erro de autenticação.', true);
    }
  });

  // Slot events
  slotsEl.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const slotId = btn.dataset.slot;
    const card = btn.closest('.slot-card');
    const nameInput = card?.querySelector('.slot-name-input');
    const slotName = nameInput?.value?.trim() || `Vale #${slotId.replace('slot', '')}`;
    setStatus('');

    if (action === 'play') {
      const loaded = await loadProfileSlot(currentUser, store, slotId);
      if (!loaded) {
        setStatus('Save vazio ou corrompido.', true);
        return;
      }
      hide();
      onEnterWorld?.(loaded, slotId, slotName);
    } else if (action === 'new' || action === 'overwrite') {
      const freshWorld = onCreateNewWorld?.(profile?.pace || 'jogo');
      if (freshWorld) {
        await saveProfileSlot(currentUser, store, slotId, freshWorld, slotName);
        await refreshSaves();
        hide();
        onEnterWorld?.(freshWorld, slotId, slotName);
      }
    } else if (action === 'delete') {
      await deleteProfileSlot(currentUser, store, slotId);
      await refreshSaves();
      setStatus(`Slot ${slotId.replace('slot', '#')} removido.`);
    }
  });

  // Language & Local AI preference events
  langGroupEl?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-locale]');
    if (!btn) return;
    const nextLocale = btn.dataset.locale;
    if (!nextLocale) return;
    setLocale(nextLocale);
  });

  btnToggleLocalAiEl?.addEventListener('click', () => {
    const next = !getLocalAiEnabled();
    if (next && isMobileDevice()) {
      if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t('landing.aiMobileConfirm'))) {
        return;
      }
    }
    setLocalAiEnabled(next);
    renderPrefs();
  });

  onLocaleChange(() => {
    renderPrefs();
  });

  // Forum events
  root.querySelector('#btnCustGuardian')?.addEventListener('click', () => {
    onOpenCharEditor?.();
  });
  root.querySelector('#btnRefreshForum').addEventListener('click', refreshForum);

  forumCatsEl.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.fcat-btn');
    if (!btn) return;
    activeCategory = btn.dataset.cat;
    renderForumCats();
    refreshForum();
  });

  composerEl.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!currentUser) {
      setStatus('Entre com Google ou Convidado acima para publicar no fórum.', true);
      return;
    }
    const title = root.querySelector('#forumTitle').value.trim();
    const body = root.querySelector('#forumBody').value.trim();
    const category = root.querySelector('#forumCategory').value;
    if (!title || !body) return;
    try {
      const authorName = profile?.displayName || currentUser.displayName || 'Viajante';
      await createForumPost(currentUser, authorName, { title, body, category });
      root.querySelector('#forumTitle').value = '';
      root.querySelector('#forumBody').value = '';
      await refreshForum();
    } catch (err) {
      setStatus(err?.message || 'Falha ao publicar tópico.', true);
    }
  });

  forumPostsEl.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('button[data-post-action]');
    if (!btn) return;
    const act = btn.dataset.postAction;
    const postId = btn.dataset.id;
    if (act === 'delete') {
      try {
        await deleteForumPost(postId);
        await refreshForum();
      } catch (err) {
        setStatus(err?.message || 'Não foi possível excluir.', true);
      }
    } else if (act === 'toggle-replies') {
      if (expandedPostId === postId) {
        expandedPostId = null;
        renderForumPosts();
      } else {
        expandedPostId = postId;
        try {
          repliesMap.set(postId, await listPostReplies(postId));
        } catch {}
        renderForumPosts();
      }
    }
  });

  forumPostsEl.addEventListener('submit', async (ev) => {
    const form = ev.target.closest('.freply-form');
    if (!form) return;
    ev.preventDefault();
    if (!currentUser) {
      setStatus('Entre com Google ou Convidado para responder.', true);
      return;
    }
    const postId = form.dataset.replyFor;
    const input = form.querySelector('input');
    const body = input.value.trim();
    if (!body) return;
    try {
      const authorName = profile?.displayName || currentUser.displayName || 'Viajante';
      await createPostReply(postId, currentUser, authorName, body);
      repliesMap.set(postId, await listPostReplies(postId));
      const p = posts.find((x) => x.id === postId);
      if (p) p.replyCount = (p.replyCount || 0) + 1;
      renderForumPosts();
    } catch (err) {
      setStatus(err?.message || 'Falha ao enviar resposta.', true);
    }
  });

  subscribeAuth(async (user) => {
    currentUser = user;
    if (!user) {
      profile = null;
      root.classList.add('hidden');
      gate.classList.remove('hidden');
      return;
    }
    gate.classList.add('hidden');
    root.classList.remove('hidden');
    profile = await loadGuardianProfile(user).catch(() => null);
    if (Array.isArray(profile?.unlockedVillagers)) {
      const merged = new Set(profile.unlockedVillagers);
      try {
        const local = JSON.parse(localStorage.getItem('dewfall_album_v1') || '[]');
        if (Array.isArray(local)) local.forEach((id) => merged.add(id));
        localStorage.setItem('dewfall_album_v1', JSON.stringify([...merged]));
      } catch {}
      window.__DEWFALL_ACCOUNT_ALBUM__ = [...merged];
    }
    renderAuthBar();
    await refreshSaves();
  });

  renderPrefs();
  renderAuthBar();
  renderSlots();
  renderForumCats();
  refreshForum();

  function show() {
    renderPrefs();
    if (!currentUser) {
      gate.classList.remove('hidden');
      root.classList.add('hidden');
    } else {
      gate.classList.add('hidden');
      root.classList.remove('hidden');
      refreshSaves();
    }
  }

  function hide() {
    gate.classList.add('hidden');
    root.classList.add('hidden');
  }

  return {
    show,
    hide,
    getUser: () => currentUser,
    refreshSaves
  };
}
