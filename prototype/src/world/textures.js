// Procedural textures. Everything is generated in-browser with Canvas 2D, so the
// build ships with no external image files and stays small.
import * as THREE from 'three';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function finishTexture(canvas, { srgb = true, repeat = null, wrap = true, name = '' } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  if (wrap) { tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping; }
  if (repeat) tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = 8;
  tex.name = name;
  tex.needsUpdate = true;
  return tex;
}

export function makeAsphaltTexture() {
  const c = makeCanvas(512, 512);
  const g = c.getContext('2d');
  const rand = mulberry32(11);
  g.fillStyle = '#282c31'; g.fillRect(0, 0, 512, 512);
  // Aggregate speckles.
  for (let i = 0; i < 14000; i++) {
    const v = 25 + Math.floor(rand() * 55);
    g.fillStyle = `rgba(${v},${v + 2},${v + 5},${0.25 + rand() * 0.45})`;
    const s = 0.6 + rand() * 2.2;
    g.fillRect(rand() * 512, rand() * 512, s, s);
  }
  // Faint repair patches.
  for (let i = 0; i < 5; i++) {
    g.fillStyle = `rgba(${10 + rand() * 10},${12 + rand() * 10},${15 + rand() * 10},0.14)`;
    g.beginPath();
    g.ellipse(rand() * 512, rand() * 512, 40 + rand() * 80, 20 + rand() * 40, rand() * 3, 0, Math.PI * 2);
    g.fill();
  }
  // Cracks.
  g.strokeStyle = 'rgba(8,10,12,0.5)'; g.lineWidth = 1.2;
  for (let k = 0; k < 5; k++) {
    let x = rand() * 512, y = rand() * 512;
    g.beginPath(); g.moveTo(x, y);
    for (let i = 0; i < 10; i++) { x += (rand() - 0.5) * 36; y += rand() * 26; g.lineTo(x, y); }
    g.stroke();
  }
  return finishTexture(c, { name: 'asphalt', repeat: [1, 1] });
}

export function makeConcreteTexture(base = '#9a9892') {
  const c = makeCanvas(512, 512);
  const g = c.getContext('2d');
  const rand = mulberry32(base.length * 137 + base.charCodeAt(1));
  g.fillStyle = base; g.fillRect(0, 0, 512, 512);
  // Concrete mottling.
  for (let i = 0; i < 40; i++) {
    const x = rand() * 512, y = rand() * 512, r = 25 + rand() * 80;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    const dark = rand() > 0.5;
    grd.addColorStop(0, dark ? 'rgba(40,40,40,0.09)' : 'rgba(255,255,255,0.08)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 9000; i++) {
    const v = 70 + Math.floor(rand() * 120);
    g.fillStyle = `rgba(${v},${v},${v - 3},${0.1 + rand() * 0.2})`;
    g.fillRect(rand() * 512, rand() * 512, 1 + rand() * 2, 1 + rand() * 2);
  }
  // Expansion joints every 128px (4 tiles per texture).
  g.strokeStyle = 'rgba(30,30,30,0.38)'; g.lineWidth = 2;
  for (let i = 0; i <= 512; i += 128) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(512, i); g.stroke();
  }
  g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 1;
  for (let i = 0; i <= 512; i += 128) {
    g.beginPath(); g.moveTo(i + 2, 0); g.lineTo(i + 2, 512); g.stroke();
    g.beginPath(); g.moveTo(0, i + 2); g.lineTo(512, i + 2); g.stroke();
  }
  // Stains.
  for (let i = 0; i < 12; i++) {
    g.fillStyle = `rgba(35,32,28,${0.04 + rand() * 0.06})`;
    g.beginPath(); g.ellipse(rand() * 512, rand() * 512, 8 + rand() * 26, 5 + rand() * 14, rand() * 3, 0, Math.PI * 2); g.fill();
  }
  return finishTexture(c, { name: 'concrete' });
}

