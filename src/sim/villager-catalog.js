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
const HAIRS = ['#2C1D14', '#5A3825', '#8C5230', '#C68642', '#D4C5B2', '#1C1917', '#7F1D1D', '#E2E8F0'];
const OUTFITS = ['#0F766E', '#B45309', '#991B1B', '#3F6212', '#1E40AF', '#7C2D12', '#57534E', '#6D28D9', '#0369A1', '#BE123C', '#4D7C0F', '#854D0E'];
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
  makeEntry(39, 'hugo', 'Hugo', 'o Construtor Alegre', 'Brincalhão', 'Se sobrou tijolo, a gente faz mais um puxadinho!', 'fast_builder'),
  makeEntry(40, 'nadia', 'Nádia', 'do Poço Fundo', 'Meticulosa', 'Água parada evapora; água cuidada fica.'),
  makeEntry(41, 'mateus', 'Mateus', 'o Semeador', 'Acolhedor', 'Plantei ontem pensando na sombra de hoje.', 'green_thumb'),
  makeEntry(42, 'celina', 'Celina', 'das Dunas Altas', 'Sonhadora', 'Do alto da duna, o oásis parece uma esmeralda.'),
  makeEntry(43, 'rafael', 'Rafael', 'o Quebra-Brisa', 'Pragmático', 'Cerca baixa segura mais areia do que parece.'),
  makeEntry(44, 'esther', 'Esther', 'da Argila', 'Curiosa', 'Barro bom canta quando seca ao sol.', 'research_bonus'),
  makeEntry(45, 'davi', 'Davi', 'o Carvoeiro Manso', 'Pragmático', 'Fogo calmo rende mais do que labareda.'),
  makeEntry(46, 'lara', 'Lara', 'dos Ventos', 'Brincalhona', 'Aposto que chego no oásis antes de você!', 'swift_walker'),
  makeEntry(47, 'saul', 'Saul', 'o Velho Mineiro', 'Resmungão', 'Essa picareta já viu três eras desse vale.'),
  makeEntry(48, 'bia', 'Bia', 'das Bagas Doces', 'Acolhedora', 'Guardei as mais maduras pro pessoal da obra.'),
  makeEntry(49, 'enzo', 'Enzo', 'do Telhado', 'Teimoso', 'Palha frouxa voa no primeiro vendaval.', 'fast_builder'),
  makeEntry(50, 'livia', 'Lívia', 'da Aurora', 'Poética', 'O orvalho da manhã é o suspiro do deserto.'),
  makeEntry(51, 'igor2', 'Átila', 'o Firme', 'Pragmático', 'Fundação boa não pede desculpa.'),
  makeEntry(52, 'flora', 'Flora', 'das Aroeiras', 'Acolhedora', 'Árvore forte cria uma família de brotos em volta.', 'green_thumb'),
  makeEntry(53, 'lucas', 'Lucas', 'o Observador', 'Curioso', 'Notei que a areia muda de cor perto do rio.', 'research_bonus'),
  makeEntry(54, 'marina', 'Marina', 'do Cântaro', 'Meticulosa', 'Nenhuma gota cai fora do canteiro.'),
  makeEntry(55, 'pedro', 'Pedro', 'o Calçador', 'Teimoso', 'Pedra assentada fica por gerações.'),
  makeEntry(56, 'helio', 'Hélio', 'do Sol-Posto', 'Sonhador', 'Quando o céu fica roxo, a vila parece um quadro.'),
  makeEntry(57, 'olivia', 'Olívia', 'da Marcenaria', 'Pragmática', 'Tábua reta faz porta que fecha macio.'),
  makeEntry(58, 'tiago', 'Tiago', 'o Ligeiro', 'Brincalhão', 'Já fui e voltei do armazém!', 'swift_walker'),
  makeEntry(59, 'rosa', 'Rosa', 'dos Cactos', 'Poética', 'Até o espinho guarda doçura por dentro.'),
  makeEntry(60, 'artur', 'Artur', 'o Ferreiro Calmo', 'Meticuloso', 'Tempera certa é questão de ouvir a água chiar.'),
  makeEntry(61, 'stella', 'Stella', 'da Noite Clara', 'Sonhadora', 'Cada lanterna acesa parece uma estrela caída.'),
  makeEntry(62, 'vitor', 'Vítor', 'o Corta-Vento', 'Pragmático', 'Plante uma fileira e salve um pomar.'),
  makeEntry(63, 'alice', 'Alice', 'dos Pães', 'Acolhedora', 'Cheiro de pão acorda a rua inteira.'),
  makeEntry(64, 'caua', 'Cauã', 'da Mata Ciliar', 'Curioso', 'Onde a raiz chega, o solo muda.', 'green_thumb'),
  makeEntry(65, 'ines', 'Inês', 'a Direta', 'Resmungona', 'Se tá seco, rega. Se tá pronto, colhe.'),
  makeEntry(66, 'murilo', 'Murilo', 'do Martelo', 'Teimoso', 'Prego torto a gente desentorta na marra.', 'fast_builder'),
  makeEntry(67, 'eva', 'Eva', 'das Sementes', 'Meticulosa', 'Semente guardada hoje é floresta amanhã.'),
  makeEntry(68, 'noah', 'Noah', 'do Wadi', 'Sonhador', 'Esse leito seco ainda vai cantar água corrente.'),
  makeEntry(69, 'paula', 'Paula', 'da Esquina Sul', 'Acolhedora', 'Sempre tem banco sobrando na minha calçada.'),
  makeEntry(70, 'diego', 'Diego', 'o Inventivo', 'Curioso', 'E se a gente misturar palha com barro úmido?', 'research_bonus'),
  makeEntry(71, 'carla', 'Carla', 'do Armazém', 'Meticulosa', 'Tudo contado, empilhado e no lugar certo.'),
  makeEntry(72, 'felipe', 'Felipe', 'o Andarilho', 'Brincalhão', 'Não há trilha longa quando a vista é boa.', 'swift_walker'),
  makeEntry(73, 'sara', 'Sara', 'das Palmeiras', 'Poética', 'A sombra da palmeira balança feito leque.'),
  makeEntry(74, 'renan', 'Renan', 'o Bruto Gentil', 'Acolhedor', 'Deixa que eu carrego as pedras mais pesadas.'),
  makeEntry(75, 'juliana', 'Juliana', 'do Barro Claro', 'Pragmática', 'Adobe bom refresca a casa no meio-dia.'),
  makeEntry(76, 'gustavo', 'Gustavo', 'o Foguista', 'Teimoso', 'Nenhuma fogueira apaga no meu turno.'),
  makeEntry(77, 'camila', 'Camila', 'das Flores Secas', 'Sonhadora', 'Mesmo no deserto, sempre nasce uma florzinha.'),
  makeEntry(78, 'andre', 'André', 'o Cortador', 'Pragmático', 'Galho velho fora deixa a copa respirar.'),
  makeEntry(79, 'elena', 'Elena', 'dos Vitrais', 'Poética', 'Janela iluminada de noite aquece quem passa.'),
  makeEntry(80, 'rodrigo', 'Rodrigo', 'o Serralheiro', 'Curioso', 'Minério bom brilha diferente na brasa.', 'research_bonus'),
  makeEntry(81, 'tania', 'Tânia', 'da Horta', 'Acolhedora', 'Canteiro bem cuidado alimenta dez bocas.', 'green_thumb'),
  makeEntry(82, 'breno', 'Breno', 'o Ponteiro', 'Meticuloso', 'Medir duas vezes economiza uma tora inteira.'),
  makeEntry(83, 'luana', 'Luana', 'do Sereno', 'Sonhadora', 'A madrugada é a melhor hora pra escutar o vale.'),
  makeEntry(84, 'fabio', 'Fábio', 'o Resiliente', 'Teimoso', 'Tempestade de areia? Já enfrentei piores.'),
  makeEntry(85, 'simone', 'Simone', 'das Ânforas', 'Pragmática', 'Vaso cheio na porta é paz na certa.'),
  makeEntry(86, 'igor3', 'Jonas', 'o Ranzinza', 'Resmungão', 'Quem pisou fora da estrada de novo?!'),
  makeEntry(87, 'mel', 'Mel', 'das Algarobas', 'Brincalhona', 'Vagem doce de algaroba é o melhor lanche!'),
  makeEntry(88, 'danilo', 'Danilo', 'do Cinzel', 'Meticuloso', 'Cada pedra da praça tem seu encaixe.'),
  makeEntry(89, 'vitoria', 'Vitória', 'da Lojinha', 'Acolhedora', 'Porta aberta, balcão limpo e trabalho em dia.'),
  makeEntry(90, 'helena', 'Helena', 'dos Mapas', 'Curiosa', 'Cada quarteirão novo muda o desenho da cidade.', 'research_bonus'),
  makeEntry(91, 'ivan', 'Ivan', 'o Silencioso', 'Pragmático', 'Menos palavra, mais parede erguida.', 'fast_builder'),
  makeEntry(92, 'debora', 'Débora', 'da Chuva', 'Poética', 'Quando chove no solo vivo, a terra respira.'),
  makeEntry(93, 'marcos', 'Marcos', 'o Tropeiro', 'Brincalhão', 'Vim atrás da caravana e acabei ficando!', 'swift_walker'),
  makeEntry(94, 'cecilia', 'Cecília', 'do Salgueiro', 'Acolhedora', 'Perto da água, tudo cresce mais depressa.', 'green_thumb'),
  makeEntry(95, 'sergio', 'Sérgio', 'o Veterano', 'Resmungão', 'Na minha época a gente só tinha uma tenda de palha.'),
  makeEntry(96, 'raquel', 'Raquel', 'das Cinzas Férteis', 'Curiosa', 'Nada se perde na fogueira; tudo vira adubo.'),
  makeEntry(97, 'caetano', 'Caetano', 'do Cipreste', 'Poético', 'O cipreste segura o vento pra vila dormir.'),
  makeEntry(98, 'aline', 'Aline', 'da Praça Central', 'Brincalhona', 'Todo mundo passa pelo oásis uma hora ou outra.'),
  makeEntry(99, 'mateo', 'Mateo', 'o Pioneiro', 'Teimoso', 'Viemos pro pó e fizemos um lar.')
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
