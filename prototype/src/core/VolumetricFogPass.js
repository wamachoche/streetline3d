// Volumetric height fog with sun in-scattering (a screen-space post pass).
//
// For every pixel the pass rebuilds the world-space view ray from the depth
// buffer and integrates an exponential height-fog density along that ray up to
// the scene depth (analytic integral, so it is cheap). A drifting noise field
// modulates the density into wisps, and a second noise sample toward the sun
// gives soft light shafts. Sun in-scattering uses a forward-scattering phase
// function, so the mist glows when you look toward the sun. Runs before SSR and
// bloom, on the linear HDR frame.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VERT = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D tDiffuse;
  uniform sampler2D tDepth;
  uniform sampler2D tNoise;
  uniform mat4 uInvViewProj;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uFogColor;
  uniform float uDensity;
  uniform float uFalloff;
  uniform float uBaseY;
  uniform float uMaxDist;
  uniform float uTime;
  uniform float uNight;
  uniform float uScatter;
  varying vec2 vUv;

  float densityAt(float y) {
    return uDensity * exp(-uFalloff * (y - uBaseY));
  }

  void main() {
    vec3 scene = texture2D(tDiffuse, vUv).rgb;
    float d = texture2D(tDepth, vUv).x;

    vec4 wp = uInvViewProj * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    vec3 worldPos = wp.xyz / wp.w;
    vec3 ray = worldPos - uCamPos;
    float tScene = length(ray);
    ray /= max(tScene, 0.0001);

    float sky = step(0.99999, d);
    float far = uMaxDist * (1.0 + 0.6 * sky);
    float tMax = min(tScene, far);

    // Analytic integral of density along the ray: camY + ray.y * s.
    float k = uFalloff;
    float e0 = exp(-k * (uCamPos.y - uBaseY));
    float tau;
    float ry = ray.y;
    if (abs(ry) < 0.0001) tau = uDensity * e0 * tMax;
    else tau = uDensity * e0 * (1.0 - exp(-k * ry * tMax)) / (k * ry);
    tau = max(tau, 0.0);

    // Drifting wisps: two noise octaves sampled around the middle of the ray.
    vec3 mid = uCamPos + ray * min(tMax, 34.0);
    float n1 = texture2D(tNoise, mid.xz * 0.011 + vec2(uTime * 0.0060, uTime * 0.0035)).r;
    float n2 = texture2D(tNoise, mid.xz * 0.031 - vec2(uTime * 0.0100, uTime * 0.0060)).r;
    float wisp = mix(0.55, 1.55, n1 * 0.62 + n2 * 0.38);
    // Thin the fog with height so peaks stay crisp.
    float heightThin = mix(1.0, 0.35, smoothstep(6.0, 46.0, mid.y));
    tau *= wisp * heightThin;

    float T = exp(-tau);

    // Lighting: ambient fog colour + forward-scattered sun + soft light shafts.
    vec3 sd = normalize(uSunDir);
    float cosT = max(dot(ray, sd), 0.0);
    float phase = 0.40 + 0.60 * pow(cosT, 5.0) + 0.50 * pow(cosT, 42.0);
    vec3 sp = uCamPos + ray * min(tMax, 26.0) + sd * 11.0;
    float shaft = texture2D(tNoise, sp.xz * 0.024 + vec2(uTime * 0.003, -uTime * 0.002)).r;
    shaft = smoothstep(0.30, 0.82, shaft);
    vec3 lit = uFogColor * (1.0 - 0.30 * uNight) + uSunColor * phase * uScatter * (0.30 + 0.70 * shaft);

    // Fade the fog on very near pixels so the skater stays crisp.
    float nearFade = smoothstep(2.0, 12.0, tScene);
    float f = (1.0 - T) * nearFade;
    gl_FragColor = vec4(mix(scene, lit, clamp(f, 0.0, 1.0)), 1.0);
  }
`;

export class VolumetricFogPass {
  constructor(camera, noiseTex) {
    this.camera = camera;
    this.enabled = true;
    this.needsSwap = true;
    this.uniforms = {
      tDiffuse: { value: null },
      tDepth: { value: null },
      tNoise: { value: noiseTex },
      uInvViewProj: { value: new THREE.Matrix4() },
      uCamPos: { value: new THREE.Vector3() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color(1, 1, 1) },
      uFogColor: { value: new THREE.Color(0.5, 0.6, 0.7) },
      uDensity: { value: 0.010 },
      uFalloff: { value: 0.038 },
      uBaseY: { value: 0 },
      uMaxDist: { value: 230 },
      uTime: { value: 0 },
      uNight: { value: 0 },
      uScatter: { value: 0.5 }
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG,
      depthTest: false, depthWrite: false
    });
    this.fsQuad = new FullScreenQuad(this.material);
    this._vp = new THREE.Matrix4();
  }

  setSize() { /* full screen quad: nothing to resize */ }

  render(renderer, writeBuffer, readBuffer) {
    const u = this.uniforms;
    const cam = this.camera;
    const src = this.source;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = readBuffer.depthTexture || null;
    u.uInvViewProj.value.copy(cam.projectionMatrix).multiply(cam.matrixWorldInverse).invert();
    cam.getWorldPosition(u.uCamPos.value);
    if (src) {
      u.uSunDir.value.copy(src.sunDir);
      u.uSunColor.value.copy(src.sunColor);
      u.uFogColor.value.copy(src.fogColor);
      u.uDensity.value = src.density;
      u.uFalloff.value = src.falloff;
      u.uBaseY.value = src.baseY;
      u.uMaxDist.value = src.maxDist;
      u.uNight.value = src.night;
      u.uScatter.value = src.scatter;
      u.uTime.value = src.time;
    }
    u.uInvViewProj.value.copy(cam.projectionMatrix).multiply(cam.matrixWorldInverse).invert();
    renderer.setRenderTarget(writeBuffer);
    this.fsQuad.render(renderer);
  }

  dispose() {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}
