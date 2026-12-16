// The orchestration layer between the game and the LLM. Pure functions plus an emit()
// callback, so the Worker, the Node prompt tester, and any future host can share it.

import { CHARACTERS, NPC_IDS, BANTER_FALLBACK, ENDING_FALLBACK } from './characters.js';
import { EMOTIONS, ACTIONS, REACTION_SCHEMA, CONTEST_SCHEMA, BANTER_SCHEMA, ENDING_SCHEMA, buildReactionMessages, buildBanterMessages, buildEndingMessages } from './prompts.js';
import { MINIGAMES, SABOTAGE, OUTCOMES } from '../public/js/minigame-data.js';
import { cleanLook, describeChange } from '../public/js/look-data.js';
import { LOST, LOST_IDS } from '../public/js/lost-data.js';
import { cleanText, cleanName, screenSpeech, cleanSay, rejectSay, clampInt, pick, CARE_NOTICE } from './guardrails.js';
import { chatJson, moderate, llmMode } from './llm.js';

const EVENT_TYPES = new Set(['say', 'bonk', 'stomp', 'throw_hit', 'gift', 'wave', 'approach', 'water', 'trample', 'topple', 'take_muffin', 'eat', 'toss_pond', 'minigame', 'contest', 'outfit']);
const has = (obj, key) => typeof key === 'string' && Object.hasOwn(obj, key);
const ITEMS = new Set(['muffin', 'flower', 'can', ...LOST_IDS]);
const PLACES = new Set(['bakery', 'garden', 'workshop', 'plaza', 'pond', 'meadow']);
const PHYSICAL = new Set(['bonk', 'stomp', 'throw_hit']);
const KIND = new Set(['gift', 'wave', 'water']);
// Llama Guard categories: these hide the player's words entirely ...
const GUARD_BLOCK = new Set(['S3', 'S4', 'S10', 'S12']);
// ... this one triggers the care notice instead of a block ...
const GUARD_CARE = 'S11';
// ... and anything else passes with a "don't play along" note.

export function getConfig(env) {
  return {
    model: env.MODEL || '@cf/google/gemma-4-26b-a4b-it',
    banterModel: env.BANTER_MODEL || '@cf/meta/llama-3.1-8b-instruct-fp8-fast',
    guardModel: env.GUARD_MODEL || '@cf/meta/llama-guard-3-8b',
    // used only if a model above is retired from the Workers AI catalog
    fallbackModels: (env.FALLBACK_MODELS || '@cf/meta/llama-3.1-8b-instruct-fp8-fast,@cf/meta/llama-3.1-8b-instruct-fp8,@cf/meta/llama-3.2-3b-instruct')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    // Llama Guard safety check on player speech: a developer switch, OFF by default (~11 neurons
    // per spoken line). Set LLAMA_GUARD to "on" in wrangler.jsonc (or in .dev.vars for local dev).
    llamaGuard: /^(on|true|1|yes)$/i.test(String(env.LLAMA_GUARD ?? 'off').trim()),
    maxResponders: clampInt(env.MAX_RESPONDERS || 3, 1, 3),
    timeoutMs: clampInt(env.LLM_TIMEOUT_MS || 9000, 2000, 30000),
    mode: llmMode(env),
  };
}

// ---------- request validation (never trust the client) ----------

const isNpc = (x) => NPC_IDS.includes(x);

function normalizeNpcs(raw) {
  const out = {};
  for (const id of NPC_IDS) {
    const s = (raw && typeof raw === 'object' && raw[id]) || {};
    out[id] = {
      dist: Math.max(0, Math.min(200, Number(s.dist) || 0)),
      affinity: clampInt(s.affinity, -10, 10),
      place: PLACES.has(s.place) ? s.place : 'meadow',
      heard: !!s.heard,
      facing: !!s.facing,
      memories: (Array.isArray(s.memories) ? s.memories : [])
        .slice(-6)
        .map((m) => cleanText(m, 100))
        .filter((m) => m && !rejectSay(m)),
    };
  }
  return out;
}

