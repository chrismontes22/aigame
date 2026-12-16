// Small pooled particle bursts: crumbs, water drops, splashes, sparkles.
import * as THREE from 'three';
import { noOutline } from './toon.js';

export class FX {
  constructor(scene, size = 160) {
    this.pool = [];
    const geo = new THREE.IcosahedronGeometry(0.06, 0);
    for (let i = 0; i < size; i++) {
      const m = new THREE.Mesh(geo, noOutline(new THREE.MeshBasicMaterial({ color: '#fff', transparent: true })));
      m.visible = false;
      scene.add(m);
      this.pool.push({ m, vel: new THREE.Vector3(), life: 0, max: 1, g: 9 });
    }
    this.i = 0;
  }
  burst(pos, { count = 12, color = '#ffffff', speed = 3, up = 3, gravity = 9, life = 0.8, size = 1 } = {}) {
    for (let k = 0; k < count; k++) {
      const p = this.pool[this.i++ % this.pool.length];
      p.m.position.copy(pos);
      p.m.material.color.set(color);
      p.m.scale.setScalar(size * (0.6 + Math.random() * 0.8));
      p.vel.set((Math.random() - 0.5) * 2 * speed, up * (0.5 + Math.random()), (Math.random() - 0.5) * 2 * speed);
      p.life = p.max = life * (0.7 + Math.random() * 0.6);
      p.g = gravity;
      p.m.visible = true;
    }
  }
  update(dt) {
    for (const p of this.pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vel.y -= p.g * dt;
      p.m.position.addScaledVector(p.vel, dt);
      if (p.m.position.y < 0.03) {
        p.m.position.y = 0.03;
        p.vel.multiplyScalar(0.3);
      }
      p.m.material.opacity = Math.max(0, p.life / p.max);
      if (p.life <= 0) p.m.visible = false;
    }
  }
}
