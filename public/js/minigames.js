// Minigames: three per villager, opened with G next to them.
//  - Action games (catch, delivery, weeds, duel, spring boots, stacker) are played in the 3D world and
//    end with an outcome: win, lose, quit, or sabotage (each game has a mean way to ruin it).
//  - Contests (taste test, tall tale, invention pitch) are judged by the LLM itself: the player types an
//    entry and the host answers in character with a 1-10 rating.
// Either way the result is sent to /api/react as an event, so the host reacts in their own words and the
// relationship moves. The server fixes the direction (a win can't hurt, sabotage can't help); the LLM
// decides how far. See HOW_IT_WORKS.md, section 14.
import * as THREE from 'three';
import { MINIGAMES, GAMES_BY_HOST, fill } from './minigame-data.js';
import { state, saveState } from './state.js';
import { sfx } from './audio.js';
import { makeMuffin, HOMES, MEADOW_R } from './world.js';
import { toon, noOutline, mesh } from './toon.js';

const NAMES = { biscuit: 'Biscuit', mags: 'Mags', quill: 'Quill' };
const COOLDOWN = 30; // seconds before the same game can be played again
const LEASH = 20; // wander this far from an action game and it counts as quitting
const REFUSE = {
  biscuit: "M-maybe another time, okay? I don't really feel like playing with you right now.",
  mags: 'Not with you, kid. Not today.',
  quill: "S-sorry. Statistically, I'm too busy. For you. Right now.",
};
const GIVE_UP = {
  biscuit: "Oh! That's okay, sweet pea. Maybe next time!",
  mags: 'Hm. Suit yourself.',
  quill: 'O-oh. We can, um, finish later. Maybe.',
};
const TOPIC_LABEL = { taste_test: "Today's flavor", tall_tale: "Mags's tale", invention_pitch: "Quill's problem" };
const UP = new THREE.Vector3(0, 1, 0);
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const xz = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const tmp = new THREE.Vector3();

const RING_GEO = new THREE.RingGeometry(0.5, 0.72, 28);
const BEAM_GEO = new THREE.CylinderGeometry(0.8, 0.8, 3.2, 20, 1, true);
const WEED_GEO = new THREE.ConeGeometry(0.07, 0.45, 5);
const BOOT_GEO = new THREE.TorusGeometry(0.1, 0.028, 6, 14);
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const STACK_COLORS = ['#ff6b6b', '#ffd93d', '#6bcb77', '#4d96ff', '#c77dff', '#ff9f45'];

