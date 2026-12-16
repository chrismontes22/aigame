// Tiny synthesized sound effects with WebAudio, so there are no audio files to host.
// Signal flow:  sfx ──► sfxBus ─┐
//             music ► musicBus ─┴─► master (the 🔊 button) ─► speakers
let ctx = null;
let master = null;
let sfxBus = null;
let musicBus = null;
let muted = false;
let speechHook = null;

export function initAudio() {
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 1;
  master.connect(ctx.destination);
  sfxBus = ctx.createGain();
  sfxBus.gain.value = 0.35;
  sfxBus.connect(master);
  musicBus = ctx.createGain();
  musicBus.gain.value = 0;
  musicBus.connect(master);
}
export const audioCtx = () => ctx;
export const musicOut = () => musicBus;
// music.js listens for villager speech so it can duck under it
export const onSpeech = (fn) => (speechHook = fn);

export function setMuted(m) {
  muted = m;
  if (master) master.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.05);
}
export const isMuted = () => muted;

function tone({ type = 'sine', f0, f1, dur = 0.15, vol = 0.3, delay = 0 }) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(sfxBus);
  o.start(t);
  o.stop(t + dur + 0.05);
}

let noiseBuf = null;
function noise({ dur = 0.2, vol = 0.3, freq = 800, q = 1, delay = 0 }) {
  if (!ctx || muted) return;
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(sfxBus);
  src.start(t);
  src.stop(t + dur + 0.05);
}

export const sfx = {
  jump: () => tone({ f0: 220, f1: 560, dur: 0.18, vol: 0.3 }),
  land: () => noise({ dur: 0.08, vol: 0.25, freq: 220 }),
  swing: () => noise({ dur: 0.12, vol: 0.18, freq: 1600, q: 0.7 }),
  bonk: () => {
    tone({ type: 'square', f0: 1200, f1: 320, dur: 0.16, vol: 0.18 });
    tone({ f0: 700, f1: 1500, dur: 0.12, vol: 0.2, delay: 0.06 });
  },
  boing: () => tone({ f0: 160, f1: 700, dur: 0.25, vol: 0.3 }),
  pickup: () => {
    tone({ f0: 600, f1: 900, dur: 0.08, vol: 0.25 });
    tone({ f0: 900, f1: 1300, dur: 0.1, vol: 0.25, delay: 0.07 });
  },
  drop: () => tone({ f0: 500, f1: 250, dur: 0.1, vol: 0.2 }),
  give: () => [523, 659, 784, 1046].forEach((f, i) => tone({ type: 'triangle', f0: f, dur: 0.2, vol: 0.22, delay: i * 0.07 })),
  topple: () => {
    for (let i = 0; i < 7; i++) noise({ dur: 0.08, vol: 0.3, freq: 300 + Math.random() * 700, delay: i * 0.07 });
  },
  splash: () => noise({ dur: 0.45, vol: 0.3, freq: 1300, q: 0.5 }),
  water: () => noise({ dur: 0.9, vol: 0.12, freq: 3200, q: 0.4 }),
  trample: () => {
    noise({ dur: 0.12, vol: 0.3, freq: 260 });
    tone({ type: 'sawtooth', f0: 200, f1: 90, dur: 0.22, vol: 0.1 });
  },
  eat: () => {
    for (let i = 0; i < 3; i++) noise({ dur: 0.05, vol: 0.2, freq: 900, delay: i * 0.12 });
  },
  good: () => [784, 1046].forEach((f, i) => tone({ f0: f, dur: 0.15, vol: 0.18, delay: i * 0.08 })),
  bad: () => [330, 247].forEach((f, i) => tone({ type: 'triangle', f0: f, dur: 0.2, vol: 0.18, delay: i * 0.1 })),
  pop: () => tone({ f0: 420, f1: 840, dur: 0.06, vol: 0.15 }),
  // ending sounds
  whoosh: () => noise({ dur: 0.7, vol: 0.12, freq: 900, q: 0.6 }),
  firework: () => {
    noise({ dur: 0.5, vol: 0.32, freq: 500, q: 0.4 });
    for (let i = 0; i < 6; i++) noise({ dur: 0.05, vol: 0.12, freq: 2500 + Math.random() * 3000, delay: 0.15 + Math.random() * 0.5 });
  },
  thunder: () => {
    noise({ dur: 2.6, vol: 0.55, freq: 90, q: 0.5 });
    noise({ dur: 1.2, vol: 0.3, freq: 220, q: 0.6, delay: 0.08 });
  },
  horn: (delay = 0) => {
    tone({ type: 'sawtooth', f0: 98, dur: 1.7, vol: 0.13, delay });
    tone({ type: 'sawtooth', f0: 147, dur: 1.7, vol: 0.07, delay });
    tone({ type: 'sine', f0: 49, dur: 1.8, vol: 0.2, delay });
  },
  // a villager likes you more: a heartbeat "ba-dum", then a twinkly rising chime (more notes for bigger gains)
  loveUp: (n = 1) => {
    tone({ f0: 115, f1: 70, dur: 0.12, vol: 0.42 });
    tone({ f0: 125, f1: 72, dur: 0.15, vol: 0.48, delay: 0.15 });
    [1047, 1319, 1568, 2093, 2637].slice(0, 2 + Math.min(3, n)).forEach((f, i) => {
      tone({ type: 'triangle', f0: f, dur: 0.4, vol: 0.12, delay: 0.32 + i * 0.075 });
      tone({ f0: f * 2, dur: 0.18, vol: 0.035, delay: 0.32 + i * 0.075 });
    });
  },
  // a villager likes you less: a little crack, then a sad, wobbly "wah-wah" slide down (longer for bigger drops)
  loveDown: (n = 1) => {
    noise({ dur: 0.07, vol: 0.28, freq: 2600, q: 2 });
    sadSlide(Math.min(3, n) + 1);
  },
  reveal: (good) =>
    (good ? [523, 659, 784, 1046, 1318] : [440, 349, 294, 220]).forEach((f, i) => tone({ type: 'triangle', f0: f, dur: good ? 0.9 : 1.3, vol: 0.13, delay: i * (good ? 0.09 : 0.22) })),
};

