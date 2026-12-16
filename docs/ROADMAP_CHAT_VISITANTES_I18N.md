# DewKeeper — Arquitetura e Roadmap (a partir da v0.9.2)

Documento de referência técnica e planejamento de marcos do **DewKeeper** a partir da versão **v0.9.2**, cobrindo o sistema de diálogo por NPC com IA local híbrida, o ciclo de visitantes em 4 estágios, a cobertura completa de internacionalização (i18n), a expansão da fauna 3D com assets do projeto `PixelArt` e as otimizações de runtime e legado (*Remains v2*).

---

## 1. Chat estilo Tibia & Micro-RAG por NPC (v0.9.2 implementado)

O sistema de diálogo na v0.9.2 combina interação espacial direta no mundo 3D com memória persistente por personagem e geração híbrida (IA local no navegador + fallback determinístico instantâneo).

### 1.1 UX Espacial e Controles
- **Proximidade ativa:** a interação exige distância de até `<= 5.5` tiles entre o jogador e o morador.
- **Atalhos de teclado:** `Enter` foca o campo de entrada de mensagem / inicia a conversa com o NPC elegível mais próximo; `Escape` encerra o foco e fecha o painel de chat.
- **Balões 3D flutuantes:** falas aparecem em balões 3D posicionados acima da cabeça do morador no mundo isométrico, reforçando a leitura espacial inspirada no *Tibia*.
- **Painel compacto retrátil:** ancorado no canto inferior esquerdo no desktop e recolhido para um badge `💬` no mobile, evitando obstruir o viewport de jogo.

### 1.2 Micro-RAG, Afinidade e Personalidade
Cada morador mantém um contexto enxuto e próprio usado tanto pelo prompt do modelo local quanto pelo provedor determinístico:
- **Memórias curtas (`npc.memories`):** *ring buffer* limitado a até **10 memórias curtas** por NPC, registrando interações relevantes, favores atendidos e eventos da vila.
- **Afinidade (`affinity`):** escala numérica de `0` a `100` (`[0..100]`) que evolui conforme interações, respostas e atendimento de necessidades.
- **Personalidade:** perfil MBTI e traço individual (definidos no catálogo de moradores), modulando tom de fala, vocabulário e reações.

### 1.3 Abertura Proativa e Chips Contextuais
- **Abertura proativa baseada no estado real da vila:** quando o jogador envia uma saudação (`oi`, `olá`, `hi`, `hola`, etc.) ou inicia a conversa, o morador puxa assunto espontaneamente refletindo métricas reais da simulação (ex.: escassez de lenha, falta de comida, nível da água/seca, pesquisas em andamento ou condições climáticas).
- **Chips de resposta estritamente contextuais:** a UI exibe apenas **2 a 3 chips** alinhados diretamente ao tópico ativo na conversa (por exemplo, `give_firewood` quando há falta de lenha ou `give_food` quando há falta de comida), evitando botões genéricos desconexos.

### 1.4 Arquitetura Híbrida de IA Local
```text
Jogador envia mensagem / abre conversa
        │
        ├──► Contexto Micro-RAG (estado da vila + npc.memories + affinity + MBTI)
        │
        ├──► [IA Local ligada - padrão] Web Worker
        │       ├─ Modelo: onnx-community/Qwen2.5-0.5B-Instruct
        │       ├─ Backend: WebGPU (q4f16) ──► fallback WASM (q4)
        │       └─ Cache: env.useBrowserCache = true (download silencioso no início do mundo)
        │
        └──► [Fallback instantâneo / opt-out na Landing Hub]
                └─ dialogue-provider.js (respostas contextuais e chips imediatos)
```
- **Ligado por padrão com opt-out:** o download do modelo ocorre de forma silenciosa após o início do mundo, com chave (*toggle*) de desativação disponível na Landing Hub.
- **Resiliência:** se o Worker ainda estiver aquecendo, indisponível ou desativado pelo jogador, `dialogue-provider.js` responde de imediato mantendo abertura proativa, memória e chips contextuais.

---

## 2. Sistema de Visitantes em 4 Estágios (Próximo Marco)

Evolução do fluxo de entrada de novos habitantes na vila, substituindo o surgimento imediato por uma progressão orgânica vinculada à infraestrutura e ao relacionamento via chat:

