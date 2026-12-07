// Walking on a round world: the planet away from the island, and the moon. The island is flat and the player code there stays as it was; out here the
// ground is a sphere, so "up" is the local radial direction, gravity pulls along it (9.81 on Skyhaven, 1.6 on Luna), and the camera and the body lean with
// the ground. Heading is measured in the local frame the same way as on the island (forward = east x sin + south x cos), so the two meet without a seam.
// Also the space suit: worn in a vacuum, it has an oxygen supply that drains on the moon and is refilled by air or the ship.
import { S, clamp, damp } from './common.js';
import { planetWorld } from './planetworld.js';
import { bodyAt, MOON, gravityAt } from './planet.js';
import { Vector3, Matrix4, Quaternion } from './fmath.js';

export const round = { on: false, eva: false, tether: true, burned: false, impact: 0, look: new Vector3(0, 0, 1), ship: null, up: new Vector3(0, 1, 0), east: new Vector3(1, 0, 0), north: new Vector3(0, 0, -1), moon: false, g: 9.81 };
export const suit = { o2: 100, inf: false, worn: false, warned: 0, heat: 0, chute: 0 };
const _p = new Vector3(), _fr = { up: new Vector3(), east: new Vector3(), north: new Vector3(), alt: 0 }, _b = new Vector3(), _bx = new Vector3(), _bz = new Vector3(), _m = new Matrix4(), _q = new Quaternion();
const mat = { sea: 0 };

export function frameAtPlayer(P) {
  planetWorld.frameAt(_p.set(P.x, P.y, P.z), _fr);
  round.up.copy(_fr.up); round.east.copy(_fr.east); round.north.copy(_fr.north); round.moon = bodyAt(P.x, P.y, P.z); round.g = round.moon ? MOON.g0 : 9.81; return _fr.alt;
}
/** Step out onto the ground next to a landed ship. */
export function enterRound(P, ship, eva = false) {
  round.on = true; round.ship = ship; round.eva = eva; round.tether = true; round.burned = false; round.impact = 0; suit.heat = 0; suit.chute = 0; P.vx = P.vy = P.vz = 0; P.ground = true; P.deck = null; P.chute = false;
  frameAtPlayer(ship);                                                           // the ship's own up
  const left = new Vector3(1, 0, 0);
  // two and a half metres to the ship's left, along the ground
  const q = ship.q, qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const ix = qw * 1 + 0, iy = qz * 1, iz = -qy * 1, iw = -qx * 1;
  left.set(ix * qw + iw * -qx + iy * -qz - iz * -qy, iy * qw + iw * -qy + iz * -qx - ix * -qz, iz * qw + iw * -qz + ix * -qy - iy * -qx);
  left.addScaledVector(round.up, -left.dot(round.up)); if (left.length() < .1) left.copy(round.east); left.normalize();
  P.x = ship.x + left.x * 3.2; P.y = ship.y + left.y * 3.2; P.z = ship.z + left.z * 3.2;
  if (eva) { P.ground = false; return; }                                          // floating: no ground to stand on
  const alt = frameAtPlayer(P), gnd = planetWorld.groundRs(P.x, P.y, P.z);
  P.x += round.up.x * (gnd - alt); P.y += round.up.y * (gnd - alt); P.z += round.up.z * (gnd - alt);
}
export function leaveRound() { round.on = false; round.eva = false; round.ship = null; suit.worn = false; }

