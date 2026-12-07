// DefinitelyNotGTA: boot, input, player, camera, HUD, audio and the frame loop.
import { createGfx, UBO_FLOATS } from './gfx.js';
import { HALF, N, GRID, M } from './world.js';
import { drawSpeedFx } from './speedfx.js';
import { round, suit, enterRound, leaveRound, stepRound, playerQuat, roundCamera, stepSuit } from './roundwalk.js';
import { PlanetView, PLANET_VERT_CAP, PLANET_INDEX_CAP } from './planetview.js';
import { PLANET, CENTRE, MOON, pointAlt, surfacePoint, centreFor, nearestAlt, bodyAt } from './planet.js';
import { planetWorld } from './planetworld.js';
import { S, SH, Inst, Shadows, Frame, part, qYaw, qYPR, qRot, qAxis, qMul, clamp, lerp, rr, wrapA, damp, initTrunks, pushTrunks, initGround, groundAt, water, cityAt, toast, terrainAt } from './common.js';
import { drawShopSigns, damageOf, restoreVox, initCity, hit, hitPoint, raycast, supportBelow, doorNear, intactInst, voxInst, remesh, updateCollapse, stepParticles, stepRockets, fireRocket, explode, splash, hooks, clearRockets, smoke } from './city.js';
import { Car, Boat, Plane } from './vehicles.js';
import { drawTraffic } from './traffic.js';
import { initBody, bodyReset, bodyData, bodyPeople, bodyIndex, bodyIndexCount, bodyVertexCapacity, bodyVertexCount } from './body.js';
import { summonCar, initLife, updateLife, drawLife, drawPerson, drawGetUp, POSE, stride, ejectDriver, alarm, lifeStats, throwRider, civsNear } from './life.js';
import { room, buildInterior, collideRoom, stepRoom, drawRoom } from './interior.js';
import { route, updateRoute, initQuests, stepQuests, drawQuests, questHud, questTarget, questLine, giverNear, talkTo, talkQuest, dialogOpen, toggleJournal, dropJob, showQuestUi } from './quests.js';
import { fight, busy, punch, kick, stepFight, startJack, stepJack, drawFighter } from './combat.js';
import { initMenu, title, pauseMenu, hideMenu, menuOpen, bind, settings, keyOf, readSlot } from './menu.js';
import { Q, say } from './quests.js';
import { shoot, GUNS, ammoOf, addAmmo, BAT_PRICE } from './weapons.js';
import { initPolice, stepPolice, clearWanted } from './police.js';
import { env, updateEnv, drawRain, LABEL, clockText, skipHours, KINDS } from './env.js';

const $ = id => document.getElementById(id);
const T0 = performance.now();
const bar = $('bar').firstElementChild, label = $('loadLabel');
const progress = (p, text) => { bar.style.width = (p * 100).toFixed(0) + '%'; if (text) label.textContent = text; };

// ───────────────────────── boot: world in a worker, GPU in parallel ─────────────────────────
progress(.02, 'Starting the graphics card');
const worldP = new Promise((resolve, reject) => {
  let worker;
  try { worker = new Worker(new URL('./world.js', import.meta.url), { type: 'module' }); } catch (e) { worker = null; }
  if (!worker) { import('./world.js').then(m => resolve(m.generate())).catch(reject); return; }
  worker.onmessage = e => { if (e.data.world) { resolve(e.data.world); worker.terminate(); } else progress(.1 + e.data.progress * .6, e.data.label); };
  worker.onerror = e => { worker.terminate(); import('./world.js').then(m => resolve(m.generate())).catch(reject); };
  worker.postMessage(0);
});
let canvas = $('c');
const params = new URLSearchParams(location.search);
let gfx;
try { gfx = await createGfx(canvas, { forceGL: params.has('gl') }); }
catch (e) { window.failStart(e.message); throw e; }
canvas = gfx.canvas;
const tGfx = performance.now() - T0;
progress(.12, 'Generating the islands');
const w = await worldP;
const tWorld = performance.now() - T0;
progress(.8, 'Uploading');
S.world = w; S.gfx = gfx; S.cities = w.cities;
initTrunks(w.trunks);
initGround(w);
gfx.setTerrain(w.verts, w.index);
gfx.setBathy(w.bathy);
const staticBuf = gfx.instances(w.statics.length / 16), staticRoundBuf = gfx.instances(Math.max(1, w.staticsRound.length / 16));
staticBuf.write(w.statics, w.statics.length / 16); staticRoundBuf.write(w.staticsRound, w.staticsRound.length / 16);
initCity(w.buildings);
const intactBuf = gfx.instances(intactInst.cap), voxBuf = gfx.instances(voxInst.cap);
const dyn = new Inst(24000, 26000), dynBuf = gfx.instances(dyn.cap), dynRoundBuf = gfx.instances(dyn.r.cap);
const shadows = new Shadows(2500), shadowBuf = gfx.instances(shadows.cap, 8);
initBody(.055);                                                  // the smooth human mesh every nearby person is skinned onto
const skinBuf = gfx.mesh(bodyVertexCapacity(), bodyIndex());
const planetBuf = gfx.mesh(PLANET_VERT_CAP, new Uint32Array(PLANET_INDEX_CAP)), planet = new PlanetView(planetBuf);      // the world beyond the island: a round planet
const roomBuf = gfx.instances(room.inst.cap), roomRoundBuf = gfx.instances(room.inst.r.cap);
initLife(w);
initPolice();
initQuests(); showQuestUi(false);
progress(.9, 'Waking the city');

// ───────────────────────── player ─────────────────────────
const P = S.player = { x: w.spawns.player[0], y: w.spawns.player[1], z: w.spawns.player[2], vx: 0, vy: 0, vz: 0, yaw: w.spawns.player[3], ph: 0, ground: true,
  look: { skin: [.86, .66, .5], hair: [.12, .08, .05], shirt: [.85, .25, .15], pants: [.18, .2, .28], long: false, h: 1, top: 3, pack: true, belt: true }, chute: false, deck: null, fireCD: 0, aim: 0, pose: POSE.IDLE, weapon: 'fists', hp: 100, hurtT: 99 };
S.hurtPlayer = (dmg, fromX, fromZ) => {              // a punch lands on you
  if (S.vehicle || P.hp <= 0) return;
  P.hp = Math.max(0, P.hp - dmg); P.hurtT = 0; S.shake = Math.max(S.shake, .3); S.hurtFlash = 1;
  if (S.sound) S.sound.oof();
  if (P.hp <= 0) knockedOut();
};
// an officer's tackle: you go down and cannot move or act until you get up (cuffing only counts while you are down)
P.downT = 0;
S.floorPlayer = (fromX, fromZ) => {
  if (P.downT > 0 || P.hp <= 0 || S.vehicle || S.mode === 'swim' || !P.ground) return false;
  P.downT = 3.2; fight.move = null; P.vx = P.vz = 0; P.pose = POSE.LIE;
  P.hp = Math.max(1, P.hp - 3); P.hurtT = 0; S.shake = Math.max(S.shake, .45); S.hurtFlash = 1;
  if (S.sound) S.sound.oof();
  return true;
};
// officers at a stopped car haul the driver out and put them on the ground
S.copPull = (fromX, fromZ) => { if (!S.vehicle) return false; exitVehicle(); return S.floorPlayer(fromX, fromZ); };
const questNpcNear = () => S.mode === 'inside' ? room.people.find(p => p.quest && p.act !== 'down' && Math.hypot(P.x - p.x, P.z - p.z) < 2.4) : null;
const nearShop = () => S.mode === 'inside' && room.shop && Math.abs(P.x - room.shop.x) < (room.shop.w || room.W * .3) && Math.abs(P.z - room.shop.z) < 1.6;
// what the small shops sell (cheap and temporary, except the gym pass); the Gun Shop below has its own list
const DIRS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
const STOCK = {
  'Café': [['Coffee', 4, 'Hot and strong. You feel better.', () => { P.hp = Math.min(100, P.hp + 10); }]],
  'Diner': [['Hot meal', 12, 'Eggs, toast and a lot of grease. You feel like new.', () => { P.hp = 100; }]],
  'Gym': [['Gym pass', 60, 'You train hard. Your punches hit a little harder, for good.', () => { S.arms.fit = (S.arms.fit || 0) + 1; }, () => (S.arms.fit || 0) >= 3 && 'You are as fit as this gym can make you']],
  'Bookstore': [['Town guide', 15, '', () => { const cs = S.world.cities, c = cs[Math.random() * cs.length | 0], dx = c.cx - P.x, dz = c.cz - P.z; toast(`${c.name}: ${Math.round(Math.hypot(dx, dz))} m ${DIRS[Math.round(Math.atan2(-dz, dx) / (Math.PI / 4)) & 7]} of here`, 5, 'good'); }]],
};
function openStock(list) {
  const opts = list.map(([name, price, text, give, limit]) => [`${name} · $${price}`, () => {
    const lim = limit && limit();
    if (lim) toast(lim, 2, 'bad'); else if (Q.money < price) { toast('Not enough money', 1.5, 'bad'); if (S.sound) S.sound.nope(); } else { Q.money -= price; give(); if (text) toast(text, 3, 'good'); if (S.sound) S.sound.beep(); }
    openStock(list);
  }]);
  opts.push(['Leave', () => {}]);
  say([`Clerk: "What can I get you?" You have $${Q.money}.`], null, opts);
}
function openShop() {
  if (STOCK[room.b.type]) return openStock(STOCK[room.b.type]);
  const opts = [], buy = (label, price, give) => opts.push([`${label} · $${price}`, () => {
    if (Q.money < price) { toast('Not enough money', 1.5, 'bad'); if (S.sound) S.sound.nope(); } else { Q.money -= price; give(); if (S.sound) S.sound.beep(); }
    openShop();
  }]);
  if (!S.arms.bat) buy('Baseball bat', BAT_PRICE, () => { S.arms.bat = true; P.weapon = 'bat'; toast('Bought a bat', 1.5, 'good'); });
  for (const id in GUNS) {
    const g = GUNS[id];
    if (!S.arms[id]) buy(g.name + ` (${g.pack} rounds)`, g.price, () => { S.arms[id] = true; addAmmo(id, g.pack); P.weapon = id; toast(`Bought a ${g.name.toLowerCase()}`, 1.5, 'good'); });
    else buy(`${g.name} ammo +${g.pack} (have ${ammoOf(id)})`, g.packPrice, () => { addAmmo(id, g.pack); toast(`${g.name} ammo: ${ammoOf(id)}`, 1.5, 'good'); });
  }
  opts.push(['Leave', () => {}]);
  say([`Shopkeeper: "What can I get you?" You have $${Q.money}.`], null, opts);
}
// arrested: a fine, and you are let out at the nearest police station
S.bust = () => {
  if (P.hp <= 0) return;
  const fine = Math.min(Q.money, Math.max(25, Math.round(Q.money * .2)));
  Q.money -= fine; P.hp = Math.max(P.hp, 60); P.hurtT = 0; P.downT = 0; fight.move = null;
  clearWanted(); leaveRound();
  const v = S.vehicle; if (v) exitVehicle();
  if (S.mode === 'inside') leaveBuilding();
  let st = null, bd = 1e9;
  for (const b of S.buildings) if (b.police && b.door) { const d = Math.hypot(b.door.x - P.x, b.door.z - P.z); if (d < bd) { bd = d; st = b; } }
  if (st) { P.x = st.door.x + st.door.nx * 2.2; P.z = st.door.z + st.door.nz * 2.2; P.y = st.y0 + .2; P.yaw = Math.atan2(st.door.nx, st.door.nz); cam.yaw = P.yaw; }
  else { const sp = w.spawns.player; P.x = sp[0]; P.y = sp[1]; P.z = sp[2]; P.yaw = sp[3]; cam.yaw = P.yaw; }
  P.vx = P.vy = P.vz = 0; P.ground = true;
  toast(`Busted! Fined $${fine}. Released outside ${st ? st.name : 'the station'}.`, 4.5, 'bad');
};
function knockedOut() {
  clearWanted(); leaveRound();
  const lost = Math.min(Q.money, Math.max(10, Math.round(Q.money * .15)));
  Q.money -= lost; P.hp = 60; P.hurtT = 0; P.downT = 0; fight.move = null;
  if (S.mode === 'inside') leaveBuilding();
  const sp = w.spawns.player; P.x = sp[0]; P.y = sp[1]; P.z = sp[2]; P.vx = P.vy = P.vz = 0; P.yaw = sp[3]; cam.yaw = P.yaw;
  toast(`Knocked out. You come to near where you started, $${lost} lighter.`, 4, 'bad');
}
S.arms = { launcher: false };            // you start with your hands; the lighthouse keeper gives you a launcher
const outside = { x: 0, y: 0, z: 0, yaw: 0 };   // where to come back to after an interior

