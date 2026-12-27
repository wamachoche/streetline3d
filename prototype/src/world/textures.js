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

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function finishTexture(canvas, { srgb = true, repeat = null, wrap = true, name = '' } = {}) {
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
  g.fillText('M I N I   L A B   /   C Y B E R   A Q U A   A R E N A', 512, 362);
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

// ============================================================================
// PBR texture sets for the MINI LAB map. Each set has a colour map, a normal
// map (tangent space, made from a height canvas) and, where useful, a
// roughness map (green channel) for the image-based reflections.
// ============================================================================

function finishDataTexture(canvas, name) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.name = name;
  tex.needsUpdate = true;
  return tex;
}

/** Builds a tangent-space normal map from a greyscale height canvas. */
function makeNormalMap(heightCanvas, strength = 2.4, name = 'normal') {
  const w = heightCanvas.width, h = heightCanvas.height;
  const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const out = makeCanvas(w, h);
  const g = out.getContext('2d');
  const img = g.createImageData(w, h);
  const d = img.data;
  const at = (x, y) => src[(((y % h + h) % h) * w + ((x % w + w) % w)) * 4];
  const k = strength / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * k;
      const dy = (at(x, y + 1) - at(x, y - 1)) * k;
      let nx = -dx, ny = dy, nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;
      const i = (y * w + x) * 4;
      d[i] = (nx * 0.5 + 0.5) * 255;
      d[i + 1] = (ny * 0.5 + 0.5) * 255;
      d[i + 2] = (nz * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return finishDataTexture(out, name);
}

/** Adds tileable value noise to a height canvas context. */
function paintHeightNoise(g, size, seed, cells, amp = 30, base = 128) {
  const rand = mulberry32(seed);
  g.fillStyle = `rgb(${base},${base},${base})`;
  g.fillRect(0, 0, size, size);
  const grid = new Float32Array(cells * cells);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const v = (x, y) => grid[(y % cells) * cells + (x % cells)];
  const sm = (t) => t * t * (3 - 2 * t);
  const img = g.getImageData(0, 0, size, size);
  const d = img.data;
  const step = size / cells;
  for (let y = 0; y < size; y++) {
    const gy = y / step, y0 = Math.floor(gy), fy = sm(gy - y0);
    for (let x = 0; x < size; x++) {
      const gx = x / step, x0 = Math.floor(gx), fx = sm(gx - x0);
      const n = (v(x0, y0) * (1 - fx) + v(x0 + 1, y0) * fx) * (1 - fy) + (v(x0, y0 + 1) * (1 - fx) + v(x0 + 1, y0 + 1) * fx) * fy;
      const val = Math.max(0, Math.min(255, base + (n - 0.5) * 2 * amp));
      const i = (y * size + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = val; d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
}

/** Concrete PBR set for ramps and ledges. */
export function makeConcreteSet(base = '#8e9296', seed = 7) {
  const S = 256;
  const mapC = makeCanvas(S, S), hC = makeCanvas(S, S), rC = makeCanvas(S, S);
  const g = mapC.getContext('2d'), gh = hC.getContext('2d'), gr = rC.getContext('2d');
  const rand = mulberry32(seed * 31 + base.length);
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 26; i++) {
    const x = rand() * S, y = rand() * S, r = 14 + rand() * 46;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, rand() > 0.5 ? 'rgba(30,32,34,0.12)' : 'rgba(255,255,255,0.09)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 3200; i++) {
    const v = 80 + Math.floor(rand() * 110);
    g.fillStyle = `rgba(${v},${v},${v - 2},${0.12 + rand() * 0.2})`;
    g.fillRect(rand() * S, rand() * S, 1 + rand() * 2, 1 + rand() * 2);
  }
  paintHeightNoise(gh, S, seed, 32, 34, 128);
  gh.strokeStyle = 'rgb(40,40,40)'; gh.lineWidth = 3;
  for (let i = 0; i <= S; i += 64) {
    gh.beginPath(); gh.moveTo(i, 0); gh.lineTo(i, S); gh.stroke();
    gh.beginPath(); gh.moveTo(0, i); gh.lineTo(S, i); gh.stroke();
  }
  gr.fillStyle = 'rgb(190,190,190)'; gr.fillRect(0, 0, S, S);
  for (let i = 0; i < 10; i++) {
    gr.fillStyle = `rgba(60,60,60,${0.25 + rand() * 0.35})`;
    gr.beginPath(); gr.ellipse(rand() * S, rand() * S, 18 + rand() * 40, 10 + rand() * 22, rand() * 3, 0, Math.PI * 2); gr.fill();
  }
  return {
    map: finishTexture(mapC, { name: 'concrete-pbr' }),
    normalMap: makeNormalMap(hC, 2.2, 'concrete-normal'),
    roughnessMap: finishDataTexture(rC, 'concrete-roughness')
  };
}

/** Lab floor PBR set: steel-blue tiles, wet puddles, cyan guide lines. */
export function makeLabFloorSet() {
  const S = 512;
  const mapC = makeCanvas(S, S), hC = makeCanvas(S, S), rC = makeCanvas(S, S);
  const g = mapC.getContext('2d'), gh = hC.getContext('2d'), gr = rC.getContext('2d');
  const rand = mulberry32(4107);
  g.fillStyle = '#243640'; g.fillRect(0, 0, S, S);
  // Four by four floor panels with slight tone shifts.
  for (let ty = 0; ty < 4; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      const v = Math.floor(rand() * 16);
      g.fillStyle = `rgb(${32 + v},${52 + v},${62 + v})`;
      g.fillRect(tx * 128 + 1, ty * 128 + 1, 126, 126);
    }
  }
  for (let i = 0; i < 9000; i++) {
    const v = 40 + Math.floor(rand() * 70);
    g.fillStyle = `rgba(${v},${v + 14},${v + 22},${0.1 + rand() * 0.16})`;
    g.fillRect(rand() * S, rand() * S, 1 + rand() * 2, 1 + rand() * 2);
  }
  // Panel seams.
  g.strokeStyle = 'rgba(6,12,16,0.86)'; g.lineWidth = 4;
  for (let i = 0; i <= S; i += 128) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, S); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(S, i); g.stroke();
  }
  g.strokeStyle = 'rgba(140,210,235,0.18)'; g.lineWidth = 1.5;
  for (let i = 3; i <= S; i += 128) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, S); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(S, i); g.stroke();
  }
  // Cyan guide line + panel corner bolts.
  g.fillStyle = 'rgba(64,196,226,0.55)'; g.fillRect(0, 250, S, 5);
  g.fillStyle = 'rgba(8,14,18,0.8)';
  for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) {
    for (const [ox, oy] of [[10, 10], [118, 10], [10, 118], [118, 118]]) {
      g.beginPath(); g.arc(tx * 128 + ox, ty * 128 + oy, 3, 0, Math.PI * 2); g.fill();
    }
  }
  // Scuffs and hairline cracks.
  g.strokeStyle = 'rgba(8,12,14,0.35)'; g.lineWidth = 1.2;
  for (let k = 0; k < 14; k++) {
    let x = rand() * S, y = rand() * S; g.beginPath(); g.moveTo(x, y);
    for (let i = 0; i < 6; i++) { x += (rand() - 0.5) * 46; y += (rand() - 0.5) * 34; g.lineTo(x, y); }
    g.stroke();
  }
  // Height: seams are grooves, bolts are bumps, plus grain.
  paintHeightNoise(gh, S, 91, 48, 26, 140);
  gh.strokeStyle = 'rgb(50,50,50)'; gh.lineWidth = 5;
  for (let i = 0; i <= S; i += 128) {
    gh.beginPath(); gh.moveTo(i, 0); gh.lineTo(i, S); gh.stroke();
    gh.beginPath(); gh.moveTo(0, i); gh.lineTo(S, i); gh.stroke();
  }
  gh.fillStyle = 'rgb(225,225,225)';
  for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) {
    for (const [ox, oy] of [[10, 10], [118, 10], [10, 118], [118, 118]]) {
      gh.beginPath(); gh.arc(tx * 128 + ox, ty * 128 + oy, 4, 0, Math.PI * 2); gh.fill();
    }
  }
  // Roughness: tile faces are satin, puddles are near-mirror (dark), seams rough.
  gr.fillStyle = 'rgb(120,120,120)'; gr.fillRect(0, 0, S, S);
  for (let i = 0; i < 9; i++) {
    const x = rand() * S, y = rand() * S, rx = 34 + rand() * 64, ry = 22 + rand() * 40;
    const grd = gr.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
    grd.addColorStop(0, 'rgba(26,26,26,0.95)');
    grd.addColorStop(0.62, 'rgba(44,44,44,0.8)');
    grd.addColorStop(1, 'rgba(120,120,120,0)');
    gr.save(); gr.translate(x, y); gr.scale(1, ry / rx); gr.translate(-x, -y);
    gr.fillStyle = grd; gr.fillRect(x - rx, y - rx, rx * 2, rx * 2); gr.restore();
  }
  gr.strokeStyle = 'rgba(215,215,215,0.9)'; gr.lineWidth = 6;
  for (let i = 0; i <= S; i += 128) {
    gr.beginPath(); gr.moveTo(i, 0); gr.lineTo(i, S); gr.stroke();
    gr.beginPath(); gr.moveTo(0, i); gr.lineTo(S, i); gr.stroke();
  }
  return {
    map: finishTexture(mapC, { name: 'lab-floor' }),
    normalMap: makeNormalMap(hC, 2.6, 'lab-floor-normal'),
    roughnessMap: finishDataTexture(rC, 'lab-floor-roughness')
  };
}

