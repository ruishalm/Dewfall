# DewKeeper — Plano de Ação (Pós-v0.7.6 → v0.8+)

Documento vivo das próximas entregas e decisões alinhadas após a publicação da **v0.7.6** (`play-dewfall.web.app`).  
Referência base do ecossistema e histórico: [`docs/gdd/dewkeeper.md`](./dewkeeper.md).

---

## Bloco A — Higiene, Documentação & Suítes de Teste por Domínio
- [x] **A1 — Documentar regras vivas fora do código:** Consolidar constantes e regras atuais de Pisoteio/Calçada (§7.14), menu Construir em 5 abas + Desfazer (§7.15), Aura das árvores, Cruz dos arbustos em rede e Aura de 10 tiles do Poço (§7.16) em `docs/gdd/dewkeeper.md`.
- [x] **A2 — Documentar este Plano de Ação:** Checklist estruturado por blocos com critérios claros de conclusão (`docs/gdd/plano-acao-v08.md`).
- [x] **A3 — Fragmentar `tests/sim.test.mjs`:** Separar os 30 testes em `tests/helpers.mjs` + 4 arquivos por domínio (`sim-water.test.mjs`, `sim-flora.test.mjs`, `sim-climate.test.mjs`, `sim-village.test.mjs`), mantendo `npm test` (`node --test tests/sim-*.test.mjs`) 30/30 verde.

---

## Bloco B — Pisoteio Suave, Estradas com Velocidade, Pathfinding & "Era dos Arbustos"
- [x] **B1 — Pisoteio gentil no jardim (`trample.js`):**
  - Reduzir `GRASS_LOSS` de `0.2` para `0.04–0.05` para não arrancar a grama ao cuidar do bosque.
  - Recuperação `2×` mais rápida da `Picada` em solo úmido/fértil (`moisture >= 0.25`) ou sob proteção de copa.
- [x] **B2 — Bônus de velocidade por estágio de estrada (`07-physics-movement.js` / bridge / `main.js`):**
  - `Caminho` (`3`): **+15%** de velocidade; `Estradinha` (`4`): **+25%**; `Calçada` (`5`): **+35%**.
  - Criar incentivo real para construir calçadas e seguir rotas traçadas sem cortar canteiros.
- [x] **B3 — Pathfinding ponderado A\* (`src/sim/pathfind.js`):**
  - Substituir o deslocamento em linha reta ao clicar no mapa por busca A\* leve em grid (com orçamento por frame e fallback suave).
  - Contornar rochas, água profunda e estruturas sólidas; reduzir custo de travessia em `Calçada`, `Estradinha` e `Caminho` para o personagem (e futuros aldeões) preferir naturalmente as estradas.
- [x] **B4 — 3 Arbustos Especializados ("Capítulo dos Arbustos" antes das árvores):**
  - **Arbusto de Comida** *(frutífero/bagas)*: gera alimento periódico de base (ponte para sustentar os primeiros moradores antes da roça).
  - **Arbusto Cerca-Viva:** `windShelter` alto + barreira de fogo viva; quando **`X` (`4–5`) ficam alinhados em linha reta** (N–S ou L–O), compartilham captura de orvalho e **se autossustentam de água**.
  - **Arbusto Hídrico / Suculento:** alta retenção (`rainSponge` + `aquiferRegen`); quando **`X` (`4–5`) ficam colados em bloco contíguo**, atingem massa crítica autossustentável e **abrem `1–2` tiles regados/encharcados** no centro (micro-oásis vivo).

---

## Bloco C — Mapa Procedural Configurável, Oásis Central, Rio/Lago & Picking por Entidade
- [x] **C1 — Seletor de Macroforma no Novo Vale:**
  - Jogador escolhe no modal/início o formato do vale (sem RNG cego): *Bacia Circular*, *Vale Alongado*, *Cânion Aberto*, *Bacia Dupla*.
- [x] **C2 — Oásis Central + Poço como Construção/Upgrade:**
  - Trocar o Poço inicial por um **Oásis natural que não seca**, posicionado mais próximo do centro do vale.
  - Transformar o **Poço de Pedra** em construção desbloqueável/fabricável: pode ser erguido em regiões distantes para puxar água local **ou sobre o próprio Oásis para aumentar o rendimento (*yield*) da água**.
- [x] **C3 — Nascente, Rio Ramificado & Lago Seco:**
  - Direção da nascente e serpentear do wadi variam de verdade conforme a seed e macroforma.
  - Suporte a **bifurcação do rio** (quando o relevo da seed abre braços secundários) e bacia de **lago inicialmente seco** que enche gradualmente quando a nascente e o lençol despertam.
- [x] **C4 — Afloramentos, Jazidas & Ruínas Esparsas:**
  - Distribuir pedreiras/afloramentos, manchas férteis e ruínas pelo mapa `270×270` para recompensar exploração.
- [x] **C5 — Ferramenta de Coleta/Quebra (`⛏️`) + Picking por Entidade:**
  - Separar coleta de troncos/gravetos e quebra de pedras/afloramentos do Machado em ferramenta explícita (`⛏️ Coleta/Quebra`).
  - Melhorar raycast/picking na bridge (`99-dewkeeper-bridge.js`) para o jogador poder **clicar diretamente na silhueta/modelo visual da árvore, arbusto, pedra ou prop** em vez de precisar acertar o tile exato da base.

---

## Bloco D — Vila, Roças, Moradores & Nuvem (Pós-Bloco C)
- [x] **D1 — Cultivo / Roças & Comida:** canteiros dedicados separados da flora ambiental; dilema cobertura morta (`palha/feno`) vs colheita.
- [x] **D2 — Moradores com Ofícios & Estradas Orgânicas:** chegada de aldeões ligada a cabanas + comida; aldeões usam o A\* de B3 e pisoteiam rotas da vila; destravar `Carvoaria`, `Forno`, `Ferreiro` e `Caminhos`.
- [x] **D3 — Fauna, Caravanas/Escambo & Persistência em Nuvem:** aves dispersoras, viajantes/trocas assimétricas e ativação das regras em `firestore.rules`.