// ───────────────────────── input ─────────────────────────
let kbLocked = false;
const keys = new Set(), pressed = new Set();
let mdx = 0, mdy = 0, mouseDown = false, mouseClicked = false, lastMouse = -10;
const locked = () => document.pointerLockElement === canvas;
function lockPointer() { try { const r = canvas.requestPointerLock?.(); if (r && r.catch) r.catch(() => {}); } catch {} }
let cheatOpen = false;
addEventListener('keydown', e => {
  if (e.code === 'KeyY' && running && !paused && !mapOpen && !cheatOpen && S.mode !== 'inside' && !e.repeat) { e.preventDefault(); openCheat(); return; }       // Y: the cheat console
  // while playing the browser gets none of the keys: no find, print, save, reload, zoom, tab-hopping or page scroll (F11 and F12 still work).
  // In the pause menu (and any menu) the browser shortcuts work again.
  const playing = running && !paused && !mapOpen;
  if (playing && e.code !== 'F11' && e.code !== 'F12' && e.code !== 'Escape') e.preventDefault();
  if (playing && navigator.keyboard?.lock && !kbLocked) { kbLocked = true; navigator.keyboard.lock().catch(() => {}); }   // in fullscreen this also captures Ctrl+W, Ctrl+T, Alt+Tab-style combos
  if (!playing && kbLocked) { kbLocked = false; try { navigator.keyboard.unlock(); } catch {} }
  if (!keys.has(e.code)) pressed.add(e.code);
  if (running) initAudio();
  keys.add(e.code);
});
addEventListener('keyup', e => keys.delete(e.code));
// a browser shortcut that can't be blocked (Ctrl+W outside fullscreen) asks first while playing; in the pause menu it just works
addEventListener('beforeunload', e => { if (running && !paused && !mapOpen && !params.has('bench') && !navigator.webdriver) { e.preventDefault(); e.returnValue = ''; } });
addEventListener('blur', () => keys.clear());
addEventListener('mousemove', e => { if (locked()) { mdx += e.movementX; mdy += e.movementY; } });
canvas.addEventListener('mousedown', e => { initAudio(); if (!locked()) { if (running) lockPointer(); return; } if (e.button === 0) { mouseDown = true; mouseClicked = true; } if (e.button === 2) rightClicked = true; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
let rightClicked = false;
addEventListener('mouseup', e => { if (e.button === 0) mouseDown = false; });
document.addEventListener('pointerlockchange', () => { if (!locked() && running && !mapOpen && !paused && !cheatOpen && !params.has('bench')) pause(true); });
addEventListener('keydown', e => { if (e.code === 'Escape' && running && !paused && !mapOpen) pause(true); });
const k = id => bind[id].some(c => keys.has(c)) ? 1 : 0;      // a bound action held
const tap = id => bind[id].some(c => pressed.has(c));          // a bound action pressed this frame

// ───────────────────────── audio (all synthesised) ─────────────────────────
let AC = null, engine = null, wind = null, noiseBuf = null;
function initAudio() {
  if (AC) return;
  try { AC = new AudioContext(); } catch { return; }
  const master = AC.createGain(); master.gain.value = .6; master.connect(AC.destination);
  noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const loopNoise = (type, f) => { const s = AC.createBufferSource(); s.buffer = noiseBuf; s.loop = true; const fl = AC.createBiquadFilter(); fl.type = type; fl.frequency.value = f; const g = AC.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(master); s.start(); return { g, fl }; };
  wind = loopNoise('bandpass', 600);
  const sea = loopNoise('lowpass', 380); sea.g.gain.value = .05; S.seaGain = sea.g;
  S.rainGain = loopNoise('highpass', 2500).g;
  const o = AC.createOscillator(); o.type = 'sawtooth'; const o2 = AC.createOscillator(); o2.type = 'square';
  const fl = AC.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 500; const g = AC.createGain(); g.gain.value = 0;
  o.connect(fl); o2.connect(fl); fl.connect(g).connect(master); o.start(); o2.start();
  engine = { o, o2, g, fl };
  const burst = (dur, f0, f1, vol, type = 'lowpass') => {
    const s = AC.createBufferSource(); s.buffer = noiseBuf; const fl2 = AC.createBiquadFilter(); fl2.type = type;
    const g2 = AC.createGain(); const t = AC.currentTime;
    fl2.frequency.setValueAtTime(f0, t); fl2.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g2.gain.setValueAtTime(vol, t); g2.gain.exponentialRampToValueAtTime(.001, t + dur);
    s.connect(fl2).connect(g2).connect(master); s.start(t, Math.random()); s.stop(t + dur);
  };
  const tone = (f, dur, vol, type = 'sine', f1 = f) => { const o3 = AC.createOscillator(); o3.type = type; const g3 = AC.createGain(); const t = AC.currentTime; o3.frequency.setValueAtTime(f, t); o3.frequency.exponentialRampToValueAtTime(f1, t + dur); g3.gain.setValueAtTime(vol, t); g3.gain.exponentialRampToValueAtTime(.001, t + dur); o3.connect(g3).connect(master); o3.start(t); o3.stop(t + dur); };
  S.sound = {
    boom: (d, p) => { const v = clamp(p * 1.2 / (1 + d / 60), .02, 1.2); burst(1.6, 1800, 60, v); tone(70, .8, v * .6, 'sine', 30); },
    whoosh: () => burst(.5, 3000, 600, .25, 'bandpass'),
    crunch: i => burst(.35, 1500, 200, clamp(i / 30, .1, .8)),
    rumble: () => burst(3, 300, 40, .6),
    thud: f => burst(.12, 900, 120, clamp(f / 25, .05, .3)),
    oof: () => { if (Math.random() < .5) tone(rr(260, 420), .18, .05, 'triangle', rr(150, 220)); },
    horn: v => { const d = Math.hypot(v.x - P.x, v.z - P.z); const vol = clamp(.4 / (1 + d / 80), 0, .3); tone(110, 1.6, vol, 'sawtooth', 108); tone(138, 1.6, vol, 'sawtooth', 136); },
    beep: () => { tone(420, .3, .12, 'square'); tone(530, .3, .1, 'square'); },
    door: () => tone(660, .12, .08, 'sine', 880),
    shot: id => { burst(id === 'shotgun' ? .25 : .09, 2600, 300, id === 'shotgun' ? .5 : .28); tone(id === 'shotgun' ? 70 : 140, .1, .2, 'square', 40); },
    nope: () => { tone(220, .15, .1, 'square'); setTimeout(() => tone(180, .2, .1, 'square'), 140); },
  };
}

// ───────────────────────── vehicles: get in, get out ─────────────────────────
function dims(v) {
  if (v.kind === 'car') return [v.st.w / 2, v.st.l / 2];
  if (v.kind === 'boat') return [v.bt.w / 2, v.bt.l / 2];
  return [v.sp.span / 2, v.sp.len / 2];
}
function localOf(v, x, z, out) {           // (left, forward) in the vehicle's frame
  const dx = x - v.x, dz = z - v.z, s = Math.sin(v.yaw), c = Math.cos(v.yaw);
  out[0] = dx * c - dz * s; out[1] = dx * s + dz * c; return out;
}
const _lo = [0, 0];
function nearestVehicle() {
  if (round.on) { const s = round.ship; return s && !s.wrecked && Math.hypot(s.x - P.x, s.y - P.y, s.z - P.z) < (round.eva ? 30 : 9) ? s : null; }
  let best = null, bd = 3.2;
  for (const v of S.vehicles) {
    if (v.gone || v.wrecked || v.sink || (v.kind === 'plane' && !v.onGround) || v.ai?.kind === 'circle') continue;
    if (Math.abs(v.x - P.x) > 70 || Math.abs(v.z - P.z) > 70 || Math.abs(v.y - P.y) > 8) continue;
    const [hw, hl] = dims(v);
    localOf(v, P.x, P.z, _lo);
    const d = Math.hypot(Math.max(0, Math.abs(_lo[0]) - hw), Math.max(0, Math.abs(_lo[1]) - hl));
    if (d < bd) { bd = d; best = v; }
  }
  return best;
}
function enterVehicle(v, jacked = false) {
  // somebody is driving it: stop them, pull them out first
  if (v.kind === 'car' && v.ai && !v.ai.parked && v.driver === 'ai' && !jacked) { startJack(v); return; }
  v.ai = v.kind === 'car' ? null : v.ai;
  v.driver = 'player'; v.parked = false; leaveRound();
  S.vehicle = v; S.mode = v.kind; P.deck = null; P.chute = false;
  if (v.kind === 'plane') S.throttle = 0;
  cam.free = 0; if (v.sp && v.sp.starship) { cam.yaw = 0; cam.pitch = 0; }                      // the starship's camera angles are offsets from behind the ship
  if (S.sound) S.sound.door();
}
function exitVehicle() {
  const v = S.vehicle; if (!v) return;
  if (v.kind === 'plane' && v.sp.starship && (bodyAt(v.x, v.y, v.z) || Math.hypot(v.x, v.z) > 3300 || !v.onGround)) {          // away from the island: step out onto the round ground, or float out in space
    const eva = !v.onGround;
    v.driver = null; v.parked = true; S.vehicle = null; S.mode = 'foot'; enterRound(P, v, eva); P.yaw = 0; cam.pitch = -.1;
    if (eva) { v.vx = v.vy = v.vz = 0; }
    toast(eva ? 'Space suit on: ' + keyOf('forward') + ' thrust, ' + keyOf('jump') + ' up, ' + keyOf('throttleDown') + ' down, ' + keyOf('tether') + ' releases the tether (then gravity takes you down). ' + keyOf('vehicle') + ' near the ship to climb back in' : bodyAt(v.x, v.y, v.z) ? 'Space suit on. Luna has no air: mind your oxygen' : 'Out on Skyhaven, a long way from home', 4);
    if (S.sound) S.sound.door(); return;
  }
  const [hw] = dims(v);
  const lx = Math.cos(v.yaw), lz = -Math.sin(v.yaw);
  if (v.kind === 'plane' && (!v.onGround || v.speed > 6)) {           // bail out
    P.x = v.x; P.y = v.y - 1.5; P.z = v.z; P.vx = v.vx * .7; P.vy = v.vy * .7 - 2; P.vz = v.vz * .7;
    v.driver = null; S.throttle = 0; S.mode = 'foot'; S.vehicle = null; P.ground = false;
    toast('Bailed out!', 2); return;
  }
  let placed = false;
  for (const side of [1, -1]) {
    const x = v.x + lx * (hw + .9) * side, z = v.z + lz * (hw + .9) * side;
    const g = Math.max(groundAt(x, z, v.y + 2), supportBelow(x, z, v.y + 2, .3));
    if (!hit(x - .3, g + .2, z - .3, x + .3, g + 1.8, z + .3) && g > water(x, z) - .5) { P.x = x; P.z = z; P.y = g; placed = true; break; }
  }
  if (!placed && v.kind === 'boat') { P.x = v.x; P.z = v.z; P.y = v.y + v.bt.h + .1; placed = true; }      // stand on the deck
  if (!placed) { P.x = v.x + lx * (hw + 1); P.z = v.z + lz * (hw + 1); P.y = water(P.x, P.z) - 1.1; }
  P.vx = P.vy = P.vz = 0; P.yaw = v.yaw;
  v.driver = null; if (v.kind === 'car') { v.ai = null; }
  if (v.sp && v.sp.starship) cam.yaw = v.yaw;                                    // back to an absolute view angle
  S.mode = 'foot'; S.vehicle = null;
  if (S.sound) S.sound.door();
}

// ───────────────────────── buildings: in and out ─────────────────────────
// a building you are sent to stays enterable when damaged; any other is closed once half of it is gone
const questB = () => { const t = questTarget(); return t && t.b && !t.red ? t.b : null; };
const closed = b => b.condemned || (b.vox && damageOf(b) >= .5 && b !== questB());
// opening hours [open, close): shops keep sensible hours; story, police, transport and homes never close, and neither does a job's drop-off
const HOURS = { Shop: [8, 21], Bookstore: [9, 20], Gym: [6, 23], Diner: [6, 25], Bank: [9, 17], Office: [8, 19], 'Gun Shop': [8, 22] };
const clock12 = h => { h = Math.floor(h) % 24; return (h % 12 || 12) + (h < 12 ? ' am' : ' pm'); };
function shutNow(b) {
  const o = HOURS[b.type]; if (!o || (Q.job && Q.job.b === b)) return '';
  const h = env.hour, hh = h < o[0] ? h + 24 : h;                       // a close past midnight (25) wraps
  return hh >= o[0] && hh < o[1] ? '' : `Closed · opens ${clock12(o[0])}`;
}
function enterBuilding(b) {
  const sh = shutNow(b); if (sh) { toast(b.name + ': ' + sh, 2.5, 'bad'); if (S.sound) S.sound.nope(); return; }
  if (b.vox && closed(b) && !b.condemned) { toast('Building too damaged — can\'t enter', 2.5, 'bad'); if (S.sound) S.sound.nope(); return; }
  if (b.condemned) { toast('Condemned — boarded up', 2.5, 'bad'); if (S.sound) S.sound.nope(); return; }
  outside.x = b.door.x + b.door.nx * 1.6; outside.z = b.door.z + b.door.nz * 1.6; outside.y = b.y0 + .1; outside.yaw = Math.atan2(b.door.nx, b.door.nz);
  S.heldBefore = P.weapon;                                             // only fists indoors; put the weapon back on leaving
  buildInterior(b);
  roomBuf.write(room.inst.d, room.inst.n); roomRoundBuf.write(room.inst.r.d, room.inst.r.n);
  S.inside = b; S.mode = 'inside';
  P.x = room.door.x; P.z = room.door.z + .6; P.y = 0; P.vx = P.vy = P.vz = 0; P.yaw = 0;
  cam.yaw = 0; cam.pitch = -.15; clearRockets();
  toast(b.name, 1.6);
  if (S.sound) S.sound.door();
}
function leaveBuilding(airside) {
  const b = S.inside;
  if (airside && b.door2) { outside.x = b.door2.x + b.door2.nx * 1.6; outside.z = b.door2.z + b.door2.nz * 1.6; outside.y = b.y0 + .1; outside.yaw = Math.atan2(b.door2.nx, b.door2.nz); }
  S.inside = null; S.mode = 'foot';
  if (S.heldBefore && S.heldBefore !== 'fists') P.weapon = S.heldBefore; else if (P.weapon === 'fists' && S.heldBefore === undefined) P.weapon = 'fists';
  P.x = outside.x; P.z = outside.z; P.y = outside.y; P.yaw = outside.yaw; P.vx = P.vy = P.vz = 0;
  cam.yaw = P.yaw; cam.pitch = -.1;
  if (S.sound) S.sound.door();
}
S.onBikeCrash = (bike, impact) => {
  if (bike.driver === 'player') {
    exitVehicle(); P.x = bike.x; P.z = bike.z; P.y = bike.y + 1; P.vx = bike.vx * .8; P.vz = bike.vz * .8; P.vy = 5 + impact * .15; P.ground = false;
    bike.vx *= .2; bike.vz *= .2; toast('Thrown off the bike!', 2, 'bad'); S.shake = .8;
  } else throwRider(bike, impact);
};
S.onDamage = b => { if (S.inside === b) leaveBuilding(); S.onBuildingDamaged?.(b); };

// ───────────────────────── stepping on boats ─────────────────────────
function deckAt(x, z, y) {
  let best = null, h = -1e9;
  for (const v of S.vehicles) {
    if (v.kind !== 'boat' || v.gone || Math.abs(v.x - x) > v.bt.l || Math.abs(v.z - z) > v.bt.l) continue;
    localOf(v, x, z, _lo);
    const top = v.y + v.bt.h;
    if (Math.abs(_lo[0]) < v.bt.w / 2 - .15 && Math.abs(_lo[1]) < v.bt.l * .43 && y > top - 1.2 && top > h) { h = top; best = v; }
  }
  return best ? (deckHit.h = h, deckHit.v = best, deckHit) : null;
}
const deckHit = { h: 0, v: null };

// ───────────────────────── player on foot ─────────────────────────
const R = .32;
function blocked(x, y, z) { return hit(x - R, y + .25, z - R, x + R, y + 1.75, z + R); }
function trackTut(dt) {
  const t = Q.tut; if (S.mode !== 'foot' || Q.main > 1) return;
  if (!t.x && !t.z) { t.x = P.x; t.z = P.z; }
  t.moved = Math.max(t.moved, Math.hypot(P.x - t.x, P.z - t.z));
  if (Math.hypot(P.vx, P.vz) > 6.5 && P.ground) t.ran += dt;
  if (!P.ground && P.vy > 2) t.jumped = 1;
  if (fight.move === 'punch') t.punched = 1; else if (fight.move === 'kick') t.kicked = 1;
}
// on the round ground (the planet away from the island, and the moon): the same controls, a local up, real gravity, and the suit's oxygen
// the starship comes to you: it lands about 30 m ahead, facing the way you do
function callShip() {
  const s = round.ship, U = round.up, E = round.east, S2 = { x: -round.north.x, y: -round.north.y, z: -round.north.z }, sn = Math.sin(P.yaw), cs = Math.cos(P.yaw);
  const fx = E.x * sn + S2.x * cs, fy = E.y * sn + S2.y * cs, fz = E.z * sn + S2.z * cs;
  const gx = P.x + fx * 30, gy = P.y + fy * 30, gz = P.z + fz * 30, alt = pointAlt(gx, gy, gz), gnd = planetWorld.groundRs(gx, gy, gz), up = Math.max(s.sp.gear, 0) + (gnd - alt);
  s.x = gx + U.x * up; s.y = gy + U.y * up; s.z = gz + U.z * up; s.vx = s.vy = s.vz = 0; s.onGround = true; s.parked = true; s.throttle = 0;
  playerQuat(P, _pq); s.q[0] = _pq[0]; s.q[1] = _pq[1]; s.q[2] = _pq[2]; s.q[3] = _pq[3];
  toast('Starship called: it is waiting ahead of you', 2.5, 'good');
}
function stepRoundMode(dt) {
  const speed = stepRound(P, dt, { fwd: k('forward') - k('back'), side: k('right') - k('left'), run: !!k('run'), jump: tap('jump'), up: k('jump'), down: k('throttleDown') }, cam.yaw, cam.pitch);
  P.ph += stride(speed, dt);
  P.pose = round.eva ? POSE.JUMP : !P.ground ? POSE.JUMP : speed > 6 ? POSE.RUN : speed > .4 ? POSE.WALK : POSE.IDLE;
  if (round.tethered && S.t - (stepRoundMode.tw || -9) > 4) { stepRoundMode.tw = S.t; toast('Too far: the tether pulls you back to the ship', 2.5, 'bad'); }
  if (round.eva && tap('tether')) { round.tether = !round.tether; toast(round.tether ? 'Tether attached' : 'Tether released: gravity and the air are yours. Slow down before the atmosphere', 3.5, round.tether ? '' : 'bad'); }
  if (!round.eva && tap('callShip') && round.ship && !round.ship.wrecked) callShip();
  if (round.burned) { round.burned = false; toast('You burned up on reentry', 3.5, 'bad'); knockedOut(); return; }
  if (round.impact > 0) {                                                            // touched down after a fall
    const hard = round.moon ? 9 : 14, v = round.impact; round.impact = 0;
    if (v > hard) { P.hp = Math.max(0, P.hp - (v - hard) * 7); P.hurtT = 0; S.hurtFlash = 1; S.shake = Math.max(S.shake, .6); toast('Hard landing: ' + v.toFixed(0) + ' m/s', 2.5, 'bad'); if (P.hp <= 0) { knockedOut(); return; } }
    else toast('Touchdown on ' + (round.moon ? 'Luna' : 'Skyhaven') + '. ' + keyOf('callShip') + ' calls your starship', 3.5, 'good');
  }
  if (!round.eva && !round.moon && Math.hypot(P.x, P.z) < 3000) { leaveRound(); P.ground = false; toast('Back on the island', 2.5, 'good'); return; }      // down on the island: ordinary walking again
  const was = suit.o2;
  if (stepSuit(dt, round.moon || round.eva)) {                                                   // no air and no oxygen left
    P.hp = Math.max(0, P.hp - dt * 14); P.hurtT = 0; S.hurtFlash = .6;
    if (P.hp <= 0) { toast('You ran out of oxygen', 3, 'bad'); knockedOut(); }
  } else if (round.moon && !suit.inf) {
    if (was > 25 && suit.o2 <= 25) toast('Oxygen low: back to the ship', 3, 'bad');
    if (was > 10 && suit.o2 <= 10) toast('Oxygen critical!', 3, 'bad');
  }
}
function stepFoot(dt) {
  const fwd = k('forward') - k('back'), side = k('right') - k('left');
  const run = !!k('run');
  const swim = S.mode === 'swim';
  const sp = (swim ? (run ? 4 : 2.6) : P.chute ? 5 : run ? 8.5 : 4.2) * (busy() ? .25 : 1);
  const cy = cam.yaw, fx = Math.sin(cy), fz = Math.cos(cy), rx = -fz, rz = fx;
  let mx = fx * fwd + rx * side, mz = fz * fwd + rz * side;
  const ml = Math.hypot(mx, mz); if (ml > 0) { mx /= ml; mz /= ml; }
  const acc = P.ground || swim ? 14 : P.chute ? 2 : 3;
  P.vx += (mx * sp - P.vx) * damp(acc, dt); P.vz += (mz * sp - P.vz) * damp(acc, dt);
  if (ml > 0) P.yaw += wrapA(Math.atan2(mx, mz) - P.yaw) * damp(12, dt);
  if (P.aim > 0) P.yaw += wrapA(cy - P.yaw) * damp(20, dt);
  if (busy()) {                    // fighting: you keep your own facing; only a gentle assist toward someone right in front of you
    let want = null, bd = 2.4;
    civsNear(P.x, P.z, 2.4, v => { const d = Math.hypot(v.x - P.x, v.z - P.z), a = Math.atan2(v.x - P.x, v.z - P.z); if (d < bd && Math.abs(wrapA(a - P.yaw)) < .6) { bd = d; want = a; } });
    if (want !== null) P.yaw += wrapA(want - P.yaw) * damp(8, dt);
  }
  // carried by a boat deck
  if (P.deck) {
    const b = P.deck, dy = b.yaw - P.deck.pyaw;
    const ox = P.x - P.deck.ppx, oz = P.z - P.deck.ppz, c = Math.cos(dy), s = Math.sin(dy);
    P.x = b.x + ox * c + oz * s; P.z = b.z - ox * s + oz * c; P.yaw += dy;
  }
  // horizontal moves, one axis at a time, stepping up small ledges
  const tryMove = (dx, dz) => {
    const nx = P.x + dx, nz = P.z + dz;
    if (!blocked(nx, P.y, nz)) { P.x = nx; P.z = nz; return true; }
    if (P.ground && !blocked(nx, P.y + .65, nz)) { P.x = nx; P.z = nz; P.y += .65; return true; }
    return false;
  };
  if (!tryMove(P.vx * dt, 0)) P.vx = 0;
  if (!tryMove(0, P.vz * dt)) P.vz = 0;
  bumpPeople(); bumpVehicles();
  const wl = water(P.x, P.z);
  if (swim) {
    P.y += (wl - 1.15 - P.y) * damp(6, dt); P.vy = 0;
    P.ph += dt * (ml ? 4 : 1.5); P.pose = POSE.SWIM;
    const g = groundAt(P.x, P.z, P.y + 1);
    if (g > wl - 1.25) { S.mode = 'foot'; P.y = Math.max(P.y, g); }
    if (tap('jump')) {           // climb out onto a pier or a deck
      for (const r of [1, 1.8]) {
        const x = P.x + Math.sin(P.yaw) * r, z = P.z + Math.cos(P.yaw) * r;
        const gp = groundAt(x, z, wl + 2.5), dk = deckAt(x, z, wl + 3);
        const top = Math.max(gp, dk ? dk.h : -1e9);
        if (top > wl - .2 && top < wl + 3.5 && !blocked(x, top, z)) { P.x = x; P.z = z; P.y = top; S.mode = 'foot'; P.vy = 0; break; }
      }
    }
    return;
  }
  // vertical
  if (P.ground && tap('jump')) { P.vy = 9.6; P.ground = false; P.deck = null; }
  P.vy -= 24 * dt;
  if (!P.ground && P.vy < -14 && P.y - groundAt(P.x, P.z, P.y) > 25) P.chute = true;
  if (P.chute) P.vy = Math.max(P.vy, -5.5);
  const ny = P.y + P.vy * dt;
  const g = Math.max(groundAt(P.x, P.z, P.y + .4), supportBelow(P.x, P.z, P.y + .4, R * .8));
  const dk = deckAt(P.x, P.z, P.y + .4);
  const floor = dk && dk.h > g ? dk.h : g;
  if (P.vy > 0 && blocked(P.x, ny + .1, P.z)) P.vy = 0;
  if (ny <= floor && P.vy <= 0) {
    if (!P.ground && P.vy < -18) { S.shake = .5; toast('Ouch!', 1); }
    P.y = floor; P.vy = 0; P.ground = true; P.chute = false;
    if (dk && dk.h >= g) { P.deck = dk.v; } else P.deck = null;
  } else { P.y = ny; P.ground = ny - floor < .05; if (!P.ground) P.deck = null; }
  if (P.deck) { P.deck.ppx = P.deck.x; P.deck.ppz = P.deck.z; P.deck.pyaw = P.deck.yaw; }
  // into the sea
  if (P.y < wl - 1 && floor < wl - 1.3) { S.mode = 'swim'; P.chute = false; P.deck = null; if (P.vy < -8) splash(P.x, P.z, 20, 4); }
  const speed = Math.hypot(P.vx, P.vz);
  if (!swim) pushTrunks(P, .35);
  P.ph += stride(speed, dt);
  P.pose = P.chute ? POSE.HANG : !P.ground ? POSE.JUMP : speed > 6 ? POSE.RUN : speed > .4 ? POSE.WALK : P.aim > 0 ? POSE.IDLE : POSE.IDLE;
}
// people and vehicles are solid: you shoulder past people and stop against cars (a moving one knocks you over)
function bumpPeople() {
  civsNear(P.x, P.z, 1, v => {
    const dx = v.x - P.x, dz = v.z - P.z, d = Math.hypot(dx, dz), m = .62 - d;
    if (m <= 0 || Math.abs(v.y - P.y) > 1.2 || d < 1e-4) return;
    v.x += dx / d * m * .7; v.z += dz / d * m * .7; P.x -= dx / d * m * .3; P.z -= dz / d * m * .3;
  });
}
function bumpVehicles() {
  for (const v of S.vehicles) {
    if (v.gone || v.kind === 'boat' || v === P.deck || Math.abs(v.x - P.x) > 16 || Math.abs(v.z - P.z) > 16) continue;
    const top = v.kind === 'plane' ? 2.4 : (v.st.wr || .35) + v.st.h + (v.st.cabH || 0) + .2;
    if (P.y > v.y + top - .3 || P.y < v.y - 1.6) continue;
    const hw = v.kind === 'car' ? v.st.w / 2 : .8, hl = v.kind === 'car' ? v.st.l / 2 : v.sp.len / 2;
    localOf(v, P.x, P.z, _lo);
    const px = hw + R - Math.abs(_lo[0]), pz = hl + R - Math.abs(_lo[1]);
    if (px <= 0 || pz <= 0) continue;
    if (v.speed > 4) {                              // run over: knocked flying, not walked through
      P.vx = v.vx * 1.05 + (Math.random() - .5) * 3; P.vz = v.vz * 1.05 + (Math.random() - .5) * 3; P.vy = 4 + v.speed * .15; P.ground = false;
      S.shake = Math.max(S.shake, .5); toast('Hit by a ' + (v.kind === 'car' ? v.style : 'plane') + '!', 1.5, 'bad');
    }
    let l = _lo[0], f = _lo[1];
    if (px < pz) l += Math.sign(l || 1) * px; else f += Math.sign(f || 1) * pz;
    const sn = Math.sin(v.yaw), cs = Math.cos(v.yaw);
    P.x = v.x + l * cs + f * sn; P.z = v.z - l * sn + f * cs;
  }
}
// your vehicle against the rest of the traffic: they push apart, trade momentum, and a hard hit costs both
const MASS = { bus: 4, truck: 3, moto: .3 };
function bumpTraffic(me) {
  if (me.kind !== 'car') return;
  for (const o of S.vehicles) {
    if (o === me || o.gone || o.kind !== 'car' || Math.abs(o.x - me.x) > 16 || Math.abs(o.z - me.z) > 16) continue;
    bumpPair(me, o);
  }
}
// every car in traffic is solid to every other one near you, not only yours: two cars meeting at a junction push apart instead of driving through each other
const _near = [];
function separateTraffic() {
  const cx = (S.vehicle || P).x, cz = (S.vehicle || P).z; _near.length = 0;
  for (const c of S.vehicles) if (c.kind === 'car' && !c.gone && c !== S.vehicle && Math.abs(c.x - cx) < 110 && Math.abs(c.z - cz) < 110) _near.push(c);
  for (let i = 0; i < _near.length; i++) for (let j = i + 1; j < _near.length; j++) {
    const a = _near[i], b = _near[j];
    if (Math.abs(a.x - b.x) > 9 || Math.abs(a.z - b.z) > 9 || Math.abs(a.y - b.y) > 2.5) continue;
    bumpPair(a, b);
  }
}
// boats and ships are solid to each other: each hull is a capsule along its length (a speedboat, a ferry and a 110 m freighter all use the same test)
const _nb = [];
function separateBoats() {
  const cx = (S.vehicle || P).x, cz = (S.vehicle || P).z; _nb.length = 0;
  for (const b of S.vehicles) if (b.kind === 'boat' && !b.gone && Math.abs(b.x - cx) < 500 && Math.abs(b.z - cz) < 500) _nb.push(b);
  for (let i = 0; i < _nb.length; i++) for (let j = i + 1; j < _nb.length; j++) {
    const a = _nb[i], b = _nb[j], ra = a.bt.w / 2 + .3, rb = b.bt.w / 2 + .3, la = a.bt.l * .4, lb = b.bt.l * .4;
    if (Math.abs(a.x - b.x) > la + lb + 20 || Math.abs(a.z - b.z) > la + lb + 20) continue;
    // closest points between the two centre lines
    const ax = Math.sin(a.yaw), az = Math.cos(a.yaw), bx = Math.sin(b.yaw), bz = Math.cos(b.yaw);
    const p0x = a.x - ax * la, p0z = a.z - az * la, q0x = b.x - bx * lb, q0z = b.z - bz * lb, d1x = ax * 2 * la, d1z = az * 2 * la, d2x = bx * 2 * lb, d2z = bz * 2 * lb;
    const rx = p0x - q0x, rz = p0z - q0z, A = d1x * d1x + d1z * d1z, E = d2x * d2x + d2z * d2z, F = d2x * rx + d2z * rz, B = d1x * d2x + d1z * d2z, C = d1x * rx + d1z * rz, den = A * E - B * B;
    let s = den > 1e-6 ? clamp((B * F - C * E) / den, 0, 1) : 0, t = (B * s + F) / (E || 1);
    if (t < 0) { t = 0; s = clamp(-C / (A || 1), 0, 1); } else if (t > 1) { t = 1; s = clamp((B - C) / (A || 1), 0, 1); }
    const px = p0x + d1x * s, pz = p0z + d1z * s, qx = q0x + d2x * t, qz = q0z + d2z * t;
    let nx = qx - px, nz = qz - pz, d = Math.hypot(nx, nz); const need = ra + rb;
    if (d >= need) continue;
    if (d < 1e-3) { nx = b.x - a.x; nz = b.z - a.z; d = Math.hypot(nx, nz) || 1; }
    nx /= d; nz /= d; const pen = need - d, ma = a.bt.l * a.bt.w, mb = b.bt.l * b.bt.w, wa = mb / (ma + mb), wb = ma / (ma + mb);
    a.x -= nx * pen * wa; a.z -= nz * pen * wa; b.x += nx * pen * wb; b.z += nz * pen * wb;
    const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
    if (vn < 0) { const j2 = -1.2 * vn; a.vx -= nx * j2 * wa; a.vz -= nz * j2 * wa; b.vx += nx * j2 * wb; b.vz += nz * j2 * wb; a.v *= .9; b.v *= .9; if (-vn > 6) { a.hurt(-vn * .8 * wa, 'collision'); b.hurt(-vn * .8 * wb, 'collision'); S.shake = Math.max(S.shake, -vn / 40); } }
  }
}
function bumpPair(me, o) {
  const mm = MASS[me.st.body] || 1;
  {
    const fx = Math.sin(o.yaw), fz = Math.cos(o.yaw), h = o.st.l * .36;
    for (let k = -1; k <= 1; k++) {
      const qx = o.x + fx * h * k, qz = o.z + fz * h * k;
      localOf(me, qx, qz, _lo);
      const r = o.st.w / 2, px = me.st.w / 2 + r - Math.abs(_lo[0]), pz = me.st.l / 2 + r - Math.abs(_lo[1]);
      if (px <= 0 || pz <= 0) continue;
      // contact normal in world space, from me toward the other car
      const sn = Math.sin(me.yaw), cs = Math.cos(me.yaw);
      let nl = 0, nf = 0, pen;
      if (px < pz) { nl = Math.sign(_lo[0] || 1); pen = px; } else { nf = Math.sign(_lo[1] || 1); pen = pz; }
      const nx = nl * cs + nf * sn, nz = -nl * sn + nf * cs, om = MASS[o.st.body] || 1, wm = om / (mm + om), wo = mm / (mm + om);
      me.x -= nx * pen * wm; me.z -= nz * pen * wm; o.x += nx * pen * wo; o.z += nz * pen * wo;
      const vn = (o.vx - me.vx) * nx + (o.vz - me.vz) * nz;
      if (vn < 0) {
        const j = -1.3 * vn;
        me.vx -= nx * j * wm; me.vz -= nz * j * wm; o.vx += nx * j * wo; o.vz += nz * j * wo;
        if (-vn > 7) {
          me.hurt(-vn * 1.2 * wm, 'collision ' + (-vn).toFixed(0) + ' m/s'); o.hurt(-vn * 1.2 * wo, 'collision');
          if (o.ai && !o.ai.parked) o.ai.ignore = 0, o.ai.scared = 6;
          S.shake = Math.max(S.shake, -vn / 30); if (S.sound) S.sound.crunch(-vn);
          if (me.st.body === 'moto' && S.onBikeCrash) S.onBikeCrash(me, -vn);
        }
      }
      break;
    }
  }
}
function stepInside(dt) {
  const fwd = k('forward') - k('back'), side = k('right') - k('left');
  const run = !!k('run');
  const cy = cam.yaw, fx = Math.sin(cy), fz = Math.cos(cy);
  let mx = fx * fwd - fz * side, mz = fz * fwd + fx * side;
  const ml = Math.hypot(mx, mz); if (ml > 0) { mx /= ml; mz /= ml; }
  const sp = run ? 5 : 2.6;
  P.vx += (mx * sp - P.vx) * damp(14, dt); P.vz += (mz * sp - P.vz) * damp(14, dt);
  collideRoom(P.x + P.vx * dt, P.z + P.vz * dt, .32, _lo); P.x = _lo[0]; P.z = _lo[1];
  for (const p of room.people) {                                       // people in the room are solid: you walk round them, not through them
    if (p.act === 'down') continue;
    const dx = P.x - p.x, dz = P.z - p.z, d = Math.hypot(dx, dz);
    if (d < .62 && d > .001) { const push = .62 - d; P.x += dx / d * push; P.z += dz / d * push; }
  }
  collideRoom(P.x, P.z, .32, _lo); P.x = _lo[0]; P.z = _lo[1];
  if (ml > 0) P.yaw += wrapA(Math.atan2(mx, mz) - P.yaw) * damp(12, dt);
  const speed = Math.hypot(P.vx, P.vz); P.ph += stride(speed, dt);
  P.pose = speed > 4 ? POSE.RUN : speed > .3 ? POSE.WALK : POSE.IDLE;
  stepRoom(dt, P.x, P.z);
}

// ───────────────────────── firing ─────────────────────────
function fireFromPlayer() {
  if (P.fireCD > 0) return;
  // aim through the crosshair: the first thing the centre of the screen hits
  const d = cam.dir, t = raycast(cam.x, cam.y, cam.z, d[0], d[1], d[2], 600, 1);
  const tx = cam.x + d[0] * t, ty = cam.y + d[1] * t, tz = cam.z + d[2] * t;
  const sx = P.x - Math.cos(P.yaw) * .35, sy = P.y + 1.55, sz = P.z + Math.sin(P.yaw) * .35;
  let dx = tx - sx, dy = ty - sy, dz = tz - sz; const l = Math.hypot(dx, dy, dz) || 1;
  fireRocket(sx + dx / l * .8, sy + dy / l * .8, sz + dz / l * .8, dx / l, dy / l, dz / l, null);
  P.fireCD = .7; P.aim = 1.2;
  alarm(P.x, P.z, 40);
}
let wing = 1;
function fireFromPlane(v) {
  if (P.fireCD > 0) return;
  qRot(v.q, 0, 0, 1, _f3); qRot(v.q, wing * v.sp.span * .3, .9, 1, _p3); wing = -wing;
  fireRocket(v.x + _p3[0], v.y + _p3[1], v.z + _p3[2], _f3[0], _f3[1], _f3[2], v, 140 + v.airspeed);
  P.fireCD = .25;
}
const _f3 = [0, 0, 0], _p3 = [0, 0, 0];

// ───────────────────────── camera ─────────────────────────
const cam = { yaw: P.yaw, pitch: -.12, x: P.x, y: P.y + 3, z: P.z - 6, dir: [0, 0, 1], up: [0, 1, 0], free: 0, fov: 70, cockpit: false, tx: 0, ty: 0, tz: 0 };
function updateCamera(dt) {
  const sens = .0023 * settings.sens;
  if (mdx || mdy) { cam.yaw -= mdx * sens; cam.pitch = clamp(cam.pitch - mdy * sens, -1.45, 1.3); cam.free = 2; lastMouse = S.t; }
  mdx = mdy = 0;
  cam.free -= dt;
  if (round.on && S.mode === 'foot') { roundCamera(cam, P, dt); return; }
  let tx, ty, tz, dist, upx = 0, upy = 1, upz = 0;
  const v = S.vehicle;
  if (S.mode === 'plane' && v) {
    qRot(v.q, 0, 0, 1, _f3); const f = _f3; const u = qRot(v.q, 0, 1, 0, _u3);
    if (tap('view')) cam.cockpit = !cam.cockpit;
    if (v.sp.starship) {                                                  // the starship's camera rides on the ship's own frame: behind and above, rolling with it
      const sp = v.airspeed, boost = clamp(sp / 4000, 0, 1) * 18 + (v.pulseT || 0) * 14;
      cam.fov = lerp(cam.fov, cam.cockpit ? 85 : 66 + boost, damp(3, dt));
      const nr = clamp(nearestAlt(v.x, v.y, v.z) * .00008, .3, 40), back = cam.cockpit ? -1.2 : Math.max(15 + (v.pulseT || 0) * 6, nr * 2 + 12), up = cam.cockpit ? .75 : 3.6;
      // the mouse looks around the ship (cam.yaw and cam.pitch are offsets from straight behind) and eases back to the chase view when you stop
      if (cam.free <= 0) { cam.yaw += wrapA(0 - cam.yaw) * damp(2.5, dt); cam.pitch += (0 - cam.pitch) * damp(2.5, dt); }
      cam.yaw = wrapA(cam.yaw); const yo = cam.yaw, po = cam.pitch;
      const Lf = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];          // the ship's left
      const rot = (a, n, th) => { const c = Math.cos(th), s = Math.sin(th), d = (n[0] * a[0] + n[1] * a[1] + n[2] * a[2]) * (1 - c), cx2 = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]]; return [a[0] * c + cx2[0] * s + n[0] * d, a[1] * c + cx2[1] * s + n[1] * d, a[2] * c + cx2[2] * s + n[2] * d]; };
      const L1 = rot(Lf, u, yo);
      if (cam.cockpit) {
        const d2 = rot(rot(f, u, yo), L1, -po);
        cam.x = v.x + f[0] * .6 + u[0] * .75; cam.y = v.y + f[1] * .6 + u[1] * .75; cam.z = v.z + f[2] * .6 + u[2] * .75;
        cam.dir[0] = d2[0]; cam.dir[1] = d2[1]; cam.dir[2] = d2[2]; cam.up[0] = u[0]; cam.up[1] = u[1]; cam.up[2] = u[2];
        return;
      }
      const b0 = [-f[0] * back + u[0] * up, -f[1] * back + u[1] * up, -f[2] * back + u[2] * up], b1 = rot(rot(b0, u, yo), L1, -po);
      let ex2 = v.x + b1[0], ey2 = v.y + b1[1], ez2 = v.z + b1[2];
      if (Math.hypot(ex2, ez2) > 3500 || bodyAt(ex2, ey2, ez2)) {
        const alt = pointAlt(ex2, ey2, ez2), gnd = planetWorld.groundRs(ex2, ey2, ez2);
        if (alt < gnd + .8) { const cc = centreFor(ex2, ey2, ez2), l = Math.hypot(ex2 - cc[0], ey2 - cc[1], ez2 - cc[2]), kk = (gnd + .8 - alt) / l; ex2 += (ex2 - cc[0]) * kk; ey2 += (ey2 - cc[1]) * kk; ez2 += (ez2 - cc[2]) * kk; }
      } else ey2 = Math.max(ey2, groundAt(ex2, ez2, ey2) + .8);
      cam.x = ex2; cam.y = ey2; cam.z = ez2;
      const lf = clamp((Math.abs(yo) + Math.abs(po)) * 6, 0, 1), ahead = 40 * (1 - lf);                // looking round: at the ship; otherwise just ahead of it
      const lx = v.x + f[0] * ahead - ex2, ly = v.y + f[1] * ahead - ey2, lz = v.z + f[2] * ahead - ez2, ll = Math.hypot(lx, ly, lz) || 1;
      cam.dir[0] = lx / ll; cam.dir[1] = ly / ll; cam.dir[2] = lz / ll; cam.up[0] = u[0]; cam.up[1] = u[1]; cam.up[2] = u[2];
      return;
    }
    if (cam.cockpit) {
      cam.x = v.x + u[0] * 1.3 + f[0] * .6; cam.y = v.y + u[1] * 1.3 + f[1] * .6; cam.z = v.z + u[2] * 1.3 + f[2] * .6;
      const ly = cam.free > 0 ? cam.yaw - v.yaw : 0;
      const q2 = qMul(_cq, v.q, qYPR(_cq2, ly, cam.free > 0 ? cam.pitch : 0, 0));
      qRot(q2, 0, 0, 1, cam.dir); qRot(v.q, 0, 1, 0, cam.up);
      cam.fov = 75; return;
    }
    if (cam.free <= 0) { cam.yaw += wrapA(v.yaw - cam.yaw) * damp(3, dt); cam.pitch += (v.pitch * .6 - .12 - cam.pitch) * damp(3, dt); }
    dist = v.sp.len + 11;
    tx = v.x; ty = v.y + 1.5; tz = v.z;
    const bank = clamp(v.roll, -1.2, 1.2) * .45;
    upx = Math.cos(cam.yaw) * Math.sin(bank); upy = Math.cos(bank); upz = -Math.sin(cam.yaw) * Math.sin(bank);
    cam.fov = lerp(cam.fov, 68 + clamp(v.airspeed / 8, 0, 14), damp(2, dt));
  } else if ((S.mode === 'car' || S.mode === 'boat') && v) {
    const sp = v.speed;
    if (cam.free <= 0 && sp > 1.5) { const hv = Math.atan2(v.vx, v.vz); const fwd = (v.vx * Math.sin(v.yaw) + v.vz * Math.cos(v.yaw)) > -1 ? v.yaw : hv; cam.yaw += wrapA(fwd - cam.yaw) * damp(sp > 8 ? 5.5 : 3.5, dt); cam.pitch += (-.2 - cam.pitch) * damp(2, dt); }
    const L = v.kind === 'car' ? v.st.l : v.bt.l;
    dist = L * 1.1 + 3.6 + sp * .02; tx = v.x; ty = v.y + (v.kind === 'car' ? 1.6 : v.bt.h + 1.5); tz = v.z;
    cam.fov = lerp(cam.fov, 70 + clamp(sp / 4, 0, 12), damp(2, dt));
  } else if (S.mode === 'inside') {
    dist = 2.9; tx = P.x; ty = P.y + 1.55; tz = P.z; cam.fov = 72;
  } else {
    dist = S.mode === 'swim' ? 4 : 4.6; tx = P.x; ty = P.y + 1.6; tz = P.z; cam.fov = lerp(cam.fov, 70, damp(3, dt));
  }
  // orbit: back from the target, a little over the right shoulder on foot
  const cp = Math.cos(cam.pitch), dx = Math.sin(cam.yaw) * cp, dy = Math.sin(cam.pitch), dz = Math.cos(cam.yaw) * cp;
  const shoulder = S.mode === 'foot' || S.mode === 'swim' ? .55 : 0;
  const ox = -Math.cos(cam.yaw) * shoulder, oz = Math.sin(cam.yaw) * shoulder;
  let ex = tx + ox - dx * dist, ey = ty - dy * dist, ez = tz + oz - dz * dist;
  if (S.mode === 'inside') {
    // pull in along the line to the camera only as far as the room allows, and lift it when it ends up close so the player does not fill the view
    const minx = -room.W / 2 + .3, maxx = room.W / 2 - .3, minz = -room.D / 2 + .3, maxz = room.D / 2 - .3, vx = ex - tx, vz = ez - tz;
    let f = 1;
    if (vx > 0 && ex > maxx) f = Math.min(f, (maxx - tx) / vx); else if (vx < 0 && ex < minx) f = Math.min(f, (minx - tx) / vx);
    if (vz > 0 && ez > maxz) f = Math.min(f, (maxz - tz) / vz); else if (vz < 0 && ez < minz) f = Math.min(f, (minz - tz) / vz);
    f = Math.max(0, f); const got = f * dist;
    ex = tx + vx * f; ez = tz + vz * f; ey = ty + (ey - ty) * f + Math.max(0, 2.2 - got) * .75;
    ex = clamp(ex, minx, maxx); ez = clamp(ez, minz, maxz); ey = clamp(ey, .4, room.H - .3);
  } else {
    // keep the camera out of walls and the ground
    const vx = ex - tx, vy = ey - ty, vz = ez - tz, vl = Math.hypot(vx, vy, vz);
    const t = raycast(tx, ty, tz, vx / vl, vy / vl, vz / vl, vl, .35, false);
    if (t < vl) {                                                      // something behind: come in, but never right onto the player's shoulder; rise instead
      const got = Math.max(1.5, t - .35), s = got / vl; ex = tx + vx * s; ey = ty + vy * s + Math.max(0, 2.6 - got) * .5; ez = tz + vz * s;
    }
    if (Math.hypot(ex, ez) < 3500) ey = Math.max(ey, groundAt(ex, ez, ey) + .35, water(ex, ez) + .3);
    else {                                                              // out over the round planet: never below its surface, measured along the local up
      const alt = pointAlt(ex, ey, ez), gnd = planetWorld.groundRs(ex, ey, ez);
      if (alt < gnd + .5) { const l = Math.hypot(ex - CENTRE[0], ey - CENTRE[1], ez - CENTRE[2]), k = (gnd + .5 - alt) / l; ex += (ex - CENTRE[0]) * k; ey += (ey - CENTRE[1]) * k; ez += (ez - CENTRE[2]) * k; }
    }
  }
  // shake
  if (S.shake > 0) { const s = S.shake * .35; ex += rr(-s, s); ey += rr(-s, s); ez += rr(-s, s); S.shake = Math.max(0, S.shake - dt * 1.8); }
  cam.x = ex; cam.y = ey; cam.z = ez;
  const lx = tx + ox + dx * 30 - ex, ly = ty + dy * 30 - ey, lz = tz + oz + dz * 30 - ez, ll = Math.hypot(lx, ly, lz);
  cam.dir[0] = lx / ll; cam.dir[1] = ly / ll; cam.dir[2] = lz / ll;
  cam.up[0] = upx; cam.up[1] = upy; cam.up[2] = upz;
  if (S.mode !== 'inside' && Math.hypot(ex, ez) > 3500) {                // the horizon is level to the local up, which leans away from +y out on the planet
    let Lx = ex - CENTRE[0], Ly = ey - CENTRE[1], Lz = ez - CENTRE[2]; const Ll = Math.hypot(Lx, Ly, Lz); Lx /= Ll; Ly /= Ll; Lz /= Ll;
    const fx = cam.dir[0], fy = cam.dir[1], fz = cam.dir[2];
    let rx = fy * Lz - fz * Ly, ry = fz * Lx - fx * Lz, rz = fx * Ly - fy * Lx; const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
    const b = S.mode === 'plane' && S.vehicle ? clamp(S.vehicle.roll, -1.2, 1.2) * .45 : 0, cb = Math.cos(b), sb = Math.sin(b);
    cam.up[0] = Lx * cb - rx * sb; cam.up[1] = Ly * cb - ry * sb; cam.up[2] = Lz * cb - rz * sb;
  }
}

