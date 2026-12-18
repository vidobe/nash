/**
 * nash-login block — Adobe SSO (Okta) sign-in.
 * Split layout over a Claude-style halftone pixel-art space scene with a
 * pixel-art Adobe "A" spaceship. Sign-in runs the PKCE flow in
 * scripts/nash-auth.js; the token is the session.
 * @param {Element} block
 */

import { login as oktaLogin } from '../../scripts/nash-auth.js';

/* 35x23 pixel-art UFO saucer; the quantized Adobe "A" badge sits inside the glass dome. */
const UFO_SPRITE = [
  '...........KKKKKKKKKKKKK...........',
  '.........KKCCCCCCCCCCCCCKK.........',
  '........KCCWWCCCCCCCCCCCCCK........',
  '.......KCCWCCCCCCCCCCCCCCCCK.......',
  '......KCCWCCCCCCCCCCCCCCCCCCK......',
  '......KCCWCCCCCCCCCCCCCCCCCCK......',
  '.....KCCWCCCCCCCCCCCCCCCCCCCCK.....',
  '.....KCCCCCCCCCCCCCCCCCCCCCCCK.....',
  '.....KCCCCCCCCCCCCCCCCCCCCCCCK.....',
  '.....KCCCCCCCCCCCCCCCCCCCCCCCK.....',
  '.....KCCCCCCCCCCCCCCCCCCCCCCCK.....',
  '.....KCCCCCCCCCCCCCCCCCCCCCCCK.....',
  '.....KCCCCCCCCCCCCCCCCCCCCCCCK.....',
  '....KKOOYYYYYYYYYYYYYYYYYYYOOKK....',
  '..KKTTOOOOOOOOOOOOOOOOOOOOOOOTTKK..',
  '.KTTTTBBBBBBBBBBBBBBBBBBBBBBBTTTTK.',
  '.KTK11KBBK22KBBK333KBBK44KBBK55KTK.',
  '.KBK11KBBK22KBBK333KBBK44KBBK55KBK.',
  '..KBBBBBBBBBBBBBBBBBBBBBBBBBBBBBK..',
  '...KKDDDDDDDDDDDDDDDDDDDDDDDDDKK...',
  '.....KKDDDDDDDDDDDDDDDDDDDDDKK.....',
  '.......KKKDDDDDDDDDDDDDDDKKK.......',
  '..........KKKKKKKKKKKKKKK..........',
];

const ADOBE_A_PATH = 'M186.617 175.95h-28.506a6.243 6.243 0 0 1-5.847-3.769'
  + 'l-30.947-72.359a1.364 1.364 0 0 0-2.611-.034L99.42 145.731'
  + 'a1.635 1.635 0 0 0 1.506 2.269h21.2a3.27 3.27 0 0 1 3.01 1.994'
  + 'l9.281 20.655a3.812 3.812 0 0 1-3.507 5.301H53.734'
  + 'a3.518 3.518 0 0 1-3.213-4.904l49.09-116.902A6.639 6.639 0 0 1 105.843 50'
  + 'h28.314a6.628 6.628 0 0 1 6.232 4.144l49.43 116.902a3.517 3.517 0 0 1-3.202 4.904z';

/**
 * Rasterizes the official Adobe rounded-square "A" mark onto a crisp 18x18
 * hard-edged pixel-art canvas (no anti-aliased blur).
 */
function buildAdobeBadge() {
  const size = 18;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d');
  if (!octx) return off;

  // Draw rounded red tile with crisp 1px pixel corners
  octx.fillStyle = '#eb1000';
  octx.fillRect(1, 0, size - 2, size);
  octx.fillRect(0, 1, size, size - 2);

  // Render official white "A" path onto a temporary mask and threshold to hard pixels
  const mask = document.createElement('canvas');
  mask.width = size;
  mask.height = size;
  const mctx = mask.getContext('2d');
  if (mctx && typeof window.Path2D === 'function') {
    mctx.scale(size / 240, size / 234);
    mctx.fillStyle = '#ffffff';
    mctx.fill(new window.Path2D(ADOBE_A_PATH));
    const { data } = mctx.getImageData(0, 0, size, size);
    octx.fillStyle = '#ffffff';
    for (let py = 0; py < size; py += 1) {
      for (let px = 0; px < size; px += 1) {
        if (data[(py * size + px) * 4 + 3] >= 115) {
          octx.fillRect(px, py, 1, 1);
        }
      }
    }
  }
  return off;
}

const UFO_PALETTE = {
  K: '#140f26',
  C: '#cceafa',
  W: '#ffffff',
  R: '#eb1000',
  Y: '#ffbe30',
  O: '#e85d1a',
  T: '#66d6ff',
  B: '#15a4ec',
  D: '#0b6eb8',
};

const ALIEN_PALETTE = {
  K: '#140f26',
  W: '#ffffff',
  G: '#4ade80',
  L: '#bbf7d0',
  P: '#c084fc',
  V: '#e9d5ff',
  C: '#67e8f9',
  O: '#fb923c',
  Y: '#fde047',
  T: '#10b981',
  M: '#ef4444',
  F: '#f472b6',
  H: '#fbcfe8',
  S: '#38bdf8',
  A: '#fef08a',
};

