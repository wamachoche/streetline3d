// Screen-space reflections (SSR).
// A post pass that reads the scene colour + depth buffers, rebuilds view-space
// positions and normals from the depth buffer, and ray-marches a reflection
// ray for the up-facing glossy floor. Reflected colour is added on top of the
// frame with a Fresnel weight. Runs before bloom and tone mapping.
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
  uniform vec2 uRes;
  uniform float uNear;
  uniform float uFar;
  uniform float uStrength;
  uniform float uSteps;
  uniform float uMaxDist;
  uniform mat4 uProj;
  uniform mat4 uInvProj;
  uniform vec3 uUpView;
  varying vec2 vUv;

  float viewDistance(float d) {
    float z = d * 2.0 - 1.0;
    return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear));
  }
  vec3 viewPos(vec2 uv, float d) {
    vec4 clip = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    vec4 v = uInvProj * clip;
    return v.xyz / v.w;
  }

  void main() {
    vec4 base = texture2D(tDiffuse, vUv);
    gl_FragColor = base;
    if (uStrength <= 0.001 || uSteps < 1.0) return;

    float d = texture2D(tDepth, vUv).x;
    if (d >= 0.99999) return; // sky

    vec3 P = viewPos(vUv, d);
    vec2 tx = 1.0 / uRes;

    // View-space normal from neighbouring depth samples.
    float dx = texture2D(tDepth, vUv + vec2(tx.x, 0.0)).x;
    float dy = texture2D(tDepth, vUv + vec2(0.0, tx.y)).x;
    vec3 Px = viewPos(vUv + vec2(tx.x, 0.0), dx);
    vec3 Py = viewPos(vUv + vec2(0.0, tx.y), dy);
    vec3 N = normalize(cross(Py - P, Px - P));
    if (N.z < 0.0) N = -N;

    // Only reflect on surfaces that face up (floor, ramps, ledges, pad tops).
    float up = dot(N, normalize(uUpView));
    if (up < 0.35) return;

    vec3 V = normalize(P);
    vec3 R = reflect(V, N);
    if (R.z > 0.35) return; // reflection points at the camera: not visible

    vec3 ro = P + N * 0.04;
    float maxDist = uMaxDist;
    float hitT = -1.0;
    vec2 hitUV = vec2(0.0);
    float prevT = 0.0;

    for (int i = 0; i < 48; i++) {
      if (float(i) >= uSteps) break;
      float t = 0.4 * float(i + 1);
      if (t > maxDist) break;
      vec3 sp = ro + R * t;
      vec4 clip = uProj * vec4(sp, 1.0);
      if (clip.w <= 0.0001) break;
      vec2 uv = (clip.xy / clip.w) * 0.5 + 0.5;
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
      float sd = texture2D(tDepth, uv).x;
      if (sd < 0.99999) {
        float sceneDist = viewDistance(sd);
        float rayDist = -sp.z;
        float diff = rayDist - sceneDist;
        if (diff > 0.04 && diff < max(0.35, t * 0.16)) {
          // Small binary refine between the last free step and this one.
          float lo = prevT, hi = t;
          for (int k = 0; k < 5; k++) {
            float mid = (lo + hi) * 0.5;
            vec3 mp = ro + R * mid;
            vec4 mc = uProj * vec4(mp, 1.0);
            if (mc.w <= 0.0001) break;
            vec2 muv = (mc.xy / mc.w) * 0.5 + 0.5;
            float md = texture2D(tDepth, muv).x;
            if (md < 0.99999 && (-mp.z) - viewDistance(md) > 0.02) { hi = mid; hitUV = muv; } else { lo = mid; }
          }
          hitT = hi;
          break;
        }
      }
      prevT = t;
    }

    if (hitT < 0.0) return;

    vec3 refl = texture2D(tDiffuse, hitUV).rgb;
    float fade = 1.0 - smoothstep(maxDist * 0.55, maxDist, hitT);
    float edge = smoothstep(0.0, 0.05, vUv.x) * smoothstep(0.0, 0.05, 1.0 - vUv.x)
               * smoothstep(0.0, 0.05, vUv.y) * smoothstep(0.0, 0.05, 1.0 - vUv.y);
    float fres = 0.05 + 0.95 * pow(1.0 - clamp(dot(-V, N), 0.0, 1.0), 4.0);
    float mask = smoothstep(0.45, 0.9, up);
    float w = clamp(fres * 1.15 + 0.12, 0.0, 0.85) * fade * mask * edge * uStrength;
    gl_FragColor.rgb = base.rgb + refl * w;
  }
`;

export class SsrPass {
  constructor(camera, { strength = 0.85, steps = 26, maxDist = 18 } = {}) {
    this.camera = camera;
    this.needsSwap = true;
    this.enabled = true;
    this._baseStrength = strength;
    this.uniforms = {
      tDiffuse: { value: null },
      tDepth: { value: null },
      uRes: { value: new THREE.Vector2(1, 1) },
      uNear: { value: camera.near },
      uFar: { value: camera.far },
      uStrength: { value: strength },
      uSteps: { value: steps },
      uMaxDist: { value: maxDist },
      uProj: { value: new THREE.Matrix4() },
      uInvProj: { value: new THREE.Matrix4() },
      uUpView: { value: new THREE.Vector3(0, 1, 0) }
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG,
      depthTest: false, depthWrite: false
    });
    this.fsQuad = new FullScreenQuad(this.material);
  }

  setSize(w, h) {
    this.uniforms.uRes.value.set(Math.max(2, w), Math.max(2, h));
  }

  setQuality(q) {
    if (q === 'high') { this.uniforms.uSteps.value = 26; this._baseStrength = 0.9; }
    else { this.uniforms.uSteps.value = 16; this._baseStrength = 0.65; }
  }

  render(renderer, writeBuffer, readBuffer) {
    const u = this.uniforms;
    const cam = this.camera;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = readBuffer.depthTexture || null;
    u.uNear.value = cam.near;
    u.uFar.value = cam.far;
    u.uProj.value.copy(cam.projectionMatrix);
    u.uInvProj.value.copy(cam.projectionMatrixInverse);
    u.uUpView.value.set(0, 1, 0).transformDirection(cam.matrixWorldInverse);
    const active = Boolean(readBuffer.depthTexture) && Number(u.uSteps.value) >= 1;
    u.uStrength.value = active ? this._baseStrength : 0;
    renderer.setRenderTarget(writeBuffer);
    this.fsQuad.render(renderer);
  }

  dispose() {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}
