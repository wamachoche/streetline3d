// Headless physics checks. Run with: node tests/physics.test.mjs
// Uses a small analytic mock of Harbor Plaza so physics is tested without a browser.
import assert from 'node:assert/strict';
import { SkatePhysics, PHYS } from '../src/player/SkatePhysics.js';

const TAU = Math.PI * 2;

function makeWorld() {
  // Flat plaza plus a wedge launch ramp and a half-pipe-ish quarter at the edge.
  const ramps = [
    { id: 0, type: 'wedge', x: 0, z: 14, w: 6.4, l: 4.2, h: 1.25, yaw: Math.PI },
    { id: 1, type: 'quarter', x: -19.5, z: 12, w: 11, l: 4, h: 2.0, yaw: Math.PI }
  ];
  const world = {
    bounds: { minX: -28.5, maxX: 28.5, minZ: -42, maxZ: 48.5 },
    rails: [
      {
        id: 0, name: 'Mock Rail', kind: 'rail', width: 0.5,
        a: { x: 7, y: 0.78, z: 14.5 }, b: { x: 7, y: 0.78, z: 2.5 },
        dirXZ: { x: 0, y: -1 }, lengthXZ: 12, yAt: (t) => 0.78
      },
      {
        id: 1, name: 'Mock Ledge', kind: 'ledge', width: 0.6,
        a: { x: -6.8, y: 0.5, z: 27 }, b: { x: -6.8, y: 0.5, z: 12 },
        dirXZ: { x: 0, y: -1 }, lengthXZ: 15, yAt: () => 0.5
      }
    ],
    getGroundInfo(x, z) {
      let h = 0, ramp = null, nx = 0, ny = 1, nz = 0;
      for (const r of ramps) {
        const dx = x - r.x, dz = z - r.z;
        const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
        const lx = dx * c - dz * s, lz = dx * s + dz * c;
        if (Math.abs(lx) <= r.w / 2 && Math.abs(lz) <= r.l / 2) {
          const t = lz / r.l + 0.5;
          const hh = r.type === 'quarter' ? r.h * t * t : r.h * t;
          const dph = r.type === 'quarter' ? 2 * t : 1;
          const k = r.h * dph / r.l;
          nx = -k * s; ny = 1; nz = -k * c;
          const inv = 1 / Math.hypot(nx, ny, nz); nx *= inv; ny *= inv; nz *= inv;
          if (!ramp || hh > h) { h = hh; ramp = r; }
        }
      }
      return { h, ramp, nx, ny, nz };
    }
  };
  return world;
}

function makeSim(world, start = { x: 0, z: 31.5, yaw: 0 }) {
  const events = [];
  const hooks = {};
  for (const key of ['onTrick', 'onBank', 'onBail', 'onLand', 'onOllie', 'onGrindStart', 'onGrindEnd', 'onRespawn', 'onLaunch']) {
    hooks[key] = (a) => events.push({ type: key, a });
  }
  const p = new SkatePhysics(world, hooks);
  p.reset(start);
  let t = 0;
  const step = (sec, controls = {}, opts = {}) => {
    const n = Math.max(1, Math.round(sec / (1 / 120)));
    const dt = sec / n;
    for (let i = 0; i < n; i++) {
      if (opts.queue && i === 0) opts.queue.forEach((a) => p.queue(a));
      p.setControls(controls.steer || 0, controls.throttle || 0, controls.held || {});
      p.step(dt, t); t += dt;
    }
  };
  return { p, events, step };
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { console.error('FAIL  ' + name + '\n      ' + err.message); process.exitCode = 1; }
}

const world = makeWorld();

test('push accelerates and rolling friction slows the board', () => {
  const { p, step } = makeSim(world, { x: 12, z: 45, yaw: 0 });
  step(1.0, { throttle: 1 });
  assert.ok(p.speed > 6, `expected speed > 6, got ${p.speed}`);
  const v = p.speed;
  step(3.0, {});
  assert.ok(p.speed < v && p.speed > 0, `coast should slow: ${v} -> ${p.speed}`);
});