/** Lab wall panel PBR set: steel ribs, rivets, grime. */
export function makeLabWallSet() {
  const W = 512, H = 256;
  const mapC = makeCanvas(W, H), hC = makeCanvas(W, H), rC = makeCanvas(W, H);
  const g = mapC.getContext('2d'), gh = hC.getContext('2d'), gr = rC.getContext('2d');
  const rand = mulberry32(8801);
  g.fillStyle = '#33454f'; g.fillRect(0, 0, W, H);
  gh.fillStyle = 'rgb(128,128,128)'; gh.fillRect(0, 0, W, H);
  gr.fillStyle = 'rgb(150,150,150)'; gr.fillRect(0, 0, W, H);
  // Vertical seams.
  g.fillStyle = 'rgba(6,12,16,0.85)';
  gh.fillStyle = 'rgb(40,40,40)';
  for (let x = 0; x <= W; x += 128) {
    g.fillRect(x, 0, 3, H); gh.fillRect(x, 0, 5, H);
    g.fillStyle = 'rgba(170,220,240,0.1)'; g.fillRect(x + 3, 0, 2, H);
    g.fillStyle = 'rgba(6,12,16,0.85)';
  }
  // Horizontal ribs.
  for (let y = 0; y < H; y += 64) {
    g.fillStyle = 'rgba(10,16,20,0.55)'; g.fillRect(0, y, W, 5);
    g.fillStyle = 'rgba(190,230,245,0.14)'; g.fillRect(0, y + 5, W, 2);
    gh.fillStyle = 'rgb(205,205,205)'; gh.fillRect(0, y + 6, W, 8);
    gh.fillStyle = 'rgb(70,70,70)'; gh.fillRect(0, y, W, 3);
  }
  // Rivets.
  for (let y = 32; y < H; y += 64) {
    for (let x = 20; x < W; x += 46) {
      g.fillStyle = 'rgba(12,18,22,0.7)'; g.beginPath(); g.arc(x, y, 2.6, 0, Math.PI * 2); g.fill();
      gh.fillStyle = 'rgb(235,235,235)'; gh.beginPath(); gh.arc(x, y, 4, 0, Math.PI * 2); gh.fill();
      gr.fillStyle = 'rgb(70,70,70)'; gr.beginPath(); gr.arc(x, y, 4, 0, Math.PI * 2); gr.fill();
    }
  }
  // Grime streaks.
  for (let i = 0; i < 30; i++) {
    const x = rand() * W, y = rand() * H, len = 20 + rand() * 70;
    const grd = g.createLinearGradient(x, y, x, y + len);
    grd.addColorStop(0, 'rgba(8,14,16,0.28)'); grd.addColorStop(1, 'rgba(8,14,16,0)');
    g.fillStyle = grd; g.fillRect(x, y, 2 + rand() * 5, len);
    gr.fillStyle = 'rgba(70,70,70,0.35)'; gr.fillRect(x, y, 3 + rand() * 4, len);
  }
  // Speckle.
  for (let i = 0; i < 2600; i++) {
    const v = rand() > 0.5 ? 255 : 0;
    g.fillStyle = `rgba(${v},${v},${v},0.03)`;
    g.fillRect(rand() * W, rand() * H, 1 + rand() * 2, 1 + rand() * 2);
  }
  return {
    map: finishTexture(mapC, { name: 'lab-wall' }),
    normalMap: makeNormalMap(hC, 2.6, 'lab-wall-normal'),
    roughnessMap: finishDataTexture(rC, 'lab-wall-roughness'),
    wrap: [1, 1]
  };
}

