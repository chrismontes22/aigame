// Generative background music, synthesized live with WebAudio (no audio files to host).
//
// A tiny band plays a cozy, slightly swung village groove: soft kick, shaker and woodblock, a plucked
// bass, electric-piano chords, a warm pad and a marimba melody. Each 16-bar "song" (form A A B A)
// is composed on the fly from chord progressions, rhythm cells and a pentatonic scale, so it never
// loops exactly but always sounds like the same village.
//
// It follows the meadow's mood: while the villagers like you it stays in sunny F major; if you've
// been a menace (low relationship scores, lots of recent bonking) it drifts into a moodier D minor
// with sparser drums. Those relationship scores come from the LLM's affinity_change values, so the
// soundtrack is one more thing the language model quietly steers.
//
// It also follows the SCENE (music.setScene). Each villager's minigames have their own theme:
//   'bake'  Biscuit: a bouncy oom-pah polka with an accordion lead and woodblocks
//   'quest' Mags: a galloping frontier-adventure tune with twangy guitar, whistled melody and anvil hits
//   'chip'  Quill: an 8-bit chiptune with square-wave arpeggios, blippy bass and noise hats
//   'think' the typed contests: a gentle pondering tune with pizzicato, celesta and a ticking clock
// In the last 10 seconds of a timed minigame (music.setHurry) the band speeds up and a ticking, rising
// layer joins. The endings get 'finale' (four-on-the-floor, bells, cymbal swells) and 'farewell' (slow,
// no drums, a lonely music box). Scene changes land on the next bar, so the music never stops or stutters.
// It starts on the very first click or key press (browsers block sound before that) and never stops:
// only the 🔊 button silences it.
import { audioCtx, musicOut, onSpeech } from './audio.js';

const SCENES = {
  normal: { bpm: 92 },
  bake: { bpm: 126, prog: 'bake' },
  quest: { bpm: 118, prog: 'quest' },
  chip: { bpm: 132, prog: 'chip' },
  think: { bpm: 84, prog: 'think' },
  finale: { bpm: 100, prog: 'finale' },
  farewell: { bpm: 66, prog: 'gloomy' },
};
const GAME_SCENES = new Set(['bake', 'quest', 'chip']);
let STEP = 60 / SCENES.normal.bpm / 2; // one eighth note (changes with the scene)
const LEVEL = 0.5; // music bus level when playing (the sfx bus is 0.35, see audio.js)
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

// root = bass note; tones = rootless "jazzy" voicing around middle C
const CHORDS = {
  Fmaj7: { root: 41, tones: [57, 60, 64, 67] },
  Dm7: { root: 38, tones: [53, 57, 60, 64] },
  Gm7: { root: 43, tones: [58, 62, 65, 69] },
  C7: { root: 48, tones: [52, 58, 62, 67] },
  Bbmaj7: { root: 46, tones: [57, 60, 62, 65] },
  Am7: { root: 45, tones: [55, 60, 64, 67] },
  A7: { root: 45, tones: [55, 61, 64, 67] },
  // plain triads for the polka
  F: { root: 41, tones: [57, 60, 65, 69] },
  Bb: { root: 46, tones: [58, 62, 65, 70] },
  C: { root: 48, tones: [55, 60, 64, 67] },
  Gm: { root: 43, tones: [58, 62, 67, 70] },
};
const PROGS = {
  warm: [
    ['Fmaj7', 'Dm7', 'Gm7', 'C7'],
    ['Bbmaj7', 'Am7', 'Gm7', 'C7'],
    ['Fmaj7', 'Am7', 'Bbmaj7', 'C7'],
    ['Dm7', 'Gm7', 'Bbmaj7', 'C7'],
  ],
  gloomy: [
    ['Dm7', 'Bbmaj7', 'Gm7', 'A7'],
    ['Dm7', 'Gm7', 'Dm7', 'A7'],
    ['Bbmaj7', 'Gm7', 'Dm7', 'A7'],
  ],
  bake: [
    ['F', 'C', 'C', 'F'],
    ['F', 'Bb', 'C', 'F'],
    ['Bb', 'F', 'C', 'F'],
    ['F', 'Gm', 'C', 'F'],
  ],
  quest: [
    ['Dm7', 'Dm7', 'Bbmaj7', 'A7'],
    ['Dm7', 'Gm7', 'A7', 'Dm7'],
    ['Gm7', 'Dm7', 'Bbmaj7', 'A7'],
  ],
  chip: [
    ['Dm7', 'Bbmaj7', 'C7', 'Fmaj7'],
    ['Fmaj7', 'C7', 'Dm7', 'Bbmaj7'],
    ['Bbmaj7', 'C7', 'Am7', 'Dm7'],
  ],
  think: [
    ['Fmaj7', 'Dm7', 'Gm7', 'C7'],
    ['Bbmaj7', 'Am7', 'Gm7', 'C7'],
  ],
  finale: [
    ['Bbmaj7', 'C7', 'Am7', 'Dm7'],
    ['Bbmaj7', 'C7', 'Fmaj7', 'Fmaj7'],
    ['Gm7', 'C7', 'Fmaj7', 'Dm7'],
    ['Fmaj7', 'Am7', 'Bbmaj7', 'C7'],
  ],
};
// F major pentatonic, F4..C6 (on A7 the C becomes C#)
const SCALE = [65, 67, 69, 72, 74, 77, 79, 81, 84];
const RHYTHMS = [
  [1, 0, 1, 0, 1, 0, 0, 0],
  [1, 0, 0, 1, 0, 0, 1, 0],
  [0, 0, 1, 0, 1, 1, 0, 0],
  [1, 0, 1, 1, 0, 1, 0, 0],
  [1, 0, 0, 0, 1, 0, 1, 0],
  [0, 1, 0, 1, 0, 1, 0, 0],
  [1, 1, 0, 1, 0, 0, 0, 0],
];
const SPARSE = [
  [1, 0, 0, 0, 1, 0, 0, 0],
  [0, 0, 1, 0, 0, 0, 1, 0],
  [1, 0, 0, 1, 0, 0, 0, 0],
];
const CADENCE = [
  [1, 0, 0, 0, 0, 0, 0, 0],
  [1, 0, 1, 0, 0, 0, 0, 0],
  [0, 0, 1, 0, 0, 0, 0, 0],
];

