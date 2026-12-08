// Quests, after openworldtest's rules/quests.js and rules/sidequests.js: the story is data (done/target checked every step, the compass points
// at the target), and side jobs come from people with a "!" over their heads, built from small templates with choices that cost or earn
// money and standing in each city.
import { M, V } from './world.js';
import { S, SH, Frame, part, qYaw, clamp, rr, pick, wrapA, cityAt, groundAt, toast } from './common.js';
import { drawPerson, randomLook, POSE } from './life.js';
import { bind, keyOf } from './menu.js';

const FIRST = ['Nora', 'Sam', 'Priya', 'Luca', 'Hana', 'Omar', 'Elena', 'Ben', 'Maria', 'Tom', 'Jordan', 'Alex', 'Ines', 'Kofi', 'Mei', 'Rafa'];
const LAST = ['Walker', 'Reyes', 'Okafor', 'Novak', 'Ferris', 'Park', 'Moreau', 'Dalton', 'Singh', 'Brandt', 'Hughes', 'Lindqvist'];
const nameOf = () => pick(FIRST) + ' ' + pick(LAST);

export const Q = { money: 120, rep: new Array(16).fill(0), main: 0, job: null, done: 0, givers: [], dialog: null, journal: false, condemned: null, talked: null, tut: { x: 0, z: 0, moved: 0, ran: 0, jumped: 0, punched: 0, kicked: 0 } };
const W = () => S.world;
const cityIdx = c => W().cities.indexOf(c);
const P = () => S.player;
const here = () => S.vehicle || P();
const inCity = i => { const c = cityAt(here().x, here().z, 20); return !!c && cityIdx(c) === i && S.mode !== 'inside'; };
const doorT = (b, label) => b && b.door ? { x: b.door.x + b.door.nx * 1.5, z: b.door.z + b.door.nz * 1.5, label: label || b.name, b } : null;
function nearestBuilding(city, type, from = here()) {
  let best = null, bd = 1e18;
  for (const b of S.buildings) if (b.door && b.type === type && (city < 0 || b.city === city)) { const d = (b.door.x - from.x) ** 2 + (b.door.z - from.z) ** 2; if (d < bd) { bd = d; best = b; } }
  return best;
}
function nearestVehicle(kind, parkedOnly, ok) {
  let best = null, bd = 1e18; const h = here();
  // something standing still is far easier to walk up to than a car in traffic
  for (const v of S.vehicles) if (v.kind === kind && !v.wrecked && !v.gone && !v.sink && (!parkedOnly || v.onGround !== false) && v.ai?.kind !== 'circle' && (!ok || ok(v))) {
    const moving = kind === 'car' && v.driver === 'ai';
    const d = ((v.x - h.x) ** 2 + (v.z - h.z) ** 2) * (moving ? 9 : 1); if (d < bd) { bd = d; best = v; } }
  return best ? { x: best.x, z: best.z, label: kind === 'plane' ? best.sp.name : kind === 'boat' ? 'Boat' : 'Car' } : null;
}
// a step with more than one way to do it: the nearest way is the compass target and the others show beside it (HUD line, beams, maps)
const choose = list => { const h = here(), l = list.filter(Boolean).sort((a, b) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(b.x - h.x, b.z - h.z)); return l.length ? { ...l[0], alts: l.slice(1) } : null; };
const smallBoat = () => nearestVehicle('boat', false, v => v.type === 'speed' || v.type === 'fishing' || v.type === 'sail');
const ferryPier = () => { const p = (W().piers || []).filter(q => q[3] === 0)[1]; return p ? { x: p[0] - p[2] * 80, z: p[1], label: 'Ferry pier' } : null; };
const planeT = () => { const p = nearestVehicle('plane', true); return p && { ...p, label: p.label + ' (plane)' }; };
const afloatOrAirborne = () => S.mode === 'boat' || S.mode === 'plane';
const rockNear = () => Math.hypot(here().x - W().lighthouse.x, here().z - W().lighthouse.z) < 160;
const cityT = i => { const c = W().cities[i]; return { x: c.cx, z: c.cz, label: c.name }; };
const solidShare = b => { if (!b.vox) return 1; let n = 0; for (let i = 0; i < b.vox.length; i++) if (b.vox[i] === 1) n++; return n / b.vox.length; };