const FACADE_PALETTES = [
  { wall: '#2c3440', trim: '#1a2029', win: '#17212f', lit: ['#ffd08a', '#ffe0ae', '#ffb45e'] },
  { wall: '#3a3030', trim: '#241c1c', win: '#1a1a25', lit: ['#ffd28f', '#ffc36e', '#b9dcff'] },
  { wall: '#263a3e', trim: '#152428', win: '#122126', lit: ['#ffe0a3', '#ffcf7b', '#9de9ff'] },
  { wall: '#3c3a46', trim: '#22202c', win: '#171a27', lit: ['#ffcf87', '#ffdba6', '#ff9e7a'] },
  { wall: '#443b32', trim: '#2a221b', win: '#1c1d22', lit: ['#ffd38f', '#ffe6b8', '#ffbd77'] }
];

/** Returns paired map + emissiveMap textures for a city building facade. */
export function makeFacadeTextures(variant = 0) {
  const pal = FACADE_PALETTES[variant % FACADE_PALETTES.length];
  const rand = mulberry32(700 + variant * 97);
  const cols = 6, rows = 14;
  const W = 256, H = 512;
  const c = makeCanvas(W, H), e = makeCanvas(W, H);
  const g = c.getContext('2d'), ge = e.getContext('2d');
  g.fillStyle = pal.wall; g.fillRect(0, 0, W, H);
  // Subtle vertical panels.
  for (let x = 0; x < W; x += 42) {
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x, 0, 2, H);
    g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(x + 2, 0, 2, H);
  }
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = `rgba(${rand() > 0.5 ? 255 : 0},${rand() > 0.5 ? 255 : 0},255,0.025)`;
    g.fillRect(rand() * W, rand() * H, 1 + rand() * 3, 1 + rand() * 3);
  }
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  const cw = W / cols, ch = H / rows;
  for (let r = 0; r < rows; r++) {
    // Floor slab.
    g.fillStyle = pal.trim; g.fillRect(0, r * ch, W, 4);
    g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(0, r * ch + 4, W, 1.5);
    for (let col = 0; col < cols; col++) {
      const x = col * cw + 8, y = r * ch + 10, w = cw - 16, h = ch - 18;
      // Window frame and glass.
      g.fillStyle = pal.trim; g.fillRect(x - 2, y - 2, w + 4, h + 4);
      const lit = rand() < 0.36;
      const grd = g.createLinearGradient(x, y, x + w, y + h);
      grd.addColorStop(0, lit ? pal.lit[0] : '#5a7088');
      grd.addColorStop(0.35, lit ? pal.lit[1] : pal.win);
      grd.addColorStop(1, lit ? pal.lit[2] : '#0c111b');
      g.fillStyle = grd; g.fillRect(x, y, w, h);
      // Reflection streak.
      g.fillStyle = 'rgba(190,220,255,0.12)';
      g.beginPath(); g.moveTo(x, y + h * 0.55); g.lineTo(x + w * 0.55, y); g.lineTo(x + w * 0.8, y); g.lineTo(x, y + h * 0.84); g.closePath(); g.fill();
      // Mullions.
      g.fillStyle = 'rgba(8,12,18,0.72)'; g.fillRect(x + w / 2 - 1, y, 2, h); g.fillRect(x, y + h * 0.46, w, 2);
      if (lit) {
        const eg = ge.createLinearGradient(x, y, x, y + h);
        eg.addColorStop(0, pal.lit[1]); eg.addColorStop(1, pal.lit[2]);
        ge.fillStyle = eg; ge.fillRect(x, y, w, h);
        ge.fillStyle = 'rgba(0,0,0,0.55)';
        ge.fillRect(x + w / 2 - 1, y, 2, h); ge.fillRect(x, y + h * 0.46, w, 2);
        if (rand() < 0.28) { ge.fillStyle = 'rgba(0,0,0,0.6)'; ge.fillRect(x, y + h * 0.6, w * (0.35 + rand() * 0.3), h * 0.4); }
      }
    }
  }
  // Roof band.
  g.fillStyle = pal.trim; g.fillRect(0, 0, W, 7);
  const map = finishTexture(c, { name: `facade-${variant}` });
  const emissiveMap = finishTexture(e, { name: `facade-emissive-${variant}` });
  return { map, emissiveMap };
}