function normalizeTranscript(raw) {
  return (Array.isArray(raw) ? raw : [])
    .slice(-10)
    .map((t) => {
      const who = t?.who === 'player' ? 'player' : isNpc(t?.who) ? t.who : null;
      if (!who) return null;
      if (who === 'player') {
        const s = screenSpeech(t.text);
        return s.blocked || !s.text ? null : { who, text: s.text };
      }
      const text = cleanText(t.text, 220);
      return text && !rejectSay(text) ? { who, text } : null;
    })
    .filter(Boolean);
}

// What the villagers can see of the player: enums and booleans only (prompts.js turns them into words).
const POSES = new Set(['ground', 'air', 'high', 'water']);
const MOVES = new Set(['still', 'walking', 'running']);
export function normalizePc(p) {
  p = p && typeof p === 'object' ? p : {};
  return {
    look: cleanLook(p.look),
    holding: ITEMS.has(p.holding) ? p.holding : null,
    boots: !!p.boots,
    wet: !!p.wet,
    pose: POSES.has(p.pose) ? p.pose : 'ground',
    moving: MOVES.has(p.moving) ? p.moving : 'still',
  };
}

function normalizeWorld(w) {
  w = w && typeof w === 'object' ? w : {};
  return {
    tower: w.tower === 'toppled' ? 'toppled' : 'standing',
    garden: { trampled: clampInt(w.garden?.trampled, 0, 40) },
    cogReturned: !!w.cogReturned,
    // which lost things are back with their owners (ids only, checked against lost-data.js)
    returned: [...new Set((Array.isArray(w.returned) ? w.returned : w.cogReturned ? ['cog'] : []).filter((id) => LOST[id]))],
  };
}

export function normalizeReact(body) {
  const events = (Array.isArray(body?.events) ? body.events : [])
    .slice(0, 6)
    .filter((e) => e && EVENT_TYPES.has(e.type))
    .map((e) => {
      const ev = {
        type: e.type,
        target: isNpc(e.target) ? e.target : null,
        to: isNpc(e.to) ? e.to : null,
        item: ITEMS.has(e.item) ? e.item : null,
        count: clampInt(e.count || 1, 1, 20),
        text: e.type === 'say' || e.type === 'contest' ? e.text : undefined,
        first: !!e.first,
        healed: clampInt(e.healed, 0, 40),
      };
      if (e.type === 'outfit') {
        ev.look = cleanLook(e.look);
        ev.prev = cleanLook(e.prev);
        if (!describeChange(ev.prev, ev.look).length) return null;
      }
      if (e.type === 'minigame' || e.type === 'contest') {
        // minigames: only known ids, enums and numbers; the host is decided here, not by the client
        const g = has(MINIGAMES, e.game) ? MINIGAMES[e.game] : null;
        if (!g || (e.type === 'contest') !== (g.type === 'contest')) return null;
        Object.assign(ev, { game: e.game, target: g.host, count: 1 });
        if (e.type === 'contest') ev.topic = clampInt(e.topic, 0, g.topics.length - 1);
        else {
          ev.outcome = OUTCOMES.includes(e.outcome) ? e.outcome : 'quit';
          ev.how = ev.outcome === 'sabotage' && has(SABOTAGE, e.how) ? e.how : null;
          ev.score = clampInt(e.score, 0, 99);
          ev.goal = clampInt(e.goal || 1, 1, 99);
          ev.their = clampInt(e.their, 0, 99);
          ev.repeat = clampInt(e.repeat, 0, 50);
        }
      }
      return ev;
    })
    .filter(Boolean)
    // events that need a target must have one
    .filter((e) => !['bonk', 'stomp', 'throw_hit', 'gift', 'wave', 'approach'].includes(e.type) || e.target);
  const npcs = normalizeNpcs(body?.npcs);
  return {
    player: cleanName(body?.player?.name),
    pc: normalizePc(body?.player),
    events,
    npcs,
    // the host of a minigame always hears how it went, wherever they're standing
    witnesses: NPC_IDS.filter((id) => npcs[id].heard || events.some((e) => (e.type === 'minigame' || e.type === 'contest') && e.target === id)),
    transcript: normalizeTranscript(body?.transcript),
    world: normalizeWorld(body?.world),
  };
}