// ───────────────────────── the story ─────────────────────────
// Some steps are finished by talking to a named person who is really standing in a building: walk up to them and press E.
const NORA_CAFE = () => S.buildings.find(b => b.type === 'Café' && b.city === 0 && b.door);
const TERMINAL = () => S.buildings.find(b => b.type === 'Terminal' && b.door);
const LIGHTHOUSE = () => S.buildings.find(b => b.type === 'Lighthouse' && b.door);
const CLERK_OFFICE = () => {
  const t = Q.condemned; let best = null, bd = 1e18;
  for (const b of S.buildings) if (b.door && b.city === 1 && b !== t && (b.type === 'Office' || b.type === 'Bank')) { const d = t ? Math.hypot(b.x - t.x, b.z - t.z) : 0; if (d < bd) { bd = d; best = b; } }
  return best || S.buildings.find(b => b.door && b.city === 1 && b !== t);
};
const towerDown = () => !!Q.condemned && solidShare(Q.condemned) < .55;
const converse = (id, lines, opts) => say(lines, null, opts.map(([t, f]) => [t, () => { Q.talked = id; f(); }]));
const TALK = {
  nora: () => converse('nora', ['Nora: "You made it! Welcome to the islands."', 'Nora: "Your interview is at the Northfield airport terminal. My car is in the shop, but nobody here minds if you borrow one."'],
    [['Borrow a car? Really?', () => say(['Nora: "Everyone does it. Just keep it out of the harbour, and out of the way of the police."'])], ['Thanks, cousin.', () => {}]]),
  recruiter: () => converse('recruiter', ['Recruiter: "You must be the courier applicant. Take a seat. Well, stand. We are short on chairs."', 'Recruiter: "A courier pilot? The job is yours, if you can actually fly."'],
    [['How do I start?', () => say(['Recruiter: "Go out the airside door at the back of this room: a trainer is parked right outside. Throttle up, hold her straight, and at about 100 km/h ease back on the stick. Gently."'])], ['Understood.', () => {}]]),
  keeper: () => converse('keeper', ['Keeper: "Welcome to Lighthouse Rock. Few come out here. Mesa Ridge sends me parcels and gossip."', 'Keeper: "Mesa Ridge has a condemned tower nobody dares touch. The council pays well to have it gone."', 'Keeper: "Take my old flare launcher. It does rather more than flares now. Press ' + keyOf('launcher') + ' to carry it."'],
    [['Is it safe?', () => say(['Keeper: "Safer than the tower."'])], ['Thanks.', () => {}]]),
  clerk: () => converse('clerk', ['Clerk: "The tower is down? We watched it from the window. Cleanest demolition we have seen."', 'Clerk: "The islands are yours. People with a ! over their heads always have work. Press J for your jobs and standing."'],
    [['Any advice?', () => say(['Clerk: "Do honest work in a town and it trusts you. Wreck it and nobody will hire you."'])], ['Good to know.', () => {}]]),
};
const GREET = { nora: 'Good to see you again. Go on, get on with that interview.', recruiter: 'Plenty of parcels to fly. Come back when you are ready.', keeper: 'The sea is quiet today. Mind the rocks.', clerk: 'Thank you again for the tower.' };
const NPC_LOOK = {
  nora: { fem: true, age: 1, shirt: [.95, .55, .2], hair: [.15, .08, .05], hs: 2, dress: false, h: .97 },
  recruiter: { fem: false, age: 1, shirt: [.2, .3, .5], pants: [.12, .12, .15], specs: true, belt: true },
  keeper: { fem: false, age: 2, shirt: [.2, .3, .35], hair: [.82, .82, .84], beard: true, cap: true, stoop: .08, h: .95 },
  clerk: { fem: true, age: 1, shirt: [.5, .12, .25], pants: [.15, .15, .2], specs: true },
};
const npcOn = m => !!(m && m.npc && m.npc.needs?.() !== false);
// called when a building is built: the person this step wants to meet, if this is their building
export function questNpcFor(b) {
  const m = MAIN[Q.main]; if (!npcOn(m)) return null;
  return m.npc.building() === b ? { id: m.npc.id, name: m.npc.name, look: NPC_LOOK[m.npc.id] } : null;
}
export const questMarker = p => { const m = MAIN[Q.main]; return npcOn(m) && p.quest === m.npc.id; };
export function talkQuest(p) {
  const m = MAIN[Q.main];
  if (npcOn(m) && p.quest === m.npc.id) TALK[p.quest](); else say([p.name + ': "' + (GREET[p.quest] || 'Hello.') + '"']);
}
const T = () => Q.tut, tick = b => b ? '✓' : '○';
const MAIN = [
  { title: 'First Steps', hint: 'Move with the forward/back/left/right keys, hold Shift to run, tap Space to jump. Look around with the mouse.',
    get goal() { const t = T(); return `Walk ${tick(t.moved >= 12)}  Run ${tick(t.ran >= 1.5)}  Jump ${tick(t.jumped)}`; },
    target: () => null, done: () => T().moved >= 12 && T().ran >= 1.5 && T().jumped > 0, reward: 20,
    after: ['Nora (text): "Good, you can walk. Fights happen on these islands, so learn to throw a punch."'] },
  { title: 'Street Wise', hint: 'Click to punch, ' + keyOf('kick') + ' or right-click to kick. Pick a fight only when you must: people will hit back.',
    get goal() { const t = T(); return `Punch ${tick(t.punched)}  Kick ${tick(t.kicked)}`; },
    target: () => null, done: () => T().punched > 0 && T().kicked > 0, reward: 30,
    after: ['Nora (text): "Now come find me. I am at a café in Port Calder."'] },
  { title: 'Coffee with Nora', goal: 'Your cousin Nora is waiting at a café in Port Calder.', hint: 'Walk to the café door and press E. Nora is inside: walk up to her and press E to talk.',
    npc: { id: 'nora', name: 'Nora', building: NORA_CAFE },
    target: () => doorT(NORA_CAFE(), 'Café, Port Calder'), done: () => Q.talked === 'nora', reward: 50 },
  { title: 'Borrow a Car', goal: 'Get behind the wheel of any car.', hint: 'Stand by a car and press F. You can take one out of traffic too.',
    target: () => nearestVehicle('car'), done: () => S.mode === 'car', reward: 0 },
  { title: 'Highway North', goal: 'Drive up the highway to Northfield.', hint: 'W and S drive, A and D steer, Space is the handbrake.',
    target: () => (S.mode === 'foot' && Math.hypot(here().x - W().cities[2].cx, here().z - W().cities[2].cz) > 500 ? { ...nearestVehicle('car'), label: 'Get a car' } : cityT(2)), done: () => inCity(2), reward: 100 },
  { title: 'The Interview', goal: 'Go to the airport terminal for your interview.', hint: 'The terminal is on the apron north of Northfield.',
    npc: { id: 'recruiter', name: 'Recruiter', building: TERMINAL },
    target: () => doorT(TERMINAL(), 'Airport terminal'), done: () => Q.talked === 'recruiter', reward: 150 },
  { title: 'First Flight', get goal() { return S.mode === 'inside' ? 'Out through the airside door at the back of the terminal: a trainer is waiting on the apron.' : 'Take a plane up above 150 metres.'; },
    hint: 'Walk to the airside door at the back of the terminal (E): the trainer is parked right outside. F to climb in, Shift opens the throttle. Past about 100 km/h, hold S to lift the nose. Q/E steer on the ground.',
    target: () => (S.mode === 'plane' ? null : nearestVehicle('plane', true)), done: () => S.mode === 'plane' && S.vehicle.y - groundAt(S.vehicle.x, S.vehicle.z) > 150, reward: 200 },
  { title: 'Landing Practice', goal: 'Bring the plane back down and stop on the runway.', hint: 'The gauge shows a landing guide near the airport: line up with the runway, stay on the 3 degree slope, idle the throttle and flare, then hold Space to brake.',
    target: () => { const A = W().airport; return { x: A.x, z: A.z, label: 'Runway' }; },
    done: () => { if (S.mode !== 'plane') return false; const v = S.vehicle, A = W().airport; return v.onGround && v.speed < 4 && Math.abs(v.z - A.z) < A.wid / 2 + 4 && Math.abs(v.x - A.x) < A.len / 2 + 20; }, reward: 200,
    after: ['Recruiter (on the radio): "Clean touchdown. You will do for a courier pilot."', 'Recruiter: "Mesa Ridge has been asking for parcels. Fly, sail or drive over there, your choice."'] },
  { title: 'Across the Water', get goal() { return afloatOrAirborne() ? 'Head for Mesa Ridge, east across the strait.' : 'Mesa Ridge is across the strait: take the ferry or a boat from the Port Calder piers, or fly a plane.'; },
    hint: 'Three ways over: a plane (any parked one), a boat from the Port Calder piers (F to board, W to go), or the ferry from the middle pier. The nearest way is the compass target; the others are listed beside it.',
    target: () => (afloatOrAirborne() ? cityT(1) : choose([ferryPier(), smallBoat() && { ...smallBoat(), label: 'Boat' }, planeT()])), done: () => inCity(1), reward: 200,
    after: ['A text from Nora: "Mesa Ridge! There is a lighthouse on a separate islet far to the south-east. You will need a boat or a plane to reach it. The keeper knows everyone."'] },
  { title: 'The Keeper', get goal() { return rockNear() || afloatOrAirborne() ? 'Go to the lighthouse and talk to the keeper.' : 'Lighthouse Rock is a separate islet far south-east of Mesa Ridge: get a boat from the Mesa Ridge piers, or a plane.'; },
    hint: 'No road reaches Lighthouse Rock. Take a boat from the Mesa Ridge piers (F, then W) or a plane and head south-east. The keeper is inside: press E at the door, then walk up and talk.',
    npc: { id: 'keeper', name: 'Keeper', building: LIGHTHOUSE },
    target: () => (rockNear() || afloatOrAirborne() ? doorT(LIGHTHOUSE(), 'Lighthouse') : choose([smallBoat() && { ...smallBoat(), label: 'Boat for the rock' }, planeT(), { x: W().lighthouse.x, z: W().lighthouse.z, label: 'Lighthouse Rock (across the water)' }])), done: () => Q.talked === 'keeper', reward: 250,
    give: () => { S.arms.launcher = true; } },
  { title: 'Condemned', get goal() { return towerDown() ? 'Report to the clerk at the council office in Mesa Ridge.' : 'Bring down the condemned tower in Mesa Ridge.'; },
    hint: 'Rockets (click) take floors out. Once enough is gone, the rest comes down. Then go and tell the clerk.',
    npc: { id: 'clerk', name: 'Clerk', building: CLERK_OFFICE, needs: towerDown },
    target: () => towerDown() ? doorT(CLERK_OFFICE(), 'Council office') : Q.condemned && { x: Q.condemned.x + Q.condemned.nx * V / 2, z: Q.condemned.z + Q.condemned.nz * V / 2, label: 'Condemned tower', b: Q.condemned, red: true },
    done: () => towerDown() && Q.talked === 'clerk', reward: 500 },
  { title: 'Gun Shop', goal: 'Buy a weapon at a gun shop.', hint: 'Every town has a Gun Shop (open 8 am to 10 pm). Inside, stand at the counter and press E. Switch weapons with ' + keyOf('bat') + ' to ' + keyOf('smg') + '. Crimes only count when somebody sees them; police chase from one star up.',
    target: () => { let b = null, bd = 1e9; for (const x of S.buildings) if (x.type === 'Gun Shop') { const d = Math.hypot(x.x - here().x, x.z - here().z); if (d < bd) { bd = d; b = x; } } return doorT(b, 'Gun Shop'); },
    done: () => !!(S.arms.bat || S.arms.pistol || S.arms.shotgun || S.arms.smg), reward: 0,
    after: ['Shopkeeper: "Keep it holstered in town. Nobody likes a show-off, least of all the police."'] },
];

