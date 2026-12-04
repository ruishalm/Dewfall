# GDD — Dewfall

**Data:** 2026-12-03 · **Versão:** v2.6 (Living Water Table, Chuva Esponja Hidrofóbica, Sem Cavar/Aterrar) · **Autoria:** Rafael

> **Estado do documento:** rascunho vivo. Decisões fechadas estão marcadas como **Decidido**; números iniciais e sugestões de design estão marcados como **Proposta** ou **[sugerido]**; pontos em aberto ficam listados em **Questões em aberto**.

---

## 1. Visão e Pilares

**Nome oficial:** **Dewfall** (**Decidido**)

**Dewfall** é um jogo lento e contemplativo de ecologia emergente e reconstrução em voxel 3D: o jogador começa sozinho em uma bacia seca e pedregosa de `1080×1080` unidades com um **Poço de Pedra** e um leito natural conectado ao lençol freático dinâmico (**Lençol Freático `waterTableH`**). Sem ferramentas de escavação manual (*cavar* ou *aterrar*), o leito natural em relevo 3Dish possui profundidades variadas (poços profundos e corredeiras) onde a água sobe e desce organicamente. Ao gerenciar sombra, quebra-ventos, flora, compostagem de cinzas e o ciclo hídrico, o vale muda seu próprio microclima — até despertar a **Nascente Norte**, cair o primeiro **orvalho ao amanhecer**, brotar vida silvestre e, aos poucos, surgirem caravanas e um vilarejo orgânico com moradores que executam rega e tarefas autônomas sem microgerenciamento.

### Pilares
- **Transformação física visível (Decidido):** cada passo ecológico (água, umidade, adubo, cinzas, capim seco, fogo, sombra, flora, fauna) modifica o mapa voxel real; nada é apenas contador abstrato.
- **Autonomia do vilarejo (Decidido):** moradores e caravanas seguem rotinas próprias reagindo às condições reais do vale (água, abrigo, comida, banca); o jogador prepara o ecossistema em vez de dar ordens diretas.
- **Atrito ambiental vivo (Decidido):** o desafio nasce do **ciclo termohídrico** — sol, vento seco, evaporação, capim seco inflamável, propagação de fogo no vento e tempestades de areia contra irrigação, aceiros, sombra, orvalho e chuva.
- **Liberdade de ritmo e ofício (Decidido):** sem relógio punitivo; o jogador alterna livremente entre cavar valetas, plantar quebra-ventos, controlar aceiros, compostar cinzas/resíduos ou fabricar equipamentos e itens.

### Restrições Técnicas
- Desenvolvido sobre a engine **3Dish** (HTML5 Canvas 2D *sprite stacking*, sem WebGL, sem dependências externas em runtime).
- O produto final roda de forma autônoma fora do Studio (`.html` / `.zip` / pacote no formato `3dish-game`), com separação estrita entre **núcleo de simulação pura** (JS determinístico sem `window`/DOM/Canvas) e **camada de mundo/renderização**.

---

## 2. Referências

| Referência | O que absorver | Fase |
| --- | --- | --- |
| *Terra Nil* | Sucessão ecológica visível (solo morto → úmido → fértil → bioma vivo) e leitura clara no terreno | Núcleo (Vertical Slice) |
| *Stardew Valley* | Ritmo tranquilo, plantio, ofícios artesanais e evolução gradual do vale | Núcleo / Pós-núcleo |
| *RimWorld* (modo pacífico) | Moradores autônomos por necessidades, ameaça ambiental/incêndios e caravanas visitantes | Pós-núcleo |
| *Nausicaä / Ghibli solarpunk* | Contraste melancólico entre ruínas secas e bolsões de vida protegidos pelo vento | Pós-núcleo (Modo Severo) |

---

## 3. Relógio, Escala & Mapa Inicial

### Relógio Contínuo Sem Punição (**Decidido**)
- Ciclo dia/noite contínuo sem desmaio forçado às 2h da manhã nem limite de dias.
- **Manhã / Alvorecer:** pico de condensação do **orvalho (*dewfall*)** em áreas úmidas protegidas por sombra e quebra-vento.
- **Dia / Meio-dia:** maior radiação solar e evaporação em solos expostos; risco elevado de secagem de capim e ignição ao vento forte.
- **Noite:** temperatura cai, evaporação desacelera, surgem vagalumes junto a lagos/árvores e fogueiras iluminam e aquecem abrigos.
- **Descanso opcional:** sentar junto à fogueira ou deitar na cabana avança o relógio suavemente até o próximo amanhecer.

