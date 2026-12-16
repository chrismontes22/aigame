// What the player looks like. Shared by the game (rig.js, the wardrobe) and the Worker (prompts.js), so the
// villagers' prompt describes exactly what is drawn on screen. Only these ids travel over the network.

export const COLORS = {
  coral: { name: 'coral orange', body: '#ff7a59', belly: '#ffd8c8', feet: '#c9553a' },
  mint: { name: 'mint green', body: '#5fd38d', belly: '#dcf7e6', feet: '#3a9a5e' },
  sky: { name: 'sky blue', body: '#4fb3ff', belly: '#d9efff', feet: '#2f7fc4' },
  lemon: { name: 'lemon yellow', body: '#ffd447', belly: '#fff6cf', feet: '#c9a227' },
  grape: { name: 'grape purple', body: '#a46cff', belly: '#eadcff', feet: '#7046c4' },
  bubblegum: { name: 'bubblegum pink', body: '#ff8cc6', belly: '#ffe1f0', feet: '#d15f9a' },
  cocoa: { name: 'cocoa brown', body: '#9a6a4b', belly: '#ecd6c4', feet: '#6b4630' },
  snow: { name: 'snowy white', body: '#f1f3f8', belly: '#ffffff', feet: '#b9bfcc' },
};

export const HATS = {
  cap: { name: 'a backwards blue baseball cap', icon: '🧢' },
  crown: { name: 'a crown of little daisies', icon: '🌼' },
  tophat: { name: 'a tall black top hat with a red band', icon: '🎩' },
  beanie: { name: 'a cozy striped beanie with a pom-pom', icon: '🧶' },
  party: { name: 'a polka-dot party hat', icon: '🥳' },
  viking: { name: 'a horned viking helmet', icon: '⚔️' },
  none: { name: '', icon: '∅' },
};

export const EXTRAS = {
  none: { name: '', icon: '∅' },
  bowtie: { name: 'a red bow tie', icon: '🎀' },
  scarf: { name: 'a long striped scarf', icon: '🧣' },
  shades: { name: 'cool dark sunglasses', icon: '🕶️' },
  cape: { name: 'a little purple hero cape', icon: '🦸' },
  mustache: { name: 'a curly fake mustache', icon: '👨' },
};

export const DEFAULT_LOOK = { color: 'coral', hat: 'cap', extra: 'none' };

const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
export function cleanLook(l) {
  return {
    color: own(COLORS, l?.color) ? l.color : DEFAULT_LOOK.color,
    hat: own(HATS, l?.hat) ? l.hat : DEFAULT_LOOK.hat,
    extra: own(EXTRAS, l?.extra) ? l.extra : DEFAULT_LOOK.extra,
  };
}

// "a round mint green bean wearing a tall black top hat and a red bow tie"
export function describeLook(look) {
  const l = cleanLook(look);
  const worn = [HATS[l.hat].name, EXTRAS[l.extra].name].filter(Boolean);
  return 'a round ' + COLORS[l.color].name + ' bean' + (worn.length ? ' wearing ' + worn.join(' and ') : ' with nothing on its head');
}

// what changed between two looks, for the "outfit" event
export function describeChange(prev, next) {
  const a = cleanLook(prev);
  const b = cleanLook(next);
  const out = [];
  if (a.color !== b.color) out.push('turned from ' + COLORS[a.color].name + ' to ' + COLORS[b.color].name);
  if (a.hat !== b.hat) out.push(b.hat === 'none' ? 'took off ' + HATS[a.hat].name : a.hat === 'none' ? 'put on ' + HATS[b.hat].name : 'swapped ' + HATS[a.hat].name + ' for ' + HATS[b.hat].name);
  if (a.extra !== b.extra) out.push(b.extra === 'none' ? 'took off ' + EXTRAS[a.extra].name : a.extra === 'none' ? 'put on ' + EXTRAS[b.extra].name : 'swapped ' + EXTRAS[a.extra].name + ' for ' + EXTRAS[b.extra].name);
  return out;
}
