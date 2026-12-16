// Procedural "bean" characters: capsule body, expressive face, hats, a foam mallet.
import * as THREE from 'three';
import { toon, noOutline, mesh, emojiTexture } from './toon.js';
import { COLORS, cleanLook } from './look-data.js';

export const VOICES = {
  biscuit: { pitch: 640, speed: 0.065, wave: 'triangle' },
  mags: { pitch: 200, speed: 0.11, wave: 'square' },
  quill: { pitch: 440, speed: 0.048, wave: 'sine' },
  player: { pitch: 320, speed: 0.08, wave: 'triangle' },
};

const LOOKS = {
  player: { body: '#ff7a59', belly: '#ffd8c8', feet: '#c9553a', scale: 1, hat: 'cap' },
  biscuit: { body: '#f6b26b', belly: '#fff0d9', feet: '#c95c7c', scale: 1, hat: 'chef', cheeks: true, lashes: true },
  mags: { body: '#3fa29c', belly: '#d9f0ee', feet: '#5a3a22', scale: 1.12, hat: 'straw', lashes: true },
  quill: { body: '#8c9eff', belly: '#e3e8ff', feet: '#54361d', scale: 0.86, hat: 'goggles' },
};

export const EMOJI = { happy: '😊', excited: '✨', love: '💖', confused: '❓', sad: '💧', annoyed: '💢', angry: '💢', scared: '❗', embarrassed: '😳', smug: '😏', heart: '💕', zzz: '💤' };

const FACES = {
  happy: { eye: [1, 0.55], mouth: 'smile', ms: 1.2 },
  excited: { eye: [1.2, 1.25], mouth: 'smile', ms: 1.45 },
  love: { eye: [1, 0.5], mouth: 'smile', ms: 1.1, cheeks: true },
  neutral: { eye: [1, 1], mouth: 'smile', ms: 0.7 },
  confused: { eye: [0.9, 0.9], eyeR: [1.3, 1.3], mouth: 'flat', ms: 0.8 },
  sad: { eye: [0.9, 0.8], tilt: -0.35, mouth: 'frown', ms: 0.9 },
  annoyed: { eye: [1.15, 0.42], mouth: 'flat', ms: 0.9 },
  angry: { eye: [1.15, 0.6], tilt: 0.5, mouth: 'frown', ms: 1.1 },
  scared: { eye: [1.4, 1.4], mouth: 'frown', ms: 0.6 },
  embarrassed: { eye: [1, 0.45], mouth: 'smile', ms: 0.6, cheeks: true },
  smug: { eye: [1.15, 0.5], mouth: 'smile', ms: 0.9, mtilt: 0.35 },
};

const emojiCache = {};
const emojiTex = (e) => (emojiCache[e] ||= emojiTexture(e));