### Escala & Topografia Inicial (**Decidido**)
- **Dimensão:** `1080×1080` unidades de mundo no 1º Vertical Slice, mantendo paridade direta com os *spatial grids*, *wave buffers* e chunking da engine **3Dish**.
- **Grid parametrizável do núcleo (`sim/`) (**Decidido**):** o núcleo de simulação pura utiliza dimensão de grid parametrizável — grids compactos de teste (`64×64` ou `80×80` células) no laboratório interativo rápido para calibragem visual veloz de água, vento, secagem, fogo, aceiros, cinza e colapso, escalando perfeitamente para `1080×1080` no mundo voxel `3Dish` com física idêntica.
- **Topografia inicial (`Vale Seco`):** bacia cercada por paredões naturais de rocha (fronteira orgânica natural), fundo de areia seca/cascalho pedregoso, um **Poço** de pedra inicial e um fiozinho `~1 HP` de umidade conectado diretamente ao subterrâneo **Lençol Freático (`HP do Aquífero 0–100`)**.

---

## 4. Três Modos de Jogo / Dificuldade via Presets (**Decidido**)

Os três modos compartilham **a mesma engine física** (solo, água, vento, fogo, clima, sucessão vegetal e fauna) e a **mesma base natural**. A variação vem de um **preset de parâmetros climáticos/iniciais** + um pacote enxuto de **6–10 props e receitas temáticas por modo**:

| Modo / Dificuldade | Ambientação | Condição inicial & Construção | Colapso / Game Over | Papel no Projeto |
| --- | --- | --- | --- | --- |
| **Suave** | **Fronteira Medieval** *(Contemplativo)* | Ferramentas de ferro, tenda básica, água estável; evolui para madeira/pedra, moinhos e cabanas (`cozy_cabin`) | **Desligado** — o olho d'água não seca totalmente | Experiência relaxada & foco em vila/ofícios |
| **Clássico** | **Primitivo** *(Artesanal)* | Pedra lascada, vara, gravetos; cabanas de **barro e palha** (inflamáveis sem aceiro!), fogueira no chão, canais rústicos | **Colapso Ecológico ativo** | **Carro-chefe do 1º Vertical Slice** |
| **Severo** | **Pós-Apocalíptico** *(Sobrevivência)* | Solo castigado/árido, tempestades de areia e ondas de calor severas; **ruínas e sucata** reaproveitáveis (canos, cisternas quebradas, filtros de orvalho) | **Híbrido:** Colapso Ecológico **+** Vitalidade do Viajante | Endgame tático e reabilitação hostil |

---

## 5. Mecânica Termohídrica Central: Água, Vento, Secagem, Flora & Pré-visualização (**Decidido**)

**Status da implementação:** modelo arquitetural **Decidido**; constantes numéricas marcadas como **Proposta** para calibragem no Vertical Slice.

### 5.1 Relevo 3Dish Sagrado, Barra de 6 Ferramentas & Lençol Freático Vivo (Decidido)
1. **Relevo 3Dish Sagrado (Sem Cavar / Sem Aterrar):** As ferramentas manuais de escavação `Cavar` (`dig`) e `Aterrar` (`fill`) são totalmente removidas da barra/HUD. O canyon esculpido no renderizador 3Dish possui leito natural pré-moldado com profundidades variadas (4 poços profundos naturais + corredeiras e trechos rasos intermediários conectados de ponta a ponta). O jogador molda e recupera o vale exclusivamente pela ecologia (flora, sombra, cobertura viva e controle de umidade), sem esburacar o terreno.
2. **Barra de 6 Ferramentas Fixa:** 
   - `💧 Água` (balde para regar ou coletar)
   - `🌱 Arbusto` (quebra-vento baixo e colheita)
   - `🌲 Árvore` (quebra-vento alto, sombra profunda e recarga)
   - `🪓 Cortar` (derrubada de árvores, gerando tora e toco)
   - `🔥 Fogueira` (acende fogo; *Nota:* re-clicar em fogueira acesa tendo pedra no inventário cerca a fogueira com um anel de pedras protetor contra propagação de faíscas)
   - `🛖 Cabana` (abrigo e quebra-vento estrutural).
   - *Ferramenta inicial ativa:* `💧 Água`. Nota: A grama brota espontaneamente (`FLORA.GRASS`) em solo úmido/fértil sem botão próprio na barra de ferramentas.
3. **Lençol Freático Vivo (`aquiferHp 0–100 → waterTableH`):** Em vez de floodar ou secar por células soltas isoladas, o nível real da água subterrânea (`waterTableH`) sobe e desce organicamente ao longo do leito de profundidade variada:
   - **Baixo (`< 25%`):** apenas o Poço de Pedra inicial e o filete de 1 HP mantêm água;
   - **Médio (`25–55%`):** enche os 3–4 poços naturais mais fundos ao longo do leito do wadi;
   - **Alto (`55–80%+`):** conecta todos os poços em um riacho contínuo de ponta a ponta e desperta a Nascente Norte (`springAwakened`), sem nunca inundar as dunas altas.
   - **Reabastecimento:** O balde (`💧 Água`) reabastece no Poço de Pedra ou em qualquer poço ou célula d'água natural ativa do mapa.

