    // =========================================================================
    // 9C. CÉU: DIA/NOITE, SOL & LUA, CLIMA (chuva, sereno/névoa, tempestade de areia)
    //
    // Orientação do mapa: norte = -y (topo do minimapa), leste = +x.
    // O sol nasce na borda LESTE do mapa às 6h, cruza o céu pelo lado sul e se põe na borda OESTE às 18h;
    // a lua faz o mesmo arco 12h depois (fase de ~29,5 dias). A luz e as sombras saem da posição real
    // do sol/lua no mundo, vistos de onde a câmera está.
    //
    // A engine só simula e desenha: não avança o relógio sozinha nem decide o clima. Quem manda é o jogo
    // (ou o Studio) com setTimeOfDay / setDayLength / setWeather. Regras de jogo (plantas crescendo com
    // chuva, NPC indo dormir...) ficam no jogo, ouvindo os eventos:
    //   hour { hour, day } · dawn { day } · dusk { day } · newDay { day } · weather { target }
    // =========================================================================
    const SKY = {
      hour: 12,
      day: 0,
      dayLength: 0,           // segundos por dia de 24h; 0 = relógio parado
      sunTilt: 0.35,          // o arco passa ao sul do centro (fração do raio do mapa)
      moonCycleDays: 29.5,
      weather: { rain: 0, dewMist: 0, sandstorm: 0 }, // valores atuais (suavizados)
      target: { rain: 0, dewMist: 0, sandstorm: 0 },
      transition: 4,          // segundos para ir de 0 a 1
      wetness: 0,             // superfícies molhadas (visual): sobe com a chuva, seca com o sol
      indoor: false           // mapa interior (sala, casa por dentro): sem chuva, areia, névoa nem sol; a noite continua
    };
    const WEATHER_KEYS = ['rain', 'dewMist', 'sandstorm'];
    const RAIN_FALL = 320;        // velocidade terminal da gota (u/s)
    const RAIN_WIND_GAIN = 22;    // inclinação da chuva pelo WindField
    const RAIN_MAX = 700;
    const RAIN_RATE = 1100;       // gotas/s com chuva = 1
    const RAIN_WET_TIME = 12;     // segundos de chuva forte até encharcar
    const SAND_MAX = 600;
    const SAND_RATE = 650;
    const SAND_WIND_GAIN = 34;
    const SAND_DRAG = 2.2;
    const SAND_COLORS = ['#F3DDB0', '#D6A960', '#A8743A', '#8A5A2B'];

    const skyClamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
    const skySmooth = (v) => { const t = skyClamp01(v); return t * t * (3 - 2 * t); };
    function skyHash(a, b, c = 0) {
      let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2246822519)) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }

    // Posição no mundo do sol (offsetH = 0) ou da lua (offsetH = 12). alt = seno da altura no arco (>0 acima do horizonte)
    function skyBody(hour, offsetH) {
      const phi = ((hour - 6 - offsetH) / 12) * Math.PI;
      const R = Math.max(mw, mh) * VOX * 0.5;
      const s = Math.sin(phi);
      return { x: R * Math.cos(phi), y: R * SKY.sunTilt * s, z: R * 0.9 * s, alt: s };
    }

    function skyLight() {
      const sun = skyBody(SKY.hour, 0);
      const moon = skyBody(SKY.hour, 12);
      const moonPhase = (((SKY.day + SKY.hour / 24) / SKY.moonCycleDays) % 1 + 1) % 1;
      const moonIllum = 0.5 * (1 - Math.cos(moonPhase * Math.PI * 2)); // 0 = nova, 1 = cheia
      const daylight = skySmooth((sun.alt + 0.10) / 0.35);
      const warm = Math.max(0, 1 - Math.abs(sun.alt - 0.04) / 0.22); // nascer / pôr do sol
      const moonlight = Math.max(0, moon.alt) * moonIllum;
      const w = SKY.weather;
      const overcast = SKY.indoor ? 0 : skyClamp01(w.rain * 0.55 + w.sandstorm * 0.35);
      const darkness = (1 - daylight) * (0.66 - 0.16 * moonlight);
      return { sun, moon, moonPhase, moonIllum, daylight, warm, moonlight, overcast, darkness };
    }

    // ---- Relógio ----
    let skyPrevHourInt = 12;
    let skyPrevSunUp = true;
    function skySyncTrackers() {
      skyPrevHourInt = Math.floor(SKY.hour);
      skyPrevSunUp = skyBody(SKY.hour, 0).alt > 0;
    }
    // salto explícito: não emite eventos (o jogo sabe que mudou a hora)
    function setTimeOfDay(h) {
      SKY.hour = ((h % 24) + 24) % 24;
      skySyncTrackers();
    }
    function getTimeOfDay() { return SKY.hour; }
    function setDayLength(seconds) { SKY.dayLength = Math.max(0, +seconds || 0); }
    function advanceSkyClock(dt) {
      if (SKY.dayLength <= 0) return;
      let h = SKY.hour + (24 * dt) / SKY.dayLength;
      while (h >= 24) { h -= 24; SKY.day++; SKY.hour = h; emitEngine('newDay', { day: SKY.day }); }
      SKY.hour = h;
      const hi = Math.floor(h);
      if (hi !== skyPrevHourInt) { skyPrevHourInt = hi; emitEngine('hour', { hour: hi, day: SKY.day }); }
      const up = skyBody(h, 0).alt > 0;
      if (up !== skyPrevSunUp) { skyPrevSunUp = up; emitEngine(up ? 'dawn' : 'dusk', { day: SKY.day }); }
    }

    // ---- Clima ----
    // setWeather({ rain: 0.8 }) muda só o que vier; seconds = tempo da transição de 0 a 1 (0 = imediato)
    function setWeather(w, seconds = SKY.transition) {
      for (const k of WEATHER_KEYS) {
        if (w && typeof w[k] === 'number') SKY.target[k] = skyClamp01(w[k]);
      }
      SKY.transition = Math.max(0, seconds);
      if (SKY.transition === 0) Object.assign(SKY.weather, SKY.target);
      emitEngine('weather', { target: { ...SKY.target } });
    }
    function getEnvironment() {
      const L = skyLight();
      return {
        hour: SKY.hour, day: SKY.day, dayLength: SKY.dayLength,
        sun: L.sun, moon: { ...L.moon, phase: L.moonPhase, illum: L.moonIllum },
        daylight: L.daylight, darkness: L.darkness, wetness: SKY.wetness, indoor: SKY.indoor,
        weather: { ...SKY.weather }, target: { ...SKY.target }
      };
    }

    // ---- Partículas do clima (perto da câmera) ----
    const rainDrops = [];
    const rainSplashes = [];
    const sandGrains = [];
    const smokePuffs = [];
    const SMOKE_MAX = 110;
    const fireflies = [];
    const FIREFLY_MAX = 48;
    const ambientDust = [];
    const DUST_MAX = 55;
    let rainSpawnAccum = 0;
    let sandSpawnAccum = 0;
    let fireflySpawnAccum = 0;
    let dustSpawnAccum = 0;
    function clearWeatherParticles() {
      rainDrops.length = 0; rainSplashes.length = 0; sandGrains.length = 0;
      smokePuffs.length = 0; fireflies.length = 0; ambientDust.length = 0;
      rainSpawnAccum = 0; sandSpawnAccum = 0; fireflySpawnAccum = 0; dustSpawnAccum = 0;
    }

    function emitSmokePuff(wx, wy, z, opts = null) {
      if (SKY.indoor || smokePuffs.length >= SMOKE_MAX) return;
      smokePuffs.push({
        x: wx + (Math.random() - 0.5) * 1.6,
        y: wy + (Math.random() - 0.5) * 1.6,
        z,
        vx: (Math.random() - 0.5) * 2.2,
        vy: (Math.random() - 0.5) * 2.2,
        vz: 5.5 + Math.random() * 3.5,
        age: 0,
        maxAge: 1.9 + Math.random() * 1.2,
        size: (opts && opts.size) || 2,
        color: (opts && opts.color) || '#E6DFD6'
      });
    }

    function stepSmoke(dt) {
      for (let i = smokePuffs.length - 1; i >= 0; i--) {
        const p = smokePuffs[i];
        const w = sampleWind(p.x, p.y, fluidTime);
        const blend = 1 - Math.exp(-2.2 * dt);
        p.vx += (w.wx * 4.5 - p.vx) * blend;
        p.vy += (w.wy * 4.5 - p.vy) * blend;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.age += dt;
        if (p.age >= p.maxAge) {
          smokePuffs[i] = smokePuffs[smokePuffs.length - 1];
          smokePuffs.pop();
        }
      }
    }

    function stepFireflies(dt, L) {
      const active = !SKY.indoor && L.darkness > 0.14 && SKY.weather.rain < 0.35 && SKY.weather.sandstorm < 0.25;
      if (active) {
        fireflySpawnAccum += 9 * L.darkness * dt;
        while (fireflySpawnAccum >= 1) {
          fireflySpawnAccum -= 1;
          if (fireflies.length >= FIREFLY_MAX) { fireflySpawnAccum = 0; break; }
          const sp = weatherSpawnPoint();
          if (!sp) break;
          const c = getCellAt(sp.x, sp.y);
          if (!c) continue;
          const lush = (typeof MAT_GRASS !== 'undefined' && c.mat === MAT_GRASS) || isWetMat(c.mat);
          if (!lush && Math.random() > 0.12) continue;
          const baseZ = surfaceAt(c) + 4 + Math.random() * 15;
          const life = 4 + Math.random() * 5;
          fireflies.push({
            x: sp.x, y: sp.y, z: baseZ, baseZ,
            vx: (Math.random() - 0.5) * 8, vy: (Math.random() - 0.5) * 8,
            phase: Math.random() * Math.PI * 2,
            freq: 2.2 + Math.random() * 2.4,
            life, maxLife: life
          });
        }
      } else {
        fireflySpawnAccum = 0;
      }
      const w = sampleWind(camX, camY, fluidTime);
      for (let i = fireflies.length - 1; i >= 0; i--) {
        const f = fireflies[i];
        f.vx += (Math.sin(fluidTime * 1.7 + f.phase) * 5 + w.wx * 1.4 - f.vx) * Math.min(1, dt * 1.6);
        f.vy += (Math.cos(fluidTime * 1.3 + f.phase * 1.3) * 5 + w.wy * 1.4 - f.vy) * Math.min(1, dt * 1.6);
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.z = f.baseZ + Math.sin(fluidTime * 1.8 + f.phase) * 2.8;
        f.life -= active ? dt : dt * 3.5;
        if (f.life <= 0) {
          fireflies[i] = fireflies[fireflies.length - 1];
          fireflies.pop();
        }
      }
    }

    function stepAmbientDust(dt, L) {
      const active = !SKY.indoor && L.daylight > 0.22 && SKY.weather.rain < 0.2 && SKY.weather.sandstorm < 0.35;
      if (active) {
        dustSpawnAccum += 12 * L.daylight * dt;
        while (dustSpawnAccum >= 1) {
          dustSpawnAccum -= 1;
          if (ambientDust.length >= DUST_MAX) { dustSpawnAccum = 0; break; }
          const sp = weatherSpawnPoint();
          if (!sp) break;
          const c = getCellAt(sp.x, sp.y);
          if (!c) continue;
          const isGrass = typeof MAT_GRASS !== 'undefined' && c.mat === MAT_GRASS;
          const life = 2.5 + Math.random() * 2.0;
          ambientDust.push({
            x: sp.x, y: sp.y, z: surfaceAt(c) + 3 + Math.random() * 23,
            vz: (Math.random() - 0.4) * 2.5,
            life, maxLife: life,
            color: isGrass ? '#E7F6B8' : (Math.random() < 0.5 ? '#F7E3B5' : '#EED296')
          });
        }
      } else {
        dustSpawnAccum = 0;
      }
      for (let i = ambientDust.length - 1; i >= 0; i--) {
        const d = ambientDust[i];
        const w = sampleWind(d.x, d.y, fluidTime);
        d.x += w.wx * 8.5 * dt;
        d.y += w.wy * 8.5 * dt;
        d.z += (d.vz + Math.sin(fluidTime * 2 + i) * 1.2) * dt;
        d.life -= active ? dt : dt * 3;
        if (d.life <= 0) {
          ambientDust[i] = ambientDust[ambientDust.length - 1];
          ambientDust.pop();
        }
      }
    }

    // Mapa interior: o relógio e o clima continuam correndo (lá fora), mas aqui dentro não chove, não venta
    // areia, não há névoa nem sombra do sol, e tudo conta como abrigado. A escuridão da noite continua.
    // Troca de mapa (o mesmo céu vale para todos): chame também clearWeatherParticles().
    function setIndoor(on) {
      SKY.indoor = !!on;
      clearWeatherParticles();
      if (typeof invalidateShelter === 'function') invalidateShelter();
    }
    // ponto aleatório perto da câmera, dentro do mapa
    function weatherSpawnPoint() {
      const R = Math.hypot(LOW_W * 0.5, (LOW_H * 0.5) / squash) + 24;
      const E = HALF_GRID * VOX - 1;
      const x0 = Math.max(-E, camX - R), x1 = Math.min(E, camX + R);
      const y0 = Math.max(-E, camY - R), y1 = Math.min(E, camY + R);
      if (x1 <= x0 || y1 <= y0) return null;
      return { x: x0 + Math.random() * (x1 - x0), y: y0 + Math.random() * (y1 - y0) };
    }
    function surfaceAt(c) { return isWetMat(c.mat) ? waterSurfZ(c) : c.h; }

    function stepRain(dt) {
      const rain = SKY.indoor ? 0 : SKY.weather.rain;
      if (rain > 0.01) {
        rainSpawnAccum += rain * RAIN_RATE * dt;
        while (rainSpawnAccum >= 1) {
          rainSpawnAccum -= 1;
          if (rainDrops.length >= RAIN_MAX) { rainSpawnAccum = 0; break; }
          const sp = weatherSpawnPoint();
          if (!sp) break;
          const { x, y } = sp;
          const c = getCellAt(x, y);
          if (!c) continue;
          const w = sampleWind(x, y, fluidTime);
          const roof = roofAt(x, y, surfaceAt(c));
          rainDrops.push({
            x, y, z: Math.max(surfaceAt(c), roof ? roof.top : -Infinity, camZ) + 40 + Math.random() * 110,
            vx: w.wx * RAIN_WIND_GAIN, vy: w.wy * RAIN_WIND_GAIN,
            roll: Math.random() // < cobertura do telhado: a gota para nele (copa segura só parte)
          });
        }
      } else {
        rainSpawnAccum = 0;
      }
      for (let i = rainDrops.length - 1; i >= 0; i--) {
        const d = rainDrops[i];
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.z -= RAIN_FALL * dt;
        const c = getCellAt(d.x, d.y);
        const surf = c ? surfaceAt(c) : -Infinity;
        // cruzou um telhado/copa neste passo?
        const roof = c ? roofAt(d.x, d.y, Math.max(d.z, surf)) : null;
        if (roof && roof.top <= d.z + RAIN_FALL * dt && d.roll < roof.cover) {
          if (rainSplashes.length < 160) rainSplashes.push({ x: d.x, y: d.y, z: roof.top, life: 0.12, water: false, roof: true });
          rainDrops[i] = rainDrops[rainDrops.length - 1];
          rainDrops.pop();
          continue;
        }
        // abaixo do telhado, o vento empurrou a gota para dentro da casa: bateu na parede
        if (roof && roof.cover >= 1 && roof.top > d.z + RAIN_FALL * dt) {
          rainDrops[i] = rainDrops[rainDrops.length - 1];
          rainDrops.pop();
          continue;
        }
        if (d.z <= surf || !c) {
          if (c) {
            if (isWetMat(c.mat)) {
              if (Math.random() < 0.35) injectWaterRipple(d.x, d.y, 0.22, 1);
            }
            if (rainSplashes.length < 160) rainSplashes.push({ x: d.x, y: d.y, z: surf, life: 0.12, water: isWetMat(c.mat) });
          }
          rainDrops[i] = rainDrops[rainDrops.length - 1];
          rainDrops.pop();
        }
      }
      for (let i = rainSplashes.length - 1; i >= 0; i--) {
        rainSplashes[i].life -= dt;
        if (rainSplashes[i].life <= 0) { rainSplashes[i] = rainSplashes[rainSplashes.length - 1]; rainSplashes.pop(); }
      }
    }

    function stepSand(dt) {
      const sand = SKY.indoor ? 0 : SKY.weather.sandstorm;
      if (sand > 0.01) {
        sandSpawnAccum += sand * SAND_RATE * dt;
        while (sandSpawnAccum >= 1) {
          sandSpawnAccum -= 1;
          if (sandGrains.length >= SAND_MAX) { sandSpawnAccum = 0; break; }
          const sp = weatherSpawnPoint();
          if (!sp) break;
          const { x, y } = sp;
          const c = getCellAt(x, y);
          if (!c) continue;
          const room = roofAt(x, y, surfaceAt(c));
          if (room && room.cover >= 1) continue; // dentro de casa não nasce areia
          const w = sampleWind(x, y, fluidTime);
          sandGrains.push({
            x, y, z: surfaceAt(c) + 2 + Math.random() * Math.random() * 46, // mais grãos rente ao chão
            vx: w.wx * SAND_WIND_GAIN, vy: w.wy * SAND_WIND_GAIN, vz: (Math.random() - 0.3) * 10,
            life: 1.2 + Math.random() * 0.8,
            color: SAND_COLORS[(Math.random() * SAND_COLORS.length) | 0]
          });
        }
      } else {
        sandSpawnAccum = 0;
      }
      const drag = 1 - Math.exp(-SAND_DRAG * dt);
      for (let i = sandGrains.length - 1; i >= 0; i--) {
        const g = sandGrains[i];
        const w = sampleWind(g.x, g.y, fluidTime);
        g.vx += (w.wx * SAND_WIND_GAIN - g.vx) * drag;
        g.vy += (w.wy * SAND_WIND_GAIN - g.vy) * drag;
        g.vz -= 12 * dt; // poeira fina: o vento a segura no ar
        g.x += g.vx * dt;
        g.y += g.vy * dt;
        g.z += g.vz * dt;
        const c = getCellAt(g.x, g.y);
        if (c) {
          const surf = surfaceAt(c);
          if (g.z < surf + 0.5) { g.z = surf + 0.5; g.vz = Math.abs(g.vz) * 0.45 + Math.random() * 8; } // saltação
        }
        g.life -= dt;
        // bateu na parede de uma casa (abaixo do telhado): o grão para ali
        const wall = c ? roofAt(g.x, g.y, g.z) : null;
        if (g.life <= 0 || !c || (wall && wall.cover >= 1)) { sandGrains[i] = sandGrains[sandGrains.length - 1]; sandGrains.pop(); }
      }
    }

    // Passo do céu: relógio, transição do clima, molhado das superfícies e partículas.
    // Chamado pelo updatePhysics (e pelo loop no modo de edição do Studio).
    function stepSky(dt) {
      advanceSkyClock(dt);
      refreshShelter(dt);
      const k = SKY.transition > 0 ? dt / SKY.transition : 1;
      for (const key of WEATHER_KEYS) {
        const d = SKY.target[key] - SKY.weather[key];
        SKY.weather[key] += Math.max(-k, Math.min(k, d));
      }
      weatherWindMul = SKY.indoor ? 1 : 1 + 1.6 * SKY.weather.sandstorm + 0.35 * SKY.weather.rain;
      const rain = SKY.weather.rain;
      if (rain > 0.02) {
        SKY.wetness = Math.min(1, SKY.wetness + (rain * dt) / RAIN_WET_TIME);
      } else {
        const L = skyLight();
        // seca em ~1,5 min ao sol do meio-dia, ~6 min à noite; vento com areia seca mais rápido
        const dry = 0.0045 + 0.0065 * L.daylight + 0.02 * SKY.weather.sandstorm;
        SKY.wetness = Math.max(0, SKY.wetness - dry * dt * 1.6);
      }
      stepRain(dt);
      stepSand(dt);
      const envL = skyLight();
      stepSmoke(dt);
      stepFireflies(dt, envL);
      stepAmbientDust(dt, envL);
    }

    // =========================================================================
    // DESENHO (chamado pelo renderScene)
    // =========================================================================
    const SKY_DAY = ['#78C8F2', '#BEE8FB', '#F3E7D3'];
    const SKY_NIGHT = ['#0B1030', '#18214A', '#2A3360'];
    const SKY_DUSK = ['#4A5A9C', '#F08A5D', '#FBC67A'];
    const SKY_RAIN = ['#7D8A99', '#A3AEBA', '#C2C8CE'];
    const SKY_SAND = ['#B98A55', '#D8B07A', '#E8CB98'];
    const skyRgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    function skyMix(a, b, t) {
      return a.map((c, i) => { const A = skyRgb(c), B = skyRgb(b[i]); return '#' + A.map((v, j) => Math.round(v + (B[j] - v) * t).toString(16).padStart(2, '0')).join(''); });
    }

    let skyCanvas = null;
    let skyCtx = null;
    // Fundo: gradiente pela hora/clima, estrelas, sol e lua na direção real deles, nuvens. Vai ATRÁS da cena.
    function drawSkyBackdrop(ctx, L, cosA, sinA) {
      if (!skyCanvas || skyCanvas.width !== LOW_W || skyCanvas.height !== LOW_H) {
        skyCanvas = document.createElement('canvas');
        skyCanvas.width = LOW_W;
        skyCanvas.height = LOW_H;
        skyCtx = skyCanvas.getContext('2d');
      }
      const g = skyCtx;
      const w = SKY.weather;
      let stops = skyMix(SKY_NIGHT, SKY_DAY, L.daylight);
      if (L.warm > 0) stops = skyMix(stops, SKY_DUSK, L.warm * 0.85);
      if (w.rain > 0) stops = skyMix(stops, SKY_RAIN, w.rain * 0.7 * (0.35 + 0.65 * L.daylight));
      if (w.sandstorm > 0) stops = skyMix(stops, SKY_SAND, w.sandstorm * 0.8);
      const grad = g.createLinearGradient(0, 0, 0, LOW_H);
      grad.addColorStop(0, stops[0]);
      grad.addColorStop(0.6, stops[1]);
      grad.addColorStop(1, stops[2]);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      g.fillStyle = grad;
      g.fillRect(0, 0, LOW_W, LOW_H);

      // estrelas
      const starA = (1 - L.daylight) * (1 - L.overcast);
      if (starA > 0.03) {
        const tw = Math.floor(fluidTime * 3);
        for (let i = 0; i < 48; i++) {
          const a = starA * (0.45 + 0.55 * skyHash(i, tw, 7));
          g.fillStyle = `rgba(255, 255, 240, ${a.toFixed(3)})`;
          g.fillRect(Math.floor(skyHash(i, 1) * LOW_W), Math.floor(skyHash(i, 2) * LOW_H * 0.6), 1, 1);
        }
      }

      // sol e lua: direção vista da câmera, girada junto com ela (só aparecem do lado "de lá" da tela)
      const drawBody = (b, r, draw) => {
        if (b.alt < -0.04) return;
        const dx = b.x - camX, dy = b.y - camY, hd = Math.hypot(dx, dy) || 1;
        const ry = dx * sinA + dy * cosA;
        if (ry > hd * 0.35) return; // atrás de quem olha
        const rx = dx * cosA - dy * sinA;
        const elev = Math.atan2(b.z - camZ, hd);
        const sx = LOW_W / 2 + (rx / hd) * LOW_W * 0.55;
        const sy = 6 + r + (1 - Math.max(0, elev) / (Math.PI / 2)) * LOW_H * 0.4;
        draw(Math.round(sx), Math.round(sy));
      };
      drawBody(L.sun, 7, (x, y) => {
        const low = 1 - skyClamp01(L.sun.alt / 0.3);
        const glow = g.createRadialGradient(x, y, 0, x, y, 22);
        glow.addColorStop(0, `rgba(255, ${Math.round(236 - 70 * low)}, ${Math.round(170 - 90 * low)}, 0.55)`);
        glow.addColorStop(1, 'rgba(255, 200, 120, 0)');
        g.fillStyle = glow;
        g.fillRect(x - 22, y - 22, 44, 44);
        g.fillStyle = low > 0.5 ? '#FFB46B' : '#FFF4C2';
        g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill();
      });
      drawBody(L.moon, 5, (x, y) => {
        g.fillStyle = '#E8ECF5';
        g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
        // sombra da fase: disco da cor do céu deslocado (nova = coberta, cheia = livre)
        const off = L.moonIllum * 10 * (L.moonPhase < 0.5 ? -1 : 1);
        if (L.moonIllum < 0.97) {
          g.fillStyle = stops[0];
          g.beginPath(); g.arc(x + off, y, 5.2, 0, Math.PI * 2); g.fill();
        }
      });

      // nuvens (mais cinzas e numerosas com chuva)
      const cloudShift = (fluidTime * 6 * weatherWindMul) % (LOW_W + 140);
      const lum = Math.round(70 + 185 * Math.max(L.daylight, 0.15) * (1 - 0.45 * w.rain));
      g.fillStyle = `rgba(${lum}, ${lum}, ${Math.min(255, lum + 12)}, ${(0.72 + 0.2 * w.rain).toFixed(3)})`;
      const nClouds = 4 + Math.round(w.rain * 4);
      for (let i = 0; i < nClouds; i++) {
        const cx0 = 40 + i * 151, cy0 = 18 + Math.floor(skyHash(i, 3) * 22), w0 = 44 + Math.floor(skyHash(i, 4) * 22);
        const xPos = ((cx0 + cloudShift) % (LOW_W + 100)) - 50;
        g.fillRect(Math.round(xPos), cy0, w0, 10);
        g.fillRect(Math.round(xPos + 8), cy0 - 5, w0 - 16, 6);
      }

      ctx.save();
      ctx.globalCompositeOperation = 'destination-over';
      ctx.drawImage(skyCanvas, 0, 0);
      ctx.restore();
    }

    // Tinta da hora e do clima por cima da cena já desenhada (só onde há pixels: o céu entra depois, por trás)
    function applySkyTint(ctx, L) {
      const w = SKY.weather;
      const layers = [];
      if (L.darkness > 0.01) layers.push(`rgba(14, 22, 58, ${L.darkness.toFixed(3)})`);
      if (!SKY.indoor) { // dentro de casa só a noite escurece
        if (L.warm > 0.01) layers.push(`rgba(255, 128, 64, ${(0.20 * L.warm * Math.max(0.32, L.daylight)).toFixed(3)})`);
        if (w.rain > 0.01) layers.push(`rgba(70, 82, 98, ${(0.22 * w.rain).toFixed(3)})`);
        if (w.sandstorm > 0.01) layers.push(`rgba(196, 150, 90, ${(0.38 * w.sandstorm).toFixed(3)})`);
      }
      if (!layers.length) return;
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      for (const f of layers) { ctx.fillStyle = f; ctx.fillRect(0, 0, LOW_W, LOW_H); }
      ctx.restore();
    }

    function drawSmokeAndDust(ctx, L) {
      if (smokePuffs.length) {
        for (const s of smokePuffs) {
          const t = s.age / s.maxAge;
          const p = project(s.x, s.y, s.z);
          const sz = Math.round(s.size + t * 2);
          const px = Math.round(p.x - sz * 0.5), py = Math.round(p.y - sz * 0.5);
          if (px < -4 || py < -4 || px > LOW_W + 4 || py > LOW_H + 4) continue;
          const alpha = 0.42 * Math.sin(Math.min(1, t) * Math.PI);
          if (alpha <= 0.02) continue;
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = s.color;
          ctx.fillRect(px, py, sz, sz);
          ctx.restore();
        }
      }
      if (ambientDust.length && L.daylight > 0.15) {
        for (const d of ambientDust) {
          const t = 1 - d.life / d.maxLife;
          const p = project(d.x, d.y, d.z);
          const px = Math.round(p.x), py = Math.round(p.y);
          if (px < -2 || py < -2 || px > LOW_W + 2 || py > LOW_H + 2) continue;
          const alpha = (0.28 + 0.32 * L.warm) * Math.sin(Math.max(0, Math.min(1, t)) * Math.PI);
          if (alpha <= 0.02) continue;
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = d.color;
          ctx.fillRect(px, py, 1, 1);
          ctx.restore();
        }
      }
    }

    function drawFireflies(ctx, L) {
      if (!fireflies.length || L.darkness < 0.08) return;
      const darkA = Math.min(1, (L.darkness - 0.08) * 1.8);
      ctx.save();
      for (const f of fireflies) {
        const p = project(f.x, f.y, f.z);
        const px = Math.round(p.x), py = Math.round(p.y);
        if (px < -8 || py < -8 || px > LOW_W + 8 || py > LOW_H + 8) continue;
        const lifeT = Math.min(1, f.life / 1.2, (f.maxLife - f.life + 1) / 1.0);
        const pulse = 0.18 + 0.82 * Math.pow(0.5 + 0.5 * Math.sin(fluidTime * f.freq + f.phase), 2);
        const a = darkA * lifeT * pulse;
        if (a <= 0.03) continue;
        const r = 4.5 + 1.5 * pulse;
        ctx.globalCompositeOperation = 'lighter';
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        grad.addColorStop(0, `rgba(220, 255, 115, ${(0.55 * a).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(180, 240, 80, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(px - 6, py - 6, 12, 12);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = Math.min(1, a * 1.15);
        ctx.fillStyle = '#F7FFBE';
        ctx.fillRect(px, py, 1, 1);
      }
      ctx.restore();
    }

    // Luz de fogueiras, lanternas e props com `light` ({ color: [r,g,b], radius }), mais forte quanto mais escuro
    function drawSceneLights(ctx, lights, L) {
      const kBase = Math.min(1, L.darkness * 1.3 + L.overcast * 0.22 + L.warm * 0.24);
      if ((kBase < 0.04 && !lights.some((l) => (l.minK || 0) >= 0.04)) || !lights.length) return;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const li of lights) {
        const k = Math.max(kBase, li.minK || 0);
        if (k < 0.04) continue;
        const p = project(li.wx, li.wy, li.z);
        const flick = li.flicker === false
          ? 1
          : (1 + Math.sin(fluidTime * 10.5 + li.wx * 0.7) * 0.055 + Math.sin(fluidTime * 17.3 + li.wy * 1.1) * 0.03);
        const r = li.radius * (0.7 + 0.5 * k) * flick;
        if (!Number.isFinite(r) || r <= 0.5 || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        if (p.x < -r || p.x > LOW_W + r || p.y < -r || p.y > LOW_H + r) continue;
        const [cr, cg, cb] = li.color;
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        grad.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${(0.55 * k).toFixed(3)})`);
        grad.addColorStop(0.4, `rgba(${cr}, ${Math.round(cg * 0.65)}, ${Math.round(cb * 0.45)}, ${(0.22 * k).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${cr}, ${Math.round(cg * 0.5)}, ${Math.round(cb * 0.3)}, 0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
        if (li.warmCore) {
          ctx.fillStyle = `rgba(255, 244, 196, ${(0.42 * k).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(2.2, Math.min(3.6, r * 0.11)), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Sombras: comprimento e direção pelo sol (ou pela lua cheia, fraca). k = comprimento por unidade de altura
    function skyShadowParams(L) {
      if (SKY.indoor) return { dx: 0, dy: 0, k: 0, strength: 0.75 }; // luz de cima, sem sol
      const useSun = L.daylight >= 0.15 || L.moonlight < 0.05;
      const b = useSun ? L.sun : L.moon;
      const dx = b.x - camX, dy = b.y - camY, hd = Math.hypot(dx, dy) || 1;
      const elev = Math.atan2(b.z - camZ, hd);
      const visible = b.alt > 0 ? 1 : 0;
      const strength = useSun
        ? L.daylight * (1 - 0.8 * L.overcast)
        : 0.45 * L.moonlight * (1 - L.overcast);
      return {
        dx: -dx / hd, dy: -dy / hd,
        k: visible ? Math.min(4, 1 / Math.tan(Math.max(0.12, elev))) : 0,
        strength
      };
    }

    // Chão onde a sombra pode cair: superfície da água, topo do terreno, ou o tabuleiro da ponte em que o objeto está
    function shadowGroundAt(x, y, groundZ) {
      const c = getCellAt(x, y);
      if (!c) return null;
      let gz = isWetMat(c.mat) ? waterSurfZ(c) : c.h;
      if (gz < groundZ - 0.5 && typeof getBridgeAt === 'function' && getBridgeAt(x, y, 0)) gz = groundZ;
      return gz;
    }

    // Sombra de um objeto de pé (base em x,y; corpo de bottomZ a bottomZ+height, raio r) como discos no chão:
    // [x, y, chãoZ, raio, ...]. Cada ponto do chão a uma distância d na direção da sombra recebe o raio de sol que
    // passou pelo corpo na altura chão + d·tan(elev); se o chão sobe acima do topo do corpo, a sombra para (muro,
    // morro); se desce (degrau), a sombra cai mais longe. Sol a pino (sem comprimento): um disco só, na base.
    const SHADOW_STAMPS_MAX = 48;
    function castShadowStamps(x, y, groundZ, bottomZ, height, r, sun) {
      const out = [];
      const L = height * sun.k;
      if (L < 1.5) { out.push(x, y, groundZ, r); return out; }
      const tanE = 1 / sun.k;
      const top = bottomZ + height;
      if (bottomZ - groundZ < 1) out.push(x, y, groundZ, r); // encostado no chão: sombra de contato
      const dMax = (top - Z_MIN) / tanE;
      const step = Math.max(1.5, r * 0.7, Math.min(dMax, L * 2.5) / SHADOW_STAMPS_MAX);
      for (let d = step, n = 0; d <= dMax && n < SHADOW_STAMPS_MAX; d += step) {
        const px = x + sun.dx * d, py = y + sun.dy * d;
        const gz = shadowGroundAt(px, py, groundZ);
        if (gz === null) break;
        const hit = gz + d * tanE;          // altura do corpo cujo raio de sol cai aqui
        if (hit > top + 0.5) break;         // o chão subiu acima do raio: parede/morro barra a sombra
        if (hit < bottomZ - 0.5) continue;  // chão mais baixo (degrau): a sombra cai mais adiante
        const t = Math.max(0, Math.min(1, (hit - bottomZ) / height));
        out.push(px, py, gz, r * (1 - 0.35 * t)); // afina para o topo
        n++;
      }
      return out;
    }

    // Sol com que o terreno é assado (sombra projetada e relevo): posição quantizada a 1,5° no arco e força a 0,1,
    // para os blocos só serem refeitos quando a diferença aparece. Sem luz que projete sombra: null (luz fixa).
    const BAKE_SUN_STEP = Math.PI / 120;
    function updateBakeSun(L) {
      if (SKY.indoor) { BAKE_SUN = null; return; }
      const useSun = L.daylight >= 0.15 || L.moonlight < 0.05;
      const strength = Math.round((useSun ? L.daylight * (1 - 0.8 * L.overcast) : 0.45 * L.moonlight * (1 - L.overcast)) * 10) / 10;
      if (strength < 0.05) { BAKE_SUN = null; return; }
      const phi = ((SKY.hour - 6 - (useSun ? 0 : 12)) / 12) * Math.PI;
      // relógio rápido: passo maior (no máximo uma troca a cada ~0,75 s), senão o Worker refaz blocos sem parar
      const step = SKY.dayLength > 0 ? Math.max(BAKE_SUN_STEP, (2 * Math.PI / SKY.dayLength) * 0.75) : BAKE_SUN_STEP;
      const q = Math.round(phi / step);
      const key = `${useSun ? 's' : 'm'}${q}@${step.toFixed(4)}|${strength}`;
      if (BAKE_SUN && BAKE_SUN.key === key) return;
      const pq = q * step, R = Math.max(mw, mh) * VOX * 0.5, s = Math.sin(pq);
      BAKE_SUN = { x: R * Math.cos(pq), y: R * SKY.sunTilt * s, z: R * 0.9 * s, strength, key };
    }

    // Brilhos de umidade (chuva) e de sereno (névoa) no chão, por altura: z → [wx, wy, ...]
    function bucketWetGlints(minWx, minWy, maxWx, maxWy) {
      if (SKY.indoor) return null;
      const amt = Math.max(SKY.wetness, 0.6 * SKY.weather.dewMist);
      if (amt < 0.02) return null;
      const out = new Map();
      const STEP = 7;
      const x0 = Math.floor(minWx / STEP), x1 = Math.ceil(maxWx / STEP);
      const y0 = Math.floor(minWy / STEP), y1 = Math.ceil(maxWy / STEP);
      const chance = amt * 0.05;
      for (let gy = y0; gy <= y1; gy++) {
        for (let gx = x0; gx <= x1; gx++) {
          const tick = Math.floor(fluidTime * 5 + skyHash(gx, gy, 3) * 7);
          if (skyHash(gx, gy, tick) >= chance) continue;
          const wx = (gx + skyHash(gx, gy, 1)) * STEP, wy = (gy + skyHash(gx, gy, 2)) * STEP;
          const c = getCellAt(wx, wy);
          if (!c || isWetMat(c.mat)) continue;
          if (SKY.wetness > 0.02 && skyHash(gx, gy, 5) < shelterAt(wx, wy, c.h)) continue; // seco debaixo do telhado
          const z = Math.round(c.h);
          let list = out.get(z);
          if (!list) { list = []; out.set(z, list); }
          list.push(wx, wy);
        }
      }
      return out;
    }

    // Chuva, respingos e grãos de areia por altura (o renderer desenha na fatia certa, com oclusão)
    function bucketWeatherParticles(minWx, minWy, maxWx, maxWy, zMin, zMax) {
      if (!rainDrops.length && !rainSplashes.length && !sandGrains.length) return null;
      const out = new Map();
      const add = (z, kind, item) => {
        const zz = Math.max(zMin, Math.min(zMax, Math.round(z)));
        let b = out.get(zz);
        if (!b) { b = { rain: [], splash: [], sand: [] }; out.set(zz, b); }
        b[kind].push(item);
      };
      const inView = (o) => o.x >= minWx && o.x <= maxWx && o.y >= minWy && o.y <= maxWy;
      for (const d of rainDrops) if (inView(d)) add(d.z, 'rain', d);
      for (const s of rainSplashes) if (!s.roof && inView(s)) add(s.z, 'splash', s);
      for (const g of sandGrains) if (inView(g)) add(g.z, 'sand', g);
      return out;
    }

    function drawWeatherAtZ(ctx, b) {
      if (b.rain.length) {
        ctx.strokeStyle = 'rgba(200, 218, 245, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const d of b.rain) {
          const p0 = project(d.x, d.y, d.z);
          const p1 = project(d.x - d.vx * 0.03, d.y - d.vy * 0.03, d.z + RAIN_FALL * 0.03);
          ctx.moveTo(Math.round(p0.x) + 0.5, Math.round(p0.y));
          ctx.lineTo(Math.round(p1.x) + 0.5, Math.round(p1.y));
        }
        ctx.stroke();
      }
      if (b.splash.length) {
        ctx.fillStyle = 'rgba(225, 238, 255, 0.7)';
        for (const s of b.splash) {
          const p = project(s.x, s.y, s.z + 0.3);
          const px = Math.round(p.x), py = Math.round(p.y);
          if (s.water) ctx.fillRect(px - 1, py, 3, 1);
          else { ctx.fillRect(px - 1, py - 1, 1, 1); ctx.fillRect(px + 1, py - 1, 1, 1); }
        }
      }
      if (b.sand.length) {
        // rastro curto na direção do vento (um traço por cor)
        ctx.lineWidth = 1;
        for (const col of SAND_COLORS) {
          ctx.strokeStyle = col;
          ctx.beginPath();
          for (const g of b.sand) {
            if (g.color !== col) continue;
            const p0 = project(g.x, g.y, g.z);
            const p1 = project(g.x - g.vx * 0.06, g.y - g.vy * 0.06, g.z - g.vz * 0.06);
            ctx.moveTo(Math.round(p0.x), Math.round(p0.y) + 0.5);
            ctx.lineTo(Math.round(p1.x), Math.round(p1.y) + 0.5);
          }
          ctx.stroke();
        }
      }
    }

    // respingos em telhados e copas: por cima das entidades (o telhado é desenhado na camada delas)
    function drawRoofSplashes(ctx) {
      if (!rainSplashes.length) return;
      ctx.fillStyle = 'rgba(225, 238, 255, 0.75)';
      for (const s of rainSplashes) {
        if (!s.roof) continue;
        const p = project(s.x, s.y, s.z + 0.3);
        const px = Math.round(p.x), py = Math.round(p.y);
        if (px < -2 || py < -2 || px > LOW_W + 2 || py > LOW_H + 2) continue;
        ctx.fillRect(px - 1, py - 1, 1, 1);
        ctx.fillRect(px + 1, py - 1, 1, 1);
      }
    }

    function drawGlints(ctx, list, z) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      for (let i = 0; i < list.length; i += 2) {
        const p = project(list[i], list[i + 1], z + 0.4);
        const px = Math.round(p.x), py = Math.round(p.y);
        ctx.fillRect(px, py, 1, 1);
        if (skyHash(px, py, 9) < 0.35) { // estrelinha em cruz
          ctx.fillRect(px - 1, py, 3, 1);
          ctx.fillRect(px, py - 1, 1, 3);
        }
      }
    }

    // Névoa do amanhecer: um véu leve por fatia abaixo do topo da névoa (os vales enchem, os picos ficam limpos)
    function mistParams(zFrom) {
      const m = SKY.indoor ? 0 : SKY.weather.dewMist;
      if (m < 0.01) return null;
      const lo = typeof terrainZBottom !== 'undefined' ? terrainZBottom : Z_MIN;
      const hi = typeof terrainZTop !== 'undefined' ? terrainZTop : TERRAIN_Z_MAX;
      const top = Math.round(lo + (hi - lo) * 0.3);
      const n = Math.max(1, top - zFrom);
      const total = 0.42 * m; // véu total no ponto mais baixo
      const perLevel = 1 - Math.pow(1 - total, 1 / n);
      // véu acumulado de uma altura z até o topo da névoa (usado nas entidades)
      const at = (z) => (z >= top ? 0 : 1 - Math.pow(1 - perLevel, top - z));
      return { top, perLevel, at, color: 'rgba(226, 234, 242, ' };
    }