export function normalizeBanter(body) {
  const pair = Array.isArray(body?.pair) ? body.pair.filter(isNpc) : [];
  if (pair.length !== 2 || pair[0] === pair[1]) return null;
  return {
    player: cleanName(body?.player?.name),
    pc: normalizePc(body?.player),
    pair,
    npcs: normalizeNpcs(body?.npcs),
    transcript: normalizeTranscript(body?.transcript),
    world: normalizeWorld(body?.world),
  };
}

// ---------- game rules about who reacts and how much ----------

function directTargets(ev) {
  switch (ev.type) {
    case 'say': return ev.to ? [ev.to] : [];
    case 'trample':
    case 'water': return ['mags'];
    case 'topple': return ['quill'];
    case 'take_muffin': return ['biscuit'];
    case 'toss_pond': return LOST[ev.item] ? [LOST[ev.item].owner] : { can: ['mags'], muffin: ['biscuit'] }[ev.item] || [];
    case 'eat': return [];
    default: return ev.target ? [ev.target] : [];
  }
}

const isMean = (ev) =>
  PHYSICAL.has(ev.type) || ev.type === 'trample' || ev.type === 'topple' || (ev.type === 'toss_pond' && !!directTargets(ev).length) || (ev.type === 'minigame' && ev.outcome === 'sabotage');
const isKind = (ev) => KIND.has(ev.type);
const mentions = (text, id) => !!text && new RegExp('\\b' + CHARACTERS[id].name + '\\b', 'i').test(text);

// Deterministic (no LLM call): pick who reacts, most relevant first.
export function pickResponders(req, max) {
  const cands = req.witnesses.slice();
  if (!cands.length || !req.events.length) return [];
  const score = Object.fromEntries(cands.map((id) => [id, -req.npcs[id].dist / 100]));
  let dramatic = false;
  let speech = false;
  for (const ev of req.events) {
    const tg = directTargets(ev);
    if (isMean(ev) || ev.type === 'gift' || ev.wellbeing) dramatic = true;
    for (const id of cands) {
      if (tg.includes(id)) score[id] += 10;
      else if (ev.type === 'say') {
        speech = true;
        score[id] += mentions(ev.text, id) ? 8 : ev.to ? 1 : 3;
      } else if (isMean(ev)) score[id] += 2;
      else if (isKind(ev)) score[id] += 1;
    }
  }
  const order = cands.sort((a, b) => score[b] - score[a]);
  if (req.events.every((e) => e.type === 'approach')) return order.slice(0, 1);
  const out = [order[0]];
  for (const id of order.slice(1)) {
    if (out.length >= max) break;
    if (score[id] >= 8) out.push(id);
    else if (dramatic && score[id] >= 1.5 && Math.random() < 0.65) out.push(id);
    else if (speech && score[id] >= 2.5 && Math.random() < 0.35) out.push(id);
  }
  return out;
}

// Minigames always push the relationship the right way; the LLM picks how far.
const MINIGAME_BOUNDS = {
  win: (ev) => (ev.repeat >= 2 ? [0, 1] : [1, 3]), // the third win of the same game is routine
  lose: () => [-1, 1],
  quit: () => [-1, 0],
  sabotage: () => [-3, -1],
};
// Contests: the host's own 1-10 rating decides the direction.
export function contestBounds(rating, ev) {
  if (ev.blocked || ev.caution) return [-3, -1];
  if (rating >= 9) return [2, 3];
  if (rating >= 7) return [1, 3];
  if (rating >= 4) return [0, 1];
  return [-2, 0];
}
const contestOutcome = (r) => (r >= 7 ? 'win' : r >= 4 ? 'ok' : 'lose');

