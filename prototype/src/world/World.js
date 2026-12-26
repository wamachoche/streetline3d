// Harbor Plaza — the first STREETLINE 3D world. Built entirely at runtime so the
// project has no binary scene files. Ramps are analytic height fields; rails are
// line segments that the physics queries for grind locks.
import * as THREE from 'three';
import {
  makeAsphaltTexture, makeConcreteTexture, makeCorrugatedTexture,
  makeFacadeTextures, makeFloorDecalTexture, makeGlowTexture, makeRainTexture,
  makeSignTexture, mulberry32
} from './textures.js';

export const START = { x: 0, y: 0, z: 31.5, yaw: 0 };
export const BOUNDS = { minX: -28.5, maxX: 28.5, minZ: -42.0, maxZ: 48.5 };
const UP = new THREE.Vector3(0, 1, 0);
const RAIN_GRAY = new THREE.Color('#5f6a78');

const TIME_PRESETS = {
  dawn: {
    top: '#1b3464', bottom: '#ffb27d', sun: '#ffd6ad', fog: '#d59f8c',
    hemiSky: '#9eb9e8', hemiGround: '#6a5446', hemiInt: 0.85, sunInt: 2.3,
    sunDir: [-0.38, 0.25, 0.72], exposure: 1.04, night: 0.22, ambient: 0.35
  },
  day: {
    top: '#1f69c9', bottom: '#bde4ff', sun: '#fff4df', fog: '#b7d7ef',
    hemiSky: '#bcd8ff', hemiGround: '#72695c', hemiInt: 1.02, sunInt: 2.9,
    sunDir: [0.3, 0.86, 0.36], exposure: 0.94, night: 0.0, ambient: 0.35
  },
  dusk: {
    top: '#15204d', bottom: '#ff8a58', sun: '#ffb36b', fog: '#d78b73',
    hemiSky: '#8d9bd8', hemiGround: '#6a4b3f', hemiInt: 0.82, sunInt: 2.65,
    sunDir: [-0.34, 0.27, 0.74], exposure: 1.05, night: 0.52, ambient: 0.35
  },
  night: {
    top: '#030612', bottom: '#122142', sun: '#b8d0ff', fog: '#0d172b',
    hemiSky: '#354c80', hemiGround: '#121620', hemiInt: 0.6, sunInt: 1.05,
    sunDir: [0.32, 0.72, -0.32], exposure: 1.08, night: 1.0, ambient: 0.4
  }
};

const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */`
  uniform vec3 uTop;
  uniform vec3 uBottom;
  uniform vec3 uSunColor;
  uniform vec3 uFogColor;
  uniform vec3 uSunDir;
  uniform float uNight;
  uniform float uTime;
  varying vec3 vDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(11.3, 7.1); a *= 0.5; }
    return v;
  }
  void main() {
    vec3 d = normalize(vDir);
    vec3 sd = normalize(uSunDir);
    float sunDot = max(dot(d, sd), 0.0);
    vec3 col = mix(uBottom, uTop, pow(clamp(d.y + 0.025, 0.0, 1.0), 0.5));
    col += uSunColor * (smoothstep(0.99945, 0.99975, sunDot) * 5.0 + pow(sunDot, 160.0) * 0.65 + pow(sunDot, 16.0) * 0.14);

    // Layered cloud deck.
    float band = smoothstep(0.015, 0.2, d.y) * (1.0 - smoothstep(0.42, 0.8, d.y));
    vec2 cp = d.xz / (d.y + 0.32) * 1.35 + vec2(uTime * 0.005, 0.0);
    float c = fbm(cp * 1.3);
    float cl = smoothstep(0.5, 0.77, c) * band;
    vec3 litCloud = mix(vec3(0.32, 0.37, 0.5), uSunColor * 1.15 + vec3(0.18), 0.25 + smoothstep(0.75, 1.0, sunDot) * 0.75);
    vec3 nightCloud = vec3(0.055, 0.075, 0.14);
    litCloud = mix(litCloud, nightCloud, uNight * 0.8);
    col = mix(col, litCloud, cl * 0.74);

    // Stars only at night.
    vec2 sp = d.xz / (d.y + 0.18) * 27.0;
    float star = step(0.977, hash21(floor(sp))) * smoothstep(0.44, 0.05, length(fract(sp) - 0.5));
    col += vec3(0.8, 0.9, 1.0) * star * smoothstep(0.02, 0.25, d.y) * uNight * 1.7;

    // Haze at the horizon.
    col = mix(col, uFogColor, pow(1.0 - clamp(d.y, 0.0, 1.0), 7.0) * 0.62);
    gl_FragColor = vec4(col, 1.0);
  }
`;

function makeEnvFromPreset(p) {
  return {
    top: new THREE.Color(p.top), bottom: new THREE.Color(p.bottom), sun: new THREE.Color(p.sun),
    fog: new THREE.Color(p.fog), hemiSky: new THREE.Color(p.hemiSky), hemiGround: new THREE.Color(p.hemiGround),
    hemiInt: p.hemiInt, sunInt: p.sunInt, sunDir: new THREE.Vector3(...p.sunDir).normalize(),
    exposure: p.exposure, night: p.night, ambient: p.ambient
  };
}

export class World {
  constructor(game, scene, settings) {
    this.game = game;
    this.scene = scene;
    this.settings = settings;
    this.root = new THREE.Group();
    this.root.name = 'HarborPlaza';
    scene.add(this.root);

    this.ramps = [];
    this.rails = [];
    this.coins = [];
    this.gates = [];
    this.hazards = [];
    this.peds = [];
    this.cars = [];
    this.flags = [];
    this.facadeMats = [];
    this.lampSprites = [];
    this.gateProgress = 0;
    this.gatesActive = false;
    this.hazardsActive = false;
    this.coinsActive = false;
    this.elapsed = 0;
    this.hazardTime = 0;
    this.quality = 'medium';

    const preset = TIME_PRESETS[settings.timeOfDay] || TIME_PRESETS.dusk;
    this.env = makeEnvFromPreset(preset);
    this.envTarget = makeEnvFromPreset(preset);
    this.rainBlend = settings.weather === 'rain' ? 1 : 0;
    this.rainTarget = this.rainBlend;
    this._c1 = new THREE.Color();
    this._c2 = new THREE.Color();
    this._c3 = new THREE.Color();

    this._initMaterials();
    this._initSky();
    this._initLights();
    this._initGround();
    this._initRamps();
    this._initRails();
    this._initCity();
    this._initProps();
    this._initCoins();
    this._initGates();
    this._initHazards();
    this._initLife();
    this._initRain();

    this.scene.fog = new THREE.Fog(this.env.fog.getHex(), 46, 160);
    this.setQuality(settings.quality || 'medium');
    this.applyTimePreset(settings.timeOfDay || 'dusk', true);
    this.applyWeather(settings.weather || 'clear', true);
  }