let ctx = null;
let out = null; // music bus (from audio.js)
let mix = null; // ducking gain inside the music chain
let dry = null;
let wet = null;
let noise = null;
let timer = null;
let playing = false;
let nextT = 0;
let step = 0;
let song = null;
let mood = 0;
let moodName = 'warm';
let scene = 'normal';
let wantScene = 'normal';
let songStart = 0; // the step the current song started on
let hurry = false; // the last seconds of a timed minigame
let hurryOn = false; // hurry as applied (on a bar line)
let rngState = 12345;
const rng = () => (rngState = (rngState * 16807) % 2147483647) / 2147483647;
const pick = (a) => a[Math.floor(rng() * a.length)];

function setup() {
  if (ctx) return true;
  ctx = audioCtx();
  out = musicOut();
  if (!ctx || !out) return false;
  mix = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -20;
  comp.ratio.value = 3;
  mix.connect(comp).connect(out);
  dry = ctx.createGain();
  dry.gain.value = 0.9;
  dry.connect(mix);
  // a small generated room reverb
  const conv = ctx.createConvolver();
  const len = Math.floor(ctx.sampleRate * 2.2);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  conv.buffer = ir;
  wet = ctx.createGain();
  wet.gain.value = 1;
  const wetOut = ctx.createGain();
  wetOut.gain.value = 0.28;
  wet.connect(conv).connect(wetOut).connect(mix);
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  onSpeech(duck);
  document.addEventListener('visibilitychange', () => {
    if (!playing) return;
    if (!document.hidden && ctx.state !== 'running') ctx.resume().catch(() => {});
    out.gain.setTargetAtTime(document.hidden ? 0 : LEVEL, ctx.currentTime, 0.2);
  });
  return true;
}