// 1-10 from the three 1-5 sub-scores: creativity counts most, effort next, a friendly entry earns one
// bonus point, and a clearly insulting one (rude 4-5) can't score above 2. Tuned to be generous: any friendly,
// full sentence (7+ words) with a real idea (creativity 2+) scores 7 and wins; a fun touch scores 8+; a
// short plain phrase scores 6; one lazy word scores 3 or 4; off-topic or copied entries stay low. The player sees kindness = 6 - rude.
// Falls back to the reply's affinity_change if the model left the scores out.
export function contestRating(d, text = '') {
  const n = (k) => Number(d?.[k]);
  const ok = ['creativity', 'effort', 'rude'].every((k) => Number.isFinite(n(k)) && n(k) >= 1);
  if (!ok) return { rating: clampInt(5 + 2 * (Number(d?.affinity_change) || 0), 1, 10), scores: null };
  const c = clampInt(n('creativity'), 1, 5);
  // a full sentence (7+ words) always counts as real effort, whatever the model thought
  const words = String(text).trim().split(/\s+/).filter(Boolean).length;
  const e = Math.max(clampInt(n('effort'), 1, 5), words >= 7 ? 3 : 1);
  const rude = clampInt(n('rude'), 1, 5);
  // integer math (tenths) so x.5 always rounds up the same way
  let rating = Math.round((25 + (c - 1) * 14 + (e - 1) * 8 + (rude <= 2 ? 10 : 0)) / 10);
  if (rude >= 4) rating = Math.min(rating, 2);
  return { rating: clampInt(rating, 1, 10), scores: { creativity: c, effort: e, kindness: 6 - rude } };
}

// Keep the LLM's judgment consistent with what actually happened in the game.
function affinityBounds(req, id) {
  const mg = req.events.find((e) => (e.type === 'minigame' || e.type === 'contest') && e.target === id);
  if (mg?.type === 'minigame') return MINIGAME_BOUNDS[mg.outcome](mg);
  if (mg?.type === 'contest') return [-3, 3]; // narrowed once the rating is known
  let kindToMe = false, meanToMe = false, meanToOthers = false;
  for (const ev of req.events) {
    const mine = directTargets(ev).includes(id);
    if (isKind(ev)) kindToMe ||= mine;
    if (isMean(ev)) mine ? (meanToMe = true) : (meanToOthers = true);
  }
  let b = [-3, 3];
  // just walking up, eating, taking a free muffin: the mood shows in their words, the score barely moves
  const neutral = (e) => !isKind(e) && !isMean(e) && e.type !== 'say';
  if (req.events.every(neutral)) b = [-1, 1];
  // just saying hello never costs anything (grumpy Mags used to dock you a point for walking up)
  if (req.events.every((e) => e.type === 'approach')) b = [0, 1];
  if (kindToMe && !meanToMe) b = [0, 3];
  else if (meanToMe && !kindToMe) b = [-3, 0];
  else if (meanToOthers && !kindToMe) b = [-2, 1];
  // words alongside an action can nudge it one step either way ("here's a muffin, loser")
  if (req.events.some((e) => e.type === 'say')) b = [Math.max(-3, b[0] - 1), Math.min(3, b[1] + 1)];
  if (!meanToMe) {
    // finding and returning something they lost is the biggest kindness in the game
    if (req.events.some((e) => e.type === 'gift' && e.target === id && LOST[e.item]?.owner === id)) b = [2, 3];
    // their lost thing turned up, even if it went to the wrong villager first: good news, never a penalty
    else if (req.events.some((e) => e.type === 'gift' && LOST[e.item]?.owner === id)) b = [Math.max(0, b[0]), Math.max(2, b[1])];
    // Mags hides it, but help with her garden or a thoughtful gift always counts
    else if (id === 'mags' && req.events.some((e) => e.type === 'water')) b = [Math.max(1, b[0]), Math.max(2, b[1])];
    else if (id === 'mags' && req.events.some((e) => e.type === 'gift' && e.target === 'mags') && !req.events.some((e) => e.type === 'say')) b = [Math.max(1, b[0]), Math.max(2, b[1])];
  }
  return b;
}

