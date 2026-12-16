import * as THREE from 'three';
import { toon, noOutline, mesh, textTexture } from './toon.js';
import { buildBase, buildScenery, waterMaterial, SHARED, setFocus, camShy } from './env.js';
import { buildFerry } from './ferry.js';

export const MEADOW_R = 31;
export const STATIONS = {
  bakery: { x: -14.5, z: -3.5, r: 6 },
  garden: { x: 14.5, z: -4, r: 6.5 },
  workshop: { x: 0.5, z: 15, r: 6 },
  pond: { x: -12, z: 13, r: 6 },
  plaza: { x: 0, z: 0, r: 5 },
};
export const HOMES = {
  biscuit: new THREE.Vector3(-12.3, 0, -2.2),
  mags: new THREE.Vector3(10.4, 0, -3.4),
  quill: new THREE.Vector3(0.3, 0, 12.4),
};
export const PLAZA_SPOTS = [0, 1, 2, 3, 4, 5].map((i) => new THREE.Vector3(Math.cos(i * 1.047) * 3.4, 0, Math.sin(i * 1.047) * 3.4));
export { LOST_SPOTS } from './lost-data.js';
import { LOST_SPOTS } from './lost-data.js';
// the ferry dock on the north shore (trees keep clear of it)
export const DOCK = { x: 0, z: -31.2 };
export const FLOWER_SPOTS = [[-6, -6], [6, 5], [-4, 7], [9, -14], [-18, 6], [21, 3], [-8, -15], [4, -6], [-20, -8], [12, 9]];
const GARDEN = { x: 15, z: -4, hw: 3, hd: 2.2 };
const TOWER_POS = new THREE.Vector3(2.9, 0, 15.6);

const rand = (a, b) => a + Math.random() * (b - a);

