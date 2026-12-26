// Skater + skateboard model and procedural pose animation.
// No canned animation clips: limbs are posed from the live physics state so
// tricks, carves, manuals, grinds, pushes and bails stay in sync with the board.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { makeDeckTexture } from '../world/textures.js';
import characterUrl from '../../../streetline_character_orange_shirt.glb?url';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

const HIP_Y = 1.0;

// The imported character GLB is a set of rigid body-part meshes (no skeleton and
// no clips). It is modelled Z-up and facing +Y at about 2.06 units tall. Each
// part is hung on the procedural rig bone at these model-space joint positions.
// The wrapper turns model space into rig space (Y-up, facing -Z), so the pose
// code below drives the imported character exactly like the built-in rider.
const CHAR_BONES = {
  hips: [0, 0, 1.0],
  torso: [0, 0, 1.07],
  head: [0, 0, 1.74],
  armL: [-0.26, 0, 1.5],
  armR: [0.26, 0, 1.5],
  elbowL: [-0.34, 0, 1.27],
  elbowR: [0.34, 0, 1.27],
  thighL: [-0.12, 0, 1.0],
  thighR: [0.12, 0, 1.0],
  kneeL: [-0.125, 0, 0.57],
  kneeR: [0.125, 0, 0.57]
};

// Part name -> rig bone. A null bone means the part is skipped (the game builds its own board).
const CHAR_RULES = [
  [/^skateboard_/, null],
  [/^(left|right)_jeans_upper_leg_/, 'thigh'],
  [/^(left|right)_(jeans_lower_leg_|cuff|shoe)/, 'knee'],
  [/^(left|right)_(orange_sleeve_|upper_arm_)/, 'arm'],
  [/^(left|right)_(forearm_|hand|finger|watch_)/, 'elbow'],
  [/^(orange_graphic_tshirt|shirt_hem|shirt_collar|shirt_print_|chain_link_|cross_pendant_|cream_drape_)/, 'torso'],
  [/^(head|hair_cap|ear|nose|eye_|eyebrow|mouth)/, 'head']
];

// The GLB only carries the right-side eye, brow and ear; mirror them for the left.
const CHAR_MIRROR = new Set(['ear', 'eye_white', 'eye_pupil', 'eyebrow']);

function charBoneKey(bone, side) {
  if (bone === 'torso' || bone === 'head' || bone === 'hips') return bone;
  return bone + side;
}

// Which locker colour recolours this part. null keeps the model's own colour.
function charLookKey(name) {
  if (/^(orange_graphic_tshirt|shirt_hem|shirt_collar)/.test(name) || /_orange_sleeve_/.test(name)) return 'shirt';
  if (/jeans_/.test(name)) return 'pants';
  if (/^ear/.test(name)) return 'ear';
  if (/^(neck|head|nose)$/.test(name) || /_(upper_arm|forearm|hand|finger)/.test(name)) return 'skin';
  return null;
}

function mirrorGeometryX(src) {
  const geo = src.clone();
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setX(i, -pos.getX(i));
  const idx = geo.index;
  if (idx) {
    for (let i = 0; i < idx.count; i += 3) {
      const b = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, b);
    }
    idx.needsUpdate = true;
  } else {
    for (const attr of Object.values(geo.attributes)) {
      for (let i = 0; i + 2 < attr.count; i += 3) {
        for (let k = 0; k < attr.itemSize; k++) {
          const a = attr.getComponent(i + 1, k);
          attr.setComponent(i + 1, k, attr.getComponent(i + 2, k));
          attr.setComponent(i + 2, k, a);
        }
      }
    }
  }
  geo.computeVertexNormals();
  return geo;
}

let charGltfPromise = null;
function loadCharacterGltf() {
  if (!charGltfPromise) {
    charGltfPromise = new GLTFLoader().loadAsync(characterUrl).catch((err) => {
      console.warn('[STREETLINE] Character model failed to load; using the built-in rider.', err);
      return null;
    });
  }
  return charGltfPromise;
}

