/**
 * DewKeeper Title Screen & Landing Hub:
 * Animated Pixel-Art Oasis Backdrop + Login Gate + Game Title Menu + Modals (Saves, Forum, Options).
 */
import {
  subscribeAuth,
  signInWithGoogle,
  signInAsGuest,
  logoutUser,
  loadGuardianProfile,
  saveGuardianProfile
} from '../services/auth-service.js';
import {
  listProfileSaves,
  loadProfileSlot,
  saveProfileSlot,
  deleteProfileSlot
} from '../services/cloud-saves.js';
import {
  FORUM_CATEGORIES,
  listForumPosts,
  createForumPost,
  deleteForumPost,
  listPostReplies,
  createPostReply
} from '../services/community-service.js';
import {
  SUPPORTED_LOCALES,
  LOCALE_LABELS,
  getLocale,
  setLocale,
  getLocalAiEnabled,
  setLocalAiEnabled,
  isMobileDevice,
  t,
  onLocaleChange
} from '../i18n/locale.js';
import { GAME_VERSION } from '../version.js';
import { runWithLoading } from './loading-screen.js';
import { registerBackHandler, syncBackNavigation } from './back-navigation.js';

const SCENE_W = 320;
const SCENE_H = 180;
const SCENE_FPS = 24;
const SCENE_FRAME_MS = 1000 / SCENE_FPS;

const STARS = [
  { x: 18, y: 8, phase: 0.2, big: true },
  { x: 42, y: 16, phase: 1.4, big: false },
  { x: 68, y: 6, phase: 2.3, big: false },
  { x: 96, y: 20, phase: 0.8, big: true },
  { x: 124, y: 10, phase: 3.1, big: false },
  { x: 152, y: 15, phase: 1.9, big: false },
  { x: 184, y: 7, phase: 4.0, big: true },
  { x: 214, y: 19, phase: 2.7, big: false },
  { x: 242, y: 9, phase: 0.5, big: false },
  { x: 274, y: 17, phase: 3.6, big: true },
  { x: 302, y: 11, phase: 1.1, big: false },
  { x: 32, y: 31, phase: 2.9, big: false },
  { x: 84, y: 34, phase: 4.4, big: false },
  { x: 140, y: 29, phase: 0.6, big: false },
  { x: 202, y: 33, phase: 3.3, big: false },
  { x: 258, y: 28, phase: 1.7, big: false },
  { x: 290, y: 35, phase: 2.1, big: false }
];

const CLOUDS = [
  { baseX: 28, y: 24, w: 34, speed: 1.6, top: '#A8646E', bot: '#6A3A4B' },
  { baseX: 146, y: 18, w: 28, speed: 1.2, top: '#9D5C68', bot: '#5D3347' },
  { baseX: 240, y: 32, w: 40, speed: 2.0, top: '#D47B5E', bot: '#8A4847' },
  { baseX: 78, y: 48, w: 46, speed: 2.5, top: '#F7B267', bot: '#B55B45' },
  { baseX: 210, y: 54, w: 36, speed: 2.2, top: '#FDE68A', bot: '#D2774B' }
];

const DEW_MOTES = [
  { x: 64, y: 128, speed: 5.5, phase: 0.3, aqua: false },
  { x: 86, y: 134, speed: 4.8, phase: 1.2, aqua: false },
  { x: 108, y: 144, speed: 6.2, phase: 2.1, aqua: true },
  { x: 122, y: 138, speed: 5.0, phase: 3.4, aqua: true },
  { x: 138, y: 146, speed: 4.4, phase: 0.9, aqua: true },
  { x: 152, y: 141, speed: 5.8, phase: 4.1, aqua: false },
  { x: 168, y: 148, speed: 4.9, phase: 2.7, aqua: true },
  { x: 184, y: 140, speed: 6.0, phase: 1.6, aqua: true },
  { x: 202, y: 136, speed: 4.6, phase: 3.9, aqua: false },
  { x: 218, y: 139, speed: 5.3, phase: 0.7, aqua: false },
  { x: 240, y: 129, speed: 4.5, phase: 2.4, aqua: false },
  { x: 145, y: 118, speed: 5.1, phase: 4.8, aqua: false },
  { x: 175, y: 122, speed: 4.7, phase: 1.9, aqua: false },
  { x: 98, y: 120, speed: 5.6, phase: 3.0, aqua: false }
];

function farDuneY(x) {
  return 98 + Math.sin(x * 0.022) * 7 + Math.cos(x * 0.048) * 3;
}

function midDuneY(x) {
  return 111 + Math.sin(x * 0.028 + 1.4) * 7 + Math.cos(x * 0.015) * 4;
}

function nearDuneY(x) {
  const oasisCenter = (x - 160) / 74;
  const basin = Math.exp(-oasisCenter * oasisCenter) * 14;
  return 125 + Math.sin(x * 0.032 + 0.5) * 4 + basin;
}

