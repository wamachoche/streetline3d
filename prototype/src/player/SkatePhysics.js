// STREETLINE 3D — skateboard physics and trick state machine.
// Pure logic: no rendering imports, so this file can be unit-tested in Node.
//
// Coordinate convention: +Y up, forward = (-sin(yaw), 0, -cos(yaw)).
// The root sits at the wheel contact point. On ramps the ground is an analytic
// height field supplied by world.getGroundInfo(x, z).

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

export const PHYS = {
  GRAVITY: 24,
  PUSH_ACCEL: 8.6,
  MAX_PUSH_SPEED: 13.2,
  MAX_SPEED: 18.5,
  BRAKE: 17,
  ROLL_FRICTION: 0.42,
  DRAG: 0.022,
  OLLIE: 6.0,
  OLLIE_RUN_BONUS: 1.5,
  STEP_HEIGHT: 0.42,
  FLIP_ROLL_RATE: 10.5,
  FLIP_YAW_RATE: 14,
  SPIN_RATE: 6.2,
  SPIN_TOLERANCE: 0.75,
  RAMP_POP_WEDGE: 6.5,
  RAMP_POP_QUARTER: 4.0,
  LANDING_ROLL_TOLERANCE: 0.55,
  LANDING_YAW_TOLERANCE: 0.55,
  GRIND_CATCH_DIST: 0.72,
  GRIND_MAGNET_DIST: 1.15,
  COMBO_WINDOW: 2.6
};

