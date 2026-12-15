/**
 * Catálogo Colecionável de 40 Aldeões Únicos de Dewfall.
 * Nem todos possuem traço mecânico (~12 especiais); todos têm nome, título, personalidade, frase e visual próprios.
 * Pure ES Module — zero DOM dependencies.
 */

export const TRAIT_META = {
  research_bonus: { id: 'research_bonus', label: 'Curioso (+10% pesquisa)', icon: '🔬' },
  green_thumb: { id: 'green_thumb', label: 'Mão Verde (rega extra)', icon: '🌱' },
  fast_builder: { id: 'fast_builder', label: 'Mãos Firmes (+20% obra)', icon: '🏗️' },
  swift_walker: { id: 'swift_walker', label: 'Passo Ligeiro', icon: '💨' }
};

const SKINS = ['#F6D0B1', '#E5B28A', '#C88D60', '#9A6340', '#6E4228'];
const HAIRS = ['#2C1D14', '#5A3825', '#8C5230', '#C68642', '#D4C5B2', '#1C1917'];
const OUTFITS = ['#0F766E', '#B45309', '#991B1B', '#3F6212', '#1E40AF', '#7C2D12', '#57534E', '#6D28D9'];
const HAIR_STYLES = ['short', 'ponytail', 'bun', 'curly', 'turban', 'straw_hat'];

function makeEntry(idx, id, name, title, personality, quote, trait = null) {
  return {
    id,
    name,
    title,
    personality,
    quote,
    trait,
    appearance: {
      skin: SKINS[idx % SKINS.length],
      hairStyle: HAIR_STYLES[(idx * 5 + 1) % HAIR_STYLES.length],
      hairColor: HAIRS[(idx * 3 + 2) % HAIRS.length],
      outfitColor: OUTFITS[(idx * 7 + 3) % OUTFITS.length]
    }
  };
}

