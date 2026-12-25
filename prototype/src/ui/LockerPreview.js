// Rotating 3D locker preview. Uses the same Skater model as gameplay so what
// the player equips is exactly what they see on the board.
import * as THREE from 'three';
import { Skater } from '../player/Skater.js';

export class LockerPreview {
  constructor(look) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 40);
    this.camera.position.set(0.0, 1.38, 5.6);
    this.camera.lookAt(0, 0.86, 0);

    this.scene.add(new THREE.HemisphereLight(0xfff0dd, 0x262e3d, 1.25));
    const key = new THREE.DirectionalLight(0xffe3c6, 3.0);
    key.position.set(2.8, 4.4, 4.2);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -2.4; key.shadow.camera.right = 2.4;
    key.shadow.camera.top = 3.2; key.shadow.camera.bottom = -1.5;
    key.shadow.camera.near = 0.5; key.shadow.camera.far = 14;
    key.shadow.bias = -0.0008;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7fd4ff, 2.2);
    rim.position.set(-3.2, 2.4, -3.0);
    this.scene.add(rim);
    const warm = new THREE.PointLight(0xff7a4d, 10, 8, 2);
    warm.position.set(-1.6, 0.6, 2.0);
    this.scene.add(warm);

    // Stage disc with a lime rim.
    const stage = new THREE.Mesh(
      new THREE.CylinderGeometry(1.32, 1.4, 0.14, 48),
      new THREE.MeshStandardMaterial({ color: '#1b222d', roughness: 0.42, metalness: 0.45 })
    );
    stage.position.y = -0.08;
    stage.receiveShadow = true;
    this.scene.add(stage);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.36, 0.022, 8, 64),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.25, 1.85, 0.35), toneMapped: false })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.0;
    this.scene.add(ring);
    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(1.05, 0.012, 8, 64),
      new THREE.MeshBasicMaterial({ color: '#ff6a3d', transparent: true, opacity: 0.55 })
    );
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = 0.005;
    this.scene.add(ring2);

    this.skater = new Skater(look, { preview: true });
    this.scene.add(this.skater.root);

    this.renderer = null;
    this.canvas = null;
    this.active = false;
    this.dragging = false;
    this.angle = 2.55;
    this.time = 0;
    this._w = 0; this._h = 0;
  }

  mount(canvas) {
    if (this.canvas === canvas && this.renderer) return;
    this.disposeRenderer();
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this._w = 0; this._h = 0;
  }

  disposeRenderer() {
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
  }

  unmount() {
    this.active = false;
  }

  setLook(look) {
    this.skater.applyLook(look);
  }

  resize() {
    if (!this.renderer || !this.canvas) return;
    const w = Math.max(2, this.canvas.clientWidth | 0);
    const h = Math.max(2, this.canvas.clientHeight | 0);
    if (w === this._w && h === this._h) return;
    this._w = w; this._h = h;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render(dt) {
    if (!this.active || !this.renderer) return;
    this.resize();
    this.time += dt;
    if (!this.dragging) this.angle += dt * 0.45;
    const s = {
      yaw: this.angle, speed: 0, grounded: true, airTime: 0, vy: 0, steer: 0,
      pushing: false, pushPhase: 0, manual: false, noseManual: false, grinding: false,
      balance: 0, slideAngle: 0, boardRoll: 0, boardYaw: 0, bailTime: -1, elapsed: this.time
    };
    this.skater.updatePose(dt, s);
    this.renderer.render(this.scene, this.camera);
  }
}
