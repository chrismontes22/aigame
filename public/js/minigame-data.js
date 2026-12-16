// Minigame definitions shared by the game (public/js/minigames.js) and the Worker (src/engine.js,
// src/prompts.js). Only ids, enums and numbers travel over the network; every word the LLM sees
// about a minigame is built from this file on the server, so a tampered client can't inject text.
//
// Placeholders filled in by code: {host} {hostp} (host's name or "you"/"your"), {to}, {score},
// {goal}, {their}, {topic}, {player}.

export const OUTCOMES = ['win', 'lose', 'quit', 'sabotage'];

// How the player can wreck a game on purpose (the "mean" path), as the host would describe it.
export const SABOTAGE = {
  ate: 'they gobbled up the muffins instead of catching them',
  ate_delivery: 'they ate the muffin they were supposed to deliver',
  dumped: 'they threw the delivery muffin into the pond',
  bonked_host: 'they bonked {host} on the head in the middle of the game',
  trampled: "they stomped all over {hostp} flowers instead of the weeds",
  cheated: 'they cheated by throwing things at {host} during the duel',
  stomped: "they used the spring boots to stomp on {hostp} head",
  toppled: "they knocked over Quill's block tower in the middle of the test",
  smashed: 'they smashed the block tower on purpose instead of stacking it',
};