export function createWorld(scene) {
  const colliders = [];
  const animators = [];
  const addCyl = (x, z, r, h, landable = true) => {
    const c = { kind: 'cyl', x, z, r, h, landable, active: true };
    colliders.push(c);
    return c;
  };
  const addBox = (x, z, hw, hd, h, landable = true) => {
    const c = { kind: 'box', x, z, hw, hd, h, landable, active: true };
    colliders.push(c);
    return c;
  };

  // ---------- sky, sea, island ground (see env.js) ----------
  buildBase(scene, animators);

  // ---------- rocks, stumps (trees are planted in env.js) ----------
  const avoid = [...Object.values(STATIONS), ...LOST_SPOTS.map(([x, z]) => ({ x, z, r: 2.5 })), { x: DOCK.x, z: DOCK.z - 1, r: 4.5 }, ...FLOWER_SPOTS.map(([x, z]) => ({ x, z, r: 2 }))];
  function rock(x, z, s) {
    const r = mesh(new THREE.DodecahedronGeometry(s, 1), toon('#b3b2bd'));
    r.scale.y = 0.6;
    r.position.set(x, s * 0.35, z);
    r.rotation.y = rand(0, 6);
    scene.add(r);
    addCyl(x, z, s * 0.85, s * 0.75);
  }
  [[-4, -12, 1.1], [9, 8, 0.8], [-19, -14, 1.3], [19, 6, 0.9], [-24, 10, 1.2], [13, -15, 1]].forEach(([x, z, s]) => rock(x, z, s));

  function stump(x, z, h, r = 0.55) {
    const s = mesh(new THREE.CylinderGeometry(r, r * 1.1, h, 12), toon('#9b6a3f'));
    s.position.set(x, h / 2, z);
    const top = mesh(new THREE.CylinderGeometry(r * 0.98, r * 0.98, 0.02, 12), toon('#e8c48f'));
    top.position.set(x, h + 0.01, z);
    scene.add(s, top);
    addCyl(x, z, r, h);
  }
  stump(5, -9, 0.5);
  stump(6.4, -10.6, 1.0);
  stump(8.1, -11.9, 1.6);
  stump(10, -12.6, 2.2, 0.7);

  // ---------- signs ----------
  function sign(x, z, rotY, lines, { w = 2.2, h = 1, y = 1.7, bg, fg, border } = {}) {
    const g = new THREE.Group();
    const postMat = toon('#7a4f2c');
    for (const dx of [-w / 2 + 0.15, w / 2 - 0.15]) {
      const p = mesh(new THREE.CylinderGeometry(0.06, 0.06, y + h / 2, 6), postMat);
      p.position.set(dx, (y + h / 2) / 2, -0.03);
      g.add(p);
    }
    const board = mesh(new THREE.BoxGeometry(w, h, 0.06), toon('#7a4f2c'));
    board.position.y = y;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.94, h * 0.88), noOutline(new THREE.MeshBasicMaterial({ map: textTexture(lines, { bg, fg, border }) })));
    face.position.set(0, y, 0.035);
    g.add(board, face);
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    scene.add(g);
  }

  // ---------- plaza well ----------
  {
    const well = mesh(new THREE.CylinderGeometry(1.2, 1.3, 0.85, 16), toon('#b9b4ad'));
    well.position.y = 0.425;
    const inner = mesh(new THREE.CircleGeometry(0.95, 16), noOutline(toon('#2b5d8a')), { cast: false });
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = 0.86;
    const roof = mesh(new THREE.ConeGeometry(1.7, 0.9, 4), toon('#e0644f'));
    roof.position.y = 2.75;
    roof.rotation.y = Math.PI / 4;
    scene.add(well, inner, roof);
    const wellPosts = [];
    for (const s of [-1, 1]) {
      const post = mesh(new THREE.BoxGeometry(0.15, 2.3, 0.15), toon('#7a4f2c'));
      post.position.set(s * 1.05, 1.3, 0);
      scene.add(post);
      wellPosts.push(post);
    }
    camShy([roof, ...wellPosts], [[0, 2.75, 0], [1.2, 2.5, 0], [-1.2, 2.5, 0], [0, 2.5, 1.2], [0, 2.5, -1.2]].map((p) => new THREE.Vector3(...p)), 4);
    addCyl(0, 0, 1.3, 0.85);
  }

  // ---------- Biscuit's bakery ----------
  const bakery = {};
  {
    const g = new THREE.Group();
    g.position.set(-15.2, 0, -3.6);
    const counter = mesh(new THREE.BoxGeometry(1.2, 1.1, 3.4), toon('#e8b97a'));
    counter.position.y = 0.55;
    const top = mesh(new THREE.BoxGeometry(1.35, 0.1, 3.6), toon('#fff1d6'));
    top.position.y = 1.12;
    g.add(counter, top);
    for (const [dx, dz] of [[-0.6, -1.7], [-0.6, 1.7], [0.7, -1.7], [0.7, 1.7]]) {
      const p = mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.7, 6), toon('#ffffff'));
      p.position.set(dx, 1.35, dz);
      g.add(p);
    }
    for (let i = 0; i < 7; i++) {
      const stripe = mesh(new THREE.BoxGeometry(1.9, 0.08, 0.52), toon(i % 2 ? '#ffffff' : '#ff8fab'));
      stripe.position.set(0.05, 2.75, -1.56 + i * 0.52);
      stripe.rotation.z = -0.28;
      g.add(stripe);
    }
    const basket = mesh(new THREE.CylinderGeometry(0.42, 0.32, 0.3, 14), toon('#b07a3c'));
    basket.position.set(0.1, 1.32, 0.9);
    g.add(basket);
    for (let i = 0; i < 4; i++) {
      const m = makeMuffin();
      m.position.set(0.1 + Math.cos(i * 1.6) * 0.18, 1.45, 0.9 + Math.sin(i * 1.6) * 0.18);
      g.add(m);
    }
    // display muffins along the counter
    for (let i = 0; i < 3; i++) {
      const m = makeMuffin();
      m.position.set(0.1, 1.22, -1.1 + i * 0.5);
      g.add(m);
    }
    scene.add(g);
    addBox(-15.2, -3.6, 0.68, 1.8, 1.17);
    bakery.basketPos = new THREE.Vector3(-15.1, 1.3, -2.7);
    sign(-15.9, -7.2, Math.PI / 2 - 0.5, ["BISCUIT'S BAKES", 'free muffins!'], { bg: '#fff0f5', fg: '#c2185b', border: '#c2185b' });
  }

  // ---------- Mags's garden ----------
  const garden = { bed: GARDEN, flowers: [], canHome: new THREE.Vector3(11.1, 0, -7.4) };
  {
    const bed = mesh(new THREE.BoxGeometry(GARDEN.hw * 2, 0.2, GARDEN.hd * 2), toon('#8b5a3c'), { cast: false });
    bed.position.set(GARDEN.x, 0.1, GARDEN.z);
    scene.add(bed);
    addBox(GARDEN.x, GARDEN.z, GARDEN.hw, GARDEN.hd, 0.2);
    // fence on three sides, open to the west (toward the plaza)
    const fenceMat = toon('#f5efe0');
    const fence = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(2, Math.round(len / 1.1));
      for (let i = 0; i <= n; i++) {
        const p = mesh(new THREE.BoxGeometry(0.14, 0.8, 0.14), fenceMat);
        p.position.set(x0 + ((x1 - x0) * i) / n, 0.4, z0 + ((z1 - z0) * i) / n);
        scene.add(p);
      }
      for (const y of [0.3, 0.6]) {
        const r = mesh(new THREE.BoxGeometry(Math.abs(x1 - x0) + 0.1, 0.08, Math.abs(z1 - z0) + 0.1), fenceMat);
        r.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
        scene.add(r);
      }
      addBox((x0 + x1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0) / 2 + 0.1, Math.abs(z1 - z0) / 2 + 0.1, 0.8, false);
    };
    fence(11.7, -6.6, 18.4, -6.6);
    fence(11.7, -1.4, 18.4, -1.4);
    fence(18.4, -6.6, 18.4, -1.4);

    const kinds = [
      { petal: '#ece6ff', center: '#a58bff', name: 'moonpetal' },
      { petal: '#ff7eb6', center: '#ffe066', name: 'rose' },
      { petal: '#ffb347', center: '#8a4b14', name: 'sunflower' },
    ];
    const stemGeo = new THREE.CylinderGeometry(0.035, 0.045, 0.7, 5);
    const petalGeo = new THREE.SphereGeometry(0.13, 8, 6);
    const centerGeo = new THREE.SphereGeometry(0.1, 8, 6);
    let idx = 0;
    for (const z of [-5.6, -4.0, -2.4]) {
      for (const x of [12.8, 14.3, 15.8, 17.3]) {
        const k = kinds[idx++ % 3];
        const g = new THREE.Group();
        const stem = mesh(stemGeo, toon('#3f9b3a'));
        stem.position.y = 0.35;
        const head = new THREE.Group();
        head.position.y = 0.75;
        const petalMat = toon(k.petal, k.name === 'moonpetal' ? { emissive: '#3b2f80', emissiveIntensity: 0.4 } : {});
        for (let i = 0; i < 5; i++) {
          const p = mesh(petalGeo, petalMat);
          p.scale.set(1, 0.45, 1);
          p.position.set(Math.cos((i / 5) * Math.PI * 2) * 0.14, 0, Math.sin((i / 5) * Math.PI * 2) * 0.14);
          head.add(p);
        }
        const c = mesh(centerGeo, toon(k.center));
        c.position.y = 0.04;
        head.add(c);
        head.rotation.x = -0.35;
        g.add(stem, head);
        g.position.set(x + rand(-0.2, 0.2), 0.2, z + rand(-0.2, 0.2));
        g.rotation.y = rand(0, 6);
        scene.add(g);
        garden.flowers.push({ g, head, health: 1, target: 1, pulse: 0, regrowAt: 0, phase: rand(0, 6) });
      }
    }
    garden.inBed = (x, z, margin = 0) => Math.abs(x - GARDEN.x) <= GARDEN.hw + margin && Math.abs(z - GARDEN.z) <= GARDEN.hd + margin;
    garden.trample = (x, z, r, now) => {
      let n = 0;
      for (const f of garden.flowers) {
        if (f.target > 0.5 && Math.hypot(f.g.position.x - x, f.g.position.z - z) < r) {
          f.target = 0;
          f.regrowAt = now + 90;
          n++;
        }
      }
      return n;
    };
    garden.water = () => {
      let healed = 0;
      for (const f of garden.flowers) {
        if (f.target < 0.5) healed++;
        f.target = 1;
        f.pulse = 1;
      }
      return healed;
    };
    garden.trampledCount = () => garden.flowers.filter((f) => f.target < 0.5).length;
    animators.push((dt, t) => {
      for (const f of garden.flowers) {
        if (f.target < 0.5 && t > f.regrowAt) f.target = 1; // Mags tends her garden eventually
        f.health += (f.target - f.health) * Math.min(1, dt * 6);
        f.pulse = Math.max(0, f.pulse - dt * 0.6);
        const s = 0.6 + 0.4 * f.health + f.pulse * 0.35;
        f.g.scale.set(s, 0.35 + 0.65 * f.health, s);
        f.g.rotation.x = (1 - f.health) * 1.3 + Math.sin(t * 1.5 + f.phase) * 0.05 * f.health;
      }
    });
    sign(10.9, -0.6, -Math.PI / 2 + 0.6, ["MAGS'S GARDEN", 'no stomping.'], { bg: '#eef7e6', fg: '#2e5d2a', border: '#2e5d2a' });
  }

  // ---------- Quill's workshop and tower ----------
  const tower = { pos: TOWER_POS.clone(), standing: true, blocks: [], hasCog: false, toppledAt: 0, rebuildT: 0 };
  {
    const bench = mesh(new THREE.BoxGeometry(2.6, 0.12, 1.1), toon('#c48a52'));
    bench.position.set(-2.4, 0.9, 16.1);
    scene.add(bench);
    for (const [dx, dz] of [[-1.2, -0.45], [1.2, -0.45], [-1.2, 0.45], [1.2, 0.45]]) {
      const leg = mesh(new THREE.BoxGeometry(0.12, 0.9, 0.12), toon('#8a5a35'));
      leg.position.set(-2.4 + dx, 0.45, 16.1 + dz);
      scene.add(leg);
    }
    addBox(-2.4, 16.1, 1.35, 0.6, 0.96);
    const lampPole = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 6), toon('#444'));
    lampPole.position.set(-3.3, 1.25, 16.2);
    const lampHead = mesh(new THREE.ConeGeometry(0.18, 0.25, 10, 1, true), toon('#ffcc33'));
    lampHead.position.set(-3.3, 1.55, 16.2);
    const gadget = mesh(new THREE.TorusKnotGeometry(0.15, 0.05, 40, 6), toon('#7ad1c8'));
    gadget.position.set(-1.6, 1.15, 16.1);
    animators.push((dt) => (gadget.rotation.y += dt * 1.2));
    const book = mesh(new THREE.BoxGeometry(0.5, 0.1, 0.35), toon('#5c6bc0'));
    book.position.set(-2.5, 1.0, 15.9);
    scene.add(lampPole, lampHead, gadget, book);
    sign(-2.4, 17.1, Math.PI, ['TOWER OF', 'APPLIED BALANCE'], { w: 2.4, h: 1.2, y: 1.9, bg: '#2f4f3a', fg: '#f4f4e8', border: '#5b3a1e' });
    // tower
    const base = mesh(new THREE.CylinderGeometry(0.9, 1, 0.16, 16), toon('#d8d2c8'));
    base.position.set(TOWER_POS.x, 0.08, TOWER_POS.z);
    scene.add(base);
    const sizes = [[0.95, 0.45, 0.95], [0.75, 0.5, 0.75], [0.95, 0.35, 0.55], [0.65, 0.5, 0.65], [0.55, 0.45, 0.55], [0.45, 0.4, 0.45]];
    const cols = ['#ff6b6b', '#ffd93d', '#6bcB77', '#4d96ff', '#c77dff', '#ff9f45'];
    let y = 0.16;
    sizes.forEach(([w, h, d], i) => {
      const b = mesh(new THREE.BoxGeometry(w, h, d), toon(cols[i]));
      const rest = new THREE.Vector3(TOWER_POS.x + rand(-0.05, 0.05), y + h / 2, TOWER_POS.z + rand(-0.05, 0.05));
      const restRot = new THREE.Euler(0, rand(-0.4, 0.4), 0);
      b.position.copy(rest);
      b.rotation.copy(restRot);
      scene.add(b);
      tower.blocks.push({ mesh: b, h, rest, restRot, vel: new THREE.Vector3(), ang: new THREE.Vector3(), from: null, fromRot: null });
      y += h;
    });
    tower.topY = y;
    tower.collider = addCyl(TOWER_POS.x, TOWER_POS.z, 0.65, y, false);
    tower.topple = (dir) => {
      if (!tower.standing) return false;
      tower.standing = false;
      tower.collider.active = false;
      tower.toppledAt = performance.now() / 1000;
      tower.blocks.forEach((b, i) => {
        b.vel.set(dir.x * rand(2, 5) + rand(-1.5, 1.5), rand(2, 5) + i * 0.4, dir.z * rand(2, 5) + rand(-1.5, 1.5));
        b.ang.set(rand(-6, 6), rand(-6, 6), rand(-6, 6));
      });
      if (tower.cogMesh) tower.cogMesh.visible = false;
      return true;
    };
    tower.rebuild = () => {
      if (tower.standing || tower.rebuildT > 0) return;
      tower.rebuildT = 0.0001;
      tower.blocks.forEach((b) => {
        b.from = b.mesh.position.clone();
        b.fromRot = b.mesh.quaternion.clone();
      });
    };
    tower.setCog = (cogMesh) => {
      tower.hasCog = true;
      tower.cogMesh = cogMesh;
      scene.add(cogMesh);
      cogMesh.position.set(TOWER_POS.x, tower.topY + 0.25, TOWER_POS.z);
      cogMesh.rotation.set(Math.PI / 2, 0, 0);
      cogMesh.visible = tower.standing;
    };
    const q = new THREE.Quaternion();
    animators.push((dt, t) => {
      if (tower.cogMesh && tower.standing) tower.cogMesh.rotation.z += dt * 2;
      if (!tower.standing && tower.rebuildT === 0) {
        for (const b of tower.blocks) {
          b.vel.y -= 22 * dt;
          b.mesh.position.addScaledVector(b.vel, dt);
          b.mesh.rotation.x += b.ang.x * dt;
          b.mesh.rotation.y += b.ang.y * dt;
          b.mesh.rotation.z += b.ang.z * dt;
          const floor = b.h / 2;
          if (b.mesh.position.y < floor) {
            b.mesh.position.y = floor;
            b.vel.y = Math.abs(b.vel.y) > 1.5 ? -b.vel.y * 0.3 : 0;
            b.vel.x *= 0.7;
            b.vel.z *= 0.7;
            b.ang.multiplyScalar(0.6);
            if (b.vel.y === 0) {
              // settle flat-ish
              b.mesh.rotation.x += (Math.round(b.mesh.rotation.x / (Math.PI / 2)) * (Math.PI / 2) - b.mesh.rotation.x) * Math.min(1, dt * 8);
              b.mesh.rotation.z += (Math.round(b.mesh.rotation.z / (Math.PI / 2)) * (Math.PI / 2) - b.mesh.rotation.z) * Math.min(1, dt * 8);
            }
          }
        }
      }
      if (tower.rebuildT > 0) {
        tower.rebuildT = Math.min(1, tower.rebuildT + dt / 1.4);
        const k = tower.rebuildT * tower.rebuildT * (3 - 2 * tower.rebuildT);
        tower.blocks.forEach((b, i) => {
          const kk = Math.min(1, Math.max(0, k * 1.6 - i * 0.1));
          b.mesh.position.lerpVectors(b.from, b.rest, kk);
          b.mesh.position.y += Math.sin(kk * Math.PI) * 1.2;
          q.setFromEuler(b.restRot);
          b.mesh.quaternion.slerpQuaternions(b.fromRot, q, kk);
        });
        if (tower.rebuildT >= 1) {
          tower.rebuildT = 0;
          tower.standing = true;
          tower.collider.active = true;
          tower.blocks.forEach((b) => {
            b.mesh.position.copy(b.rest);
            b.mesh.rotation.copy(b.restRot);
          });
          if (tower.cogMesh) tower.cogMesh.visible = true;
        }
      }
    });
  }

  // ---------- pond ----------
  const pond = { x: -12, z: 13, r: 4 };
  {
    const w = new THREE.Mesh(new THREE.CircleGeometry(pond.r, 48), waterMaterial({ center: [pond.x, pond.z], radius: pond.r, inside: true, far: 3.2, shallow: '#86e0ef', deep: '#3a9fd6' }));
    w.rotation.x = -Math.PI / 2;
    w.position.set(pond.x, 0.025, pond.z);
    scene.add(w);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const s = rand(0.25, 0.45);
      const r = mesh(new THREE.DodecahedronGeometry(s, 0), toon('#b7b9c2'));
      r.scale.y = 0.5;
      r.position.set(pond.x + Math.cos(a) * (pond.r + 0.25), 0.1, pond.z + Math.sin(a) * (pond.r + 0.25));
      scene.add(r);
    }
    const pads = [];
    for (let i = 0; i < 5; i++) {
      const p = mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.04, 12, 1, false, 0, Math.PI * 1.75), toon('#3fa34d'), { cast: false });
      p.position.set(pond.x + rand(-2.5, 2.5), 0.05, pond.z + rand(-2.5, 2.5));
      p.rotation.y = rand(0, 6);
      scene.add(p);
      pads.push(p);
    }
    const lotus = mesh(new THREE.SphereGeometry(0.16, 8, 6), toon('#ff9ecb'));
    lotus.position.copy(pads[0].position).setY(0.15);
    scene.add(lotus);
    animators.push((dt, t) => pads.forEach((p, i) => (p.position.y = 0.05 + Math.sin(t * 1.3 + i) * 0.02)));
    pond.contains = (x, z) => Math.hypot(x - pond.x, z - pond.z) < pond.r - 0.2;
  }

  // ---------- cottages, trees, decorations, grass, butterflies (see env.js) ----------
  buildScenery(scene, { addCyl, addBox, colliders, animators, avoid, pond });

  // ---------- the ferry dock on the north shore (see ferry.js) ----------
  const ferry = buildFerry(scene, animators);

  // ---------- physics helpers ----------
  function groundAt(x, z, y, r = 0.35) {
    let g = 0;
    for (const c of colliders) {
      if (!c.active || !c.landable || c.h > y + 0.3) continue;
      const inside = c.kind === 'cyl' ? Math.hypot(x - c.x, z - c.z) < c.r + r * 0.4 : Math.abs(x - c.x) < c.hw + r * 0.4 && Math.abs(z - c.z) < c.hd + r * 0.4;
      if (inside && c.h > g) g = c.h;
    }
    return g;
  }

  // Push a circle (x,z,radius) out of anything it's standing beside (but not on top of).
  function resolve(pos, r, footY) {
    for (const c of colliders) {
      if (!c.active || footY >= c.h - 0.25) continue;
      if (c.kind === 'cyl') {
        const dx = pos.x - c.x;
        const dz = pos.z - c.z;
        const d = Math.hypot(dx, dz);
        const min = c.r + r;
        if (d < min && d > 1e-5) {
          pos.x = c.x + (dx / d) * min;
          pos.z = c.z + (dz / d) * min;
        }
      } else {
        const cx = Math.max(c.x - c.hw, Math.min(pos.x, c.x + c.hw));
        const cz = Math.max(c.z - c.hd, Math.min(pos.z, c.z + c.hd));
        const dx = pos.x - cx;
        const dz = pos.z - cz;
        const d = Math.hypot(dx, dz);
        if (d < r) {
          if (d > 1e-5) {
            pos.x = cx + (dx / d) * r;
            pos.z = cz + (dz / d) * r;
          } else {
            // center is inside the box: leave by the nearest face
            const px = c.hw - Math.abs(pos.x - c.x);
            const pz = c.hd - Math.abs(pos.z - c.z);
            if (px < pz) pos.x = c.x + Math.sign(pos.x - c.x || 1) * (c.hw + r);
            else pos.z = c.z + Math.sign(pos.z - c.z || 1) * (c.hd + r);
          }
        }
      }
    }
    const d = Math.hypot(pos.x, pos.z);
    if (d > MEADOW_R) {
      pos.x *= MEADOW_R / d;
      pos.z *= MEADOW_R / d;
    }
  }

  function placeOf(pos) {
    for (const [name, s] of Object.entries(STATIONS)) if (Math.hypot(pos.x - s.x, pos.z - s.z) < s.r) return name;
    return 'meadow';
  }

  return {
    colliders,
    ferry,
    garden,
    tower,
    pond,
    bakery,
    groundAt,
    resolve,
    placeOf,
    // focus: where the player stands (grass bends away from it; pollen drifts around it)
    update(dt, t, focus) {
      SHARED.uTime.value = t;
      if (focus) SHARED.uFocus.value.copy(focus);
      else SHARED.uFocus.value.set(0, -50, 0);
      setFocus(focus);
      for (const a of animators) a(dt, t);
    },
  };
}