/** Wooden inner wall PBR set (the source map's hard_wooden_wall blocks). */
export function makeWoodSet() {
  const S = 256;
  const mapC = makeCanvas(S, S), hC = makeCanvas(S, S), rC = makeCanvas(S, S);
  const g = mapC.getContext('2d'), gh = hC.getContext('2d'), gr = rC.getContext('2d');
  const rand = mulberry32(5521);
  g.fillStyle = '#6d4b2e'; g.fillRect(0, 0, S, S);
  gh.fillStyle = 'rgb(132,132,132)'; gh.fillRect(0, 0, S, S);
  gr.fillStyle = 'rgb(175,175,175)'; gr.fillRect(0, 0, S, S);
  // Vertical planks.
  for (let x = 0; x < S; x += 32) {
    const v = Math.floor(rand() * 26);
    g.fillStyle = `rgb(${98 + v},${66 + v},${38 + v * 0.6})`;
    g.fillRect(x, 0, 32, S);
    g.fillStyle = 'rgba(12,8,4,0.75)'; g.fillRect(x, 0, 2, S);
    gh.fillStyle = 'rgb(52,52,52)'; gh.fillRect(x, 0, 4, S);
    gh.fillStyle = 'rgb(120,120,120)'; gh.fillRect(x + 16, 0, 3, S);
  }
  // Grain.
  for (let i = 0; i < 240; i++) {
    const x = rand() * S, y = rand() * S, len = 12 + rand() * 46;
    g.strokeStyle = `rgba(${rand() > 0.5 ? 30 : 160},${rand() > 0.5 ? 18 : 120},8,0.16)`;
    g.lineWidth = 1 + rand();
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 3, y + len / 2, x + (rand() - 0.5) * 4, y + len); g.stroke();
  }
  // Iron straps.
  for (const y of [44, 212]) {
    g.fillStyle = '#23272c'; g.fillRect(0, y, S, 14);
    g.fillStyle = 'rgba(200,220,235,0.2)'; g.fillRect(0, y, S, 2);
    gh.fillStyle = 'rgb(215,215,215)'; gh.fillRect(0, y, S, 16);
    gr.fillStyle = 'rgb(70,70,70)'; gr.fillRect(0, y, S, 14);
  }
  // Nail heads.
  for (let x = 16; x < S; x += 32) for (const y of [51, 219]) {
    g.fillStyle = 'rgba(10,12,14,0.8)'; g.beginPath(); g.arc(x, y, 2.4, 0, Math.PI * 2); g.fill();
    gh.fillStyle = 'rgb(245,245,245)'; gh.beginPath(); gh.arc(x, y, 3.4, 0, Math.PI * 2); gh.fill();
  }
  return {
    map: finishTexture(mapC, { name: 'wood-wall' }),
    normalMap: makeNormalMap(hC, 2.8, 'wood-wall-normal'),
    roughnessMap: finishDataTexture(rC, 'wood-wall-roughness')
  };
}

