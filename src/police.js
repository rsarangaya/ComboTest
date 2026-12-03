// Law and order: crimes raise heat, heat sets a wanted level (1-5 stars), patrol cars respond and chase,
// officers step out and arrest you. Break line of sight for a while, change vehicles or duck inside to lose them.
import { S, toast } from './common.js';
import { hooks } from './city.js';
import { spawnPatrol, spawnOfficer, stepPatrolCars, witnessCount } from './life.js';
import { room } from './interior.js';

const STARS = [0, 10, 35, 70, 110, 160];           // heat needed for each wanted level
const MAX_HEAT = 200;
let witnessed = -99, heat = 0, level = 0, unseen = 0, dispatchT = 0, hold = 0, seenVeh = null, el = null, label = null, lastShown = -1;

export function initPolice() {
  S.wanted = 0; S.heat = 0; S.copTouch = 0;
  el = document.getElementById('wanted');
  // a crime only counts when somebody saw it: a civilian or driver with a clear line, someone in the room, or police already on your tail
  S.crime = (amt, skip = null) => {
    const P = S.player, tv = S.vehicle || P;
    if (S.mode === 'plane' && P.y > 150) return;
    let n;
    if (S.mode === 'inside') n = room.people.reduce((a, q) => a + (q.act !== 'down' && Math.hypot(q.x - P.x, q.z - P.z) < 18 ? 1 : 0), 0);
    else n = witnessCount(tv.x, (tv.y || 0) + 1.4, tv.z, 34, skip);
    if (!n && !(level > 0 && unseen < 10)) return;
    if (!level && heat <= 0) witnessed = S.t;
    heat = Math.min(MAX_HEAT, heat + amt); unseen = 0; seenVeh = S.vehicle;
  };
  hooks.explosion.push((x, y, z, power, from) => { if (from === null || from === S.vehicle) S.crime(14); });
  S.setHeat = h => { heat = h; };                  // for tests and cheats
}

const levelOf = h => { let l = 0; for (let i = 1; i < STARS.length; i++) if (h >= STARS[i]) l = i; return l; };

function show() {
  if (!el || lastShown === level) return;
  lastShown = level;
  if (!level) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.firstElementChild.textContent = '★'.repeat(level) + '☆'.repeat(5 - level);
}

export function stepPolice(dt) {
  const P = S.player;
  S.heat = heat;
  const newLevel = levelOf(heat);
  if (newLevel !== level) {
    const was = level; level = newLevel; S.wanted = level; show();
    if (was === 0 && level > 0) toast('Wanted! The police are after you', 3, 'bad');
    if (was > 0 && level === 0) {
      toast('You lost them. Wanted level cleared', 3);
      for (const c of S.vehicles) if (c.ai && c.ai.chase) { c.ai.chase = false; c.ai.hold = false; }
    }
  }
  if (!level) { unseen = 0; if (heat > 0) heat = Math.max(0, heat - 2 * dt); return; }
  const inside = S.mode === 'inside';
  const tv = S.vehicle || P, px = tv.x, pz = tv.z;
  const cars = stepPatrolCars();
  let chasers = 0, seen = false, closest = 1e9, nearSlow = null;
  const slow = (S.vehicle ? S.vehicle.speed : Math.hypot(P.vx || 0, P.vz || 0)) < 4;
  for (const c of cars) {
    const d = Math.hypot(c.x - px, c.z - pz);
    if (!c.ai.chase && d < 160 && !inside) { c.ai.chase = true; c.ai.hold = false; c.ai.tx = px; c.ai.tz = pz; }
    if (!c.ai.chase) continue;
    chasers++;
    if (d < 130 && !inside && S.mode !== 'plane') seen = true;
    if (d < closest) closest = d;
    // a car that has caught up stops and its officers get out
    if (d < 30 && slow && !c.ai.copOut && Math.abs(c.y - tv.y) < 5) {
      c.ai.copOut = true; c.ai.hold = true; spawnOfficer(c); if (level > 2) spawnOfficer({ x: c.x - 2, z: c.z, y: c.y, yaw: c.yaw + 3 });
    }
    if (c.ai.copOut && d > 55) { c.ai.copOut = false; c.ai.hold = false; }           // they gave up the stop: drive again
    if (d < 9 && slow) nearSlow = c;
  }
  // more cars the higher the level, out of sight
  dispatchT -= dt;
  if (dispatchT <= 0 && !inside && S.mode !== 'plane' && chasers < level + 1) { spawnPatrol(px, pz); dispatchT = 4; }
  // lose them: not being seen for a while, faster in a different vehicle or behind a door
  if (inside) unseen = Math.max(unseen, 10);
  else if (seen) { unseen = 0; seenVeh = S.vehicle; }
  else unseen += dt;
  if (unseen > 10) {
    const swapped = seenVeh !== S.vehicle;
    heat -= dt * (inside ? 8 : swapped ? 7 : 3);
    if (heat < 0) heat = 0;
  }
  // arrested only when immobilised: an officer tackled you (or hauled you out of a stopped car) and is cuffing you while you are down.
  // Standing still next to the law no longer counts; get up and away before the cuffs are on and the count falls back.
  const cuffing = S.copTouch > 0 && S.player.downT > 0; S.copTouch = 0;
  if (cuffing) hold += dt; else hold = Math.max(0, hold - dt * 2);
  if (hold > 1.4) { hold = 0; if (S.bust) S.bust(); }
}

// called when the player is busted or knocked out: the law lets go
export function clearWanted() {
  heat = 0; hold = 0; unseen = 0;
  for (const c of S.vehicles) if (c.ai && c.ai.chase) { c.ai.chase = false; c.ai.hold = false; c.ai.copOut = false; }
}