// ---------- composing ----------
function chordTones(name) {
  return CHORDS[name].tones.map((m) => m % 12);
}
function scaleFor(name) {
  return name === 'A7' ? SCALE.map((m) => (m % 12 === 0 ? m + 1 : m)) : SCALE;
}
function nearestChordTone(name, prev) {
  const pcs = chordTones(name);
  const cands = [];
  for (let m = 65; m <= 84; m++) if (pcs.includes(m % 12)) cands.push(m);
  cands.sort((a, b) => Math.abs(a - prev) - Math.abs(b - prev));
  return cands[rng() < 0.7 ? 0 : 1] ?? cands[0];
}
function stepFrom(name, prev) {
  const sc = scaleFor(name);
  let i = 0;
  for (let k = 1; k < sc.length; k++) if (Math.abs(sc[k] - prev) < Math.abs(sc[i] - prev)) i = k;
  const move = rng() < 0.65 ? (rng() < 0.5 ? -1 : 1) : rng() < 0.5 ? -2 : 2;
  return sc[Math.max(0, Math.min(sc.length - 1, i + move))];
}
function composePhrase(prog, sparse) {
  const notes = [];
  let prev = 72;
  for (let b = 0; b < 4; b++) {
    const rhythm = b === 3 ? pick(CADENCE) : pick(sparse ? SPARSE : RHYTHMS);
    const onsets = rhythm.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
    onsets.forEach((st, k) => {
      const next = k + 1 < onsets.length ? onsets[k + 1] : 8;
      const strong = st % 4 === 0 || k === 0;
      const m = strong ? nearestChordTone(prog[b], prev) : stepFrom(prog[b], prev);
      notes.push({ step: b * 8 + st, midi: m, len: next - st });
      prev = m;
    });
  }
  return notes;
}
function newSong(name) {
  moodName = name;
  const progs = PROGS[name];
  const A = pick(progs);
  const B = pick(progs.filter((p) => p !== A));
  const sparse = name === 'gloomy' || scene === 'farewell' || scene === 'think';
  const melA = composePhrase(A, sparse);
  const melB = composePhrase(B, sparse);
  // the second A ends on the home chord's root for a satisfying cadence
  const melA2 = melA.map((n) => ({ ...n }));
  const last = melA2[melA2.length - 1];
  if (last) last.midi = nearestChordTone(A[3], last.midi);
  return [
    { prog: A, mel: melA },
    { prog: A, mel: melA2 },
    { prog: B, mel: melB },
    { prog: A, mel: melA },
  ];
}

// ---------- instruments ----------
function envGain(t, attack, peak, decay) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  return g;
}
function osc(type, freq, t, stopAt) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.start(t);
  o.stop(stopAt);
  return o;
}
function bass(t, midi, dur) {
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 650;
  const g = envGain(t, 0.01, 0.34, dur);
  osc('triangle', mtof(midi), t, t + dur + 0.1).connect(f).connect(g).connect(dry);
}
function keys(t, tones, dur, vel) {
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = moodName === 'gloomy' ? 1100 : 1700;
  f.connect(dry);
  f.connect(wet);
  for (const m of tones) {
    const g = envGain(t, 0.012, 0.045 * vel, dur);
    osc('triangle', mtof(m), t, t + dur + 0.1).connect(g).connect(f);
    const g2 = envGain(t, 0.005, 0.012 * vel, 0.25);
    osc('sine', mtof(m) * 2, t, t + 0.35).connect(g2).connect(f);
  }
}
function pad(t, tones, dur) {
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 750;
  f.Q.value = 0.4;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.022, t + 0.7);
  g.gain.setValueAtTime(0.022, t + dur);
  g.gain.linearRampToValueAtTime(0, t + dur + 0.8);
  f.connect(g);
  g.connect(dry);
  g.connect(wet);
  for (const m of tones.slice(0, 3)) {
    for (const det of [-7, 7]) {
      const o = osc('sawtooth', mtof(m - 12), t, t + dur + 0.9);
      o.detune.value = det;
      o.connect(f);
    }
  }
}
function marimba(t, midi, dur) {
  const g = envGain(t, 0.004, 0.16, Math.min(1.1, dur + 0.2));
  osc('sine', mtof(midi), t, t + dur + 0.4).connect(g);
  const g2 = envGain(t, 0.002, 0.05, 0.07);
  osc('sine', mtof(midi) * 4, t, t + 0.12).connect(g2);
  for (const node of [g, g2]) {
    node.connect(dry);
    node.connect(wet);
  }
}
function kick(t, v) {
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(130, t);
  o.frequency.exponentialRampToValueAtTime(46, t + 0.12);
  o.start(t);
  o.stop(t + 0.3);
  o.connect(envGain(t, 0.004, 0.42 * v, 0.2)).connect(dry);
}
function shaker(t, v) {
  const s = ctx.createBufferSource();
  s.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = 7000;
  s.connect(f).connect(envGain(t, 0.003, 0.05 * v, 0.045)).connect(dry);
  s.start(t, Math.random() * 0.5, 0.08);
}
function clap(t, v) {
  const s = ctx.createBufferSource();
  s.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 1800;
  f.Q.value = 0.9;
  const g = envGain(t, 0.002, 0.09 * v, 0.11);
  s.connect(f).connect(g);
  g.connect(dry);
  g.connect(wet);
  s.start(t, Math.random() * 0.5, 0.16);
}
function crash(t, v) {
  const s = ctx.createBufferSource();
  s.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = 5200;
  const g = envGain(t, 0.004, 0.06 * v, 1.6);
  s.connect(f).connect(g);
  g.connect(dry);
  g.connect(wet);
  s.loop = true;
  s.start(t);
  s.stop(t + 1.7);
}
// glockenspiel-ish bell: a sine plus an inharmonic partial, long ring (good ending)
function bell(t, midi, v = 1) {
  const g = envGain(t, 0.003, 0.07 * v, 1.3);
  osc('sine', mtof(midi), t, t + 1.4).connect(g);
  const g2 = envGain(t, 0.002, 0.025 * v, 0.35);
  osc('sine', mtof(midi) * 2.76, t, t + 0.4).connect(g2);
  for (const node of [g, g2]) {
    node.connect(dry);
    node.connect(wet);
  }
}
// a small, slightly out-of-tune music box (bad ending)
function musicBox(t, midi, dur) {
  for (const det of [-6, 5]) {
    const o = osc('sine', mtof(midi < 76 ? midi + 12 : midi), t, t + dur + 1.2);
    o.detune.value = det;
    const g = envGain(t, 0.004, 0.05, Math.min(1.6, dur + 0.9));
    o.connect(g);
    g.connect(dry);
    g.connect(wet);
  }
}
function woodblock(t, v) {
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(1500, t);
  o.frequency.exponentialRampToValueAtTime(1100, t + 0.03);
  o.start(t);
  o.stop(t + 0.08);
  const g = envGain(t, 0.002, 0.06 * v, 0.05);
  o.connect(g);
  g.connect(dry);
  g.connect(wet);
}