/** Equipment crate PBR set for the source map's crate pads. */
export function makeCrateSet() {
  const S = 256;
  const mapC = makeCanvas(S, S), hC = makeCanvas(S, S);
  const g = mapC.getContext('2d'), gh = hC.getContext('2d');
  const rand = mulberry32(3377);
  g.fillStyle = '#3c4a3c'; g.fillRect(0, 0, S, S);
  gh.fillStyle = 'rgb(140,140,140)'; gh.fillRect(0, 0, S, S);
  g.fillStyle = '#2a352b'; g.fillRect(0, 0, S, 26); g.fillRect(0, S - 26, S, 26);
  g.fillStyle = '#c8552f'; g.fillRect(0, 26, S, 6);
  gh.fillStyle = 'rgb(220,220,220)';
  gh.fillRect(0, 0, S, 30); gh.fillRect(0, S - 30, S, 30);
  // Corner caps and bolts.
  for (const [x, y] of [[0, 0], [S - 46, 0], [0, S - 46], [S - 46, S - 46]]) {
    g.fillStyle = '#1c2320'; g.fillRect(x, y, 46, 46);
    gh.fillStyle = 'rgb(240,240,240)'; gh.fillRect(x, y, 46, 46);
  }
  g.strokeStyle = 'rgba(10,14,12,0.6)'; g.lineWidth = 4; g.strokeRect(4, 4, S - 8, S - 8);
  g.fillStyle = 'rgba(232,224,200,0.85)';
  g.font = '400 74px "Bebas Neue", "Arial Narrow", Impact, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('ML-07', S / 2, S / 2 + 4);
  for (let i = 0; i < 900; i++) {
    const v = rand() > 0.5 ? 255 : 0;
    g.fillStyle = `rgba(${v},${v},${v},0.03)`;
    g.fillRect(rand() * S, rand() * S, 1 + rand() * 2, 1 + rand() * 2);
  }
  return {
    map: finishTexture(mapC, { name: 'crate' }),
    normalMap: makeNormalMap(hC, 2.8, 'crate-normal')
  };
}