// ───────────────────────── side jobs ─────────────────────────
const TPL = {
  courier: g => {
    const others = S.buildings.filter(b => b.door && !b.vox && b.city >= 0 && b !== g.home && Math.hypot(b.door.x - g.x, b.door.z - g.z) > 150);
    const b = pick(others); if (!b) return null;
    const dist = Math.hypot(b.door.x - g.x, b.door.z - g.z), far = b.city !== g.city;
    return { kind: 'courier', title: 'Parcel for ' + b.name, b, pay: Math.round(60 + dist * .12 + (far ? 120 : 0)), secs: Math.round(90 + dist / 9),
      ask: `"This parcel has to reach ${b.name}${far ? ' over in ' + W().cities[b.city].name : ''}. Can you be quick?"`,
      twist: Math.random() < .35 ? { text: 'The parcel is ticking softly. The note on it says DO NOT OPEN.', opts: [['Deliver it anyway', 1, -2], ['Open it', .5, 3, 'Inside: an alarm clock and a very rude birthday card.'], ['Throw it in the sea', 0, -6, 'Somebody will be very upset about this.']] } : null };
  },
  taxi: g => {
    const dests = [...W().cities.map((c, i) => ({ x: c.cx + rr(-60, 60), z: c.cz + rr(-60, 60), label: c.name, city: i })), { x: W().airport.x, z: W().airport.apron.z1 + 20, label: 'the airport', city: 2 }]
      .filter(d => Math.hypot(d.x - g.x, d.z - g.z) > 250 && (W().cities[d.city].isle === W().cities[g.city].isle));
    const d = pick(dests); if (!d) return null;
    const dist = Math.hypot(d.x - g.x, d.z - g.z);
    return { kind: 'taxi', title: 'Lift to ' + d.label, d, pay: Math.round(50 + dist * .14), secs: Math.round(60 + dist / 11),
      ask: `"I need a lift to ${d.label}, and I am already late. Got wheels?"` };
  },
  demo: g => {
    if (!S.arms?.launcher) return null;                // you need something heavier than fists
    const c = W().cities[g.city];
    const list = S.buildings.filter(b => b.city === g.city && !b.vox && b.mat === M.FACADE && b !== Q.condemned && b.ny >= 4 && b.nx <= 4);
    const b = pick(list); if (!b) return null;
    const nm = b.name || 'the old ' + (b.type || 'tower block').toLowerCase();
    return { kind: 'demo', title: 'Demolish ' + nm, b, pay: 160 + b.ny * 12, repCost: -4,
      ask: `"${nm[0].toUpperCase() + nm.slice(1)} is coming down for a new park. Crews quoted us months. You look... efficient."` };
  },
  run: g => {
    const spots = [{ x: W().lighthouse.x, z: W().lighthouse.z, label: 'Lighthouse Rock' }, { x: W().airport.x, z: W().airport.z, label: 'the runway' }, ...W().cities.map(c => ({ x: c.cx, z: c.cz, label: c.name + ' fountain' }))]
      .filter(s => Math.hypot(s.x - g.x, s.z - g.z) > 400);
    const d = pick(spots); if (!d) return null;
    const dist = Math.hypot(d.x - g.x, d.z - g.z);
    return { kind: 'run', title: 'Beat the clock to ' + d.label, d, pay: Math.round(80 + dist * .08), secs: Math.round(30 + dist / 22),
      ask: `"I bet you cannot reach ${d.label} in ${Math.round(30 + dist / 22)} seconds. Any way you like. Car, boat, plane."` };
  },
};
function newOffer(g) {
  for (let k = 0; k < 6; k++) { const o = TPL[pick(Object.keys(TPL))](g); if (o) { g.offer = o; return; } }
}

