// Planar reflection for the puddles on the SOULTH LANE road.
//
// Each puddle is a flat plane. Every frame the scene is rendered once more from
// a camera mirrored across the puddle plane into a half-resolution render
// target (with an oblique near plane so geometry below the puddle is clipped).
// The puddle shader then samples that target through the virtual camera's
// texture matrix, perturbed by two scrolling ripple normal maps (animated
// normals) so the reflection wobbles like water.
import * as THREE from 'three';

const VERT = /* glsl */`
  uniform mat4 uTextureMatrix;
  varying vec3 vWorld;
  varying vec2 vUv;
  varying vec4 vReflect;
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vReflect = uTextureMatrix * world;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D tReflect;
  uniform sampler2D tRipple;
  uniform sampler2D tNoise;
  uniform float uTime;
  uniform vec2 uSize;
  uniform float uStrength;
  uniform float uAlphaFloor;
  uniform vec3 uTint;
  varying vec3 vWorld;
  varying vec2 vUv;
  varying vec4 vReflect;

  void main() {
    // Puddle outline: broken up by noise, with a soft square falloff at the border.
    float m = texture2D(tNoise, vUv * 1.35 + vec2(0.17, 0.41)).r;
    float m2 = texture2D(tNoise, vUv * 3.1 - vec2(0.23, 0.11)).r;
    float shape = smoothstep(0.40, 0.62, m * 0.72 + m2 * 0.28);
    vec2 e = smoothstep(vec2(0.0), vec2(0.10), vUv) * smoothstep(vec2(0.0), vec2(0.10), 1.0 - vUv);
    float mask = shape * e.x * e.y;
    float a = mask * uStrength;
    if (a < 0.012) discard;

    // Animated normals: two ripple normal maps scrolling in different directions.
    vec2 p = (vUv - 0.5) * uSize;
    vec3 n1 = texture2D(tRipple, p * 0.21 + vec2(uTime * 0.035, uTime * 0.022)).xyz * 2.0 - 1.0;
    vec3 n2 = texture2D(tRipple, p * 0.37 - vec2(uTime * 0.026, uTime * 0.041)).xyz * 2.0 - 1.0;
    vec2 wob = (n1.xy + n2.xy) * 0.5;

    vec2 ruv = vReflect.xy / max(vReflect.w, 0.0001) + wob * 0.030;
    vec3 refl = texture2D(tReflect, clamp(ruv, 0.001, 0.999)).rgb;

    vec3 V = normalize(cameraPosition - vWorld);
    float grazing = pow(1.0 - clamp(V.y, 0.0, 1.0), 2.0);
    float fres = mix(uAlphaFloor, 1.0, grazing);

    gl_FragColor = vec4(refl * uTint, clamp(a * fres, 0.0, 1.0));
  }
`;

const _camPos = new THREE.Vector3();
const _lookAt = new THREE.Vector3();
const _target = new THREE.Vector3();
const _view = new THREE.Vector3();
const _normal = new THREE.Vector3(0, 1, 0);
const _plane = new THREE.Plane();
const _clipPlane = new THREE.Vector4();
const _q = new THREE.Vector4();
const _up = new THREE.Vector3();