/** One step of walking: inp = { fwd, side, run, jump }, camYaw in the local frame. Returns the ground speed. */
export function stepRound(P, dt, inp, camYaw, camPitch = 0) {
  if (round.eva) return stepEva(P, dt, inp, camYaw, camPitch);
  const alt = frameAtPlayer(P), U = round.up, E = round.east, S2 = _b.copy(round.north).negate();
  const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
  // forward and right in the tangent plane
  const Fv = new Vector3().copy(E).multiplyScalar(fx).addScaledVector(S2, fz), Rv = new Vector3().copy(E).multiplyScalar(-fz).addScaledVector(S2, fx);
  let mx = Fv.x * inp.fwd + Rv.x * inp.side, my = Fv.y * inp.fwd + Rv.y * inp.side, mz = Fv.z * inp.fwd + Rv.z * inp.side; const ml = Math.hypot(mx, my, mz);
  if (ml > 0) { mx /= ml; my /= ml; mz /= ml; }
  const sp = (inp.run ? 8.5 : 4.2) * (round.moon ? .8 : 1);
  let vu = P.vx * U.x + P.vy * U.y + P.vz * U.z;                                   // speed along up
  let tx = P.vx - U.x * vu, ty = P.vy - U.y * vu, tz = P.vz - U.z * vu;            // tangential velocity
  const acc = P.ground ? 14 : 3, k = damp(acc, dt);
  tx += (mx * sp - tx) * k; ty += (my * sp - ty) * k; tz += (mz * sp - tz) * k;
  if (ml > 0) P.yaw += wrap(Math.atan2(mx * E.x + my * E.y + mz * E.z, mx * S2.x + my * S2.y + mz * S2.z) - P.yaw) * damp(12, dt);
  if (P.aim > 0) P.yaw += wrap(camYaw - P.yaw) * damp(20, dt);
  if (P.ground && inp.jump) { vu = round.moon ? 5.4 : 9.6; P.ground = false; }
  vu -= round.g * dt;
  P.vx = tx + U.x * vu; P.vy = ty + U.y * vu; P.vz = tz + U.z * vu;
  P.x += P.vx * dt; P.y += P.vy * dt; P.z += P.vz * dt;
  // the ground: stand on it
  const alt2 = frameAtPlayer(P), gnd = planetWorld.groundRs(P.x, P.y, P.z), dh = alt2 - gnd;
  if (dh <= 0 && vu <= 0) {
    if (!P.ground && vu < -(round.moon ? 10 : 18)) { S.shake = .5; }
    P.x -= U.x * dh; P.y -= U.y * dh; P.z -= U.z * dh;
    const vu2 = P.vx * U.x + P.vy * U.y + P.vz * U.z; P.vx -= U.x * vu2; P.vy -= U.y * vu2; P.vz -= U.z * vu2; P.ground = true;
  } else P.ground = dh < .05;
  const speed = Math.hypot(P.vx - U.x * (P.vx * U.x + P.vy * U.y + P.vz * U.z), P.vy - U.y * (P.vx * U.x + P.vy * U.y + P.vz * U.z), P.vz - U.z * (P.vx * U.x + P.vy * U.y + P.vz * U.z));
  return speed;
}
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/** Floating outside the ship. Tethered (the default): no gravity, thrusters that settle to the speed you ask for, a line that pulls you home beyond 220 m.
 *  Tether released: the suit has real mass. Gravity from the planet and the moon pulls you down, the thrusters push (14 m/s2, 40 with Shift), air drags on you
 *  (a body falls at about 55 m/s near the ground), reentry heats the suit (rho x v cubed) and burns you up if it gets too hot, a chute opens at 5 km and
 *  brings you down gently, and touching the ground hands you over to ordinary walking. */