// ───────────────────────── setup ─────────────────────────
export function initQuests() {
  S.questNpcFor = questNpcFor; S.questMarker = questMarker;
  // the condemned tower: the tallest office or flats in Mesa Ridge
  let best = null; for (const b of S.buildings) if (b.city === 1 && b.mat === M.FACADE && b.door && b.nx <= 4 && (!best || b.ny > best.ny)) best = b;
  if (best && best.ny < 8) { best.ny = 10; best.top = best.y0 + best.ny * V; }       // make it worth the trip
  Q.condemned = best; if (best) { best.condemned = true; best.name = 'Condemned tower'; best.sign = [1, .15, .1]; }
  // three job-givers per city, standing at street corners
  W().cities.forEach((c, ci) => {
    if (c.noWork) return;                                               // Cindermoor offers nothing
    for (let k = 0; k < (c.R < 2 ? 2 : 3); k++) {
      const bx = (Math.random() * c.R * 2 | 0), bz = (Math.random() * c.R * 2 | 0);
      const x = c.x0 + bx * 48 + (Math.random() < .5 ? 7 : 41), z = c.z0 + bz * 48 + (Math.random() < .5 ? 7 : 41);
      const g = randomLook({ x, z, y: c.y + .1, yaw: rr(0, 6.28), city: ci, name: nameOf(), ph: rr(0, 6) }, true);
      newOffer(g); Q.givers.push(g);
    }
  });
  S.onBuildingDamaged = b => { if (b.city >= 0 && !b.repHit) { b.repHit = true; if (b !== Q.condemned && !(Q.job?.kind === 'demo' && Q.job.b === b)) addRep(b.city, -3); } };
  buildUi();
  announce();
}
function addRep(c, n) { Q.rep[c] = clamp(Q.rep[c] + n, -100, 100); }
const pay = (n, why) => { Q.money += n; if (n) toast(`${why}  +$${n}`, 3, 'good'); };

