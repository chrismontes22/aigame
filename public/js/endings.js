// The two endings. When all three villagers adore you (7 or more) the good ending plays; when all three
// are upset with you (-6 or less) the bad one does. The LLM writes the finale (/api/ending) from
// everything they remember about you: an opening narration, three speeches, a title and a farewell.
//
// It plays as a short film: letterbox bars, an establishing crane shot, a close-up per speaker with
// typed subtitles, then the climax (sunset, lanterns and fireworks / storm clouds, rain, lamps going out
// and the ferry horn), a title reveal and the ending card. The music switches to its finale or farewell.
//
// No lag, by design:
// - the LLM request starts the moment the ending is earned (a few seconds before the film), and the
//   establishing shot runs while it finishes, so you never wait on a spinner;
// - every effect is built once at load and its shaders are compiled up front (warm()), so nothing
//   compiles mid-film; the time of day changes uniforms and colors only (no new lights);
// - rain, lanterns, glows and fireworks are 4 draw calls in a small overlay scene, animated on the
//   GPU or in flat typed arrays (no per-particle objects).
import * as THREE from 'three';
import { state, saveState, resetState, NPC_IDS } from './state.js';
import { ENDING_RULES, MINIGAMES } from './minigame-data.js';
import { sfx, babble } from './audio.js';
import { MOOD_REFS } from './env.js';
import { VOICES, animateRig } from './rig.js';
import { DOCK_START, DOCK_END } from './ferry.js';