// ============================================================================
// SOUTH LANE TAIL — hillside pass texture sets. All procedural (Canvas 2D):
//   makeRoadSet        wet mountain asphalt with lane paint + roughness map
//   makeRockSet        cut-rock bank, with a height map for vertex displacement
//   makeGroundSet      mossy soil for the valley floor
//   makeLeafTexture    alpha-cut bush / fern card
//   makeGrassTexture   alpha-cut grass tuft card
//   makeRippleNormalMap animated water normal map (scrolled in the shader)
//   makeNoiseTexture   tileable greyscale noise (fog wisps, puddle mask)
// ============================================================================

/** Wet mountain road: colour, normal and roughness (green channel) maps. */
export function makeRoadSet() {
  const S = 512;
  const mapC = makeCanvas(S, S), hC = makeCanvas(S, S), rC = makeCanvas(S, S);
  const g = mapC.getContext('2d'), gh = hC.getContext('2d'), gr = rC.getContext('2d');
  const rand = mulberry32(9018);
  g.fillStyle = '#25292e'; g.fillRect(0, 0, S, S);
  gh.fillStyle = 'rgb(128,128,128)'; gh.fillRect(0, 0, S, S);
  gr.fillStyle = 'rgb(205,205,205)'; gr.fillRect(0, 0, S, S);

  // Aggregate speckles.
  for (let i = 0; i < 15000; i++) {
    const v = 26 + Math.floor(rand() * 54);
    g.fillStyle = `rgba(${v},${v + 2},${v + 5},${0.22 + rand() * 0.4})`;
    const s = 0.7 + rand() * 2.1;
    g.fillRect(rand() * S, rand() * S, s, s);
    gh.fillStyle = `rgba(${rand() > 0.5 ? 200 : 70},${rand() > 0.5 ? 200 : 70},${rand() > 0.5 ? 200 : 70},0.18)`;
    gh.fillRect(rand() * S, rand() * S, s + 1, s + 1);
  }
  // Repair patches and tar seams.
  for (let i = 0; i < 6; i++) {
    g.fillStyle = `rgba(${10 + rand() * 8},${12 + rand() * 8},${15 + rand() * 8},0.2)`;
    g.beginPath(); g.ellipse(rand() * S, rand() * S, 30 + rand() * 70, 18 + rand() * 36, rand() * 3, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = 'rgba(6,8,10,0.62)'; g.lineWidth = 1.6;
  for (let k = 0; k < 7; k++) {
    let x = rand() * S, y = rand() * S;
    g.beginPath(); g.moveTo(x, y);
    for (let i = 0; i < 9; i++) { x += (rand() - 0.5) * 46; y += 14 + rand() * 26; g.lineTo(x, y); }
    g.stroke();
    gh.strokeStyle = 'rgba(40,40,40,0.8)'; gh.lineWidth = 2;
    gh.beginPath(); gh.moveTo(x, y); gh.lineTo(x + 12, y + 22); gh.stroke();
  }
  // Wet wheel tracks (darker colour, low roughness).
  for (const cx of [S * 0.27, S * 0.73]) {
    const grd = g.createLinearGradient(cx - 44, 0, cx + 44, 0);
    grd.addColorStop(0, 'rgba(8,12,16,0)'); grd.addColorStop(0.5, 'rgba(8,12,16,0.42)'); grd.addColorStop(1, 'rgba(8,12,16,0)');
    g.fillStyle = grd; g.fillRect(cx - 44, 0, 88, S);
    const gr2 = gr.createLinearGradient(cx - 44, 0, cx + 44, 0);
    gr2.addColorStop(0, 'rgba(52,52,52,0)'); gr2.addColorStop(0.5, 'rgba(52,52,52,0.85)'); gr2.addColorStop(1, 'rgba(52,52,52,0)');
    gr.fillStyle = gr2; gr.fillRect(cx - 44, 0, 88, S);
  }
  // Puddles: smooth dark blobs.
  for (let i = 0; i < 11; i++) {
    const x = rand() * S, y = rand() * S, rx = 16 + rand() * 44, ry = 12 + rand() * 30;
    g.fillStyle = 'rgba(10,14,20,0.5)'; g.beginPath(); g.ellipse(x, y, rx, ry, rand() * 3, 0, Math.PI * 2); g.fill();
    gr.fillStyle = 'rgba(26,26,26,0.92)'; gr.beginPath(); gr.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); gr.fill();
    gh.fillStyle = 'rgba(110,110,110,0.35)'; gh.beginPath(); gh.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); gh.fill();
  }
  // Paint: solid white edge lines, dashed yellow centre line (u = across road).
  const edge = (x) => { g.fillStyle = 'rgba(224,226,220,0.82)'; g.fillRect(x - 4, 0, 8, S); gr.fillStyle = 'rgba(150,150,150,0.6)'; gr.fillRect(x - 4, 0, 8, S); };
  edge(S * 0.035); edge(S * 0.965);
  g.fillStyle = 'rgba(232,182,40,0.86)';
  for (let y = 0; y < S; y += 128) g.fillRect(S * 0.5 - 5, y + 22, 10, 84);
  // Wear over paint.
  for (let i = 0; i < 1600; i++) {
    g.fillStyle = `rgba(35,38,42,${0.2 + rand() * 0.3})`;
    g.fillRect(rand() * S, rand() * S, 1 + rand() * 3, 1 + rand() * 3);
  }
  return {
    map: finishTexture(mapC, { name: 'road-pbr' }),
    normalMap: makeNormalMap(hC, 1.7, 'road-normal'),
    roughnessMap: finishDataTexture(rC, 'road-roughness')
  };
}

