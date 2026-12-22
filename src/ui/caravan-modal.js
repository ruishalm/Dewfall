/**
 * DewKeeper Caravan Bazaar Modal — Named Merchant Offers, Dual Relationship Bars & Recruitment.
 */

import {
  MERCHANT_CATALOG,
  merchantById,
  ensureMerchantRelation,
  canRecruitMerchant
} from '../sim/commerce.js';
import { collectibleById } from '../sim/collectibles.js';
import { registerBackHandler, syncBackNavigation } from './back-navigation.js';

const RESOURCE_META = {
  wood: { icon: '🪵', label: 'Madeira' },
  firewood: { icon: '🔥', label: 'Lenha' },
  food: { icon: '🫐', label: 'Comida' },
  cookedFood: { icon: '🍞', label: 'Pão' },
  straw: { icon: '🌾', label: 'Palha' },
  stone: { icon: '🪨', label: 'Pedra' },
  charcoal: { icon: '⚫', label: 'Carvão' },
  ore: { icon: '⛏️', label: 'Minério' },
  tools: { icon: '⚒️', label: 'Ferramentas' },
  seeds_aroeira: { icon: '🌱', label: 'Sementes de Aroeira' },
  seeds_suculenta: { icon: '🌱', label: 'Sementes de Suculenta' },
  seeds_algaroba: { icon: '🌱', label: 'Sementes de Algaroba' },
  seeds_salgueiro: { icon: '🌱', label: 'Sementes de Salgueiro' }
};

const RARITY_META = {
  common: { icon: '⚪', label: 'Comum' },
  uncommon: { icon: '🟢', label: 'Incomum' },
  rare: { icon: '🔵', label: 'Raro' },
  legendary: { icon: '🟡', label: 'Lendário' }
};

