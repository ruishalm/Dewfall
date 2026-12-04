# GDD — Dewfall

**Data:** 2026-12-04 · **Versão:** v2.8 (Timidez das Copas 6/4, Ciclo de Vida dos Arbustos, Competição por Luz, Trilhas & Troncos) · **Autoria:** Rafael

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
  - A dispersão natural por vento/sementes **não brota** sobre trilhas marcadas (`pathMask`) nem a `<= 2` tiles de distância de Cabanas ou do Poço de Pedra.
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

---

## 8. Blueprint do Jogo Completo / Vila & Roadmap (`**Proposta**`)

Para as próximas fases de expansão pós-Vertical Slice, o roadmap do ecossistema e da vila prevê os seguintes sistemas centrais:
1. **Canteiro / Horta Avançada:** introduz o dilema estratégico entre cobertura morta de **Palha / Feno (`hay_bale`)** (retenção máxima de umidade na seca) vs **Produção de Comida** para moradores e viajantes.
2. **Cisterna de Barro:** captação e armazenamento de água da chuva/orvalho para irrigação autônoma de hortas distantes do leito principal.
3. **Composteira:** processamento autônomo de resíduos orgânicos e folhas secas em adubo fértil sem necessidade de fogo.
4. **Poleiro / Abrigo de Fauna (`baby_chick` / pássaros):** atrai aves dispersoras de sementes a longas distâncias, acelerando a revegetação natural de áreas isoladas do mapa.
5. **Oficina & Automação de Moradores:** bancas de trabalho onde moradores fabricam ferramentas, potes de cerâmica e redes de drenagem passiva.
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

- [ ] **Calibragem numérica inicial:** taxa exata de evaporação por unidade de vento, tempo até capim virar combustível seco e raio de umidade de cada célula de canal.
- [ ] **Vínculo com a engine 3Dish (`PixelArtSkill`):** definir se o repo `Dewfall` consumirá os módulos `src/engine/` por cópia versionada, subtree/submodule git ou bundle buildado.
- [ ] **Esquema de serialização dos Vestígios:** definir quais camadas vão no snapshot de ruínas entre gerações (delta de altura `hmap`, materiais `cabana_queimada`/`cinza`/`tocos` e quanto de areia assoreada volta por cima na nova era).
- [ ] **Calibragem visual da Esteira, Balança & Micro-sinais de Malícia:** ajustar legibilidade dos micro-sinais de expressão no retrato voxel (olho brilhando, esfregar mãos, sobrancelha franzida), feedback tátil dos 3 gestos físicos (`✋`, `👁️`, `🤝`) e fluidez dos ícones de Estadia/Compra de Terra sobre a esteira sem poluir a tela.
- [ ] **Regras do Firestore & Quota da IA:** definir `firestore.rules` mínimas (`users/{uid}`, `remains` públicos só-leitura/criação validada) e limite diário de turnos por jogador no proxy Cloud Run.