/** Cut-rock bank: strata, cracks, lichen. Height map is also the displacement map. */
export function makeRockSet() {
  const S = 512;
  const mapC = makeCanvas(S, S), hC = makeCanvas(S, S), rC = makeCanvas(S, S);
  const g = mapC.getContext('2d'), gh = hC.getContext('2d'), gr = rC.getContext('2d');
  const rand = mulberry32(4477);
  paintHeightNoise(gh, S, 61, 8, 70, 128);
  // Extra high-frequency height.
  const tmp = makeCanvas(S, S); const gt = tmp.getContext('2d');
  paintHeightNoise(gt, S, 77, 48, 46, 128);
  gh.globalAlpha = 0.45; gh.drawImage(tmp, 0, 0); gh.globalAlpha = 1;

  g.fillStyle = '#57534b'; g.fillRect(0, 0, S, S);
  gr.fillStyle = 'rgb(215,215,215)'; gr.fillRect(0, 0, S, S);
  // Strata bands.
  for (let y = 0; y < S; y += 22 + Math.floor(rand() * 18)) {
    const v = 66 + Math.floor(rand() * 36);
    g.fillStyle = `rgba(${v + 10},${v + 4},${v - 4},${0.4 + rand() * 0.3})`;
    g.beginPath(); g.moveTo(0, y);
    for (let x = 0; x <= S; x += 32) g.lineTo(x, y + Math.sin(x * 0.03 + y) * 7);
    g.lineTo(S, y + 16); g.lineTo(0, y + 16); g.closePath(); g.fill();
    gh.strokeStyle = 'rgba(30,30,30,0.55)'; gh.lineWidth = 2.5;
    gh.beginPath(); gh.moveTo(0, y);
    for (let x = 0; x <= S; x += 32) gh.lineTo(x, y + Math.sin(x * 0.03 + y) * 7);
    gh.stroke();
  }
  // Blocks and cracks.
  g.strokeStyle = 'rgba(18,16,14,0.55)'; g.lineWidth = 2;
  gh.strokeStyle = 'rgba(20,20,20,0.85)'; gh.lineWidth = 3;
  for (let k = 0; k < 22; k++) {
    let x = rand() * S, y = rand() * S;
    g.beginPath(); gh.beginPath(); g.moveTo(x, y); gh.moveTo(x, y);
    for (let i = 0; i < 6; i++) { x += (rand() - 0.5) * 40; y += (rand() - 0.5) * 40; g.lineTo(x, y); gh.lineTo(x, y); }
    g.stroke(); gh.stroke();
  }
  // Moss / lichen patches.
  for (let i = 0; i < 46; i++) {
    const x = rand() * S, y = rand() * S, r = 8 + rand() * 34;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, `rgba(${52 + rand() * 26},${84 + rand() * 30},${34 + rand() * 16},0.5)`);
    grd.addColorStop(1, 'rgba(60,90,40,0)');
    g.fillStyle = grd; g.fillRect(x - r, y - r, r * 2, r * 2);
    gr.fillStyle = 'rgba(240,240,240,0.4)'; gr.beginPath(); gr.arc(x, y, r * 0.5, 0, Math.PI * 2); gr.fill();
  }
  for (let i = 0; i < 3000; i++) {
    const v = rand() > 0.5 ? 235 : 18;
    g.fillStyle = `rgba(${v},${v},${v},0.05)`;
    g.fillRect(rand() * S, rand() * S, 1 + rand() * 2, 1 + rand() * 2);
  }
  return {
    map: finishTexture(mapC, { name: 'rock-pbr' }),
    normalMap: makeNormalMap(hC, 3.4, 'rock-normal'),
    roughnessMap: finishDataTexture(rC, 'rock-roughness'),
    displacementMap: finishDataTexture(hC, 'rock-displacement')
  };
}