// ───────────────────────── every frame ─────────────────────────
let checkT = 0;
export function stepQuests(dt) {
  checkT -= dt;
  const tick = checkT <= 0; if (tick) checkT = .25;
  const m = MAIN[Q.main];
  if (m && !Q.dialog && tick) {
    if (m.done()) {
      Q.main++; Q.talked = null; pay(m.reward, m.title + ' complete'); m.give?.();
      if (m.after) say(m.after, () => announce()); else announce();
    }
  }
  const j = Q.job;
  if (j) {
    if (j.secs) { j.left -= dt; if (j.left <= 0) return failJob('Out of time'); }
    if (j.kind === 'courier' && S.inside === j.b) finishJob();
    else if (j.kind === 'taxi') {
      if (!j.picked) { if (S.mode === 'car') { j.picked = true; toast(`${j.giver.name} jumps in`, 2); } }
      else if (S.mode !== 'car' && S.mode !== 'inside') { if (!j.warned) { j.warned = true; toast('Your passenger waits by the car… get back in', 3); } }
      else if (S.vehicle && Math.hypot(S.vehicle.x - j.d.x, S.vehicle.z - j.d.z) < 35 && S.vehicle.speed < 3) {
        j.giver.x = S.vehicle.x + 3; j.giver.z = S.vehicle.z; j.giver.y = groundAt(j.giver.x, j.giver.z); j.giver.city = cityIdx(cityAt(j.giver.x, j.giver.z, 30)) ; if (j.giver.city < 0) j.giver.city = 2;
        finishJob();
      }
    } else if (j.kind === 'demo' && tick && solidShare(j.b) < .5) finishJob();
    else if (j.kind === 'run' && Math.hypot(here().x - j.d.x, here().z - j.d.z) < 45) finishJob();
  }
  for (const g of Q.givers) g.ph += dt;
}
function finishJob() {
  const j = Q.job; Q.job = null; Q.done++;
  const bonus = Math.max(0, Math.round((j.left || 0) * .5));
  if (j.twist && j.kind === 'courier') {
    return say([j.twist.text], null, j.twist.opts.map(([t, mul, rep, after]) => [t, () => {
      pay(Math.round((j.pay + bonus) * mul), j.title); addRep(j.giver.city, rep);
      if (after) setTimeout(() => toast(after, 3.5), 900);
    }]));
  }
  pay(j.pay + bonus, j.title + (bonus ? ` (quick: +$${bonus})` : ''));
  addRep(j.giver.city, j.kind === 'demo' ? j.repCost : 3);
  j.giver.taken = false; newOffer(j.giver);
}
function failJob(why) {
  const j = Q.job; Q.job = null;
  toast(`${j.title}: ${why}`, 3, 'bad'); addRep(j.giver.city, -2);
  j.giver.taken = false; newOffer(j.giver);
}

// what the compass points at: the job first, else the story
export function questTarget() {
  const j = Q.job;
  if (j) {
    if (j.kind === 'courier') return doorT(j.b, j.b.name);
    if (j.kind === 'taxi') return j.picked ? { x: j.d.x, z: j.d.z, label: 'Drop-off: ' + j.d.label } : nearestVehicle('car');
    if (j.kind === 'demo') return { x: j.b.x + j.b.nx * V / 2, z: j.b.z + j.b.nz * V / 2, label: j.b.name, red: true, b: j.b };
    if (j.kind === 'run') return { x: j.d.x, z: j.d.z, label: j.d.label };
  }
  const m = MAIN[Q.main];
  return m ? m.target() : null;
}
export const questLine = () => {
  const j = Q.job;
  if (j) return { title: j.title, goal: j.kind === 'taxi' && !j.picked ? 'Get a car for your passenger.' : j.kind === 'courier' ? `Take the parcel into ${j.b.name}.` : j.kind === 'demo' ? 'Bring it down.' : j.kind === 'taxi' ? 'Drive to the drop-off and stop.' : 'Get there before the clock runs out.', left: j.secs ? j.left : 0 };
  const m = MAIN[Q.main];
  if (m) { const talk = npcOn(m) && S.inside && S.inside === m.npc.building(); return { title: m.title, goal: talk ? 'Talk to ' + m.npc.name + ' (' + keyOf('interact') + ')' : m.goal, left: 0, talk }; }
  return { title: 'Free roam', goal: 'People with a ! over their heads have work.', left: 0 };
};

