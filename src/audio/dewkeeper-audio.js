/**
 * Adaptive modular Web Audio synthesizer & procedural SFX for DewKeeper.
 * Pure ES Module — safe to import in Node.js (creates AudioContext lazily in unlock()).
 */

const PHI = (1 + Math.sqrt(5)) / 2;
const DIGIT_WALK = [-2, -1, 0, 0, 1, 1, 2, -1, 1, 0];
const SCALES = {
  lydian: [0, 2, 4, 6, 7, 9, 11],
  maj_pent: [0, 2, 4, 7, 9],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  min_pent: [0, 3, 5, 7, 10]
};

// Gibbons unbounded BigInt pi spigot
function createPiGen() {
  let q = 1n, r = 0n, t = 1n, k = 1n, n = 3n, l = 3n;
  return () => {
    while (true) {
      if (4n * q + r - t < n * t) {
        const d = Number(n), nr = 10n * (r - n * t);
        n = (10n * (3n * q + r)) / t - 10n * n;
        q *= 10n; r = nr;
        return d;
      }
      const nr = (2n * q + r) * l, nn = (q * (7n * k) + 2n + r * l) / (t * l);
      q *= k; t *= l; l += 2n; k += 1n; n = nn; r = nr;
    }
  };
}

// BigInt Taylor expansion for Euler's number e
function createEulerGen() {
  let idx = 0, digits = '';
  return () => {
    if (idx >= digits.length) {
      const prec = Math.ceil((idx + 192) / 192) * 192, scale = 10n ** BigInt(prec + 20);
      let sum = scale, term = scale, k = 1n;
      while (term > 0n) { term /= k; sum += term; k += 1n; }
      digits = sum.toString().slice(0, prec + 1);
    }
    return digits.charCodeAt(idx++) - 48;
  };
}

const beattyPhi = (n) => Math.floor((n + 1) * PHI) - Math.floor(n * PHI);
function thueMorse(n) {
  let x = n >>> 0, p = 0;
  while (x !== 0) { x &= x - 1; p ^= 1; }
  return p;
}
const primeGate = (n) => n % 7 === 0 || n % 11 === 0 || n % 13 === 0;
const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

function buildScaleMidi(intervals) {
  const out = [];
  for (let oct = 0; oct < 5; oct++) for (const s of intervals) out.push(38 + oct * 12 + s);
  out.push(98);
  return out;
}