### 5.2 Chuva Esponja Hidrofóbica & Bacias de Infiltração (Decidido)
- **Chuva Esponja Hidrofóbica:** Quando chove sobre areia morta, estéril ou descoberta, a água apaga focos de incêndio mas **não alaga** o deserto (`waterRatio` permanece mínimo) e gera recarga quase nula no lençol freático devido à hidrofobia natural da areia seca. Em contrapartida, quando chove sobre solo vivo (grama, arbusto, árvore, raízes, sombra ou fertilidade de cinzas/composto), a água infiltra profundamente, cria "células esponja" no substrato e regenera vigorosamente o `aquiferHp`.
- Raízes, matéria orgânica e solo fértil atuam como retenção natural, cortando a evaporação superficial.

### 5.3 Flora Espontânea & Quebra-Vento Vivo (Decidido)
- **Grama Espontânea (`FLORA.GRASS`):** Brota de forma 100% espontânea em solo úmido e fértil, sem botão próprio na barra de ferramentas. Apenas `🌱 Arbusto` e `🌲 Árvore` são ferramentas manuais de plantio.
- **Três camadas reais:** 
  1. **Grama:** cobertura de solo, retenção de umidade e pastagem.
  2. **Arbusto:** quebra-vento baixo e colheita rápida de frutos/fibras.
  3. **Árvore:** quebra-vento forte a sotavento, sombra profunda e recarga máxima do lençol freático. Ao ser cortada (`🪓 Cortar`), cai fisicamente com tronco tombando + toco remanescente.

### 5.4 Miniaturas 3D (Ghost Preview) antes de posicionar (Decidido)
- Pré-visualização translúcida 3D do modelo e da área de proteção de vento/água sobre o terreno antes de confirmar a construção ou plantio.

### 5.5 Fluxo Unificado Solo–Vento–Fogo
1. **Irrigar (`Umidade Natural & Sombra`):** A umidade do lençol freático e da chuva infiltra no solo vivo e sobe por capilaridade; o jogador gerencia a irrigação plantando vegetação e criando sombra, sem cavar canais manuais.
2. **Umedecer (`Difusão`):** células com água irradiam umidade no grid ao redor (`areia seca → areia úmida`), reduzindo a inflamabilidade local a zero.
3. **Secagem pelo Vento & Sol:** integrado ao `WindField` da engine, o vento seco + sol forte evaporam a umidade exposta. Se o capim ficar sem água nem sombra por tempo demais, seca e vira **palha/capim seco** (combustível `fuel > 0`).
4. **Propagação de Fogo no Vento:** faíscas (fogueira desprotegida sem anel de pedra, tempestade seca ou incêndio próximo) acendem capim seco e estruturas de palha. A probabilidade e a velocidade de propagação para células vizinhas são moduladas pelo **produto escalar com o vetor de vento local (`dot(dir, windVec)`)** — chamas correm a favor do vento.
5. **Aceiros Naturais (`Pedras & Solo Úmido`):** Faixas de solo úmido e anéis de pedra ao redor das fogueiras barram a frente de fogo. Gerenciar anéis de pedra com a ferramenta `🔥 Fogueira` passa a cumprir papel duplo: **segurança contra faíscas** e proteção contra propagação.
6. **Cinzas → Adubo Super Fértil:** vegetação queimada não desaparece em vão — vira **cinza no solo**. Quando a água (canal, orvalho ou chuva) atinge a cinza, ela se converte em **solo enriquecido/adubo** de alta fertilidade (`fertilidade++`), fechando o ciclo regenerativo.
7. **Sombra, Quebra-vento & Virada do Clima:** arbustos, cercas e árvores jovens lançam **sombra** e amortecem o `WindField` a sotavento, cortando a evaporação. Conforme a fração de solo verde protegido + água sobe, o microclima vira:

| Cobertura verde + água **[sugerido]** | Regime climático | Dinâmica no mapa |
| --- | --- | --- |
| `0% – 15%` | Sol forte + vento seco + tempestade de areia | Evaporação alta; capim exposto seca e queima fácil; areia pode assorear brotos sem quebra-vento |
| `15% – 45%` | Brisa moderada + **Orvalho Matinal (*Dewfall*)** | Evaporação cai na sombra; alvorecer hidrata bordas verdes; musgo e capim avançam naturalmente |
| `45%+` | **Chuvas leves periódicas** | Chuva apaga focos de incêndio, recarrega cisternas e torna o ecossistema autossustentável |