// ───────────────────────── GPS: the road route to the target ─────────────────────────
let adj = null, NODES = null, routeT = 0, routeFor = null;
export let route = null;                       // [x0, z0, x1, z1, …] from you to the target, along roads
function nearestNode(x, z, max = 160) {
  let best = -1, bd = max * max;
  for (let i = 0; i < NODES.length / 3; i++) { const d = (NODES[i * 3] - x) ** 2 + (NODES[i * 3 + 2] - z) ** 2; if (d < bd) { bd = d; best = i; } }
  return best;
}
function astar(a, b) {
  const n = NODES.length / 3, g = new Float32Array(n).fill(1e18), from = new Int32Array(n).fill(-1), open = [a], done = new Uint8Array(n);
  const hx = NODES[b * 3], hz = NODES[b * 3 + 2], h = i => Math.hypot(NODES[i * 3] - hx, NODES[i * 3 + 2] - hz);
  g[a] = 0;
  while (open.length) {
    let bi = 0; for (let k = 1; k < open.length; k++) if (g[open[k]] + h(open[k]) < g[open[bi]] + h(open[bi])) bi = k;
    const u = open.splice(bi, 1)[0]; if (u === b) break; if (done[u]) continue; done[u] = 1;
    for (const v of adj[u]) { const c = g[u] + Math.hypot(NODES[u * 3] - NODES[v * 3], NODES[u * 3 + 2] - NODES[v * 3 + 2]); if (c < g[v]) { g[v] = c; from[v] = u; open.push(v); } }
  }
  if (from[b] < 0 && a !== b) return null;
  const path = []; for (let i = b; i >= 0; i = i === a ? -1 : from[i]) path.push(i);
  return path.reverse();
}
export function updateRoute(dt) {
  routeT -= dt;
  const t = questTarget(), h = here();
  if (!t || S.mode === 'inside' || S.mode === 'plane' || S.mode === 'boat' || S.mode === 'swim') { route = null; return; }
  if (routeT > 0 && routeFor && Math.hypot(routeFor[0] - t.x, routeFor[1] - t.z) < 20) {
    if (route) { route[0] = h.x; route[1] = h.z; } return;
  }
  routeT = 1.5; routeFor = [t.x, t.z];
  if (!adj) { NODES = W().roadNodes; adj = Array.from({ length: NODES.length / 3 }, () => []); const E = W().roadEdges; for (let e = 0; e < E.length; e += 2) { adj[E[e]].push(E[e + 1]); adj[E[e + 1]].push(E[e]); } }
  if (Math.hypot(t.x - h.x, t.z - h.z) < 60) { route = null; return; }
  const a = nearestNode(h.x, h.z), b = nearestNode(t.x, t.z, 400);
  const path = a >= 0 && b >= 0 ? astar(a, b) : null;
  if (!path) { route = null; return; }
  // the nearest junction is often behind you: skip it when you are already on the way to the next one
  const dn = (i, x, z) => Math.hypot(NODES[i * 3] - x, NODES[i * 3 + 2] - z);
  while (path.length > 1 && dn(path[1], h.x, h.z) < dn(path[1], NODES[path[0] * 3], NODES[path[0] * 3 + 2])) path.shift();
  route = [h.x, h.z]; for (const i of path) route.push(NODES[i * 3], NODES[i * 3 + 2]); route.push(t.x, t.z);
}

