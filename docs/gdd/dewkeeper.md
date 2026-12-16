# GDD — DewKeeper

**Data:** 2026-12-05 · **Versão:** v2.21 (Dia de 20 h em 10 min, Lab 40×; pisoteio picada → trilha → caminho → estradinha, abandono por estágio; aura das árvores) · **Autoria:** Rafael

> **Estado do documento:** rascunho vivo. Decisões fechadas estão marcadas como **Decidido**; números iniciais e sugestões de design estão marcados como **Proposta** ou **[sugerido]**; pontos em aberto ficam listados em **Questões em aberto**.

---

## 1. Visão e Pilares

**Nome oficial:** **DewKeeper** (**Decidido**)

**DewKeeper** é um jogo lento e contemplativo de ecologia emergente e reconstrução em voxel 3D: o jogador começa sozinho em uma bacia seca e pedregosa de `1080×1080` unidades com um **Poço de Pedra** e um leito natural conectado ao lençol freático dinâmico (**Lençol Freático `waterTableH`**). Sem ferramentas de escavação manual (*cavar* ou *aterrar*), o leito natural em relevo 3Dish possui profundidades variadas (poços profundos e corredeiras) onde a água sobe e desce organicamente. Ao gerenciar sombra, quebra-ventos, flora, compostagem de cinzas e o ciclo hídrico, o vale muda seu próprio microclima — até despertar a **Nascente Norte**, cair o primeiro **orvalho ao amanhecer**, brotar vida silvestre e, aos poucos, surgirem caravanas e um vilarejo orgânico com moradores que executam rega e tarefas autônomas sem microgerenciamento.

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
- **Manhã / Alvorecer:** pico de condensação do **orvalho (*dewkeeper*)** em áreas úmidas protegidas por sombra e quebra-vento.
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
| **Clássico** | **Primitivo** *(Artesanal)* | Pedra lascada, vara, gravetos; cabanas de **barro, madeira e palha** (inflamáveis sem aceiro!), fogueira compacta, canais rústicos | **Colapso Ecológico ativo** | **Carro-chefe do 1º Vertical Slice** |
| **Severo** | **Pós-Apocalíptico** *(Sobrevivência)* | Solo castigado/árido, tempestades de areia e ondas de calor severas; **ruínas e sucata** reaproveitáveis (canos, cisternas quebradas, filtros de orvalho) | **Híbrido:** Colapso Ecológico **+** Vitalidade do Viajante | Endgame tático e reabilitação hostil |

---

## 5. Mecânica Termohídrica Central: Água, Vento, Secagem, Flora & Redes Conectadas (**Decidido**)

**Status da implementação:** modelo arquitetural **Decidido**; constantes numéricas marcadas como **Proposta** para calibragem no Vertical Slice.

### 5.1 Relevo 3Dish Sagrado, Barra de Ferramentas & Lençol Freático Vivo (Decidido)
1. **Relevo 3Dish Sagrado (Sem Cavar / Sem Aterrar):** As ferramentas manuais de escavação `Cavar` (`dig`) e `Aterrar` (`fill`) são totalmente removidas da barra/HUD. O canyon esculpido no renderizador 3Dish possui leito natural pré-moldado com profundidades variadas (4 poços profundos naturais + corredeiras e trechos rasos intermediários conectados de ponta a ponta). O jogador molda e recupera o vale exclusivamente pela ecologia (flora, sombra, cobertura viva e controle de umidade), sem esburacar o terreno.
2. **Barra de Ferramentas Fixa & Novas Construções da Demo (v0.5):** 
    - `💧 Água` (balde para regar ou coletar)
    - `🌱 Arbusto` (quebra-vento baixo e colheita)
    - `🌲 Árvore` (quebra-vento alto, sombra profunda e recarga)
    - `🪓 Cortar` (derrubada de árvores, gerando tora coletável e toco)
    - `🔥 Fogueira` / **Fogueira Compacta** (`≤ 1 tile`: aquece mudas contra geada num raio de `3.5` tiles, gera cinzas férteis `-2 → -1`, risco de faísca sem anel de pedras)
    - `🛖 Cabana` / **Cabana Rústica** (barro/madeira/palha, substituindo construções modernas; trava `R_solo >= 0` em raio de `3` tiles, quebra-vento/abrigo base).
    - *Nota:* A grama brota espontaneamente (`FLORA.GRASS`) em solo úmido/fértil sem botão próprio na barra.
3. **Índice de Retenção de Água do Solo (`R_solo`) (`**Decidido**`):**
    - `-2`: Areia / Deserto (drena instantaneamente, não propaga umidade).
    - `-1`: Cinzas (solo enriquecido ou cinzas recentes).
    - `0`: Grama rala.
    - `+1`: Grama média.
    - `+2`: Grama alta (`+3` se adjacente diretamente à água).
4. **Rega de 1 Tile (`3` de água) com Dispersão por Solo (`**Decidido**`):**
    - Clicar com `💧 Água` despeja exatamente `3` unidades de água em 1 único tile.
    - A umidade dispersa para os tiles vizinhos de forma proporcional ao `R_solo` ao redor (areia nua `-2` bloqueia a propagação; grama `0..+2` conduz umidade lateralmente).
5. **Lençol Freático Vivo (`aquiferHp 0–100 → waterTableH`):** O nível real da água subterrânea sobe e desce organicamente ao longo do leito de profundidade variada (Baixo `< 25%`, Médio `25–55%`, Alto `55–80%+`).

### 5.2 Estágios, Puxada, Timidez das Copas (6/4) & Redes Conectadas (`GROVE_STABILITY_TARGET = 15`) (`**Decidido**`)
- **Parâmetro de estabilidade do bosque:** `GROVE_STABILITY_TARGET = 15` (parametrizado para escalar no jogo completo).
- **Arbusto (`FLORA.BUSH`):**
  - Estágios: `Broto` → `Arbusto Adulto` (raio de rede **`3.5` tiles**, raio de não-propagação natural **`2.5` tiles**, permitindo sub-bosque ralo mas impedindo aglomeração excessiva) → `Arbusto Seco` (`DRY_BUSH`, mantém barreira de vento de `1` tile, cortável, inflamável).
  - **Ciclo de Vida Finito dos Arbustos:** arbustos adultos possuem vida natural finita (`BUSH_LIFESPAN`). Ao final do ciclo, se saudáveis, geram **1 muda sucessora** dentro do alcance válido e morrem virando `DRY_BUSH`, garantindo rotatividade natural e evitando tapete estático.