function stepEva(P, dt, inp, camYaw, camPitch) {
  const alt0 = frameAtPlayer(P); const U = round.up, E = round.east, S2 = _b.copy(round.north).negate();
  const sy = Math.sin(camYaw), cy = Math.cos(camYaw), cp = Math.cos(camPitch), sp = Math.sin(camPitch);
  const hx = E.x * sy + S2.x * cy, hy = E.y * sy + S2.y * cy, hz = E.z * sy + S2.z * cy;
  const Lx = hx * cp + U.x * sp, Ly = hy * cp + U.y * sp, Lz = hz * cp + U.z * sp;
  const Rx = -E.x * cy + S2.x * sy, Ry = -E.y * cy + S2.y * sy, Rz = -E.z * cy + S2.z * sy;
  const ud = (inp.up || 0) - (inp.down || 0);
  let tx = Lx * inp.fwd + Rx * inp.side + U.x * ud, ty = Ly * inp.fwd + Ry * inp.side + U.y * ud, tz = Lz * inp.fwd + Rz * inp.side + U.z * ud;
  let tl = Math.hypot(tx, ty, tz); if (tl > 1) { tx /= tl; ty /= tl; tz /= tl; tl = 1; }
  const s = round.ship; round.tethered = false;
  if (round.tether) {
    let spd = inp.run ? 26 : 7;
    if (s) { const dx = s.x - P.x, dy = s.y - P.y, dz = s.z - P.z, d = Math.hypot(dx, dy, dz); if (d > 220) { tx = dx / d; ty = dy / d; tz = dz / d; spd = 16; round.tethered = true; } }
    const k = damp(2.6, dt);
    P.vx += (tx * spd - P.vx) * k; P.vy += (ty * spd - P.vy) * k; P.vz += (tz * spd - P.vz) * k;
    suit.heat = Math.max(0, suit.heat - dt * 20); suit.chute = 0;
  } else {
    const g = gravityAt(P.x, P.y, P.z), thrust = inp.run ? 40 : 14;
    P.vx += (g.x * g.g + tx * thrust) * dt; P.vy += (g.y * g.g + ty * thrust) * dt; P.vz += (g.z * g.g + tz * thrust) * dt;
    const airAlt = round.moon ? 1e9 : alt0, sp2 = Math.hypot(P.vx, P.vy, P.vz), rho = airAlt < 90000 ? 1.225 * Math.exp(-Math.max(airAlt, 0) / 9000) : 0;
    if (rho > 0) {
      const gnd0 = planetWorld.groundRs(P.x, P.y, P.z), agl = alt0 - gnd0;
      if (agl < 5000 && suit.chute < 1) suit.chute = Math.min(1, suit.chute + dt * .5);          // the chute opens by itself at 5 km, over two seconds
      const kd = .00265 * (1 + suit.chute * 99), a = kd * rho * sp2;                              // drag: terminal speed 55 m/s near the ground, 5.5 m/s under the chute
      const f = Math.exp(-a * dt); P.vx *= f; P.vy *= f; P.vz *= f;
      suit.heat = Math.max(0, suit.heat + (4e-6 * rho * sp2 * sp2 * sp2 * (1 - suit.chute * .9) - suit.heat * .04) * dt);
    } else { suit.heat = Math.max(0, suit.heat - dt * 8); suit.chute = 0; }
    if (suit.heat > 100) round.burned = true;
  }
  P.x += P.vx * dt; P.y += P.vy * dt; P.z += P.vz * dt;
  const alt = frameAtPlayer(P), gnd = planetWorld.groundRs(P.x, P.y, P.z), dh = alt - gnd;
  if (dh < .2) {
    const vu = P.vx * U.x + P.vy * U.y + P.vz * U.z;
    if (round.tether) { const k2 = .2 - dh; P.x += U.x * k2; P.y += U.y * k2; P.z += U.z * k2; if (vu < 0) { P.vx -= U.x * vu; P.vy -= U.y * vu; P.vz -= U.z * vu; } }
    else if (vu < .5) {                                                                           // down on the ground: from floating to standing, and what the landing cost
      round.impact = Math.max(0, -vu); P.x -= U.x * dh; P.y -= U.y * dh; P.z -= U.z * dh; P.vx -= U.x * vu; P.vy -= U.y * vu; P.vz -= U.z * vu;
      round.eva = false; P.ground = true; suit.chute = 0; suit.heat = 0; P.yaw = camYaw;
    }
  }
  round.look.set(Lx, Ly, Lz); if (round.eva) P.yaw = camYaw; P.ground = !round.eva;
  return Math.hypot(P.vx, P.vy, P.vz);
}