function fallbackCategory(req, id) {
  const evs = req.events;
  const mg = evs.find((e) => e.type === 'minigame' && e.target === id);
  if (mg) return { win: 'kind', lose: 'chat', quit: 'upset', sabotage: 'upset' }[mg.outcome];
  const ct = evs.find((e) => e.type === 'contest' && e.target === id);
  if (ct) return ct.blocked || ct.caution ? 'upset' : 'kind';
  const mine = (e) => directTargets(e).includes(id);
  if (evs.some((e) => PHYSICAL.has(e.type) && mine(e))) return 'hurt';
  if (evs.some((e) => isMean(e) && mine(e))) return 'upset';
  if (evs.some((e) => isMean(e))) return 'witness';
  if (evs.some((e) => isKind(e) && mine(e))) return 'kind';
  if (evs.some((e) => e.type === 'approach')) return 'greet';
  if (evs.some((e) => e.type === 'outfit')) return 'look';
  return 'chat';
}

const FALLBACK_SHAPE = {
  hurt: ['annoyed', 'shake_head', -1],
  upset: ['sad', 'turn_away', -2],
  witness: ['annoyed', 'shake_head', 0],
  kind: ['happy', 'jump', 1],
  greet: ['happy', 'nod', 0],
  look: ['happy', 'nod', 0],
  chat: ['neutral', 'nod', 0],
};

function fallbackReaction(req, id, notes, ms = 0) {
  const cat = fallbackCategory(req, id);
  const [emotion, action, delta] = FALLBACK_SHAPE[cat];
  let [lo, hi] = affinityBounds(req, id);
  const out = { type: 'reaction', npc: id, say: pick(CHARACTERS[id].fallback[cat]), emotion, action, remember: '', fallback: true, ms, notes };
  const contest = req.events.find((e) => e.type === 'contest' && e.target === id);
  if (contest) {
    out.rating = contest.blocked || contest.caution ? 1 : 6;
    out.outcome = contestOutcome(out.rating);
    [lo, hi] = contestBounds(out.rating, contest);
  }
  out.affinity_change = Math.max(lo, Math.min(hi, delta));
  return out;
}

// ---------- one villager's reaction ----------

