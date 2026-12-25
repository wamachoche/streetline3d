import '@fontsource/bebas-neue/400.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import './styles.css';
import { Game } from './core/Game.js';

function showFatal(error) {
  console.error('[STREETLINE] Failed to start:', error);
  const app = document.getElementById('app');
  if (!app) return;
  app.innerHTML = `
    <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:#070a0e;color:#f4efe3;font-family:Inter,system-ui,sans-serif;text-align:center;">
      <div style="max-width:520px">
        <p style="font-size:10px;letter-spacing:.2em;color:#d8ff3e;font-weight:700;margin:0 0 8px">STREETLINE 3D</p>
        <h1 style="font-size:30px;line-height:1.05;margin:0 0 10px">THIS BROWSER COULD NOT START THE 3D ENGINE</h1>
        <p style="font-size:13px;line-height:1.55;color:#a7afb6;margin:0 0 16px">WebGL is required. Try a current version of Chrome, Edge, Firefox or Safari, and make sure hardware acceleration is enabled.</p>
        <button onclick="location.reload()" style="padding:10px 18px;background:#d8ff3e;color:#10140a;border:0;font-weight:700;letter-spacing:.06em;cursor:pointer">TRY AGAIN</button>
        <p style="font-size:10px;color:#6f7880;margin-top:14px">${String(error?.message || error || 'Unknown startup error').replace(/</g, '&lt;')}</p>
      </div>
    </div>`;
}

async function boot() {
  // Wait briefly for the bundled fonts so canvas-made signs use the display face.
  try {
    await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 1400))]);
  } catch { /* fonts are optional */ }
  try {
    const game = new Game();
    window.__streetline = game; // development/debug handle used by the test harness
  } catch (err) {
    showFatal(err);
  }
}

boot();