export function makeSignTexture(text, bg = '#ff6a3d', fg = '#0a0d12', sub = '') {
  const c = makeCanvas(512, 128);
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
  // Neon outline.
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 4; g.strokeRect(8, 8, 496, 112);
  g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2; g.strokeRect(14, 14, 484, 100);
  g.fillStyle = fg;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const size = text.length > 12 ? 60 : 78;
  g.font = `400 ${size}px "Bebas Neue", "Arial Narrow", Impact, sans-serif`;
  g.fillText(text, 256, sub ? 56 : 66);
  if (sub) {
    g.font = '700 15px Inter, Arial, sans-serif';
    g.fillStyle = 'rgba(10,13,18,0.75)';
    g.fillText(sub.toUpperCase(), 256, 101);
  }
  return finishTexture(c, { srgb: true, wrap: false, name: `sign-${text}` });
}

function drawSticker(g, id, cx, cy, s) {
  g.save(); g.translate(cx, cy); g.lineJoin = 'round'; g.lineCap = 'round';
  const outline = '#0c0f14';
  if (id === 'bolt') {
    g.fillStyle = '#6fe4ff'; g.strokeStyle = outline; g.lineWidth = s * 0.09;
    g.beginPath(); g.moveTo(s * 0.12, -s * 0.62); g.lineTo(-s * 0.42, 0.06 * s); g.lineTo(-s * 0.04, 0.06 * s); g.lineTo(-s * 0.16, s * 0.64); g.lineTo(s * 0.42, -s * 0.1); g.lineTo(s * 0.04, -s * 0.1); g.closePath(); g.fill(); g.stroke();
  } else if (id === 'star') {
    g.fillStyle = '#ffd166'; g.strokeStyle = outline; g.lineWidth = s * 0.09;
    g.beginPath();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? s * 0.28 : s * 0.6; const a = -Math.PI / 2 + i * Math.PI / 5; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); g.fill(); g.stroke();
  } else if (id === 'wave') {
    g.strokeStyle = outline; g.lineWidth = s * 0.2;
    for (let k = -1; k <= 1; k++) { g.beginPath(); for (let i = 0; i <= 16; i++) { const x = -s * 0.56 + i / 16 * s * 1.12; const y = k * s * 0.24 + Math.sin(i / 16 * Math.PI * 3) * s * 0.13; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
    g.strokeStyle = '#6fe4ff'; g.lineWidth = s * 0.11;
    for (let k = -1; k <= 1; k++) { g.beginPath(); for (let i = 0; i <= 16; i++) { const x = -s * 0.56 + i / 16 * s * 1.12; const y = k * s * 0.24 + Math.sin(i / 16 * Math.PI * 3) * s * 0.13; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
  } else if (id === 'flame') {
    g.fillStyle = '#ff6a3d'; g.strokeStyle = outline; g.lineWidth = s * 0.09;
    g.beginPath(); g.moveTo(0, -s * 0.64); g.bezierCurveTo(s * 0.5, -s * 0.1, s * 0.56, s * 0.38, 0, s * 0.62); g.bezierCurveTo(-s * 0.56, s * 0.38, -s * 0.36, 0.02 * s, -s * 0.12, 0.2 * s); g.bezierCurveTo(-s * 0.16, -s * 0.1, -s * 0.06, -s * 0.34, 0, -s * 0.64); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#ffd166'; g.beginPath(); g.moveTo(0, -s * 0.08); g.bezierCurveTo(s * 0.22, s * 0.16, s * 0.2, s * 0.42, 0, s * 0.5); g.bezierCurveTo(-s * 0.22, s * 0.38, -s * 0.12, s * 0.16, 0, -s * 0.08); g.fill();
  }
  g.restore();
}

/** Deck bottom graphic: 256x640, mapped onto the underside plane. */
export function makeDeckTexture(designId = 'grip', stickerId = 'bolt') {
  const W = 256, H = 640;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const rand = mulberry32(designId.length * 71 + 9);

  if (designId === 'sunset') {
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#241d54'); grd.addColorStop(0.36, '#a53c78'); grd.addColorStop(0.58, '#ff7a4d'); grd.addColorStop(0.8, '#ffd166'); grd.addColorStop(1, '#ffe7a3');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    // Striped sun.
    g.save(); g.beginPath(); g.arc(128, 350, 86, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#ffe9ae'; g.fillRect(0, 260, 256, 190);
    g.fillStyle = '#ff7a4d';
    for (let i = 0; i < 7; i++) g.fillRect(0, 366 + i * 13, 256, 4 + i * 1.3);
    g.restore();
    // Skyline silhouette.
    g.fillStyle = '#120f24';
    let x = 0;
    while (x < W) { const w = 16 + rand() * 26, h = 26 + rand() * 70; g.fillRect(x, H - 112 - h, w, h + 112); x += w + 2; }
    g.fillStyle = 'rgba(255,209,102,0.8)';
    for (let i = 0; i < 40; i++) g.fillRect(rand() * W, H - 100 + rand() * 70, 3, 4);
  } else if (designId === 'neon') {
    g.fillStyle = '#0b1019'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#d8ff3e'; g.lineWidth = 12; g.lineCap = 'round';
    for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(-20, 120 + i * 140); g.lineTo(276, 50 + i * 140); g.stroke(); }
    g.fillStyle = '#162331';
    for (let i = 0; i < 14; i++) { const xx = 20 + i * 17; g.beginPath(); g.roundRect(xx, 0, 9, 80 + (i % 5) * 28, 5); g.fill(); }
    g.fillStyle = '#ff6a3d'; g.fillRect(0, 0, 14, H); g.fillRect(W - 14, 0, 14, H);
  } else if (designId === 'chrome') {
    const grd = g.createLinearGradient(0, 0, W, H);
    grd.addColorStop(0, '#4a5663'); grd.addColorStop(0.25, '#f2f7fb'); grd.addColorStop(0.45, '#7c8d9e'); grd.addColorStop(0.7, '#eef4f9'); grd.addColorStop(1, '#3c4856');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(9,14,20,0.36)'; g.lineWidth = 2;
    for (let i = -H; i < W; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + H, H); g.stroke(); g.beginPath(); g.moveTo(i + H, 0); g.lineTo(i, H); g.stroke(); }
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 5; g.strokeRect(7, 7, W - 14, H - 14);
  } else if (designId === 'camo') {
    g.fillStyle = '#1c2a26'; g.fillRect(0, 0, W, H);
    const cols = ['#2e463d', '#0c1513', '#4b5a3d', '#1d2f3f', '#5a6947'];
    for (let i = 0; i < 46; i++) {
      g.fillStyle = cols[i % cols.length]; g.beginPath();
      const x = rand() * W, y = rand() * H, r = 24 + rand() * 52;
      g.ellipse(x, y, r, r * (0.35 + rand() * 0.45), rand() * 3.14, 0, Math.PI * 2); g.fill();
    }
  } else if (designId === 'stripe') {
    g.fillStyle = '#efe7d6'; g.fillRect(0, 0, W, H);
    g.save(); g.translate(W / 2, H / 2); g.rotate(-0.5);
    g.fillStyle = '#ff6a3d'; g.fillRect(-360, -38, 720, 76);
    g.fillStyle = '#0b0f15'; g.fillRect(-360, 44, 720, 64);
    g.fillStyle = '#ffd166'; g.fillRect(-360, -104, 720, 20);
    g.restore();
  } else {
    // Street grip: raw black grip with subtle wood border and a clean wordmark.
    g.fillStyle = '#1a1d22'; g.fillRect(0, 0, W, H);
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, 'rgba(255,255,255,0.08)'); grd.addColorStop(0.5, 'rgba(255,255,255,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.26)');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
  }

  // Grip grit.
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = `rgba(${rand() > 0.5 ? 255 : 0},${rand() > 0.5 ? 255 : 0},255,0.035)`;
    g.fillRect(rand() * W, rand() * H, 1.2, 1.2);
  }

  // Wordmark running along the deck.
  g.save(); g.translate(W / 2, H / 2); g.rotate(-Math.PI / 2);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const lightDeck = ['sunset', 'chrome', 'stripe'].includes(designId);
  g.fillStyle = lightDeck ? 'rgba(10,13,18,0.88)' : 'rgba(244,239,227,0.92)';
  g.font = '400 74px "Bebas Neue", "Arial Narrow", Impact, sans-serif';
  g.fillText('STREETLINE', 0, -8);
  g.font = '700 14px Inter, Arial, sans-serif';
  g.fillStyle = lightDeck ? 'rgba(10,13,18,0.7)' : 'rgba(216,255,62,0.9)';
  g.fillText('H A R B O R   P L A Z A', 0, 43);
  g.restore();

  if (stickerId && stickerId !== 'none') {
    drawSticker(g, stickerId, W / 2, 126, 70);
    drawSticker(g, stickerId, W / 2, H - 126, 50);
  }

  // Scuffs and edge wear.
  g.strokeStyle = 'rgba(255,255,255,0.1)'; g.lineWidth = 1.2;
  for (let i = 0; i < 16; i++) {
    const x = rand() * W, y = rand() * H, len = 10 + rand() * 45, a = rand() * Math.PI;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
  }
  g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 8; g.strokeRect(4, 4, W - 8, H - 8);
  return finishTexture(c, { wrap: false, name: `deck-${designId}-${stickerId}` });
}