function glow(color, opacity) {
  return noOutline(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
}

export class Minigames {
  constructor(game) {
    this.game = game;
    this.active = null;
    this.cool = {};
    this.leftovers = []; // debris and splats that keep flying after their game ends
    this.hudT = 0;
    const make = (id) => {
      const e = document.createElement('div');
      e.id = id;
      e.hidden = true;
      document.body.appendChild(e);
      return e;
    };
    this.menuEl = make('mg-menu');
    this.hudEl = make('mg-hud');
    this.bannerEl = make('mg-banner');
    this.contestEl = make('mg-contest');
    addEventListener('keydown', (e) => this.menuKey(e), true);
  }

  // ---------- menu ----------
  coolLeft(id) {
    return Math.max(0, Math.ceil((this.cool[id] || 0) - this.game.time));
  }

  openMenu(npc) {
    if (this.active || this.game.cutscene) return;
    if ((state.affinity[npc.id] || 0) <= -6) {
      npc.setEmotion('annoyed', 3);
      this.speak(npc.id, REFUSE[npc.id]);
      return;
    }
    this.menuHost = npc;
    this.game.typing = true;
    const rows = GAMES_BY_HOST[npc.id]
      .map((id, i) => {
        const g = MINIGAMES[id];
        const rec = state.minigames[id] || {};
        const wait = this.coolLeft(id);
        return (
          '<button class="mg-opt" data-id="' + id + '"' + (wait ? ' disabled' : '') + '>' +
          '<span class="key">' + (i + 1) + '</span><span class="ic">' + g.icon + '</span>' +
          '<span class="body"><span><b>' + esc(g.name) + '</b>' + (g.type === 'contest' ? ' <span class="tag">judged by the LLM</span>' : '') + '</span>' +
          '<span class="bl">' + esc(g.blurb) + '</span><span class="mean">😈 ' + esc(g.mean) + '</span></span>' +
          '<span class="rec">' + (wait ? 'again in ' + wait + 's' : rec.wins ? '🏆 ×' + rec.wins : '') + '</span></button>'
        );
      })
      .join('');
    this.menuEl.className = npc.id;
    this.menuEl.innerHTML =
      '<div class="mg-title">Play with ' + NAMES[npc.id] + '</div>' +
      '<div class="mg-sub">Win to warm their heart, or ruin it on purpose. Either way, they will remember.</div>' +
      rows +
      '<div class="mg-foot"><b>1</b> <b>2</b> <b>3</b> choose · <b>Esc</b> close</div>';
    this.menuEl.hidden = false;
    for (const b of this.menuEl.querySelectorAll('.mg-opt')) b.addEventListener('click', () => this.choose(b.dataset.id));
  }

  closeMenu() {
    if (this.menuEl.hidden) return;
    this.menuEl.hidden = true;
    this.game.typing = false;
    this.menuHost = null;
  }

  menuKey(e) {
    if (this.menuEl.hidden) return;
    const k = e.key.toLowerCase();
    if (k === 'escape' || k === 'g') this.closeMenu();
    else if (k >= '1' && k <= '3') {
      const id = GAMES_BY_HOST[this.menuHost.id][Number(k) - 1];
      if (id && !this.coolLeft(id)) this.choose(id);
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  choose(id) {
    const host = this.menuHost;
    this.closeMenu();
    if (!host || this.coolLeft(id)) return;
    this.start(id);
  }

  // ---------- running a game ----------
  start(id) {
    const def = MINIGAMES[id];
    const host = this.game.npcs[def.host];
    const m = { id, def, G: GAMES[id], host, t: 0, score: 0, goal: 1, their: 0, timeLeft: null, help: '' };
    this.active = m;
    Object.assign(host, { goal: null, partner: null, followUntil: 0, turnAwayUntil: 0 });
    this.game.dialogue.cancelBanter([host.id]);
    host.setEmotion('excited', 3);
    sfx.pop();
    if (def.type === 'contest') return this.openContest(m);
    m.G.start.call(this, m);
    this.speak(host.id, fill(def.intro, { to: m.to ? NAMES[m.to] : 'a neighbor' }));
    this.hudEl.className = host.id;
    this.hudEl.hidden = false;
    this.renderHud(m);
  }

  // Canned host lines: instant, and added to the transcript so the LLM knows they were said.
  speak(id, text) {
    this.game.ui.say(id, text);
    this.game.dialogue.transcript.push({ who: id, text });
  }

  renderHud(m) {
    const time = m.timeLeft == null ? '' : ' · ⏱ ' + Math.ceil(m.timeLeft) + 's';
    this.hudEl.innerHTML =
      '<div class="mg-h1">' + m.def.icon + ' ' + esc(m.def.name) + ' <span class="with">with ' + NAMES[m.host.id] + '</span></div>' +
      '<div class="mg-h2">' + m.G.status.call(this, m) + time + '</div>' +
      '<div class="mg-h3">' + m.help + ' · <b>Esc</b> quit · <span class="mean">😈 ' + esc(m.def.mean) + '</span></div>';
  }

  update(dt, t) {
    this.updateLeftovers(dt);
    const m = this.active;
    if (!m || m.over) return;
    m.t += dt;
    const host = m.host;
    host.busyUntil = Math.max(host.busyUntil, t + 2);
    host.wanderAt = Math.max(host.wanderAt, t + 6);
    host.hostSpot = m.hostSpot || null;
    if (m.contest) return this.updateContest(m, t);
    if (m.timeLeft != null) {
      m.timeLeft -= dt;
      if (m.timeLeft <= 0) {
        m.timeLeft = 0;
        return m.G.timeout ? m.G.timeout.call(this, m) : this.finish('lose');
      }
    }
    m.G.update?.call(this, m, dt, t);
    if (this.active !== m) return;
    if (!m.G.noLeash && xz(this.game.player.pos, m.center || host.pos) > LEASH) {
      this.game.ui.toast('You wandered off...');
      return this.finish('quit');
    }
    if ((this.hudT -= dt) < 0) {
      this.hudT = 0.1;
      this.renderHud(m);
    }
  }

  // Every action game ends here. The outcome goes to the LLM as a 'minigame' event.
  finish(outcome, { how = null } = {}) {
    const m = this.active;
    if (!m || m.over) return;
    m.over = true;
    this.active = null;
    const rec = (state.minigames[m.id] ||= { plays: 0, wins: 0, best: 0 });
    const repeat = rec.wins; // earlier wins of this same game: the 3rd+ win is less special
    rec.plays++;
    if (outcome === 'win') rec.wins++;
    rec.best = Math.max(rec.best || 0, m.score);
    saveState();
    this.cool[m.id] = this.game.time + (outcome === 'quit' ? 8 : COOLDOWN);
    m.G.cleanup?.call(this, m);
    m.host.hostSpot = null;
    m.host.busyUntil = this.game.time + 4;
    this.hudEl.hidden = true;
    this.banner(outcome, m);
    this.game.emit({ type: 'minigame', target: m.host.id, game: m.id, outcome, how, score: m.score, goal: m.goal, their: m.their, to: m.to || null, repeat });
    this.game.ui.renderQuests();
  }

  banner(outcome, m) {
    const T = { win: '🏆 You won!', lose: 'Not this time...', quit: 'You gave up', sabotage: '😈 Sabotage!' };
    this.bannerEl.className = outcome;
    this.bannerEl.innerHTML = '<b>' + T[outcome] + '</b><span>' + esc(m.def.name) + ' · ' + NAMES[m.host.id] + ' will remember this</span>';
    this.bannerEl.hidden = false;
    clearTimeout(this.bannerT);
    this.bannerT = setTimeout(() => (this.bannerEl.hidden = true), 2600);
    if (outcome === 'win') sfx.good();
    else if (outcome === 'sabotage') sfx.bad();
    else sfx.drop();
  }

  // ---------- hooks called by main.js ----------
  live() {
    const m = this.active;
    return m && !m.over && !m.contest ? m : null;
  }
  get freeze() {
    return !!this.live()?.freeze;
  }
  get camFocus() {
    return this.live()?.camFocus || null;
  }
  get camDist() {
    return this.live()?.camDist || null;
  }
  hint() {
    const m = this.live();
    return m ? m.help + ' · <b>Esc</b> quit' : null;
  }
  // F swing. true = the game used it (a weed got bonked), so nothing else gets hit.
  swing(front) {
    const m = this.live();
    return !!(m && m.G.swing?.call(this, m, front));
  }
  // A mallet bonk or head stomp on a villager. true = the game handled it completely (duel points).
  intercept(kind, npc, dir) {
    const m = this.live();
    return !!(m && m.G.intercept?.call(this, m, kind, npc, dir));
  }
  // The player bonked, stomped or hit the host with something. true = that ruined the game (sabotage),
  // so main.js skips the ordinary 'bonk' event: the sabotage event already tells the story.
  hurt(kind, npc) {
    const m = this.live();
    if (!m || npc !== m.host) return false;
    const r = m.G.hurt?.call(this, m, kind);
    if (r !== undefined) return r;
    this.finish('sabotage', { how: 'bonked_host' });
    return true;
  }
  npcHitPlayer(npc) {
    const m = this.live();
    return !!(m && m.G.npcHit?.call(this, m, npc));
  }
  give(it, npc) {
    const m = this.live();
    m?.G.give?.call(this, m, it, npc);
  }
  eat(it) {
    const m = this.live();
    return !!(m && m.G.eat?.call(this, m, it));
  }
  pondSplash(it) {
    const m = this.live();
    return !!(m && m.G.pondSplash?.call(this, m, it));
  }
  land(pos) {
    const m = this.live();
    return !!m?.G.land?.call(this, m, pos);
  }
  trample(n) {
    const m = this.live();
    return !!(m && m.G.trample?.call(this, m, n));
  }
  towerToppled() {
    const m = this.live();
    if (!m || m.host.id !== 'quill') return false;
    this.finish('sabotage', { how: 'toppled' });
    return true;
  }
  key(k) {
    const m = this.live();
    if (!m) return false;
    if (k === 'escape') {
      this.speak(m.host.id, GIVE_UP[m.host.id]);
      this.finish('quit');
      return true;
    }
    return !!m.G.key?.call(this, m, k);
  }

  // ---------- contests (judged by the LLM) ----------
  openContest(m) {
    m.contest = true;
    const def = m.def;
    const rec = (state.minigames[m.id] ||= { plays: 0, wins: 0, best: 0 });
    do m.topic = Math.floor(Math.random() * def.topics.length);
    while (def.topics.length > 1 && m.topic === rec.lastTopic);
    rec.lastTopic = m.topic;
    const topic = def.topics[m.topic];
    this.speak(m.host.id, fill(def.intro, { topic }));
    this.contestShown = m;
    this.contestEl.className = m.host.id;
    const host = NAMES[m.host.id];
    // spell out what the judge wants: the same criteria the LLM is given, in player terms
    this.contestEl.innerHTML =
      '<div class="mg-c-head">' + def.icon + ' ' + esc(def.name) + ' <span>with ' + host + '</span></div>' +
      '<div class="mg-c-topic"><span>' + TOPIC_LABEL[m.id] + '</span>' + esc(topic) + '</div>' +
      '<div class="mg-c-look"><b>' + host + ' is looking for</b><ul>' + def.looking.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div>' +
      '<form class="mg-c-form"><textarea maxlength="180" rows="3" placeholder="' + esc(fill(def.prompt, { topic })) + '"></textarea>' +
      '<div class="mg-c-meta"><button type="button" class="mg-c-ex">💡 Show an example</button><span class="mg-c-count">0 / 180</span></div>' +
      '<div class="mg-c-ex-text" hidden>“' + esc(def.example) + '”</div>' +
      '<div class="mg-c-btns"><button type="submit">Submit (Enter)</button><button type="button" class="ghost">Never mind (Esc)</button></div></form>' +
      '<div class="mg-c-rules">' + host + ' judges it live (LLM) on 🎨 <b>creativity</b> (counts most), ✍️ <b>detail</b> and 💛 <b>kindness</b>. <b>7 or more out of 10 wins</b>: one full, on-topic sentence with a fun touch usually does it.</div>' +
      '<div class="mg-c-tip">😈 ' + esc(def.mean) + '</div>';
    this.contestEl.hidden = false;
    this.game.typing = true;
    const ta = this.contestEl.querySelector('textarea');
    this.contestEl.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      this.submitContest(m, ta.value);
    });
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.submitContest(m, ta.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.cancelContest(m);
      }
    });
    this.contestEl.querySelector('.ghost').addEventListener('click', () => this.cancelContest(m));
    const count = this.contestEl.querySelector('.mg-c-count');
    ta.addEventListener('input', () => (count.textContent = ta.value.length + ' / 180'));
    this.contestEl.querySelector('.mg-c-ex').addEventListener('click', (e) => {
      this.contestEl.querySelector('.mg-c-ex-text').hidden = false;
      e.currentTarget.hidden = true;
      ta.focus();
    });
    setTimeout(() => ta.focus(), 30);
  }

  submitContest(m, raw) {
    if (m.submitted || this.active !== m) return;
    const text = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 180);
    const ta = this.contestEl.querySelector('textarea');
    if (!text) {
      ta.classList.remove('shake');
      void ta.offsetWidth;
      ta.classList.add('shake');
      return;
    }
    m.submitted = true;
    m.waitUntil = this.game.time + 25;
    ta.blur();
    this.game.typing = false;
    for (const el of this.contestEl.querySelectorAll('.mg-c-look, .mg-c-rules')) el.remove();
    const judging = document.createElement('div');
    judging.innerHTML = '<div class="mg-c-entry">“' + esc(text) + '”</div><div class="mg-c-wait">⚖️ ' + NAMES[m.host.id] + ' is judging <span class="dots"><i></i><i></i><i></i></span></div>';
    this.contestEl.querySelector('form').replaceWith(judging);
    this.game.ui.say('player', text);
    this.game.dialogue.playerSaid(text);
    const sent = this.game.emit({ type: 'contest', target: m.host.id, game: m.id, topic: m.topic, text });
    if (sent === false) this.contestDone(m, null);
  }

  cancelContest(m) {
    if (this.active !== m || m.submitted) return;
    m.over = true;
    this.active = null;
    this.contestEl.hidden = true;
    this.game.typing = false;
    this.cool[m.id] = this.game.time + 8;
    this.speak(m.host.id, GIVE_UP[m.host.id]);
  }

  updateContest(m, t) {
    if (m.submitted && t > m.waitUntil) this.contestDone(m, null);
  }

  // dialogue.js calls this when the host's reply (with its rating) arrives
  onRating(r) {
    const m = this.active;
    if (m?.contest && m.submitted && m.def.host === r.npc) this.contestDone(m, r);
  }
  contestFailed() {
    const m = this.active;
    if (m?.contest && m.submitted) this.contestDone(m, null);
  }

  contestDone(m, r) {
    if (m.over) return;
    m.over = true;
    this.active = null;
    const rating = r?.rating || 0;
    const rec = (state.minigames[m.id] ||= { plays: 0, wins: 0, best: 0 });
    rec.plays++;
    if (rating >= 7) rec.wins++;
    rec.best = Math.max(rec.best || 0, rating);
    if (rating >= 7) state.deeds.good++;
    else if (r && rating <= 2 && r.affinity_change < 0) state.deeds.mean++;
    saveState();
    this.game.ui.renderKarma();
    this.game.ui.renderQuests();
    this.cool[m.id] = this.game.time + COOLDOWN;
    const wait = this.contestEl.querySelector('.mg-c-wait');
    if (wait) {
      if (!r) wait.textContent = NAMES[m.host.id] + ' got distracted. No score this time.';
      else {
        const verdict = rating >= 9 ? 'A masterpiece!' : rating >= 7 ? 'Loved it!' : rating >= 4 ? 'It was... fine.' : 'Ouch.';
        wait.className = 'mg-c-score ' + (rating >= 7 ? 'win' : rating >= 4 ? 'ok' : 'lose');
        const sc = r.scores;
        wait.innerHTML =
          '<div class="stars">' + '★'.repeat(rating) + '<span>' + '★'.repeat(10 - rating) + '</span></div><b>' + rating + '/10</b> · ' + verdict +
          (sc ? '<div class="subs">🎨 creativity ' + sc.creativity + '/5 · ✍️ detail ' + sc.effort + '/5 · 💛 kindness ' + sc.kindness + '/5</div>' : '') +
          (r.tip ? '<div class="mg-c-advice"><b>💡 ' + NAMES[m.host.id] + "'s tip</b> " + esc(r.tip) + '</div>' : '') +
          '<div class="mg-c-close">click to close</div>';
      }
    }
    if (rating >= 7) sfx.good();
    else if (r && rating <= 3) sfx.bad();
    const hide = () => {
      if (this.contestShown === m) this.contestEl.hidden = true;
    };
    this.contestEl.onclick = hide;
    setTimeout(hide, r?.tip ? 11000 : 6500);
  }

  // ---------- helpers ----------
  add(obj) {
    this.game.scene.add(obj);
    return obj;
  }
  remove(obj) {
    obj?.parent?.remove(obj);
  }
  later(objs, secs) {
    setTimeout(() => {
      for (const o of objs) {
        if (!o.parent) continue;
        this.game.fx.burst(o.position, { count: 5, color: '#ffffff', speed: 1, up: 1.5, life: 0.4 });
        this.remove(o);
      }
    }, secs * 1000);
  }
  clearSpot(x, z, r = 0.6) {
    const W = this.game.world;
    if (Math.hypot(x, z) > MEADOW_R - 2 || W.pond.contains(x, z) || W.garden.inBed(x, z, 1)) return false;
    for (const c of W.colliders) {
      if (!c.active) continue;
      const hit = c.kind === 'cyl' ? Math.hypot(x - c.x, z - c.z) < c.r + r : Math.abs(x - c.x) < c.hw + r && Math.abs(z - c.z) < c.hd + r;
      if (hit) return false;
    }
    return true;
  }
  findSpots(center, rMin, rMax, { clear = 0.6, sep = 1.2, n = 30, ok = () => true } = {}) {
    const out = [];
    for (let i = 0; i < 500 && out.length < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = rand(rMin, rMax);
      const p = v3(center.x + Math.cos(a) * r, 0, center.z + Math.sin(a) * r);
      if (!this.clearSpot(p.x, p.z, clear) || !ok(p) || out.some((q) => xz(p, q) < sep)) continue;
      out.push(p);
    }
    return out;
  }
  toss(obj, vel, life = 2.5, spin = 6) {
    this.leftovers.push({ obj, vel, life, s0: obj.scale.clone(), ang: v3(rand(-spin, spin), rand(-spin, spin), rand(-spin, spin)) });
  }
  updateLeftovers(dt) {
    this.leftovers = this.leftovers.filter((d) => {
      d.life -= dt;
      d.vel.y -= 22 * dt;
      const p = d.obj.position;
      p.addScaledVector(d.vel, dt);
      d.obj.rotation.x += d.ang.x * dt;
      d.obj.rotation.y += d.ang.y * dt;
      d.obj.rotation.z += d.ang.z * dt;
      if (p.y < 0.15) {
        p.y = 0.15;
        d.vel.multiplyScalar(0.5);
        d.vel.y = Math.abs(d.vel.y) * 0.3;
        d.ang.multiplyScalar(0.6);
      }
      if (d.life < 0.4) d.obj.scale.copy(d.s0).multiplyScalar(Math.max(0.01, d.life / 0.4));
      if (d.life > 0) return true;
      this.remove(d.obj);
      return false;
    });
  }
}

