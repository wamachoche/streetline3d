// STREETLINE 3D — fully synthesised audio. No sample files are downloaded:
// wheel roll, grind, ambience and a small generative lo-fi soundtrack are built
// from noise buffers and oscillators with the Web Audio API.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class AudioEngine {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.ready = false;
    this.playing = false;
    this.musicTimer = null;
    this.musicStep = 0;
    this.nextNoteTime = 0;
    this.buffers = {};
    this.nodes = {};
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this._buildGraph();
      this.ready = true;
    } catch (err) {
      console.warn('[STREETLINE] Audio unavailable:', err);
      this.ctx = null;
      this.ready = false;
    }
  }

  unlock() {
    this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    this._startLoops();
  }

  setVolumes(settings = this.settings) {
    this.settings = settings;
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.nodes.musicBus.gain.setTargetAtTime(settings.music * 0.62, t, 0.05);
    this.nodes.sfxBus.gain.setTargetAtTime(settings.sfx, t, 0.05);
    this.nodes.ambBus.gain.setTargetAtTime(settings.ambience, t, 0.05);
  }

  _buildGraph() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.85;
    // Soft limiter so stacked effects never clip harshly.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10; comp.knee.value = 18; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.18;
    this.master.connect(comp);
    comp.connect(ctx.destination);

    const bus = (v) => { const g = ctx.createGain(); g.gain.value = v; g.connect(this.master); return g; };
    this.nodes.musicBus = bus(this.settings.music * 0.62);
    this.nodes.sfxBus = bus(this.settings.sfx);
    this.nodes.ambBus = bus(this.settings.ambience);

    // Two seconds of white noise shared by all noise-based voices.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = white * 0.65 + last * 3.0; // bright noise with a little body
    }
    this.buffers.noise = buf;
  }

  _loopNoise(filterType, freq, q, gain) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.buffers.noise; src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType; filter.frequency.value = freq; filter.Q.value = q;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(filter); filter.connect(g); g.connect(this.nodes.sfxBus);
    src.start();
    return { src, filter, gain: g };
  }

  _startLoops() {
    if (!this.ready || this.nodes.started) return;
    this.nodes.started = true;
    const ctx = this.ctx;
    this.roll = this._loopNoise('bandpass', 520, 0.7, 0);
    this.grind = this._loopNoise('highpass', 1700, 0.9, 0);
    this.grindTone = ctx.createOscillator(); this.grindTone.type = 'sawtooth'; this.grindTone.frequency.value = 138;
    this.grindToneGain = ctx.createGain(); this.grindToneGain.gain.value = 0;
    this.grindTone.connect(this.grindToneGain); this.grindToneGain.connect(this.nodes.sfxBus); this.grindTone.start();

    // City ambience: low rumble + slow wind layer, on the ambience bus.
    const amb = (type, freq, q, gain) => {
      const src = ctx.createBufferSource(); src.buffer = this.buffers.noise; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = gain;
      src.connect(f); f.connect(g); g.connect(this.nodes.ambBus); src.start();
      return { src, filter: f, gain: g };
    };
    this.ambRumble = amb('lowpass', 340, 0.5, 0.2);
    this.ambWind = amb('bandpass', 720, 0.6, 0.04);

    this.nextNoteTime = ctx.currentTime + 0.1;
    this.musicTimer = window.setInterval(() => this._scheduleMusic(), 55);
  }

  // ------------------------------------------------------------ per-frame update
  update(s = {}) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    if (!this.nodes.started) return;
    const moving = this.playing && s.grounded && !s.grinding && !s.bail;
    const speed = Math.abs(s.speed || 0);
    let rollLevel = moving ? clamp(speed / 13, 0, 1) * 0.16 : 0;
    if (s.pushing && moving) rollLevel += 0.035;
    if (s.brake && moving) rollLevel += 0.05;
    this.roll.gain.gain.setTargetAtTime(rollLevel, t, 0.07);
    this.roll.filter.frequency.setTargetAtTime(380 + clamp(speed / 13, 0, 1) * 520, t, 0.1);

    const grinding = this.playing && s.grinding && !s.bail;
    this.grind.gain.gain.setTargetAtTime(grinding ? 0.19 + clamp(speed / 13, 0, 1) * 0.06 : 0, t, 0.05);
    this.grindToneGain.gain.setTargetAtTime(grinding ? 0.035 : 0, t, 0.05);
    this.grind.filter.frequency.setTargetAtTime(1500 + clamp(speed / 13, 0, 1) * 1600, t, 0.1);
    if (grinding) this.grindTone.frequency.setTargetAtTime(128 + Math.sin(t * 31) * 8 + speed * 3.2, t, 0.03);

    // Wind rises with speed, even in the air.
    const wind = this.playing ? clamp(speed / 18, 0, 1) * 0.1 + (s.grounded ? 0 : 0.035) : 0;
    this.ambWind.gain.gain.setTargetAtTime(0.04 + wind, t, 0.15);
  }

  // ------------------------------------------------------------ one-shots
  _env(gainNode, when, attack, decay, peak) {
    const g = gainNode.gain;
    g.cancelScheduledValues(when);
    g.setValueAtTime(0.0001, when);
    g.exponentialRampToValueAtTime(Math.max(0.0002, peak), when + attack);
    g.exponentialRampToValueAtTime(0.0001, when + attack + decay);
  }

  _tone(type, f0, f1, dur, gain, when = 0, bus = 'sfxBus') {
    if (!this.ready) return;
    const ctx = this.ctx; const t = ctx.currentTime + when;
    const osc = ctx.createOscillator(); osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    osc.connect(g); g.connect(this.nodes[bus]);
    this._env(g, t, 0.008, dur, gain);
    osc.start(t); osc.stop(t + dur + 0.05);
  }

  _noise(dur, gain, filterType, f0, f1, when = 0, q = 0.8) {
    if (!this.ready) return;
    const ctx = this.ctx; const t = ctx.currentTime + when;
    const src = ctx.createBufferSource(); src.buffer = this.buffers.noise;
    const f = ctx.createBiquadFilter(); f.type = filterType; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    src.connect(f); f.connect(g); g.connect(this.nodes.sfxBus);
    this._env(g, t, 0.006, dur, gain);
    src.start(t, Math.random() * 1.2); src.stop(t + dur + 0.05);
  }

  click() { this._tone('triangle', 720, 430, 0.055, 0.11); }
  select() { this._tone('triangle', 540, 760, 0.07, 0.09); }
  error() { this._tone('square', 170, 120, 0.12, 0.055); }
  ollie() {
    this._noise(0.09, 0.2, 'highpass', 900, 1700, 0, 0.7);
    this._tone('sine', 165, 72, 0.09, 0.28);
  }
  land(impact = 5) {
    const v = clamp(impact / 15, 0.25, 1);
    this._tone('sine', 125, 44, 0.16, 0.38 * v + 0.12);
    this._noise(0.12, 0.25 * v + 0.08, 'lowpass', 1300, 260, 0, 0.6);
    this._tone('triangle', 620, 310, 0.035, 0.07);
  }
  trick() { this._noise(0.14, 0.09, 'bandpass', 1800, 700, 0, 1.4); }
  bank() { this._tone('sine', 880, 1320, 0.12, 0.11, 0, 'sfxBus'); }
  coin() {
    this._tone('triangle', 988, 988, 0.11, 0.17, 0);
    this._tone('triangle', 1319, 1319, 0.17, 0.15, 0.065);
    this._tone('sine', 1976, 1976, 0.14, 0.06, 0.065);
  }
  gate() {
    this._tone('triangle', 1047, 1047, 0.13, 0.14, 0);
    this._tone('triangle', 1568, 1568, 0.2, 0.12, 0.07);
  }
  grindStart() {
    this._tone('triangle', 1520, 1310, 0.075, 0.16);
    this._tone('square', 320, 240, 0.05, 0.05);
  }
  bail() {
    this._noise(0.34, 0.4, 'lowpass', 900, 180, 0, 0.6);
    this._tone('sine', 96, 38, 0.28, 0.42);
    this._tone('sawtooth', 210, 90, 0.18, 0.07, 0.02);
  }
  levelUp() {
    [523, 659, 784, 1047].forEach((f, i) => this._tone('triangle', f, f, 0.22, 0.11, i * 0.085));
  }
  achievement() {
    [784, 988, 1175, 1568].forEach((f, i) => this._tone('sine', f, f, 0.3, 0.09, i * 0.075));
  }

  // ------------------------------------------------------------ music
  _scheduleMusic() {
    if (!this.ready) return;
    const ctx = this.ctx;
    if (ctx.state !== 'running') { this.nextNoteTime = ctx.currentTime + 0.1; return; }
    const stepDur = 60 / 84 / 4; // 84 BPM, sixteenth notes
    while (this.nextNoteTime < ctx.currentTime + 0.16) {
      this._musicStep(this.musicStep, this.nextNoteTime);
      this.musicStep++;
      this.nextNoteTime += stepDur;
    }
  }

  _musicStep(step, when) {
    const ctx = this.ctx;
    const bus = this.nodes.musicBus;
    const bar = Math.floor(step / 16) % 4;
    const s = step % 16;

    // Drums: soft boom-bap.
    if (s === 0 || s === 8 || s === 10) {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(120, when); o.frequency.exponentialRampToValueAtTime(44, when + 0.16);
      const g = ctx.createGain(); o.connect(g); g.connect(bus);
      this._env(g, when, 0.005, 0.2, s === 0 ? 0.28 : 0.19);
      o.start(when); o.stop(when + 0.3);
    }
    if (s === 4 || s === 12) {
      const src = ctx.createBufferSource(); src.buffer = this.buffers.noise;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1650; f.Q.value = 0.8;
      const g = ctx.createGain(); src.connect(f); f.connect(g); g.connect(bus);
      this._env(g, when, 0.003, 0.11, 0.075);
      src.start(when, 0.3 + (s === 12 ? 0.4 : 0)); src.stop(when + 0.18);
    }
    if (s % 2 === 1) {
      const src = ctx.createBufferSource(); src.buffer = this.buffers.noise;
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7200;
      const g = ctx.createGain(); src.connect(f); f.connect(g); g.connect(bus);
      this._env(g, when, 0.002, 0.035, 0.022 + (s % 4 === 3 ? 0.012 : 0));
      src.start(when, Math.random() * 0.5); src.stop(when + 0.08);
    }

    // Bass line and keys, chord per bar: Am7, Fmaj7, Cmaj7, G6.
    const roots = [55.0, 43.65, 65.41, 49.0];
    const chords = [
      [220.0, 261.63, 329.63, 392.0],
      [174.61, 220.0, 261.63, 329.63],
      [130.81, 164.81, 196.0, 246.94],
      [196.0, 246.94, 293.66, 329.63]
    ];
    const root = roots[bar];
    const bassSteps = [0, 2, 3, 6, 8, 10, 11, 14];
    if (bassSteps.includes(s)) {
      const octave = (s === 6 || s === 14) ? 1.5 : 1;
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.value = root * octave;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260; f.Q.value = 0.6;
      const g = ctx.createGain(); o.connect(f); f.connect(g); g.connect(bus);
      this._env(g, when, 0.012, 0.2, 0.24);
      o.start(when); o.stop(when + 0.3);
    }
    if (s === 0 || s === 7) {
      const chord = chords[bar];
      chord.forEach((freq, i) => {
        const o = ctx.createOscillator(); o.type = i === 0 ? 'triangle' : 'sine';
        o.frequency.value = freq * (i === 0 ? 1 : 1.002);
        const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1100; f.Q.value = 0.5;
        const g = ctx.createGain(); o.connect(f); f.connect(g); g.connect(bus);
        const amp = s === 0 ? 0.038 : 0.024;
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(amp, when + 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, when + (s === 0 ? 1.0 : 0.65));
        o.start(when); o.stop(when + 1.1);
      });
    }
  }

  stopMusic() {
    if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
  }
}