---

## 6. Colapso Poético Híbrido & Vestígios (*Remains*) (**Decidido**)

### Regra Híbrida por Dificuldade
- **Modo Suave (Medieval):** sem game over; foco contemplativo.
- **Modo Clássico (Primitivo) — Colapso Ecológico:**
  - Avalia **todas as fontes vitais do vale**: no início o vale depende do **Poço / Aquífero** e do posterior **Olho d'Água**; porém, quando o ecossistema estabiliza (microclima úmido com orvalho/chuva recorrente em `45%+`), ele **não depende mais exclusivamente da nascente**.
  - O colapso acontece apenas quando se perdem simultaneamente todas as fontes hídricas ativas/autossustentáveis (secas ou assoreadas) **e** toda a cobertura vegetal/banco de sementes vivas do vale.
- **Modo Severo (Pós-Apocalíptico) — Híbrido (Ecológico + Viajante):**
  - Mantém o **Colapso Ecológico** acima **+** barra enxuta de **Vitalidade / Hidratação** do personagem: calor intenso e tempestades de areia drenam o fôlego; sombra, contato com água, cantil e descanso no abrigo recuperam.

### Tela Poética & Rejogar sobre os Próprios Vestígios
- Quando ocorre o colapso, a câmera afasta suavemente enquanto a areia cobre a bacia:
  > *"A natureza venceu."* / *"O tempo reclama seus vestígios."*
- Na tela final, o jogador tem **duas escolhas**:
  1. **Novo vale:** gerar semente inédita do zero.
  2. **Recomeçar décadas depois neste mesmo vale:** o jogo serializa os restos da partida perdida (cabanas queimadas/parciais, fogueiras apagadas, tocos, valetas parcialmente assoreadas) como **ruínas voxel reais** sobre o terreno. O jogador reinicia sobre os próprios *vestígios* — conectando organicamente o sistema de ruínas do **Primitivo** à estética de recuperação do **Pós-Apocalíptico**.

---

## 7. Sistemas de Jogo Complementares

### 7.1 Sucessão Vegetal & Fauna Termômetro (**Decidido na ordem ecológica · constantes em Proposta**)
- **Estágios do solo:** `Rocha/Areia seca` → `Úmida` → `Fértil / Cinza hidratada` → `Musgo/Gramado`.
- **Estados da planta:** `Semente` → `Broto` → `Verde` → `Seca/Inflamável` → `Queimada/Cinza` (ou `Madura`, gerando sementes ao redor).
- **Fauna por estado real do bioma (sem spawn manual — ordem sucessória fechada):**
  1. **Poça + capim** → besouros, sapos, aves *(dispersam sementes trazidas de fora).*
  2. **Gramado + sombra** → coelhos / cabras *(pastam e deixam resíduo orgânico natural → adubo que enriquece o solo).*
  3. **Solo fértil + flores / arbustos** → abelhas / polinizadores *(aceleram maturação, frutos e novas sementes).*
  4. **Lago fundo + árvores maduras** → peixes na água e vagalumes à noite.

### 7.2 Equipamento Climático nos 5 Slots (**Proposta**)
Os 5 slots da engine 3Dish (`outfit`, `headgear`, `back`, `rhand`, `lhand`) com composição voxel ao vivo (`composeEquippedModel`) ganham funções ecológicas práticas:
- **Headgear / Back** (chapéu de palha, capa de linho/couro, filtro de pano): reduzem perda de hidratação/lentidão em tempestade de areia e calor extremo.
- **Tools (`rhand` / `lhand`)**: enxada/pá cavam valetas mais rápido; machado corta/limpa madeira seca; picareta abre fendas em rocha; balde/odre transporta água e apaga chamas pontuais.

### 7.3 Caravanas estilo *RimWorld*, Escambo Assimétrico, Sistema de Estadia & Refugiados *(Pós-Vertical Slice)* (**Decidido**)
- **Caravanas especializadas com animais de carga:** chegam pela borda do mapa em comboio (líder + batedores + mulas/cabras carregadas) em perfis distintos (*Herboristas*, *Artesãos/Sucateiros*, *Peregrinos*), caminham até a **Banca / Fogueira**, descansam deixando animais beberem água e reagem ao conforto climático do vale (sombra, água limpa, abrigo em tempestade).
- **Escambo de Balança Assimétrica & Eixo Duplo (`Boa Vontade` × `Malícia`):**
  - Troca inspirada no *RimWorld* por equilíbrio de valor nas duas bandejas (escambo puro no **Primitivo**; moeda/sucata nos demais modos), mas **permitindo desequilíbrio intencional**:
    - **Balança neutra:** *Boa Vontade* balanceada.
    - **Positiva pro comerciante + jogador sinaliza que percebeu (generosidade consciente):** alto ganho de *Boa Vontade*.
    - **Positiva pro comerciante achando que passou a perna no jogador:** eleva **Malícia** contra o jogador.
    - **Negativa pro comerciante (jogador tenta enganar / levar vantagem):** derruba *Boa Vontade* e pode elevar **Malícia** e desconfiança.
  - **Arquitetura futura de reputação:** acompanhar dois eixos independentes — **`Boa Vontade (-100..+100)`** × **`Malícia (0..100)`** — diferenciando se viajantes/rotas veem o jogador como generoso, ingênuo ou ardiloso.
