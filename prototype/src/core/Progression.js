import {
  ACHIEVEMENTS, CAREER_MISSIONS, CHALLENGE_TEMPLATES, WEEKLY_CHALLENGE, LOCKER,
  levelFromXp, levelProgress, dayKey, weekKey, XP_PER_LEVEL
} from './data.js';
import { pickDailySelection } from './SaveStore.js';

/** Owns XP, credits, unlocks, daily/weekly challenge state, and achievements. */
export class Progression {
  constructor(store, hooks = {}) {
    this.store = store;
    this.save = store.data;
    this.hooks = hooks;
  }

  get level() { return levelFromXp(this.save.profile.xp); }
  get levelProgress() { return levelProgress(this.save.profile.xp); }
  get credits() { return this.save.profile.credits; }

  notify(html, kind = '') { this.hooks.onToast?.(html, kind); }
  changed() { this.hooks.onChange?.(); }

  // ---------- challenges ----------
  ensureChallenges() {
    const c = this.save.challenges;
    const dk = dayKey();
    const wk = weekKey();
    let dirty = false;
    if (c.dayKey !== dk) {
      c.dayKey = dk;
      c.daily = { progress: {}, claimed: [] };
      dirty = true;
    }
    if (c.weekKey !== wk) {
      c.weekKey = wk;
      c.weekly = { progress: {}, claimed: false };
      dirty = true;
    }
    if (dirty) this.store.save();
  }

  getDailyChallenges() {
    this.ensureChallenges();
    const sel = pickDailySelection(this.save.challenges.dayKey);
    const state = this.save.challenges.daily;
    return sel.map(({ templateId, target }) => {
      const t = CHALLENGE_TEMPLATES.find((x) => x.id === templateId);
      const raw = state.progress[t.metric] || 0;
      return {
        id: t.id, name: t.name, text: t.text.replace('{target}', target), metric: t.metric,
        target, reward: t.reward, progress: Math.min(target, raw), complete: raw >= target,
        claimed: state.claimed.includes(t.id)
      };
    });
  }

  getWeeklyChallenge() {
    this.ensureChallenges();
    const raw = this.save.challenges.weekly.progress[WEEKLY_CHALLENGE.metric] || 0;
    const claimed = this.save.challenges.weekly.claimed;
    return {
      ...WEEKLY_CHALLENGE, progress: Math.min(WEEKLY_CHALLENGE.target, raw),
      complete: raw >= WEEKLY_CHALLENGE.target, claimed
    };
  }

  hasClaimableChallenge() {
    return this.getDailyChallenges().some((c) => c.complete && !c.claimed) ||
      (() => { const w = this.getWeeklyChallenge(); return w.complete && !w.claimed; })();
  }

  claimChallenge(id) {
    this.ensureChallenges();
    if (id === WEEKLY_CHALLENGE.id) {
      const w = this.getWeeklyChallenge();
      if (!w.complete || w.claimed) return false;
      this.save.challenges.weekly.claimed = true;
      this.addCredits(w.reward, false);
      this.addXp(80, false);
      this.notify(`WEEKLY CLAIMED <b>+${w.reward} creds</b> · +80 XP`, 'gold');
    } else {
      const d = this.getDailyChallenges().find((x) => x.id === id);
      if (!d || !d.complete || d.claimed) return false;
      this.save.challenges.daily.claimed.push(id);
      this.addCredits(d.reward, false);
      this.addXp(40, false);
      this.notify(`CHALLENGE CLAIMED <b>+${d.reward} creds</b> · +40 XP`, 'gold');
    }
    this.store.save();
    this.evaluateAchievements();
    this.changed();
    return true;
  }

  // ---------- recording ----------
  record(metric, amount = 1) {
    if (!metric || !(amount > 0)) return;
    this.ensureChallenges();
    const d = this.save.challenges.daily;
    d.progress[metric] = (d.progress[metric] || 0) + amount;
    const w = this.save.challenges.weekly;
    w.progress[metric] = (w.progress[metric] || 0) + amount;
    this.evaluateAchievements();
  }

  // ---------- economy ----------
  addCredits(amount, save = true) {
    const v = Math.max(0, Math.round(Number(amount) || 0));
    if (!v) return 0;
    this.save.profile.credits += v;
    if (save) this.store.save();
    this.changed();
    return v;
  }