export function buildRig(kind, playerLook) {
  const look = LOOKS[kind];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const own = kind === 'player' ? { unique: true } : {}; // the wardrobe recolors these, so the player's are not shared
  const skin = toon(look.body, own);
  const torso = mesh(new THREE.CapsuleGeometry(0.42, 0.5, 6, 18), skin);
  torso.position.y = 0.74;
  const bellyMat = toon(look.belly, own);
  const belly = mesh(new THREE.SphereGeometry(0.3, 16, 12), bellyMat);
  belly.scale.set(1, 1.1, 0.45);
  belly.position.set(0, 0.6, 0.27);
  body.add(torso, belly);

  // face
  const face = new THREE.Group();
  face.position.set(0, 1.02, 0.36);
  body.add(face);
  const ink = toon('#1b1b2f');
  const eyeGeo = new THREE.SphereGeometry(0.065, 12, 10);
  const shine = toon('#ffffff');
  const mkEye = (x) => {
    const e = mesh(eyeGeo, ink, { cast: false });
    e.position.set(x, 0.03, 0.03);
    const s = mesh(new THREE.SphereGeometry(0.02, 6, 4), shine, { cast: false });
    s.position.set(0.02, 0.025, 0.05);
    e.add(s);
    return e;
  };
  const eyeL = mkEye(-0.14);
  const eyeR = mkEye(0.14);
  if (look.lashes) {
    const lashMat = noOutline(toon('#1b1b2f', { unique: true }));
    for (const [eye, s] of [[eyeL, -1], [eyeR, 1]]) {
      const l1 = mesh(new THREE.BoxGeometry(0.06, 0.016, 0.016), lashMat, { cast: false, receive: false });
      l1.position.set(s * 0.062, 0.048, 0.028);
      l1.rotation.z = s * 0.6;
      const l2 = mesh(new THREE.BoxGeometry(0.05, 0.015, 0.016), lashMat, { cast: false, receive: false });
      l2.position.set(s * 0.072, 0.022, 0.028);
      l2.rotation.z = s * 0.25;
      eye.add(l1, l2);
    }
  }
  const mouth = mesh(new THREE.TorusGeometry(0.06, 0.017, 6, 14, Math.PI), ink, { cast: false });
  mouth.position.set(0, -0.12, 0.04);
  mouth.rotation.z = Math.PI;
  const blush = toon('#ff8fa3');
  const cheeks = [-0.24, 0.24].map((x) => {
    const c = mesh(new THREE.SphereGeometry(0.06, 8, 6), blush, { cast: false });
    c.scale.set(1, 0.6, 0.3);
    c.position.set(x, -0.07, -0.02);
    c.visible = !!look.cheeks;
    face.add(c);
    return c;
  });
  face.add(eyeL, eyeR, mouth);

  // little arms and feet
  const armGeo = new THREE.SphereGeometry(0.11, 10, 8);
  const armL = mesh(armGeo, skin);
  const armR = mesh(armGeo, skin);
  armL.position.set(-0.47, 0.68, 0);
  armR.position.set(0.47, 0.68, 0);
  body.add(armL, armR);
  const footGeo = new THREE.SphereGeometry(0.14, 10, 8);
  const footMat = toon(look.feet, own);
  const footL = mesh(footGeo, footMat);
  const footR = mesh(footGeo, footMat);
  for (const [f, x] of [[footL, -0.17], [footR, 0.17]]) {
    f.scale.set(1, 0.55, 1.35);
    f.position.set(x, 0.07, 0.04);
    root.add(f);
  }

  // hats, hair, and gender-distinct outfits
  let headTop = 1.5;
  if (look.hat === 'chef') {
    const whiteMat = toon('#ffffff');
    const pinkMat = toon('#ff6fa3');
    const dressMat = toon('#ff85b3');
    const hairMat = toon('#7b4628');

    // Warm chestnut hair framing the face, bob in back, and twin low buns with pink ties
    for (const s of [-1, 1]) {
      const bang = mesh(new THREE.SphereGeometry(0.18, 12, 10), hairMat);
      bang.scale.set(1.15, 0.62, 0.85);
      bang.position.set(s * 0.17, 1.29, 0.23);
      const sideCurl = mesh(new THREE.SphereGeometry(0.16, 12, 10), hairMat);
      sideCurl.scale.set(0.75, 1.15, 0.9);
      sideCurl.position.set(s * 0.39, 1.04, 0.07);
      const bun = mesh(new THREE.SphereGeometry(0.14, 10, 8), hairMat);
      bun.position.set(s * 0.35, 0.92, -0.25);
      const tie = mesh(new THREE.TorusGeometry(0.065, 0.02, 6, 12), pinkMat, { cast: false });
      tie.position.set(s * 0.31, 0.94, -0.2);
      tie.rotation.y = s * 0.8;
      body.add(bang, sideCurl, bun, tie);
    }
    const backHair = mesh(new THREE.SphereGeometry(0.34, 14, 10), hairMat);
    backHair.scale.set(1.12, 0.95, 0.78);
    backHair.position.set(0, 1.06, -0.22);
    body.add(backHair);

    // Tall puffy white chef's hat with pink ribbon band and side bow
    const band = mesh(new THREE.CylinderGeometry(0.27, 0.29, 0.28, 16), whiteMat);
    band.position.y = 1.5;
    const puff = mesh(new THREE.SphereGeometry(0.36, 16, 12), whiteMat);
    puff.scale.y = 0.72;
    puff.position.y = 1.72;
    const hatRibbon = mesh(new THREE.CylinderGeometry(0.296, 0.305, 0.08, 16), pinkMat);
    hatRibbon.position.y = 1.4;
    const hatBow = new THREE.Group();
    hatBow.position.set(0.23, 1.42, 0.21);
    hatBow.rotation.y = 0.75;
    for (const s of [-1, 1]) {
      const wing = mesh(new THREE.ConeGeometry(0.075, 0.14, 6), pinkMat, { cast: false });
      wing.rotation.z = (s * Math.PI) / 2;
      wing.position.x = s * 0.075;
      hatBow.add(wing);
    }
    hatBow.add(mesh(new THREE.SphereGeometry(0.04, 8, 6), pinkMat, { cast: false }));
    body.add(band, puff, hatRibbon, hatBow);

    // Flared pink baker's dress with scalloped white hem ruffle
    const skirt = mesh(new THREE.CylinderGeometry(0.435, 0.6, 0.4, 20), dressMat);
    skirt.position.y = 0.4;
    body.add(skirt);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const frill = mesh(new THREE.SphereGeometry(0.072, 8, 6), whiteMat, { cast: false });
      frill.scale.set(1, 0.7, 1);
      frill.position.set(Math.sin(a) * 0.585, 0.21, Math.cos(a) * 0.585);
      body.add(frill);
    }

    // Crisp white baker's apron (bib, front skirt panel, pocket, waist tie, and big bow in back)
    const apronMat = toon('#ffffff', { side: THREE.DoubleSide });
    const apronBib = mesh(new THREE.CylinderGeometry(0.442, 0.442, 0.24, 12, 1, true, -0.46, 0.92), apronMat, { cast: false });
    apronBib.position.y = 0.71;
    const apronSkirt = mesh(new THREE.CylinderGeometry(0.448, 0.615, 0.35, 14, 1, true, -0.78, 1.56), apronMat, { cast: false });
    apronSkirt.position.y = 0.42;
    const pocket = mesh(new THREE.BoxGeometry(0.17, 0.12, 0.04), toon('#ffb6d2'), { cast: false });
    pocket.position.set(0, 0.42, 0.53);
    pocket.rotation.x = -0.38;
    const waistTie = mesh(new THREE.TorusGeometry(0.445, 0.038, 6, 20), pinkMat);
    waistTie.rotation.x = Math.PI / 2;
    waistTie.position.y = 0.59;
    const backBow = new THREE.Group();
    backBow.position.set(0, 0.59, -0.47);
    for (const s of [-1, 1]) {
      const wing = mesh(new THREE.ConeGeometry(0.095, 0.19, 6), whiteMat, { cast: false });
      wing.rotation.z = (s * Math.PI) / 2;
      wing.position.x = s * 0.1;
      const tail = mesh(new THREE.BoxGeometry(0.065, 0.22, 0.025), whiteMat, { cast: false });
      tail.position.set(s * 0.075, -0.13, -0.02);
      tail.rotation.z = s * 0.24;
      backBow.add(wing, tail);
    }
    backBow.add(mesh(new THREE.SphereGeometry(0.052, 8, 6), whiteMat, { cast: false }));
    body.add(apronBib, apronSkirt, pocket, waistTie, backBow);
    headTop = 2.0;
  } else if (look.hat === 'straw') {
    const hairMat = toon('#e2e6ef');
    const goldMat = noOutline(toon('#f5c842', { unique: true }));
    const ribbonMat = toon('#4d7c4d');
    const scarfMat = toon('#c0504d');

    // Silver-white adventurer's hair: swept side strands, neat back bun with wooden hairpin
    for (const s of [-1, 1]) {
      const bang = mesh(new THREE.SphereGeometry(0.15, 10, 8), hairMat);
      bang.scale.set(0.95, 0.6, 0.95);
      bang.position.set(s * 0.26, 1.24, 0.21);
      const sideLock = mesh(new THREE.SphereGeometry(0.14, 10, 8), hairMat);
      sideLock.scale.set(0.65, 1.2, 0.85);
      sideLock.position.set(s * 0.39, 1.06, 0.05);
      // Gold hoop earrings
      const hoop = mesh(new THREE.TorusGeometry(0.065, 0.017, 6, 14), goldMat, { cast: false, receive: false });
      hoop.rotation.y = Math.PI / 2;
      hoop.position.set(s * 0.44, 0.93, 0.06);
      body.add(bang, sideLock, hoop);
    }
    const backHair = mesh(new THREE.SphereGeometry(0.32, 12, 10), hairMat);
    backHair.scale.set(1.1, 0.86, 0.72);
    backHair.position.set(0, 1.09, -0.22);
    const bun = mesh(new THREE.SphereGeometry(0.19, 12, 10), hairMat);
    bun.position.set(0, 1.05, -0.47);
    const bunBand = mesh(new THREE.TorusGeometry(0.14, 0.028, 6, 14), ribbonMat, { cast: false });
    bunBand.position.set(0, 1.05, -0.38);
    const hairpin = mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.44, 6), toon('#784c28'), { cast: false });
    hairpin.position.set(0, 1.07, -0.48);
    hairpin.rotation.z = 1.15;
    body.add(backHair, bun, bunBand, hairpin);

    // Wide straw sun hat with green ribbon and a bright blooming flower tucked into the band
    const brim = mesh(new THREE.CylinderGeometry(0.72, 0.75, 0.05, 20), toon('#e9cf7d'));
    brim.position.y = 1.42;
    brim.rotation.x = 0.08;
    const crown = mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.3, 16), toon('#e9cf7d'));
    crown.position.y = 1.58;
    const ribbon = mesh(new THREE.CylinderGeometry(0.368, 0.368, 0.075, 16), ribbonMat);
    ribbon.position.y = 1.47;
    const flower = new THREE.Group();
    flower.position.set(-0.33, 1.52, 0.22);
    flower.rotation.set(0.3, -0.7, 0.2);
    const petalMat = toon('#ff6b9d');
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const p = mesh(new THREE.SphereGeometry(0.068, 8, 6), petalMat, { cast: false });
      p.scale.set(1, 1, 0.5);
      p.position.set(Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0);
      flower.add(p);
    }
    flower.add(mesh(new THREE.SphereGeometry(0.055, 8, 6), toon('#ffd23f'), { cast: false }));
    body.add(brim, crown, ribbon, flower);

    // Red scarf with draped shawl tail
    const scarf = mesh(new THREE.TorusGeometry(0.4, 0.07, 6, 18), scarfMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 0.91;
    const scarfTail = mesh(new THREE.BoxGeometry(0.14, 0.34, 0.045), scarfMat, { cast: false });
    scarfTail.position.set(-0.22, 0.72, 0.38);
    scarfTail.rotation.set(-0.08, -0.45, -0.14);
    body.add(scarf, scarfTail);

    // Long flared gardening skirt with cream hem trim and leather adventurer's belt
    const skirt = mesh(new THREE.CylinderGeometry(0.435, 0.62, 0.44, 20), toon('#3b6e52'));
    skirt.position.y = 0.39;
    const hemTrim = mesh(new THREE.CylinderGeometry(0.596, 0.626, 0.055, 20), toon('#f2e2b8'), { cast: false });
    hemTrim.position.y = 0.2;
    const belt = mesh(new THREE.CylinderGeometry(0.448, 0.452, 0.085, 20), toon('#6b4226'));
    belt.position.y = 0.6;
    const buckle = mesh(new THREE.BoxGeometry(0.14, 0.11, 0.045), toon('#d9a438'), { cast: false });
    buckle.position.set(0, 0.6, 0.455);
    const buckleIn = mesh(new THREE.BoxGeometry(0.08, 0.06, 0.052), toon('#4a2d18'), { cast: false });
    buckleIn.position.set(0, 0.6, 0.458);
    body.add(skirt, hemTrim, belt, buckle, buckleIn);
    headTop = 1.86;
  } else if (look.hat === 'goggles') {
    const rimMat = toon('#c58b2b');
    const hairMat = toon('#4a3b8f');
    const browMat = noOutline(toon('#342870', { unique: true }));

    // Brass goggles + expressive thick boyish eyebrows above them
    for (const [x, s] of [[-0.14, -1], [0.14, 1]]) {
      const rim = mesh(new THREE.TorusGeometry(0.1, 0.022, 6, 16), rimMat, { cast: false });
      rim.position.set(x, 0.03, 0.06);
      const brow = mesh(new THREE.BoxGeometry(0.13, 0.036, 0.032), browMat, { cast: false, receive: false });
      brow.position.set(x, 0.165, 0.048);
      brow.rotation.z = -s * 0.16;
      face.add(rim, brow);
    }
    const bridge = mesh(new THREE.BoxGeometry(0.08, 0.02, 0.02), rimMat, { cast: false });
    bridge.position.set(0, 0.04, 0.07);
    face.add(bridge);

    // Short spiky boyish hair + signature purple tuft + antenna with glowing yellow bulb
    const hairCap = mesh(new THREE.SphereGeometry(0.39, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.48), hairMat);
    hairCap.position.set(0, 1.04, -0.02);
    hairCap.rotation.x = -0.22;
    const tuft = mesh(new THREE.ConeGeometry(0.1, 0.3, 6), hairMat);
    tuft.position.set(0.05, 1.33, 0.02);
    tuft.rotation.z = -0.4;
    const spikeL = mesh(new THREE.ConeGeometry(0.085, 0.22, 6), hairMat);
    spikeL.position.set(-0.14, 1.33, 0.14);
    spikeL.rotation.set(0.35, 0, 0.35);
    const spikeR = mesh(new THREE.ConeGeometry(0.08, 0.2, 6), hairMat);
    spikeR.position.set(0.2, 1.29, 0.14);
    spikeR.rotation.set(0.3, 0, -0.55);
    const antenna = mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.35, 5), toon('#555'));
    antenna.position.set(-0.12, 1.36, -0.06);
    const bulb = mesh(new THREE.SphereGeometry(0.065, 8, 6), toon('#ffe34d', { emissive: '#7a5d00', emissiveIntensity: 0.6 }));
    bulb.position.set(-0.12, 1.56, -0.06);
    body.add(hairCap, tuft, spikeL, spikeR, antenna, bulb);

    // Crisp white collared dress shirt, burgundy necktie, brown suspenders, pocket protector & dark trousers
    const shirtMat = toon('#f8f9ff');
    const tieMat = toon('#b8293d');
    const strapMat = toon('#6b4423');
    const pantsMat = toon('#2c3554');
    const clipMat = noOutline(toon('#d9a438', { unique: true }));

    const shirt = mesh(new THREE.CylinderGeometry(0.432, 0.432, 0.32, 20), shirtMat);
    shirt.position.y = 0.7;
    body.add(shirt);
    for (const s of [-1, 1]) {
      const collar = mesh(new THREE.BoxGeometry(0.13, 0.09, 0.035), shirtMat, { cast: false });
      collar.position.set(s * 0.095, 0.855, 0.415);
      collar.rotation.set(0.15, s * 0.22, -s * 0.35);
      // Front & back suspenders
      const strapF = mesh(new THREE.BoxGeometry(0.055, 0.33, 0.03), strapMat, { cast: false });
      strapF.position.set(s * 0.21, 0.7, 0.39);
      strapF.rotation.y = s * 0.5;
      const strapB = mesh(new THREE.BoxGeometry(0.055, 0.33, 0.03), strapMat, { cast: false });
      strapB.position.set(s * 0.21, 0.7, -0.39);
      strapB.rotation.y = -s * 0.5;
      const clip = mesh(new THREE.BoxGeometry(0.06, 0.045, 0.04), clipMat, { cast: false, receive: false });
      clip.position.set(s * 0.21, 0.545, 0.398);
      clip.rotation.y = s * 0.5;
      body.add(collar, strapF, strapB, clip);
    }

    // Necktie + gold tie bar
    const tieKnot = mesh(new THREE.BoxGeometry(0.082, 0.072, 0.045), tieMat, { cast: false });
    tieKnot.position.set(0, 0.83, 0.445);
    const tieBlade = mesh(new THREE.BoxGeometry(0.078, 0.25, 0.032), tieMat, { cast: false });
    tieBlade.position.set(0, 0.68, 0.45);
    const tieTip = mesh(new THREE.ConeGeometry(0.055, 0.085, 4), tieMat, { cast: false });
    tieTip.rotation.set(Math.PI, Math.PI / 4, 0);
    tieTip.position.set(0, 0.515, 0.45);
    const tieClip = mesh(new THREE.BoxGeometry(0.088, 0.02, 0.042), clipMat, { cast: false, receive: false });
    tieClip.position.set(0, 0.69, 0.455);
    body.add(tieKnot, tieBlade, tieTip, tieClip);

    // Pocket protector with tiny pens on left chest
    const pocket = new THREE.Group();
    pocket.position.set(0.28, 0.7, 0.34);
    pocket.rotation.y = 0.68;
    pocket.add(mesh(new THREE.BoxGeometry(0.11, 0.11, 0.03), toon('#dce6ff'), { cast: false }));
    const pen1 = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.08, 6), toon('#e0445a'), { cast: false });
    pen1.position.set(-0.025, 0.065, 0.005);
    const pen2 = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.08, 6), toon('#2f7de1'), { cast: false });
    pen2.position.set(0.022, 0.065, 0.005);
    pocket.add(pen1, pen2);
    body.add(pocket);

    // Dark navy trousers + belt + two leg cuffs
    const trousers = mesh(new THREE.CylinderGeometry(0.44, 0.41, 0.27, 20), pantsMat);
    trousers.position.y = 0.415;
    const belt = mesh(new THREE.CylinderGeometry(0.448, 0.448, 0.06, 20), toon('#54361d'));
    belt.position.y = 0.54;
    const cuffL = mesh(new THREE.CylinderGeometry(0.165, 0.155, 0.16, 12), pantsMat);
    cuffL.position.set(-0.17, 0.22, 0.02);
    const cuffR = mesh(new THREE.CylinderGeometry(0.165, 0.155, 0.16, 12), pantsMat);
    cuffR.position.set(0.17, 0.22, 0.02);
    body.add(trousers, belt, cuffL, cuffR);
    headTop = 1.66;
  }
  // the player's hat and accessory live in their own group so the wardrobe can swap them

  // foam mallet (players always hold it; villagers pull one out to bonk back)
  const mallet = new THREE.Group();
  mallet.position.set(0.5, 0.7, 0.05);
  const handle = mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.75, 6), toon('#9b6a3f'));
  handle.position.y = 0.32;
  const head = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.38, 14), toon('#ff6fae'));
  head.rotation.z = Math.PI / 2;
  head.position.y = 0.72;
  mallet.add(handle, head);
  mallet.rotation.x = -0.35;
  mallet.visible = kind === 'player';
  body.add(mallet);

  const hand = new THREE.Group();
  hand.position.set(0, 0.82, 0.58);
  body.add(hand);

  const emote = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
  emote.scale.set(0.58, 0.58, 1);
  emote.position.y = headTop + 0.46;
  emote.visible = false;
  emote.renderOrder = 10;
  root.add(emote);

  const stars = new THREE.Group();
  stars.position.y = headTop + 0.05;
  const starMat = toon('#ffe34d', { emissive: '#7a6000', emissiveIntensity: 0.6 });
  for (let i = 0; i < 4; i++) {
    const s = mesh(new THREE.OctahedronGeometry(0.09, 0), starMat, { cast: false });
    s.position.set(Math.cos((i / 4) * Math.PI * 2) * 0.42, 0, Math.sin((i / 4) * Math.PI * 2) * 0.42);
    stars.add(s);
  }
  stars.visible = false;
  root.add(stars);

  root.scale.setScalar(look.scale);

  const rig = {
    kind,
    root,
    body,
    face,
    eyeL,
    eyeR,
    mouth,
    cheeks,
    armL,
    armR,
    footL,
    footR,
    mallet,
    hand,
    emote,
    stars,
    mats: { skin, belly: bellyMat, feet: footMat },
    dress: null,
    scale: look.scale,
    height: 1.5 * look.scale,
    headTop: headTop * look.scale,
    baseCheeks: !!look.cheeks,
    // animation state
    phase: 0,
    sq: 0,
    sqv: 0,
    emoteT: 0,
    starsT: 0,
    blinkAt: 2 + Math.random() * 3,
    blinkT: 0,
    face_: FACES.neutral,
    waveT: 0,
  };
  rig.setFace = (emotion) => setFace(rig, emotion);
  rig.showEmote = (emotion, secs = 3) => {
    const e = EMOJI[emotion];
    if (!e) return;
    emote.material.map = emojiTex(e);
    emote.material.needsUpdate = true;
    emote.visible = true;
    rig.emoteT = secs;
  };
  rig.showStars = (secs = 1.6) => {
    stars.visible = true;
    rig.starsT = secs;
  };
  setFace(rig, 'neutral');
  if (kind === 'player') setPlayerLook(rig, playerLook);
  return rig;
}