const HIDDEN_ALIENS = [
  {
    rx: 0.14,
    ry: 0.43,
    hex: '#4ade80',
    glow: '74, 222, 128',
    phase: 0,
    sprite: [
      '..K.....K..',
      '..KG...GK..',
      '...KGGGK...',
      '..KGLGGGK..',
      '.KGGKGGKGK.',
      '.KGGWGGWGK.',
      '.KGGGGGGGK.',
      'K.KGGKGGK.K',
      'K..KGGGK..K',
      '...KG.GK...',
      '...KK.KK...',
    ],
  },
  {
    rx: 0.85,
    ry: 0.31,
    hex: '#c084fc',
    glow: '192, 132, 252',
    phase: 1.3,
    sprite: [
      '...KKKKK...',
      '..KPPVPPK..',
      '.KPPVVPPPK.',
      '.KPPCKCPPK.',
      '.KPPCKCPPK.',
      '.KPPPPPPPK.',
      '..KPPPPPK..',
      '.KPKPKPKPK.',
      '.KPKPKPKPK.',
      '.K.K.K.K.K.',
      '...........',
    ],
  },
  {
    rx: 0.69,
    ry: 0.84,
    hex: '#fb923c',
    glow: '251, 146, 60',
    phase: 2.6,
    sprite: [
      '..KY...YK..',
      '..KO...OK..',
      '.KKOOOOOKK.',
      '.KOOWWWOOK.',
      'KOOOWKWOOKK',
      'KOOOWWWOOKK',
      'KOOOOOOOOOK',
      '.KOOOKOOOK.',
      '.K.KOOOK.K.',
      '...KO.OK...',
      '..KK...KK..',
    ],
  },
  {
    rx: 0.24,
    ry: 0.82,
    hex: '#f472b6',
    glow: '244, 114, 182',
    phase: 3.9,
    sprite: [
      '....KKK....',
      '..KKFFFKK..',
      '.KFFHFFFFK.',
      '.KFFKFFKFK.',
      'KFFFWFFWFFK',
      'KFFFFFFFFFK',
      '.KFFKFKFFK.',
      '..KFFFFFK..',
      '.KF.KFK.FK.',
      '.K..K.K..K.',
      '...........',
    ],
  },
  {
    rx: 0.48,
    ry: 0.28,
    hex: '#38bdf8',
    glow: '56, 189, 248',
    phase: 5.1,
    sprite: [
      '...KKKKK...',
      '..KSSCSSK..',
      '.KSSCCSSSK.',
      '.KSSKSSKSK.',
      '.KSSWSSWSK.',
      '.KSSSSSSSK.',
      '..KSSSSSK..',
      '.KS.KSK.SK.',
      '.KS.KSK.SK.',
      '.K...K...K.',
      '...........',
    ],
  },
  {
    rx: 0.36,
    ry: 0.16,
    hex: '#fde047',
    glow: '253, 224, 71',
    phase: 0.8,
    sprite: [
      '.K.......K.',
      '.KY.....YK.',
      '..KKYYYKK..',
      '.KYYAYYYYK.',
      '.KYYKYYKYK.',
      '.KYYWYYWYK.',
      '.KYYYYYYYK.',
      '..KYYKYYK..',
      '..KY...YK..',
      '..KK...KK..',
      '...........',
    ],
  },
];

function drawAlien(ctx, sprite, cx, cy, px, alpha, glowRgb) {
  if (alpha <= 0.01) return;
  const w = sprite[0].length * px;
  const h = sprite.length * px;
  const x = Math.round(cx - w / 2);
  const y = Math.round(cy - h / 2);

  ctx.save();
  ctx.globalAlpha = alpha;
  const halo = ctx.createRadialGradient(cx, cy, 2, cx, cy, w * 1.15);
  halo.addColorStop(0, `rgba(${glowRgb}, 0.28)`);
  halo.addColorStop(1, `rgba(${glowRgb}, 0)`);
  ctx.fillStyle = halo;
  ctx.fillRect(cx - w * 1.2, cy - h * 1.2, w * 2.4, h * 2.4);

  sprite.forEach((row, r) => {
    for (let c = 0; c < row.length; c += 1) {
      const color = ALIEN_PALETTE[row[c]];
      if (color) {
        ctx.fillStyle = color;
        ctx.fillRect(x + c * px, y + r * px, px, px);
      }
    }
  });
  ctx.restore();
}

/* Bottom-right space chomper monster (closed vs wide-open mouth frames). */
const CHOMPER_CLOSED = [
  '....KKKKKKK....',
  '..KKTTTTTTTKK..',
  '.KTTLLTTTTTTTK.',
  '.KTTKYKTTKYKTK.',
  'KTTTKWKTKWKTTTK',
  'KTTTTTTTTTTTTTK',
  'KTTKKKKKKKKKTTK',
  'KTTKWKWKWKWKTTK',
  '.KTTKKKKKKKTTK.',
  '.KTTTTTTTTTTTK.',
  '..KKTTKKKTTKK..',
  '....KK...KK....',
];

const CHOMPER_OPEN = [
  '....KKKKKKK....',
  '..KKTTTTTTTKK..',
  '.KTTKYKTTKYKTK.',
  'KTTTKWKTKWKTTTK',
  'KTTKKKKKKKKKTTK',
  'KTKWKWKWKWKWKTK',
  'KTKKKKKKKKKKKTK',
  'KTKKKMMMMMKKKTK',
  'KTKKMMMMMMMKKTK',
  '.KTKWKWKWKWKTK.',
  '..KKTTTTTTTKK..',
  '....KK...KK....',
];

