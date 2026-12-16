// Pick-up-able things: muffins, wildflowers, Mags's watering can, and the lost things (see lost-data.js).
import * as THREE from 'three';
import { makeMuffin, makeFlower, makeCog, makeCan, makeCompass, makeSpyglass, makeSpoon, FLOWER_SPOTS } from './world.js';
import { LOST, LOST_IDS, LOST_SPOTS } from './lost-data.js';

const MAKERS = { muffin: makeMuffin, flower: makeFlower, cog: makeCog, can: makeCan, compass: makeCompass, spyglass: makeSpyglass, spoon: makeSpoon };

const v = new THREE.Vector3();

export class Items {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.list = [];
    FLOWER_SPOTS.forEach(([x, z]) => this.spawn('flower', new THREE.Vector3(x, 0, z), { home: new THREE.Vector3(x, 0, z) }));
    // each lost thing hides at its own random spot
    const spots = [...LOST_SPOTS].sort(() => Math.random() - 0.5);
    this.lost = {};
    LOST_IDS.forEach((id, i) => (this.lost[id] = this.spawn(id, new THREE.Vector3(spots[i][0], 0, spots[i][1]), { lost: true })));
    this.cog = this.lost.cog;
    this.can = this.spawn('can', world.garden.canHome.clone(), { home: world.garden.canHome.clone() });
  }

  spawn(kind, pos, extra = {}) {
    const obj = MAKERS[kind]();
    const it = { kind, obj, state: 'ground', vel: new THREE.Vector3(), pos: pos.clone(), ttl: Infinity, respawnAt: 0, ...extra };
    obj.position.copy(pos);
    this.scene.add(obj);
    this.list.push(it);
    return it;
  }

  nearest(pos, maxD) {
    let best = null;
    let bd = maxD;
    for (const it of this.list) {
      if (it.state !== 'ground') continue;
      const d = Math.hypot(it.obj.position.x - pos.x, it.obj.position.z - pos.z);
      if (d < bd && Math.abs(it.obj.position.y - pos.y) < 1.6) {
        bd = d;
        best = it;
      }
    }
    return best;
  }

  // a random hiding spot for a lost thing that went into the pond
  randomSpot() {
    const [x, z] = LOST_SPOTS[Math.floor(Math.random() * LOST_SPOTS.length)];
    return new THREE.Vector3(x, 0, z);
  }

  pickUp(it, player) {
    it.state = 'held';
    player.holding = it;
    player.rig.hand.add(it.obj);
    it.obj.position.set(0, it.kind === 'can' ? -0.15 : 0, 0);
    it.obj.rotation.set(0, 0, 0);
  }

  release(it) {
    it.obj.getWorldPosition(v);
    this.scene.add(it.obj);
    it.obj.position.copy(v);
  }

  drop(player) {
    const it = player.holding;
    if (!it) return null;
    player.holding = null;
    this.release(it);
    it.state = 'flying';
    it.vel.set(player.forward.x * 1.5, 1.5, player.forward.z * 1.5);
    if (it.kind === 'muffin') it.ttl = 40;
    return it;
  }

  throw(player) {
    const it = player.holding;
    if (!it) return null;
    player.holding = null;
    this.release(it);
    it.state = 'flying';
    it.thrown = true;
    it.vel.set(player.forward.x * 11, 4.5, player.forward.z * 11).add(new THREE.Vector3(player.vel.x * 0.3, 0, player.vel.z * 0.3));
    if (it.kind === 'muffin') it.ttl = 40;
    return it;
  }

  // Hand an item to a villager. They hold it for a moment, then it goes where it belongs.
  give(it, npc, onDone) {
    it.state = 'given';
    npc.rig.hand.add(it.obj);
    it.obj.position.set(0, it.kind === 'can' ? -0.15 : 0, 0);
    setTimeout(() => {
      npc.rig.hand.remove(it.obj);
      onDone?.(it);
    }, 2600);
  }

  consume(it, respawnIn = 0, at = null) {
    it.state = 'gone';
    it.obj.parent?.remove(it.obj);
    if (it.kind === 'muffin') {
      this.list = this.list.filter((x) => x !== it);
      return;
    }
    it.respawnAt = performance.now() / 1000 + respawnIn;
    it.respawnPos = at || it.home || it.pos;
  }

  update(dt, t, game) {
    const now = performance.now() / 1000;
    for (const it of [...this.list]) {
      if (it.state === 'gone') {
        if (it.respawnAt && now > it.respawnAt) {
          it.respawnAt = 0;
          it.state = 'ground';
          it.obj.position.copy(it.respawnPos);
          it.obj.rotation.set(0, 0, 0);
          this.scene.add(it.obj);
        }
        continue;
      }
      if (it.state === 'ground') {
        it.ttl -= dt;
        if (it.ttl <= 0) {
          this.consume(it);
          continue;
        }
        if (it.lost) {
          // lost things bob, spin and sparkle so they're easy to spot
          it.obj.rotation.y += dt * 1.5;
          it.obj.position.y = 0.45 + Math.sin(t * 2.5) * 0.08;
          if (Math.random() < dt * 4) game.fx.burst(it.obj.position, { count: 1, color: LOST[it.kind].sparkle, speed: 0.4, up: 1.2, gravity: 0, life: 0.6, size: 0.6 });
        }
        continue;
      }
      if (it.state !== 'flying') continue;
      it.vel.y -= 22 * dt;
      it.obj.position.addScaledVector(it.vel, dt);
      it.obj.rotation.x += dt * 8;
      const p = it.obj.position;
      if (it.thrown) {
        for (const n of game.npcList) {
          if (Math.hypot(p.x - n.pos.x, p.z - n.pos.z) < n.radius + 0.2 && p.y > n.pos.y && p.y < n.pos.y + n.height + 0.2) {
            it.thrown = false;
            it.vel.set(-it.vel.x * 0.2, 2, -it.vel.z * 0.2);
            game.onThrowHit(it, n);
            break;
          }
        }
        const tw = this.world.tower;
        if (it.thrown && tw.standing && Math.hypot(p.x - tw.pos.x, p.z - tw.pos.z) < 0.75 && p.y < tw.topY) {
          it.thrown = false;
          it.vel.multiplyScalar(-0.2);
          game.onTowerHit(new THREE.Vector3(it.vel.x, 0, it.vel.z).normalize().negate());
        }
      }
      const ground = this.world.groundAt(p.x, p.z, p.y, 0.1) + 0.1;
      if (p.y <= ground) {
        p.y = ground;
        it.thrown = false;
        if (this.world.pond.contains(p.x, p.z)) {
          game.onPondSplash(it);
        } else if (it.kind === 'muffin' && it.splat) {
          this.consume(it);
        } else {
          it.state = 'ground';
          it.vel.set(0, 0, 0);
          it.obj.rotation.set(0, it.obj.rotation.y, 0);
        }
      }
    }
  }
}