// ───────────────────────── people with work ─────────────────────────
export function giverNear(x, z, r = 2.6) {
  for (const g of Q.givers) if (!g.taken && Math.abs(g.x - x) < r && Math.abs(g.z - z) < r && S.mode === 'foot') return g;
  return null;
}
export function talkTo(g) {
  if (Q.job) return say([`${g.name}: "You look busy already. Finish your job first."`]);
  if (Q.rep[g.city] <= -25) return say([`${g.name}: "You are the one wrecking ${W().cities[g.city].name}. I do not work with vandals."`]);
  const o = g.offer; if (!o) { newOffer(g); return; }
  const mul = 1 + Math.max(0, Q.rep[g.city]) / 100;
  const payNow = Math.round(o.pay * mul);
  say([`${g.name}: ${o.ask}`, `Pays $${payNow}${o.secs ? `, if you make it in ${Math.floor(o.secs / 60)}:${String(o.secs % 60).padStart(2, '0')}` : ''}.${o.kind === 'demo' ? ' The neighbours will not love you for it.' : ''}`], null,
    [['Accept', () => { Q.job = { ...o, pay: payNow, giver: g, left: o.secs || 0 }; g.taken = o.kind === 'taxi'; toast('Job taken: ' + o.title, 2.5, 'good'); }],
     ['Not now', () => {}]]);
}
const F = new Frame(), _q = [0, 0, 0, 1];
export function drawQuests(buf, sh, cx, cz) {
  for (const g of Q.givers) {
    if (g.taken) continue;
    const d = Math.hypot(g.x - cx, g.z - cz); if (d > 260) continue;
    const near = d < 18;
    drawPerson(buf, sh, g.x, g.y, g.z, near ? Math.atan2(cx - g.x, cz - g.z) : g.yaw, near ? POSE.WAVE : POSE.IDLE, g.ph, g, d);
    const bob = Math.sin(g.ph * 3) * .12, col = Q.rep[g.city] <= -25 ? [.6, .2, .15] : Q.job ? [.5, .5, .45] : [1, .82, .15];
    buf.axis(g.x, g.y + 2.55 + bob, g.z, M.EMIT, .16, .5, .16, col[0], col[1], col[2], 0, SH.CAPY);
    buf.axis(g.x, g.y + 2.12 + bob, g.z, M.EMIT, .16, .16, .16, col[0], col[1], col[2], 0, SH.ELL);
  }
  // a beacon over the target: a tall soft column of light you can find from anywhere
  const t = questTarget();
  if (t && S.mode !== 'inside') {
    const gy = t.b ? t.b.y0 : groundAt(t.x, t.z), c = t.red ? [1, .2, .15] : Q.job ? [.3, .85, 1] : [1, .85, .3];
    buf.axis(t.x, gy + 160, t.z, M.GLOW, 2.2, 320, 2.2, c[0], c[1], c[2], .55, SH.CYLY);          // translucent, thickest down the middle
    buf.axis(t.x, gy + .15, t.z, M.GLOW, 4.2, .3, 4.2, c[0], c[1], c[2], .8, SH.CYLY);
    for (const a of t.alts || []) {                                                                // the other ways to do the step: thinner, cooler beams
      const ay = groundAt(a.x, a.z);
      buf.axis(a.x, ay + 50, a.z, M.GLOW, 1.2, 100, 1.2, .45, .85, 1, .4, SH.CYLY); buf.axis(a.x, ay + .15, a.z, M.GLOW, 2.6, .3, 2.6, .45, .85, 1, .7, SH.CYLY);
    }
  }
}