// ───────────────────────── matrices ─────────────────────────
const U = new Float32Array(UBO_FLOATS), _proj = new Float32Array(16), _u3 = [0, 0, 0], _cq = [0, 0, 0, 1], _cq2 = [0, 0, 0, 1];
const SUN = (() => { const v = [.42, .62, -.66], l = Math.hypot(...v); return v.map(x => x / l); })();
function fillUniforms(aspect, indoor) {
  const f = cam.dir, upv = cam.up;
  // right = f × up, true up = right × f
  let rx = f[1] * upv[2] - f[2] * upv[1], ry = f[2] * upv[0] - f[0] * upv[2], rz = f[0] * upv[1] - f[1] * upv[0];
  const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
  const ux = ry * f[2] - rz * f[1], uy = rz * f[0] - rx * f[2], uz = rx * f[1] - ry * f[0];
  const ex = cam.x, ey = cam.y, ez = cam.z;
  // view (column-major): rows are right, up, -forward
  const v = [rx, ux, -f[0], 0, ry, uy, -f[1], 0, rz, uz, -f[2], 0, -(rx * ex + ry * ey + rz * ez), -(ux * ex + uy * ey + uz * ez), (f[0] * ex + f[1] * ey + f[2] * ez), 1];
  const fy = 1 / Math.tan(cam.fov * Math.PI / 360), fxp = fy / aspect;
  // the planet is 150 km across: from high up the near plane has to move out (depth precision depends on it), and the far plane reaches the moon's neighbourhood
  const altE = nearestAlt(ex, ey, ez);
  const near = indoor ? .08 : round.on ? .4 : clamp(altE * .00008, .3, 40), far = 2.5e6;
  const p = _proj; p.fill(0);
  p[0] = fxp; p[5] = fy; p[11] = -1;
  if (gfx.reversedZ) { p[10] = 0; p[14] = near; } else { p[10] = (far + near) / (near - far); p[14] = 2 * far * near / (near - far); }
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0; for (let k2 = 0; k2 < 4; k2++) s += p[k2 * 4 + r] * v[c * 4 + k2];
    U[c * 4 + r] = s;
  }
  U[16] = ex; U[17] = ey; U[18] = ez; U[19] = S.t;
  U[20] = env.sun[0]; U[21] = env.sun[1]; U[22] = env.sun[2]; U[23] = indoor ? 1 : 0;
  U[24] = env.fogCol[0]; U[25] = env.fogCol[1]; U[26] = env.fogCol[2]; U[27] = env.fogK;
  U[27] = env.fogK * Math.exp(-Math.max(altE, 0) / 2200);                          // the haze thins out with height
  U[50] = Math.hypot(ex, ez) > 14000 ? 1 : 0;                                        // far from the island the sea is laid out round the camera on the sphere
  U[28] = gfx.reversedZ ? 1 : 0; U[29] = env.night; U[30] = env.cloud; U[31] = S.wet;
  U[44] = env.sunCol[0]; U[45] = env.sunCol[1]; U[46] = env.sunCol[2]; U[47] = env.flash * (1 - env.night * .3); U[48] = env.rough; U[49] = env.storm;
  const ty = Math.tan(cam.fov * Math.PI / 360), tx = ty * aspect;
  U[32] = rx * tx; U[33] = ry * tx; U[34] = rz * tx; U[36] = ux * ty; U[37] = uy * ty; U[38] = uz * ty; U[40] = f[0]; U[41] = f[1]; U[42] = f[2];
}

