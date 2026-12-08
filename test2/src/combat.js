// Bare hands, after maneuvertest's CIVILIANBOI: a jab-cross-hook-uppercut chain from a boxer's guard and a muay thai
// middle kick, all as keyed joint positions in body space [across (+ = their left), up, forward], drawn as capsules
// between the joints. Also taking a car the honest way: walk up, pull the driver out, then get in.
import { M } from './world.js';
import { S, SH, Frame, part, qYaw, qYPR, clamp, rr, damp, wrapA, toast } from './common.js';
import { civsNear, hurtCiv, alarm, pullDriver } from './life.js';
import { addBody } from './body.js';
import { room, hurtPerson } from './interior.js';

// ── poses (data from maneuvertest) ──
const GUARD = s => ({ f: [s * .16, 1.46, .34], e: [s * .34, 1.12, .12] });
const PUNCHES = [
  { name: 'Jab', side: 1, force: 5, lift: 2, wind: { f: [.18, 1.48, .26], e: [.36, 1.2, 0], turn: .15, dip: 0 }, hit: { f: [.06, 1.52, .95], e: [.18, 1.46, .55], turn: -.35, dip: 0 } },
  { name: 'Cross', side: -1, force: 6.5, lift: 2.5, wind: { f: [-.22, 1.46, .18], e: [-.42, 1.25, -.2], turn: -.35, dip: 0 }, hit: { f: [.1, 1.5, 1.05], e: [-.1, 1.46, .62], turn: .75, dip: .04 } },
  { name: 'Hook', side: 1, force: 8, lift: 3, wind: { f: [.78, 1.48, .2], e: [.68, 1.46, -.18], turn: .55, dip: .04 }, hit: { f: [-.28, 1.5, .55], e: [.3, 1.48, .55], turn: -.8, dip: .04 } },
  { name: 'Uppercut', side: -1, force: 7, lift: 9, wind: { f: [-.3, .82, .22], e: [-.4, .95, -.18], turn: -.4, dip: .22 }, hit: { f: [-.04, 1.98, .5], e: [-.2, 1.5, .46], turn: .5, dip: -.08 } },
];
// knee, foot, rear elbow, rear fist, turn, lean back, hip drop
const KICK = [
  [0, [-.15, .5, .08, -.17, .1, -.05, -.34, 1.12, .12, -.16, 1.46, .34, 0, 0, 0]],
  [.24, [-.4, 1.0, .3, -.62, .95, -.22, -.4, 1.25, 0, -.28, 1.62, .2, -.5, -.06, .03]],
  [.42, [-.05, 1.02, .55, .3, 1.05, 1.08, -.5, 1.22, -.25, -.42, 1.0, -.5, 1.0, .3, -.02]],
  [.66, [-.05, 1.0, .5, .25, 1.02, 1.0, -.48, 1.2, -.22, -.4, 1.05, -.45, .9, .28, -.02]],
  [1, [-.15, .5, .08, -.17, .1, -.05, -.34, 1.12, .12, -.16, 1.46, .34, 0, 0, 0]],
];
const PULL = [          // hands reach for the door, grab, haul back: fist L, fist R, lean
  [0, [.25, 1.3, .3, -.25, 1.3, .3, 0]], [.3, [.3, 1.35, .75, -.1, 1.35, .75, -.1]], [.55, [.25, 1.3, .2, -.15, 1.3, .2, .25]], [1, [.25, 1.3, .3, -.25, 1.3, .3, 0]],
];
const BAT_TIME = .62, PUNCH_TIME = .34, KICK_TIME = .46, KICK_HIT = .19, PULL_TIME = 1;
function keyed(u, keys, out) {
  if (u <= keys[0][0]) { for (let j = 0; j < keys[0][1].length; j++) out[j] = keys[0][1][j]; return out; }
  for (let i = 1; i < keys.length; i++) if (u <= keys[i][0]) {
    const [a, from] = keys[i - 1], [b, to] = keys[i], m = (u - a) / (b - a), e = m * m * (3 - 2 * m);
    for (let j = 0; j < from.length; j++) out[j] = from[j] + (to[j] - from[j]) * e;
    return out;
  }
  const last = keys[keys.length - 1][1]; for (let j = 0; j < last.length; j++) out[j] = last[j]; return out;
}