  addXp(amount, save = true) {
    const v = Math.max(0, Math.round(Number(amount) || 0));
    if (!v) return { gained: 0, levels: [] };
    const before = this.level;
    this.save.profile.xp += v;
    const after = this.level;
    const levels = [];
    if (after > before) {
      for (let lv = before + 1; lv <= Math.min(after, before + 10); lv++) {
        levels.push(lv);
        const unlocked = this.unlockLevelItems(lv);
        this.notify(`LEVEL UP <b>LV ${lv}</b>${unlocked.length ? ` · Unlocked ${unlocked.join(', ')}` : ''}`, 'gold');
      }
    }
    if (save) this.store.save();
    this.evaluateAchievements();
    this.changed();
    return { gained: v, levels };
  }

  unlockLevelItems(level) {
    const names = [];
    for (const [cat, cfg] of Object.entries(LOCKER)) {
      for (const item of cfg.items) {
        if (item.unlock?.level && item.unlock.level <= level && !this.save.unlocked[cat].includes(item.id)) {
          this.save.unlocked[cat].push(item.id);
          names.push(item.name);
        }
      }
    }
    return names;
  }

  isUnlocked(cat, id) {
    return this.save.unlocked[cat]?.includes(id) || false;
  }

  unlockItem(cat, id) {
    const cfg = LOCKER[cat];
    const item = cfg?.items.find((it) => it.id === id);
    if (!item) return { ok: false, reason: 'missing' };
    if (this.isUnlocked(cat, id)) return { ok: true };
    const unlock = item.unlock || {};
    if (unlock.level) {
      return { ok: false, reason: 'level', text: `Reach rider level ${unlock.level} to unlock ${item.name}.` };
    }
    const cost = unlock.credits || 0;
    if (cost > this.credits) {
      return { ok: false, reason: 'credits', text: `${item.name} costs ${cost} creds. Earn more by riding and completing challenges.` };
    }
    this.save.profile.credits -= cost;
    this.save.unlocked[cat].push(id);
    this.store.save();
    this.changed();
    return { ok: true };
  }

  equip(cat, id) {
    if (!this.isUnlocked(cat, id)) return false;
    this.save.equipped[cat] = id;
    this.store.save();
    this.changed();
    return true;
  }

  getEquippedLabel(cat) {
    const id = this.save.equipped[cat];
    return LOCKER[cat]?.items.find((it) => it.id === id)?.name || '';
  }

  // ---------- career ----------
  isMissionUnlocked(index) {
    if (index === 0) return true;
    return this.save.career.completed.includes(CAREER_MISSIONS[index - 1].id);
  }

  isMissionDone(id) { return this.save.career.completed.includes(id); }

  completeMission(mission) {
    if (this.isMissionDone(mission.id)) return { first: false, credits: 0, xp: 0, unlock: null };
    this.save.career.completed.push(mission.id);
    let unlockedName = null;
    if (mission.unlock) {
      const { cat, id, label } = mission.unlock;
      if (LOCKER[cat] && !this.save.unlocked[cat].includes(id)) {
        this.save.unlocked[cat].push(id);
        unlockedName = label;
      }
    }
    this.addCredits(mission.reward.credits, false);
    this.evaluateAchievements();
    this.store.save();
    this.changed();
    return { first: true, credits: mission.reward.credits, xp: mission.reward.xp, unlock: unlockedName };
  }

  // ---------- achievements ----------
  evaluateAchievements() {
    for (const def of ACHIEVEMENTS) {
      if (this.save.achievements[def.id]) continue;
      let ok = false;
      try { ok = Boolean(def.check(this.save)); } catch { ok = false; }
      if (!ok) continue;
      this.save.achievements[def.id] = { at: Date.now() };
      this.save.profile.credits += def.reward;
      this.save.profile.xp += 40;
      this.hooks.onAchievement?.(def, def.reward);
    }
  }

  achievementState() {
    return ACHIEVEMENTS.map((def) => ({
      ...def, unlocked: Boolean(this.save.achievements[def.id]), at: this.save.achievements[def.id]?.at || 0
    }));
  }
}

export { XP_PER_LEVEL, levelFromXp };