// ---------- minigame instruments ----------
// a note that holds, then releases (for leads that sing rather than pluck)
function holdGain(t, attack, peak, hold, release) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.setValueAtTime(peak, t + Math.max(attack, hold));
  g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack, hold) + release);
  return g;
}
function vibrato(o, t, rate, cents, delay = 0) {
  const lfo = ctx.createOscillator();
  lfo.frequency.value = rate;
  const depth = ctx.createGain();
  depth.gain.setValueAtTime(0, t);
  depth.gain.linearRampToValueAtTime(cents, t + delay + 0.12);
  lfo.connect(depth).connect(o.detune);
  lfo.start(t);
  lfo.stop(t + 3);
}
// Biscuit: a little accordion (two reedy detuned saws an octave apart, wobbling gently)
function accordion(t, midi, dur) {
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 2300;
  const g = holdGain(t, 0.025, 0.045, dur * 0.85, 0.12);
  f.connect(g);
  g.connect(dry);
  g.connect(wet);
  for (const [mult, det] of [[1, -9], [1, 9], [0.5, 0]]) {
    const o = osc(mult === 1 ? 'sawtooth' : 'square', mtof(midi) * mult, t, t + dur + 0.3);
    o.detune.value = det;
    vibrato(o, t, 5.5, 7);
    o.connect(f);
  }
}
// Mags: a twangy plucked guitar (a bright saw whose filter snaps shut)
function twang(t, midi, dur, v = 1) {
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.Q.value = 6;
  f.frequency.setValueAtTime(3200, t);
  f.frequency.exponentialRampToValueAtTime(420, t + 0.22);
  const g = envGain(t, 0.003, 0.11 * v, Math.min(0.9, dur + 0.15));
  osc('sawtooth', mtof(midi), t, t + dur + 0.3).connect(f).connect(g);
  g.connect(dry);
  g.connect(wet);
}
// Mags: a whistled melody (a pure tone that scoops up into the note, with a slow vibrato)
function whistle(t, midi, dur) {
  const o = osc('sine', mtof(midi + 12), t, t + dur + 0.3);
  o.detune.setValueAtTime(-60, t);
  o.detune.linearRampToValueAtTime(0, t + 0.06);
  vibrato(o, t, 5, 14, 0.15);
  const g = holdGain(t, 0.04, 0.075, dur * 0.8, 0.12);
  o.connect(g);
  g.connect(dry);
  g.connect(wet);
}
// Mags: a little anvil "tink" on the backbeat
function anvil(t, v = 1) {
  for (const [freq, peak, dec] of [[2093, 0.035, 0.5], [3280, 0.02, 0.25], [5100, 0.012, 0.12]]) {
    const g = envGain(t, 0.001, peak * v, dec);
    osc('sine', freq, t, t + dec + 0.05).connect(g);
    g.connect(dry);
    g.connect(wet);
  }
}
// Quill: chiptune voices (square lead, quick arpeggio blips, a triangle bass that jumps octaves)
function chip(t, midi, dur, peak = 0.03) {
  const g = holdGain(t, 0.004, peak, Math.max(0.03, dur * 0.7), 0.04);
  const o = osc('square', mtof(midi), t, t + dur + 0.1);
  if (dur > 0.25) vibrato(o, t, 6, 10, 0.12);
  o.connect(g).connect(dry);
}
function chipBass(t, midi, dur) {
  const g = holdGain(t, 0.003, 0.2, dur * 0.75, 0.03);
  osc('triangle', mtof(midi), t, t + dur + 0.08).connect(g).connect(dry);
}
function chipNoise(t, v, len = 0.03) {
  const s = ctx.createBufferSource();
  s.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = 5000;
  s.connect(f).connect(envGain(t, 0.001, 0.05 * v, len)).connect(dry);
  s.start(t, Math.random() * 0.5, len + 0.05);
}
// contests: plucked strings and a ticking clock
function pizz(t, midi, v = 1) {
  const g = envGain(t, 0.003, 0.09 * v, 0.28);
  osc('triangle', mtof(midi), t, t + 0.35).connect(g);
  const g2 = envGain(t, 0.002, 0.03 * v, 0.08);
  osc('sine', mtof(midi) * 3, t, t + 0.12).connect(g2);
  for (const node of [g, g2]) {
    node.connect(dry);
    node.connect(wet);
  }
}
function clockTick(t, hi) {
  const o = osc('sine', hi ? 2600 : 1900, t, t + 0.04);
  const g = envGain(t, 0.001, 0.03, 0.02);
  o.connect(g).connect(dry);
}
// hurry: a noise swell that rises over two bars, and an alarm-ish blip
function riser(t, dur) {
  const s = ctx.createBufferSource();
  s.buffer = noise;
  s.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 3;
  f.frequency.setValueAtTime(500, t);
  f.frequency.exponentialRampToValueAtTime(7000, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.05, t + dur * 0.95);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
  s.connect(f).connect(g).connect(dry);
  s.start(t);
  s.stop(t + dur + 0.1);
}
function blip(t) {
  const g = envGain(t, 0.002, 0.025, 0.06);
  osc('square', 1760, t, t + 0.08).connect(g).connect(dry);
}

