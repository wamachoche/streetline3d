// SOUTH LANE TAIL — the STREETLINE 3D hillside skate map.
//
// The road comes from the "South Lane Tail Map / MAP KELOK18" BUSSID map:
// the real 590 m downhill switchback spline (11 hairpins, 58 m drop), its
// restore points, lamp positions and billboard positions (see southLaneData.js).
// Terrain, rock banks, foliage and the wet asphalt are built procedurally.
//
// Graphics components used in this world:
//  - Displacement: terrain vertices pushed along the normal by the rock
//    height map in the vertex shader (aDisplacement attribute fades it at road).
//  - Subsurface scattering: alpha-cut leaf and grass shaders wrap light and
//    add back-lit transmission from the sun.
//  - Procedural textures: every map is generated on Canvas 2D (textures.js).
//  - Planar reflection: puddles mirror the scene through PlanarPuddle.
//  - Alpha-cut foliage: fern / grass cards with alphaTest, wind sway.
//  - Animated normals: two scrolling ripple normal maps on the puddles.
//  - Instancing: trees, bushes, grass, rocks, posts, lamps, peaks.
//  - Volumetric fog: height fog + sun shafts (VolumetricFogPass in Game).
//  - Soft shadows: PCF soft shadow map that follows the skater.
//  - Emissive + bloom: lamps, billboards, gates, coins, hazards.
import * as THREE from 'three';
import {
  makeRoadSet, makeRockSet, makeGroundSet, makeLeafTexture, makeGrassTexture,
  makeRippleNormalMap, makeNoiseTexture, makeConcreteSet, makeGlowTexture,
  makeRainTexture, makeCanvas, finishTexture, mulberry32
} from './textures.js';
import { SL } from './southLaneData.js';
import { PlanarPuddle } from '../core/PlanarReflection.js';

const STEP = SL.step;
const HALF = SL.halfWidth;
const SHOULDER = HALF + 1.3;
const N = SL.track.length;
// Least-squares plane through the track (the mountainside the road is cut in).
const PLANE_A = 28.2264, PLANE_BX = 0.3754, PLANE_BZ = 0.2362;
// Valley side of the mountain (downhill direction of the plane normal).
const VALLEY_X = -0.846, VALLEY_Z = -0.532;

export const START = { x: SL.start.x, z: SL.start.z, yaw: SL.start.yaw };
export const BOUNDS = { ...SL.bounds };
export const MENU_IDLE = { ...SL.menuIdle };

const UP = new THREE.Vector3(0, 1, 0);
const RAIN_GRAY = new THREE.Color('#5f6a78');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const TIME_PRESETS = {
  dawn: {
    top: '#1b3464', bottom: '#ffb27d', sun: '#ffd6ad', fog: '#c7907c',
    hemiSky: '#9eb9e8', hemiGround: '#6a5446', hemiInt: 0.85, sunInt: 2.3,
    sunDir: [-0.38, 0.25, 0.72], exposure: 1.04, night: 0.22
  },
  day: {
    top: '#1f69c9', bottom: '#bde4ff', sun: '#fff4df', fog: '#a9cde8',
    hemiSky: '#bcd8ff', hemiGround: '#72695c', hemiInt: 1.02, sunInt: 2.9,
    sunDir: [0.3, 0.86, 0.36], exposure: 0.94, night: 0.0
  },
  dusk: {
    top: '#15204d', bottom: '#ff8a58', sun: '#ffb36b', fog: '#c47f6a',
    hemiSky: '#8d9bd8', hemiGround: '#6a4b3f', hemiInt: 0.82, sunInt: 2.65,
    sunDir: [-0.34, 0.27, 0.74], exposure: 1.05, night: 0.52
  },
  night: {
    top: '#040817', bottom: '#0f1c3a', sun: '#9db8f2', fog: '#0c1526',
    hemiSky: '#354c80', hemiGround: '#121620', hemiInt: 0.6, sunInt: 0.95,
    sunDir: [0.32, 0.72, -0.32], exposure: 1.08, night: 1.0
  }
};

const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Sky dome with a ray-marched volumetric cloud slab (95 m .. 185 m).
const SKY_FRAG = /* glsl */`
  uniform vec3 uTop;
  uniform vec3 uBottom;
  uniform vec3 uSunColor;
  uniform vec3 uFogColor;
  uniform vec3 uSunDir;
  uniform float uNight;
  uniform float uTime;
  uniform float uCamY;
  uniform float uCloudSteps;
  uniform float uCloudCover;
  varying vec3 vDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm2(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise2(p); p = p * 2.03 + vec2(11.3, 7.1); a *= 0.5; }
    return v;
  }
  float cloudDensity(vec2 q, float shape) {
    float n = fbm2(q);
    return clamp((n - (0.62 - uCloudCover * 0.35)) * 3.2, 0.0, 1.0) * shape;
  }

  void main() {
    vec3 d = normalize(vDir);
    vec3 sd = normalize(uSunDir);
    float sunDot = max(dot(d, sd), 0.0);

    vec3 col = mix(uBottom, uTop, pow(clamp(d.y + 0.025, 0.0, 1.0), 0.5));
    col += uSunColor * (smoothstep(0.99945, 0.99975, sunDot) * 5.0 + pow(sunDot, 160.0) * 0.65 + pow(sunDot, 16.0) * 0.14);

    // Stars at night.
    vec2 sp = d.xz / (d.y + 0.18) * 27.0;
    float star = step(0.977, hash21(floor(sp))) * smoothstep(0.44, 0.05, length(fract(sp) - 0.5));
    col += vec3(0.8, 0.9, 1.0) * star * smoothstep(0.02, 0.25, d.y) * uNight * 1.7;

    // Volumetric clouds: march a ray through a cloud slab (95 m .. 185 m).
    if (d.y > 0.015 && uCloudSteps > 0.5) {
      float H0 = 95.0;
      float H1 = 185.0;
      float t0 = max(1.0, (H0 - uCamY) / d.y);
      float t1 = (H1 - uCamY) / d.y;
      float march = clamp((t1 - t0) / uCloudSteps, 1.5, 40.0);
      float t = t0;
      float tau = 0.0;
      vec3 acc = vec3(0.0);
      vec2 sunXZ = normalize(sd.xz + vec2(0.0001));
      vec3 cloudDay = mix(vec3(0.52, 0.58, 0.68), uSunColor * 1.05 + 0.1, 0.45);
      vec3 cloudDark = mix(vec3(0.2, 0.25, 0.34), vec3(0.035, 0.05, 0.1), uNight);

      for (int i = 0; i < 24; i++) {
        if (float(i) >= uCloudSteps) break;
        vec3 p = vec3(0.0, uCamY, 0.0) + d * t;
        float h = clamp((p.y - H0) / (H1 - H0), 0.0, 1.0);
        float shape = 1.0 - abs(h * 2.0 - 1.0);
        vec2 q = p.xz * 0.011 + vec2(uTime * 0.006 + p.y * 0.004, uTime * 0.0025 + p.y * 0.002);
        float dens = cloudDensity(q, shape);
        if (dens > 0.002) {
          vec2 lq = q + sunXZ * 0.085 + vec2(sd.y * 0.05);
          float ld = cloudDensity(lq, shape);
          float lit = clamp(1.0 - ld * 0.92, 0.1, 1.0);
          float powder = 1.0 - exp(-dens * 2.4);
          vec3 c = mix(cloudDark, cloudDay, lit * (0.5 + 0.5 * powder)) * (0.72 + 0.55 * max(sd.y, 0.0));
          c += uSunColor * pow(sunDot, 8.0) * lit * 0.55;
          float a = dens * 0.17;
          acc += (1.0 - tau) * c * a;
          tau += (1.0 - tau) * a;
          if (tau > 0.975) break;
        }
        t += march;
      }
      col = col * (1.0 - tau) + acc;
    }

    // Horizon haze.
    col = mix(col, uFogColor, pow(1.0 - clamp(d.y, 0.0, 1.0), 7.0) * 0.62);
    gl_FragColor = vec4(col, 1.0);
  }
`;

function makeEnvFromPreset(p) {
  return {
    top: new THREE.Color(p.top), bottom: new THREE.Color(p.bottom), sun: new THREE.Color(p.sun),
    fog: new THREE.Color(p.fog), hemiSky: new THREE.Color(p.hemiSky), hemiGround: new THREE.Color(p.hemiGround),
    hemiInt: p.hemiInt, sunInt: p.sunInt, sunDir: new THREE.Vector3(...p.sunDir).normalize(),
    exposure: p.exposure, night: p.night
  };
}

