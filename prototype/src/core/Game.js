// STREETLINE 3D — game controller. Owns the run lifecycle, scoring rules,
// rendering pipeline, camera, world setup and the bridges between modules.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ScenePass } from './ScenePass.js';
import { SsgiPass } from './SsgiPass.js';
import { SsrPass } from './SsrPass.js';
import { VolumetricFogPass } from './VolumetricFogPass.js';

import { SaveStore } from './SaveStore.js';
import { Progression } from './Progression.js';
import {
  MODES, CAREER_MISSIONS, SCORE_MEDALS, TIME_GOLD_LEFT, TIME_SILVER_LEFT,
  COLLECT_GOLD_LEFT, COLLECT_SILVER_LEFT, TRICK_MASTER_SEQUENCE,
  modeById, missionById, getLook
} from './data.js';
import { World, START, BOUNDS } from '../world/World.js';
import { Skater } from '../player/Skater.js';
import { SkatePhysics } from '../player/SkatePhysics.js';
import { Input } from '../systems/Input.js';
import { AudioEngine } from '../systems/Audio.js';
import { DustSystem } from '../systems/Particles.js';
import { Ui } from '../ui/Ui.js';

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const MEDAL_INFO = {
  gold: { key: 'gold', label: 'GOLD', icon: '★' },
  silver: { key: 'silver', label: 'SILVER', icon: '◆' },
  bronze: { key: 'bronze', label: 'BRONZE', icon: '●' }
};
const MEDAL_RANK = { '': 0, bronze: 1, silver: 2, gold: 3 };
const CAM_MODES = [
  { name: 'FOLLOW', dist: 1.0, height: 1.0, look: 1.0 },
  { name: 'CLOSE', dist: 0.74, height: 0.82, look: 1.12 },
  { name: 'WIDE', dist: 1.35, height: 1.3, look: 0.95 }
];
const SIM_STEP = 1 / 120;

export class Game {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.store = new SaveStore();
    this.save = this.store.data;
    this.settings = this.save.settings;

    // ---------- renderer
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(Number(this.settings.cameraFov) || 62, 16 / 9, 0.1, 700);

    // Image-based global illumination: the world's sky dome is baked into a
    // PMREM probe after the world is built (see _refreshEnvironment).
    this._pmrem = null;
    this._envRT = null;
    this._lastEnvRefresh = 0;
    this.ssrPass = null;
    this.bloomPass = null;
    this.fogPass = null;

    // ---------- persistent state + services
    this.elapsed = 0;
    this.simTime = 0;
    this.lastFrame = performance.now();
    this.acc = 0;
    this.fps = 60;
    this._fpsAccum = 0;
    this._fpsFrames = 0;
    this.state = { screen: 'menu', inRun: false, paused: false, tutorial: false, camMode: 0 };
    this.run = null;
    this.pendingComplete = null;
    this.hazardCooldown = 0;
    this.shake = 0;
    this.camSnap = true;
    this.camYaw = 0;
    this.camPos = new THREE.Vector3(12, 6.4, 20);
    this.camLook = new THREE.Vector3(0, 1.2, 0.5);
    this._size = { w: 1, h: 1 };
    this._tmpVec = new THREE.Vector3();

    this.dom = {
      joystickZone: document.getElementById('joystick-zone'),
      joystickKnob: document.getElementById('joystick-knob'),
      actionPad: document.getElementById('action-pad'),
      hud: document.getElementById('hud')
    };

    this.input = new Input();
    this.audio = new AudioEngine(this.settings);
    this.progression = new Progression(this.store, {
      onToast: (html, kind) => this.ui?.toast(html, kind),
      onAchievement: (def, reward) => {
        this.audio.achievement();
        this.ui?.toast(`AWARD UNLOCKED · <b>${def.name}</b> (+${reward} creds)`, 'gold');
      },
      onChange: () => this.ui?.updateMenu()
    });
    this.progression.ensureChallenges();
    this.progression.evaluateAchievements();

    this.world = new World(this, this.scene, this.settings);
    this._refreshEnvironment();
    this.skater = new Skater(getLook(this.save));
    this.scene.add(this.skater.root);
    this.dust = new DustSystem(this.scene, this.world.tex.glow);
    this.physics = new SkatePhysics(this.world, this._hooks());
    this.ui = new Ui(this);

    this.input.bindJoystick(this.dom.joystickZone, this.dom.joystickKnob);
    this.input.bindButtons(this.dom.actionPad);

