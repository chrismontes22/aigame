// The look of the meadow: sky, sea, island ground, wind-blown grass, trees, cottages, decorations
// and ambient life. Everything is procedural (no textures or models to download) and built once.
import * as THREE from 'three';
import { toon, noOutline, mesh, gradientMap } from './toon.js';

export const PALETTE = {
  skyTop: '#3b8ddf',
  skyMid: '#8fcdf6',
  horizon: '#e6f3fa',
  grassA: '#79c75a',
  grassB: '#a3dc6e',
  grassDark: '#62b14c',
  path: '#ecd5a2',
  pathEdge: '#d2b47e',
  plaza: '#efe3c8',
  plazaEdge: '#cdb991',
  sand: '#f2dda3',
};
export const SUN_OFFSET = new THREE.Vector3(18, 32, 14);
// Handles for the endings' sunset / storm (uniform and colour changes only: no new lights, no shader recompiles)
export const MOOD_REFS = { sky: null, glass: null, lamps: [] };
// Uniforms shared by every animated shader; world.update() refreshes them each frame.
export const SHARED = { uTime: { value: 0 }, uFocus: { value: new THREE.Vector3(0, -50, 0) } };
const FOCUS = new THREE.Vector3();
export function setFocus(v) {
  if (v) FOCUS.copy(v);
}
let VIEWER = null; // the camera, so decorations right in front of the lens can step aside
export function setViewer(cam) {
  VIEWER = cam;
}
// "Camera-shy" props: hidden while the camera is within r metres of any of their sample points,
// so lamp posts, bunting and roofs never fill the screen when the camera swings through them.
const SHY = [];
export function camShy(objs, pts, r) {
  SHY.push({ objs, pts, r2: r * r });
}
function updateShy() {
  if (!VIEWER) return;
  for (const g of SHY) {
    const show = g.pts.every((p) => VIEWER.position.distanceToSquared(p) > g.r2);
    for (const o of g.objs) o.visible = show;
  }
}

// ---------- deterministic helpers: the meadow looks the same on every visit ----------
let seed = 20261215;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const rr = (a, b) => a + rnd() * (b - a);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
const hash3 = (x, y, z) => hash(x * 1.7 + y * 31.3, z * 2.9 - y * 7.1);
function vnoise(x, z) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi);
  const b = hash(xi + 1, zi);
  const c = hash(xi, zi + 1);
  const d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, z) => vnoise(x, z) * 0.65 + vnoise(x * 2.3 + 17.3, z * 2.3 - 9.1) * 0.35;
const C = (hex) => new THREE.Color(hex);

// ---------- dirt paths between the places that matter ----------
const PATHS = [
  [[0, 0], [-5, -1.6], [-9.5, -2.9], [-13.2, -3.1], [-17.2, -3.0], [-20.2, -3.0]], // plaza → bakery → Biscuit's cottage
  [[0, 0], [5, -1.3], [9.2, -3.3], [11.6, -4.0]], // plaza → garden gate
  [[0, 0], [0.9, 5], [0.1, 9], [0.4, 12.6], [-0.6, 17.6], [-1.5, 20.0]], // plaza → workshop → Quill's shed
  [[0, 0], [-3.4, 4], [-6.4, 7.4], [-8.9, 10.1]], // plaza → pond
  [[9.2, -3.3], [10.4, -0.4], [15, 0.0], [19.2, -0.3], [20.9, -4.0]], // around the garden → Mags's cottage
];
function pathField(x, z) {
  let best = 1e9;
  for (const p of PATHS) {
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, az] = p[i];
      const [bx, bz] = p[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
    }
  }
  return best - (0.8 + (fbm(x * 0.35, z * 0.35) - 0.5) * 0.5); // < 0 means on the path
}

// ---------- shaders ----------
function skyMaterial() {
  return noOutline(
    new THREE.ShaderMaterial({
      uniforms: { uTop: { value: C(PALETTE.skyTop) }, uMid: { value: C(PALETTE.skyMid) }, uHorizon: { value: C(PALETTE.horizon) }, uSunDir: { value: SUN_OFFSET.clone().normalize() } },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop, uMid, uHorizon, uSunDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.22, d.y));
          col = mix(col, uTop, smoothstep(0.22, 0.85, d.y));
          float s = max(dot(d, uSunDir), 0.0);
          col += vec3(1.0, 0.9, 0.7) * pow(s, 16.0) * 0.25;
          col = mix(col, vec3(1.0, 0.98, 0.9), smoothstep(0.9975, 0.998, s));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }),
  );
}

