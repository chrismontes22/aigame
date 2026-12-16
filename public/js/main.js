import * as THREE from 'three';
import { OutlineEffect } from 'three/addons/effects/OutlineEffect.js';
import { createWorld, makeCog } from './world.js';
import { LOST, LOST_IDS } from './lost-data.js';
import { buildRig, setPlayerLook } from './rig.js';
import { noOutline } from './toon.js';
import { Player } from './player.js';
import { NPC } from './npc.js';
import { Items } from './items.js';
import { FX } from './fx.js';
import { UI } from './ui.js';
import { Dialogue } from './dialogue.js';
import { state, loadState, saveState, resetState, NPC_IDS } from './state.js';
import { initAudio, sfx, setMuted, isMuted } from './audio.js';
import { music } from './music.js';
import { PALETTE, SUN_OFFSET, setViewer } from './env.js';
import { Minigames } from './minigames.js';
import { Endings } from './endings.js';
import { Wardrobe, renderPicker } from './wardrobe.js';

const NAMES = { biscuit: 'Biscuit', mags: 'Mags', quill: 'Quill' };
const NPC_RING_COLOR = { biscuit: '#f6b26b', mags: '#3fa29c', quill: '#8c9eff' };
// each villager's minigames have their own music (see music.js)
const GAME_THEME = { biscuit: 'bake', mags: 'quest', quill: 'chip' };
const ITEM_LABEL = { muffin: 'the muffin', flower: 'the flower', cog: 'the cog', can: 'the watering can', compass: 'the compass', spyglass: 'the spyglass', spoon: 'the wooden spoon' };
const params = new URLSearchParams(location.search);
loadState();

