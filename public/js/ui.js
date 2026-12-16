// DOM overlay: speech bubbles, chat log, relationship meters, quests, LLM status, dev panel.
import * as THREE from 'three';
import { LOST, LOST_IDS } from './lost-data.js';
const NAMES_UI = { biscuit: 'Biscuit', mags: 'Mags', quill: 'Quill' };
import { state, karmaTitle, NPC_IDS } from './state.js';
import { babble } from './audio.js';
import { VOICES, EMOJI } from './rig.js';

const NAMES = { biscuit: 'Biscuit', mags: 'Mags', quill: 'Quill', player: 'You' };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const v = new THREE.Vector3();

function moodLabel(a) {
  if (a >= 7) return 'Adores you';
  if (a >= 3) return 'Likes you';
  if (a >= -2) return 'Neutral';
  if (a >= -6) return 'Wary of you';
  return 'Upset with you';
}

export class UI {
  constructor(game) {
    this.game = game;
    this.bubbles = {};
    this.floats = [];
    this.layer = $('#bubbles');
    this.logEl = $('#log');
    this.devEl = $('#dev-list');
    this.turns = new Map();
    this.renderRelations();
    this.renderKarma();
    this.renderQuests();
  }

  anchorOf(id) {
    if (id === 'player') return { pos: this.game.player.pos, h: this.game.player.rig.headTop };
    const n = this.game.npcs[id];
    return { pos: n.pos, h: n.rig.headTop + n.hopY };
  }

  bubbleEl(id) {
    let b = this.bubbles[id];
    if (!b) {
      const el = document.createElement('div');
      el.className = 'bubble ' + id;
      el.innerHTML = '<div class="who">' + NAMES[id] + '</div><div class="txt"></div>';
      this.layer.appendChild(el);
      b = this.bubbles[id] = { el, txt: el.querySelector('.txt'), full: '', shown: 0, until: 0, thinking: false };
    }
    return b;
  }

  say(id, text, { overheard = false } = {}) {
    const b = this.bubbleEl(id);
    b.thinking = false;
    b.full = text;
    b.shown = 0;
    b.until = performance.now() + Math.max(4200, 1800 + text.length * 70);
    b.el.classList.remove('thinking', 'hidden');
    b.el.classList.toggle('overheard', overheard);
    b.txt.textContent = '';
    babble(text, VOICES[id]);
    this.log(id, text, overheard ? 'overheard' : '');
  }

  hide(id) {
    if (this.bubbles[id] && !this.bubbles[id].thinking) this.bubbles[id].until = 0;
  }

  thinking(id, on) {
    const b = this.bubbleEl(id);
    if (on) {
      b.thinking = true;
      b.full = '';
      b.until = performance.now() + 20000;
      b.el.classList.add('thinking');
      b.el.classList.remove('hidden', 'overheard');
      b.txt.innerHTML = '<span class="think-ico">💭</span><span class="dots"><i></i><i></i><i></i></span>';
    } else if (b.thinking) {
      b.thinking = false;
      b.until = 0;
    }
  }

  float(id, text, cls = 'up', delay = 0) {
    setTimeout(() => {
      const el = document.createElement('div');
      el.className = 'float ' + cls;
      el.textContent = text;
      this.layer.appendChild(el);
      this.floats.push({ el, id, t: 0 });
    }, delay);
  }

  log(id, text, cls = '') {
    const row = document.createElement('div');
    row.className = 'row ' + id + ' ' + cls;
    row.innerHTML = (id === 'system' ? '' : '<b>' + esc(id === 'player' ? state.playerName || 'You' : NAMES[id]) + '</b> ') + esc(text);
    this.logEl.appendChild(row);
    while (this.logEl.children.length > 60) this.logEl.firstChild.remove();
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }

  toast(text, ms = 2600) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => el.classList.remove('show'), ms);
  }

  notice(text) {
    const el = $('#notice');
    el.querySelector('p').textContent = text;
    el.hidden = false;
    this.log('system', text, 'notice');
  }

  hint(html) {
    if (this.lastHint === html) return;
    this.lastHint = html;
    $('#hint').innerHTML = html;
  }

  renderRelations() {
    const el = $('#rel-panel');
    el.innerHTML = NPC_IDS.map((id) => {
      const a = state.affinity[id];
      const n = this.game.npcs[id];
      const emo = EMOJI[n?.emotion] || '🙂';
      const left = a >= 0 ? 50 : 50 + a * 5;
      const width = Math.abs(a) * 5;
      const mem = state.memories[id];
      const last = mem.length ? '“' + esc(mem[mem.length - 1]) + '”' : '<span class="dim">no memories of you yet</span>';
      return (
        '<div class="rel ' + id + '" title="' + esc(mem.length ? NAMES[id] + ' remembers:\n- ' + mem.join('\n- ') : '') + '">' +
        '<div class="rel-head"><span class="dot"></span><b>' + NAMES[id] + '</b><span class="mood">' + emo + '</span><span class="lbl">' + moodLabel(a) + '</span></div>' +
        '<div class="bar"><div class="fill ' + (a >= 0 ? 'pos' : 'neg') + '" style="left:' + left + '%;width:' + width + '%"></div><div class="mid"></div></div>' +
        '<div class="memo">🧠 ' + mem.length + ' · ' + last + '</div></div>'
      );
    }).join('');
  }

  renderKarma() {
    const [title, icon] = karmaTitle();
    $('#karma').innerHTML = '<span class="k-icon">' + icon + '</span><div><b>' + title + '</b><div class="k-sub">😇 ' + state.deeds.good + ' kind · 😈 ' + state.deeds.mean + ' mean</div></div>';
  }

  renderQuests() {
    const q = state.quests;
    const c = state.chaos;
    const p = this.game.endings?.progress() || { good: 0, bad: 0 };
    const wins = Object.values(state.minigames || {}).reduce((a, r) => a + (r.wins || 0), 0);
    const item = (done, text) => '<li class="' + (done ? 'done' : '') + '">' + (done ? '✅' : '⬜') + ' ' + text + '</li>';
    $('#quests').innerHTML =
      '<div class="q-title">Things to do</div><ul>' +
      item(q.muffin, "Share one of Biscuit's muffins") +
      item(q.garden, "Water Mags's garden") +
      '<li class="lost' + (LOST_IDS.every((id) => q[id]) ? ' done' : '') + '" title="Lost things hidden around the meadow: find them (they sparkle) and give them back with E">🔍 Lost &amp; found: ' + LOST_IDS.map((id) => '<span class="' + (q[id] ? 'got' : '') + '" title="' + esc(LOST[id].short) + ' (' + NAMES_UI[LOST[id].owner] + ')">' + LOST[id].icon + '</span>').join('') + ' ' + LOST_IDS.filter((id) => q[id]).length + '/' + LOST_IDS.length + '</li>' +
      '</ul><div class="q-title evil">...or cause trouble</div><div class="chaos">🔨 ' + c.bonks + ' bonks · 🌷 ' + c.flowers + ' squashed · 🧱 ' + c.towers + ' toppled</div>' +
      '<div class="q-title">Minigames</div><div class="chaos">Press <b>G</b> next to a villager · 🏆 ' + wins + ' won</div>' +
      '<div class="q-title">Endings</div><div class="endings"><span class="' + (p.good === 3 ? 'lit' : '') + '">💖 ' + p.good + '/3 adore you</span><span class="' + (p.bad === 3 ? 'lit' : '') + '">💔 ' + p.bad + '/3 upset</span></div>';
  }

  llmStatus(kind, detail = '') {
    const s = this.game.dialogue.stats;
    const el = $('#llm-status');
    el.className = kind;
    const model = (s.model || '').split('/').pop() || 'Workers AI';
    const label = { ok: 'live', thinking: 'thinking…', fallback: 'fallback line', offline: 'offline · canned lines' }[kind] || kind;
    el.title = (s.mode ? 'mode: ' + s.mode + '\n' : '') + (detail || '') + '\nPress \x60 or 🧠 for the LLM dev panel';
    el.innerHTML = '<span class="led"></span><b>LLM ' + label + '</b><br><span class="dim">' + esc(model) + (s.lastMs ? ' · ' + s.lastMs + 'ms' : '') + ' · ' + s.calls + ' lines' + (s.fallbacks ? ' · ' + s.fallbacks + ' canned' : '') + '</span>';
  }

  devTurn(turn) {
    let el = this.turns.get(turn.id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'turn';
      this.devEl.prepend(el);
      this.turns.set(turn.id, el);
      while (this.devEl.children.length > 20) {
        const last = this.devEl.lastChild;
        last.remove();
      }
    }
    const evs = (turn.events || [])
      .map((e) => e.type + (e.target ? '→' + e.target : '') + (e.to ? '→' + e.to : '') + (e.item ? '(' + e.item + ')' : '') + (e.count > 1 ? '×' + e.count : '') + (e.game ? ' [' + e.game + (e.outcome ? ': ' + e.outcome + (e.how ? '/' + e.how : '') : '') + ']' : '') + (e.text ? ' "' + esc(e.text) + '"' : ''))
      .join(', ');
    let h = '<div class="t-head">#' + turn.id + ' <b>' + turn.kind + '</b>' + (turn.ms ? ' · ' + turn.ms + 'ms total' : ' · <i>streaming…</i>') + '</div>';
    if (turn.kind === 'react') {
      h += '<div>events: ' + evs + '</div><div>responders: ' + (turn.responders.join(', ') || '<i>none in earshot</i>') + '</div>';
      if (turn.guard) h += '<div>🛡️ llama guard: ' + esc(turn.guard) + (turn.guard === 'off' ? ' <span class="dim">(local filters still on)</span>' : '') + '</div>';
    } else if (turn.pair) h += '<div>pair: ' + turn.pair.join(' + ') + '</div>';
    else h += '<div>' + esc(turn.endingKind || '') + ' ending · one call writes all three speeches</div>';
    if (turn.flags.length) h += '<div class="flags">' + turn.flags.map((f) => '<span class="' + (/unsafe|injection|severe|profan|wellbeing|meta|template/.test(f) ? 'warn' : '') + '">' + esc(f) + '</span>').join('') + '</div>';
    for (const r of turn.reactions) {
      h += '<div class="r"><b>' + r.npc + '</b> ' + (r.ms ? r.ms + 'ms' : '') + (r.fallback ? ' <span class="warn">FALLBACK</span>' : '') + '<br><code>' + esc(JSON.stringify({ emotion: r.emotion, action: r.action, affinity: r.affinity_change, remember: r.remember, ...(r.rating ? { rating: r.rating, scores: r.scores } : {}) })) + '</code><br>“' + esc(r.say) + '”' + (r.notes?.length ? '<div class="notes">' + r.notes.map(esc).join('<br>') + '</div>' : '') + '</div>';
    }
    if (turn.result) {
      h += '<div class="r">' + (turn.result.title ? '<b>“' + esc(turn.result.title) + '”</b><br>' : '') + turn.result.lines.map((l) => '<b>' + l.speaker + '</b> (' + l.emotion + ') “' + esc(l.say) + '”').join('<br>') + (turn.result.epilogue ? '<br>🌅 ' + esc(turn.result.epilogue) : '') + (turn.result.gossip ? '<br>👂 gossip → ' + turn.result.gossipFor + ': ' + esc(turn.result.gossip) : '') + '</div>';
    }
    if (turn.error) h += '<div class="warn">error: ' + esc(turn.error) + '</div>';
    el.innerHTML = h;
  }

  update() {
    const cam = this.game.camera;
    const w = innerWidth;
    const h = innerHeight;
    const now = performance.now();
    const place = (el, id, lift = 0.55) => {
      const a = this.anchorOf(id);
      v.set(a.pos.x, a.pos.y + a.h + lift, a.pos.z);
      const dist = v.distanceTo(cam.position);
      v.project(cam);
      if (v.z > 1 || Math.abs(v.x) > 1.3 || Math.abs(v.y) > 1.3 || dist > 34) {
        el.style.opacity = '0';
        return false;
      }
      const s = Math.max(0.72, Math.min(1.0, 10.5 / dist));
      const halfW = Math.max(50, (el.offsetWidth * s) / 2 + 10);
      const x = Math.max(halfW, Math.min(w - halfW, (v.x * 0.5 + 0.5) * w));
      const y = Math.max(40, Math.min(h - 12, (-v.y * 0.5 + 0.5) * h));
      el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,-100%) scale(' + s.toFixed(3) + ')';
      el.style.opacity = dist > 25 ? (34 - dist) / 9 : 1;
      el.style.zIndex = String(1000 - Math.round(dist * 10));
      return true;
    };
    // speech bubbles: project, then nudge overlapping ones upward (closest speaker keeps its spot)
    const vis = [];
    for (const [id, b] of Object.entries(this.bubbles)) {
      if (now > b.until) {
        b.el.classList.add('hidden');
        continue;
      }
      if (!b.thinking && b.shown < b.full.length) {
        b.shown = Math.min(b.full.length, b.shown + 1.8);
        b.txt.textContent = b.full.slice(0, Math.ceil(b.shown));
      }
      const a = this.anchorOf(id);
      v.set(a.pos.x, a.pos.y + a.h + 0.55, a.pos.z);
      const dist = v.distanceTo(cam.position);
      v.project(cam);
      if (v.z > 1 || Math.abs(v.x) > 1.3 || Math.abs(v.y) > 1.3 || dist > 34) {
        b.el.classList.add('hidden');
        continue;
      }
      b.el.classList.remove('hidden');
      const s = Math.max(0.72, Math.min(1.0, 10.5 / dist));
      const bw = b.el.offsetWidth * s;
      const bh = b.el.offsetHeight * s;
      const x = Math.max(bw / 2 + 10, Math.min(w - bw / 2 - 10, (v.x * 0.5 + 0.5) * w));
      const y = Math.max(bh + 12, Math.min(h - 12, (-v.y * 0.5 + 0.5) * h));
      vis.push({ b, dist, s, x, y, bw, bh });
    }
    vis.sort((p, q) => p.dist - q.dist);
    for (let i = 1; i < vis.length; i++) {
      const p = vis[i];
      for (let j = 0; j < i; j++) {
        const q = vis[j];
        const overlapX = Math.abs(p.x - q.x) < (p.bw + q.bw) / 2 + 4;
        const overlapY = p.y > q.y - q.bh - 4 && p.y - p.bh < q.y + 4;
        if (overlapX && overlapY) p.y = q.y - q.bh - 8;
      }
      p.y = Math.max(p.bh + 12, p.y);
    }
    for (const p of vis) {
      p.b.el.style.transform = 'translate(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px) translate(-50%,-100%) scale(' + p.s.toFixed(3) + ')';
      p.b.el.style.opacity = p.dist > 25 ? (34 - p.dist) / 9 : 1;
      p.b.el.style.zIndex = String(1000 - Math.round(p.dist * 10));
    }
    this.floats = this.floats.filter((f) => {
      f.t += 1 / 60;
      if (f.t > 1.75) {
        f.el.remove();
        return false;
      }
      if (place(f.el, f.id, 0.22 + f.t * 0.85)) {
        f.el.style.opacity = String(Math.min(Number(f.el.style.opacity), (1.75 - f.t) * 2));
      }
      return true;
    });
  }
}