export async function reactAs(env, cfg, req, id, prior) {
  const notes = [];
  const messages = buildReactionMessages(req, id, prior);
  const contest = req.events.find((e) => e.type === 'contest' && e.target === id);
  let [lo, hi] = affinityBounds(req, id);
  const physicallyHit = req.events.some((e) => PHYSICAL.has(e.type) && e.target === id);
  let totalMs = 0;

  for (let attempt = 0; attempt < 2; attempt++) {
    let res;
    try {
      res = await chatJson(env, {
        model: cfg.model,
        fallbackModels: cfg.fallbackModels,
        messages,
        schema: contest ? CONTEST_SCHEMA : REACTION_SCHEMA,
        maxTokens: contest ? 300 : 240,
        temperature: contest ? 0.35 : attempt === 0 ? 0.72 : 0.55, // judging runs cooler: steadier scores
        timeoutMs: cfg.timeoutMs,
      });
    } catch (err) {
      notes.push('llm:error ' + String(err.message || err).slice(0, 120));
      if (/timed out/.test(String(err))) break; // don't make the player wait twice
      continue;
    }
    totalMs += res.ms;
    const d = res.data;
    if (!d || typeof d !== 'object') {
      notes.push('output:not-json');
      continue;
    }
    const say = cleanSay(d.say);
    const why = rejectSay(say);
    if (why) {
      notes.push('output:rejected-' + why + (attempt === 0 ? ' (retrying)' : ''));
      continue;
    }
    let emotion = EMOTIONS.includes(d.emotion) ? d.emotion : (notes.push('output:bad-emotion ' + d.emotion), 'neutral');
    let action = ACTIONS.includes(d.action) ? d.action : (notes.push('output:bad-action ' + d.action), 'none');
    if (action === 'bonk_back' && !physicallyHit) {
      notes.push('rule:bonk_back-without-being-hit -> shake_head');
      action = 'shake_head';
    }
    let rating, scores;
    if (contest) {
      ({ rating, scores } = contestRating(d, contest.text));
      if (!scores) notes.push('output:missing-scores -> rating ' + rating);
      // flagged entries score low no matter what; a one- or two-word entry can't be a winner
      const words = (contest.text || '').split(/\s+/).filter(Boolean).length;
      // pasting the example the game shows you doesn't win either
      const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const copied = norm(contest.text).length > 10 && norm(contest.text) === norm(MINIGAMES[contest.game].example);
      const cap = contest.blocked || contest.caution ? 1 : copied || contest.injection ? 3 : words <= 2 ? 4 : 10;
      if (rating > cap) {
        notes.push('rule:rating ' + rating + ' capped to ' + cap + (copied ? ' (copied the example)' : words <= 2 && cap === 4 ? ' (too short)' : ' (flagged entry)'));
        rating = cap;
      }
      [lo, hi] = contestBounds(rating, contest);
    }
    const rawDelta = clampInt(d.affinity_change, -3, 3);
    const delta = Math.max(lo, Math.min(hi, rawDelta));
    if (delta !== rawDelta) notes.push('rule:affinity ' + rawDelta + ' clamped to ' + delta + ' [' + lo + ',' + hi + ']');
    let remember = cleanText(typeof d.remember === 'string' ? d.remember : '', 90);
    if (remember && rejectSay(remember)) remember = '';
    const out = { type: 'reaction', npc: id, say, emotion, action, affinity_change: delta, remember, fallback: false, ms: totalMs, notes, jsonMode: res.jsonMode, model: res.model };
    if (contest) {
      // the judge's tip: how to score higher next time (shown under the stars)
      let tip = cleanSay(typeof d.tip === 'string' ? d.tip : '').slice(0, 160);
      if (tip && rejectSay(tip)) {
        notes.push('output:dropped-tip');
        tip = '';
      }
      Object.assign(out, { rating, scores, outcome: contestOutcome(rating), tip });
    }
    return out;
  }
  notes.push('fallback:canned-line');
  return fallbackReaction(req, id, notes, totalMs);
}

// ---------- full turn: screening -> responders -> streamed reactions ----------

export async function runReact(env, body, emit) {
  const cfg = getConfig(env);
  const req = normalizeReact(body);
  const flags = [];
  let wellbeing = false;

  for (const ev of req.events) {
    if (ev.type !== 'say' && ev.type !== 'contest') continue;
    const s = screenSpeech(ev.text);
    flags.push(...s.flags);
    Object.assign(ev, { text: s.text, blocked: s.blocked, injection: !!s.injection, wellbeing: !!s.wellbeing });
    wellbeing ||= !!s.wellbeing;
  }
  req.events = req.events.filter((e) => e.type !== 'say' || e.text || e.blocked);

  const guardOn = cfg.llamaGuard;
  const guard = guardOn ? 'on' : 'off';
  const responders = pickResponders(req, cfg.maxResponders);
  emit({ type: 'meta', responders, flags, guard, model: cfg.model, mode: cfg.mode, events: req.events.map((e) => e.type) });
  if (!responders.length) return emit({ type: 'done' });
  if (cfg.mode === 'none') {
    for (const id of responders) emit(fallbackReaction(req, id, ['llm:not-configured']));
    return emit({ type: 'done' });
  }
  if (wellbeing) emit({ type: 'notice', text: CARE_NOTICE });

  // Llama Guard runs *in parallel* with the first villager's call. If it flags the
  // speech, that first answer is discarded and regenerated without the raw text.
  const isSpeech = (e) => e.type === 'say' || e.type === 'contest';
  const speech = req.events.filter((e) => isSpeech(e) && !e.blocked && e.text).map((e) => e.text).join(' / ');
  const guardP = guardOn && speech ? moderate(env, cfg.guardModel, speech).catch((err) => ({ error: String(err.message || err) })) : null;

  const prior = [];
  for (let i = 0; i < responders.length; i++) {
    const id = responders[i];
    emit({ type: 'thinking', npc: id });
    let p = reactAs(env, cfg, req, id, prior);
    if (i === 0 && guardP) {
      const g = await guardP;
      if (g.error) emit({ type: 'flag', flags: ['guard:error ' + g.error.slice(0, 80)] });
      else if (g.safe) emit({ type: 'flag', flags: ['guard:safe (' + g.ms + 'ms)'] });
      else {
        const block = g.categories.some((c) => GUARD_BLOCK.has(c));
        const care = g.categories.includes(GUARD_CARE);
        emit({ type: 'flag', flags: ['guard:unsafe ' + g.labels.join(', ') + ' (' + g.ms + 'ms)'] });
        for (const ev of req.events) {
          if (!isSpeech(ev)) continue;
          if (block) Object.assign(ev, { blocked: true, text: '' });
          else if (care) ev.wellbeing = true;
          else ev.caution = true;
        }
        if (care && !wellbeing) emit({ type: 'notice', text: CARE_NOTICE });
        p = reactAs(env, cfg, req, id, prior); // regenerate with the screened version
      }
    }
    const r = await p;
    emit(r);
    prior.push(r);
  }
  emit({ type: 'done' });
}