// ---------- renderer, scene, lights ----------
const container = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: params.has('shot') });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
container.appendChild(renderer.domElement);
const effect = new OutlineEffect(renderer, { defaultThickness: 0.0042, defaultColor: [0.12, 0.09, 0.16] });

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(PALETTE.horizon, 70, 300);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 1200);
// warm key light + cool sky fill: shadows read as soft lavender-blue instead of gray
const hemi = new THREE.HemisphereLight('#d4e6ff', '#b39a72', 1.25);
const sun = new THREE.DirectionalLight('#fff0d4', 2.55);
sun.position.copy(SUN_OFFSET);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
// the shadow box follows the camera's focus, so shadows stay crisp everywhere
const SHADOW_HALF = 26;
Object.assign(sun.shadow.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 1, far: 110 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.03;
sun.shadow.radius = 2;
scene.add(hemi, sun, sun.target);

// ---------- game objects ----------
const game = { scene, camera, time: 0, typing: false, started: false, npcs: {}, npcList: [], toppledAt: 0 };
window.game = game; // handy for poking around in the console
game.state = state;
game.world = createWorld(scene);
setViewer(camera);
game.fx = new FX(scene);
game.items = new Items(scene, game.world);
const playerRig = buildRig('player', state.look);
scene.add(playerRig.root);
game.player = new Player(playerRig, game.world);
for (const id of NPC_IDS) {
  const rig = buildRig(id);
  scene.add(rig.root);
  const n = new NPC(id, NAMES[id], rig, game.world);
  game.npcs[id] = n;
  game.npcList.push(n);
}
game.dialogue = new Dialogue(game);
game.ui = new UI(game);
game.minigames = new Minigames(game);
game.endings = new Endings(game);
game.wardrobe = new Wardrobe(game, playerRig);
game.renderer = renderer; // the endings pre-compile their shaders so the finale never hitches
game.lights = { hemi, sun };
game.music = music; // handy in the console: game.music.scene
game.ui.llmStatus('ok');

// a returning player: things already given back stay with their owners
for (const id of LOST_IDS) {
  if (!state.quests[id]) continue;
  game.items.consume(game.items.lost[id]);
  game.items.lost[id].respawnAt = 0;
}
if (state.quests.cog) game.world.tower.setCog(makeCog());

const { world, items, player, ui, dialogue, fx, minigames, endings } = game;
const xz = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const tmp = new THREE.Vector3();

// Ground ring showing which villager you will talk to when you press Enter.
const talkRing = new THREE.Group();
const talkFillMat = noOutline(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.15, depthWrite: false, side: THREE.DoubleSide }));
const talkRingMat = noOutline(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide }));
const talkRimMat = noOutline(new THREE.MeshBasicMaterial({ color: '#1f1a2e', transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
for (const [geo, mat] of [
  [new THREE.CircleGeometry(0.66, 32), talkFillMat],
  [new THREE.RingGeometry(0.66, 0.84, 32), talkRingMat],
  [new THREE.RingGeometry(0.84, 0.9, 32), talkRimMat],
]) {
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 2;
  talkRing.add(m);
}
talkRing.visible = false;
scene.add(talkRing);

// Small arrow by the player's feet pointing toward the active talk target (helpful when they're off-screen).
const talkArrow = new THREE.Group();
const arrowShape = new THREE.Shape();
arrowShape.moveTo(0, -0.22);
arrowShape.lineTo(0.16, 0.12);
arrowShape.lineTo(0, 0.04);
arrowShape.lineTo(-0.16, 0.12);
arrowShape.closePath();
const arrowGeo = new THREE.ShapeGeometry(arrowShape);
const talkArrowMat = noOutline(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide }));
const talkArrowRimMat = noOutline(new THREE.MeshBasicMaterial({ color: '#1f1a2e', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
const arrowRim = new THREE.Mesh(arrowGeo, talkArrowRimMat);
arrowRim.rotation.x = -Math.PI / 2;
arrowRim.scale.setScalar(1.24);
arrowRim.position.y = -0.004;
arrowRim.renderOrder = 2;
const arrowFill = new THREE.Mesh(arrowGeo, talkArrowMat);
arrowFill.rotation.x = -Math.PI / 2;
arrowFill.renderOrder = 3;
talkArrow.add(arrowRim, arrowFill);
talkArrow.visible = false;
scene.add(talkArrow);

// ---------- events: deeds + hand-off to the LLM layer ----------
const lastWave = {};
const recentMean = []; // timestamps of mean deeds, for the music's mood
game.emit = (ev) => {
  ev.pos = ev.pos || player.pos.clone();
  const good = ev.type === 'gift' || ev.type === 'water' || (ev.type === 'wave' && game.time - (lastWave[ev.target] ?? -99) > 30) || (ev.type === 'minigame' && ev.outcome === 'win');
  const mean =
    ['bonk', 'stomp', 'throw_hit', 'trample', 'topple'].includes(ev.type) || (ev.type === 'toss_pond' && ev.item !== 'flower') || (ev.type === 'minigame' && ev.outcome === 'sabotage');
  if (ev.type === 'wave') lastWave[ev.target] = game.time;
  if (good) {
    state.deeds.good++;
    sfx.good();
  }
  if (mean) {
    state.deeds.mean++;
    recentMean.push(game.time);
  }
  saveState();
  ui.renderKarma();
  ui.renderQuests();
  return dialogue.event(ev);
};

function nearestNpc(maxD, needFront = false) {
  let best = null;
  let bd = maxD;
  const f = player.forward;
  for (const n of game.npcList) {
    tmp.set(n.pos.x - player.pos.x, 0, n.pos.z - player.pos.z);
    const d = tmp.length();
    if (d >= bd) continue;
    if (needFront && d > 0.8 && tmp.normalize().dot(f) < 0.2) continue;
    best = n;
    bd = d;
  }
  return best;
}

// Who you'll address when you press Enter: named villager (within 22m), else who you're facing/next to, else closest in earshot (11m).
function talkTarget(text = '') {
  if (text) {
    const named = game.npcList.find((n) => new RegExp('\\b' + n.name + '\\b', 'i').test(text) && xz(n.pos, player.pos) <= 22);
    if (named) return named;
  }
  return nearestNpc(5.5, true) || nearestNpc(3.5) || nearestNpc(11);
}

function updateTalkRing(t) {
  if (!game.started || game.cutscene) {
    talkRing.visible = false;
    talkArrow.visible = false;
    return;
  }
  const target = talkTarget(game.typing ? chatInput.value : '');
  if (!target) {
    talkRing.visible = false;
    talkArrow.visible = false;
    return;
  }
  talkRing.visible = true;
  talkRing.position.set(target.pos.x, 0.045, target.pos.z);
  const pulse = 1 + Math.sin(t * 4.2) * 0.045;
  talkRing.scale.setScalar(target.rig.scale * pulse);
  const col = NPC_RING_COLOR[target.id] || '#ffffff';
  talkRingMat.color.set(col);
  talkFillMat.color.set(col);
  talkRingMat.opacity = game.typing ? 0.96 : 0.78;
  talkFillMat.opacity = game.typing ? 0.24 : 0.14;

  const dx = target.pos.x - player.pos.x;
  const dz = target.pos.z - player.pos.z;
  const dist = Math.hypot(dx, dz);
  if (dist >= 0.6) {
    const ux = dx / dist;
    const uz = dz / dist;
    const bob = 0.9 + Math.sin(t * 5) * 0.045;
    talkArrow.visible = true;
    talkArrow.position.set(player.pos.x + ux * bob, player.pos.y + 0.08, player.pos.z + uz * bob);
    talkArrow.rotation.y = Math.atan2(ux, uz);
    talkArrowMat.color.set(col);
    talkArrowMat.opacity = game.typing ? 1 : 0.88;
  } else {
    talkArrow.visible = false;
  }
}

game.resolveBonk = () => {
  const f = player.forward;
  if (minigames.swing(player.pos.clone().addScaledVector(f, 1.1))) return; // e.g. a weed in Weed Whack
  let best = null;
  let bd = 2.2;
  for (const n of game.npcList) {
    tmp.set(n.pos.x - player.pos.x, 0, n.pos.z - player.pos.z);
    const d = tmp.length();
    if (d < bd && (d < 0.7 || tmp.normalize().dot(f) > 0.3) && Math.abs(n.pos.y - player.pos.y) < 1.6) {
      best = n;
      bd = d;
    }
  }
  if (best) {
    const dir = new THREE.Vector3(best.pos.x - player.pos.x, 0, best.pos.z - player.pos.z).normalize();
    if (minigames.intercept('bonk', best, dir)) return; // a point in the mallet duel
    best.onBonked(dir);
    sfx.bonk();
    fx.burst(tmp.set(best.pos.x, best.pos.y + best.height, best.pos.z), { count: 8, color: '#ffe34d', speed: 2, up: 2, life: 0.5 });
    state.chaos.bonks++;
    if (!minigames.hurt('bonk', best)) game.emit({ type: 'bonk', target: best.id });
    return;
  }
  const tw = world.tower;
  tmp.set(tw.pos.x - player.pos.x, 0, tw.pos.z - player.pos.z);
  if (tw.standing && tmp.length() < 2.5 && tmp.normalize().dot(f) > 0.2) return game.onTowerHit(f.clone());
  const front = player.pos.clone().addScaledVector(f, 1.1);
  if (world.garden.inBed(front.x, front.z) && player.pos.y < 0.8 && !minigames.live()?.gentle) {
    const n = world.garden.trample(front.x, front.z, 0.9, game.time);
    if (n) trampled(n, front);
  }
};

function trampled(n, pos) {
  sfx.trample();
  fx.burst(tmp.set(pos.x, 0.5, pos.z), { count: 12, color: '#ff9ecb' });
  state.chaos.flowers += n;
  if (!minigames.trample(n)) game.emit({ type: 'trample', count: n, pos: pos.clone() });
}

game.onTowerHit = (dir) => {
  if (!world.tower.topple(dir)) return;
  sfx.topple();
  game.toppledAt = game.time;
  state.chaos.towers++;
  if (!minigames.towerToppled()) game.emit({ type: 'topple', pos: world.tower.pos.clone() });
};

game.onStomp = (npc) => {
  if (minigames.intercept('stomp', npc, new THREE.Vector3())) return;
  npc.onBonked(new THREE.Vector3());
  state.chaos.bonks++;
  if (!minigames.hurt('stomp', npc)) game.emit({ type: 'stomp', target: npc.id });
};

game.onPlayerLand = (pos) => {
  if (minigames.land(pos)) return; // spring-boot pads, weeds (landing on a weed spares the flowers)
  if (!world.garden.inBed(pos.x, pos.z, 0.1) || pos.y > 0.5) return;
  const n = world.garden.trample(pos.x, pos.z, 1.1, game.time);
  if (n) trampled(n, pos);
};

game.onThrowHit = (it, npc) => {
  npc.onBonked(new THREE.Vector3(it.vel.x, 0, it.vel.z).normalize().negate());
  sfx.bonk();
  if (it.kind === 'muffin') {
    it.splat = true;
    fx.burst(it.obj.position, { count: 14, color: '#a0612b', speed: 2.5 });
  }
  state.chaos.bonks++;
  if (!minigames.hurt('throw', npc)) game.emit({ type: 'throw_hit', target: npc.id, item: it.kind });
};

game.onPondSplash = (it) => {
  sfx.splash();
  fx.burst(it.obj.position, { count: 18, color: '#bfe9ff', speed: 2, up: 4.5 });
  const pos = it.obj.position.clone();
  if (LOST[it.kind]) {
    items.consume(it, 25, items.randomSpot()); // washes up somewhere else
  } else if (it.kind === 'can') items.consume(it, 15);
  else items.consume(it, 40);
  if (it.kind !== 'flower' && !minigames.pondSplash(it)) game.emit({ type: 'toss_pond', item: it.kind, pos });
};

game.onBonkedByNpc = (npc) => {
  if (!minigames.npcHitPlayer(npc)) ui.toast(npc.name + ' bonked you back!');
};

// ---------- player verbs ----------
let lastMuffinEvent = -99;
let lastWaterEvent = -99;

function interact() {
  if (player.actionT > 0 || player.stun > 0) return;
  const held = player.holding;
  if (held) {
    if (held.kind === 'can' && world.garden.inBed(player.pos.x, player.pos.z, 1.8)) return water(held);
    const npc = nearestNpc(2.8);
    if (npc) return give(held, npc);
    items.drop(player);
    sfx.drop();
    return;
  }
  const it = items.nearest(player.pos, 1.8);
  if (it) {
    items.pickUp(it, player);
    sfx.pickup();
    if (LOST[it.kind]) ui.toast(LOST[it.kind].toast);
    if (it.kind === 'can') ui.toast("Mags's watering can. The garden looks thirsty.");
    return;
  }
  if (xz(player.pos, world.bakery.basketPos) < 2.4) {
    const m = items.spawn('muffin', player.pos);
    items.pickUp(m, player);
    sfx.pickup();
    if (game.time - lastMuffinEvent > 25) {
      lastMuffinEvent = game.time;
      game.emit({ type: 'take_muffin' });
    }
    return;
  }
  ui.toast('Nothing to pick up here.');
}

function give(it, npc) {
  player.holding = null;
  sfx.give();
  fx.burst(tmp.set(npc.pos.x, npc.pos.y + npc.height, npc.pos.z), { count: 10, color: '#ff8fc8', speed: 1.5, up: 2.5, gravity: 2 });
  if (it.kind === 'muffin') state.quests.muffin = true;
  const returned = LOST[it.kind]?.owner === npc.id;
  if (returned) {
    state.quests[it.kind] = true;
    ui.toast(LOST[it.kind].icon + ' Returned to ' + npc.name + '!');
  }
  items.give(it, npc, (it) => {
    if (it.kind === 'muffin') {
      npc.play('eat');
      sfx.eat();
      items.consume(it);
    } else if (it.kind === 'cog' && returned) {
      it.state = 'installed';
      world.tower.setCog(it.obj);
    } else if (returned) {
      items.consume(it); // back with its owner for good
      it.respawnAt = 0;
    } else if (LOST[it.kind]) {
      // not theirs: they hand it back
      items.release(it);
      it.state = 'flying';
      it.vel.set(0, 1, 0);
    } else if (it.kind === 'can') items.consume(it, 1);
    else items.consume(it, 40);
  });
  game.emit({ type: 'gift', target: npc.id, item: it.kind });
  minigames.give(it, npc); // Special Delivery
}

function water(can) {
  player.actionT = 1.3;
  can.obj.rotation.z = -0.9;
  setTimeout(() => (can.obj.rotation.z = 0), 1300);
  sfx.water();
  const spout = new THREE.Vector3();
  let k = 0;
  const iv = setInterval(() => {
    can.obj.getWorldPosition(spout);
    fx.burst(spout.addScaledVector(player.forward, 0.4), { count: 4, color: '#6ec6ff', speed: 0.6, up: 0.3, gravity: 9, life: 0.6, size: 0.8 });
    if (++k > 12) clearInterval(iv);
  }, 90);
  const healed = world.garden.water();
  if (game.time - lastWaterEvent > 20 || healed) {
    lastWaterEvent = game.time;
    state.quests.garden = true;
    game.emit({ type: 'water', healed });
  }
}

function eat() {
  const it = player.holding;
  if (!it || it.kind !== 'muffin') return;
  player.holding = null;
  items.consume(it);
  sfx.eat();
  player.actionT = 0.8;
  fx.burst(tmp.set(player.pos.x, player.pos.y + 1.2, player.pos.z), { count: 10, color: '#a0612b', speed: 1 });
  if (!minigames.eat(it)) game.emit({ type: 'eat', item: 'muffin' });
}

function attack() {
  if (player.holding) {
    if (player.actionT > 0) return;
    items.throw(player);
    sfx.swing();
  } else player.startSwing();
}

function openPlay() {
  if (minigames.active) return ui.toast('Finish this game first (Esc to quit).');
  const npc = nearestNpc(4);
  if (!npc) return ui.toast('Walk up to a villager and press G to play a minigame.');
  minigames.openMenu(npc);
}

function wave() {
  playerRig.waveT = 1.2;
  sfx.pop();
  const npc = nearestNpc(10, true) || nearestNpc(5);
  if (npc) game.emit({ type: 'wave', target: npc.id });
}

// ---------- chat ----------
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
function updateChatPlaceholder() {
  const target = talkTarget(chatInput.value);
  chatInput.placeholder = target
    ? 'Say something to ' + target.name + '... (Enter to send, Esc to cancel)'
    : 'Walk closer to a villager to talk... (Esc to cancel)';
}
function openChat() {
  game.typing = true;
  updateChatPlaceholder();
  chatForm.classList.add('open');
  chatInput.focus();
}
function closeChat() {
  game.typing = false;
  chatForm.classList.remove('open');
  chatInput.value = '';
  chatInput.blur();
}
chatInput.addEventListener('input', updateChatPlaceholder);
chatInput.addEventListener('blur', () => {
  if (game.typing) closeChat();
});
chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim().slice(0, 160);
  closeChat();
  if (!text) return;
  const to = talkTarget(text)?.id || null;
  ui.say('player', text);
  dialogue.playerSaid(text);
  game.emit({ type: 'say', text, to });
});
chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeChat();
  e.stopPropagation();
});

