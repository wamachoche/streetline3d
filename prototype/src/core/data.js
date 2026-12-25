// STREETLINE 3D — game definitions shared by the world, rules, and UI.

export const SAVE_KEY = 'streetline3d.prototype.save.v1';
export const SAVE_VERSION = 1;
export const XP_PER_LEVEL = 500;

export const TRICK_MASTER_SEQUENCE = [
  { id: 'kickflip', label: 'Kickflip' },
  { id: 'heelflip', label: 'Heelflip' },
  { id: 'shoveit', label: 'Pop Shove-It' },
  { id: 'grind', label: '50-50 Grind' },
  { id: 'spin360', label: '360 Spin' }
];

export const MODES = [
  {
    id: 'score', name: 'Score Attack', icon: '01 / 90 SEC', accent: '#d8ff3e',
    tagline: 'Bank the biggest combo before the buzzer.',
    description: 'Land tricks and chain clean landings to raise your multiplier. Time ends at zero. Medals at 1,800 / 4,000 / 7,500.',
    time: 90, tags: ['90 sec', 'Combos', 'Medals'], objective: 'Score 1,800+ for a medal'
  },
  {
    id: 'time', name: 'Time Attack', icon: '02 / 7 GATES', accent: '#6fe4ff',
    tagline: 'Hit every gate before the countdown dies.',
    description: 'Sprint the plaza gate by gate. Each gate adds 3 seconds. Remaining time decides your medal.',
    time: 55, gates: 7, tags: ['Course', 'Countdown', 'Medals'], objective: 'Hit every gate before time runs out'
  },
  {
    id: 'collect', name: 'Coin Rush', icon: '03 / 12 COINS', accent: '#ffd166',
    tagline: 'Chase down every hidden S-K-E-T coin.',
    description: 'Twelve coins hide on ramps, rails and corners of Harbor Plaza. Collect them all before the timer hits zero.',
    time: 120, coins: 12, tags: ['Explore', '120 sec', 'Medals'], objective: 'Collect all 12 coins'
  },
  {
    id: 'trickmaster', name: 'Trick Master', icon: '04 / 5 CALLS', accent: '#ff9b6f',
    tagline: 'Land every called trick. No time limit.',
    description: 'Kickflip, Heelflip, Pop Shove-It, 50-50 Grind and a 360 Spin. For the 360, carry speed into the center launch ramp or the half-pipe and hold SPIN off the lip. No time limit.',
    time: 0, tags: ['Call list', 'No timer'], objective: 'Land every called trick'
  },
  {
    id: 'survival', name: 'Hazard Run', icon: '05 / 45 SEC', accent: '#ff4d5e',
    tagline: 'Dodge rolling hazards. Stay upright. Survive.',
    description: 'Hazards sweep across the plaza. Every hit costs 4 seconds and your combo. Stay alive until the clock runs out.',
    time: 45, tags: ['Survive', 'Dodge', 'Arcade'], objective: 'Survive 45 seconds without getting wrecked'
  },
  {
    id: 'free', name: 'Free Skate', icon: '06 / OPEN', accent: '#ffffff',
    tagline: 'No clock. No rules. Just ride.',
    description: 'Explore Harbor Plaza, practise combinations, hunt coins and end the session whenever you want from the pause menu.',
    time: 0, tags: ['Open', 'Practice'], objective: 'Ride anywhere. Land tricks. Find your line.'
  }
];

export const SCORE_MEDALS = [
  { key: 'bronze', label: 'BRONZE', score: 1800, icon: '●' },
  { key: 'silver', label: 'SILVER', score: 4000, icon: '◆' },
  { key: 'gold', label: 'GOLD', score: 7500, icon: '★' }
];
export const TIME_GOLD_LEFT = 28;
export const TIME_SILVER_LEFT = 16;
export const COLLECT_GOLD_LEFT = 55;
export const COLLECT_SILVER_LEFT = 30;