// ───────────────────────── dialogue, journal, compass ─────────────────────────
let ui = null;
function buildUi() {
  const css = document.createElement('style');
  css.textContent = `#qbox{position:fixed;left:50%;top:12px;transform:translateX(-50%);background:rgba(14,18,24,.72);border-radius:10px;padding:7px 14px 8px;min-width:260px;max-width:min(560px,70vw);text-align:center;z-index:5;pointer-events:none}
  #qbox b{color:#ffcf6b;font-size:14px}#qbox .g{font-size:12.5px;color:#d9d4c8;margin-top:2px}#qbox .c{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:4px;font:12px ui-monospace,monospace;color:#b9b4a8}
  #qbox .arr{width:22px;height:22px;display:inline-block;transition:transform .08s linear}#qbox .tm{color:#ff8b7b;font-weight:700}
  #money{position:fixed;right:18px;top:96px;z-index:5;font-weight:800;font-size:18px;color:#9df0a8;text-shadow:0 1px 3px #000;pointer-events:none}
  #dlg{position:fixed;left:50%;bottom:9%;transform:translateX(-50%);width:min(640px,92vw);background:rgba(16,21,29,.94);border:1px solid #3a4a60;border-radius:12px;padding:16px 18px;z-index:8}
  #dlg p{margin:0 0 8px;line-height:1.45}#dlg .o{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}#dlg .o span{background:#253244;border:1px solid #3a4a60;border-radius:7px;padding:6px 12px}#dlg kbd{color:#ffcf6b;font-weight:700;margin-right:6px}
  #jrn{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(520px,92vw);background:rgba(16,21,29,.95);border:1px solid #3a4a60;border-radius:12px;padding:18px 22px;z-index:8;line-height:1.5}
  #jrn h3{margin:0 0 8px}#jrn .r{display:flex;justify-content:space-between;border-bottom:1px solid #263142;padding:3px 0}#jrn .hint{color:#b9b4a8;font-size:13px;margin-top:8px}`;
  document.head.append(css);
  const mk = (id, cls) => { const e = document.createElement('div'); e.id = id; if (cls) e.className = cls; document.body.append(e); return e; };
  ui = { box: mk('qbox'), money: mk('money'), dlg: mk('dlg'), jrn: mk('jrn') };
  ui.dlg.style.display = ui.jrn.style.display = 'none';
  ui.box.innerHTML = '<b></b><div class="g"></div><div class="c"><svg class="arr" viewBox="0 0 24 24"><path d="M12 2 L20 20 L12 15 L4 20 Z" fill="#ffcf6b" stroke="#000" stroke-width="1"/></svg><span class="d"></span><span class="tm"></span></div>';
  ui.t = ui.box.querySelector('b'); ui.g = ui.box.querySelector('.g'); ui.arr = ui.box.querySelector('.arr'); ui.d = ui.box.querySelector('.d'); ui.tm = ui.box.querySelector('.tm');
  addEventListener('keydown', e => {
    if (Q.dialog) {
      const opts = Q.dialog.opts, n = +e.key;
      if (Q.dialog.page < Q.dialog.lines.length - 1) { if (e.code === 'Space' || e.code === 'Enter' || bind.interact.includes(e.code) || n === 1) { Q.dialog.page++; render(); } }
      else if (opts && n >= 1 && n <= opts.length) { const f = opts[n - 1][1]; closeDialog(); f(); }
      else if (!opts && (e.code === 'Space' || e.code === 'Enter' || bind.interact.includes(e.code) || n === 1)) closeDialog();
      e.stopImmediatePropagation(); e.preventDefault();
    }
  }, true);
}
export function say(lines, then, opts = null) { Q.dialog = { lines, opts, then, page: 0 }; render(); }
function closeDialog() { const d = Q.dialog; Q.dialog = null; ui.dlg.style.display = 'none'; if (d && d.then) d.then(); }
function render() {
  const d = Q.dialog; if (!d) return;
  const last = d.page >= d.lines.length - 1;
  ui.dlg.style.display = 'block';
  ui.dlg.innerHTML = `<p>${d.lines[d.page]}</p><div class="o">${last && d.opts ? d.opts.map((o, i) => `<span><kbd>${i + 1}</kbd>${o[0]}</span>`).join('') : `<span><kbd>${keyOf('interact')}</kbd>Continue</span>`}</div>`;
}
function announce() {
  const m = MAIN[Q.main];
  if (m) toast('New: ' + m.title + (m.hint ? '<br><span style="font-weight:400;font-size:13px">' + m.hint + '</span>' : ''), 6);
}
export const dialogOpen = () => !!Q.dialog;
export function toggleJournal() {
  Q.journal = !Q.journal; ui.jrn.style.display = Q.journal ? 'block' : 'none';
  if (!Q.journal) return;
  const m = MAIN[Q.main], j = Q.job;
  const rep = v => v >= 25 ? 'Respected' : v >= 8 ? 'Liked' : v > -8 ? 'Neutral' : v > -25 ? 'Disliked' : 'Unwelcome';
  ui.jrn.innerHTML = `<h3>Journal</h3>
    <div class="r"><span>Story</span><span>${m ? m.title : 'Finished'} (${Math.min(Q.main, MAIN.length)}/${MAIN.length})</span></div>
    <div class="r"><span>Job</span><span>${j ? j.title : 'none (find a !)'}</span></div>
    <div class="r"><span>Jobs done</span><span>${Q.done}</span></div><div class="r"><span>Money</span><span>$${Q.money}</span></div>
    ${W().cities.map((c, i) => `<div class="r"><span>${c.name}</span><span>${rep(Q.rep[i])} (${Q.rep[i]})</span></div>`).join('')}
    <div class="hint">${m?.hint || 'Damage a city and its people stop offering you work. Jobs done well earn its trust and better pay.'}${j ? '<br>Press J and then X to drop the current job.' : ''}</div>`;
}
export function dropJob() { if (Q.job && Q.journal) { failJob('Dropped'); toggleJournal(); } }
export function questHud(camYaw) {
  const line = questLine(), t = questTarget();
  if (ui.t._v !== line.title) { ui.t._v = line.title; ui.t.textContent = line.title; }
  if (ui.g._v !== line.goal) { ui.g._v = line.goal; ui.g.textContent = line.goal; }
  const h = S.mode === 'inside' ? null : here();
  if (t && h) {
    const d = Math.hypot(t.x - h.x, t.z - h.z), rel = wrapA(Math.atan2(t.x - h.x, t.z - h.z) - camYaw);
    ui.arr.style.transform = `rotate(${-rel}rad)`; ui.arr.style.visibility = 'visible';
    const dist = (x, z) => { const q = Math.hypot(x - h.x, z - h.z); return q > 1000 ? (q / 1000).toFixed(1) + ' km' : Math.round(q) + ' m'; };
    const txt = dist(t.x, t.z) + ' · ' + t.label + (t.alts && t.alts.length ? '   or   ' + t.alts.map(a => a.label + ' ' + dist(a.x, a.z)).join('   or   ') : '');
    if (ui.d._v !== txt) { ui.d._v = txt; ui.d.textContent = txt; }
  } else { ui.arr.style.visibility = 'hidden'; const txt = S.mode === 'inside' && line.talk ? 'Find them in this room' : S.mode === 'inside' && t ? (S.inside && S.inside.door2 && MAIN[Q.main]?.title === 'First Flight' ? `Airside door at the back of the room (${keyOf('interact')}), the trainer is outside` : `Leave the building (${keyOf('interact')} at the door)`) : ''; if (ui.d._v !== txt) { ui.d._v = txt; ui.d.textContent = txt; } }
  const tm = line.left ? `${Math.floor(line.left / 60)}:${String(Math.floor(line.left % 60)).padStart(2, '0')}` : '';
  if (ui.tm._v !== tm) { ui.tm._v = tm; ui.tm.textContent = tm; }
  const mt = '$' + Q.money;
  if (ui.money._v !== mt) { ui.money._v = mt; ui.money.textContent = mt; }
}
export function showQuestUi(on) { if (ui) ui.box.style.display = ui.money.style.display = on ? '' : 'none'; }