// ---------- sequencer ----------
function moodSong() {
  return mood < -0.5 ? 'gloomy' : 'warm';
}
function scheduleStep(s, t) {
  // a scene change waits for the next bar line, then starts a fresh song in the new style
  if (wantScene !== scene && (s - songStart) % 8 === 0) {
    scene = wantScene;
    songStart = s;
    song = newSong(SCENES[scene].prog || moodSong());
    if (scene === 'finale' || GAME_SCENES.has(scene)) crash(t, scene === 'finale' ? 1.2 : 0.7);
  }
  // the tempo follows the scene, and picks up in the last seconds of a timed minigame
  if ((s - songStart) % 8 === 0) {
    hurryOn = hurry && GAME_SCENES.has(scene);
    STEP = 60 / (SCENES[scene].bpm * (hurryOn ? 1.14 : 1)) / 2;
  }
  const pos = (s - songStart) % 128; // 16 bars of 8 eighths
  const bar = Math.floor(pos / 8);
  const st = pos % 8;
  if (pos === 0 || !song) song = newSong(SCENES[scene].prog || moodName);
  if (st === 0 && bar % 4 === 0 && scene === 'normal') {
    // phrase boundary: switch songs if the meadow's mood changed
    const want = moodName === 'warm' ? (mood < -0.5 ? 'gloomy' : 'warm') : mood > -0.15 ? 'warm' : 'gloomy';
    if (want !== moodName) song = newSong(want);
  }
  const phrase = song[Math.floor(bar / 4)];
  const ci = bar % 4;
  const chord = CHORDS[phrase.prog[ci]];
  const nextChord = CHORDS[phrase.prog[(ci + 1) % 4]];
  const tt = t + (st % 2 ? STEP * 0.16 : 0); // gentle swing
  const local = ci * 8 + st;

  if (hurryOn) {
    // the clock is running out: ticking blips on every beat, double-time hats and a two-bar riser
    if (st % 2 === 0) blip(t);
    shaker(t + STEP / 2, 0.8);
    if (st === 0 && bar % 2 === 0) riser(t, STEP * 16);
  }

  if (scene === 'bake') {
    // Biscuit: oom-pah polka. Bass on the beats (root, then fifth), chord "pahs" on the offbeats,
    // woodblock and shaker, and the melody on a little accordion.
    if (st % 4 === 0) kick(t, st === 0 ? 0.9 : 0.6);
    if (st === 0) bass(t, chord.root, STEP * 1.6);
    if (st === 4) bass(t, chord.root + 7 > 52 ? chord.root - 5 : chord.root + 7, STEP * 1.6);
    if (st % 4 === 2) keys(t, chord.tones, STEP * 0.7, 0.9);
    if (st % 2 === 1) woodblock(t, 0.5);
    shaker(t, st % 2 ? 0.8 : 0.4);
    if (st === 6 && ci === 3) clap(t, 0.8);
    for (const n of phrase.mel) if (n.step === local) accordion(t, n.midi, n.len * STEP);
    // a quick pickup run into each new phrase
    if (ci === 3 && st >= 5) marimba(t, chord.tones[st - 5] + 12, STEP * 0.8);
    return;
  }
  if (scene === 'quest') {
    // Mags: a galloping frontier adventure. Gallop rhythm on the drums and a twangy guitar,
    // anvil tinks on the backbeat and a whistled melody.
    if (st === 0 || st === 4) kick(tt, st === 0 ? 1 : 0.75);
    if ([0, 3, 4, 7].includes(st)) twang(tt, st % 4 === 0 ? chord.root + 12 : chord.root + 19, STEP * 0.9, st % 4 === 0 ? 1 : 0.7);
    if (st === 2 || st === 6) anvil(tt, st === 6 ? 1 : 0.7);
    if ([0, 2, 3, 4, 6, 7].includes(st)) shaker(tt, st % 2 ? 0.9 : 0.5);
    if (st === 0) bass(tt, chord.root, STEP * 3.5);
    if (st === 4) bass(tt, chord.root + 7, STEP * 3.5);
    if (st === 0) pad(t, chord.tones, STEP * 8);
    for (const n of phrase.mel) if (n.step === local) whistle(tt, n.midi, n.len * STEP);
    return;
  }
  if (scene === 'chip') {
    // Quill: 8-bit. Blippy octave bass, a fast arpeggio of the chord, noise hats, a square-wave lead.
    if (st === 0 || st === 4) kick(t, 0.8);
    if (st === 2 || st === 6) chipNoise(t, 1.2, 0.09);
    chipNoise(t, st % 2 ? 0.7 : 0.4);
    chipBass(t, chord.root + (st % 2 ? 24 : 12), STEP * 0.9);
    const arp = chord.tones.map((m) => m + 12);
    chip(t, arp[st % 4], STEP * 0.45, 0.014);
    chip(t + STEP / 2, arp[(st + 2) % 4], STEP * 0.4, 0.01);
    for (const n of phrase.mel) if (n.step === local) chip(t, n.midi, n.len * STEP, 0.03);
    return;
  }
  if (scene === 'think') {
    // contests: a pondering tune. A ticking clock, walking pizzicato bass, soft chords and celesta.
    clockTick(t, st % 2 === 0);
    if (st % 2 === 0) pizz(t, chord.root + 12 + [0, 7, 12, 7][st / 2], 0.9);
    if (st === 0) pad(t, chord.tones, STEP * 8);
    if (st === 3 || st === 7) keys(t, chord.tones, STEP, 0.5);
    for (const n of phrase.mel) if (n.step === local) bell(t, n.midi + 12, 0.55);
    return;
  }

  if (scene === 'farewell') {
    // the bad ending: no drums, long bass notes, a pad and a lonely music box
    if (st === 0) bass(t, chord.root, STEP * 7);
    if (st === 0) pad(t, chord.tones, STEP * 8);
    if (st === 0) keys(t, chord.tones, STEP * 6, 0.5);
    for (const n of phrase.mel) if (n.step === local) musicBox(t, n.midi, n.len * STEP);
    return;
  }
  if (scene === 'finale') {
    // the good ending: four on the floor, claps, bells arpeggiating every chord, cymbal swells
    if (st % 2 === 0) kick(tt, st === 0 ? 1.1 : 0.8);
    if (st === 2 || st === 6) clap(tt, 1);
    shaker(tt, st % 2 ? 1 : 0.6);
    if (st === 0 && bar % 4 === 0 && pos > 0) crash(tt, 0.8);
    if (st % 2 === 0) bass(tt, st === 4 ? chord.root + 7 : chord.root, STEP * 1.6);
    if (st === 0) pad(t, chord.tones, STEP * 8);
    if (st === 0 || st === 3 || st === 5) keys(tt, chord.tones, STEP * 1.5, 1);
    const tones = chord.tones.map((m) => m + 12);
    bell(tt, tones[st % 4] + (st >= 4 ? 12 : 0), 0.7);
    for (const n of phrase.mel) if (n.step === local) marimba(tt, n.midi, n.len * STEP);
    return;
  }

  const gloomy = moodName === 'gloomy';
  // drums
  if (st === 0) kick(tt, 1);
  if (st === 4 && !gloomy) kick(tt, 0.7);
  if (st === 2 || st === 6) woodblock(tt, gloomy ? 0.6 : 1);
  if (!gloomy) shaker(tt, st % 2 ? 1 : 0.55);
  // bass: root, fifth, chromatic approach into the next chord
  if (st === 0) bass(tt, chord.root, STEP * 2.6);
  if (st === 4) bass(tt, chord.root + 7, STEP * 1.6);
  if (st === 6 && !gloomy) bass(tt, rng() < 0.5 ? nextChord.root - 1 : chord.root + 12, STEP * 1.2);
  // chords
  if (st === 0) pad(t, chord.tones, STEP * 8);
  if (st === 0) keys(tt, chord.tones, STEP * 3, 1);
  if (st === 3 && !gloomy) keys(tt, chord.tones, STEP * 1.2, 0.6);
  if (st === 5) keys(tt, chord.tones, STEP * 1.5, 0.75);
  // melody
  for (const n of phrase.mel) if (n.step === local) marimba(tt, n.midi, n.len * STEP);
}

