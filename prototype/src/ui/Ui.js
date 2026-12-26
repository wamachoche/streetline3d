// STREETLINE 3D — DOM interface layer. All buttons are wired to real game actions.
import {
  MODES, CAREER_MISSIONS, LOCKER, CHALLENGE_TEMPLATES, WEEKLY_CHALLENGE,
  dayKey, weekKey, getLook, levelFromXp, modeById
} from '../core/data.js';
import { LockerPreview } from './LockerPreview.js';
import { makeDeckTexture } from '../world/textures.js';

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (a, b) => Math.max(0, Math.min(100, b > 0 ? (a / b) * 100 : 0));
const medalLabel = (k) => (k ? k.toUpperCase() : '');

export class Ui {
  constructor(game) {
    this.game = game;
    this.menu = document.getElementById('menu');
    this.screenRoot = document.getElementById('screen-root');
    this.hud = document.getElementById('hud');
    this.toastStack = document.getElementById('toast-stack');
    this.feed = document.getElementById('trick-feed');
    this.tutorialEl = document.getElementById('tutorial');
    this.resultsEl = document.getElementById('results');

    this.currentScreen = null;
    this.returnTo = 'menu';
    this.lockerTab = 'deck';
    this.lockerPreview = null;
    this.resetArmed = false;
    this._resetTimer = null;
    this._hudCache = {};
    this._lastFps = 0;

    this._bindMenu();
    this._bindHud();
    this._bindOverlays();
    this._bindScreenEvents();
  }