function roundedDeckShape(w, l, r) {
  const s = new THREE.Shape();
  const hw = w / 2, hl = l / 2;
  s.moveTo(-hw + r, -hl);
  s.lineTo(hw - r, -hl);
  s.quadraticCurveTo(hw, -hl, hw, -hl + r);
  s.lineTo(hw, hl - r);
  s.quadraticCurveTo(hw, hl, hw - r, hl);
  s.lineTo(-hw + r, hl);
  s.quadraticCurveTo(-hw, hl, -hw, hl - r);
  s.lineTo(-hw, -hl + r);
  s.quadraticCurveTo(-hw, -hl, -hw + r, -hl);
  return s;
}

export class Skater {
  constructor(look, { preview = false } = {}) {
    this.look = look;
    this.preview = preview;
    this.root = new THREE.Group();
    this.root.name = preview ? 'PreviewSkater' : 'Skater';
    this.yawGroup = new THREE.Group();
    this.root.add(this.yawGroup);
    this.leanGroup = new THREE.Group();
    this.yawGroup.add(this.leanGroup);

    this.crouch = 0.3;
    this.boardPitch = 0;
    this.wheelSpin = 0;
    this.bodyLean = 0;
    this.materials = {};
    this._charParts = [];
    this._charHair = null;
    this._charReady = false;
    this._fallback = false;
    this._procBody = [];

    this._buildBoard();
    this._buildRider();
    this.applyLook(look);
    this.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = true; } });
    loadCharacterGltf().then((gltf) => {
      if (gltf && this._attachCharacter(gltf)) return;
      this._showProcRider();
      this.applyLook(this.look);
    });
  }

  // ------------------------------------------------------------ BOARD
  _buildBoard() {
    const board = new THREE.Group();
    board.position.y = 0.1;
    this.boardPivot = board;
    this.leanGroup.add(board);

    // 7-ply maple deck. Shape XY is rotated so length runs along Z.
    const shape = roundedDeckShape(0.82, 2.08, 0.22);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.052, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.01, bevelSegments: 2, curveSegments: 10
    });
    geo.translate(0, 0, -0.026);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0.042, 0);
    const gripMat = new THREE.MeshStandardMaterial({ color: '#14161a', roughness: 0.95 });
    const plyMat = new THREE.MeshStandardMaterial({ color: '#c49a63', roughness: 0.72 });
    this.gripMat = gripMat;
    const deck = new THREE.Mesh(geo, [gripMat, plyMat]);
    board.add(deck);

    // Underside graphic plane.
    this.bottomMat = new THREE.MeshStandardMaterial({ map: null, roughness: 0.55, metalness: 0.12, transparent: false });
    const bottom = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.94), this.bottomMat);
    bottom.rotation.x = Math.PI / 2;
    bottom.position.y = 0.0355;
    board.add(bottom);

    // Trucks, hangers and wheels.
    const truckMat = new THREE.MeshStandardMaterial({ color: '#b8c0c8', roughness: 0.3, metalness: 0.9 });
    this.wheelMat = new THREE.MeshStandardMaterial({ color: '#ece4d2', roughness: 0.62, metalness: 0.02 });
    this.wheels = [];
    const wheelGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.078, 18);
    for (const tz of [-0.64, 0.64]) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.028, 0.24), truckMat);
      base.position.set(0, 0.022, tz);
      board.add(base);
      const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.052, 0.075), truckMat);
      hanger.position.set(0, -0.012, tz);
      board.add(hanger);
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.74, 8), truckMat);
      axle.rotation.z = Math.PI / 2;
      axle.position.set(0, -0.04, tz);
      board.add(axle);
      for (const tx of [-0.33, 0.33]) {
        const wg = new THREE.Group();
        wg.position.set(tx, -0.04, tz);
        const wheel = new THREE.Mesh(wheelGeo, this.wheelMat);
        wheel.rotation.z = Math.PI / 2;
        wg.add(wheel);
        // Bearing cap so wheel spin is readable.
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.086, 10), truckMat);
        cap.rotation.z = Math.PI / 2;
        wg.add(cap);
        board.add(wg);
        this.wheels.push(wg);
      }
    }
  }

  // ------------------------------------------------------------ RIDER
  _buildRider() {
    const rider = new THREE.Group();
    this.rider = rider;
    this.leanGroup.add(rider);

    this.hoodieMat = new THREE.MeshStandardMaterial({ color: '#2c313a', roughness: 0.86 });
    this.pantsMat = new THREE.MeshStandardMaterial({ color: '#1b1e24', roughness: 0.9 });
    this.skinMat = new THREE.MeshStandardMaterial({ color: '#c98f65', roughness: 0.72 });
    this.shoeMat = new THREE.MeshStandardMaterial({ color: '#e7e1d3', roughness: 0.7 });
    this.soleMat = new THREE.MeshStandardMaterial({ color: '#1a1c20', roughness: 0.85 });
    this.hairMat = new THREE.MeshStandardMaterial({ color: '#241a14', roughness: 0.96 });
    const hatCol = this.look.hat?.type === 'cap' ? this.look.hat.color : '#191c22';
    this.hatMat = new THREE.MeshStandardMaterial({ color: hatCol, roughness: 0.86 });
    const detailDark = new THREE.MeshStandardMaterial({ color: '#16110f', roughness: 0.6 });

    // Hips + legs.
    const hips = new THREE.Group();
    hips.position.y = HIP_Y;
    rider.add(hips);
    this.hips = hips;
    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.25), this.pantsMat);
    pelvis.position.y = 0.0;
    hips.add(pelvis);

    const upperGeo = new THREE.CapsuleGeometry(0.094, 0.27, 5, 10);
    upperGeo.translate(0, -0.23, 0);
    const lowerGeo = new THREE.CapsuleGeometry(0.078, 0.27, 5, 10);
    lowerGeo.translate(0, -0.21, 0);
    const shoeGeo = new THREE.BoxGeometry(0.2, 0.105, 0.36);
    const soleGeo = new THREE.BoxGeometry(0.21, 0.032, 0.37);
    const makeLeg = (x, z) => {
      const thigh = new THREE.Group();
      thigh.position.set(x, 0, z);
      hips.add(thigh);
      const upper = new THREE.Mesh(upperGeo, this.pantsMat);
      thigh.add(upper);
      const knee = new THREE.Group();
      knee.position.y = -0.43;
      thigh.add(knee);
      const lower = new THREE.Mesh(lowerGeo, this.pantsMat);
      knee.add(lower);
      const shoe = new THREE.Mesh(shoeGeo, this.shoeMat);
      shoe.position.set(0, -0.43, -0.06);
      knee.add(shoe);
      const sole = new THREE.Mesh(soleGeo, this.soleMat);
      sole.position.set(0, -0.475, -0.06);
      knee.add(sole);
      // Small tongue/lace strip.
      const lace = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.012, 0.19), detailDark);
      lace.position.set(0, -0.374, -0.09);
      knee.add(lace);
      return { thigh, knee };
    };
    this.legL = makeLeg(-0.115, -0.06);
    this.legR = makeLeg(0.115, 0.1);

    // Torso.
    const torso = new THREE.Group();
    torso.position.set(0, 0.07, 0);
    hips.add(torso);
    this.torso = torso;
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.205, 0.31, 6, 12), this.hoodieMat);
    body.position.set(0, 0.3, 0);
    body.scale.set(1.06, 1, 0.8);
    torso.add(body);
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8), this.hoodieMat);
    hood.position.set(0, 0.59, 0.11);
    hood.scale.set(1.25, 0.72, 0.85);
    torso.add(hood);
    // Kangaroo pocket hint.
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.13, 0.05), this.hoodieMat);
    pocket.position.set(0, 0.14, -0.148);
    torso.add(pocket);
    // Drawstrings.
    const stringMat = new THREE.MeshStandardMaterial({ color: '#e8dfcc', roughness: 0.85 });
    for (const sx of [-0.055, 0.055]) {
      const str = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.2, 5), stringMat);
      str.position.set(sx, 0.46, -0.165);
      str.rotation.x = -0.08;
      torso.add(str);
    }

    // Arms.
    const armUpperGeo = new THREE.CapsuleGeometry(0.076, 0.2, 5, 10);
    armUpperGeo.translate(0, -0.17, 0);
    const armLowerGeo = new THREE.CapsuleGeometry(0.066, 0.2, 5, 10);
    armLowerGeo.translate(0, -0.17, 0);
    const handGeo = new THREE.SphereGeometry(0.072, 10, 8);
    const makeArm = (side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.26, 0.43, 0);
      torso.add(shoulder);
      shoulder.add(new THREE.Mesh(armUpperGeo, this.hoodieMat));
      const elbow = new THREE.Group();
      // The imported arms hang in a slight A-pose, so the elbow sits a little outward.
      elbow.position.set(side * 0.08, -0.23, 0);
      shoulder.add(elbow);
      elbow.add(new THREE.Mesh(armLowerGeo, this.hoodieMat));
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.066, 0.05, 10), this.hoodieMat);
      cuff.position.y = -0.315;
      elbow.add(cuff);
      const hand = new THREE.Mesh(handGeo, this.skinMat);
      hand.position.y = -0.35;
      elbow.add(hand);
      return { shoulder, elbow };
    };
    this.armL = makeArm(-1);
    this.armR = makeArm(1);

    // Neck + head.
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.67, 0);
    torso.add(headGroup);
    this.headGroup = headGroup;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.12, 10), this.skinMat);
    neck.position.y = 0.03;
    headGroup.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.174, 22, 16), this.skinMat);
    head.position.y = 0.18;
    head.scale.set(0.94, 1.06, 0.98);
    headGroup.add(head);
    this.headMesh = head;

    // Ears, eyes, nose, mouth.
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), this.skinMat);
      ear.position.set(sx * 0.162, 0.17, 0.0);
      ear.scale.set(0.55, 1, 0.8);
      headGroup.add(ear);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 6), detailDark);
      eye.position.set(sx * 0.062, 0.2, -0.152);
      headGroup.add(eye);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.012, 0.012), this.hairMat);
      brow.position.set(sx * 0.062, 0.238, -0.157);
      brow.rotation.z = sx * -0.1;
      headGroup.add(brow);
    }
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.065, 7), this.skinMat);
    nose.rotation.x = -Math.PI / 2;
    nose.position.set(0, 0.162, -0.185);
    headGroup.add(nose);
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.01, 0.012), detailDark);
    mouth.position.set(0, 0.098, -0.16);
    headGroup.add(mouth);

    // Hair + hats.
    this.hair = new THREE.Mesh(new THREE.SphereGeometry(0.182, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), this.hairMat);
    this.hair.position.y = 0.19;
    this.hair.rotation.x = 0.12;
    headGroup.add(this.hair);

    this.capGroup = new THREE.Group();
    this.capGroup.position.y = 0.2;
    this.capGroup.scale.setScalar(0.74);
    const capDome = new THREE.Mesh(new THREE.SphereGeometry(0.188, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), this.hatMat);
    this.capGroup.add(capDome);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.028, 0.19), this.hatMat);
    brim.position.set(0, 0.005, -0.2);
    brim.rotation.x = 0.1;
    this.capGroup.add(brim);
    const button = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), this.hatMat);
    button.position.y = 0.188;
    this.capGroup.add(button);
    headGroup.add(this.capGroup);

    this.beanieGroup = new THREE.Group();
    this.beanieGroup.position.y = 0.2;
    this.beanieGroup.scale.setScalar(0.74);
    const beanieDome = new THREE.Mesh(new THREE.SphereGeometry(0.192, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), this.hatMat);
    this.beanieGroup.add(beanieDome);
    const fold = new THREE.Mesh(new THREE.CylinderGeometry(0.196, 0.196, 0.075, 20), this.hatMat);
    fold.position.y = -0.012;
    this.beanieGroup.add(fold);
    headGroup.add(this.beanieGroup);

    this.hatMats = [this.hatMat];

    // The imported character replaces the built-in body meshes. They are kept
    // hidden only as a fallback in case the model cannot be loaded.
    const hatMeshes = new Set();
    for (const g of [this.capGroup, this.beanieGroup]) g.traverse((o) => { if (o.isMesh) hatMeshes.add(o); });
    this._procBody = [];
    rider.traverse((o) => {
      if (o.isMesh && !hatMeshes.has(o)) { o.visible = false; this._procBody.push(o); }
    });
  }

  // ------------------------------------------------------------ IMPORTED CHARACTER
  _attachCharacter(gltf) {
    if (this._charReady) return true;
    const scene = gltf.scene || (gltf.scenes && gltf.scenes[0]);
    if (!scene) return false;

    const bones = {
      hips: this.hips,
      torso: this.torso,
      head: this.headGroup,
      armL: this.armL.shoulder,
      armR: this.armR.shoulder,
      elbowL: this.armL.elbow,
      elbowR: this.armR.elbow,
      thighL: this.legL.thigh,
      thighR: this.legR.thigh,
      kneeL: this.legL.knee,
      kneeR: this.legR.knee
    };
    const holders = {};
    const holderFor = (key) => {
      if (!holders[key]) {
        const j = CHAR_BONES[key];
        // Model space (Z up, +Y front) -> rig space (Y up, -Z front).
        const space = new THREE.Group();
        space.rotation.x = -Math.PI / 2;
        const holder = new THREE.Group();
        holder.position.set(-j[0], -j[1], -j[2]);
        space.add(holder);
        bones[key].add(space);
        holders[key] = holder;
      }
      return holders[key];
    };

    // One material clone per (source material, locker colour slot).
    const mats = new Map();
    const matFor = (src, lookKey) => {
      const k = src.uuid + '|' + lookKey;
      if (!mats.has(k)) mats.set(k, src.clone());
      return mats.get(k);
    };

    const srcMeshes = [];
    scene.traverse((o) => { if (o.isMesh) srcMeshes.push(o); });
    const normalsDone = new Set();
    const parts = [];

    for (const src of srcMeshes) {
      const name = src.name || '';
      const rule = CHAR_RULES.find(([re]) => re.test(name));
      if (!rule || rule[1] === null) continue; // board parts are skipped
      const side = name.startsWith('left_') ? 'L' : name.startsWith('right_') ? 'R' : '';
      const key = charBoneKey(rule[1], side);
      if (!bones[key]) continue;
      const holder = holderFor(key);
      const lookKey = charLookKey(name);
      const geo = src.geometry;
      if (geo && !geo.attributes.normal && !normalsDone.has(geo)) {
        geo.computeVertexNormals(); // the GLB stores positions only
        normalsDone.add(geo);
      }
      const mat = Array.isArray(src.material)
        ? src.material.map((m) => matFor(m, lookKey))
        : matFor(src.material, lookKey);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = name;
      mesh.castShadow = true;
      holder.add(mesh);
      parts.push({ mesh, lookKey });
      if (CHAR_MIRROR.has(name)) {
        const twin = new THREE.Mesh(mirrorGeometryX(geo), mat);
        twin.name = name + '_L';
        twin.castShadow = true;
        holder.add(twin);
      }
    }
    if (!parts.length) return false;

    // The source model's tee is a cone that stops at the chest, while its hem
    // ring floats at the hips with nothing between them. Close that gap with a
    // short tube that matches the cone base and the hem ring.
    const shirtPart = parts.find((p) => p.mesh.name === 'orange_graphic_tshirt_body');
    if (shirtPart) {
      const tubeGeo = new THREE.CylinderGeometry(0.246, 0.238, 0.265, 24, 1, true);
      tubeGeo.rotateX(Math.PI / 2);
      tubeGeo.translate(0, 0, 1.2075);
      const tube = new THREE.Mesh(tubeGeo, shirtPart.mesh.material);
      tube.name = 'shirt_waist_fill';
      tube.castShadow = true;
      holderFor('torso').add(tube);
      parts.push({ mesh: tube, lookKey: 'shirt' });
    }

    this._charParts = parts;
    this._charHair = parts.find((p) => p.mesh.name === 'hair_cap')?.mesh || null;
    this._charReady = true;
    this._fallback = false;
    this.applyLook(this.look);
    return true;
  }

  _showProcRider() {
    this._fallback = true;
    for (const m of this._procBody) m.visible = true;
    // Built-in head is larger than the imported one; restore the hat fit.
    this.capGroup.scale.setScalar(1);
    this.beanieGroup.scale.setScalar(1);
    this.capGroup.position.y = 0.19;
    this.beanieGroup.position.y = 0.19;
  }

  _applyCharLook() {
    const look = this.look;
    for (const p of this._charParts) {
      const mat = p.mesh.material;
      if (!mat || !mat.color) continue;
      if (p.lookKey === 'shirt') mat.color.set(look.hoodie);
      else if (p.lookKey === 'pants') mat.color.set(look.pants);
      else if (p.lookKey === 'skin') mat.color.set(look.skin);
      else if (p.lookKey === 'ear') mat.color.set(look.skin).multiplyScalar(0.86);
    }
    if (this._charHair) {
      const hat = look.hat;
      this._charHair.visible = !(hat && (hat.type === 'cap' || hat.type === 'beanie'));
    }
  }

  // ------------------------------------------------------------ LOOK
  applyLook(look) {
    this.look = look;
    this.hoodieMat.color.set(look.hoodie);
    this.pantsMat.color.set(look.pants);
    this.skinMat.color.set(look.skin);
    this.wheelMat.color.set(look.wheels);

    if (this.bottomMat.map) this.bottomMat.map.dispose();
    this.bottomMat.map = makeDeckTexture(look.deck, look.sticker);
    this.bottomMat.needsUpdate = true;

    const hat = look.hat;
    this.capGroup.visible = Boolean(hat && hat.type === 'cap');
    this.beanieGroup.visible = Boolean(hat && hat.type === 'beanie');
    this.hair.visible = this._fallback && !(hat && hat.type === 'beanie');
    if (hat) this.hatMat.color.set(hat.color);
    this._applyCharLook();
  }

  // ------------------------------------------------------------ POSE
  /** @param {object} s live state assembled by the game from physics. */
  updatePose(dt, s) {
    const speedAbs = Math.abs(s.speed || 0);
    const grounded = s.grounded !== false;
    const air = s.airTime || 0;
    const bail = s.bailTime !== undefined && s.bailTime >= 0;

    // --- board transform
    this.yawGroup.rotation.y = s.yaw || 0;
    this.boardPivot.position.y = 0.1;
    this.boardPivot.rotation.z = s.boardRoll || 0;
    this.boardPivot.rotation.y = (s.boardYaw || 0) + (grounded ? (s.slideAngle || 0) : 0);
    let pitchTarget = 0;
    if (s.manual) pitchTarget = s.noseManual ? -0.25 : 0.25;
    else if (!grounded) pitchTarget = clamp((s.vy || 0) * 0.018, -0.12, 0.12);
    this.boardPitch += (pitchTarget - this.boardPitch) * (1 - Math.exp(-13 * dt));
    this.boardPivot.rotation.x = this.boardPitch;

    // --- wheels
    this.wheelSpin += (s.speed || 0) * dt / 0.06;
    for (const w of this.wheels) w.rotation.x = -this.wheelSpin;

    // --- bail pose: tip and tumble the whole rig
    if (bail) {
      const bt = s.bailTime;
      const fall = clamp(bt / 0.35, 0, 1);
      const ease = fall * fall * (3 - 2 * fall);
      this.root.rotation.z = ease * 1.08;
      this.root.rotation.x = ease * 0.28;
      this.root.position.y = -ease * 0.06;
      this.hoodieMat.roughness = 0.86;
      // Limbs flail.
      const w = bt * 9;
      this.legL.thigh.rotation.x = 0.5 + Math.sin(w) * 0.35;
      this.legR.thigh.rotation.x = -0.3 + Math.cos(w) * 0.35;
      this.legL.knee.rotation.x = -0.6 - Math.sin(w * 0.8) * 0.3;
      this.legR.knee.rotation.x = -0.5 - Math.cos(w * 0.8) * 0.3;
      this.armL.shoulder.rotation.z = -0.9 - Math.sin(w) * 0.3;
      this.armR.shoulder.rotation.z = 0.9 + Math.cos(w) * 0.3;
      this.torso.rotation.x = -0.2 + Math.sin(w) * 0.1;
      this.torso.rotation.z = Math.sin(w) * 0.08;
      this.hips.position.y = HIP_Y - 0.13;
      this.rider.rotation.z = 0;
      return;
    }
    this.root.rotation.set(0, 0, 0);
    this.root.position.y = 0;

    // --- crouch amount
    let crouchTarget;
    if (!grounded) crouchTarget = air < 0.16 ? 0.82 : 0.58;
    else if (s.grinding) crouchTarget = 0.52;
    else if (s.manual) crouchTarget = 0.36;
    else if (s.pushing) crouchTarget = 0.32;
    else crouchTarget = clamp(0.2 + speedAbs / 36, 0.2, 0.42);
    this.crouch += (crouchTarget - this.crouch) * (1 - Math.exp(-11 * dt));
    const c = this.crouch;

    // --- legs: deep knees and a wide skate stance
    let thighL = lerp(0.5, 0.95, c);
    let kneeL = lerp(-0.42, -1.17, c);
    let thighR = lerp(-0.26, -0.55, c);
    let kneeR = lerp(-0.36, -0.96, c);

    let pushShift = 0;
    if (s.pushing && grounded && !s.grinding && !s.manual) {
      // Back leg kicks down and back, then returns to the tail.
      const phase = s.pushPhase || 0;
      const t = (phase % 1 + 1) % 1;
      const kick = Math.sin(Math.min(1, t * 1.35) * Math.PI);
      const lift = Math.sin(Math.max(0, (t - 0.62) / 0.38) * Math.PI);
      thighR = lerp(-0.3, 0.32 + 0.22 * c, kick) - lift * 0.35;
      kneeR = lerp(-0.45, -0.22, kick) - lift * 0.55;
      pushShift = kick * 0.2;
    }
    if (!grounded) {
      // Tuck the knees in the air; board flips underneath.
      const tuck = clamp(air / 0.22, 0, 1);
      thighL += 0.25 * tuck;
      thighR -= 0.12 * tuck;
    }
    this.legL.thigh.rotation.x = thighL;
    this.legL.knee.rotation.x = kneeL;
    this.legR.thigh.rotation.x = thighR;
    this.legR.knee.rotation.x = kneeR;
    this.legL.thigh.rotation.z = -0.06;
    this.legR.thigh.rotation.z = 0.06;
    this.hips.position.y = HIP_Y - c * 0.16;
    this.hips.position.x = pushShift * 0.65;
    this.rider.position.x = pushShift;

    // --- torso and head
    const steer = clamp(s.steer || 0, -1, 1);
    const speedFactor = clamp(speedAbs / 12, 0, 1);
    this.torso.rotation.x = -(0.08 + c * 0.27) + (s.manual ? (s.noseManual ? -0.08 : 0.1) : 0);
    this.torso.rotation.z = -steer * 0.12 * speedFactor;
    this.torso.rotation.y = steer * 0.16 * speedFactor;
    this.headGroup.rotation.x = 0.1 + c * 0.12;
    this.headGroup.rotation.y = -steer * 0.22 * speedFactor;

    // --- arms: balancing, pushing and air tweaks
    let armSpread = 0.28 + c * 0.3 + speedFactor * 0.08;
    let armForwardL = 0.34, armForwardR = -0.2;
    if (!grounded) {
      armSpread = 0.75 + c * 0.35;
      armForwardL = 0.15 + Math.sin(air * 5.0) * 0.1;
      armForwardR = 0.15 - Math.sin(air * 5.0) * 0.1;
    } else if (s.grinding) {
      armSpread = 0.95 + Math.sin((s.elapsed || 0) * 3.2) * 0.08;
      armForwardL = 0.25; armForwardR = -0.1;
    } else if (s.manual) {
      armSpread = 0.6;
      armForwardL = 0.45; armForwardR = -0.45;
    } else if (s.pushing) {
      const sw = Math.sin((s.pushPhase || 0) * Math.PI * 2);
      armForwardL = 0.34 + sw * 0.4;
      armForwardR = -0.2 - sw * 0.45;
      armSpread = 0.34;
    }
    const armEase = 1 - Math.exp(-10 * dt);
    this.armL.shoulder.rotation.z += (-armSpread - this.armL.shoulder.rotation.z) * armEase;
    this.armR.shoulder.rotation.z += (armSpread - this.armR.shoulder.rotation.z) * armEase;
    this.armL.shoulder.rotation.x += (armForwardL - this.armL.shoulder.rotation.x) * armEase;
    this.armR.shoulder.rotation.x += (armForwardR - this.armR.shoulder.rotation.x) * armEase;
    const elbowBend = !grounded ? -0.35 : s.grinding ? -0.55 : -0.22;
    this.armL.elbow.rotation.x += (elbowBend - this.armL.elbow.rotation.x) * armEase;
    this.armR.elbow.rotation.x += (elbowBend - this.armR.elbow.rotation.x) * armEase;

    // --- sideways carve lean on the rider only (the board stays on the ground)
    const leanTarget = -steer * speedFactor * 0.2 + (s.grinding ? (s.balance || 0) * 0.2 : 0);
    this.bodyLean += (leanTarget - this.bodyLean) * (1 - Math.exp(-9 * dt));
    this.rider.rotation.z = this.bodyLean;
  }
}
