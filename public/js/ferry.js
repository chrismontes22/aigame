// The little ferry at the north dock. It brought the visitor to Bonk Meadow; in the bad ending it carries
// them away into the storm. Everything is built once at load from the same toon materials as the rest of
// the meadow, so the ending film never has to compile a shader. The dock is scenery: a roped-off gate
// marks the edge of the walkable meadow.
import * as THREE from 'three';
import { toon, noOutline, mesh, textTexture } from './toon.js';

const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const DOCK_START = v3(0, 0, -29.8); // where the walk down the dock begins (inside the meadow)
export const DOCK_END = v3(0, 0.05, -42.3); // the last plank, next to the ferry's stern
const MOOR = v3(2.75, -1.35, -43.3); // the ferry's berth alongside the end of the dock
const DECK_Y = 0.62; // top of the hull, in boat coordinates
const STERN = v3(-1.95, DECK_Y, 0); // where a passenger stands (boat coordinates; the bow points along +x)

export function buildFerry(scene, animators) {
  const wood = toon('#a9774a');
  const woodDark = toon('#7d5434');
  const rope = toon('#e8d7a8');
  const glow = toon('#ffe9a6', { emissive: '#ffcf5a', emissiveIntensity: 0.6 });

  // ---------- the dock ----------
  const dock = new THREE.Group();
  const z0 = -31.0;
  const L = 12.8;
  const deck = mesh(new THREE.BoxGeometry(2.4, 0.18, L), wood);
  deck.position.set(0, -0.05, z0 - L / 2);
  dock.add(deck);
  for (let i = 1; i < 14; i++) {
    const seam = mesh(new THREE.BoxGeometry(2.42, 0.02, 0.05), woodDark, { cast: false });
    seam.position.set(0, 0.045, z0 - i * 0.92);
    dock.add(seam);
  }
  for (const x of [-1.22, 1.22]) {
    const beam = mesh(new THREE.BoxGeometry(0.14, 0.28, L), woodDark);
    beam.position.set(x, -0.12, z0 - L / 2);
    dock.add(beam);
  }
  for (let z = -34.5; z >= z0 - L + 0.2; z -= 2.8) {
    for (const x of [-1.25, 1.25]) {
      const post = mesh(new THREE.CylinderGeometry(0.15, 0.17, 3.4, 8), woodDark);
      post.position.set(x, -1.45, z);
      dock.add(post);
    }
  }
  // mooring posts with rope coils, and a lantern at the very end
  for (const [x, z] of [[1.25, -42.6], [1.25, -39.8], [-1.25, -43.4]]) {
    const b = mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.7, 8), woodDark);
    b.position.set(x, 0.3, z);
    const coil = mesh(new THREE.TorusGeometry(0.2, 0.06, 6, 12), rope);
    coil.rotation.x = Math.PI / 2;
    coil.position.set(x, 0.42, z);
    dock.add(b, coil);
  }
  const lampPost = mesh(new THREE.CylinderGeometry(0.07, 0.08, 2.4, 6), woodDark);
  lampPost.position.set(-1.25, 1.2, -43.4);
  const lamp = mesh(new THREE.BoxGeometry(0.32, 0.4, 0.32), glow);
  lamp.position.set(-1.25, 2.5, -43.4);
  const lampCap = mesh(new THREE.ConeGeometry(0.3, 0.22, 4), woodDark);
  lampCap.position.set(-1.25, 2.81, -43.4);
  lampCap.rotation.y = Math.PI / 4;
  dock.add(lampPost, lamp, lampCap);

  // the gate at the meadow's edge: two posts, a FERRY sign and a rope across (dropped in the bad ending)
  const gate = new THREE.Group();
  for (const x of [-1.35, 1.35]) {
    const p = mesh(new THREE.CylinderGeometry(0.1, 0.12, 2.6, 8), woodDark);
    p.position.set(x, 1.3, 0);
    gate.add(p);
  }
  const bar = mesh(new THREE.BoxGeometry(3.1, 0.16, 0.16), woodDark);
  bar.position.y = 2.55;
  const board = mesh(new THREE.BoxGeometry(1.7, 0.55, 0.06), wood);
  board.position.set(0, 2.15, 0);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.48), noOutline(new THREE.MeshBasicMaterial({ map: textTexture(['FERRY ⚓'], { w: 512, h: 150, font: 'bold 80px "Trebuchet MS", sans-serif' }) })));
  face.position.set(0, 2.15, 0.035);
  const back = face.clone();
  back.rotation.y = Math.PI;
  back.position.z = -0.035;
  const ropeBar = mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.6, 6), rope);
  ropeBar.rotation.z = Math.PI / 2;
  ropeBar.position.y = 0.75;
  gate.add(bar, board, face, back, ropeBar);
  gate.position.set(0, 0, -31.5);
  dock.add(gate);
  scene.add(dock);

  // ---------- the ferry ----------
  const boat = new THREE.Group(); // position + heading
  const rock = new THREE.Group(); // bobbing and rolling on the waves
  boat.add(rock);
  const hullShape = new THREE.Shape([v3(-2.7, -1.15), v3(1.5, -1.15), v3(2.95, 0), v3(1.5, 1.15), v3(-2.7, 1.15)].map((p) => new THREE.Vector2(p.x, p.y)));
  const hullGeo = new THREE.ExtrudeGeometry(hullShape, { depth: 1.12, bevelEnabled: false });
  hullGeo.rotateX(-Math.PI / 2);
  const hull = mesh(hullGeo, toon('#e8574a'));
  hull.position.y = -0.5;
  const bandGeo = new THREE.ExtrudeGeometry(hullShape, { depth: 0.2, bevelEnabled: false });
  bandGeo.rotateX(-Math.PI / 2);
  const band = mesh(bandGeo, toon('#fff6e8'));
  band.scale.set(1.025, 1, 1.04);
  band.position.y = DECK_Y - 0.17;
  const deckGeo = new THREE.ShapeGeometry(hullShape);
  deckGeo.rotateX(-Math.PI / 2);
  const deckTop = mesh(deckGeo, toon('#c98f5a'), { cast: false });
  deckTop.scale.set(0.95, 1, 0.92);
  deckTop.position.y = DECK_Y + 0.01;
  rock.add(hull, band, deckTop);
  // cabin with porthole windows, a navy roof, a funnel and a little flag
  const cabin = mesh(new THREE.BoxGeometry(1.9, 1.2, 1.7), toon('#fff6e8'));
  cabin.position.set(0.1, DECK_Y + 0.6, 0);
  const roof = mesh(new THREE.BoxGeometry(2.25, 0.16, 1.95), toon('#3d4f8a'));
  roof.position.set(0.1, DECK_Y + 1.28, 0);
  rock.add(cabin, roof);
  for (const side of [-1, 1]) {
    for (const x of [-0.5, 0.1, 0.7]) {
      const w = mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 12), glow, { cast: false });
      w.rotation.x = Math.PI / 2;
      w.position.set(x, DECK_Y + 0.72, side * 0.86);
      rock.add(w);
    }
  }
  const front = mesh(new THREE.BoxGeometry(0.06, 0.4, 1.1), glow, { cast: false });
  front.position.set(1.06, DECK_Y + 0.8, 0);
  rock.add(front);
  const funnel = mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.9, 12), toon('#e8574a'));
  funnel.position.set(-0.35, DECK_Y + 1.8, 0);
  const funnelTop = mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.18, 12), toon('#2c2a33'));
  funnelTop.position.set(-0.35, DECK_Y + 2.2, 0);
  rock.add(funnel, funnelTop);
  const mast = mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.7, 6), woodDark);
  mast.position.set(2.1, DECK_Y + 0.85, 0);
  const flag = mesh(new THREE.BoxGeometry(0.5, 0.3, 0.03), toon('#ff8fab'));
  flag.position.set(1.83, DECK_Y + 1.5, 0);
  rock.add(mast, flag);
  const ring = mesh(new THREE.TorusGeometry(0.22, 0.07, 8, 16), toon('#ff6b6b'));
  ring.position.set(0.1, DECK_Y + 0.62, 0.87);
  const ring2 = ring.clone();
  ring2.position.z = -0.87;
  rock.add(ring, ring2);
  for (const x of [-1.6, -0.2, 1.0]) {
    const fender = mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.42, 8), toon('#2c2a33'));
    fender.position.set(x, DECK_Y - 0.25, -1.2);
    rock.add(fender);
  }
  // funnel smoke: a few puffs that rise and grow (scale only, so no transparency or new shaders)
  const smokeMat = noOutline(toon('#f4f1ee', { rim: 0 }));
  const puffs = [0, 1, 2, 3, 4].map(() => {
    const p = mesh(new THREE.SphereGeometry(0.22, 8, 6), smokeMat, { cast: false, receive: false });
    rock.add(p);
    return p;
  });
  boat.position.copy(MOOR);
  boat.rotation.y = Math.PI / 2; // bow out to sea (north, -z)
  scene.add(boat);

  const f = {
    boat,
    rock,
    gate,
    sea: 1, // wave height: 1 calm, ~2 in a storm
    sailing: false,
    speed: 0,
    smoke: 0.35, // puffs per second
    // the stern deck in world space (where the passenger hops aboard)
    sternWorld(out = new THREE.Vector3()) {
      return rock.localToWorld(out.copy(STERN));
    },
    // take a passenger aboard: they ride on the stern, looking back at the island
    carry(obj) {
      rock.attach(obj);
      obj.position.copy(STERN);
      obj.rotation.set(0, -Math.PI / 2, 0);
    },
    openGate(open) {
      ropeBar.visible = !open;
    },
    sail() {
      this.sailing = true;
      this.smoke = 1.2;
    },
    reset() {
      this.sailing = false;
      this.speed = 0;
      this.sea = 1;
      this.smoke = 0.35;
      boat.position.copy(MOOR);
      boat.rotation.set(0, Math.PI / 2, 0);
      ropeBar.visible = true;
    },
  };
  let smokeT = 0;
  animators.push((dt, t) => {
    const s = f.sea;
    rock.position.y = Math.sin(t * 1.4) * 0.06 * s;
    rock.rotation.x = Math.sin(t * 1.1) * 0.035 * s;
    rock.rotation.z = Math.sin(t * 0.9 + 1) * 0.02 * s;
    if (f.sailing) {
      f.speed = Math.min(5, f.speed + dt * 0.8);
      boat.rotation.y -= dt * 0.035; // a slow turn out to sea
      boat.position.x += Math.cos(boat.rotation.y) * f.speed * dt;
      boat.position.z -= Math.sin(boat.rotation.y) * f.speed * dt;
    }
    smokeT += dt * f.smoke;
    puffs.forEach((p, i) => {
      const k = (smokeT + i / puffs.length) % 1;
      p.position.set(-0.35 - k * (0.6 + f.speed * 0.5), DECK_Y + 2.3 + k * 1.8, Math.sin(k * 6 + i) * 0.15);
      p.scale.setScalar((0.5 + k * 1.3) * (1 - Math.max(0, (k - 0.75) / 0.25)));
    });
  });
  return f;
}
