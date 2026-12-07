# Dewfall — Design das Profissões & Cadeia da Vila

Documento vivo de planejamento das profissões de moradores, suas rotas naturais pelo vale (pisoteio, pontes e estradas) e conexões com ecologia, clima e estoque.

---

## 1. Princípio Central
- **O jogador decide sua própria casa, o Armazém Geral e sugere caminhos:** quem chega na vila constrói a própria cabana (consumindo **5 comidas + 5 madeiras** estocadas, respeitando `>= 7` tiles entre cabanas e `>= 9` tiles do oásis), enquanto os moradores caminham entre moradia, armazém e destino, transformando rotas em trilhas, pontes e ruas vivas.
- **Progressão das Casas & Construtor:** todas as moradias começam como **Tenda de Palha** com terreno demarcado (`7×7` com recuo da rua + 1 tile de folga entre lotes) e evoluem por **4 estágios** (com interior navegável para entrar): **Tenda de Palha → Cabana de Palha → Casa de Madeira → Casa de Adobe → Casa de Pedra**. Os upgrades exigem aldeões trabalhando (incluindo a nova profissão **Construtor (`builder`)**).
- **Vaso d'água do lote:** um vaso/ânfora ao lado da fogueira da casa, que o jogador ou Aguadeiro enche com água e mantém o lote todo (+ 1 tile de borda extra) irrigado pro jardim/cerca-viva da casa.
- **Pedreiro & crescimento orgânico (roadmap de diálogo):** por ora automático perto das estradas consolidadas/sugeridas; quando tivermos sistema de personagem/diálogo, o **Pedreiro** virá perguntar ao jogador antes de erguer novas casas.
- **Toda profissão cria fluxo espacial:** cada ofício tem origem (Cabana / Armazém) e destino (bosque, roça, caverna, fogueiras, oficinas), garantindo circulação orgânica pelo vale.
- **Ociosidade:** quando um aldeão está sem tarefa da sua profissão, assume o papel de **Aguadeiro** (puxa água no poço/oásis e rega mudas e canteiros secos).

---

## 2. Profissões Planejadas (9 base)

### 1. Lenhador (`lumberjack`)
- **Papel:** manejo florestal do vale.
- **Rotina:**
  - Poda árvores adultas saudáveis (gera `lenha` sem matar a árvore).
  - Rega mudas/árvores jovens que estejam crescendo ou começando a secar (puxa água do poço/oásis).
  - Derruba árvores mortas/secas (`DRY_TREE`) para limpar espaço e recuperar madeira/lenha.
- **Impacto:** mantém o bosque vivo contra secas leves e abastece lenha contínua para fogueiras e forno.

### 2. Fazendeiro (`farmer`)
- **Papel:** cuidado completo das roças e canteiros (`CROP`).
- **Rotina:**
  - Rega canteiros secos ou em crescimento.
  - Aplica palha / cobertura morta (`straw`) para segurar umidade.
  - Colhe canteiros maduros (`comida` e `palha`) e leva ao Armazém.
- **Impacto:** transforma a agricultura em fonte estável sem microgerenciamento constante do jogador.

### 3. Pedreiro (`mason`)
- **Papel:** construção e pavimentação orgânica da vila.
- **Rotina:**
  - Constrói/finaliza cabanas e oficinas marcadas pelo jogador (levando `pedra` e `madeira`).
  - **Pavimenta com pedra** trechos de trilha muito usados / **caminhos sugeridos** pelo jogador (e consolida pontes de pedra no leito do rio).
- **Impacto:** realiza fisicamente as ruas que o jogador apenas sugeriu.

### 4. Mantenedor / Lampeiro (`keeper`)
- **Papel:** fogo, calor noturno e iluminação das vias.
- **Rotina:**
  - Ao entardecer/noite, reabastece e acende **fogueiras** com `lenha`.
  - Acende e mantém **tochas de rua** ao longo das estradas desenvolvidas (com custo recorrente de combustível conforme a rede cresce).
  - Durante o dia, ajuda na manutenção leve de ordem/limpeza das fogueiras (ou apaga/economiza lenha ao amanhecer, conforme regra de ciclo).
- **Impacto:** protege a vila e brotos próximos contra geada noturna e dá vida visual às estradas à noite.

### 5. Mineiro (`miner`)
- **Papel:** extração contínua de recursos minerais na **Caverninha / Pedreira** (borda rochosa).
- **Rotina:**
  - Caminha da vila até a entrada da caverna/pedreira (formando rota longa e ponte até a rocha).
  - Extrai `pedra` e `carvão mineral` (e futuramente `minério` para o Ferreiro).
  - Deposita os lotes no Armazém.
- **Impacto:** resolve o fim finito das pedras soltas do mapa e cria uma artéria econômica distante do oásis.

### 6. Ferramenteiro (`smith`, antigo Ferreiro)
- **Papel:** produção de ferramentas e evolução tecnológica da vila (simples → fundição → têmpera).
- **Rotina:**
  - Busca `carvão`, `pedra` (e eventual `minério`) no Armazém/Pedreira e forja `ferramentas` na barraquinha (`SMITH`).
  - Circula pela vila equipando/melhorando eficiência das estações e reparos mecânicos da cidade.