// ---------- the player's wardrobe (see look-data.js) ----------
const DRESS_CACHE = {};
const dmat = (c, o) => (DRESS_CACHE[c + JSON.stringify(o || {})] ||= toon(c, o));
const HAT_BUILDERS = {
  cap(g) {
    const cap = mesh(new THREE.SphereGeometry(0.4, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), dmat('#3d7bff'));
    cap.position.y = 1.18;
    cap.scale.y = 0.75;
    const brim = mesh(new THREE.BoxGeometry(0.42, 0.04, 0.35), dmat('#2a5bd7'));
    brim.position.set(0, 1.2, -0.42); // worn backwards
    g.add(cap, brim);
    return 1.5;
  },
  crown(g) {
    const ring = mesh(new THREE.TorusGeometry(0.3, 0.035, 6, 20), dmat('#5c9e3f'), { cast: false });
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.3;
    g.add(ring);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const petal = mesh(new THREE.SphereGeometry(0.075, 8, 6), dmat('#ffffff'), { cast: false });
      petal.scale.y = 0.55;
      petal.position.set(Math.cos(a) * 0.3, 1.34, Math.sin(a) * 0.3);
      const dot = mesh(new THREE.SphereGeometry(0.035, 6, 4), dmat('#ffcf3a'), { cast: false });
      dot.position.set(Math.cos(a) * 0.3, 1.38, Math.sin(a) * 0.3);
      g.add(petal, dot);
    }
    return 1.5;
  },
  tophat(g) {
    const brim = mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 20), dmat('#26232e'));
    brim.position.y = 1.27;
    const crown = mesh(new THREE.CylinderGeometry(0.27, 0.29, 0.52, 18), dmat('#26232e'));
    crown.position.y = 1.54;
    const band = mesh(new THREE.CylinderGeometry(0.295, 0.295, 0.08, 18), dmat('#d63b4a'));
    band.position.y = 1.34;
    g.add(brim, crown, band);
    return 1.95;
  },
  beanie(g) {
    const cap = mesh(new THREE.SphereGeometry(0.41, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), dmat('#ff8a3d'));
    cap.position.y = 1.15;
    cap.scale.y = 0.82;
    const cuff = mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 18), dmat('#2fb5a5'));
    cuff.position.y = 1.18;
    const stripe = mesh(new THREE.CylinderGeometry(0.37, 0.39, 0.07, 18), dmat('#2fb5a5'));
    stripe.position.y = 1.32;
    const pom = mesh(new THREE.SphereGeometry(0.11, 10, 8), dmat('#ffffff'));
    pom.position.y = 1.52;
    g.add(cap, cuff, stripe, pom);
    return 1.7;
  },
  party(g) {
    const cone = mesh(new THREE.ConeGeometry(0.2, 0.5, 14), dmat('#7b5cff'));
    cone.position.set(0.06, 1.47, 0);
    cone.rotation.z = -0.15;
    const pom = mesh(new THREE.SphereGeometry(0.07, 8, 6), dmat('#ffd23f'));
    pom.position.set(0.1, 1.73, 0);
    g.add(cone, pom);
    for (let i = 0; i < 5; i++) {
      const dot = mesh(new THREE.SphereGeometry(0.035, 6, 4), dmat(i % 2 ? '#ffd23f' : '#ff6fae'), { cast: false });
      const a = i * 1.3;
      const h = 1.32 + (i % 3) * 0.1;
      const r = 0.17 - (h - 1.25) * 0.32;
      dot.position.set(0.06 + Math.cos(a) * r - (h - 1.47) * 0.15, h, Math.sin(a) * r);
      g.add(dot);
    }
    return 1.95;
  },
  viking(g) {
    const dome = mesh(new THREE.SphereGeometry(0.42, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), dmat('#a9b4c2'));
    dome.position.y = 1.12;
    dome.scale.y = 0.8;
    const band = mesh(new THREE.CylinderGeometry(0.43, 0.43, 0.08, 18), dmat('#c58b2b'));
    band.position.y = 1.14;
    g.add(dome, band);
    for (const s of [-1, 1]) {
      const horn = mesh(new THREE.ConeGeometry(0.07, 0.36, 8), dmat('#fff4dc'));
      horn.position.set(s * 0.44, 1.38, 0);
      horn.rotation.z = -s * 0.75;
      g.add(horn);
    }
    return 1.7;
  },
  none() {
    return 1.5;
  },
};
const EXTRA_BUILDERS = {
  none() {},
  bowtie(g) {
    for (const s of [-1, 1]) {
      const wing = mesh(new THREE.ConeGeometry(0.08, 0.16, 4), dmat('#d63b4a'), { cast: false });
      wing.rotation.z = (s * Math.PI) / 2;
      wing.position.set(s * 0.085, 0.88, 0.38);
      g.add(wing);
    }
    const knot = mesh(new THREE.SphereGeometry(0.04, 6, 4), dmat('#a82634'), { cast: false });
    knot.position.set(0, 0.88, 0.4);
    g.add(knot);
  },
  scarf(g) {
    const ring = mesh(new THREE.TorusGeometry(0.4, 0.075, 6, 18), dmat('#3d7bff'));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.9;
    const tail = mesh(new THREE.BoxGeometry(0.14, 0.4, 0.05), dmat('#ffd23f'));
    tail.position.set(0.22, 0.68, 0.36);
    tail.rotation.z = 0.15;
    g.add(ring, tail);
  },
  shades(g, face) {
    const lens = dmat('#1b1b2f');
    for (const x of [-0.14, 0.14]) {
      const l = mesh(new THREE.BoxGeometry(0.17, 0.09, 0.03), lens, { cast: false });
      l.position.set(x, 0.035, 0.08);
      face.add(l);
      g.userData.faceParts.push(l);
    }
    const bridge = mesh(new THREE.BoxGeometry(0.1, 0.025, 0.02), lens, { cast: false });
    bridge.position.set(0, 0.05, 0.08);
    face.add(bridge);
    g.userData.faceParts.push(bridge);
  },
  cape(g) {
    const cape = mesh(new THREE.CylinderGeometry(0.44, 0.58, 0.85, 16, 1, true, Math.PI * 0.62, Math.PI * 0.76), dmat('#8a3ffc', { side: THREE.DoubleSide }));
    cape.position.y = 0.55;
    const clasp = mesh(new THREE.SphereGeometry(0.05, 6, 4), dmat('#ffd23f'), { cast: false });
    clasp.position.set(0, 0.93, 0.4);
    g.add(cape, clasp);
  },
  mustache(g, face) {
    for (const s of [-1, 1]) {
      const m = mesh(new THREE.TorusGeometry(0.06, 0.022, 6, 10, Math.PI * 1.2), dmat('#4a2f22'), { cast: false });
      m.position.set(s * 0.06, -0.06, 0.06);
      m.rotation.z = s > 0 ? -0.3 : Math.PI + 0.3;
      face.add(m);
      g.userData.faceParts.push(m);
    }
  },
};