- **Sistema Progressivo de Estadia (6 estágios orgânicos):**
  1. Viajante **ganha afinidade** com o vale ao visitar/negociar.
  2. Pede **abrigo por 1 dia** (*Convidado*).
  3. Retorna depois pedindo para **passar férias** no oásis.
  4. Torna-se **convidado com tarefas simples voluntárias** (ex.: **Rega como tarefa base dos moradores** — regar mudas e bacias de infiltração próximas ao poço/canais é uma das tarefas autônomas base dos primeiros habitantes que chegam ao vale, eliminando microgerenciamento manual no mid-game) sem microgerenciamento direto.
  5. Pede **abrigo por algum problema** na origem ou para **experimentar uma nova vida** no vale.
  6. **Moradia permanente:** o jogador pode **propor que fique** *ou* o próprio visitante **pede para ficar / comprar terra** (trazendo recursos, ferramentas, sementes ou ofício novo pra vila), assumindo rotina autônoma por traços simples (*Jardineiro*, *Vigia do Fogo*, *Oleiro*).
- **Refugiados Climáticos:** viajantes exaustos fugindo de secas extremas, tempestades ou incêndios chegam à borda pedindo ajuda, água e abrigo imediato — **podendo inclusive oferecer na esteira pertences humildes/simbólicos** (um graveto, uma roupa velha ou um punhado de semente de mato) —, cabendo ao jogador **🫶 Acolher** com generosidade para criar laços fortes, histórias e futuros moradores.
- **Menu de Interação (Combinação 1 + 3 — Esteira Física no Chão + Gestos + Leitura de Expressão na Balança) (Decidido):**
  - Conversas e trocas acontecem sobre uma **esteira física** estendida no chão entre jogador e visitante com uma **balança ao centro** e retratos voxel ao vivo.
  - **3 Gestos físicos** para fechar: **✋ Empurrar a Esteira** (acordo direto), **👁️ Bater o Cajado / Apontar pra Balança** (*"Eu vi o peso real"* — sinaliza percepção consciente de desequilíbrio) e **🤝 Toque / Piscar** (gesto calado / blefe testando `Malícia`).
  - **Leitura de Expressão em tempo real:** o visitante exibe micro-sinais visuais (olho brilhando / esfregando as mãos quando acha que está lucrando escondido; sobrancelha franzida quando sente desvantagem), alimentando o eixo duplo **`Boa Vontade (-100..+100)` × `Malícia (0..100)`**.
  - **Mesma Esteira unificada para Estadia & Compra de Terra:** ícones físicos no canto da esteira (*Tenda 1 dia*, *Férias + Tarefa Voluntária*, *Chave da Vila / Marco de Terra*) sem abrir menus extras.

### 7.4 Arquitetura Musical Modular (Maestro Global + Módulos × 4 Parâmetros Musicais) (**Decidido**)
- Trilha 100% gerada em **Web Audio API pura** (zero MP3, poucos KB, nunca repete exatamente igual), inspirada na decomposição clássica da música nos **4 parâmetros acústicos do som** (usando convenção musical, e não jargão de lógica de programação), validada em `prototypes/music-lab.html`:
- **Nível Global (Maestro da Música):** uma **Fórmula Geral da Música** define a progressão harmônica/centro tonal, o modo/escala ativa (ex.: *D Lídio*, *D Dórico*, *Pentatônica*) e o andamento (BPM) para manter todos os módulos afinados juntos conforme o clima e o horário do dia.
- **Módulos Empilháveis (Vozes Simultâneas):** múltiplos módulos tocam juntos formando **melodias, harmonias e contraponto** — e no *Dewfall* entram progressivamente conforme o vale floresce (`0%` → `15%` → `45%+`).
- **Dentro de cada módulo, cada um dos 4 parâmetros musicais escolhe sua própria Subfórmula Matemática:**
  1. **Timbre** *(instrumento + variação de cor/brilho espectral)*
  2. **Altura** *(grave ↔ agudo · registro + caminho melódico ou harmônico: $\pi$, $\phi$, $e$, $\sqrt{2}$, Fibonacci mod N, Thue-Morse, Tônica/3ª/5ª)*
  3. **Duração** *(curto ↔ longo · fraseado rítmico e pausas: Beatty/Sturmian de $\phi$, Thue-Morse, Primos `7/11/13/19`, sustentado)*
  4. **Intensidade** *(fraco `pp` ↔ forte `ff` · respiração senoidal, acentos de $\phi$, Thue-Morse, Mapa Logístico suave)*