- **Impacto:** multiplica o rendimento de coleta/mineração/lenha e puxa o fluxo de materiais pesados.

### 7. Zelador (`caretaker`)
- **Papel:** logística e organização do **Armazém Central**.
- **Rotina:**
  - Recebe, organiza e redistribui estoques do Armazém (lenha, pedra, comida, ferramentas, palha).
  - Leva insumos básicos do Armazém até pontos de consumo ou recolhe pilhas deixadas pelo caminho.
- **Impacto:** ancora o inventário físico da vila no mapa (evitando barra de HUD inflada) e reduz viagens perdidas dos outros trabalhadores.

### 8. Cozinheiro (`cook`)
- **Papel:** preparo de alimentos no **Forno** (`OVEN`).
- **Rotina:**
  - Pega `comida` bruta (bagas, colheitas, cocos) + `lenha` e assa `pães` / refeições (dobro de rendimento nutricional).
  - Abastece a reserva de comida da vila.
- **Impacto:** sustenta o crescimento populacional com menos pressão sobre a terra.

### 9. Carvoeiro (`kiln`)
- **Papel:** conversão de madeira/lenha em carvão na **Carvoaria** (`KILN`).
- **Rotina:**
  - Queima `lenha` excedente para produzir `carvão vegetal` para o Ferreiro (complementando o carvão mineral do Mineiro).
- **Impacto:** fecha o elo entre manejo florestal (Lenhador) e metalurgia (Ferreiro).

---

## 3. Sugestões Extras para Avaliar (Fechando Lacunas)

| Profissão | Função | Por que considerar |
|---|---|---|
| **Aguadeiro (`water_carrier`)** | Enche baldes/cântaros no **Oásis/Poço/Nascente** e reabastece reservatórios, suculentas e pontos secos distantes (onde o Lenhador/Fazendeiro não dão conta). | No Dewfall a água é o recurso mais crítico; tirar o peso de levar água longe só nas costas do jogador cria rotas lindas do poço pro deserto. |
| **Viveirista / Botânico (`planter`)** | Recolhe sementes caídas/dispersas, planta mudas nas zonas de bioma ou áreas marcadas e protege brotos novos. | Ajuda a regenerar o vale organicamente quando a vila já está madura, sem tirar o protagonismo do jogador no início. |
| **Carpinteiro (`carpenter`)** | Transforma toras em tábuas/estruturas leves (cabanas, cercas quebra-vento, **pontes de madeira** iniciais antes do Pedreiro pavimentar) e móveis pros interiores. | Cria um degrau intermediário entre madeira bruta e pedra, dividindo bem obra de madeira (Carpinteiro) e obra de pedra (Pedreiro). |
| **Construtor (`builder`)** | Atua nos upgrades das casas (**Tenda de Palha → Cabana de Palha → Casa de Madeira → Casa de Adobe → Casa de Pedra**). | Garante que a evolução urbana dependa de mão de obra ativa na vila. |

---

## 4. Sistema Modular de Lotes (`9×9`), Oásis Quarteirão Zero & Ruas Automáticas

