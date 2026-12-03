# GDD — Dewfall

**Data:** 2026-12-03 · **Versão:** v2.0 (evolução de `oasis.md`) · **Autoria:** Rafael

> **Estado do documento:** rascunho vivo. Decisões fechadas estão marcadas como **Decidido**; números iniciais e sugestões de design estão marcados como **Proposta** ou **[sugerido]**; pontos em aberto ficam listados em **Questões em aberto**.

---

## 1. Visão e Pilares

**Nome oficial:** **Dewfall** (**Decidido**)

**Dewfall** é um jogo lento e contemplativo de ecologia emergente e reconstrução em voxel 3D: o jogador começa sozinho em uma bacia seca e pedregosa de `1080×1080` unidades com um único olho d'água mínimo brotando da rocha. Ao cavar canais de irrigação, conter a evaporação com sombra e quebra-ventos, transformar cinzas e resíduos em adubo e respeitar o ciclo de calor, vento e fogo, o vale muda seu próprio microclima — até cair o primeiro **orvalho ao amanhecer**, brotar vida silvestre e, aos poucos, surgirem caravanas e um vilarejo orgânico sem microgerenciamento.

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
- **Topografia inicial (`Vale Seco`):** bacia cercada por paredões naturais de rocha (fronteira orgânica natural), fundo de areia seca/cascalho pedregoso e um **único olho d'água** nascendo em fenda na rocha.

---

## 4. Três Modos de Jogo / Dificuldade via Presets (**Decidido**)

Os três modos compartilham **a mesma engine física** (solo, água, vento, fogo, clima, sucessão vegetal e fauna) e a **mesma base natural**. A variação vem de um **preset de parâmetros climáticos/iniciais** + um pacote enxuto de **6–10 props e receitas temáticas por modo**:

| Modo / Dificuldade | Ambientação | Condição inicial & Construção | Colapso / Game Over | Papel no Projeto |
| --- | --- | --- | --- | --- |
| **Suave** | **Fronteira Medieval** *(Contemplativo)* | Ferramentas de ferro, tenda básica, água estável; evolui para madeira/pedra, moinhos e cabanas (`cozy_cabin`) | **Desligado** — o olho d'água não seca totalmente | Experiência relaxada & foco em vila/ofícios |
| **Clássico** | **Primitivo** *(Artesanal)* | Pedra lascada, vara, gravetos; cabanas de **barro e palha** (inflamáveis sem aceiro!), fogueira no chão, canais rústicos | **Colapso Ecológico ativo** | **Carro-chefe do 1º Vertical Slice** |
| **Severo** | **Pós-Apocalíptico** *(Sobrevivência)* | Solo castigado/árido, tempestades de areia e ondas de calor severas; **ruínas e sucata** reaproveitáveis (canos, cisternas quebradas, filtros de orvalho) | **Híbrido:** Colapso Ecológico **+** Vitalidade do Viajante | Endgame tático e reabilitação hostil |

---

## 5. Mecânica Termohídrica Central: Água, Vento, Secagem & Fogo (**Decidido**)

**Status da implementação:** modelo arquitetural **Decidido**; constantes numéricas marcadas como **Proposta** para calibragem no Vertical Slice.

### 5.1 Fluxo Unificado Solo–Vento–Fogo
1. **Irrigar (`Valetas`):** jogador escava canais no terreno partindo do olho d'água inicial (ou cisternas), desviando o escoamento para bolsões baixos.
2. **Umedecer (`Difusão`):** células com água irradiam umidade no grid ao redor (`areia seca → areia úmida`), reduzindo a inflamabilidade local a zero.
3. **Secagem pelo Vento & Sol:** integrado ao `WindField` da engine, o vento seco + sol forte evaporam a umidade exposta. Se o capim ficar sem água nem sombra por tempo demais, seca e vira **palha/capim seco** (combustível `fuel > 0`).
4. **Propagação de Fogo no Vento:** faíscas (fogueira desprotegida sem anel de pedra, tempestade seca ou incêndio próximo) acendem capim seco e estruturas de palha. A probabilidade e a velocidade de propagação para células vizinhas são moduladas pelo **produto escalar com o vetor de vento local (`dot(dir, windVec)`)** — chamas correm a favor do vento.
5. **Aceiros Naturais (`Firebreaks`):** canais d'água, faixas de solo úmido e pedras barram a frente de fogo. Cavar canais passa a cumprir papel duplo: **irrigar** e **proteger bolsões contra queimadas**.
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
  - Avalia **todas as fontes vitais do vale**: no início o vale depende do olho d'água único; porém, quando o ecossistema estabiliza (microclima úmido com orvalho/chuva recorrente em `45%+`), ele **não depende mais exclusivamente do olho d'água**.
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