    window.addEventListener('resize', () => this._resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.store.save();
        if (this.state.screen === 'play') this.pauseRun();
      } else {
        this.lastFrame = performance.now();
        this.acc = 0;
      }
    });
    window.addEventListener('pagehide', () => this.store.save());
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (this.state.screen === 'play') this.pauseRun();
      this.ui?.toast('Graphics context lost. Reload the page to continue.');
    });

    this._applyAllSettings();
    this._setupMenuBackground();
    this.ui.setHudVisible(false);
    this.ui.showMenu();

    this._loop = this._loop.bind(this);
    this.lastFrame = performance.now();
    requestAnimationFrame(this._loop);
  }

  // ============================================================ SETTINGS
  _applyAllSettings() {
    const s = this.settings;
    this.world.settings = s;
    this.world.setQuality(s.quality);
    this.world.applyTimePreset(s.timeOfDay, true);
    this.world.applyWeather(s.weather, true);
    this.camera.fov = s.cameraFov;
    this.camera.updateProjectionMatrix();
    this.dom.hud.classList.toggle('lefty', Boolean(s.leftHanded));
    this.audio.settings = s;
    this.audio.setVolumes(s);
    this._applyRenderQuality();
  }

  _applyRenderQuality() {
    const q = this.settings.quality;
    const dpr = window.devicePixelRatio || 1;
    const pr = q === 'high' ? Math.min(dpr, 1.6) : q === 'medium' ? Math.min(dpr, 1.15) : Math.min(dpr, 0.8);
    if (this.renderer.getPixelRatio() !== pr) this.renderer.setPixelRatio(pr);
    this._setupComposer();
  }

  /** Bakes the live sky/ground into the image-based GI probe (PMREM). */
  _refreshEnvironment() {
    try {
      if (!this._pmrem) this._pmrem = new THREE.PMREMGenerator(this.renderer);
      const next = this._pmrem.fromScene(this.world.envScene, 0.035, 0.1, 200);
      if (this._envRT) this._envRT.dispose();
      this._envRT = next;
      this.scene.environment = next.texture;
      this.scene.environmentIntensity = 0.8;
      this._lastEnvRefresh = this.elapsed;
    } catch (err) {
      console.warn('[STREETLINE] Environment probe unavailable:', err);
    }
  }

  _setupComposer() {
    try { this.composer?.dispose?.(); } catch { /* older three */ }
    const w = Math.max(2, window.innerWidth), h = Math.max(2, window.innerHeight);
    // Half-float buffers keep the HDR range for bloom. ScenePass owns the depth
    // texture that the GI, fog and reflection passes read.
    const composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType }));
    composer.setPixelRatio(this.renderer.getPixelRatio());
    composer.setSize(w, h);
    const scenePass = new ScenePass(this.scene, this.camera);
    composer.addPass(scenePass);
    this.scenePass?.dispose();
    this.scenePass = scenePass;
    const q = this.settings.quality;
    this.ssrPass = null;
    this.bloomPass = null;
    this.fogPass = null;
    if (q !== 'low') {
      // One-bounce global illumination. High quality only: it costs 16 samples per pixel.
      if (q === 'high') composer.addPass(new SsgiPass(this.camera, scenePass));
      // Volumetric height fog + sun shafts (screen-space pass, runs on the HDR frame).
      const fog = new VolumetricFogPass(this.camera, this.world.noiseTex2);
      fog.source = this.world.getFogParams();
      fog.depthSource = scenePass;
      composer.addPass(fog);
      this.fogPass = fog;
      const ssr = new SsrPass(this.camera, { strength: q === 'high' ? 0.9 : 0.65, steps: q === 'high' ? 26 : 16 });
      ssr.setQuality(q);
      ssr.depthSource = scenePass;
      composer.addPass(ssr);
      this.ssrPass = ssr;
      const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), q === 'high' ? 0.42 : 0.3, 0.62, q === 'high' ? 0.8 : 0.86);
      composer.addPass(bloom);
      this.bloomPass = bloom;
    }
    composer.addPass(new OutputPass());
    this.composer = composer;
    this._resize();
  }

  _resize() {
    const w = Math.max(2, window.innerWidth), h = Math.max(2, window.innerHeight);
    this._size = { w, h };
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) this.composer.setSize(w, h);
  }

  applySetting(key, value, { live = false } = {}) {
    const s = this.settings;
    switch (key) {
      case 'quality':
        if (!['low', 'medium', 'high'].includes(value)) return;
        s.quality = value; this.world.setQuality(value); this._applyRenderQuality();
        break;
      case 'fpsCap': s.fpsCap = Number(value) === 30 ? 30 : 60; break;
      case 'timeOfDay':
        if (!['dawn', 'day', 'dusk', 'night'].includes(value)) return;
        s.timeOfDay = value; this.world.applyTimePreset(value);
        this._refreshEnvironment();
        break;
      case 'weather':
        if (!['clear', 'rain'].includes(value)) return;
        s.weather = value; this.world.applyWeather(value);
        this._refreshEnvironment();
        break;
      case 'cameraDistance': s.cameraDistance = clamp(Number(value), 4, 10); break;
      case 'cameraFov':
        s.cameraFov = clamp(Number(value), 48, 80);
        this.camera.fov = s.cameraFov; this.camera.updateProjectionMatrix();
        break;
      case 'sensitivity': s.sensitivity = clamp(Number(value), 0.5, 2); break;
      case 'leftHanded': s.leftHanded = Boolean(value); this.dom.hud.classList.toggle('lefty', s.leftHanded); break;
      case 'haptics': s.haptics = Boolean(value); break;
      case 'tutorialSeen': s.tutorialSeen = Boolean(value); break;
      case 'music': case 'sfx': case 'ambience':
        s[key] = clamp(Number(value), 0, 1); this.audio.setVolumes(s);
        break;
      default: return;
    }
    if (!live) this.store.save();
  }

  persistSettings() { this.store.save(); }

  resetSave() {
    this.store.reset();
    this.save = this.store.data;
    this.settings = this.save.settings;
    this.progression.save = this.save;
    this.progression.ensureChallenges();
    this.progression.evaluateAchievements();
    this.run = null; this.state.inRun = false; this.state.paused = false; this.pendingComplete = null;
    this.ui.hideResults(); this.ui.hideTutorial(); this.ui.lockerTab = 'deck';
    this._setupMenuBackground();
    this._applyAllSettings();
    this.ui.lockerPreview?.setLook(getLook(this.save));
    this.ui.updateMenu();
    this.store.save();
  }

  // ============================================================ RUN CONFIG
  _configForMode(modeId, overrides = {}) {
    const m = modeById(modeId);
    return {
      mode: m.id, time: m.time || 0, gates: m.gates || 0, coins: m.coins || 0,
      targetScore: 0, required: m.id === 'trickmaster' ? TRICK_MASTER_SEQUENCE.map((t) => t.id) : [],
      title: m.name, hudTitle: m.name.toUpperCase(), career: false, missionId: null,
      requireFinish: false, ...overrides
    };
  }

  _configForMission(mission) {
    const base = this._configForMode(mission.mode);
    return {
      ...base,
      time: mission.time ?? base.time, gates: mission.gates ?? base.gates, coins: mission.coins ?? base.coins,
      targetScore: mission.targetScore || 0, requireFinish: Boolean(mission.requireFinish),
      required: mission.mode === 'trickmaster' ? TRICK_MASTER_SEQUENCE.map((t) => t.id) : [],
      title: `Career ${mission.num} — ${mission.title}`,
      hudTitle: `CAREER ${mission.num} · ${mission.title.toUpperCase()}`,
      career: true, missionId: mission.id
    };
  }

  startMode(modeId) {
    const cfg = this._configForMode(modeId);
    this.beginRun(cfg);
  }

  startMission(id) {
    const mission = missionById(id);
    if (!mission) return;
    const idx = CAREER_MISSIONS.findIndex((m) => m.id === id);
    if (idx > 0 && !this.progression.isMissionUnlocked(idx)) {
      this.ui.toast('Finish the previous career mission first.');
      this.audio.error();
      return;
    }
    this.beginRun(this._configForMission(mission));
  }

  beginRun(cfg) {
    this.audio.unlock();
    this.run = {
      cfg, active: true, elapsed: 0, timeLeft: cfg.time || 0, score: 0, coins: 0, gateIndex: 0,
      requiredDone: [], tricks: 0, bails: 0, distance: 0, distanceAccum: 0, survivalAccum: 0,
      bestMult: 1, missionId: cfg.missionId || null
    };
    this.state.inRun = true;
    this.state.paused = false;
    this.state.tutorial = false;
    this.pendingComplete = null;
    this.hazardCooldown = 0;
    this.acc = 0; this.simTime = 0; this.shake = 0;

    this.world.resetRun(cfg.mode);
    this.world.setGateProgress(0, cfg.mode === 'time');
    this.physics.reset(START);
    this.physics.setControls(0, 0, {});
    this.dust.clear();
    this.ui.clearPopups();
    this.ui.hideResults();
    this.ui.hideScreens();
    this.ui.hideMenu();
    this.input.clearAll(); this.input.clearPressed();
    this.skater.applyLook(getLook(this.save));
    this.skater.root.visible = true;
    this.camYaw = this.physics.yaw;
    this._snapCamera();

    this.ui.setHudVisible(false);
    if (!this.save.settings.tutorialSeen) {
      this.state.screen = 'tutorial';
      this.state.tutorial = true;
      this.ui.showTutorial();
    } else {
      this.state.screen = 'play';
      this.ui.setHudVisible(true);
    }
    this.ui.updateMenu();
    this.audio.update({ speed: 0, grounded: true, grinding: false, bail: false });
  }

  dismissTutorial() {
    this.ui.hideTutorial();
    this.save.settings.tutorialSeen = true;
    this.store.save();
    this.state.tutorial = false;
    if (this.run?.active) {
      this.state.screen = 'play';
      this.ui.setHudVisible(true);
      this.input.clearPressed();
      this.acc = 0; this.simTime = 0;
      this._snapCamera();
    }
  }

  pauseRun() {
    if (this.state.screen !== 'play' || !this.run?.active) return;
    this.state.paused = true;
    this.state.screen = 'pause';
    this.input.clearAll(); this.input.clearPressed();
    this.ui.setHudVisible(false);
    this.ui.showScreen('pause', { returnTo: 'menu' });
    this.store.save();
  }

  resumeRun() {
    if (!this.run?.active || this.state.screen !== 'pause') return;
    this.state.paused = false;
    this.state.screen = 'play';
    this.ui.hideScreens();
    this.ui.setHudVisible(true);
    this.input.clearAll(); this.input.clearPressed();
    this.lastFrame = performance.now();
    this.acc = 0;
  }

  restartRun() {
    if (!this.run) return;
    const cfg = { ...this.run.cfg };
    this.beginRun(cfg);
  }

  retryRun() {
    if (!this.run) { this.quitToMenu(); return; }
    const cfg = { ...this.run.cfg };
    this.beginRun(cfg);
  }

  endRunFromPause() {
    if (!this.run?.active) return;
    this.finishRun(this.run.cfg.mode === 'free' ? 'complete' : 'quit');
  }

  quitToMenu() {
    this.run = null;
    this.state.inRun = false; this.state.paused = false; this.state.tutorial = false;
    this.pendingComplete = null;
    this.ui.hideResults(); this.ui.hideTutorial(); this.ui.hideScreens();
    this._setupMenuBackground();
    this.ui.showMenu();
    this.state.screen = 'menu';
  }

  leaveRunToScreen(name) {
    this.run = null;
    this.state.inRun = false; this.state.paused = false;
    this.ui.hideResults(); this.ui.hideTutorial();
    this._setupMenuBackground();
    this.ui.setHudVisible(false);
    this.state.screen = name;
    this.ui.showScreen(name);
  }

  openScreen(name, opts = {}) {
    if (!name || name === 'menu') { this.quitToMenu(); return; }
    if (name === 'settings' && opts.returnTo === 'pause') {
      this.state.screen = 'settings';
      this.ui.showScreen('settings', { returnTo: 'pause' });
      return;
    }
    if (name === 'pause') {
      if (this.run?.active) {
        this.state.screen = 'pause';
        this.input.clearAll(); this.input.clearPressed();
        this.ui.setHudVisible(false);
      }
      this.ui.showScreen('pause');
      return;
    }
    if (this.state.inRun) {
      this.run = null;
      this.state.inRun = false; this.state.paused = false; this.state.tutorial = false;
      this.pendingComplete = null;
      this.ui.hideResults(); this.ui.hideTutorial();
      this._setupMenuBackground();
      this.ui.setHudVisible(false);
    }
    this.state.screen = name;
    this.ui.showScreen(name);
  }

  backFromScreen() {
    if (this.state.screen === 'pause') { this.resumeRun(); return; }
    this.quitToMenu();
  }

  _setupMenuBackground() {
    this.world.resetRun('free');
    this.world.setGateProgress(0, false);
    const idle = this.world.menuIdle;
    this.physics.reset({ x: idle.x, z: idle.z, yaw: idle.yaw });
    this.physics.setControls(0, 0, {});
    this.dust.clear();
    this.acc = 0;
    this.camSnap = true;
    this.audio.playing = false;
  }

  // ============================================================ INPUT / SIM
  _handleInputActions() {
    const actions = this.input.consumePressed();
    for (const a of actions) {
      switch (a) {
        case 'pause': this.pauseRun(); return;
        case 'camera': this.cycleCamera(); break;
        case 'reset':
          if (this.physics.bailTime < 0) {
            this.physics._bail('Reset to checkpoint');
            this.physics.bailTime = 1.049;
          }
          break;
        case 'confirm': break;
        default: this.physics.queue(a);
      }
    }
  }

  _stepSim(rawDt) {
    this.acc += rawDt;
    let steps = 0;
    while (this.acc >= SIM_STEP && steps < 10) {
      const sens = Number(this.settings.sensitivity) || 1;
      this.physics.setControls(clamp(this.input.steer * sens, -1, 1), clamp(this.input.throttle, -1, 1), this.input.held);
      this.physics.step(SIM_STEP, this.simTime);
      this.simTime += SIM_STEP;
      this.acc -= SIM_STEP;
      steps++;
      this._afterPhysicsStep(SIM_STEP);
      if (this.pendingComplete || this.state.screen !== 'play') { this.acc = 0; break; }
    }
    if (steps >= 10) this.acc = 0;
  }

  _afterPhysicsStep(dt) {
    const run = this.run;
    if (!run?.active) return;
    const cfg = run.cfg, p = this.physics;

    // Coins.
    if (this.world.coinsActive) {
      for (let i = 0; i < this.world.coins.length; i++) {
        const c = this.world.coins[i];
        if (!c.visible) continue;
        const dx = p.x - c.position.x, dy = (p.y + 1.0) - c.position.y, dz = p.z - c.position.z;
        if (dx * dx + dy * dy + dz * dz < 1.4 * 1.4) {
          if (this.world.collectCoin(i)) {
            run.coins++;
            run.score += 25;
            this.save.stats.totalCoins += 1;
            this.progression.record('coins', 1);
            this.progression.record('score', 25);
            this.audio.coin();
            this.dust.burst(c.position.x, c.position.y, c.position.z, 0.5, 5, '#ffd166', 0.3, 0.55);
            this.haptic(6);
            if (cfg.mode === 'collect' && run.coins >= cfg.coins) {
              this.pendingComplete = { reason: 'complete' };
              return;
            }
          }
        }
      }
    }

    // Time Attack gates.
    if (cfg.mode === 'time' && run.gateIndex < this.world.gates.length) {
      const g = this.world.gates[run.gateIndex].def;
      const dx = p.x - g.x, dy = (p.y + 0.9) - g.y, dz = p.z - g.z;
      if (dx * dx + dy * dy + dz * dz < (this.world.gateRadius + 0.15) ** 2) {
        run.gateIndex++;
        run.timeLeft += 3;
        this.audio.gate();
        this.haptic(8);
        this.dust.burst(g.x, g.y, g.z, 0.6, 6, '#d8ff3e', 0.35, 0.3);
        this.world.setGateProgress(run.gateIndex, true);
        if (run.gateIndex >= cfg.gates) {
          this.pendingComplete = { reason: 'complete' };
          return;
        }
      }
    }

    // Survival hazards.
    if (cfg.mode === 'survival' && this.hazardCooldown <= 0 && p.bailTime < 0) {
      if (this.world.checkHazardHit(p.x, p.y + 0.55, p.z)) {
        this.hazardCooldown = 1.4;
        run.timeLeft = Math.max(0, run.timeLeft - 4);
        this.shake = Math.max(this.shake, 0.32);
        p._bail('Wrecked by a hazard');
        this.dust.burst(p.x, p.y + 0.5, p.z, 1.2, 8, '#ff7a66', 0.5, 0.5);
        if (run.timeLeft <= 0.0001) {
          // Let finishRun score this as a completed survival once the bail hook has run.
          this.pendingComplete = { reason: 'timeout' };
          return;
        }
      }
    }

    // Distance tracking for daily challenges.
    if (p.bailTime < 0) {
      run.distance += Math.abs(p.speed) * dt;
      run.distanceAccum += Math.abs(p.speed) * dt;
      if (run.distanceAccum >= 25) {
        this.progression.record('distance', Math.floor(run.distanceAccum));
        run.distanceAccum -= Math.floor(run.distanceAccum);
      }
    }

    // Hazard Run ticks score while upright.
    if (cfg.mode === 'survival' && p.bailTime < 0) {
      run.survivalAccum += 50 * dt;
      const add = Math.floor(run.survivalAccum);
      if (add > 0) {
        run.score += add;
        run.survivalAccum -= add;
        this.progression.record('score', add);
      }
    }
  }

  _updateRunClock(dt) {
    const run = this.run;
    if (!run?.active) return;
    if (this.hazardCooldown > 0) this.hazardCooldown = Math.max(0, this.hazardCooldown - dt);
    run.elapsed += dt;
    const cfg = run.cfg;
    if (cfg.time > 0) {
      run.timeLeft -= dt;
      if (run.timeLeft <= 0) {
        run.timeLeft = 0;
        this.finishRun('timeout');
      }
    }
  }

  // ============================================================ PHYSICS HOOKS
  _hooks() {
    return {
      onOllie: () => {
        if (this.run?.active) this.dust.burst(this.physics.x, this.physics.y, this.physics.z, 0.35, 3, '#d6c8b0', 0.3, 0.3);
        this.audio.ollie();
        this.haptic(4);
      },
      onLaunch: () => { /* quiet take-off; landing sound handles the impact */ },
      onTrick: (entry) => {
        this.audio.trick();
        this.ui.flashPop(`<b>${entry.name}</b><span>+${fmt(entry.points)}</span>`, 'trick');
        this.haptic(5);
      },
      onBank: (e) => {
        const run = this.run;
        if (!run) return;
        run.score += e.total;
        run.tricks += e.entries.length;
        run.bestMult = Math.max(run.bestMult, 1 + 0.5 * Math.max(0, e.chain - 1));
        this.save.stats.tricks += e.entries.length;
        this.progression.record('tricks', e.entries.length);
        this.progression.record('score', e.total);
        this.audio.bank();
        const usedMult = 1 + 0.5 * Math.max(0, e.chain - 1);
        this.ui.flashPop(`<b>BANKED +${fmt(e.total)}</b><span>x${usedMult.toFixed(1)}</span>`, 'bank');
        this.haptic(9);
        // Trick Master: only cleanly banked tricks count.
        if (run.cfg.mode === 'trickmaster') {
          const req = run.cfg.required || [];
          for (const entry of e.entries) {
            if (req.includes(entry.id) && !run.requiredDone.includes(entry.id)) run.requiredDone.push(entry.id);
          }
          if (req.every((id) => run.requiredDone.includes(id))) this.pendingComplete = { reason: 'complete' };
        }
      },
      onBail: (reason) => {
        if (this.run) this.run.bails++;
        this.audio.bail();
        this.ui.flashPop(`<b>BAILED</b><span>${reason}</span>`, 'bad');
        this.haptic(32);
        this.shake = Math.max(this.shake, 0.22);
      },
      onLand: ({ airTime, impact }) => {
        this.audio.land(impact);
        this.statsAfterLand(airTime);
        if (this.run) {
          this.dust.burst(this.physics.x, this.physics.y, this.physics.z, Math.min(1.25, impact / 16 + airTime * 0.25), 7, '#d2c3aa', 0.46, 0.34);
          this.shake = Math.max(this.shake, Math.min(0.18, impact * 0.011 + airTime * 0.035));
        }
        this.haptic(Math.min(18, 6 + impact));
      },
      onGrindStart: ({ rail }) => {
        this.audio.grindStart();
        this.haptic(8);
        if (rail) this.dust.burst(this.physics.x, this.physics.y + 0.1, this.physics.z, 0.5, 4, '#ffd166', 0.25, 0.8);
      },
      onGrindEnd: ({ duration, bailed }) => {
        if (!bailed) this.save.stats.bestGrind = Math.max(this.save.stats.bestGrind, duration);
      },
      onRespawn: () => {
        this.camSnap = true;
        this.hazardCooldown = Math.max(this.hazardCooldown, 0.6);
      }
    };
  }

  statsAfterLand(airTime) {
    if (airTime > this.save.stats.bestAir) this.save.stats.bestAir = airTime;
  }

  // ============================================================ SCORING HELPERS
  _scoreMedal(score) {
    let medal = null;
    for (const m of SCORE_MEDALS) if (score >= m.score) medal = m;
    return medal ? (MEDAL_INFO[medal.key] || medal) : null;
  }

  _timeMedal(left) {
    if (left >= TIME_GOLD_LEFT) return MEDAL_INFO.gold;
    if (left >= TIME_SILVER_LEFT) return MEDAL_INFO.silver;
    return MEDAL_INFO.bronze;
  }

  _collectMedal(left) {
    if (left >= COLLECT_GOLD_LEFT) return MEDAL_INFO.gold;
    if (left >= COLLECT_SILVER_LEFT) return MEDAL_INFO.silver;
    return MEDAL_INFO.bronze;
  }

  // ============================================================ FINISH
  finishRun(reason = 'timeout') {
    const run = this.run;
    if (!run || !run.active) return;
    run.active = false;

    const cfg = run.cfg, mode = cfg.mode, save = this.save, p = this.progression;
    const rec = save.records, st = save.stats;
    const complete = reason === 'complete' || (mode === 'free' && reason === 'complete');
    const quit = reason === 'quit';
    const mission = cfg.missionId ? missionById(cfg.missionId) : null;

    // Flush distance that has not yet reached the 25 m reporting threshold.
    if (run.distanceAccum >= 1) {
      p.record('distance', Math.floor(run.distanceAccum));
      run.distanceAccum = 0;
    }

    let standaloneSuccess = true, missionOk = true, medal = null;
    switch (mode) {
      case 'score':
        missionOk = run.score >= (cfg.targetScore || 0);
        standaloneSuccess = !quit;
        if (!quit) medal = this._scoreMedal(run.score);
        break;
      case 'time':
        standaloneSuccess = complete; missionOk = complete;
        if (complete) medal = this._timeMedal(run.timeLeft);
        break;
      case 'collect':
        standaloneSuccess = complete || run.coins >= cfg.coins;
        missionOk = run.coins >= cfg.coins;
        if (standaloneSuccess) medal = this._collectMedal(run.timeLeft);
        break;
      case 'trickmaster':
        standaloneSuccess = complete; missionOk = complete;
        break;
      case 'survival':
        standaloneSuccess = run.timeLeft <= 0.001; missionOk = standaloneSuccess;
        break;
      case 'free':
        standaloneSuccess = true; missionOk = true;
        break;
      default: break;
    }
    const success = cfg.career ? missionOk : standaloneSuccess;

    // ---------- records (only full-length or completed runs)
    let newBest = false;
    if (mode === 'score' && !quit) {
      if (run.score > rec.score) { rec.score = run.score; newBest = true; }
    } else if (mode === 'free' && complete) {
      if (run.score > rec.freeScore) { rec.freeScore = run.score; newBest = run.score > 0; }
    } else if (mode === 'time' && complete && medal) {
      const curRank = MEDAL_RANK[rec.timeMedal] || 0, newRank = MEDAL_RANK[medal.key] || 0;
      if (newRank > curRank || (newRank === curRank && run.timeLeft > rec.timeLeft + 0.05)) {
        rec.timeMedal = medal.key; rec.timeLeft = run.timeLeft; newBest = true;
      }
    } else if (mode === 'collect' && standaloneSuccess && medal) {
      const curRank = MEDAL_RANK[rec.collectMedals] || 0, newRank = MEDAL_RANK[medal.key] || 0;
      if (newRank > curRank || (newRank === curRank && run.timeLeft > rec.collectBestLeft + 0.05)) {
        rec.collectMedals = medal.key; rec.collectBestLeft = run.timeLeft; newBest = true;
      }
    } else if (mode === 'trickmaster' && complete) {
      const first = st.trickMaster === 0;
      if (first || rec.trickMasterBest <= 0 || run.elapsed < rec.trickMasterBest) {
        rec.trickMasterBest = run.elapsed; newBest = true;
      }
      st.trickMaster = 1;
    } else if (mode === 'survival' && standaloneSuccess) {
      const first = st.survival === 0;
      if (first || rec.survivalBails === null || run.bails < rec.survivalBails) {
        rec.survivalBails = run.bails; newBest = true;
      }
      st.survival = 1;
    }

    st.bestScore = Math.max(st.bestScore, run.score);
    st.bestCombo = Math.max(st.bestCombo, run.bestMult);
    const countsRun = !quit;
    if (countsRun) { st.runs += 1; p.record('runs', 1); }

    // ---------- rewards
    const good = cfg.career ? missionOk : standaloneSuccess;
    let credits = Math.floor(run.score / 50) + run.coins * 3 + (good && mode !== 'free' ? 35 : 10);
    credits = Math.max(0, Math.min(600, credits));
    let xp = Math.floor(run.score / 25) + 20 + (good && mode !== 'free' ? 25 : 0);
    xp = Math.max(0, Math.min(900, xp));

    let missionCredits = 0, missionXp = 0, unlockLabel = null;
    if (cfg.career && missionOk && mission) {
      const mres = p.completeMission(mission);
      if (mres.first) {
        missionCredits = mres.credits || mission.reward.credits;
        missionXp = mres.xp || mission.reward.xp;
        unlockLabel = mres.unlock;
      }
    }
    p.addCredits(credits, false);
    const xpRes = p.addXp(xp + missionXp, false);
    p.changed();
    this.store.save();

    // ---------- presentation text
    const modeDef = modeById(mode);
    const kicker = cfg.career && mission ? `CAREER ${mission.num} · ${mission.title.toUpperCase()}` : `RUN SUMMARY · ${modeDef.name.toUpperCase()}`;
    let title;
    if (cfg.career) {
      title = missionOk ? (mode === 'score' ? 'TARGET HIT' : 'MISSION COMPLETE') : 'MISSION FAILED';
    } else if (quit) {
      title = 'RUN ENDED';
    } else if (mode === 'score') {
      title = medal ? `${medal.label} RUN` : 'TIME UP';
    } else if (mode === 'time') {
      title = standaloneSuccess ? 'COURSE CLEARED' : 'TIME UP';
    } else if (mode === 'collect') {
      title = standaloneSuccess ? 'COLLECTION COMPLETE' : 'TIME UP';
    } else if (mode === 'trickmaster') {
      title = standaloneSuccess ? 'TRICK MASTER' : (reason === 'timeout' ? 'TIME UP' : 'RUN ENDED');
    } else if (mode === 'survival') {
      title = standaloneSuccess ? 'YOU SURVIVED' : 'RUN ENDED';
    } else {
      title = 'SESSION BANKED';
    }

    let sub = '';
    const req = cfg.required || [];
    const reqCount = req.filter((id) => run.requiredDone.includes(id)).length;
    if (cfg.career && !missionOk) {
      if (mode === 'score') sub = `Target ${fmt(cfg.targetScore)} · you banked ${fmt(run.score)}.${quit ? ' Run ended early.' : ''}`;
      else if (mode === 'collect') sub = `Needed ${cfg.coins} coins · you found ${run.coins}.`;
      else if (mode === 'time') sub = `Cleared ${run.gateIndex} of ${cfg.gates} gates before the clock ran out.`;
      else if (mode === 'trickmaster') sub = `Landed ${reqCount} of ${req.length} called tricks.`;
      else sub = 'Objective not completed. Try again.';
    } else if (quit) {
      sub = `Run ended early. Banked score: ${fmt(run.score)}.`;
    } else {
      switch (mode) {
        case 'score':
          if (cfg.career && cfg.targetScore) sub = `Target ${fmt(cfg.targetScore)} reached with ${fmt(run.score)} points.${medal ? ` ${medal.label} medal pace.` : ''}`;
          else if (medal) sub = `${medal.label} medal — ${fmt(run.score)} points banked with a x${run.bestMult.toFixed(1)} best multiplier.`;
          else sub = `Banked ${fmt(run.score)} points. Reach ${fmt(SCORE_MEDALS[0].score)} for bronze.`;
          break;
        case 'time': sub = `${medal ? medal.label + ' medal' : 'Cleared'} — ${run.gateIndex}/${cfg.gates} gates with ${run.timeLeft.toFixed(1)}s left on the clock.`; break;
        case 'collect': sub = `${medal ? medal.label + ' medal' : 'Collected'} — all ${cfg.coins} coins found with ${run.timeLeft.toFixed(1)}s left.`; break;
        case 'trickmaster': sub = `All ${req.length} called tricks landed in ${run.elapsed.toFixed(1)}s.`; break;
        case 'survival': sub = `Survived ${cfg.time}s of rolling hazards with ${run.bails} hit${run.bails === 1 ? '' : 's'}.`; break;
        case 'free': sub = `Session banked. ${fmt(run.score)} points from ${run.tricks} trick${run.tricks === 1 ? '' : 's'}.`; break;
        default: break;
      }
    }

    const result = {
      kicker, title, sub, success, missionId: cfg.missionId, mode, reason,
      medal: (standaloneSuccess || (cfg.career && missionOk)) ? medal : null,
      score: run.score, tricks: run.tricks, bestCombo: run.bestMult, time: run.elapsed,
      rewards: {
        credits: credits + missionCredits, xp: xp + missionXp, unlock: unlockLabel,
        levelUps: xpRes.levels || [], best: newBest
      }
    };
    run.result = result;

    this.pendingComplete = null;
    this.state.paused = true;
    this.state.screen = 'results';
    this.input.clearAll(); this.input.clearPressed();
    this.ui.setHudVisible(false);
    this.audio.playing = false;
    this.audio.update({ speed: 0, grounded: true, grinding: false, bail: false });
    this.ui.showResults(result);
    this.ui.updateMenu();
  }

  // ============================================================ CAMERA
  cameraName() { return CAM_MODES[this.state.camMode].name; }

  cycleCamera() {
    this.state.camMode = (this.state.camMode + 1) % CAM_MODES.length;
  }

  _snapCamera() {
    this.camSnap = true;
    this._updateCamera(0);
    this.camSnap = false;
  }

  _updateCamera(dt) {
    const cam = this.camera;
    let px, py, pz, lx, ly, lz, kPos, kLook;

    if (this.state.inRun && this.state.screen === 'results') {
      // Freeze behind the results card.
      cam.position.copy(this.camPos);
      cam.lookAt(this.camLook);
      return;
    }

    if (!this.state.inRun) {
      // Slow scenic orbit from the valley side, looking back up at the South
      // Lane Tail switchbacks. Narrow phones use a tighter orbit and a shifted
      // look target, so the rider stays in the free left area beside the panel.
      const narrow = window.innerWidth <= 900;
      const m = this.world.menuCamera(this.elapsed, narrow, this._menuCam || (this._menuCam = {}));
      px = m.px; py = m.py; pz = m.pz;
      lx = m.lx; ly = m.ly; lz = m.lz;
      kPos = this.camSnap ? 1 : 1 - Math.exp(-2.2 * dt);
      kLook = kPos;
    } else {
      const p = this.physics, cfg = CAM_MODES[this.state.camMode];
      const speed = Math.hypot(p.vx, p.vz);
      let targetYaw = p.yaw;
      if (!p.grounded && speed > 1.5) targetYaw = Math.atan2(-p.vx, -p.vz);
      // Shortest-arc yaw smoothing.
      let diff = targetYaw - this.camYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.camYaw += diff * (this.camSnap ? 1 : 1 - Math.exp(-4.5 * dt));
      const fx = -Math.sin(this.camYaw), fz = -Math.cos(this.camYaw);
      const dist = Number(this.settings.cameraDistance) * cfg.dist;
      const height = 2.55 * cfg.height;
      px = p.x - fx * dist;
      pz = p.z - fz * dist;
      const floor = this.world.getHeight(px, pz) + 0.9;
      py = Math.max(p.y + height, floor);
      lx = p.x + fx * 1.3 * cfg.look;
      ly = p.y + 1.2 + (cfg.height - 1) * 0.6;
      lz = p.z + fz * 1.3 * cfg.look;
      kPos = this.camSnap ? 1 : 1 - Math.exp(-7.5 * dt);
      kLook = this.camSnap ? 1 : 1 - Math.exp(-11 * dt);
    }

    this.camPos.x += (px - this.camPos.x) * kPos;
    this.camPos.y += (py - this.camPos.y) * kPos;
    this.camPos.z += (pz - this.camPos.z) * kPos;
    this.camLook.x += (lx - this.camLook.x) * kLook;
    this.camLook.y += (ly - this.camLook.y) * kLook;
    this.camLook.z += (lz - this.camLook.z) * kLook;

    // Keep the follow camera near the course so it never drifts into the peaks.
    if (this.state.inRun && this.state.screen !== 'results') {
      this.camPos.x = clamp(this.camPos.x, BOUNDS.minX - 18, BOUNDS.maxX + 18);
      this.camPos.z = clamp(this.camPos.z, BOUNDS.minZ - 18, BOUNDS.maxZ + 18);
    }

    // Keep the camera out of the floor and above low obstacles.
    const floor = this.world.getHeight(this.camPos.x, this.camPos.z) + 0.7;
    const camY = Math.max(this.camPos.y, floor);

    cam.position.set(this.camPos.x, camY, this.camPos.z);
    if (this.shake > 0.001 && this.state.inRun) {
      const s = this.shake;
      cam.position.x += Math.sin(this.elapsed * 67) * s * 0.45;
      cam.position.y += Math.sin(this.elapsed * 53 + 1.7) * s * 0.35;
      cam.position.z += Math.cos(this.elapsed * 61 + 0.4) * s * 0.35;
      this.shake *= Math.exp(-7.5 * Math.max(dt, 0.001));
    }
    cam.lookAt(this.camLook);
  }

  // ============================================================ HUD OBJECTIVE
  _objective() {
    const run = this.run, cfg = run.cfg, p = this.physics;
    const out = {
      modeTitle: cfg.hudTitle, text: '', progress: 0, timerLabel: 'TIME', timerText: '∞', low: false
    };
    switch (cfg.mode) {
      case 'score': {
        if (cfg.career && cfg.targetScore) {
          out.text = run.score >= cfg.targetScore ? `Target ${fmt(cfg.targetScore)} reached — keep stacking` : `Bank ${fmt(cfg.targetScore)} points in this run`;
          out.progress = clamp(run.score / cfg.targetScore, 0, 1);
        } else {
          const next = SCORE_MEDALS.find((m) => run.score < m.score);
          if (next) { out.text = `Bank ${fmt(next.score)} for ${next.label}`; out.progress = clamp(run.score / next.score, 0, 1); }
          else { out.text = 'Gold secured — push the score higher'; out.progress = 1; }
        }
        out.timerLabel = 'TIME';
        out.timerText = this._clockText(run.timeLeft);
        out.low = run.timeLeft <= 10;
        break;
      }
      case 'time': {
        const nextGate = Math.min(run.gateIndex + 1, cfg.gates);
        out.text = run.gateIndex >= cfg.gates ? 'Course cleared' : `Gate ${nextGate} of ${cfg.gates} — thread the lime ring`;
        out.progress = clamp(run.gateIndex / cfg.gates, 0, 1);
        out.timerLabel = 'TIME';
        out.timerText = this._clockText(run.timeLeft);
        out.low = run.timeLeft <= 10;
        break;
      }
      case 'collect': {
        out.text = `S-K-E-T coins ${run.coins}/${cfg.coins}`;
        out.progress = clamp(run.coins / cfg.coins, 0, 1);
        out.timerLabel = 'TIME';
        out.timerText = this._clockText(run.timeLeft);
        out.low = run.timeLeft <= 15;
        break;
      }
      case 'trickmaster': {
        const remaining = cfg.required.filter((id) => !run.requiredDone.includes(id)).map((id) => TRICK_MASTER_SEQUENCE.find((t) => t.id === id)?.label || id);
        out.text = remaining.length ? `Land: ${remaining.join(' · ')}` : 'All calls landed';
        out.progress = clamp(run.requiredDone.length / Math.max(1, cfg.required.length), 0, 1);
        out.timerLabel = 'ELAPSED';
        out.timerText = this._clockText(run.elapsed, false);
        break;
      }
      case 'survival': {
        out.text = `Dodge the rolling hazards — ${Math.max(0, Math.ceil(run.timeLeft))}s to go`;
        out.progress = clamp(1 - run.timeLeft / cfg.time, 0, 1);
        out.timerLabel = 'SURVIVE';
        out.timerText = this._clockText(run.timeLeft);
        out.low = run.timeLeft <= 10;
        break;
      }
      default:
        out.text = 'Ride anywhere. Land tricks. Find your line.';
        out.progress = 0;
        out.timerLabel = 'TIME';
        out.timerText = '∞';
    }
    return out;
  }

  _clockText(sec, tenths = true) {
    const s = Math.max(0, sec);
    if (s >= 60) {
      const m = Math.floor(s / 60), r = Math.floor(s % 60);
      return `${m}:${String(r).padStart(2, '0')}`;
    }
    if (tenths && s < 10) return s.toFixed(1);
    return String(Math.ceil(s - 1e-6));
  }

  _hudState() {
    const p = this.physics, run = this.run, obj = this._objective();
    const status = p.status;
    let statusClass = '';
    if (status === 'BAILED') statusClass = 'bail';
    else if (status === 'GRINDING' || status === 'BOARDSLIDE') statusClass = 'grind';
    else if (status === 'AIRBORNE' || status === 'POPPING') statusClass = 'air';
    const pending = p.pendingPoints;
    const comboActive = pending > 0 || p.chain > 0 || Boolean(p.grind) || p.manual;
    const balanceVisible = p.manual || Boolean(p.grind);
    return {
      score: run.score, pending, modeTitle: obj.modeTitle, objective: obj.text, progress: obj.progress,
      timerLabel: obj.timerLabel, timerText: obj.timerText, low: obj.low,
      speedKmh: Math.round(Math.abs(p.speed) * 3.6),
      status, statusClass, comboActive, chain: p.chain, mult: p.nextMultiplier,
      comboTimerRatio: pending > 0 || p.grind || p.manual ? 1 : clamp(p.comboWindow / 2.6, 0, 1),
      balanceVisible, balance: p.grind ? p.grind.balance : p.manualBalance,
      balanceLabel: p.grind ? (p.grind.boardslide ? 'BOARDSLIDE BALANCE' : 'GRIND BALANCE') : p.manual ? (p.noseManual ? 'NOSE MANUAL BALANCE' : 'MANUAL BALANCE') : 'BALANCE',
      fps: this.fps
    };
  }

  haptic(ms) {
    if (!this.settings.haptics) return;
    try { navigator.vibrate?.(ms); } catch { /* unsupported */ }
  }

  refreshLook() {
    this.skater.applyLook(getLook(this.save));
  }

  // ============================================================ MAIN LOOP
  _updateIdleSkater(dt) {
    const p = this.physics;
    const s = {
      yaw: p.yaw + Math.sin(this.elapsed * 0.35) * 0.22, speed: 0, grounded: true, airTime: 0, vy: 0,
      steer: 0, pushing: false, pushPhase: 0, manual: false, noseManual: false, grinding: false,
      balance: 0, slideAngle: 0, boardRoll: 0, boardYaw: 0, bailTime: -1, elapsed: this.elapsed
    };
    this.skater.updatePose(dt, s);
    this.skater.root.position.set(p.x, p.y, p.z);
  }

  _loop(now) {
    requestAnimationFrame(this._loop);
    const minFrame = 1000 / (Number(this.settings.fpsCap) || 60) - 1.2;
    const since = now - this.lastFrame;
    if (since < minFrame) return;
    // Measure FPS from the real frame interval before clamping simulation time.
    const trueDt = Math.max(since / 1000, 0.0001);
    const rawDt = clamp(trueDt || 0.016, 0.001, 0.05);
    this.lastFrame = now;
    this.elapsed += rawDt;

    // FPS meter (wall-clock, independent of the 30/60 cap wait).
    this._fpsAccum += trueDt; this._fpsFrames++;
    if (this._fpsAccum >= 0.5) {
      this.fps = this._fpsFrames / this._fpsAccum;
      this._fpsAccum = 0; this._fpsFrames = 0;
      this.ui.updateFps(this.fps);
    }

    // Keyboard Pause toggles back out of the pause screen.
    if (this.state.screen === 'pause') {
      const acts = this.input.consumePressed();
      if (acts.includes('pause')) { this.resumeRun(); return; }
    }

    if (this.state.screen === 'play' && this.run?.active) {
      this._handleInputActions();
    }
    if (this.state.screen === 'play' && this.run?.active) {
      this._stepSim(rawDt);
    }
    if (this.pendingComplete && this.state.screen === 'play') {
      const pc = this.pendingComplete;
      this.pendingComplete = null;
      this.finishRun(pc.reason);
    }
    if (this.state.screen === 'play' && this.run?.active) {
      this._updateRunClock(rawDt);
    }

    // Skater pose and position (pose first; it may reset root rotation on bail).
    if (this.state.inRun && this.run) {
      const vis = this.physics.getVisualState();
      this.skater.updatePose(rawDt, vis);
      this.skater.root.position.set(vis.x, vis.y, vis.z);
    } else {
      this._updateIdleSkater(rawDt);
    }
    this.dust.update(rawDt);

    this.world.update(rawDt, this.elapsed, this.camera);
    // Re-bake the GI probe while the time of day or weather is blending.
    if (this.world.envBlending && this.elapsed - this._lastEnvRefresh > 0.6) this._refreshEnvironment();

    // Audio follows the live skater state.
    this.audio.playing = this.state.screen === 'play' && Boolean(this.run?.active);
    if (this.audio.playing) {
      const p = this.physics;
      this.audio.update({ speed: p.speed, grounded: p.grounded, grinding: Boolean(p.grind), bail: p.bailTime >= 0, pushing: p.pushing, brake: this.input.held.brake });
    } else {
      this.audio.update({ speed: 0, grounded: true, grinding: false, bail: false });
    }

    this._updateCamera(rawDt);

    if (this.state.screen === 'play' && this.run) this.ui.updateHud(this._hudState());
    if (this.ui.lockerPreview?.active) this.ui.lockerPreview.render(rawDt);

    // Planar reflections: render the puddle mirrors before the main frame.
    this.world.renderPlanarReflections(this.renderer, this.camera);
    if (this.fogPass) { this.fogPass.source = this.world.getFogParams(); this.fogPass.camera = this.camera; }
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    // Clear stale texture bindings (depth textures) so they don't leak into the next frame.
    if (this.renderer.state && typeof this.renderer.state.reset === 'function') this.renderer.state.reset();
  }
}