- **Árvore (`FLORA.TREE`):**
  - Estágios: `Broto` (barreira baixa) → `Crescendo` (raio de rede **`3.5` tiles**, puxa umidade próxima, peso `3`) → `Grande / Adulta` (raio de rede **`6` tiles**, raio de não-propagação natural **`4` tiles** — permitindo grama e arbustos abaixo dela, mas bloqueando paredão maciço de árvores; o plantio manual pelo jogador continua totalmente livre).
- **Competição por Luz (Borda vs Miolo da Floresta):**
  - Árvore adulta com `>= 3` árvores vizinhas vivas dentro de seu raio (`6` tiles) entra em sombra no miolo e para de dispersar sementes; apenas árvores da **borda da floresta** continuam avançando ativamente.
- **Preservação de Trilhas e Clareiras (`pathMask`):**
  - A dispersão natural de **árvores e arbustos** não brota sobre trilhas marcadas (`pathMask`), nem a `<= 4` tiles de Cabanas, nem a `<= 7` tiles do Poço de Pedra (v2.11: raios dobrados). A **grama baixa** continua brotando nesses afastamentos. O jogador só não planta a `<= 3,5` tiles do poço.
- **Dinâmica de Consumo vs Puxada:** Uma árvore sozinha consome mais água do que puxa na seca (exigindo rega ativa do jogador). No entanto, um grupo conectado de flora com peso total acumulado `>= 15` (ex.: `3 árvores` = 15 ou `1 árvore + 5 arbustos` = 15) estabiliza o ecossistema local, reduzindo a evaporação drástica e resistindo muito melhor à seca.
- **Regra de Madeira v0.5.1/v0.5.2 (`**Decidido**`):** Apenas árvores totalmente adultas (`stage >= 2`) e secas (`DRY_TREE`) rendem madeira ao cortar (`wood_log`); brotos, árvores em fase 2 e arbustos não rendem madeira ao cortar.
- **Morte em 2 etapas na seca:**
  1. 1ª seca severa mata a copa da árvore e deixa uma muda/rebrotamento (`regrown`).
  2. 2ª seca consecutiva transforma em `Árvore Seca` (`DRY_TREE`, barreira de vento de `1` tile, cortável e inflamável).

### 5.3 Hidratação (`plantHp`), Transbordo (Overflow) & Frutos (`**Decidido**`)
- **Hidratação da planta (`plantHp`):**
  - Acima de `100%`: 🌸 **Floresce**.
  - Acima de `132%`: 🍒 **Frutifica** (permite colheita ativa de frutos ao clicar).
  - `>= 160%`: 🌱 **Dispersa muda pelo vento** (`2–5` tiles a favor do vento, capturada e contida por barreiras secas ou vivas!).

### 5.4 Troncos Caídos Coletáveis (`wood_log`) & Coleta Garantida no Rio (`**Decidido**`)
- Troncos gerados ao cortar árvores adultas/secas (`stage >= 2` ou `DRY_TREE`) ou surgidos naturalmente:
- **Ímã Amplo & Coleta:** Ímã de alcance amplo ao redor do personagem para recolhimento e coleta manual ao clicar com `🪓 Cortar` (`+1 🪵` para o inventário de crafting).
- **Recolhimento Automático Fluvial:** Caso um tronco caia ou boie no rio para fora do alcance caminhável, ocorre o recolhimento automático para o armazém/inventário, garantindo que troncos nunca fiquem acumulados ou inacessíveis no leito.

### 5.5 Chuva Esponja Hidrofóbica & Bacias de Infiltração (Decidido)
- Chuva sobre areia morta não alaga nem recarrega o aquífero devido à hidrofobia. Chuva sobre solo vivo, raízes, sombra ou cinzas infiltra profundamente e regenera o `aquiferHp`.

### 5.6 Fogo, Fogueira Compacta, Aceiros & Cinzas (Decidido)
- **Fogueira Compacta (`≤ 1 tile`):** aquece mudas/plantas jovens contra o **Frio Noturno / Geada** num raio de `3.5` tiles e gera cinzas férteis (`-2 → -1`), mantendo o risco de faísca se sem anel de pedras protetor.
- **Propagação pelo Vento:** chamas correm a favor do `WindField`.
- **Cinzas → Adubo:** vegetação queimada vira cinza; ao receber água (canal, orvalho ou chuva), converte-se em solo enriquecido de alta fertilidade.

---

## 6. Colapso Poético Híbrido & Vestígios (*Remains*) (**Decidido**)

### Regra Híbrida por Dificuldade
- **Modo Suave (Medieval):** sem game over.
- **Modo Clássico (Primitivo) — Colapso Ecológico:** ocorre quando se perdem simultaneamente todas as fontes hídricas ativas **e** toda a cobertura vegetal/banco de sementes.
- **Modo Severo (Pós-Apocalíptico) — Híbrido:** Colapso Ecológico + barra de Vitalidade do Viajante.

### Recomeçar sobre os Próprios Vestígios
- Na tela de colapso (*"A natureza venceu"*), o jogador pode reiniciar décadas depois serializando os restos (cabanas parciais, fogueiras, tocos, troncos e valetas) como **ruínas voxel reais** no terreno.

---

## 7. Sistemas de Jogo Complementares

### 7.1 Sucessão Vegetal & Fauna Termômetro (**Decidido**)
- Estágios: Areia → Úmida → Fértil/Cinza → Gramado.
- Fauna por estado do bioma: poça+capim (besouros/aves) → gramado+sombra (coelhos) → solo fértil+flores (abelhas) → lago fundo+árvores (peixes/vagalumes).

### 7.2 Equipamentos Climáticos (5 slots) (**Proposta**)
- `outfit`, `headgear`, `back`, `rhand`, `lhand` com bônus contra vento, calor e eficiência de ferramentas.

