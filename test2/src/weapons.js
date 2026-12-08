// Guns: hitscan from the crosshair. Pellets hit the first person, vehicle or wall along the ray.
import { S, rr } from './common.js';
import { raycast, particle } from './city.js';
import { rayCiv, hurtCiv, alarm } from './life.js';

export const GUNS = {
  pistol:  { name: 'Pistol',  cd: .3,   dmg: 15, pellets: 1, spread: .004, auto: false, price: 220, pack: 24, packPrice: 40 },
  shotgun: { name: 'Shotgun', cd: .95,  dmg: 9,  pellets: 7, spread: .05,  auto: false, price: 480, pack: 10, packPrice: 50 },
  smg:     { name: 'SMG',     cd: .085, dmg: 7,  pellets: 1, spread: .018, auto: true,  price: 850, pack: 60, packPrice: 90 },
  rifle:   { name: 'Rifle',   cd: .105, dmg: 13, pellets: 1, spread: .005, auto: true,  price: 1400, pack: 40, packPrice: 120 },     // accurate and hard-hitting at range: full auto, tight spread
};
export const BAT_PRICE = 70;
export const ammoOf = id => S.arms['ammo_' + id] || 0;
export const addAmmo = (id, n) => { S.arms['ammo_' + id] = Math.min(300, ammoOf(id) + n); };

let lastCrime = -9;
const _d = [0, 0, 0];
// fire the current gun along the camera's aim; returns true when a round went off
export function shoot(P, cam, id, dt) {
  const g = GUNS[id]; if (!g || !S.arms[id]) return false;
  if (ammoOf(id) <= 0) { if (S.sound) S.sound.nope(); P.fireCD = .4; return false; }
  S.arms['ammo_' + id]--;
  P.fireCD = g.cd; P.aim = .9;
  const back = Math.hypot(P.x - cam.x, P.z - cam.z);                        // start the ray at the player, not the camera behind them
  const ox = cam.x + cam.dir[0] * back, oy = cam.y + cam.dir[1] * back, oz = cam.z + cam.dir[2] * back;
  const mx = P.x - Math.cos(P.yaw) * .3 + Math.sin(P.yaw) * .5, my = P.y + 1.35, mz = P.z + Math.sin(P.yaw) * .3 + Math.cos(P.yaw) * .5;
  for (let k = 0; k < g.pellets; k++) {
    let dx = cam.dir[0] + rr(-g.spread, g.spread), dy = cam.dir[1] + rr(-g.spread, g.spread), dz = cam.dir[2] + rr(-g.spread, g.spread);
    const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
    let t = raycast(ox, oy, oz, dx, dy, dz, 140, 1, false), who = null, car = null;
    const c = rayCiv(ox, oy, oz, dx, dy, dz, t); if (c) { who = c.v; t = c.t; }
    for (const v of S.vehicles) {
      if (v.gone || v.kind === 'boat' || v === S.vehicle) continue;
      const rx = v.x - ox, ry = v.y + 1 - oy, rz = v.z - oz, tt = rx * dx + ry * dy + rz * dz;
      if (tt < 0 || tt > t) continue;
      if (rx * rx + ry * ry + rz * rz - tt * tt < v.radius * v.radius * .6) { t = tt; car = v; who = null; }
    }
    S.lastShot = { t: +t.toFixed(1), civ: !!who, car: car ? car.style : null };
    const hx = ox + dx * t, hy = oy + dy * t, hz = oz + dz * t;
    if (who) { hurtCiv(who, g.dmg, dx, dz, false); for (let i = 0; i < 2; i++) particle(0, hx, hy, hz, .1, .65, .05, .05, rr(-2, 2) + dx * 3, rr(0, 3), rr(-2, 2) + dz * 3, .5); }
    else if (car) { car.hurt(g.dmg * .6, 'gunfire'); if (car.ai && !car.ai.parked) { car.ai.scared = 6; car.ai.ignore = 0; } particle(1, hx, hy, hz, .15, 1, .8, .4, 0, 2, 0, .25); }
    else particle(0, hx, hy, hz, .12, .75, .73, .68, rr(-3, 3) - dx * 4, rr(1, 5), rr(-3, 3) - dz * 4, .5);
    if (k < 2) { const s = Math.min(t, 28); particle(1, mx + dx * s * .5, my + dy * s * .5, mz + dz * s * .5, .1, 1, .9, .5, 0, 0, 0, .06); }
  }
  particle(1, mx, my, mz, .45, 1, .85, .4, 0, 0, 0, .05);                    // muzzle flash
  S.shake = Math.max(S.shake, g.pellets > 1 ? .28 : .1);
  alarm(P.x, P.z, 70);
  if (S.sound) S.sound.shot?.(id);
  if (S.crime && S.t - lastCrime > 1.5) { S.crime(4); lastCrime = S.t; }
  return true;
}
