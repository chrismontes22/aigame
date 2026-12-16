// Villager bodies: wandering, facing, and acting out what the LLM decided (emotion + action).
import * as THREE from 'three';
import { animateRig } from './rig.js';
import { HOMES, PLAZA_SPOTS, MEADOW_R } from './world.js';
import { sfx } from './audio.js';
import { state } from './state.js';

const rand = (a, b) => a + Math.random() * (b - a);
const lerpAngle = (a, b, k) => a + (((((b - a) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * k;
const SPEED = { biscuit: 2.3, mags: 1.9, quill: 2.6 };
const ANIM_DUR = { nod: 0.8, shake_head: 0.9, jump: 0.9, spin: 0.7, dance: 3, swing: 0.5, swing_slow: 1.15, eat: 1.2 };

export class NPC {
  constructor(id, name, rig, world) {
    this.id = id;
    this.name = name;
    this.rig = rig;
    this.world = world;
    this.home = HOMES[id].clone();
    this.pos = this.home.clone();
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI / 2;
    this.radius = 0.45 * rig.scale;
    this.height = rig.height;
    this.speed = SPEED[id];
    this.goal = null;
    this.goalMode = 'walk';
    this.wanderAt = rand(8, 16);
    this.busyUntil = 0;
    this.followUntil = 0;
    this.turnAwayUntil = 0;
    this.stunUntil = 0;
    this.partner = null;
    this.anim = null;
    this.hopY = 0;
    this.emotion = 'neutral';
    this.emotionUntil = 0;
    this.chore = null;
    this.hostSpot = null; // where to stand while hosting a minigame or during an ending
    this.duelCool = 0;
    this.stuckT = 0;
    this.lastPos = this.pos.clone();
    rig.root.position.copy(this.pos);
  }

  get place() {
    return this.world.placeOf(this.pos);
  }

  setEmotion(e, hold = 8) {
    this.emotion = e;
    this.emotionUntil = this.t + hold;
    this.rig.setFace(e);
    this.rig.showEmote(e);
  }

  play(type) {
    this.anim = { type, t: 0, dur: ANIM_DUR[type] || 1, hit: false };
  }

  // Map the LLM's chosen action onto the body.
  doAction(action, game) {
    if (this.goalMode === 'duel') return; // mid-duel: the minigame drives the body
    const p = game.player.pos;
    const away = new THREE.Vector3(this.pos.x - p.x, 0, this.pos.z - p.z);
    if (away.lengthSq() < 1e-4) away.set(1, 0, 0);
    away.normalize();
    this.busyUntil = this.t + 5;
    this.wanderAt = Math.max(this.wanderAt, this.t + 10);
    switch (action) {
      case 'nod':
      case 'shake_head':
      case 'jump':
      case 'spin':
      case 'dance':
        this.play(action);
        break;
      case 'approach':
        this.setGoal(p.clone().addScaledVector(away, 1.7), 'walk');
        break;
      case 'step_back':
        this.setGoal(this.pos.clone().addScaledVector(away, 2.2), 'walk');
        break;
      case 'turn_away':
        this.turnAwayUntil = this.t + 6;
        break;
      case 'run_away':
        this.setGoal(this.pos.clone().addScaledVector(away, 9), 'run');
        this.busyUntil = this.t + 8;
        break;
      case 'follow':
        this.followUntil = this.t + 15;
        break;
      case 'bonk_back':
        this.goalMode = 'bonk';
        this.goal = null;
        this.busyUntil = this.t + 6;
        break;
    }
  }

  setGoal(v, mode = 'walk') {
    const d = Math.hypot(v.x, v.z);
    if (d > MEADOW_R - 1) v.multiplyScalar((MEADOW_R - 1) / d);
    v.y = 0;
    this.goal = v;
    this.goalMode = mode;
  }

  onBonked(dir) {
    this.rig.sqv = 6;
    this.rig.showStars();
    this.anim = null;
    this.stunUntil = this.t + 0.7;
    this.pos.addScaledVector(dir, 0.35);
    this.goal = null;
    this.partner = null;
  }

  startBanter(partner, until) {
    this.partner = partner;
    this.goal = null;
    this.busyUntil = until;
    this.wanderAt = until + rand(6, 12);
  }

  pickWander(game) {
    const r = Math.random();
    let g;
    if (r < 0.55) g = this.home.clone().add(new THREE.Vector3(rand(-2.2, 2.2), 0, rand(-2.2, 2.2)));
    else if (r < 0.8) g = PLAZA_SPOTS[Math.floor(Math.random() * PLAZA_SPOTS.length)].clone();
    else {
      const others = game.npcList.filter((n) => n !== this);
      const o = others[Math.floor(Math.random() * others.length)];
      g = o.pos.clone().add(new THREE.Vector3(rand(-2, 2), 0, rand(-2, 2)));
    }
    this.setGoal(g, 'walk');
    this.wanderAt = this.t + rand(14, 28);
  }

  update(dt, t, game) {
    this.t = t;
    const player = game.player;
    const toP = new THREE.Vector3(player.pos.x - this.pos.x, 0, player.pos.z - this.pos.z);
    const distP = toP.length();
    const stunned = t < this.stunUntil;
    const aff = state.affinity[this.id] || 0;
    if (t > this.emotionUntil && this.emotion !== 'neutral' && !this.anim) {
      this.emotion = 'neutral';
      this.rig.setFace('neutral');
    }

    // ---- decide where to go ----
    let target = null;
    let speed = this.speed;
    if (!stunned) {
      if (this.goalMode === 'bonk') {
        target = player.pos;
        speed *= 1.6;
        if (distP < 1.4 && !this.anim) {
          this.play('swing');
          this.rig.mallet.visible = true;
        }
      } else if (this.goalMode === 'duel') {
        // mallet duel (a Mags minigame): close in, then a slow, wobbly wind-up the player can dodge
        if (this.anim?.type !== 'swing_slow') {
          if (distP > 1.3) {
            target = player.pos;
            speed *= 1.2;
          }
          if (distP < 1.8 && t > this.duelCool) {
            this.play('swing_slow');
            this.rig.mallet.visible = true;
            this.rig.showEmote('annoyed', 0.9);
            this.duelCool = t + 2.0;
          }
        }
      } else if (t < this.followUntil) {
        if (distP > 2.3) target = player.pos;
      } else if (this.chore) {
        target = this.chore.pos;
        if (Math.hypot(this.pos.x - target.x, this.pos.z - target.z) < 1.4) {
          const c = this.chore;
          this.chore = null;
          c.done(this);
          target = null;
        }
      } else if (this.goal) {
        target = this.goal;
        if (this.goalMode === 'run') speed *= 1.9;
      } else if (this.hostSpot && Math.hypot(this.pos.x - this.hostSpot.x, this.pos.z - this.hostSpot.z) > 0.6) {
        target = this.hostSpot;
      } else if (!this.partner && t > this.wanderAt && t > this.busyUntil && !game.typing) {
        this.pickWander(game);
      }
      // villagers who are upset with you keep their distance
      if (!target && aff <= -6 && distP < 2.6 && t > this.busyUntil) {
        this.setGoal(this.pos.clone().addScaledVector(toP.clone().normalize(), -3), 'walk');
      }
      // villagers who adore you sometimes come over
      if (!target && aff >= 7 && distP > 4 && distP < 12 && Math.random() < dt * 0.05 && t > this.busyUntil) {
        this.followUntil = t + 6;
        this.rig.showEmote('heart', 2);
      }
    }

    // ---- move ----
    let moving = false;
    if (target) {
      const d = new THREE.Vector3(target.x - this.pos.x, 0, target.z - this.pos.z);
      const len = d.length();
      if (len < 0.3) {
        if (target === this.goal) this.goal = null;
        this.vel.set(0, 0, 0);
      } else {
        d.multiplyScalar(1 / len);
        if (this.detourT > 0) {
          d.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.detourDir);
          this.detourT -= dt;
        }
        this.vel.x += (d.x * speed - this.vel.x) * Math.min(1, dt * 8);
        this.vel.z += (d.z * speed - this.vel.z) * Math.min(1, dt * 8);
        moving = true;
      }
    } else {
      this.vel.multiplyScalar(Math.max(0, 1 - dt * 10));
    }
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.world.resolve(this.pos, this.radius, 0);
    for (const o of [...game.npcList, player]) {
      if (o === this) continue;
      if (o === player && player.pos.y > this.pos.y + this.height - 0.25) continue;
      const dx = this.pos.x - o.pos.x;
      const dz = this.pos.z - o.pos.z;
      const dd = Math.hypot(dx, dz);
      const min = this.radius + o.radius;
      if (dd < min && dd > 1e-4) {
        const push = o === player ? 1 : 0.5;
        this.pos.x += (dx / dd) * (min - dd) * push;
        this.pos.z += (dz / dd) * (min - dd) * push;
      }
    }
    // unstick: if we barely moved while trying to, sidestep for a moment
    if (moving) {
      const moved = Math.hypot(this.pos.x - this.lastPos.x, this.pos.z - this.lastPos.z);
      this.stuckT = moved < speed * dt * 0.25 ? this.stuckT + dt : 0;
      if (this.stuckT > 0.6) {
        this.detourT = 0.9;
        this.detourDir = Math.random() < 0.5 ? 1.2 : -1.2;
        this.stuckT = 0;
        if (this.goal && Math.random() < 0.3) this.goal = null;
      }
    }
    this.lastPos.copy(this.pos);

    // ---- facing ----
    let faceYaw = null;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (hs > 0.3) faceYaw = Math.atan2(this.vel.x, this.vel.z);
    else if (t < this.turnAwayUntil) faceYaw = Math.atan2(-toP.x, -toP.z);
    else if (this.partner) faceYaw = Math.atan2(this.partner.pos.x - this.pos.x, this.partner.pos.z - this.pos.z);
    else if (distP < 7) faceYaw = Math.atan2(toP.x, toP.z);
    if (faceYaw !== null) this.yaw = lerpAngle(this.yaw, faceYaw, 1 - Math.exp(-8 * dt));
    if (this.partner && t > this.busyUntil) this.partner = null;

    // ---- one-shot animations ----
    let extraYaw = 0;
    let tiltX = 0;
    this.hopY = 0;
    if (this.anim) {
      const a = this.anim;
      a.t += dt;
      const p = Math.min(1, a.t / a.dur);
      switch (a.type) {
        case 'nod':
          tiltX = Math.sin(p * Math.PI * 4) * 0.25;
          break;
        case 'shake_head':
          extraYaw = Math.sin(p * Math.PI * 6) * 0.45 * (1 - p);
          break;
        case 'jump':
          this.hopY = Math.abs(Math.sin(p * Math.PI * 2)) * 0.7;
          break;
        case 'spin':
          extraYaw = p * Math.PI * 2;
          this.hopY = Math.sin(p * Math.PI) * 0.3;
          break;
        case 'dance':
          extraYaw = Math.sin(a.t * 6) * 0.6;
          this.hopY = Math.abs(Math.sin(a.t * 8)) * 0.3;
          this.rig.body.rotation.z = Math.sin(a.t * 8) * 0.2;
          break;
        case 'eat':
          tiltX = Math.sin(p * Math.PI * 6) * 0.12;
          break;
        case 'swing':
        case 'swing_slow': {
          const m = this.rig.mallet;
          const slow = a.type === 'swing_slow';
          const w = slow ? 0.6 : 0.4; // share of the animation spent winding up
          m.rotation.x = p < w ? -0.35 - (p / w) * 1.4 + (slow ? Math.sin(a.t * 40) * 0.07 : 0) : -1.75 + Math.min(1, (p - w) / 0.2) * 3.4;
          if (!a.hit && p > w + 0.15) {
            a.hit = true;
            if (distP < 2.2) {
              player.knockback(toP.clone().normalize());
              game.onBonkedByNpc(this);
            } else sfx.swing();
          }
          break;
        }
      }
      if (p >= 1) {
        if (a.type === 'swing' || a.type === 'swing_slow') {
          this.rig.mallet.rotation.x = -0.35;
          if (this.goalMode !== 'duel') {
            this.rig.mallet.visible = false;
            this.goalMode = 'walk';
            this.turnAwayUntil = t + 2;
          }
        }
        this.anim = null;
      }
    }

    this.rig.root.position.set(this.pos.x, this.pos.y + this.hopY, this.pos.z);
    this.rig.root.rotation.y = this.yaw + extraYaw;
    animateRig(this.rig, dt, t, hs / 2.5, this.hopY < 0.02);
    this.rig.body.rotation.x = tiltX;
  }
}
