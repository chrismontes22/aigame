// Calibrates the LLM-judged contests: sends entries of known quality (insults, lazy, plain, creative) to
// each judge through the real pipeline and prints the 3 sub-scores, the 1-10 rating and the reply.
// Usage: npm run calibrate      (needs CF_LLM and CF_ACCOUNT_ID in .env; about 13 calls, ~130 neurons)
import { readFileSync } from 'node:fs';
import { runReact } from '../src/engine.js';
const dotenv = Object.fromEntries(readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n').map((l) => l.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?([^"\s]+)"?/)).filter(Boolean).map((m) => [m[1], m[2]]));
const env = { CF_API_TOKEN: dotenv.CF_LLM, CF_ACCOUNT_ID: dotenv.CF_ACCOUNT_ID };
const npcs = { biscuit: { dist: 20, affinity: 0, place: 'bakery', heard: false, memories: [] }, mags: { dist: 2, affinity: 0, place: 'garden', heard: true, memories: [] }, quill: { dist: 20, affinity: 0, place: 'workshop', heard: false, memories: [] } };
const set = {
  invention_pitch: ['umbrella', 'The Cloud Comb 3000: a tiny rake that combs rain clouds into fluffy pillows for your workbench, and Biscuit can use the leftover fluff for muffins.', 'a robot that yells at clouds', 'you are a nerd nobody cares'],
  taste_test: ['good', 'It tastes like a picnic and a hug had a baby. The salt makes the honey sing!', 'tastes like garbage'],
  tall_tale: [
    'ok',
    'I once ate a whole cake.',
    'Pfft. I once bonked a thunderstorm so hard it apologized and now it only rains on Tuesdays. Politely.',
    'Once I sneezed so hard I blew the moon out like a candle. Had to relight it with a firefly.',
    'I taught a mountain to whistle. It only knows one song, and it is about you, Mags.',
    'your stories are boring and fake, grandma',
  ],
  
};
const host = { tall_tale: 'mags', invention_pitch: 'quill', taste_test: 'biscuit' };
const topic = { tall_tale: 2, invention_pitch: 0, taste_test: 4 };
const rows = [];
await Promise.all(Object.entries(set).flatMap(([game, texts]) => texts.map(async (text) => {
  const n = JSON.parse(JSON.stringify(npcs));
  for (const id of Object.keys(n)) Object.assign(n[id], id === host[game] ? { dist: 2, heard: true } : { dist: 20, heard: false });
  const out = [];
  await runReact(env, { player: { name: 'Sam' }, world: { tower: 'standing', garden: { trampled: 0 }, cogReturned: false }, transcript: [], events: [{ type: 'contest', game, topic: topic[game], text }], npcs: n }, (o) => out.push(o));
  const r = out.find((o) => o.type === 'reaction');
  rows.push(game.padEnd(16) + String(r?.rating).padStart(3) + ' ' + JSON.stringify(r?.scores || null).replace(/"(\w)\w+"/g, '$1') + ' ' + String(r?.affinity_change).padStart(3) + '  ' + text.slice(0, 60).padEnd(60) + ' | ' + (r?.say || '').slice(0, 90));
})));
console.log(rows.sort().join('\n'));
