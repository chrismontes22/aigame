// The game side of the LLM pipeline.
//  - Every meaningful action or line of speech becomes an EVENT, tagged with which villagers
//    could see or hear it at that moment.
//  - Events are batched (rapid bonks become one "bonked x3"), one request in flight at a time,
//    with whatever arrives meanwhile queued for the next request.
//  - /api/react streams NDJSON, so each villager's line appears as soon as it's generated.
//  - Idle villagers near each other banter (and gossip about you) via /api/banter.
//  - If the network or the model fails, canned lines keep the game going.
import { state, addAffinity, remember, saveState } from './state.js';
import { LOST_IDS } from './lost-data.js';
import { sfx } from './audio.js';

const SPEECH_RANGE = 11;
const SIGHT_RANGE = 15;
const TARGET_RANGE = 22;
const CLIENT_FALLBACK = {
  biscuit: ['Oh! Sorry, sweet pea, I got distracted by the smell of muffins!', 'Hehe, hi friend!'],
  mags: ['Hm.', "Kid. I'm thinking."],
  quill: ['O-oh! Sorry, I was calculating something.', 'Fascinating. Truly.'],
};
const UNIQUE = new Set(['say', 'minigame', 'contest', 'outfit']); // never merged with similar events
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const xz = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class Dialogue {
  constructor(game) {
    this.game = game;
    this.pending = [];
    this.inFlight = false;
    this.flushTimer = null;
    this.firstPendingAt = 0;
    this.transcript = [];
    this.stats = { calls: 0, fallbacks: 0, errors: 0, lastMs: 0, model: '', mode: '' };
    this.banterAt = 35;
    this.banterBusy = false;
    this.banterTimers = [];
    this.turnId = 0;
  }

  witnesses(ev) {
    const from = ev.pos || this.game.player.pos;
    const range = ev.type === 'say' || ev.type === 'contest' ? SPEECH_RANGE : SIGHT_RANGE;
    const hosted = ev.type === 'minigame' || ev.type === 'contest'; // the host always hears how their game went
    return this.game.npcList
      .filter((n) => {
        const d = xz(n.pos, from);
        return d <= range || ((n.id === ev.target || n.id === ev.to) && d <= TARGET_RANGE) || (hosted && n.id === ev.target);
      })
      .map((n) => n.id);
  }

  // Called by the game for every meaningful thing the player does or says.
  event(ev) {
    const heard = this.witnesses(ev);
    if (!heard.length) {
      if (ev.type === 'say') this.game.ui.toast("Nobody's close enough to hear you.");
      return false;
    }
    if (ev.type === 'approach' && (this.pending.length || this.inFlight)) return false;
    // the player interrupts any banter going on around them
    if (this.banterTimers.length && ev.type !== 'approach') this.cancelBanter(heard);
    ev.heard = heard;
    const same = !UNIQUE.has(ev.type) && this.pending.find((p) => p.type === ev.type && p.target === ev.target && p.item === ev.item);
    if (same) {
      same.count = (same.count || 1) + (ev.count || 1);
      same.heard = [...new Set([...same.heard, ...heard])];
    } else this.pending.push({ ...ev, count: ev.count || 1 });
    if (this.pending.length > 1) this.pending = this.pending.filter((p) => p.type !== 'approach');

    const now = performance.now();
    if (!this.firstPendingAt) this.firstPendingAt = now;
    // Show the thinking bubble right away when talking so there's zero dead air before streaming starts.
    if (ev.type === 'say' || ev.type === 'contest') {
      const soon = ev.to || ev.target || heard[0];
      if (soon && !this.inFlight) this.game.ui.thinking(soon, true);
    }
    clearTimeout(this.flushTimer);
    const debounce = UNIQUE.has(ev.type) ? 200 : 900; // let a flurry of bonks finish first
    const wait = Math.max(0, Math.min(debounce, 2200 - (now - this.firstPendingAt)));
    this.flushTimer = setTimeout(() => this.flush(), wait);
    return true;
  }

  // What the villagers can see of you: your look and what you're doing (enums only; the server words it)
  playerPayload() {
    const g = this.game;
    const P = g.player;
    const speed = Math.hypot(P.vel.x, P.vel.z);
    const inPond = g.world.pond.contains(P.pos.x, P.pos.z) && P.pos.y < 0.6;
    return {
      name: state.playerName,
      look: state.look,
      holding: P.holding?.kind || null,
      boots: P.jumpVel > 10,
      wet: g.time < (P.wetUntil || 0),
      pose: inPond ? 'water' : !P.onGround ? 'air' : P.pos.y > 1.2 ? 'high' : 'ground',
      moving: speed > 7 ? 'running' : speed > 1 ? 'walking' : 'still',
    };
  }

  npcPayload(heardSet) {
    const out = {};
    const P = this.game.player;
    const fx = Math.sin(P.yaw);
    const fz = Math.cos(P.yaw);
    for (const n of this.game.npcList) {
      const dx = n.pos.x - P.pos.x;
      const dz = n.pos.z - P.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      out[n.id] = {
        facing: d < 12 && (fx * dx + fz * dz) / d > 0.75, // you're looking right at them
        dist: Math.round(xz(n.pos, this.game.player.pos) * 10) / 10,
        affinity: state.affinity[n.id],
        place: n.place,
        heard: heardSet.has(n.id),
        memories: state.memories[n.id],
      };
    }
    return out;
  }

  worldPayload() {
    const w = this.game.world;
    return { tower: w.tower.standing ? 'standing' : 'toppled', garden: { trampled: w.garden.trampledCount() }, cogReturned: !!state.quests.cog, returned: LOST_IDS.filter((id) => state.quests[id]) };
  }

  async flush() {
    if (this.inFlight || !this.pending.length) return;
    clearTimeout(this.flushTimer);
    this.firstPendingAt = 0;
    const events = this.pending.splice(0, 6);
    const heard = new Set(events.flatMap((e) => e.heard));
    const payload = {
      player: this.playerPayload(),
      events: events.map(({ heard, pos, ...e }) => e),
      npcs: this.npcPayload(heard),
      transcript: this.transcript.slice(-10),
      world: this.worldPayload(),
    };
    const turn = { id: ++this.turnId, kind: 'react', t0: performance.now(), events: payload.events, responders: [], flags: [], reactions: [] };
    const ui = this.game.ui;
    ui.devTurn(turn);
    ui.llmStatus('thinking');
    this.inFlight = true;
    const got = new Set();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    try {
      const res = await fetch('/api/react', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(res.status === 429 ? 'rate limited (429)' : 'HTTP ' + res.status);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (line) this.handle(JSON.parse(line), turn, got);
        }
      }
    } catch (err) {
      turn.error = String(err.message || err);
      this.stats.errors++;
      const id = events.map((e) => e.target || e.to).find((x) => x && heard.has(x)) || [...heard][0];
      if (id && !got.has(id)) {
        this.applyReaction({ npc: id, say: pick(CLIENT_FALLBACK[id]), emotion: 'neutral', action: 'none', affinity_change: 0, remember: '', fallback: true, notes: ['client:offline ' + turn.error] }, turn);
      }
      ui.llmStatus('offline', turn.error);
      if (events.some((e) => e.type === 'contest')) this.game.minigames?.contestFailed();
    } finally {
      clearTimeout(timer);
      this.inFlight = false;
      turn.ms = Math.round(performance.now() - turn.t0);
      for (const id of new Set([...turn.responders, ...heard])) ui.thinking(id, false);
      ui.devTurn(turn);
      if (this.pending.length) setTimeout(() => this.flush(), 350);
    }
  }

  handle(msg, turn, got) {
    const ui = this.game.ui;
    switch (msg.type) {
      case 'meta':
        turn.responders = msg.responders;
        turn.guard = msg.guard;
        turn.flags.push(...msg.flags);
        this.stats.model = msg.model;
        this.stats.mode = msg.mode;
        break;
      case 'thinking':
        ui.thinking(msg.npc, true);
        break;
      case 'flag':
        turn.flags.push(...msg.flags);
        break;
      case 'notice':
        ui.notice(msg.text);
        break;
      case 'reaction':
        got.add(msg.npc);
        this.applyReaction(msg, turn);
        break;
      case 'error':
        turn.error = msg.error;
        break;
    }
    ui.devTurn(turn);
  }

  applyReaction(r, turn) {
    const npc = this.game.npcs[r.npc];
    if (!npc) return;
    const ui = this.game.ui;
    this.stats.calls++;
    if (r.fallback) this.stats.fallbacks++;
    if (r.ms) this.stats.lastMs = r.ms;
    turn.reactions.push(r);
    ui.thinking(r.npc, false);
    npc.setEmotion(r.emotion);
    npc.doAction(r.action, this.game);
    ui.say(r.npc, r.say);
    if (r.affinity_change) {
      addAffinity(r.npc, r.affinity_change);
      (r.affinity_change > 0 ? sfx.loveUp : sfx.loveDown)(Math.abs(r.affinity_change)); // you can hear the heart meter move
      ui.float(r.npc, (r.affinity_change > 0 ? '+' + r.affinity_change + ' ♥' : r.affinity_change + ' 💔'), r.affinity_change > 0 ? 'up' : 'down');
    }
    if (r.remember) {
      remember(r.npc, r.remember);
      ui.float(r.npc, '🧠 remembered', 'mem', 900);
    }
    this.transcript.push({ who: r.npc, text: r.say });
    if (this.transcript.length > 30) this.transcript.shift();
    if (r.rating) this.game.minigames?.onRating(r); // a contest verdict
    ui.renderRelations();
    ui.renderQuests();
    ui.llmStatus(r.fallback ? 'fallback' : 'ok');
    this.game.endings?.check();
  }

  playerSaid(text) {
    this.transcript.push({ who: 'player', text });
    if (this.transcript.length > 30) this.transcript.shift();
  }

  // ---------- banter ----------
  tick(t) {
    if (this.banterBusy || this.inFlight || this.pending.length || t < this.banterAt || this.game.typing || document.hidden) return;
    if (this.game.minigames?.active || this.game.cutscene) return;
    const p = this.game.player.pos;
    const free = this.game.npcList.filter((n) => !n.partner && t > n.busyUntil && xz(n.pos, p) < 18);
    for (let i = 0; i < free.length; i++)
      for (let j = i + 1; j < free.length; j++)
        if (xz(free[i].pos, free[j].pos) < 7) return this.banter(free[i], free[j]);
    this.banterAt = t + 3;
  }

  cancelBanter(heard) {
    this.banterTimers.forEach(clearTimeout);
    this.banterTimers = [];
    for (const n of this.game.npcList) if (heard.includes(n.id)) n.partner = null;
  }

  async banter(A, B) {
    // whoever remembers more about the player speaks first (and is likelier to gossip)
    if (state.memories[B.id].length > state.memories[A.id].length) [A, B] = [B, A];
    const ui = this.game.ui;
    const g = this.game;
    this.banterBusy = true;
    A.startBanter(B, g.time + 15);
    B.startBanter(A, g.time + 15);
    const turn = { id: ++this.turnId, kind: 'banter', t0: performance.now(), pair: [A.id, B.id], flags: [], reactions: [] };
    ui.devTurn(turn);
    ui.thinking(A.id, true);
    try {
      const res = await fetch('/api/banter', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ player: this.playerPayload(), pair: [A.id, B.id], npcs: this.npcPayload(new Set()), transcript: this.transcript.slice(-8), world: this.worldPayload() }),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      turn.result = data;
      turn.flags.push(...(data.notes || []));
      this.stats.calls++;
      if (data.fallback) this.stats.fallbacks++;
      else this.stats.lastMs = data.ms;
      ui.llmStatus(data.fallback ? 'fallback' : 'ok');
      ui.thinking(A.id, false);
      let delay = 0;
      for (const line of data.lines) {
        this.banterTimers.push(
          setTimeout(() => {
            const n = g.npcs[line.speaker];
            if (!n) return;
            n.setEmotion(line.emotion, 4);
            ui.hide(line.speaker === A.id ? B.id : A.id);
            ui.say(line.speaker, line.say, { overheard: true });
            this.transcript.push({ who: line.speaker, text: line.say });
          }, delay)
        );
        delay += 1500 + line.say.length * 50;
      }
      const end = g.time + delay / 1000 + 0.5;
      A.startBanter(B, end);
      B.startBanter(A, end);
      if (data.gossip) {
        this.banterTimers.push(
          setTimeout(() => {
            remember(data.gossipFor, data.gossip);
            ui.toast('👂 ' + g.npcs[data.gossipFor].name + ' just heard something about you...');
            ui.renderRelations();
          }, delay)
        );
      }
      this.banterTimers.push(setTimeout(() => (this.banterTimers = []), delay + 100));
    } catch (err) {
      turn.error = String(err.message || err);
      ui.thinking(A.id, false);
      A.partner = B.partner = null;
    } finally {
      this.banterBusy = false;
      this.banterAt = g.time + 40 + Math.random() * 30;
      turn.ms = Math.round(performance.now() - turn.t0);
      ui.devTurn(turn);
    }
  }
}