export const VILLAGER_CATALOG = [
  makeEntry(0, 'zara', 'Zara', 'a Tecelã de Vento', 'Curiosa', 'Se o vento sopra, dá pra aprender com ele.', 'research_bonus'),
  makeEntry(1, 'bram', 'Bram', 'o Mãos-de-Barro', 'Pragmático', 'Parede torta cai antes da tempestade.', 'fast_builder'),
  makeEntry(2, 'naila', 'Naila', 'da Nascente', 'Acolhedora', 'Onde tem gota, tem amanhã.', 'green_thumb'),
  makeEntry(3, 'tarek', 'Tarek', 'o Resmungão', 'Resmungão', 'Areia demais, pedra de menos!'),
  makeEntry(4, 'lina', 'Lina', 'Sementeira', 'Poética', 'Cada arbusto é uma sombra futura.', 'green_thumb'),
  makeEntry(5, 'kael', 'Kael', 'o Vigia das Dunas', 'Meticuloso', 'Fogueira acesa, noite segura.'),
  makeEntry(6, 'soraia', 'Soraia', 'do Forno', 'Acolhedora', 'Pão quente junta gente.'),
  makeEntry(7, 'dante', 'Dante', 'o Quebra-Pedra', 'Teimoso', 'Só paro quando ficar em pé.', 'fast_builder'),
  makeEntry(8, 'mira', 'Mira', 'das Estrelas', 'Sonhadora', 'De noite o deserto conversa.'),
  makeEntry(9, 'orin', 'Orin', 'o Velho Carpinteiro', 'Pragmático', 'Madeira boa nunca range à toa.'),
  makeEntry(10, 'yara', 'Yara', 'a Brisa Leve', 'Brincalhona', 'Quem corre no vento não cansa.', 'swift_walker'),
  makeEntry(11, 'gael', 'Gael', 'das Cinzas', 'Curioso', 'Cinza de hoje aduba o verde de amanhã.', 'research_bonus'),
  makeEntry(12, 'fatima', 'Fátima', 'Guardiã do Vaso', 'Meticulosa', 'Um vaso seco é um quintal triste.'),
  makeEntry(13, 'ronan', 'Ronan', 'o Errante', 'Sonhador', 'Já vi sete desertos; este aqui vai florescer.'),
  makeEntry(14, 'iris', 'Íris', 'do Orvalho', 'Poética', 'Antes do sol, a folha já bebeu.', 'green_thumb'),
  makeEntry(15, 'ciro', 'Ciro', 'o Ferreiro Teimoso', 'Teimoso', 'Ferro ruim só precisa de mais fogo.', 'research_bonus'),
  makeEntry(16, 'amara', 'Amara', 'da Sombra Alta', 'Acolhedora', 'Debaixo da copa todo mundo cabe.'),
  makeEntry(17, 'leo', 'Léo', 'o Pés-Rápidos', 'Brincalhão', 'Chego antes da poeira assentar!', 'swift_walker'),
  makeEntry(18, 'nora', 'Nora', 'das Tranças', 'Meticulosa', 'Palha bem trançada dura três estações.'),
  makeEntry(19, 'samir', 'Samir', 'o Oleiro Calado', 'Pragmático', 'Barro, água e paciência.'),
  makeEntry(20, 'clara', 'Clara', 'do Canteiro', 'Acolhedora', 'Terra fofa agradece quem cuida.'),
  makeEntry(21, 'heitor', 'Heitor', 'o Lenhador Manso', 'Pragmático', 'Podar é dar fôlego à árvore.'),
  makeEntry(22, 'selma', 'Selma', 'da Caravana', 'Curiosa', 'Sempre há algo novo além da duna.'),
  makeEntry(23, 'tomas', 'Tomás', 'o Risonho', 'Brincalhão', 'Se a ponte balançar, é só dançar junto!'),
  makeEntry(24, 'leila', 'Leila', 'da Lua Nova', 'Sonhadora', 'A areia esfria, mas a vila aquece.'),
  makeEntry(25, 'bruno', 'Bruno', 'o Casca-Grossa', 'Teimoso', 'Vento forte não me tira do lugar.'),
  makeEntry(26, 'maya', 'Maya', 'das Suculentas', 'Poética', 'Guardar água é uma arte silenciosa.', 'green_thumb'),
  makeEntry(27, 'elias', 'Elias', 'o Contador de Tábuas', 'Meticuloso', 'Dois pregos, uma viga e zero desperdício.'),
  makeEntry(28, 'rita', 'Rita', 'da Esquina', 'Acolhedora', 'Passou na minha rua, já tem conversa.'),
  makeEntry(29, 'otto', 'Otto', 'o Desconfiado', 'Resmungão', 'Essa nuvem tá bonita demais pra ser chuva...'),
  makeEntry(30, 'sofia', 'Sofia', 'dos Cadernos', 'Curiosa', 'Anotei cada tentativa pra não errar duas vezes.', 'research_bonus'),
  makeEntry(31, 'caio', 'Caio', 'do Machado Curto', 'Pragmático', 'Galho seco no chão vira calor à noite.'),
  makeEntry(32, 'dalila', 'Dalila', 'da Praça', 'Brincalhona', 'Banco vazio no Oásis é desperdício de prosa.'),
  makeEntry(33, 'bento', 'Bento', 'o Pedreiro Paciente', 'Teimoso', 'Pedra por pedra se faz uma cidade.', 'fast_builder'),
  makeEntry(34, 'helga', 'Helga', 'da Bigorna', 'Pragmática', 'Martelo leve não dobra ferro grosso.'),
  makeEntry(35, 'nilo', 'Nilo', 'do Riacho', 'Sonhador', 'Um dia essa água vai cruzar o vale inteiro.'),
  makeEntry(36, 'vera', 'Vera', 'da Despensa', 'Meticulosa', 'Semente contada é colheita garantida.'),
  makeEntry(37, 'igor', 'Igor', 'o Enxuto', 'Resmungão', 'Menos conversa, mais balde cheio.'),
  makeEntry(38, 'talia', 'Tália', 'das Lanternas', 'Poética', 'Cada tocha acesa é um pequeno farol.'),
  makeEntry(39, 'hugo', 'Hugo', 'o Construtor Alegre', 'Brincalhão', 'Se sobrou tijolo, a gente faz mais um puxadinho!', 'fast_builder')
];

export function getCatalogEntry(catalogId) {
  if (!catalogId) return null;
  return VILLAGER_CATALOG.find((c) => c.id === catalogId) || null;
}

export function pickUniqueCatalogEntry(world) {
  const used = new Set((world?.villagers || []).map((v) => v?.catalogId).filter(Boolean));
  const pool = VILLAGER_CATALOG.filter((c) => !used.has(c.id));
  const candidates = pool.length > 0 ? pool : VILLAGER_CATALOG;
  const seedOffset = Math.abs(Math.floor((world?.seed || 1) + (world?.villagers?.length || 0) * 17));
  return candidates[seedOffset % candidates.length];
}