/** Create the adaptive DewKeeper audio controller (starts muted until unlock + unmute). */
export function createDewKeeperAudio() {
  let ctx = null, masterLPF = null, masterGain = null, delaySend = null, noiseBuf = null;
  let muted = true, disposed = false;

  const piNext = createPiGen(), eNext = createEulerGen();
  const maestroPi = createPiGen(), maestroE = createEulerGen();
  let barTimer = 0, chordRoot = 0, chordTones = [0, 2, 4];
  const timers = { wind: 0.4, chime: 0.2, pluck: 0.5, flute: 0.7, pad: 0.1 };
  const steps = { wind: 0, chime: 0, pluck: 0, flute: 0, pad: 0 };
  const pitchIdx = { chime: 18, pluck: 11, flute: 14 };

  function ensureGraph() {
    if (ctx || disposed || typeof window === 'undefined') return Boolean(ctx);
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    ctx = new AudioCtx();
    masterLPF = ctx.createBiquadFilter();
    masterLPF.type = 'lowpass'; masterLPF.frequency.value = 5000; masterLPF.Q.value = 0.55;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 3.5; comp.attack.value = 0.015; comp.release.value = 0.22;
    masterGain = ctx.createGain(); masterGain.gain.value = muted ? 0.0001 : 0.72;
    masterLPF.connect(comp); comp.connect(masterGain); masterGain.connect(ctx.destination);

    // Gentle damped stereo delay
    delaySend = ctx.createGain(); delaySend.gain.value = 0.24;
    const dL = ctx.createDelay(2.0), dR = ctx.createDelay(2.0);
    dL.delayTime.value = 0.375; dR.delayTime.value = 0.5;
    const fbL = ctx.createGain(), fbR = ctx.createGain(); fbL.gain.value = 0.24; fbR.gain.value = 0.22;
    const dampL = ctx.createBiquadFilter(), dampR = ctx.createBiquadFilter();
    dampL.type = dampR.type = 'lowpass'; dampL.frequency.value = 2100; dampR.frequency.value = 1850;
    const merger = ctx.createChannelMerger(2), wet = ctx.createGain(); wet.gain.value = 0.38;
    delaySend.connect(dL); delaySend.connect(dR);
    dL.connect(dampL); dampL.connect(fbR); fbR.connect(dR); dampL.connect(merger, 0, 0);
    dR.connect(dampR); dampR.connect(fbL); fbL.connect(dL); dampR.connect(merger, 0, 1);
    merger.connect(wet); wet.connect(masterLPF);

    const len = Math.floor(ctx.sampleRate * 2.5);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0, b0 = 0, b1 = 0, b2 = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.950 * b2 + w * 0.048;
      ch[i] = (b0 + b1 + b2 + w * 0.04) * 0.45;
    }
    return true;
  }

  function route(node, dryLvl = 0.8, wetLvl = 0.34, pan = 0) {
    const panner = ctx.createStereoPanner(), dry = ctx.createGain();
    panner.pan.value = Math.max(-0.9, Math.min(0.9, pan)); dry.gain.value = dryLvl;
    node.connect(panner); panner.connect(dry); dry.connect(masterLPF);
    if (wetLvl > 0) { const fx = ctx.createGain(); fx.gain.value = wetLvl; panner.connect(fx); fx.connect(delaySend); }
  }

  function applyEnv(param, t, peak, atk, rel) {
    const a = Math.max(0.014, atk), r = Math.max(0.04, rel);
    param.setValueAtTime(0.0001, t);
    param.linearRampToValueAtTime(Math.max(0.0002, peak), t + a);
    param.exponentialRampToValueAtTime(0.0001, t + a + r);
    return t + a + r + 0.04;
  }

  function playTone({ freq, freqEnd = 0, type = 'sine', harm = 0, harmGain = 0, atk = 0.015, rel = 0.5, gain = 0.1, lpf = 0, vib = false, pan = 0, wet = 0.36, tOffset = 0 }) {
    const t = ctx.currentTime + tOffset, osc = ctx.createOscillator(), env = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    const stopAt = applyEnv(env.gain, t, gain, atk, rel);
    if (freqEnd > 0) osc.frequency.exponentialRampToValueAtTime(freqEnd, t + Math.max(0.03, atk + rel * 0.8));

    let head = osc;
    if (lpf > 0) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(lpf, t);
      f.frequency.exponentialRampToValueAtTime(Math.max(360, lpf * 0.4), stopAt - 0.03);
      osc.connect(f); head = f;
    }
    head.connect(env);
    if (harm > 0 && harmGain > 0) {
      const h = ctx.createOscillator(), hg = ctx.createGain();
      h.type = 'sine'; h.frequency.setValueAtTime(freq * harm, t);
      applyEnv(hg.gain, t, harmGain, Math.max(0.014, atk), rel * 0.55);
      h.connect(hg); hg.connect(head === osc ? env : head); h.start(t); h.stop(stopAt);
    }
    if (vib) {
      const v = ctx.createOscillator(), vg = ctx.createGain();
      v.frequency.value = 4.6; vg.gain.value = freq * 0.0045;
      v.connect(vg); vg.connect(osc.frequency); v.start(t); v.stop(stopAt);
    }
    route(env, 0.8, wet, pan); osc.start(t); osc.stop(stopAt);
  }

  function playPad(freqs, dur, gain, bright) {
    const t = ctx.currentTime, flt = ctx.createBiquadFilter(), env = ctx.createGain();
    flt.type = 'lowpass'; flt.frequency.value = 500 + bright * 780;
    const stopAt = applyEnv(env.gain, t, gain * 0.45, Math.max(0.28, dur * 0.25), Math.max(1.1, dur));
    flt.connect(env); route(env, 0.76, 0.42, 0);
    for (const f of freqs) {
      const o = ctx.createOscillator();
      o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.detune.value = (Math.random() - 0.5) * 8;
      o.connect(flt); o.start(t); o.stop(stopAt);
    }
  }

  function playNoise({ freq, freqEnd = 0, q = 1.6, rel = 0.2, atk = 0.02, gain = 0.06, pan = 0, wet = 0.4 }) {
    const t = ctx.currentTime, src = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), env = ctx.createGain();
    src.buffer = noiseBuf; src.loop = true; flt.type = 'bandpass'; flt.frequency.setValueAtTime(freq, t); flt.Q.value = q;
    if (freqEnd > 0) flt.frequency.exponentialRampToValueAtTime(freqEnd, t + Math.max(0.04, atk + rel * 0.8));
    const stopAt = applyEnv(env.gain, t, gain, atk, rel);
    src.connect(flt); flt.connect(env); route(env, 0.75, wet, pan);
    src.start(t, Math.random() * 1.4); src.stop(stopAt);
  }

  function stepPitch(key, digit, minI, maxI, scaleLen) {
    let idx = pitchIdx[key] + DIGIT_WALK[digit % 10];
    const deg = ((idx % scaleLen) + scaleLen) % scaleLen;
    if (!chordTones.includes(deg)) {
      const near = chordTones.reduce((a, b) => (Math.abs(b - deg) < Math.abs(a - deg) ? b : a), chordTones[0]);
      idx += Math.sign(near - deg);
    }
    return (pitchIdx[key] = Math.max(minI, Math.min(maxI, idx)));
  }

  function update(world, dt) {
    if (disposed || muted || !ctx || ctx.state !== 'running' || !world || world.collapsed) return;
    const stepDt = Math.min(0.1, Math.max(0, Number(dt) || 0));
    if (stepDt <= 0) return;

    const green = world.stats?.greenRatio ?? 0, tod = world.timeOfDay ?? 12;
    const isNight = tod >= 18 || tod < 6, isDew = (tod >= 5.5 && tod < 7.5) || Boolean(world.dewPulseActive);
    const isStorm = world.weather === 'sandstorm', isRain = world.weather === 'rain', fires = world.stats?.activeFires ?? 0;

    const scaleKey = isNight ? 'dorian' : isDew ? 'lydian' : green >= 0.15 ? (isRain ? 'lydian' : 'maj_pent') : 'min_pent';
    const intervals = SCALES[scaleKey], scaleLen = intervals.length, scaleMidi = buildScaleMidi(intervals);
    const beat = 60 / (isNight ? 58 : isDew ? 66 : green >= 0.45 ? 76 : 68);
    masterLPF.frequency.setTargetAtTime(isNight ? 3600 : isStorm ? 3000 : isDew ? 5600 : green >= 0.45 ? 5800 : 4200, ctx.currentTime, 0.25);

    if ((barTimer += stepDt) >= beat * 4) {
      barTimer -= beat * 4;
      const d = isNight ? maestroE() : maestroPi();
      const pool = scaleLen === 5 ? [0, 0, 2, 3, 4, 0, 3, 2, 4, 0] : [0, 0, 3, 4, 5, 1, 3, 4, 2, 0];
      chordRoot = isStorm && thueMorse(steps.wind) ? (scaleLen === 5 ? 3 : 4) : pool[d % 10];
      chordTones = scaleLen === 5 ? [chordRoot, (chordRoot + 1) % 5, (chordRoot + 3) % 5] : [chordRoot, (chordRoot + 2) % 7, (chordRoot + 4) % 7];
    }

    if ((green < 0.15 || isStorm || isRain || fires > 0) && (timers.wind -= stepDt) <= 0) {
      const s = steps.wind++, tm = thueMorse(s);
      timers.wind = beat * (tm ? 2.4 : 1.6);
      if (isStorm || primeGate(s) || tm) {
        playNoise({ freq: isRain ? 950 : 440 + tm * 240, q: isStorm ? 2.4 : 1.8, rel: 1.5, atk: 0.28, gain: (isStorm ? 0.08 : isRain ? 0.045 : 0.04) + Math.min(0.04, fires * 0.008), pan: (tm - 0.5) * 0.5 });
      }
    }

    if ((isDew || green < 0.15 || isStorm) && (timers.chime -= stepDt) <= 0) {
      const s = steps.chime++, b = beattyPhi(s);
      timers.chime = beat * (isDew ? (b === 2 ? 1.35 : 0.75) : (b === 2 ? 2.2 : 1.4));
      if (isDew || primeGate(s)) {
        const i = stepPitch('chime', b === 2 ? piNext() : eNext(), scaleLen * 2 + 2, scaleMidi.length - 3, scaleLen);
        playTone({ freq: midiToFreq(scaleMidi[i]), harm: 2.0, harmGain: 0.09, atk: 0.015, rel: isDew ? 1.15 : 0.85, gain: isDew ? 0.085 : 0.045, pan: ((i % 7) - 3) * 0.15, wet: 0.5 });
      }
    }

    if ((green >= 0.15 || isNight) && (timers.pluck -= stepDt) <= 0) {
      const s = steps.pluck++, minI = scaleLen, maxI = scaleLen * 3 - 1;
      timers.pluck = beat * (isNight ? (beattyPhi(s) === 2 ? 1.5 : 0.9) : (thueMorse(s) ? 0.75 : 0.5));
      const i = stepPitch('pluck', isNight ? eNext() : piNext(), minI, maxI, scaleLen), harp = isNight || s % 2 === 0;
      playTone({ freq: midiToFreq(scaleMidi[i]), type: harp ? 'triangle' : 'sine', harm: harp ? 0 : 2.98, harmGain: harp ? 0 : 0.08, atk: 0.015, rel: harp ? 0.85 : 0.45, gain: isNight ? 0.075 : 0.068, lpf: harp ? 2200 : 0, pan: (((i - minI) / Math.max(1, maxI - minI)) - 0.5) * 0.6 });
    }

    if ((green >= 0.45 || isRain) && (timers.flute -= stepDt) <= 0) {
      const s = steps.flute++;
      timers.flute = beat * (beattyPhi(s) === 2 ? 1.5 : 0.85);
      if (s % 5 !== 4) {
        const i = stepPitch('flute', piNext(), scaleLen * 2, scaleLen * 3 + 2, scaleLen);
        playTone({ freq: midiToFreq(scaleMidi[i]), type: 'triangle', harm: 2, harmGain: 0.06, atk: 0.045, rel: beat * 1.15, gain: 0.08, lpf: 1950, vib: true, pan: -0.15, wet: 0.42 });
      }
    }

    if ((green >= 0.45 || isRain || isNight) && (timers.pad -= stepDt) <= 0) {
      timers.pad = beat * 6;
      const rootSemi = intervals[chordRoot];
      playPad(chordTones.map((deg, idx) => midiToFreq(50 + (intervals[deg] < rootSemi ? intervals[deg] + 12 : intervals[deg]) + (idx === 1 ? 12 : 0))), beat * 4.5, isNight ? 0.11 : 0.095, isNight ? 0.3 : 0.55);
    }
  }

  const SFX_TONES = {
    dig:   [{ freq: 132, freqEnd: 48, atk: 0.015, rel: 0.14, gain: 0.15, wet: 0.12 }],
    water: [{ freq: 560, freqEnd: 360, atk: 0.014, rel: 0.08, gain: 0.07, wet: 0.45 }, { freq: 680, freqEnd: 1080, atk: 0.014, rel: 0.14, gain: 0.08, wet: 0.5, tOffset: 0.045 }],
    seed:  [{ freq: 740, type: 'triangle', atk: 0.014, rel: 0.11, gain: 0.075, lpf: 2400, wet: 0.28 }],
    build: [{ freq: 210, freqEnd: 145, harm: 2.15, harmGain: 0.07, atk: 0.014, rel: 0.14, gain: 0.11, wet: 0.2 }],
    fire:  [{ freq: 1120, atk: 0.014, rel: 0.05, gain: 0.03, tOffset: 0.05 }],
    dew:   [{ freq: 1174.66, harm: 2.0, harmGain: 0.08, atk: 0.015, rel: 0.65, gain: 0.075, wet: 0.55 }]
  };
  const SFX_NOISE = {
    dig:  { freq: 680, freqEnd: 320, q: 1.6, rel: 0.09, atk: 0.015, gain: 0.055, wet: 0.1 },
    fire: { freq: 460, freqEnd: 1150, q: 1.3, rel: 0.22, atk: 0.02, gain: 0.075, wet: 0.25 }
  };

  function playSfx(kind) {
    if (disposed || muted || !ctx || ctx.state !== 'running') return;
    if (kind === 'collapse') { playPad([midiToFreq(38), midiToFreq(45), midiToFreq(53), midiToFreq(57)], 2.4, 0.15, 0.22); return; }
    if (SFX_TONES[kind]) for (const cfg of SFX_TONES[kind]) playTone(cfg);
    if (SFX_NOISE[kind]) playNoise(SFX_NOISE[kind]);
  }

  async function unlock() {
    if (disposed || typeof window === 'undefined' || !ensureGraph()) return false;
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (_err) { return false; } }
    return ctx.state === 'running';
  }

  function setMuted(next) {
    muted = Boolean(next);
    if (ctx && masterGain) {
      const t = ctx.currentTime;
      masterGain.gain.cancelScheduledValues(t);
      masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), t);
      masterGain.gain.linearRampToValueAtTime(muted ? 0.0001 : 0.72, t + 0.04);
    }
    return muted;
  }

  function dispose() {
    disposed = true;
    if (ctx && ctx.state !== 'closed') { try { ctx.close(); } catch (_err) { /* ignore */ } }
    ctx = masterLPF = masterGain = delaySend = noiseBuf = null;
  }

  return { unlock, setMuted, isMuted: () => muted, update, playSfx, dispose };
}
