// The wardrobe: pick your colour, hat and accessory. The same picker sits on the start screen.
// The villagers' prompts describe exactly this look (look-data.js), and changing it in front of
// them sends an "outfit" event, so they notice and comment.
import { COLORS, HATS, EXTRAS, cleanLook } from './look-data.js';
import { state, saveState } from './state.js';
import { setPlayerLook } from './rig.js';
import { sfx } from './audio.js';

const OUTFIT_COOLDOWN = 12; // seconds between outfit events, so a fashion show doesn't spam the LLM

// Renders the three rows of choices into el; calls onPick(look) after every click.
export function renderPicker(el, onPick) {
  const draw = () => {
    const l = state.look;
    const row = (label, key, table, fmt) =>
      '<div class="lk-row"><span class="lk-label">' + label + '</span><div class="lk-opts">' +
      Object.entries(table).map(([id, v]) => '<button type="button" data-k="' + key + '" data-v="' + id + '" class="' + (l[key] === id ? 'on' : '') + '" title="' + (v.name || 'none') + '">' + fmt(id, v) + '</button>').join('') +
      '</div></div>';
    el.innerHTML =
      row('Colour', 'color', COLORS, (id, v) => '<i style="background:' + v.body + '"></i>') +
      row('Hat', 'hat', HATS, (id, v) => v.icon) +
      row('Extra', 'extra', EXTRAS, (id, v) => v.icon);
  };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-k]');
    if (!b) return;
    e.preventDefault();
    state.look = cleanLook({ ...state.look, [b.dataset.k]: b.dataset.v });
    saveState();
    draw();
    onPick(state.look);
    b.blur();
  });
  draw();
  return { draw };
}

export class Wardrobe {
  constructor(game, rig) {
    this.game = game;
    this.rig = rig;
    this.isOpen = false;
    this.lastEventAt = -99;
    const el = (this.el = document.createElement('div'));
    el.id = 'wardrobe';
    el.hidden = true;
    el.innerHTML = '<div class="wd-head">👕 Wardrobe <span>the villagers will notice</span></div><div class="wd-picker"></div><button type="button" class="wd-done">Done (C)</button>';
    document.body.appendChild(el);
    this.picker = renderPicker(el.querySelector('.wd-picker'), (look) => this.apply(look));
    el.querySelector('.wd-done').addEventListener('click', () => this.close());
    addEventListener(
      'keydown',
      (e) => {
        if (!this.isOpen) return;
        const k = e.key.toLowerCase();
        if (k === 'escape' || k === 'c' || k === 'enter') {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.close();
        }
      },
      true,
    );
  }

  apply(look) {
    setPlayerLook(this.rig, look);
    sfx.pickup();
    const p = this.game.player.pos;
    this.game.fx.burst(p.clone().setY(p.y + 1), { count: 10, color: '#ffffff', speed: 2, up: 2, life: 0.6 });
  }

  toggle() {
    this.isOpen ? this.close() : this.open();
  }

  open() {
    const g = this.game;
    if (this.isOpen || g.cutscene || g.typing || g.minigames.active) return;
    this.before = { ...state.look };
    this.picker.draw();
    this.el.hidden = false;
    this.isOpen = true;
    g.typing = true; // freezes movement keys while picking
  }

  close() {
    if (!this.isOpen) return;
    const g = this.game;
    this.el.hidden = true;
    this.isOpen = false;
    g.typing = false;
    const a = this.before;
    const b = state.look;
    const changed = a.color !== b.color || a.hat !== b.hat || a.extra !== b.extra;
    if (changed && g.time - this.lastEventAt > OUTFIT_COOLDOWN) {
      // only villagers who can see you react (dialogue.js works out who's in sight)
      if (g.emit({ type: 'outfit', look: { ...b }, prev: a }) !== false) this.lastEventAt = g.time;
    }
  }
}