/** The player's orientation on the round ground: up along the local up, facing P.yaw in the local frame. Writes [x, y, z, w] into out. */
export function playerQuat(P, out) {
  const U = round.up, E = round.east, S2 = _b.copy(round.north).negate();
  if (round.eva) {                                                                // floating: the body points where you look, head toward the local up as far as that allows
    _bz.copy(round.look).normalize(); const yv = new Vector3(U.x, U.y, U.z).addScaledVector(_bz, -_bz.dot(U)); if (yv.length() < .05) yv.set(0, 1, 0).addScaledVector(_bz, -_bz.y); yv.normalize();
    _bx.crossVectors(yv, _bz).normalize(); _q.setFromRotationMatrix(_m.makeBasis(_bx, yv, _bz)); out[0] = _q.x; out[1] = _q.y; out[2] = _q.z; out[3] = _q.w; return out;
  }
  _bz.copy(E).multiplyScalar(Math.sin(P.yaw)).addScaledVector(S2, Math.cos(P.yaw)).addScaledVector(U, 0).normalize();
  _bx.crossVectors(U, _bz).normalize();                                          // left = up x forward
  _q.setFromRotationMatrix(_m.makeBasis(_bx, new Vector3(U.x, U.y, U.z), _bz));
  out[0] = _q.x; out[1] = _q.y; out[2] = _q.z; out[3] = _q.w; return out;
}

/** The orbit camera round the walking player, in the local frame. Writes cam.x/y/z/dir/up. */
export function roundCamera(cam, P, dt) {
  const U = round.up, E = round.east, S2 = _b.copy(round.north).negate();
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), cy = Math.sin(cam.yaw), cz = Math.cos(cam.yaw);
  const hx = E.x * cy + S2.x * cz, hy = E.y * cy + S2.y * cz, hz = E.z * cy + S2.z * cz;                // horizontal look direction
  const lx = hx * cp + U.x * sp, ly = hy * cp + U.y * sp, lz = hz * cp + U.z * sp;                          // look direction
  const rx = -E.x * cz + S2.x * cy, ry = -E.y * cz + S2.y * cy, rz = -E.z * cz + S2.z * cy;                  // right
  const tx = P.x + U.x * 1.6, ty = P.y + U.y * 1.6, tz = P.z + U.z * 1.6, dist = 4.6;
  let ex = tx + rx * .55 - lx * dist, ey = ty + ry * .55 - ly * dist, ez = tz + rz * .55 - lz * dist;
  const alt = planetWorld.pointAlt(ex, ey, ez), gnd = planetWorld.groundRs(ex, ey, ez);
  if (alt < gnd + .4) { const k = gnd + .4 - alt; ex += U.x * k; ey += U.y * k; ez += U.z * k; }
  cam.x = ex; cam.y = ey; cam.z = ez;
  const px = tx + rx * .55 + lx * 30 - ex, py = ty + ry * .55 + ly * 30 - ey, pz = tz + rz * .55 + lz * 30 - ez, pl = Math.hypot(px, py, pz) || 1;
  cam.dir[0] = px / pl; cam.dir[1] = py / pl; cam.dir[2] = pz / pl; cam.up[0] = U.x; cam.up[1] = U.y; cam.up[2] = U.z; cam.fov = cam.fov + (70 - cam.fov) * Math.min(1, dt * 3);
}

/** Oxygen: the suit drains in a vacuum (the moon), refills in air or aboard the ship. Returns true while the wearer is suffocating. */
export function stepSuit(dt, vacuum) {
  suit.worn = vacuum && round.on;
  if (vacuum && !suit.inf) suit.o2 = Math.max(0, suit.o2 - dt * (100 / 360)); else suit.o2 = Math.min(100, suit.o2 + dt * (vacuum ? 0 : 6));
  if (suit.inf) suit.o2 = 100;
  return suit.o2 <= 0;
}