/** Two (or more) crossed vertical quads anchored at y = 0 — a foliage card. */
function crossCardGeometry(w, h, planes = 2) {
  const pos = [], uv = [], idx = [];
  for (let k = 0; k < planes; k++) {
    const a = (k / planes) * Math.PI;
    const hx = Math.cos(a) * w / 2, hz = Math.sin(a) * w / 2;
    const b = pos.length / 3;
    pos.push(-hx, 0, -hz, hx, 0, hz, hx, h, hz, -hx, h, -hz);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export class World {
  constructor(game, scene, settings) {
    this.game = game;
    this.scene = scene;
    this.settings = settings || {};
    this.root = new THREE.Group();
    this.root.name = 'SouthLaneTail';
    scene.add(this.root);

    this.ramps = [];
    this.rails = [];
    this.coins = [];
    this.gates = [];
    this.hazards = [];
    this.puddles = [];
    this.lamps = [];
    this.blocks = [];
    this.pads = [];
    this.gateProgress = 0;
    this.gatesActive = false;
    this.hazardsActive = false;
    this.coinsActive = false;
    this.elapsed = 0;
    this.hazardTime = 0;
    this.quality = 'medium';
    this.envBlending = false;
    this.envVersion = 0;
    this.bounds = BOUNDS;
    this.menuIdle = MENU_IDLE;
    this._slope = { slope: true }; // truthy marker: slope gravity applies on the road

    // Shared shader uniforms (foliage SSS + wind, sun colour).
    this._foliageTime = { value: 0 };
    this._sunDirU = { value: new THREE.Vector3(0, 1, 0) };
    this._sunColU = { value: new THREE.Color(1, 1, 1) };
    this._fogParams = {
      sunDir: new THREE.Vector3(0, 1, 0), sunColor: new THREE.Color(1, 1, 1), fogColor: new THREE.Color(0.5, 0.6, 0.7),
      density: 0.008, falloff: 0.045, baseY: 4, maxDist: 260, night: 0, scatter: 0.5, time: 0
    };

    const preset = TIME_PRESETS[this.settings.timeOfDay] || TIME_PRESETS.dusk;
    this.env = makeEnvFromPreset(preset);
    this.envTarget = makeEnvFromPreset(preset);
    this.rainBlend = this.settings.weather === 'rain' ? 1 : 0;
    this.rainTarget = this.rainBlend;
    this._c1 = new THREE.Color();
    this._c2 = new THREE.Color();
    this._c3 = new THREE.Color();

    this._initTrack();
    this._initMaterials();
    this._initSky();
    this._initLights();
    this._initTerrain();
    this._initRoad();
    this._initPuddles();
    this._initRamps();
    this._initRails();
    this._initCoins();
    this._initGates();
    this._initHazards();
    this._initLamps();
    this._initBoards();
    this._initPosts();
    this._initRocks();
    this._initFoliage();
    this._initBackdrop();
    this._initMist();
    this._initFireflies();
    this._initRain();

    this.scene.fog = new THREE.Fog(this.env.fog.getHex(), 40, 230);
    this.setQuality(this.settings.quality || 'medium');
    this.applyTimePreset(this.settings.timeOfDay || 'dusk', true);
    this.applyWeather(this.settings.weather || 'clear', true);
  }

  // ============================================================ TRACK DATA
  _initTrack() {
    const T = SL.track;
    this.X = new Float32Array(N); this.Y = new Float32Array(N); this.Z = new Float32Array(N);
    this.TX = new Float32Array(N); this.TZ = new Float32Array(N); this.TY = new Float32Array(N);
    this.NX = new Float32Array(N); this.NZ = new Float32Array(N);
    for (let i = 0; i < N; i++) { this.X[i] = T[i][0]; this.Y[i] = T[i][1]; this.Z[i] = T[i][2]; }
    for (let i = 0; i < N; i++) {
      const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1);
      let dx = this.X[b] - this.X[a], dz = this.Z[b] - this.Z[a];
      const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      this.TX[i] = dx; this.TZ[i] = dz;
      const run = Math.hypot(this.X[b] - this.X[a], this.Z[b] - this.Z[a]) || 1;
      this.TY[i] = (this.Y[b] - this.Y[a]) / run;
      this.NX[i] = -dz; this.NZ[i] = dx;
    }
  }

  /** Nearest point on the road: s, lateral offset d, road height and frame. */
  _track(x, z) {
    const X = this.X, Z = this.Z;
    let best = 0, bd = Infinity;
    for (let i = 0; i < N; i++) {
      const dx = x - X[i], dz = z - Z[i];
      const d2 = dx * dx + dz * dz;
      if (d2 < bd) { bd = d2; best = i; }
    }
    const dx = x - X[best], dz = z - Z[best];
    const tx = this.TX[best], tz = this.TZ[best];
    let along = dx * tx + dz * tz;
    const d = dx * this.NX[best] + dz * this.NZ[best];
    let y = this.Y[best] + this.TY[best] * along;
    let beyond = 0;
    if (best === 0 && along < 0) { beyond = -along; y = this.Y[0]; along = 0; }
    else if (best === N - 1 && along > 0) { beyond = along; y = this.Y[N - 1]; along = 0; }
    else along = clamp(along, -STEP * 0.8, STEP * 0.8);
    if (best > 0 && best < N - 1) y = this.Y[best] + this.TY[best] * along;
    return {
      idx: best, s: best * STEP + along, d, y, beyond,
      tx, tz, nx: this.NX[best], nz: this.NZ[best], ty: this.TY[best]
    };
  }

  _ridge(x, z) {
    return Math.sin(x * 0.11 + 1.3) * 1.1 + Math.sin(z * 0.13 - 0.7) * 1.2 + Math.sin((x + z) * 0.05) * 1.6;
  }

  /** Natural mountainside height blended into the road cut. */
  _terrainY(x, z, ti) {
    const t = ti || this._track(x, z);
    const base = PLANE_A + PLANE_BX * x + PLANE_BZ * z + this._ridge(x, z);
    const ad = Math.abs(t.d);
    const edge = t.y - 0.16;
    if (ad <= SHOULDER) return edge;
    const k = smooth(0, 1, (ad - SHOULDER) / 16);
    return edge + (base - edge) * k + k * 0.7 * Math.sin(x * 0.23 + z * 0.17);
  }

  // ============================================================ MATERIALS
  _initMaterials() {
    this.tex = { glow: makeGlowTexture(), rain: makeRainTexture() };
    this.roadSet = makeRoadSet();
    this.rockSet = makeRockSet();
    this.groundSet = makeGroundSet();
    this.leafTex = makeLeafTexture();
    this.grassTex = makeGrassTexture();
    this.rippleTex = makeRippleNormalMap();
    this.noiseTex = makeNoiseTexture(256, 91, 8);
    this.noiseTex2 = makeNoiseTexture(256, 37, 5);
    this.concreteSet = makeConcreteSet('#8d8a80', 21);

    const rock = this.rockSet, grd = this.groundSet, road = this.roadSet;

    const roadMat = new THREE.MeshStandardMaterial({
      map: road.map, normalMap: road.normalMap, roughnessMap: road.roughnessMap,
      normalScale: new THREE.Vector2(1.1, 1.1), roughness: 1.0, metalness: 0.04, envMapIntensity: 0.9
    });
    this.mats = {
      road: roadMat,
      shoulder: new THREE.MeshStandardMaterial({
        map: grd.map, normalMap: grd.normalMap, roughnessMap: grd.roughnessMap,
        roughness: 1.0, metalness: 0.0, color: '#9aa48c'
      }),
      rock: new THREE.MeshStandardMaterial({
        map: rock.map, normalMap: rock.normalMap, roughnessMap: rock.roughnessMap,
        normalScale: new THREE.Vector2(1.2, 1.2), roughness: 1.0, metalness: 0.02,
        vertexColors: true, envMapIntensity: 0.6
      }),
      ramp: new THREE.MeshStandardMaterial({
        map: this.concreteSet.map, normalMap: this.concreteSet.normalMap, roughnessMap: this.concreteSet.roughnessMap,
        normalScale: new THREE.Vector2(0.9, 0.9), roughness: 1.0, metalness: 0.06, side: THREE.DoubleSide
      }),
      rampSide: new THREE.MeshStandardMaterial({
        map: rock.map, normalMap: rock.normalMap, roughnessMap: rock.roughnessMap,
        roughness: 1.0, metalness: 0.3, side: THREE.DoubleSide, color: '#b9b3a6'
      }),
      metal: new THREE.MeshStandardMaterial({ color: '#aab2ba', roughness: 0.3, metalness: 0.92 }),
      rail: new THREE.MeshStandardMaterial({ color: '#e5c34b', roughness: 0.26, metalness: 0.88, emissive: '#2a2100', emissiveIntensity: 0.35 }),
      dark: new THREE.MeshStandardMaterial({ color: '#171b20', roughness: 0.62, metalness: 0.5 }),
      trunk: new THREE.MeshStandardMaterial({ color: '#4a3a2c', roughness: 0.95, metalness: 0.0 }),
      canopy: new THREE.MeshStandardMaterial({ color: '#3f6a34', roughness: 0.9, metalness: 0.0, flatShading: true }),
      boulder: new THREE.MeshStandardMaterial({ color: '#7a746a', roughness: 0.92, metalness: 0.02, flatShading: true }),
      peak: new THREE.MeshStandardMaterial({ color: '#46566a', roughness: 1.0, metalness: 0.0, flatShading: true }),
      postBody: new THREE.MeshStandardMaterial({ color: '#e8e4d8', roughness: 0.6, metalness: 0.1 }),
      postBand: new THREE.MeshStandardMaterial({ color: '#ff7a1a', emissive: '#ff5a00', emissiveIntensity: 1.2, roughness: 0.4, metalness: 0.1 }),
      pole: new THREE.MeshStandardMaterial({ color: '#3a4048', roughness: 0.5, metalness: 0.75 }),
      lampHead: new THREE.MeshStandardMaterial({ color: '#2a2e33', emissive: '#ffd9a0', emissiveIntensity: 0.6, roughness: 0.4, metalness: 0.3 }),
      boardFrame: new THREE.MeshStandardMaterial({ color: '#20252c', roughness: 0.55, metalness: 0.6 })
    };
    this.accentLights = [];
    this.ledMats = [];
    this.facadeMats = [];
    this.wallGlowSprites = [];
    this.glassMat = new THREE.MeshStandardMaterial({ color: '#0a2c3a', roughness: 0.15, metalness: 0.5 });
    this.coinMat = new THREE.MeshStandardMaterial({ color: '#ffd166', emissive: '#ff9d00', emissiveIntensity: 1.3, metalness: 0.82, roughness: 0.22 });
    this.coinGlowMat = new THREE.SpriteMaterial({ map: this.tex.glow, color: '#ffc857', transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false });
    this.gateMatNext = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 0.8, 1.1), transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide });
    this.gateMatCurrent = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 2.8, 0.5), transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
    this.gateMatDone = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.55, 0.6), transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });

    // Terrain: vertex displacement from the rock height map (faded at the road).
    const rockDisp = this.rockSet.displacementMap;
    this.mats.rock.onBeforeCompile = (shader) => {
      shader.uniforms.uDispMap = { value: rockDisp };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n          attribute float aDisp;\n          uniform sampler2D uDispMap;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n          float dh = texture2D(uDispMap, uv * 2.4).r;\n          transformed += normal * (dh - 0.5) * 1.15 * aDisp;`);
    };
    this.mats.rock.customProgramCacheKey = () => 'sl-rock-disp';

    // Road zoomed slightly along the width so the paint lines sit at the edges.
    road.map.anisotropy = 4; road.normalMap.anisotropy = 4;
  }

  /** Alpha-cut foliage material: wind sway + subsurface scattering. */
  _makeFoliageMaterial(tex, sss = 1.0) {
    const mat = new THREE.MeshStandardMaterial({
      map: tex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85, metalness: 0.0
    });
    const uTime = this._foliageTime, uSunDir = this._sunDirU, uSunCol = this._sunColU, uSSS = { value: sss };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uTime; shader.uniforms.uSunDir = uSunDir;
      shader.uniforms.uSunCol = uSunCol; shader.uniforms.uSSS = uSSS;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n          uniform float uTime;\n          varying vec3 vWPos;\n          varying vec3 vWNormal;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n          vec3 iPos = vec3(0.0);\n          #ifdef USE_INSTANCING\n            iPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);\n          #endif\n          float sway = sin(uTime * 1.6 + iPos.x * 0.31 + iPos.z * 0.23) * 0.075 + sin(uTime * 3.3 + iPos.z * 0.57 + iPos.x * 0.11) * 0.03;\n          float bend = uv.y * uv.y;\n          transformed.x += sway * bend;\n          transformed.z += sway * 0.55 * bend;`)
        .replace('#include <project_vertex>', `\n          vec4 wPos4 = vec4(transformed, 1.0);\n          vec3 wNor3 = normal;\n          #ifdef USE_INSTANCING\n            wPos4 = instanceMatrix * wPos4;\n            wNor3 = mat3(instanceMatrix) * wNor3;\n          #endif\n          wPos4 = modelMatrix * wPos4;\n          vWPos = wPos4.xyz;\n          vWNormal = normalize(mat3(modelMatrix) * wNor3);\n          #include <project_vertex>`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n          uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uSSS;\n          varying vec3 vWPos; varying vec3 vWNormal;`)
        .replace('#include <opaque_fragment>', `\n          {\n            // Subsurface scattering: light from the sun wraps around thin leaves and\n            // shines through them when the view looks toward the sun.\n            vec3 Vw = normalize(cameraPosition - vWPos);\n            vec3 Lw = normalize(uSunDir);\n            float back = pow(clamp(dot(Vw, -Lw) * 0.5 + 0.5, 0.0, 1.0), 4.0);\n            float wrap = clamp((dot(normalize(vWNormal), Lw) + 0.5) / 1.5, 0.0, 1.0);\n            float thin = clamp(vUv.y * 0.8 + 0.2, 0.0, 1.0);\n            outgoingLight += diffuseColor.rgb * uSunCol * (back * 1.1 + wrap * 0.32) * uSSS * thin;\n          }\n          #include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => 'sl-foliage-sss';
    return mat;
  }

  // ============================================================ SKY & LIGHTS
  _initSky() {
    this.skyUniforms = {
      uTop: { value: new THREE.Color() }, uBottom: { value: new THREE.Color() },
      uSunColor: { value: new THREE.Color() }, uFogColor: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uNight: { value: 0 }, uTime: { value: 0 },
      uCamY: { value: 20 }, uCloudSteps: { value: 13 }, uCloudCover: { value: 0.5 }
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(520, 32, 18), mat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -100;
    this.scene.add(this.sky);

    // Tiny stand-in scene baked into the image-based lighting probe (PMREM).
    // The sky dome shares the live uniforms, so the probe follows the time of day.
    this.envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(new THREE.SphereGeometry(90, 24, 12), mat);
    this.envScene.add(envSky);
    this.envGroundMat = new THREE.MeshBasicMaterial({ color: '#3a3a3a' });
    const envGround = new THREE.Mesh(new THREE.CircleGeometry(88, 24), this.envGroundMat);
    envGround.rotation.x = -Math.PI / 2;
    envGround.position.y = -3;
    this.envScene.add(envGround);
  }

  _initLights() {
    this.hemi = new THREE.HemisphereLight(0x9bb7e6, 0x6a5345, 0.82);
    this.scene.add(this.hemi);

    // Bounce light: soft fill from the ground (cheap half of GI).
    this.bounce = new THREE.DirectionalLight(0x9a8a76, 0.35);
    this.bounce.position.set(-0.25, -1, 0.35);
    this.scene.add(this.bounce);

    // Soft-shadow sun. The shadow camera follows the skater (see update()).
    this.sun = new THREE.DirectionalLight(0xffb36b, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -36;
    this.sun.shadow.camera.right = 36;
    this.sun.shadow.camera.top = 36;
    this.sun.shadow.camera.bottom = -36;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 230;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.06;
    this.sun.shadow.radius = 3;
    this.sun.target.position.set(SL.menuIdle.x, 26, SL.menuIdle.z);
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // A few warm point lights at the hub spots (lamps glow at night).
    const hubIdx = [31, 150, 233];
    for (const i of hubIdx) {
      const l = new THREE.PointLight('#ffcf8a', 0, 26, 1.6);
      l.position.set(this.X[i], this.Y[i] + 5.6, this.Z[i]);
      this.scene.add(l);
      this.accentLights.push({ light: l, base: 0 });
    }
  }

  // ============================================================ TERRAIN (displaced)
  _initTerrain() {
    const x0 = -80, x1 = 80, z0 = -130, z1 = 130, step = 2.5;
    const nx = Math.round((x1 - x0) / step) + 1, nz = Math.round((z1 - z0) / step) + 1;
    const count = nx * nz;
    const pos = new Float32Array(count * 3), uv = new Float32Array(count * 2);
    const col = new Float32Array(count * 3), disp = new Float32Array(count);
    const rockA = new THREE.Color('#6a655a'), rockB = new THREE.Color('#8f887a'), moss = new THREE.Color('#55693b');
    const c = new THREE.Color(), c2 = new THREE.Color();
    let k = 0;
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const x = x0 + ix * step, z = z0 + iz * step;
        const ti = this._track(x, z);
        const ad = Math.abs(ti.d);
        const y = this._terrainY(x, z, ti);
        pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
        uv[k * 2] = x / 17; uv[k * 2 + 1] = z / 17;
        // Colour: grey rock with altitude, mossy green on the gentler valley ground.
        c.copy(rockA).lerp(rockB, clamp(y / 75, 0, 1));
        const mn = 0.5 + 0.5 * Math.sin(x * 0.16 + 1.7) * Math.sin(z * 0.12 - 0.6);
        const m = smooth(0.35, 0.72, mn) * clamp(1 - (ad - 6) / 55, 0, 1) * 0.8;
        c2.copy(c).lerp(moss, m);
        col[k * 3] = c2.r; col[k * 3 + 1] = c2.g; col[k * 3 + 2] = c2.b;
        disp[k] = smooth(4.6, 10.5, ad);
        k++;
      }
    }
    const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
    let t = 0;
    for (let iz = 0; iz < nz - 1; iz++) {
      for (let ix = 0; ix < nx - 1; ix++) {
        const a = iz * nx + ix, b = a + 1, d = a + nx, e = d + 1;
        idx[t++] = a; idx[t++] = d; idx[t++] = b;
        idx[t++] = b; idx[t++] = d; idx[t++] = e;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aDisp', new THREE.BufferAttribute(disp, 1));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.mats.rock);
    mesh.receiveShadow = true;
    mesh.name = 'Terrain';
    this.root.add(mesh);
    this.terrain = mesh;
  }

  // ============================================================ ROAD
  _initRoad() {
    // Main carriageway ribbon: 4 columns across (u = 0, 0.33, 0.67, 1).
    const cols = [-1, -0.33, 0.33, 1];
    const pos = [], uv = [], idx = [];
    for (let i = 0; i < N; i++) {
      const x = this.X[i], y = this.Y[i] + 0.04, z = this.Z[i];
      for (let j = 0; j < 4; j++) {
        const off = cols[j] * HALF;
        pos.push(x + this.NX[i] * off, y, z + this.NZ[i] * off);
        uv.push(j / 3, (i * STEP) / 8);
      }
    }
    for (let i = 0; i < N - 1; i++) {
      for (let j = 0; j < 3; j++) {
        const a = i * 4 + j, b = a + 1, c = a + 4, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const road = new THREE.Mesh(geo, this.mats.road);
    road.receiveShadow = true;
    road.name = 'Road';
    this.root.add(road);
    this.road = road;

    // Mossy shoulders, 1.3 m wide on both sides, 0.13 m below the road edge.
    for (const side of [-1, 1]) {
      const p2 = [], u2 = [], i2 = [];
      for (let i = 0; i < N; i++) {
        const y = this.Y[i] - 0.1 + 0.04;
        for (let j = 0; j < 2; j++) {
          const off = side * (HALF + j * (SHOULDER - HALF) / 2);
          p2.push(this.X[i] + this.NX[i] * off, y - j * 0.07, this.Z[i] + this.NZ[i] * off);
          u2.push((this.X[i] + this.NX[i] * off) / 4.5, (this.Z[i] + this.NZ[i] * off) / 4.5);
        }
      }
      for (let i = 0; i < N - 1; i++) {
        const a = i * 2, b = a + 1, c = a + 2, d = c + 1;
        if (side > 0) i2.push(a, c, b, b, c, d); else i2.push(a, b, c, b, d, c);
      }
      const g2 = new THREE.BufferGeometry();
      g2.setAttribute('position', new THREE.Float32BufferAttribute(p2, 3));
      g2.setAttribute('uv', new THREE.Float32BufferAttribute(u2, 2));
      g2.setIndex(i2);
      g2.computeVertexNormals();
      const shoulder = new THREE.Mesh(g2, this.mats.shoulder);
      shoulder.receiveShadow = true;
      this.root.add(shoulder);
    }
  }

  // ============================================================ PUDDLES (planar reflection)
  _initPuddles() {
    if (!this.rippleTex) return;
    const hp = SL.hairpins.map((h) => h.idx);
    const rampI = SL.ramps.map((r) => this._track(r.x, r.z).idx);
    const cands = [];
    for (let i = 12; i < N - 12; i++) {
      if (hp.some((h) => Math.abs(h - i) < 9)) continue;
      if (rampI.some((r) => Math.abs(r - i) < 9)) continue;
      const a = i - 5, b = i + 5;
      const dot = this.TX[a] * this.TX[b] + this.TZ[a] * this.TZ[b];
      cands.push({ i, dot });
    }
    cands.sort((p, q) => q.dot - p.dot);
    const chosen = [];
    for (const c of cands) {
      if (c.dot < 0.965) break;
      if (chosen.some((o) => Math.abs(o - c.i) < 70)) continue;
      chosen.push(c.i);
      if (chosen.length === 2) break;
    }
    for (const i of chosen) {
      const p = new PlanarPuddle({
        width: 7.4, depth: 11.5, rippleTex: this.rippleTex, noiseTex: this.noiseTex,
        strength: 0.92, alphaFloor: 0.42, tint: [1.02, 1.04, 1.08]
      });
      p.mesh.rotation.order = 'YXZ';
      p.setPose(this.X[i], this.Y[i] + 0.065, this.Z[i], Math.atan2(this.TX[i], this.TZ[i]));
      p.mesh.rotation.x = -Math.asin(clamp(this.TY[i], -0.6, 0.6));
      p.mesh.updateMatrixWorld(true);
      p.index = i;
      this.root.add(p.mesh);
      this.puddles.push(p);
    }
  }

  /** Called by the game before composer.render(): renders every puddle mirror. */
  renderPlanarReflections(renderer, camera) {
    if (!this.puddles.length || this.quality === 'low') return;
    const size = renderer.getDrawingBufferSize(this._rbs || (this._rbs = new THREE.Vector2()));
    // Avoid recursive mirror renders: hide every puddle while mirroring.
    for (const p of this.puddles) p.mesh.visible = false;
    for (const p of this.puddles) {
      if (!p.enabled) continue;
      p.render(renderer, this.scene, camera, size.x, size.y);
    }
    for (const p of this.puddles) p.mesh.visible = p.enabled;
  }

  // ============================================================ RAMPS
  _initRamps() {
    SL.ramps.forEach((d, i) => {
      const r = { ...d, id: 100 + i, baseY: this._track(d.x, d.z).y + 0.04 };
      // Snap the ramp base to the road surface under its centre.
      r.y = r.baseY;
      this.ramps.push(r);
      this.root.add(this._buildRampMesh(r));
    });
  }

  _rampProfile(r, t) {
    return r.type === 'quarter' ? t * t : t;
  }

  _buildRampMesh(r) {
    const group = new THREE.Group();
    const segs = 1;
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

    // Side skirts.
    const verts = [];
    const zs = [-r.l / 2, r.l / 2], ys = [0, r.h];
    for (const sx of [-r.w / 2, r.w / 2]) {
      const z0 = zs[0], z1 = zs[1], y0 = ys[0], y1 = ys[1];
      verts.push(sx, 0, z0, sx, 0, z1, sx, y1, z1, sx, 0, z0, sx, y1, z1, sx, y0, z0);
    }
    const sideGeo = new THREE.BufferGeometry();
    sideGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    sideGeo.computeVertexNormals();
    const sideUv = [];
    for (let i = 0; i < verts.length / 3; i++) sideUv.push(verts[i * 3 + 2] / 2.2, verts[i * 3 + 1] / 2.2);
    sideGeo.setAttribute('uv', new THREE.Float32BufferAttribute(sideUv, 2));
    const sides = new THREE.Mesh(sideGeo, this.mats.rampSide);
    sides.castShadow = true; sides.receiveShadow = true;
    group.add(sides);

    // Back wall.
    const back = new THREE.Mesh(new THREE.BoxGeometry(r.w, r.h + 0.2, 0.16), this.mats.rampSide);
    back.position.set(0, r.h / 2 - 0.08, r.l / 2 - 0.08);
    back.castShadow = true; back.receiveShadow = true;
    group.add(back);

    // Lip grind bar on wedge ramps.
    const lip = new THREE.Mesh(new THREE.BoxGeometry(r.w + 0.1, 0.06, 0.1), this.mats.metal);
    lip.position.set(0, r.h + 0.01, r.l / 2 - 0.05);
    lip.castShadow = true;
    group.add(lip);

    group.position.set(r.x, r.y, r.z);
    group.rotation.y = r.yaw;
    group.name = r.name || 'Ramp';
    return group;
  }

  /** Analytic ground under (x,z): road, shoulders, ramps, then rock banks. */
  getGroundInfo(x, z) {
    const ti = this._track(x, z);
    const ad = Math.abs(ti.d);
    let h, ramp = null, nx = 0, ny = 1, nz = 0;
    if (ad <= HALF + 0.05) {
      h = ti.y + 0.04; ramp = this._slope;
      // Road normal from the grade along the tangent.
      const g = ti.ty;
      nx = -g * ti.tx; nz = -g * ti.tz;
      const inv = 1 / Math.hypot(nx, 1, nz); nx *= inv; ny = inv; nz *= inv;
    } else if (ad <= SHOULDER) {
      h = ti.y - 0.06; ramp = this._slope;
      const g = ti.ty;
      nx = -g * ti.tx; nz = -g * ti.tz;
      const inv = 1 / Math.hypot(nx, 1, nz); nx *= inv; ny = inv; nz *= inv;
    } else {
      // Cut-rock bank: a wall you cannot ride up.
      h = ti.y + 0.95 + (ad - SHOULDER) * 2.4;
    }
    // Ends of the course are closed by rock walls.
    if (ti.beyond > 0) h = Math.max(h, ti.y + 0.95 + ti.beyond * 3.2);

    for (const r of this.ramps) {
      const dx = x - r.x, dz = z - r.z;
      const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      if (Math.abs(lx) <= r.w / 2 && Math.abs(lz) <= r.l / 2) {
        const t = lz / r.l + 0.5;
        const hh = r.baseY + r.h * this._rampProfile(r, t);
        if (hh > h - 0.05) {
          h = hh; ramp = r;
          const dph = r.type === 'quarter' ? 2 * t : 1;
          const kk = r.h * dph / r.l;
          nx = -kk * s; ny = 1; nz = -kk * c;
          const inv = 1 / Math.hypot(nx, ny, nz);
          nx *= inv; ny *= inv; nz *= inv;
        }
      }
    }
    return { h, ramp, nx, ny, nz };
  }

  /** Terrain height only (camera floor). */
  getHeight(x, z) {
    const ti = this._track(x, z);
    if (Math.abs(ti.d) <= SHOULDER) return ti.y;
    return this._terrainY(x, z, ti);
  }

  // ============================================================ RAILS (hairpin guard rails)
  _initRails() {
    SL.rails.forEach((d, i) => this.addRail({ ...d, id: i }));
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
    const len = a.distanceTo(b);
    const dir = new THREE.Vector3().subVectors(b, a).normalize();
    // Two stacked bars + posts sunk into the terrain.
    for (const up of [0, -0.42]) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, len, 10), this.mats.rail);
      bar.position.copy(a).add(b).multiplyScalar(0.5);
      bar.position.y += up;
      bar.quaternion.setFromUnitVectors(UP, dir);
      bar.castShadow = true;
      group.add(bar);
    }
    for (const t of [0.06, 0.36, 0.66, 0.94]) {
      const px = a.x + (b.x - a.x) * t, pz = a.z + (b.z - a.z) * t, py = a.y + (b.y - a.y) * t;
      const gy = this.getHeight(px, pz);
      const hh = Math.max(0.3, py - gy + 0.06);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, hh, 8), this.mats.rail);
      post.position.set(px, gy + hh / 2 - 0.06, pz);
      post.castShadow = true;
      group.add(post);
    }
    group.name = def.name || 'GuardRail';
    this.root.add(group);
    rail.group = group;
    this.rails.push(rail);
    return rail;
  }

  // ============================================================ COINS
  _initCoins() {
    const geo = new THREE.TorusGeometry(0.34, 0.095, 10, 26);
    const coreGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.11, 10);
    SL.coins.forEach((c, i) => {
      const y = c[1] + 1.05;
      const g = new THREE.Group();
      const ring = new THREE.Mesh(geo, this.coinMat);
      ring.castShadow = true;
      g.add(ring);
      const core = new THREE.Mesh(coreGeo, this.coinMat);
      core.rotation.x = Math.PI / 2;
      g.add(core);
      const glow = new THREE.Sprite(this.coinGlowMat);
      glow.scale.set(2.0, 2.0, 1);
      g.add(glow);
      g.position.set(c[0], y, c[2]);
      g.userData = { baseY: y, phase: i * 0.67, collected: false };
      g.visible = false;
      this.root.add(g);
      this.coins.push(g);
    });
  }

  // ============================================================ GATES
  _initGates() {
    this.gateRadius = 3.15;
    const ringGeo = new THREE.TorusGeometry(this.gateRadius, 0.085, 10, 60);
    const glowMat = new THREE.SpriteMaterial({ map: this.tex.glow, color: '#d8ff3e', transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false });
    SL.gates.forEach((d, i) => {
      const def = { x: d.x, y: d.y + 1.25, z: d.z, ry: d.ry };
      const g = new THREE.Group();
      const ring = new THREE.Mesh(ringGeo, this.gateMatNext);
      g.add(ring);
      for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
        const mark = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.1), this.gateMatNext);
        mark.position.set(Math.cos(a) * (this.gateRadius + 0.18), Math.sin(a) * (this.gateRadius + 0.18), 0);
        mark.rotation.z = a + Math.PI / 2;
        g.add(mark);
      }
      const glow = new THREE.Sprite(glowMat.clone());
      glow.scale.set(7.4, 7.4, 1);
      g.add(glow);
      g.position.set(def.x, def.y, def.z);
      g.rotation.y = d.ry;
      g.visible = false;
      this.root.add(g);
      this.gates.push({ group: g, ring, glow, def, index: i });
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
      if (i !== index) gate.group.scale.setScalar(1);
    });
  }

  // ============================================================ HAZARDS (rolling track mines)
  _initHazards() {
    const ballGeo = new THREE.IcosahedronGeometry(0.56, 1);
    const ballMat = new THREE.MeshStandardMaterial({ color: '#35090d', emissive: '#ff2f3f', emissiveIntensity: 2.3, roughness: 0.35, metalness: 0.35, flatShading: true });
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 0.28, 0.3), toneMapped: false });
    const glowMat = new THREE.SpriteMaterial({ map: this.tex.glow, color: '#ff3344', transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false });
    SL.hazards.forEach((d) => {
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
      this.root.add(g);
      this.hazards.push({ group: g, def: d });
    });
  }

  _stationPose(s) {
    const i = clamp(Math.round(s / STEP), 0, N - 1);
    return { x: this.X[i], y: this.Y[i], z: this.Z[i], nx: this.NX[i], nz: this.NZ[i] };
  }

  _updateHazards(dt) {
    this.hazardTime += dt;
    for (const h of this.hazards) {
      const d = h.def;
      const st = this._stationPose(d.s);
      const off = Math.sin(this.hazardTime * d.speed + d.phase) * Math.min(d.amp, HALF - 0.6);
      h.group.position.set(st.x + st.nx * off, st.y + 0.62, st.z + st.nz * off);
      h.group.rotation.x += dt * 2.4;
      h.group.rotation.z += dt * 1.8;
    }
  }

  // ============================================================ LAMPS (instanced poles + emissive heads + bloom sprites)
  _initLamps() {
    const defs = SL.lamps.map((l) => ({ i: clamp(l.i, 0, N - 1), side: l.side }));
    const count = defs.length;
    const poleGeo = new THREE.CylinderGeometry(0.055, 0.08, 5.4, 8);
    poleGeo.translate(0, 2.7, 0);
    const armGeo = new THREE.BoxGeometry(1.25, 0.07, 0.07);
    armGeo.translate(0.55, 5.3, 0);
    const headGeo = new THREE.SphereGeometry(0.2, 10, 8);
    headGeo.scale(1.5, 0.62, 0.9);
    const poles = new THREE.InstancedMesh(poleGeo, this.mats.pole, count);
    const arms = new THREE.InstancedMesh(armGeo, this.mats.pole, count);
    const heads = new THREE.InstancedMesh(headGeo, this.mats.lampHead, count);
    const dummy = new THREE.Object3D();
    const glowPos = new Float32Array(count * 3);
    defs.forEach((d, k) => {
      const off = d.side * (HALF + 0.75);
      const x = this.X[d.i] + this.NX[d.i] * off, z = this.Z[d.i] + this.NZ[d.i] * off;
      const y = this.Y[d.i] - 0.1;
      // Arm points across the road, toward the centreline.
      const yaw = Math.atan2(-this.NX[d.i] * d.side, -this.NZ[d.i] * d.side);
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      poles.setMatrixAt(k, dummy.matrix);
      arms.setMatrixAt(k, dummy.matrix);
      dummy.position.set(x + Math.cos(yaw) * 1.1, y, z - Math.sin(yaw) * 1.1);
      dummy.updateMatrix();
      heads.setMatrixAt(k, dummy.matrix);
      glowPos[k * 3] = x + Math.cos(yaw) * 1.1; glowPos[k * 3 + 1] = y + 5.22; glowPos[k * 3 + 2] = z - Math.sin(yaw) * 1.1;
    });
    poles.castShadow = true; heads.castShadow = false;
    this.root.add(poles, arms, heads);
    this.lampHeads = heads;
    this.lamps = defs;

    // Additive glow halos (one Points object for all lamps → emissive bloom look).
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.BufferAttribute(glowPos, 3));
    this.lampGlowMat = new THREE.PointsMaterial({
      map: this.tex.glow, color: '#ffd79a', size: 2.6, transparent: true, opacity: 0.25,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true
    });
    const glow = new THREE.Points(gg, this.lampGlowMat);
    glow.frustumCulled = false;
    glow.name = 'LampGlow';
    this.root.add(glow);
  }

  // ============================================================ BILLBOARDS (emissive + bloom)
  _makeBoardTexture(kind) {
    const W = 512, H = 256;
    const c = makeCanvas(W, H);
    const g = c.getContext('2d');
    const v = String(kind).includes('3') ? 1 : 0;
    const grd = g.createLinearGradient(0, 0, W, H);
    if (v === 0) { grd.addColorStop(0, '#0b1a3a'); grd.addColorStop(1, '#3a0f52'); }
    else { grd.addColorStop(0, '#102a1c'); grd.addColorStop(1, '#0b2140'); }
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    g.strokeStyle = v === 0 ? '#5fe0ff' : '#ffd166'; g.lineWidth = 10; g.strokeRect(10, 10, W - 20, H - 20);
    g.fillStyle = v === 0 ? '#7ff0ff' : '#ffe08a';
    g.font = '900 84px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(v === 0 ? 'SOUTH LANE' : 'KELOK 18', W / 2, 96);
    g.fillStyle = '#ffffff';
    g.font = '700 40px Arial, sans-serif';
    g.fillText(v === 0 ? 'TAIL · DOWNHILL' : 'RIMBA VALLEY', W / 2, 182);
    // Accent slashes.
    g.fillStyle = v === 0 ? 'rgba(255,90,160,0.85)' : 'rgba(120,255,170,0.85)';
    g.beginPath(); g.moveTo(40, H - 34); g.lineTo(150, H - 34); g.lineTo(176, H - 56); g.lineTo(66, H - 56); g.closePath(); g.fill();
    const tex = finishTexture(c, { wrap: false, name: 'board-' + v });
    return tex;
  }

  _initBoards() {
    const texs = [this._makeBoardTexture('Iklan_billboard1'), this._makeBoardTexture('Iklan_billboard3')];
    this.boardMats = texs.map((t) => new THREE.MeshStandardMaterial({
      map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.5, roughness: 0.6, metalness: 0.1
    }));
    const panelGeo = new THREE.PlaneGeometry(7.0, 3.4);
    const postGeo = new THREE.CylinderGeometry(0.11, 0.13, 5.2, 8);
    SL.boards.forEach((b) => {
      const i = clamp(b.i, 0, N - 1);
      const off = b.side * (HALF + 3.4);
      const x = this.X[i] + this.NX[i] * off, z = this.Z[i] + this.NZ[i] * off;
      const gy = this.getHeight(x, z);
      const g = new THREE.Group();
      const panel = new THREE.Mesh(panelGeo, this.boardMats[String(b.kind).includes('3') ? 1 : 0]);
      panel.position.y = 5.0;
      g.add(panel);
      const back = new THREE.Mesh(new THREE.BoxGeometry(7.2, 3.6, 0.16), this.mats.boardFrame);
      back.position.set(0, 5.0, -0.1);
      g.add(back);
      for (const px of [-2.4, 2.4]) {
        const post = new THREE.Mesh(postGeo, this.mats.pole);
        post.position.set(px, 3.4, -0.16);
        g.add(post);
      }
      // Face the road (panel +z toward the road centreline).
      g.position.set(x, gy - 1.0, z);
      g.rotation.y = Math.atan2(-this.NX[i] * b.side, -this.NZ[i] * b.side);
      g.name = b.kind;
      this.root.add(g);
    });
  }

  // ============================================================ ROADSIDE POSTS (instanced)
  _initPosts() {
    const list = [];
    for (let i = 6; i < N - 4; i += 5) {
      for (const side of [-1, 1]) {
        // Skip the inside of hairpins and the ramp zones.
        if (SL.rails.some((r) => {
          const dx = this.X[i] - (r.a[0] + r.b[0]) / 2, dz = this.Z[i] - (r.a[2] + r.b[2]) / 2;
          return dx * dx + dz * dz < 44;
        })) continue;
        if (SL.ramps.some((r) => Math.hypot(this.X[i] - r.x, this.Z[i] - r.z) < 9)) continue;
        if ((i / 5 + (side > 0 ? 0 : 1)) % 2 > 0.5) continue;
        list.push({ i, side });
      }
    }
    const bodyGeo = new THREE.CylinderGeometry(0.06, 0.07, 0.95, 7);
    bodyGeo.translate(0, 0.47, 0);
    const bandGeo = new THREE.CylinderGeometry(0.072, 0.072, 0.16, 7);
    bandGeo.translate(0, 0.74, 0);
    const bodies = new THREE.InstancedMesh(bodyGeo, this.mats.postBody, list.length);
    const bands = new THREE.InstancedMesh(bandGeo, this.mats.postBand, list.length);
    const dummy = new THREE.Object3D();
    list.forEach((p, k) => {
      const off = p.side * (HALF + 0.45);
      dummy.position.set(this.X[p.i] + this.NX[p.i] * off, this.Y[p.i] - 0.12, this.Z[p.i] + this.NZ[p.i] * off);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      bodies.setMatrixAt(k, dummy.matrix);
      bands.setMatrixAt(k, dummy.matrix);
    });
    bodies.castShadow = true;
    this.root.add(bodies, bands);
  }

  // ============================================================ BOULDERS (instanced)
  _initRocks() {
    const rand = mulberry32(8841);
    const count = 70;
    const mesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), this.mats.boulder, count);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    let k = 0, guard = 0;
    while (k < count && guard++ < 2000) {
      const i = 4 + Math.floor(rand() * (N - 8));
      const side = rand() > 0.5 ? 1 : -1;
      const off = side * (HALF + 1.9 + rand() * 9);
      const x = this.X[i] + this.NX[i] * off, z = this.Z[i] + this.NZ[i] * off;
      const ti = this._track(x, z);
      if (Math.abs(ti.d) < SHOULDER + 0.7) continue;
      if (Math.abs(ti.idx - i) > 3) continue; // avoid snapping to another leg of the switchback
      const s = 0.45 + rand() * 1.5;
      const y = Math.max(ti.y, this._terrainY(x, z, ti)) + s * 0.25;
      dummy.position.set(x, y, z);
      dummy.rotation.set(rand() * 3, rand() * 6, rand() * 3);
      dummy.scale.set(s * (0.8 + rand() * 0.5), s * (0.6 + rand() * 0.5), s * (0.8 + rand() * 0.5));
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
      col.setHSL(0.09, 0.08 + rand() * 0.06, 0.38 + rand() * 0.16);
      mesh.setColorAt(k, col);
      k++;
    }
    mesh.count = k;
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.name = 'Boulders';
    this.root.add(mesh);
  }

  // ============================================================ FOLIAGE (instanced, alpha-cut, SSS)
  _initFoliage() {
    const rand = mulberry32(6120);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    // ---- Trees: instanced trunks + canopies.
    const treeCount = 96;
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.2, 3.6, 6), this.mats.trunk, treeCount);
    const canopyGeo = new THREE.IcosahedronGeometry(1, 1);
    const canopies = new THREE.InstancedMesh(canopyGeo, this.mats.canopy, treeCount * 2);
    let tk = 0, ck = 0, guard = 0;
    while (tk < treeCount && guard++ < 6000) {
      const i = 2 + Math.floor(rand() * (N - 4));
      const side = rand() > 0.5 ? 1 : -1;
      const off = side * (SHOULDER + 3.5 + rand() * 26);
      const x = this.X[i] + this.NX[i] * off, z = this.Z[i] + this.NZ[i] * off;
      if (x < -74 || x > 74 || z < -122 || z > 122) continue;
      const ti = this._track(x, z);
      if (Math.abs(ti.d) < SHOULDER + 3.0) continue;
      if (Math.abs(ti.idx - i) > 3) continue;
      const y = this._terrainY(x, z, ti) - 0.25;
      const s = 0.8 + rand() * 0.9;
      dummy.position.set(x, y + 1.8 * s, z);
      dummy.rotation.set((rand() - 0.5) * 0.12, rand() * 6, (rand() - 0.5) * 0.12);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(tk, dummy.matrix);
      const hue = 0.26 + rand() * 0.08;

      for (let c = 0; c < 2; c++) {
        const cs = (1.7 + rand() * 1.1) * s;
        dummy.position.set(x + (rand() - 0.5) * 1.1 * s, y + (3.9 + c * 1.25 + rand() * 0.4) * s, z + (rand() - 0.5) * 1.1 * s);
        dummy.rotation.set(rand() * 3, rand() * 6, rand() * 3);
        dummy.scale.set(cs * 1.15, cs * 0.86, cs * 1.15);
        dummy.updateMatrix();
        canopies.setMatrixAt(ck, dummy.matrix);
        col.setHSL(hue + (rand() - 0.5) * 0.03, 0.34 + rand() * 0.16, 0.2 + rand() * 0.12);
        canopies.setColorAt(ck, col);
        ck++;
      }
      tk++;
    }
    trunks.count = tk; canopies.count = ck;
    trunks.castShadow = true; canopies.castShadow = true; canopies.receiveShadow = true;
    trunks.name = 'TreeTrunks'; canopies.name = 'TreeCanopies';
    this.root.add(trunks, canopies);

    // ---- Bushes: alpha-cut fern cards (subsurface scattering material).
    const bushMat = this._makeFoliageMaterial(this.leafTex, 1.25);
    const bushCount = 260;
    const bushes = new THREE.InstancedMesh(crossCardGeometry(2.6, 2.0, 3), bushMat, bushCount);
    let bk = 0; guard = 0;
    while (bk < bushCount && guard++ < 8000) {
      const i = 2 + Math.floor(rand() * (N - 4));
      const side = rand() > 0.5 ? 1 : -1;
      const off = side * (SHOULDER + 0.5 + rand() * 22);
      const x = this.X[i] + this.NX[i] * off, z = this.Z[i] + this.NZ[i] * off;
      if (x < -76 || x > 76 || z < -124 || z > 124) continue;
      const ti = this._track(x, z);
      if (Math.abs(ti.d) < SHOULDER + 0.35) continue;
      if (Math.abs(ti.idx - i) > 3) continue;
      if (SL.ramps.some((r) => Math.hypot(x - r.x, z - r.z) < 6)) continue;
      const y = Math.max(ti.y, this._terrainY(x, z, ti)) - 0.12;
      const s = 0.55 + rand() * 0.95;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, rand() * 6.28, 0);
      dummy.scale.set(s, s * (0.8 + rand() * 0.5), s);
      dummy.updateMatrix();
      bushes.setMatrixAt(bk, dummy.matrix);
      col.setHSL(0.27 + rand() * 0.06, 0.35 + rand() * 0.2, 0.42 + rand() * 0.2);
      bushes.setColorAt(bk, col);
      bk++;
    }
    bushes.count = bk;
    bushes.name = 'Bushes';
    bushes.customDepthMaterial = undefined;
    this.root.add(bushes);

    // ---- Grass tufts: alpha-cut cards along the shoulders (denser, smaller).
    const grassMat = this._makeFoliageMaterial(this.grassTex, 1.5);
    const grassCount = 900;
    const grass = new THREE.InstancedMesh(crossCardGeometry(1.1, 0.85, 2), grassMat, grassCount);
    let gk = 0; guard = 0;
    while (gk < grassCount && guard++ < 14000) {
      const i = 1 + Math.floor(rand() * (N - 2));
      const side = rand() > 0.5 ? 1 : -1;
      const off = side * (SHOULDER - 0.1 + rand() * 8.5);
      const x = this.X[i] + this.NX[i] * off, z = this.Z[i] + this.NZ[i] * off;
      const ti = this._track(x, z);
      if (Math.abs(ti.d) < SHOULDER - 0.15) continue;
      if (Math.abs(ti.idx - i) > 2) continue;
      const y = Math.max(ti.y - 0.14, this._terrainY(x, z, ti)) - 0.05;
      const s = 0.6 + rand() * 0.8;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, rand() * 6.28, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      grass.setMatrixAt(gk, dummy.matrix);
      col.setHSL(0.24 + rand() * 0.07, 0.4 + rand() * 0.2, 0.42 + rand() * 0.2);
      grass.setColorAt(gk, col);
      gk++;
    }
    grass.count = gk;
    grass.name = 'GrassTufts';
    this.root.add(grass);
    this.foliage = { bushes, grass, canopies, trunks };
  }

  // ============================================================ DISTANT PEAKS (instanced)
  _initBackdrop() {
    const rand = mulberry32(3309);
    const count = 22;
    const geo = new THREE.ConeGeometry(1, 1, 7, 1);
    geo.translate(0, 0.5, 0);
    const mesh = new THREE.InstancedMesh(geo, this.mats.peak, count);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const cx = SL.menuIdle.x, cz = SL.menuIdle.z;
    for (let k = 0; k < count; k++) {
      // Ring of peaks around the valley, lower on the open valley side.
      const a = (k / count) * Math.PI * 2 + rand() * 0.2;
      const towardValley = Math.cos(a) * VALLEY_X + Math.sin(a) * VALLEY_Z; // +1 = valley side
      const R = 290 + rand() * 120;
      const H = (towardValley > 0.2 ? 48 + rand() * 40 : 95 + rand() * 70);
      const W = 110 + rand() * 70;
      dummy.position.set(cx + Math.cos(a) * R, -32, cz + Math.sin(a) * R);
      dummy.rotation.set(0, rand() * 6, 0);
      dummy.scale.set(W, H, W);
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
      col.setHSL(0.58 + rand() * 0.04, 0.14 + rand() * 0.08, 0.26 + rand() * 0.1);
      mesh.setColorAt(k, col);
    }
    mesh.name = 'BackdropPeaks';
    mesh.frustumCulled = false;
    this.root.add(mesh);
  }

  // ============================================================ VALLEY MIST (drifting sprites)
  _initMist() {
    const rand = mulberry32(1177);
    this.mist = [];
    this.mistMat = new THREE.SpriteMaterial({
      map: this.tex.glow, color: '#cfd9e6', transparent: true, opacity: 0.12, depthWrite: false
    });
    for (let k = 0; k < 26; k++) {
      const i = 8 + Math.floor(rand() * (N - 16));
      const side = rand() > 0.5 ? 1 : -1;
      const off = side * (14 + rand() * 46);
      const x = this.X[i] + this.NX[i] * off, z = this.Z[i] + this.NZ[i] * off;
      const y = Math.min(this._terrainY(x, z), this.Y[i]) + 3 + rand() * 9;
      const s = new THREE.Sprite(this.mistMat);
      s.position.set(x, y, z);
      const sc = 16 + rand() * 22;
      s.scale.set(sc, sc * 0.55, 1);
      s.userData = { x, z, ph: rand() * 6.28, sp: 0.05 + rand() * 0.08, y };
      s.renderOrder = 8;
      this.root.add(s);
      this.mist.push(s);
    }
  }

  // ============================================================ FIREFLIES (night particles)
  _initFireflies() {
    const rand = mulberry32(208);
    const count = 110;
    const positions = new Float32Array(count * 3);
    this.pixelData = [];
    for (let k = 0; k < count; k++) {
      const i = 3 + Math.floor(rand() * (N - 6));
      const side = rand() > 0.5 ? 1 : -1;
      const off = side * (SHOULDER + 0.5 + rand() * 7);
      const x = this.X[i] + this.NX[i] * off, z = this.Z[i] + this.NZ[i] * off;
      const y = this.Y[i] + 0.6 + rand() * 2.6;
      positions[k * 3] = x; positions[k * 3 + 1] = y; positions[k * 3 + 2] = z;
      this.pixelData.push({ x, y, z, ph: rand() * 6.28, sp: 0.3 + rand() * 0.7, amp: 0.3 + rand() * 0.7 });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.fireflyMat = new THREE.PointsMaterial({
      map: this.tex.glow, color: '#d8ff8a', size: 0.3, transparent: true, opacity: 0.0,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true
    });
    this.pixels = new THREE.Points(geo, this.fireflyMat);
    this.pixels.frustumCulled = false;
    this.pixels.name = 'Fireflies';
    this.root.add(this.pixels);
  }

  _initRain() {
    const count = 1400;
    const positions = new Float32Array(count * 3);
    const rand = mulberry32(555);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rand() - 0.5) * 44;
      positions[i * 3 + 1] = rand() * 24;
      positions[i * 3 + 2] = (rand() - 0.5) * 34;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: this.tex.rain, size: 0.56, transparent: true, opacity: 0, depthWrite: false,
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
    this.envVersion++;
    this.pushEnvironment();
  }

  _copyEnv(src, dst) {
    for (const key of ['top', 'bottom', 'sun', 'fog', 'hemiSky', 'hemiGround']) dst[key].copy(src[key]);
    dst.hemiInt = src.hemiInt; dst.sunInt = src.sunInt; dst.exposure = src.exposure;
    dst.night = src.night;
    dst.sunDir.copy(src.sunDir);
  }

  applyWeather(weather, instant = false) {
    this.rainTarget = weather === 'rain' ? 1 : 0;
    if (instant) this.rainBlend = this.rainTarget;
    if (this.rainTarget > 0) this.rain.visible = true;
    this.envVersion++;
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
    this.skyUniforms.uCloudCover.value = 0.5 + rain * 0.3;

    const sunI = e.sunInt * (1 - rain * 0.55);
    this.sun.color.copy(e.sun);
    this.sun.intensity = sunI;
    this.sun.position.copy(e.sunDir).multiplyScalar(110).add(this.sun.target.position);

    this.hemi.color.copy(e.hemiSky);
    this.hemi.groundColor.copy(e.hemiGround);
    this.hemi.intensity = e.hemiInt * (1 - rain * 0.2);
    this.bounce.color.copy(e.hemiGround).lerp(e.hemiSky, 0.25);
    this.bounce.intensity = 0.38 * e.hemiInt * (1 - rain * 0.2);
    if (this.envGroundMat) this.envGroundMat.color.copy(e.hemiGround).multiplyScalar(0.55);

    if (this.scene.fog) {
      this.scene.fog.color.copy(fog);
      this.scene.fog.near = 45 - rain * 20;
      this.scene.fog.far = 235 - rain * 90;
    }
    const renderer = this.game?.renderer;
    if (renderer) renderer.toneMappingExposure = e.exposure * (1 - rain * 0.12);

    const night = this.skyUniforms.uNight.value;
    // Emissive + bloom sources follow the night factor.
    if (this.mats.lampHead) this.mats.lampHead.emissiveIntensity = 0.35 + night * 3.4;
    if (this.lampGlowMat) this.lampGlowMat.opacity = 0.10 + night * 0.5;
    for (const m of this.boardMats || []) m.emissiveIntensity = 0.35 + night * 2.0;
    for (const l of this.accentLights) l.light.intensity = night * 70 * (1 - rain * 0.2);
    for (const p of this.puddles) p.strength = 0.92;
    if (this.rain) this.rain.material.opacity = rain * 0.68;
    if (this.rainTarget === 0 && rain < 0.01) this.rain.visible = false;

    // Foliage SSS sun colour.
    this._sunDirU.value.copy(e.sunDir);
    this._sunColU.value.copy(e.sun).multiplyScalar(sunI * 0.42 * (1 - rain * 0.3));

    // Fog post-pass parameters.
    const f = this._fogParams;
    f.sunDir.copy(e.sunDir);
    f.sunColor.copy(e.sun).multiplyScalar(sunI * (1 - rain * 0.35));
    f.fogColor.copy(fog);
    f.density = (0.0085 + rain * 0.0075) * (1 + night * 0.25);
    f.falloff = 0.042 + rain * 0.012;
    f.baseY = 2;
    f.maxDist = 270 - rain * 70;
    f.night = night;
    f.scatter = 0.5 * (1 - rain * 0.55) + night * 0.05;
    f.time = this.elapsed;
  }

  getFogParams() { return this._fogParams; }

  setQuality(q) {
    this.quality = q;
    const quality = q === 'high' ? 3 : q === 'low' ? 1 : 2;
    this.sun.castShadow = quality > 1;
    const size = quality === 3 ? 2048 : quality === 2 ? 1024 : 512;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    }
    this.sun.shadow.radius = q === 'high' ? 3.5 : 2.5;
    this.skyUniforms.uCloudSteps.value = quality === 3 ? 22 : quality === 2 ? 13 : 7;
    if (this.rain) this.rain.geometry.setDrawRange(0, quality === 3 ? 1400 : quality === 2 ? 1000 : 550);
    if (this.pixels) this.pixels.geometry.setDrawRange(0, quality === 3 ? this.pixelData.length : quality === 2 ? Math.floor(this.pixelData.length * 0.65) : Math.floor(this.pixelData.length * 0.4));
    // Planar reflections off on low; volumetric fog pass replaces scene.fog on medium/high.
    for (const p of this.puddles) { p.enabled = q !== 'low'; p.mesh.visible = p.enabled; }
    if (q === 'low') {
      if (!this.scene.fog) this.scene.fog = new THREE.Fog(this.env.fog.getHex(), 45, 235);
      for (const s of this.mist) s.visible = false;
    } else {
      this.scene.fog = null;
      for (const s of this.mist) s.visible = true;
    }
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

  /** Checks a player point against active hazards. */
  checkHazardHit(px, py, pz) {
    if (!this.hazardsActive) return false;
    for (const h of this.hazards) {
      const p = h.group.position;
      if (Math.abs(py - p.y) < 1.2 && Math.hypot(px - p.x, pz - p.z) < 1.05) return true;
    }
    return false;
  }

  // ============================================================ MENU CAMERA
  /** Scenic orbit from the valley side, looking back up at the switchbacks. */
  menuCamera(elapsed, narrow, out) {
    const cx = SL.menuIdle.x, cz = SL.menuIdle.z;
    const cy = this.Y[Math.round(N * 0.5)];
    const a = Math.sin(elapsed * 0.055) * 0.62;
    const ca = Math.cos(a), sa = Math.sin(a);
    const dx = VALLEY_X * ca - VALLEY_Z * sa, dz = VALLEY_X * sa + VALLEY_Z * ca;
    const R = narrow ? 33 : 40;
    out.px = cx + dx * R;
    out.pz = cz + dz * R;
    out.py = cy + 19 + Math.sin(elapsed * 0.11) * 1.4;
    out.lx = cx + (narrow ? 6 : 0);
    out.ly = cy - 2.0;
    out.lz = cz;
    return out;
  }

  // ============================================================ FRAME UPDATE
  update(dt, elapsed, camera) {
    this.elapsed = elapsed;
    this._foliageTime.value = elapsed;
    const e = this.env, t = this.envTarget;
    const k = 1 - Math.exp(-1.7 * dt);
    e.hemiInt += (t.hemiInt - e.hemiInt) * k;
    e.sunInt += (t.sunInt - e.sunInt) * k;
    e.exposure += (t.exposure - e.exposure) * k;
    e.night += (t.night - e.night) * k;
    e.top.lerp(t.top, k); e.bottom.lerp(t.bottom, k); e.sun.lerp(t.sun, k);
    e.fog.lerp(t.fog, k); e.hemiSky.lerp(t.hemiSky, k); e.hemiGround.lerp(t.hemiGround, k);
    e.sunDir.lerp(t.sunDir, k).normalize();
    this.rainBlend += (this.rainTarget - this.rainBlend) * k;
    if (this.rainTarget > 0 || this.rainBlend > 0.01) this.rain.visible = true;

    // Is the environment still blending? (The game re-bakes the GI probe then.)
    const cd = (a, b) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b);
    this.envBlending = Math.abs(e.hemiInt - t.hemiInt) > 0.004
      || Math.abs(e.sunInt - t.sunInt) > 0.02
      || Math.abs(e.night - t.night) > 0.004
      || Math.abs(e.exposure - t.exposure) > 0.004
      || cd(e.top, t.top) > 0.02
      || cd(e.bottom, t.bottom) > 0.02
      || Math.abs(this.rainBlend - this.rainTarget) > 0.003;

    this.sky.position.copy(camera.position);
    this.skyUniforms.uCamY.value = camera.position.y;

    // Shadow camera follows the skater so the 2048 map stays sharp.
    const ph = this.game?.physics;
    const fx = ph ? ph.x : SL.menuIdle.x, fy = ph ? ph.y : this.Y[Math.round(N * 0.5)], fz = ph ? ph.z : SL.menuIdle.z;
    this.sun.target.position.set(fx, fy, fz);
    this.sun.target.updateMatrixWorld();
    this.pushEnvironment();

    // Coins.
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
        current.glow.material.opacity = 0.22 + Math.sin(elapsed * 4.2) * 0.08;
      }
    }
    // Hazards.
    if (this.hazardsActive) this._updateHazards(dt);

    // Puddle ripple time.
    for (const p of this.puddles) p.uniforms.uTime.value = elapsed;

    // Valley mist drift.
    if (this.mist.length && this.quality !== 'low') {
      const night = this.skyUniforms.uNight.value;
      this.mistMat.opacity = 0.07 + night * 0.05 + this.rainBlend * 0.08;
      for (const s of this.mist) {
        const u = s.userData;
        s.position.x = u.x + Math.sin(elapsed * u.sp + u.ph) * 7;
        s.position.z = u.z + Math.cos(elapsed * u.sp * 0.7 + u.ph) * 5;
        s.position.y = u.y + Math.sin(elapsed * u.sp * 1.3 + u.ph) * 0.8;
      }
    }

    // Fireflies at night.
    if (this.pixels) {
      const night = this.skyUniforms.uNight.value;
      this.fireflyMat.opacity = Math.max(0, night - 0.15) * 0.9 * (1 - this.rainBlend * 0.6);
      if (this.fireflyMat.opacity > 0.01) {
        const arr = this.pixels.geometry.attributes.position.array;
        const n = Math.min(this.pixelData.length, this.pixels.geometry.drawRange.count === Infinity ? this.pixelData.length : this.pixels.geometry.drawRange.count);
        for (let i = 0; i < n; i++) {
          const p = this.pixelData[i];
          arr[i * 3] = p.x + Math.sin(elapsed * p.sp + p.ph) * p.amp;
          arr[i * 3 + 1] = p.y + Math.sin(elapsed * p.sp * 1.4 + p.ph) * 0.32;
          arr[i * 3 + 2] = p.z + Math.cos(elapsed * p.sp * 0.8 + p.ph) * p.amp;
        }
        this.pixels.geometry.attributes.position.needsUpdate = true;
      }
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
        if (arr[j + 1] < -10) {
          arr[j] = ((i * 73) % 44) - 22;
          arr[j + 1] = 8 + ((i * 19) % 12);
          arr[j + 2] = ((i * 37) % 34) - 17;
        }
      }
      this.rain.position.set(cx, cy, cz);
      pos.needsUpdate = true;
    }
  }
}