// ───────────────────────── drawing the player ─────────────────────────
const F = new Frame(), _q = [0, 0, 0, 1];
const _pq = [0, 0, 0, 1];
let _sl = null;
const suitLook = () => _sl || (_sl = Object.assign(Object.create(P.look), { shirt: [.93, .93, .96], pants: [.86, .87, .92], slv: true, long: false, top: 0, pack: false, belt: true, cap: false, specs: false, hs: 0, suit: true }));       // the space suit: white, with a helmet and a pack (life.js)
function drawPlayer(buf, sh) {
  if (S.vehicle) return;
  const d = Math.hypot(P.x - cam.x, P.y - cam.y, P.z - cam.z);
  if (d < .5) return;
  const armed = S.mode === 'foot' && P.downT <= 0 && (GUNS[P.weapon] || P.weapon === 'bat' || P.weapon === 'launcher');
  P.look.hold = armed ? P.weapon : null; P.look.aim = P.aim;                    // drawPerson poses the arms around the weapon and builds it in the hand
  if (P.downT > 0) drawGetUp(buf, sh, P.look, P.x, P.y, P.z, P.yaw, P.downT < 1.8 ? 1 - P.downT / 1.8 : 0, d);       // down, then the keyed get-up over the last 1.8 s
  else if (round.on) drawPerson(buf, sh, P.x, P.y, P.z, P.yaw, P.pose, P.ph, suit.worn ? suitLook() : P.look, d, playerQuat(P, _pq));
  else if (!drawFighter(buf, sh, P, P.look)) drawPerson(buf, sh, P.x, P.y, P.z, P.yaw, P.pose, P.ph, P.look, d);
  if (P.chute) {
    qYaw(_q, P.yaw); F.set(P.x, P.y, P.z, _q);
    part(buf, F, 0, 6.3, 0, 6, 1.6, 3, M.SOLID, .95, .45, .15, null, 0, SH.ELL);
    for (const s of [-1, 1]) part(buf, F, s * 1.3, 4, 0, .03, 4.2, .03, M.SOLID, .2, .2, .2);
  }
}

