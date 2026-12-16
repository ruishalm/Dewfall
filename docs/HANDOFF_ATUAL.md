# DewKeeper — Ponto de Retomada (Handoff)

## Estado Atual
- **Site ao vivo:** https://play-dewfall.web.app (Hosting + Firestore `play-dewfall`)
- **Branches:** `main` e `dev` sincronizadas
- **Testes:** `38/38` passando (`npm test`)

## O que já está implementado
1. **Login + Hub + 3 Saves + Fórum (`src/ui/landing.js`, `src/services/`):**
   - Tela de login obrigatória (**Entrar com Google**) protegida com `#bootCover` em `index.html`.
   - 3 slots de vale por perfil (`slot1..slot3`) com sync híbrido (`localStorage` + Firestore `users/{uid}/saves/{slotId}`) e perfil em `users/{uid}/profile/main`.
   - Fórum assíncrono da comunidade (`community_posts` + `replies`) com `firestore.rules` publicadas.
2. **Urbanismo Modular `9×9` & Quarteirões `3×2` (`src/sim/city-grid.js`):**
   - **Oásis (`2×2` = `18×18`):** lote social sem pisoteio, com 6 banquinhos (`bench_wood`), 4 lanternas/tochas nos cantos, pedrinhas nos cantos, anel de rua sugerida e círculo úmido natural original.
   - **Quarteirões `3×2` (`27×18`):** ruas sugeridas apenas nas bordas do quarteirão (nunca dando volta dentro do lote); casas de esquina abrem travessa lateral automática; visual da rua sugerida em `picada` leve (`style === 14` em `02-slice-baker.js`).
   - **Lotes das casas (máx. `2` módulos `9×9`):**
     - Jogador: `2×1` (`registerPlayerHutLot`) + preview `2×1` no cursor.
     - `smith` / `oven` / `mason` / `carpenter`: `2×1` (`[Casa | Barraquinha]`).
     - `kiln` / `water` / `lumberjack` / `farmer` / `planter`: `1×2` (`[Casa / Fundo]`, fazendinha `5×5`).
     - `generalist` (3 primeiros moradores, prioridade Água → Comida) / `keeper` / `miner` / `forager` / `caretaker` / `builder` / `resident`: `1×1`.
   - **Lotes Sociais (`🪑`, `R` muda `1–4` módulos) & Armazém Geral externo (`🏚️`, `2×2`)** na aba `Moradia`, além de cerquinhas em `L` nos cantos dos lotes construídos.
3. **Casas, Colisão & UX (`src/sim/step.js`, `src/sim/village.js`, `src/main.js`, `99-dewkeeper-bridge.js`):**
   - Bloqueio de colisão (`canPlaceHutAt`) impede empilhar cabanas/estruturas.
   - Vaso d'água (`potWater`) no lado oposto à fogueira, irrigando `-5..+5` ao redor da cabana; casas dos aldeões giram pra rua (`nearestRoadRotation`) e nascem com fogueira + vaso.
   - Grid isométrico de alto contraste + ícone da ferramenta ao lado do cursor (`CURSOR_TOOL_TAG`).
   - Gaveta de construção limpa (sem `Carvoaria`/`Forno`/`Ferreiro` manuais).

## Próximos Passos (para retomar direto)
1. **Upgrades das Casas (4 estágios) + Tendas/Lojinhas + Interiores Navegáveis:** `Tenda de Palha → Cabana de Palha → Casa de Madeira → Casa de Adobe → Casa de Pedra` com o `Construtor (builder)` + evolução das barraquinhas/oficinas (`tendinha simples → tendinha melhorada → lojinha entrável`) + interior das casas e do **Armazém Geral** (estantes visuais).
2. **Evolução do Oásis + Pesquisas das Profissões:** expansão do Oásis + 3 estágios por ofício (ex.: Ferramenteiro: simples → fundição → têmpera, com `%` de avanço na falha) + Mestre/Aprendizes.
3. **Aldeões Colecionáveis + Diálogo / Chat & Eventos (`DialogueProvider` / `EventDirector`):** catálogo de **200 aldeões** (5 espécies, 16 personalidades MBTI, raridade, casais/trisais, álbum salvo no perfil) + diálogos/eventos + **Legado `remains` na nuvem** + **code-split do bundle Vite**.
4. **Editor de Personagem do Jogador (Anotado):** tela/modal de criação e personalização do jogador usando `buildSpeciesChibiSliceSheet` e `window.__DEWKEEPER_3D__.setPlayerAppearance(app)` (escolha de espécie `human/wolf/pigkin/lizard/horned`, tom de pele, cabelo/chapéu, cor de cabelo, roupa e cor de detalhe com preview 360°), persistido no perfil/save; por enquanto o jogador usa o preset fixo `DEFAULT_PLAYER_APPEARANCE` (`human` + `straw_hat`).