export class PlanarPuddle {
  constructor({ width, depth, rippleTex, noiseTex, strength = 0.9, alphaFloor = 0.32, tint = [1, 1, 1] }) {
    this.width = width;
    this.depth = depth;
    this.strength = strength;
    this.enabled = true;
    this.hideMeshes = [];

    const geo = new THREE.PlaneGeometry(width, depth, 1, 1);
    geo.rotateX(-Math.PI / 2);

    this.uniforms = {
      tReflect: { value: null },
      tRipple: { value: rippleTex },
      tNoise: { value: noiseTex },
      uTextureMatrix: { value: new THREE.Matrix4() },
      uTime: { value: 0 },
      uSize: { value: new THREE.Vector2(width, depth) },
      uStrength: { value: strength },
      uAlphaFloor: { value: alphaFloor },
      uTint: { value: new THREE.Vector3(...tint) }
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      toneMapped: false
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.renderOrder = 6;
    this.mesh.name = 'PlanarPuddle';

    this.virtualCamera = new THREE.PerspectiveCamera();
    this.rt = null;
    this._w = 0; this._h = 0;
  }

  /** Pose the puddle plane: centre, heading (yaw) and road grade tilt (pitch). */
  setPose(x, y, z, yaw = 0, pitch = 0) {
    this.mesh.rotation.order = 'YXZ';
    this.mesh.rotation.set(pitch, yaw, 0);
    this.mesh.position.set(x, y, z);
    this.mesh.updateMatrixWorld(true);
  }

  _ensureTarget(w, h) {
    if (this.rt && this._w === w && this._h === h) return;
    if (this.rt) this.rt.dispose();
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: true });
    this.rt.texture.name = 'PlanarReflection';
    this._w = w; this._h = h;
  }

  /** Mirrors the camera across the puddle plane and renders the scene. */
  render(renderer, scene, camera, width, height, clipBias = 0.02) {
    if (!this.enabled) return;
    const scale = 0.5;
    this._ensureTarget(Math.max(128, Math.floor(width * scale)), Math.max(128, Math.floor(height * scale)));

    const puddlePos = this.mesh.position;
    // Plane normal = the puddle's local +Y in world space (tilted with the road).
    _normal.set(0, 1, 0).transformDirection(this.mesh.matrixWorld).normalize();
    camera.getWorldPosition(_camPos);
    const side = _view.copy(_camPos).sub(puddlePos).dot(_normal);
    if (side < 0.02) return; // camera below the puddle plane

    // Mirror the camera position, look-at point and up vector across the plane.
    _view.copy(_camPos).addScaledVector(_normal, -2 * side);
    camera.getWorldDirection(_target).add(_camPos);
    _target.sub(puddlePos);
    _target.addScaledVector(_normal, -2 * _target.dot(_normal));
    _lookAt.copy(puddlePos).add(_target);
    const upW = _up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    upW.addScaledVector(_normal, -2 * upW.dot(_normal));

    const vc = this.virtualCamera;
    vc.position.copy(_view);
    vc.up.copy(upW);
    vc.lookAt(_lookAt);
    vc.near = camera.near; vc.far = camera.far;
    vc.updateMatrixWorld(true);
    vc.projectionMatrix.copy(camera.projectionMatrix);
    vc.projectionMatrixInverse.copy(camera.projectionMatrixInverse);

    // Texture matrix: world position -> reflection texture UV.
    const tm = this.uniforms.uTextureMatrix.value;
    tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    tm.multiply(vc.projectionMatrix);
    tm.multiply(vc.matrixWorldInverse);
    tm.multiply(this.mesh.matrixWorld);

    // Oblique near plane at the puddle surface: clips everything below it.
    _plane.setFromNormalAndCoplanarPoint(_normal, puddlePos);
    _plane.applyMatrix4(vc.matrixWorldInverse);
    _clipPlane.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    const pm = vc.projectionMatrix;
    _q.x = (Math.sign(_clipPlane.x) + pm.elements[8]) / pm.elements[0];
    _q.y = (Math.sign(_clipPlane.y) + pm.elements[9]) / pm.elements[5];
    _q.z = -1.0;
    _q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    _clipPlane.multiplyScalar(2.0 / _clipPlane.dot(_q));
    pm.elements[2] = _clipPlane.x;
    pm.elements[6] = _clipPlane.y;
    pm.elements[10] = _clipPlane.z + 1.0 - clipBias;
    pm.elements[14] = _clipPlane.w;
    vc.projectionMatrixInverse.copy(pm).invert();

    const prevTarget = renderer.getRenderTarget();
    const prevXr = renderer.xr.enabled;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    this.mesh.visible = false;
    renderer.setRenderTarget(this.rt);
    renderer.state.buffers.depth.setMask(true);
    if (renderer.autoClear === false) renderer.clear();
    renderer.render(scene, vc);
    renderer.setRenderTarget(prevTarget);
    renderer.xr.enabled = prevXr;
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    this.mesh.visible = true;
    this.uniforms.tReflect.value = this.rt.texture;
  }

  dispose() {
    if (this.rt) this.rt.dispose();
    this.material.dispose();
    this.mesh.geometry.dispose();
  }
}