// ---------- the action games ----------
// Each entry: start(m), status(m) for the HUD, and optional update/timeout/key/swing/intercept/hurt/
// npcHit/give/eat/pondSplash/land/trample/cleanup hooks. All run with "this" = the Minigames controller.
const GAMES = {
  // 🧁 Biscuit tosses muffins in arcs; a pink ring shows where each will land.
  muffin_catch: {
    start(m) {
      Object.assign(m, { goal: 8, total: 12, tossed: 0, next: 1.4, flying: [] });
      m.hostSpot = HOMES.biscuit.clone();
      m.center = m.hostSpot.clone();
      m.spots = this.findSpots(m.hostSpot, 3, 7.5, { clear: 0.7, sep: 0.9, n: 40, ok: (p) => p.x > m.hostSpot.x + 1 });
      if (m.spots.length < 6) m.spots = this.findSpots(this.game.player.pos, 1.5, 5, { n: 30 });
      m.help = 'Run under the muffins to catch them';
    },
    status(m) {
      return '🧁 ' + m.score + '/' + m.goal + ' caught · ' + (m.total - m.tossed) + ' left to toss';
    },
    update(m, dt) {
      const P = this.game.player;
      if ((m.next -= dt) <= 0 && m.tossed < m.total && xz(m.host.pos, m.hostSpot) < 1.5) {
        m.next = Math.max(1.05, 1.7 - m.tossed * 0.06);
        tossMuffin.call(this, m);
      }
      const chest = tmp.set(P.pos.x, P.pos.y + 0.8, P.pos.z);
      for (const f of [...m.flying]) {
        f.u = Math.min(1, f.u + dt / f.T);
        f.obj.position.lerpVectors(f.from, f.to, f.u);
        f.obj.position.y += 4 * f.h * f.u * (1 - f.u);
        f.obj.rotation.x += dt * 7;
        const s = 1.6 - f.u * 0.9;
        f.ring.scale.set(s, s, s);
        f.ring.material.opacity = 0.3 + f.u * 0.6;
        const caught = f.u > 0.3 && f.obj.position.distanceTo(chest) < 1.1;
        if (!caught && f.u < 1) continue;
        m.flying.splice(m.flying.indexOf(f), 1);
        this.remove(f.ring);
        this.remove(f.obj);
        if (caught) {
          m.score++;
          sfx.pickup();
          this.game.fx.burst(f.obj.position, { count: 8, color: '#ffd1e8', speed: 1.5, up: 2, life: 0.5 });
          this.game.ui.float('player', '+1 🧁', 'up');
        } else {
          sfx.drop();
          this.game.fx.burst(f.obj.position, { count: 10, color: '#a0612b', speed: 2, up: 1.5, life: 0.5 });
        }
      }
      if (m.score >= m.goal) return this.finish('win');
      if (m.score + (m.total - m.tossed) + m.flying.length < m.goal) this.finish('lose');
    },
    key(m, k) {
      if (k !== 'q') return false;
      const P = this.game.player;
      sfx.eat();
      this.game.fx.burst(tmp.set(P.pos.x, P.pos.y + 1.2, P.pos.z), { count: 14, color: '#a0612b', speed: 1.5 });
      this.game.ui.toast('You gobble the muffins instead of catching them!');
      this.finish('sabotage', { how: 'ate' });
      return true;
    },
    cleanup(m) {
      for (const f of m.flying) {
        this.remove(f.ring);
        this.toss(f.obj, v3(0, -1, 0), 0.6);
      }
    },
  },

  // 🧺 Carry a warm muffin to the farther neighbor before the timer runs out.
  special_delivery: {
    noLeash: true,
    start(m) {
      const P = this.game.player;
      const items = this.game.items;
      const dist = (id) => xz(this.game.npcs[id].pos, P.pos);
      m.to = dist('mags') > dist('quill') ? 'mags' : 'quill';
      m.timeLeft = 45;
      if (P.holding) items.drop(P);
      m.muffin = items.spawn('muffin', P.pos);
      items.pickUp(m.muffin, P);
      m.muffin.delivery = true;
      m.marker = this.add(makeMarker());
      m.help = 'Carry it to ' + NAMES[m.to] + ' and press <b>E</b> to hand it over';
    },
    status(m) {
      return '🧺 Deliver to ' + NAMES[m.to] + ' · ' + Math.round(xz(this.game.player.pos, this.game.npcs[m.to].pos)) + 'm away';
    },
    update(m, dt, t) {
      const n = this.game.npcs[m.to];
      m.marker.position.set(n.pos.x, n.pos.y + n.height + 1.05 + Math.sin(t * 4) * 0.12, n.pos.z);
      m.marker.rotation.y += dt * 2.5;
      const mu = m.muffin;
      if (mu.state === 'held' && Math.random() < dt * 4) {
        mu.obj.getWorldPosition(tmp);
        this.game.fx.burst(tmp.setY(tmp.y + 0.25), { count: 1, color: '#ffffff', speed: 0.15, up: 0.9, gravity: -0.4, life: 0.9, size: 0.7 });
      }
      if (mu.state === 'gone') this.finish('lose');
    },
    give(m, it, npc) {
      if (it !== m.muffin) return;
      if (npc.id === m.to) {
        m.score = 1;
        this.finish('win');
      } else if (npc === m.host) {
        this.speak(m.host.id, GIVE_UP[m.host.id]);
        this.finish('quit');
      } else this.finish('lose');
    },
    eat(m, it) {
      if (it !== m.muffin) return false;
      this.finish('sabotage', { how: 'ate_delivery' });
      return true;
    },
    pondSplash(m, it) {
      if (it !== m.muffin) return false;
      this.finish('sabotage', { how: 'dumped' });
      return true;
    },
    cleanup(m) {
      this.remove(m.marker);
      m.muffin.delivery = false;
    },
  },

  // 🌿 Weeds pop up between Mags's flowers. Bonk them before they spread; squash 4 flowers and it's over.
  weed_whack: {
    start(m) {
      // tuned to be forgiving: fewer weeds to pull, more time, weeds stay up longer, a wide swing,
      // and missed swings never hurt the flowers (only jumping into them does)
      Object.assign(m, { goal: 8, timeLeft: 40, weeds: [], next: 0.4, squashed: 0, gentle: true });
      m.hostSpot = v3(10.3, 0, -4.2);
      m.center = v3(15, 0, -4);
      const flowers = this.game.world.garden.flowers.map((f) => f.g.position);
      m.cands = [];
      for (const x of [12.8, 13.55, 14.3, 15.05, 15.8, 16.55, 17.3])
        for (const z of [-5.6, -4.8, -4.0, -3.2, -2.4]) if (flowers.every((p) => Math.hypot(p.x - x, p.z - z) > 0.5)) m.cands.push(v3(x, 0.2, z));
      m.help = '<b>F</b> bonk the weeds (or jump on them) · don\'t jump on the flowers';
    },
    status(m) {
      return '🌿 ' + m.score + '/' + m.goal + ' weeds' + (m.squashed ? ' · 🌷 ' + m.squashed + '/4 squashed' : '');
    },
    update(m, dt) {
      if ((m.next -= dt) <= 0 && m.weeds.length < 5) {
        m.next = rand(0.5, 0.9);
        const free = m.cands.filter((c) => m.weeds.every((w) => xz(w.pos, c) > 0.6) && xz(c, this.game.player.pos) > 0.7);
        if (free.length) {
          const pos = pick(free).clone();
          const obj = this.add(makeWeed());
          obj.position.copy(pos);
          obj.scale.setScalar(0.01);
          m.weeds.push({ pos, obj, t: 0, life: rand(6, 7.5) });
        }
      }
      for (const w of [...m.weeds]) {
        w.t += dt;
        const grow = Math.min(1, w.t / 0.25);
        w.obj.scale.setScalar(Math.max(0.01, grow * (1 + Math.sin(w.t * 9) * 0.06)));
        w.obj.rotation.y += dt * 0.6;
        if (w.t < w.life) continue;
        // too slow: it goes to seed
        m.weeds.splice(m.weeds.indexOf(w), 1);
        this.remove(w.obj);
        this.game.fx.burst(tmp.set(w.pos.x, 0.6, w.pos.z), { count: 8, color: '#d4c14a', speed: 1.2, up: 2, gravity: 2, life: 0.9 });
      }
      if (m.score >= m.goal) this.finish('win');
    },
    swing(m, front) {
      const P = this.game.player;
      let best = null;
      let bd = 1.6;
      for (const w of m.weeds) {
        const d = Math.min(xz(w.pos, front), xz(w.pos, P.pos) + 0.1);
        if (d < bd) {
          bd = d;
          best = w;
        }
      }
      if (!best) return false;
      pullWeed.call(this, m, best);
      return true;
    },
    land(m, pos) {
      let n = 0;
      for (const w of [...m.weeds]) if (xz(w.pos, pos) < 1.1) pullWeed.call(this, m, w), n++;
      return n > 0; // landing on a weed never squashes the flowers next to it
    },
    trample(m, n) {
      m.squashed += n;
      m.host.setEmotion('annoyed', 2);
      if (m.squashed >= 4) this.finish('sabotage', { how: 'trampled' });
      else this.game.ui.toast("Careful! Those are Mags's flowers. (" + m.squashed + '/4 squashed)');
      return true;
    },
    cleanup(m) {
      for (const w of m.weeds) this.remove(w.obj);
    },
  },

  // 🔨 A consensual foam-mallet duel: first to 3. Her wind-up is slow and wobbly, so you can dodge it.
  mallet_duel: {
    start(m) {
      Object.assign(m, { goal: 3, timeLeft: 60, iframes: 0 });
      m.center = m.host.pos.clone();
      m.host.goalMode = 'duel';
      m.host.duelCool = this.game.time + 1.8;
      m.host.rig.mallet.visible = true;
      m.help = '<b>F</b> bonk Mags · back off when she winds up';
    },
    status(m) {
      return '🔨 You ' + m.score + ' – ' + m.their + ' Mags · first to ' + m.goal;
    },
    update(m) {
      m.host.goalMode = 'duel';
      m.host.rig.mallet.visible = true;
      if (m.score >= m.goal) this.finish('win');
      else if (m.their >= m.goal) this.finish('lose');
    },
    timeout(m) {
      this.finish(m.score > m.their ? 'win' : 'lose');
    },
    intercept(m, kind, npc, dir) {
      if (npc !== m.host || (kind !== 'bonk' && kind !== 'stomp')) return false;
      const t = this.game.time;
      // she can't be hit again right away, and she won't flinch out of a wind-up
      if (t < m.iframes || npc.anim?.type === 'swing_slow') {
        sfx.drop();
        this.game.ui.float(npc.id, 'blocked!', 'mem');
        return true;
      }
      npc.onBonked(dir);
      sfx.bonk();
      this.game.fx.burst(tmp.set(npc.pos.x, npc.pos.y + npc.height, npc.pos.z), { count: 10, color: '#ffe34d', speed: 2, up: 2, life: 0.5 });
      m.score++;
      m.iframes = t + 1.6;
      npc.duelCool = t + 0.9;
      this.game.ui.float(npc.id, 'HIT! ' + m.score + '–' + m.their, 'up');
      return true;
    },
    npcHit(m, npc) {
      if (npc !== m.host) return false;
      m.their++;
      this.game.ui.float('player', 'OOF! ' + m.score + '–' + m.their, 'down');
      return true;
    },
    hurt(m, kind) {
      if (kind !== 'throw') return undefined;
      this.finish('sabotage', { how: 'cheated' });
      return true;
    },
    cleanup(m) {
      const h = m.host;
      h.goalMode = 'walk';
      h.anim = null;
      h.rig.mallet.visible = false;
      h.rig.mallet.rotation.x = -0.35;
    },
  },

  // 🦘 Spring boots: super-jump onto 6 glowing pads at different heights around the workshop.
  spring_boots: {
    start(m) {
      const P = this.game.player;
      m.timeLeft = 45;
      m.hostSpot = HOMES.quill.clone();
      m.center = v3(0.5, 0, 15);
      P.jumpVel = 14.5;
      m.boots = makeBoots();
      P.rig.root.add(m.boots);
      const tower = this.game.world.tower.pos;
      const away = (p) => xz(p, m.hostSpot) > 2.6 && xz(p, tower) > 2.2 && xz(p, P.pos) > 1.6;
      let spots = this.findSpots(m.center, 3, 9.5, { clear: 1.1, sep: 2.6, n: 6, ok: away });
      if (spots.length < 6) spots = spots.concat(this.findSpots(P.pos, 2.5, 8, { clear: 1.1, sep: 2.6, n: 6 - spots.length, ok: (p) => away(p) && spots.every((q) => xz(p, q) > 2.6) }));
      const heights = [0.7, 1.2, 1.7, 2.2, 2.7, 3.2].sort(() => Math.random() - 0.5);
      m.pads = spots.map((p, i) => makePad.call(this, p, heights[i % 6]));
      m.goal = m.pads.length;
      m.help = '<b>Space</b> super-jump · land on every glowing pad';
    },
    status(m) {
      return '🦘 ' + m.score + '/' + m.goal + ' pads';
    },
    update(m, dt, t) {
      for (const p of m.pads) {
        if (!p.lit) continue;
        p.beam.material.opacity = 0.16 + Math.sin(t * 4 + p.h) * 0.06;
        p.ring.rotation.z += dt * 1.5;
      }
    },
    land(m, pos) {
      for (const p of m.pads) {
        if (!p.lit || xz(pos, p.pos) > 1.0 || Math.abs(pos.y - p.h) > 0.35) continue;
        p.lit = false;
        p.beam.visible = false;
        p.ring.material.color.set('#6bcb77');
        p.top.material = toon('#6bcb77');
        m.score++;
        sfx.good();
        this.game.fx.burst(tmp.set(p.pos.x, p.h + 0.3, p.pos.z), { count: 16, color: '#7dfcff', speed: 2.5, up: 3, life: 0.7 });
        this.game.ui.float('player', '+1 pad', 'up');
        if (m.score >= m.goal) this.finish('win');
      }
    },
    hurt(m, kind) {
      if (kind !== 'stomp') return undefined;
      this.finish('sabotage', { how: 'stomped' });
      return true;
    },
    cleanup(m) {
      const P = this.game.player;
      P.jumpVel = 9.6;
      P.rig.root.remove(m.boots);
      setTimeout(() => {
        const cols = this.game.world.colliders;
        for (const p of m.pads) {
          p.col.active = false;
          const i = cols.indexOf(p.col);
          if (i >= 0) cols.splice(i, 1);
          this.remove(p.group);
        }
      }, 1200);
    },
  },

  // 🧱 Classic stacker: a block slides back and forth; drop it on the tower. Overhangs break off.
  tower_stack: {
    start(m) {
      const P = this.game.player;
      const W = this.game.world;
      Object.assign(m, { goal: 10, freeze: true, H: 0.34, D: 1.4, placed: [], camDist: 10, camFocus: v3() });
      const cands = [v3(5.6, 0, 12.4), v3(-3.8, 0, 12.8), v3(6, 0, 17.2), v3(-4.6, 0, 17), v3(2.6, 0, 9.6), v3(-1.5, 0, 9.8)];
      m.base = cands.find((p) => this.clearSpot(p.x, p.z, 1.3)) || this.findSpots(P.pos, 2, 6, { clear: 1.3, n: 1 })[0] || P.pos.clone();
      m.base.y = 0;
      // stand the player 3.6 units away on a clear side, facing the stack; the camera looks over their shoulder
      const away = v3(P.pos.x - m.base.x, 0, P.pos.z - m.base.z);
      if (away.lengthSq() < 0.01) away.set(0, 0, -1);
      away.normalize();
      for (let i = 0; i < 8; i++) {
        const s = m.base.clone().addScaledVector(away, 3.6);
        if (this.clearSpot(s.x, s.z, 0.5)) break;
        away.applyAxisAngle(UP, Math.PI / 4);
      }
      m.away = away;
      m.axis = v3(away.z, 0, -away.x);
      m.rotY = Math.atan2(-m.axis.z, m.axis.x);
      if (P.holding) this.game.items.drop(P);
      const stand = m.base.clone().addScaledVector(away, 3.6);
      P.pos.set(stand.x, W.groundAt(stand.x, stand.z, 5), stand.z);
      P.vel.set(0, 0, 0);
      this.game.cam.yaw = Math.atan2(away.x, away.z);
      this.game.cam.pitch = 0.32;
      m.center = m.base;
      m.hostSpot = m.base.clone().addScaledVector(m.axis, 2.8).addScaledVector(away, 1.4);
      m.slab = this.add(mesh(new THREE.CylinderGeometry(1.25, 1.35, 0.16, 20), toon('#d8d2c8')));
      m.slab.position.set(m.base.x, 0.08, m.base.z);
      placeBlock.call(this, m, 0, 1.5); // the foundation
      newSlider.call(this, m);
      m.help = '<b>Space</b> drop the block';
    },
    status(m) {
      return '🧱 ' + (m.placed.length - 1) + '/' + m.goal + ' blocks';
    },
    update(m, dt) {
      const s = m.slider;
      if (s) {
        s.s += s.dir * s.speed * dt;
        if (Math.abs(s.s) > 2.3) {
          s.s = Math.sign(s.s) * 2.3;
          s.dir *= -1;
        }
        setBlockPos(m, s.mesh, s.s, m.placed.length);
      }
      m.camFocus.set(m.base.x, 0.9 + m.placed.length * m.H * 0.6, m.base.z);
      this.game.player.yaw = Math.atan2(-m.away.x, -m.away.z);
    },
    key(m, k) {
      if (k === ' ' || k === 'e') dropBlock.call(this, m);
      else if (k === 'f') smashStack.call(this, m);
      else return false;
      return true;
    },
    cleanup(m) {
      if (m.slider) this.remove(m.slider.mesh);
      this.later([m.slab, ...m.placed.map((b) => b.mesh)], 3);
    },
  },

  // contests: the UI lives in openContest(); the LLM does the judging
  taste_test: {},
  tall_tale: {},
  invention_pitch: {},
};