### 7.3 Caravanas, Escambo Assimétrico, Estadia & Refugiados (*Pós-VS*) (**Decidido**)
- Caravanas especializadas com animais de carga, balança de escambo de eixo duplo (`Boa Vontade` × `Malícia`), esteira física no chão com 3 gestos (`✋`, `👁️`, `🤝`), leitura de micro-expressões em tempo real, sistema progressivo de estadia em 6 estágios, rega autônoma por moradores, compra de terra e refugiados climáticos acolhíveis.

### 7.4 Arquitetura Musical Modular (Maestro + 4 Parâmetros) (**Decidido**)
- Web Audio API pura, modulada por escala global e 4 parâmetros musicais (*Timbre*, *Altura*, *Duração*, *Intensidade*) usando subfórmulas matemáticas ($\pi$, $\phi$, Fibonacci, Thue-Morse, Primos).

### 7.5 Interiores (Ocas vs. Casas com Bordinha) (**Decidido**)
- Ocas abertas com teto transparente; casas maiores com portais 3Dish e bordinha viva de 8–12 voxels espelhando o clima exterior.

### 7.6 Chat por Proximidade, Mini-RAG & Cloud Run IA (**Decidido**)
- Tecla `Enter`, gerador de agentes, Mini-RAG de fatos do mundo (`worldFacts`, `< 1 ms`) e proxy Cloud Run com Gemini Flash-Lite + fallback offline sem sinal.

### 7.7 Ciclo Maior: Curar → Cultivar → Povoar (**Decidido**)

Curar a seca não é o fim do jogo: é o que torna possível plantar comida, e a comida é o que permite receber gente.

1. **Curar:** a flora ambiental muda o microclima (água, vento, sombra, solo).
2. **Cultivar:** roças só prosperam dentro do microclima que a flora criou.
3. **Povoar:** a comida sustenta moradores, que trabalham sozinhos pelos seus ofícios.

Cada fase pressiona a anterior: mais roça consome mais umidade, mais gente corta mais madeira. Se o vale for explorado além do que aguenta, a seca volta.

### 7.8 Flora Ambiental × Cultivo: Dois Sistemas Separados (**Decidido**)

A flora ambiental (o "selvagem") e o cultivo (roças, canteiros) são sistemas distintos, ligados por um único ponto: o cultivo **lê** os campos de microclima que a flora produz.

| | **Flora ambiental** | **Cultivo** |
| --- | --- | --- |
| Papel | Muda o microclima | Produz comida e fibra |
| Comportamento | Se espalha sozinha, forma redes (§5.2), compete, morre e rebrota | Fica onde foi plantado, não se espalha nem forma rede |
| Ritmo | Lento e emergente: o jogador **influencia** | Ciclo curto: planta, rega, colhe, replanta |
| Comida | Só coleta silvestre pequena (frutos, castanhas), como bônus | Fonte principal de comida da vila |

### 7.9 Flora Ambiental por Função (**Decidido**: as 4 espécies; números **Proposta**, em calibração)

A flora ambiental perde a função "comida" e fica com quatro funções, cada espécie com uma troca clara. Só a pioneira pega em areia nua; as demais exigem solo úmido ou fértil, o que obriga a sequenciar o plantio.

| Função | Espécie [sugerido] | Ganha | Paga |
| --- | --- | --- | --- |
| **Pioneira** | Algaroba / acácia | Pega em areia (`R_solo = -2`), fixa fertilidade no entorno | Pouca sombra, espinhos, pouca madeira |
| **Água** | Salgueiro | Puxada de raiz alta, sobe o lençol local, recarrega o aquífero | Sede alta; só vinga perto de água |
| **Vento** | Cipreste | Barreira de vento e areia mais forte e longa | Resina: muito inflamável |
| **Madeira** | Aroeira | Madeira dura, alto rendimento; rebrota do toco se cortada adulta (talhadia) | Crescimento muito lento |

**Como ficou no laboratório (implementado; números Proposta):**

| Espécie | O que a torna diferente | Colheita (corte adulto) |
| --- | --- | --- |
| **Algaroba** | Planta com umidade ≥ 0,07 (as outras pedem 0,15); a raiz não sofre com solo pobre; broto com metade da sede (sobrevive ~2,7× mais sozinho); folhiço aduba ~2× e até fertilidade 0,5; sombra fraca; **cresce mais devagar** que a comum quando bem regada (v2.11: aguenta mais, demora mais) | 1 🪵 + 2 sementes |
| **Salgueiro** | Só planta com água aberta a até **3 tiles**; puxa e bebe muito; recarrega o aquífero ~2,5× a árvore comum; cresce ~50% mais rápido; conta como "beira d'água" até 2,5 tiles | 2 🪵 + 1 semente |
| **Cipreste** | Quebra-vento de alcance 7 (a comum: 5); copa estreita, espaçamento mínimo **3** (dá para plantar em fila); **resina**: vivo, pega fogo quando o solo seca (umidade < 0,25) | 2 🪵 + 1 semente (v2.11: era 3, competia com a Aroeira) |
| **Aroeira** | Cresce na metade da velocidade; 210 de vida; toco rebrota ~2,7× mais rápido e mais forte (talhadia) | 5 🪵 + 1 semente |

**Sementes (Decidido para o laboratório):** cada espécie tem o seu estoque. O vale começa com **3 de cada** espécie nova; colher fruto dá **2 sementes da mesma espécie**, e cortar a adulta dá as sementes da tabela acima. Arbusto e árvore comum continuam dividindo as sementes comuns (`🌱`). A chegada por pássaros e caravanas fica para quando houver fauna (ver Questões em aberto).

**Ferramenta Plantar (Decidido, implementado):** os botões `🌱 Arbusto` e `🌲 Árvore` viraram uma ferramenta única, **Plantar** (tecla `2`). Ao tocar nela, abre uma gaveta com as sementes e a quantidade de cada uma; escolher uma espécie fecha a gaveta. O plantio só acontece até **2 tiles** do personagem (um anel tracejado mostra o alcance); tocando mais longe, o personagem **anda até ficar ao alcance** e então planta. Um lugar onde a semente não pega é recusado antes de andar. O teclado cancela a caminhada; se o caminho estiver bloqueado, aparece "Não consigo chegar até lá". O andar por clique é da engine (`walkPlayerTo`, com busca de caminho), então serve para outras ferramentas no futuro.

