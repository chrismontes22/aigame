// Cloudflare Worker entry: serves the game (static assets) and the LLM API.
//   GET  /api/health  -> which model and LLM mode are active
//   POST /api/react   -> NDJSON stream: meta, thinking, reaction..., done
//   POST /api/banter  -> JSON: two villagers chatting
//   POST /api/ending  -> JSON: the good or bad ending, written from the villagers' memories

import { runReact, runBanter, runEnding, getConfig } from './engine.js';

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: JSON_HEADERS });

async function readBody(request) {
  const text = await request.text();
  if (text.length > 24_000) throw Object.assign(new Error('payload too large'), { status: 413 });
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error('invalid json'), { status: 400 });
  }
}

// Only the game page itself may spend your Workers AI quota.
function sameOrigin(request, url) {
  const origin = request.headers.get('origin');
  if (!origin) return true; // non-browser clients; rate limiting still applies
  try {
    return new URL(origin).host === url.host;
  } catch {
    return false;
  }
}

async function rateLimited(env, request, bucket) {
  if (!env.RATE_LIMITER?.limit) return false;
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  const { success } = await env.RATE_LIMITER.limit({ key: bucket + ':' + ip });
  return !success;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

    if (url.pathname === '/api/health') {
      const c = getConfig(env);
      return json({ ok: true, model: c.model, banterModel: c.banterModel, llamaGuard: c.llamaGuard ? 'on' : 'off', guardModel: c.guardModel, mode: c.mode });
    }
    if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    if (!sameOrigin(request, url)) return json({ error: 'forbidden' }, 403);
    if (await rateLimited(env, request, url.pathname)) return json({ error: 'slow down a little!' }, 429);

    let body;
    try {
      body = await readBody(request);
    } catch (err) {
      return json({ error: err.message }, err.status || 400);
    }

    if (url.pathname === '/api/react') {
      // Stream each villager's reaction as soon as it's ready (newline-delimited JSON).
      const { readable, writable } = new TransformStream();
      const writer = writable.getWriter();
      const enc = new TextEncoder();
      const emit = (obj) => writer.write(enc.encode(JSON.stringify(obj) + '\n')).catch(() => {});
      ctx.waitUntil(
        runReact(env, body, emit)
          .catch((err) => emit({ type: 'error', error: String(err.message || err) }))
          .finally(() => writer.close().catch(() => {}))
      );
      return new Response(readable, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' } });
    }

    if (url.pathname === '/api/banter') {
      const out = await runBanter(env, body);
      return json(out, out.error ? 400 : 200);
    }

    if (url.pathname === '/api/ending') {
      const out = await runEnding(env, body);
      return json(out, out.error ? 400 : 200);
    }

    return json({ error: 'not found' }, 404);
  },
};