/** Large painted plaza marking with alpha. */
export function makeFloorDecalTexture() {
  const c = makeCanvas(1024, 512);
  const g = c.getContext('2d');
  g.clearRect(0, 0, 1024, 512);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round';
  // Border lines.
  g.strokeStyle = 'rgba(244,239,227,0.35)'; g.lineWidth = 3;
  g.strokeRect(26, 26, 972, 460);
  g.strokeStyle = 'rgba(216,255,62,0.55)'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(42, 110); g.lineTo(42, 42); g.lineTo(150, 42); g.stroke();
  g.beginPath(); g.moveTo(982, 402); g.lineTo(982, 470); g.lineTo(874, 470); g.stroke();
  // Big typography.
  g.font = '400 210px "Bebas Neue", "Arial Narrow", Impact, sans-serif';
  g.fillStyle = 'rgba(244,239,227,0.78)';
  g.fillText('STREETLINE', 512, 218);
  g.font = '700 34px Inter, Arial, sans-serif';
  g.fillStyle = 'rgba(216,255,62,0.9)';
  g.fillText('H A R B O R   P L A Z A   /   E S T .   2 0 2 6', 512, 362);
  // Direction chevrons.
  g.strokeStyle = 'rgba(244,239,227,0.5)'; g.lineWidth = 8;
  for (let i = 0; i < 3; i++) {
    g.beginPath(); g.moveTo(430 + i * 62, 418); g.lineTo(480 + i * 62, 392); g.lineTo(430 + i * 62, 366); g.stroke();
  }
  return finishTexture(c, { wrap: false, srgb: true, name: 'floor-decal' });
}