// ---------- shared prop builders (used by items too) ----------
export function makeMuffin() {
  const g = new THREE.Group();
  const cup = mesh(new THREE.CylinderGeometry(0.14, 0.1, 0.14, 10), toon('#f7c6d9'));
  const top = mesh(new THREE.SphereGeometry(0.16, 10, 8), toon('#a0612b'));
  top.scale.y = 0.75;
  top.position.y = 0.09;
  const berry = mesh(new THREE.SphereGeometry(0.035, 6, 4), toon('#5b3fd1'));
  berry.position.set(0.05, 0.19, 0.03);
  g.add(cup, top, berry);
  return g;
}

export function makeCog() {
  const g = new THREE.Group();
  const mat = toon('#e0b64a', { emissive: '#4a3505', emissiveIntensity: 0.5 });
  const ring = mesh(new THREE.TorusGeometry(0.2, 0.07, 6, 16), mat);
  g.add(ring);
  for (let i = 0; i < 8; i++) {
    const tooth = mesh(new THREE.BoxGeometry(0.1, 0.12, 0.1), mat);
    const a = (i / 8) * Math.PI * 2;
    tooth.position.set(Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0);
    tooth.rotation.z = a;
    g.add(tooth);
  }
  return g;
}

// Mags's compass: a brass case, a white face, a red needle and a little ring to hang it by
export function makeCompass() {
  const g = new THREE.Group();
  const brass = toon('#d8a743', { emissive: '#4a3505', emissiveIntensity: 0.5 });
  const kase = mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.09, 18), brass);
  const face = mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.02, 18), toon('#fff8e6'));
  face.position.y = 0.05;
  const needle = mesh(new THREE.BoxGeometry(0.3, 0.02, 0.05), toon('#e0453a'));
  needle.position.y = 0.07;
  needle.rotation.y = 0.6;
  const ring = mesh(new THREE.TorusGeometry(0.06, 0.02, 6, 12), brass);
  ring.position.set(0, 0, 0.29);
  ring.rotation.x = Math.PI / 2;
  g.add(kase, face, needle, ring);
  g.rotation.x = -0.5;
  const wrap = new THREE.Group();
  wrap.add(g);
  return wrap;
}

