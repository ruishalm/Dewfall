# Mobile Bugs & Polish Backlog (S23 Ultra — pós-v0.9.6)

Itens observados nos prints reais do S23 Ultra (`play-dewfall.web.app`, v0.9.6) para corrigir logo após fecharmos o desenho do sistema de Comércio & Caravanas:

1. **Mojibake UTF-8 na tela de carregamento (`ðŸŒ´ Carregando Dewfall...`)**
   - Corrigir encoding/bytes UTF-8 no `index.html` (`#bootCover`) para exibir o emoji e texto corretamente.

2. **Letra `V` cortada nos inputs `VALE #2` / `VALE #3` na Landing**
   - Ajustar `padding-left`, `line-height` / `font-family` em `.slot-name-input` na Landing Hub para não cortar o glifo inicial na fonte pixelada.

3. **IA Local ainda ativada e crashando no celular**
   - Usuários que já tinham `localStorage.dewfall_local_ai_v1 = 'true'` gravado de versões anteriores continuaram com a IA ativa mesmo após o novo default mobile (`false`).
   - Avaliar flag de migração / bloqueio de auto-preload no mobile (ou aviso explícito de risco de OOM antes de carregar o Worker ONNX/WASM).

4. **Aldeões/visitantes ainda invisíveis no celular + freeze temporário na chegada**
   - Mesmo com o contador de chat mostrando `💬 2`, os visitantes não apareceram no mapa mobile e houve congelamento por alguns segundos quando chegaram.
   - Investigar:
     - Gargalo síncrono de bake de slice-sheets (`buildSpeciesChibiSliceSheet` + `walkFrames`) na chegada de NPCs/visitantes;
     - Projeção/bounds/scale no renderer mobile ou origem das coordenadas dos visitantes no oásis inicial.

5. **Cabeçalho do HUD no mobile (2 faixas com scroll horizontal)**
   - Remodelar o topo do HUD no mobile para ficar mais limpo, compacto e **colapsável** (sem exigir arrastar lateralmente duas barras para ver recursos e botões).