const NAMES = { biscuit: 'Biscuit', mags: 'Mags', quill: 'Quill' };
const SPOTS = { biscuit: [-2.4, 4.9], mags: [0, 4.3], quill: [2.4, 4.9] };
const PLAYER_SPOT = [0, 8.2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const ease = (k) => k * k * (3 - 2 * k);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const FIREWORK_COLORS = ['#ff6fae', '#ffd23f', '#7dfcff', '#b18cff', '#6bff9a', '#ff9a3d'];

// time-of-day presets (DAY is captured from the scene at load)
const MOODS = {
  dusk: { top: '#20235e', mid: '#c0609a', horizon: '#ffad72', fog: '#e89a74', fogNear: 60, fogFar: 260, sun: '#ff9a55', sunI: 1.45, hemiSky: '#9b8ad8', hemiGround: '#5a3f4f', hemiI: 1.0, lamps: 2.8, glass: 1.5 },
  tempest: { top: '#1b1f27', mid: '#30363f', horizon: '#535a64', fog: '#474d55', fogNear: 14, fogFar: 95, sun: '#8f9cb3', sunI: 0.35, hemiSky: '#7d889a', hemiGround: '#303038', hemiI: 0.8, lamps: 0.5, glass: 0.2 },
  storm: { top: '#2b313b', mid: '#4a525e', horizon: '#79808a', fog: '#6b727b', fogNear: 22, fogFar: 130, sun: '#a9b6cc', sunI: 0.5, hemiSky: '#8a96a8', hemiGround: '#3a3a42', hemiI: 0.95, lamps: 0.9, glass: 0.35 },
};

// used only if the server can't be reached at all (the server has its own canned endings)
const OFFLINE = {
  good: {
    title: 'The Lantern Festival',
    narration: 'The sun sinks gold behind the hills, and one by one the lanterns of Bonk Meadow flicker on.',
    lines: [
      { speaker: 'biscuit', say: "You're family now, sweet pea!", emotion: 'love' },
      { speaker: 'mags', say: "You're alright, kid. Better than alright.", emotion: 'smug' },
      { speaker: 'quill', say: "A 100 percent chance you're our favorite visitor!", emotion: 'excited' },
    ],
    epilogue: "We'll keep a lantern lit for you, always.",
  },
  bad: {
    title: 'The Evening Ferry',
    narration: 'Gray clouds roll over the meadow, and somewhere past the hills the evening ferry sounds its horn.',
    lines: [
      { speaker: 'biscuit', say: 'I really wanted us to be friends...', emotion: 'sad' },
      { speaker: 'mags', say: 'Ferry leaves at sundown, kid. Be on it.', emotion: 'annoyed' },
      { speaker: 'quill', say: "Th-this is probably for the best. Goodbye.", emotion: 'sad' },
    ],
    epilogue: 'If you ever truly change, the ferry runs both ways.',
  },
};

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,220,160,0.65)');
  g.addColorStop(1, 'rgba(255,160,60,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Endings {
  constructor(game) {
    this.game = game;
    this.queued = null;
    this.prefetch = null;
    this.playing = false;
    this.camFocus = null;
    this.camDist = null;
    this.shot = null;
    this.musicScene = null;
    this.fxOn = false;
    this.warmed = false;
    this.moodAnim = null;
    this.lookAt = new THREE.Vector3();
    const make = (id, cls = '') => {
      const e = document.createElement('div');
      e.id = id;
      if (cls) e.className = cls;
      document.body.appendChild(e);
      return e;
    };
    this.fadeEl = make('ending-fade');
    this.flashEl = make('ending-flash');
    make('cine-top', 'cine-bar');
    this.barEl = make('cine-bot', 'cine-bar');
    this.subEl = document.createElement('div');
    this.subEl.className = 'cine-sub';
    this.barEl.appendChild(this.subEl);
    this.narrEl = make('cine-narr');
    this.titleEl = make('cine-title');
    this.cardEl = make('ending-card');
    this.cardEl.hidden = true;
    this.buildFx();
  }

  // ---------- effects, built once ----------
  buildFx() {
    const fx = (this.fx = new THREE.Scene());
    // rain: line segments animated entirely in the vertex shader
    const N = 1600;
    const pos = new Float32Array(N * 6);
    const end = new Float32Array(N * 2);
    const seed = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      const x = rand(-22, 22), y = rand(0, 18), z = rand(-22, 22), s = Math.random();
      pos.set([x, y, z, x, y, z], i * 6);
      end.set([0, 1], i * 2);
      seed.set([s, s], i * 2);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    rg.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    rg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.rainMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uOpacity: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform float uTime; uniform vec3 uCenter;
        attribute float aEnd; attribute float aSeed;
        void main() {
          float y = mod(position.y - uTime * (19.0 + aSeed * 8.0), 18.0);
          vec3 w = vec3(uCenter.x + position.x - aEnd * 0.12, y + aEnd * 0.6, uCenter.z + position.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        void main() { gl_FragColor = vec4(0.8, 0.86, 0.95, uOpacity); }`,
      transparent: true,
      depthWrite: false,
    });
    this.rain = new THREE.LineSegments(rg, this.rainMat);
    this.rain.frustumCulled = false;
    fx.add(this.rain);

    // sky lanterns: one instanced mesh + one glow sprite each (2 draw calls for all of them)
    this.LN = 56;
    this.lanternMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.17, 0.13, 0.34, 8), new THREE.MeshBasicMaterial({ color: '#ffb35c' }), this.LN);
    this.lanternMesh.frustumCulled = false;
    this.lanternMesh.count = 0;
    fx.add(this.lanternMesh);
    this.lanternPos = new Float32Array(this.LN * 3);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(this.lanternPos, 3));
    this.glow = new THREE.Points(lg, new THREE.PointsMaterial({ size: 1.5, map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: '#ffcf8a' }));
    this.glow.frustumCulled = false;
    lg.setDrawRange(0, 0);
    fx.add(this.glow);
    this.lanterns = [];

    // fireworks, sparkles and confetti: one point cloud updated from flat arrays
    const S = (this.SN = 1400);
    this.sp = { pos: new Float32Array(S * 3), vel: new Float32Array(S * 3), col: new Float32Array(S * 3), alpha: new Float32Array(S), size: new Float32Array(S), life: new Float32Array(S), max: new Float32Array(S), grav: new Float32Array(S), next: 0, live: 0 };
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.sp.pos, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('aColor', new THREE.BufferAttribute(this.sp.col, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('aAlpha', new THREE.BufferAttribute(this.sp.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('aSize', new THREE.BufferAttribute(this.sp.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.sparkGeo = sg;
    this.sparkMat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 } },
      vertexShader: /* glsl */ `
        uniform float uScale;
        attribute vec3 aColor; attribute float aAlpha; attribute float aSize;
        varying vec3 vColor; varying float vAlpha;
        void main() {
          vColor = aColor; vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uScale / max(0.5, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor; varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5) discard;
          gl_FragColor = vec4(vColor, vAlpha * smoothstep(0.5, 0.1, d));
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sparks = new THREE.Points(sg, this.sparkMat);
    this.sparks.frustumCulled = false;
    fx.add(this.sparks);
    this.rockets = [];
  }

  // compile every shader the film uses before it's ever needed (called once, from the first update)
  warm() {
    const g = this.game;
    if (!g.renderer) return;
    this.warmed = true;
    this.fx.fog = g.scene.fog;
    this.lanternMesh.count = 1;
    // also the main scene, with an emote bubble showing: the dock, the ferry and the emote sprites may not
    // have been on screen yet, and compiling them mid-film would stutter
    g.npcList[0]?.rig.showEmote('happy', 0.01);
    try {
      g.renderer.compile(this.fx, g.camera);
      g.renderer.compile(g.scene, g.camera);
    } catch {}
    this.lanternMesh.count = 0;
    const sky = MOOD_REFS.sky?.uniforms;
    const L = g.lights;
    this.DAY = {
      top: sky?.uTop.value.clone(), mid: sky?.uMid.value.clone(), horizon: sky?.uHorizon.value.clone(),
      fog: g.scene.fog.color.clone(), fogNear: g.scene.fog.near, fogFar: g.scene.fog.far,
      sun: L?.sun.color.clone(), sunI: L?.sun.intensity, hemiSky: L?.hemi.color.clone(), hemiGround: L?.hemi.groundColor.clone(), hemiI: L?.hemi.intensity,
      lamps: MOOD_REFS.lamps[0]?.emissiveIntensity ?? 0.7, glass: MOOD_REFS.glass?.emissiveIntensity ?? 0.3,
    };
  }

  renderFx(renderer, camera) {
    const ac = renderer.autoClear;
    renderer.autoClear = false;
    const v = renderer.getDrawingBufferSize(this._sz || (this._sz = new THREE.Vector2()));
    this.sparkMat.uniforms.uScale.value = v.y * 0.5;
    renderer.render(this.fx, camera);
    renderer.autoClear = ac;
  }

  // ---------- progress and triggering ----------
  progress() {
    const a = state.affinity;
    return {
      good: NPC_IDS.filter((id) => a[id] >= ENDING_RULES.good).length,
      bad: NPC_IDS.filter((id) => a[id] <= ENDING_RULES.bad).length,
    };
  }

  // called whenever affinity changes
  check() {
    if (this.playing || this.queued || !this.game.started) return;
    const p = this.progress();
    const kind = p.good === NPC_IDS.length ? 'good' : p.bad === NPC_IDS.length ? 'bad' : null;
    if (!kind || state.ending === kind) return;
    this.queued = { kind, at: this.game.time + 4 };
    this.prefetch = { kind, req: this.request(kind) }; // start writing the finale right away
    this.game.ui.toast(kind === 'good' ? '💖 All three villagers adore you... something is happening in the plaza!' : '💔 All three villagers are upset with you... dark clouds are gathering.', 4500);
    if (kind === 'bad') this.setMood('storm', 6, 0.35); // the sky starts to turn before the film even begins
  }

  request(kind) {
    const g = this.game;
    const d = g.dialogue;
    const turn = { id: ++d.turnId, kind: 'ending', endingKind: kind, t0: performance.now(), flags: [], reactions: [] };
    g.ui.devTurn(turn);
    const wins = Object.fromEntries(NPC_IDS.map((id) => [id, 0]));
    for (const [gid, rec] of Object.entries(state.minigames)) {
      const host = MINIGAMES[gid]?.host;
      if (host) wins[host] += rec.wins || 0;
    }
    const payload = {
      kind,
      player: d.playerPayload(),
      npcs: d.npcPayload(new Set()),
      stats: { good: state.deeds.good, mean: state.deeds.mean, ...state.chaos, quests: state.quests, wins },
    };
    const p = fetch('/api/ending', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .catch((err) => {
        turn.error = String(err.message || err);
        return { ...OFFLINE[kind], fallback: true, notes: ['client:offline'] };
      })
      .then((data) => {
        turn.result = data;
        turn.flags.push(...(data.notes || []));
        turn.ms = Math.round(performance.now() - turn.t0);
        d.stats.calls++;
        if (data.fallback) d.stats.fallbacks++;
        else d.stats.lastMs = data.ms;
        g.ui.devTurn(turn);
        return data;
      });
    return p;
  }

  update(dt) {
    const g = this.game;
    if (!this.warmed) this.warm();
    if (this.queued && g.time > this.queued.at && !g.minigames.active && !g.dialogue.inFlight && !g.dialogue.pending.length && !g.typing) {
      const k = this.queued.kind;
      this.queued = null;
      this.play(k);
    }
    this.updateMood(dt);
    if (!this.fxOn) return;
    const t = (this.fxT = (this.fxT || 0) + dt); // small numbers keep the GPU's float math smooth
    this.rainMat.uniforms.uTime.value = t;
    this.rainMat.uniforms.uCenter.value.copy(g.camera.position);
    if (this.rainTarget !== undefined) {
      const u = this.rainMat.uniforms.uOpacity;
      u.value += (this.rainTarget - u.value) * Math.min(1, dt * 1.5);
    }
    this.updateLanterns(dt, t);
    this.updateSparks(dt);
  }

  // ---------- time of day ----------
  setMood(name, secs, amount = 1) {
    if (!this.DAY) return;
    const to = name === 'day' ? this.DAY : MOODS[name];
    const g = this.game;
    const sky = MOOD_REFS.sky?.uniforms;
    const L = g.lights;
    const from = {
      top: sky.uTop.value.clone(), mid: sky.uMid.value.clone(), horizon: sky.uHorizon.value.clone(),
      fog: g.scene.fog.color.clone(), fogNear: g.scene.fog.near, fogFar: g.scene.fog.far,
      sun: L.sun.color.clone(), sunI: L.sun.intensity, hemiSky: L.hemi.color.clone(), hemiGround: L.hemi.groundColor.clone(), hemiI: L.hemi.intensity,
      lamps: MOOD_REFS.lamps[0]?.emissiveIntensity ?? 0.7, glass: MOOD_REFS.glass?.emissiveIntensity ?? 0.3,
    };
    this.moodAnim = { from, to, t: 0, dur: Math.max(0.01, secs), amount };
  }

  updateMood(dt) {
    const m = this.moodAnim;
    if (!m) return;
    m.t += dt;
    const k = ease(Math.min(1, m.t / m.dur)) * m.amount;
    const g = this.game;
    const sky = MOOD_REFS.sky?.uniforms;
    const col = (a, b) => (b instanceof THREE.Color ? b : new THREE.Color(b));
    const mix = (out, key) => out.copy(m.from[key]).lerp(col(m.from[key], m.to[key]), k);
    const num = (key) => m.from[key] + (m.to[key] - m.from[key]) * k;
    if (sky) {
      mix(sky.uTop.value, 'top');
      mix(sky.uMid.value, 'mid');
      mix(sky.uHorizon.value, 'horizon');
    }
    mix(g.scene.fog.color, 'fog');
    g.scene.fog.near = num('fogNear');
    g.scene.fog.far = num('fogFar');
    const L = g.lights;
    if (L) {
      mix(L.sun.color, 'sun');
      L.sun.intensity = num('sunI');
      mix(L.hemi.color, 'hemiSky');
      mix(L.hemi.groundColor, 'hemiGround');
      L.hemi.intensity = num('hemiI');
    }
    if (!this.lampsOut) for (const l of MOOD_REFS.lamps) l.emissiveIntensity = num('lamps');
    if (MOOD_REFS.glass) MOOD_REFS.glass.emissiveIntensity = num('glass');
    if (m.t >= m.dur) this.moodAnim = null;
  }

  // ---------- lanterns and fireworks ----------
  releaseLanterns(n) {
    const g = this.game;
    for (let i = 0; i < n && this.lanterns.length < this.LN; i++) {
      const fromNpc = i < 3 ? g.npcs[NPC_IDS[i]].pos : null;
      const a = Math.random() * Math.PI * 2;
      const r = rand(1.5, 13);
      const p = fromNpc ? v3(fromNpc.x, 1.2, fromNpc.z + 0.4) : v3(Math.cos(a) * r, rand(0.3, 2.5), 4 + Math.sin(a) * r * 0.8);
      this.lanterns.push({ p, vy: rand(0.55, 1.15), ph: rand(0, 6), delay: fromNpc ? 0 : rand(0, 2.5) });
    }
  }

  updateLanterns(dt, t) {
    const m = new THREE.Matrix4();
    let k = 0;
    for (const l of this.lanterns) {
      if ((l.delay -= dt) > 0) continue;
      l.p.y += l.vy * dt;
      l.p.x += Math.sin(t * 0.8 + l.ph) * 0.25 * dt;
      if (l.p.y > 60) continue;
      m.makeRotationY(t * 0.5 + l.ph).setPosition(l.p);
      this.lanternMesh.setMatrixAt(k, m);
      this.lanternPos.set([l.p.x, l.p.y, l.p.z], k * 3);
      k++;
    }
    this.lanternMesh.count = k;
    this.lanternMesh.instanceMatrix.needsUpdate = true;
    this.glow.geometry.setDrawRange(0, k);
    this.glow.geometry.attributes.position.needsUpdate = true;
  }

  spark(p, vel, color, { life = 1.6, size = 0.18, grav = 3 } = {}) {
    const s = this.sp;
    const i = s.next;
    s.next = (s.next + 1) % this.SN;
    s.pos.set([p.x, p.y, p.z], i * 3);
    s.vel.set([vel.x, vel.y, vel.z], i * 3);
    const c = this._c || (this._c = new THREE.Color());
    c.set(color);
    s.col.set([c.r, c.g, c.b], i * 3);
    s.life[i] = s.max[i] = life * rand(0.75, 1.25);
    s.size[i] = size;
    s.grav[i] = grav;
    s.alpha[i] = 1;
  }

  firework(at) {
    const start = v3(at.x + rand(-1, 1), 0.5, at.z + rand(-1, 1));
    this.rockets.push({ p: start, v: v3(rand(-0.6, 0.6), rand(15, 18), rand(-0.6, 0.6)), fuse: rand(0.85, 1.1), color: FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)] });
    sfx.whoosh();
  }

  confetti(p, n = 40) {
    for (let i = 0; i < n; i++) {
      this.spark(p, v3(rand(-3, 3), rand(3, 7), rand(-3, 3)), FIREWORK_COLORS[i % FIREWORK_COLORS.length], { life: 2.2, size: 0.11, grav: 6 });
    }
  }

  updateSparks(dt) {
    const s = this.sp;
    for (const r of this.rockets) {
      r.fuse -= dt;
      r.v.y -= 9 * dt;
      r.p.addScaledVector(r.v, dt);
      this.spark(r.p, v3(rand(-0.3, 0.3), -1, rand(-0.3, 0.3)), '#ffe2a8', { life: 0.45, size: 0.12, grav: 2 });
      if (r.fuse <= 0) {
        const second = FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)];
        for (let i = 0; i < 110; i++) {
          const d = v3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(6, 9));
          this.spark(r.p, d, i % 3 ? r.color : second, { life: 1.9, size: 0.3, grav: 2.5 });
        }
        sfx.firework();
      }
    }
    this.rockets = this.rockets.filter((r) => r.fuse > 0);
    const drag = Math.exp(-1.6 * dt);
    for (let i = 0; i < this.SN; i++) {
      if (s.life[i] <= 0) continue;
      s.life[i] -= dt;
      const j = i * 3;
      s.vel[j] *= drag;
      s.vel[j + 2] *= drag;
      s.vel[j + 1] = s.vel[j + 1] * drag - s.grav[i] * dt;
      s.pos[j] += s.vel[j] * dt;
      s.pos[j + 1] += s.vel[j + 1] * dt;
      s.pos[j + 2] += s.vel[j + 2] * dt;
      s.alpha[i] = Math.max(0, s.life[i] / s.max[i]);
      if (s.life[i] <= 0) s.alpha[i] = 0;
    }
    const a = this.sparkGeo.attributes;
    a.position.needsUpdate = a.aColor.needsUpdate = a.aAlpha.needsUpdate = a.aSize.needsUpdate = true;
  }

  // ---------- the camera ----------
  // Glide from where the camera is (or 'from') to 'pos', looking from look0 to look.
  // follow: an object the camera keeps looking at (look is then an offset from it)
  shotTo({ from, pos, look0, look, dur, follow = null }) {
    const cam = this.game.camera;
    this.shot = { p0: (from || cam.position).clone(), p1: pos.clone(), l0: (look0 || this.lookAt).clone(), l1: look.clone(), off: look.clone(), t: 0, dur, follow };
  }

  applyCamera(camera, cam, dt) {
    const s = this.shot;
    s.t += dt;
    const k = ease(Math.min(1, s.t / s.dur));
    if (s.follow) s.l1.copy(s.follow.position).add(s.off);
    camera.position.lerpVectors(s.p0, s.p1, k);
    this.lookAt.lerpVectors(s.l0, s.l1, k);
    camera.lookAt(this.lookAt);
    cam.target.copy(this.lookAt); // keeps the shadow box where the action is
  }

  closeUp(n, i, dur) {
    const P = this.game.player.pos;
    const head = v3(n.pos.x, 1.08 * n.rig.scale, n.pos.z);
    const toP = v3(P.x - n.pos.x, 0, P.z - n.pos.z).normalize();
    const side = v3(-toP.z, 0, toP.x).multiplyScalar(i % 2 ? 1 : -1);
    const a = head.clone().addScaledVector(toP, 3.1).addScaledVector(side, 1.0).setY(1.6);
    const b = head.clone().addScaledVector(toP, 2.3).addScaledVector(side, 0.7).setY(1.5);
    this.shotTo({ from: a, pos: b, look0: head.clone().setY(head.y + 0.05), look: head, dur });
  }

  // ---------- text ----------
  type(el, text, cps = 36) {
    return new Promise((resolve) => {
      el.textContent = '';
      let i = 0;
      const step = Math.max(1, Math.round(cps / 30));
      const iv = setInterval(() => {
        i = Math.min(text.length, i + step);
        el.textContent = text.slice(0, i);
        if (i >= text.length) {
          clearInterval(iv);
          resolve();
        }
      }, 1000 / 30);
    });
  }

  async subtitle(id, text) {
    this.subEl.className = 'cine-sub ' + id;
    this.subEl.innerHTML = '<b>' + NAMES[id] + '</b><span></span>';
    await this.type(this.subEl.querySelector('span'), text, 40);
  }

  async narrate(text, cls = '') {
    this.narrEl.className = cls;
    this.narrEl.hidden = false;
    await this.type(this.narrEl, text, 34);
  }

  fade(on, ms = 700) {
    this.fadeEl.style.transitionDuration = ms + 'ms';
    this.fadeEl.classList.toggle('on', on);
    return sleep(ms);
  }

  flash() {
    this.flashEl.classList.remove('go');
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('go');
  }

  // ---------- the film ----------
  async play(kind) {
    if (this.playing) return;
    const g = this.game;
    const ui = g.ui;
    const d = g.dialogue;
    const good = kind === 'good';
    this.playing = true;
    g.cutscene = true;
    g.minigames.closeMenu();
    g.wardrobe?.close();
    state.ending = kind;
    state.endings[kind] = (state.endings[kind] || 0) + 1;
    saveState();
    const req = this.prefetch?.kind === kind ? this.prefetch.req : this.request(kind);
    this.prefetch = null;
    ui.llmStatus('thinking');

    // 1. bars in, music turns, fade to black
    this.musicScene = good ? 'finale' : 'farewell';
    document.body.classList.add('cine', 'ending-' + kind);
    sfx.whoosh();
    await this.fade(true, 900);

    // 2. everyone in the plaza; the sky turns (sunset or storm) while the screen is black
    this.stage();
    this.setMood(good ? 'dusk' : 'storm', 0.05);
    this.fxOn = true;
    this.rainTarget = good ? 0 : 0.32;
    this.lampsOut = false;
    this.shotTo({ from: v3(-17, 15, 25), pos: v3(-5.5, 3.6, 15.5), look0: v3(0, 1, 3), look: v3(0, 1.4, 5.6), dur: 7.5 });
    await this.fade(false, 1100);

    // 3. narration over the establishing crane shot (the LLM text is almost always ready by now)
    const t0 = performance.now();
    let data = await Promise.race([req, sleep(1500).then(() => null)]);
    if (!data) {
      for (const id of NPC_IDS) ui.thinking(id, true);
      data = await req;
      for (const id of NPC_IDS) ui.thinking(id, false);
    }
    ui.llmStatus(data.fallback ? 'fallback' : 'ok');
    if (!good) sfx.horn();
    await this.narrate(data.narration || OFFLINE[kind].narration);
    await sleep(Math.max(1200, 6000 - (performance.now() - t0)));
    this.narrEl.hidden = true;

    // 4. one close-up per speaker, subtitles typed in the letterbox
    const lines = data.lines.filter((l) => g.npcs[l.speaker]);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const n = g.npcs[line.speaker];
      const dur = 2.6 + line.say.length * 0.05;
      this.closeUp(n, i, dur + 1.2);
      n.setEmotion(line.emotion, 60);
      n.play(good ? (i === lines.length - 1 ? 'jump' : 'nod') : 'shake_head');
      babble(line.say, VOICES[line.speaker]);
      ui.log(line.speaker, line.say);
      d.transcript.push({ who: line.speaker, text: line.say });
      await this.subtitle(line.speaker, line.say);
      await sleep(dur * 1000 - line.say.length * 25);
      if (good) {
        this.confetti(v3(n.pos.x, 1.6, n.pos.z), 26);
        sfx.pop();
      } else {
        n.turnAwayUntil = g.time + 999; // they turn their back on you
        this.dimLamp(i);
        this.rainTarget = Math.min(0.6, this.rainTarget + 0.1);
      }
      await sleep(500);
    }
    this.subEl.innerHTML = '';

    // 5. the climax
    if (good) {
      for (const n of g.npcList) n.play('dance');
      this.releaseLanterns(this.LN);
      this.shotTo({ from: v3(0, 1.1, 13.5), pos: v3(0, 3.2, 17), look0: v3(0, 2.2, 4), look: v3(0, 13, -4), dur: 9 });
      for (let i = 0; i < 9; i++) setTimeout(() => this.playing && this.firework(v3(rand(-9, 9), 0, rand(-8, 2))), 600 + i * 650);
      await sleep(1600);
      await this.narrate(data.epilogue, 'epi');
      await sleep(3200);
    } else {
      this.flash();
      sfx.thunder();
      this.rainTarget = 0.75;
      this.setMood('tempest', 2.5);
      const homes = { biscuit: v3(-13, 0, 2), mags: v3(13, 0, 2), quill: v3(2, 0, -14) };
      for (const n of g.npcList) Object.assign(n, { hostSpot: null, goal: homes[n.id], goalMode: 'walk', busyUntil: g.time + 999 });
      this.shotTo({ from: v3(0, 2.2, 11.5), pos: v3(0, 10, 20), look0: v3(0, 1, 8.2), look: v3(0, 0.5, 6), dur: 7 });
      setTimeout(() => this.playing && this.dimLamp(3), 2200);
      await sleep(1500);
      await this.narrate(data.epilogue, 'epi');
      await sleep(2600);
      this.narrEl.hidden = true;
      await this.departByFerry();
    }
    this.narrEl.hidden = true;

    // 6. title reveal, then the card
    this.titleEl.innerHTML = '<small>' + (good ? '★ GOOD ENDING ★' : 'BAD ENDING') + '</small><div>' + esc(data.title) + '</div>';
    this.titleEl.className = 'show ' + kind;
    sfx.reveal(good);
    await sleep(3400);
    this.titleEl.className = '';
    this.showCard(kind, data);
  }

  // The bad ending's last shot: the visitor walks down the dock, hops aboard the little ferry and sails
  // off into the storm while the camera watches from the end of the dock. The player is moved by a
  // script (player.script) instead of physics, since the dock is outside the walkable meadow.
  async departByFerry() {
    const g = this.game;
    const P = g.player;
    const rig = P.rig;
    const F = g.world.ferry;
    await this.fade(true, 700);
    if (P.holding) g.items.drop(P);
    F.openGate(true);
    F.sea = 2.2;
    const walk = { t: 0, dur: 6.4 };
    rig.setFace?.('sad');
    P.script = (dt, t) => {
      walk.t += dt;
      const k = Math.min(1, walk.t / walk.dur);
      rig.root.position.lerpVectors(DOCK_START, DOCK_END, k);
      rig.root.rotation.y = Math.PI; // down the dock, toward the sea
      animateRig(rig, dt, t, k < 1 ? 0.42 : 0, true);
    };
    // a low shot from the shore, along the dock to the waiting ferry
    this.shotTo({ from: v3(-5.2, 2.3, -26.8), pos: v3(-4.4, 2.5, -33.5), look0: v3(0, 0.9, -31), look: v3(1.2, 0.3, -41.5), dur: 7 });
    await this.fade(false, 700);
    await sleep(6500);
    // hop aboard
    const hop = { t: 0, from: DOCK_END.clone(), to: F.sternWorld() };
    sfx.jump();
    P.script = (dt, t) => {
      hop.t += dt;
      const k = Math.min(1, hop.t / 0.55);
      rig.root.position.lerpVectors(hop.from, hop.to, k);
      rig.root.position.y += Math.sin(k * Math.PI) * 0.9;
      rig.root.rotation.y = Math.PI - k * Math.PI * 0.5;
      animateRig(rig, dt, t, 0, k >= 1);
    };
    await sleep(650);
    F.carry(rig.root);
    P.script = (dt, t) => animateRig(rig, dt, t, 0, true);
    rig.sqv = 4; // a little squash on landing
    sfx.horn();
    F.sail();
    // the camera stays at the end of the dock and watches the ferry go, rising slowly
    this.shotTo({ from: v3(-3.4, 2.6, -38.5), pos: v3(-2.4, 5.6, -33.8), look0: v3(2.6, 0.4, -43), look: v3(0, 0.7, 0), dur: 10, follow: F.boat });
    setTimeout(() => this.playing && (rig.waveT = 2.4), 1500);
    setTimeout(() => this.playing && (rig.waveT = 2.4), 4600);
    setTimeout(() => this.playing && sfx.horn(), 6200);
    await sleep(7200);
  }

  returnFromFerry() {
    const g = this.game;
    const P = g.player;
    if (!P.script) return;
    P.script = null;
    g.scene.attach(P.rig.root);
    P.rig.root.rotation.set(0, 0, 0);
    P.rig.waveT = 0;
    P.rig.setFace?.('neutral');
    P.pos.set(PLAYER_SPOT[0], 0, PLAYER_SPOT[1]);
    P.vel.set(0, 0, 0);
    g.world.ferry.reset();
  }

  dimLamp(i) {
    const l = MOOD_REFS.lamps[i % MOOD_REFS.lamps.length];
    if (!l) return;
    this.lampsOut = true;
    let k = 0;
    const iv = setInterval(() => {
      l.emissiveIntensity = k % 2 ? 0.05 : 0.9;
      if (++k > 5) {
        clearInterval(iv);
        l.emissiveIntensity = 0;
      }
    }, 110);
  }

  // everyone to the plaza, facing the player
  stage() {
    const g = this.game;
    const P = g.player;
    if (P.holding) g.items.drop(P);
    P.pos.set(PLAYER_SPOT[0], 0, PLAYER_SPOT[1]);
    P.vel.set(0, 0, 0);
    P.yaw = Math.PI;
    for (const n of g.npcList) {
      const [x, z] = SPOTS[n.id];
      n.pos.set(x, 0, z);
      n.vel.set(0, 0, 0);
      Object.assign(n, { goal: null, partner: null, followUntil: 0, chore: null, goalMode: 'walk', anim: null, yaw: 0, busyUntil: g.time + 999, turnAwayUntil: 0 });
      n.rig.mallet.visible = false;
      n.hostSpot = n.pos.clone();
    }
    for (const id of NPC_IDS) g.ui.hide(id);
  }

  showCard(kind, data) {
    const g = this.game;
    const s = state;
    const wins = Object.values(s.minigames).reduce((a, r) => a + (r.wins || 0), 0);
    const memCount = NPC_IDS.reduce((a, id) => a + s.memories[id].length, 0);
    const mems = NPC_IDS.map((id) => {
      const m = s.memories[id];
      return '<div class="e-npc ' + id + '"><b>' + NAMES[id] + '</b><span>' + s.affinity[id] + ' / 10</span><i>' + (m.length ? '“' + esc(m[m.length - 1]) + '”' : 'no memories of you') + '</i></div>';
    }).join('');
    const model = (data.model || g.dialogue.stats.model || 'Workers AI').split('/').pop();
    const llm = data.fallback ? 'Canned ending (the LLM was unavailable)' : 'Written live by ' + esc(model) + ' from ' + memCount + ' memories in ' + data.ms + 'ms';
    this.cardEl.className = kind;
    this.cardEl.innerHTML =
      '<div class="e-kind">' + (kind === 'good' ? '★ GOOD ENDING ★' : 'BAD ENDING') + '</div>' +
      '<h2>' + esc(data.title) + '</h2>' +
      '<p class="e-epi">“' + esc(data.epilogue) + '”<span>— Biscuit, Mags &amp; Quill</span></p>' +
      '<div class="e-stats"><span>😇 ' + s.deeds.good + ' kind deeds</span><span>😈 ' + s.deeds.mean + ' mean deeds</span><span>🏆 ' + wins + ' minigames won</span><span>🔨 ' + s.chaos.bonks + ' bonks</span></div>' +
      '<div class="e-mems">' + mems + '</div>' +
      '<div class="e-llm">🧠 ' + llm + '</div>' +
      '<div class="e-btns">' +
      (kind === 'good'
        ? '<button data-act="keep">Keep playing</button><button data-act="new" class="ghost">Start a new story</button>'
        : '<button data-act="chance">Ask for one more chance</button><button data-act="new" class="ghost">Take the ferry (start over)</button>') +
      '</div>';
    this.cardEl.hidden = false;
    for (const b of this.cardEl.querySelectorAll('button')) b.addEventListener('click', () => this.close(b.dataset.act));
  }

  async close(act) {
    const g = this.game;
    if (act === 'new') {
      resetState();
      location.reload();
      return;
    }
    this.cardEl.hidden = true;
    await this.fade(true, 600);
    if (act === 'chance') {
      // they soften a little (to "wary"), and the bad ending can happen again if you earn it again
      for (const id of NPC_IDS) state.affinity[id] = Math.max(state.affinity[id], -4);
      state.ending = null;
      saveState();
      g.ui.renderRelations();
      g.ui.log('system', 'The villagers agree to give you one more chance. Make it count.');
    }
    // back to a sunny day (and back from the ferry, if you sailed)
    this.returnFromFerry();
    this.setMood('day', 0.05);
    this.lampsOut = false;
    this.fxOn = false;
    this.rainTarget = 0;
    this.rainMat.uniforms.uOpacity.value = 0;
    this.lanterns = [];
    this.lanternMesh.count = 0;
    this.rockets = [];
    this.sp.life.fill(0);
    this.sp.alpha.fill(0);
    this.shot = null;
    this.musicScene = null;
    this.narrEl.hidden = true;
    this.subEl.innerHTML = '';
    document.body.classList.remove('cine', 'ending-good', 'ending-bad');
    const cam = g.cam;
    cam.yaw = 0;
    cam.pitch = 0.42;
    cam.target.set(g.player.pos.x, 1.3, g.player.pos.z);
    for (const n of g.npcList) Object.assign(n, { hostSpot: null, goal: null, busyUntil: g.time + 3, turnAwayUntil: 0 });
    g.cutscene = false;
    this.playing = false;
    g.ui.renderQuests();
    g.ui.toast(act === 'chance' ? 'The next morning... the sun is back. One more chance.' : 'The next morning... the meadow is all yours.', 3500);
    await this.fade(false, 900);
  }
}