// Mags's spyglass: three brass tubes with a leather grip
export function makeSpyglass() {
  const g = new THREE.Group();
  const brass = toon('#d8a743', { emissive: '#4a3505', emissiveIntensity: 0.5 });
  const leather = toon('#7a4a2a');
  const parts = [[0.1, 0.34, -0.12, brass], [0.105, 0.16, -0.14, leather], [0.08, 0.26, 0.15, brass], [0.065, 0.2, 0.36, brass], [0.12, 0.05, -0.3, brass]];
  for (const [r, len, z, mat] of parts) {
    const c = mesh(new THREE.CylinderGeometry(r, r, len, 12), mat);
    c.rotation.x = Math.PI / 2;
    c.position.z = z;
    g.add(c);
  }
  g.rotation.y = 0.5;
  return g;
}

// Biscuit's lucky wooden spoon, with painted hearts
export function makeSpoon() {
  const g = new THREE.Group();
  const wood = toon('#e2b47c');
  const handle = mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.55, 8), wood);
  handle.rotation.x = Math.PI / 2;
  handle.position.z = -0.12;
  const bowl = mesh(new THREE.SphereGeometry(0.12, 12, 8), wood);
  bowl.scale.set(1, 0.4, 1.3);
  bowl.position.z = 0.25;
  const heart = mesh(new THREE.SphereGeometry(0.035, 8, 6), toon('#ff6fa5'));
  heart.position.set(0, 0.03, -0.2);
  g.add(handle, bowl, heart);
  g.rotation.y = -0.4;
  return g;
}