// ---------- input ----------
const keys = new Set();
let jumpPressed = false;
addEventListener('keydown', (e) => {
  if (!game.started || game.typing || game.cutscene) return;
  const k = e.key.toLowerCase();
  if (!e.repeat && minigames.key(k)) {
    e.preventDefault();
    return;
  }
  if (k === 'enter' || k === 't') {
    e.preventDefault();
    return openChat();
  }
  if (k === '\x60') return document.getElementById('devpanel').toggleAttribute('hidden');
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Space') {
    jumpPressed = true;
    e.preventDefault();
  }
  if (k === 'e') interact();
  if (k === 'f') attack();
  if (k === 'q') eat();
  if (k === 'h') wave();
  if (k === 'c') game.wardrobe.toggle();
  if (k === 'g') openPlay();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

const cam = { yaw: Math.PI * 0.15, pitch: 0.42, dist: 9.5, target: new THREE.Vector3(0, 1.2, 6) };
game.cam = cam;
let dragging = false;
renderer.domElement.addEventListener('pointerdown', (e) => {
  dragging = true;
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointerup', () => (dragging = false));
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  cam.yaw -= e.movementX * 0.006;
  cam.pitch = Math.max(0.1, Math.min(1.2, cam.pitch + e.movementY * 0.004));
});
renderer.domElement.addEventListener('wheel', (e) => {
  cam.dist = Math.max(4.5, Math.min(18, cam.dist * (1 + e.deltaY * 0.001)));
}, { passive: true });
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

function readInput() {
  if (minigames.freeze || game.cutscene) {
    jumpPressed = false;
    return { x: 0, z: 0, jumpPressed: false, jumpHeld: false, sprint: false };
  }
  const k = (c) => keys.has(c);
  const input = {
    x: (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0),
    z: (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0),
    jumpPressed,
    jumpHeld: k('Space'),
    sprint: k('ShiftLeft') || k('ShiftRight'),
  };
  jumpPressed = false;
  return input;
}

// ---------- ambient behavior: greetings, chores ----------
const greet = Object.fromEntries(NPC_IDS.map((id) => [id, { near: false, last: -999 }]));
function greetings() {
  if (game.cutscene || minigames.active) return;
  for (const n of game.npcList) {
    const g = greet[n.id];
    const d = xz(n.pos, player.pos);
    if (d < 3.6 && !g.near) {
      g.near = true;
      if (game.time - g.last > 90 && game.time - game.startedAt > 1) {
        g.last = game.time;
        game.emit({ type: 'approach', target: n.id, first: !state.met[n.id] });
        state.met[n.id] = true;
        saveState();
      }
    } else if (d > 9) g.near = false;
  }
}

function chores() {
  const tw = world.tower;
  const quill = game.npcs.quill;
  if (!tw.standing && tw.rebuildT === 0 && game.time - game.toppledAt > 18 && !quill.chore && game.time > quill.busyUntil) {
    quill.chore = {
      pos: tw.pos.clone().add(new THREE.Vector3(-1.3, 0, -1.3)),
      done: (n) => {
        tw.rebuild();
        n.play('jump');
        n.setEmotion('happy', 3);
        sfx.give();
      },
    };
  }
}

function updateHint() {
  if (game.cutscene) return ui.hint('');
  const mh = minigames.hint();
  if (mh) return ui.hint(mh);
  const parts = [];
  const held = player.holding;
  if (held) {
    const label = ITEM_LABEL[held.kind];
    const npc = nearestNpc(2.8);
    if (held.kind === 'can' && world.garden.inBed(player.pos.x, player.pos.z, 1.8)) parts.push('<b>E</b> water the garden');
    else if (npc) parts.push('<b>E</b> give ' + label + ' to ' + npc.name);
    else parts.push('<b>E</b> drop');
    parts.push('<b>F</b> throw ' + label);
    if (held.kind === 'muffin') parts.push('<b>Q</b> eat it');
  } else {
    const it = items.nearest(player.pos, 1.8);
    if (it) parts.push('<b>E</b> pick up ' + ITEM_LABEL[it.kind]);
    else if (xz(player.pos, world.bakery.basketPos) < 2.4) parts.push('<b>E</b> take a muffin');
    parts.push('<b>F</b> bonk');
  }
  const talk = talkTarget();
  parts.push('<b>Enter</b> talk' + (talk ? ' to ' + talk.name : ''));
  if (nearestNpc(4)) parts.push('<b>G</b> play');
  parts.push('<b>H</b> wave', '<b>Space</b> jump');
  ui.hint(parts.join(' · '));
}

// ---------- start screen ----------
const startEl = document.getElementById('start');
const nameInput = document.getElementById('name-input');
nameInput.value = state.playerName || '';
if (state.playerName) document.getElementById('play-btn').textContent = 'Continue as ' + state.playerName;
document.getElementById('start-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = nameInput.value.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 16) || 'Visitor';
  if (name !== state.playerName && state.playerName) resetState();
  state.playerName = name;
  saveState();
  begin();
});
function begin() {
  initAudio();
  music.start();
  startEl.hidden = true;
  document.body.classList.add('playing');
  game.started = true;
  game.startedAt = game.time;
  dialogue.banterAt = game.time + 30;
  ui.renderRelations();
  ui.renderKarma();
  ui.renderQuests();
  endings.check();
  ui.log('system', 'Welcome to Bonk Meadow, ' + state.playerName + '. Be kind or be a menace. They will remember either way.');
  fetch('/api/health')
    .then((r) => r.json())
    .then((h) => {
      dialogue.stats.model = h.model;
      dialogue.stats.mode = h.mode;
      dialogue.stats.guard = h.llamaGuard;
      ui.llmStatus(h.mode === 'none' ? 'offline' : 'ok', h.mode === 'none' ? 'no LLM configured' : '');
    })
    .catch(() => ui.llmStatus('offline', 'API unreachable'));
}
document.getElementById('reset-btn').addEventListener('click', () => {
  if (!confirm('Forget everything the villagers remember about you?')) return;
  resetState();
  location.reload();
});
document.getElementById('mute-btn').addEventListener('click', (e) => {
  setMuted(!isMuted());
  e.currentTarget.textContent = isMuted() ? '🔇' : '🔊';
  e.currentTarget.blur();
});
document.getElementById('dev-btn').addEventListener('click', (e) => {
  document.getElementById('devpanel').toggleAttribute('hidden');
  e.currentTarget.blur();
});
// Music plays at all times: it starts on the very first click or key press anywhere (even on the title
// screen; browsers block sound before that) and any later click or key wakes audio the browser suspended.
// The 🔊 button is the only way to silence it.
const wakeAudio = () => {
  initAudio();
  music.start();
  music.wake();
};
addEventListener('pointerdown', wakeAudio, true);
addEventListener('keydown', wakeAudio, true);
document.getElementById('wardrobe-btn').addEventListener('click', (e) => {
  e.currentTarget.blur();
  if (game.started) game.wardrobe.toggle();
});
// the same color / hat / accessory picker on the start screen
renderPicker(document.getElementById('start-look'), (look) => setPlayerLook(playerRig, look));
// The music turns moodier when the villagers are upset with you (LLM affinity) or you've been bonking lately.
function moodTick() {
  while (recentMean.length && game.time - recentMean[0] > 45) recentMean.shift();
  const avg = NPC_IDS.reduce((s, id) => s + (state.affinity[id] || 0), 0) / NPC_IDS.length;
  music.setMood(avg / 4 - recentMean.length * 0.18);
}
document.getElementById('help-btn').addEventListener('click', (e) => {
  document.getElementById('help').toggleAttribute('hidden');
  e.currentTarget.blur();
});
document.querySelector('#notice button').addEventListener('click', () => (document.getElementById('notice').hidden = true));
if (params.has('autostart')) {
  state.playerName ||= 'Tester';
  begin();
}

