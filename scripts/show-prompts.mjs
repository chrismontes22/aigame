// Prints the exact prompts the villagers receive for a sample moment, so you can read
// and tweak them without running the game:   npm run show:prompts
import { buildReactionMessages, buildBanterMessages } from '../src/prompts.js';
import { normalizeReact, normalizeBanter, pickResponders } from '../src/engine.js';
import { screenSpeech } from '../src/guardrails.js';

// The moment: Sam bonked Mags twice, then immediately apologised. Biscuit is nearby, Quill is far away.
const body = {
  player: { name: 'Sam' },
  events: [
    { type: 'bonk', target: 'mags', count: 2 },
    { type: 'say', text: "Sorry Mags! That was an accident, honest.", to: 'mags' },
  ],
  npcs: {
    mags: { dist: 1.8, heard: true, affinity: 1, place: 'garden', memories: ['They watered my moonpetals without being asked.'] },
    biscuit: { dist: 6.5, heard: true, affinity: 4, place: 'garden', memories: ['They gave me a wildflower!'] },
    quill: { dist: 24, heard: false, affinity: 0, place: 'workshop', memories: [] },
  },
  transcript: [
    { who: 'biscuit', text: 'Mags, your moonpetals are glowing today!' },
    { who: 'mags', text: 'They glow every day, Biscuit.' },
    { who: 'player', text: 'Hi Mags! Can I help with the garden?' },
    { who: 'mags', text: "Hm. The can's by the fence. Don't drown them, kid." },
  ],
  world: { tower: 'standing', garden: { trampled: 0 }, cogReturned: false },
};
const req = normalizeReact(body);
for (const ev of req.events) if (ev.type === 'say') Object.assign(ev, screenSpeech(ev.text));
const responders = pickResponders(req, 3);
const first = responders[0];
const show = (title, msgs) => {
  console.log('\n' + '='.repeat(78) + '\n' + title + '\n' + '='.repeat(78));
  for (const m of msgs) console.log('\n--- [' + m.role + '] ---\n' + m.content);
};
console.log('Responders chosen (deterministic, no LLM): ' + responders.join(', ') + '  (the second one is a 65% roll, so it varies)');
show('REACTION PROMPT for ' + first + ' (first responder)', buildReactionMessages(req, first, []));
const other = first === 'mags' ? 'biscuit' : 'mags';
show('USER PROMPT for ' + other + ' (second responder; sees what ' + first + ' just said)', [
  buildReactionMessages(req, other, [{ npc: first, say: "Two bonks is not an accident, kid. Apology noted. Barely.", emotion: 'annoyed' }])[1],
]);
show('BANTER PROMPT (biscuit + mags)', buildBanterMessages(normalizeBanter({ ...body, pair: ['mags', 'biscuit'] })));
