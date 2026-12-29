// Renders the scene into its own target so later post passes can sample the
// depth buffer. The composer's ping-pong buffers are cleared by each pass, so
// depth kept in them is lost after the first one.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export class ScenePass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = false;
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType)
    });
    this.copy = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: this.target.texture } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { gl_FragColor = texture2D(tDiffuse, vUv); }',
      depthTest: false, depthWrite: false
    });
    this.fsQuad = new FullScreenQuad(this.copy);
  }

  get depthTexture() { return this.target.depthTexture; }

  setSize(w, h) { this.target.setSize(w, h); }

  render(renderer, writeBuffer, readBuffer) {
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(readBuffer);
    this.fsQuad.render(renderer);
  }

  dispose() {
    this.target.depthTexture.dispose();
    this.target.dispose();
    this.copy.dispose();
    this.fsQuad.dispose();
  }
}
