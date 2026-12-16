# DEWKEEPER *(título provisório em desenvolvimento)*

> Simulador contemplativo de ecossistema vivo, vila modular e comércio em **voxel 3D** sobre a engine própria **3Dish** (HTML5 Canvas 2D *sprite stacking*, sem WebGL) — projetado como **Mobile-First PWA**.

- **Jogue ao vivo:** [https://play-dewfall.web.app](https://play-dewfall.web.app)
- **Estado atual:** `v0.9.10` / `v0.9.11` · **57/57** testes passando

---

## Principais Sistemas

### Mundo Voxel 3D & Clima
- **Geração procedural de relevo:** quatro formatos de vale selecionáveis (`Bacia Circular`, `Vale Alongado`, `Cânion Aberto` e `Bacia Dupla`) com leito de rio (*wadi*), lago seco, dunas e afloramentos rochosos.
- **Câmera orbital 360°:** visualização isométrica em *sprite stacking* sobre a engine **3Dish** sem dependência de WebGL.
- **Ciclo dia/noite unificado de 20h:** amanhecer às `05:00` e pôr do sol às `15:00` no relógio do jogo, com opção de descanso até o amanhecer oferecendo crescimento ecológico `2×` durante a noite.
- **Clima dinâmico e vento 360°:** transição entre seca, orvalho matinal, chuva e tempestades de areia, com vento rotativo que adveciona fogo, dispersa sementes e exige quebra-ventos.

### Ecologia & 6 Eras da Biosfera
- **Ciclo hídrico vivo:** lençol freático/aquífero por região, poço reabastecível, nascente despertável no oásis e solo hidrofóbico na areia seca contrastando com retenção esponjosa no solo vivo.
- **6 Eras da Biosfera:** progressão contínua da paisagem (*Semente no Pó → Broto da Esperança → Oásis Desperto → Mata Ciliar → Vale Verdejante → Santuário Vivo*).
- **Flora nativa e arbustos especializados:** espécies arbóreas nativas (`Aroeira`, `Algaroba`, `Cipreste`, `Salgueiro`) além de `Árvore` e `Arbusto` comuns, somadas a arbustos especializados (`Baga` para alimento, `Cerca-viva` para barreira autossustentável e `Suculenta` como micro-oásis).
- **Redes vegetais, fogo e cultivo:** plantas conectadas formam redes de resistência à seca; árvores adultas puxam umidade do aquífero; galhos/podas rendem lenha para fogueiras aquecedoras (cujas cinzas adubam o solo) e canteiros produzem alimento e palha.
- **Fauna por era e pets da vila:** **galinha companheira inicial que bota ovos**, mais de 15 espécies de fauna catalogáveis ao longo das eras (21 entradas no Álbum de Fauna entre insetos, aquáticos, répteis, aves e mamíferos) e gatos da vila desbloqueados a partir de 10+ moradores.

### Vila Modular, Interiores & Armazém Visual
- **Urbanismo em grid modular (`9×9`):** quarteirões planejados ao redor do oásis com lotes `1×1`, `1×2`, `2×1` e `2×2`, além de rotação completa de lotes `2×1` (`R`) para moradias e quebra-ventos.
- **Evolução de moradias em 5 níveis:** `Tenda de Palha → Cabana de Palha → Casa de Madeira → Casa de Adobe → Casa de Pedra`, com obra conduzida pelo Construtor.
- **Oficinas de profissão:** especializações de moradores e oficinas integradas como Carvoaria, Forno, Forja, Cantaria e Carpintaria, com árvore de técnicas pesquisáveis.
- **Armazém Geral `2×2`:** estoque físico externo em 3D com prateleiras e paletes configuráveis refletindo os recursos reais da vila.
- **Estradas orgânicas e pontes:** o pisoteio contínuo transforma rotas sugeridas em estradas (`Picada → Trilha → Caminho → Estradinha → Calçada`) e evolui travessias em 5 estágios (`Vau → Pinguela → Ponte de Madeira → Ponte Reforçada → Ponte de Pedra`).
- **Interiores navegáveis:** casas (a partir do nível 1) e oficinas possuem ambiente interno visitável com mobília posicionável, pontuação de conforto, espelho de visual e cama para descanso.

### Aldeões, Visitantes, Diretor & Chat com IA
- **Álbum de 200 aldeões únicos:** 5 espécies (`Humano`, `Lobinho`, `Porquinho`, `Lagarto`, `Chifrudo`), 16 personalidades MBTI, raridades, traços e vínculos (casais e trisais), além de viajantes procedurais.
- **Visitantes e refugiados:** visitantes com recrutamento em 1–6 estágios no acampamento e refugiados que buscam abrigo durante tempestades de areia.
- **Diretor da Vila (`src/sim/npc-director.js`):** regula o ritmo de chegada de visitantes, refugiados e caravanas, além de alimentar fofocas contextuais baseadas nos eventos do vale.
- **Chat por proximidade & IA híbrida:** motor determinístico **Micro-RAG** (`src/sim/npc-dialogue.js`) + Orquestrador de intenções/ações para respostas instantâneas, com suporte opcional a LLM local direto no navegador (`Qwen2.5-0.5B-Instruct` via `@huggingface/transformers` em WebGPU/WASM via Web Worker).

### Comércio de Caravanas & Colecionáveis
- **6 mercadores nomeados:** cada caravana tem estilo e personalidade próprios, operando em um eixo `Boa Vontade × Malícia` com três ações de negociação (*Troca Justa*, *Presente* e *Pechincha*).
- **Visual evolutivo de caravana:** camelo e tenda/tapete nas eras iniciais do deserto, evoluindo para carroça com mula nas Eras 3–6.
- **Expedições e 18 colecionáveis:** recrutamento de mercadores para expedições passivas e catálogo com **18 colecionáveis** divididos em esculturas externas, tapetes/artesanatos, quadros e chapéus raros.

### Mobile-First, Nuvem & Vestígios
- **Mobile-First & Customização:** joystick analógico virtual e botão de pulo no toque, editor visual do Guardião (espécie, pele, cabelo, chapéu e vestes) e suporte multilíngue (`PT-BR` / `EN` / `ES`).
- **Persistência na nuvem:** Firebase Hosting, Firebase Auth (Google Sign-In e Convidado/Anônimo) e Cloud Firestore com **3 slots na nuvem** e fórum assíncrono da comunidade.
- **Mecânica de Vestígios (*Remains*):** ao enfrentar um colapso ou optar por recomeçar no mesmo vale, a nova jornada herda ruínas de cabanas, fogueiras e marcas históricas do ciclo anterior.

---

## Controles

| Tecla / Controle | Ação |
| :--- | :--- |
| `WASD` / Setas | Mover Guardião *(ou Joystick analógico virtual no mobile)* |
| `Q` / `E` | Girar câmera orbital |
| `F` | Interagir *(abrir Banca da Caravana, pegar ovos, entrar e dormir em casas)* |
| `R` | Rotacionar construção e lote inteiro (`Cabana`, `Quebra-vento`, `Lote Social`) |
| `Enter` | Abrir / focar chat com NPCs próximos |
| `1` – `5` | Atalhos de ferramentas (`1` Água, `2` Plantar, `3` Machado, `4` Coleta, `5` Construir) |
| `Esc` | Fechar janelas / sair do interior / cancelar ação |

---

## Estrutura do Projeto

```text
DewKeeper/
├── src/
│   ├── sim/            # Simulação pura em ES Modules (mundo, clima, flora, vila, comércio, diretor, Micro-RAG)
│   ├── ai/             # Provedor de diálogo e Web Worker do LLM local (@huggingface/transformers)
│   ├── render/         # Adaptador 3Dish, renderizador de interiores, modelos voxel e retratos
│   ├── ui/             # Hub inicial, HUD responsivo/mobile, modal de caravana, chat NPC e editor de visual
│   ├── services/       # Firebase client, Auth, Cloud Saves (3 slots) + localStorage e fórum da comunidade
│   ├── i18n/           # Localização PT-BR / EN / ES e preferências de idioma/IA local
│   ├── audio/          # Trilha e efeitos sonoros procedurais (dewkeeper-audio.js)
│   └── main.js         # Loop principal, bindings de entrada e orquestração HUD ↔ simulação ↔ render
├── public/
│   ├── engine/         # Engine 3Dish (Canvas 2D sprite stacking) + módulos específicos de ponte DewKeeper
│   ├── assets/         # Pacotes de voxels pré-processados (fauna, pets, props e estúdio)
│   └── worker/         # Web Worker de baking de fatias voxel
├── tests/              # Suíte de testes automatizados (água, flora, clima e vila)
├── docs/               # GDD, notas de design e roadmaps (inclui docs/gdd/dewkeeper.md)
├── prototypes/         # Protótipos auxiliares (ex.: Laboratório Musical)
└── scripts/            # Scripts de sincronização da engine e baking de assets
```

---

## Desenvolvimento & Testes

```bash
# Instalar dependências
npm install

# Rodar servidor de desenvolvimento (Vite)
npm run dev

# Executar a suíte de testes (57 testes no Node test runner)
npm test

# Gerar build de produção
npm run build

# Publicar no Firebase Hosting
npx firebase deploy --only hosting
```

---

## Documentação

- [GDD Completo — docs/gdd/dewkeeper.md](docs/gdd/dewkeeper.md)
- [Laboratório Musical — prototypes/music-lab.html](prototypes/music-lab.html)
