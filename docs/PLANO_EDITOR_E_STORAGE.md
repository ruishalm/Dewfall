# Plano de Implementação: Editor de Personagem & Visual Storage no Celeiro

> **Estado atual do projeto (`2026-12-15`)**: `v0.9.0` implementado · Editor de Personagem (Guardião Chibi), Visual Storage no Celeiro (`16×11`), Profissão do Jogador, Balde Visual em Corte, 6 Eras da Biosfera, Biodiversidade Rica (19 espécies) + Fixes de Gameplay.

---

## Bloco A — Editor de Personagem (Guardião Chibi)

### 1. Fonte Única de Paletas & Schema
- **Arquivo:** `src/sim/villager-catalog.js`
  - Exportar `SKIN_BY_SPECIES`, `ACCENT_BY_SPECIES`, `HAIRS`, `OUTFITS` e `HAIR_STYLES` (`short`, `ponytail`, `bun`, `curly`, `turban`, `straw_hat`).
- **Schema em `world.playerAppearance` (compatível com `setPlayerAppearance` em `public/engine/99-dewkeeper-bridge.js`):**
  ```js
  {
    species: 'human' | 'wolf' | 'pigkin' | 'lizard' | 'horned',
    skin: '#F2C9A0',
    hairColor: '#5B3A22',
    hairStyle: 'straw_hat',
    outfitColor: '#2F6E7E',
    accent: '#E2BC68',
    name: 'Guardião'
  }
  ```

### 2. Persistência & Inicialização
- **`src/services/save-store.js` e `src/services/cloud-saves.js`**:
  - Serializar/restaurar `world.playerAppearance` nos 3 slots locais e na nuvem, além de manter um preset padrão no `localStorage` para novos vales.
- **`src/main.js`**:
  - Ao carregar ou iniciar um vale, chamar `bridge.setPlayerAppearance(world.playerAppearance)` garantindo o sprite-sheet atualizado do jogador.

### 3. UI do Editor (`src/ui/char-editor.js` + `src/ui/styles.css`)
- **Estilo:** cozy madeira escura & ouro (`--wood-top`, `--wood-bot`, `--gold`, `--gold-border`) casando com o novo HUD.
- **Pontos de entrada:**
  1. Botão **"🎨 Personalizar Guardião"** ao criar **Novo Vale** em `src/ui/landing.js`.
  2. Botão **"🪞 Espelho / Visual"** no HUD / Casa do Jogador (`src/ui/hud.js`) para edição ao vivo dentro do vale.
- **Layout (2 colunas):**
  - **Esquerda (Palco 360° Voxel):** preview interativo (arraste 360° + toggle Parado/Andando) alimentado pelo próprio `buildSpeciesChibiSliceSheet(app)` / `portrait-renderer.js`, mais botões **🎲 Aleatório** e **🌸 Preset Dona Flor**.
  - **Direita (Abas):**
    - **Espécie:** `🧑 Humano`, `🐺 Lobinho`, `🐷 Porquinho`, `🦎 Lagarto`, `🦌 Chifrudo` (ao trocar, ajusta automaticamente `skin` e `accent` para a paleta da espécie).
    - **Cabelo & Chapéu:** 6 estilos + swatches de `HAIRS`.
    - **Roupas & Detalhes:** swatches de `OUTFITS`, `SKIN_BY_SPECIES[species]` e `ACCENT_BY_SPECIES[species]`.
- **Ações:** *Cancelar* / *Confirmar Guardião* (aplica `setPlayerAppearance` ao vivo e salva o slot).

---

## Bloco B — Sistema Visual de Storage no Celeiro (`16×11`)

### 1. Mapa de Zonas do Galpão (`src/sim/interiors.js`)
Transformar as 5 estantes atuais em **8 estações físicas navegáveis** sincronizadas em tempo real com `world`:

