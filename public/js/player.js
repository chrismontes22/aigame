import * as THREE from 'three';
import { animateRig } from './rig.js';
import { sfx } from './audio.js';

const GRAVITY = 26;
const lerpAngle = (a, b, k) => a + (((((b - a) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * k;

export class Player {
  constructor(rig, world) {
    this.rig = rig;
    this.world = world;
    this.pos = new THREE.Vector3(0, 0, 6);
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI;
    this.radius = 0.42;
    this.height = rig.height;
    this.onGround = true;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.airTime = 0;
    this.holding = null;
    this.swingT = 0;
    this.swingHit = false;
    this.stun = 0;
    this.actionT = 0; // watering / eating animation lock
    this.jumpVel = 9.6; // spring boots (a Quill minigame) raise this
  }

  get forward() {
    return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  startSwing() {
    if (this.swingT > 0 || this.stun > 0) return false;
    this.swingT = 0.34;
    this.swingHit = false;
    sfx.swing();
    return true;
  }

  knockback(dir) {
    this.vel.set(dir.x * 9, 6.5, dir.z * 9);
    this.onGround = false;
    this.stun = 0.7;
    this.rig.showStars();
    this.rig.sqv = 4;
    sfx.bonk();
  }

  update(dt, t, input, camYaw, game) {
    if (this.script) return this.script(dt, t); // a cutscene is moving the player (see endings.js)
    const fwd = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    const right = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
    const wish = fwd.multiplyScalar(input.z).add(right.multiplyScalar(input.x));
    if (wish.lengthSq() > 1) wish.normalize();
    if (this.actionT > 0) wish.set(0, 0, 0);
    const speed = input.sprint ? 8.5 : 5.5;
    const control = this.stun > 0 ? 0.5 : this.onGround ? 14 : 5;
    const k = Math.min(1, control * dt);
    this.vel.x += (wish.x * speed - this.vel.x) * k;
    this.vel.z += (wish.z * speed - this.vel.z) * k;
    if (wish.lengthSq() > 0.01 && this.stun <= 0) this.yaw = lerpAngle(this.yaw, Math.atan2(wish.x, wish.z), 1 - Math.exp(-14 * dt));

    // jumping with coyote time and a jump buffer
    this.jumpBuffer = input.jumpPressed ? 0.15 : Math.max(0, this.jumpBuffer - dt);
    this.coyote = this.onGround ? 0.12 : Math.max(0, this.coyote - dt);
    if (this.jumpBuffer > 0 && this.coyote > 0 && this.stun <= 0 && this.actionT <= 0) {
      this.vel.y = this.jumpVel;
      this.onGround = false;
      this.coyote = 0;
      this.jumpBuffer = 0;
      this.rig.sqv = -5;
      sfx.jump();
    }
    if (!input.jumpHeld && this.vel.y > 3) this.vel.y -= 45 * dt; // short hop when released early
    this.vel.y -= GRAVITY * dt;

    const prevY = this.pos.y;
    this.pos.addScaledVector(this.vel, dt);
    this.world.resolve(this.pos, this.radius, this.pos.y);
    for (const n of game.npcList) {
      if (this.pos.y > n.pos.y + n.height - 0.25) continue;
      const dx = this.pos.x - n.pos.x;
      const dz = this.pos.z - n.pos.z;
      const d = Math.hypot(dx, dz);
      const min = this.radius + n.radius;
      if (d < min && d > 1e-4) {
        this.pos.x = n.pos.x + (dx / d) * min;
        this.pos.z = n.pos.z + (dz / d) * min;
      }
    }

    // stomp on villagers' heads
    if (this.vel.y < 0) {
      for (const n of game.npcList) {
        const top = n.pos.y + n.height;
        if (Math.hypot(this.pos.x - n.pos.x, this.pos.z - n.pos.z) < 0.75 && this.pos.y <= top + 0.1 && prevY >= top - 0.4) {
          this.pos.y = top;
          this.vel.y = 10.5;
          // bounce off to the side, so standing still doesn't stomp the same head forever
          const off = new THREE.Vector3(this.pos.x - n.pos.x, 0, this.pos.z - n.pos.z);
          if (off.lengthSq() < 0.01) off.copy(this.forward);
          off.normalize();
          this.vel.x = off.x * 7;
          this.vel.z = off.z * 7;
          this.airTime = 0.31;
          sfx.boing();
          game.onStomp(n);
          break;
        }
      }
    }

    const ground = this.world.groundAt(this.pos.x, this.pos.z, Math.max(prevY, this.pos.y));
    if (this.pos.y <= ground) {
      if (!this.onGround) this.onLand(-this.vel.y, game);
      this.pos.y = ground;
      this.vel.y = 0;
      this.onGround = true;
    } else if (this.pos.y > ground + 0.05) {
      this.onGround = false;
    }
    if (!this.onGround) this.airTime += dt;

    // mallet swing: wind up, strike, recover
    const m = this.rig.mallet;
    if (this.swingT > 0) {
      this.swingT -= dt;
      const p = 1 - this.swingT / 0.34;
      if (p < 0.35) m.rotation.x = -0.35 - (p / 0.35) * 1.4;
      else if (p < 0.6) m.rotation.x = -1.75 + ((p - 0.35) / 0.25) * 3.4;
      else m.rotation.x = 1.65 - ((p - 0.6) / 0.4) * 2.0;
      if (!this.swingHit && p > 0.5) {
        this.swingHit = true;
        game.resolveBonk();
      }
    } else m.rotation.x = -0.35;
    m.visible = !this.holding;

    this.stun = Math.max(0, this.stun - dt);
    this.actionT = Math.max(0, this.actionT - dt);
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    animateRig(this.rig, dt, t, hs / 5.5, this.onGround);
    if (!this.onGround) this.rig.body.rotation.x = Math.max(-0.3, Math.min(0.3, -this.vel.y * 0.03));
    else this.rig.body.rotation.x = 0;
  }

  onLand(impact, game) {
    if (impact > 5) {
      sfx.land();
      this.rig.sqv = Math.min(6, impact * 0.35);
    }
    if (this.airTime > 0.3) game.onPlayerLand(this.pos, impact);
    this.airTime = 0;
  }
}