### 7.1 Sucessão Vegetal & Fauna Termômetro (**Proposta**)
- **Estágios do solo:** `Rocha/Areia seca` → `Úmida` → `Fértil / Cinza hidratada` → `Musgo/Gramado`.
- **Estados da planta:** `Semente` → `Broto` → `Verde` → `Seca/Inflamável` → `Queimada/Cinza` (ou `Madura`, gerando sementes ao redor).
- **Fauna por estado real do bioma (sem spawn manual):**
  - Poça + capim → besouros, sapos, aves (dispersam sementes trazidas de fora).
  - Flores → abelhas/polinizadores (aceleram maturação e frutos).
  - Gramado + sombra → coelhos/cabras (resíduo orgânico natural → adubo).
  - Lago fundo + árvores maduras → peixes na água e vagalumes à noite.

### 7.2 Equipamento Climático nos 5 Slots (**Proposta**)
Os 5 slots da engine 3Dish (`outfit`, `headgear`, `back`, `rhand`, `lhand`) com composição voxel ao vivo (`composeEquippedModel`) ganham funções ecológicas práticas:
- **Headgear / Back** (chapéu de palha, capa de linho/couro, filtro de pano): reduzem perda de hidratação/lentidão em tempestade de areia e calor extremo.
- **Tools (`rhand` / `lhand`)**: enxada/pá cavam valetas mais rápido; machado corta/limpa madeira seca; picareta abre fendas em rocha; balde/odre transporta água e apaga chamas pontuais.

### 7.3 Vilarejo Autônomo & Caravanas *(Pós-Vertical Slice)* (**Proposta**)
- **Moradores autônomos:** chegam quando há excedente de água potável, abrigo e comida; realizam rotinas próprias (cuidar de hortas, juntar lenha, carregar água, aquecer na fogueira) sem microgerenciamento.
- **Caravanas visitantes:** atravessam a borda do vale periodicamente, negociam na **Banca** do jogador (sementes raras, ferramentas, sucata/receitas) e ocasionalmente pedem moradia permanente se o vilarejo estiver acolhedor.

---

## 8. Arquitetura Técnica (Engine 3Dish + Regras Puras)

### Separação Estrita de Camadas (**Decidido**)
1. **Camada de Regras Puras (`sim/` — JS puro sem DOM/Canvas):**
   - Estado em arrays tipados (`Float32Array` / `Uint8Array`) + RNG determinístico com seed (`Mulberry32` / hash), permitindo testes unitários rápidos em Node.js sem abrir browser.
   - Simula difusão hídrica, evaporação solar/eólica, secura, propagação de fogo advectada pelo vento, cinza/adubo, sucessão vegetal, microclima e condição de colapso/vestígios.
2. **Camada de Integração 3Dish (`game/` — Canvas 2D / Áudio / UI):**
   - Traduz o estado do grid puro para alterações de altura, material, vegetação, partículas de fumaça/brasas, som de chuva/vento/fogo e render *slice-by-slice*.
   - **Nota futura:** estrutura baseada em TypedArrays já prepara o terreno para eventual offload da simulação pesada e geração de terreno em **Web Worker** (`SharedArrayBuffer`) ou **WebAssembly**, mantendo exatamente o mesmo contrato visual HTML5 Canvas 2D.

### Decomposição em Módulos

