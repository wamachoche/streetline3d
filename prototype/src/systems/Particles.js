// Pooled dust/spark sprites for landings, grinds and wipeouts.
import * as THREE from 'three';

export class DustSystem {
  constructor(scene, map, count = 36) {
    this.items = [];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({ map, color: '#d8c8ae', transparent: true, opacity: 0, depthWrite: false });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.frustumCulled = false;
      scene.add(sprite);
      this.items.push({ sprite, life: 0, max: 1, vx: 0, vy: 0, vz: 0, size: 0.4 });
    }
    this.cursor = 0;
  }

  burst(x, y, z, power = 1, count = 6, color = '#d8c8ae', size = 0.5, upgrade = 0.35) {
    for (let i = 0; i < count; i++) {
      const p = this.items[this.cursor];
      this.cursor = (this.cursor + 1) % this.items.length;
      const a = Math.random() * Math.PI * 2;
      const s = (0.4 + Math.random() * 0.9) * power;
      p.vx = Math.cos(a) * s * 1.3;
      p.vz = Math.sin(a) * s * 1.3;
      p.vy = (0.3 + Math.random() * 0.9) * upgrade + power * 0.15;
      p.max = 0.38 + Math.random() * 0.32;
      p.life = p.max;
      p.size = size * (0.65 + Math.random() * 0.7);
      p.sprite.position.set(x + (Math.random() - 0.5) * 0.55, y + 0.05 + Math.random() * 0.12, z + (Math.random() - 0.5) * 0.55);
      p.sprite.material.color.set(color);
      p.sprite.material.opacity = 0.5;
      p.sprite.scale.setScalar(p.size);
      p.sprite.visible = true;
    }
  }

  update(dt) {
    for (const p of this.items) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) { p.sprite.visible = false; continue; }
      const k = p.life / p.max;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      p.vx *= 1 - 2.2 * dt; p.vz *= 1 - 2.2 * dt; p.vy *= 1 - 1.4 * dt;
      p.sprite.material.opacity = Math.min(0.5, k * 0.62);
      p.sprite.scale.setScalar(p.size * (1.45 - k * 0.55));
    }
  }

  clear() {
    for (const p of this.items) { p.life = 0; p.sprite.visible = false; }
  }
}