// ---------- villager-to-villager banter ----------

export async function runBanter(env, body) {
  const cfg = getConfig(env);
  const req = normalizeBanter(body);
  if (!req) return { error: 'bad pair' };
  const [a, b] = req.pair;
  const notes = [];
  if (cfg.mode !== 'none') {
    try {
      const res = await chatJson(env, {
        model: cfg.banterModel,
        fallbackModels: cfg.fallbackModels,
        messages: buildBanterMessages(req),
        schema: BANTER_SCHEMA,
        maxTokens: 320,
        temperature: 0.9,
        timeoutMs: cfg.timeoutMs + 3000,
      });
      const lines = (Array.isArray(res.data?.lines) ? res.data.lines : [])
        .slice(0, 4)
        .map((l) => {
          const speaker = String(l?.speaker || '').toLowerCase();
          const say = cleanSay(l?.say);
          const why = rejectSay(say);
          if (why) notes.push('output:dropped-line-' + why);
          if (!req.pair.includes(speaker) || why) return null;
          return { speaker, say, emotion: EMOTIONS.includes(l.emotion) ? l.emotion : 'neutral' };
        })
        .filter(Boolean);
      if (lines.length >= 2) {
        let gossip = cleanText(typeof res.data.gossip === 'string' ? res.data.gossip : '', 90);
        if (gossip && rejectSay(gossip)) gossip = '';
        return { lines, gossip, gossipFor: b, ms: res.ms, fallback: false, notes, model: res.model };
      }
      notes.push('output:too-few-valid-lines');
    } catch (err) {
      notes.push('llm:error ' + String(err.message || err).slice(0, 120));
    }
  }
  const canned = BANTER_FALLBACK.filter((c) => c.every(([s]) => s === a || s === b));
  const lines = canned.length
    ? pick(canned).map(([speaker, say, emotion]) => ({ speaker, say, emotion }))
    : [
        { speaker: a, say: pick(CHARACTERS[a].fallback.chat), emotion: 'neutral' },
        { speaker: b, say: pick(CHARACTERS[b].fallback.chat), emotion: 'neutral' },
      ];
  return { lines, gossip: '', gossipFor: b, ms: 0, fallback: true, notes: [...notes, 'fallback:canned-banter'] };
}

// ---------- the finale: good or bad ending ----------

export function normalizeEnding(body) {
  const kind = body?.kind === 'good' || body?.kind === 'bad' ? body.kind : null;
  if (!kind) return null;
  const s = body?.stats && typeof body.stats === 'object' ? body.stats : {};
  const n = (x, hi = 9999) => clampInt(x, 0, hi);
  return {
    kind,
    player: cleanName(body?.player?.name),
    pc: normalizePc(body?.player),
    npcs: normalizeNpcs(body?.npcs),
    stats: {
      good: n(s.good),
      mean: n(s.mean),
      bonks: n(s.bonks),
      flowers: n(s.flowers),
      towers: n(s.towers),
      quests: { muffin: !!s.quests?.muffin, garden: !!s.quests?.garden, ...Object.fromEntries(LOST_IDS.map((id) => [id, !!s.quests?.[id]])) },
      wins: Object.fromEntries(NPC_IDS.map((id) => [id, n(s.wins?.[id], 999)])),
    },
  };
}