export function setPlayerLook(rig, lookIn) {
  const look = cleanLook(lookIn);
  const c = COLORS[look.color];
  rig.mats.skin.color.set(c.body);
  rig.mats.belly.color.set(c.belly);
  rig.mats.feet.color.set(c.feet);
  if (rig.dress) {
    for (const p of rig.dress.userData.faceParts) p.parent?.remove(p);
    rig.body.remove(rig.dress);
  }
  const g = new THREE.Group();
  g.userData.faceParts = [];
  const top = HAT_BUILDERS[look.hat](g);
  EXTRA_BUILDERS[look.extra](g, rig.face);
  rig.body.add(g);
  rig.dress = g;
  rig.look = look;
  rig.headTop = top * rig.scale;
  rig.emote.position.y = top + 0.45;
  rig.stars.position.y = top + 0.05;
}

function setFace(rig, emotion) {
  const f = FACES[emotion] || FACES.neutral;
  rig.face_ = f;
  rig.mouth.rotation.z = (f.mouth === 'frown' ? 0 : Math.PI) + (f.mtilt || 0);
  rig.mouth.scale.set(f.ms || 1, f.mouth === 'flat' ? 0.15 : f.ms || 1, 1);
  rig.mouth.position.y = f.mouth === 'frown' ? -0.16 : -0.12;
  rig.eyeL.rotation.z = f.tilt || 0;
  rig.eyeR.rotation.z = -(f.tilt || 0);
  for (const c of rig.cheeks) c.visible = rig.baseCheeks || !!f.cheeks;
}