export const CAREER_MISSIONS = [
  {
    id: 'm1', num: '01', title: 'First Push', mode: 'score', time: 60, targetScore: 800,
    desc: 'Bank 800 points in one 60-second session. Chain two tricks in a combo to get there faster.',
    reward: { credits: 150, xp: 100 }, unlock: { cat: 'deck', id: 'neon', label: 'Neon Drip deck' }
  },
  {
    id: 'm2', num: '02', title: 'Coin Runner', mode: 'collect', time: 100, coins: 8,
    desc: 'Collect 8 S-K-E-T coins in 100 seconds. Follow the line past the launch ramp and the ledges.',
    reward: { credits: 200, xp: 150 }, unlock: { cat: 'hoodie', id: 'mint', label: 'Mint hoodie' }
  },
  {
    id: 'm3', num: '03', title: 'Beat the Clock', mode: 'time', time: 55, gates: 7, requireFinish: true,
    desc: 'Finish the seven-gate Time Attack course before the countdown ends. Any medal counts.',
    reward: { credits: 250, xp: 200 }, unlock: { cat: 'wheels', id: 'blaze', label: 'Blaze wheels' }
  },
  {
    id: 'm4', num: '04', title: 'Trick Caller', mode: 'trickmaster', time: 0,
    desc: 'Land all five called tricks: Kickflip, Heelflip, Pop Shove-It, 50-50 Grind and a 360 Spin.',
    reward: { credits: 350, xp: 300 }, unlock: { cat: 'deck', id: 'chrome', label: 'Chrome Grid deck' }
  },
  {
    id: 'm5', num: '05', title: 'Local Contender', mode: 'score', time: 90, targetScore: 3000,
    desc: 'Bank 3,000 points in 90 seconds. Save the kicker for a multi-trick combo and keep the chain alive.',
    reward: { credits: 450, xp: 400 }, unlock: { cat: 'hoodie', id: 'coral', label: 'Coral hoodie' }
  },
  {
    id: 'm6', num: '06', title: 'Harbor Legend', mode: 'score', time: 90, targetScore: 6000,
    desc: 'Bank 6,000 points in 90 seconds. Link grinds, manuals and big air into long multipliers.',
    reward: { credits: 800, xp: 700 }, unlock: { cat: 'sticker', id: 'flame', label: 'Flame sticker' }
  }
];

export const CHALLENGE_TEMPLATES = [
  { id: 'tricks', name: 'Trick Session', metric: 'tricks', text: 'Land {target} tricks today.', targets: [12, 16, 20], reward: 100 },
  { id: 'score', name: 'Point Chaser', metric: 'score', text: 'Bank {target} points today.', targets: [2000, 3000, 4000], reward: 140 },
  { id: 'coins', name: 'Coin Run', metric: 'coins', text: 'Collect {target} coins today.', targets: [8, 12, 16], reward: 110 },
  { id: 'distance', name: 'Street Miles', metric: 'distance', text: 'Ride {target} m today.', targets: [500, 750, 1000], reward: 120 },
  { id: 'runs', name: 'Session Starter', metric: 'runs', text: 'Complete {target} runs today.', targets: [2, 3, 4], reward: 140 },
  { id: 'grind', name: 'On Rails', metric: 'grindSeconds', text: 'Spend {target} seconds grinding today.', targets: [6, 10, 15], reward: 130 }
];

export const WEEKLY_CHALLENGE = {
  id: 'week-runs', name: 'Weekly Grind', metric: 'runs', target: 10, reward: 500,
  text: 'Complete 10 runs this week.'
};