// ── state ──
export const fight = { bat: false, move: null, n: 0, t: 0, hit: false, chain: 0, chainT: 0, jack: null };
export const busy = () => !!fight.move || !!fight.jack;
export function punch() {
  if (fight.jack) return;
  const bat = S.player?.weapon === 'bat';                          // with a bat in hand there is no jab-cross-hook chain: one heavy two-handed swing
  if (fight.move === 'punch' && fight.t > (fight.bat ? BAT_TIME : PUNCH_TIME) * .6) { fight.queued = true; return; }
  if (fight.move) return;
  fight.n = bat ? 0 : fight.chainT > 0 ? (fight.n + 1) % 4 : 0;
  fight.bat = bat; fight.move = 'punch'; fight.t = 0; fight.hit = false;
}
export function kick() { if (!fight.move && !fight.jack) { fight.move = 'kick'; fight.t = 0; fight.hit = false; } }

// strike whatever is in front: people go flying a little, cars take a dent
function strike(P, reach0, force, lift, label) {
  const bat = P.weapon === 'bat', reach = reach0 + (bat ? .6 : 0);
  const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw);
  let landed = false;
  const dmg = force * .9 * (bat ? 2.4 : 1) * (1 + .1 * (S.arms.fit || 0)), down = label === 'Kick';
  const inArc = (x, z) => { const rx = x - P.x, rz = z - P.z, d = Math.hypot(rx, rz); return d <= reach + .4 && (rx * fx + rz * fz) / (d || 1) >= .35; };
  if (S.mode === 'inside') {                         // the room has its own people, and no street outside to hit
    for (const p of room.people) if (inArc(p.x, p.z)) { hurtPerson(p, dmg, fx, fz, down); landed = true; }
    if (landed) { S.shake = Math.max(S.shake, .1 + force * .008); if (S.sound) S.sound.thud?.(force); }
    return;
  }
  civsNear(P.x + fx * .8, P.z + fz * .8, reach, v => {
    if (!inArc(v.x, v.z) || Math.abs(v.y - P.y) > 1.2) return;
    hurtCiv(v, dmg, fx, fz, down); landed = true;
  });
  for (const c of S.vehicles) {
    if (c.kind !== 'car' || c.gone || Math.abs(c.x - P.x) > 6 || Math.abs(c.z - P.z) > 6) continue;
    const rx = c.x - P.x, rz = c.z - P.z, d = Math.hypot(rx, rz);
    if (d < c.st.w * .5 + reach + .3 && (rx * fx + rz * fz) / (d || 1) > .2) { c.hurt(force * .4, 'punched'); c.vx += fx * force * .08; c.vz += fz * force * .08; landed = true; }
  }
  if (landed) { S.shake = Math.max(S.shake, .12 + force * .01); if (S.sound) S.sound.thud?.(force); }
  alarm(P.x, P.z, 14, true);
}
export function stepFight(dt, P) {
  fight.chainT -= dt;
  if (fight.move === 'punch') {
    fight.t += dt;
    const p = PUNCHES[fight.n], T = fight.bat ? BAT_TIME : PUNCH_TIME;
    if (!fight.hit && fight.t > T * (fight.bat ? .46 : .42)) { fight.hit = true; fight.bat ? strike(P, 1.4, 9, 6, 'Bat') : strike(P, 1.1, p.force, p.lift, p.name); }
    if (fight.t >= T) { fight.move = null; fight.chainT = .45; if (fight.queued) { fight.queued = false; punch(); } }
  } else if (fight.move === 'kick') {
    fight.t += dt;
    if (!fight.hit && fight.t > KICK_HIT) { fight.hit = true; strike(P, 1.4, 12, 4, 'Kick'); }
    if (fight.t >= KICK_TIME) fight.move = null;
  }
}