### 7.5 Interiores (Ocas Abertas vs. Casas com Bordinha Exterior) (**Decidido**)
- **Ocas pequenas e abrigos primitivos:** utilizam *roof cutaway* (oculta apenas as fatias do teto no próprio mapa principal), permitindo enxergar o clima lá fora em tempo real enquanto se abriga dentro.
- **Casas maiores, oficinas e cavernas d'água:** usam o sistema nativo de **Portais da `3Dish`** (`07c-maps.js`) abrindo um mapa interior dedicado, **cercado por uma bordinha viva de ~8–12 voxels do mundo exterior** espelhando o terreno vizinho, a hora do dia e o clima real (`chuva`, `tempestade de areia`, luz solar pelas janelas) enquanto a simulação `sim/` do vale segue rodando continuamente lá fora.

### 7.6 Chat por Proximidade (`Enter`), Gerador de Agentes, Mini-RAG & Cloud Run IA (**Decidido**)
- **Chat por proximidade:** apertar `Enter` (ou abrir o botão de chat no toque) e digitar conversa livremente; apenas NPCs dentro do raio de audição escutam e respondem em balões voxel sobre os personagens.
- **Gerador de Agentes (*NPC Persona Card*):** gera ficha compacta (~200 tokens) com nome, ofício, 2 traços, origem em 2 linhas, status relacional (`Boa Vontade` × `Malícia`) e guardrails rígidos (1–2 frases curtas em PT-BR sem quebrar a ambientação).
- **Mini-RAG do Estado do Mundo (anti-alucinação, `< 1 ms`):** o `sim/` publica fatos curtos e estruturados (`worldFacts`) com tags, posição `(x, y)` e timestamp (clima atual, eventos recentes de fogo/orvalho/fauna, memória pessoal com o jogador). A cada turno do chat, um recuperador leve (match lexical/keywords + proximidade espacial do NPC + recência) seleciona apenas os **Top 3–5 fatos relevantes** e injeta no prompt enxuto, instruindo o agente a admitir quando não sabe algo fora dos fatos.
- **Backends Plugáveis (`ChatBackend`):**
  1. **Cloud Run (Caminho A — Decidido):** CPU leve (`min-instances = 0`, escalando a zero) atuando como proxy seguro para **Gemini Flash-Lite** + **Mini-RAG (`worldFacts`, ~250 tokens)** + rate limit/quota por usuário (`< 400 ms`, português natural e ideal para **Mobile-First** sem pesar no aparelho).
  2. **Offline / Fallback durante queda de 4G:** respostas leves baseadas em templates + `worldFacts` do Mini-RAG ou aviso suave de "sem sinal" no chat mantendo o jogo `60 FPS` sem travar (mantendo a interface `ChatBackend` compatível com eventual backend local futuro).
- **Regra de Ouro (anti-exploit):** a IA nunca altera inventário, balança ou economia diretamente; no máximo propõe micro-ajustes limitados de afinidade (com *cooldown*) ou dispara gatilhos seguros (ex.: abrir a Esteira de Estadia).

---

## 8. Arquitetura Técnica (Engine 3Dish + Regras Puras)

### Contrato Engine (`3Dish`) vs. Jogo (`Dewfall`) para Dia/Noite & Clima (**Decidido**)
Para reutilizar atmosfera em qualquer jogo da engine sem misturar regras do Dewfall dentro do renderizador:
- **Na Engine (`3Dish` / `PixelArtSkill`) — palco visual e reação física agnóstica:**
  - Expõe controles contínuos (`setTimeOfDay(0..24)`, `setWeather({ rain, dewMist, sandstorm })`) para gradiente do céu (alvorecer/dia/crepúsculo/noite), *tint* ambiente, reforço automático de `firesByZ` à noite, chuva inclinada pelo `WindField` + *ripples* no `WaveBuffer` + resfriamento no `tempGrid`, poeira em `sandstorm` e névoa suave em `dewMist`.
- **No Jogo (`Dewfall` / `sim/`) — regras ecológicas e decisão do clima:**
  - Calcula o estado do vale (`% verde`, sombra, horário contínuo) e **comanda** `setTimeOfDay` / `setWeather`, além de aplicar evaporação solar ao meio-dia, condensação do orvalho matinal na sombra, recarga de cisternas, conversão `cinza + água → adubo` e descanso opcional em fogueiras.