test('ollie lifts off and lands clean with no tricks', () => {
  const { p, step, events } = makeSim(world, { x: 0, z: 36, yaw: 0 });
  step(0.8, { throttle: 1 });
  step(1.2, {}, { queue: ['ollie'] });
  assert.ok(p.grounded, 'should be back on the ground');
  assert.ok(events.some((e) => e.type === 'onOllie'));
  assert.ok(events.some((e) => e.type === 'onLand'));
  assert.ok(!events.some((e) => e.type === 'onBail'));
});

test('kickflip registers, banks and pays 100 points on a clean landing', () => {
  const { p, step, events } = makeSim(world, { x: 0, z: 36, yaw: 0 });
  step(0.8, { throttle: 1 });
  step(0.05, {}, { queue: ['ollie'] });
  step(0.03, {}, { queue: ['kickflip'] });
  step(1.0, {});
  const trick = events.find((e) => e.type === 'onTrick');
  const bank = events.find((e) => e.type === 'onBank');
  assert.ok(trick && trick.a.id === 'kickflip', 'kickflip trick event missing');
  assert.ok(bank && bank.a.total === 100, `expected bank 100, got ${bank?.a.total}`);
  assert.ok(!events.some((e) => e.type === 'onBail'), 'should not bail');
  assert.ok(p.grounded);
});

test('late heelflip bails with "Landed mid-flip" and loses the combo', () => {
  const { p, step, events } = makeSim(world, { x: 12, z: 42, yaw: 0 });
  step(0.8, { throttle: 1 });
  step(0.05, {}, { queue: ['ollie'] });
  // Wait until just before touchdown, then start the flip too late to finish.
  step(0.44, {});
  step(0.1, {}, { queue: ['heelflip'] });
  step(0.3, {});
  const bail = events.find((e) => e.type === 'onBail');
  assert.ok(bail, 'expected a bail event');
  assert.match(bail.a, /mid-flip|mid-shove/);
  assert.ok(!events.some((e) => e.type === 'onBank'));
  assert.ok(p.chain === 0);
});

test('kickflip into a 360 spin multiplies the spin and lands clean', () => {
  // A 360 needs real air: set up a high ramp-style launch at a clear spot.
  const { p, step, events } = makeSim(world, { x: 12, z: 42, yaw: 0 });
  p.grounded = false; p.ramp = null; p.groundInfo = null;
  p.y = 1.0; p.airTime = 0.05; p.vy = 17.0; p.vx = 0; p.vz = -6.0; p.speed = 6.0; p.airYaw = 0;
  p.queue('kickflip');
  // Spin left through 360 degrees, then release before landing.
  step(0.05, { held: { spinL: true } });
  step(TAU / PHYS.SPIN_RATE, { held: { spinL: true } });
  step(2.2, {});
  assert.ok(!events.some((e) => e.type === 'onBail'), 'bail: ' + JSON.stringify(events.filter((e) => e.type === 'onBail')));
  const bank = events.find((e) => e.type === 'onBank');
  assert.ok(bank, 'expected a bank');
  // kickflip 100 + FS 360 (base 220) at x1.5 = 330 -> 430
  assert.equal(bank.a.total, 430, JSON.stringify(bank.a));
  assert.ok(bank.a.entries.some((e) => e.id === 'spin360'));
});

test('holding SPIN off the launch ramp lands a 360 for the Trick Master call', () => {
  const { p, step, events } = makeSim(world, { x: 0, z: 24.5, yaw: 0 });
  let launched = false, maxY = 0;
  // Push straight up the center launch ramp with SPIN held from take-off.
  for (let i = 0; i < 600; i++) {
    step(1 / 120, { throttle: 1, held: { spinR: true } });
    maxY = Math.max(maxY, p.y);
    if (!launched && !p.grounded && p.airTime === 0) launched = true;
    if (launched && (p.grounded || p.bailTime >= 0)) break;
  }
  assert.ok(launched, 'expected to launch off the ramp');
  assert.ok(maxY > 2, `expected real air off the ramp lip, maxY=${maxY.toFixed(2)}`);
  assert.ok(!events.some((e) => e.type === 'onBail'), 'spin landing should be clean');
  const spin = events.find((e) => e.type === 'onTrick' && e.a.id === 'spin360');
  assert.ok(spin, 'expected the ramp air to fit a 360 spin: ' + JSON.stringify(events.filter((e) => e.type === 'onTrick')));
  const bank = events.find((e) => e.type === 'onBank');
  assert.ok(bank && bank.a.entries.some((e) => e.id === 'spin360'), 'spin360 should bank');
});