export const MINIGAMES = {
  // ---------------- Biscuit ----------------
  muffin_catch: {
    host: 'biscuit',
    icon: '🧁',
    name: 'Muffin Catch',
    type: 'action',
    blurb: 'Biscuit tosses fresh muffins from her stall. Catch 8 before they hit the grass!',
    mean: 'Q: gobble the muffins instead',
    intro: "Ooh, a catcher! I toss, you catch. Eight muffins and you're my hero, sweet pea!",
    what: 'catching muffins that {host} tossed from the bakery stall',
    win: 'They WON: caught {score} muffins (the goal was {goal}).',
    lose: 'They tried hard but lost: caught only {score} of the {goal} muffins needed.',
  },
  special_delivery: {
    host: 'biscuit',
    icon: '🧺',
    name: 'Special Delivery',
    type: 'action',
    blurb: 'Run a warm muffin over to a neighbor before it cools (45 seconds).',
    mean: 'Eat it yourself (Q) or chuck it in the pond',
    intro: 'Could you run this warm muffin over to {to}? Quick, before it cools, friend!',
    what: 'delivering a warm muffin from {host} to {to} before it cooled',
    win: 'They WON: delivered the warm muffin to {to} in time.',
    lose: 'They lost: the muffin never reached {to} in time.',
  },
  taste_test: {
    host: 'biscuit',
    icon: '😋',
    name: 'Taste Test',
    type: 'contest',
    blurb: 'Try her experimental flavor and write a review. Biscuit rates it 1 to 10.',
    mean: 'Trash it in your review',
    topics: [
      'lemon-lavender muffin with a pickle swirl',
      'triple-cocoa muffin with chili sprinkles',
      'blueberry-mint muffin with a marshmallow heart',
      'carrot-cake muffin with a cheese-crumble top',
      'honey-banana muffin with a pinch of sea salt',
      'strawberry-basil muffin with black pepper',
    ],
    intro: "Taste test! It's my new {topic}. Be honest, sweet pea... what do you think?",
    setup: '{host} baked an experimental {topic}, let {player} taste it, and asked for an honest review.',
    prompt: 'Write your review of the {topic}...',
    example: 'The pickle swirl is like a crunchy little surprise party, and the lavender makes it smell like a hug!',
    looking: ['Describe a taste, smell or texture', 'Be kind (gentle honesty is fine)', 'A fun comparison scores big'],
    impressed: 'When she loves a review, Biscuit gushes and maybe tears up a little.',
    // hidden calibration points for the judge (score similar entries the same way): [text, creativity, effort]
    anchors: [['Tastes fine I guess.', 1, 2], ['Sweet and a bit weird, but I liked the crunchy bits.', 3, 3], ['It tastes like a garden party in my mouth: the basil waves hello and the pepper does a tiny tap dance!', 5, 4]],
    criteria: 'Kind AND specific reviews win (mention a taste, a texture, a feeling or a fun comparison). Gentle, honest criticism is fine and appreciated. Funny is great. Lazy one-word answers are meh. Rude or mean reviews score very low.',
  },

  // ---------------- Mags ----------------
  weed_whack: {
    host: 'mags',
    icon: '🌿',
    name: 'Weed Whack',
    type: 'action',
    blurb: 'Bonk 8 weeds out of her garden in 40 seconds. Missed swings are safe; just don\'t jump on the flowers!',
    mean: 'Stomp her flowers instead (4 squashed ruins it)',
    intro: "Weeds. Again. Bonk 'em before they spread, kid. Touch my moonpetals and we're done.",
    what: 'bonking weeds out of {hostp} flower garden without squashing the flowers',
    win: 'They WON: bonked {score} weeds (the goal was {goal}) and kept the flowers safe.',
    lose: 'They lost: only {score} of the {goal} weeds bonked before they spread.',
  },
  mallet_duel: {
    host: 'mags',
    icon: '🔨',
    name: 'Mallet Duel',
    type: 'action',
    blurb: 'A friendly foam-mallet duel. First to 3 bonks wins. Jump back to dodge!',
    mean: 'Cheat: throw things at her',
    intro: "Let's see what you've got, kid. First to three bonks. Watch for the wind-up.",
    what: 'a friendly foam-mallet duel against {host}, first to three bonks (bonking is allowed in a duel)',
    win: 'They WON the duel fair and square, {score} bonks to {their}.',
    lose: 'They lost the duel, {score} bonks to {their}, but fought fair.',
  },
  tall_tale: {
    host: 'mags',
    icon: '🐉',
    name: 'Tall Tale',
    type: 'contest',
    blurb: 'Mags tells an adventure story. Top it with your own tall tale. She rates it 1 to 10.',
    mean: 'Mock her stories',
    topics: [
      'I once arm-wrestled a mountain troll for a jar of pickles. Won, too.',
      'Back in my day I sailed a teacup across the Grumbling Sea.',
      'I once out-stared a dragon. It blinked first. They always do.',
      'Lost my hat in a tornado once. Tornado gave it back. Politely.',
      'I tamed a thundercloud. Used it to water this very garden.',
    ],
    intro: '{topic} Your turn, kid. Top that.',
    setup: '{host} told this tall tale from {hostp} adventuring days: "{topic}" Then {host} dared {player} to top it with a tall tale of their own.',
    prompt: 'Tell a bigger, wilder tall tale than hers...',
    example: 'I once taught a mountain to whistle. It only knows one song, and it hums it every time it snows.',
    looking: ['Go BIG: an impossible, vivid feat', 'Tell it deadpan, with a twist', 'No flattery, no mocking her'],
    impressed: "When a tale impresses her, Mags admits it in her dry way, e.g. \"Huh. Didn't see that coming. Good one, kid.\"",
    anchors: [['I once ate a whole cake.', 2, 2], ['I once jumped over a really wide river in one go.', 3, 3], ['I once lassoed a tornado, rode it to the moon and traded my boots for a wheel of cheese. Still got the cheese.', 5, 4]],
    criteria: 'Bold, imaginative, confident and funny tall tales win; extra points for a deadpan twist. You grumble out loud, but you score fairly: a one-line boast is a 4 or 5, a tale with a funny, vivid image or a twist is a 7 or 8 (even if you only admit it with a smirk), and one that makes you crack a real smile is a 9 or 10. Mags hates flattery and sucking up, lazy answers, and stories about hurting someone. Mocking her scores very low.',
  },

  // ---------------- Quill ----------------
  spring_boots: {
    host: 'quill',
    icon: '🦘',
    name: 'Spring Boots Test',
    type: 'action',
    blurb: 'Test his spring boots: land on all 6 glowing pads in 40 seconds.',
    mean: "Stomp Quill's head with the boots",
    intro: 'These are my spring boots! 94 percent safe. Land on every glowing pad, p-please!',
    what: "test-driving {hostp} experimental spring boots by landing on six glowing target pads",
    win: 'They WON: landed on all {goal} pads. The boots work!',
    lose: 'They lost: landed on {score} of the {goal} pads before time ran out.',
  },
  tower_stack: {
    host: 'quill',
    icon: '🧱',
    name: 'Tower Stacker',
    type: 'action',
    blurb: 'Drop sliding blocks to build a tower 10 high. Press Space at the right moment.',
    mean: 'F: smash the tower',
    intro: "Applied balance time! Stack ten blocks. T-timing is everything. Statistically.",
    what: 'stacking a block tower ten high in {hostp} applied-balance challenge',
    win: 'They WON: stacked all {goal} blocks perfectly balanced.',
    lose: 'They lost: the tower toppled at {score} of {goal} blocks.',
  },
  invention_pitch: {
    host: 'quill',
    icon: '💡',
    name: 'Invention Pitch',
    type: 'contest',
    blurb: 'Quill has a problem. Pitch an invention to solve it. He rates it 1 to 10.',
    mean: 'Mock his problem',
    topics: [
      'Clouds keep raining on my workbench. Only on my workbench.',
      'My Tower of Applied Balance wobbles whenever anyone sneezes.',
      "Biscuit's muffins cool down before I can carry them home.",
      "The pond frogs keep stealing my bolts. Technically they're borrowing.",
      "Mags's watering can is 37 percent too heavy. She won't admit it.",
    ],
    intro: '{topic} C-could you invent something? Pitch me!',
    setup: '{host} described a problem: "{topic}" and asked {player} to pitch an invention that solves it.',
    prompt: 'Pitch your invention: give it a name and say how it works...',
    example: "The Drizzle-Brella 3000: a tiny umbrella on a propeller hat that follows the clouds and collects the rain for Mags's garden.",
    looking: ['Give it a catchy name', 'Explain how it works (silly is fine)', 'Bonus: it helps everyone'],
    impressed: 'When a pitch impresses him, Quill gets excited and starts quoting made-up statistics about how well it would work.',
    anchors: [['A robot.', 1, 1], ['A big umbrella on wheels that follows you around.', 3, 3], ["The Puddle-Pal 3000: a cloud-shaped sponge on a kite string that soaks up the rain and squeezes it out over Mags's garden.", 5, 5]],
    criteria: 'Creative, clever or delightfully silly inventions win, especially ones that are kind to everyone involved. Bonus for a catchy name. Lazy answers are meh. Mocking Quill or harmful ideas score very low.',
  },
};

export const GAMES_BY_HOST = Object.entries(MINIGAMES).reduce((acc, [id, g]) => ((acc[g.host] ||= []).push(id), acc), {});

// Endings: the condition every villager must meet.
export const ENDING_RULES = { good: 7, bad: -6 }; // all three >= 7 → good ending; all three <= -6 → bad ending

export function fill(text, vars) {
  return String(text || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
}