Arbustos [sugerido]: **guandu** (adubo verde, fertilidade), **vetiver** (infiltração da chuva, fibra), **baga** (coleta silvestre).

Técnico (**implementado**): `world.species` guarda a espécie de cada planta, e a tabela de parâmetros fica em `src/sim/flora.js`: as duas espécies originais (`arbusto`, `arvore`, com os números de sempre) e as quatro novas. O estoque de sementes por espécie fica em `world.seedBank`. Os modelos voxel saem do gerador de árvores do Studio (`npm run assets:bake`), uma versão adulta e uma com fruto por espécie; broto e jovem são a adulta em escala menor.

### 7.10 Cultivo & Roças (**Proposta**)

- **O que a roça lê do mundo:** umidade, vento seco, sombra, fertilidade, geada e polinizadores (abelhas, §7.1).
- **O que a roça escreve no mundo:** consome umidade e gasta fertilidade. Nada mais.
- **A proteção vem da flora:** a roça murcha no vento seco se não houver quebra-vento próximo; geada mata a muda se não houver fogueira ou cobertura.
- **Poucas culturas no início [sugerido]**, cada uma com uma exigência diferente:
  - **Mandioca:** aguenta seca, rende pouco.
  - **Milho / feijão:** rende bem, pede água e solo fértil.
  - **Abóbora:** rende muito, mas só frutifica com abelhas por perto.
- **Fibra [sugerido]:** algodão ou sisal para cordas, cestos e escambo.
- Técnico: módulo próprio `sim/crops.js`, separado do núcleo ecológico.

### 7.11 Comida, Capacidade da Vila & Moradores com Ofícios

**Fome (Decidido):**

- O jogador **não morre de fome** (em nenhum modo exceto a Vitalidade do Viajante do Severo, §6).
- A comida serve para **manter mais gente na vila**: ela define a capacidade da vila.

**Capacidade da vila (Proposta):** a população é limitada pelo recurso mais escasso: `capacidade = min(comida, abrigo, água)`. Quando falta, ninguém morre: moradores insatisfeitos **vão embora** (por exemplo, com a próxima caravana), coerente com o pilar de relógio sem punição.

**Moradores com ofícios (Decidido):** os moradores comem a comida da vila e têm liberdade para construir as próprias coisas conforme o ofício. O jogador prepara o vale; não dá ordens diretas.

- **Lenhador:** planta, rega e cuida das árvores, e corta as secas para madeira.
- **Cultivador:** abre e mantém a própria roça.

**Detalhes dos ofícios (Proposta):**

- Cada morador chega com um ofício. O vale atrai quem ele consegue sustentar: um cultivador só aparece se houver solo fértil e úmido livre; um lenhador, se houver bosque.
- Moradores escolhem onde construir lendo os mesmos campos de microclima que o jogador vê.
- Ofícios futuros [sugerido]: **aguadeiro** (rega e cisterna), **oleiro** (potes, cisterna de barro), **apicultor** (abelhas).

---

### 7.12 Decisões de 2026-12-05 (v2.11, a implementar)

**Ritmo do jogo (Decidido):** a base é o ritmo **do jogo**, bem mais lento que o laboratório: árvore rápida leva ~3–4 dias de jogo para crescer, arbusto ~2. Os tempos de cada espécie ficam em **dias de jogo** (crescer, viver, frutos na vida). O **Lab** só multiplica a velocidade da ecologia (sede, chuva, seca, aquífero e crescimento juntos). A duração do dia **não muda** (o ciclo de luz continua igual, para testar com conforto). Você e o balde seguem em tempo real.

**Vida e frutos (Decidido, substituído em v2.13 pelo intervalo de frutos abaixo):** cada árvore dá **1 a 4 frutos na vida inteira** (sorteado por árvore dentro da faixa da espécie). Cada fruto vira semente para o jogador **ou** cai e vira muda. Colher conta. Árvores **morrem de velhice**: secam em pé (lenha, inflamável), apodrecem, adubam e abrem clareira. Vive muito, solta pouco; vive pouco, solta muito (proposta: arbusto ~2 dias, salgueiro ~6, algaroba ~8, comum ~12, cipreste ~15, aroeira ~25, no ritmo Lab de hoje; converter para o ritmo do jogo).

**Biomas pelos pincéis do Studio (Decidido):** os biomas são os pincéis do Studio (Floresta, Campina, Matagal, Pedregal, Praia; talvez **Mata ciliar** novo para o salgueiro). Cada pedaço do vale tem um **bioma de destino**: seco, é deserto; ao se recuperar, ganha o chão, a cobertura e as plantas do seu bioma. O bioma decide **quem nasce sozinho** (o jogador planta qualquer coisa em qualquer lugar). O entorno do poço é **Campina** (sem árvore nascendo sozinha; espaço para a vila). O uso muda o bioma (pisoteio e corte viram Campina; abandono volta a Floresta). As 6 espécies entram como plantas do Studio, para o mapa real poder ser desenhado lá. Em aberto: bioma de destino gerado ("Gerar por zonas") ou desenhado à mão.

**Simulação (Decidido):** ecologia **1× por segundo** num processo separado (Web Worker); fogo e água ~4×/s; ações do jogador aparecem na hora. Necessário antes do mapa 1080 (270×270 tiles na escala atual; a engine já desenha 1080).

**Pisoteio e ruas (Decidido):** cada tile pisado (jogador e moradores) acumula marcas: **trilha** → **caminho** mais largo e arrumado → **rua de pedra** (feita pelo **pedreiro**). Sem uso, o mato retoma. Ferramenta **Caminhos**: **sugerir** (estacas; a busca de caminho prefere) e **proibir** (cordão; todos desviam). Ela só orienta: quem cria e apaga a rua é o pisoteio.

**Casas dos moradores (Decidido):** constroem a partir da borda da praça do poço, num anel que cresce com a vila; escolhem o lugar por sombra, água, trabalho e trilhas, evitando derrubar árvore adulta. Quintal de 4 tiles sem árvore nascendo sozinha.

**Primeira leva de moradores (Decidido):** Lenhador (corta velhas e secas, replanta, limpa quintais e ruas), Cultivador (roça), Aguadeiro (rega e canais), Viveirista (colhe frutos, viveiro de mudas: a fonte de sementes). Depois: Pedreiro (ruas de pedra), Apicultor, Pastor.