// Stylized water: shallow-to-deep colour, a wobbling foam line at the shore, ripples and glints.
// Used for both the sea around the island (inside: false) and the pond (inside: true).
export function waterMaterial({ center = [0, 0], radius, inside = false, far = 40, shallow = '#62d5e4', deep = '#2f86d6', foam = '#f4fbff' }) {
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uShallow: { value: C(shallow) },
      uDeep: { value: C(deep) },
      uFoam: { value: C(foam) },
      uCenter: { value: new THREE.Vector2(center[0], center[1]) },
      uRadius: { value: radius },
      uSign: { value: inside ? -1 : 1 },
      uFar: { value: far },
    },
  ]);
  uniforms.uTime = SHARED.uTime;
  return noOutline(
    new THREE.ShaderMaterial({
      uniforms,
      fog: true,
      vertexShader: /* glsl */ `
        #include <common>
        #include <fog_pars_vertex>
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <fog_pars_fragment>
        uniform float uTime, uRadius, uSign, uFar;
        uniform vec3 uShallow, uDeep, uFoam;
        uniform vec2 uCenter;
        varying vec3 vWorld;
        void main() {
          vec2 p = vWorld.xz - uCenter;
          float d = length(p);
          float a = atan(p.y, p.x);
          float shore = (d - uRadius) * uSign;
          float depth = smoothstep(0.0, uFar, shore);
          vec3 col = mix(uShallow, uDeep, depth);
          col = mix(col, uDeep * 0.92, step(0.6, depth) * 0.35);
          float wob = sin(a * 7.0 + uTime * 0.8) * 0.12 + sin(a * 13.0 - uTime * 1.1) * 0.07;
          float edge = 1.0 - step(0.3 + wob + 0.1 * sin(uTime * 1.6), shore);
          float ring = sin(shore * 2.4 - uTime * 1.8 + sin(a * 5.0) * 0.8);
          float ripple = step(0.93, ring) * (1.0 - smoothstep(0.5, uFar * 0.4, shore));
          float g = sin(vWorld.x * 1.7 + uTime * 0.9) * sin(vWorld.z * 1.3 - uTime * 0.7) * sin((vWorld.x + vWorld.z) * 0.6 + uTime * 0.5);
          float glint = step(0.8, g) * (1.0 - depth * 0.7);
          col = mix(col, uFoam, max(edge, ripple * 0.6));
          col += glint * 0.2;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    }),
  );
}

// Grass, flowers and leaves sway in the wind and bend away from the player.
function swayMaterial(opts, strength = 1) {
  const m = new THREE.MeshToonMaterial({ gradientMap: gradientMap(), ...opts });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = SHARED.uTime;
    sh.uniforms.uFocus = SHARED.uFocus;
    sh.uniforms.uSway = { value: strength };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec3 uFocus;\nuniform float uSway;').replace(
      '#include <project_vertex>',
      /* glsl */ `
        vec4 wpos = vec4(transformed, 1.0);
        vec3 basePos = vec3(0.0);
        #ifdef USE_INSTANCING
          wpos = instanceMatrix * wpos;
          basePos = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #else
          basePos = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #endif
        wpos = modelMatrix * wpos;
        float hgt = max(position.y, 0.0);
        float gust = sin(uTime * 1.3 + basePos.x * 0.21 + basePos.z * 0.17);
        float sway = sin(uTime * 2.3 + basePos.x * 0.7 + basePos.z * 0.5) * 0.35 + gust * 0.65;
        wpos.x += sway * 0.14 * hgt * uSway;
        wpos.z += sway * 0.07 * hgt * uSway;
        vec2 away = basePos.xz - uFocus.xz;
        float dd = length(away);
        float push = (1.0 - smoothstep(0.25, 1.2, dd)) * hgt * (1.0 - smoothstep(0.4, 1.2, uFocus.y));
        wpos.xz += (away / max(dd, 0.001)) * push * 0.6;
        wpos.y -= push * 0.4;
        vec4 mvPosition = viewMatrix * wpos;
        gl_Position = projectionMatrix * mvPosition;`,
    );
  };
  m.customProgramCacheKey = () => 'sway';
  return noOutline(m);
}

// A lumpy sphere with a vertical colour gradient baked in (tree canopies, bushes, ivy).
function blobGeo(r, [lo, mid, hi], lump = 0.22) {
  const geo = new THREE.SphereGeometry(r, 12, 9);
  const p = geo.attributes.position;
  const col = [];
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k = 1 + (hash3(x * 3, y * 3, z * 3) - 0.5) * lump;
    p.setXYZ(i, x * k, y * k, z * k);
    const t = (y / r + 1) / 2;
    c.copy(lo).lerp(mid, smooth(0.05, 0.55, t)).lerp(hi, smooth(0.62, 1, t));
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}
function gradientGeo(geo, [lo, hi]) {
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox;
  const p = geo.attributes.position;
  const col = [];
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    c.copy(lo).lerp(hi, smooth(0, 1, (p.getY(i) - min.y) / (max.y - min.y)));
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}
const LEAVES = {
  green: [C('#3d8c45'), C('#5bb453'), C('#a3dd70')],
  deep: [C('#2f7a48'), C('#469e55'), C('#86cd6a')],
  lime: [C('#5b9c38'), C('#86c449'), C('#cbe983')],
  blossom: [C('#e07aa1'), C('#ffb0cb'), C('#ffe3ee')],
  pine: [C('#24654a'), C('#5bab6c')],
};

// =====================================================================================
// Sky, sea, island, distant islands, clouds
// =====================================================================================
export function buildBase(scene, animators) {
  animators.push(updateShy);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), skyMaterial());
  MOOD_REFS.sky = sky.material;
  sky.renderOrder = -1;
  scene.add(sky);

  const R = 34;
  const sea = new THREE.Mesh(new THREE.CircleGeometry(620, 72), waterMaterial({ radius: 36.4, far: 45 }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -1.35;
  scene.add(sea);
  animators.push((dt, t) => (sea.position.y = -1.35 + Math.sin(t * 0.8) * 0.06));

  // the island: painted ground disc, grassy lip, layered cliff, sandy beach
  const geo = new THREE.PlaneGeometry(2 * R + 2, 2 * R + 2, 150, 150);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const P = Object.fromEntries(Object.entries(PALETTE).map(([k, v]) => [k, C(v)]));
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const dirt = C('#8b5a3c');
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let z = pos.getZ(i);
    const d0 = Math.hypot(x, z);
    if (d0 > R) {
      x *= R / d0;
      z *= R / d0;
      pos.setX(i, x);
      pos.setZ(i, z);
    }
    const r = Math.hypot(x, z);
    c.copy(P.grassA).lerp(P.grassB, smooth(0.3, 0.75, fbm(x * 0.09, z * 0.09)));
    const n2 = fbm(x * 0.25 + 40, z * 0.25);
    if (n2 > 0.6) c.lerp(P.grassDark, Math.min(1, (n2 - 0.6) * 5) * 0.7);
    c.lerp(P.grassDark, smooth(29, 34, r) * 0.45);
    const pd = pathField(x, z);
    if (pd < 0.5) c.lerp(P.grassDark, smooth(0.5, 0, pd) * 0.6);
    if (pd < 0) c.copy(pd < -0.22 ? P.path : P.pathEdge);
    const dp = Math.hypot(x + 12, z - 13); // pond
    if (dp < 5.2) c.copy(dp < 4.7 ? P.sand : P.pathEdge);
    if (r < 5.3) {
      c.copy(r < 4.8 ? P.plaza : P.plazaEdge);
      if (r < 4.8 && fbm(x * 1.4, z * 1.4) > 0.62) c.lerp(P.plazaEdge, 0.45);
    }
    if (x > 11.7 && x < 18.4 && z > -6.6 && z < -1.4) c.copy(dirt); // garden bed
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const ground = new THREE.Mesh(geo, noOutline(toon('#ffffff', { vertexColors: true, rim: 0 })));
  ground.receiveShadow = true;
  scene.add(ground);

  const lip = mesh(new THREE.CylinderGeometry(R + 0.2, R + 0.25, 0.5, 120, 1, true), noOutline(toon('#5fa848', { rim: 0 })), { cast: false });
  lip.position.y = -0.24;
  const cliff = mesh(new THREE.CylinderGeometry(R, R + 1.6, 2.2, 120, 1, true), toon('#c99862', { rim: 0 }), { cast: false });
  cliff.position.y = -1.3;
  const strata = mesh(new THREE.CylinderGeometry(R + 0.62, R + 0.9, 0.3, 120, 1, true), noOutline(toon('#a9774a', { rim: 0 })), { cast: false });
  strata.position.y = -1.0;
  const sand = mesh(new THREE.CylinderGeometry(R + 1.6, R + 6, 0.8, 120), noOutline(toon(PALETTE.sand, { rim: 0 })), { cast: false });
  sand.position.y = -1.6;
  scene.add(lip, cliff, strata, sand);

  // far-away islands give the horizon some depth
  const hillMat = toon('#74c058', { rim: 0 });
  const pineMat = toon('#3f8a5a', { rim: 0 });
  const beachMat = toon(PALETTE.sand, { rim: 0 });
  for (const [ang, dist, s] of [[0.35, 190, 1.0], [1.3, 240, 1.5], [2.45, 175, 0.8], [3.5, 255, 1.7], [4.5, 205, 1.1], [5.5, 165, 0.75]]) {
    const g = new THREE.Group();
    const hill = mesh(new THREE.SphereGeometry(18, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), hillMat, { cast: false, receive: false });
    hill.scale.set(1, rr(0.45, 0.7), 1);
    const beach = mesh(new THREE.CylinderGeometry(19.5, 22, 1.4, 24), beachMat, { cast: false, receive: false });
    beach.position.y = -0.5;
    g.add(hill, beach);
    for (let i = 0; i < 7; i++) {
      const a = rr(0, Math.PI * 2);
      const rad = rr(2, 13);
      const t = mesh(new THREE.ConeGeometry(rr(1.6, 2.4), rr(5, 8), 6), pineMat, { cast: false, receive: false });
      t.position.set(Math.cos(a) * rad, Math.sqrt(Math.max(0, 1 - (rad / 18) ** 2)) * 18 * hill.scale.y + 2, Math.sin(a) * rad);
      g.add(t);
    }
    g.position.set(Math.cos(ang) * dist, -1.4, Math.sin(ang) * dist);
    g.scale.setScalar(s);
    scene.add(g);
  }

  // puffy clouds with soft blue outlines, slowly circling
  const cloudMat = toon('#ffffff', { rim: 0, unique: true });
  cloudMat.userData.outlineParameters = { thickness: 0.003, color: [0.7, 0.79, 0.94], alpha: 1 };
  const clouds = new THREE.Group();
  for (let i = 0; i < 16; i++) {
    const g = new THREE.Group();
    const n = 4 + Math.floor(rnd() * 3);
    for (let j = 0; j < n; j++) {
      const r = rr(3, 6);
      const s = mesh(new THREE.SphereGeometry(r, 14, 10), cloudMat, { cast: false, receive: false });
      s.position.set((j - n / 2) * 3.6 + rr(-1, 1), rr(0, 1.6) + (j % 2) * 1.2, rr(-2, 2));
      g.add(s);
    }
    g.scale.set(1, 0.62, 1);
    const a = rr(0, Math.PI * 2);
    const d = rr(120, 230);
    g.position.set(Math.cos(a) * d, rr(16, 48), Math.sin(a) * d);
    g.lookAt(0, g.position.y, 0);
    clouds.add(g);
  }
  scene.add(clouds);
  animators.push((dt) => (clouds.rotation.y += dt * 0.006));
}

// =====================================================================================
// Cottages, trees, plaza decorations, bushes, grass, flowers, butterflies, pollen
// =====================================================================================
export function buildScenery(scene, { addCyl, addBox, colliders, animators, avoid, pond }) {
  const blocked = [...avoid];
  const clear = (x, z, pad) => blocked.every((s) => Math.hypot(s.x - x, s.z - z) > (s.r || 3) + pad) && pathField(x, z) > pad * 0.6 && Math.hypot(x, z) > 6.5;

  // ---------- cottages (one per villager) ----------
  const COTTAGES = [
    { x: -22.4, z: -3.0, rot: Math.PI / 2, w: 4.4, d: 3.6, h: 2.3, roofH: 1.7, wall: '#fff2dd', base: '#d9a77a', roof: '#ef7f9f', trim: '#c2185b', door: '#c0704a', chimney: '#c97b5a', smoke: true, boxes: '#ff8fab' },
    { x: 23.2, z: -4.2, rot: -Math.PI / 2, w: 4.4, d: 3.6, h: 2.2, roofH: 1.6, wall: '#ddd6c8', base: '#9b9488', roof: '#5f9e5a', trim: '#2e5d2a', door: '#6b4a2f', chimney: '#9b9488', ivy: true, boxes: '#ffd166' },
    { x: -1.6, z: 22.4, rot: Math.PI, w: 4.6, d: 3.6, h: 2.5, roofH: 1.5, wall: '#c9d2ff', base: '#7c86c4', roof: '#545a8c', trim: '#f4c542', door: '#7c5a3a', gear: true },
  ];
  const glass = toon('#ffe9a6', { emissive: '#ffcf5a', emissiveIntensity: 0.3 });
  MOOD_REFS.glass = glass;
  for (const o of COTTAGES) {
    const g = new THREE.Group();
    g.position.set(o.x, 0, o.z);
    g.rotation.y = o.rot;
    const { w, d, h, roofH } = o;
    const walls = mesh(new THREE.BoxGeometry(w, h, d), toon(o.wall));
    walls.position.y = h / 2;
    const base = mesh(new THREE.BoxGeometry(w + 0.16, 0.4, d + 0.16), toon(o.base));
    base.position.y = 0.2;
    const ov = 0.35;
    const shape = new THREE.Shape([new THREE.Vector2(-(d / 2 + ov), 0), new THREE.Vector2(d / 2 + ov, 0), new THREE.Vector2(0, roofH)]);
    const rg = new THREE.ExtrudeGeometry(shape, { depth: w + ov * 2, bevelEnabled: false });
    rg.translate(0, 0, -(w / 2 + ov));
    rg.rotateY(Math.PI / 2);
    const roof = mesh(rg, toon(o.roof));
    roof.position.y = h - 0.02;
    g.add(walls, base, roof);
    // door with a knob and a step
    const door = mesh(new THREE.BoxGeometry(0.9, 1.45, 0.1), toon(o.door));
    door.position.set(0, 0.4 + 0.72, d / 2 + 0.04);
    const knob = mesh(new THREE.SphereGeometry(0.06, 8, 6), toon('#f4c542'), { cast: false });
    knob.position.set(0.28, 1.1, d / 2 + 0.12);
    const step = mesh(new THREE.BoxGeometry(1.3, 0.16, 0.5), toon(o.base), { cast: false });
    step.position.set(0, 0.08, d / 2 + 0.3);
    g.add(door, knob, step);
    const trimMat = toon(o.trim);
    const windowAt = (x, y, z, ry) => {
      const wg = new THREE.Group();
      const frame = mesh(new THREE.BoxGeometry(0.78, 0.78, 0.08), trimMat, { cast: false });
      const pane = mesh(new THREE.BoxGeometry(0.6, 0.6, 0.1), glass, { cast: false });
      const barV = mesh(new THREE.BoxGeometry(0.06, 0.6, 0.12), trimMat, { cast: false });
      const barH = mesh(new THREE.BoxGeometry(0.6, 0.06, 0.12), trimMat, { cast: false });
      wg.add(frame, pane, barV, barH);
      wg.position.set(x, y, z);
      wg.rotation.y = ry;
      g.add(wg);
    };
    for (const sx of [-1, 1]) {
      windowAt(sx * (w / 2 - 0.85), 1.45, d / 2 + 0.03, 0);
      windowAt(sx * (w / 2 + 0.03), 1.45, 0, (sx * Math.PI) / 2);
      if (o.boxes) {
        const box = mesh(new THREE.BoxGeometry(0.85, 0.2, 0.26), toon('#8a5a35'), { cast: false });
        box.position.set(sx * (w / 2 - 0.85), 0.98, d / 2 + 0.16);
        g.add(box);
        for (let k = -1; k <= 1; k++) {
          const f = mesh(new THREE.SphereGeometry(0.09, 8, 6), toon(o.boxes), { cast: false });
          f.position.set(sx * (w / 2 - 0.85) + k * 0.25, 1.13, d / 2 + 0.17);
          g.add(f);
        }
      }
    }
    windowAt(0, 1.45, -d / 2 - 0.03, Math.PI);
    if (o.chimney) {
      const zc = -d * 0.18;
      const yRoof = h + roofH * (1 - Math.abs(zc) / (d / 2 + ov));
      const top = h + roofH + 0.5;
      const ch = mesh(new THREE.BoxGeometry(0.55, top - yRoof + 0.4, 0.55), toon(o.chimney));
      ch.position.set(w * 0.27, (top + yRoof - 0.4) / 2, zc);
      const cap = mesh(new THREE.BoxGeometry(0.68, 0.14, 0.68), toon('#6b4a3a'));
      cap.position.set(w * 0.27, top, zc);
      g.add(ch, cap);
      if (o.smoke) {
        const puffs = [];
        for (let i = 0; i < 6; i++) {
          const m = toon('#ffffff', { unique: true, transparent: true, rim: 0 });
          const p = mesh(new THREE.SphereGeometry(0.28, 10, 8), noOutline(m), { cast: false, receive: false });
          g.add(p);
          puffs.push(p);
        }
        const origin = new THREE.Vector3(w * 0.27, top + 0.15, zc);
        animators.push((dt, t) => {
          puffs.forEach((p, i) => {
            const k = (t * 0.28 + i / puffs.length) % 1;
            p.position.set(origin.x + Math.sin(k * 4 + i) * 0.25, origin.y + k * 2.6, origin.z + k * 0.8);
            p.scale.setScalar(0.5 + k * 1.6);
            p.material.opacity = 0.75 * (1 - k) * Math.min(1, k * 6);
          });
        });
      }
    }
    if (o.ivy) {
      for (const [x, y, z, r] of [[-w / 2 + 0.1, 0.5, d / 2 + 0.1, 0.55], [-w / 2 + 0.05, 1.3, d / 2 + 0.05, 0.4], [w / 2 - 0.1, 0.45, d / 2 + 0.1, 0.5], [w / 2 + 0.1, 0.5, -d / 2 + 0.3, 0.5]]) {
        const b = mesh(blobGeo(r, LEAVES.deep), toon('#ffffff', { vertexColors: true }));
        b.position.set(x, y, z);
        g.add(b);
      }
    }
    if (o.gear) {
      const gear = new THREE.Group();
      const brass = toon('#e0b64a', { emissive: '#4a3505', emissiveIntensity: 0.35 });
      const ring = mesh(new THREE.TorusGeometry(0.42, 0.12, 8, 20), brass);
      gear.add(ring);
      for (let i = 0; i < 10; i++) {
        const tooth = mesh(new THREE.BoxGeometry(0.16, 0.18, 0.16), brass);
        const a = (i / 10) * Math.PI * 2;
        tooth.position.set(Math.cos(a) * 0.58, Math.sin(a) * 0.58, 0);
        tooth.rotation.z = a;
        gear.add(tooth);
      }
      gear.position.set(-w * 0.18, h + roofH + 0.45, 0);
      g.add(gear);
      animators.push((dt) => (gear.rotation.z += dt * 0.8));
      const pole = mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 6), toon('#555a6e'));
      pole.position.set(w * 0.3, h + roofH * 0.5 + 0.55, 0);
      const bulb = mesh(new THREE.SphereGeometry(0.1, 10, 8), toon('#ff6b6b', { emissive: '#ff2a2a', emissiveIntensity: 0.6, unique: true }), { cast: false });
      bulb.position.set(w * 0.3, h + roofH * 0.5 + 1.15, 0);
      g.add(pole, bulb);
      animators.push((dt, t) => (bulb.material.emissiveIntensity = Math.sin(t * 3) > 0.3 ? 0.9 : 0.1));
    }
    scene.add(g);
    const side = Math.abs(Math.sin(o.rot)) > 0.5;
    addBox(o.x, o.z, (side ? d : w) / 2 + 0.1, (side ? w : d) / 2 + 0.1, h + roofH, false);
    blocked.push({ x: o.x, z: o.z, r: 4.2 });
  }

  // ---------- plaza: lamp posts, bunting to the well, a ring of stones ----------
  {
    const wood = toon('#6b4a2f');
    const capMat = toon('#3b2f2a');
    const flagCols = ['#ff6b6b', '#ffd93d', '#6bcb77', '#4d96ff', '#ff8fab', '#c77dff'].map((c) => noOutline(toon(c, { side: THREE.DoubleSide, rim: 0, unique: true })));
    const flagGeo = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-0.13, 0), new THREE.Vector2(0.13, 0), new THREE.Vector2(0, -0.3)]));
    const stringMat = noOutline(toon('#5b4636', { rim: 0 }));
    const apex = new THREE.Vector3(0, 3.25, 0);
    const flags = [];

    for (const deg of [45, 160, 225, 315]) {
      const a = (deg * Math.PI) / 180;
      const x = Math.cos(a) * 5.7;
      const z = Math.sin(a) * 5.7;
      const post = mesh(new THREE.CylinderGeometry(0.07, 0.1, 3.1, 8), wood);
      post.position.set(x, 1.55, z);
      const lm = toon('#ffe08a', { emissive: '#ffbf3a', emissiveIntensity: 0.7, unique: true }); // one each, so they can go out one by one
      MOOD_REFS.lamps.push(lm);
      const lamp = mesh(new THREE.SphereGeometry(0.17, 12, 10), lm, { cast: false });
      lamp.position.set(x, 3.2, z);
      const cap = mesh(new THREE.ConeGeometry(0.22, 0.18, 8), capMat);
      cap.position.set(x, 3.42, z);
      scene.add(post, lamp, cap);
      addCyl(x, z, 0.14, 3.1, false);
      camShy([post, lamp, cap], [0.5, 1.5, 2.5, 3.2].map((y) => new THREE.Vector3(x, y, z)), 3.6);
      const from = new THREE.Vector3(x, 3.05, z);
      const mid = from.clone().lerp(apex, 0.5);
      mid.y -= 0.45;
      const curve = new THREE.QuadraticBezierCurve3(from, mid, apex);
      const str = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.012, 4), stringMat);
      scene.add(str);
      const group = [str];
      camShy(group, curve.getPoints(10), 4.5);
      for (let i = 1; i < 9; i++) {
        const p = curve.getPoint(i / 9);
        const f = new THREE.Mesh(flagGeo, flagCols[(i + deg) % flagCols.length]);
        f.position.copy(p);
        f.lookAt(p.x + Math.cos(a + Math.PI / 2), p.y, p.z + Math.sin(a + Math.PI / 2));
        scene.add(f);
        flags.push({ f, ph: i * 0.7 + deg });
        group.push(f);
      }
    }
    animators.push((dt, t) => {
      for (const { f, ph } of flags) f.rotation.x = Math.sin(t * 2.5 + ph) * 0.18;
    });
    const stoneMat = toon('#d9cfbb');
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2;
      const x = Math.cos(a) * 5.15;
      const z = Math.sin(a) * 5.15;
      if (pathField(x, z) < 0.25) continue;
      const s = mesh(new THREE.DodecahedronGeometry(0.26, 0), stoneMat, { cast: false });
      s.scale.y = 0.45;
      s.position.set(x, 0.05, z);
      s.rotation.y = rr(0, 6);
      scene.add(s);
    }
  }

  // ---------- trees ----------
  const leafMat = toon('#ffffff', { vertexColors: true });
  const trunkMat = toon('#8a5a35');
  function roundTree(x, z, s, pal) {
    const g = new THREE.Group();
    const trunk = mesh(new THREE.CylinderGeometry(0.2, 0.34, 2.1, 7), trunkMat);
    trunk.position.y = 1.05;
    const branch = mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.9, 5), trunkMat);
    branch.position.set(0.32, 1.7, 0);
    branch.rotation.z = -0.8;
    g.add(trunk, branch);
    const canopy = new THREE.Group();
    canopy.position.y = 2.5;
    for (const [bx, by, bz, br] of [[0, 0.1, 0, 1.45], [0.8, -0.2, 0.3, 1.0], [-0.7, -0.1, -0.3, 1.05], [0.15, 0.85, 0.05, 1.0], [-0.2, -0.15, 0.75, 0.85]]) {
      const b = mesh(blobGeo(br, pal), leafMat);
      b.position.set(bx, by, bz);
      canopy.add(b);
    }
    g.add(canopy);
    g.position.set(x, 0, z);
    g.rotation.y = rr(0, 6.28);
    g.scale.setScalar(s);
    scene.add(g);
    const ph = rr(0, 6);
    animators.push((dt, t) => {
      canopy.rotation.z = Math.sin(t * 0.9 + ph) * 0.025;
      canopy.rotation.x = Math.sin(t * 0.7 + ph * 2) * 0.02;
    });
    addCyl(x, z, 0.42 * s, 50, false);
    if (pal === LEAVES.blossom) petals.push([x, z, s]);
  }
  function pine(x, z, s) {
    const g = new THREE.Group();
    const trunk = mesh(new THREE.CylinderGeometry(0.16, 0.26, 1.4, 6), trunkMat);
    trunk.position.y = 0.7;
    g.add(trunk);
    for (let i = 0; i < 3; i++) {
      const cone = mesh(gradientGeo(new THREE.ConeGeometry(1.55 - i * 0.38, 1.9, 8), LEAVES.pine), leafMat);
      cone.position.y = 1.7 + i * 1.0;
      cone.rotation.y = rr(0, 6);
      g.add(cone);
    }
    g.position.set(x, 0, z);
    g.scale.setScalar(s);
    scene.add(g);
    addCyl(x, z, 0.35 * s, 50, false);
  }
  const petals = [];
  const plantTree = (x, z, s) => {
    const k = rnd();
    if (k < 0.24) pine(x, z, s * 1.05);
    else roundTree(x, z, s, k < 0.36 ? LEAVES.blossom : k < 0.6 ? LEAVES.deep : k < 0.8 ? LEAVES.green : LEAVES.lime);
    blocked.push({ x, z, r: 1.6 * s });
  };
  for (let i = 0; i < 38; i++) {
    const a = (i / 38) * Math.PI * 2 + rr(-0.06, 0.06);
    const r = rr(26, 31.5);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (clear(x, z, 1.2)) plantTree(x, z, rr(0.9, 1.35));
  }
  for (const [x, z] of [[-20, 8], [20, 11], [-7, -19], [17, 17], [-23, -11], [9, 21], [-15, 22], [23, -12], [-12, -18], [12, -20], [-26, 14], [4, -25]]) {
    if (clear(x, z, 1)) plantTree(x, z, rr(0.85, 1.2));
  }
  // fallen blossom petals under the cherry trees
  if (petals.length) {
    const pg = new THREE.CircleGeometry(0.07, 5);
    pg.rotateX(-Math.PI / 2);
    const inst = new THREE.InstancedMesh(pg, noOutline(toon('#ffc2d6', { rim: 0 })), petals.length * 40);
    const m4 = new THREE.Matrix4();
    let n = 0;
    for (const [x, z, s] of petals) {
      for (let i = 0; i < 40; i++) {
        const a = rr(0, 6.28);
        const r = Math.sqrt(rnd()) * 2.4 * s;
        m4.makeRotationY(rr(0, 6)).setPosition(x + Math.cos(a) * r, 0.015, z + Math.sin(a) * r);
        inst.setMatrixAt(n++, m4);
      }
    }
    inst.receiveShadow = true;
    scene.add(inst);
  }

  // ---------- bushes, mushrooms, reeds ----------
  const bushMat = toon('#ffffff', { vertexColors: true });
  const berryMat = toon('#e8435a');
  for (let i = 0, placed = 0; i < 200 && placed < 14; i++) {
    const a = rr(0, 6.28);
    const r = rr(9, 27);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (!clear(x, z, 1.3)) continue;
    placed++;
    const g = new THREE.Group();
    const n = 2 + Math.floor(rnd() * 2);
    for (let j = 0; j < n; j++) {
      const b = mesh(blobGeo(rr(0.5, 0.75), rnd() < 0.5 ? LEAVES.green : LEAVES.deep), bushMat);
      b.position.set((j - (n - 1) / 2) * 0.6, 0.42, rr(-0.2, 0.2));
      g.add(b);
    }
    if (rnd() < 0.6) {
      for (let j = 0; j < 5; j++) {
        const berry = mesh(new THREE.SphereGeometry(0.07, 6, 5), berryMat, { cast: false });
        berry.position.set(rr(-0.7, 0.7), rr(0.45, 0.95), rr(0.3, 0.55));
        g.add(berry);
      }
    }
    g.position.set(x, 0, z);
    g.rotation.y = rr(0, 6.28);
    scene.add(g);
    addCyl(x, z, 0.75, 0.9);
    blocked.push({ x, z, r: 1.2 });
  }
  const capMat = toon('#e8564a');
  const stemMat = toon('#f6ead2');
  const dotMat = toon('#ffffff');
  for (let i = 0, placed = 0; i < 200 && placed < 10; i++) {
    const a = rr(0, 6.28);
    const r = rr(12, 29);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (!clear(x, z, 0.5)) continue;
    placed++;
    for (let j = 0; j < 3; j++) {
      const s = rr(0.6, 1.1);
      const g = new THREE.Group();
      const stem = mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.22, 7), stemMat, { cast: false });
      stem.position.y = 0.11;
      const cap = mesh(new THREE.SphereGeometry(0.2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), capMat, { cast: false });
      cap.position.y = 0.2;
      cap.scale.y = 0.75;
      g.add(stem, cap);
      for (let k = 0; k < 3; k++) {
        const dot = mesh(new THREE.SphereGeometry(0.035, 6, 4), dotMat, { cast: false });
        const da = k * 2.1;
        dot.position.set(Math.cos(da) * 0.12, 0.3, Math.sin(da) * 0.12);
        g.add(dot);
      }
      g.position.set(x + rr(-0.5, 0.5), 0, z + rr(-0.5, 0.5));
      g.scale.setScalar(s);
      scene.add(g);
    }
  }
  {
    const reedMat = toon('#4f9a45');
    const tipMat = toon('#7a4a2a');
    for (let i = 0; i < 12; i++) {
      const a = rr(2.6, 4.6);
      const x = pond.x + Math.cos(a) * rr(pond.r - 0.4, pond.r + 0.5);
      const z = pond.z + Math.sin(a) * rr(pond.r - 0.4, pond.r + 0.5);
      const h = rr(0.8, 1.3);
      const reed = mesh(new THREE.CylinderGeometry(0.02, 0.03, h, 5), reedMat, { cast: false });
      reed.position.set(x, h / 2, z);
      reed.rotation.z = rr(-0.12, 0.12);
      const tip = mesh(new THREE.CapsuleGeometry(0.045, 0.16, 3, 6), tipMat, { cast: false });
      tip.position.set(x, h - 0.05, z);
      scene.add(reed, tip);
    }
  }

  // ---------- grass and wildflowers (instanced, wind-blown) ----------
  const grassOK = (x, z) => {
    const r = Math.hypot(x, z);
    if (r > 33.6 || r < 5.4) return false;
    if (pathField(x, z) < 0.15) return false;
    if (Math.hypot(x - pond.x, z - pond.z) < pond.r + 1.1) return false;
    if (x > 11.4 && x < 18.7 && z > -6.9 && z < -1.1) return false;
    for (const c of colliders) {
      if (c.kind === 'cyl' ? Math.hypot(x - c.x, z - c.z) < c.r + 0.15 : Math.abs(x - c.x) < c.hw + 0.15 && Math.abs(z - c.z) < c.hd + 0.15) return false;
    }
    return true;
  };
  {
    const pos = [];
    const col = [];
    const base = C('#3f8f3a');
    const tip = C('#a8e070');
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rr(-0.3, 0.3);
      const h = rr(0.26, 0.44);
      const lean = rr(0.05, 0.15);
      const ox = Math.cos(a) * 0.05;
      const oz = Math.sin(a) * 0.05;
      const px = -Math.sin(a) * 0.05;
      const pz = Math.cos(a) * 0.05;
      pos.push(ox - px, 0, oz - pz, ox + px, 0, oz + pz, ox + Math.cos(a) * lean, h, oz + Math.sin(a) * lean);
      col.push(base.r, base.g, base.b, base.r, base.g, base.b, tip.r, tip.g, tip.b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const nrm = new Float32Array(pos.length);
    for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    const N = 9000;
    const grass = new THREE.InstancedMesh(geo, swayMaterial({ vertexColors: true, side: THREE.DoubleSide }), N);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const tint = new THREE.Color();
    const warm = C('#f2ffd0');
    const cool = C('#b9dcae');
    let n = 0;
    for (let tries = 0; tries < 60000 && n < N; tries++) {
      const x = rr(-33.6, 33.6);
      const z = rr(-33.6, 33.6);
      if (rnd() > 0.25 + 0.75 * fbm(x * 0.18, z * 0.18) || !grassOK(x, z)) continue;
      const s = rr(0.7, 1.3);
      m4.compose(p.set(x, 0, z), q.setFromAxisAngle(up, rr(0, 6.28)), sc.set(s, s * rr(0.75, 1.2), s));
      grass.setMatrixAt(n, m4);
      grass.setColorAt(n, tint.setRGB(1, 1, 1).lerp(rnd() < 0.5 ? warm : cool, rr(0, 0.7)));
      n++;
    }
    grass.count = n;
    grass.receiveShadow = true;
    grass.frustumCulled = false;
    scene.add(grass);

    const stemGeo = new THREE.CylinderGeometry(0.014, 0.02, 0.34, 4);
    stemGeo.translate(0, 0.17, 0);
    const headGeo = new THREE.IcosahedronGeometry(0.075, 0);
    headGeo.scale(1, 0.6, 1);
    headGeo.translate(0, 0.36, 0);
    for (const g of [stemGeo, headGeo]) {
      const a = g.attributes.normal;
      for (let i = 0; i < a.count; i++) a.setXYZ(i, 0, 1, 0);
    }
    const F = 360;
    const stems = new THREE.InstancedMesh(stemGeo, swayMaterial({ color: '#4f9a45' }), F);
    const heads = new THREE.InstancedMesh(headGeo, swayMaterial({ color: '#ffffff' }), F);
    const fcols = ['#ffffff', '#ffe066', '#ff9ecb', '#b9a7ff', '#ff8a7a', '#9fd8ff'].map(C);
    let f = 0;
    for (let cl = 0; cl < 60 && f < F; cl++) {
      const cx = rr(-30, 30);
      const cz = rr(-30, 30);
      const fc = pick(fcols);
      for (let k = 0; k < 8 && f < F; k++) {
        const x = cx + rr(-1.4, 1.4);
        const z = cz + rr(-1.4, 1.4);
        if (!grassOK(x, z)) continue;
        const s = rr(0.8, 1.25);
        m4.compose(p.set(x, 0, z), q.setFromAxisAngle(up, rr(0, 6.28)), sc.set(s, s, s));
        stems.setMatrixAt(f, m4);
        heads.setMatrixAt(f, m4);
        heads.setColorAt(f, rnd() < 0.8 ? fc : pick(fcols));
        f++;
      }
    }
    stems.count = heads.count = f;
    stems.frustumCulled = heads.frustumCulled = false;
    scene.add(stems, heads);
  }

  // ---------- butterflies ----------
  {
    const spots = [[15, -4], [-6, -6], [6, 5], [-12, 13], [-18, 6], [9, -14], [-8, -15], [12, 9]];
    // a two-lobed wing outline (fore wing + hind wing), mirrored for the left side
    const wing = new THREE.Shape();
    wing.moveTo(0, 0.01);
    wing.bezierCurveTo(0.04, 0.13, 0.19, 0.15, 0.2, 0.06);
    wing.bezierCurveTo(0.21, 0.0, 0.13, -0.01, 0.09, -0.01);
    wing.bezierCurveTo(0.15, -0.05, 0.12, -0.13, 0.05, -0.11);
    wing.bezierCurveTo(0.02, -0.1, 0.0, -0.05, 0, -0.01);
    const wingGeoR = new THREE.ShapeGeometry(wing, 6);
    wingGeoR.rotateX(-Math.PI / 2);
    const wingGeoL = wingGeoR.clone();
    wingGeoL.scale(-1, 1, 1);
    const bodyMat = toon('#3b2f2a');
    const cols = ['#ffd23f', '#ff8fab', '#8fd3ff', '#ffffff', '#c59bff', '#ff9f45', '#9be36b', '#ffd23f'];
    const flies = spots.map(([cx, cz], i) => {
      const g = new THREE.Group();
      const mat = noOutline(toon(cols[i], { side: THREE.DoubleSide, rim: 0, unique: true }));
      const pl = new THREE.Group();
      const pr = new THREE.Group();
      pl.add(new THREE.Mesh(wingGeoL, mat));
      pr.add(new THREE.Mesh(wingGeoR, mat));
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.14, 2, 5), noOutline(bodyMat));
      body.rotation.x = Math.PI / 2;
      g.add(pl, pr, body);
      scene.add(g);
      return { g, pl, pr, cx, cz, ph: rr(0, 6.28), k1: rr(0.35, 0.6), k2: rr(0.3, 0.5), R: rr(1.5, 2.8) };
    });
    const prev = new THREE.Vector3();
    animators.push((dt, t) => {
      for (const b of flies) {
        prev.copy(b.g.position);
        const x = b.cx + Math.sin(t * b.k1 + b.ph) * b.R;
        const z = b.cz + Math.sin(t * b.k2 * 1.7 + b.ph * 2) * b.R * 0.8;
        const y = 0.9 + Math.sin(t * 1.3 + b.ph) * 0.35 + Math.abs(Math.sin(t * 4 + b.ph)) * 0.15;
        b.g.position.set(x, y, z);
        const dx = x - prev.x;
        const dz = z - prev.z;
        if (dx * dx + dz * dz > 1e-8) b.g.rotation.y = Math.atan2(dx, dz);
        const flap = Math.sin(t * 22 + b.ph) * 0.9;
        b.pl.rotation.z = -flap;
        b.pr.rotation.z = flap;
      }
    });
  }

  // ---------- drifting pollen around the camera's focus ----------
  {
    const N = 140;
    const base = [];
    for (let i = 0; i < N; i++) base.push([rr(0, 30), rr(0, 5), rr(0, 30), rr(0.5, 1.5), rr(0, 6.28)]);
    const arr = new Float32Array(N * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g2 = c.getContext('2d');
    const grad = g2.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,240,1)');
    grad.addColorStop(0.4, 'rgba(255,250,210,0.8)');
    grad.addColorStop(1, 'rgba(255,250,210,0)');
    g2.fillStyle = grad;
    g2.fillRect(0, 0, 32, 32);
    const tex = new THREE.CanvasTexture(c);
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.14, map: tex, transparent: true, depthWrite: false, opacity: 0.85 }));
    pts.frustumCulled = false;
    scene.add(pts);
    const wrap = (v, f) => ((((v - f + 15) % 30) + 30) % 30) - 15 + f;
    animators.push((dt, t) => {
      for (let i = 0; i < N; i++) {
        const [bx, by, bz, sp, ph] = base[i];
        arr[i * 3] = wrap(bx + Math.sin(t * 0.3 * sp + ph) * 0.8 + t * 0.25, FOCUS.x);
        arr[i * 3 + 1] = 0.3 + ((by + t * 0.12 * sp) % 5);
        arr[i * 3 + 2] = wrap(bz + Math.cos(t * 0.25 * sp + ph) * 0.8, FOCUS.z);
      }
      geo.attributes.position.needsUpdate = true;
    });
  }
}
