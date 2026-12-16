# Mobile Bugs & Polish Backlog (S23 Ultra — pós-v0.9.6 → resolvido em v0.9.8)

Itens observados nos prints reais do S23 Ultra (`play-dewfall.web.app`, v0.9.6) e corrigidos em **v0.9.8**:

- [x] 1. **Mojibake UTF-8 na tela de carregamento (`ðŸŒ´ Carregando DewKeeper...`)** *(v0.9.8)*
   - Causa raiz: texto UTF-8 duplamente codificado (Latin-1/Win-1252) em `index.html` (`#bootCover`) e scripts de boot; encoding restaurado para UTF-8 válido.

- [x] 2. **Letra `V` cortada nos inputs `VALE #2` / `VALE #3` na Landing** *(v0.9.8)*
   - Causa raiz: `padding` horizontal estreito e ausência de `text-indent` / `line-height` adequado na fonte pixelada em `.slot-name-input` (além de margem esquerda justa em `.profile-name-input` e `.ce-name-input`). Corrigido em `src/ui/styles.css`.

- [x] 3. **IA Local ainda ativada e crashando no celular** *(v0.9.8)*
   - Causa raiz: preferência antiga `localStorage.dewfall_local_ai_v1 = 'true'` sobrepunha o novo default mobile (`false`), disparando preload automático do Worker ONNX/WASM e causando OOM. Corrigido com migração / bloqueio de auto-preload no mobile.

- [x] 4. **Aldeões/visitantes ainda invisíveis no celular + freeze temporário na chegada** *(v0.9.8)*
   - Causa raiz: gargalo síncrono de bake de slice-sheets (`buildSpeciesChibiSliceSheet` + `walkFrames`) na chegada de NPCs/visitantes somado a bounds/scale no renderer mobile. Resolvido com bake assíncrono/otimizado e ajuste de projeção/visibilidade mobile.

- [x] 5. **Cabeçalho do HUD no mobile (2 faixas com scroll horizontal)** *(v0.9.8)*
   - Causa raiz: `.hud-island-left` e `.hud-island-right` ficavam empilhadas com `flex-wrap: nowrap; overflow-x: auto;` no mobile. Substituído por barra compacta colapsável `#hudMobileBar` (`<= 720px`) com resumo de status, atalhos rápidos (`🎒`, `📜`) e botão `☰` para expandir/recolher as ilhas completas (`src/ui/hud.js` + `src/ui/styles.css`).