// ── car-jacking: stop, walk to the driver's door, haul them out, get in ──
export function startJack(car) {
  fight.jack = { car, t: -1, pulled: false };
  if (car.ai) car.ai.jacked = true;
}
// returns true while the jack is still playing; calls done(car) at the end
export function stepJack(dt, P, done) {
  const j = fight.jack; if (!j) return false;
  const c = j.car, bike = c.st.body === 'moto';
  const lx = Math.cos(c.yaw), lz = -Math.sin(c.yaw), fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
  const side = bike ? .9 : c.st.w / 2 + .55, fwd = bike ? -.1 : c.st.body === 'bus' ? c.st.l * .4 : .35;
  const dx = c.x + lx * side + fx * fwd, dz = c.z + lz * side + fz * fwd;
  if (c.wrecked || c.gone) { fight.jack = null; return false; }
  if (j.t < 0) {                                 // walk up to the door while the driver brakes
    P.x += (dx - P.x) * damp(10, dt); P.z += (dz - P.z) * damp(10, dt);
    P.yaw += wrapA(Math.atan2(c.x - P.x, c.z - P.z) - P.yaw) * damp(12, dt);
    if (Math.hypot(dx - P.x, dz - P.z) < .25 && c.speed < 1.2) j.t = 0;
    j.wait = (j.wait || 0) + dt; if (j.wait > 3) j.t = 0;
    return true;
  }
  j.t += dt;
  P.x = dx; P.z = dz; P.yaw = Math.atan2(c.x - P.x, c.z - P.z);
  if (!j.pulled && j.t > (bike ? .25 : .2)) { j.pulled = true; pullDriver(c, lx, lz); toast(bike ? 'Rider shoved off' : 'Driver pulled out', 1.2); }
  if (j.t >= (bike ? .6 : PULL_TIME)) { fight.jack = null; done(c); return false; }
  return true;
}