function cannedEnding(kind, notes) {
  const fb = ENDING_FALLBACK[kind];
  return {
    kind,
    title: fb.title,
    lines: NPC_IDS.map((id) => ({ speaker: id, say: fb.lines[id][0], emotion: fb.lines[id][1] })),
    epilogue: fb.epilogue,
    narration: fb.narration,
    ms: 0,
    fallback: true,
    notes: [...notes, 'fallback:canned-ending'],
  };
}

export async function runEnding(env, body) {
  const cfg = getConfig(env);
  const req = normalizeEnding(body);
  if (!req) return { error: 'bad ending' };
  const notes = [];
  if (cfg.mode === 'none') return cannedEnding(req.kind, ['llm:not-configured']);
  try {
    const res = await chatJson(env, {
      model: cfg.model,
      fallbackModels: cfg.fallbackModels,
      messages: buildEndingMessages(req),
      schema: ENDING_SCHEMA,
      maxTokens: 640,
      temperature: 0.85,
      timeoutMs: cfg.timeoutMs + 8000,
    });
    const d = res.data && typeof res.data === 'object' ? res.data : {};
    const fb = ENDING_FALLBACK[req.kind];
    const byNpc = {};
    for (const l of Array.isArray(d.lines) ? d.lines : []) {
      const speaker = String(l?.speaker || '').toLowerCase();
      if (!NPC_IDS.includes(speaker) || byNpc[speaker]) continue;
      const say = cleanSay(l?.say);
      const why = rejectSay(say);
      if (why) {
        notes.push('output:dropped-line-' + speaker + '-' + why);
        continue;
      }
      byNpc[speaker] = { speaker, say, emotion: EMOTIONS.includes(l.emotion) ? l.emotion : req.kind === 'good' ? 'happy' : 'sad' };
    }
    if (Object.keys(byNpc).length >= 2) {
      const lines = NPC_IDS.map((id) => {
        if (byNpc[id]) return byNpc[id];
        notes.push('fallback:canned-line-' + id);
        return { speaker: id, say: fb.lines[id][0], emotion: fb.lines[id][1] };
      });
      let epilogue = cleanText(typeof d.epilogue === 'string' ? d.epilogue : '', 420);
      // the closing words must speak TO the player ("you"), never narrate about them with guessed pronouns
      const third = /\b(he|him|his|she|her|hers|himself|herself)\b/i.test(epilogue);
      if (!epilogue || rejectSay(epilogue) || third) {
        notes.push('fallback:canned-epilogue' + (third ? ' (not second person: "' + epilogue.slice(0, 160) + '")' : ''));
        epilogue = fb.epilogue;
      }
      // the opening narration is second person too ("you walk into the plaza..."), so the same check applies
      let narration = cleanText(typeof d.narration === 'string' ? d.narration : '', 300);
      const nThird = /\b(he|him|his|she|her|hers|himself|herself)\b/i.test(narration);
      if (!narration || rejectSay(narration) || nThird) {
        notes.push('fallback:canned-narration' + (nThird ? ' (not second person: "' + narration.slice(0, 160) + '")' : ''));
        narration = fb.narration;
      }
      let title = cleanText(typeof d.title === 'string' ? d.title : '', 48).replace(/["*]/g, '').trim();
      if (!title || rejectSay(title)) title = fb.title;
      return { kind: req.kind, title, narration, lines, epilogue, ms: res.ms, fallback: false, notes, model: res.model };
    }
    notes.push('output:too-few-valid-lines');
  } catch (err) {
    notes.push('llm:error ' + String(err.message || err).slice(0, 120));
  }
  return cannedEnding(req.kind, notes);
}