**Etapa 1 implementada (v2.12):** botão **⏱️ Jogo / Lab 12×** no HUD (o Vale Seco começa no Lab; saves antigos voltam no Lab). No Jogo, água, solo, plantas e aquífero andam 12× mais devagar; dia, clima, vento e fogo não mudam. Medido no Jogo: arbusto adulto em ~2 dias, salgueiro ~3,5, comum ~5,5, aroeira ~10. Vida adulta em dias de jogo: arbusto 28, salgueiro 72, algaroba 96, comum 144, cipreste 180, aroeira 300. Frutos na vida: arbusto 1–2, salgueiro 2–4, algaroba 3–4, comum 1–3, cipreste e aroeira 1–2. **1 fruto = 1 semente**; o corte só paga semente com os frutos que restam; a semente dormente da planta que apodrece também gasta um fruto. Resultado no Lab: a floresta ainda toma o vale (cada árvore deixa até 4 filhas, então o limite é o espaço); quem segura é a etapa 2 (biomas).

**Frutos por intervalo (Decidido, implementado v2.13):** em vez de um total na vida, a planta adulta dá **1 fruto a cada X dias enquanto viver**, se estiver bem (vida ≥ 60%). Intervalo em dias de jogo: arbusto 7, salgueiro 10, algaroba 12, comum 24, cipreste 36, aroeira 60. O ciclo: flor aos 85% do intervalo, fruto maduro aos 100%, cai aos 125%. Colher o fruto maduro dá **+1 semente** e reinicia o ciclo; o fruto que cai vira semente dormente (só nas árvores da borda do bosque). Cortar não dá semente (a ferramenta colhe o fruto antes).

**Semente dormente (Decidido, implementado v2.13):** espera no chão **sem prazo**, mesmo na seca, no chão nu ou sob a grama. Brota quando o solo passa de 32% de umidade, depois de no mínimo 1 dia, se o bioma aceita a espécie. Só se perde quando a muda seca. A planta adulta que morre (seca ou velhice) deixa uma semente ao apodrecer, se o bioma aceita e há espaço. Velhice: a planta seca em pé ao fim da vida adulta, sem sucessora automática.

**Biomas de destino (Implementado v2.13):** gerados pela semente do mapa (o "Gerar por zonas"): rocha → **Pedregal**; beira do leito e da nascente → **Mata ciliar**; até 8 tiles do poço → **Campina**; o resto em manchas de **Floresta**, **Matagal** e **Campina** (≈ 30% floresta, 25% ciliar, 20% matagal, 20% campina). Quem nasce sozinho: Floresta (comum, aroeira, cipreste, arbusto), Matagal (arbusto, algaroba), Pedregal (algaroba), Mata ciliar (salgueiro, arbusto), Campina e Praia ninguém. O tile verde ganha a cobertura do bioma (chão de floresta, flores, capim, seixos). O nome do bioma aparece no mouse (🌿 = a espécie escolhida nasce sozinha ali). O bioma não é salvo: é refeito ao carregar. Ainda não feito: o uso mudar o bioma (pisoteio vira Campina).

**Resultado no Lab (v2.13):** bosque de 10 plantas (cada espécie no seu bioma) regado 3 dias e abandonado, mapa 64×64, 3 sementes de mapa: depois de 30 dias de Lab (≈ 360 dias de jogo) ficam **9–12 árvores** (sem explosão; as velhas morrem e as sementes repõem) e **150–200 arbustos** espalhados pela Floresta, Matagal e Mata ciliar, verde 92–94%. Nenhuma árvore na Campina do poço. Correção feita no caminho: a semente dormente não brotava sob a grama, e o vale verde ficava sem árvores.

**Tempestade de areia condicionada (Decidido, implementado v2.14):** a areia é coisa do começo. Ela depende da **segurança do ambiente**: verde e água do vale (15% conta como seguro) mais as plantas lenhosas que já se firmaram (árvore adulta 1, jovem 0,5; arbusto adulto 0,5, jovem 0,25; muda não conta), contra um alvo de 1 planta a cada 250 tiles do vale (mínimo 6). Com risco 100% a tarde tem tempestade com frequência; o risco cai com a segurança, a tempestade fica mais rara e mais fraca, e abaixo de 25% de risco **some**. O vale **lembra** 85% da maior segurança que já teve (salvo no save), então uma seca ou um incêndio não trazem a areia de volta a um vale que já se firmou. O risco aparece passando o mouse no clima do HUD. Medido no Jogo, com 2 plantas regadas: risco 75% no dia 1, 42% no dia 12 (tempestade em 18% → 10% do dia).

**Ordem (Decidido):** 1. vida e frutos + tempos em dias + Lab como multiplicador · 2. biomas pelos pincéis · 3. mapa 1080 com a ecologia num processo separado · 4. pisoteio e ferramenta Caminhos · 5. moradores. Saves (IndexedDB) ficam para depois.

**Ajustes do laboratório já aplicados (v2.11):** afastamento natural dobrado (poço 7, cabana 4; grama baixa brota; o jogador só não planta a ≤ 3,5 do poço), Algaroba cresce mais devagar (0.0058), Cipreste dá 2 de madeira, a árvore comum florida usa um pinheiro florido (antes virava cerejeira). Medido: nenhuma árvore se firma sozinha no deserto; num mapa tomado por floresta sobram 1–44 tiles para o salgueiro (o bioma resolve).

### 7.13 Simulação localizada (v2.15, implementado)

**Decidido:** o deserto é estável. Muda onde o jogador mexe (o poço e o entorno), espalha na vizinhança, e longe continua deserto parado. Um cantinho regado **não** faz o mapa todo florescer.