function renderTitleScene(ctx, t) {
  ctx.imageSmoothingEnabled = false;
  const px = (x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x | 0, y | 0, w | 0, h | 0);
  };

  // 1. Multi-band warm dusk / golden-hour sky with stepped pixel dither
  const skyBands = [
    { y: 0, h: 22, color: '#1E1B3A', next: '#3B2848' },
    { y: 22, h: 20, color: '#3B2848', next: '#7C3E45' },
    { y: 42, h: 20, color: '#7C3E45', next: '#C2653E' },
    { y: 62, h: 18, color: '#C2653E', next: '#EAA452' },
    { y: 80, h: 16, color: '#EAA452', next: '#FDE68A' },
    { y: 96, h: 26, color: '#FDE68A', next: null }
  ];
  for (const b of skyBands) {
    px(0, b.y, SCENE_W, b.h, b.color);
    if (b.next) {
      ctx.fillStyle = b.next;
      const dy = b.y + b.h - 2;
      for (let x = 0; x < SCENE_W; x += 2) {
        ctx.fillRect(x, dy, 1, 1);
        ctx.fillRect(x + 1, dy + 1, 1, 1);
      }
    }
  }

  // 2. Twinkling pixel stars in upper band
  for (const s of STARS) {
    const lum = Math.sin(t * 2.1 + s.phase);
    if (lum < -0.25) continue;
    const col = lum > 0.55 ? '#FEF9C3' : lum > 0.1 ? '#FDE68A' : '#A78BFA';
    px(s.x, s.y, 1, 1, col);
    if (s.big && lum > 0.65) {
      px(s.x - 1, s.y, 1, 1, '#FDE68A');
      px(s.x + 1, s.y, 1, 1, '#FDE68A');
      px(s.x, s.y - 1, 1, 1, '#FDE68A');
      px(s.x, s.y + 1, 1, 1, '#FDE68A');
    }
  }

  // 3. Glowing pixel sun near the horizon
  const sunX = 160;
  const sunY = 85 + Math.round(Math.sin(t * 0.4) * 0.5);
  const drawPixelDisc = (cx, cy, r, color, dither = false) => {
    ctx.fillStyle = color;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy <= r * r) {
          if (dither && ((dx + dy) & 1) === 0) continue;
          ctx.fillRect(cx + dx, cy + dy, 1, 1);
        }
      }
    }
  };
  drawPixelDisc(sunX, sunY, 24, '#F59E0B', true);
  drawPixelDisc(sunX, sunY, 17, '#FBBF24');
  drawPixelDisc(sunX, sunY, 12, '#FDE047');
  drawPixelDisc(sunX, sunY, 7, '#FEF9C3');

  // 4. Drifting layered pixel clouds
  for (const c of CLOUDS) {
    const span = SCENE_W + 80;
    const cx = Math.floor(((c.baseX + t * c.speed) % span) - 40);
    const w = c.w;
    px(cx + 4, c.y - 3, w - 10, 4, c.top);
    px(cx + 1, c.y, w - 2, 4, c.top);
    px(cx, c.y + 3, w, 3, c.bot);
    px(cx + 6, c.y - 5, Math.floor(w * 0.42), 3, c.top);
  }

  // 5. Far desert dune ridge + sunlit crest
  for (let x = 0; x < SCENE_W; x++) {
    const y = Math.round(farDuneY(x));
    const yNext = Math.round(farDuneY(x + 2));
    px(x, y, 1, SCENE_H - y, '#D99B52');
    if (yNext <= y) {
      px(x, y, 1, 1, '#F6C677');
    }
  }

  // Distant slow-marching pixel camel silhouette on far ridge
  const camelX = Math.floor(338 - ((t * 4.2) % 364));
  const camelY = Math.round(farDuneY(camelX));
  const stride = Math.floor(t * 2.6) % 2;
  const camelCol = '#6B3B1E';
  const packCol = '#9A5B25';
  px(camelX + 1, camelY - 5, 7, 3, camelCol); // body
  px(camelX + 3, camelY - 7, 3, 2, camelCol); // hump
  px(camelX + 2, camelY - 8, 3, 2, packCol);  // saddle pack
  px(camelX, camelY - 7, 2, 3, camelCol);     // neck
  px(camelX - 2, camelY - 8, 3, 2, camelCol); // head facing left
  px(camelX + 8, camelY - 4, 1, 2, camelCol); // tail
  px(camelX + 1 + stride, camelY - 2, 1, 3, camelCol);
  px(camelX + 3 - stride, camelY - 2, 1, 3, camelCol);
  px(camelX + 6 + stride, camelY - 2, 1, 3, camelCol);
  px(camelX + 7 - stride, camelY - 2, 1, 3, camelCol);

  // 6. Mid desert dune ridge
  for (let x = 0; x < SCENE_W; x++) {
    const y = Math.round(midDuneY(x));
    const yNext = Math.round(midDuneY(x + 2));
    px(x, y, 1, SCENE_H - y, '#B9793B');
    if (yNext <= y) {
      px(x, y, 1, 1, '#DDA158');
    }
  }

  // 7. Foreground sand & oasis depression
  for (let x = 0; x < SCENE_W; x++) {
    const y = Math.round(nearDuneY(x));
    px(x, y, 1, SCENE_H - y, '#8E572C');
    px(x, y, 1, 2, '#A96D3B');
  }
  // Warm foreground sand contours
  px(0, 162, SCENE_W, 18, '#7A4823');
  px(0, 171, SCENE_W, 9, '#663B1C');

  // 8. Oasis Pool (turquoise water with animated shimmer + sun reflection)
  const poolCx = 160;
  const poolCy = 150;
  const poolRx = 62;
  const poolRy = 14;
  for (let dy = -poolRy - 2; dy <= poolRy + 2; dy++) {
    for (let dx = -poolRx - 3; dx <= poolRx + 3; dx++) {
      const wave = Math.sin((dx * 0.14) + dy) * 0.06;
      const d = (dx * dx) / (poolRx * poolRx) + (dy * dy) / (poolRy * poolRy) + wave;
      const wx = poolCx + dx;
      const wy = poolCy + dy;
      if (d <= 0.56) {
        px(wx, wy, 1, 1, '#1485A3');
      } else if (d <= 0.96) {
        px(wx, wy, 1, 1, '#28B4CC');
      } else if (d <= 1.07) {
        px(wx, wy, 1, 1, '#5EC7D8');
      } else if (d <= 1.2) {
        px(wx, wy, 1, 1, '#C58A4A');
      }
    }
  }

  // Animated water shimmer & sun reflection column
  for (let row = -10; row <= 10; row += 2) {
    const sway = Math.round(Math.sin(t * 2.8 + row * 0.9) * 3);
    const halfW = Math.max(3, 14 - Math.abs(row));
    px(poolCx - halfW + sway, poolCy + row, halfW * 2, 1, row % 4 === 0 ? '#FEF08A' : '#A5F3FC');
  }
  for (let i = 0; i < 9; i++) {
    const rx = poolCx - 42 + i * 10 + Math.round(Math.sin(t * 1.9 + i) * 2);
    const ry = poolCy - 6 + ((i * 5) % 13);
    const rw = 4 + ((i + Math.floor(t * 2)) % 4);
    px(rx, ry, rw, 1, '#A5F3FC');
  }

  // 9. Lush green reeds & grass ringing the oasis
  const drawReedClump = (rx, ry, count, phase) => {
    px(rx - 2, ry, count * 2 + 2, 2, '#1B4332');
    for (let i = 0; i < count; i++) {
      const h = 4 + ((i * 3 + Math.round(phase * 2)) % 5);
      const sway = Math.round(Math.sin(t * 2.0 + phase + i * 0.7) * 0.8);
      const bx = rx + i * 2;
      px(bx, ry - h + 2, 1, h - 1, '#2E7D32');
      px(bx + sway, ry - h, 1, 2, '#52B788');
    }
  };
  drawReedClump(93, 147, 5, 0.2);
  drawReedClump(104, 139, 4, 1.1);
  drawReedClump(122, 136, 4, 2.0);
  drawReedClump(192, 137, 5, 0.7);
  drawReedClump(214, 142, 6, 1.6);
  drawReedClump(223, 151, 5, 2.5);
  drawReedClump(112, 161, 4, 3.1);
  drawReedClump(204, 161, 4, 0.9);
  drawReedClump(14, 160, 5, 1.4);
  drawReedClump(286, 158, 6, 2.2);

  // 10. Cozy straw cabin (Cabana) beside the oasis
  const cabX = 52;
  const cabY = 123;
  px(cabX - 2, cabY + 15, 32, 3, '#5C341F'); // ground shadow
  px(cabX + 2, cabY + 4, 24, 12, '#7C4A2D'); // front mud-brick wall
  px(cabX + 20, cabY + 4, 6, 12, '#5C341F'); // side shadow wall
  // Thatch roof (stepped pyramid)
  px(cabX - 2, cabY + 2, 32, 3, '#B47B2B');
  px(cabX, cabY - 1, 28, 3, '#D9A441');
  px(cabX + 3, cabY - 4, 22, 3, '#B47B2B');
  px(cabX + 6, cabY - 6, 16, 2, '#EAB308');
  // Door & warm glowing window
  px(cabX + 6, cabY + 8, 6, 8, '#2A1810');
  px(cabX + 7, cabY + 9, 4, 7, '#3B2216');
  const winFlicker = Math.sin(t * 7.5) > 0.2 ? '#FEF08A' : '#FBBF24';
  px(cabX + 14, cabY + 8, 4, 4, '#5C341F');
  px(cabX + 15, cabY + 9, 2, 2, winFlicker);
  // Hanging porch lantern
  px(cabX + 3, cabY + 6, 1, 4, '#451A03');
  px(cabX + 2, cabY + 9, 2, 2, winFlicker);

  // 11. Crackling pixel campfire + rising ember sparks
  const fireX = 91;
  const fireY = 143;
  px(fireX - 4, fireY + 1, 9, 2, '#6E401F');
  px(fireX - 3, fireY, 2, 2, '#78716C');
  px(fireX + 2, fireY, 2, 2, '#57534E');
  px(fireX - 2, fireY + 1, 5, 1, '#451A03'); // logs
  const fTick = Math.floor(t * 9);
  const fH = 3 + (fTick % 3);
  const fOff = (fTick % 2) - 0.5;
  px(fireX - 2, fireY - fH + 1, 5, fH, '#EA580C');
  px(fireX - 1 + Math.round(fOff * 0.5), fireY - fH, 3, fH, '#FB923C');
  px(fireX, fireY - fH + 1, 2, Math.max(2, fH - 1), '#FDE047');
  px(fireX, fireY - 1, 1, 1, '#FEF9C3');
  // Rising ember sparks
  for (let e = 0; e < 5; e++) {
    const progress = (t * 0.75 + e * 0.21) % 1;
    const ex = fireX + Math.round(Math.sin(t * 4 + e * 2.3) * 2.5);
    const ey = Math.round(fireY - 4 - progress * 20);
    const ecol = progress < 0.45 ? '#FEF08A' : progress < 0.8 ? '#FB923C' : '#EA580C';
    px(ex, ey, 1, 1, ecol);
  }

  // 12. Flanking swaying pixel palm trees
  const drawPalm = (bx, by, height, leanDir, phase) => {
    const sway = Math.sin(t * 1.45 + phase) * 1.3;
    let tx = bx;
    let ty = by;
    const steps = Math.max(6, Math.floor(height / 3));
    for (let i = 0; i < steps; i++) {
      const frac = i / steps;
      const curX = Math.round(bx + leanDir * frac * 6 + sway * frac * 0.6);
      const curY = Math.round(by - frac * height);
      px(curX, curY, 2, 3, i % 2 === 0 ? '#5C341F' : '#7C4A2D');
      tx = curX;
      ty = curY;
    }
    // Coconuts
    px(tx - 1, ty + 1, 2, 2, '#451A03');
    px(tx + 2, ty + 1, 2, 2, '#451A03');

    // Swaying frond arcs
    const frondDirs = [
      { dx: -1, dy: -0.35, len: 13 },
      { dx: -0.8, dy: 0.35, len: 11 },
      { dx: 0.1, dy: -0.75, len: 10 },
      { dx: 0.9, dy: -0.3, len: 13 },
      { dx: 0.85, dy: 0.4, len: 11 }
    ];
    for (let f = 0; f < frondDirs.length; f++) {
      const fd = frondDirs[f];
      const fSway = Math.sin(t * 1.6 + phase + f * 0.5) * 1.1;
      for (let s = 1; s <= fd.len; s++) {
        const drop = (s * s) * 0.04;
        const fx = Math.round(tx + fd.dx * s + (fSway * s) / fd.len);
        const fy = Math.round(ty + fd.dy * s + drop);
        const col = s < 5 ? '#1B4332' : s < 10 ? '#2E7D32' : '#52B788';
        px(fx, fy, 2, 2, col);
        if (s > 3 && s % 2 === 0) {
          px(fx, fy + 2, 1, 1, '#1B4332');
        }
      }
    }
  };
  drawPalm(22, 146, 52, 1, 0.2);
  drawPalm(42, 138, 37, 0.8, 1.3);
  drawPalm(294, 146, 54, -1, 0.8);
  drawPalm(272, 137, 39, -0.8, 2.1);
  drawPalm(234, 136, 28, -0.5, 2.9);

  // 13. Tiny white/ochre pixel chicken pecking by the reeds
  const chkWalk = Math.round(Math.sin(t * 0.7) * 4);
  const chkX = 198 + chkWalk;
  const chkY = 140;
  const pecking = Math.sin(t * 4.2) > 0.58;
  px(chkX, chkY + 2, 1, 1, '#D97706'); // leg 1
  px(chkX + 2, chkY + 2, 1, 1, '#D97706'); // leg 2
  px(chkX - 1, chkY, 4, 2, '#FFFBEB'); // body
  px(chkX, chkY + 1, 2, 1, '#E6C98F'); // ochre wing
  const headY = pecking ? chkY + 1 : chkY - 1;
  px(chkX - 2, headY, 2, 2, '#FFFBEB'); // head
  px(chkX - 2, headY - 1, 1, 1, '#EF4444'); // comb
  px(chkX - 3, headY + 1, 1, 1, '#F59E0B'); // beak

  // 14. Floating golden dew motes
  for (const m of DEW_MOTES) {
    const mx = Math.round(m.x + Math.sin(t * 1.1 + m.phase) * 5);
    const rise = (t * m.speed + m.phase * 9) % 34;
    const my = Math.round(m.y - rise);
    const pulse = Math.sin(t * 3.0 + m.phase);
    if (pulse < -0.4) continue;
    const col = m.aqua
      ? (pulse > 0.35 ? '#A5F3FC' : '#5EC7D8')
      : (pulse > 0.35 ? '#FEF9C3' : '#FDE68A');
    px(mx, my, 1, 1, col);
  }
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