  // ============================================================ STATIC BINDINGS
  _bindMenu() {
    this.menu.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.game.audio.unlock(); this.game.audio.click();
        this.game.openScreen(btn.dataset.nav);
      });
    });
    this.menu.querySelectorAll('[data-action="quick-free"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.game.audio.unlock(); this.game.audio.click();
        this.game.startMode('free');
      });
    });
  }

  _bindHud() {
    document.getElementById('hud-pause').addEventListener('click', () => this.game.pauseRun());
    document.getElementById('hud-camera').addEventListener('click', () => {
      this.game.cycleCamera();
      this.toast(`CAMERA · <b>${this.game.cameraName()}</b>`);
    });
  }

  _bindOverlays() {
    document.getElementById('tutorial-start').addEventListener('click', () => { this.game.audio.click(); this.game.dismissTutorial(); });
    document.getElementById('tutorial-skip').addEventListener('click', () => { this.game.audio.click(); this.game.dismissTutorial(); });
    document.getElementById('result-retry').addEventListener('click', () => { this.game.audio.unlock(); this.game.audio.click(); this.hideResults(); this.game.retryRun(); });
    document.getElementById('result-next').addEventListener('click', () => {
      this.game.audio.click(); this.hideResults();
      const mission = this._lastResult?.missionId;
      this.game.leaveRunToScreen(mission ? 'career' : 'modes');
    });
    document.getElementById('result-menu').addEventListener('click', () => { this.game.audio.click(); this.hideResults(); this.game.quitToMenu(); });
  }

  _bindScreenEvents() {
    this.screenRoot.addEventListener('click', (e) => {
      const t = e.target.closest('[data-ui]');
      if (!t || !this.screenRoot.contains(t)) return;
      this._onUiAction(t.dataset.ui, t);
    });
    this.screenRoot.addEventListener('input', (e) => {
      const el = e.target;
      if (el.matches('input[type="range"][data-setting]')) {
        const val = Number(el.value);
        const out = this.screenRoot.querySelector(`[data-val-for="${el.dataset.setting}"]`);
        if (out) out.textContent = this._formatRange(el.dataset.setting, val);
        this.game.applySetting(el.dataset.setting, val, { live: true });
      }
    });
    this.screenRoot.addEventListener('change', (e) => {
      const el = e.target;
      if (el.matches('input[type="range"][data-setting]')) {
        this.game.persistSettings();
      } else if (el.matches('input[type="checkbox"][data-setting]')) {
        const key = el.dataset.setting;
        let val = el.checked;
        if (key === 'tutorialSeen') val = !val;
        this.game.audio.click();
        this.game.applySetting(key, val);
      }
    });
  }

  // ============================================================ TOASTS + POPUPS
  toast(html, kind = '') {
    const d = document.createElement('div');
    d.className = `toast${kind ? ` toast--${kind}` : ''}`;
    d.innerHTML = html;
    this.toastStack.appendChild(d);
    while (this.toastStack.children.length > 3) this.toastStack.firstElementChild.remove();
    window.setTimeout(() => d.remove(), 3100);
  }

  flashPop(html, kind = 'trick') {
    const d = document.createElement('div');
    d.className = `trick-pop${kind === 'bank' ? ' is-bank' : kind === 'bad' ? ' is-bad' : ''}`;
    d.innerHTML = html;
    this.feed.appendChild(d);
    while (this.feed.children.length > 3) this.feed.firstElementChild.remove();
    window.setTimeout(() => d.remove(), 1850);
  }

  clearPopups() {
    this.feed.innerHTML = '';
    this.toastStack.innerHTML = '';
  }

  // ============================================================ MENU / HUD VISIBILITY
  updateMenu() {
    const save = this.game.save, p = this.game.progression;
    const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    set('menu-level', `LV ${p.level}`);
    const xpBar = document.getElementById('menu-xp-bar');
    if (xpBar) xpBar.style.width = `${Math.round(p.levelProgress * 100)}%`;
    set('menu-credits', fmt(save.profile.credits));
    set('menu-best-score', fmt(save.stats.bestScore));
    set('menu-tricks', fmt(save.stats.tricks));
    set('menu-missions', `${save.career.completed.length}/${CAREER_MISSIONS.length}`);
    const dot = document.getElementById('challenge-dot');
    if (dot) dot.classList.toggle('hidden', !p.hasClaimableChallenge());
  }

  showMenu() {
    this.currentScreen = 'menu';
    this.lockerPreview?.unmount();
    this.screenRoot.classList.add('hidden');
    this.screenRoot.innerHTML = '';
    this.menu.classList.remove('hidden');
    this.hideResults();
    this.hideTutorial();
    this.updateMenu();
  }

  hideMenu() {
    this.menu.classList.add('hidden');
  }

  setHudVisible(visible) {
    this.hud.classList.toggle('hidden', !visible);
    this.toastStack.classList.toggle('in-game', visible);
  }

  // ============================================================ SCREEN ROUTER
  showScreen(name, opts = {}) {
    if (!name || name === 'menu') { this.showMenu(); return; }
    this.menu.classList.add('hidden');
    this.screenRoot.classList.remove('hidden');
    this.lockerPreview?.unmount();
    this.returnTo = opts.returnTo || 'menu';
    this.currentScreen = name;
    this.resetArmed = false;
    let html = '';
    switch (name) {
      case 'modes': html = this._renderModes(); break;
      case 'career': html = this._renderCareer(); break;
      case 'parks': html = this._renderParks(); break;
      case 'customize': html = this._renderCustomize(); break;
      case 'challenges': html = this._renderChallenges(); break;
      case 'achievements': html = this._renderAchievements(); break;
      case 'settings': html = this._renderSettings(); break;
      case 'pause': html = this._renderPause(); break;
      default: html = this._renderModes();
    }
    this.screenRoot.innerHTML = html;
    this.screenRoot.scrollTop = 0;
    const scroller = this.screenRoot.querySelector('.screen');
    if (scroller) scroller.scrollTop = 0;
    if (name === 'customize') this._initLocker();
  }

  hideScreens() {
    this.lockerPreview?.unmount();
    this.screenRoot.classList.add('hidden');
    this.screenRoot.innerHTML = '';
    this.currentScreen = null;
  }

  _head(titleHtml, kicker, right = '') {
    return `<div class="screen-head">
      <div class="screen-head-left">
        <button class="back-btn" data-ui="back" type="button"><i>←</i> BACK</button>
        <div class="screen-title-wrap"><p class="eyebrow">${kicker}</p><h2 class="screen-title">${titleHtml}</h2></div>
      </div>
      <div class="screen-head-right">${right}</div>
    </div>`;
  }

  _chips() {
    const p = this.game.progression;
    return `<span class="chip chip--gold"><b>${fmt(p.credits)}</b>&nbsp;CREDS</span><span class="chip chip--lime">LV ${p.level}</span>`;
  }

  _refreshHeaderChips() {
    const right = this.screenRoot.querySelector('.screen-head-right');
    if (right) right.innerHTML = ` ${this._chips()}`;
  }

  // ============================================================ ACTIONS
  _onUiAction(action, t) {
    const g = this.game;
    switch (action) {
      case 'back': {
        g.audio.click();
        if (this.returnTo === 'pause') { this.returnTo = 'menu'; g.openScreen('pause'); }
        else g.backFromScreen();
        break;
      }
      case 'start-mode':
        g.audio.unlock(); g.audio.click();
        g.startMode(t.dataset.mode);
        break;
      case 'start-mission':
        g.audio.unlock(); g.audio.click();
        g.startMission(t.dataset.id);
        break;
      case 'resume':
        g.audio.click(); g.resumeRun();
        break;
      case 'restart':
        g.audio.click(); g.restartRun();
        break;
      case 'end-run':
        g.audio.click(); g.endRunFromPause();
        break;
      case 'camera':
        g.cycleCamera();
        break;
      case 'open-settings':
        g.audio.click();
        g.openScreen('settings', { returnTo: 'pause' });
        break;
      case 'quit':
        g.audio.click(); g.quitToMenu();
        break;
      case 'locker-cat':
        g.audio.click();
        this.lockerTab = t.dataset.cat;
        this._renderLockerPanel();
        break;
      case 'locker-item':
        this._onLockerItem(t.dataset.cat, t.dataset.id);
        break;
      case 'claim-daily':
        if (g.progression.claimChallenge(t.dataset.id)) { g.audio.achievement(); this.showScreen('challenges'); this.updateMenu(); }
        break;
      case 'claim-weekly':
        if (g.progression.claimChallenge(WEEKLY_CHALLENGE.id)) { g.audio.achievement(); this.showScreen('challenges'); this.updateMenu(); }
        break;
      case 'set-seg': {
        g.audio.click();
        const key = t.dataset.key;
        const raw = t.dataset.value;
        const val = key === 'fpsCap' ? Number(raw) : raw;
        g.applySetting(key, val);
        const group = t.parentElement;
        if (group) group.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('is-active', b === t));
        if (key === 'leftHanded' || key === 'quality' || key === 'timeOfDay' || key === 'weather') {
          // Visual-only changes apply immediately; nothing else to re-render.
        }
        break;
      }
      case 'reset-save':
        if (!this.resetArmed) {
          this.resetArmed = true;
          t.textContent = 'TAP AGAIN TO ERASE';
          g.audio.error();
          clearTimeout(this._resetTimer);
          this._resetTimer = window.setTimeout(() => {
            this.resetArmed = false;
            const btn = this.screenRoot.querySelector('[data-ui="reset-save"]');
            if (btn) btn.textContent = 'RESET ALL PROGRESS';
          }, 3200);
        } else {
          this.resetArmed = false;
          clearTimeout(this._resetTimer);
          g.resetSave();
          this.showScreen('settings');
          this.toast('PROFILE RESET', 'gold');
        }
        break;
      default:
        break;
    }
  }

  // ============================================================ MODE SELECT
  _bestForMode(modeId) {
    const r = this.game.save.records, s = this.game.save.stats;
    switch (modeId) {
      case 'score': return r.score > 0 ? `BEST <b>${fmt(r.score)}</b>` : 'NO SCORE YET';
      case 'time': return r.timeLeft > 0 ? `${medalLabel(r.timeMedal)} · <b>${r.timeLeft.toFixed(1)}s LEFT</b>` : 'NO CLEAR YET';
      case 'collect': return r.collectBestLeft > 0 ? `${medalLabel(r.collectMedals)} · <b>${r.collectBestLeft.toFixed(1)}s LEFT</b>` : 'NO CLEAR YET';
      case 'trickmaster': return s.trickMaster > 0 ? 'CALL LIST CLEARED' : 'NOT CLEARED';
      case 'survival': return r.survivalBails !== null ? `CLEARED · <b>${r.survivalBails}</b> HITS` : 'NOT CLEARED';
      case 'free': return r.freeScore > 0 ? `BEST <b>${fmt(r.freeScore)}</b>` : 'OPEN SESSION';
      default: return '';
    }
  }

  _renderModes() {
    const cards = MODES.map((m) => `
      <button class="mode-card" type="button" style="--accent:${m.accent}" data-ui="start-mode" data-mode="${m.id}">
        <div class="mode-top"><span class="mode-icon">${m.icon}</span><span class="mode-best">${this._bestForMode(m.id)}</span></div>
        <h3>${m.name}</h3>
        <p>${m.description}</p>
        <div class="mode-foot"><div class="mode-tags">${m.tags.map((t) => `<span class="chip">${t}</span>`).join('')}</div><span class="mode-go">RIDE →</span></div>
      </button>`).join('');
    return `<section class="screen" data-screen="modes">
      ${this._head('CHOOSE YOUR <span>LINE</span>', 'GAME MODES · HARBOR PLAZA', this._chips())}
      <div class="screen-body">
        <div class="card-grid">${cards}</div>
        <p class="screen-note">Every mode uses the same live skate physics. Medal thresholds and records are stored on this device. The best score, time and medal badges above come from your real saved runs.</p>
      </div>
    </section>`;
  }

  // ============================================================ CAREER
  _renderCareer() {
    const p = this.game.progression, save = this.game.save;
    const done = save.career.completed.length;
    const items = CAREER_MISSIONS.map((m, i) => {
      const complete = p.isMissionDone(m.id);
      const unlocked = complete || p.isMissionUnlocked(i);
      const replay = complete;
      let action;
      if (!unlocked) action = `<span class="mission-status">LOCKED</span>`;
      else action = `<button class="btn btn--small ${complete ? '' : 'btn--primary'}" type="button" data-ui="start-mission" data-id="${m.id}">${replay ? 'REPLAY' : 'START'}</button>`;
      return `<div class="mission ${complete ? 'mission--done' : ''} ${unlocked ? '' : 'mission--locked'}">
        <div class="mission-num">${m.num}</div>
        <div class="mission-body">
          <h4>${m.title}</h4>
          <p>${m.desc}</p>
          <div class="mission-reward">+${m.reward.credits} CREDS · +${m.reward.xp} XP · ${esc(m.unlock?.label || '')}</div>
        </div>
        <div class="mission-action">
          ${complete ? '<span class="mission-status">COMPLETE</span>' : ''}
          ${action}
        </div>
      </div>`;
    }).join('');
    return `<section class="screen" data-screen="career">
      ${this._head('CAREER <span>LADDER</span>', 'HARBOR DISTRICT · SEASON 01', this._chips())}
      <div class="screen-body">
        <div class="career-summary">
          <span class="chip chip--lime">${done}/${CAREER_MISSIONS.length} MISSIONS</span>
          <div class="career-progress-track"><i style="width:${pct(done, CAREER_MISSIONS.length)}%"></i></div>
          <span class="chip">${done >= CAREER_MISSIONS.length ? 'HARBOR LEGEND' : 'NEXT REWARD: GEAR + CREDS'}</span>
        </div>
        <div class="career-list">${items}</div>
        <p class="screen-note">Complete a mission once for its bonus credits, XP and gear unlock. Replays still add run credits, XP and records, but not the one-time mission bonus.</p>
      </div>
    </section>`;
  }

  // ============================================================ PARKS
  _renderParks() {
    return `<section class="screen" data-screen="parks">
      ${this._head('SKATE<span>PARKS</span>', 'WORLD TOUR · HARBOR DISTRICT', this._chips())}
      <div class="screen-body">
        <div class="park-card">
          <div class="park-visual">
            <div class="park-visual-copy"><span>HARBOR DISTRICT · OPEN NOW</span><b>HARBOR PLAZA</b></div>
          </div>
          <div class="park-info">
            <p>A working waterfront plaza built for flowing lines. Push from the painted start line into a launch ramp, thread the lime gates, then take the half-pipe or the stair handrail. Traffic, pedestrians, neon signs and the day-night cycle keep the block alive.</p>
            <div class="feature-list">
              <span>3 launch ramps + center bank</span>
              <span>2.0 m quarter-pipe half-pipe</span>
              <span>2 ledges · 3 rails · stair handrail</span>
              <span>12 hidden S-K-E-T coins</span>
              <span>Day / night + clear / rain</span>
              <span>Offline solo · modular layout</span>
            </div>
            <div class="park-actions">
              <button class="btn btn--primary" type="button" data-ui="start-mode" data-mode="free">DROP IN — FREE SKATE</button>
              <button class="btn btn--ghost" type="button" data-ui="start-mode" data-mode="score">SCORE ATTACK</button>
            </div>
          </div>
        </div>
        <p class="roadmap">Harbor Plaza is the first modular map. The world builder accepts new ramp, rail, prop and building layouts, so more parks can be added without touching the physics, HUD or mode rules. No locked or fake park buttons are shown.</p>
      </div>
    </section>`;
  }

  // ============================================================ LOCKER
  _renderCustomize() {
    const p = this.game.progression;
    return `<section class="screen" data-screen="customize">
      ${this._head('THE <span>LOCKER</span>', 'RIDER + BOARD WORKSHOP', this._chips())}
      <div class="screen-body">
        <div class="locker-layout">
          <div class="locker-stage">
            <span class="eyebrow locker-stage-label">LIVE PREVIEW</span>
            <canvas id="locker-canvas" aria-label="3D preview of your rider and skateboard"></canvas>
            <div class="locker-deck-thumb-wrap"><span>DECK BOTTOM</span><canvas id="locker-deck-thumb" width="128" height="300" aria-label="Current skateboard deck graphic"></canvas></div>
            <div class="locker-stage-name" id="locker-equipped-name"></div>
            <span class="locker-stage-drag">DRAG TO ROTATE</span>
          </div>
          <div class="locker-panel">
            <div class="locker-tabs" id="locker-tabs"></div>
            <div class="locker-grid" id="locker-grid"></div>
            <div class="locker-hint" id="locker-hint"></div>
          </div>
        </div>
      </div>
    </section>`;
  }

  _initLocker() {
    const save = this.game.save;
    if (!this.lockerPreview) this.lockerPreview = new LockerPreview(getLook(save));
    this.lockerPreview.setLook(getLook(save));
    const canvas = document.getElementById('locker-canvas');
    if (canvas) {
      this.lockerPreview.mount(canvas);
      this.lockerPreview.active = true;
      this.lockerPreview.dragging = false;
      let drag = null;
      canvas.addEventListener('pointerdown', (e) => {
        drag = { x: e.clientX };
        this.lockerPreview.dragging = true;
        try { canvas.setPointerCapture(e.pointerId); } catch { /* optional */ }
        e.preventDefault();
      });
      canvas.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const dx = e.clientX - drag.x;
        drag.x = e.clientX;
        this.lockerPreview.angle -= dx * 0.011;
      });
      const end = () => { drag = null; this.lockerPreview.dragging = false; };
      canvas.addEventListener('pointerup', end);
      canvas.addEventListener('pointercancel', end);
      canvas.addEventListener('lostpointercapture', end);
    }
    this._renderLockerPanel();
    this._updateDeckThumb();
  }

  _updateDeckThumb() {
    const thumb = document.getElementById('locker-deck-thumb');
    if (!thumb) return;
    const look = getLook(this.game.save);
    const tex = makeDeckTexture(look.deck, look.sticker);
    const g = thumb.getContext('2d');
    g.clearRect(0, 0, thumb.width, thumb.height);
    g.drawImage(tex.image, 0, 0, thumb.width, thumb.height);
    tex.dispose();
  }

  _renderLockerPanel() {
    const p = this.game.progression, save = this.game.save;
    const tabs = document.getElementById('locker-tabs');
    const grid = document.getElementById('locker-grid');
    const hint = document.getElementById('locker-hint');
    const nameEl = document.getElementById('locker-equipped-name');
    if (!tabs || !grid) return;
    const cfg = LOCKER[this.lockerTab] || LOCKER.deck;

    tabs.innerHTML = Object.entries(LOCKER).map(([cat, c]) =>
      `<button class="tab-btn ${cat === this.lockerTab ? 'is-active' : ''}" type="button" data-ui="locker-cat" data-cat="${cat}">${c.label}</button>`
    ).join('');

    grid.innerHTML = cfg.items.map((it) => {
      const unlocked = p.isUnlocked(this.lockerTab, it.id);
      const equipped = save.equipped[this.lockerTab] === it.id;
      const checker = 'repeating-conic-gradient(#3a4049 0 25%, #222830 0 50%) 50% / 10px 10px';
      const sw = it.swatch === 'transparent' ? checker : it.swatch;
      let status;
      if (equipped) status = 'EQUIPPED';
      else if (unlocked) status = 'TAP TO EQUIP';
      else if (it.unlock?.level) status = `REACH LV ${it.unlock.level}`;
      else status = `${it.unlock?.credits ?? 0} CREDS`;
      const tip = it.unlock?.career ? `Career reward or ${it.unlock.credits || 0} creds` : it.name;
      return `<button class="locker-item ${equipped ? 'is-equipped' : ''} ${unlocked ? '' : 'is-locked'}" type="button" data-ui="locker-item" data-cat="${this.lockerTab}" data-id="${it.id}" title="${esc(tip)}">
        <span class="locker-swatch ${cfg.shape === 'square' ? 'locker-swatch--square' : ''}" style="background:${sw};"></span>
        <span class="locker-item-copy"><b>${it.name}</b><span class="${unlocked ? '' : 'cost'}">${status}</span></span>
      </button>`;
    }).join('');

    if (hint) hint.innerHTML = `Tap a locked item to unlock it with creds. Career rewards and level-ups unlock gear for free. You have <b>${fmt(p.credits)} creds</b>. Deck graphics and stickers appear on the underside of the board.`;

    if (nameEl) nameEl.innerHTML = `<small>EQUIPPED</small>${esc(p.getEquippedLabel('deck'))} · ${esc(p.getEquippedLabel('hoodie'))}`;
  }

  _onLockerItem(cat, id) {
    const g = this.game, p = g.progression;
    const item = LOCKER[cat]?.items.find((it) => it.id === id);
    if (!item) return;
    if (p.isUnlocked(cat, id)) {
      p.equip(cat, id);
      g.audio.select();
    } else {
      const res = p.unlockItem(cat, id);
      if (!res.ok) {
        this.toast(esc(res.text || 'This item is still locked.'));
        g.audio.error();
        return;
      }
      p.equip(cat, id);
      g.audio.achievement();
      this.toast(`UNLOCKED <b>${esc(item.name)}</b>`, 'gold');
      this._refreshHeaderChips();
    }
    this.lockerPreview?.setLook(getLook(g.save));
    g.refreshLook();
    this._renderLockerPanel();
    this._updateDeckThumb();
    this.updateMenu();
  }

  // ============================================================ CHALLENGES
  _challengeCard(c, type) {
    const pctVal = pct(c.progress, c.target);
    let action;
    if (c.claimed) action = '<span class="chip chip--lime">CLAIMED</span>';
    else if (c.complete) action = `<button class="btn btn--small btn--primary" type="button" data-ui="claim-${type}" data-id="${c.id}">CLAIM</button>`;
    else action = '<span class="chip">IN PROGRESS</span>';
    return `<div class="challenge-card">
      <div class="challenge-row"><h4 style="margin:0">${esc(c.name)}</h4><span class="chip chip--gold">+${c.reward} CREDS</span></div>
      <p>${esc(c.text)}</p>
      <div class="challenge-progress"><i style="width:${pctVal}%"></i></div>
      <div class="challenge-row"><span>${fmt(c.progress)} / ${fmt(c.target)}</span>${action}</div>
    </div>`;
  }

  _renderChallenges() {
    const p = this.game.progression;
    p.ensureChallenges();
    const daily = p.getDailyChallenges();
    const weekly = p.getWeeklyChallenge();
    return `<section class="screen" data-screen="challenges">
      ${this._head('DAILY <span>GRIND</span>', 'CHALLENGES · RESET ON LOCAL TIME', this._chips())}
      <div class="screen-body">
        <div class="section-label">DAILY · ${dayKey()}</div>
        <div class="challenge-summary">${daily.map((c) => this._challengeCard(c, 'daily')).join('')}</div>
        <div class="section-label">WEEKLY · ${weekKey()}</div>
        <div class="challenge-summary">${this._challengeCard(weekly, 'weekly')}</div>
        <p class="screen-note">Progress counts every run, including practice. Claim a finished challenge to add its credits and XP. Daily challenges change at local midnight; the weekly challenge changes on Monday.</p>
      </div>
    </section>`;
  }

  // ============================================================ AWARDS
  _renderAchievements() {
    const list = this.game.progression.achievementState();
    const unlocked = list.filter((a) => a.unlocked).length;
    const cards = list.map((a) => `
      <div class="award ${a.unlocked ? 'is-unlocked' : ''}">
        <div class="award-medal"><span>${a.icon}</span></div>
        <div>
          <h4>${esc(a.name)}</h4>
          <p>${esc(a.desc)}</p>
          <span class="award-state">${a.unlocked ? `UNLOCKED · +${a.reward} CREDS` : `LOCKED · +${a.reward} CREDS`}</span>
        </div>
      </div>`).join('');
    return `<section class="screen" data-screen="achievements">
      ${this._head('AWARD <span>CABINET</span>', `ACHIEVEMENTS · ${unlocked}/${list.length} UNLOCKED`, this._chips())}
      <div class="screen-body">
        <div class="award-grid">${cards}</div>
        <p class="screen-note">Awards unlock automatically the moment their goal is met and pay their credit reward once. They never expire.</p>
      </div>
    </section>`;
  }

  // ============================================================ SETTINGS
  _formatRange(key, v) {
    switch (key) {
      case 'cameraDistance': return `${Number(v).toFixed(1)}m`;
      case 'cameraFov': return `${Math.round(v)}°`;
      case 'sensitivity': return `x${Number(v).toFixed(2)}`;
      default: return `${Math.round(v * 100)}%`;
    }
  }

  _seg(key, values, current) {
    return `<div class="segmented">${values.map((v) => `<button class="seg-btn ${String(current) === String(v.value) ? 'is-active' : ''}" type="button" data-ui="set-seg" data-key="${key}" data-value="${v.value}">${v.label}</button>`).join('')}</div>`;
  }

  _range(key, label, sub, min, max, step, value) {
    return `<div class="setting-row">
      <div class="setting-label">${label}<small>${sub}</small></div>
      <div class="range-wrap"><input type="range" data-setting="${key}" min="${min}" max="${max}" step="${step}" value="${value}" aria-label="${label}"><span class="range-val" data-val-for="${key}">${this._formatRange(key, value)}</span></div>
    </div>`;
  }

  _toggle(key, label, sub, checked) {
    return `<div class="setting-row">
      <label class="setting-label">${label}<small>${sub}</small></label>
      <label class="switch"><input type="checkbox" data-setting="${key}" ${checked ? 'checked' : ''}><span></span></label>
    </div>`;
  }

  _renderSettings() {
    const s = this.game.save.settings;
    return `<section class="screen" data-screen="settings">
      ${this._head('SETTINGS', 'DISPLAY · CONTROLS · AUDIO · DATA', this._chips())}
      <div class="screen-body">
        <div class="settings-grid">
          <div class="settings-group">
            <h4>DISPLAY &amp; PERFORMANCE</h4>
            <div class="setting-row"><div class="setting-label">Graphics preset<small>Low turns off shadows and bloom</small></div>${this._seg('quality', [{ value: 'low', label: 'LOW' }, { value: 'medium', label: 'MED' }, { value: 'high', label: 'HIGH' }], s.quality)}</div>
            <div class="setting-row"><div class="setting-label">Frame-rate cap<small>Lower caps save battery</small></div>${this._seg('fpsCap', [{ value: 60, label: '60 FPS' }, { value: 30, label: '30 FPS' }], s.fpsCap)}</div>
            <div class="setting-row"><div class="setting-label">Time of day<small>Live lighting and neon transition</small></div>${this._seg('timeOfDay', [{ value: 'dawn', label: 'DAWN' }, { value: 'day', label: 'DAY' }, { value: 'dusk', label: 'DUSK' }, { value: 'night', label: 'NIGHT' }], s.timeOfDay)}</div>
            <div class="setting-row"><div class="setting-label">Weather<small>Rain adds wet haze and drops</small></div>${this._seg('weather', [{ value: 'clear', label: 'CLEAR' }, { value: 'rain', label: 'RAIN' }], s.weather)}</div>
          </div>

          <div class="settings-group">
            <h4>RIDING &amp; CAMERA</h4>
            ${this._range('cameraDistance', 'Camera distance', 'Follow-cam pull-back', 4, 10, 0.2, s.cameraDistance)}
            ${this._range('cameraFov', 'Field of view', 'Wider shows more of the plaza', 48, 80, 1, s.cameraFov)}
            ${this._range('sensitivity', 'Control sensitivity', 'Touch stick and key steering', 0.5, 2, 0.05, s.sensitivity)}
            ${this._toggle('leftHanded', 'Left-handed layout', 'Swap joystick and action pad', s.leftHanded)}
            ${this._toggle('haptics', 'Haptic feedback', 'Short vibration on landings and bails', s.haptics)}
            ${this._toggle('tutorialSeen', 'Tutorial on next run', 'Show the quick-start card before riding', !s.tutorialSeen)}
          </div>

          <div class="settings-group">
            <h4>MUSIC &amp; AUDIO</h4>
            ${this._range('music', 'Music', 'Generative lo-fi soundtrack', 0, 1, 0.05, s.music)}
            ${this._range('sfx', 'Sound effects', 'Wheels, grinds, landings, UI', 0, 1, 0.05, s.sfx)}
            ${this._range('ambience', 'Ambience', 'City rumble and wind', 0, 1, 0.05, s.ambience)}
            <p class="screen-note" style="margin-top:4px">All audio is synthesised live in the browser. No music or sample files are bundled, so nothing here needs a licence or a connection.</p>
          </div>

          <div class="settings-group">
            <h4>SAVE DATA</h4>
            <p class="screen-note" style="margin-top:0">Progress saves automatically to this browser. Settings, career, gear, records, challenges and awards are all restored on the next visit.${this.game.store.available ? '' : ' Local storage is unavailable in this browser session, so progress will not survive a reload.'}</p>
            <div class="danger-zone">
              <p>Reset erases the whole rider profile on this device. It cannot be undone.</p>
              <button class="btn btn--small btn--danger" type="button" data-ui="reset-save">RESET ALL PROGRESS</button>
            </div>
          </div>
        </div>
        <p class="screen-note">Changes apply immediately. Display settings change rendering quality only; they never change physics or scoring.</p>
      </div>
    </section>`;
  }

  // ============================================================ PAUSE
  _renderPause() {
    const run = this.game.run;
    let summary = '';
    if (run) {
      const cfg = run.cfg;
      const timeText = cfg.time > 0 ? ` · ${Math.max(0, Math.ceil(run.timeLeft))}s left` : '';
      summary = `${esc(cfg.title)} · ${fmt(run.score)} pts${timeText}`;
    }
    return `<section class="screen pause-screen" data-screen="pause">
      <div class="pause-card">
        <p class="eyebrow">TAKE A BREATHER</p>
        <h2>PAUSED</h2>
        <p class="result-sub">${summary}</p>
        <div class="pause-actions">
          <button class="btn btn--primary" type="button" data-ui="resume">RESUME</button>
          <button class="btn" type="button" data-ui="restart">RESTART</button>
          <button class="btn" type="button" data-ui="end-run">END RUN</button>
          <button class="btn" type="button" data-ui="camera">CAMERA · ${this.game.cameraName()}</button>
          <button class="btn" type="button" data-ui="open-settings">SETTINGS</button>
          <button class="btn btn--ghost" type="button" data-ui="quit">MAIN MENU</button>
        </div>
        <div class="pause-keys">
          <b>KEYBOARD</b> · W A S D push &amp; carve · Space ollie · J kickflip · K heelflip · L shove (tap twice = 360) · Q / E spin · F grind · Shift manual · B brake · C / V camera · R reset<br>
          <b>TOUCH</b> · Left stick moves · OLLIE pops · KICK / HEEL / SHOVE flip · SPIN rotates · GRIND magnetises to rails · hold MANUAL or BRAKE · steer to balance grinds and manuals.
        </div>
      </div>
    </section>`;
  }

  // ============================================================ TUTORIAL + RESULTS
  showTutorial() { this.tutorialEl.classList.remove('hidden'); }
  hideTutorial() { this.tutorialEl.classList.add('hidden'); }

  showResults(result) {
    this._lastResult = result;
    const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    set('result-kicker', result.kicker);
    set('result-title', result.title);
    set('result-sub', result.sub);
    set('result-score', fmt(result.score));
    set('result-tricks', fmt(result.tricks));
    set('result-best-combo', `x${Number(result.bestCombo || 1).toFixed(1)}`);
    set('result-time', `${Number(result.time || 0).toFixed(1)}s`);
    const medalEl = document.getElementById('result-medal');
    if (result.medal) {
      medalEl.classList.remove('hidden');
      medalEl.className = `result-medal is-${result.medal.key}`;
      set('result-medal-icon', result.medal.icon);
      set('result-medal-label', `${result.medal.label} MEDAL`);
    } else {
      medalEl.classList.add('hidden');
    }
    const pills = [];
    pills.push(`<span class="reward-pill">+${fmt(result.rewards.credits)} CREDS</span>`);
    pills.push(`<span class="reward-pill reward-pill--xp">+${fmt(result.rewards.xp)} XP</span>`);
    if (result.rewards.unlock) pills.push(`<span class="reward-pill reward-pill--unlock">UNLOCKED · ${esc(result.rewards.unlock)}</span>`);
    for (const lv of result.rewards.levelUps || []) pills.push(`<span class="reward-pill reward-pill--unlock">LEVEL UP · LV ${lv}</span>`);
    if (result.rewards.best) pills.push(`<span class="reward-pill reward-pill--unlock">NEW PERSONAL BEST</span>`);
    document.getElementById('result-rewards').innerHTML = pills.join('');
    document.getElementById('result-next').textContent = result.missionId ? 'CAREER' : 'CHANGE MODE';
    this.resultsEl.classList.remove('hidden');
  }

  hideResults() { this.resultsEl.classList.add('hidden'); }

  // ============================================================ HUD
  updateHud(h) {
    const set = (id, val) => {
      if (this._hudCache[id] === val) return;
      const el = document.getElementById(id);
      if (el) el.textContent = val;
      this._hudCache[id] = val;
    };
    const cls = (id, val) => {
      const key = `cls:${id}`;
      if (this._hudCache[key] === val) return;
      const el = document.getElementById(id);
      if (el) el.className = val;
      this._hudCache[key] = val;
    };
    set('hud-score', fmt(h.score));
    set('hud-pending', h.pending > 0 ? `+${fmt(h.pending)} PENDING` : '');
    set('hud-mode', h.modeTitle);
    set('hud-objective', h.objective);
    set('hud-timer-label', h.timerLabel);
    set('hud-timer', h.timerText);
    const timerEl = document.getElementById('hud-timer');
    if (timerEl && timerEl.parentElement) timerEl.parentElement.classList.toggle('is-low', Boolean(h.low));

    const objBar = document.getElementById('hud-objective-bar');
    if (objBar) objBar.style.width = `${Math.round(h.progress * 100)}%`;

    set('hud-speed', String(h.speedKmh));
    const spBar = document.getElementById('hud-speed-bar');
    if (spBar) spBar.style.width = `${Math.min(100, (h.speedKmh / 67) * 100)}%`;

    set('hud-status', h.status);
    cls('hud-status', `status-chip ${h.statusClass ? `is-${h.statusClass}` : ''}`);

    const comboEl = document.getElementById('combo-display');
    if (comboEl) {
      comboEl.classList.toggle('is-active', h.comboActive);
      comboEl.classList.toggle('is-hot', h.comboActive && h.chain >= 3);
    }
    set('combo-mult', `x${h.mult.toFixed(1)}`);
    set('combo-label', h.pending > 0 ? 'COMBO' : 'NEXT MULT');
    const comboBar = document.getElementById('combo-timer-bar');
    if (comboBar) comboBar.style.width = `${Math.max(0, Math.min(1, h.comboTimerRatio)) * 100}%`;

    const balMeter = document.getElementById('balance-meter');
    if (balMeter) balMeter.classList.toggle('hidden', !h.balanceVisible);
    if (h.balanceVisible) {
      set('balance-label', h.balanceLabel);
      const fill = document.getElementById('balance-fill');
      if (fill) fill.style.left = `${50 + Math.max(-1, Math.min(1, h.balance)) * 46}%`;
    }
    set('hud-fps', `${Math.round(h.fps)} FPS`);
  }

  updateFps(fps) {
    if (Math.abs(fps - this._lastFps) < 1) return;
    this._lastFps = fps;
    const el = document.getElementById('hud-fps');
    if (el) el.textContent = `${Math.round(fps)} FPS`;
  }
}