| # | Módulo | Camada | Custo | Depende de | Escopo |
| --- | --- | --- | --- | --- | --- |
| 1 | Grid Hídrico, Secagem & Vento | Sim Pura | M | — | Valetas, umidade, evaporação por sol/vento, efeito quebra-vento |
| 2 | Fogo Advectado, Aceiros & Cinzas | Sim Pura | M | 1 | Umidade crítica → combustível seco → ignição/frente de fogo no vento → cinza/adubo |
| 3 | Clima Local & Ciclo Solar/Orvalho | Sim Pura | M | 1 | Dia/noite contínuo, orvalho matinal em sombra, tempestade de areia, chuva |
| 4 | Sucessão Vegetal & Cultivo Primitivo | Sim + 3Dish | M | 1, 2, 3 | Semente → broto → adulto/seco; escavação de valeta + plantio |
| 5 | Colapso Híbrido & Serialização de Vestígios | Sim + 3Dish | P | 1, 2, 3, 4 | Detecção de fontes vitais totais + salvamento/reconstrução de ruínas |
| 6 | Presets de Dificuldade (`Suave` / `Clássico` / `Severo`) | Sim + Dados | P | 1–5 | Parâmetros climáticos, vitalidade no Severo e catálogo por modo |
| 7 | Fauna Termômetro | Sim + 3Dish | M | 1, 4 | Spawn/despawn orgânico por bioma; dispersão de sementes e adubo |
| 8 | Equipamentos Climáticos (5 slots) | 3Dish | P | 3, 6 | Integração `player.equips` com vento, calor e balde/enxada |
| 9 | NPCs Autônomos & Caravanas *(Pós-VS)* | Sim + 3Dish | G | 4, 7 | Pathing em terreno voxel, rotinas de vila, Banca e troca |

---

## 9. 1º Vertical Slice — `Vale Seco` (Modo Primitivo) (**Decidido**)

**Ordem escolhida:** **(A) Ecologia viva primeiro**, antes de construir moradores, caravanas e economia de banca.

### Objetivo de Validação (15–30 min jogáveis)
Provar no mapa **`1080×1080`** que a interação física entre **água, vento, seca, fogo, sombra e cinza** é intuitiva, tática e prazerosa sem precisar de combate nem tutoriais pesados.

### Escopo Mínimo da Cena
- **Mapa (`1080×1080`):** bacia cercada por paredões rochosos, solo predominante de areia seca/pedra e 1 olho d'água inicial.
- **Kit inicial (Primitivo):** enxada/vara de cavar valeta, cantil/balde rústico, sementes resistentes, fogueira de chão e possibilidade de erguer **cabana de palha/barro** (que funciona como abrigo e quebra-vento, mas exige aceiro próximo se houver mato seco).
- **Loop verificável no Vertical Slice:**
  1. Cavar primeira valeta e ver a areia umedecer + brotar capim.
  2. Observar áreas desprotegidas secando ao sol/vento e um foco de fogo correndo na direção do `WindField` (barrado pela valeta úmida ou apagado com água), deixando cinza fertilizante.
  3. Criar o primeiro bolsão sombreado onde cai **orvalho ao amanhecer** e o verde se estabiliza até atrair chuva leve.
  4. Testar o **Colapso Ecológico** (secar/queimar tudo sem reservas) e a opção **"Recomeçar neste mesmo vale"** reabrindo sobre as próprias cabanas queimadas e valetas soterradas.
- **Painel de Debug do Vertical Slice:** botões para alternar clima (`Seca / Vento Forte / Tempestade / Chuva`), acender faísca de teste, acelerar tempo (`×1 / ×5`) e inspecionar contadores (% umidade, % verde, biomassa inflamável e estado do ciclo hídrico).

---

## 10. Questões em Aberto

- [ ] **Calibragem numérica inicial:** taxa exata de evaporação por unidade de vento, tempo até capim virar combustível seco e raio de umidade de cada célula de canal.
- [ ] **Vínculo com a engine 3Dish (`PixelArtSkill`):** definir se o repo `Dewfall` consumirá os módulos `src/engine/` por cópia versionada, subtree/submodule git ou bundle buildado.
- [ ] **Esquema de serialização dos Vestígios:** definir quais camadas vão no snapshot de ruínas entre gerações (delta de altura `hmap`, materiais `cabana_queimada`/`cinza`/`tocos` e quanto de areia assoreada volta por cima na nova era).
