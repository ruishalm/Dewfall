    // =========================================================================
    // ENGINE: GRADE DO MUNDO (HEIGHTFIELD MICRO-VOXEL), MATERIAIS & CONSULTA DE CÉLULA
    // O conteúdo (relevo, biomas, props) vem do jogo/exemplo ou do Studio.
    // =========================================================================
    const STARTUP_T0 = performance.now();
    const mw = WORLD_CFG.gridW;
    const mh = WORLD_CFG.gridH;
    const VOX = WORLD_CFG.vox;
    const HALF_GRID = mw / 2;
    const HALF_WORLD = HALF_GRID * VOX;
    const WORLD_MIN = -HALF_WORLD;
    const WORLD_MAX = HALF_WORLD;

    // Faixa vertical do mundo (humanoide ~27 de altura): até ~2,4 personagens abaixo do mar e ~9,5 acima.
    // O nível do mar continua no 0 (superfície da água em -2 funda / -1 rasa).
    const Z_MIN = -64;
    const TERRAIN_Z_MAX = 256;
    const Z_GRASS_MAX = 260;

    const PLAYER_HEIGHT = 16; // altura de referência da cápsula de física (degraus de 1×H e 2×H)
    const AUTO_STEP_MAX = 5.5; // ~0.35H, sobe colinas orgânicas suavemente andando
    let GRAVITY = 1200;
    let JUMP_VEL = Math.sqrt(2 * GRAVITY * 35.0); // ~35u apex (vence 16u e 32u, bloqueia 48u)

    // Biomas: o jogo registra chaves e nomes (biomeMap guarda o índice). Vazio = sem biomas.
    const BIOME_KEYS = [];
    const BIOME_NAMES = [];
    // Materiais: 0: grass, 1: path, 2: sand, 3: stone, 4: water, 5: bridge, 6: peak, 7: lilypad, 8: shallow
    const MAT_GRASS = 0, MAT_PATH = 1, MAT_SAND = 2, MAT_STONE = 3,
          MAT_WATER = 4, MAT_BRIDGE = 5, MAT_PEAK = 6, MAT_LILYPAD = 7, MAT_SHALLOW = 8;
    function isWetMat(m) { return m === MAT_WATER || m === MAT_SHALLOW; }

    const hmap = new Int16Array(mw * mh);
    const caveFloor = new Int16Array(mw * mh).fill(-32768);
    const caveCeil = new Int16Array(mw * mh).fill(-32768);
    const waterDepth = new Uint8Array(mw * mh); // profundidade de água abaixo de hmap[idx] (bedZ = hmap[idx] - waterDepth[idx])
    const waterfallDropMask = new Uint8Array(mw * mh); // 1 = célula de crista/cortina ativa de cachoeira
    const waterSprings = []; // nascentes persistentes: [{ wx, wy, z }]
    const biomeMap = new Uint8Array(mw * mh);
    const matMap = new Uint8Array(mw * mh);
    // Void: 1 = célula removida do mapa (abismo). Opções por projeto:
    // border 'island' (ilha flutuante com rocha embaixo) | 'cut' (corte seco);
    // fall 'fall' (cai e reaparece) | 'wall' (parede invisível);
    // water 'fall' (cachoeira no abismo) | 'hold' (água segura numa face plana);
    // bg 'sky' | 'abyss' | 'color' (+ bgColor).
    const voidMask = new Uint8Array(mw * mh);
    // Cobertura do solo por célula: nibble baixo = tipo (0 auto, 1 nenhuma, 2 grama baixa, 3 grama alta,
    // 4 capim/matagal, 5 flores, 6 seixos); nibble alto = paleta de flores (0..15)
    const coverMap = new Uint8Array(mw * mh);
    const VOID_CFG = { border: 'island', fall: 'fall', water: 'fall', bg: 'sky', bgColor: '#1E1B4B' };
    const VOID_FLOOR_Z = -6; // altura gravada no hmap de uma célula void: vizinhas desenham parede rasa (não até o fundo do mundo)
    const cliffMask = new Uint8Array(mw * mh);
    const shadowMask = new Uint8Array(mw * mh); // 0..100 escurecimento de sombra estática
    const noGrassMask = new Uint8Array(mw * mh);
    const standableMap = new Uint8Array(mw * mh); // 1 = plataforma/solo pisável (>= ~3.7×3.7 micro-voxels de área), 0 = borda/degrau estreito de falésia
    const cliffTopMap = new Int16Array(mw * mh);  // Altura do topo da falésia vizinha (para bloqueio e HUD precisos)

    function worldToGrid(wx, wy) {
      return {
        mx: Math.floor(wx / VOX + HALF_GRID),
        my: Math.floor(wy / VOX + HALF_GRID)
      };
    }

    function gridToWorld(mx, my) {
      return {
        wx: (mx - HALF_GRID + 0.5) * VOX,
        wy: (my - HALF_GRID + 0.5) * VOX
      };
    }

    function getCellAt(wx, wy) {
      const mx = Math.floor(wx / VOX + HALF_GRID);
      const my = Math.floor(wy / VOX + HALF_GRID);
      if (mx < 0 || my < 0 || mx >= mw || my >= mh) return null;
      const idx = my * mw + mx;
      if (voidMask[idx]) {
        if (VOID_CFG.fall === 'wall') return null;
        return {
          mx, my, idx, h: VOID_FLOOR_Z, mat: MAT_GRASS, waterDepth: 0, bedZ: VOID_FLOOR_Z,
          hasCave: false, caveFloor: -32768, caveCeil: -32768, biomeId: 0, biomeKey: BIOME_KEYS[0], biome: 'Abismo',
          isCliff: false, standable: false, cliffTop: VOID_FLOOR_Z, isVoid: true
        };
      }
      const b = biomeMap[idx];
      const mat = matMap[idx];
      const wd = waterDepth[idx];
      const wet = isWetMat(mat);
      const bedZ = wet ? Math.max(Z_MIN, hmap[idx] - wd) : hmap[idx];
      const solidTop = (wet && wd > 0) ? bedZ : hmap[idx];
      const cf = caveFloor[idx];
      const cc = caveCeil[idx];
      const hasCave = cc > cf && solidTop > cc;
      return {
        mx, my, idx,
        h: hmap[idx],
        mat,
        waterDepth: wd,
        bedZ,
        hasCave,
        caveFloor: cf,
        caveCeil: cc,
        biomeId: b,
        biomeKey: BIOME_KEYS[b],
        biome: BIOME_NAMES[b],
        isCliff: cliffMask[idx] === 1,
        standable: standableMap[idx] === 1,
        cliffTop: cliffTopMap[idx]
      };
    }

    function getHeightAt(wx, wy) {
      const mx = Math.floor(wx / VOX + HALF_GRID);
      const my = Math.floor(wy / VOX + HALF_GRID);
      if (mx < 0 || my < 0 || mx >= mw || my >= mh) return null;
      return hmap[my * mw + mx];
    }