### Front-End, Mobile-First & Backend Nível 2 (`play-dewfall`) (**Decidido**)
- **Mobile-First & PWA:** controles nativos para toque (toque no chão pra andar/cavar + joystick/botões `≥ 44px`), layout responsivo em retrato e paisagem (`safe-area-inset`), PWA instalável.
- **Frontend:** **Vite + Vanilla JS/TS modular** (zero React no loop `60 FPS` de Canvas 2D / Web Audio / `sim/` puro).
- **Backend Nível 2 — Firebase `play-dewfall` (`https://play-dewfall.web.app` · Blaze) — Online-First resiliente a queda de 4G:**
  - **Firebase Auth:** Login Anônimo (1 toque no mobile) + Google Sign-In (vincular save entre celular e PC).
  - **Cloud Firestore (Standard Edition):** fonte oficial da verdade (`users/{uid}/saves` para saves/eras, `remains/{id}` para Vestígios assíncronos da comunidade, `musicPresets/{id}`), gravando checkpoints (~2 min, descanso em fogueira ou troca de mapa) com fila nativa do SDK durante piscadas curtas de 4G (sem conflitos complexos de *merge offline*).
  - **Firebase Hosting:** PWA em HTTPS (`play-dewfall.web.app`).
  - **Cloud Run (`Caminho A`):** proxy da IA de diálogo (`Gemini Flash-Lite` + Mini-RAG + quota).
  - **Co-op Futuro (P2P Host):** modelo **Host** via WebRTC DataChannel usando Firestore apenas para *signaling* de sala (sem servidor de simulação 24/7).

### Separação Estrita de Camadas (**Decidido**)
1. **Camada de Regras Puras (`sim/` — JS puro sem DOM/Canvas):**
   - Estado em arrays tipados (`Float32Array` / `Uint8Array`) + RNG determinístico com seed (`Mulberry32` / hash), permitindo testes unitários rápidos em Node.js sem abrir browser.
   - Simula difusão hídrica, evaporação solar/eólica, secura, propagação de fogo advectada pelo vento, cinza/adubo, sucessão vegetal, microclima e condição de colapso/vestígios.
2. **Camada de Integração 3Dish (`game/` — Canvas 2D / Áudio / UI):**
   - Traduz o estado do grid puro para alterações de altura, material, vegetação, partículas de fumaça/brasas, áudio procedural (`Web Audio API`) e render *slice-by-slice*.
   - **Nota futura:** estrutura baseada em TypedArrays já prepara o terreno para eventual offload da simulação pesada e geração de terreno em **Web Worker** (`SharedArrayBuffer`) ou **WebAssembly**, mantendo exatamente o mesmo contrato visual HTML5 Canvas 2D.

### Decomposição em Módulos

| # | Módulo | Camada | Custo | Depende de | Escopo |
| --- | --- | --- | --- | --- | --- |
| 1 | Grid Hídrico, Secagem & Vento | Sim Pura | M | — | Valetas, umidade, evaporação por sol/vento, efeito quebra-vento |
| 2 | Fogo Advectado, Aceiros & Cinzas | Sim Pura | M | 1 | Umidade crítica → combustível seco → ignição/frente de fogo no vento → cinza/adubo |
| 3 | Clima Local & Ciclo Solar/Orvalho | Sim + Engine | M | 1 | Contrato `setTimeOfDay`/`setWeather`, orvalho na sombra, tempestade, chuva |
| 4 | Sucessão Vegetal & Cultivo Primitivo | Sim + 3Dish | M | 1, 2, 3 | Semente → broto → adulto/seco; escavação de valeta + plantio |
| 5 | Colapso Híbrido & Serialização de Vestígios | Sim + 3Dish | P | 1, 2, 3, 4 | Detecção de fontes vitais totais + salvamento/reconstrução de ruínas |
| 6 | Presets de Dificuldade (`Suave` / `Clássico` / `Severo`) | Sim + Dados | P | 1–5 | Parâmetros climáticos, vitalidade no Severo e catálogo por modo |
| 7 | Fauna Termômetro | Sim + 3Dish | M | 1, 4 | Sucessão: capim/aves → herbívoros/adubo → abelhas/flores → peixes/vagalumes |
| 8 | Música Procedural Matemática Modular | Áudio (Web Audio) | P | 3 | Maestro global (modo/escala/BPM) + módulos empilháveis (`0%` → `15%` → `45%+`) × 4 parâmetros (*Timbre*, *Altura*, *Duração*, *Intensidade*) com subfórmulas ($\pi$, $\phi$, $e$, $\sqrt{2}$, Fibonacci, Thue-Morse, Primos, Mapa Logístico) |
| 9 | Equipamentos Climáticos (5 slots) | 3Dish | P | 3, 6 | Integração `player.equips` com vento, calor e balde/enxada |
| 10 | Sistema de Estadia, Refugiados & Balança/Malícia *(Pós-VS)* | Sim + 3Dish | G | 4, 7 | Estadia 6 estágios, compra de terra, refugiados, escambo assimétrico (`Boa Vontade` × `Malícia`) |
| 11 | Interiores (Cutaway + Portal com Bordinha) | 3Dish + Sim | M | 3 | Teto transparente em ocas; mapas internos cercados por 8–12 voxels vivos do clima exterior |
| 12 | Chat por Proximidade, Mini-RAG & Cloud Run IA | UI + Back | M | 10 | Enter + raio de voz, Gerador de Agentes, Mini-RAG worldFacts e Cloud Run (Gemini Flash-Lite) + fallback sem sinal |