export function makeGlowTexture() {
  const c = makeCanvas(128, 128);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.22, 'rgba(255,255,255,0.82)');
  grd.addColorStop(0.55, 'rgba(255,255,255,0.24)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  return finishTexture(c, { wrap: false, name: 'glow' });
}

export function makeRainTexture() {
  const c = makeCanvas(16, 64);
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 64);
  grd.addColorStop(0, 'rgba(200,225,255,0)');
  grd.addColorStop(0.5, 'rgba(200,225,255,0.75)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(6, 0, 4, 64);
  return finishTexture(c, { wrap: false, srgb: false, name: 'rain' });
}

export function makeCorrugatedTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  const rand = mulberry32(218);
  g.fillStyle = '#7d7f83'; g.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    const grd = g.createLinearGradient(x, 0, x + 16, 0);
    grd.addColorStop(0, 'rgba(0,0,0,0.24)'); grd.addColorStop(0.4, 'rgba(255,255,255,0.2)'); grd.addColorStop(0.7, 'rgba(255,255,255,0.03)'); grd.addColorStop(1, 'rgba(0,0,0,0.26)');
    g.fillStyle = grd; g.fillRect(x, 0, 16, 256);
  }
  for (let i = 0; i < 800; i++) { g.fillStyle = `rgba(${rand() > 0.5 ? 255 : 20},${rand() > 0.5 ? 255 : 20},255,0.045)`; g.fillRect(rand() * 256, rand() * 256, 1 + rand() * 3, 1 + rand() * 3); }
  // Rust at the seams.
  for (let i = 0; i < 7; i++) { g.fillStyle = `rgba(112,63,36,${0.1 + rand() * 0.12})`; g.beginPath(); g.ellipse(rand() * 256, rand() * 256, 8 + rand() * 22, 4 + rand() * 12, rand() * 3, 0, Math.PI * 2); g.fill(); }
  return finishTexture(c, { name: 'corrugated' });
}
