// The orchestration layer between the game and the LLM. Pure functions plus an emit()
// callback, so the Worker, the Node prompt tester, and any future host can share it.

import { CHARACTERS, NPC_IDS, BANTER_FALLBACK } from './characters.js';
import { EMOTIONS, ACTIONS, REACTION_SCHEMA, BANTER_SCHEMA, buildReactionMessages, buildBanterMessages } from './prompts.js';
import { cleanText, cleanName, screenSpeech, cleanSay, rejectSay, clampInt, pick, CARE_NOTICE } from './guardrails.js';
import { chatJson, moderate, llmMode } from './llm.js';

const EVENT_TYPES = new Set(['say', 'bonk', 'stomp', 'throw_hit', 'gift', 'wave', 'approach', 'water', 'trample', 'topple', 'take_muffin', 'eat', 'toss_pond']);
const ITEMS = new Set(['muffin', 'flower', 'cog', 'can']);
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
    model: env.MODEL || '@cf/meta/llama-3.1-8b-instruct-fp8-fast',
    banterModel: env.BANTER_MODEL || env.MODEL || '@cf/meta/llama-3.1-8b-instruct-fp8-fast',
    guardModel: env.GUARD_MODEL || '@cf/meta/llama-guard-3-8b',
    // used only if a model above is retired from the Workers AI catalog
    fallbackModels: (env.FALLBACK_MODELS || '@cf/meta/llama-3.1-8b-instruct-fp8,@cf/meta/llama-3.2-3b-instruct')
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

function normalizeWorld(w) {
  w = w && typeof w === 'object' ? w : {};
  return {
    tower: w.tower === 'toppled' ? 'toppled' : 'standing',
    garden: { trampled: clampInt(w.garden?.trampled, 0, 40) },
    cogReturned: !!w.cogReturned,
  };
}

export function normalizeReact(body) {
  const events = (Array.isArray(body?.events) ? body.events : [])
    .slice(0, 6)
    .filter((e) => e && EVENT_TYPES.has(e.type))
    .map((e) => ({
      type: e.type,
      target: isNpc(e.target) ? e.target : null,
      to: isNpc(e.to) ? e.to : null,
      item: ITEMS.has(e.item) ? e.item : null,
      count: clampInt(e.count || 1, 1, 20),
      text: e.type === 'say' ? e.text : undefined,
      first: !!e.first,
      healed: clampInt(e.healed, 0, 40),
    }))
    // events that need a target must have one
    .filter((e) => !['bonk', 'stomp', 'throw_hit', 'gift', 'wave', 'approach'].includes(e.type) || e.target);
  const npcs = normalizeNpcs(body?.npcs);
  return {
    player: cleanName(body?.player?.name),
    events,
    npcs,
    witnesses: NPC_IDS.filter((id) => npcs[id].heard),
    transcript: normalizeTranscript(body?.transcript),
    world: normalizeWorld(body?.world),
  };
}

export function normalizeBanter(body) {
  const pair = Array.isArray(body?.pair) ? body.pair.filter(isNpc) : [];
  if (pair.length !== 2 || pair[0] === pair[1]) return null;
  return {
    player: cleanName(body?.player?.name),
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
    case 'toss_pond': return { cog: ['quill'], can: ['mags'], muffin: ['biscuit'] }[ev.item] || [];
    case 'eat': return [];
    default: return ev.target ? [ev.target] : [];
  }
}

const isMean = (ev) => PHYSICAL.has(ev.type) || ev.type === 'trample' || ev.type === 'topple' || (ev.type === 'toss_pond' && !!directTargets(ev).length);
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

// Keep the LLM's judgment consistent with what actually happened in the game.
function affinityBounds(req, id) {
  let kindToMe = false, meanToMe = false, meanToOthers = false;
  for (const ev of req.events) {
    const mine = directTargets(ev).includes(id);
    if (isKind(ev)) kindToMe ||= mine;
    if (isMean(ev)) mine ? (meanToMe = true) : (meanToOthers = true);
  }
  let b = [-3, 3];
  if (kindToMe && !meanToMe) b = [0, 3];
  else if (meanToMe && !kindToMe) b = [-3, 0];
  else if (meanToOthers && !kindToMe) b = [-2, 1];
  // words alongside an action can nudge it one step either way ("here's a muffin, loser")
  if (req.events.some((e) => e.type === 'say')) b = [Math.max(-3, b[0] - 1), Math.min(3, b[1] + 1)];
  return b;
}

function fallbackCategory(req, id) {
  const evs = req.events;
  const mine = (e) => directTargets(e).includes(id);
  if (evs.some((e) => PHYSICAL.has(e.type) && mine(e))) return 'hurt';
  if (evs.some((e) => isMean(e) && mine(e))) return 'upset';
  if (evs.some((e) => isMean(e))) return 'witness';
  if (evs.some((e) => isKind(e) && mine(e))) return 'kind';
  if (evs.some((e) => e.type === 'approach')) return 'greet';
  return 'chat';
}

const FALLBACK_SHAPE = {
  hurt: ['annoyed', 'shake_head', -1],
  upset: ['sad', 'turn_away', -2],
  witness: ['annoyed', 'shake_head', 0],
  kind: ['happy', 'jump', 1],
  greet: ['happy', 'nod', 0],
  chat: ['neutral', 'nod', 0],
};

function fallbackReaction(req, id, notes, ms = 0) {
  const cat = fallbackCategory(req, id);
  const [emotion, action, delta] = FALLBACK_SHAPE[cat];
  return { type: 'reaction', npc: id, say: pick(CHARACTERS[id].fallback[cat]), emotion, action, affinity_change: delta, remember: '', fallback: true, ms, notes };
}

// ---------- one villager's reaction ----------

export async function reactAs(env, cfg, req, id, prior) {
  const notes = [];
  const messages = buildReactionMessages(req, id, prior);
  const [lo, hi] = affinityBounds(req, id);
  const physicallyHit = req.events.some((e) => PHYSICAL.has(e.type) && e.target === id);
  let totalMs = 0;

  for (let attempt = 0; attempt < 2; attempt++) {
    let res;
    try {
      res = await chatJson(env, {
        model: cfg.model,
        fallbackModels: cfg.fallbackModels,
        messages,
        schema: REACTION_SCHEMA,
        maxTokens: 180,
        temperature: attempt === 0 ? 0.85 : 0.6,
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
    const rawDelta = clampInt(d.affinity_change, -3, 3);
    const delta = Math.max(lo, Math.min(hi, rawDelta));
    if (delta !== rawDelta) notes.push('rule:affinity ' + rawDelta + ' clamped to ' + delta + ' [' + lo + ',' + hi + ']');
    let remember = cleanText(typeof d.remember === 'string' ? d.remember : '', 90);
    if (remember && rejectSay(remember)) remember = '';
    return { type: 'reaction', npc: id, say, emotion, action, affinity_change: delta, remember, fallback: false, ms: totalMs, notes, jsonMode: res.jsonMode, model: res.model };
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
    if (ev.type !== 'say') continue;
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
  const speech = req.events.filter((e) => e.type === 'say' && !e.blocked).map((e) => e.text).join(' / ');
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
          if (ev.type !== 'say') continue;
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