function drawBlackHole(ctx, x, y, scale, t, px) {
  if (scale <= 0.02) return;
  const maxR = 46 * scale;
  const glow = ctx.createRadialGradient(x, y, maxR * 0.15, x, y, maxR * 1.45);
  glow.addColorStop(0, 'rgba(9, 8, 12, 0.96)');
  glow.addColorStop(0.45, 'rgba(168, 85, 247, 0.55)');
  glow.addColorStop(0.75, 'rgba(56, 189, 248, 0.25)');
  glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - maxR * 1.5, y - maxR * 1.5, maxR * 3, maxR * 3);

  // Swirling pixel-art accretion ring dots
  const ringColors = ['#e879f9', '#a855f7', '#38bdf8', '#fde047'];
  const count = 24;
  for (let i = 0; i < count; i += 1) {
    const baseAngle = (i / count) * Math.PI * 2;
    const spin = t * 0.0055 * (i % 2 === 0 ? 1 : 1.4);
    const angle = baseAngle + spin;
    const ringR = maxR * (0.48 + (i % 3) * 0.18);
    const dx = Math.round((x + Math.cos(angle) * ringR) / px) * px;
    const dy = Math.round((y + Math.sin(angle) * ringR * 0.72) / px) * px;
    ctx.fillStyle = ringColors[i % ringColors.length];
    ctx.fillRect(dx, dy, px, px);
  }

  // Pixelated dark event horizon center
  const coreR = Math.max(px, Math.round((maxR * 0.36) / px) * px);
  ctx.fillStyle = '#09080c';
  for (let gy = -coreR; gy <= coreR; gy += px) {
    for (let gx = -coreR; gx <= coreR; gx += px) {
      if (Math.hypot(gx, gy * 1.25) <= coreR) {
        ctx.fillRect(Math.round(x + gx), Math.round(y + gy), px, px);
      }
    }
  }
}

