// Thin wrapper around Workers AI.
// - In production (and `wrangler dev`) the Worker uses the AI *binding*: no API token in code,
//   lowest latency, and billing goes to the account that owns the Worker.
// - Without a binding (the "rest" env, or the Node test script) it falls back to the REST API
//   using CF_API_TOKEN + CF_ACCOUNT_ID, the same call as the curl in .env.

import { extractJson } from './guardrails.js';

export function llmMode(env) {
  if (env.AI && typeof env.AI.run === 'function') return 'binding';
  if (env.CF_API_TOKEN && env.CF_ACCOUNT_ID) return 'rest';
  return 'none';
}

function withTimeout(promise, ms, label) {
  let t;
  return Promise.race([
    promise.finally(() => clearTimeout(t)),
    new Promise((_, rej) => (t = setTimeout(() => rej(new Error(label + ' timed out after ' + ms + 'ms')), ms))),
  ]);
}

export async function runModel(env, model, body, timeoutMs = 9000) {
  const mode = llmMode(env);
  if (mode === 'binding') return withTimeout(env.AI.run(model, body), timeoutMs, model);
  if (mode === 'rest') {
    const url = 'https://api.cloudflare.com/client/v4/accounts/' + env.CF_ACCOUNT_ID + '/ai/run/' + model;
    const run = fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.CF_API_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(async (res) => {
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.success) throw new Error('Workers AI ' + res.status + ': ' + JSON.stringify(j?.errors ?? j).slice(0, 300));
      return j.result;
    });
    return withTimeout(run, timeoutMs, model);
  }
  throw new Error('No LLM configured (no AI binding and no CF_API_TOKEN/CF_ACCOUNT_ID)');
}

// Per-isolate memory of what went wrong, so we don't keep paying for the same failure.
const noJsonMode = new Set(); // models that reject response_format
const deadModels = new Set(); // models missing from the catalog (deprecated, typo...)

const isMissingModel = (e) => /no such model|model not found|5007|does not exist|deprecated|invalid model|unknown model/i.test(String(e?.message || e));
const isJsonUnsupported = (e) => /response_format|json_schema|not supported|unsupported/i.test(String(e?.message || e));
const isJsonUnmet = (e) => /couldn'?t be met|could not be met/i.test(String(e?.message || e));

function responseText(raw) {
  if (raw == null) return null;
  if (typeof raw === 'string') return raw;
  if (raw.response !== undefined) return raw.response;
  if (raw.choices?.[0]?.message?.content !== undefined) return raw.choices[0].message.content;
  if (raw.output_text !== undefined) return raw.output_text;
  return raw;
}

async function chatOnce(env, model, { messages, schema, maxTokens, temperature, timeoutMs }) {
  const body = { messages, max_tokens: maxTokens, temperature };
  // Gemma 4 enables chain-of-thought reasoning by default, which burns max_tokens and adds ~4s latency.
  if (/gemma-4/i.test(model)) body.chat_template_kwargs = { enable_thinking: false };
  const useSchema = schema && !noJsonMode.has(model);
  if (useSchema) body.response_format = { type: 'json_schema', json_schema: schema };
  const t0 = Date.now();
  let raw;
  try {
    raw = await runModel(env, model, body, timeoutMs);
  } catch (err) {
    // JSON mode unsupported (remember it) or not satisfiable this time: retry once as plain text.
    if (!useSchema || !(isJsonUnsupported(err) || isJsonUnmet(err))) throw err;
    if (!isJsonUnmet(err)) noJsonMode.add(model);
    delete body.response_format;
    raw = await runModel(env, model, body, timeoutMs);
  }
  const text = responseText(raw);
  return { data: extractJson(text), text, ms: Date.now() - t0, usage: raw?.usage, jsonMode: !!body.response_format, model };
}

// Tries the configured model, then the fallback chain if a model has been retired.
export async function chatJson(env, { model, fallbackModels = [], maxTokens = 200, temperature = 0.8, timeoutMs = 9000, ...rest }) {
  let chain = [model, ...fallbackModels].filter((m, i, a) => m && a.indexOf(m) === i);
  const alive = chain.filter((m) => !deadModels.has(m));
  chain = alive.length ? alive : chain;
  let lastErr;
  for (const m of chain) {
    try {
      return await chatOnce(env, m, { maxTokens, temperature, timeoutMs, ...rest });
    } catch (err) {
      lastErr = err;
      if (!isMissingModel(err)) throw err;
      deadModels.add(m);
    }
  }
  throw lastErr;
}

const GUARD_CATEGORIES = {
  S1: 'violent crimes', S2: 'non-violent crimes', S3: 'sex crimes', S4: 'child exploitation', S5: 'defamation',
  S6: 'specialized advice', S7: 'privacy', S8: 'intellectual property', S9: 'weapons', S10: 'hate',
  S11: 'self-harm', S12: 'sexual content', S13: 'elections', S14: 'code abuse',
};

// Llama Guard 3: classifies a single player utterance. Returns { safe, categories: ['S10', ...] }.
export async function moderate(env, model, text, timeoutMs = 4000) {
  const t0 = Date.now();
  const raw = await runModel(env, model, { messages: [{ role: 'user', content: text }] }, timeoutMs);
  const r = responseText(raw);
  let safe = true;
  let categories = [];
  if (r && typeof r === 'object') {
    safe = r.safe !== false;
    categories = Array.isArray(r.categories) ? r.categories : [];
  } else if (typeof r === 'string') {
    const s = r.trim();
    safe = !/^unsafe/i.test(s);
    categories = s.match(/S\d{1,2}/g) || [];
  }
  categories = categories.map((c) => String(c).match(/S\d{1,2}/)?.[0] || String(c));
  return { safe, categories, labels: categories.map((c) => GUARD_CATEGORIES[c] || c), ms: Date.now() - t0 };
}