function tossMuffin(m) {
  const P = this.game.player;
  const near = m.spots.filter((p) => xz(p, P.pos) < 6.5 && xz(p, P.pos) > 1.2);
  const to = pick(near.length ? near : m.spots).clone();
  const host = m.host;
  const from = v3(host.pos.x, host.pos.y + host.height * 0.85, host.pos.z);
  const obj = this.add(makeMuffin());
  obj.scale.setScalar(1.8);
  obj.position.copy(from);
  const ring = this.add(new THREE.Mesh(RING_GEO, glow('#ff6fae', 0.3)));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(to.x, this.game.world.groundAt(to.x, to.z, 5) + 0.05, to.z);
  const d = xz(from, to);
  to.y = 0.3;
  m.flying.push({ obj, ring, from, to, u: 0, T: 1.4 + d * 0.08, h: 2.4 + d * 0.15 });
  m.tossed++;
  host.rig.sqv = 3;
  sfx.swing();
}

function pullWeed(m, w) {
  const i = m.weeds.indexOf(w);
  if (i < 0) return;
  m.weeds.splice(i, 1);
  m.score++;
  sfx.pop();
  this.game.fx.burst(tmp.set(w.pos.x, 0.5, w.pos.z), { count: 10, color: '#4f9b3a', speed: 2, up: 3, life: 0.6 });
  this.toss(w.obj, v3(rand(-1, 1), 6, rand(-1, 1)), 0.9);
  this.game.ui.float('player', '+1 🌿', 'up');
}