function tick() {
  const now = ctx.currentTime;
  if (nextT < now - 0.1) nextT = now + 0.06; // resync after the tab was throttled
  while (nextT < now + 0.25) {
    scheduleStep(step, nextT);
    nextT += STEP;
    step++;
  }
}

function duck(sec) {
  if (!mix || !playing) return;
  const now = ctx.currentTime;
  mix.gain.cancelScheduledValues(now);
  mix.gain.setTargetAtTime(0.6, now, 0.06); // dip under villager voices, never vanish
  mix.gain.setTargetAtTime(1, now + sec, 0.5);
}

export const music = {
  start() {
    if (playing || !setup()) return;
    playing = true;
    if (ctx.state === 'suspended') ctx.resume();
    nextT = ctx.currentTime + 0.1;
    step = 0;
    songStart = 0;
    song = null;
    out.gain.cancelScheduledValues(ctx.currentTime);
    out.gain.setTargetAtTime(LEVEL, ctx.currentTime, 0.6);
    timer = setInterval(tick, 50);
    tick();
  },
  stop() {
    if (!playing) return;
    playing = false;
    clearInterval(timer);
    out.gain.cancelScheduledValues(ctx.currentTime);
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
  },
  get playing() {
    return playing;
  },
  // browsers can suspend audio (sleep, device change, autoplay rules): any click or key wakes it back up
  wake() {
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
  },
  // 'normal' | 'bake' | 'quest' | 'chip' | 'think' | 'finale' | 'farewell' (takes effect on the next bar)
  setScene(name) {
    if (SCENES[name]) wantScene = name;
  },
  // the last seconds of a timed minigame: faster, with a ticking, rising layer
  setHurry(on) {
    hurry = !!on;
  },
  get hurry() {
    return hurryOn;
  },
  get scene() {
    return scene;
  },
  // -1 (the meadow is upset with you) .. 1 (everyone loves you)
  setMood(v) {
    mood = Math.max(-1, Math.min(1, v));
  },
  get mood() {
    return moodName;
  },
};