export const LOCKER = {
  deck: {
    label: 'Deck', field: 'deck', shape: 'square',
    items: [
      { id: 'grip', name: 'Street Grip', swatch: '#20242a' },
      { id: 'sunset', name: 'Sunset Fade', swatch: 'linear-gradient(135deg,#ff7a4d,#ffd166,#7b4dff)', unlock: { credits: 180 } },
      { id: 'neon', name: 'Neon Drip', swatch: 'linear-gradient(135deg,#0e131b,#d8ff3e)', unlock: { credits: 220, career: 'm1' } },
      { id: 'chrome', name: 'Chrome Grid', swatch: 'linear-gradient(135deg,#d9e4ef,#5e6c7a)', unlock: { credits: 280, career: 'm4' } },
      { id: 'camo', name: 'Night Camo', swatch: '#27352f', unlock: { level: 3 } },
      { id: 'stripe', name: 'Harbor Stripe', swatch: 'linear-gradient(135deg,#f4efe3,#ff6a3d 55%,#0a0d12 56%)', unlock: { credits: 160 } }
    ]
  },
  hoodie: {
    label: 'Hoodie', field: 'hoodie', shape: 'circle',
    items: [
      { id: 'charcoal', name: 'Charcoal', swatch: '#2c313a' },
      { id: 'slate', name: 'Slate Blue', swatch: '#4c5e72', unlock: { credits: 80 } },
      { id: 'mint', name: 'Mint', swatch: '#84d6b4', unlock: { credits: 120, career: 'm2' } },
      { id: 'coral', name: 'Coral', swatch: '#ff6a4d', unlock: { credits: 160, career: 'm5' } },
      { id: 'sand', name: 'Desert Sand', swatch: '#c7ab7b', unlock: { credits: 120 } },
      { id: 'midnight', name: 'Midnight', swatch: '#213f8e', unlock: { level: 2 } }
    ]
  },
  pants: {
    label: 'Pants', field: 'pants', shape: 'circle',
    items: [
      { id: 'black', name: 'Black Denim', swatch: '#1b1e24' },
      { id: 'olive', name: 'Olive Cargo', swatch: '#4e563f', unlock: { credits: 70 } },
      { id: 'khaki', name: 'Khaki', swatch: '#a8926c', unlock: { credits: 70 } },
      { id: 'indigo', name: 'Indigo', swatch: '#31466f', unlock: { credits: 90 } }
    ]
  },
  skin: {
    label: 'Skin', field: 'skin', shape: 'circle',
    items: [
      { id: 'tan', name: 'Warm Tan', swatch: '#c98f65' },
      { id: 'light', name: 'Light', swatch: '#e8b996', unlock: { credits: 50 } },
      { id: 'brown', name: 'Deep Brown', swatch: '#8a5a3c', unlock: { credits: 50 } },
      { id: 'dark', name: 'Espresso', swatch: '#5c3b28', unlock: { credits: 50 } }
    ]
  },
  hat: {
    label: 'Hat', field: 'hat', shape: 'circle',
    items: [
      { id: 'none', name: 'No Hat', swatch: 'transparent' },
      { id: 'cap-black', name: 'Black Cap', swatch: '#191c22', unlock: { credits: 60 } },
      { id: 'cap-lime', name: 'Lime Cap', swatch: '#d8ff3e', unlock: { credits: 90 } },
      { id: 'cap-orange', name: 'Orange Cap', swatch: '#ff6a3d', unlock: { credits: 90 } },
      { id: 'beanie-ink', name: 'Ink Beanie', swatch: '#384656', unlock: { level: 4 } }
    ]
  },
  wheels: {
    label: 'Wheels', field: 'wheels', shape: 'circle',
    items: [
      { id: 'white', name: 'Bone White', swatch: '#e9e2d2' },
      { id: 'blaze', name: 'Blaze Orange', swatch: '#ff8a3d', unlock: { credits: 100, career: 'm3' } },
      { id: 'cyan', name: 'Acid Cyan', swatch: '#5ee4ff', unlock: { credits: 80 } },
      { id: 'ink', name: 'Ink Black', swatch: '#1c1f25', unlock: { credits: 60 } },
      { id: 'gold', name: 'Gold Rush', swatch: '#ffd166', unlock: { level: 5 } }
    ]
  },
  sticker: {
    label: 'Sticker', field: 'sticker', shape: 'square',
    items: [
      { id: 'none', name: 'Clean', swatch: 'transparent' },
      { id: 'bolt', name: 'Bolt', swatch: 'linear-gradient(135deg,#6fe4ff,#0e131b)' },
      { id: 'star', name: 'Star', swatch: 'linear-gradient(135deg,#ffd166,#0e131b)', unlock: { credits: 60 } },
      { id: 'wave', name: 'Wave', swatch: 'linear-gradient(135deg,#6fe4ff,#213f8e)', unlock: { credits: 60 } },
      { id: 'flame', name: 'Flame', swatch: 'linear-gradient(135deg,#ff6a3d,#ffd166)', unlock: { credits: 200, career: 'm6' } }
    ]
  }
};