// ───────────────────────── HUD ─────────────────────────
const hud = { where: $('where'), perf: $('perf'), prompt: $('prompt'), toast: $('toast'), gauge: $('gauge'), cross: $('cross') };
const setText = (el, html) => { if (el._t !== html) { el._t = html; el.innerHTML = html; } };
const show = (el, on) => { if (el._on !== on) { el._on = on; el.classList.toggle('hidden', !on); } };
let showPerf = true;
function placeName() {
  if (S.mode === 'inside') return S.inside.name;
  if (round.on) return round.moon ? 'Luna' : 'Skyhaven';
  { const hv = S.vehicle || P; if (bodyAt(hv.x, hv.y, hv.z)) return 'Luna'; }
  const c = cityAt(P.x, P.z, 40);
  if (c) return c.name;
  if (Math.abs(P.x - w.airport.x) < 600 && Math.abs(P.z - w.airport.z) < 160) return 'Northfield Airport';
  if (Math.hypot(P.x - w.lighthouse.x, P.z - w.lighthouse.z) < 260) return 'Lighthouse Rock';
  if (groundAt(P.x, P.z, P.y) < -1) return P.x > 500 && P.x < 1100 && P.z > -600 && P.z < 1300 ? 'Calder Strait' : 'Open sea';
  return P.x > 900 ? 'Mesa Island' : 'Countryside';
}
const HINTS = {
  foot: () => `${keyOf('forward')}${keyOf('left')}${keyOf('back')}${keyOf('right')} move · ${keyOf('run')} run · ${keyOf('jump')} jump · ${P.weapon === 'fists' || P.weapon === 'bat' ? `Click ${P.weapon === 'bat' ? 'swing' : 'punch'} · ${keyOf('kick')}/right-click kick` : GUNS[P.weapon] ? `Click fire · ${ammoOf(P.weapon)} rounds` : 'Click fire'} · ${keyOf('fists')}-${keyOf('smg')} weapons · ${keyOf('interact')} door/talk · ${keyOf('vehicle')} vehicle · ${keyOf('map')} map · ${keyOf('journal')} journal`,
  swim: () => `${keyOf('forward')}${keyOf('left')}${keyOf('back')}${keyOf('right')} swim · ${keyOf('jump')} climb out · ${keyOf('vehicle')} board a boat`,
  car: () => `${keyOf('forward')}/${keyOf('back')} drive · ${keyOf('left')}/${keyOf('right')} steer · ${keyOf('jump')} handbrake · ${keyOf('horn')} horn · ${keyOf('vehicle')} get out`,
  boat: () => `${keyOf('forward')}/${keyOf('back')} throttle · ${keyOf('left')}/${keyOf('right')} steer · ${keyOf('vehicle')} get out`,
  plane: () => `${keyOf('throttleUp')}/${keyOf('throttleDown')} throttle · ${keyOf('forward')}/${keyOf('back')} pitch · ${keyOf('left')}/${keyOf('right')} roll · ${keyOf('rudderLeft')}/${keyOf('rudderRight')} rudder · Click rockets · ${keyOf('view')} view · ${keyOf('vehicle')} exit`,
  inside: () => `Walk around · ${keyOf('interact')} at the door to leave`,
};
let promptFor = null;
// the planet at a glance: climb to 140 km at circular-orbit speed (nothing there has any air, so the plane just coasts round the world), and back again
const spd = m => (m >= 1000 ? (m / 1000).toFixed(m >= 10000 ? 1 : 2) + '<span class="u"> km/s</span>' : m.toFixed(0) + '<span class="u"> m/s</span>');
const dst = m => (Math.abs(m) >= 10000 ? (m / 1000).toFixed(Math.abs(m) >= 1e5 ? 0 : 1) + ' km' : m.toFixed(0) + ' m');
function starHud(v) {
  const moon = bodyAt(v.x, v.y, v.z), alt = v.alt, dm = Math.hypot(v.x - MOON.pos[0], v.y - MOON.pos[1], v.z - MOON.pos[2]) - MOON.R;
  const where = moon ? 'Luna' : alt > 90000 ? 'space' : alt > 25000 ? 'upper atmosphere' : 'Skyhaven';
  let h = `<div class="v">${spd(v.airspeed)}</div><div class="row">ALT ${dst(alt)} · ${where}</div>`;
  if (!moon && alt > 60000) h += `<div class="row">Luna ${dst(dm)}${v.pulse ? '' : ' · hold Space to pulse'}</div>`;
  h += `<div class="row">THR ${(v.throttle * 100).toFixed(0)}%${v.pulse ? ' · <b style="color:#7fd3ff">PULSE</b>' : ''} · ASSIST ${v.assist ? 'ON' : 'OFF'}</div>`;
  if (v.onGround) h += '<div class="row">' + (v.throttle < .03 ? 'landed: push the throttle to take off' : 'lifting off') + '</div>';
  else if (v.agl < 800 && v.throttle < .03) h += '<div class="row">landing…</div>';
  else if (v.agl < 6000 && v.throttle < .03 && v.airspeed < 30) h += '<div class="row">hovering: close the throttle below 800 m to land</div>';
  else if (v.airspeed > v.speedLimit * .98 && v.speedLimit < 20000) h += '<div class="row" style="color:#ffcf6b">slowing for the ground</div>';
  return h;
}
const smooth01 = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function planeOrbitJump(v) {
  const alt = pointAlt(v.x, v.y, v.z);
  if (alt < 20000) {
    const E = frameDir2(v), r = PLANET.R + 140000, vc = Math.sqrt(PLANET.mu / r), up = E.up, f = E.fwd;
    v.x += up[0] * (140000 - alt); v.y += up[1] * (140000 - alt); v.z += up[2] * (140000 - alt);
    v.vx = f[0] * vc; v.vy = f[1] * vc; v.vz = f[2] * vc; S.throttle = 0; toast('Orbit: 140 km, ' + (vc * 3.6 | 0) + ' km/h. ' + keyOf('orbit') + ' again to come home', 3);
  } else {
    const A = w.airport, h = surfacePoint(A.x - 420, A.z, A.y + 1.4);
    v.x = h[0]; v.y = h[1]; v.z = h[2]; v.vx = v.vy = v.vz = 0; v.yaw = Math.PI / 2; qYPR(v.q, v.yaw, 0, 0); S.throttle = 0; toast('Back on the runway', 2);
  }
}
function frameDir2(v) {                                                    // local up and the heading projected onto the local horizontal
  let ux = v.x - CENTRE[0], uy = v.y - CENTRE[1], uz = v.z - CENTRE[2]; const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
  let fx = Math.sin(v.yaw), fy = 0, fz = Math.cos(v.yaw); const d = fx * ux + fy * uy + fz * uz; fx -= ux * d; fy -= uy * d; fz -= uz * d; const fl = Math.hypot(fx, fy, fz) || 1;
  return { up: [ux, uy, uz], fwd: [fx / fl, fy / fl, fz / fl] };
}
// landing guide: shows the runway end you are lined up on, how far off the 3 degree glide slope and the centreline you are, and what to do next
function landingAid(v) {
  const A = w.airport, dxc = v.x - A.x, dzc = v.z - A.z;
  if (Math.hypot(dxc, dzc) > 7000 || v.wrecked || pointAlt(v.x, v.y, v.z) > 6000) return '';
  const east = Math.sin(v.yaw) > 0, endX = A.x + (east ? -1 : 1) * A.len / 2 + (east ? 40 : -40);          // the threshold we are heading toward, just inside the runway end
  const d = east ? endX - v.x : v.x - endX;                          // metres before the threshold (negative once past it)
  const agl = v.y - A.y, lat = v.z - A.z, slope = Math.max(0, d) * .0524, dev = agl - slope;
  const onGround = v.onGround && v.speed < 3;
  if (onGround) return '';
  const spd = v.airspeed * 3.6;
  let line = `<div class="row" style="color:#9df0a8">RWY ${east ? '09' : '27'} · ${d > 0 ? (d / 1000).toFixed(1) + ' km' : 'over the runway'}</div>`;
  if (d > 150) {
    const lab = Math.abs(dev) < 15 ? 'on glide slope' : dev > 0 ? Math.round(dev) + ' m high' : Math.round(-dev) + ' m low';
    const lat2 = Math.abs(lat) < 12 ? 'lined up' : (lat > 0 ? Math.round(lat) + ' m north' : Math.round(-lat) + ' m south');
    line += `<div class="row">${lab} · ${lat2}</div>`;
    if (d < 3000 && spd > 200) line += '<div class="row" style="color:#ffcf6b">Too fast: ease the throttle</div>';
    else if (spd < 110 && !v.onGround) line += '<div class="row" style="color:#ff8b7b">Too slow: add throttle</div>';
  } else if (agl < 25 && d > -900) {
    line += `<div class="row" style="color:#ffcf6b">${agl > 6 ? 'Throttle to idle, raise the nose gently' : 'Hold it off, let it settle, then brake'}</div>`;
  }
  return line;
}
function updateHud(stats) {
  const v = S.vehicle;
  { const rn = roadName(); setText(hud.where, placeName() + ` <span class="clk">${clockText(env.hour)} · ${LABEL[env.kind]}</span>` + (rn ? `<span class="rd">${rn}</span>` : '') + '<small>' + HINTS[S.mode]() + '</small>'); }
  // what can I do here?
  let pr = '';
  promptFor = null;
  if (S.mode === 'foot' || S.mode === 'swim') {
    const veh = nearestVehicle();
    if (veh) { pr = `<b>${keyOf('vehicle')}</b> ${veh.kind === 'car' ? (veh.st.body === 'moto' ? (veh.driver === 'ai' ? 'Take this bike' : 'Ride') : veh.st.body === 'bus' ? 'Drive the bus' : veh.ai && !veh.ai.parked ? 'Take this car' : 'Drive') : veh.kind === 'boat' ? (veh.type === 'ferry' ? 'Captain the ferry' : 'Take the boat') : 'Fly the ' + veh.sp.name}`; promptFor = veh; }
    if (S.mode === 'foot') {
      const b = doorNear(P.x, P.z, 2.6);
      const gv = giverNear(P.x, P.z);
      if (gv) pr = `<b>${keyOf('interact')}</b> Talk to ${gv.name}`;
      else if (b) { pr = (pr ? pr + ' &nbsp;·&nbsp; ' : '') + (closed(b) ? `<span style="color:#ff8b7b">${b.name}: ${b.condemned ? 'boarded up' : 'too damaged'}</span>` : shutNow(b) ? `<span style="color:#ff8b7b">${b.name}: ${shutNow(b)}</span>` : `<b>${keyOf('interact')}</b> Enter ${b.name}`); }
      S.door = b;
    }
    if (P.deck && P.deck.type === 'ferry') pr = (pr ? pr + ' · ' : '') + 'Riding the ferry';
  } else if (S.mode === 'inside') {
    if (Math.hypot(P.x - room.door.x, P.z - room.door.z) < 1.8) pr = `<b>${keyOf('interact')}</b> Leave`;
    else if (room.door2 && Math.hypot(P.x - room.door2.x, P.z - room.door2.z) < 2.2) pr = `<b>${keyOf('interact')}</b> Airside: out to the aircraft`;
    else if (questNpcNear()) pr = `<b>${keyOf('interact')}</b> Talk to ${questNpcNear().name}`;
    else if (nearShop()) pr = `<b>${keyOf('interact')}</b> ${STOCK[room.b.type] ? 'Buy something' : 'Browse weapons'}`;
  }
  setText(hud.prompt, pr); show(hud.prompt, !!pr);
  // gauge
  if (v) {
    let html = '';
    if (v.kind === 'plane') {
      const altS = pointAlt(v.x, v.y, v.z), agl = altS - planetWorld.groundRs(v.x, v.y, v.z);
      const aid = landingAid(v);
      if (v.sp.starship) html = starHud(v);
      else html = `<div class="v">${(v.airspeed * 3.6).toFixed(0)}<span class="u"> km/h</span></div><div class="row">ALT ${altS > 9999 ? (altS / 1000).toFixed(1) + ' km' : altS.toFixed(0) + ' m'} · AGL ${agl > 9999 ? (agl / 1000).toFixed(1) + ' km' : agl.toFixed(0) + ' m'}</div><div class="row">THR ${(v.throttle * 100).toFixed(0)}% · ${v.sp.name}</div>` + `<div class="row">FLAPS ${['UP', '10°', '20°', '30°'][Math.round((v.flapsSet || 0) * 3)]} · ASSIST ${['OFF', 'LEVEL', 'FULL'][v.assist ?? 2]}</div>` + (v.stall ? '<div class="warn">STALL</div>' : '') + (v.onGround ? '<div class="row">on the ground</div>' : '') + aid;
    } else {
      const sp = v.kind === 'car' ? (v.vx * Math.sin(v.yaw) + v.vz * Math.cos(v.yaw)) : v.v;
      html = `<div class="v">${Math.abs(sp * 3.6).toFixed(0)}<span class="u"> km/h</span></div><div class="row">${v.kind === 'car' ? v.style + (v.st.body === 'moto' ? '' : ' · gear ' + (Math.abs(sp) < .5 ? 'N' : sp < -.5 ? 'R' : Math.min(6, 1 + (sp / v.st.max * 6.2 | 0)))) : v.type}${v.hp < 60 ? ` · <span class="warn">damage ${(100 - v.hp).toFixed(0)}%</span>` : ''}</div>`;
    }
    setText(hud.gauge, html);
  }
  show(hud.gauge, !!v);
  show(hud.cross, (S.mode === 'foot' && (P.weapon === 'launcher' || !!GUNS[P.weapon])) || (S.mode === 'plane' && !cam.cockpit));
  if (S.msg) { setText(hud.toast, S.msg.text); hud.toast.className = S.msg.kind || ''; show(hud.toast, true); } else show(hud.toast, false);
  show(hud.perf, showPerf);
  if (showPerf) setText(hud.perf, stats);
}