/** Mossy soil / low grass for the valley floor. */
export function makeGroundSet() {
  const S = 512;
  const mapC = makeCanvas(S, S), hC = makeCanvas(S, S), rC = makeCanvas(S, S);
  const g = mapC.getContext('2d'), gh = hC.getContext('2d'), gr = rC.getContext('2d');
  const rand = mulberry32(7788);
  paintHeightNoise(gh, S, 33, 20, 48, 128);
  g.fillStyle = '#3c4a2c'; g.fillRect(0, 0, S, S);
  gr.fillStyle = 'rgb(228,228,228)'; gr.fillRect(0, 0, S, S);
  for (let i = 0; i < 70; i++) {
    const x = rand() * S, y = rand() * S, r = 16 + rand() * 60;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    const dark = rand() > 0.45;
    grd.addColorStop(0, dark ? `rgba(${42 + rand() * 16},${34 + rand() * 14},${22 + rand() * 8},0.55)` : `rgba(${66 + rand() * 24},${96 + rand() * 30},${40 + rand() * 16},0.5)`);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 9000; i++) {
    const green = rand() > 0.35;
    g.fillStyle = green ? `rgba(${50 + rand() * 40},${92 + rand() * 52},${34 + rand() * 24},${0.3 + rand() * 0.4})` : `rgba(${70 + rand() * 30},${56 + rand() * 24},${38 + rand() * 16},${0.25 + rand() * 0.3})`;
    g.fillRect(rand() * S, rand() * S, 1 + rand() * 2.4, 1 + rand() * 4.5);
  }
  return {
    map: finishTexture(mapC, { name: 'ground-pbr' }),
    normalMap: makeNormalMap(hC, 2.4, 'ground-normal'),
    roughnessMap: finishDataTexture(rC, 'ground-roughness')
  };
}