function makeMarker() {
  const g = new THREE.Group();
  const cone = mesh(new THREE.ConeGeometry(0.28, 0.5, 4), toon('#ffd23f', { emissive: '#7a5a00', emissiveIntensity: 0.6 }), { cast: false });
  cone.rotation.x = Math.PI; // points down at the recipient
  g.add(cone);
  return g;
}

function makeWeed() {
  const g = new THREE.Group();
  const mat = toon('#2f7d32');
  for (let i = 0; i < 5; i++) {
    const c = mesh(WEED_GEO, mat);
    const a = (i / 5) * Math.PI * 2;
    c.position.set(Math.cos(a) * 0.08, 0.22, Math.sin(a) * 0.08);
    c.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
    g.add(c);
  }
  const bud = mesh(new THREE.SphereGeometry(0.09, 8, 6), toon('#d4c14a'));
  bud.position.y = 0.5;
  g.add(bud);
  return g;
}

function makeBoots() {
  const g = new THREE.Group();
  const mat = toon('#ffd23f', { emissive: '#6b4f00', emissiveIntensity: 0.5 });
  for (const x of [-0.17, 0.17])
    for (let i = 0; i < 3; i++) {
      const s = mesh(BOOT_GEO, mat, { cast: false });
      s.rotation.x = Math.PI / 2;
      s.position.set(x, 0.05 + i * 0.07, 0);
      g.add(s);
    }
  return g;
}