- **Módulo Base (`9×9` tiles):** cada unidade de lote comporta a cabana (`7×7` de pátio com fogueira + vaso d'água em lados opostos) mais `1` tile de folga em volta.
- **Oásis como Quarteirão Zero (`2×2` módulos = `18×18`):** centralizado no vale com solo fértil (melhor retenção hídrica que areia), banquinhos e tochas, cercado por uma avenida anel de `3` tiles (`[1 recuo] + [1 caminho sugerido] + [1 recuo]`).
- **Quarteirões `3×2` módulos (`27×18` tiles):** todo lote dá frente pra uma rua; ao fechar a quadra ou bater em rio/rocha, a casa de esquina abre automaticamente a travessa lateral de `3` tiles.
- **Aldeão Generalista (`generalist`):** os `3` primeiros moradores chegam como generalistas (`1×1`) priorizando **Água → Comida → Manutenção básica**, garantindo que a vila funcione antes de ter especialistas.
- **Lotes Sociais (`1×1` a `2×2`):** propostos pelo jogador (`🪑 Lote Social`, `R` muda tamanho `1–4`), sem pisoteio interno.

### Formatos Poliominó por Profissão/Estrutura (`módulos 9×9`, máx. 2 para casas)
| Papel / Estrutura | Formato | Módulos | Disposição |
|---|---|---|---|
| **Oásis Central (Quarteirão Zero)** | `2×2` | 4 | Praça central (`18×18`) com solo fértil, banquinhos e tochas |
| **Casa do Jogador** | `2×1` | 2 | `[Casa + Fogueira + Vaso \| Pátio do Jogador]` |
| **Armazém Geral (Zelador)** | `2×2` | 4 | Prédio externo (`18×18`) para estoque central |
| **Ferramenteiro / Cozinheiro / Carpinteiro / Pedreiro** | `2×1` | 2 | Lado a lado na fachada (`[Casa \| Barraquinha do Ofício]`) |
| **Carvoeiro / Aguadeiro / Lenhador / Fazendeiro / Viveirista** | `1×2` | 2 | Frente e verso (`[Casa \| Carvoaria, Cisterna, Toras ou Fazendinha 5×5]`) |
| **Generalista / Mantenedor / Mineiro / Coletor / Zelador / Construtor / Morador** | `1×1` | 1 | Módulo único (`9×9`) com fogueira e vaso |
| **Lote Social** | `1×1` a `2×2` | 1–4 | Proposto pelo jogador (pracinha, cisterna pública, banquinhos) |

---

## 5. Evolução das Profissões (3 Estágios & Quests de Ofício)

Toda profissão começa operando de forma rústica e evolui por **descobertas / quests ligadas à ecologia e ao estoque do vale** (etapa futura, após estrutura de saves, interiores e upgrades):

| Profissão | Estágio 1 (Inicial) | Estágio 2 (Quest / Descoberta) | Estágio 3 (Maestria) |
|---|---|---|---|
| **Ferramenteiro (`smith`)** | Ferramentas simples (pedra + madeira) | **Fundição** (carvão + minério da pedreira) | **Têmpera** (água + brasa; ferramentas duráveis) |
| **Lenhador (`lumberjack`)** | Poda e coleta de galhos secos | **Manejo Florestal** (desbaste seletivo sem matar o bosque) | **Corte Nobre & Resina** (madeira tratada para obras) |
| **Fazendeiro (`farmer`)** | Canteiros rústicos regados à mão | **Cobertura Morta & Cinza** (palha + adubo natural) | **Policultura & Sementes Selecionadas** (resiste à seca) |
| **Pedreiro (`mason`)** | Alinhamento de trilha e pedra bruta | **Calçamento & Pontes de Pedra** | **Alvenaria & Adobe Reforçado** (casas até Pedra) |
| **Carpinteiro (`carpenter`)** | Pinguelas e tábuas simples | **Marcenaria de Lotes** (cercas, banquinhos, barraquinhas) | **Móveis & Interiores** (estantes do Armazém, telhados) |
| **Mantenedor (`keeper`)** | Acender fogueiras de chão | **Tochas de Rua** ao longo das estradas | **Lanternas de Pedra & Braseiros** (menos lenha, mais calor) |
| **Mineiro (`miner`)** | Garimpo superficial na pedreira | **Galeria Escorada** (carvão mineral contínuo) | **Veio Profundo & Minério** (alimenta a Fundição) |
| **Cozinheiro (`oven`)** | Assado simples na fogueira | **Forno de Barro** (pães com dobro de nutrição) | **Despensa & Conservas** (ração de longa duração) |
| **Carvoeiro (`kiln`)** | Queima lenta de lenha | **Forno Vedado** (mais carvão por lenha) | **Carvão de Alta Brasa** (combustível de fundição) |
| **Aguadeiro (`water`)** | Balde manual no poço/oásis | **Ânforas & Cisternas de Lote** | **Irrigação de Quarteirão** (mantém lotes hidratados) |
| **Viveirista (`planter`)** | Plantio manual de arbustos | **Sementeira & Quebra-ventos Vivos** | **Aclimatação de Bioma** (recupera solo degradado) |
| **Zelador (`caretaker`)** | Empilhamento externo no Armazém | **Estantes Organizadas** (interior navegável) | **Logística de Quarteirão** (abastece oficinas antes de faltar) |
| **Construtor (`builder`)** | Tenda de Palha | **Cabana de Palha & Madeira** | **Casa de Adobe & Pedra** (upgrades com interior) |

---

## 6. Diálogos, Quests, Pesquisa & Múltiplos Aldeões (Arquitetura Web + Offline/Steam)
- **Pesquisa com Falha + `%` de Avanço:** tentar uma descoberta (ex.: Fundição) consome insumos; se falhar, o aldeão comenta o erro e soma **+15% a +25% de progresso (`researchProgress`)** para a próxima tentativa, evitando frustração por RNG puro.
- **Múltiplos aldeões da mesma profissão (ex.: 3 Ferramenteiros):**
  - **Dono do próprio lote:** cada um trabalha prioritariamente na barraquinha/oficina do seu próprio lote `5×5`.
  - **Reserva de alvo (`claimedTargets`):** em tarefas pelo mapa (Lenhador, Fazendeiro, Aguadeiro, Pedreiro), o alvo fica reservado para evitar duplicação.
  - **Mestre & Aprendizes / Ramo:** o mais antigo puxa pesquisas e itens avançados enquanto os demais mantêm a produção básica e somam bônus de pesquisa (ou se dividem por ramo/quarteirão).
- **Interfaces desacopladas:** `DialogueProvider` e `EventDirector` recebem um resumo vivo do vale (`dia`, `clima`, `água`, `estoque`, `profissões`) e retornam fala + intenção estruturada (ex.: propor quest de ofício, pedir aval antes de erguer casa, disparar evento climático/caravana).
- **Offline-first:** funciona 100% offline com árvore/regras procedurais locais; na Web ou desktop futuro, pode plugar LLM (local ou nuvem via proxy autenticado) sem alterar a simulação.