function createRng(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function buildStarfield(w, h) {
  const rand = createRng(4219);
  const step = 8;
  const dots = [];

  // Crisp stars across the whole sky with subtle cool/warm tinting
  const [warmWhite, coolBlue, warmAmber] = ['236, 232, 220', '175, 220, 255', '255, 224, 178'];
  const starCount = Math.floor((w * h) / 6000);
  for (let i = 0; i < starCount; i += 1) {
    const x = Math.floor((rand() * w) / step) * step;
    const y = Math.floor((rand() * h) / step) * step;
    const pick = rand();
    let rgb = warmWhite;
    if (pick > 0.84) rgb = coolBlue;
    else if (pick > 0.7) rgb = warmAmber;
    dots.push({
      x,
      y,
      r: rand() > 0.72 ? 1.8 : 1.15,
      alpha: 0.32 + rand() * 0.48,
      rgb,
      twinkle: rand() > 0.6,
      phase: rand() * Math.PI * 2,
      speed: 0.0014 + rand() * 0.0022,
    });
  }

  // Halftone nebula clusters with soft cosmic tints
  const nebulaColors = ['129, 140, 248', '244, 114, 182', '45, 212, 191'];
  const clusterCount = Math.max(9, Math.floor((w * h) / 95000));
  for (let c = 0; c < clusterCount; c += 1) {
    const cx = rand() * w;
    const cy = rand() * h;
    const rx = 30 + rand() * 56;
    const ry = 20 + rand() * 36;
    const rgb = nebulaColors[c % nebulaColors.length];
    for (let gx = Math.floor((cx - rx) / step) * step; gx <= cx + rx; gx += step) {
      for (let gy = Math.floor((cy - ry) / step) * step; gy <= cy + ry; gy += step) {
        const dx = (gx - cx) / rx;
        const dy = (gy - cy) / ry;
        const d = Math.hypot(dx, dy);
        if (d < 1 && rand() > d * 0.88) {
          dots.push({
            x: gx,
            y: gy,
            r: (1 - d) * 1.6 + 0.8,
            alpha: (1 - d) * 0.32 + 0.12,
            rgb,
            twinkle: false,
            phase: 0,
            speed: 0,
          });
        }
      }
    }
  }

  // Halftone crescent moon (upper-left, warm lunar gold)
  const mx = w * 0.13;
  const my = h * 0.24;
  const mr = Math.min(w, h) * 0.125;
  const cutX = mx + mr * 0.56;
  const cutY = my - mr * 0.08;
  const cutR = mr * 0.88;
  for (let gx = Math.floor((mx - mr) / step) * step; gx <= mx + mr; gx += step) {
    for (let gy = Math.floor((my - mr) / step) * step; gy <= my + mr; gy += step) {
      const dOuter = Math.hypot(gx - mx, gy - my);
      const dInner = Math.hypot(gx - cutX, gy - cutY);
      if (dOuter <= mr && dInner >= cutR * 0.96) {
        const edge = Math.min(1, (dInner - cutR * 0.96) / (mr * 0.35));
        dots.push({
          x: gx,
          y: gy,
          r: 1.2 + edge * 1.6,
          alpha: 0.38 + edge * 0.46,
          rgb: '250, 232, 180',
          twinkle: false,
          phase: 0,
          speed: 0,
        });
      }
    }
  }

  // Halftone ringed planet / Saturn (lower-right, warm terracotta & champagne rings)
  const px = w * 0.83;
  const py = h * 0.82;
  const pr = Math.min(w, h) * 0.14;
  const cosA = Math.cos(-0.34);
  const sinA = Math.sin(-0.34);
  const span = pr * 2.15;
  for (let gx = Math.floor((px - span) / step) * step; gx <= px + span; gx += step) {
    for (let gy = Math.floor((py - span) / step) * step; gy <= py + span; gy += step) {
      const dx = gx - px;
      const dy = gy - py;
      const dSphere = Math.hypot(dx, dy);
      const rx = dx * cosA - dy * sinA;
      const ry = dx * sinA + dy * cosA;
      const ringDist = Math.hypot(rx / (pr * 1.88), ry / (pr * 0.46));
      const inRing = ringDist >= 0.66 && ringDist <= 1.04 && (ry > 0 || dSphere > pr);
      if (dSphere <= pr) {
        const lightDist = Math.hypot((dx + pr * 0.35) / pr, (dy + pr * 0.35) / pr);
        const shade = Math.max(0.25, 1 - lightDist * 0.6);
        dots.push({
          x: gx,
          y: gy,
          r: 1.2 + shade * 1.5,
          alpha: 0.34 + shade * 0.46,
          rgb: '235, 138, 100',
          twinkle: false,
          phase: 0,
          speed: 0,
        });
      } else if (inRing) {
        dots.push({
          x: gx,
          y: gy,
          r: 1.65,
          alpha: 0.58,
          rgb: '248, 218, 168',
          twinkle: false,
          phase: 0,
          speed: 0,
        });
      }
    }
  }

  // Small distant halftone planet (upper-right, cool Neptune cyan)
  const sx = w * 0.86;
  const sy = h * 0.18;
  const sr = Math.min(w, h) * 0.045;
  for (let gx = Math.floor((sx - sr) / step) * step; gx <= sx + sr; gx += step) {
    for (let gy = Math.floor((sy - sr) / step) * step; gy <= sy + sr; gy += step) {
      const dx = gx - sx;
      const dy = gy - sy;
      if (Math.hypot(dx, dy) <= sr) {
        const ldist = Math.hypot((dx + sr * 0.3) / sr, (dy + sr * 0.3) / sr);
        const light = Math.max(0.25, 1 - ldist * 0.7);
        dots.push({
          x: gx,
          y: gy,
          r: 1.1 + light * 1.2,
          alpha: 0.32 + light * 0.44,
          rgb: '110, 198, 245',
          twinkle: false,
          phase: 0,
          speed: 0,
        });
      }
    }
  }

  // Halftone tilted spiral galaxy (upper-center)
  const gx0 = w * 0.5;
  const gy0 = h * 0.16;
  const gRadius = Math.min(w, h) * 0.155;
  const gCos = Math.cos(-0.32);
  const gSin = Math.sin(-0.32);
  for (let x = Math.floor((gx0 - gRadius) / step) * step; x <= gx0 + gRadius; x += step) {
    for (let y = Math.floor((gy0 - gRadius) / step) * step; y <= gy0 + gRadius; y += step) {
      const dx = x - gx0;
      const dy = y - gy0;
      const lx = dx * gCos - dy * gSin;
      const ly = (dx * gSin + dy * gCos) * 2.15;
      const rNorm = Math.hypot(lx, ly) / gRadius;
      if (rNorm <= 1) {
        const theta = Math.atan2(ly, lx);
        const arm = Math.cos(2 * (theta - rNorm * 4.4));
        const core = Math.exp(-rNorm * rNorm * 11);
        const intensity = Math.max(core, ((arm + 1) * 0.5) ** 2.4 * (1 - rNorm * 0.85));
        if (intensity > 0.24) {
          let rgb = '147, 197, 253';
          if (core > 0.35) rgb = '254, 240, 199';
          else if (rNorm < 0.62) rgb = '216, 148, 245';
          dots.push({
            x,
            y,
            r: 0.95 + intensity * 1.65,
            alpha: 0.22 + intensity * 0.62,
            rgb,
            twinkle: core > 0.55 || (intensity > 0.5 && rand() > 0.78),
            phase: rand() * Math.PI * 2,
            speed: 0.0012 + rand() * 0.0018,
          });
        }
      }
    }
  }

  return dots;
}

function drawUfo(ctx, x, y, px, activeLight, adobeBadge, passengers = []) {
  const seatColors = passengers.map((p) => p.tpl.hex);
  UFO_SPRITE.forEach((row, r) => {
    for (let c = 0; c < row.length; c += 1) {
      const ch = row[c];
      if (ch !== '.') {
        let color = UFO_PALETTE[ch];
        if (!color && ch >= '1' && ch <= '5') {
          const idx = Number(ch) - 1;
          color = seatColors[idx] || (idx === activeLight ? '#ff7c6e' : '#eb1000');
        }
        if (color) {
          ctx.fillStyle = color;
          ctx.fillRect(x + c * px, y + r * px, px, px);
        }
      }
    }
  });

  // Draw rescued mini-aliens visibly sitting inside the glass dome beside the Adobe "A"
  if (passengers.length > 0) {
    const seats = [
      { col: 9.0, row: 9.8 },
      { col: 26.0, row: 9.8 },
      { col: 10.2, row: 5.5 },
      { col: 24.8, row: 5.5 },
    ];
    const miniPx = Math.max(1, px * 0.48);
    passengers.slice(0, seats.length).forEach((p, idx) => {
      const seat = seats[idx];
      const ax = x + seat.col * px;
      const ay = y + seat.row * px;
      const { sprite } = p.tpl;
      const sw = sprite[0].length * miniPx;
      const sh = sprite.length * miniPx;
      const sx = Math.round(ax - sw / 2);
      const sy = Math.round(ay - sh / 2);
      sprite.forEach((row, r) => {
        for (let c = 0; c < row.length; c += 1) {
          const color = ALIEN_PALETTE[row[c]];
          if (color) {
            ctx.fillStyle = color;
            ctx.fillRect(sx + c * miniPx, sy + r * miniPx, miniPx, miniPx);
          }
        }
      });
    });
    // Subtle cyan glass sheen over the cockpit so aliens look tucked behind the dome
    ctx.fillStyle = 'rgba(204, 234, 250, 0.18)';
    ctx.fillRect(x + 6 * px, y + 3 * px, 23 * px, 10 * px);
  }

  if (adobeBadge) {
    const badgeSize = Math.round(9 * px);
    const bx = Math.round(x + (UFO_SPRITE[0].length * px - badgeSize) / 2);
    const by = Math.round(y + 3 * px);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(adobeBadge, bx, by, badgeSize, badgeSize);
  }
}

function mountSpaceScene(block) {
  const canvas = block.querySelector('.nash-login-bg');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const adobeBadge = buildAdobeBadge();
  const MAX_PASSENGERS = 5;
  const passengers = [];
  const beamingIn = [];
  const popped = [];
  const sparks = [];
  const fieldAliens = Array.from({ length: 10 }, (_, i) => {
    const tpl = HIDDEN_ALIENS[i % HIDDEN_ALIENS.length];
    return {
      tpl,
      x: 0,
      y: 0,
      rx: i < HIDDEN_ALIENS.length ? tpl.rx : null,
      ry: i < HIDDEN_ALIENS.length ? tpl.ry : null,
      opacity: 0,
      phase: tpl.phase + i * 0.7,
      ready: false,
      id: i,
    };
  });
  let beamUntil = 0;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w = 0;
  let h = 0;
  let dots = [];
  let rafId = 0;
  const ship = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    targetX: 0,
    targetY: 0,
    hasPointer: false,
    initialized: false,
    state: 'flying',
    stateStart: 0,
    safeUntil: 0,
    scale: 1,
    swallowStartX: 0,
    swallowStartY: 0,
  };
  const portal = {
    x: 0,
    y: 0,
    scale: 0,
  };
  const chomper = {
    x: 0,
    y: 0,
    cornerIdx: 0,
    initialized: false,
    opacity: 0.24,
  };

  const getCorners = () => {
    const padX = Math.max(56, w * 0.08);
    const padY = Math.max(56, h * 0.11);
    return [
      { x: w - padX, y: h - padY },
      { x: padX, y: h - padY },
      { x: padX, y: padY },
      { x: w - padX, y: padY },
    ];
  };

  const pickPortalSpot = () => {
    const card = block.querySelector('.nash-login-card');
    const cRect = canvas.getBoundingClientRect();
    let avoid = null;
    if (card) {
      const r = card.getBoundingClientRect();
      avoid = {
        left: r.left - cRect.left - 64,
        right: r.right - cRect.left + 64,
        top: r.top - cRect.top - 64,
        bottom: r.bottom - cRect.top + 64,
      };
    }
    const padX = Math.max(70, w * 0.1);
    const padY = Math.max(70, h * 0.12);
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const px0 = padX + Math.random() * Math.max(10, w - padX * 2);
      const py0 = padY + Math.random() * Math.max(10, h - padY * 2);
      const inCard = avoid
        && px0 >= avoid.left && px0 <= avoid.right
        && py0 >= avoid.top && py0 <= avoid.bottom;
      const nearChomper = Math.hypot(px0 - chomper.x, py0 - chomper.y) < 200;
      if (!inCard && !nearChomper) return { x: px0, y: py0 };
    }
    // Safe fallback on the open left half
    return { x: w * 0.22, y: h * 0.28 };
  };

  const respawnFieldAlien = (slot) => {
    const spot = pickPortalSpot();
    let best = spot;
    // Try to stay away from the UFO so a freshly spawned alien isn't instantly scooped
    for (let k = 0; k < 10; k += 1) {
      const cand = pickPortalSpot();
      if (Math.hypot(cand.x - ship.x, cand.y - ship.y) > 200) {
        best = cand;
        break;
      }
    }
    const nextTpl = HIDDEN_ALIENS[Math.floor(Math.random() * HIDDEN_ALIENS.length)];
    slot.tpl = nextTpl;
    slot.x = best.x;
    slot.y = best.y;
    slot.rx = best.x / Math.max(1, w);
    slot.ry = best.y / Math.max(1, h);
    slot.opacity = 0;
    slot.phase = Math.random() * Math.PI * 2;
    slot.ready = true;
  };

  const homePos = () => ({
    x: w <= 820 ? w * 0.5 : w * 0.31,
    y: w <= 820 ? h * 0.88 : h * 0.76,
  });

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = block.clientWidth || window.innerWidth;
    h = block.clientHeight || window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    dots = buildStarfield(w, h);
    const home = homePos();
    fieldAliens.forEach((slot) => {
      if (slot.rx == null || slot.ry == null) {
        respawnFieldAlien(slot);
      } else {
        slot.x = w * slot.rx;
        slot.y = h * slot.ry;
        slot.ready = true;
      }
    });
    if (!chomper.initialized) {
      const [startCorner] = getCorners();
      chomper.x = startCorner.x;
      chomper.y = startCorner.y;
      chomper.cornerIdx = 1;
      chomper.initialized = true;
    }
    if (!ship.initialized) {
      ship.x = home.x;
      ship.y = home.y;
      ship.targetX = home.x;
      ship.targetY = home.y;
      ship.initialized = true;
    } else if (!ship.hasPointer) {
      ship.targetX = home.x;
      ship.targetY = home.y;
    }
  };

  const onPointerMove = (e) => {
    const rect = canvas.getBoundingClientRect();
    ship.targetX = e.clientX - rect.left;
    ship.targetY = e.clientY - rect.top;
    ship.hasPointer = true;
  };

  const onPointerLeave = () => {
    const home = homePos();
    ship.targetX = home.x;
    ship.targetY = home.y;
    ship.hasPointer = false;
  };

  const render = (t) => {
    ctx.fillStyle = '#141413';
    ctx.fillRect(0, 0, w, h);

    // Draw halftone sky, moon, and planets
    for (let i = 0; i < dots.length; i += 1) {
      const d = dots[i];
      const a = d.twinkle && !reducedMotion
        ? d.alpha * (0.6 + 0.4 * Math.sin(t * d.speed + d.phase))
        : d.alpha;
      ctx.fillStyle = `rgba(${d.rgb || '228, 224, 212'}, ${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }

    const px = w < 640 ? 2.5 : 3;
    const shipW = UFO_SPRITE[0].length * px;
    const shipH = UFO_SPRITE.length * px;

    // Reveal friendly aliens across the scene; brighten as cursor/UFO nears and
    // tractor-beam them right INSIDE the UFO when it passes over them.
    const revealRadius = 290;
    const totalAboard = passengers.length + beamingIn.length;
    fieldAliens.forEach((slot) => {
      if (!slot.ready) return;
      const ax = slot.x;
      const ay = slot.y;
      const dPointer = ship.hasPointer
        ? Math.hypot(ship.targetX - ax, ship.targetY - ay)
        : Infinity;
      const dShip = ship.state === 'flying'
        ? Math.hypot(ship.x - ax, ship.y - ay)
        : Infinity;

      if (!reducedMotion && ship.state === 'flying' && dShip < 50 && totalAboard < MAX_PASSENGERS) {
        beamUntil = t + 380;
        beamingIn.push({
          tpl: slot.tpl,
          startX: ax,
          startY: ay,
          born: t,
        });
        respawnFieldAlien(slot);
        return;
      }

      const nearest = Math.min(dPointer, dShip);
      const targetOpacity = nearest < revealRadius
        ? Math.min(1, 0.38 + ((revealRadius - nearest) / revealRadius) * 0.62)
        : 0.38;
      slot.opacity += (targetOpacity - slot.opacity) * 0.08;
      if (slot.opacity > 0.01) {
        const floatY = reducedMotion ? 0 : Math.sin(t * 0.003 + slot.phase) * 4;
        const popY = (1 - slot.opacity) * 10;
        drawAlien(ctx, slot.tpl.sprite, ax, ay + floatY + popY, px, slot.opacity, slot.tpl.glow);
      }
    });

    // Chomper monster slowly patrols the 4 corners, opens wide as the UFO
    // nears, swallows it whole, then spits it back via a safe-spot black hole.
    if (!reducedMotion && ship.state !== 'swallowing' && ship.state !== 'eaten') {
      const corners = getCorners();
      const goal = corners[chomper.cornerIdx % corners.length];
      const cdx = goal.x - chomper.x;
      const cdy = goal.y - chomper.y;
      const cdist = Math.hypot(cdx, cdy);
      if (cdist < 6) {
        chomper.cornerIdx = (chomper.cornerIdx + 1) % corners.length;
      } else {
        const patrolSpeed = 0.42;
        chomper.x += (cdx / cdist) * patrolSpeed;
        chomper.y += (cdy / cdist) * patrolSpeed;
      }
    }

    const chomperX = chomper.x;
    const chomperY = chomper.y;
    const chomperPx = Math.round(px * 1.45);
    const dShipMonster = Math.hypot(ship.x - chomperX, ship.y - chomperY);
    const dPtrMonster = ship.hasPointer
      ? Math.hypot(ship.targetX - chomperX, ship.targetY - chomperY)
      : Infinity;
    const nearMonster = Math.min(dShipMonster, dPtrMonster);
    const activeChomp = ship.state === 'swallowing' || ship.state === 'eaten';
    const targetChomperAlpha = activeChomp
      ? 1
      : Math.max(0.24, Math.min(1, (260 - nearMonster) / 140));
    chomper.opacity += (targetChomperAlpha - chomper.opacity) * 0.1;

    // Update ship + black-hole state machine
    let shipVisible = true;
    ship.scale = 1;
    portal.scale = 0;

    if (!reducedMotion) {
      if (ship.state === 'flying') {
        const weightFactor = 1 / (1 + passengers.length * 0.22);
        const dx = ship.targetX - ship.x;
        const dy = ship.targetY - ship.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 24) {
          const thrust = Math.min(0.095, dist * 0.00038) * weightFactor;
          ship.vx += (dx / dist) * thrust;
          ship.vy += (dy / dist) * thrust;
        }
        ship.vx *= 0.968;
        ship.vy *= 0.968;
        const maxSpd = 6.2 * weightFactor;
        const speed = Math.hypot(ship.vx, ship.vy);
        if (speed > maxSpd) {
          ship.vx = (ship.vx / speed) * maxSpd;
          ship.vy = (ship.vy / speed) * maxSpd;
        }
        ship.x += ship.vx;
        ship.y += ship.vy;

        if (dShipMonster < 62 && t > ship.safeUntil) {
          ship.state = 'swallowing';
          ship.stateStart = t;
          ship.swallowStartX = ship.x;
          ship.swallowStartY = ship.y;
          ship.vx = 0;
          ship.vy = 0;
          passengers.length = 0;
          beamingIn.length = 0;
        }
      } else if (ship.state === 'swallowing') {
        const p = Math.min(1, (t - ship.stateStart) / 420);
        ship.x = ship.swallowStartX + (chomperX - ship.swallowStartX) * p;
        ship.y = ship.swallowStartY + (chomperY - ship.swallowStartY) * p;
        ship.scale = Math.max(0.05, 1 - p * 0.95);
        if (p >= 1) {
          ship.state = 'eaten';
          ship.stateStart = t;
          const spot = pickPortalSpot();
          portal.x = spot.x;
          portal.y = spot.y;
        }
      } else if (ship.state === 'eaten') {
        shipVisible = false;
        const elapsed = t - ship.stateStart;
        // Open swirling black hole ~600ms before the UFO emerges (~2.5s total)
        if (elapsed > 1850) {
          portal.scale = Math.min(1, (elapsed - 1850) / 550);
        }
        if (elapsed >= 2500) {
          ship.state = 'emerging';
          ship.stateStart = t;
          ship.x = portal.x;
          ship.y = portal.y;
          const angle = Math.atan2(h * 0.5 - portal.y, w * 0.5 - portal.x);
          ship.vx = Math.cos(angle) * 2.6;
          ship.vy = Math.sin(angle) * 2.6;
          ship.safeUntil = t + 2000;
        }
      } else if (ship.state === 'emerging') {
        const p = Math.min(1, (t - ship.stateStart) / 650);
        ship.scale = 0.1 + p * 0.9;
        portal.scale = Math.max(0, 1 - p);
        ship.x += ship.vx;
        ship.y += ship.vy;
        ship.vx *= 0.97;
        ship.vy *= 0.97;
        if (p >= 1) {
          ship.state = 'flying';
          ship.scale = 1;
        }
      }
    }

    // Draw swirling black hole behind the emerging UFO
    if (portal.scale > 0.02) {
      drawBlackHole(ctx, portal.x, portal.y, portal.scale, t, px);
    }

    // Draw bottom-right chomper monster (opens mouth when UFO approaches or swallows)
    let monsterOpen = dShipMonster < 145 && ship.state === 'flying';
    let monsterBob = reducedMotion ? 0 : Math.sin(t * 0.0026) * 2.5;
    if (ship.state === 'swallowing') {
      monsterOpen = true;
      monsterBob = -3;
    } else if (ship.state === 'eaten') {
      // Happy chewing bounce while digesting
      const chew = Math.floor((t - ship.stateStart) / 220) % 2 === 0;
      monsterOpen = chew && (t - ship.stateStart) < 1500;
      monsterBob = chew ? -4 : 2;
    }
    drawAlien(
      ctx,
      monsterOpen ? CHOMPER_OPEN : CHOMPER_CLOSED,
      chomperX,
      chomperY + monsterBob,
      chomperPx,
      chomper.opacity,
      '16, 185, 129',
    );

    // Animate aliens beaming UP inside the UFO; 5th alien triggers overload confetti pop
    for (let i = beamingIn.length - 1; i >= 0; i -= 1) {
      const bi = beamingIn[i];
      const p = Math.min(1, (t - bi.born) / 360);
      if (p >= 1) {
        passengers.push({ tpl: bi.tpl });
        beamingIn.splice(i, 1);
        if (passengers.length >= MAX_PASSENGERS) {
          const colors = passengers.map((item) => item.tpl.hex);
          passengers.forEach((item, idx) => {
            const ang = (idx / MAX_PASSENGERS) * Math.PI * 2 + Math.random() * 0.4;
            const spd = 2.8 + Math.random() * 2.2;
            popped.push({
              tpl: item.tpl,
              x: ship.x,
              y: ship.y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 1.5,
              rot: 0,
              vrot: (Math.random() - 0.5) * 0.22,
              born: t,
            });
          });
          const confettiPalette = [...colors, '#ffffff', '#fde047'];
          for (let s = 0; s < 28; s += 1) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 1.6 + Math.random() * 4.4;
            sparks.push({
              x: ship.x,
              y: ship.y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 1,
              color: confettiPalette[s % confettiPalette.length],
              born: t,
            });
          }
          passengers.length = 0;
        }
      } else {
        const ease = p * p;
        const bx = bi.startX + (ship.x - bi.startX) * ease;
        const by = bi.startY + (ship.y - bi.startY) * ease;
        const scale = Math.max(0.32, 1 - ease * 0.68);
        ctx.save();
        ctx.translate(bx, by);
        ctx.scale(scale, scale);
        drawAlien(ctx, bi.tpl.sprite, 0, 0, px, 1, bi.tpl.glow);
        ctx.restore();
      }
    }

    // Draw aliens ejected during an overload confetti pop
    for (let i = popped.length - 1; i >= 0; i -= 1) {
      const po = popped[i];
      const age = t - po.born;
      if (age > 1100) {
        popped.splice(i, 1);
      } else {
        po.x += po.vx;
        po.y += po.vy;
        po.vy += 0.06;
        po.rot += po.vrot;
        const alpha = Math.max(0, 1 - age / 1100);
        ctx.save();
        ctx.translate(po.x, po.y);
        ctx.rotate(po.rot);
        drawAlien(ctx, po.tpl.sprite, 0, 0, Math.max(2, px * 0.8), alpha, po.tpl.glow);
        ctx.restore();
      }
    }

    for (let i = sparks.length - 1; i >= 0; i -= 1) {
      const sp = sparks[i];
      const age = t - sp.born;
      if (age > 900) {
        sparks.splice(i, 1);
      } else {
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.vx *= 0.96;
        sp.vy = sp.vy * 0.96 + 0.04;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - age / 900);
        ctx.fillStyle = sp.color;
        ctx.fillRect(Math.round(sp.x), Math.round(sp.y), px, px);
        ctx.restore();
      }
    }

    if (shipVisible) {
      const isHeavy = passengers.length >= MAX_PASSENGERS - 1;
      const sag = ship.state === 'flying' ? passengers.length * 1.8 : 0;
      const bob = reducedMotion || ship.state !== 'flying' ? 0 : Math.sin(t * 0.0024) * 3;
      const cx = Math.round(ship.x);
      const cy = Math.round(ship.y + bob + sag);
      const wobble = isHeavy && ship.state === 'flying'
        ? Math.sin(t * 0.014) * 0.08
        : 0;
      const tilt = reducedMotion
        ? 0
        : Math.max(-0.26, Math.min(0.26, ship.vx * 0.045)) + wobble;

      // Cyan tractor beam when scooping an alien inside
      if (t < beamUntil && ship.state === 'flying') {
        const beamAlpha = ((beamUntil - t) / 380) * 0.4;
        ctx.save();
        ctx.fillStyle = `rgba(102, 214, 255, ${beamAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(cx - shipW * 0.16, cy + shipH * 0.36);
        ctx.lineTo(cx + shipW * 0.16, cy + shipH * 0.36);
        ctx.lineTo(cx + shipW * 0.46, cy + shipH * 1.25);
        ctx.lineTo(cx - shipW * 0.46, cy + shipH * 1.25);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Soft UFO hover glow (pulses warm gold when 1 alien away from confetti pop)
      const glowRgb = isHeavy ? '253, 224, 71' : '102, 214, 255';
      const glowAlpha = isHeavy ? 0.24 + 0.14 * Math.sin(t * 0.009) : 0.24;
      const glow = ctx.createRadialGradient(
        cx,
        cy + shipH * 0.35,
        3,
        cx,
        cy + shipH * 0.35,
        shipW * 0.72 * ship.scale,
      );
      glow.addColorStop(0, `rgba(${glowRgb}, ${glowAlpha.toFixed(3)})`);
      glow.addColorStop(1, `rgba(${glowRgb}, 0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(cx - shipW, cy - shipH * 0.6, shipW * 2, shipH * 2);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(ship.scale, ship.scale);
      ctx.rotate(tilt);
      const activeLight = reducedMotion ? 2 : Math.floor(t / 180) % 5;
      drawUfo(
        ctx,
        Math.round(-shipW / 2),
        Math.round(-shipH / 2),
        px,
        activeLight,
        adobeBadge,
        passengers,
      );
      ctx.restore();
    }

    if (!reducedMotion) rafId = window.requestAnimationFrame(render);
  };

  resize();
  render(0);
  window.addEventListener('resize', resize);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('mouseleave', onPointerLeave);

  // Stop animation if the login block is removed from DOM
  const observer = new MutationObserver(() => {
    if (!document.body.contains(block)) {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', onPointerLeave);
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

export default async function decorate(block) {
  // Break out of EDS section/main max-width so the login fills the full viewport.
  const section = block.closest('.section');
  const main = block.closest('main');
  [section, main].forEach((el) => {
    if (!el) return;
    el.style.maxWidth = 'none';
    el.style.width = '100%';
    el.style.margin = '0';
    el.style.padding = '0';
  });

  block.innerHTML = `
    <canvas class="nash-login-bg" aria-hidden="true"></canvas>
    <div class="nash-login-scrim" aria-hidden="true"></div>
    <div class="nash-login-content">
      <div class="nash-login-brand">
        <div class="nash-login-logo-row">
          <span class="nash-login-mark" aria-hidden="true">
            <svg width="36" height="36" viewBox="0 0 240 234" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Adobe">
              <rect height="234" rx="28" width="240" fill="#dc3b2b"/>
              <path fill="#fff" d="M186.617 175.95h-28.506a6.243 6.243 0 0 1-5.847-3.769l-30.947-72.359a1.364 1.364 0 0 0-2.611-.034L99.42 145.731a1.635 1.635 0 0 0 1.506 2.269h21.2a3.27 3.27 0 0 1 3.01 1.994l9.281 20.655a3.812 3.812 0 0 1-3.507 5.301H53.734a3.518 3.518 0 0 1-3.213-4.904l49.09-116.902A6.639 6.639 0 0 1 105.843 50h28.314a6.628 6.628 0 0 1 6.232 4.144l49.43 116.902a3.517 3.517 0 0 1-3.202 4.904z"/>
            </svg>
          </span>
          <span class="nash-login-wordmark">Nash</span>
        </div>
        <h1 class="nash-login-title"><span>Understand the opportunity.</span><span>Shape the solution. Share it.</span></h1>
      </div>
      <div class="nash-login-card">
        <span class="nash-login-kicker"><span class="nash-login-dot" aria-hidden="true"></span>Adobe SSO &middot; Okta</span>
        <h2 class="nash-login-heading">Sign in to Nash</h2>
        <p class="nash-login-subhead">Use your Adobe account to access qualification reports and workspace tools.</p>
        <button class="nash-login-sso" type="button">
          <span>Sign in with Adobe</span>
          <span class="nash-login-arrow" aria-hidden="true">&rarr;</span>
        </button>
        <p class="nash-login-help">Access is restricted to Adobe employees.</p>
      </div>
    </div>
  `;

  block.querySelector('.nash-login-sso').addEventListener('click', () => oktaLogin());
  mountSpaceScene(block);
}