test('holding SPIN off the half-pipe quarter lands a 360 with air to spare', () => {
  // Same quarter profile as Harbor Plaza's half-pipe, approached from its open side.
  const pipeWorld = makeWorld();
  pipeWorld.getGroundInfo = ((base) => (x, z) => base.call(pipeWorld, x, z))(pipeWorld.getGroundInfo);
  const { p, step, events } = makeSim(pipeWorld, { x: -19.5, z: 17.5, yaw: 0 });
  let launched = false, maxY = 0;
  for (let i = 0; i < 700; i++) {
    step(1 / 120, { throttle: 1, held: { spinL: true } });
    maxY = Math.max(maxY, p.y);
    if (!launched && !p.grounded && p.airTime === 0) launched = true;
    if (launched && (p.grounded || p.bailTime >= 0)) break;
  }
  assert.ok(launched, 'expected to launch off the quarter pipe');
  assert.ok(maxY > 2.9, `expected height above the 2 m coping, maxY=${maxY.toFixed(2)}`);
  assert.ok(!events.some((e) => e.type === 'onBail'), 'quarter-pipe spin should land clean');
  assert.ok(events.some((e) => e.type === 'onTrick' && e.a.id === 'spin360'), 'expected a 360 spin entry');
});

test('combo window chains landed tricks and expires after the window', () => {
  const { p, step, events } = makeSim(world, { x: 12, z: 45, yaw: 0 });
  // Use a clear stretch; first trick.
  step(0.7, { throttle: 1 });
  step(0.05, {}, { queue: ['ollie'] });
  step(0.03, {}, { queue: ['kickflip'] });
  step(0.8, {});
  let banks = events.filter((e) => e.type === 'onBank');
  assert.equal(banks.length, 1);
  assert.equal(banks[0].a.total, 100);
  // Second trick inside the 2.6 s window: multiplier 1.5.
  step(0.05, {}, { queue: ['ollie'] });
  step(0.03, {}, { queue: ['shove'] });
  step(0.8, {});
  banks = events.filter((e) => e.type === 'onBank');
  assert.equal(banks.length, 2);
  assert.equal(banks[1].a.total, 120, `shove 80 * 1.5 expected 120, got ${banks[1].a.total}`);
  assert.equal(p.chain, 2);
  // Let the window expire.
  step(3.2, {});
  assert.equal(p.chain, 0, 'combo should expire');
});

test('ramp launch converts forward speed into air and allows a big air trick', () => {
  const { p, step, events } = makeSim(world, { x: 0, z: 26, yaw: 0 });
  step(1.5, { throttle: 1 });
  let maxY = 0, wasAir = false;
  for (let i = 0; i < 360; i++) {
    const air = !p.grounded;
    if (air) wasAir = true;
    maxY = Math.max(maxY, p.y);
    if (air && p.vy > 0 && !events.some((e) => e.type === 'onTrick')) p.queue('kickflip');
    step(1 / 120, { throttle: 1 });
    if (wasAir && p.grounded) break;
  }
  assert.ok(wasAir, 'ramp should launch the skater');
  assert.ok(maxY > 1.25, `expected to fly above ramp top, maxY=${maxY}`);
  assert.ok(events.some((e) => e.type === 'onLand'), 'should land after the ramp');
});

test('ollie onto a handrail locks a 50-50 grind and banks on landing', () => {
  const { p, step, events } = makeSim(world, { x: 7, z: 18.5, yaw: 0 });
  // Push toward the rail start, ollie, then let the trucks catch on the way down.
  step(0.7, { throttle: 1 });
  step(0.05, {}, { queue: ['ollie'] });
  let locked = false;
  for (let i = 0; i < 240 && !locked; i++) {
    step(1 / 120, {});
    locked = Boolean(p.grind);
  }
  assert.ok(locked, `expected a grind lock, pos=(${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)})`);
  const start = events.find((e) => e.type === 'onGrindStart');
  assert.ok(start && start.a.rail.name === 'Mock Rail');
  assert.equal(start.a.entry.name, '50-50 Grind');
  // Balance the grind with gentle steering, ride it to the end, then land.
  let ended = false;
  for (let i = 0; i < 720 && !ended; i++) {
    const bal = p.grind ? p.grind.balance : 0;
    step(1 / 120, { steer: p.grind ? Math.max(-1, Math.min(1, -bal * 1.8)) : 0 });
    ended = events.some((e) => e.type === 'onGrindEnd');
  }
  step(0.9, {});
  assert.ok(events.some((e) => e.type === 'onGrindEnd'), 'expected grind to end');
  const bank = events.filter((e) => e.type === 'onBank').pop();
  assert.ok(bank && bank.a.total >= 100, `expected a bank >= 100, got ${bank?.a.total}`);
  assert.ok(!events.some((e) => e.type === 'onBail'), 'should not bail: ' + JSON.stringify(events.filter((e) => e.type === 'onBail')));
});

