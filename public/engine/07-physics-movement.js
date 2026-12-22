    // =========================================================================
    // 7. ESTADO DO JOGADOR, FÍSICA CONTÍNUA EM MICRO-VOXELS & TRAVEL
    // =========================================================================
    // Ponto de nascimento: o jogo muda com setPlayerSpawn() antes de começar
    const playerSpawn = { x: 0, y: 0 };
    const player = {
      x: 0,
      y: 0,
      z: 0,
      vz: 0,
      groundZ: 0,
      onGround: true,
      coyoteTimer: 0,
      jumpBuffer: 0,
      hurtTimer: 0,
      selfAngle: 0,
      walkPhase: 0,
      isWalking: false,
      walkTarget: null, // { x, y, stopDist, ... } enquanto anda até um ponto (walkPlayerTo)
      idleTimer: 0,
      scale: 1.0,
      avatar: 'human', // ver registerAvatarRenderer (00b-events.js)
      speech: null,
      lastSafeX: 0,
      lastSafeY: 0,
      lastSafeZ: 0,
      maxJumpReached: 0,
      // Sensor à frente: hint = 'ok' | 'shallow' | 'jump' | 'high' | 'water';
      // kind detalha (limit, railing, water, lowCave, wall, solid, shallow, ramp, free, step, cliff); dz = desnível
      obstacleHint: 'ok',
      obstacleKind: 'free',
      obstacleDz: 0
    };

    const particles = [];
    // Partículas seguem o vento com arrasto linear: dv/dt = k·(W·ganho − v).
    // Aceleração inicial ≈ k·ganho·W (≈ igual à antiga), velocidade terminal = ganho·W (antes crescia sem limite).
    const PARTICLE_DRAG = 0.6, PARTICLE_WIND_GAIN = 30;
    const PARTICLE_LEAF_DRAG = 1.2, PARTICLE_LEAF_WIND_GAIN = 22;
    function spawnParticles(wx, wy, wz, count, colors, speed = 28, opts = {}) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = (0.35 + Math.random() * 0.65) * speed;
        particles.push({
          x: wx, y: wy, z: wz,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          vz: opts.vz !== undefined ? opts.vz : (20 + Math.random() * 42),
          life: opts.life !== undefined ? opts.life : (0.42 + Math.random() * 0.32),
          grav: opts.grav !== undefined ? opts.grav : 260,
          isLeaf: !!opts.isLeaf,
          color: colors[i % colors.length],
          size: 2
        });
      }
    }

    function playerSay(text, timer = 140) {
      player.speech = { text, timer };
    }

    const guidedFlags = new Set();
    function guideSpeak(flag, text, timer = 130) {
      if (guidedFlags.has(flag)) return false;
      guidedFlags.add(flag);
      playerSay(text, timer);
      return true;
    }

    function waterSurfZ(cell) {
      if (!cell) return -2;
      if (cell.mat === MAT_SHALLOW) return cell.h < 0 ? -1 : cell.h;
      return cell.h < 0 ? -2 : cell.h;
    }

    function waterBedZ(cell) {
      if (!cell) return -6;
      if (!isWetMat(cell.mat)) return cell.h;
      if (cell.waterDepth > 0) return Math.max(Z_MIN, waterSurfZ(cell) - cell.waterDepth);
      return cell.h;
    }

    function getEffectiveGroundForCell(c, refZ, scale = player.scale || 1) {
      if (!c) return null;
      if (c.hasCave && refZ < c.caveCeil - 4) {
        if (c.caveCeil - c.caveFloor < 10 * scale) return c.h;
        return c.caveFloor;
      }
      return (c.mat === MAT_SHALLOW && c.h >= 0 && c.waterDepth > 0)
        ? Math.max(Z_MIN, c.h - Math.min(2, c.waterDepth))
        : c.h;
    }

    function getEffectiveGroundAt(wx, wy, refZ, scale = player.scale || 1) {
      return getEffectiveGroundForCell(getCellAt(wx, wy), refZ, scale);
    }

    function evaluateSupport(wx, wy, currentZ, onGround) {
      const S = player.scale || 1;
      const r = (onGround ? 2.4 : 3.2) * S;
      const samples = [
        [wx, wy],
        [wx - r, wy], [wx + r, wy],
        [wx, wy - r], [wx, wy + r]
      ];
      let bestH = -999;
      const centerCell = getCellAt(wx, wy);
      const climbAllowed = onGround ? AUTO_STEP_MAX + 0.5 : 2.0;

      for (const [sx, sy] of samples) {
        const br = getBridgeAt(sx, sy);
        if (br) {
          const dz = getBridgeDeckZ(br, sx, sy);
          if (dz <= currentZ + climbAllowed && dz > bestH) {
            bestH = dz;
          }
        }
        const c = getCellAt(sx, sy);
        if (!c) continue;
        const inLowerCave = c.hasCave && (currentZ < c.caveCeil - 4 || (!onGround && player.groundZ < c.caveCeil - 4 && currentZ < c.caveCeil));
        if (!inLowerCave && (c.mat === MAT_WATER || !c.standable)) continue;
        const refZ = inLowerCave ? Math.min(currentZ, c.caveCeil - 5) : currentZ;
        const supH = getEffectiveGroundForCell(c, refZ, S);
        if (supH !== null && supH <= currentZ + climbAllowed) {
          if (supH > bestH) bestH = supH;
        }
      }

      for (const pc of platformColliders) {
        if (pc.disabled) continue;
        const d = Math.hypot(wx - pc.wx, wy - pc.wy);
        const pClimb = onGround ? 4.0 : 1.5;
        if (d <= pc.r && pc.topZ <= currentZ + pClimb) {
          if (pc.topZ > bestH) bestH = pc.topZ;
        }
      }

      return { bestH, centerCell };
    }

    function isPointInPropCollider(px, py, sc, pad = 3.0) {
      if (sc.shape === 'box') {
        const dx = px - sc.wx;
        const dy = py - sc.wy;
        const ca = Math.cos(-(sc.angle || 0));
        const sa = Math.sin(-(sc.angle || 0));
        const lx = dx * ca - dy * sa;
        const ly = dx * sa + dy * ca;
        return Math.abs(lx) < sc.halfW + pad && Math.abs(ly) < sc.halfD + pad;
      }
      return Math.hypot(px - sc.wx, py - sc.wy) < sc.r + pad;
    }

    function checkCollisionAt(nx, ny, playerZ, onGround) {
      if (nx < WORLD_MIN + 6 || nx > WORLD_MAX - 6 || ny < WORLD_MIN + 6 || ny > WORLD_MAX - 6) {
        return { blocked: true, reason: 'high', maxStepH: 999 };
      }

      const mvX = nx - player.x, mvY = ny - player.y;
      const centerBr = getBridgeAt(nx, ny);
      const onCenterBridge = centerBr && playerZ >= getBridgeDeckZ(centerBr, nx, ny) - AUTO_STEP_MAX - 1;

      const curBr = getBridgeAt(player.x, player.y);
      if (curBr && curBr.hasRailings) {
        const curDeckZ = getBridgeDeckZ(curBr, player.x, player.y);
        if (playerZ >= curDeckZ - AUTO_STEP_MAX - 1 && playerZ < curDeckZ + 6) {
          const margin = 3.2;
          const hitsRailing = curBr.axis === 'x'
            ? (ny < curBr.yMin + margin || ny > curBr.yMax - margin)
            : (nx < curBr.xMin + margin || nx > curBr.xMax - margin);
          if (hitsRailing) {
            return { blocked: true, reason: 'prop', maxStepH: curDeckZ + 6 };
          }
        }
      }

      const centerCell = getCellAt(nx, ny);
      const centerInCave = centerCell && centerCell.hasCave && (playerZ < centerCell.caveCeil - 4 || (!onGround && player.groundZ < centerCell.caveCeil - 4 && playerZ < centerCell.caveCeil));
      if (!onCenterBridge && !centerInCave && centerCell && centerCell.mat === MAT_WATER && (onGround || playerZ <= waterSurfZ(centerCell) + 0.3)) {
        return { blocked: true, reason: 'water', maxStepH: waterSurfZ(centerCell) };
      }

      const S = player.scale || 1;
      const r = 2.6 * S;
      const offsets = [[0, 0], [-r, -r], [r, -r], [-r, r], [r, r]];

      const allowedClimb = onGround ? AUTO_STEP_MAX : 1.5;
      let blocked = false;
      let maxBlockingH = -999;
      let propBlocked = false;

      for (const [ox, oy] of offsets) {
        if ((ox !== 0 || oy !== 0) && (ox * mvX + oy * mvY < -0.001)) continue;
        const px = nx + ox, py = ny + oy;
        const pBr = getBridgeAt(px, py);
        if (pBr) {
          const deckZ = getBridgeDeckZ(pBr, px, py);
          if (playerZ >= deckZ - AUTO_STEP_MAX - 1) {
            if (deckZ > playerZ + allowedClimb) {
              blocked = true;
              if (deckZ > maxBlockingH) maxBlockingH = deckZ;
            }
            continue;
          }
        }
        const c = getCellAt(px, py);
        if (!c) {
          blocked = true;
          maxBlockingH = 999;
          continue;
        }
        const inLowerCave = c.hasCave && (playerZ < c.caveCeil - 4 || (!onGround && player.groundZ < c.caveCeil - 4 && playerZ < c.caveCeil));
        if (inLowerCave) {
          const effCaveH = getEffectiveGroundForCell(c, Math.min(playerZ, c.caveCeil - 5), S);
          if (effCaveH > playerZ + allowedClimb) {
            blocked = true;
            if (effCaveH > maxBlockingH) maxBlockingH = effCaveH;
          }
          continue;
        }
        if (c.mat === MAT_WATER) continue;
        if (!c.standable && c.h > player.groundZ + AUTO_STEP_MAX) {
          const wallH = Math.max(c.h, c.cliffTop);
          if (wallH > playerZ + allowedClimb) {
            blocked = true;
            if (wallH > maxBlockingH) maxBlockingH = wallH;
            continue;
          }
        }
        if (c.h > playerZ + allowedClimb) {
          blocked = true;
          if (c.h > maxBlockingH) maxBlockingH = c.h;
        }
      }

      for (const sc of propColliders) {
        if (sc.disabled) continue;
        if (playerZ >= sc.baseZ - 2 && playerZ < sc.baseZ + sc.colH - 1.5) {
          if (isPointInPropCollider(nx, ny, sc, 3.0 * S)) {
            blocked = true;
            propBlocked = true;
            const topH = sc.baseZ + sc.colH;
            if (topH > maxBlockingH) maxBlockingH = topH;
          }
        }
      }

      for (const pc of platformColliders) {
        if (pc.disabled) continue;
        const d = Math.hypot(nx - pc.wx, ny - pc.wy);
        const curD = Math.hypot(player.x - pc.wx, player.y - pc.wy);
        if (d < pc.r + 1.2 * S && d <= curD + 0.05 && playerZ < pc.topZ - 2.0 && playerZ >= pc.baseZ - 4.0) {
          blocked = true;
          if (pc.topZ > maxBlockingH) maxBlockingH = pc.topZ;
        }
      }

      if (blocked) {
        if (propBlocked) {
          return { blocked: true, reason: 'prop', maxStepH: maxBlockingH };
        }
        const diff = maxBlockingH - player.groundZ;
        return {
          blocked: true,
          reason: diff <= PLAYER_HEIGHT * 2.0 + 0.5 ? 'jump' : 'high',
          maxStepH: maxBlockingH
        };
      }
      return { blocked: false, reason: 'ok', maxStepH: playerZ };
    }

    function updateObstacleSensor(dirX, dirY) {
      const S = player.scale || 1;
      const fx = dirX !== 0 || dirY !== 0 ? dirX : -Math.sin(player.selfAngle);
      const fy = dirX !== 0 || dirY !== 0 ? dirY : Math.cos(player.selfAngle);
      const probeX = player.x + fx * (11 * S);
      const probeY = player.y + fy * (11 * S);
      const c = getCellAt(probeX, probeY);
      const curBr = getBridgeAt(player.x, player.y);
      const probeBr = getBridgeAt(probeX, probeY);

      if (!c) {
        setObstacle('high', 'limit', 0);
        return;
      }
      if (curBr && curBr.hasRailings) {
        const curDeckZ = getBridgeDeckZ(curBr, player.x, player.y);
        if (player.groundZ >= curDeckZ - AUTO_STEP_MAX - 1 && player.groundZ < curDeckZ + 6) {
          const hitsRailing = curBr.axis === 'x'
            ? (probeY < curBr.yMin + 3.2 || probeY > curBr.yMax - 3.2)
            : (probeX < curBr.xMin + 3.2 || probeX > curBr.xMax - 3.2);
          if (hitsRailing) {
            setObstacle('jump', 'railing', 0);
            return;
          }
        }
      }

      const onProbeBr = probeBr && player.groundZ >= getBridgeDeckZ(probeBr, probeX, probeY) - AUTO_STEP_MAX - 1;
      const onProbeCave = c.hasCave && player.groundZ < c.caveCeil - 4;
      if (!onProbeBr && !onProbeCave && c.mat === MAT_WATER) {
        setObstacle('water', 'water', 0);
        return;
      }
      if (onProbeCave && c.caveCeil - c.caveFloor < 10 * S) {
        setObstacle('high', 'lowCave', 0);
        return;
      }

      for (const sc of propColliders) {
        if (sc.disabled) continue;
        if (player.groundZ < sc.baseZ + sc.colH - 1.5 && isPointInPropCollider(probeX, probeY, sc, 3.2 * S)) {
          setObstacle('high', sc.shape === 'box' ? 'wall' : 'solid', 0);
          return;
        }
      }

      let targetH = onProbeBr
        ? getBridgeDeckZ(probeBr, probeX, probeY)
        : (onProbeCave
          ? c.caveFloor
          : ((!c.standable && c.h > player.groundZ + AUTO_STEP_MAX) ? Math.max(c.h, c.cliffTop) : c.h));
      for (const pc of platformColliders) {
        if (pc.disabled) continue;
        if (Math.hypot(probeX - pc.wx, probeY - pc.wy) <= pc.r + 2.0 * S && pc.topZ > targetH) {
          targetH = pc.topZ;
        }
      }

      const dz = targetH - player.groundZ;
      const curCell = getCellAt(player.x, player.y);
      const onCurBr = curBr && player.groundZ >= getBridgeDeckZ(curBr, player.x, player.y) - AUTO_STEP_MAX - 1;
      if (curCell && curCell.mat === MAT_SHALLOW && !onCurBr && player.onGround && dz <= AUTO_STEP_MAX) {
        setObstacle('shallow', 'shallow', dz);
      } else if (dz <= AUTO_STEP_MAX) {
        setObstacle('ok', dz > 0.5 ? 'ramp' : 'free', dz);
      } else if (dz <= PLAYER_HEIGHT * 2.0 + 0.5) {
        setObstacle('jump', 'step', dz);
      } else {
        setObstacle('high', 'cliff', dz);
      }
    }

    function setObstacle(hint, kind, dz) {
      player.obstacleHint = hint;
      player.obstacleKind = kind;
      player.obstacleDz = dz;
    }

    // =========================================================================
    // 8. CONTROLES, TOUCH & VIEWPORT RESPONSIVO 1:1
    // =========================================================================
    const keys = {};
    let turn = -Math.PI * 0.25;
    let targetTurn = turn;
    // Câmera gira em passos de 45°: parada fica sempre em um dos 8 ângulos (pixel art sem serrilhar em
    // ângulo quebrado; impostores só desses ângulos). Q/E = um passo por toque (segurar continua);
    // arrastar também anda em passos (cada ~70 px = um passo), nunca gira livre.
    const TURN_STEP = Math.PI / 4;
    const snapTurn = (a) => Math.round(a / TURN_STEP) * TURN_STEP;
    const TURN_DRAG_PX = 70;
    let turnDragAcc = 0;
    function dragCameraTurn(dx) {
      if (dx === null) { turnDragAcc = 0; return; }
      turnDragAcc += dx;
      while (Math.abs(turnDragAcc) >= TURN_DRAG_PX) {
        const s = Math.sign(turnDragAcc);
        targetTurn = snapTurn(targetTurn) - s * TURN_STEP;
        turnDragAcc -= s * TURN_DRAG_PX;
      }
    }
    let turnKeyDir = 0, turnHold = 0, turnLastFrame = -1;
    function stepCameraTurn(dt) {
      // editor e jogo podem chamar no mesmo quadro: só a primeira chamada conta
      const now = performance.now();
      if (now - turnLastFrame < 4) return;
      turnLastFrame = now;
      const dir = (keys['KeyQ'] ? 1 : 0) - (keys['KeyE'] ? 1 : 0);
      turnHold = dir && dir === turnKeyDir ? turnHold + dt : 0;
      if (dir && (dir !== turnKeyDir || (turnHold >= 0.32 && Math.abs(targetTurn - turn) < 0.01))) { // segurar: repete a cada passo assentado
        targetTurn = snapTurn(targetTurn) + dir * TURN_STEP;
        if (dir === turnKeyDir) turnHold = 0.12;
      }
      turnKeyDir = dir;
      const d = targetTurn - turn;
      const v = Math.max(2.2, Math.abs(d) * 9) * dt; // rápido no começo, assenta no fim (~0,2 s por passo)
      turn = Math.abs(d) <= v ? targetTurn : turn + Math.sign(d) * v;
    }
    let squash = 0.72;
    let camX = player.x;
    let camY = player.y;
    let camZ = player.z;
    let blockedCooldown = 0;

    const canvas = document.getElementById('viewport');
    const ctx = canvas.getContext('2d');
    const lowCanvas = document.createElement('canvas');
    const lowCtx = lowCanvas.getContext('2d');
    const entityCanvas = document.createElement('canvas');
    const entityCtx = entityCanvas.getContext('2d');
    const entitySilCanvas = document.createElement('canvas');
    const entitySilCtx = entitySilCanvas.getContext('2d');

    let LOW_W = 480;
    let LOW_H = 300;
    let pixelScale = 3;
    let camZoom = 1.0;
    let CAM_ZOOM_MIN = 0.35; // mundo infinito sobe isto: afastado demais, a beirada da janela de chunks apareceria
    let viewW = window.innerWidth;
    let viewH = window.innerHeight;
    let dpr = 1;

    function syncZoomUi() {
      const btnReset = document.getElementById('btnZoomReset');
      if (btnReset) btnReset.textContent = `${Math.round(camZoom * 100)}%`;
    }

    function setCamZoom(newZoom) {
      const v = Number.isFinite(newZoom) ? newZoom : 1.0;
      camZoom = Math.max(CAM_ZOOM_MIN, Math.min(3.0, +v.toFixed(4)));
      handleResize();
      syncZoomUi();
      return camZoom;
    }

    function getEffectiveDpr() {
      const coarse = typeof window !== 'undefined' && (
        (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
        (typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''))
      );
      return coarse ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    }

    function stepZoomByPixel(dir) {
      const curDpr = getEffectiveDpr();
      const baseScale = Math.max(2, Math.min(4, Math.floor(Math.min(viewW, viewH) / 260) || 2));
      const minPhys = Math.max(1, Math.ceil(CAM_ZOOM_MIN * baseScale * curDpr));
      const maxPhys = Math.max(minPhys, Math.floor(3.0 * baseScale * curDpr));
      const curPhys = Math.max(minPhys, Math.min(maxPhys, Math.round(baseScale * camZoom * curDpr)));
      const nextPhys = Math.max(minPhys, Math.min(maxPhys, curPhys + (dir > 0 ? 1 : -1)));
      return setCamZoom(nextPhys / (baseScale * curDpr));
    }

    function adjustCamZoom(delta) {
      return setCamZoom(camZoom + (Number.isFinite(delta) ? delta : 0));
    }

    function handleResize() {
      dpr = getEffectiveDpr();
      const host = canvas.parentElement;
      viewW = (host && host.clientWidth > 0) ? host.clientWidth : window.innerWidth;
      viewH = (host && host.clientHeight > 0) ? host.clientHeight : window.innerHeight;
      const baseScale = Math.max(2, Math.min(4, Math.floor(Math.min(viewW, viewH) / 260) || 2));
      // Escala inteira em pixels físicos evita pixels irregulares no zoom e em displays 125%/150%
      const physScale = Math.max(1, Math.min(20, Math.round(baseScale * camZoom * dpr)));
      pixelScale = physScale / dpr;
      LOW_W = Math.max(64, Math.ceil((viewW * dpr) / physScale));
      LOW_H = Math.max(64, Math.ceil((viewH * dpr) / physScale));

      for (const [cv, cx] of [[lowCanvas, lowCtx], [entityCanvas, entityCtx], [entitySilCanvas, entitySilCtx]]) {
        cv.width = LOW_W;
        cv.height = LOW_H;
        cx.imageSmoothingEnabled = false;
      }

      canvas.width = Math.round(viewW * dpr);
      canvas.height = Math.round(viewH * dpr);
      canvas.style.width = viewW + 'px';
      canvas.style.height = viewH + 'px';
    }
    window.addEventListener('resize', handleResize);
    handleResize();
    syncZoomUi();

    canvas.addEventListener('wheel', (e) => {
      if (e.preventDefault) e.preventDefault();
      if (e.deltaY < 0) stepZoomByPixel(1);
      else if (e.deltaY > 0) stepZoomByPixel(-1);
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
      const modelerEl = document.getElementById('modelerView');
      if (modelerEl && modelerEl.classList && modelerEl.classList.contains('show')) return;

      const code = e.code;
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === '+' || e.key === '=' || code === 'Equal' || code === 'NumpadAdd') {
          if (e.preventDefault) e.preventDefault();
          setCamZoom(camZoom * 1.15);
          return;
        } else if (e.key === '-' || e.key === '_' || code === 'Minus' || code === 'NumpadSubtract') {
          if (e.preventDefault) e.preventDefault();
          setCamZoom(camZoom / 1.15);
          return;
        } else if (e.key === '0' || (code === 'Digit0' && !e.shiftKey) || code === 'Numpad0') {
          if (e.preventDefault) e.preventDefault();
          setCamZoom(1.0);
          return;
        }
      }

      keys[code] = true;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
        if (e.preventDefault) e.preventDefault();
      }
      if (window.__STUDIO_EDIT_MODE__) return;
      if (code === 'Space') {
        player.jumpBuffer = 0.13;
      } else if (code === 'KeyR') {
        if (ENGINE_TUNING.builtinActions) triggerAction();
      } else if (code === 'KeyF') {
        if (ENGINE_TUNING.builtinActions && !throwCarriedItem()) triggerAction();
      } else if (code === 'KeyG') {
        pickOrDropItem();
      } else if (code === 'KeyC') {
        resetPlayerToSpawn();
      } else {
        emitEngine('keydown', { code });
      }
    });
    window.addEventListener('keyup', (e) => {
      keys[e.code] = false;
    });

    document.querySelectorAll('.touch-btn[data-key]').forEach(btn => {
      const k = btn.dataset.key;
      btn.addEventListener('pointerdown', (e) => { e.preventDefault(); keys[k] = true; });
      btn.addEventListener('pointerup',   (e) => { e.preventDefault(); keys[k] = false; });
      btn.addEventListener('pointercancel', () => { keys[k] = false; });
      btn.addEventListener('pointerleave',  () => { keys[k] = false; });
    });
    const btnTouchJump = document.getElementById('btnTouchJump');
    if (btnTouchJump) btnTouchJump.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      player.jumpBuffer = 0.14;
    });

    function teleportToWorld(wx, wy, msg = null, zOverride = null) {
      const br = getBridgeAt(wx, wy);
      const c = getCellAt(wx, wy);
      if (player.walkTarget) cancelPlayerWalk('host');
      player.x = wx;
      player.y = wy;
      const gz = zOverride !== null ? zOverride : (br ? getBridgeDeckZ(br, wx, wy) : (c ? c.h : 0));
      player.z = gz;
      player.vz = 0;
      player.groundZ = gz;
      player.onGround = true;
      player.lastSafeX = wx;
      player.lastSafeY = wy;
      player.lastSafeZ = gz;
      player.maxJumpReached = gz;
      camX = player.x;
      camY = player.y;
      camZ = player.z;
      syncWaveOrigin();
      refreshWaterObstaclesCache();
      if (msg) playerSay(msg, 125);
    }

    function setPlayerSpawn(wx, wy, msg = null) {
      playerSpawn.x = wx;
      playerSpawn.y = wy;
      playerSpawn.msg = msg;
    }

    function resetPlayerToSpawn() {
      teleportToWorld(playerSpawn.x, playerSpawn.y, playerSpawn.msg || null);
    }

    // -------------------------------------------------------------------------
    // ANDAR ATÉ UM PONTO (clique / pedido do jogo)
    // Um A* numa grade de WALK_GRID unidades acha o caminho (degrau até AUTO_STEP_MAX,
    // sem água funda nem colisor de prop) e o personagem segue os pontos dele com a
    // mesma colisão do teclado. Para ao chegar a stopDist do alvo, ao travar (depois de
    // tentar um novo caminho uma vez), ou quando o jogador usa o teclado.
    // Eventos: 'walkArrived' e 'walkCancelled' { reason: 'input' | 'blocked' | 'replaced' | 'host' }.
    // -------------------------------------------------------------------------
    const WALK_GRID = 4;
    const WALK_MARGIN = 64;
    const WALK_MAX_EXPANSIONS = 9000;
    let walkSeq = 0;

    // altura onde se pisa em (x, y), ou -Infinity se não dá para pisar ali
    function walkGroundZ(x, y, colliders, pad) {
      let z = -Infinity;
      const br = getBridgeAt(x, y);
      if (br) z = getBridgeDeckZ(br, x, y);
      else {
        const c = getCellAt(x, y);
        if (c && !c.isVoid && c.mat !== MAT_WATER) z = c.h;
      }
      if (z === -Infinity) return z;
      for (const sc of colliders) {
        if (z >= sc.baseZ - 2 && z < sc.baseZ + sc.colH - 1.5 && isPointInPropCollider(x, y, sc, pad)) return -Infinity;
      }
      return z;
    }

    // Caminho de (sx, sy, sz) até ficar a stopDist de (tx, ty): lista de pontos { x, y }, ou null.
    function findWalkPath(sx, sy, sz, tx, ty, stopDist) {
      const S = player.scale || 1;
      const pad = 3.0 * S;
      const minX = Math.max(WORLD_MIN + 6, Math.min(sx, tx) - WALK_MARGIN);
      const maxX = Math.min(WORLD_MAX - 6, Math.max(sx, tx) + WALK_MARGIN);
      const minY = Math.max(WORLD_MIN + 6, Math.min(sy, ty) - WALK_MARGIN);
      const maxY = Math.min(WORLD_MAX - 6, Math.max(sy, ty) + WALK_MARGIN);
      const cols = Math.floor((maxX - minX) / WALK_GRID) + 1;
      const rows = Math.floor((maxY - minY) / WALK_GRID) + 1;
      const n = cols * rows;
      const near = propColliders.filter((sc) => !sc.disabled &&
        sc.wx > minX - 48 && sc.wx < maxX + 48 && sc.wy > minY - 48 && sc.wy < maxY + 48);

      const nodeZ = new Float32Array(n).fill(NaN);
      const zAt = (k) => {
        let z = nodeZ[k];
        if (z !== z) {
          z = walkGroundZ(minX + (k % cols) * WALK_GRID, minY + Math.floor(k / cols) * WALK_GRID, near, pad);
          nodeZ[k] = z;
        }
        return z;
      };
      const kx = (k) => minX + (k % cols) * WALK_GRID;
      const ky = (k) => minY + Math.floor(k / cols) * WALK_GRID;
      const toTarget = (k) => Math.hypot(kx(k) - tx, ky(k) - ty);

      const sCol = Math.max(0, Math.min(cols - 1, Math.round((sx - minX) / WALK_GRID)));
      const sRow = Math.max(0, Math.min(rows - 1, Math.round((sy - minY) / WALK_GRID)));
      const start = sRow * cols + sCol;
      nodeZ[start] = sz; // onde o jogador está, dá para estar

      const g = new Float32Array(n).fill(Infinity);
      const from = new Int32Array(n).fill(-1);
      const closed = new Uint8Array(n);
      const heap = []; // [f, k], min-heap
      const push = (f, k) => {
        heap.push([f, k]);
        let i = heap.length - 1;
        while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
      };
      const pop = () => {
        const top = heap[0], last = heap.pop();
        if (heap.length) {
          heap[0] = last;
          let i = 0;
          for (;;) {
            const l = 2 * i + 1, r = l + 1;
            let m = i;
            if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
            if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
            if (m === i) break;
            [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
          }
        }
        return top;
      };
      const h = (k) => Math.max(0, toTarget(k) - stopDist);
      const canStep = (zFrom, k) => { const z = zAt(k); return z !== -Infinity && z - zFrom <= AUTO_STEP_MAX; };

      g[start] = 0;
      push(h(start), start);
      let goal = -1;
      let expansions = 0;
      while (heap.length && expansions < WALK_MAX_EXPANSIONS) {
        const [, k] = pop();
        if (closed[k]) continue;
        closed[k] = 1;
        expansions++;
        if (toTarget(k) <= stopDist) { goal = k; break; }
        const c = k % cols, r = (k / cols) | 0, z = zAt(k);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nc = c + dx, nr = r + dy;
            if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
            const nk = nr * cols + nc;
            if (closed[nk] || !canStep(z, nk)) continue;
            // diagonal não corta quina: os dois vizinhos retos também precisam estar livres
            if (dx && dy && (!canStep(z, r * cols + nc) || !canStep(z, nr * cols + c))) continue;
            const ng = g[k] + (dx && dy ? WALK_GRID * Math.SQRT2 : WALK_GRID);
            if (ng < g[nk]) { g[nk] = ng; from[nk] = k; push(ng + h(nk), nk); }
          }
        }
      }
      if (goal < 0) return null;

      const nodes = [];
      for (let k = goal; k !== -1; k = from[k]) nodes.push(k);
      nodes.reverse();
      // suaviza: pula para o ponto mais distante que se vê em linha reta
      const clear = (ax, ay, az, bx, by) => {
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 2));
        let z = az;
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          const zs = walkGroundZ(ax + (bx - ax) * t, ay + (by - ay) * t, near, pad);
          if (zs === -Infinity || zs - z > AUTO_STEP_MAX) return false;
          z = zs;
        }
        return true;
      };
      const path = [];
      let ax = sx, ay = sy, az = sz, i = 0;
      while (i < nodes.length - 1) {
        let j = nodes.length - 1;
        while (j > i + 1 && !clear(ax, ay, az, kx(nodes[j]), ky(nodes[j]))) j--;
        ax = kx(nodes[j]); ay = ky(nodes[j]); az = zAt(nodes[j]);
        path.push({ x: ax, y: ay });
        i = j;
      }
      if (!path.length) path.push({ x: kx(goal), y: ky(goal) });
      return path;
    }

    function planWalk(w) {
      w.path = findWalkPath(player.x, player.y, player.z, w.x, w.y, w.stopDist) || [{ x: w.x, y: w.y }];
      w.pathIdx = 0;
      w.bestDist = Infinity;
      w.stuckT = 0;
    }

    function walkPlayerTo(wx, wy, opts = {}) {
      if (!Number.isFinite(wx) || !Number.isFinite(wy)) return 0;
      if (player.walkTarget) cancelPlayerWalk('replaced');
      if (player.pose) standUpFromPose();
      const id = ++walkSeq;
      const w = {
        id, x: wx, y: wy,
        stopDist: Math.max(1, Number.isFinite(opts.stopDist) ? opts.stopDist : 3),
        onArrive: typeof opts.onArrive === 'function' ? opts.onArrive : null,
        onCancel: typeof opts.onCancel === 'function' ? opts.onCancel : null,
        path: null,
        pathIdx: 0,
        replanned: false,
        bestDist: Infinity,
        stuckT: 0
      };
      planWalk(w);
      player.walkTarget = w;
      return id;
    }

    function cancelPlayerWalk(reason = 'host') {
      const w = player.walkTarget;
      if (!w) return false;
      player.walkTarget = null;
      emitEngine('walkCancelled', { id: w.id, x: w.x, y: w.y, reason });
      if (w.onCancel) w.onCancel(reason);
      return true;
    }

    function finishPlayerWalk() {
      const w = player.walkTarget;
      if (!w) return;
      player.walkTarget = null;
      emitEngine('walkArrived', { id: w.id, x: w.x, y: w.y });
      if (w.onArrive) w.onArrive();
    }

    // Ponto do chão sob o cursor (coordenadas de mundo), ou null.
    function pickGroundAtClient(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      if (!(rect.width > 0 && rect.height > 0)) return null;
      const px = ((clientX - rect.left) / rect.width) * LOW_W;
      const py = ((clientY - rect.top) / rect.height) * LOW_H;
      const cosA = Math.cos(turn);
      const sinA = Math.sin(turn);
      for (let z = TERRAIN_Z_MAX; z >= Z_MIN; z -= 1) {
        const g = unprojectToGrid(px, py, z, cosA, sinA);
        const wx = (g.gx - HALF_GRID) * VOX;
        const wy = (g.gy - HALF_GRID) * VOX;
        const c = getCellAt(wx, wy);
        if (c && !c.isVoid && c.h >= z) return { wx, wy, z: c.h };
      }
      return null;
    }

    let isDraggingCam = false;
    // Jogo com mira/posicionamento por toque pode desligar o giro por
    // arrastar (ENGINE_TUNING.touchDragRotatesCamera = false): no mobile
    // arrastar posiciona, e a câmera gira por botão/Q/E. Mouse não muda.
    let dragRotatesCam = true;
    let dragStartX = 0;
    let pointerDownX = 0;
    let pointerDownY = 0;
    canvas.addEventListener('pointerdown', (e) => {
      if (window.__STUDIO_EDIT_MODE__) return;
      isDraggingCam = true;
      dragRotatesCam = e.pointerType !== 'touch' || ENGINE_TUNING.touchDragRotatesCamera !== false;
      dragStartX = e.clientX;
      dragCameraTurn(null);
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (window.__STUDIO_EDIT_MODE__) return;
      if (!isDraggingCam) return;
      const dx = e.clientX - dragStartX;
      dragStartX = e.clientX;
      if (dragRotatesCam) dragCameraTurn(dx);
    });
    canvas.addEventListener('pointerup', (e) => {
      if (window.__STUDIO_EDIT_MODE__) return;
      const shortClick = isDraggingCam && Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) < 6;
      if (shortClick && ENGINE_TUNING.clickToMove) {
        const hit = pickGroundAtClient(e.clientX, e.clientY);
        if (hit) walkPlayerTo(hit.wx, hit.wy);
      } else if (shortClick && ENGINE_TUNING.builtinActions) {
        triggerAction();
      }
      isDraggingCam = false;
      dragCameraTurn(null);
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
    });
    canvas.addEventListener('pointercancel', () => {
      isDraggingCam = false;
      dragCameraTurn(null);
    });

    // =========================================================================
    // 9. UPDATE FÍSICO, DESLIZAMENTO TANGENCIAL (±35°) & NPCS
    // =========================================================================
    function updateNPCs(dt) {
      for (const npc of npcs) {
        npc.timer -= dt;
        if (npc.timer <= 0) {
          npc.moving = !npc.moving;
          npc.timer = npc.moving ? (1.2 + Math.random() * 1.5) : (0.9 + Math.random() * 1.3);
          if (npc.moving) {
            const toHomeX = npc.homeX - npc.x;
            const toHomeY = npc.homeY - npc.y;
            const ang = (Math.hypot(toHomeX, toHomeY) > npc.roamR)
              ? Math.atan2(toHomeY, toHomeX)
              : Math.random() * Math.PI * 2;
            npc.dirX = Math.cos(ang);
            npc.dirY = Math.sin(ang);
          }
        }
        if (npc.moving) {
          const sp = npc.kind === 'chicken' ? 20 : 25;
          const nx = npc.x + npc.dirX * sp * dt;
          const ny = npc.y + npc.dirY * sp * dt;
          const c = getCellAt(nx, ny);
          const npcEffH = c ? getEffectiveGroundForCell(c, npc.z, npc.scale || 1) : null;
          const npcInCave = c && c.hasCave && npc.z < c.caveCeil - 4;
          if (c && npcEffH !== null && (npcInCave || !isWetMat(c.mat)) && Math.abs(npcEffH - npc.z) <= 5.5) {
            let hitProp = false;
            for (const sc of propColliders) {
              if (sc.disabled) continue;
              if (isPointInPropCollider(nx, ny, sc, 3.5)) { hitProp = true; break; }
            }
            if (!hitProp) {
              npc.x = nx;
              npc.y = ny;
              npc.z = npcEffH;
            } else {
              npc.dirX = -npc.dirX;
              npc.dirY = -npc.dirY;
            }
          } else {
            npc.dirX = -npc.dirX;
            npc.dirY = -npc.dirY;
          }
          const desired = npc.kind === 'chicken'
            ? Math.atan2(npc.dirY, npc.dirX)
            : Math.atan2(-npc.dirX, npc.dirY);
          let diff = desired - npc.selfAngle;
          while (diff < -Math.PI) diff += Math.PI * 2;
          while (diff > Math.PI) diff -= Math.PI * 2;
          npc.selfAngle += diff * Math.min(1, dt * 8);
          npc.walkPhase += dt * (npc.kind === 'chicken' ? 9 : 13);
        }
        if (npc.speech && npc.speech.timer > 0) npc.speech.timer--;
      }
    }

    let shallowStepTimer = 0;
    let shallowSplashTimer = 0;
    let shallowRippleTimer = 0;

    // pose: { type: 'sit'|'lie', x, y, z, angle, exitX, exitY, exitZ } — quem põe é a camada de jogo (interações)
    function standUpFromPose() {
      const p = player.pose;
      if (!p) return;
      player.pose = null;
      player.x = p.exitX; player.y = p.exitY; player.z = p.exitZ; player.vz = 0;
      if (typeof window !== 'undefined' && typeof window.__onPoseEnd === 'function') window.__onPoseEnd(p);
    }

    function updatePhysics(dt) {
      fluidTime += dt;
      stepSky(dt);
      if (shallowStepTimer > 0) shallowStepTimer = Math.max(0, shallowStepTimer - dt);
      if (shallowSplashTimer > 0) shallowSplashTimer = Math.max(0, shallowSplashTimer - dt);
      if (shallowRippleTimer > 0) shallowRippleTimer = Math.max(0, shallowRippleTimer - dt);
      for (let i = windImpulses.length - 1; i >= 0; i--) {
        windImpulses[i].life -= dt;
        if (windImpulses[i].life <= 0) windImpulses.splice(i, 1);
      }

      player.idleTimer += dt;
      if (player.hurtTimer > 0) player.hurtTimer = Math.max(0, player.hurtTimer - dt);
      if (blockedCooldown > 0) blockedCooldown -= dt;
      if (actionCooldown > 0) actionCooldown = Math.max(0, actionCooldown - dt);
      if (swingTimer > 0) swingTimer = Math.max(0, swingTimer - dt);
      if (shakeTimer > 0) shakeTimer = Math.max(0, shakeTimer - dt);

      stepCameraTurn(dt);

      updateNPCs(dt);

      let ix = 0, iy = 0;
      if (keys['KeyW'] || keys['ArrowUp']) iy -= 1;
      if (keys['KeyS'] || keys['ArrowDown']) iy += 1;
      if (keys['KeyA'] || keys['ArrowLeft']) ix -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) ix += 1;

      // sentado/deitado: andar ou pular levanta (volta para onde estava antes de sentar)
      if (player.pose) {
        if (ix || iy || player.jumpBuffer > 0) { standUpFromPose(); player.jumpBuffer = 0; }
        ix = 0; iy = 0;
      }

      // andar até um ponto: o teclado tem prioridade e cancela
      if (player.walkTarget && (ix || iy)) cancelPlayerWalk('input');
      let walkDirX = 0, walkDirY = 0;
      if (player.walkTarget && !player.pose) {
        const w = player.walkTarget;
        if (Math.hypot(w.x - player.x, w.y - player.y) <= w.stopDist) {
          finishPlayerWalk();
        } else {
          // próximo ponto do caminho (passa para o seguinte ao chegar perto)
          let pt = w.path[w.pathIdx];
          while (w.pathIdx < w.path.length - 1 && Math.hypot(pt.x - player.x, pt.y - player.y) < 2.5) {
            w.pathIdx++; pt = w.path[w.pathIdx]; w.bestDist = Infinity; w.stuckT = 0;
          }
          const wdx = pt.x - player.x;
          const wdy = pt.y - player.y;
          const wd = Math.hypot(wdx, wdy);
          // travado: a distância ao ponto não cai por 0,7 s. Tenta um caminho novo uma vez.
          if (wd < w.bestDist - 0.5) { w.bestDist = wd; w.stuckT = 0; }
          else w.stuckT += dt;
          if (w.stuckT > 0.7 || wd < 0.5) {
            if (!w.replanned) { w.replanned = true; planWalk(w); }
            else cancelPlayerWalk('blocked');
          } else {
            walkDirX = wdx / wd; walkDirY = wdy / wd;
          }
        }
      }

      const ilen = Math.hypot(ix, iy);
      const walking = ilen > 0 || walkDirX !== 0 || walkDirY !== 0;
      let moveWorldX = 0, moveWorldY = 0;
      if (walking) {
        if (ilen > 0) {
          ix /= ilen;
          iy /= ilen;
          const cosA = Math.cos(turn);
          const sinA = Math.sin(turn);
          moveWorldX = ix * cosA + iy * sinA;
          moveWorldY = -ix * sinA + iy * cosA;
        } else {
          moveWorldX = walkDirX;
          moveWorldY = walkDirY;
        }
        player.isWalking = true;

        const desiredAngle = Math.atan2(-moveWorldX, moveWorldY);
        let diff = desiredAngle - player.selfAngle;
        while (diff < -Math.PI) diff += Math.PI * 2;
        while (diff > Math.PI) diff -= Math.PI * 2;
        player.selfAngle += diff * Math.min(1, dt * 18);
      } else {
        player.isWalking = false;
      }

      const isSprinting = !!(keys['ShiftLeft'] || keys['ShiftRight']);
      const tunedSpeed = isSprinting ? ENGINE_TUNING.playerSprintSpeed : ENGINE_TUNING.playerWalkSpeed;
      const baseSpeed = Number.isFinite(tunedSpeed) && tunedSpeed > 0
        ? tunedSpeed
        : (isSprinting ? 205 : 124);
      const preCell = getCellAt(player.x, player.y);
      const preBr = getBridgeAt(player.x, player.y);
      const onPreBr = preBr && player.z >= getBridgeDeckZ(preBr, player.x, player.y) - AUTO_STEP_MAX - 1;
      const isWadingPre = !onPreBr && player.onGround && preCell && preCell.mat === MAT_SHALLOW;
      const wadingDrag = isWadingPre ? 0.86 : 1.0;
      const roadSpeedMul = (typeof ENGINE_TUNING !== 'undefined' && Number.isFinite(ENGINE_TUNING.moveSpeedMul))
        ? ENGINE_TUNING.moveSpeedMul
        : 1.0;
      const speed = (player.onGround ? baseSpeed : Math.round(baseSpeed * 0.85)) * wadingDrag * roadSpeedMul;
      if (walking) {
        const dx = moveWorldX * speed * dt;
        const dy = moveWorldY * speed * dt;
        let moved = false;
        let blockedNow = null;

        const checkX = dx !== 0 ? checkCollisionAt(player.x + dx, player.y, player.z, player.onGround) : { blocked: false };
        if (dx !== 0 && !checkX.blocked) {
          player.x += dx;
          moved = true;
        } else if (dx !== 0) {
          blockedNow = checkX;
        }

        const checkY = dy !== 0 ? checkCollisionAt(player.x, player.y + dy, player.z, player.onGround) : { blocked: false };
        if (dy !== 0 && !checkY.blocked) {
          player.y += dy;
          moved = true;
        } else if (dy !== 0) {
          blockedNow = checkY;
        }

        // Micro-desvio tangencial (±35°) para deslizar suavemente por rochas e margens curvas
        if (!moved) {
          const deg35 = 35 * Math.PI / 180;
          for (const ang of [deg35, -deg35]) {
            const c = Math.cos(ang), s = Math.sin(ang);
            const sdx = (dx * c - dy * s) * 0.85;
            const sdy = (dx * s + dy * c) * 0.85;
            const checkSlide = checkCollisionAt(player.x + sdx, player.y + sdy, player.z, player.onGround);
            if (!checkSlide.blocked) {
              player.x += sdx;
              player.y += sdy;
              moved = true;
              blockedNow = null;
              break;
            }
          }
        }

        if (!moved && blockedNow && blockedCooldown <= 0) {
          if (blockedNow.reason === 'water' || blockedNow.reason === 'high') {
            sfxBlocked();
            blockedCooldown = blockedNow.reason === 'water' ? 0.85 : 0.95;
            emitEngine('blocked', { reason: blockedNow.reason });
          }
        }
      }

      if (player.onGround) player.coyoteTimer = 0.11;
      else player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);

      if (player.jumpBuffer > 0) player.jumpBuffer = Math.max(0, player.jumpBuffer - dt);

      if (player.jumpBuffer > 0 && player.coyoteTimer > 0) {
        player.vz = JUMP_VEL;
        player.onGround = false;
        player.coyoteTimer = 0;
        player.jumpBuffer = 0;
        player.maxJumpReached = player.z;
        sfxJump();
        spawnParticles(player.x, player.y, player.z + 1, 7, ['#FFF8EC', '#E7D8C2'], 22);
        injectWindImpulse(player.x, player.y, -Math.sin(player.selfAngle) * 1.4, Math.cos(player.selfAngle) * 1.4, 36, 0.5);
        const jc = getCellAt(player.x, player.y);
        if (jc && isWetMat(jc.mat)) injectWaterRipple(player.x, player.y, 2.2, 2);
      }

      const wasOnGround = player.onGround;
      const prevZ = player.z;
      // Integração exata para aceleração constante: o apogeu do pulo não depende do FPS
      player.z += player.vz * dt - 0.5 * GRAVITY * dt * dt;
      player.vz -= GRAVITY * dt;
      const headCell = getCellAt(player.x, player.y);
      if (headCell && headCell.hasCave && prevZ < headCell.caveCeil - 2 && player.vz > 0) {
        const maxHeadZ = Math.max(headCell.caveFloor, headCell.caveCeil - 4.5);
        if (player.z > maxHeadZ) {
          player.z = maxHeadZ;
          player.vz = 0;
        }
      }
      if (player.z > player.maxJumpReached) player.maxJumpReached = player.z;

      const supportQueryZ = (!wasOnGround && player.vz <= 0) ? Math.max(player.z, prevZ) : player.z;
      const sup = evaluateSupport(player.x, player.y, supportQueryZ, wasOnGround);
      const supInCave = sup.centerCell && sup.centerCell.hasCave && player.z < sup.centerCell.caveCeil - 4;
      if (sup.bestH > -900) {
        player.groundZ = sup.bestH;
        if (player.z <= sup.bestH + 0.05 && player.vz <= 0 && (wasOnGround || prevZ >= sup.bestH - 2.0)) {
              if (!wasOnGround && player.vz < -90) {
            if (!supInCave && sup.centerCell && sup.centerCell.mat === MAT_SHALLOW) {
              sfxShallowStep();
              injectWaterRipple(player.x, player.y, 1.8, 2);
              spawnParticles(player.x, player.y, waterSurfZ(sup.centerCell) + 0.5, 6, ['#E0F2FE', '#67E8F9', '#FFFFFF'], 24);
            } else {
              sfxLand();
              spawnParticles(player.x, player.y, sup.bestH + 1, 6, ['#FDF6E9', '#D6C4AA'], 24);
              if (!supInCave && sup.centerCell && (sup.centerCell.mat === MAT_SAND || sup.centerCell.mat === MAT_PEAK)) {
                disturbGranular(player.x, player.y, 1);
              }
            }
          }
          player.z = sup.bestH;
          player.vz = 0;
          player.onGround = true;
          player.lastSafeX = player.x;
          player.lastSafeY = player.y;
          player.lastSafeZ = player.z;
        } else if (wasOnGround && sup.bestH > player.z && sup.bestH - player.z <= AUTO_STEP_MAX) {
          player.z = sup.bestH;
          player.vz = 0;
          player.onGround = true;
          player.lastSafeX = player.x;
          player.lastSafeY = player.y;
          player.lastSafeZ = player.z;
        } else if (wasOnGround && sup.bestH < player.z && player.z - sup.bestH <= AUTO_STEP_MAX) {
          player.z = sup.bestH;
          player.vz = 0;
          player.onGround = true;
        } else if (player.z > sup.bestH + 0.5) {
          player.onGround = false;
        }
      } else {
        player.groundZ = -6;
        player.onGround = false;
        const hitHighWater = !supInCave && sup.centerCell && sup.centerCell.mat === MAT_WATER && player.z <= waterSurfZ(sup.centerCell) - 1.2;
        const overVoid = !!(sup.centerCell && sup.centerCell.isVoid);
        // sem chão: na água/void cai e reaparece; em terra (buraco, cânion) só se cair muito abaixo do chão
        const cc0 = sup.centerCell;
        const fellOut = overVoid ? player.z < -70
          : (!cc0 ? player.z < -2.5 : (isWetMat(cc0.mat) ? player.z < -2.5 : player.z < Math.min(-2.5, cc0.h - 12)));
        if (fellOut || hitHighWater) {
          if (overVoid) player.hurtTimer = 1.0;
          const inWater = !supInCave && sup.centerCell && sup.centerCell.mat === MAT_WATER;
          const splashX = player.x;
          const splashY = player.y;
          player.x = player.lastSafeX;
          player.y = player.lastSafeY;
          player.vz = 0;
          player.onGround = true;
          if (inWater) {
            player.z = player.lastSafeZ + 2;
            player.hurtTimer = 1.0;
            sfxBlocked();
            spawnParticles(player.x, player.y, player.z + 2, 10, ['#93C5FD', '#FFFFFF'], 32);
            injectWaterRipple(splashX, splashY, 2.2, 2);
          } else {
            player.z = player.lastSafeZ;
          }
          emitEngine('fellOut', { overVoid, inWater: !!inWater });
        }
      }

      if (player.isWalking && player.onGround) {
        const tunedCadence = isSprinting ? ENGINE_TUNING.playerSprintCadence : ENGINE_TUNING.playerWalkCadence;
        const cadence = Number.isFinite(tunedCadence) && tunedCadence > 0
          ? tunedCadence
          : (isSprinting ? 17 : 12);
        player.walkPhase += dt * cadence;
        if (isSprinting && Math.random() < dt * 16) {
          spawnParticles(player.x, player.y, player.z + 1, 1, ['#FFF8EC', '#E7D8C2'], 16);
        }
        if (isSprinting && Math.random() < dt * 7) {
          injectWindImpulse(player.x, player.y, -Math.sin(player.selfAngle) * 1.4, Math.cos(player.selfAngle) * 1.4, 36, 0.5);
        }
      }

      // Grama rustle, água rasa wading feedback & descoberta de bioma
      const curCell = sup.centerCell;
      const inCurCave = curCell && curCell.hasCave && player.z < curCell.caveCeil - 4;
      const curBr = getBridgeAt(player.x, player.y);
      const onCurBr = curBr && player.z >= getBridgeDeckZ(curBr, player.x, player.y) - AUTO_STEP_MAX - 1;
      const playerSubVol = (curCell && !inCurCave && isWetMat(curCell.mat) && !onCurBr && player.z <= waterSurfZ(curCell) + 1.0) ? 1.6 : 0;
      const prevPlayerSub = player._prevSubVol || 0;
      if (playerSubVol !== prevPlayerSub) {
        injectWaterRipple(player.x, player.y, (playerSubVol - prevPlayerSub) * 1.1, 2);
        player._prevSubVol = playerSubVol;
      }
      if (curCell && !inCurCave && curCell.mat === MAT_SHALLOW && !onCurBr && player.onGround) {
        const wadeFlow = sampleWaterFlow(player.x, player.y);
        if (wadeFlow.speed > 2.5) {
          const driftX = wadeFlow.vx * 0.45 * dt;
          const driftY = wadeFlow.vy * 0.45 * dt;
          if (driftX !== 0 && !checkCollisionAt(player.x + driftX, player.y, player.z, true).blocked) player.x += driftX;
          if (driftY !== 0 && !checkCollisionAt(player.x, player.y + driftY, player.z, true).blocked) player.y += driftY;
        }
        if (player.isWalking) {
          emitEngine('wade', {});
          if (shallowRippleTimer <= 0) {
            shallowRippleTimer = 0.04;
            injectWaterRipple(player.x, player.y, 0.75, 2);
          }
          if (shallowSplashTimer <= 0) {
            shallowSplashTimer = isSprinting ? 0.10 : 0.16;
            spawnParticles(
              player.x + (Math.random() - 0.5) * 4,
              player.y + (Math.random() - 0.5) * 4,
              waterSurfZ(curCell) + 0.5,
              2, ['#E0F2FE', '#67E8F9', '#FFFFFF'], 20, { grav: 190, vz: 26, life: 0.35 }
            );
          }
          if (shallowStepTimer <= 0) {
            shallowStepTimer = isSprinting ? 0.22 : 0.30;
            sfxShallowStep();
          }
        }
      }
      if (curCell) {
        if (!inCurCave && player.onGround && (curCell.mat === MAT_GRASS || curCell.mat === MAT_PEAK) && player.isWalking && curCell.idx !== lastRustleCell) {
          lastRustleCell = curCell.idx;
          if ((curCell.mx * 73 + curCell.my * 37) % 10 < 3 && Math.random() < 0.35) {
            spawnParticles(player.x, player.y, player.z + 2, 2, ['#4DB848', '#8BE064'], 14);
          }
        }
      }

      // Coletáveis: a engine só marca; o jogo reage no evento 'collect'
      let collectedCount = 0;
      for (const f of collectibles) if (f.collected) collectedCount++;
      for (const f of collectibles) {
        if (f.collected) continue;
        const dx = player.x - f.wx;
        const dy = player.y - f.wy;
        const dz = Math.abs(player.z - f.baseZ);
        if (Math.hypot(dx, dy) < 13 && dz < 14) {
          f.collected = true;
          collectedCount++;
          sfxCollect();
          emitEngine('collect', { item: f, collected: collectedCount, total: collectibles.length });
        }
      }

      updateObstacleSensor(moveWorldX, moveWorldY);
      refreshWaterObstaclesCache();

      for (let i = floatingItems.length - 1; i >= 0; i--) {
        const f = floatingItems[i];
        const flow = sampleWaterFlow(f.x, f.y);
        const wave = sampleWaveHeightAndGrad(f.x, f.y);
        const fWind = sampleWind(f.x, f.y, fluidTime);
        f.x += (flow.vx + fWind.wx * 3.8 - wave.gx * 18) * dt;
        f.y += (flow.vy + fWind.wy * 3.8 - wave.gy * 18) * dt;
        const fc = getCellAt(f.x, f.y);
        if (fc && isWetMat(fc.mat)) {
          f.z = waterSurfZ(fc) + wave.u * 1.1;
        }
        if (flow.speed < 0.8 || !fc || !isWetMat(fc.mat)) {
          f.life -= dt * 1.2;
        }
        if (f.life <= 0) floatingItems.splice(i, 1);
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        // Arrasto aerodinâmico: a velocidade horizontal relaxa até a do vento (× ganho) em vez de acumular
        const w = sampleWind(p.x, p.y, fluidTime);
        const pDrag = 1 - Math.exp(-(p.isLeaf ? PARTICLE_LEAF_DRAG : PARTICLE_DRAG) * dt);
        const pGain = p.isLeaf ? PARTICLE_LEAF_WIND_GAIN : PARTICLE_WIND_GAIN;
        p.vx += (w.wx * pGain - p.vx) * pDrag;
        p.vy += (w.wy * pGain - p.vy) * pDrag;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vz -= (p.grav !== undefined ? p.grav : 260) * dt;
        if (p.isLeaf && p.vz < -16) p.vz = -16;
        p.z += p.vz * dt;
        p.life -= dt;

        const pc = getCellAt(p.x, p.y);
        if (pc && isWetMat(pc.mat) && p.z <= waterSurfZ(pc) + 0.5) {
          const isSplashDrop = p.color === '#93C5FD' || p.color === '#FFFFFF' || p.color === '#7DD3FC' || p.color === '#67E8F9' || p.color === '#E0F2FE';
          if (!isSplashDrop && floatingItems.length < 64) {
            spawnFloatingPetal(p.x, p.y, p.color, waterSurfZ(pc));
          }
          injectWaterRipple(p.x, p.y, isSplashDrop ? 0.55 : 0.35, 1);
          particles.splice(i, 1);
          continue;
        }
        if (p.isLeaf && pc && !isWetMat(pc.mat) && p.z < pc.h + 0.4) {
          p.z = pc.h + 0.4;
          p.vx *= 0.85;
          p.vy *= 0.85;
          p.vz = 0;
          p.life = Math.min(p.life, 0.35);
        }

        if (p.life <= 0) particles.splice(i, 1);
      }

      // Pickups de Ferramentas (14u)
      for (let i = 0; i < toolPickups.length; i++) {
        const pk = toolPickups[i];
        const dist = Math.hypot(player.x - pk.wx, player.y - pk.wy);
        const dz = Math.abs(player.z - pk.baseZ);
        if (dist < 14 && dz < 16) {
          if (!pk.inside && equippedTool !== pk.toolId) {
            equipTool(pk.toolId);
            sfxCollect();
            emitEngine('toolPickup', { toolId: pk.toolId });
            spawnParticles(pk.wx, pk.wy, pk.baseZ + 8, 10, ['#FDE68A', '#FFFFFF', '#94A3B8'], 28);
          }
          pk.inside = true;
        } else {
          pk.inside = false;
        }
      }

      if (player.pose) { // preso no assento
        player.x = player.pose.x; player.y = player.pose.y; player.z = player.pose.z;
        player.vz = 0; player.onGround = true; player.isWalking = false; player.selfAngle = player.pose.angle;
      }

      // HitFlash decay nos destrutíveis
      for (let i = 0; i < props.length; i++) {
        const d = props[i].destr;
        if (d && d.hitFlash > 0) d.hitFlash = Math.max(0, d.hitFlash - dt);
      }

      stepFallingBodies(dt);
      stepDebrisDrops(dt);

      updateFoliage(dt);

      const lerpFactor = Math.min(1, dt * 9.0);
      camX += (player.x - camX) * lerpFactor;
      camY += (player.y - camY) * lerpFactor;
      camZ += (player.groundZ + (player.z - player.groundZ) * 0.45 - camZ) * Math.min(1, dt * 6.5);

      syncWaveOrigin();
      stepFlowStreaks(dt);
      waveAccum += dt;
      while (waveAccum >= 1 / 30) {
        waveAccum -= 1 / 30;
        // Micro-impulsos sutis de onda de proa e flancos de cisalhamento nos obstáculos do rio
        const wObs = cachedWaterObstaclesNoPlayer;
        for (let i = 0; i < wObs.length; i++) {
          const o = wObs[i];
          if (Math.hypot(o.wx - camX, o.wy - camY) > 420) continue;
          const baseF = sampleBaseWaterFlow(o.wx, o.wy);
          if (baseF.speed > 2 && Math.random() < 0.28) {
            const ux = baseF.vx / baseF.speed;
            const uy = baseF.vy / baseF.speed;
            const px = -uy;
            const py = ux;
            const pick = Math.random();
            let wxWake, wyWake;
            if (pick < 0.4) {
              wxWake = o.wx - ux * (o.r + 1.5) + px * (Math.random() - 0.5) * o.r * 0.4;
              wyWake = o.wy - uy * (o.r + 1.5) + py * (Math.random() - 0.5) * o.r * 0.4;
            } else {
              const side = pick < 0.7 ? 1 : -1;
              wxWake = o.wx + px * side * (o.r + 1.5) + ux * (Math.random() - 0.2) * 3.0;
              wyWake = o.wy + py * side * (o.r + 1.5) + uy * (Math.random() - 0.2) * 3.0;
            }
            const wc = getCellAt(wxWake, wyWake);
            if (wc && isWetMat(wc.mat)) {
              injectWaterRipple(wxWake, wyWake, 0.22, 1);
              if (Math.random() < 0.35) {
                spawnParticles(wxWake, wyWake, waterSurfZ(wc) + 0.4, 1, ['#E0F2FE', '#FFFFFF'], 10, { grav: 40, vz: 6, life: 0.40 });
              }
            }
          }
        }
        emitEngine('fixedStep', { dt: 1 / 30 });
        stepAutoWaterfallsAndSprings(true);
        stepWaveBuffer();
      }
      stepThermodynamics(dt);
      stepVerletChains(dt);
      emitEngine('update', { dt, cell: sup.centerCell });
    }