export function createLandingHub({ store, onEnterWorld, onCreateNewWorld, onOpenCharEditor, onCustomizeForNewGame }) {
  // 1. Shared Animated Pixel-Art Oasis Diorama Backdrop
  const backdrop = document.createElement('div');
  backdrop.id = 'titleBackdrop';
  backdrop.className = 'title-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.innerHTML = `
    <canvas class="title-scene-canvas" width="${SCENE_W}" height="${SCENE_H}"></canvas>
    <div class="title-vignette"></div>
  `;
  document.body.appendChild(backdrop);

  const sceneCanvas = backdrop.querySelector('.title-scene-canvas');
  const sceneCtx = sceneCanvas?.getContext?.('2d') || null;
  let rafId = 0;
  let sceneStartMs = 0;
  let lastDrawMs = 0;

  function prefersReducedMotion() {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function stopScene() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function startScene() {
    if (!sceneCtx) return;
    if (prefersReducedMotion()) {
      stopScene();
      renderTitleScene(sceneCtx, 1.2);
      return;
    }
    if (rafId) return;
    sceneStartMs = performance.now();
    lastDrawMs = 0;
    const tick = (now) => {
      if (backdrop.classList.contains('hidden')) {
        rafId = 0;
        return;
      }
      if (!lastDrawMs || now - lastDrawMs >= SCENE_FRAME_MS) {
        lastDrawMs = now;
        const tSec = (now - sceneStartMs) * 0.001;
        renderTitleScene(sceneCtx, tSec);
      }
      rafId = requestAnimationFrame(tick);
    };
    renderTitleScene(sceneCtx, 0);
    rafId = requestAnimationFrame(tick);
  }

  // 2. Cozy Game Login Gate
  const gate = document.createElement('div');
  gate.id = 'loginGate';
  gate.className = 'login-gate';
  gate.innerHTML = `
    <div class="login-card title-plaque">
      <div class="landing-badge">v${GAME_VERSION} · Playtest</div>
      <div class="login-emblem" aria-hidden="true">🌴💧</div>
      <h1 class="login-title">DEWKEEPER</h1>
      <p class="login-sub">Desperte o oásis. Cultive o vale. Veja sua vila ganhar vida.</p>
      <div class="login-status hidden" id="loginGateStatus"></div>
      <div class="login-actions">
        <button class="lbtn lbtn-primary lbtn-lg title-cta-btn" id="gateBtnGoogle" type="button">▶ Entrar com Google</button>
      </div>
      <p class="login-note">Seus 3 vales, guardião e progresso ficam salvos na nuvem com segurança.</p>
    </div>
  `;
  document.body.appendChild(gate);

  const bootCover = document.getElementById('bootCover');
  if (bootCover) bootCover.remove();

  // 3. True Game Title Screen (#landingHub) + Modals
  const root = document.createElement('div');
  root.id = 'landingHub';
  root.className = 'landing-hub hidden';
  document.body.appendChild(root);

  let currentUser = null;
  let profile = null;
  let slots = store.listSlots();
  let posts = [];
  let activeCategory = 'all';
  let expandedPostId = null;
  let repliesMap = new Map();
  let statusMsg = '';
  let loadingForum = false;
  let launchingSlot = false;

  root.innerHTML = `
    <div class="title-screen-shell">
      <header class="title-topbar">
        <div class="title-topbar-left">
          <span class="landing-badge">v${GAME_VERSION} · Playtest</span>
          <div class="landing-status hidden" id="landingStatus" role="status"></div>
        </div>
        <div class="landing-auth" id="landingAuthBar"></div>
      </header>

      <main class="title-hero">
        <div class="title-crest-box">
          <div class="title-emblem" aria-hidden="true">🌴 💧 🐪</div>
          <h1 class="landing-title title-display">DEWKEEPER</h1>
          <div class="title-subtitle-row">
            <p class="landing-sub title-tagline">Um vale vivo em voxel 3D</p>
          </div>
        </div>

        <nav class="title-menu" aria-label="Menu principal">
          <button class="title-menu-btn is-primary" id="btnTitleContinue" type="button">▶ CONTINUAR (0/3)</button>
          <button class="title-menu-btn" id="btnTitleNewGame" type="button">🌱 NOVO JOGO</button>
          <button class="title-menu-btn" id="btnOpenForumModal" type="button">💬 COMUNIDADE &amp; FÓRUM</button>
          <button class="title-menu-btn" id="btnOpenOptionsModal" type="button">⚙️ OPÇÕES (Idioma &amp; IA Local)</button>
        </nav>
      </main>
    </div>

    <!-- Modal: Meus Vales (3 Save Slots) -->
    <div class="title-modal-backdrop hidden" id="titleModalSaves" role="dialog" aria-modal="true" aria-labelledby="titleModalSavesHeading">
      <div class="title-modal-card title-modal-wide">
        <div class="title-modal-head">
          <div class="title-modal-title-wrap">
            <h2 id="titleModalSavesHeading">🗺️ Meus Vales (3 Saves)</h2>
            <span class="landing-hint" id="savesSyncHint">Local + Nuvem</span>
          </div>
          <button class="title-modal-close" type="button" data-close-modal="titleModalSaves" aria-label="Fechar">✕</button>
        </div>
        <div class="title-modal-body">
          <div class="landing-status is-err hidden" id="savesModalNotice" role="alert"></div>
          <div class="landing-slots" id="landingSlots"></div>
        </div>
      </div>
    </div>

    <!-- Modal: Comunidade & Fórum -->
    <div class="title-modal-backdrop hidden" id="titleModalForum" role="dialog" aria-modal="true" aria-labelledby="titleModalForumHeading">
      <div class="title-modal-card title-modal-wide">
        <div class="title-modal-head">
          <div class="title-modal-title-wrap">
            <h2 id="titleModalForumHeading">💬 Comunidade &amp; Fórum</h2>
          </div>
          <div class="title-modal-head-actions">
            <button class="lbtn lbtn-ghost" id="btnRefreshForum" type="button">↻ Atualizar</button>
            <button class="title-modal-close" type="button" data-close-modal="titleModalForum" aria-label="Fechar">✕</button>
          </div>
        </div>
        <div class="title-modal-body title-forum-body">
          <div class="forum-cats" id="forumCats"></div>
          <form class="forum-composer" id="forumComposer">
            <div class="forum-composer-row">
              <input id="forumTitle" type="text" maxlength="90" placeholder="Título do tópico (ex.: Ideia para o Ferramenteiro)" required />
              <select id="forumCategory">
                ${FORUM_CATEGORIES.map((c) => `<option value="${c.id}">${c.label}</option>`).join('')}
              </select>
            </div>
            <textarea id="forumBody" rows="2" maxlength="1500" placeholder="Compartilhe feedback, bugs, seeds ou ideias..." required></textarea>
            <div class="forum-composer-actions">
              <span class="landing-hint" id="forumAuthNote"></span>
              <button class="lbtn lbtn-primary" type="submit">Publicar</button>
            </div>
          </form>
          <div class="forum-posts" id="forumPosts"></div>
        </div>
      </div>
    </div>

    <!-- Modal: Opções (Idioma & IA Local) -->
    <div class="title-modal-backdrop hidden" id="titleModalOptions" role="dialog" aria-modal="true" aria-labelledby="titleModalOptionsHeading">
      <div class="title-modal-card title-modal-compact">
        <div class="title-modal-head">
          <div class="title-modal-title-wrap">
            <h2 id="titleModalOptionsHeading">⚙️ Opções</h2>
          </div>
          <button class="title-modal-close" type="button" data-close-modal="titleModalOptions" aria-label="Fechar">✕</button>
        </div>
        <div class="title-modal-body title-options-body">
          <div class="title-option-block">
            <span class="landing-prefs-label" id="landingLangLabel"></span>
            <div class="landing-lang-group" id="landingLangGroup"></div>
          </div>
          <div class="title-option-block">
            <button type="button" class="ai-toggle-btn" id="btnToggleLocalAi" aria-pressed="true"></button>
            <span class="landing-hint landing-ai-hint" id="landingAiHint"></span>
          </div>
          <div class="title-option-block">
            <span class="landing-prefs-label" id="landingControlsLabel"></span>
            <ul class="landing-controls-list" id="landingControlsList"></ul>
          </div>
        </div>
      </div>
    </div>
  `;

  const gateStatusEl = gate.querySelector('#loginGateStatus');
  const authBarEl = root.querySelector('#landingAuthBar');
  const statusEl = root.querySelector('#landingStatus');
  const btnContinueEl = root.querySelector('#btnTitleContinue');
  const btnNewGameEl = root.querySelector('#btnTitleNewGame');
  const btnOpenForumEl = root.querySelector('#btnOpenForumModal');
  const btnOpenOptionsEl = root.querySelector('#btnOpenOptionsModal');

  const savesModalEl = root.querySelector('#titleModalSaves');
  const savesNoticeEl = root.querySelector('#savesModalNotice');
  const forumModalEl = root.querySelector('#titleModalForum');
  const optionsModalEl = root.querySelector('#titleModalOptions');
  const allModals = [savesModalEl, forumModalEl, optionsModalEl];

  const langLabelEl = root.querySelector('#landingLangLabel');
  const langGroupEl = root.querySelector('#landingLangGroup');
  const btnToggleLocalAiEl = root.querySelector('#btnToggleLocalAi');
  const aiHintEl = root.querySelector('#landingAiHint');
  const controlsLabelEl = root.querySelector('#landingControlsLabel');
  const controlsListEl = root.querySelector('#landingControlsList');
  const slotsEl = root.querySelector('#landingSlots');
  const syncHintEl = root.querySelector('#savesSyncHint');
  const forumCatsEl = root.querySelector('#forumCats');
  const forumPostsEl = root.querySelector('#forumPosts');
  const forumAuthNoteEl = root.querySelector('#forumAuthNote');
  const composerEl = root.querySelector('#forumComposer');

  function closeAllModals() {
    for (const m of allModals) {
      m?.classList.add('hidden');
    }
    syncBackNavigation();
  }

  function openModal(modalEl) {
    closeAllModals();
    modalEl?.classList.remove('hidden');
    syncBackNavigation();
  }

  // Voltar do Android fecha o modal da tela inicial em vez de sair.
  registerBackHandler('landing-modal', {
    priority: 100,
    isOpen: () => !root.classList.contains('hidden')
      && allModals.some((m) => m && !m.classList.contains('hidden')),
    close: closeAllModals
  });

  function setSavesNotice(msg, isErr = true) {
    if (!savesNoticeEl) return;
    savesNoticeEl.textContent = msg || '';
    savesNoticeEl.classList.toggle('hidden', !msg);
    savesNoticeEl.classList.toggle('is-err', Boolean(isErr));
  }

  function renderMenuActions() {
    const usedCount = (slots || []).filter((s) => s && !s.empty).length;
    if (btnContinueEl) {
      btnContinueEl.textContent = `▶ CONTINUAR (${usedCount}/3)`;
      btnContinueEl.disabled = usedCount === 0;
      btnContinueEl.classList.toggle('is-primary', usedCount > 0);
    }
    if (btnNewGameEl) {
      btnNewGameEl.classList.toggle('is-primary', usedCount === 0);
    }
  }

  function renderPrefs() {
    const activeLocale = getLocale();
    const aiEnabled = getLocalAiEnabled();

    if (langLabelEl) {
      langLabelEl.textContent = t('landing.langLabel');
    }

    if (langGroupEl) {
      langGroupEl.innerHTML = SUPPORTED_LOCALES.map((loc) => {
        const isActive = loc === activeLocale;
        return `<button type="button" class="lang-pill ${isActive ? 'active' : ''}" data-locale="${esc(loc)}" aria-pressed="${isActive ? 'true' : 'false'}">${esc(LOCALE_LABELS[loc] || loc)}</button>`;
      }).join('');
    }

    if (btnToggleLocalAiEl) {
      btnToggleLocalAiEl.classList.toggle('active', aiEnabled);
      btnToggleLocalAiEl.classList.toggle('is-on', aiEnabled);
      btnToggleLocalAiEl.setAttribute('aria-pressed', aiEnabled ? 'true' : 'false');
      btnToggleLocalAiEl.textContent = `${t('landing.aiLabel')}: ${t(aiEnabled ? 'landing.aiOn' : 'landing.aiOff')}`;
    }

    if (aiHintEl) {
      aiHintEl.textContent = t(isMobileDevice() ? 'landing.aiHintMobile' : 'landing.aiHint');
    }

    if (controlsLabelEl) {
      controlsLabelEl.textContent = t('landing.controlsLabel');
    }
    if (controlsListEl) {
      controlsListEl.innerHTML = [
        'landing.controlsMove',
        'landing.controlsInteract',
        'landing.controlsRotate',
        'landing.controlsChat'
      ].map((key) => `<li>${esc(t(key))}</li>`).join('');
    }
  }

  function setStatus(msg, isErr = false) {
    statusMsg = msg || '';
    statusEl.textContent = statusMsg;
    statusEl.classList.toggle('hidden', !statusMsg);
    statusEl.classList.toggle('is-err', Boolean(isErr));
  }

  function renderAuthBar() {
    if (!currentUser) {
      authBarEl.innerHTML = `
        <button class="lbtn lbtn-primary" id="btnGoogleLogin" type="button">Entrar com Google</button>
        <button class="lbtn lbtn-ghost" id="btnGuestLogin" type="button">Convidado</button>
      `;
      syncHintEl.textContent = 'Offline (LocalStorage)';
      forumAuthNoteEl.textContent = 'Entre com Google ou Convidado para postar.';
    } else {
      const name = profile?.displayName || currentUser.displayName || (currentUser.isAnonymous ? 'Viajante' : 'Guardião');
      authBarEl.innerHTML = `
        <div class="profile-chip">
          <span class="profile-dot"></span>
          <input class="profile-name-input" id="profileNameInput" value="${esc(name)}" maxlength="40" title="Editar apelido" />
          <button class="lbtn lbtn-mini" id="btnSaveProfile" type="button">Salvar</button>
        </div>
        ${currentUser.isAnonymous ? '<button class="lbtn lbtn-primary" id="btnLinkGoogle" type="button">Vincular Google</button>' : ''}
        <button class="lbtn lbtn-ghost" id="btnLogout" type="button">Sair</button>
      `;
      syncHintEl.textContent = currentUser.isAnonymous ? 'Nuvem (Convidado)' : 'Nuvem (Google)';
      forumAuthNoteEl.textContent = `Postando como ${name}`;
    }
  }

  function renderSlots() {
    slotsEl.innerHTML = slots.map((s, idx) => {
      if (s.empty) {
        return `
          <div class="slot-card is-empty" data-slot="${s.slot}">
            <div class="slot-top">
              <strong>Slot ${idx + 1} · Vazio</strong>
              <span class="slot-tag">Livre</span>
            </div>
            <div class="slot-new-row">
              <input class="slot-name-input" type="text" maxlength="40" placeholder="Nome do vale (ex.: Oásis Sul)" value="Vale #${idx + 1}" />
              <button class="lbtn lbtn-primary" data-action="new" data-slot="${s.slot}" type="button">Novo Vale</button>
            </div>
          </div>
        `;
      }
      return `
        <div class="slot-card" data-slot="${s.slot}">
          <div class="slot-top">
            <div>
              <strong>${esc(s.name)}</strong>
              <div class="slot-meta">Dia ${s.day} · Era ${s.generation} · 👥 ${s.villagersCount} · 🌳 ${s.treeCount}</div>
            </div>
            <span class="slot-tag ${s.source === 'cloud' ? 'is-cloud' : ''}">${s.source === 'cloud' ? '☁️ Nuvem' : '💾 Local'}</span>
          </div>
          <div class="slot-bottom">
            <span class="slot-date">${fmtDate(s.updatedAt)}</span>
            <div class="slot-actions">
              <button class="lbtn lbtn-primary" data-action="play" data-slot="${s.slot}" type="button">Jogar</button>
              <button class="lbtn lbtn-ghost" data-action="overwrite" data-slot="${s.slot}" type="button" title="Começar vale novo neste slot">Novo</button>
              <button class="lbtn lbtn-danger" data-action="delete" data-slot="${s.slot}" type="button">Excluir</button>
            </div>
          </div>
        </div>
      `;
    }).join('');
    renderMenuActions();
  }

  function renderForumCats() {
    const all = [{ id: 'all', label: 'Todos' }, ...FORUM_CATEGORIES];
    forumCatsEl.innerHTML = all.map((c) => `
      <button type="button" class="fcat-btn ${activeCategory === c.id ? 'active' : ''}" data-cat="${c.id}">${c.label}</button>
    `).join('');
  }

  function renderForumPosts() {
    if (loadingForum) {
      forumPostsEl.innerHTML = `<div class="forum-empty">Carregando comunidade...</div>`;
      return;
    }
    if (!posts.length) {
      forumPostsEl.innerHTML = `<div class="forum-empty">Nenhum tópico ainda nessa categoria. Seja o primeiro a postar!</div>`;
      return;
    }
    forumPostsEl.innerHTML = posts.map((p) => {
      const isExpanded = expandedPostId === p.id;
      const replies = repliesMap.get(p.id) || [];
      const isOwner = currentUser && p.authorUid === currentUser.uid;
      return `
        <article class="fpost" data-post-id="${esc(p.id)}">
          <div class="fpost-head">
            <span class="fpost-cat">${esc(p.category || 'geral')}</span>
            <strong class="fpost-title">${esc(p.title)}</strong>
            ${isOwner ? `<button class="lbtn lbtn-mini lbtn-danger" data-post-action="delete" data-id="${esc(p.id)}" type="button">✕</button>` : ''}
          </div>
          <p class="fpost-body">${esc(p.body)}</p>
          <div class="fpost-foot">
            <span>por <b>${esc(p.authorName)}</b> · ${fmtDate(p.createdAt)}</span>
            <button class="lbtn lbtn-mini" data-post-action="toggle-replies" data-id="${esc(p.id)}" type="button">
              💬 ${p.replyCount || replies.length || 0} respostas
            </button>
          </div>
          ${isExpanded ? `
            <div class="freplies">
              ${replies.length === 0 ? '<div class="freply-empty">Sem respostas ainda.</div>' : replies.map((r) => `
                <div class="freply">
                  <b>${esc(r.authorName)}</b> <span>${fmtDate(r.createdAt)}</span>
                  <p>${esc(r.body)}</p>
                </div>
              `).join('')}
              <form class="freply-form" data-reply-for="${esc(p.id)}">
                <input type="text" maxlength="800" placeholder="Escrever resposta..." required />
                <button class="lbtn lbtn-mini lbtn-primary" type="submit">Responder</button>
              </form>
            </div>
          ` : ''}
        </article>
      `;
    }).join('');
  }

  async function refreshSaves() {
    slots = await listProfileSaves(currentUser, store);
    renderSlots();
  }

  async function refreshForum() {
    loadingForum = true;
    renderForumPosts();
    try {
      posts = await listForumPosts(activeCategory);
    } catch (err) {
      posts = [];
      setStatus(`Fórum indisponível offline ou aguardando publicação das regras: ${err?.message || ''}`, false);
    } finally {
      loadingForum = false;
      renderForumPosts();
    }
  }

  // Gate events
  gate.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('button');
    if (!btn) return;
    gateStatusEl.classList.add('hidden');
    gateStatusEl.textContent = '';
    try {
      if (btn.id === 'gateBtnGoogle') await signInWithGoogle();
    } catch (err) {
      gateStatusEl.textContent = err?.message || 'Erro ao entrar.';
      gateStatusEl.classList.remove('hidden');
    }
  });

  function buildInitialGuardianAppearance() {
    const base = profile?.playerAppearance && typeof profile.playerAppearance === 'object'
      ? { ...profile.playerAppearance }
      : null;
    const profileName = String(profile?.displayName || currentUser?.displayName || '').trim();
    if (base) {
      if (!base.name && profileName) base.name = profileName.slice(0, 24);
      return base;
    }
    return null;
  }

  async function finishCreateAndEnter(slotId, slotName, appearance) {
    if (launchingSlot) return;
    launchingSlot = true;
    setStatus('');
    try {
      let freshWorld = null;
      await runWithLoading({
        title: slotName || 'Novo vale',
        stages: [
          { label: 'Gerando o terreno do vale...', run: () => { freshWorld = onCreateNewWorld?.(profile?.pace || 'jogo', appearance); } },
          { label: 'Plantando o oásis e acordando o Guardião...', run: () => {
            if (appearance && typeof appearance === 'object') {
              profile = { ...(profile || {}), playerAppearance: appearance };
            }
          } },
          { label: currentUser ? 'Guardando o vale na nuvem...' : 'Guardando o vale neste aparelho...', run: async () => {
            if (freshWorld) await saveProfileSlot(currentUser, store, slotId, freshWorld, slotName);
          } },
          { label: 'Entrando no vale...', run: async () => {
            if (!freshWorld) return;
            await refreshSaves();
            hide();
            onEnterWorld?.(freshWorld, slotId, slotName, { isNew: true });
          } }
        ]
      });
    } catch (err) {
      setStatus(err?.message || 'Não foi possível criar o novo vale.', true);
    } finally {
      launchingSlot = false;
    }
  }

  function startNewGameFlow(slotId, slotName) {
    if (launchingSlot) return;
    closeAllModals();
    setSavesNotice('');
    const initialAppearance = buildInitialGuardianAppearance();
    if (typeof onCustomizeForNewGame === 'function') {
      onCustomizeForNewGame(initialAppearance, (confirmedAppearance) => {
        finishCreateAndEnter(slotId, slotName, confirmedAppearance);
      });
      return;
    }
    finishCreateAndEnter(slotId, slotName, initialAppearance);
  }

  // Main Title Menu events
  btnContinueEl?.addEventListener('click', () => {
    setSavesNotice('');
    renderSlots();
    openModal(savesModalEl);
  });

  btnNewGameEl?.addEventListener('click', () => {
    setSavesNotice('');
    const emptySlot = (slots || []).find((s) => s && s.empty);
    if (emptySlot) {
      const slotNum = String(emptySlot.slot || 'slot1').replace('slot', '');
      startNewGameFlow(emptySlot.slot, `Vale #${slotNum}`);
    } else {
      renderSlots();
      openModal(savesModalEl);
      setSavesNotice('Todos os 3 slots estão ocupados. Exclua um vale ou clique em "Novo" para liberar espaço.', true);
    }
  });

  btnOpenForumEl?.addEventListener('click', () => {
    openModal(forumModalEl);
    if (!posts.length && !loadingForum) {
      refreshForum();
    }
  });

  btnOpenOptionsEl?.addEventListener('click', () => {
    renderPrefs();
    openModal(optionsModalEl);
  });

  // Modal close handlers (✕ button, backdrop click, Escape key)
  for (const modalEl of allModals) {
    modalEl?.addEventListener('click', (ev) => {
      if (ev.target === modalEl || ev.target.closest('[data-close-modal]')) {
        closeAllModals();
      }
    });
  }

  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (root.classList.contains('hidden')) return;
    const openOne = allModals.find((m) => m && !m.classList.contains('hidden'));
    if (openOne) {
      ev.preventDefault();
      closeAllModals();
    }
  });

  // Auth events
  authBarEl.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('button');
    if (!btn) return;
    setStatus('');
    try {
      if (btn.id === 'btnGoogleLogin' || btn.id === 'btnLinkGoogle') {
        await signInWithGoogle();
      } else if (btn.id === 'btnGuestLogin') {
        await signInAsGuest();
      } else if (btn.id === 'btnLogout') {
        await logoutUser();
      } else if (btn.id === 'btnSaveProfile' && currentUser) {
        const input = root.querySelector('#profileNameInput');
        const nextName = input?.value?.trim();
        if (nextName) {
          profile = { ...(profile || {}), ...(await saveGuardianProfile(currentUser, { displayName: nextName })) };
          renderAuthBar();
          setStatus('Apelido salvo no perfil!');
        }
      }
    } catch (err) {
      setStatus(err?.message || 'Erro de autenticação.', true);
    }
  });

  // Slot events inside Saves Modal
  slotsEl.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const slotId = btn.dataset.slot;
    const card = btn.closest('.slot-card');
    const nameInput = card?.querySelector('.slot-name-input');
    const slotName = nameInput?.value?.trim() || `Vale #${slotId.replace('slot', '')}`;
    setStatus('');

    if (action === 'play') {
      const playName = slots.find((s) => s.slot === slotId)?.name || slotName;
      let loaded = null;
      await runWithLoading({
        title: playName,
        stages: [
          { label: currentUser ? 'Buscando o save na nuvem...' : 'Lendo o save deste aparelho...', run: async () => {
            loaded = await loadProfileSlot(currentUser, store, slotId);
          } },
          { label: 'Acordando os moradores...', run: () => {
            if (!loaded) throw new Error('Save vazio ou corrompido.');
          } },
          { label: 'Entrando no vale...', run: () => {
            hide();
            onEnterWorld?.(loaded, slotId, playName, { isNew: false });
          } }
        ]
      }).catch((err) => setStatus(err?.message || 'Save vazio ou corrompido.', true));
    } else if (action === 'new') {
      startNewGameFlow(slotId, slotName);
    } else if (action === 'overwrite') {
      const existingName = slots.find((s) => s.slot === slotId)?.name || slotName;
      if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
        const ok = window.confirm(`Substituir "${existingName}" por um novo vale? O progresso atual desse slot será perdido.`);
        if (!ok) return;
      }
      startNewGameFlow(slotId, slotName);
    } else if (action === 'delete') {
      const existingName = slots.find((s) => s.slot === slotId)?.name || slotName;
      if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
        const ok = window.confirm(`Tem certeza que deseja excluir permanentemente "${existingName}"? Essa ação não pode ser desfeita.`);
        if (!ok) return;
      }
      await deleteProfileSlot(currentUser, store, slotId);
      setSavesNotice('');
      await refreshSaves();
      setStatus(`Vale "${existingName}" excluído.`);
    }
  });

  // Language & Local AI preference events inside Options Modal
  langGroupEl?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-locale]');
    if (!btn) return;
    const nextLocale = btn.dataset.locale;
    if (!nextLocale) return;
    setLocale(nextLocale);
  });

  btnToggleLocalAiEl?.addEventListener('click', () => {
    const next = !getLocalAiEnabled();
    if (next && isMobileDevice()) {
      if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t('landing.aiMobileConfirm'))) {
        return;
      }
    }
    setLocalAiEnabled(next);
    renderPrefs();
  });

  onLocaleChange(() => {
    renderPrefs();
  });

  // Forum events inside Forum Modal
  root.querySelector('#btnRefreshForum')?.addEventListener('click', refreshForum);

  forumCatsEl.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.fcat-btn');
    if (!btn) return;
    activeCategory = btn.dataset.cat;
    renderForumCats();
    refreshForum();
  });

  composerEl.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!currentUser) {
      setStatus('Entre com Google ou Convidado acima para publicar no fórum.', true);
      return;
    }
    const title = root.querySelector('#forumTitle').value.trim();
    const body = root.querySelector('#forumBody').value.trim();
    const category = root.querySelector('#forumCategory').value;
    if (!title || !body) return;
    try {
      const authorName = profile?.displayName || currentUser.displayName || 'Viajante';
      await createForumPost(currentUser, authorName, { title, body, category });
      root.querySelector('#forumTitle').value = '';
      root.querySelector('#forumBody').value = '';
      await refreshForum();
    } catch (err) {
      setStatus(err?.message || 'Falha ao publicar tópico.', true);
    }
  });

  forumPostsEl.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('button[data-post-action]');
    if (!btn) return;
    const act = btn.dataset.postAction;
    const postId = btn.dataset.id;
    if (act === 'delete') {
      try {
        await deleteForumPost(postId);
        await refreshForum();
      } catch (err) {
        setStatus(err?.message || 'Não foi possível excluir.', true);
      }
    } else if (act === 'toggle-replies') {
      if (expandedPostId === postId) {
        expandedPostId = null;
        renderForumPosts();
      } else {
        expandedPostId = postId;
        try {
          repliesMap.set(postId, await listPostReplies(postId));
        } catch {}
        renderForumPosts();
      }
    }
  });

  forumPostsEl.addEventListener('submit', async (ev) => {
    const form = ev.target.closest('.freply-form');
    if (!form) return;
    ev.preventDefault();
    if (!currentUser) {
      setStatus('Entre com Google ou Convidado para responder.', true);
      return;
    }
    const postId = form.dataset.replyFor;
    const input = form.querySelector('input');
    const body = input.value.trim();
    if (!body) return;
    try {
      const authorName = profile?.displayName || currentUser.displayName || 'Viajante';
      await createPostReply(postId, currentUser, authorName, body);
      repliesMap.set(postId, await listPostReplies(postId));
      const p = posts.find((x) => x.id === postId);
      if (p) p.replyCount = (p.replyCount || 0) + 1;
      renderForumPosts();
    } catch (err) {
      setStatus(err?.message || 'Falha ao enviar resposta.', true);
    }
  });

  subscribeAuth(async (user) => {
    currentUser = user;
    if (!user) {
      profile = null;
      closeAllModals();
      root.classList.add('hidden');
      gate.classList.remove('hidden');
      backdrop.classList.remove('hidden');
      startScene();
      return;
    }
    gate.classList.add('hidden');
    root.classList.remove('hidden');
    backdrop.classList.remove('hidden');
    startScene();
    profile = await loadGuardianProfile(user).catch(() => null);
    if (Array.isArray(profile?.unlockedVillagers)) {
      const merged = new Set(profile.unlockedVillagers);
      try {
        const local = JSON.parse(localStorage.getItem('dewfall_album_v1') || '[]');
        if (Array.isArray(local)) local.forEach((id) => merged.add(id));
        localStorage.setItem('dewfall_album_v1', JSON.stringify([...merged]));
      } catch {}
      window.__DEWKEEPER_ACCOUNT_ALBUM__ = [...merged];
    }
    renderAuthBar();
    await refreshSaves();
  });

  renderPrefs();
  renderAuthBar();
  renderSlots();
  renderForumCats();
  refreshForum();
  startScene();

  function show() {
    renderPrefs();
    closeAllModals();
    backdrop.classList.remove('hidden');
    startScene();
    if (!currentUser) {
      gate.classList.remove('hidden');
      root.classList.add('hidden');
    } else {
      gate.classList.add('hidden');
      root.classList.remove('hidden');
      refreshSaves();
    }
  }

  function hide() {
    closeAllModals();
    gate.classList.add('hidden');
    root.classList.add('hidden');
    backdrop.classList.add('hidden');
    stopScene();
  }

  return {
    show,
    hide,
    getUser: () => currentUser,
    refreshSaves
  };
}