export const ACHIEVEMENTS = [
  { id: 'first_trick', icon: '01', name: 'First Roll', desc: 'Bank your first trick.', reward: 50, check: (s) => s.stats.tricks >= 1 },
  { id: 'combo_architect', icon: '02', name: 'Combo Architect', desc: 'Reach a x5.0 multiplier.', reward: 80, check: (s) => s.stats.bestCombo >= 5 },
  { id: 'steel_feeder', icon: '03', name: 'Steel Feeder', desc: 'Hold a single grind for 3 seconds.', reward: 80, check: (s) => s.stats.bestGrind >= 3 },
  { id: 'airborne', icon: '04', name: 'Airborne', desc: 'Get 1.5 seconds of air in one jump.', reward: 80, check: (s) => s.stats.bestAir >= 1.5 },
  { id: 'coin_hunter', icon: '05', name: 'Coin Hunter', desc: 'Collect 30 coins in total.', reward: 60, check: (s) => s.stats.totalCoins >= 30 },
  { id: 'regular', icon: '06', name: 'Harbor Regular', desc: 'Complete 10 runs.', reward: 100, check: (s) => s.stats.runs >= 10 },
  { id: 'sponsored', icon: '07', name: 'Sponsored', desc: 'Reach rider level 4.', reward: 150, check: (s) => levelFromXp(s.profile.xp) >= 4 },
  { id: 'trick_master', icon: '08', name: 'Trick Caller', desc: 'Complete Trick Master mode.', reward: 150, check: (s) => s.stats.trickMaster >= 1 },
  { id: 'survivor', icon: '09', name: 'Hazard Proof', desc: 'Finish Hazard Run mode.', reward: 120, check: (s) => s.stats.survival >= 1 },
  { id: 'career_all', icon: '10', name: 'Harbor Legend', desc: 'Complete all six career missions.', reward: 300, check: (s) => s.career.completed.length >= CAREER_MISSIONS.length }
];

export function levelFromXp(xp) {
  return Math.floor(Math.max(0, xp) / XP_PER_LEVEL) + 1;
}

export function levelProgress(xp) {
  return (Math.max(0, xp) % XP_PER_LEVEL) / XP_PER_LEVEL;
}

export function emptyUnlocked() {
  const out = {};
  for (const [cat, cfg] of Object.entries(LOCKER)) {
    out[cat] = cfg.items.filter((it) => !it.unlock).map((it) => it.id);
  }
  return out;
}

export function defaultSettings() {
  return {
    quality: 'medium', fpsCap: 60, timeOfDay: 'dusk', weather: 'clear',
    cameraDistance: 6.4, cameraFov: 62, sensitivity: 1,
    leftHanded: false, haptics: true,
    music: 0.35, sfx: 0.8, ambience: 0.5, tutorialSeen: false
  };
}

export function defaultSave() {
  return {
    version: SAVE_VERSION,
    profile: { xp: 0, credits: 100 },
    stats: {
      tricks: 0, totalCoins: 0, runs: 0, bestCombo: 1, bestAir: 0, bestGrind: 0,
      bestScore: 0, distance: 0, trickMaster: 0, survival: 0
    },
    records: {
      score: 0, timeLeft: 0, timeMedal: '', collectBestLeft: 0, collectMedals: '',
      trickMasterBest: 0, survivalBails: null, freeScore: 0
    },
    career: { completed: [] },
    equipped: { deck: 'grip', hoodie: 'charcoal', pants: 'black', skin: 'tan', hat: 'none', wheels: 'white', sticker: 'bolt' },
    unlocked: emptyUnlocked(),
    settings: defaultSettings(),
    challenges: { dayKey: '', weekKey: '', daily: { progress: {}, claimed: [] }, weekly: { progress: {}, claimed: false } },
    achievements: {}
  };
}

export function getLook(save) {
  const eq = save.equipped || {};
  const find = (cat, id) => LOCKER[cat]?.items.find((it) => it.id === id) || LOCKER[cat]?.items[0];
  const hatMap = {
    'none': null,
    'cap-black': { type: 'cap', color: '#191c22' },
    'cap-lime': { type: 'cap', color: '#d8ff3e' },
    'cap-orange': { type: 'cap', color: '#ff6a3d' },
    'beanie-ink': { type: 'beanie', color: '#384656' }
  };
  return {
    deck: find('deck', eq.deck).id,
    hoodie: find('hoodie', eq.hoodie).swatch,
    pants: find('pants', eq.pants).swatch,
    skin: find('skin', eq.skin).swatch,
    wheels: find('wheels', eq.wheels).swatch,
    sticker: find('sticker', eq.sticker).id,
    hat: hatMap[eq.hat || 'none'] || null
  };
}

export function modeById(id) {
  return MODES.find((m) => m.id === id) || MODES[0];
}

export function missionById(id) {
  return CAREER_MISSIONS.find((m) => m.id === id) || null;
}

/** Deterministic 32-bit hash for selection without Math.random. */
export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function dayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function weekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
