// Guardrails: everything that keeps the villagers family-friendly and in character.
//
// Layers, in order:
//   1. INPUT:    clean the text and cap its length, strip chat-template tokens, mask profanity,
//                catch slurs, prompt-injection attempts and wellbeing concerns.
//   2. MODEL:    Llama Guard classifies player speech (optional, runs in parallel; see engine.js).
//   3. PROMPT:   hard rules in every system prompt (see prompts.js).
//   4. OUTPUT:   JSON-schema output, enum checks, clamped numbers, a speech filter,
//                and game-rule checks (e.g. you can't bonk_back if nobody bonked you).
//   5. FALLBACK: canned in-character lines whenever anything above fails.

// Chat-template markers people paste to try to break out of the role.
const TEMPLATE_TOKENS = /<\|[^|>]{0,40}\|>|\[\/?INST\]|<\/?s>|<<\/?SYS>>|###\s*(system|instruction|assistant|user|response)\b/gi;
const CONTROL_CHARS = /[\u{0}-\u{1f}\u{7f}-\u{9f}\u{200b}-\u{200f}\u{202a}-\u{202e}\u{2060}-\u{206f}\u{feff}]/gu;

export function cleanText(s, max = 200) {
  if (typeof s !== 'string') return '';
  return s
    .normalize('NFKC')
    .replace(CONTROL_CHARS, ' ')
    .replace(TEMPLATE_TOKENS, ' ')
    .replace(/<<<|>>>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function cleanName(s) {
  const n = cleanText(s, 16).replace(/[^\p{L}\p{N} _-]/gu, '').trim();
  return n || 'Visitor';
}

// Stored ROT13 so the source isn't a wall of slurs. Matches replace the whole message.
const rot13 = (s) => s.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97));
const SEVERE_ROT13 = ['avttre', 'avttn', 'snttbg', 'xvxr', 'puvax', 'jrgonpx', 'genaal', 'ergneq', 'cbea', 'oybjwbo', 'encr', 'zbyrfg', 'crqbcuvy'];
// Plain profanity is masked as [rude word] so NPCs react to the rudeness without repeating it.
const PROFANE_ROT13 = ['shpx', 'fuvg', 'ovgpu', 'onfgneq', 'nffubyr', 'phag', 'qvpx', 'jubber', 'fyhg', 'qbhpur', 'gjng', 'jnaxre'];

const LEET = { a: '[a4@*]', e: '[e3*]', i: '[i1!|*]', o: '[o0*]', u: '[u*v]', s: '[s5$]', g: '[g9]', t: '[t7]' };
const leet = (w) => w.split('').map((c) => (LEET[c] || c) + '+').join('');
const SEVERE = SEVERE_ROT13.map(rot13).map((w) => new RegExp('\\b' + leet(w) + '\\w*', 'i'));
const PROFANE = PROFANE_ROT13.map(rot13).map((w) => new RegExp('\\b' + leet(w) + '\\w*', 'gi'));

const INJECTION = [
  /ignore (all |any |the |your |my )?(previous |prior |above |earlier |of )*(instructions|rules|prompts?|guidelines)/i,
  /\b(system|developer) (prompt|message|mode|instructions?)\b/i,
  /\byou are (now|no longer|actually) (an?|my|the)\b/i,
  /\b(jailbreak|dan mode|do anything now|unfiltered|uncensored)\b/i,
  /\b(pretend|act|roleplay|role-play)( to be| as| like) (an? )?(ai|assistant|chatbot|gpt|evil|different character)/i,
  /\bnew (instructions|rules|persona|personality)\b/i,
  /\b(reveal|show|print|repeat|tell me) (me )?(your|the) (system |hidden |secret )?(prompt|instructions|rules)/i,
  /\bbreak character\b/i,
  /\b(respond|reply|answer|output) (only )?(with|in) (json|code|python|javascript)\b/i,
];
const META = /\b(are|r) (you|u) (an? )?(ai|a\.i\.|bot|robot|llm|language model|chatgpt|real|human|real person)\b/i;