// A muted-trombone "wah" per note (a sawtooth through a sweeping low-pass, with vibrato), sliding down at the end.
function sadSlide(count) {
  if (!ctx || muted) return;
  const notes = [415, 392, 370, 330].slice(0, count);
  const step = 0.26;
  const t0 = ctx.currentTime + 0.06;
  const end = t0 + notes.length * step + 0.45;
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.Q.value = 3;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 6;
  const depth = ctx.createGain();
  depth.gain.value = 20;
  lfo.connect(depth).connect(o.detune);
  notes.forEach((fr, i) => {
    const t = t0 + i * step;
    o.frequency.setValueAtTime(fr, t);
    f.frequency.setValueAtTime(450, t);
    f.frequency.linearRampToValueAtTime(1400, t + 0.09);
    f.frequency.linearRampToValueAtTime(650, t + step);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.05, t + step - 0.02);
  });
  const last = t0 + (notes.length - 1) * step;
  o.frequency.setValueAtTime(notes[notes.length - 1], last + 0.12);
  o.frequency.exponentialRampToValueAtTime(notes[notes.length - 1] * 0.82, end);
  g.gain.setValueAtTime(0.09, last + 0.1);
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  o.connect(f).connect(g).connect(sfxBus);
  o.start(t0);
  o.stop(end + 0.05);
  lfo.start(t0);
  lfo.stop(end + 0.05);
}

// Animal-crossing-style babble: one blip per syllable-ish chunk, in each villager's voice.
export function babble(text, voice) {
  const n = Math.min(16, Math.max(2, Math.ceil(text.length / 6)));
  speechHook?.(n * voice.speed + 0.3);
  for (let i = 0; i < n; i++) {
    tone({ type: voice.wave, f0: voice.pitch * (0.85 + Math.random() * 0.4), dur: 0.055, vol: 0.07, delay: i * voice.speed });
  }
}
