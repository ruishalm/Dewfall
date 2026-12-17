/**
 * Ícones pixel art próprios do DewKeeper.
 * Substitui emojis da interface por imagens em /icons/*.svg (grade 24x24,
 * geradas a partir dos PNGs aprovados). O texto ao lado continua sendo o
 * rótulo acessível; por isso o ícone entra com alt vazio e aria-hidden.
 */
const EMOJI_ICON = {
  '🐺': 'raca-lobo', '🐷': 'raca-porco', '🦎': 'raca-lagarto', '🦌': 'raca-cervo',
  '😒': 'malicia', '😏': 'pechinchar', '🛒': 'caravana-carga',
  '🌴': 'palmeira', '💧': 'gota-de-orvalho', '🐪': 'camelo-caravana',
  '🌱': 'plantar', '🌿': 'folha', '🪓': 'podar-machado', '⛏': 'picareta',
  '🛖': 'cabana', '🏠': 'casa', '🏚': 'cabana', '🏕': 'tenda', '⛺': 'tenda',
  '🔥': 'fogo', '🌙': 'lua', '☀': 'sol', '🌅': 'amanhecer', '🌇': 'amanhecer',
  '🌧': 'chuva', '🌪': 'tempestade-areia', '☁': 'nuvem', '🌊': 'agua-balde',
  '🪵': 'madeira', '🪨': 'pedra', '🫐': 'baga', '🍞': 'pao', '🌾': 'trigo',
  '⚫': 'carvao', '⛓': 'picareta', '⚒': 'ferramentas', '🛠': 'ferramentas',
  '🔨': 'construir-martelo', '🧺': 'coleta-cesta', '🎒': 'estoque-mochila',
  '📦': 'caixa', '📜': 'pergaminho', '🎭': 'mascara', '👥': 'pessoas',
  '🧑': 'pessoa', '🧍': 'pessoa', '🚶': 'pessoa', '👷': 'profissao-construtor',
  '🧭': 'bussola', '🗺': 'mapa', '📍': 'mapa', '🔊': 'som', '🔇': 'mudo',
  '🪞': 'espelho-personagem', '👁': 'olho', '🎵': 'sino-aviso',
  '💬': 'balao-conversa', '⚙': 'engrenagem', '☰': 'menu', '✕': 'fechar-x',
  '✓': 'check', '★': 'estrela', '⭐': 'estrela', '✨': 'estrela',
  '♥': 'coracao', '💕': 'coracao', '⚡': 'raio', '🔒': 'cadeado',
  '♾': 'infinito', '⚠': 'alerta', '🛏': 'cama', '🛋': 'sofa',
  '🪑': 'sofa', '🚪': 'casa', '💾': 'disquete', '🎁': 'presente',
  '🤝': 'maos', '👒': 'chapeu', '🎨': 'paleta', '🎲': 'dado',
  '🌸': 'flor', '🦋': 'borboleta', '📖': 'livro', '🖼': 'quadro',
  '💀': 'caveira', '🐾': 'pata', '🌳': 'arvore', '🌲': 'arvore',
  '🏜': 'tempestade-areia', '🏺': 'caixa', '🗿': 'pedra', '🧱': 'pedra',
  '🪚': 'podar-machado', '🏗': 'construir-martelo', '🕯': 'fogo',
  '🔬': 'olho', '🎓': 'livro', '🏛': 'casa', '🥚': 'ovo', '🐔': 'galinha',
  '↻': 'girar', '↺': 'girar', '⏰': 'relogio', '🕐': 'relogio', '⏱': 'relogio', '❔': 'sino-aviso',
  '⚪': 'ponto-cinza', '🟢': 'ponto-verde', '🔵': 'ponto-azul',
  '🟡': 'ponto-dourado', '⬆': 'continuar-play', '➤': 'vento',
  '💇': 'pessoa', '👕': 'pessoa', '🌉': 'construir-martelo'
};
const KEYS = Object.keys(EMOJI_ICON).sort((a, b) => b.length - a.length);
const PATTERN = new RegExp(`(${KEYS.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\uFE0F?`, 'g');

export function iconImg(name) {
  const img = document.createElement('img');
  img.src = `/icons/${name}.svg`;
  img.alt = '';
  img.setAttribute('aria-hidden', 'true');
  img.className = 'px-icon';
  img.draggable = false;
  return img;
}

function replaceInTextNode(node) {
  const text = node.nodeValue;
  if (!text || !PATTERN.test(text)) return;
  PATTERN.lastIndex = 0;
  const frag = document.createDocumentFragment();
  let last = 0;
  for (const m of text.matchAll(PATTERN)) {
    if (m.index > last) frag.append(document.createTextNode(text.slice(last, m.index)));
    frag.append(iconImg(EMOJI_ICON[m[1]]));
    last = m.index + m[0].length;
  }
  if (last < text.length) frag.append(document.createTextNode(text.slice(last)));
  node.replaceWith(frag);
}

function scan(root) {
  if (root.nodeType === Node.TEXT_NODE) { replaceInTextNode(root); return; }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  if (['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'CANVAS'].includes(root.tagName)) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(replaceInTextNode);
}

let started = false;
export function initPixelIcons() {
  if (started || typeof document === 'undefined') return;
  started = true;
  scan(document.body);
  const observer = new MutationObserver((mutations) => {
    observer.disconnect();
    for (const m of mutations) {
      if (m.type === 'characterData') replaceInTextNode(m.target);
      m.addedNodes.forEach(scan);
    }
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}