// ───────────────────────── maps ─────────────────────────
const mapImg = document.createElement('canvas'); mapImg.width = mapImg.height = 600;
{
  const c = mapImg.getContext('2d'), img = c.createImageData(600, 600);
  for (let j = 0; j < 600; j++) for (let i = 0; i < 600; i++) {
    const x = -HALF + (i + .5) / 600 * HALF * 2, z = -HALF + (j + .5) / 600 * HALF * 2, h = terrainAt(x, z), o = (j * 600 + i) * 4;
    const col = h < -1 ? [30 + h * .3, 70 + h * .6, 115 + h * .5] : h < 3 ? [214, 200, 150] : [70 + h * .5, 118 + h * .25, 64 + h * .3];
    img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  const m = v => (v + HALF) / (HALF * 2) * 600;
  c.strokeStyle = '#f2d45c'; c.lineWidth = 2.5; c.beginPath();
  for (let s = 0; s < w.segs.length; s += 6) { c.moveTo(m(w.segs[s]), m(w.segs[s + 2])); c.lineTo(m(w.segs[s + 3]), m(w.segs[s + 5])); }
  c.stroke();
  for (const ct of w.cities) { c.fillStyle = 'rgba(205,200,190,.9)'; c.fillRect(m(ct.x0), m(ct.z0), m(ct.x1) - m(ct.x0), m(ct.z1) - m(ct.z0)); }
  c.fillStyle = '#5a5f66'; for (const b of w.buildings) c.fillRect(m(b.x), m(b.z), Math.max(1, b.nx * 3 / 8), Math.max(1, b.nz * 3 / 8));
  const A = w.airport; c.fillStyle = '#3a3d42'; c.fillRect(m(A.x - A.len / 2), m(A.z - A.wid / 2), A.len / 8, Math.max(3, A.wid / 8));
  c.fillStyle = '#8a6a44'; const Pl = w.platforms; for (let o = 0; o < Pl.length; o += 6) c.fillRect(m(Pl[o]), m(Pl[o + 2]), Math.max(1, (Pl[o + 3] - Pl[o]) / 8), Math.max(1, (Pl[o + 5] - Pl[o + 2]) / 8));
}
const mini = $('mini').getContext('2d'), big = $('bigmap');
let mapOpen = false, mmZoom = 1, bigZoom = 1, bigCx = 0, bigCz = 0;
const MM_ZOOMS = [1, 2, .5, 3];
function drawMinimap() {
  const c = mini, C = S.vehicle || P, W = 180, scale = (S.mode === 'plane' ? 600 / 4800 * .9 : 600 / 4800 * 3) * mmZoom;   // map px per world m … zoom
  c.save(); c.clearRect(0, 0, W, W);
  c.beginPath(); c.arc(90, 90, 90, 0, 6.283); c.clip();
  c.fillStyle = '#152a44'; c.fillRect(0, 0, W, W);
  c.translate(90, 90); c.rotate(cam.yaw + Math.PI);
  const k = scale / (600 / 4800);
  c.scale(k, k);
  c.drawImage(mapImg, -(C.x + HALF) / 8, -(C.z + HALF) / 8);
  c.restore();
  // the bitmap is 8 m a pixel: streets vanish in it and the blocks sit a few metres off. So the streets and building footprints around you are drawn again at full detail,
  // and the quest dot, the route and the map agree down to the door
  if (S.mode !== 'plane') {
    const NO = S.world.roadNodes, ED = S.world.roadEdges, near = Math.max(300, 105 / scale), far = (a, b) => Math.abs(NO[a * 3] - C.x) > near && Math.abs(NO[b * 3] - C.x) > near || Math.abs(NO[a * 3 + 2] - C.z) > near && Math.abs(NO[b * 3 + 2] - C.z) > near;
    c.save(); c.translate(90, 90); c.rotate(cam.yaw + Math.PI);
    c.strokeStyle = '#9a9ea6'; c.lineWidth = Math.max(2, 11 * scale); c.beginPath();
    for (let e = 0; e < ED.length; e += 2) { const a = ED[e], b = ED[e + 1]; if (far(a, b)) continue; c.moveTo((NO[a * 3] - C.x) * scale, (NO[a * 3 + 2] - C.z) * scale); c.lineTo((NO[b * 3] - C.x) * scale, (NO[b * 3 + 2] - C.z) * scale); }
    c.stroke(); c.fillStyle = '#565b63';
    for (const b of S.buildings) { if (Math.abs(b.x - C.x) > near || Math.abs(b.z - C.z) > near) continue; c.fillRect((b.x - C.x) * scale, (b.z - C.z) * scale, b.nx * 3 * scale, b.nz * 3 * scale); }
    c.restore();
  }
  // vehicles of interest and the player arrow
  c.save(); c.translate(90, 90); c.rotate(cam.yaw + Math.PI);
  for (const v of S.vehicles) {
    if (v.gone || v.kind === 'car' || v.wrecked) continue;
    const x = (v.x - C.x) * scale, y = (v.z - C.z) * scale;
    if (x * x + y * y > 85 * 85) continue;
    c.fillStyle = v.kind === 'plane' ? '#ffe27a' : v.type === 'ferry' ? '#7fd3ff' : '#e8f4ff';
    c.fillRect(x - 2, y - 2, 4, 4);
  }
  c.restore();
  if (route) {               // GPS line along the roads
    const a = cam.yaw + Math.PI, ca = Math.cos(a), sa = Math.sin(a), hx = C.x, hz = C.z;
    c.save(); c.beginPath(); c.arc(90, 90, 88, 0, 6.283); c.clip(); c.beginPath();
    for (let i = 0; i < route.length; i += 2) { const x = (route[i] - hx) * scale, y = (route[i + 1] - hz) * scale; const rx = 90 + x * ca - y * sa, ry = 90 + x * sa + y * ca; i ? c.lineTo(rx, ry) : c.moveTo(rx, ry); }
    c.lineWidth = 4; c.strokeStyle = 'rgba(0,0,0,.5)'; c.stroke(); c.lineWidth = 2.2; c.strokeStyle = '#4fc3ff'; c.stroke(); c.restore();
  }
  const qt = questTarget();
  if (qt) {
    let x = (qt.x - C.x) * scale, y = (qt.z - C.z) * scale; const l = Math.hypot(x, y); if (l > 80) { x *= 80 / l; y *= 80 / l; }
    const a = cam.yaw + Math.PI, rx = x * Math.cos(a) - y * Math.sin(a), ry = x * Math.sin(a) + y * Math.cos(a);
    c.fillStyle = qt.red ? '#ff4a3a' : '#ffcf3b'; c.strokeStyle = '#000'; c.beginPath(); c.arc(90 + rx, 90 + ry, 5, 0, 6.283); c.fill(); c.stroke();
    for (const al of qt.alts || []) {                                         // the other ways to do the step
      let ax = (al.x - C.x) * scale, ay = (al.z - C.z) * scale; const q = Math.hypot(ax, ay); if (q > 80) { ax *= 80 / q; ay *= 80 / q; }
      c.fillStyle = '#6fd8ff'; c.beginPath(); c.arc(90 + ax * Math.cos(a) - ay * Math.sin(a), 90 + ax * Math.sin(a) + ay * Math.cos(a), 4, 0, 6.283); c.fill(); c.stroke();
    }
  }
  c.save(); c.translate(90, 90); c.rotate(cam.yaw - (S.vehicle ? S.vehicle.yaw : P.yaw));
  c.fillStyle = '#ff7043'; c.strokeStyle = '#000'; c.beginPath(); c.moveTo(0, -8); c.lineTo(6, 6); c.lineTo(0, 3); c.lineTo(-6, 6); c.closePath(); c.fill(); c.stroke();
  c.restore();
  c.fillStyle = '#fff'; c.font = 'bold 12px system-ui'; c.textAlign = 'center';
  // north is world -z; the map is turned by (camera yaw + 180 degrees), so north sits at (-sin yaw, +cos yaw) on the rim: facing east puts it on the left (it was mirrored)
  const nx = -Math.sin(cam.yaw) * 78, ny = Math.cos(cam.yaw) * 78;
  c.strokeStyle = 'rgba(0,0,0,.8)'; c.lineWidth = 3; c.strokeText('N', 90 + nx, 90 + ny + 4); c.fillStyle = '#ff6a5a'; c.fillText('N', 90 + nx, 90 + ny + 4);
}
let _mids = null;
const roadMids = () => _mids || (_mids = w.roadNames.map((name, r) => { const idx = []; w.segRoad.forEach((q, k) => { if (q === r) idx.push(k); }); const k = idx[idx.length >> 1]; return { name, x: w.segs[k * 6], z: w.segs[k * 6 + 2] }; }));
function drawBigMap() {
  // wheel or + / - zooms (at the cursor), drag pans, 0 recentres on you: up to 12x, where the streets and buildings are drawn at full detail
  const c = big.getContext('2d'), W = 900, sc = W / (HALF * 2) * bigZoom, mx = x => (x - bigCx) * sc + W / 2, mz = z => (z - bigCz) * sc + W / 2;
  c.fillStyle = '#152a44'; c.fillRect(0, 0, W, W);
  c.imageSmoothingEnabled = bigZoom < 3; c.drawImage(mapImg, mx(-HALF), mz(-HALF), HALF * 2 * sc, HALF * 2 * sc);
  if (bigZoom >= 2.5) {
    const lo = bigCx - W / 2 / sc - 60, hi = bigCx + W / 2 / sc + 60, lz = bigCz - W / 2 / sc - 60, hz = bigCz + W / 2 / sc + 60, NO = w.roadNodes, ED = w.roadEdges;
    c.strokeStyle = '#9a9ea6'; c.lineWidth = Math.max(2, 11 * sc); c.beginPath();
    for (let e = 0; e < ED.length; e += 2) { const a = ED[e], b = ED[e + 1], ax = NO[a * 3], az = NO[a * 3 + 2], bx = NO[b * 3], bz = NO[b * 3 + 2]; if ((ax < lo && bx < lo) || (ax > hi && bx > hi) || (az < lz && bz < lz) || (az > hz && bz > hz)) continue; c.moveTo(mx(ax), mz(az)); c.lineTo(mx(bx), mz(bz)); }
    c.stroke(); c.fillStyle = '#565b63';
    for (const b of S.buildings) if (b.x > lo && b.x < hi && b.z > lz && b.z < hz) c.fillRect(mx(b.x), mz(b.z), b.nx * 3 * sc, b.nz * 3 * sc);
  }
  c.font = 'bold 18px system-ui'; c.textAlign = 'center'; c.lineWidth = 4; c.strokeStyle = 'rgba(0,0,0,.7)'; c.fillStyle = '#fff';
  for (const ct of w.cities) { c.strokeText(ct.name, mx(ct.cx), mz(ct.z0) - 8); c.fillText(ct.name, mx(ct.cx), mz(ct.z0) - 8); }
  if (bigZoom >= 1.4) { c.font = 'bold 12px system-ui'; c.fillStyle = '#ffe9a8'; for (const r of roadMids()) { const x = mx(r.x), z = mz(r.z); if (x < 0 || x > W || z < 0 || z > W) continue; const t = bigZoom >= 3 ? r.name : r.name.split(' ')[0]; c.strokeText(t, x, z - 8); c.fillText(t, x, z - 8); } c.font = 'bold 18px system-ui'; c.fillStyle = '#fff'; }
  c.strokeText('Airport', mx(w.airport.x), mz(w.airport.z) - 14); c.fillText('Airport', mx(w.airport.x), mz(w.airport.z) - 14);
  for (const v of S.vehicles) {
    if (v.gone || v.kind === 'car' || v.wrecked) continue;
    c.fillStyle = v.kind === 'plane' ? '#ffe27a' : v.type === 'ferry' ? '#7fd3ff' : '#e8f4ff';
    c.beginPath(); c.arc(mx(v.x), mz(v.z), v.type === 'cargo' ? 6 : 4, 0, 6.283); c.fill();
  }
  if (route) { c.beginPath(); for (let i = 0; i < route.length; i += 2) i ? c.lineTo(mx(route[i]), mz(route[i + 1])) : c.moveTo(mx(route[i]), mz(route[i + 1])); c.lineWidth = 4; c.strokeStyle = '#4fc3ff'; c.stroke(); }
  const qt = questTarget(); if (qt) { c.fillStyle = qt.red ? '#ff4a3a' : '#ffcf3b'; c.strokeStyle = '#000'; c.lineWidth = 2; c.beginPath(); c.moveTo(mx(qt.x), mz(qt.z) - 12); c.lineTo(mx(qt.x) + 8, mz(qt.z)); c.lineTo(mx(qt.x), mz(qt.z) + 12); c.lineTo(mx(qt.x) - 8, mz(qt.z)); c.closePath(); c.fill(); c.stroke(); }
  for (const al of (qt && qt.alts) || []) { c.fillStyle = '#6fd8ff'; c.strokeStyle = '#000'; c.lineWidth = 2; c.beginPath(); c.arc(mx(al.x), mz(al.z), 7, 0, 6.283); c.fill(); c.stroke(); c.font = 'bold 13px system-ui'; c.fillStyle = '#bfefff'; c.strokeStyle = 'rgba(0,0,0,.7)'; c.lineWidth = 3; c.textAlign = 'center'; c.strokeText(al.label, mx(al.x), mz(al.z) - 12); c.fillText(al.label, mx(al.x), mz(al.z) - 12); }
  c.fillStyle = '#ff5722'; c.beginPath(); c.arc(mx(S.vehicle ? S.vehicle.x : S.mode === 'inside' ? outside.x : P.x), mz(S.vehicle ? S.vehicle.z : S.mode === 'inside' ? outside.z : P.z), 8, 0, 6.283); c.fill();
  c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
  c.fillStyle = 'rgba(0,0,0,.55)'; c.fillRect(0, W - 30, W, 30); c.fillStyle = '#fff'; c.font = '14px system-ui';
  c.fillText('You (orange) · planes (yellow) · ferry (blue) · wheel or +/- zoom ' + bigZoom.toFixed(1) + 'x · drag to move · 0 recentre · M close', W / 2, W - 10);
}
const bigZoomTo = (z, px = 450, py = 450) => {      // zoom keeping the point under (px, py) in place
  const W = 900, old = W / (HALF * 2) * bigZoom; bigZoom = clamp(z, 1, 12); const sc = W / (HALF * 2) * bigZoom;
  const wx = bigCx + (px - W / 2) / old, wz = bigCz + (py - W / 2) / old; bigCx = wx - (px - W / 2) / sc; bigCz = wz - (py - W / 2) / sc;
  if (bigZoom === 1) { bigCx = bigCz = 0; }
  drawBigMap();
};
// listened for on the window, not the map canvas: while the pointer is locked to the game canvas the wheel and mouse movement are sent there, not to the map
addEventListener('wheel', e => {
  if (!mapOpen) return; e.preventDefault();
  const r = big.getBoundingClientRect(), inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  bigZoomTo(bigZoom * (e.deltaY < 0 ? 1.25 : .8), inside && !locked() ? (e.clientX - r.left) / r.width * 900 : 450, inside && !locked() ? (e.clientY - r.top) / r.height * 900 : 450);
}, { passive: false, capture: true });
{ let down = false;
  addEventListener('mousedown', e => { if (mapOpen) down = true; }, true);
  addEventListener('mouseup', () => { down = false; }, true);
  addEventListener('mousemove', e => { if (!down || !mapOpen || bigZoom <= 1) return; const r = big.getBoundingClientRect(), sc = 900 / (HALF * 2) * bigZoom, k = 900 / r.width / sc; bigCx -= e.movementX * k; bigCz -= e.movementY * k; drawBigMap(); }, true); }
addEventListener('keydown', e => { if (!mapOpen) return; if (e.key === '+' || e.key === '=') bigZoomTo(bigZoom * 1.4); else if (e.key === '-' || e.key === '_') bigZoomTo(bigZoom / 1.4); else if (e.key === '0') { const h = S.vehicle || (S.mode === 'inside' ? outside : P); bigCx = bigZoom > 1 ? h.x : 0; bigCz = bigZoom > 1 ? h.z : 0; drawBigMap(); } });

// ───────────────────────── menus ─────────────────────────
let running = false, paused = false;
function pause(on) {
  paused = on;
  if (on) { pauseMenu(); if (document.pointerLockElement) document.exitPointerLock(); keys.clear(); if (kbLocked) { kbLocked = false; try { navigator.keyboard.unlock(); } catch {} } }
  else hideMenu();
}
function setQuality(q) {
  S.quality = q;
  renderScale = [.6, .85, 1][q]; resScale = renderScale; resize(true);
}
// the road under or beside you, measured on the loaded world: its grade, how far off it you are and its height against the ground (shown with the stats, P)
// the name of the road you are on: a highway ("H3 Port Calder – Thistledown Highway") or a town street ("Port Calder · Ave 4 & St 6"), else ''
function roadName() {
  const w = S.world, h = S.vehicle || (S.mode === 'inside' ? outside : P); if (!w || S.mode === 'plane') return '';
  const g = w.segs; let bd = 1e9, bo = -1;
  for (let o = 0; o < g.length; o += 6) { const dx = g[o + 3] - g[o], dz = g[o + 5] - g[o + 2], t = clamp(((h.x - g[o]) * dx + (h.z - g[o + 2]) * dz) / (dx * dx + dz * dz || 1), 0, 1), d = Math.hypot(h.x - g[o] - dx * t, h.z - g[o + 2] - dz * t); if (d < bd) { bd = d; bo = o; } }
  const inTown = w.cities.find(c => h.x > c.x0 - 14 && h.x < c.x1 + 14 && h.z > c.z0 - 14 && h.z < c.z1 + 14);
  if (!inTown || (bd < 8 && bo >= 0 && (h.x < inTown.x0 - 6 || h.x > inTown.x1 + 6 || h.z < inTown.z0 - 6 || h.z > inTown.z1 + 6))) return bd < 12 && bo >= 0 ? w.roadNames[w.segRoad[bo / 6]] : '';
  const c = inTown, i = Math.round((h.x - c.cx) / 48), j = Math.round((h.z - c.cz) / 48), dx = Math.abs(h.x - (c.cx + i * 48)), dz = Math.abs(h.z - (c.cz + j * 48));
  const ave = 'Ave ' + (i + c.R + 1), st = 'St ' + (j + c.R + 1);
  return c.name + ' · ' + (dx < 8 && dz < 8 ? ave + ' & ' + st : dx < 8 ? ave : dz < 8 ? st : 'block');
}
const roadHere = () => {
  const g = S.world?.segs, h = S.vehicle || P; if (!g) return '';
  let bd = 1e9, bo = -1;
  for (let o = 0; o < g.length; o += 6) { const dx = g[o + 3] - g[o], dz = g[o + 5] - g[o + 2], t = clamp(((h.x - g[o]) * dx + (h.z - g[o + 2]) * dz) / (dx * dx + dz * dz || 1), 0, 1), d = Math.hypot(h.x - g[o] - dx * t, h.z - g[o + 2] - dz * t); if (d < bd) { bd = d; bo = o; } }
  if (bo < 0 || bd > 60) return 'no highway within 60 m';
  const L = Math.hypot(g[bo + 3] - g[bo], g[bo + 5] - g[bo + 2]) || 1;
  return `${S.world.roadNames[S.world.segRoad[bo / 6]]} ${(Math.abs(g[bo + 4] - g[bo + 1]) / L * 100).toFixed(1)}% · ${bd.toFixed(0)} m away · road y ${g[bo + 1].toFixed(1)} · you y ${h.y.toFixed(1)}`;
};
const roadGrade = () => { const g = S.world?.segs; if (!g) return ''; let m = 0; for (let o = 0; o < g.length; o += 6) m = Math.max(m, Math.abs(g[o + 4] - g[o + 1]) / (Math.hypot(g[o + 3] - g[o], g[o + 5] - g[o + 2]) || 1)); return ' · steepest highway ' + (m * 100).toFixed(1) + '%'; };   // measured on the world you are actually standing in
const infoText = () => `${gfx.backend} · ${gfx.gpu}${gfx.fallbackReason ? ' (WebGPU unavailable)' : ''} · loaded in ${(loadMs / 1000).toFixed(2)} s${roadGrade()}`;

// ───────────────────────── saving ─────────────────────────
// a save is small: where you are, the story, money and standing, the clock and weather seed, and every damaged building packed to bits
function packVox(v) { const o = new Uint8Array(Math.ceil(v.length / 8)); for (let i = 0; i < v.length; i++) if (v[i] === 1) o[i >> 3] |= 1 << (i & 7); let s = ''; for (let i = 0; i < o.length; i++) s += String.fromCharCode(o[i]); return btoa(s); }
function unpackVox(b64, n) { const s = atob(b64), v = new Uint8Array(n); for (let i = 0; i < n; i++) v[i] = (s.charCodeAt(i >> 3) >> (i & 7)) & 1; return v; }
function snapshot() {
  let x = P.x, y = P.y, z = P.z, yaw = P.yaw;
  if (S.mode === 'inside') { x = outside.x; y = outside.y; z = outside.z; yaw = outside.yaw; }
  else if (S.vehicle) { const v = S.vehicle; x = v.x + Math.cos(v.yaw) * 3; z = v.z - Math.sin(v.yaw) * 3; y = Math.max(groundAt(x, z, v.y + 2), water(x, z) - 1); yaw = v.yaw; }
  const dmg = [];
  S.buildings.forEach((b, i) => { if (b.vox) dmg.push([i, packVox(b.vox)]); });
  const m = questLine();
  return { v: 1, when: Date.now(), t: S.t, seed: env.seed, dayOff: env.dayOff, p: [x, y, z, yaw],
    q: { main: Q.main, money: Q.money, rep: Q.rep.slice(), done: Q.done, v: 3 }, wv: 2, arms: { ...S.arms }, dmg,
    meta: { place: placeName(), story: m.title, money: Q.money, play: S.t } };
}
function applySave(s) {
  S.t = s.t; env.seed = s.seed; env.dayOff = s.dayOff;
  [P.x, P.y, P.z, P.yaw] = s.p; P.vx = P.vy = P.vz = 0; cam.yaw = P.yaw;
  Object.assign(S.arms, s.arms || {}); Q.main = s.q.v >= 3 ? s.q.main : (s.q.v >= 2 || s.q.main < 5 ? s.q.main : s.q.main + 1) + 2; Q.money = s.q.money; Q.rep = Array.from({ length: 16 }, (_, i) => s.q.rep[i] || 0); Q.done = s.q.done; Q.job = null;
  // building damage is saved by index: only trust it when the world has the same buildings (saves without wv predate the towns)
  if (s.wv === 2) for (const [i, b64] of s.dmg) { const b = S.buildings[i]; if (b) restoreVox(b, unpackVox(b64, b.nx * b.ny * b.nz)); }
  S.mode = groundAt(P.x, P.z, P.y + 1) < water(P.x, P.z) - 1.3 ? 'swim' : 'foot';
}

// load a save into the running game when nothing about the world needs rebuilding (no building damage either side); otherwise the page restarts clean
function loadInPlace(s) {
  if (S.mode === 'inside') leaveBuilding();
  if (S.vehicle) exitVehicle();
  clearWanted(); fight.move = null; fight.jack = null; P.hp = 100; P.downT = 0; P.chute = false; P.hurtT = 99; P.weapon = 'fists'; S.heldBefore = undefined;
  applySave(s); cam.pitch = -.1;
}
// ───────────────────────── resolution ─────────────────────────
let renderScale = 1, resScale = 1;
function resize(force) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const budget = 2.6e6 * resScale * resScale;
  const cw = Math.max(1, canvas.clientWidth), ch = Math.max(1, canvas.clientHeight);
  const s = Math.min(dpr, Math.sqrt(budget / (cw * ch)));
  const W = Math.max(1, cw * s | 0), H = Math.max(1, ch * s | 0);
  if (!force && canvas.width === W && canvas.height === H) return;
  canvas.width = W; canvas.height = H; gfx.resize(W, H);
}