  // ============================================================ MATERIALS
  _initMaterials() {
    const asphalt = makeAsphaltTexture(); asphalt.repeat.set(34, 34);
    const plaza = makeConcreteTexture('#9a9790'); plaza.repeat.set(10, 16);
    const sidewalk = makeConcreteTexture('#aca79d'); sidewalk.repeat.set(1.3, 42);
    const ramp = makeConcreteTexture('#8e9296'); ramp.repeat.set(2.4, 2.2);
    const ledge = makeConcreteTexture('#c9c5ba'); ledge.repeat.set(1.6, 4);
    const wall = makeConcreteTexture('#777b80'); wall.repeat.set(2, 2);
    const corrugated = makeCorrugatedTexture(); corrugated.repeat.set(3, 1.5);

    this.tex = { asphalt, plaza, sidewalk, ramp, ledge, wall, corrugated, glow: makeGlowTexture(), rain: makeRainTexture() };
    this.mats = {
      asphalt: new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.95, metalness: 0.02 }),
      plaza: new THREE.MeshStandardMaterial({ map: plaza, roughness: 0.86, metalness: 0.03 }),
      sidewalk: new THREE.MeshStandardMaterial({ map: sidewalk, roughness: 0.9, metalness: 0.01 }),
      ramp: new THREE.MeshStandardMaterial({ map: ramp, roughness: 0.8, metalness: 0.03, side: THREE.DoubleSide }),
      rampSide: new THREE.MeshStandardMaterial({ color: '#6c7075', roughness: 0.88, side: THREE.DoubleSide }),
      ledge: new THREE.MeshStandardMaterial({ map: ledge, roughness: 0.82, metalness: 0.02 }),
      wall: new THREE.MeshStandardMaterial({ map: wall, roughness: 0.9 }),
      corrugated: new THREE.MeshStandardMaterial({ map: corrugated, roughness: 0.58, metalness: 0.45 }),
      metal: new THREE.MeshStandardMaterial({ color: '#aab2ba', roughness: 0.32, metalness: 0.9 }),
      rail: new THREE.MeshStandardMaterial({ color: '#e5c34b', roughness: 0.28, metalness: 0.86, emissive: '#2a2100', emissiveIntensity: 0.35 }),
      dark: new THREE.MeshStandardMaterial({ color: '#161a20', roughness: 0.72, metalness: 0.25 }),
      roof: new THREE.MeshStandardMaterial({ color: '#34383f', roughness: 0.94 }),
      wood: new THREE.MeshStandardMaterial({ color: '#7c5b3a', roughness: 0.82 }),
      paint: new THREE.MeshStandardMaterial({ color: '#d9d2bc', roughness: 0.85 }),
      roadLine: new THREE.MeshStandardMaterial({ color: '#c7c2b2', roughness: 0.9 }),
      tree: new THREE.MeshStandardMaterial({ color: '#3f5b3d', roughness: 0.92, flatShading: true }),
      trunk: new THREE.MeshStandardMaterial({ color: '#5b4635', roughness: 0.95 })
    };
    this.lampMat = new THREE.MeshStandardMaterial({ color: '#24272c', emissive: '#ffc77a', emissiveIntensity: 0.05, roughness: 0.4 });
    this.lampSpriteMat = new THREE.SpriteMaterial({ map: this.tex.glow, color: '#ffd08a', transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false });
    this.coinGlowMat = new THREE.SpriteMaterial({ map: this.tex.glow, color: '#ffc857', transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false });
  }

  // ============================================================ SKY & LIGHTS
  _initSky() {
    this.skyUniforms = {
      uTop: { value: new THREE.Color() }, uBottom: { value: new THREE.Color() },
      uSunColor: { value: new THREE.Color() }, uFogColor: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uNight: { value: 0 }, uTime: { value: 0 }
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 18), mat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -100;
    this.scene.add(this.sky);
  }

  _initLights() {
    this.hemi = new THREE.HemisphereLight(0x9bb7e6, 0x6a5345, 0.82);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xffb36b, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -42;
    this.sun.shadow.camera.right = 42;
    this.sun.shadow.camera.top = 56;
    this.sun.shadow.camera.bottom = -56;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 210;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.035;
    this.scene.add(this.sun);
    this.sun.target.position.set(0, 0, 2);
    this.scene.add(this.sun.target);
  }

  // ============================================================ GROUND
  _initGround() {
    const m = this.mats;

    const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(280, 280), m.asphalt);
    asphalt.rotation.x = -Math.PI / 2;
    asphalt.position.y = -0.045;
    asphalt.receiveShadow = true;
    this.root.add(asphalt);

    const plaza = new THREE.Mesh(new THREE.PlaneGeometry(61, 100), m.plaza);
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.set(0, 0, 2);
    plaza.receiveShadow = true;
    this.root.add(plaza);

    // Sidewalk strips behind the plaza barriers.
    for (const side of [-1, 1]) {
      const sw = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 140), m.sidewalk);
      sw.rotation.x = -Math.PI / 2;
      sw.position.set(side * 31.8, 0.055, 2);
      sw.receiveShadow = true;
      this.root.add(sw);

      // Road edge lines.
      const edge = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 132), m.roadLine);
      edge.rotation.x = -Math.PI / 2;
      edge.position.set(side * 34.05, -0.03, 2);
      this.root.add(edge);
      const centre = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 5), m.paint);
      centre.rotation.x = -Math.PI / 2;
      centre.position.set(side * 36.9, -0.03, 2);
      this.root.add(centre);
    }
    // Dashed lane marks (instanced so it stays one draw call).
    const dashGeo = new THREE.PlaneGeometry(0.12, 2.2);
    const dashes = new THREE.InstancedMesh(dashGeo, m.paint, 64);
    const dummy = new THREE.Object3D();
    let di = 0;
    for (const side of [-1, 1]) {
      for (let z = -62; z <= 66; z += 4.2) {
        dummy.position.set(side * 36.9, -0.03, z);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.updateMatrix();
        dashes.setMatrixAt(di++, dummy.matrix);
      }
    }
    dashes.count = di;
    this.root.add(dashes);

    // Painted skate lane markings.
    for (const x of [-4.4, 4.4]) {
      for (const [z0, z1] of [[22, 29.5], [1.5, 7.5]]) {
        const line = new THREE.Mesh(new THREE.PlaneGeometry(0.12, z1 - z0), new THREE.MeshStandardMaterial({ color: '#d1c9a5', roughness: 0.9 }));
        line.rotation.x = -Math.PI / 2;
        line.position.set(x, 0.012, (z0 + z1) / 2);
        line.receiveShadow = true;
        this.root.add(line);
      }
    }
    const chevGeo = new THREE.BufferGeometry();
    const chevPts = [];
    for (let i = 0; i < 3; i++) {
      const z = 29.0 - i * 1.1, w = 1.1;
      chevPts.push(-w, 0.012, z, 0, 0.012, z - 0.7, w, 0.012, z, w, 0.012, z, 0, 0.012, z - 0.7, -w, 0.012, z);
    }
    chevGeo.setAttribute('position', new THREE.Float32BufferAttribute(chevPts, 3));
    chevGeo.computeVertexNormals();
    this.root.add(new THREE.Mesh(chevGeo, new THREE.MeshStandardMaterial({ color: '#d8ff3e', roughness: 0.8, side: THREE.DoubleSide })));

    // Plaza logo decal.
    const decal = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 7),
      new THREE.MeshBasicMaterial({ map: makeFloorDecalTexture(), transparent: true, opacity: 0.86, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
    );
    decal.rotation.x = -Math.PI / 2;
    decal.position.set(0, 0.018, 25.2);
    this.root.add(decal);

    // Manhole covers.
    const manGeo = new THREE.CylinderGeometry(0.52, 0.52, 0.025, 24);
    for (const [x, z] of [[-11, 21], [12.5, 1.5], [-15.5, -29], [9.5, 24], [22.5, 26]]) {
      const mh = new THREE.Mesh(manGeo, m.dark);
      mh.position.set(x, 0.004, z);
      mh.receiveShadow = true;
      this.root.add(mh);
    }

    // Plaza plinth barriers (visual boundary; physics uses BOUNDS).
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 108), m.wall);
      wall.position.set(side * 29.55, 0.25, 2);
      wall.castShadow = true; wall.receiveShadow = true;
      this.root.add(wall);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.07, 108.3), m.dark);
      cap.position.set(side * 29.55, 0.53, 2);
      cap.castShadow = true;
      this.root.add(cap);
    }
    for (const z of [-45.2, 51.2]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(59.8, 0.5, 0.6), m.wall);
      wall.position.set(0, 0.25, z);
      wall.castShadow = true; wall.receiveShadow = true;
      this.root.add(wall);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(60.1, 0.07, 0.76), m.dark);
      cap.position.set(0, 0.53, z);
      this.root.add(cap);
    }
  }

  // ============================================================ RAMPS
  _initRamps() {
    const defs = [
      { x: 0, z: 14.0, w: 6.4, l: 4.2, h: 1.25, yaw: Math.PI, type: 'wedge', name: 'Center Launch' },
      { x: 0, z: -6.0, w: 6.4, l: 4.2, h: 1.25, yaw: 0, type: 'wedge', name: 'Center Bank' },
      { x: 16.5, z: 17.0, w: 4.4, l: 4.6, h: 1.65, yaw: Math.PI, type: 'wedge', name: 'Big Kicker' },
      { x: -19.5, z: -12.5, w: 11.0, l: 4.0, h: 2.0, yaw: Math.PI, type: 'quarter', name: 'Halfpipe North' },
      { x: -19.5, z: -3.5, w: 11.0, l: 4.0, h: 2.0, yaw: 0, type: 'quarter', name: 'Halfpipe South' }
    ];
    defs.forEach((d, i) => {
      const r = { ...d, id: i };
      this.ramps.push(r);
      this.root.add(this._buildRampMesh(r));
    });
    // Flat landing at the top of the decorative stairs. It has a visual mesh in
    // _initProps, so only the analytic ground patch is registered here.
    this.ramps.push({ id: 5, name: 'Stair Landing', x: 23.2, z: -36.9, w: 8.6, l: 4.4, h: 1.6, yaw: 0, type: 'flat' });
  }

  _rampProfile(r, t) {
    if (r.type === 'flat') return 1;
    return r.type === 'quarter' ? t * t : t;
  }

  _buildRampMesh(r) {
    const group = new THREE.Group();
    const segs = r.type === 'quarter' ? 16 : 1;
    const surf = new THREE.PlaneGeometry(r.w, r.l, 1, segs);
    surf.rotateX(-Math.PI / 2);
    const pos = surf.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      const t = z / r.l + 0.5;
      pos.setY(i, r.h * this._rampProfile(r, t));
    }
    surf.computeVertexNormals();
    const surface = new THREE.Mesh(surf, this.mats.ramp);
    surface.castShadow = true; surface.receiveShadow = true;
    group.add(surface);

    // Side skirts. DoubleSide avoids winding issues between the two sides.
    const verts = [];
    const zs = [], ys = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      zs.push(-r.l / 2 + r.l * t);
      ys.push(r.h * this._rampProfile(r, t));
    }
    for (const sx of [-r.w / 2, r.w / 2]) {
      for (let i = 0; i < segs; i++) {
        const z0 = zs[i], z1 = zs[i + 1], y0 = ys[i], y1 = ys[i + 1];
        verts.push(sx, 0, z0, sx, 0, z1, sx, y1, z1, sx, 0, z0, sx, y1, z1, sx, y0, z0);
      }
    }
    const sideGeo = new THREE.BufferGeometry();
    sideGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    sideGeo.computeVertexNormals();
    const sides = new THREE.Mesh(sideGeo, this.mats.rampSide);
    sides.castShadow = true; sides.receiveShadow = true;
    group.add(sides);

    // Back wall and steel lip for quarter pipes.
    const back = new THREE.Mesh(new THREE.BoxGeometry(r.w, r.h, 0.12), this.mats.rampSide);
    back.position.set(0, r.h / 2, r.l / 2 - 0.06);
    back.castShadow = true; back.receiveShadow = true;
    group.add(back);

    if (r.type === 'quarter') {
      const coping = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, r.w + 0.16, 12), this.mats.metal);
      coping.rotation.z = Math.PI / 2;
      coping.position.set(0, r.h + 0.01, r.l / 2 - 0.03);
      coping.castShadow = true;
      group.add(coping);
    }
    group.position.set(r.x, 0, r.z);
    group.rotation.y = r.yaw;
    return group;
  }

  /** Returns the analytic ground under (x,z). Flat plaza is h=0. */
  getGroundInfo(x, z) {
    let h = 0, ramp = null, nx = 0, ny = 1, nz = 0;
    for (const r of this.ramps) {
      const dx = x - r.x, dz = z - r.z;
      const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      if (Math.abs(lx) <= r.w / 2 && Math.abs(lz) <= r.l / 2) {
        const t = lz / r.l + 0.5;
        const hh = r.h * this._rampProfile(r, t);
        if (!ramp || hh > h) {
          h = hh; ramp = r;
          const dph = r.type === 'flat' ? 0 : r.type === 'quarter' ? 2 * t : 1;
          const k = r.h * dph / r.l;
          nx = -k * s; ny = 1; nz = -k * c;
          const inv = 1 / Math.hypot(nx, ny, nz);
          nx *= inv; ny *= inv; nz *= inv;
        }
      }
    }
    return { h, ramp, nx, ny, nz };
  }

  getHeight(x, z) { return this.getGroundInfo(x, z).h; }

  // ============================================================ RAILS & LEDGES
  _initRails() {
    const defs = [
      { name: 'Warm-Up Ledge', kind: 'ledge', a: [-6.8, 0.5, 27.0], b: [-6.8, 0.5, 12.0], width: 0.62 },
      { name: 'Harbor Rail', kind: 'rail', a: [7.4, 0.78, 14.5], b: [7.4, 0.78, 2.5], width: 0.5 },
      { name: 'North Rail', kind: 'rail', a: [-5.0, 0.62, -21.0], b: [-5.0, 0.62, -36.0], width: 0.5 },
      { name: 'Diagonal Cut', kind: 'rail', a: [9.5, 0.9, -22.0], b: [20.0, 0.9, -11.5], width: 0.5 },
      { name: 'Stair Handrail', kind: 'rail', a: [20.4, 0.7, -30.5], b: [20.4, 1.95, -34.2], width: 0.5 }
    ];
    defs.forEach((d, i) => this.addRail({ ...d, id: i }));
  }

  addRail(def) {
    const a = new THREE.Vector3(...def.a);
    const b = new THREE.Vector3(...def.b);
    const flat = new THREE.Vector2(b.x - a.x, b.z - a.z);
    const lengthXZ = flat.length();
    flat.normalize();
    const rail = {
      id: def.id, name: def.name, kind: def.kind, width: def.width || 0.5,
      a, b, dirXZ: flat, lengthXZ,
      yAt: (t) => a.y + (b.y - a.y) * t
    };
    const group = new THREE.Group();
    if (def.kind === 'ledge') {
      const len = a.distanceTo(b);
      const body = new THREE.Mesh(new THREE.BoxGeometry(rail.width, a.y, len), this.mats.ledge);
      body.position.set((a.x + b.x) / 2, a.y / 2, (a.z + b.z) / 2);
      body.rotation.y = Math.atan2(flat.x, flat.y);
      body.castShadow = true; body.receiveShadow = true;
      group.add(body);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(rail.width + 0.07, 0.045, len + 0.04), this.mats.metal);
      cap.position.set(body.position.x, a.y + 0.012, body.position.z);
      cap.rotation.y = body.rotation.y;
      cap.castShadow = true;
      group.add(cap);
      rail.meshY = a.y + 0.03;
    } else {
      const len = a.distanceTo(b);
      const dir = new THREE.Vector3().subVectors(b, a).normalize();
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, len, 10), this.mats.rail);
      bar.position.copy(a).add(b).multiplyScalar(0.5);
      bar.quaternion.setFromUnitVectors(UP, dir);
      bar.castShadow = true;
      group.add(bar);
      for (const t of [0.08, 0.5, 0.92]) {
        const px = a.x + (b.x - a.x) * t, pz = a.z + (b.z - a.z) * t, py = a.y + (b.y - a.y) * t;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, Math.max(0.2, py - 0.03), 8), this.mats.rail);
        post.position.set(px, (py - 0.03) / 2, pz);
        post.castShadow = true;
        group.add(post);
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.045, 0.26), this.mats.dark);
        foot.position.set(px, 0.025, pz);
        foot.castShadow = true;
        group.add(foot);
      }
      rail.meshY = null;
    }
    this.root.add(group);
    rail.group = group;
    this.rails.push(rail);
    return rail;
  }

  // ============================================================ CITY
  _initCity() {
    const variants = [0, 1, 2, 3, 4].map((v) => makeFacadeTextures(v));
    this.facadeMats = variants.map(({ map, emissiveMap }) => new THREE.MeshStandardMaterial({
      map, emissiveMap, emissive: new THREE.Color('#ffd7a3'), emissiveIntensity: 0.1, roughness: 0.86, metalness: 0.05
    }));

    const addTower = (x, z, dx, dz, h, variant) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(dx, h, dz), this.facadeMats[variant % this.facadeMats.length]);
      mesh.position.set(x, h / 2, z);
      mesh.castShadow = true; mesh.receiveShadow = true;
      this.root.add(mesh);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(dx + 0.35, 0.5, dz + 0.35), this.mats.roof);
      roof.position.set(x, h + 0.25, z);
      roof.castShadow = true;
      this.root.add(roof);
      // Rooftop utility blocks and an antenna to break the silhouette.
      const ac = new THREE.Mesh(new THREE.BoxGeometry(dx * 0.28, 1.4, dz * 0.2), this.mats.roof);
      ac.position.set(x + dx * 0.12, h + 1.2, z - dz * 0.12);
      ac.castShadow = true;
      this.root.add(ac);
      if (h > 24) {
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 4.6, 6), this.mats.metal);
        mast.position.set(x - dx * 0.2, h + 2.6, z + dz * 0.1);
        this.root.add(mast);
      }
      return mesh;
    };

    const left = { x: -48.5, zs: [-56, -36, -16, 4, 24, 44], hs: [23, 31, 18, 35, 25, 30], dzs: [18, 19, 18, 20, 20, 18] };
    const right = { x: 48.5, zs: [-56, -36, -16, 4, 24, 44], hs: [29, 19, 33, 22, 37, 25], dzs: [19, 18, 20, 18, 19, 19] };
    let v = 0;
    for (const side of [left, right]) {
      side.zs.forEach((z, i) => addTower(side.x, z, 18, side.dzs[i], side.hs[i], v++));
    }
    // Skyline closure at both ends of the avenue.
    addTower(-28, -76, 18, 16, 46, 1);
    addTower(-8, -82, 20, 16, 61, 3);
    addTower(14, -78, 18, 16, 40, 0);
    addTower(33, -74, 16, 16, 53, 4);
    addTower(-22, 76, 20, 16, 41, 2);
    addTower(6, 80, 20, 16, 55, 0);
    addTower(31, 75, 16, 16, 37, 1);

    // Street-level shop fronts (awnings) on the inner faces.
    const awnCols = ['#c24a31', '#2c7b70', '#cfa43d', '#3d5f99', '#8c3c63'];
    const awnGeo = new THREE.BoxGeometry(1.5, 0.22, 7.2);
    const awnings = [[-38.85, 4.0, -22], [-38.85, 4.0, 16], [-38.85, 4.0, 39], [38.85, 4.0, -44], [38.85, 4.0, -4], [38.85, 4.0, 29]];
    awnings.forEach((p, i) => {
      const aw = new THREE.Mesh(awnGeo, new THREE.MeshStandardMaterial({ color: awnCols[i % awnCols.length], roughness: 0.8 }));
      aw.position.set(...p);
      aw.rotation.z = p[0] < 0 ? -0.13 : 0.13;
      aw.castShadow = true;
      this.root.add(aw);
    });
    // Shop glass underneath the awnings.
    const shopGlassMat = new THREE.MeshStandardMaterial({ color: '#13202c', emissive: '#ffb466', emissiveIntensity: 0.25, roughness: 0.2, metalness: 0.35 });
    this.shopGlassMat = shopGlassMat;
    for (const [x, z] of awnings) {
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(6.0, 2.4), shopGlassMat);
      glass.position.set(x < 0 ? -39.42 : 39.42, 2.2, z);
      glass.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
      this.root.add(glass);
    }

    // Neon signs.
    const signs = [
      { side: -1, z: -24, y: 7.4, text: 'HARBOR HOTEL', sub: 'ROOMS · 24 HR', bg: '#ff6a3d', fg: '#0b0e13', w: 9.5, h: 2.3 },
      { side: -1, z: 16, y: 8.2, text: 'NOODLE BAR', sub: 'OPEN LATE', bg: '#d8ff3e', fg: '#0b0e13', w: 7.6, h: 1.9 },
      { side: -1, z: 39, y: 6.8, text: 'SKATE CO.', sub: 'DECKS · WHEELS · WAX', bg: '#6fe4ff', fg: '#0b0e13', w: 6.6, h: 1.7 },
      { side: 1, z: -44, y: 8.2, text: 'RECORDS', sub: 'VINYL & TAPES', bg: '#f4efe3', fg: '#0b0e13', w: 6.8, h: 1.8 },
      { side: 1, z: -4, y: 9.2, text: 'STREETLINE', sub: 'HARBOR PLAZA', bg: '#10151d', fg: '#d8ff3e', w: 8.8, h: 2.2 },
      { side: 1, z: 30, y: 8.6, text: 'COFFEE', sub: 'ALL DAY', bg: '#ffd166', fg: '#0b0e13', w: 6.2, h: 1.7 }
    ];
    for (const s of signs) {
      const mat = new THREE.MeshBasicMaterial({ map: makeSignTexture(s.text, s.bg, s.fg, s.sub), toneMapped: false });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), mat);
      mesh.position.set(s.side * 39.38, s.y, s.z);
      mesh.rotation.y = s.side < 0 ? Math.PI / 2 : -Math.PI / 2;
      this.root.add(mesh);
    }
    // Vertical blade sign near the start.
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 5.2, 1.55), new THREE.MeshStandardMaterial({ color: '#1c222b', emissive: '#6fe4ff', emissiveIntensity: 0.5, roughness: 0.5 }));
    blade.position.set(32.8, 7.4, 38);
    this.root.add(blade);
  }

  // ============================================================ PROPS
  _initProps() {
    const m = this.mats;

    // Street lamps with warm glow sprites that come alive at night.
    const poleGeo = new THREE.CylinderGeometry(0.075, 0.11, 6.0, 8);
    const armGeo = new THREE.BoxGeometry(1.25, 0.07, 0.07);
    const headGeo = new THREE.BoxGeometry(0.72, 0.15, 0.3);
    for (const side of [-1, 1]) {
      for (const z of [38, 22, 6, -10, -26, -39]) {
        const x = side * 28.25;
        const pole = new THREE.Mesh(poleGeo, m.dark);
        pole.position.set(x, 3.0, z); pole.castShadow = true;
        this.root.add(pole);
        const arm = new THREE.Mesh(armGeo, m.dark);
        arm.position.set(x - side * 0.6, 5.98, z);
        this.root.add(arm);
        const head = new THREE.Mesh(headGeo, this.lampMat);
        head.position.set(x - side * 1.15, 5.9, z);
        this.root.add(head);
        const glow = new THREE.Sprite(this.lampSpriteMat);
        glow.position.set(x - side * 1.15, 5.78, z);
        glow.scale.set(3.8, 3.8, 1);
        this.root.add(glow);
        this.lampSprites.push(glow);
      }
    }

    // Planters with trees in the corners.
    const planterPos = [[-26.2, 42.5], [26.2, 42.5], [-26.4, -37.6], [26.4, -37.6]];
    for (const [x, z] of planterPos) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.82, 2.7), m.wall);
      box.position.set(x, 0.41, z); box.castShadow = true; box.receiveShadow = true;
      this.root.add(box);
      const soil = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.06, 2.3), new THREE.MeshStandardMaterial({ color: '#3a2c21', roughness: 1 }));
      soil.position.set(x, 0.84, z);
      this.root.add(soil);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 2.8, 7), m.trunk);
      trunk.position.set(x, 2.2, z); trunk.castShadow = true;
      this.root.add(trunk);
      const ico = new THREE.IcosahedronGeometry(1.15, 0);
      for (const [ox, oy, oz, s] of [[0, 4.0, 0, 1.25], [-0.7, 3.5, 0.3, 0.9], [0.6, 3.65, -0.35, 0.95], [0.1, 3.35, 0.65, 0.75]]) {
        const leaf = new THREE.Mesh(ico, m.tree);
        leaf.position.set(x + ox, oy, z + oz); leaf.scale.setScalar(s); leaf.castShadow = true;
        this.root.add(leaf);
      }
    }

    // Benches on both sides.
    const benchPos = [[-27.2, 16], [-27.2, -17], [27.2, 16], [27.2, -17]];
    for (const [x, z] of benchPos) {
      for (let i = 0; i < 3; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.06, 2.4), m.wood);
        slat.position.set(x + (i - 1) * 0.19, 0.5, z); slat.castShadow = true; slat.receiveShadow = true;
        this.root.add(slat);
      }
      for (const dz of [-0.9, 0.9]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.48, 0.09), m.dark);
        leg.position.set(x, 0.25, z + dz); leg.castShadow = true;
        this.root.add(leg);
      }
    }

    // Bunting strung between the lamp posts. Flags sway gently.
    const flagCols = ['#d8ff3e', '#ff6a3d', '#6fe4ff', '#f4efe3', '#ffd166'];
    const flagGeo = new THREE.PlaneGeometry(0.52, 0.72);
    for (const z of [38, -10]) {
      const pts = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        const x = -28.1 + 56.2 * t;
        const y = 5.86 - Math.sin(t * Math.PI) * 1.15;
        pts.push(new THREE.Vector3(x, y, z));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const rope = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.022, 5, false), m.dark);
      this.root.add(rope);
      for (let i = 1; i < 16; i++) {
        const t = i / 16;
        const p = curve.getPoint(t);
        const mat = new THREE.MeshStandardMaterial({ color: flagCols[i % flagCols.length], roughness: 0.85, side: THREE.DoubleSide });
        const flag = new THREE.Mesh(flagGeo, mat);
        flag.position.set(p.x, p.y - 0.4, p.z);
        flag.userData.baseRot = Math.sin(i * 1.7) * 0.15;
        flag.rotation.z = flag.userData.baseRot;
        flag.castShadow = true;
        this.root.add(flag);
        this.flags.push(flag);
      }
    }

    // Decorative staircase beside the sloped handrail (south-east corner).
    const stepMat = new THREE.MeshStandardMaterial({ color: '#8e9298', roughness: 0.9 });
    for (let i = 0; i < 8; i++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.2, 0.46), stepMat);
      step.position.set(23.4, 0.1 + i * 0.2, -29.4 - i * 0.46);
      step.castShadow = true; step.receiveShadow = true;
      this.root.add(step);
    }
    const landing = new THREE.Mesh(new THREE.BoxGeometry(8.6, 1.6, 4.4), stepMat);
    landing.position.set(23.2, 0.8, -36.9);
    landing.castShadow = true; landing.receiveShadow = true;
    this.root.add(landing);
    // Planter walls guard the staircase from the side.
    for (const z of [-29.3, -37.2]) {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.55, z < -33 ? 5.4 : 0.42), stepMat);
      sideWall.position.set(26.25, 0.275, z);
      sideWall.castShadow = true;
      this.root.add(sideWall);
    }
  }

  // ============================================================ COLLECTIBLES
  _initCoins() {
    const positions = [
      [0, 1.2, 22.0], [0, 2.25, 10.2], [-6.8, 1.3, 21.0], [-6.8, 1.3, 15.5],
      [7.4, 1.95, 10.5], [16.5, 2.6, 9.8], [16.5, 1.2, 1.0], [21.5, 1.2, -14.0],
      [9.5, 1.2, -26.0], [-5.0, 1.35, -30.0], [-19.5, 1.2, -34.0], [-19.5, 3.45, -14.9]
    ];
    const geo = new THREE.TorusGeometry(0.34, 0.095, 10, 26);
    const mat = new THREE.MeshStandardMaterial({ color: '#ffd166', emissive: '#ff9d00', emissiveIntensity: 1.15, metalness: 0.82, roughness: 0.24 });
    positions.forEach(([x, y, z], i) => {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(geo, mat);
      ring.castShadow = true;
      g.add(ring);
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.11, 10), mat);
      core.rotation.x = Math.PI / 2;
      g.add(core);
      const glow = new THREE.Sprite(this.coinGlowMat);
      glow.scale.set(1.9, 1.9, 1);
      g.add(glow);
      g.position.set(x, y, z);
      g.userData = { baseY: y, phase: i * 0.67, collected: false };
      g.visible = false;
      this.root.add(g);
      this.coins.push(g);
    });
  }

  _initGates() {
    const defs = [
      { x: 0, y: 1.4, z: 25.5, ry: 0 }, { x: 0, y: 2.3, z: 9.0, ry: 0 },
      { x: 16.5, y: 2.3, z: 8.8, ry: 0 }, { x: 18.0, y: 1.4, z: -10.0, ry: 0 },
      { x: 5.0, y: 1.4, z: -25.0, ry: 0.25 }, { x: -12.0, y: 1.4, z: -27.0, ry: 0.5 },
      { x: -15.2, y: 1.4, z: -8.0, ry: 1.4 }
    ];
    this.gateRadius = 2.5;
    this.gateMatNext = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 0.8, 1.1), transparent: true, opacity: 0.34, depthWrite: false });
    this.gateMatCurrent = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 2.8, 0.5), transparent: true, opacity: 0.96, depthWrite: false });
    this.gateMatDone = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.55, 0.6), transparent: true, opacity: 0.12, depthWrite: false });
    const ringGeo = new THREE.TorusGeometry(this.gateRadius, 0.085, 10, 60);
    const glowMat = new THREE.SpriteMaterial({ map: this.tex.glow, color: '#d8ff3e', transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false });
    defs.forEach((d, i) => {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(ringGeo, this.gateMatNext);
      g.add(ring);
      // Small chevrons at the four cardinal points make the ring read as a gate.
      for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
        const mark = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.1), this.gateMatNext);
        mark.position.set(Math.cos(a) * (this.gateRadius + 0.18), Math.sin(a) * (this.gateRadius + 0.18), 0);
        mark.rotation.z = a + Math.PI / 2;
        g.add(mark);
      }
      const glow = new THREE.Sprite(glowMat);
      glow.scale.set(6.6, 6.6, 1);
      g.add(glow);
      g.position.set(d.x, d.y, d.z);
      g.rotation.y = d.ry;
      g.visible = false;
      this.root.add(g);
      this.gates.push({ group: g, ring, glow, def: d, index: i });
    });
  }

  setGateProgress(index, active = true) {
    this.gateProgress = index;
    this.gatesActive = active;
    this.gates.forEach((gate, i) => {
      gate.group.visible = active;
      const mat = i < index ? this.gateMatDone : i === index ? this.gateMatCurrent : this.gateMatNext;
      gate.ring.material = mat;
      gate.group.children.forEach((c) => { if (c.geometry && c.geometry.type === 'BoxGeometry') c.material = mat; });
      gate.glow.visible = i === index;
    });
  }

  _initHazards() {
    const defs = [
      { axis: 'x', fixed: 31.0, base: 0, amp: 25, speed: 1.05, phase: 0.9 },
      { axis: 'x', fixed: 24.0, base: 0, amp: 24, speed: 0.9, phase: 0 },
      { axis: 'x', fixed: 7.5, base: 0, amp: 22, speed: 1.18, phase: 1.5 },
      { axis: 'x', fixed: -12.0, base: 0, amp: 24, speed: 1.02, phase: 3.0 },
      { axis: 'x', fixed: -28.0, base: 0, amp: 22, speed: 1.24, phase: 4.2 },
      { axis: 'z', fixed: -10.0, base: 8, amp: 32, speed: 0.84, phase: 0.8 },
      { axis: 'z', fixed: 11.0, base: 1, amp: 30, speed: 1.13, phase: 2.4 },
      { axis: 'z', fixed: 23.5, base: 2, amp: 27, speed: 0.93, phase: 4.8 }
    ];
    const ballGeo = new THREE.IcosahedronGeometry(0.56, 1);
    const ballMat = new THREE.MeshStandardMaterial({ color: '#35090d', emissive: '#ff2f3f', emissiveIntensity: 2.3, roughness: 0.35, metalness: 0.35, flatShading: true });
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 0.28, 0.3), toneMapped: false });
    const glowMat = new THREE.SpriteMaterial({ map: this.tex.glow, color: '#ff3344', transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false });
    defs.forEach((d) => {
      const g = new THREE.Group();
      const ball = new THREE.Mesh(ballGeo, ballMat);
      g.add(ball);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.045, 8, 30), ringMat);
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
      const glow = new THREE.Sprite(glowMat);
      glow.scale.set(2.8, 2.8, 1);
      g.add(glow);
      g.visible = false;
      g.position.y = 0.7;
      this.root.add(g);
      this.hazards.push({ group: g, def: d });
    });
  }

  // ============================================================ LIVING CITY
  _initLife() {
    const rand = mulberry32(991);
    const shirtCols = ['#b14a3b', '#365c7c', '#c9a24a', '#4d7d69', '#7d5a8c', '#c8c1b2', '#2f3a4a', '#cc6f4a'];
    const pantsCols = ['#1e222b', '#3d4452', '#4c4638', '#2b3346'];
    const skinCols = ['#d9a47d', '#b47e59', '#8a5d42', '#e9c0a0', '#6f4a33'];
    const bodyGeo = new THREE.CapsuleGeometry(0.22, 0.52, 4, 8);
    const headGeo = new THREE.SphereGeometry(0.165, 10, 8);
    const legGeo = new THREE.BoxGeometry(0.13, 0.74, 0.15);
    for (let i = 0; i < 10; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const speed = 1.05 + rand() * 0.55;
      const dir = rand() > 0.5 ? 1 : -1;
      const g = new THREE.Group();
      const shirtMat = new THREE.MeshStandardMaterial({ color: shirtCols[i % shirtCols.length], roughness: 0.85 });
      const pantsMat = new THREE.MeshStandardMaterial({ color: pantsCols[i % pantsCols.length], roughness: 0.9 });
      const skinMat = new THREE.MeshStandardMaterial({ color: skinCols[i % skinCols.length], roughness: 0.8 });
      const body = new THREE.Mesh(bodyGeo, shirtMat); body.position.y = 1.22; g.add(body);
      const head = new THREE.Mesh(headGeo, skinMat); head.position.y = 1.76; g.add(head);
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: i % 3 === 0 ? '#2a1f18' : '#141317', roughness: 0.95 }));
      hair.position.y = 1.8; g.add(hair);
      const legL = new THREE.Mesh(legGeo, pantsMat); const legR = new THREE.Mesh(legGeo, pantsMat);
      legL.geometry.translate(0, -0.37, 0); legR.geometry = legL.geometry;
      legL.position.set(-0.12, 0.86, 0); legR.position.set(0.12, 0.86, 0);
      g.add(legL, legR);
      const ped = {
        group: g, legL, legR, side, dir, speed,
        x: side * (31.3 + (rand() - 0.5) * 1.1), z: -52 + rand() * 108, phase: rand() * 6.28
      };
      g.position.set(ped.x, 0.055, ped.z);
      g.rotation.y = dir > 0 ? 0 : Math.PI;
      this.root.add(g);
      this.peds.push(ped);
    }

    const carCols = ['#b7382f', '#2c5c91', '#d8d3c7', '#2b2f36', '#c9922f', '#3d7a70'];
    const wheelGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.24, 12);
    const wheelMat = new THREE.MeshStandardMaterial({ color: '#111317', roughness: 0.9 });
    const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 1.55, 1.1), toneMapped: false });
    const tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 0.12, 0.12), toneMapped: false });
    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const g = new THREE.Group();
      const bodyMat = new THREE.MeshStandardMaterial({ color: carCols[i], roughness: 0.35, metalness: 0.55 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.52, 4.1), bodyMat); body.position.y = 0.62; body.castShadow = true; g.add(body);
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.48, 1.95), new THREE.MeshStandardMaterial({ color: '#15212d', roughness: 0.16, metalness: 0.5 })); cabin.position.set(0, 1.1, 0.12); cabin.castShadow = true; g.add(cabin);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.07, 1.55), bodyMat); roof.position.set(0, 1.36, 0.12); g.add(roof);
      for (const [x, z] of [[-0.86, 1.28], [0.86, 1.28], [-0.86, -1.3], [0.86, -1.3]]) {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.rotation.z = Math.PI / 2; w.position.set(x, 0.32, z); g.add(w);
      }
      for (const x of [-0.58, 0.58]) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.05), headMat); hl.position.set(x, 0.66, -2.06); g.add(hl);
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.05), tailMat); tl.position.set(x, 0.68, 2.06); g.add(tl);
      }
      const dir = side < 0 ? 1 : -1;
      const car = { group: g, side, dir, speed: 7.5 + rand() * 4.0, z: -60 + ((i * 23.5 + rand() * 12) % 122) };
      g.position.set(side * 35.15, -0.03, car.z);
      g.rotation.y = dir > 0 ? Math.PI : 0;
      g.userData.car = car;
      this.root.add(g);
      this.cars.push(car);
    }
  }

  // ============================================================ RAIN
  _initRain() {
    const count = 1400;
    const positions = new Float32Array(count * 3);
    const rand = mulberry32(555);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rand() - 0.5) * 44;
      positions[i * 3 + 1] = rand() * 24;
      positions[i * 3 + 2] = (rand() - 0.5) * 44;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: this.tex.rain, size: 0.62, transparent: true, opacity: 0, depthWrite: false,
      color: '#bcd8ff', blending: THREE.AdditiveBlending, sizeAttenuation: true, alphaTest: 0.02
    });
    this.rain = new THREE.Points(geo, mat);
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.rain.renderOrder = 20;
    this.scene.add(this.rain);
    this.rainCount = count;
  }

  // ============================================================ ENVIRONMENT
  applyTimePreset(name, instant = false) {
    const p = TIME_PRESETS[name] || TIME_PRESETS.dusk;
    this.envTarget = makeEnvFromPreset(p);
    this.timeName = name;
    if (instant) this._copyEnv(this.envTarget, this.env);
    this.pushEnvironment();
  }

  _copyEnv(src, dst) {
    for (const key of ['top', 'bottom', 'sun', 'fog', 'hemiSky', 'hemiGround']) dst[key].copy(src[key]);
    dst.hemiInt = src.hemiInt; dst.sunInt = src.sunInt; dst.exposure = src.exposure;
    dst.night = src.night; dst.ambient = src.ambient;
    dst.sunDir.copy(src.sunDir);
  }

  applyWeather(weather, instant = false) {
    this.rainTarget = weather === 'rain' ? 1 : 0;
    if (instant) this.rainBlend = this.rainTarget;
    if (this.rainTarget > 0) this.rain.visible = true;
  }

  pushEnvironment() {
    const e = this.env, rain = this.rainBlend;
    const top = this._c1.copy(e.top).lerp(RAIN_GRAY, rain * 0.5);
    const bottom = this._c2.copy(e.bottom).lerp(RAIN_GRAY, rain * 0.58);
    const fog = this._c3.copy(e.fog).lerp(RAIN_GRAY, rain * 0.55);
    this.skyUniforms.uTop.value.copy(top);
    this.skyUniforms.uBottom.value.copy(bottom);
    this.skyUniforms.uSunColor.value.copy(e.sun);
    this.skyUniforms.uFogColor.value.copy(fog);
    this.skyUniforms.uSunDir.value.copy(e.sunDir);
    this.skyUniforms.uNight.value = Math.min(1, e.night + rain * 0.12);
    this.skyUniforms.uTime.value = this.elapsed;

    this.sun.color.copy(e.sun);
    this.sun.intensity = e.sunInt * (1 - rain * 0.5);
    this.sun.position.copy(e.sunDir).multiplyScalar(88).add(this.sun.target.position);
    this.hemi.color.copy(e.hemiSky);
    this.hemi.groundColor.copy(e.hemiGround);
    this.hemi.intensity = e.hemiInt * (1 - rain * 0.2);

    if (this.scene.fog) {
      this.scene.fog.color.copy(fog);
      this.scene.fog.near = 46 - rain * 24;
      this.scene.fog.far = 160 - rain * 68;
    }
    const renderer = this.game?.renderer;
    if (renderer) renderer.toneMappingExposure = e.exposure * (1 - rain * 0.14);

    const night = this.skyUniforms.uNight.value;
    for (const mat of this.facadeMats) mat.emissiveIntensity = 0.1 + night * 2.1;
    this.lampMat.emissiveIntensity = 0.05 + night * 4.2;
    this.lampSpriteMat.opacity = 0.05 + night * 0.82;
    if (this.shopGlassMat) this.shopGlassMat.emissiveIntensity = 0.2 + night * 1.1;
    this.rain.material.opacity = rain * 0.68;
    if (this.rainTarget === 0 && rain < 0.01) this.rain.visible = false;
  }

  setQuality(q) {
    this.quality = q;
    const quality = q === 'high' ? 3 : q === 'low' ? 1 : 2;
    this.sun.castShadow = quality > 1;
    const size = quality === 3 ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    }
    const pedVisible = quality === 3 ? 10 : quality === 2 ? 8 : 5;
    this.peds.forEach((p, i) => { p.group.visible = i < pedVisible; });
    const carVisible = quality === 3 ? 6 : quality === 2 ? 4 : 2;
    this.cars.forEach((c, i) => { c.group.visible = i < carVisible; });
    if (this.rain) this.rain.geometry.setDrawRange(0, quality === 3 ? 1400 : quality === 2 ? 1000 : 550);
  }

  // ============================================================ RUN STATE
  resetRun(mode) {
    this.coinsActive = ['free', 'score', 'collect', 'survival'].includes(mode);
    for (const c of this.coins) {
      c.userData.collected = false;
      c.visible = this.coinsActive;
    }
    this.setGateProgress(0, mode === 'time');
    this.hazardsActive = mode === 'survival';
    this.hazardTime = 0;
    for (const h of this.hazards) h.group.visible = this.hazardsActive;
    if (this.hazardsActive) this._updateHazards(0);
  }

  collectCoin(index) {
    const c = this.coins[index];
    if (!c || c.userData.collected) return false;
    c.userData.collected = true;
    c.visible = false;
    return true;
  }

  /** Checks a player capsule-ish point against active hazards. */
  checkHazardHit(px, py, pz) {
    if (!this.hazardsActive) return false;
    for (const h of this.hazards) {
      const p = h.group.position;
      if (py < 1.65 && Math.hypot(px - p.x, pz - p.z) < 1.02) return true;
    }
    return false;
  }

  _updateHazards(dt) {
    this.hazardTime += dt;
    for (const h of this.hazards) {
      const d = h.def;
      const off = Math.sin(this.hazardTime * d.speed + d.phase) * d.amp;
      if (d.axis === 'x') h.group.position.set(d.base + off, 0.7, d.fixed);
      else h.group.position.set(d.fixed, 0.7, d.base + off);
      h.group.rotation.x += dt * 2.4;
      h.group.rotation.z += dt * 1.8;
    }
  }

  // ============================================================ FRAME UPDATE
  update(dt, elapsed, camera) {
    this.elapsed = elapsed;
    const e = this.env, t = this.envTarget;
    const k = 1 - Math.exp(-1.7 * dt);
    e.hemiInt += (t.hemiInt - e.hemiInt) * k;
    e.sunInt += (t.sunInt - e.sunInt) * k;
    e.exposure += (t.exposure - e.exposure) * k;
    e.night += (t.night - e.night) * k;
    e.ambient += (t.ambient - e.ambient) * k;
    e.top.lerp(t.top, k); e.bottom.lerp(t.bottom, k); e.sun.lerp(t.sun, k);
    e.fog.lerp(t.fog, k); e.hemiSky.lerp(t.hemiSky, k); e.hemiGround.lerp(t.hemiGround, k);
    e.sunDir.lerp(t.sunDir, k).normalize();
    this.rainBlend += (this.rainTarget - this.rainBlend) * k;
    if (this.rainTarget > 0 || this.rainBlend > 0.01) this.rain.visible = true;

    this.sky.position.copy(camera.position);
    this.pushEnvironment();

    // Collectibles.
    if (this.coinsActive) {
      for (const c of this.coins) {
        if (!c.visible) continue;
        c.rotation.y = elapsed * 1.9 + c.userData.phase;
        c.position.y = c.userData.baseY + Math.sin(elapsed * 2.2 + c.userData.phase) * 0.11;
      }
    }
    // Gates.
    if (this.gatesActive) {
      const current = this.gates[this.gateProgress];
      if (current) {
        const s = 1 + Math.sin(elapsed * 4.2) * 0.035;
        current.group.scale.setScalar(s);
        if (current.glow.visible) current.glow.material.opacity = 0.22 + Math.sin(elapsed * 4.2) * 0.08;
      }
    }
    // Hazards.
    if (this.hazardsActive) this._updateHazards(dt);

    // Pedestrians.
    for (const p of this.peds) {
      if (!p.group.visible) continue;
      p.z += p.dir * p.speed * dt;
      if (p.z > 56) { p.z = -56; }
      if (p.z < -56) { p.z = 56; }
      p.group.position.set(p.x, 0.055 + Math.abs(Math.sin(elapsed * p.speed * 3.4 + p.phase)) * 0.025, p.z);
      const swing = Math.sin(elapsed * p.speed * 3.4 + p.phase) * 0.55;
      p.legL.rotation.x = swing; p.legR.rotation.x = -swing;
    }
    // Traffic.
    for (const c of this.cars) {
      if (!c.group.visible) continue;
      c.z += c.dir * c.speed * dt;
      if (c.z > 68) c.z = -68;
      if (c.z < -68) c.z = 68;
      c.group.position.z = c.z;
    }
    // Flags.
    for (let i = 0; i < this.flags.length; i++) {
      const f = this.flags[i];
      f.rotation.z = f.userData.baseRot + Math.sin(elapsed * 2.4 + i * 0.9) * 0.09;
    }
    // Rain follows the camera in a repeating volume.
    if (this.rain.visible) {
      const pos = this.rain.geometry.attributes.position;
      const arr = pos.array;
      const n = this.rain.geometry.drawRange.count === Infinity ? this.rainCount : Math.min(this.rainCount, this.rain.geometry.drawRange.count);
      const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
      for (let i = 0; i < n; i++) {
        const j = i * 3;
        arr[j + 1] -= dt * 21;
        arr[j] -= dt * 3.6;
        if (arr[j + 1] < -6) {
          arr[j] = ((i * 73) % 44) - 22;
          arr[j + 1] = 9 + ((i * 19) % 14);
          arr[j + 2] = ((i * 37) % 44) - 22;
        }
      }
      // Positions are camera-relative; the whole cloud follows the camera.
      this.rain.position.set(cx, cy, cz);
      pos.needsUpdate = true;
    }
  }
}
