// The two endings. When all three villagers adore you (7 or more) the good ending plays; when all three
// are upset with you (-6 or less) the bad one does. They gather in the plaza and the LLM writes the
// finale (/api/ending) from everything they remember about you: one call, three speeches, one farewell.
import * as THREE from 'three';
import { state, saveState, resetState, NPC_IDS } from './state.js';
import { ENDING_RULES } from './minigame-data.js';
import { sfx } from './audio.js';
import { toon, mesh } from './toon.js';

const NAMES = { biscuit: 'Biscuit', mags: 'Mags', quill: 'Quill' };
const SPOTS = { biscuit: [-2.4, 4.9], mags: [0, 4.3], quill: [2.4, 4.9] };
const PLAYER_SPOT = [0, 8.2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const LANTERN_GEO = new THREE.CylinderGeometry(0.16, 0.12, 0.32, 8);
const CONFETTI = ['#ff6fae', '#ffd23f', '#7dfcff', '#8c9eff', '#6bcb77'];

// used only if the server can't be reached at all (the server has its own canned endings)
const OFFLINE = {
  good: {
    title: 'The Lantern Festival',
    lines: [
      { speaker: 'biscuit', say: "You're family now, sweet pea!", emotion: 'love' },
      { speaker: 'mags', say: "You're alright, kid. Better than alright.", emotion: 'smug' },
      { speaker: 'quill', say: "A 100 percent chance you're our favorite visitor!", emotion: 'excited' },
    ],
    epilogue: "We'll keep a lantern lit for you, always.",
  },
  bad: {
    title: 'The Evening Ferry',
    lines: [
      { speaker: 'biscuit', say: 'I really wanted us to be friends...', emotion: 'sad' },
      { speaker: 'mags', say: 'Ferry leaves at sundown, kid. Be on it.', emotion: 'annoyed' },
      { speaker: 'quill', say: "Th-this is probably for the best. Goodbye.", emotion: 'sad' },
    ],
    epilogue: 'If you ever truly change, the ferry runs both ways.',
  },
};

export class Endings {
  constructor(game) {
    this.game = game;
    this.queued = null;
    this.playing = false;
    this.camFocus = null;
    this.camDist = null;
    this.lanterns = [];
    const make = (id, hidden = true) => {
      const e = document.createElement('div');
      e.id = id;
      e.hidden = hidden;
      document.body.appendChild(e);
      return e;
    };
    this.fadeEl = make('ending-fade', false);
    this.captionEl = make('ending-caption');
    this.cardEl = make('ending-card');
  }

  // how close you are to each ending (shown in the quests panel)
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
    this.game.ui.toast(kind === 'good' ? '💖 All three villagers adore you... something is happening in the plaza!' : '💔 All three villagers are upset with you... they are gathering in the plaza.', 4500);
  }

  update(dt) {
    const g = this.game;
    if (this.queued && g.time > this.queued.at && !g.minigames.active && !g.dialogue.inFlight && !g.dialogue.pending.length && !g.typing) {
      const k = this.queued.kind;
      this.queued = null;
      this.play(k);
    }
    for (const l of this.lanterns) {
      l.obj.position.y += l.vy * dt;
      l.obj.position.x += Math.sin(g.time * 0.8 + l.ph) * 0.25 * dt;
      l.obj.rotation.y += dt * 0.5;
    }
    this.lanterns = this.lanterns.filter((l) => {
      if (l.obj.position.y < 45) return true;
      l.obj.parent?.remove(l.obj);
      return false;
    });
  }

  async play(kind) {
    if (this.playing) return;
    const g = this.game;
    const ui = g.ui;
    const d = g.dialogue;
    this.playing = true;
    g.cutscene = true;
    g.minigames.closeMenu();
    state.ending = kind;
    state.endings[kind] = (state.endings[kind] || 0) + 1;
    saveState();

    // ask the LLM right away; the fade and the gathering hide the wait
    const turn = { id: ++d.turnId, kind: 'ending', endingKind: kind, t0: performance.now(), flags: [], reactions: [] };
    ui.devTurn(turn);
    ui.llmStatus('thinking');
    const wins = Object.fromEntries(NPC_IDS.map((id) => [id, 0]));
    for (const [gid, rec] of Object.entries(state.minigames)) {
      const host = { muffin_catch: 'biscuit', special_delivery: 'biscuit', taste_test: 'biscuit', weed_whack: 'mags', mallet_duel: 'mags', tall_tale: 'mags', spring_boots: 'quill', tower_stack: 'quill', invention_pitch: 'quill' }[gid];
      if (host) wins[host] += rec.wins || 0;
    }
    const payload = {
      kind,
      player: { name: state.playerName },
      npcs: d.npcPayload(new Set()),
      stats: { good: state.deeds.good, mean: state.deeds.mean, ...state.chaos, quests: state.quests, wins },
    };
    const req = fetch('/api/ending', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }).then((r) =>
      r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))
    );
    req.catch(() => {});

    await this.fade(true);
    this.stage(kind);
    this.caption(kind === 'good' ? 'The whole village has gathered in the plaza...' : 'The villagers are waiting for you in the plaza...');
    await this.fade(false);
    for (const id of NPC_IDS) ui.thinking(id, true);

    let data;
    try {
      data = await req;
    } catch (err) {
      turn.error = String(err.message || err);
      data = { ...OFFLINE[kind], fallback: true, notes: ['client:offline'] };
    }
    for (const id of NPC_IDS) ui.thinking(id, false);
    turn.result = data;
    turn.flags.push(...(data.notes || []));
    turn.ms = Math.round(performance.now() - turn.t0);
    d.stats.calls++;
    if (data.fallback) d.stats.fallbacks++;
    else d.stats.lastMs = data.ms;
    ui.devTurn(turn);
    ui.llmStatus(data.fallback ? 'fallback' : 'ok');

    this.caption(data.title);
    if (kind === 'good') this.celebrate();
    else sfx.bad();
    for (const line of data.lines) {
      const n = g.npcs[line.speaker];
      if (!n) continue;
      n.setEmotion(line.emotion, 40);
      n.play(kind === 'good' ? 'jump' : 'shake_head');
      ui.say(line.speaker, line.say);
      d.transcript.push({ who: line.speaker, text: line.say });
      await sleep(2200 + line.say.length * 55);
    }
    for (const n of g.npcList) {
      if (kind === 'good') n.play('dance');
      else n.turnAwayUntil = g.time + 60;
    }
    await sleep(1400);
    this.showCard(kind, data);
  }

  // everyone to the plaza, facing the player; the camera looks over the player's shoulder
  stage(kind) {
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
      Object.assign(n, { goal: null, partner: null, followUntil: 0, goalMode: 'walk', anim: null, yaw: 0, busyUntil: g.time + 999, turnAwayUntil: 0 });
      n.rig.mallet.visible = false;
      n.hostSpot = n.pos.clone();
    }
    g.cam.yaw = 0;
    g.cam.pitch = 0.3;
    this.camFocus = new THREE.Vector3(0, 1.5, 6.4);
    this.camDist = 8.5;
    g.cam.target.copy(this.camFocus);
    document.body.classList.add('ending-' + kind);
  }

  celebrate() {
    const g = this.game;
    const mat = toon('#ffb347', { emissive: '#ff7a00', emissiveIntensity: 0.9 });
    for (let i = 0; i < 36; i++) {
      const l = mesh(LANTERN_GEO, mat, { cast: false });
      const a = Math.random() * Math.PI * 2;
      const r = rand(2.5, 14);
      l.position.set(Math.cos(a) * r, rand(-1, 2.5), 4 + Math.sin(a) * r * 0.8);
      g.scene.add(l);
      this.lanterns.push({ obj: l, vy: rand(0.5, 1.1), ph: rand(0, 6) });
    }
    let k = 0;
    const iv = setInterval(() => {
      g.fx.burst(new THREE.Vector3(rand(-5, 5), rand(3, 5), rand(2, 8)), { count: 16, color: CONFETTI[k % CONFETTI.length], speed: 3, up: 2, gravity: 4, life: 1.4 });
      sfx.pop();
      if (++k > 14) clearInterval(iv);
    }, 280);
  }

  caption(text) {
    this.captionEl.textContent = text;
    this.captionEl.hidden = false;
  }

  fade(on) {
    this.fadeEl.classList.toggle('on', on);
    return sleep(700);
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

  close(act) {
    const g = this.game;
    if (act === 'new') {
      resetState();
      location.reload();
      return;
    }
    if (act === 'chance') {
      // they soften a little (to "wary"), and the bad ending can happen again if you earn it again
      for (const id of NPC_IDS) state.affinity[id] = Math.max(state.affinity[id], -4);
      state.ending = null;
      saveState();
      g.ui.renderRelations();
      g.ui.log('system', 'The villagers agree to give you one more chance. Make it count.');
    }
    this.cardEl.hidden = true;
    this.captionEl.hidden = true;
    document.body.classList.remove('ending-good', 'ending-bad');
    this.camFocus = null;
    this.camDist = null;
    for (const n of g.npcList) Object.assign(n, { hostSpot: null, busyUntil: g.time + 3, turnAwayUntil: 0 });
    g.cutscene = false;
    this.playing = false;
    g.ui.renderQuests();
  }
}