// ───────────────────────── the frame ─────────────────────────
let last = performance.now(), fpsT = 0, fpsN = 0, fps = 0, frameMs = 0, cpuMs = 0, lastStats = { calls: 0, tris: 0 }, slow = 0, fast = 0, hudT = 0, miniT = 0;
const IDLEC = { throttle: 0, steer: 0, brake: true }, INDOOR = [.1, .09, .08];
S.wet = 0;
function thunder(delay) { if (S.sound) setTimeout(() => S.sound.boom(400 + delay * 300, 3), delay * 1000); }
const carCtl = { throttle: 0, steer: 0, brake: false };
const planeCtl = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: false }, planeStick = { pitch: 0, roll: 0, yaw: 0 };
S.throttle = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const real = (now - last) / 1000, dt = Math.min(real, 1 / 20); last = now;
  const c0 = performance.now();
  frameMs += (real * 1000 - frameMs) * .05;
  if (paused) { pressed.clear(); mouseClicked = false; return; }
  S.t += dt; S.dt = dt;
  updateEnv(S.t, dt, thunder); S.rough = env.rough; S.night = env.night; S.wet += (Math.min(1, env.rain * 1.3) - S.wet) * damp(env.rain > S.wet ? .15 : .03, dt);
  if (gfx.lost) { window.failStart('Graphics device lost: ' + gfx.lost.message + '. Reload the page.'); pause(true); return; }
  if (S.msg) { S.msg.t -= dt; if (S.msg.t <= 0) S.msg = null; }
  P.fireCD -= dt; P.aim -= dt;

  // global keys
  if (!running) pressed.clear();
  if (tap('map')) { mapOpen = !mapOpen; show(big, mapOpen); if (mapOpen) { const h = S.vehicle || (S.mode === 'inside' ? outside : P); bigCx = bigZoom > 1 ? h.x : 0; bigCz = bigZoom > 1 ? h.z : 0; drawBigMap(); } }
  if (tap('zoomMap')) { mmZoom = MM_ZOOMS[(MM_ZOOMS.indexOf(mmZoom) + 1) % MM_ZOOMS.length]; toast('Minimap ' + mmZoom + 'x', .8); }
  if (tap('perf')) showPerf = !showPerf;
  if (tap('journal')) toggleJournal();
  if (tap('dropJob')) dropJob();
  if (tap('skipHour')) { skipHours(1); toast(clockText((env.hour + 1) % 24), 1); }

  // ── control ──
  const v = S.vehicle;
  if (running) { stepQuests(dt); updateRoute(dt); stepPolice(dt); P.hurtT += dt; if (P.hp < 100 && P.hurtT > 6) P.hp = Math.min(100, P.hp + 4 * dt); }
  { const hpEl = $('hp'), bar = hpEl.firstChild, hurt = $('hurt'); show(hpEl, running && P.hp < 99.5); if (P.hp < 99.5) { const wd = P.hp.toFixed(0) + '%'; if (bar._w !== wd) { bar._w = wd; bar.style.width = wd; } }
    if (S.hurtFlash > 0) { S.hurtFlash = Math.max(0, S.hurtFlash - dt * 2.5); hurt.style.opacity = S.hurtFlash.toFixed(2); } else if (hurt._o !== '0') { hurt._o = '0'; hurt.style.opacity = 0; } }
  if (!running) {}
  else if (dialogOpen()) { if (v) v.step(dt, v.kind === 'plane' ? planeCtl : IDLEC); }
  else if (S.mode === 'inside') {
    stepInside(dt);
    stepFight(dt, P);
    P.weapon = 'fists';
    if (locked() && !fight.jack) { if (mouseClicked) punch(); if (rightClicked || tap('kick')) kick(); }
    if (tap('interact') && Math.hypot(P.x - room.door.x, P.z - room.door.z) < 1.8) leaveBuilding();
    else if (tap('interact') && room.door2 && Math.hypot(P.x - room.door2.x, P.z - room.door2.z) < 2.2) leaveBuilding(true);
    else if (tap('interact') && questNpcNear()) talkQuest(questNpcNear());
    else if (tap('interact') && nearShop()) openShop();
  } else if (v) {
    if (v.wrecked && S.mode !== 'plane') { toast(v.kind === 'car' ? 'Car destroyed' : 'Boat destroyed', 2, 'bad'); exitVehicle(); }
    else if (S.mode === 'plane') {
      if (k('throttleUp')) S.throttle = Math.min(1, S.throttle + dt * .7);
      if (k('throttleDown')) S.throttle = Math.max(0, S.throttle - dt * .7);
      // the stick is eased, not slammed: a tap is a nudge and a hold builds to a full pull (airtest's stick), and the model flies with flaps and an assist level
      { const gnd = v.onGround, st = (cur, tgt, build, ret) => tgt !== 0 ? cur + clamp(tgt - cur, -build * dt, build * dt) : cur + clamp(-cur, -ret * dt, ret * dt);
        planeStick.pitch = st(planeStick.pitch, k('back') - k('forward'), gnd ? 2.4 : 3.2, gnd ? 4.5 : 8); planeStick.roll = st(planeStick.roll, k('right') - k('left'), gnd ? 2.4 : 3.2, gnd ? 4.5 : 8); planeStick.yaw = st(planeStick.yaw, k('rudderRight') - k('rudderLeft'), gnd ? 3 : 3.2, gnd ? 4.5 : 8); }
      planeCtl.pitch = planeStick.pitch; planeCtl.roll = planeStick.roll; planeCtl.yaw = planeStick.yaw;
      if (tap('orbit') && !v.sp.starship) planeOrbitJump(v);
      if (tap('flaps')) { v.flapsSet = ((Math.round(v.flapsSet * 3) + 1) % 4) / 3; toast('Flaps ' + ['UP', '10°', '20°', '30°'][Math.round(v.flapsSet * 3)], 1); }
      if (tap('assist') && v.sp.starship) { v.assist = v.assist ? 0 : 1; toast(v.assist ? 'Assist ON: the ship levels itself' : 'Assist OFF: full manual', 1.4); }
      else if (tap('assist')) { v.assist = (v.assist + 1) % 3; toast(['Assist OFF: full manual', 'Assist: wings level', 'Assist: full (level and pitch hold)'][v.assist], 1.6); }
      planeCtl.throttle = S.throttle; planeCtl.brake = !!k('jump');
      if (env.storm > .2 && !v.onGround) { const g = env.storm * (.35 + .25 * Math.sin(S.t * 1.7)); planeCtl.pitch += Math.sin(S.t * 3.1) * Math.sin(S.t * .7) * g; planeCtl.roll += Math.sin(S.t * 2.3 + 1) * g; }
      v.step(dt, planeCtl);
      if (mouseDown && !v.wrecked) fireFromPlane(v);
      if (v.wrecked) {             // thrown clear of the wreck
        S.vehicle = null; S.mode = 'foot'; v.driver = null;
        P.x = v.x + rr(-4, 4); P.z = v.z + rr(-4, 4); P.y = Math.max(groundAt(P.x, P.z, v.y + 3), v.y) + 1; P.vx = rr(-5, 5); P.vy = 8; P.vz = rr(-5, 5);
        const g = groundAt(P.x, P.z, P.y); if (g < water(P.x, P.z) - 1) S.mode = 'swim';
        S.shake = 1.2;
        respawnPlane(v);
      }
    } else {
      carCtl.throttle = k('forward') - k('back'); carCtl.steer = k('right') - k('left'); carCtl.brake = !!k('jump');
      v.step(dt, carCtl);
      bumpTraffic(v);
      if (v.kind === 'car' && v.sink > 3) { toast('Sank!', 2, 'bad'); exitVehicle(); S.mode = 'swim'; }
      if (tap('horn') && S.sound) S.sound.horn(v);
    }
    if (tap('vehicle') && S.vehicle) { const sv = S.vehicle; const spaceOk = sv.kind === 'plane' && sv.sp.starship && nearestAlt(sv.x, sv.y, sv.z) > 2000 && (bodyAt(sv.x, sv.y, sv.z) || pointAlt(sv.x, sv.y, sv.z) > 70000);
      if (sv.kind === 'plane' && sv.sp.starship && !(sv.onGround && sv.speed < 3) && spaceOk && sv.airspeed > 40) toast('Slow the ship down first (under 40 m/s) to get out in space', 2.2);
      else if (sv.kind === 'plane' && sv.sp.starship && !(sv.onGround && sv.speed < 3) && !spaceOk) toast('Land the ship to get out, or go up above the atmosphere (70 km)', 2.4);
      else exitVehicle(); }
  } else {
    if (fight.jack) { if (!stepJack(dt, P, c => enterVehicle(c, true))) P.vx = P.vz = 0; }
    else if (P.downT > 0) { P.downT -= dt; P.vx = P.vz = 0; P.pose = POSE.LIE; fight.move = null; }
    else if (round.on) stepRoundMode(dt);
    else stepFoot(dt);
    stepFight(dt, P);
    const dn = P.downT > 0;
    trackTut(dt);
    if (tap('fists') && P.weapon !== 'fists') { P.weapon = 'fists'; toast('Fists', 1); }
    if (tap('bat')) { if (S.arms.bat) { P.weapon = 'bat'; toast('Bat', 1); } else toast('You do not own a bat. Try a gun shop.', 1.8); }
    for (const id of ['pistol', 'shotgun', 'smg', 'rifle']) if (tap(id)) { if (S.arms[id]) { P.weapon = id; toast(`${GUNS[id].name} · ${ammoOf(id)} rounds`, 1.2); } else toast(`You do not own a ${GUNS[id].name.toLowerCase()}. Try a gun shop.`, 1.8); }
    if (tap('launcher')) { if (S.arms.launcher) { P.weapon = 'launcher'; toast('Rocket launcher', 1); } else toast('You do not have a launcher yet', 1.5); }
    if (!dn && S.mode === 'foot' && (P.weapon === 'fists' || P.weapon === 'bat') && locked() && !fight.jack) { if (mouseClicked) punch(); if (rightClicked || tap('kick')) kick(); }
    if (!dn && !fight.jack && tap('vehicle')) { const nv = nearestVehicle(); if (nv) enterVehicle(nv); }
    const gv = giverNear(P.x, P.z);
    if (tap('interact') && gv) talkTo(gv);
    else if (tap('interact') && S.door && S.mode === 'foot') enterBuilding(S.door);
    if (dn) {}
    else if (mouseDown && S.mode === 'foot' && locked() && P.weapon === 'launcher') fireFromPlayer();
    else if (S.mode === 'foot' && locked() && !fight.jack && GUNS[P.weapon] && P.fireCD <= 0 && (GUNS[P.weapon].auto ? mouseDown : mouseClicked)) shoot(P, cam, P.weapon, dt);
  }

  // ── world ──
  let civN = 0;
  dyn.reset(); shadows.n = 0; bodyReset();
  if (S.mode !== 'inside') {
    civN = updateLife(dt); separateTraffic(); separateBoats();
    for (const o of S.vehicles) {            // things nobody is driving still float, roll and burn
      if (o === S.vehicle || o.ai) continue;
      if (o.kind === 'boat') o.step(dt, IDLEC);
      else if (o.kind === 'car' && (o.speed > .05 || o.air || o.burn > 0 || o.sink)) o.step(dt, IDLEC);
      else if (o.kind === 'plane' && (!o.onGround || o.burn > 0)) o.step(dt, null);
    }
    updateCollapse(dt);
  }
  if (running) updateCamera(dt); else attractCamera();
  S.camX = cam.x; S.camZ = cam.z;

  // ── draw lists ──
  let outdoor = S.mode !== 'inside';
  if (outdoor) {
    const ch = remesh(dt);
    if (ch.intact) intactBuf.write(intactInst.d, intactInst.n);
    if (ch.voxFrom >= 0) voxBuf.write(voxInst.d, voxInst.n, Math.min(ch.voxFrom, voxInst.n));
    for (const o of S.vehicles) {
      const d = Math.hypot(o.x - cam.x, o.y - cam.y, o.z - cam.z);
      const lim = o.kind === 'car' ? 600 : o.kind === 'plane' ? 2500 : o.bt.l > 30 ? 4000 : 1500;
      if (d < lim) o.draw(dyn, shadows, d);
    }
    drawLife(dyn, shadows, cam.x, cam.y, cam.z);
    drawTraffic(dyn, cam.x, cam.z);
    drawQuests(dyn, shadows, cam.x, cam.z);
    if (S.mode !== 'inside') drawShopSigns(dyn, cam.x, cam.z, S.t);
    { const sv = S.vehicle;                                                          // speed lines for planes and the starship from about 100 m/s (none on cars)
      if (sv && sv.kind === 'plane') {
        const sp = sv.kind === 'plane' ? sv.airspeed : Math.hypot(sv.vx, sv.vy, sv.vz), st = sv.kind === 'plane' ? smooth01(90, 380, sp) * (sv.sp.starship ? 1 : .8) : smooth01(32, 62, sp) * .45;
        drawSpeedFx(dyn, cam.x, cam.y, cam.z, sv.vx, sv.vy, sv.vz, st, sv.sp?.starship && (sv.alt > 60000 || bodyAt(sv.x, sv.y, sv.z)));
      } else drawSpeedFx(dyn, 0, 0, 0, 0, 0, 0, 0, false); }
    if (running) drawPlayer(dyn, shadows);
    stepRockets(dt, dyn);
    stepParticles(dt, dyn);
  } else {
    drawRoom(dyn, shadows, cam.x, cam.z);
    drawPlayer(dyn, shadows);
  }
  dynBuf.write(dyn.d, dyn.n); dynRoundBuf.write(dyn.r.d, dyn.r.n);
  skinBuf.write(bodyData(), bodyVertexCount(), bodyIndexCount());
  shadowBuf.write(shadows.d, shadows.n);
  resize(false);
  fillUniforms(canvas.width / canvas.height, !outdoor);
  const boxes = outdoor ? [staticBuf, intactBuf, voxBuf, dynBuf] : [roomBuf, dynBuf];
  const rounds = outdoor ? [staticRoundBuf, dynRoundBuf] : [roomRoundBuf, dynRoundBuf];
  if (outdoor) planet.update(cam.x, cam.y, cam.z, dt);
  lastStats = gfx.render({ u: U, outdoor, boxes, rounds, skin: skinBuf, planet: planetBuf, shadows: shadowBuf, clear: outdoor ? env.fogCol : INDOOR });
  drawRain(dt, !outdoor || (S.mode === 'car' && cam.cockpit), -Math.sin(cam.yaw) * .2);
  if (S.rainGain) S.rainGain.gain.value = outdoor ? env.rain * .16 : env.rain * .04;
  pressed.clear(); mouseClicked = false; rightClicked = false;
  if (S.seaGain) S.seaGain.gain.value = outdoor ? clamp(.1 - Math.abs(cam.y) * .001, .02, .1) : 0;
  if (engine) updateEngine(dt);

  // ── stats, adaptive resolution, HUD ──
  cpuMs += (performance.now() - c0 - cpuMs) * .05;
  fpsN++; fpsT += real;
  if (fpsT > .5) {
    fps = fpsN / fpsT; fpsN = 0; fpsT = 0;
    if (fps < 50) { slow++; fast = 0; } else if (fps > 58) { fast++; slow = 0; }
    if (slow >= 3 && resScale > .5) { resScale = Math.max(.5, resScale - .1); slow = 0; resize(true); }
    if (fast >= 6 && resScale < renderScale) { resScale = Math.min(renderScale, resScale + .1); fast = 0; resize(true); }
  }
  hudT -= dt; miniT -= dt;
  if (hudT <= 0) {
    hudT = .1;
    const ls = lifeStats();
    const stats = `${fps.toFixed(0)} fps · ${frameMs.toFixed(1)} ms (cpu ${cpuMs.toFixed(1)})\n${lastStats.calls} draw calls · ${(lastStats.tris / 1000).toFixed(0)}k tris\n` +
      `${(staticBuf.count + intactBuf.count + voxBuf.count + dynBuf.count).toLocaleString()} boxes · ${(staticRoundBuf.count + dynRoundBuf.count).toLocaleString()} round · ${ls.civs} people · ${ls.cars} cars\n${roadHere()}
${gfx.backend} · ${canvas.width}×${canvas.height} · load ${(loadMs / 1000).toFixed(2)} s`;
    updateHud(stats); questHud(cam.yaw);
    S.perf = { fps, frameMs, cpuMs, calls: lastStats.calls, tris: lastStats.tris, boxes: staticBuf.count + intactBuf.count + voxBuf.count + dynBuf.count, round: staticRoundBuf.count + dynRoundBuf.count, scale: resScale, backend: gfx.backend, w: canvas.width, h: canvas.height, loadMs, civs: ls.civs, cars: ls.cars };
  }
  if (miniT <= 0) { miniT = 1 / 50; if (outdoor) drawMinimap(); if (mapOpen) drawBigMap(); }
}
function updateEngine(dt) {
  const v = S.vehicle, t = AC.currentTime;
  let gain = 0, f = 60, cut = 400, wv = 0;
  if (v && v.kind === 'car') { const sp = v.speed; gain = .07; f = 45 + sp * 3.2 + (sp % 12) * 2; cut = 500 + sp * 25; }
  else if (v && v.kind === 'boat') { gain = .06; f = 40 + Math.abs(v.v) * 4; cut = 400 + Math.abs(v.v) * 30; wv = Math.abs(v.v) / 60; }
  else if (v && v.kind === 'plane') { gain = .05 + v.throttle * .06; f = v.sp.jet ? 90 + v.throttle * 60 : 55 + v.throttle * 70; cut = v.sp.jet ? 2500 : 900 + v.throttle * 900; wv = v.airspeed / 150; }
  else if (S.mode === 'foot' && !P.ground) wv = Math.min(1, -P.vy / 40);
  engine.g.gain.setTargetAtTime(gain, t, .1); engine.o.frequency.setTargetAtTime(f, t, .08); engine.o2.frequency.setTargetAtTime(f * .5, t, .08); engine.fl.frequency.setTargetAtTime(cut, t, .1);
  wind.g.gain.setTargetAtTime(clamp(wv, 0, 1) * .25, t, .2); wind.fl.frequency.setTargetAtTime(400 + wv * 1200, t, .2);
}
function attractCamera() {               // the title screen: a slow flight around Port Calder
  const c = w.cities[0], a = S.t * .035;
  cam.x = c.cx + Math.cos(a) * 330; cam.z = c.cz + Math.sin(a) * 330; cam.y = c.y + 120 + Math.sin(a * .7) * 25;
  const dx = c.cx - cam.x, dy = c.y + 25 - cam.y, dz = c.cz - cam.z, l = Math.hypot(dx, dy, dz);
  cam.dir[0] = dx / l; cam.dir[1] = dy / l; cam.dir[2] = dz / l; cam.up[0] = 0; cam.up[1] = 1; cam.up[2] = 0; cam.fov = 60;
}
function respawnPlane(v) {
  const [x, z, yaw] = v.home;
  setTimeout(() => { const p = new Plane(x, 0, z, yaw, v.type); p.parked = true; S.vehicles.push(p); v.gone = true; }, 20000);
}

