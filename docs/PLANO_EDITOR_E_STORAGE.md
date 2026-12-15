# Plano de Implementação: Editor de Personagem & Visual Storage no Celeiro

> **Estado atual do projeto (`2026-12-15`)**: `v0.8.43` · commit `36259c5` (`dev` → `origin/dev`) · publicado em `https://play-dewfall.web.app` · `45/45` testes passando.

---

## Bloco A — Editor de Personagem (Guardião Chibi)

### 1. Fonte Única de Paletas & Schema
- **Arquivo:** `src/sim/villager-catalog.js`
  - Exportar `SKIN_BY_SPECIES`, `ACCENT_BY_SPECIES`, `HAIRS`, `OUTFITS` e `HAIR_STYLES` (`short`, `ponytail`, `bun`, `curly`, `turban`, `straw_hat`).
- **Schema em `world.playerAppearance` (compatível com `setPlayerAppearance` em `public/engine/99-dewfall-bridge.js`):**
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