- **Regiões de 16×16 tiles** (mapa 64 → 4×4; mapa 270 → 17×17).
- **Lençol freático por região:** recarrega com as plantas, o solo-esponja, o clima e os canais da própria região; passa um pouco de água por baixo da terra para as vizinhas (0,4% da diferença por segundo de ecologia). O balde e o "Poço %" do HUD usam o lençol da região do poço. A nascente desperta pelo lençol da região **dela** (≥ 75).
- **Clima por região:** chuva, orvalho e areia dependem do verde da região e das 8 vizinhas (peso 0,5). A tempestade de areia e a memória de segurança também são por região. O HUD e o céu mostram o clima da região onde o jogador está.
- **Deserto estável dorme:** região sem água, planta, fogo, cinza, umidade ou estrutura não é simulada; acorda quando algo chega.
- **Medido (mapa 128, 12 plantas regadas 4 dias perto do poço, Lab):** no dia 10, lençol 100 nas 4 regiões do poço, 40–90 no anel em volta, 10 (basal) no resto; 28 de 64 regiões acordadas; ~1,6 ms por passo. A nascente (outra região) não despertou: para isso é preciso esverdear perto dela.
- **Desempenho (v0.6.6):** todos os laços, o vento, a sombra/abrigo, o fogo e a contagem de estatísticas andam só pelas regiões acordadas (e o anel de vizinhas onde precisa). A simulação dá **4 passos por segundo** (passo fixo de 0,25 s, o mesmo dos testes), não um por quadro. Medido: mapa 270 (o 1080 da engine) no começo **1,2 ms por passo** (antes 10 ms); mapa 128 com o oásis do teste, ~1,2 ms. Por segundo: ~5 ms no 270, contra ~600 ms se fosse 60×/s sem regiões.
- **Mapão (v0.7.0):** o jogo abre no mapa **1080×1080** da engine (simulação em 270×270 tiles); `?grid=256` abre o vale pequeno. O desenho do vale (cristas, dunas, leito, borda da ilha) cresce com o mundo; poço e nascente mantêm o tamanho em tiles. A ponte só compara o mapa depois de um passo da simulação (e só nas regiões acordadas) ou de uma ferramenta. O save compacta os arrays (4,4 M → 0,8 M caracteres no mapão). Medido no Chrome sem GPU: carrega em ~4 s, ~48 quadros/s (o vale pequeno: 60); o que pesa é o desenho da engine, não a simulação.
- **Água concentrada e grama baixa (v0.7.2):** a umidade que passa para a vizinha agora sai de quem doa (60% do que a vizinha ganha; antes 25%, e a umidade se multiplicava ao se espalhar). Um ponto regado 2 dias: ~65 tiles úmidos em vez de ~215, e a área para de crescer quando se para de regar; bosques abandonados continuam se sustentando (8–13 árvores em ~1 ano de jogo). O chão verde é sobretudo o tile pintado de verde; grama baixa em ~18% e tufos/flores do bioma em ~6% (só grama crescida); tufos 3D raros.
- **Próximos no mapão:** o vale escalado é o mesmo desenho, só maior: falta conteúdo para o espaço novo (mais cristas, oásis antigos, ruínas), de preferência desenhado no Studio. Processo separado (Web Worker) só se precisar.

### 7.14 Pisoteio e Calçada (v0.7.6, implementado para o jogador)

- **Marcas & Parâmetros (`src/sim/trample.js`):** entrar num tile soma `PASS = 1` marca (teto `MAX = 120`, assim rotas muito usadas acumulam crédito e aguentam mais tempo sem uso). A cada passagem, a grama pisada perde `GRASS_LOSS = 0.2` de vigor e soma derrame nos 4 vizinhos ortogonais (`SPILL_PATH = 0.25`, `SPILL_ROAD = 0.5`). *(Ajuste planejado no Bloco B: reduzir `GRASS_LOSS` para `0.04–0.05`, acelerar `2×` a recuperação de `Picada` em solo úmido/fértil, adicionar bônus de velocidade em estradas de `+15% / +25% / +35%` e busca de caminho A\*.)*
- **Estágios (`WEAR_STAGE`):** **picada** (`PICADA_AT = 3`: mato amassado, sem tufo; ainda permite nascimento natural) → **trilha** (`TRAIL_AT = 8`: faixa estreita de terra; `isTrodden = true`, nada nasce sozinho) → **caminho** (`PATH_AT = 30`: tile todo coberto; marcas vazam `0.25` aos vizinhos) → **estradinha** (`ROAD_AT = 80`: tile todo + vazamento `0.5` aos vizinhos, alargando a rota para ~2 tiles) → **calçada** (`PAVED = 5`, `1 🪨` na aba *Estrada*: piso de pedra permanente em `world.paved`, nunca decai, mantém `isTrodden = true`, bloqueia brotos e pode ser desfeita com `🔨 Desfazer` devolvendo `+1 🪨`).
- **A estradinha nasce só do uso:** é o topo do "caminho do desejo". Sozinho, o jogador a faz na rota de todo dia (cabana ↔ poço) depois de vários dias; com os moradores, as rotas da vila viram estradinha; a **carroça** (futuro) marca 3 por passada.
- **Abandono (Decidido):** criar custa passadas, desfazer custa tempo, e mais quanto mais desenvolvido. Conta no **relógio do dia** (pisar é coisa de gente). Depois de **`GRACE_HOURS = 10` h** de jogo sem ninguém pisar, cada marca some segundo `HOURS_PER_MARK = [1, 1, 2, 4, 7]` h (nada `1 h`, picada `1 h`, trilha `2 h`, caminho `4 h`, estradinha `7 h`). Do zero: trilha ~16 h, caminho ~5 dias, estradinha ~20 dias. **Calçada (`PAVED = 5`):** permanente (0 decaimento até ser desmontada).
- **O que destrói (Proposta):** tempestade de areia cobre a terra batida nas regiões inseguras; enchente apaga trilha e caminho; o jogador desfaz estruturas/calçada com **`🔨 Desfazer` (`dismantle`)**.
- **Nome no chão:** passar o mouse mostra Picada, Trilha, Caminho, Estradinha, Calçada ou estágio de Ponte (`Vau`, `Pinguela`, `Ponte de Madeira`, `Ponte Reforçada`, `Ponte de Pedra`).
- **Pontes pelo Desejo (*Desire Bridges*):** pisoteio em leito de rio ou vala (`water > 0,05` ou desnível entre margens) evolui organicamente em `Vau (5)` → `Pinguela (18)` → `Ponte de Madeira (45)` → `Ponte Reforçada (90)` → `Ponte de Pedra` (pemanente com `Calçada 1 🪨` no leito, ou iniciada com `Pinguela 1 🪵`). **Decaimento em 2× do caminho:** folga de `20 h` e `HOURS_PER_MARK = [2, 2, 4, 8, 14]` h/marca (`Vau`/`Pinguela` também sofrem desgaste em cheia forte `water > 0,55`).
- **Ainda não feito:** moradores pisando, carroça, bônus de movimento em estradas/calçada, ferramenta Caminhos (hoje marcada como `em breve` na aba Estrada) e pisoteio mudar o bioma para Campina.
- **Caminhos sugeridos são aproximados (Decidido):** a ferramenta Caminhos não traça linhas retas. As estacas marcam uma **faixa larga** (~3 tiles) que a busca de caminho (A\* no Bloco B) prefere, mas cada tile tem um pequeno custo de ruído, então os moradores andam "mais ou menos por ali". O caminho de verdade é o que o pisoteio desenha: curvo, contornando pedras e árvores, e um pouco diferente a cada vez. Entre duas estacas a guia é uma curva suave, não uma reta.