// ───────────────────────── go ─────────────────────────
setQuality(settings.quality ?? (gfx.backend === 'WebGPU' ? 2 : 1));
resize(true);
// warm up: one frame of everything so shaders and buffers are ready before the player sees it
updateCamera(0); fillUniforms(canvas.width / canvas.height, false);
remesh(1); intactBuf.write(intactInst.d, intactInst.n);
gfx.render({ u: U, outdoor: true, boxes: [staticBuf, intactBuf, voxBuf, dynBuf], rounds: [staticRoundBuf, dynRoundBuf], shadows: shadowBuf, clear: [.7, .79, .88] });
const loadMs = performance.now() - T0;
S.load = { total: loadMs, gfx: tGfx, world: tWorld, genMs: w.genMs };
progress(1, `Ready in ${(loadMs / 1000).toFixed(2)} s · ${gfx.backend}`);
const start = () => {
  if (running) return;
  running = true; S.played = true; hideMenu(); show($('hud'), true); showQuestUi(true);
  lockPointer(); initAudio(); toast(placeName() === 'Port Calder' && Q.main === 0 ? 'Welcome to Port Calder' : placeName(), 2.5, 'good');
};
// a fresh world is only fresh once: after playing, New Game and Load start a clean page
const go = q => { location.href = location.pathname + q; };
initMenu({
  newGame: () => (S.played ? go('?play') : start()),
  load: n => {
    const s = readSlot(n); if (!s) return;
    if (!S.played) { applySave(s); start(); return; }
    if (!S.buildings.some(b => b.vox) && !(s.dmg && s.dmg.length)) { loadInPlace(s); hideMenu(); pause(false); lockPointer(); toast('Loaded slot ' + n, 2, 'good'); return; }
    go('?load=' + n);
  },
  resume: () => { pause(false); lockPointer(); },
  toTitle: () => go(''),
  quit: () => { if (S.played) return go(''); window.close(); title('Thanks for playing. You can close this tab now.'); },
  snapshot, setQuality, getQuality: () => S.quality, info: infoText,
  toast: (t, kind) => toast(t, 2.5, kind),
});
$('load').classList.add('hidden');
const lp = params.get('load');
if (lp && readSlot(+lp)) { applySave(readSlot(+lp)); start(); }
else if (params.has('play') || params.has('autostart') || params.has('bench')) start();
else title();
window.__combo = { planet, planetBuf, fight, route: () => route, snapshot, applySave, S, P, cam, env, skipHours, questTarget, gfx, keys, pressed, enterVehicle, exitVehicle, explode, enterBuilding, leaveBuilding, room, start, freeze: on => { paused = on; } };
requestAnimationFrame(frame);
if (params.has('bench')) import('./bench.js').then(m => setTimeout(() => m.run(window.__combo), 1500));

// ───────────────────────── the cheat console (Y) ─────────────────────────
const cheatEl = document.createElement('div'); cheatEl.id = 'cheat'; cheatEl.className = 'hidden';
cheatEl.innerHTML = '<span>cheat</span><input id="cheatIn" type="text" autocomplete="off" spellcheck="false" maxlength="24" placeholder="type a code and press Enter">';
document.body.append(cheatEl);
const cheatIn = cheatEl.querySelector('input');
function openCheat() {
  cheatOpen = true; keys.clear(); pressed.clear(); cheatIn.value = ''; cheatEl.classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  setTimeout(() => cheatIn.focus(), 0);
}
function closeCheat() { cheatOpen = false; cheatEl.classList.add('hidden'); cheatIn.blur(); keys.clear(); pressed.clear(); if (running && !paused) lockPointer(); }
cheatIn.addEventListener('keydown', e => {
  e.stopPropagation();                                                  // typing here is not driving, walking or shooting
  if (e.code === 'Enter') { const code = cheatIn.value.trim().toLowerCase(); closeCheat(); if (code) runCheat(code); }
  else if (e.code === 'Escape' || (e.code === 'KeyY' && !cheatIn.value)) { e.preventDefault(); closeCheat(); }
});
cheatIn.addEventListener('keyup', e => e.stopPropagation());
const CHEATS = {
  spacecowboy: (x, z, yaw) => { const s = new Plane(x, 0, z, yaw, 'ship'); s.parked = true; S.vehicles.push(s); return 'Starship spawned: ' + keyOf('vehicle') + ' to board'; },
  vrooom: (x, z, yaw) => { summonCar('sport', x, z, yaw); return 'Sports car summoned: ' + keyOf('vehicle') + ' to get in'; },
  weewoo: (x, z, yaw) => { summonCar('police', x, z, yaw); return 'Police car summoned'; },
  weewoohp: (x, z, yaw) => { summonCar('ambulance', x, z, yaw); return 'Ambulance summoned'; },
  woosh: (x, z, yaw) => { const p = new Plane(x, 0, z, yaw, 'trainer'); p.parked = true; S.vehicles.push(p); return 'Plane summoned: ' + keyOf('vehicle') + ' to board'; },
  letmebreathe: () => { suit.inf = !suit.inf; suit.o2 = 100; return suit.inf ? 'Space suit: unlimited oxygen' : 'Space suit: oxygen back to normal'; },
  brrrt: () => { S.arms.launcher = true; S.arms.bat = true; for (const id of Object.keys(GUNS)) { S.arms[id] = true; addAmmo(id, GUNS[id].pack * 4); } P.weapon = 'rifle'; return 'Every weapon, full of ammo (keys 1-7). Rifle in hand'; },
};
const CHEAT_AHEAD = { spacecowboy: 24, vrooom: 7, weewoo: 7, weewoohp: 8, woosh: 26 };       // metres in front of you (the ship and the plane are big)
function runCheat(code) {
  const fn = CHEATS[code];
  if (!fn) { toast('Unknown cheat', 1.5, 'bad'); return; }
  const h = S.vehicle || P, yaw = h.yaw, d = CHEAT_AHEAD[code] || 0;
  const msg = fn(h.x + Math.sin(yaw) * d, h.z + Math.cos(yaw) * d, yaw);
  toast(msg, 2.6, 'good');
}

// ───────────────────────── the space suit's oxygen ─────────────────────────
const o2El = document.createElement('div'); o2El.id = 'o2'; o2El.className = 'hidden'; o2El.innerHTML = '<span>O₂</span><i><b></b></i><em></em>'; document.body.append(o2El);
const o2Bar = o2El.querySelector('b'), o2Txt = o2El.querySelector('em');
const evaEl = document.createElement('div'); evaEl.id = 'eva'; evaEl.className = 'hidden'; document.body.append(evaEl);
setInterval(() => {
  if (running && round.on && round.eva) {
    const sp = Math.hypot(P.vx, P.vy, P.vz), al = nearestAlt(P.x, P.y, P.z), heat = Math.min(100, suit.heat);
    evaEl.innerHTML = (round.tether ? '<span style="color:#7fd3ff">tethered</span>' : '<b style="color:#ffb74a">FREE FALL</b>') + ' · ALT ' + (al > 9999 ? (al / 1000).toFixed(1) + ' km' : al.toFixed(0) + ' m') + ' · ' + (sp >= 1000 ? (sp / 1000).toFixed(2) + ' km/s' : sp.toFixed(0) + ' m/s') + (suit.chute > .05 ? ' · <b style="color:#9df0a8">CHUTE</b>' : '') + (heat > 4 ? ' · <b style="color:' + (heat > 60 ? '#ff5a4a' : '#ffcf3b') + '">HEAT ' + heat.toFixed(0) + '%</b>' : '');
    evaEl.classList.remove('hidden');
  } else evaEl.classList.add('hidden');
  const showIt = running && round.on && (round.moon || round.eva || suit.o2 < 99.5);
  o2El.classList.toggle('hidden', !showIt); if (!showIt) return;
  const p = suit.inf ? 100 : suit.o2; o2Bar.style.width = p.toFixed(0) + '%'; o2Bar.style.background = p < 20 ? '#ff5a4a' : p < 45 ? '#ffcf3b' : '#7fd3ff'; o2Txt.textContent = suit.inf ? 'unlimited' : p.toFixed(0) + '%';
}, 200);