test('holding SPIN while locking a rail produces a Boardslide', () => {
  const { p, step, events } = makeSim(world, { x: 7, z: 18.5, yaw: 0 });
  step(0.7, { throttle: 1 });
  step(0.05, {}, { queue: ['ollie'] });
  let locked = false;
  for (let i = 0; i < 240 && !locked; i++) {
    const bal = p.grind ? p.grind.balance : 0;
    step(1 / 120, { held: { spinL: !p.grind }, steer: p.grind ? Math.max(-1, Math.min(1, -bal * 1.8)) : 0 });
    locked = Boolean(p.grind);
  }
  assert.ok(locked, 'expected a grind lock');
  const start = events.find((e) => e.type === 'onGrindStart');
  assert.equal(start.a.entry.id, 'boardslide');
  assert.equal(start.a.boardslide, true);
  let ended = false;
  for (let i = 0; i < 720 && !ended; i++) {
    const bal = p.grind ? p.grind.balance : 0;
    step(1 / 120, { steer: p.grind ? Math.max(-1, Math.min(1, -bal * 1.8)) : 0 });
    ended = events.some((e) => e.type === 'onGrindEnd');
  }
  step(0.9, {});
});

test('manual builds an entry, banks on release and can be chained', () => {
  const { p, step, events } = makeSim(world, { x: 12, z: 45, yaw: 0 });
  step(1.2, { throttle: 1 });
  // Hold manual for ~0.8 s, steering lightly to stay balanced.
  for (let i = 0; i < 96; i++) {
    step(1 / 120, { held: { manual: true }, steer: Math.max(-1, Math.min(1, -p.manualBalance * 1.4)) });
  }
  assert.ok(p.manual, 'manual should still be active');
  step(0.05, {});
  assert.ok(events.some((e) => e.type === 'onTrick' && e.a.id === 'manual'), 'manual entry missing');
  const bank = events.find((e) => e.type === 'onBank');
  assert.ok(bank && bank.a.total > 30, `manual bank expected, got ${bank?.a.total}`);
  assert.ok(!events.some((e) => e.type === 'onBail'));
});

test('grind magnet catches a rail when GRIND is pressed close by', () => {
  const { p, step, events } = makeSim(world, { x: 6.2, z: 13.8, yaw: -0.2 });
  // Direct setup: place the skater in the air next to the rail on its line.
  p.grounded = false; p.airTime = 0.2; p.vy = -1; p.y = 0.9; p.x = 6.35; p.z = 12.5;
  p.vx = 0.5; p.vz = -6; p.yaw = 0.05; p.airYaw = 0;
  p.queue('grind');
  let locked = false;
  for (let i = 0; i < 30 && !locked; i++) { step(1 / 120, {}); locked = Boolean(p.grind); }
  assert.ok(locked, 'magnet should lock on');
  assert.ok(events.some((e) => e.type === 'onGrindStart'));
});

test('bail recovery respawns at a safe checkpoint and restores control', () => {
  const { p, step, events } = makeSim(world, { x: 0, z: 36, yaw: 0 });
  step(2.5, { throttle: 1 }); // reach the checkpoint distance
  step(0.05, {}, { queue: ['ollie'] });
  step(0.03, {}, { queue: ['kickflip'] });
  step(0.08, {});
  // Force a mid-air bail to exercise recovery timing.
  p._bail('Test crash');
  assert.ok(p.bailTime >= 0);
  step(1.2, {});
  assert.ok(events.some((e) => e.type === 'onRespawn'));
  assert.ok(p.bailTime < 0 && p.grounded, 'should be riding again');
  assert.equal(p.speed, 0);
});

console.log(`\n${passed} physics checks passed.`);