// ---------- loop ----------
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

let last = performance.now();
let hintT = 0;
let moodT = 0;
const SNAP = (SHADOW_HALF * 2) / 2048; // move the shadow box in whole texels to avoid shimmering
function frame(now) {
  // rAF timestamps can precede the performance.now() we started from: never let dt go negative
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  game.time += dt; // one clock for everything (title screen included)
  if (game.started) {
    player.update(dt, game.time, readInput(), cam.yaw, game);
    for (const n of game.npcList) n.update(dt, game.time, game);
    items.update(dt, game.time, game);
    greetings();
    chores();
    dialogue.tick(game.time);
    minigames.update(dt, game.time);
    endings.update(dt);
    // the villagers can see when you're dripping wet (see "WHAT YOU CAN SEE" in the prompt)
    if (world.pond.contains(player.pos.x, player.pos.z) && player.pos.y < 0.6) player.wetUntil = game.time + 30;
    const mgA = minigames.active;
    music.setScene(endings.musicScene || (mgA ? (mgA.contest ? 'think' : GAME_THEME[mgA.host.id]) : 'normal'));
    music.setHurry(!!(mgA && !mgA.over && mgA.timeLeft != null && mgA.timeLeft < 10));
    if ((hintT -= dt) < 0) {
      hintT = 0.15;
      updateHint();
    }
    if ((moodT -= dt) < 0) {
      moodT = 1;
      moodTick();
    }
    const focus = endings.camFocus || minigames.camFocus; // cutscenes and the stacker aim the camera
    cam.target.lerp(focus || tmp.set(player.pos.x, player.pos.y + 1.3, player.pos.z), 1 - Math.exp(-(focus ? 4 : 10) * dt));
  } else {
    // title screen: slow orbit
    for (const n of game.npcList) n.update(dt, game.time, game);
    cam.yaw += dt * 0.08;
    cam.target.lerp(tmp.set(0, 1.5, 2), 0.05);
  }
  if (game.started && endings.shot) endings.applyCamera(camera, cam, dt); // cinematic camera during an ending
  else {
    const cp = Math.cos(cam.pitch);
    const d = game.started ? endings.camDist || minigames.camDist || cam.dist : 24;
    camera.position.set(cam.target.x + Math.sin(cam.yaw) * cp * d, cam.target.y + Math.sin(cam.pitch) * d, cam.target.z + Math.cos(cam.yaw) * cp * d);
    camera.position.y = Math.max(0.6, camera.position.y);
    camera.lookAt(cam.target);
  }
  sun.target.position.set(Math.round(cam.target.x / SNAP) * SNAP, 0, Math.round(cam.target.z / SNAP) * SNAP);
  sun.position.copy(sun.target.position).add(SUN_OFFSET);
  world.update(dt, game.time, game.started ? player.pos : null);
  updateTalkRing(game.time);
  fx.update(dt);
  ui.update(dt);
  effect.render(scene, camera);
  if (endings.fxOn) endings.renderFx(renderer, camera); // rain, lanterns, fireworks: a small extra scene, no outlines
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