// Shared per-frame animation: walk cycle, squash and stretch, blinking, emotes, dizzy stars.
export function animateRig(rig, dt, t, move, onGround) {
  move = Math.min(1, move);
  rig.phase += dt * (6 + move * 8) * (move > 0.05 ? 1 : 0);
  const s = Math.sin(rig.phase);
  const bob = onGround ? Math.abs(s) * 0.09 * move : 0;
  rig.body.position.y = bob;
  rig.body.rotation.z = s * 0.07 * move;
  const stride = onGround ? 0.2 * move : 0;
  rig.footL.position.z = 0.04 + s * stride;
  rig.footR.position.z = 0.04 - s * stride;
  rig.footL.position.y = 0.07 + Math.max(0, s) * stride * 0.6;
  rig.footR.position.y = 0.07 + Math.max(0, -s) * stride * 0.6;
  rig.armL.position.z = -s * 0.14 * move;
  rig.armR.position.z = s * 0.14 * move;
  rig.armL.position.y = 0.68;
  if (rig.waveT > 0) {
    rig.waveT -= dt;
    rig.armR.position.set(0.5, 1.15 + Math.sin(t * 18) * 0.06, 0.1 + Math.sin(t * 18) * 0.08);
  } else rig.armR.position.set(0.47, 0.68, rig.armR.position.z);
  if (!onGround) {
    rig.armL.position.y = 0.9;
    rig.armR.position.y = 0.9;
  }

  // squash & stretch spring (sq > 0 = squashed)
  rig.sqv += (-90 * rig.sq - 9 * rig.sqv) * dt;
  rig.sq += rig.sqv * dt;
  const breathe = move < 0.05 ? Math.sin(t * 2.4) * 0.015 : 0;
  const sy = 1 - rig.sq + breathe;
  const sxz = 1 + rig.sq * 0.5;
  rig.body.scale.set(sxz, sy, sxz);

  // blink on top of the current expression
  rig.blinkAt -= dt;
  if (rig.blinkAt < 0) {
    rig.blinkT = 0.12;
    rig.blinkAt = 2.5 + Math.random() * 3.5;
  }
  rig.blinkT = Math.max(0, rig.blinkT - dt);
  const f = rig.face_;
  const blink = rig.blinkT > 0 ? 0.1 : 1;
  rig.eyeL.scale.set(f.eye[0], f.eye[1] * blink, 1);
  const er = f.eyeR || f.eye;
  rig.eyeR.scale.set(er[0], er[1] * blink, 1);

  if (rig.emoteT > 0) {
    rig.emoteT -= dt;
    const pop = Math.min(1, (3 - rig.emoteT) * 6);
    const k = rig.emoteT < 0.4 ? rig.emoteT / 0.4 : 1;
    rig.emote.scale.setScalar(0.58 * Math.min(pop, 1) * (0.6 + 0.4 * k) + Math.sin(t * 6) * 0.02);
    rig.emote.material.opacity = k;
    if (rig.emoteT <= 0) rig.emote.visible = false;
  }
  if (rig.starsT > 0) {
    rig.starsT -= dt;
    rig.stars.rotation.y += dt * 7;
    if (rig.starsT <= 0) rig.stars.visible = false;
  }
}