| Estação | Posição (`16×11`) | Recursos | Visual Progressivo |
|---|---|---|---|
| **1. Estante de Madeiras** | `(1..2, 1)` | `wood`, `firewood` | Prateleira vazia → pilhas de toras + feixes de lenha |
| **2. Estante de Pedra & Minério** | `(4..5, 1)` | `stone`, `ore` | Blocos de arenito + pepitas metálicas brilhantes |
| **3. Estante Carvoaria** | `(7..8, 1)` | `charcoal`, `ash` | Sacos de carvão + potes de cinza fértil |
| **4. Despensa & Padaria** | `(10..11, 1)` | `food`, `cookedFood` | Cestas de bagas/abóboras + pães dourados |
| **5. Sementes & Palha** | `(13..14, 1)` | `straw`, `seeds` (4 espécies) | Fardos de palha + potinhos por espécie |
| **6. Rack de Ferramentas** | `(1..2, 5)` | `tools` | Cavalete com machados, picaretas e pás |
| **7. Paletes de Carga Pesada** | `(4..6, 6)` e `(10..12, 6)` | Excedente (`> 30` un.) | Caixotes, barris e toras em **3 níveis verticais** |
| **8. Mesa do Zelador** | `(13..14, 8)` | Resumo & metas gerais | Escrivaninha com livro de estoque aberto |

### 2. Regras de Simulação & Interação (`src/sim/interiors.js`, `src/render/interior-view.js`)
- **Seleção/Inspeção:** ao encostar ou clicar em uma estação no canvas de `interior-view.js`, destacar com contorno dourado e abrir o card inferior mostrando quantidades por item (`qty / cap`).
- **Ações na estação:**
  - **🔒 Reserva de recurso (`world.resourceReserves`):** define mínimo protegido (ex.: reservar `10 🪵` ou `5 🍞`) para que aldeões não consumam em obras/fornos.
  - **🏷️ Prioridade de coleta (`world.resourcePriority`):** marca recurso como prioritário para orientar aldeões e o Zelador.
  - **📦 Customização dos paletes (`world.warehousePallets`):** escolher qual categoria fica exposta nos 2 paletes centrais (`'wood'`, `'stone'`, `'food'`, `'straw'`, `'tools'`).

### 3. Modelos Voxel & Testes
- **`src/render/interior-voxel-models.js`**:
  - Builders progressivos `tier 1..3`: `pallet_wood_t1..3`, `pallet_stone_t1..3`, `pallet_crates_t1..3`, `pallet_hay_t1..3`, além de `shelf_charcoal`, `shelf_seeds` e `desk_ledger`.
- **`tests/sim-village.test.mjs`**:
  - Cobrir as 8 estações de `buildWarehouseShelves` / `buildInteriorLayout`, reserva mínima de recurso (`resourceReserves`), prioridade (`resourcePriority`), troca de categoria de palete (`warehousePallets`) e persistência no save.

---

## Bloco C — 4 Fixes Imediatos de Gameplay (identificados no playtest `v0.8.44`)
1. **Árvores adultas maiores (`public/engine/99-dewkeeper-bridge.js`):**
   - Subir `SPECIES_TREE_SCALE` de `0.82–1.0` para **`1.40–1.55`** (brotos `0.48`, jovens `0.92`) para que a copa fique bem acima do player Chibi.
2. **Coleta real de decorações do deserto (`99-dewkeeper-bridge.js` + `src/sim/step.js`):**
   - Registrar pedras, cactos e moitas gerados por `scatterDesertDecor()` como recursos coletáveis no `simWorld`: pedra (`+2 🪨`), cacto (`+1 💧` + `+1 🫐`), moita seca (`+1 lenha/semente`), removendo o prop 3D ao coletar.
3. **Remover estacas laranjas da casa do jogador (`99-dewkeeper-bridge.js`):**
   - Em `syncLotsOverlay` / marcador de lote (`lot.job === 'player_hut'`), não desenhar os cantos de estaca laranja na casa do jogador.
4. **Dormir direto na Tenda do Jogador Nv. 0 (`src/ui/hud.js` + `src/main.js`):**
   - Permitir acionar **🛏️ Dormir** (`restUntilDawn`) direto na Tenda (Nv. 0) sem precisar entrar no interior (interior continua desbloqueado a partir do Nv. 1).

---

## Bloco D — Escala de Tempo, Noite Rápida & 6 Eras da Biosfera (`src/sim/flora.js`, `src/sim/step.js`)
- **Ritmo da Noite (`19h–06h`):**
  - Relógio da noite passa **`2.5×`** mais rápido automaticamente (dá para curtir luzes, fogueiras e vaga-lumes sem travar o ritmo).
  - **Dormir compensa (`restUntilDawn`):** pula a noite instantaneamente até `06:00` e simula o desenvolvimento ecológico do período noturno com bônus de **`2×`** em relação a ficar acordado.
