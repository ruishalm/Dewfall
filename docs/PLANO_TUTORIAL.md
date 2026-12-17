# Plano de Tutorial Não-Bloqueante — DewKeeper

> Projetado em 2026-12-16 para implementação futura.

## Formato da UI (Zero Bloqueio)
- **Card discreto** no topo direito (abaixo do HUD de recursos), colapsável e com botão **`Pular`**.
- Exibe **1 objetivo por vez** com progresso (`1/5`) e dica contextual automática (**Desktop** vs **Mobile**).
- **Persistência no save:** `world.tutorialStep` (`0..5`, ou `-1` quando pulado/concluído) salvo em `save-store.js` / cloud saves.
- **Não-linear:** se o jogador já cumprir um passo adiantado (ex.: construir a cabana antes do passo 3), avança automaticamente para o próximo pendente.
- **Reabrir:** botão `? Tutorial` no menu de Opções/Ajuda.

---

## Os 5 Passos

| Passo | Objetivo | Condição de Conclusão | Feedback |
| :--- | :--- | :--- | :--- |
| **1. O Oásis** | Encher o balde no poço e regar o solo seco | Balde reabastecido + `3` tiles regados (`💧`) | *"A umidade desperta as primeiras sementes!"* |
| **2. Vida & Ovos** | Plantar seu primeiro broto e pegar um ovo | `1` planta colocada (`🌱`) + `1` ovo coletado (`🥚` / `F` ou pisando) | Apresenta rede verde + galinha companheira |
| **3. Abrigo** | Construir a Cabana (girar lote com `R`) | `1` cabana construída (`🛖`) | Explica a fogueira acoplada à noite |
| **4. Descanso** | Descansar na cabana ao cair da noite (`15h+`) | Dormir 1ª noite (`🛏️` / `F`) | Destaca bônus de **`2×` crescimento noturno** |
| **5. Companhia** | Falar com visitante/aldeão ou negociar na caravana | `1` mensagem no chat (`Enter`) **ou** abrir banca (`🐪` / `F`) | Conclui tutorial com micro-conquista 🎉 |

---

## Adaptação Desktop / Mobile
- **Desktop:** destaca `WASD`, `F`, `R`, `Enter`.
- **Mobile (`pointer: coarse`):** troca automaticamente para instruções de joystick, toque no ícone / tapete e botão `↻`.
