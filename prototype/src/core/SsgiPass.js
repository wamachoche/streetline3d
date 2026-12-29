// Screen-space global illumination: one bounce of nearby colour plus contact
// occlusion, gathered from the colour and depth of the current frame.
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
  uniform mat4 uProj;
  uniform mat4 uInvProj;
  uniform float uRadius;
  uniform float uBounce;
  uniform float uOcclusion;
  uniform int uSamples;
  varying vec2 vUv;

  vec3 viewPos(vec2 uv) {
    float d = texture2D(tDepth, uv).x;
    vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    return v.xyz / v.w;
  }

  void main() {
    vec4 base = texture2D(tDiffuse, vUv);
    gl_FragColor = base;
    if (texture2D(tDepth, vUv).x >= 0.99999) return; // sky

    vec3 P = viewPos(vUv);
    vec2 tx = 1.0 / uRes;
    // Use the closer neighbour on each axis so edges do not bend the normal.
    vec3 r = viewPos(vUv + vec2(tx.x, 0.0)) - P, l = P - viewPos(vUv - vec2(tx.x, 0.0));
    vec3 t = viewPos(vUv + vec2(0.0, tx.y)) - P, b = P - viewPos(vUv - vec2(0.0, tx.y));
    vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));

    // Project the world-space radius to screen space.
    float ry = min(0.2, uRadius * uProj[1][1] * 0.5 / max(-P.z, 0.1));
    vec2 rad = vec2(ry * uRes.y / uRes.x, ry);
    float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

    vec3 bounce = vec3(0.0);
    float occ = 0.0;
    for (int i = 0; i < 16; i++) {
      if (i >= uSamples) break;
      float k = (float(i) + 0.5) / float(uSamples);
      float a = 2.3999632 * float(i) + noise * 6.2831853;
      vec2 uv = vUv + vec2(cos(a), sin(a)) * sqrt(k) * rad;
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
      if (texture2D(tDepth, uv).x >= 0.99999) continue;
      vec3 D = viewPos(uv) - P;
      float len = length(D);
      float facing = max(dot(N, D / max(len, 0.0001)) - 0.08, 0.0);
      float w = facing * (1.0 - smoothstep(uRadius * 0.6, uRadius * 1.4, len));
      occ += w;
      bounce += min(texture2D(tDiffuse, uv).rgb, vec3(4.0)) * w;
    }
    float n = float(uSamples);
    float ao = 1.0 - clamp(occ / n * uOcclusion, 0.0, 0.6);
    // Tint the bounce by the receiving surface, as a stand-in for its albedo.
    vec3 tint = base.rgb / (max(base.r, max(base.g, base.b)) + 0.05);
    gl_FragColor.rgb = base.rgb * ao + bounce / n * tint * uBounce;
  }
`;

export class SsgiPass {
  constructor(camera, depthSource) {
    this.camera = camera;
    this.depthSource = depthSource;
    this.needsSwap = true;
    this.enabled = true;
    this.uniforms = {
      tDiffuse: { value: null },
      tDepth: { value: null },
      uRes: { value: new THREE.Vector2(1, 1) },
      uProj: { value: new THREE.Matrix4() },
      uInvProj: { value: new THREE.Matrix4() },
      uRadius: { value: 1.6 },
      uBounce: { value: 1.2 },
      uOcclusion: { value: 1.4 },
      uSamples: { value: 16 }
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG,
      depthTest: false, depthWrite: false
    });
    this.fsQuad = new FullScreenQuad(this.material);
  }

  setSize(w, h) { this.uniforms.uRes.value.set(Math.max(2, w), Math.max(2, h)); }

  render(renderer, writeBuffer, readBuffer) {
    const u = this.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = this.depthSource.depthTexture;
    u.uProj.value.copy(this.camera.projectionMatrix);
    u.uInvProj.value.copy(this.camera.projectionMatrixInverse);
    renderer.setRenderTarget(writeBuffer);
    this.fsQuad.render(renderer);
  }

  dispose() {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}