- **6 Eras da Biosfera (curva de crescimento ligada ao `% Verde`, decaindo de `10×` até `1×`):**
  1. **Era 1 — Semente no Pó (`0–3%` verde):** multiplicador **`10×`** (+ bônus Mão do Guardião ao regar/plantar) → arranque rápido e gostoso.
  2. **Era 2 — Broto da Esperança (`3–8%` verde):** multiplicador **`6×`**.
  3. **Era 3 — Oásis Desperto (`8–16%` verde):** multiplicador **`4×`** (primeiros insetos polinizadores e fauna rasa).
  4. **Era 4 — Mata Ciliar (`16–28%` verde):** multiplicador **`2.5×`** (aves e pequenos mamíferos).
  5. **Era 5 — Vale Verdejante (`28–45%` verde):** multiplicador **`1.5×`** (foco em vila, ofícios, pontes e celeiro).
  6. **Era 6 — Santuário Vivo (`45%+` verde):** multiplicador **`1×`** (ecossistema maduro com eventos raros e biodiversidade completa).

---

## Bloco E — Profissão do Jogador & Balde Visual em Corte no HUD (`src/ui/hud.js`, `src/ui/styles.css`, `src/sim/`)
- **Indicador Visual do Balde no HUD:**
  - Widget dedicado **"balde em corte" (SVG/CSS Pixel Art)** ao lado da barra de ações/recursos mostrando alça, borda de madeira e **o nível azul da água com ondinha animada** descendo conforme o uso (`water / bucketCap`), acompanhado da **`%` numérica** (`ex.: 75%` e tamanho do balde visível ao passar o mouse / aumentar via profissão).
- **Escolha de Profissão do Jogador (desbloqueada após evoluir o vale, ex.: Era 2 ou Casa Nv. 2, trocável):**
  - **🌿 Botânico:** sementes extras na colheita + plantas regadas crescem mais rápido.
  - **🏗️ Arquiteto/Pedreiro:** descontos em obras/pontes e estruturas especiais.
  - **⚒️ Artesão:** ferramentas mais duráveis / `+1` recurso extra na coleta.
  - **💧 Guardião das Águas:** **balde maior** (ex.: `100 → 160 / 200` refletido no widget em corte!) + raio/pulso maior de umidade ao regar.

---

## Bloco F — Biodiversidade Rica (Animais & Insetos por Bioma/Era)
1. **Insetos & Artrópodes (partículas vivas de baixíssimo custo, estilo vaga-lumes):**
   - **Dia:** Borboletas multicoloridas (em `bush_bloom`), Abelhas (polinização real entre roças e árvores frutíferas), Libélulas (sobre oásis e wadi), Joaninhas e Gafanhotos (capim alto), Formigueiros sutis e Besouros rola-bosta / escaravelhos (nas dunas de areia).
   - **Noite:** Vaga-lumes, Mariposas atraídas pelas tochas e fogueiras (`street_torch` / `campfire`), Cigarra/Grilo com som ambiente sutil.
2. **Fauna Aquática (Oásis & Rio Vivo):**
   - **Peixinhos** coloridos nadando nas poças fundas.
   - **Sapos / Pererecas** nas margens e vitórias-régias (`MAT_LILYPAD`), **Cágados / Tartaruguinhas** tomando sol nas pedras baixas do wadi.
3. **Répteis & Fauna do Deserto:**
   - **Calangos / Lagartos do Sertão** e pequenas **Cobras-cipó** inofensivas tomando sol nas pedras.
   - **Tatuzinhos** e **Preás / Coelho-do-mato** correndo entre arbustos.
4. **Aves & Mamíferos Carismáticos (sprites voxel `6×6×6` / `8×8×8`):**
   - **Passarinhos (beija-flor, bem-te-vi, coruja à noite)** pousados nas copas e levantando voo ao se aproximar.
   - **Garças / Patinhos** quando o lago/wadi atinge bom nível de água.
   - **Raposa Feneco / Cachorro-do-mato** curioso que observa de longe se você para, e foge se correr perto (desbloqueando registro no Álbum/Diário do Vale!).