export const FLIP_DEFS = {
  kickflip: { id: 'kickflip', name: 'Kickflip', points: 100, roll: TAU, yaw: 0 },
  heelflip: { id: 'heelflip', name: 'Heelflip', points: 100, roll: -TAU, yaw: 0 },
  shove: { id: 'shoveit', name: 'Pop Shove-It', points: 80, roll: 0, yaw: Math.PI },
  shove360: { id: 'shoveit360', name: '360 Shove-It', points: 150, roll: 0, yaw: TAU }
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const moveToward = (v, target, maxDelta) => (Math.abs(target - v) <= maxDelta ? target : v + Math.sign(target - v) * maxDelta);

export class SkatePhysics {
  constructor(world, hooks = {}) {
    this.world = world;
    this.hooks = hooks;
    this.controls = { steer: 0, throttle: 0, held: { brake: false, manual: false, spinL: false, spinR: false } };
    this.railCooldown = new Map();
    this.elapsed = 0;
    this.reset({ x: 0, z: 31.5, yaw: 0 });
  }

  // ------------------------------------------------------------ lifecycle
  reset(start = { x: 0, z: 31.5, yaw: 0 }) {
    this.x = start.x; this.z = start.z; this.yaw = start.yaw || 0;
    const gi = this.world.getGroundInfo(this.x, this.z);
    this.y = gi.h; this.grounded = true; this.ramp = gi.ramp; this.groundInfo = gi;
    this.speed = 0; this.vx = 0; this.vy = 0; this.vz = 0;
    this.airTime = 0; this.airYaw = 0;
    this.boardRoll = 0; this.boardYaw = 0; this.targetRoll = 0; this.targetYaw = 0;
    this.entries = []; this.chain = 0; this.comboWindow = 0; this.bestCombo = 1;
    this.manual = false; this.manualTime = 0; this.manualBalance = 0; this.noseManual = false;
    this.grind = null;
    this.bailTime = -1; this.bailReason = '';
    this.slideAngle = 0; this.pushPhase = 0; this.pushing = false;
    this.buffer = {};
    this.railCooldown.clear();
    this.lastSafe = { x: start.x, z: start.z, yaw: start.yaw || 0 };
    this.safeTimer = 0;
    this.justLanded = false;
  }

  setControls(steer, throttle, held = {}) {
    this.controls.steer = clamp(Number(steer) || 0, -1, 1);
    this.controls.throttle = clamp(Number(throttle) || 0, -1, 1);
    const h = this.controls.held;
    h.brake = Boolean(held.brake);
    h.manual = Boolean(held.manual);
    h.spinL = Boolean(held.spinL);
    h.spinR = Boolean(held.spinR);
  }

  queue(action) {
    // Actions are buffered briefly so a flip pressed just before take-off or a
    // grind pressed just before touching a rail still registers.
    if (action) this.buffer[action] = 0.16;
  }

  // ------------------------------------------------------------ helpers
  _alignError(angle, period = TAU) {
    const m = ((angle % period) + period) % period;
    return Math.min(m, period - m);
  }

  _registerEntry(id, name, base) {
    const mult = 1 + 0.5 * (this.chain + this.entries.length);
    const entry = { id, name, base, points: Math.round(base * mult), mult };
    this.entries.push(entry);
    this.hooks.onTrick?.(entry);
    return entry;
  }

  _bank() {
    if (!this.entries.length) return;
    const entries = this.entries;
    const total = entries.reduce((sum, e) => sum + e.points, 0);
    this.chain += entries.length;
    this.entries = [];
    this.comboWindow = PHYS.COMBO_WINDOW;
    const bestMult = 1 + 0.5 * Math.max(0, this.chain - 1);
    this.bestCombo = Math.max(this.bestCombo, bestMult);
    this.hooks.onBank?.({ total, entries, chain: this.chain, bestCombo: this.bestCombo });
  }

  _bail(reason) {
    if (this.bailTime >= 0) return;
    this.bailTime = 0;
    this.bailReason = reason;
    this.entries = [];
    this.chain = 0;
    this.comboWindow = 0;
    this.manual = false;
    this.manualTime = 0;
    this.grind = null;
    this.grounded = false;
    this.ramp = null;
    this.groundInfo = null;
    this.speed *= 0.3;
    this.vy = 0;
    this.pushing = false;
    this.airTime = 0;
    this.airYaw = 0;
    this.hooks.onBail?.(reason, this);
  }

  _respawn() {
    const s = this.lastSafe;
    this.x = s.x; this.z = s.z; this.yaw = s.yaw;
    const gi = this.world.getGroundInfo(this.x, this.z);
    this.y = gi.h; this.groundInfo = gi; this.ramp = gi.ramp;
    this.grounded = true; this.speed = 0; this.vx = 0; this.vy = 0; this.vz = 0;
    this.airTime = 0; this.airYaw = 0;
    this.boardRoll = 0; this.boardYaw = 0; this.targetRoll = 0; this.targetYaw = 0;
    this.manual = false; this.grind = null; this.slideAngle = 0;
    this.bailTime = -1; this.bailReason = '';
    this.entries = []; this.chain = 0; this.comboWindow = 0;
    this.buffer = {};
    this.hooks.onRespawn?.(this);
  }

  // ------------------------------------------------------------ main step
  step(dt, elapsed = this.elapsed + dt) {
    this.elapsed = elapsed;
    this.justLanded = false;

    if (this.bailTime >= 0) {
      this.bailTime += dt;
      this.boardRoll += dt * 7.5;
      this.boardYaw += dt * 3.2;
      this.speed = moveToward(this.speed, 0, 6 * dt);
      if (this.bailTime >= 1.05) this._respawn();
      this._decayBuffers(dt);
      return;
    }

    // Cooldowns let a skater pop off a rail and not instantly re-lock to it.
    for (const [id, t] of this.railCooldown) {
      if (t - dt <= 0) this.railCooldown.delete(id);
      else this.railCooldown.set(id, t - dt);
    }

    const held = this.controls.held;

    if (this.grind) {
      this._stepGrind(dt);
      this._tweenBoard(dt);
      this._decayBuffers(dt);
      this._decayCombo(dt);
      return;
    }

    // Ollie gets first look at the buffer.
    if (this.grounded && this.buffer.ollie > 0) {
      this._endManual();
      this._ollie();
    }

    if (this.grounded) {
      if (held.manual && !this.manual && Math.abs(this.speed) > 2.0) {
        this.manual = true; this.manualTime = 0; this.manualBalance = 0;
        this.noseManual = this.controls.throttle > 0.35;
        this.pushing = false;
      } else if (this.manual && !held.manual) {
        this._endManual();
      }
    }

    if (this.grounded) this._stepGround(dt);
    else this._stepAir(dt);

    if (this.grounded && this.manual) this._stepManual(dt);

    this._tweenBoard(dt);
    this._decayBuffers(dt);
    this._decayCombo(dt);
  }

  _decayBuffers(dt) {
    for (const key of Object.keys(this.buffer)) {
      this.buffer[key] -= dt;
      if (this.buffer[key] <= 0) delete this.buffer[key];
    }
  }

  _decayCombo(dt) {
    if (this.chain > 0 && this.entries.length === 0 && this.grounded && !this.manual && !this.grind) {
      this.comboWindow -= dt;
      if (this.comboWindow <= 0) { this.chain = 0; this.comboWindow = 0; }
    }
  }

  _tweenBoard(dt) {
    const kr = 1 - Math.exp(-PHYS.FLIP_ROLL_RATE * dt);
    const ky = 1 - Math.exp(-PHYS.FLIP_YAW_RATE * dt);
    this.boardRoll += (this.targetRoll - this.boardRoll) * kr;
    this.boardYaw += (this.targetYaw - this.boardYaw) * ky;
  }

  // ------------------------------------------------------------ ground
  _stepGround(dt) {
    const held = this.controls.held;
    const steer = this.controls.steer;
    const throttle = this.controls.throttle;
    const gi = this.groundInfo || this.world.getGroundInfo(this.x, this.z);

    // Push, brake and reverse. A manual coasts; throttle only chooses nose/tail.
    if (this.manual) {
      this.pushing = false;
    } else if (throttle > 0.08) {
      if (this.speed < PHYS.MAX_PUSH_SPEED) {
        this.speed += PHYS.PUSH_ACCEL * throttle * dt * (this.speed < 0 ? 1.6 : 1);
      }
      this.pushing = true;
      this.pushPhase += dt * (1.45 + Math.abs(this.speed) * 0.085);
    } else if (throttle < -0.08) {
      this.pushing = false;
      if (this.speed > 0.7) this.speed = moveToward(this.speed, 0, 12 * dt * Math.abs(throttle));
      else this.speed = moveToward(this.speed, -3.6, PHYS.PUSH_ACCEL * 0.55 * Math.abs(throttle) * dt);
    } else {
      this.pushing = false;
    }

    if (held.brake) {
      this.speed = moveToward(this.speed, 0, PHYS.BRAKE * dt);
      this.pushing = false;
    }

    // Gravity along the slope. Energy-style scaling keeps ramps from feeling
    // like they inject speed when climbing.
    if (gi.ramp) {
      const gx = -gi.nx / gi.ny, gz = -gi.nz / gi.ny;
      const fx0 = -Math.sin(this.yaw), fz0 = -Math.cos(this.yaw);
      const grad2 = gx * gx + gz * gz;
      const aFwd = (-PHYS.GRAVITY * (gx * fx0 + gz * fz0)) / (1 + grad2) * 1.15;
      this.speed += aFwd * dt;
    }

    // Rolling resistance and aero drag (also stabilise downhill coasting).
    if (!this.pushing && !held.brake) {
      const drag = PHYS.ROLL_FRICTION + Math.abs(this.speed) * PHYS.DRAG * Math.abs(this.speed);
      this.speed = moveToward(this.speed, 0, drag * dt);
    }
    this.speed = clamp(this.speed, -8, PHYS.MAX_SPEED);

    // Steering. Tight at low speed, wider at high speed. Powerslides turn faster.
    const speedNorm = clamp(Math.abs(this.speed) / PHYS.MAX_PUSH_SPEED, 0, 1);
    const turnRate = lerp(2.35, 1.45, speedNorm);
    const pivot = Math.abs(this.speed) < 0.25 ? (throttle > 0.2 ? 0.85 : 0.0) : 1;
    const slideBoost = held.brake ? 1.35 : 1;
    const dirSign = this.speed < 0 ? -1 : 1;
    this.yaw -= steer * turnRate * slideBoost * pivot * clamp(0.35 + Math.abs(this.speed) / 2.5, 0, 1) * dirSign * dt;

    const slideTarget = held.brake && Math.abs(this.speed) > 4 ? -steer * 0.55 : 0;
    this.slideAngle += (slideTarget - this.slideAngle) * (1 - Math.exp(-8 * dt));

    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    let nx = this.x + fx * this.speed * dt;
    let nz = this.z + fz * this.speed * dt;

    // Soft arena bounds.
    const b = this.world.bounds || { minX: -28.5, maxX: 28.5, minZ: -42, maxZ: 48.5 };
    if (nx < b.minX) { nx = b.minX; this.speed *= 0.72; }
    if (nx > b.maxX) { nx = b.maxX; this.speed *= 0.72; }
    if (nz < b.minZ) { nz = b.minZ; this.speed *= 0.72; }
    if (nz > b.maxZ) { nz = b.maxZ; this.speed *= 0.72; }

    let ng = this.world.getGroundInfo(nx, nz);

    // Ramps and platforms have vertical side faces. If the next ground is too
    // high to step onto, slide along whichever axis is open, or stop.
    if (ng.h > this.y + PHYS.STEP_HEIGHT) {
      const gxInfo = this.world.getGroundInfo(nx, this.z);
      const gzInfo = this.world.getGroundInfo(this.x, nz);
      if (gxInfo.h <= this.y + PHYS.STEP_HEIGHT) {
        nz = this.z; ng = gxInfo; this.speed *= 0.86;
      } else if (gzInfo.h <= this.y + PHYS.STEP_HEIGHT) {
        nx = this.x; ng = gzInfo; this.speed *= 0.86;
      } else {
        nx = this.x; nz = this.z; ng = gi; this.speed *= 0.15;
      }
    }

    if (ng.h >= this.y - 0.3) {
      // Stick to the surface.
      const climb = (ng.h - this.y) / dt;
      this.x = nx; this.z = nz; this.y = ng.h;
      this.groundInfo = ng; this.ramp = ng.ramp;
      this.vy = clamp(climb, -14, 16);
      this.grounded = true;
      this.vx = fx * this.speed; this.vz = fz * this.speed;

      // Remember a clean, flat spot to recover to after a bail.
      if (!ng.ramp) {
        this.safeTimer += dt;
        if (this.safeTimer > 0.8 && Math.abs(this.speed) > 0.7) {
          this.safeTimer = 0;
          this.lastSafe = { x: this.x, z: this.z, yaw: this.yaw };
        }
      }
    } else {
      // Left the top of a ramp or a drop. Keep the climb rate as launch speed.
      this.x = nx; this.z = nz;
      this.grounded = false; this.ramp = null; this.groundInfo = null;
      this.airTime = 0; this.airYaw = 0; this.pushing = false;
      this.vx = fx * this.speed; this.vz = fz * this.speed;
      // this.vy holds the climb rate from the previous grounded step. Leaving
      // a ramp lip adds a pop so there is enough air for flips and 360 spins.
      if (gi.ramp && gi.ramp.type !== 'flat' && this.vy > 0.3) {
        const run = clamp(Math.abs(this.speed) / PHYS.MAX_PUSH_SPEED, 0.4, 1.3);
        const basePop = gi.ramp.type === 'quarter' ? PHYS.RAMP_POP_QUARTER : PHYS.RAMP_POP_WEDGE;
        this.vy += basePop * (0.75 + 0.25 * run);
      }
      this.hooks.onLaunch?.(this.vy);
    }
  }

  _ollie() {
    const prevClimb = Math.max(0, this.vy || 0);
    const run = clamp(Math.max(0, this.speed) / PHYS.MAX_PUSH_SPEED, 0, 1.1);
    this.vy = PHYS.OLLIE + PHYS.OLLIE_RUN_BONUS * run + prevClimb * 0.2;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    this.vx = fx * this.speed; this.vz = fz * this.speed;
    this.grounded = false; this.ramp = null; this.groundInfo = null;
    this.airTime = 0; this.airYaw = 0; this.pushing = false;
    this.slideAngle = 0;
    delete this.buffer.ollie;
    this.hooks.onOllie?.(this.vy);
  }

  // ------------------------------------------------------------ manual
  _stepManual(dt) {
    this.manualTime += dt;
    const steer = this.controls.steer;
    const t = this.elapsed;
    // A slow wandering balance that the player corrects with steering.
    const drift = Math.sin(t * 1.7 + this.manualTime * 0.6) * 0.3 + Math.sin(t * 4.1) * 0.18;
    this.manualBalance += (drift - this.manualBalance * 0.5 + steer * 1.85) * dt;
    if (Math.abs(this.manualBalance) > 1) {
      this.manualBalance = clamp(this.manualBalance, -1, 1);
      this._bail(this.noseManual ? 'Lost the nose manual' : 'Lost the manual');
      return;
    }
    if (Math.abs(this.speed) < 1.2) this._endManual();
  }

  _endManual() {
    if (!this.manual) return;
    this.manual = false;
    if (this.manualTime > 0.22) {
      const base = 35 + Math.round(this.manualTime * 65);
      this._registerEntry(this.noseManual ? 'nosemanual' : 'manual', this.noseManual ? 'Nose Manual' : 'Manual', base);
    }
    this.manualTime = 0;
    this.manualBalance = 0;
    if (this.grounded && this.entries.length) this._bank();
  }

  // ------------------------------------------------------------ air
  _stepAir(dt) {
    this.airTime += dt;
    const held = this.controls.held;

    // Flips and shove-its.
    for (const key of ['kickflip', 'heelflip', 'shove', 'shove360']) {
      if (!this.buffer[key]) continue;
      if (this._flipIdle()) {
        const def = FLIP_DEFS[key];
        this.targetRoll += def.roll;
        this.targetYaw += def.yaw;
        this._registerEntry(def.id, def.name, def.points);
        delete this.buffer[key];
      }
    }

    // Spin controls.
    const spin = (held.spinL ? 1 : 0) - (held.spinR ? 1 : 0);
    if (spin !== 0) {
      const dy = spin * PHYS.SPIN_RATE * dt;
      this.yaw += dy;
      this.airYaw += dy;
    }

    // Gravity and integration.
    this.vy -= PHYS.GRAVITY * dt;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.y += this.vy * dt;
    const b = this.world.bounds || { minX: -28.5, maxX: 28.5, minZ: -42, maxZ: 48.5 };
    if (this.x < b.minX) { this.x = b.minX; this.vx = 0; }
    if (this.x > b.maxX) { this.x = b.maxX; this.vx = 0; }
    if (this.z < b.minZ) { this.z = b.minZ; this.vz = 0; }
    if (this.z > b.maxZ) { this.z = b.maxZ; this.vz = 0; }
    this.speed = Math.hypot(this.vx, this.vz);
    this.pushing = false;

    // Try to lock onto a rail before checking ground. A pressed GRIND widens
    // the catch window (magnet); otherwise the trucks catch on the way down.
    if (this._tryGrindCatch(false)) return;
    if (this.buffer.grind && this._tryGrindCatch(true)) return;

    // Landing.
    const gi = this.world.getGroundInfo(this.x, this.z);
    if (this.y <= gi.h + 0.02 && this.vy <= 0.1 && this.airTime > 0.045) {
      this._land(gi);
    }
  }

  _flipIdle() {
    return Math.abs(this.targetRoll - this.boardRoll) < 0.28 && Math.abs(this.targetYaw - this.boardYaw) < 0.28;
  }

  _land(gi) {
    const airTime = this.airTime;
    const impact = -this.vy;
    const rollErr = this._alignError(this.boardRoll, TAU);
    // A deck is symmetric nose-to-tail, so a completed 180 shove-it (yaw = π)
    // is a valid landing. Measure yaw error in 180-degree steps.
    const yawErr = this._alignError(this.boardYaw, Math.PI);

    if (airTime > 0.12 && (rollErr > PHYS.LANDING_ROLL_TOLERANCE || yawErr > PHYS.LANDING_YAW_TOLERANCE)) {
      this._bail(rollErr > yawErr ? 'Landed mid-flip' : 'Landed mid-shove-it');
      return;
    }

    // A spin only counts if the skater comes around close to a 180 step.
    let spinEntry = null;
    const spin = this.airYaw;
    const steps = Math.round(Math.abs(spin) / Math.PI);
    const residual = Math.abs(Math.abs(spin) - steps * Math.PI);
    if (steps >= 1 && residual <= PHYS.SPIN_TOLERANCE) {
      const deg = steps * 180;
      const dir = spin > 0 ? 'Frontside' : 'Backside';
      const base = 80 * steps + (steps > 1 ? 60 * (steps - 1) : 0);
      spinEntry = this._registerEntry(`spin${deg}`, `${dir} ${deg}`, base);
    }

    // Re-project velocity onto the new heading. Spinning to fakie keeps most
    // of the speed; landing sideways loses it.
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    this.speed = this.vx * fx + this.vz * fz;

    this.y = gi.h; this.grounded = true; this.ramp = gi.ramp; this.groundInfo = gi;
    this.vy = 0; this.airTime = 0; this.airYaw = 0;
    this.boardRoll = 0; this.boardYaw = 0; this.targetRoll = 0; this.targetYaw = 0;
    this.slideAngle = 0; this.safeTimer = 0;
    if (!gi.ramp) this.lastSafe = { x: this.x, z: this.z, yaw: this.yaw };
    this.justLanded = true;
    this._bank();
    this.hooks.onLand?.({ airTime, impact, speed: this.speed, spinEntry, x: this.x, y: this.y, z: this.z });
  }

  // ------------------------------------------------------------ grind
  _tryGrindCatch(magnet) {
    const held = this.controls.held;
    const rollErr = this._alignError(this.boardRoll, TAU);
    const yawErr = this._alignError(this.boardYaw, Math.PI);
    if (rollErr > 0.4 || yawErr > 0.4) return false;
    if (!magnet && (this.airTime < 0.07 || this.vy > 0.8)) return false;
    if (magnet && this.airTime < 0.02) return false;

    let best = null;
    for (const rail of this.world.rails) {
      if ((this.railCooldown.get(rail.id) || 0) > 0) continue;
      const dx = this.x - rail.a.x, dz = this.z - rail.a.z;
      const t = (dx * rail.dirXZ.x + dz * rail.dirXZ.y) / rail.lengthXZ;
      if (t < 0.035 || t > 0.965) continue;
      const cx = rail.a.x + rail.dirXZ.x * rail.lengthXZ * t;
      const cz = rail.a.z + rail.dirXZ.y * rail.lengthXZ * t;
      const horiz = Math.hypot(this.x - cx, this.z - cz);
      const railY = rail.yAt(t);
      const targetY = railY - 0.1; // root sits 0.1 m below the rail top
      const dy = this.y - targetY;
      if (magnet) {
        if (horiz > PHYS.GRIND_MAGNET_DIST || dy < -0.35 || dy > 0.95) continue;
      } else {
        if (horiz > PHYS.GRIND_CATCH_DIST || dy < -0.15 || dy > 0.65) continue;
      }
      const score = horiz + Math.abs(dy) * 0.5;
      if (!best || score < best.score) best = { rail, t, cx, cz, railY, score };
    }
    if (!best) return false;
    this._lockGrind(best, magnet);
    return true;
  }

  _lockGrind(hit, magnet) {
    const rail = hit.rail;
    const along = this.vx * rail.dirXZ.x + this.vz * rail.dirXZ.y;
    const dir = along >= 0 ? 1 : -1;
    const speed = Math.max(2.3, Math.hypot(this.vx, this.vz) * (magnet ? 0.86 : 0.94));
    const held = this.controls.held;
    const boardslide = Boolean(held.spinL || held.spinR);
    const fx = rail.dirXZ.x * dir, fz = rail.dirXZ.y * dir;
    this.yaw = Math.atan2(-fx, -fz);
    this.x = hit.cx; this.z = hit.cz; this.y = hit.railY - 0.1;
    this.vx = fx * speed; this.vz = fz * speed; this.vy = 0; this.speed = speed;
    this.grounded = false; this.ramp = null; this.groundInfo = null;
    this.airTime = 0; this.airYaw = 0; this.pushing = false; this.slideAngle = 0;
    this.boardRoll = 0; this.targetRoll = 0;
    if (boardslide) { this.boardYaw = Math.PI / 2; this.targetYaw = Math.PI / 2; }
    else { this.boardYaw = 0; this.targetYaw = 0; }

    const name = boardslide ? 'Boardslide' : rail.kind === 'ledge' ? '5-0 Grind' : '50-50 Grind';
    const entry = this._registerEntry(boardslide ? 'boardslide' : 'grind', name, 100);
    this.grind = {
      rail, t: hit.t, dir, speed, time: 0, balance: 0.15 * Math.sin(this.elapsed * 1.3 + rail.id),
      balanceSeed: rail.id * 1.9 + 0.7, boardslide, entry, name
    };
    delete this.buffer.grind;
    this.hooks.onGrindStart?.({ rail, boardslide, entry, speed });
  }

  _stepGrind(dt) {
    const g = this.grind;
    const rail = g.rail;
    const held = this.controls.held;
    g.time += dt;
    g.t += g.dir * g.speed * dt / rail.lengthXZ;

    // Slow down slightly; grinds should not feel like a free speed boost.
    g.speed = moveToward(g.speed, 2.2, 0.5 * dt);

    // Balance: steer against the drift to stay on.
    const t = this.elapsed;
    const noise = Math.sin(t * 2.2 + g.balanceSeed) * 0.46 + Math.sin(t * 5.1 + g.balanceSeed * 1.6) * 0.2;
    g.balance += (noise - g.balance * 0.56 + this.controls.steer * 1.8) * dt;
    if (Math.abs(g.balance) > 1) {
      g.balance = clamp(g.balance, -1, 1);
      this.hooks.onGrindEnd?.({ duration: g.time, rail, boardslide: g.boardslide, bailed: true });
      this._bail('Lost balance on the grind');
      return;
    }

    if (g.t >= 1 || g.t <= 0) {
      this._leaveGrind(false);
      return;
    }
    if (this.buffer.ollie > 0) {
      delete this.buffer.ollie;
      this._leaveGrind(true);
      return;
    }

    const tc = clamp(g.t, 0, 1);
    const railY = rail.yAt(tc);
    this.x = rail.a.x + (rail.b.x - rail.a.x) * tc;
    this.z = rail.a.z + (rail.b.z - rail.a.z) * tc;
    this.y = railY - 0.1;
    const fx = rail.dirXZ.x * g.dir, fz = rail.dirXZ.y * g.dir;
    this.vx = fx * g.speed; this.vz = fz * g.speed; this.speed = g.speed;

    const base = Math.round((100 + g.time * 72) * (g.boardslide ? 1.3 : rail.kind === 'ledge' ? 1.12 : 1));
    g.entry.base = base;
    g.entry.points = Math.round(base * g.entry.mult);
  }

  _leaveGrind(popped) {
    const g = this.grind;
    const fx = g.rail.dirXZ.x * g.dir, fz = g.rail.dirXZ.y * g.dir;
    this.yaw = Math.atan2(-fx, -fz);
    this.vx = fx * g.speed; this.vz = fz * g.speed; this.speed = g.speed;
    this.grounded = false; this.airTime = 0; this.airYaw = 0;
    this.vy = popped ? PHYS.OLLIE * 0.92 + 0.06 * g.speed : 3.9 + 0.05 * g.speed;
    this.boardRoll = 0; this.targetRoll = 0;
    this.boardYaw = 0; this.targetYaw = 0;
    this.railCooldown.set(g.rail.id, 0.5);
    this.grind = null;
    this.hooks.onGrindEnd?.({ duration: g.time, rail: g.rail, boardslide: g.boardslide, points: g.entry.points, popped });
  }

  // ------------------------------------------------------------ HUD helpers
  get pendingPoints() {
    return this.entries.reduce((sum, e) => sum + e.points, 0);
  }

  get nextMultiplier() {
    return 1 + 0.5 * (this.chain + this.entries.length);
  }

  get status() {
    if (this.bailTime >= 0) return 'BAILED';
    if (this.grind) return this.grind.boardslide ? 'BOARDSLIDE' : 'GRINDING';
    if (!this.grounded) return this.airTime > 0.28 ? 'AIRBORNE' : 'POPPING';
    if (this.manual) return this.noseManual ? 'NOSE MANUAL' : 'MANUAL';
    if (this.controls.held.brake && Math.abs(this.speed) > 4) return 'POWERSLIDE';
    if (this.pushing) return 'PUSHING';
    return Math.abs(this.speed) > 0.4 ? 'ROLLING' : 'READY';
  }

  getVisualState() {
    return {
      x: this.x, y: this.y, z: this.z, yaw: this.yaw,
      speed: this.speed, vy: this.vy, grounded: this.grounded, airTime: this.airTime,
      steer: this.controls.steer, pushing: this.pushing, pushPhase: this.pushPhase,
      manual: this.manual, noseManual: this.noseManual, grinding: Boolean(this.grind),
      balance: this.grind ? this.grind.balance : this.manualBalance,
      slideAngle: this.slideAngle, boardRoll: this.boardRoll, boardYaw: this.boardYaw,
      bailTime: this.bailTime, elapsed: this.elapsed
    };
  }
}