/** Alpha-cut bush card: a clump of fern-like leaves on a transparent canvas. */
export function makeLeafTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const rand = mulberry32(3131);
  g.clearRect(0, 0, S, S);
  for (let i = 0; i < 26; i++) {
    const bx = S * 0.5 + (rand() - 0.5) * 70, by = S * 0.98;
    const ang = -Math.PI * 0.5 + (rand() - 0.5) * 2.1;
    const len = 84 + rand() * 128;
    const w = 16 + rand() * 22;
    const x1 = bx + Math.cos(ang) * len, y1 = by + Math.sin(ang) * len;
    const shade = rand();
    const c1 = shade > 0.72 ? '#8fc24a' : shade > 0.36 ? '#4f8f3a' : '#2f6630';
    g.save();
    g.translate(bx, by); g.rotate(ang);
    g.fillStyle = c1;
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(len * 0.45, -w, len, 0);
    g.quadraticCurveTo(len * 0.45, w, 0, 0);
    g.fill();
    g.strokeStyle = 'rgba(18,44,22,0.75)'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(len * 0.94, 0); g.stroke();
    g.strokeStyle = 'rgba(20,50,24,0.35)'; g.lineWidth = 1.4;
    for (let k = 1; k < 6; k++) {
      const t = k / 6;
      g.beginPath(); g.moveTo(len * t, 0); g.lineTo(len * (t + 0.1), -w * (1 - t) * 0.7); g.stroke();
      g.beginPath(); g.moveTo(len * t, 0); g.lineTo(len * (t + 0.1), w * (1 - t) * 0.7); g.stroke();
    }
    g.restore();
  }
  const tex = finishTexture(c, { wrap: false, name: 'leaf-card' });
  tex.generateMipmaps = true;
  return tex;
}

/** Alpha-cut grass tuft card. */
export function makeGrassTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const rand = mulberry32(5252);
  g.clearRect(0, 0, S, S);
  for (let i = 0; i < 44; i++) {
    const x0 = 30 + rand() * (S - 60);
    const lean = (rand() - 0.5) * 70;
    const h = 90 + rand() * 150;
    const shade = rand();
    g.strokeStyle = shade > 0.7 ? '#9acb56' : shade > 0.35 ? '#5f9d3f' : '#3a7333';
    g.lineWidth = 3 + rand() * 4.5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x0, S);
    g.quadraticCurveTo(x0 + lean * 0.3, S - h * 0.6, x0 + lean, S - h);
    g.stroke();
  }
  // A few seed heads.
  for (let i = 0; i < 7; i++) {
    g.fillStyle = 'rgba(196,186,120,0.92)';
    g.beginPath(); g.ellipse(40 + rand() * 176, 40 + rand() * 70, 4, 11, rand() - 0.5, 0, Math.PI * 2); g.fill();
  }
  const tex = finishTexture(c, { wrap: false, name: 'grass-card' });
  tex.generateMipmaps = true;
  return tex;
}

/** Tileable ripple height → normal map. The puddle shader scrolls two copies. */
export function makeRippleNormalMap() {
  const S = 256;
  const hC = makeCanvas(S, S);
  const g = hC.getContext('2d');
  const img = g.createImageData(S, S);
  const d = img.data;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x / S) * Math.PI * 2, v = (y / S) * Math.PI * 2;
      let h = Math.sin(u * 3 + v * 2) * 0.34 + Math.sin(u * 5 - v * 4 + 1.3) * 0.24
        + Math.sin(u * 9 + v * 7 + 0.4) * 0.14 + Math.sin(u * 14 - v * 11) * 0.09;
      const val = Math.max(0, Math.min(255, 128 + h * 120));
      const i = (y * S + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = val; d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return makeNormalMap(hC, 2.6, 'ripple-normal');
}

/** Tileable greyscale value noise. Used for fog wisps, puddle breakup and mist. */
export function makeNoiseTexture(size = 256, seed = 91, cells = 8) {
  const hC = makeCanvas(size, size);
  paintHeightNoise(hC.getContext('2d'), size, seed, cells, 120, 128);
  return finishDataTexture(hC, 'noise-' + seed);
}
