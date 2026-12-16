// Everything that persists between visits (localStorage), so the villagers remember you.
import { DEFAULT_LOOK, cleanLook } from './look-data.js';
const KEY = 'bonk-meadow-save-v1';
export const NPC_IDS = ['biscuit', 'mags', 'quill'];

function fresh() {
  return {
    playerName: '',
    affinity: { biscuit: 0, mags: 0, quill: 0 },
    memories: { biscuit: [], mags: [], quill: [] },
    met: {},
    deeds: { good: 0, mean: 0 },
    quests: { muffin: false, garden: false, cog: false },
    chaos: { bonks: 0, flowers: 0, towers: 0 },
    minigames: {}, // per game: { plays, wins, best }
    ending: null, // 'good' | 'bad' once that ending has played on this save
    endings: { good: 0, bad: 0 }, // endings reached, ever (kept when the save is reset)
    look: { ...DEFAULT_LOOK }, // colour, hat, accessory (kept when the save is reset; see look-data.js)
    settings: {}, // player preferences (kept when the save is reset)
  };
}

export const state = fresh();

export function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') {
      const f = fresh();
      Object.assign(state, f, s, {
        affinity: { ...f.affinity, ...s.affinity },
        memories: { ...f.memories, ...s.memories },
        deeds: { ...f.deeds, ...s.deeds },
        quests: { ...f.quests, ...s.quests },
        chaos: { ...f.chaos, ...s.chaos },
        settings: { ...f.settings, ...s.settings },
        minigames: { ...f.minigames, ...s.minigames },
        endings: { ...f.endings, ...s.endings },
        look: cleanLook(s.look),
      });
      delete state.settings.music; // music is always on now; only the 🔊 button silences it
    }
  } catch {}
  return state;
}

export function saveState() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {}
}

export function resetState() {
  const { settings, endings, look } = state; // keep preferences, trophies and outfit; forget the relationship
  Object.assign(state, fresh(), { settings, endings, look });
  saveState();
}

export function addAffinity(id, delta) {
  state.affinity[id] = Math.max(-10, Math.min(10, (state.affinity[id] || 0) + delta));
  saveState();
}

export function remember(id, note) {
  if (!note) return;
  const list = state.memories[id];
  if (list.includes(note)) return;
  list.push(note);
  while (list.length > 6) list.shift();
  saveState();
}

export function karmaTitle() {
  const k = state.deeds.good - state.deeds.mean;
  if (k >= 10) return ['Meadow Saint', '😇'];
  if (k >= 5) return ['Kind Soul', '🌼'];
  if (k >= 1) return ['Pretty Nice', '🙂'];
  if (k === 0) return ['Just Visiting', '🧳'];
  if (k > -5) return ['Little Rascal', '😏'];
  if (k > -10) return ['Menace', '😈'];
  return ['Chaos Gremlin', '👹'];
}