const ARCHETYPE_LABELS = {
  botany: 'Botânica',
  crafts: 'Oficina & Metal',
  provisions: 'Víveres',
  curios: 'Relíquias',
  textiles: 'Tecelagem',
  masonry: 'Alvenaria'
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function clampPct(val) {
  return Math.max(0, Math.min(100, Math.round(Number(val) || 0)));
}

export function createCaravanModal({ onTrade, onChat, onRecruit } = {}) {
  const backdrop = document.createElement('div');
  backdrop.id = 'caravanModal';
  backdrop.className = 'prof-modal-backdrop hidden';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'cmMerchantTitle');

  backdrop.innerHTML = `
    <div class="prof-modal-card caravan-modal-card" id="caravanCard">
      <div class="prof-modal-head cm-head">
        <div class="cm-title-wrap">
          <span class="cm-merchant-title" id="cmMerchantTitle">🐪 Caravana</span>
          <div class="cm-pills" id="cmPills"></div>
        </div>
        <button class="hi-close" id="cmBtnClose" type="button" aria-label="Fechar">✕</button>
      </div>
      <div class="cm-greeting-row">
        <p class="cm-quote" id="cmQuote"></p>
        <span class="cm-grumpy-badge hidden" id="cmGrumpyBadge">⚠️ Mercador desconfiado · +preço</span>
      </div>
      <div class="cm-rel-bars" id="cmRelBars">
        <div class="cm-bar-row">
          <div class="cm-bar-meta">
            <span>🤝 Boa Vontade</span>
            <span id="cmGoodwillVal">15/100</span>
          </div>
          <div class="cm-bar-track">
            <div class="cm-bar-fill goodwill" id="cmGoodwillFill" style="width: 15%"></div>
          </div>
        </div>
        <div class="cm-bar-row">
          <div class="cm-bar-meta">
            <span>😒 Malícia</span>
            <span id="cmMaliceVal">0/100</span>
          </div>
          <div class="cm-bar-track">
            <div class="cm-bar-fill malice" id="cmMaliceFill" style="width: 0%"></div>
          </div>
        </div>
      </div>
      <div class="cm-offer-list" id="cmOfferList"></div>
      <div class="cm-footer">
        <div class="cm-footer-actions">
          <button class="btn-secondary cm-footer-btn" id="cmBtnChat" type="button">💬 Conversar</button>
          <button class="btn-primary cm-footer-btn" id="cmBtnRecruit" type="button">🏠 Convidar para a Vila</button>
        </div>
        <div class="cm-recruit-hint" id="cmRecruitHint"></div>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const refs = {
    card: backdrop.querySelector('#caravanCard'),
    title: backdrop.querySelector('#cmMerchantTitle'),
    pills: backdrop.querySelector('#cmPills'),
    btnClose: backdrop.querySelector('#cmBtnClose'),
    quote: backdrop.querySelector('#cmQuote'),
    grumpyBadge: backdrop.querySelector('#cmGrumpyBadge'),
    goodwillVal: backdrop.querySelector('#cmGoodwillVal'),
    goodwillFill: backdrop.querySelector('#cmGoodwillFill'),
    maliceVal: backdrop.querySelector('#cmMaliceVal'),
    maliceFill: backdrop.querySelector('#cmMaliceFill'),
    offerList: backdrop.querySelector('#cmOfferList'),
    btnChat: backdrop.querySelector('#cmBtnChat'),
    btnRecruit: backdrop.querySelector('#cmBtnRecruit'),
    recruitHint: backdrop.querySelector('#cmRecruitHint')
  };

  let opened = false;

  function render(world) {
    if (!world || !world.caravan || !world.caravan.active) {
      close();
      return;
    }
    const caravan = world.caravan;
    const merchantId = caravan.merchantId || caravan.id || MERCHANT_CATALOG[0].id;
    const m = merchantById(merchantId) || {
      id: merchantId,
      name: caravan.merchantName || caravan.name || 'Mercador',
      title: caravan.title || 'Viajante',
      icon: caravan.icon || '🐪',
      archetype: caravan.archetype || 'botany',
      greeting: 'Tenho bons suprimentos das rotas do deserto!'
    };
    const rel = ensureMerchantRelation(world, m.id) || { goodwill: 15, malice: 0, visits: 1, tradesCount: 0 };

    refs.title.textContent = `${m.icon || caravan.icon || '🐪'} ${m.name} · ${m.title}`;
    const styleLabel = caravan.visualStyle === 'desert' ? '🏜️ Rota das Dunas' : '🌿 Comboio do Vale';
    const archLabel = ARCHETYPE_LABELS[m.archetype || caravan.archetype] || (m.archetype || '');
    refs.pills.innerHTML = `
      <span class="cm-style-pill">${escapeHtml(styleLabel)}</span>
      ${archLabel ? `<span class="cm-arch-pill">${escapeHtml(archLabel)}</span>` : ''}
      <span class="cm-visit-pill">Visitas: ${rel.visits || 1} · Trocas: ${rel.tradesCount || 0}</span>
    `;

    refs.quote.textContent = `"${m.greeting || 'Veja minhas ofertas de hoje!'}"`;
    refs.grumpyBadge.classList.toggle('hidden', !caravan.grumpy);

    const gw = clampPct(rel.goodwill);
    const mal = clampPct(rel.malice);
    refs.goodwillVal.textContent = `${gw}/100`;
    refs.goodwillFill.style.width = `${gw}%`;
    refs.maliceVal.textContent = `${mal}/100`;
    refs.maliceFill.style.width = `${mal}%`;

    const offers = Array.isArray(caravan.offers) && caravan.offers.length > 0
      ? caravan.offers
      : (caravan.offer ? [caravan.offer] : []);

    if (offers.length === 0) {
      refs.offerList.innerHTML = '<div class="prof-empty">Nenhuma oferta disponível nesta visita.</div>';
    } else {
      refs.offerList.innerHTML = offers.map((offer, idx) => {
        const giveMeta = RESOURCE_META[offer.give] || { icon: '📦', label: offer.give };
        const ownedGive = Math.floor(world[offer.give] || 0);
        const isCollectible = offer.rewardType === 'collectible' && Boolean(offer.collectibleId);
        const colSpec = isCollectible ? collectibleById(offer.collectibleId) : null;
        const wantMeta = RESOURCE_META[offer.want] || { icon: '📦', label: offer.want };

        const rewardIcon = isCollectible ? (colSpec?.icon || '🏺') : wantMeta.icon;
        const rewardTitle = isCollectible
          ? (colSpec?.name || offer.collectibleId)
          : `${offer.wantQty}× ${wantMeta.label}`;
        const rarityMeta = isCollectible
          ? (RARITY_META[offer.rarity || colSpec?.rarity || 'uncommon'] || RARITY_META.uncommon)
          : null;
        const rarityKey = isCollectible ? (offer.rarity || colSpec?.rarity || 'uncommon') : '';
        const haggleQty = Math.max(1, Math.floor(offer.giveQty * 0.8));
        const giftQty = offer.giveQty + 1;
        const isSold = Boolean(offer.sold) || (offer.buysRemaining !== undefined && offer.buysRemaining <= 0);
        const stockText = !isSold && Number.isFinite(offer.buysRemaining) && offer.buysRemaining > 1
          ? `Restam ${offer.buysRemaining}`
          : '';

        return `
          <div class="cm-offer-card${isSold ? ' is-sold' : ''}">
            <div class="cm-offer-top">
              <div class="cm-offer-reward">
                <span class="cm-offer-icon">${escapeHtml(rewardIcon)}</span>
                <div class="cm-offer-info">
                  <div class="cm-offer-name">
                    <span>${escapeHtml(rewardTitle)}</span>
                    ${rarityMeta ? `<span class="cm-rarity-badge rarity-${escapeHtml(rarityKey)}">${rarityMeta.icon} ${escapeHtml(rarityMeta.label)}</span>` : ''}
                  </div>
                  ${colSpec?.desc ? `<div class="cm-offer-desc">${escapeHtml(colSpec.desc)}</div>` : ''}
                </div>
              </div>
              <div class="cm-offer-price">
                <span class="cm-price-pill${ownedGive < offer.giveQty && !isSold ? ' low' : ''}">
                  ${offer.giveQty} ${escapeHtml(giveMeta.icon)} ${escapeHtml(giveMeta.label)}
                </span>
                <small class="cm-have-qty">Você tem: ${ownedGive}${stockText ? ` · ${stockText}` : ''}</small>
              </div>
            </div>
            ${isSold ? `
              <div class="cm-sold-badge">✓ Esgotado / Na Coleção</div>
            ` : `
              <div class="cm-offer-actions">
                <button class="cm-deal-btn fair" type="button" data-offer-idx="${idx}" data-deal-mode="fair" title="Troca justa · ${offer.giveQty} ${escapeHtml(giveMeta.label)} · +Boa Vontade">
                  🤝 Justa · ${offer.giveQty}
                </button>
                <button class="cm-deal-btn gift" type="button" data-offer-idx="${idx}" data-deal-mode="gift" title="Dar agrado extra · ${giftQty} ${escapeHtml(giveMeta.label)} · ++Boa Vontade">
                  🎁 Agrado · +1
                </button>
                <button class="cm-deal-btn haggle" type="button" data-offer-idx="${idx}" data-deal-mode="haggle" title="Pechinchar desconto · ${haggleQty} ${escapeHtml(giveMeta.label)} · risco de Malícia">
                  😏 Pechinchar · ${haggleQty}
                </button>
              </div>
            `}
          </div>
        `;
      }).join('');
    }

    const recruitCheck = canRecruitMerchant(world, m.id);
    if (recruitCheck.ok) {
      refs.btnRecruit.disabled = false;
      refs.btnRecruit.textContent = '🏠 Convidar para a Vila';
      refs.recruitHint.textContent = `✨ ${m.name} aceita morar na vila e fará expedições periódicas!`;
      refs.recruitHint.classList.add('ready');
    } else {
      refs.btnRecruit.disabled = true;
      refs.btnRecruit.textContent = rel.recruited ? '✓ Já mora na vila' : '🔒 Convidar para a Vila';
      refs.recruitHint.textContent = recruitCheck.reason || '';
      refs.recruitHint.classList.remove('ready');
    }
  }

  function open(world) {
    if (!world || !world.caravan || !world.caravan.active) return;
    opened = true;
    render(world);
    backdrop.classList.remove('hidden');
    syncBackNavigation();
  }

  function update(world) {
    if (!opened) return;
    render(world);
  }

  function close() {
    if (!opened) return;
    opened = false;
    backdrop.classList.add('hidden');
    syncBackNavigation();
  }

  function isOpen() {
    return opened;
  }

  refs.btnClose?.addEventListener('click', () => close());

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  backdrop.addEventListener('pointerdown', (e) => e.stopPropagation());

  refs.offerList?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-offer-idx][data-deal-mode]');
    if (!btn) return;
    const idx = Number(btn.dataset.offerIdx);
    const mode = btn.dataset.dealMode || 'fair';
    if (!Number.isFinite(idx)) return;
    onTrade?.(idx, mode);
  });

  refs.btnChat?.addEventListener('click', () => {
    onChat?.();
  });

  refs.btnRecruit?.addEventListener('click', () => {
    if (!refs.btnRecruit.disabled) {
      onRecruit?.();
    }
  });

  function onKeydown(e) {
    if (opened && e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  }
  window.addEventListener('keydown', onKeydown);

  const unregisterBackHandler = registerBackHandler('caravan-modal', {
    priority: 80,
    isOpen: () => opened,
    close
  });

  return {
    open,
    update,
    close,
    isOpen,
    destroy() {
      unregisterBackHandler();
      window.removeEventListener('keydown', onKeydown);
      backdrop.remove();
    }
  };
}
