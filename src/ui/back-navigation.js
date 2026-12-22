/**
 * Botão/gesto "voltar" do Android (e do navegador) fechando menus.
 *
 * A History API não avisa antes de sair da página: o jeito padrão é
 * empilhar uma entrada sentinela (mesma URL) enquanto algum menu está
 * aberto. O voltar consome a sentinela, dispara `popstate`, e aqui a
 * gente fecha só o menu do topo — sem sair do jogo. Fechando pelo X,
 * a sentinela é retirada com `history.back()` para o próximo voltar
 * se comportar normalmente (não ficar um voltar "morto" no caminho).
 *
 * Sem menu aberto não há sentinela: voltar sai como sempre saiu.
 */

const GUARD_KEY = '__dewkeeperBackGuard';

export function createBackNavigation({
  windowRef = typeof window !== 'undefined' ? window : null,
  historyRef = windowRef?.history || null,
  schedule = (fn) => setTimeout(fn, 0),
  cancelSchedule = (id) => clearTimeout(id)
} = {}) {
  const entries = new Map(); // id -> { isOpen, close, priority, order }
  let orderSeq = 0;
  let guardActive = false;
  let guardToken = 0;
  let ignoringPop = false;
  let pendingRemoval = null;
  let listening = false;

  function openEntries() {
    return [...entries.values()]
      .filter((entry) => {
        try { return Boolean(entry.isOpen()); } catch { return false; }
      })
      .sort((a, b) => (b.priority - a.priority) || (b.order - a.order));
  }

  function cancelPendingRemoval() {
    if (pendingRemoval !== null) {
      cancelSchedule(pendingRemoval);
      pendingRemoval = null;
    }
  }

  function ensureGuard() {
    if (guardActive || !historyRef?.pushState) return;
    guardToken += 1;
    const prevState = historyRef.state;
    const state = prevState && typeof prevState === 'object' && !Array.isArray(prevState)
      ? { ...prevState, [GUARD_KEY]: guardToken }
      : { [GUARD_KEY]: guardToken };
    try {
      historyRef.pushState(state, '', windowRef?.location?.href);
      guardActive = true;
    } catch {
      guardActive = false;
    }
  }

  function removeGuard() {
    pendingRemoval = null;
    if (!guardActive || !historyRef?.back) return;
    guardActive = false;
    ignoringPop = true;
    try {
      historyRef.back();
    } catch {
      ignoringPop = false;
    }
  }

  function sync() {
    if (openEntries().length > 0) {
      cancelPendingRemoval();
      ensureGuard();
      return;
    }
    // Fechou pelo X/toque fora: retira a sentinela no próximo tick.
    // O adiamento evita history.back() brigando com um menu que abre
    // logo em seguida no mesmo gesto (ex.: Guardião -> editor).
    if (guardActive && pendingRemoval === null) {
      pendingRemoval = schedule(removeGuard);
    }
  }

  function onPopState() {
    if (ignoringPop) {
      ignoringPop = false;
      return;
    }
    if (!guardActive) return;
    guardActive = false;
    cancelPendingRemoval();
    const [top] = openEntries();
    if (top) {
      try { top.close(); } catch { /* menu já fechado por outro caminho */ }
    }
    // Se ainda sobrou menu aberto, arma outra sentinela para o
    // próximo voltar fechar o seguinte, um por vez.
    if (openEntries().length > 0) ensureGuard();
  }

  function ensureListening() {
    if (listening || !windowRef?.addEventListener) return;
    windowRef.addEventListener('popstate', onPopState);
    listening = true;
  }

  function register(id, { isOpen, close, priority = 0 } = {}) {
    if (!id || typeof isOpen !== 'function' || typeof close !== 'function') {
      return () => {};
    }
    orderSeq += 1;
    entries.set(id, { isOpen, close, priority, order: orderSeq });
    ensureListening();
    sync();
    return () => {
      entries.delete(id);
      sync();
    };
  }

  return { register, sync, onPopState };
}

const shared = createBackNavigation();

export function registerBackHandler(id, handler) {
  return shared.register(id, handler);
}

export function syncBackNavigation() {
  shared.sync();
}