function makePad(pos, h) {
  const g = new THREE.Group();
  g.position.set(pos.x, 0, pos.z);
  const post = mesh(new THREE.CylinderGeometry(0.12, 0.16, h, 8), toon('#6b7bd6'));
  post.position.y = h / 2;
  const top = mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.16, 20), toon('#9fb0ff', { emissive: '#2a3a9a', emissiveIntensity: 0.35 }));
  top.position.y = h - 0.08;
  const ring = new THREE.Mesh(RING_GEO, glow('#7dfcff', 0.9));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = h + 0.02;
  ring.scale.setScalar(1.1);
  const beam = new THREE.Mesh(BEAM_GEO, glow('#7dfcff', 0.18));
  beam.position.y = h + 1.6;
  g.add(post, top, ring, beam);
  this.add(g);
  const col = { kind: 'cyl', x: pos.x, z: pos.z, r: 0.85, h, landable: true, active: true };
  this.game.world.colliders.push(col);
  return { pos, h, lit: true, group: g, top, ring, beam, col };
}

function blockMesh(m, w, color) {
  const b = this.add(mesh(UNIT_BOX, toon(color)));
  b.scale.set(w, m.H, m.D);
  b.rotation.y = m.rotY;
  return b;
}
function setBlockPos(m, b, off, level) {
  b.position.set(m.base.x + m.axis.x * off, 0.16 + level * m.H + m.H / 2, m.base.z + m.axis.z * off);
}
function placeBlock(m, off, w) {
  const level = m.placed.length;
  const b = blockMesh.call(this, m, w, STACK_COLORS[level % 6]);
  setBlockPos(m, b, off, level);
  m.placed.push({ mesh: b, off, w });
}
function newSlider(m) {
  const level = m.placed.length;
  const w = m.placed[level - 1].w;
  const from = Math.random() < 0.5 ? -2.3 : 2.3;
  const b = blockMesh.call(this, m, w, STACK_COLORS[level % 6]);
  m.slider = { mesh: b, s: from, dir: -Math.sign(from), speed: 1.6 + level * 0.18, w };
  setBlockPos(m, b, from, level);
}
function dropBlock(m) {
  const s = m.slider;
  if (!s) return;
  const top = m.placed[m.placed.length - 1];
  let d = s.s - top.off;
  if (Math.abs(d) < 0.08) d = 0; // close enough: it snaps into place
  const overlap = s.w - Math.abs(d);
  const level = m.placed.length;
  m.slider = null;
  if (overlap <= 0.06) {
    // missed the tower completely: it tumbles off
    this.toss(s.mesh, v3(m.axis.x * Math.sign(d) * 2, 1, m.axis.z * Math.sign(d) * 2), 2);
    sfx.topple();
    m.score = m.placed.length - 1;
    return this.finish('lose');
  }
  this.remove(s.mesh);
  placeBlock.call(this, m, top.off + d / 2, overlap);
  if (d === 0) {
    sfx.good();
    this.game.ui.float('player', 'Perfect!', 'up');
  } else {
    sfx.drop();
    // the overhang breaks off and falls
    const cw = Math.abs(d);
    const chip = blockMesh.call(this, m, cw, STACK_COLORS[level % 6]);
    setBlockPos(m, chip, top.off + Math.sign(d) * (s.w / 2 + cw / 2), level);
    this.toss(chip, v3(m.axis.x * Math.sign(d) * 1.5, 0.5, m.axis.z * Math.sign(d) * 1.5), 1.6);
  }
  m.score = m.placed.length - 1;
  if (m.score >= m.goal) return this.finish('win');
  newSlider.call(this, m);
}
function smashStack(m) {
  m.score = m.placed.length - 1;
  sfx.topple();
  for (const b of m.placed) this.toss(b.mesh, v3(rand(-4, 4), rand(3, 6), rand(-4, 4)), 2.5, 8);
  if (m.slider) this.toss(m.slider.mesh, v3(rand(-3, 3), 2, rand(-3, 3)), 2.5);
  m.placed = [];
  m.slider = null;
  this.game.ui.toast('You smash the tower to bits!');
  this.finish('sabotage', { how: 'smashed' });
}
