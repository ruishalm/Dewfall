    // =========================================================================
    // ENGINE: EVENTOS & REGISTRO DE AVATARES
    // A engine só simula e desenha; falas, HUD, sons temáticos e regras de jogo
    // ficam no jogo/exemplo, que escuta estes eventos.
    //
    // Eventos emitidos (payload):
    //   update      { dt, cell }                quadro de física concluído (cell = célula sob o jogador)
    //   fixedStep   { dt }                      passo fixo de 30 Hz (simulações locais do jogo)
    //   renderSlice { z, minVisWx, maxVisWx, minVisWy, maxVisWy }  camada z do terreno, antes das entidades
    //   keydown     { code }                    tecla que a engine não usa (fora do modo edição)
    //   blocked     { reason }                  movimento barrado: 'water' | 'high' | 'jump' | 'prop'
    //   fellOut     { overVoid, inWater }       caiu do mapa e voltou ao último chão seguro
    //   wade        {}                          andando em água rasa
    //   collect     { item, collected, total }  coletável pego
    //   toolPickup  { toolId }                  ferramenta pega do chão
    //   toolEquipped{ toolId, quiet }
    //   pickedUp    { drop }                    detrito carregado (G)
    //   debrisSplash{ drop }                    detrito caiu na água
    //   propCrumbled{ prop, shattered }         prop 'crumble' quebrado
    //   granular    { mat }                     pisou/afundou areia ou neve
    //   fireBurn    { prop }                    jogador encostou no fogo
    //   fireNear    { prop, dist }              jogador perto do fogo
    //   hour        { hour, day }               virou a hora (relógio rodando: setDayLength > 0)
    //   dawn / dusk { day }                     sol cruzou o horizonte (nasceu a leste / se pôs a oeste)
    //   newDay      { day }                     passou da meia-noite
    //   weather     { target }                  setWeather pediu um clima novo
    // =========================================================================
    const engineListeners = Object.create(null);

    function onEngine(name, fn) {
      (engineListeners[name] = engineListeners[name] || []).push(fn);
      return () => offEngine(name, fn);
    }

    function offEngine(name, fn) {
      const ls = engineListeners[name];
      if (!ls) return;
      const i = ls.indexOf(fn);
      if (i >= 0) ls.splice(i, 1);
    }

    function emitEngine(name, data) {
      const ls = engineListeners[name];
      if (!ls || !ls.length) return;
      for (const fn of ls.slice()) fn(data || {});
    }

    // Avatares: player.avatar escolhe o desenhador. A engine traz 'human' e os 'custom_*' do Studio;
    // um jogo registra os seus (ex.: um avatar animal no exemplo em src/examples).
    // fn(ctx) recebe { player, cosA, sinA, bob, depth, hidden } e devolve o topZ desenhado (ou -Infinity).
    const avatarRenderers = Object.create(null);
    function registerAvatarRenderer(kind, fn) { avatarRenderers[kind] = fn; }
