import { SAVE_KEY, SAVE_VERSION, defaultSave, defaultSettings, emptyUnlocked, LOCKER, CHALLENGE_TEMPLATES, WEEKLY_CHALLENGE, dayKey, weekKey, levelFromXp, hashString } from './data.js';

const clamp = (v, lo, hi, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

/** Picks three daily challenges and their targets from the date alone. */
export function pickDailySelection(key) {
  const seed = hashString(key);
  const pool = [...CHALLENGE_TEMPLATES];
  let state = seed || 1;
  for (let i = pool.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 3).map((t, i) => ({
    templateId: t.id,
    target: t.targets[(seed >>> (i * 5 + 3)) % t.targets.length]
  }));
}

/** Merges untrusted JSON into a safe, fully-populated save object. */
export function validateSave(raw) {
  const base = defaultSave();
  if (!raw || typeof raw !== 'object') return base;
  const s = base;

  if (raw.profile && typeof raw.profile === 'object') {
    s.profile.xp = clamp(raw.profile.xp, 0, 1e9, 0);
    s.profile.credits = clamp(raw.profile.credits, 0, 1e9, 100);
  }
  if (raw.stats && typeof raw.stats === 'object') {
    for (const key of Object.keys(s.stats)) {
      const fallback = s.stats[key];
      s.stats[key] = clamp(raw.stats[key], 0, 1e9, fallback);
    }
    s.stats.bestCombo = Math.max(1, s.stats.bestCombo);
  }
  if (raw.records && typeof raw.records === 'object') {
    const r = raw.records;
    s.records.score = clamp(r.score, 0, 1e9, 0);
    s.records.timeLeft = clamp(r.timeLeft, 0, 600, 0);
    s.records.timeMedal = ['', 'bronze', 'silver', 'gold'].includes(r.timeMedal) ? r.timeMedal : '';
    s.records.collectBestLeft = clamp(r.collectBestLeft, 0, 600, 0);
    s.records.collectMedals = ['', 'bronze', 'silver', 'gold'].includes(r.collectMedals) ? r.collectMedals : '';
    s.records.trickMasterBest = clamp(r.trickMasterBest, 0, 1e9, 0);
    s.records.survivalBails = r.survivalBails === null || r.survivalBails === undefined ? null : clamp(r.survivalBails, 0, 999, 0);
    s.records.freeScore = clamp(r.freeScore, 0, 1e9, 0);
  }
  if (raw.career && Array.isArray(raw.career.completed)) {
    s.career.completed = [...new Set(raw.career.completed.filter((x) => typeof x === 'string'))];
  }

  const unlocked = emptyUnlocked();
  for (const [cat, cfg] of Object.entries(LOCKER)) {
    const ids = new Set(unlocked[cat]);
    const stored = raw.unlocked && Array.isArray(raw.unlocked[cat]) ? raw.unlocked[cat] : [];
    for (const id of stored) if (cfg.items.some((it) => it.id === id)) ids.add(id);
    // Level-based unlocks are always re-evaluated from XP.
    for (const it of cfg.items) {
      if (it.unlock && it.unlock.level && levelFromXp(s.profile.xp) >= it.unlock.level) ids.add(it.id);
    }
    // Career completion also re-applies its free reward unlock.
    for (const it of cfg.items) {
      if (it.unlock && it.unlock.career && s.career.completed.includes(it.unlock.career)) ids.add(it.id);
    }
    unlocked[cat] = [...ids];
  }
  s.unlocked = unlocked;

  if (raw.equipped && typeof raw.equipped === 'object') {
    for (const [cat, cfg] of Object.entries(LOCKER)) {
      const id = raw.equipped[cat];
      if (typeof id === 'string' && unlocked[cat].includes(id)) s.equipped[cat] = id;
    }
  }

  const settings = defaultSettings();
  const rs = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  settings.quality = ['low', 'medium', 'high'].includes(rs.quality) ? rs.quality : settings.quality;
  settings.fpsCap = [30, 60].includes(Number(rs.fpsCap)) ? Number(rs.fpsCap) : settings.fpsCap;
  settings.timeOfDay = ['dawn', 'day', 'dusk', 'night'].includes(rs.timeOfDay) ? rs.timeOfDay : settings.timeOfDay;
  settings.weather = ['clear', 'rain'].includes(rs.weather) ? rs.weather : settings.weather;
  settings.cameraDistance = clamp(rs.cameraDistance, 3.8, 10, settings.cameraDistance);
  settings.cameraFov = clamp(rs.cameraFov, 48, 80, settings.cameraFov);
  settings.sensitivity = clamp(rs.sensitivity, 0.5, 2, settings.sensitivity);
  settings.leftHanded = Boolean(rs.leftHanded);
  settings.haptics = rs.haptics === undefined ? true : Boolean(rs.haptics);
  settings.music = clamp(rs.music, 0, 1, settings.music);
  settings.sfx = clamp(rs.sfx, 0, 1, settings.sfx);
  settings.ambience = clamp(rs.ambience, 0, 1, settings.ambience);
  settings.tutorialSeen = Boolean(rs.tutorialSeen);
  s.settings = settings;

  if (raw.challenges && typeof raw.challenges === 'object') {
    const rc = raw.challenges;
    s.challenges.dayKey = typeof rc.dayKey === 'string' ? rc.dayKey : '';
    s.challenges.weekKey = typeof rc.weekKey === 'string' ? rc.weekKey : '';
    s.challenges.daily = {
      progress: sanitizeProgress(rc.daily?.progress),
      claimed: Array.isArray(rc.daily?.claimed) ? [...new Set(rc.daily.claimed.filter((x) => typeof x === 'string'))] : []
    };
    s.challenges.weekly = {
      progress: sanitizeProgress(rc.weekly?.progress),
      claimed: Boolean(rc.weekly?.claimed)
    };
  }

  if (raw.achievements && typeof raw.achievements === 'object') {
    for (const [id, value] of Object.entries(raw.achievements)) {
      if (value && typeof value === 'object' && Number.isFinite(Number(value.at))) s.achievements[id] = { at: Number(value.at) };
    }
  }
  return s;
}

function sanitizeProgress(obj) {
  const out = {};
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      if (typeof k === 'string' && k.length < 32) out[k] = clamp(v, 0, 1e9, 0);
    }
  }
  return out;
}

export class SaveStore {
  constructor() {
    this.available = true;
    this.data = defaultSave();
    this.load();
  }

  load() {
    try {
      const raw = window.localStorage.getItem(SAVE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      this.data = validateSave(parsed);
    } catch (err) {
      console.warn('[STREETLINE] Save data could not be read. Starting with a clean profile.', err);
      this.data = defaultSave();
    }
  }

  save() {
    this.data.version = SAVE_VERSION;
    try {
      window.localStorage.setItem(SAVE_KEY, JSON.stringify(this.data));
      this.available = true;
    } catch (err) {
      this.available = false;
      console.warn('[STREETLINE] Local storage unavailable. Progress lasts for this session only.', err);
    }
  }

  reset() {
    this.data = defaultSave();
    this.data.challenges.dayKey = dayKey();
    this.data.challenges.weekKey = weekKey();
    this.save();
  }
}

export { WEEKLY_CHALLENGE };