### 7.15 Lenha, Machado e Construir (v2.19, implementado)

- **Tora × lenha:** a **tora** (🪵) é para construir e só vem de derrubar árvore adulta. A **lenha** (🔥) é o combustível do dia a dia.
- **De onde vem a lenha sem matar:** **podar** árvore adulta (+1; o próximo fruto demora mais e ela só pode ser podada de novo depois de 2 dias de ecologia); **gravetos** do chão debaixo de árvores adultas (+1; o chão perde 0,12 de fertilidade, e acaba); árvore seca (+2), arbusto seco (+1), toco (+1). Derrubar dá também os galhos (+1 lenha).
- **Fogueira:** custa 2 lenha. Cada fogueira acesa queima 1 lenha por dia (relógio do dia). Sem lenha, **todas apagam**: sem calor contra a geada e sem cinza; o chip da lenha fica vermelho. Voltam a acender quando chega lenha. Começo do jogo: 6 lenha.
- **Machado:** gaveta com **Podar** (padrão: poda, gravetos, plantas secas, tocos e frutos) e **Derrubar** (tora, galhos e 1–3 sementes; pedra da rocha).
- **Construir (v0.7.6):** gaveta organizada em **5 abas horizontais** + ações de cabeçalho (**`🔨 Desfazer`** e **`↻ Girar` / tecla `R`**):
  1. **Moradia:** Cabana (`3 🪵`, rotacionável 90°).
  2. **Fogo:** Fogueira (`2 lenha`).
  3. **Proteção:** Quebra-vento (`1 🪵`, cerca de galhos trançados `windbreak_fence` rotacionável em 90°).
  4. **Estrada:** Calçada (`1 🪨`, piso permanente `WEAR_STAGE.PAVED = 5`) e Caminhos (`em breve`).
  5. **Produção:** Carvoaria, Forno e Ferreiro (`em breve` — chegam com os moradores).
- **`🔨 Desfazer` (`dismantle`):** desmonta Cabana (`+2 🪵`), Quebra-vento (`+1 🪵`), Fogueira normal (`+0,25` cinza), Fogueira anelada (`+1 🪨 + 0,25` cinza), Calçada (`+1 🪨`) e delega ruínas para coleta; o Poço é protegido contra demolição.
- **Cabana:** gira em 90° (tecla **R** ou o botão na gaveta) e já vem com uma **fogueirinha** grátis na frente da porta, um pouco de lado, se houver lugar. A prévia mostra o giro e onde vai a fogueirinha.
- **Atalhos:** 1 Água, 2 Plantar, 3 Machado, 4 Construir.
- **Próximos consumos (Proposta):** tochas nas ruas, forno e cozinha (lenha), carvoaria → carvão para o ferreiro (~4 lenha por carvão), cerca e estacas da plantação (tora). O HUD deve mostrar o gasto de madeira por dia contra o que a floresta repõe.

### 7.16 Aura das árvores, poço, arbustos e orvalho (v0.7.6, implementado)

- **Aura das árvores:** árvore (jovem ou adulta, `stage >= 1`) com vida `>= TREE_LIFT_MIN_HP (35%)` e lençol da região `>= TREE_LIFT_MIN_AQUIFER (3%)` puxa água do lençol da região para o chão até `TREE_LIFT_RADIUS = 2,5` tiles do tronco: segura a umidade em `0,26 + 0,14 × lençol (0..1)` (`TREE_LIFT_FLOOR_MIN + TREE_LIFT_FLOOR_PER_AQUIFER × aqRatio`), acima dos `0,25` em que a grama nasce, a até `TREE_LIFT_RATE = 0,03/s` de ecologia. Gasta lençol (`0,15 HP` por unidade de umidade), mas só o que está acima do piso basal (`10`): árvore nenhuma seca o poço. Quando a árvore integra uma **rede estável (`netScore >= GROVE_STABILITY_TARGET = 15`)**, os tiles umedecidos pelas raízes também ganham fertilidade suavemente até `0,18`, fechando os trechos secos entre árvores conectadas.
- **Cruz de umidade dos arbustos em rede:** um **arbusto sozinho não puxa água do lençol (`0`)**. Porém, quando saudável (`>= 35%` HP) e conectado em uma **rede estável (`netScore >= 15`)**, gera uma **cruz ortogonal (`+`, raio `1,0`)** de umidade (`liftFloor` igual) e nutre a fertilidade até `0,18` ao redor.
- **Segunda aura do Poço (`WELL_NO_TREE_RADIUS = 10`):** proíbe plantar ou germinar/brotar **árvores** num raio de `10` tiles ao redor do Poço (escalado para `8` em mapas de teste `32×32`), deixando a árvore inicial forçada em `wellX + 4`. **Arbustos e grama continuam liberados** a partir da clareira interna (`WELL_PLANT_CLEARING_RADIUS = 3,5` manual / `WELL_KEEP_OUT_RADIUS = 7` natural). No hover com árvore, um anel laranja tracejado marca o limite dos `10` tiles.
- **Orvalho é uma película:** molha só até 0,30 + 0,20 × sombra (0,50 na sombra funda). Antes ele somava sem teto e o chão ou secava ou encharcava.
- **Lab = Jogo:** no Lab passam ~12 dias de ecologia por dia do relógio; as 12 madrugadas viram orvalho espalhado ao longo do dia (antes era uma pancada que transbordava, seguida de 11 dias secos).
- **Chuva:** região verde chove ~30% do tempo (antes ~42%), o resto é orvalho. A chuva recarrega o lençol com 25% do que o solo vivo absorve, até 0,6 por segundo (antes até 3,5: o lençol ia de 34 a 100 em 2 dias). Na areia morta a chuva escorre: molha só até 0,05, abaixo do que acorda a região.
- **Resultado (bosque de 7 aroeiras, Lab e Jogo):** começando de areia seca e sem fertilidade, a grama fecha 2 tiles em volta das árvores em 8–12 dias e para por volta do 3º; o lençol da região desce ao piso (10) enquanto o chão seco é molhado pela primeira vez e depois volta a subir.