// ── drawing the player mid-fight (the rest of the time drawPerson does it) ──
const F = new Frame(), _q = [0, 0, 0, 1], _lq = [0, 0, 0, 1], K = new Array(15).fill(0), PK = new Array(7).fill(0);
function seg(buf, a, b, thick, c, shape = SH.CAPZ) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz) || 1;
  qYPR(_lq, Math.atan2(dx, dz), Math.asin(clamp(dy / l, -1, 1)), 0);
  part(buf, F, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, thick, thick, l + thick, M.SOLID, c[0], c[1], c[2], _lq, 0, shape);
}
const ball = (buf, p, r, c) => part(buf, F, p[0], p[1], p[2], r, r, r, M.SOLID, c[0], c[1], c[2], null, 0, SH.ELL);
const _RJ = new Float32Array(42);
function rig(buf, L, turn, lean, dip, legs, arms, batFist = null, batTip = null) {
  const s = L.shirt, p = L.pants, k = L.skin, h = L.hair;
  // the smooth body from the same joints
  const ct0 = Math.cos(turn), st0 = Math.sin(turn), J = _RJ;
  J[0] = 0; J[1] = .92 - dip * .55; J[2] = -lean * .1; J[3] = 0; J[4] = 1.52 - dip * .5; J[5] = -lean * .22;
  for (const [o, side] of [[6, 1], [15, -1]]) {
    const a = arms.find(q => q[0] === side), sx = side * .215 * ct0, sz = -side * .215 * st0;
    J[o] = sx; J[o + 1] = 1.49 - dip * .5; J[o + 2] = sz + J[5] * .5;
    if (a) { J[o + 3] = a[1][0]; J[o + 4] = a[1][1]; J[o + 5] = a[1][2]; J[o + 6] = a[2][0]; J[o + 7] = a[2][1]; J[o + 8] = a[2][2]; }
    else { J[o + 3] = sx; J[o + 4] = 1.2; J[o + 5] = sz; J[o + 6] = sx; J[o + 7] = .9; J[o + 8] = sz; }
  }
  for (const [o, i] of [[24, 0], [33, 1]]) { const lg = legs[i]; J[o] = lg[0][0] * .75; J[o + 1] = lg[0][1]; J[o + 2] = lg[0][2]; J[o + 3] = lg[1][0]; J[o + 4] = lg[1][1]; J[o + 5] = lg[1][2]; J[o + 6] = lg[2][0]; J[o + 7] = lg[2][1]; J[o + 8] = lg[2][2]; }
  const sk = addBody(J, F, L, 1);
  if (!sk) for (const [hip, knee, foot] of legs) { seg(buf, hip, knee, .19, p); seg(buf, knee, foot, .17, p); part(buf, F, foot[0], foot[1] + .02, foot[2] + .08, .18, .12, .32, M.SOLID, .12, .12, .14, null, .04); part(buf, F, foot[0], foot[1] - .03, foot[2] + .09, .185, .035, .33, M.SOLID, .08, .08, .09); }
  qYPR(_lq, turn * .8, -lean * .6, 0);
  if (!sk) part(buf, F, 0, 1.18 - dip * .5, -lean * .12, .44, .64, .26, M.SOLID, s[0], s[1], s[2], _lq, .1);
  part(buf, F, 0, 1.69 - dip * .5, -lean * .22, .22, .27, .24, M.SOLID, k[0], k[1], k[2], _lq, 0, SH.ELL);
  part(buf, F, 0, 1.76 - dip * .5, -lean * .22 - .025, .245, .2, .26, M.SOLID, h[0], h[1], h[2], _lq, 0, SH.ELL);
  const hy = 1.69 - dip * .5, hz = -lean * .22;                       // a face, so the head is not a blank egg
  for (const sx of [-.056, .056]) {
    part(buf, F, sx, hy + .01, hz + .108, .05, .035, .03, M.SOLID, .96, .96, .96, _lq, 0, SH.ELL);
    part(buf, F, sx, hy + .01, hz + .12, .026, .026, .02, M.SOLID, .08, .06, .05, _lq, 0, SH.ELL);
    part(buf, F, sx * 2.1, hy, hz, .03, .07, .05, M.SOLID, k[0] * .94, k[1] * .94, k[2] * .94, _lq, 0, SH.ELL);
  }
  part(buf, F, 0, hy - .025, hz + .125, .04, .06, .05, M.SOLID, k[0] * .9, k[1] * .86, k[2] * .84, _lq, 0, SH.ELL);
  if (!sk) part(buf, F, 0, 1.02 - dip * .5, -lean * .12, .385, .05, .235, M.SOLID, .1, .08, .07, _lq, .02);       // belt
  const by = dip * .5, bz = -lean * .12, tp = L.top;                      // the same clothes and extras drawPerson gives people
  if (sk) {}
  else if (tp === 1) part(buf, F, 0, 1.5 - by, bz + .03, .22, .05, .2, M.SOLID, Math.min(1, s[0] * 1.15), Math.min(1, s[1] * 1.15), Math.min(1, s[2] * 1.15), _lq);
  else if (tp === 2) part(buf, F, 0, 1.26 - by, bz + .133, .025, .5, .012, M.METAL, .75, .75, .78, _lq);
  else if (tp === 3) { part(buf, F, 0, 1.52 - by, bz - .13, .34, .22, .16, M.SOLID, s[0] * .9, s[1] * .9, s[2] * .9, _lq, 0, SH.ELL); part(buf, F, 0, 1.02 - by, bz + .13, .3, .1, .02, M.SOLID, s[0] * .72, s[1] * .72, s[2] * .72, _lq); }
  else if (tp === 4) for (let i = 0; i < 3; i++) part(buf, F, 0, 1.2 + i * .12 - by, bz + .135, .445, .045, .014, M.SOLID, .93, .93, .9, _lq);
  if (L.pack) part(buf, F, 0, 1.28 - by, bz - .23, .32, .42, .17, M.SOLID, .16, .3, .34, _lq, .05);
  if (L.cap) { part(buf, F, 0, hy + .15, hz, .27, .08, .29, M.SOLID, .7, .15, .15, _lq, 0, SH.ELL); part(buf, F, 0, hy + .1, hz + .16, .22, .02, .14, M.SOLID, .62, .12, .12, _lq); }
  if (L.specs) for (const sx of [-.056, .056]) part(buf, F, sx, hy + .01, hz + .128, .075, .06, .012, M.SOLID, .1, .1, .12, _lq);
  const ct = Math.cos(turn), st = Math.sin(turn);
  if (batFist) { const t = batTip || [batFist[0], batFist[1] + .48, batFist[2] + .5], d = batTip ? .14 : .1; seg(buf, batTip ? [batFist[0] - (t[0] - batFist[0]) * .12, batFist[1] - (t[1] - batFist[1]) * .12, batFist[2] - (t[2] - batFist[2]) * .12] : [batFist[0], batFist[1] - d, batFist[2] - .12], t, .07, [.62, .44, .25]); if (batTip) seg(buf, [batFist[0] + (t[0] - batFist[0]) * .62, batFist[1] + (t[1] - batFist[1]) * .62, batFist[2] + (t[2] - batFist[2]) * .62], t, .1, [.6, .42, .24]); }      // the bat is gripped in that fist
  if (!sk) for (const [side, e, f] of arms) { const sh = [side * .27 * ct, 1.42 - dip * .5, -side * .27 * st]; seg(buf, sh, e, .13, s); seg(buf, e, f, .12, k); ball(buf, f, .13, k); part(buf, F, f[0], f[1] - .02, f[2] + .05, .12, .08, .07, M.SOLID, k[0] * .94, k[1] * .92, k[2] * .92, null, 0, SH.ELL); }
}
// the bat swing: both hands on the handle, wound back over the right shoulder, whipped round the front to the left, followed through, then brought back.
// w runs -1 (wound back) to 1.15 (follow-through); the hands travel an arc around the chest and the barrel trails them
const _BH = [0, 0, 0], _BL = [0, 0, 0], _BT = [0, 0, 0];
function drawSwing(buf, L, P, stanceL, stanceR) {
  const u = clamp(fight.t / BAT_TIME, 0, 1), sm = m => m * m * (3 - 2 * m);
  const w = u < .3 ? -sm(u / .3) : u < .52 ? -1 + 2 * Math.pow((u - .3) / .22, 1.6) : u < .72 ? 1 + .15 * sm((u - .52) / .2) : 1.15 * (1 - sm((u - .72) / .28));
  const phi = w * 1.05, turn = w * .85, dip = .06 + .05 * Math.max(0, w), up = Math.max(0, -w);
  const elev = .9 + (w < 0 ? -w * .3 : -w * 1.0), psi = phi * .9 - .35 + (w > 0 ? 0 : -w * .3);
  const r = .4, hy = 1.34 + up * .16, ce = Math.cos(elev), len = .95;
  _BH[0] = Math.sin(phi) * r; _BH[1] = hy; _BH[2] = Math.cos(phi) * r + .06;
  _BT[0] = _BH[0] + Math.sin(psi) * ce * len; _BT[1] = hy + Math.sin(elev) * len; _BT[2] = _BH[2] + Math.cos(psi) * ce * len;
  const ct = Math.cos(turn), st = Math.sin(turn), arms = [-1, 1].map(side => {
    const sx = side * .27 * ct, sy = 1.42 - dip * .5, sz = -side * .27 * st;
    const f = side === -1 ? _BH : [_BH[0] + (_BT[0] - _BH[0]) * .13, _BH[1] + (_BT[1] - _BH[1]) * .13, _BH[2] + (_BT[2] - _BH[2]) * .13];   // the left hand sits just above the right
    return [side, [(sx + f[0]) / 2 + side * .09, (sy + f[1]) / 2 - .13, (sz + f[2]) / 2 - .04], f];
  });
  stanceL[0][1] = stanceR[0][1] = .9 - dip; stanceL[1][2] = .2; stanceR[1][2] = -.1;
  rig(buf, L, turn, 0, dip, [stanceL, stanceR], arms, _BH, _BT);
}
const ride = (side, q, ct, st, own) => own ? q : [q[0] * ct + q[2] * st, q[1], q[2] * ct - q[0] * st];
export function drawFighter(buf, sh, P, L) {
  if (!fight.move && !(fight.jack && fight.jack.t >= 0)) return false;
  qYaw(_q, P.yaw); F.set(P.x, P.y, P.z, _q);
  const stanceL = [[.13, .9, 0], [.15, .5, .12], [.17, .07, .22]], stanceR = [[-.13, .9, 0], [-.15, .5, -.1], [-.17, .07, -.22]];
  if (fight.move === 'punch' && fight.bat) {
    drawSwing(buf, L, P, stanceL, stanceR);
  } else if (fight.move === 'punch') {
    const p = PUNCHES[fight.n], u = clamp(fight.t / PUNCH_TIME, 0, 1);
    const g = { ...GUARD(p.side), turn: 0, dip: 0 }, keys = [[0, g], [.2, p.wind], [.42, p.hit], [.65, p.hit], [1, g]];
    let i = 1; while (i < keys.length - 1 && keys[i][0] < u) i++;
    const [a, from] = keys[i - 1], [b, to] = keys[i], m = clamp((u - a) / (b - a), 0, 1), mx = (x, y) => x + (y - x) * m;
    const turn = mx(from.turn, to.turn), dip = mx(from.dip, to.dip), ct = Math.cos(turn), st = Math.sin(turn);
    const arms = [1, -1].map(side => {
      if (side !== p.side) { const gd = GUARD(side); return [side, ride(side, gd.e, ct, st), ride(side, gd.f, ct, st)]; }
      return [side, from.e.map((x, j) => mx(x, to.e[j])), from.f.map((x, j) => mx(x, to.f[j]))];
    });
    stanceL[0][1] = stanceR[0][1] = .9 - dip;
    const bf = P.weapon === 'bat' ? arms.find(a => a[0] === p.side) : null;
    rig(buf, L, turn, 0, dip, [stanceL, stanceR], arms, bf ? bf[2] : null);
  } else if (fight.move === 'kick') {
    keyed(clamp(fight.t / KICK_TIME, 0, 1), KICK, K);
    const turn = K[12], ct = Math.cos(turn), st = Math.sin(turn);
    rig(buf, L, turn, K[13], K[14], [[[.13, .9, 0], [.14, .5, 0], [.15, .06, 0]], [[-.13, .9 + K[14], 0], [K[0], K[1], K[2]], [K[3], K[4], K[5]]]],
      [[-1, [K[6], K[7], K[8]], [K[9], K[10], K[11]]], [1, [.34 * ct + .12 * st, 1.12, .12 * ct - .34 * st], [.16 * ct + .34 * st, 1.46, .34 * ct - .16 * st]]],
      P.weapon === 'bat' ? [.16 * ct + .34 * st, 1.46, .34 * ct - .16 * st] : null);
  } else {
    keyed(clamp(fight.jack.t / PULL_TIME, 0, 1), PULL, PK);
    rig(buf, L, 0, PK[6], 0, [stanceL, stanceR], [[1, [.32, 1.2, PK[2] * .5], [PK[0], PK[1], PK[2]]], [-1, [-.32, 1.2, PK[5] * .5], [PK[3], PK[4], PK[5]]]]);
  }
  const m = L._s || (L._s = new Float32Array(7)); m[0] = .3; m[1] = -.3; m[2] = -1.1; m[3] = -1; m[4] = .1; m[5] = 0; m[6] = 1;       // walking resumes from the guard, not from a snap
  if (sh) sh.add(P.x, P.y, P.z, P.yaw, .4, .35, .45);
  return true;
}