| Estágio | Nome | Duração / Permanência | Gatilhos & Comportamento |
| :--- | :--- | :--- | :--- |
| **1** | **Passagem** | Curta (~1 dia no vale ou oásis) | Viajante ou mercador atravessa a região; aceita conversar com o jogador e realizar trocas simples de recursos. |
| **2** | **Férias** | Alguns dias de descanso | Requer água e abrigo mínimo na vila além de `affinity` positiva construída no Estágio 1; retorna para descansar, gerando pequenas demandas e novas `npc.memories`. |
| **3** | **Temporada** | Ciclo mais longo | Permanência estendida na vila; ajuda temporariamente em tarefas simples enquanto avalia segurança, conforto e ritmo da comunidade. |
| **4** | **Morador Permanente** | Definitiva | Exige alta `affinity` e vaga/cabana disponível; solicita integração definitiva e passa a compor `world.villagers`. |

### Diretrizes de Implementação
- Reaproveitar o mesmo sistema de diálogo, `npc.memories` e `affinity` introduzido na v0.9.2 para sustentar a continuidade entre visitas.
- Garantir persistência dos visitantes recorrentes no save do vale para que retornem nos estágios seguintes mantendo histórico.

---

## 3. Internacionalização (i18n) Completa

### 3.1 Base Implementada (v0.9.2)
- Módulo central criado em `src/i18n/locale.js` com suporte aos idiomas **`pt-BR`**, **`en`** e **`es`**.
- Preferência do usuário persistida em `localStorage` sob a chave `dewfall_lang_v1`.
- Já aplicada na **Landing Hub**, no **Chat NPC** e nas **respostas/chips contextuais**.

### 3.2 Checklist de Migração Gradual
- [ ] **`src/ui/hud.js`:** indicadores de recursos, barra de ferramentas, notificações, tooltips e rótulos de status.
- [ ] **`src/ui/char-editor.js`:** títulos, seletores de espécie/aparência, botões de ação e mensagens de salvamento.
- [ ] **`src/ui/warehouse-modal.js`:** cabeçalhos, categorias de itens, contadores e ações do Armazém Geral.
- [ ] **`src/ui/modals`:** modais auxiliares (configurações, confirmações, álbum/detalhes e fórum).
- [ ] **`villager-catalog.js`:** nomes localizáveis (quando aplicável), títulos, descrições de profissões e traços de personalidade.
- [ ] **`99-dewkeeper-bridge.js`:** mensagens de feedback emitidas pelo motor 3D, avisos de colisão/construção e logs exibidos na UI.

---

## 4. Fauna 3D & Port de Assets do PixelArt

- **Port de assets do projeto `PixelArt`:** trazer modelos voxel/slice já prontos de **gatinhos (em múltiplas variações de cor)** e **galinhas** para povoar a vila e seus arredores, integrando-os ao catálogo e rotina da simulação.
- **Ajuste de proporção vertical (eixo Z) da fauna selvagem:** revisar as escalas e camadas verticais dos modelos de fauna selvagem já presentes para corrigir o achatamento excessivo no eixo Z, garantindo silhuetas mais fiéis em perspectiva isométrica e 3D.

---

## 5. Otimizações de Runtime & Remains v2

### 5.1 Otimizações Aplicadas na v0.9.2
- **Bake escalonado de sprites e avatares:** geração limitada a `<= 1` item por frame (`<= 1/frame`), evitando travamentos (*stutters*) ao carregar vários moradores ou atualizar aparências.
- **Sincronização incremental (`syncDirty`):** substituição de `syncFull` por `syncDirty` em eventos de spawn e upgrade de estruturas, reduzindo trabalho redundante na ponte 3D.
- **Persistência com debounce (`scheduleSaveCheckpoint`):** agrupamento de gravações frequentes de checkpoint para aliviar I/O em `localStorage` e sincronização em nuvem.

### 5.2 Próximas Evoluções
- **Remains v2:** transformar os registros de legado em **marcos e ruínas históricas** exploráveis/visíveis no mapa do vale, preservando memória de ciclos anteriores da vila.
- **Code-splitting no Vite:** dividir chunks pesados (como runtime de IA local/Web Worker, motor 3D e modais secundários) para reduzir o tamanho do bundle inicial e acelerar o primeiro carregamento.