### 7.17 Relógio do dia (v2.21, implementado)

- **Dia de 20 horas:** 10 de sol (nasce às 5h, se põe às 15h) e 10 de noite; **30 s reais por hora**, um ciclo de **10 minutos** (antes 3 min). Por baixo, a simulação e o céu da engine usam um relógio solar de 24 h; o HUD mostra a escala de 20.
- **Ritmos:** Jogo = 1 dia de natureza por dia; **Lab = 40×** (1 dia de natureza a cada 15 s, a mesma velocidade de natureza do Lab de antes).
- **No relógio do dia:** fogo e lenha (1 por fogueira por dia), pisoteio, clima e vento. **No relógio da natureza:** água, solo, plantas, lençol.

## 8. Blueprint do Jogo Completo / Vila & Roadmap (`**Proposta**`)

Para as próximas fases de expansão pós-Vertical Slice, o roadmap do ecossistema e da vila prevê os seguintes sistemas centrais:
1. **Canteiro / Horta Avançada** (base em §7.10): introduz o dilema estratégico entre cobertura morta de **Palha / Feno (`hay_bale`)** (retenção máxima de umidade na seca) vs **Produção de Comida** para moradores e viajantes.
2. **Cisterna de Barro:** captação e armazenamento de água da chuva/orvalho para irrigação autônoma de hortas distantes do leito principal.
3. **Composteira:** processamento autônomo de resíduos orgânicos e folhas secas em adubo fértil sem necessidade de fogo.
4. **Poleiro / Abrigo de Fauna (`baby_chick` / pássaros):** atrai aves dispersoras de sementes a longas distâncias, acelerando a revegetação natural de áreas isoladas do mapa.
5. **Oficina & Automação de Moradores** (ofícios em §7.11): bancas de trabalho onde moradores fabricam ferramentas, potes de cerâmica e redes de drenagem passiva.
6. **Desmatamento / Zonas de Clareira:** áreas delimitadas para manter abertas sem germinação natural (espaços de praça, praias e clareiras estratégicas).
7. **Estradas Procedurais dos Aldeões (*Desire Paths*):** rotas mais pisoteadas e caminhadas pelos moradores viram estradas de terra batida que bloqueiam organicamente o crescimento de árvores e arbustos.
8. **Santuário / Lanterna de Pedra (Legado entre Eras):** estrutura monumental que armazena sementes ancestrais e concede bônus permanentes de resiliência climática ao reiniciar sobre os vestígios.
9. **Múltiplas Espécies de Árvores:** diversificação botânica com tetos de `plantHp` distintos, exigências de solo e resistências variadas a ventos ácidos e geadas.

---

## 9. 1º Vertical Slice — `Vale Seco` (Modo Primitivo) (**Decidido**)

- **Mapa:** `1080×1080` com grid parametrizável no núcleo `sim/` (`64×64` / `80×80` para testes rápidos).
- **Kit Primitivo:** Barra de 6 ferramentas (`💧 Água`, `🌱 Arbusto`, `🌲 Árvore`, `🪓 Cortar`, `🔥 Fogueira`, `🛖 Cabana`), sem escavação manual.
- **Verificação:** quebra-ventos, rega de 1 tile com dispersão por `R_solo`, estabilização de bosque (`GROVE_STABILITY_TARGET = 15`), fogueiras compactas anti-geada, coleta de troncos e colapso com vestígios.

---

## 10. Questões em Aberto

- [ ] **Lenhador e árvores vivas:** o lenhador corta só árvores secas, ou também adultas vivas em zonas marcadas pelo jogador (§8.6)? Talhadia da aroeira entra aqui.
- [ ] **Fauna como praga:** a fauna só traz bônus, ou alguma atrapalha (ex.: preás comendo mudas e roças)?
- [ ] **Chegada de espécies novas:** o jogador começa só com a pioneira e recebe as outras por pássaros e caravanas, ou tem todas desde o início? *(No laboratório, por enquanto: 3 sementes de cada desde o início.)*
- [ ] **Calibragem numérica inicial:** taxa exata de evaporação por unidade de vento, tempo até capim virar combustível seco e raio de umidade de cada célula de canal.
- [x] **Vínculo com a engine 3Dish (`PixelArtSkill`):** cópia versionada em `public/engine/`, mantida por `npm run engine:check` / `npm run engine:sync` (`scripts/sync-engine.mjs`). Patches de engine vão primeiro para o PixelArt; só `99-dewkeeper-bridge.js` é local. Comportamento específico do jogo entra por `ENGINE_TUNING` (ex.: `builtinActions = false`) ou flags no prop (ex.: `canopy`).
- [ ] **Esquema de serialização dos Vestígios:** definir quais camadas vão no snapshot de ruínas entre gerações (delta de altura `hmap`, materiais `cabana_queimada`/`cinza`/`tocos` e quanto de areia assoreada volta por cima na nova era).
- [ ] **Calibragem visual da Esteira, Balança & Micro-sinais de Malícia:** ajustar legibilidade dos micro-sinais de expressão no retrato voxel (olho brilhando, esfregar mãos, sobrancelha franzida), feedback tátil dos 3 gestos físicos (`✋`, `👁️`, `🤝`) e fluidez dos ícones de Estadia/Compra de Terra sobre a esteira sem poluir a tela.
- [ ] **Regras do Firestore & Quota da IA:** definir `firestore.rules` mínimas (`users/{uid}`, `remains` públicos só-leitura/criação validada) e limite diário de turnos por jogador no proxy Cloud Run.