---

## 9. 1º Vertical Slice — `Vale Seco` (Modo Primitivo) (**Decidido**)

**Ordem escolhida:** **(A) Ecologia viva primeiro**, antes de construir moradores, caravanas e economia de banca.

### Objetivo de Validação (15–30 min jogáveis)
Provar no mapa **`1080×1080`** que a interação física entre **água, vento, seca, fogo, sombra e cinza** é intuitiva, tática e prazerosa sem precisar de combate nem tutoriais pesados.

### Escopo Mínimo da Cena
- **Mapa (`1080×1080`):** bacia cercada por paredões rochosos, solo predominante de areia seca/pedra e 1 olho d'água inicial.
- **Grid parametrizável do núcleo (`sim/`) (**Decidido**):** o mesmo núcleo puro opera com dimensão parametrizável — grids compactos de teste (`64×64` ou `80×80` células) no laboratório interativo rápido para calibragem visual veloz de água, vento, secagem, fogo, aceiros, cinza e colapso, escalando sem alterações de física para o mundo `1080×1080` na engine `3Dish`.
- **Kit inicial (Primitivo):** Balde/odre rústico, sementes resistentes, fogueira de chão, ferramentas de corte/plantio e a barra de 6 ferramentas (`💧 Água`, `🌱 Arbusto`, `🌲 Árvore`, `🪓 Cortar`, `🔥 Fogueira`, `🛖 Cabana`), sem ferramentas de escavação manual.
- **Loop verificável no Vertical Slice:**
  1. Posicionar arbustos e árvores (quebra-ventos) ao redor da bacia para conter o vento e proteger o solo;
  2. Gerenciar o Lençol Freático Vivo (`waterTableH`) e observar os poços naturais do leito enchendo conforme a umidade e a flora avançam;
  3. Observar áreas desprotegidas secando ao sol/vento e um foco de fogo correndo na direção do `WindField` (barrado por anéis de pedra na fogueira ou solo úmido), deixando cinza fertilizante;
  4. Criar bolsões sombreados onde cai **orvalho ao amanhecer** e o verde atinge o limiar para a chuva leve.
  5. Testar o **Colapso Ecológico** e a opção **"Recomeçar neste mesmo vale"** reabrindo sobre as próprias cabanas queimadas e vestígios.
- **Painel de Debug do Vertical Slice:** botões para alternar clima (`Seca / Vento Forte / Tempestade / Chuva`), acender faísca de teste, acelerar tempo (`×1 / ×5`) e inspecionar contadores (% umidade, % verde, biomassa inflamável e estado do ciclo hídrico).

---

## 10. Questões em Aberto

- [ ] **Calibragem numérica inicial:** taxa exata de evaporação por unidade de vento, tempo até capim virar combustível seco e raio de umidade de cada célula de canal.
- [ ] **Vínculo com a engine 3Dish (`PixelArtSkill`):** definir se o repo `Dewfall` consumirá os módulos `src/engine/` por cópia versionada, subtree/submodule git ou bundle buildado.
- [ ] **Esquema de serialização dos Vestígios:** definir quais camadas vão no snapshot de ruínas entre gerações (delta de altura `hmap`, materiais `cabana_queimada`/`cinza`/`tocos` e quanto de areia assoreada volta por cima na nova era).
- [ ] **Calibragem visual da Esteira, Balança & Micro-sinais de Malícia:** ajustar legibilidade dos micro-sinais de expressão no retrato voxel (olho brilhando, esfregar mãos, sobrancelha franzida), feedback tátil dos 3 gestos físicos (`✋`, `👁️`, `🤝`) e fluidez dos ícones de Estadia/Compra de Terra sobre a esteira sem poluir a tela.
- [ ] **Regras do Firestore & Quota da IA:** definir `firestore.rules` mínimas (`users/{uid}`, `remains` públicos só-leitura/criação validada) e limite diário de turnos por jogador no proxy Cloud Run.
