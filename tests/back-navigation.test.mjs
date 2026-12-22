import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackNavigation } from '../src/ui/back-navigation.js';

function fakeBrowser() {
  const listeners = new Map();
  const scheduled = new Map();
  let scheduleSeq = 0;
  const historyRef = {
    state: null,
    pushes: [],
    backs: 0,
    pushState(state, _title, url) {
      this.state = state;
      this.pushes.push({ state, url });
    },
    back() {
      this.backs += 1;
      this.state = null;
      listeners.get('popstate')?.({ state: null });
    }
  };
  const windowRef = {
    location: { href: 'https://dewkeep.web.app/' },
    history: historyRef,
    addEventListener(type, fn) { listeners.set(type, fn); }
  };
  return {
    windowRef,
    historyRef,
    pressBack() {
      // O voltar do Android consome a entrada sentinela e dispara popstate.
      historyRef.state = null;
      listeners.get('popstate')?.({ state: null });
    },
    flushScheduled() {
      const jobs = [...scheduled.values()];
      scheduled.clear();
      for (const job of jobs) job();
    },
    schedule(fn) {
      scheduleSeq += 1;
      scheduled.set(scheduleSeq, fn);
      return scheduleSeq;
    },
    cancelSchedule(id) { scheduled.delete(id); }
  };
}

function setup() {
  const browser = fakeBrowser();
  const nav = createBackNavigation({
    windowRef: browser.windowRef,
    historyRef: browser.historyRef,
    schedule: browser.schedule,
    cancelSchedule: browser.cancelSchedule
  });
  return { browser, nav };
}

test('voltar fecha o menu aberto sem sair; sem menu não há sentinela', () => {
  const { browser, nav } = setup();
  let open = false;
  nav.register('opcoes', { isOpen: () => open, close: () => { open = false; nav.sync(); } });
  assert.equal(browser.historyRef.pushes.length, 0, 'sem menu, nada empilhado');

  open = true;
  nav.sync();
  assert.equal(browser.historyRef.pushes.length, 1, 'menu aberto arma a sentinela');

  browser.pressBack();
  assert.equal(open, false, 'voltar fechou o menu');
  assert.equal(browser.historyRef.pushes.length, 1, 'sem menu restante, não rearma');
});

test('voltar fecha um menu por vez, do topo para baixo', () => {
  const { browser, nav } = setup();
  const state = { painel: true, modal: true };
  nav.register('painel', {
    priority: 10,
    isOpen: () => state.painel,
    close: () => { state.painel = false; nav.sync(); }
  });
  nav.register('modal', {
    priority: 20,
    isOpen: () => state.modal,
    close: () => { state.modal = false; nav.sync(); }
  });
  assert.equal(browser.historyRef.pushes.length, 1);

  browser.pressBack();
  assert.deepEqual(state, { painel: true, modal: false }, 'primeiro voltar fecha só o modal');
  assert.equal(browser.historyRef.pushes.length, 2, 'sobrou menu: sentinela rearmada');

  browser.pressBack();
  assert.deepEqual(state, { painel: false, modal: false }, 'segundo voltar fecha o painel');
});

test('fechar pelo X retira a sentinela: próximo voltar não fica morto', () => {
  const { browser, nav } = setup();
  let open = true;
  nav.register('menu', { isOpen: () => open, close: () => { open = false; nav.sync(); } });
  assert.equal(browser.historyRef.pushes.length, 1);

  open = false;
  nav.sync();
  browser.flushScheduled();
  assert.equal(browser.historyRef.backs, 1, 'sentinela retirada via history.back()');

  // O popstate da retirada foi ignorado; abrir de novo arma outra sentinela.
  open = true;
  nav.sync();
  assert.equal(browser.historyRef.pushes.length, 2);
  browser.pressBack();
  assert.equal(open, false);
});

test('menu que abre logo após outro fechar reaproveita a sentinela', () => {
  const { browser, nav } = setup();
  const state = { guardiao: true, editor: false };
  nav.register('guardiao', {
    isOpen: () => state.guardiao,
    close: () => { state.guardiao = false; nav.sync(); }
  });
  nav.register('editor', {
    isOpen: () => state.editor,
    close: () => { state.editor = false; nav.sync(); }
  });
  assert.equal(browser.historyRef.pushes.length, 1);

  state.guardiao = false;
  nav.sync();
  state.editor = true;
  nav.sync();
  browser.flushScheduled();
  assert.equal(browser.historyRef.backs, 0, 'não retirou a sentinela no meio da troca');
  assert.equal(browser.historyRef.pushes.length, 1, 'nem empilhou outra');

  browser.pressBack();
  assert.equal(state.editor, false);
});