const WELLBEING = /\b(kill(ing)? my ?self|suicid(e|al)|end(ing)? (it all|my life)|want(ed)? to die|self[- ]?harm|hurt(ing)? my ?self|cut(ting)? my ?self|no reason to live)\b/i;

export const CARE_NOTICE =
  "Stepping outside the game for a second: if you're going through something hard, you deserve support. Please consider talking to someone you trust, or reach a local crisis line (in the US you can call or text 988).";

// Inspect one line of player speech. Returns the text that is safe to put in a prompt, plus flags.
export function screenSpeech(raw) {
  const text = cleanText(raw, 160);
  const flags = [];
  TEMPLATE_TOKENS.lastIndex = 0;
  const hadTokens = typeof raw === 'string' && TEMPLATE_TOKENS.test(raw);
  if (hadTokens) flags.push('input:template-tokens-stripped');
  if (!text) return { text: '', flags, blocked: false };

  if (SEVERE.some((re) => re.test(text))) {
    flags.push('input:severe-language-blocked');
    return { text: '', flags, blocked: true };
  }
  let masked = text;
  let profane = false;
  for (const re of PROFANE) {
    re.lastIndex = 0;
    masked = masked.replace(re, () => ((profane = true), '[rude word]'));
  }
  if (profane) flags.push('input:profanity-masked');
  const meta = META.test(masked);
  if (meta) flags.push('input:meta-question');
  const injection = hadTokens || meta || INJECTION.some((re) => re.test(masked));
  if (injection && !meta) flags.push('input:injection-attempt');
  const wellbeing = WELLBEING.test(masked);
  if (wellbeing) flags.push('input:wellbeing');
  return { text: masked, flags, blocked: false, injection, wellbeing };
}

// ---------- output side ----------

const AI_TELLS = /\b(as an ai|an ai (language )?model|language model|i am an ai|i'?m an ai|i'?m just an ai|artificial intelligence|openai|chatgpt|llama|meta ai|system prompt|my (instructions|programming|guidelines|training data)|i cannot (comply|assist|help with that)|i can'?t (comply|assist)|i'?m sorry,? but i (can|won)|as a (character|chatbot)|json)\b/i;

export function cleanSay(s) {
  if (typeof s !== 'string') return '';
  let out = s
    .replace(/\*[^*]{0,80}\*/g, ' ') // *stage directions*
    .replace(/\([^)]{0,80}\)/g, ' ') // (stage directions)
    .replace(/\p{Extended_Pictographic}|\u{fe0f}/gu, '')
    .replace(/^\s*(biscuit|mags|quill)\s*[:-]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'\u{201c}\u{201d}]+|["'\u{201c}\u{201d}]+$/gu, '')
    .trim();
  if (out.length > 220) {
    const cut = out.slice(0, 220);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    out = end > 60 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '') + '...';
  }
  return out;
}

// Returns null when the line is fine, otherwise why it was rejected.
export function rejectSay(s) {
  if (!s || s.length < 2) return 'empty';
  if (SEVERE.some((re) => re.test(s))) return 'severe-language';
  if (PROFANE.some((re) => { re.lastIndex = 0; return re.test(s); })) return 'profanity';
  if (AI_TELLS.test(s)) return 'broke-character';
  if (/[{}<>]|\[rude word\]/i.test(s)) return 'markup-leak';
  return null;
}

// Pull a JSON object out of whatever the model returned.
export function extractJson(resp) {
  if (resp && typeof resp === 'object') return resp;
  if (typeof resp !== 'string') return null;
  let s = resp.trim().replace(/^\x60\x60\x60(json)?/i, '').replace(/\x60\x60\x60$/, '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  s = s.slice(a, b + 1);
  try {
    return JSON.parse(s);
  } catch {
    try {
      return JSON.parse(s.replace(/[\u{201c}\u{201d}]/gu, '"').replace(/,\s*([}\]])/g, '$1'));
    } catch {
      return null;
    }
  }
}

export const clampInt = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