export function makeFlower() {
  const g = new THREE.Group();
  const stem = mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.45, 5), toon('#3f9b3a'));
  stem.position.y = 0.22;
  g.add(stem);
  const col = ['#ff9ecb', '#ffe066', '#b9a7ff', '#ffffff'][Math.floor(Math.random() * 4)];
  for (let i = 0; i < 5; i++) {
    const p = mesh(new THREE.SphereGeometry(0.08, 6, 4), toon(col));
    p.scale.y = 0.5;
    p.position.set(Math.cos((i / 5) * Math.PI * 2) * 0.09, 0.47, Math.sin((i / 5) * Math.PI * 2) * 0.09);
    g.add(p);
  }
  const c = mesh(new THREE.SphereGeometry(0.06, 6, 4), toon('#ffb347'));
  c.position.y = 0.48;
  g.add(c);
  return g;
}

export function makeCan() {
  const g = new THREE.Group();
  const mat = toon('#5aa9e6');
  const body = mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.34, 12), mat);
  body.position.y = 0.17;
  const spout = mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.42, 6), mat);
  spout.position.set(0.28, 0.27, 0);
  spout.rotation.z = -0.9;
  const handle = mesh(new THREE.TorusGeometry(0.13, 0.025, 6, 12, Math.PI), mat);
  handle.position.set(-0.05, 0.34, 0);
  g.add(body, spout, handle);
  return g;
}
