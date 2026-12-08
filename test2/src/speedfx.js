// Speed you can see: a pool of streaks that hangs in the world around the camera and streams past as you go fast. They are stretched along the
// direction of travel, longer the faster you go (stars turn into lines in space, wind streaks in the air), and fade in between a walking pace and a rush.
import { M } from './world.js';
import { qYPR } from './common.js';

const N = 150, P = new Float32Array(N * 3), _q = [0, 0, 0, 1];
let ready = false, seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
export function drawSpeedFx(buf, cx, cy, cz, vx, vy, vz, strength, space) {
  const sp = Math.hypot(vx, vy, vz);
  if (strength < .03 || sp < 5) { ready = false; return; }
  const dx = vx / sp, dy = vy / sp, dz = vz / sp;
  // two directions across the travel direction
  let ax = -dz, ay = 0, az = dx, al = Math.hypot(ax, az);
  if (al < .01) { ax = 1; az = 0; al = 1; }                           // travelling straight up or down: any sideways vector will do
  ax /= al; ay /= al; az /= al;
  const bx = dy * az - dz * ay, by = dz * ax - dx * az, bz = dx * ay - dy * ax;
  const far = Math.min(420, 90 + sp * .06), rad = space ? 70 : 40, len = Math.min(space ? 240 : 60, Math.max(1.5, sp * .03)), thick = space ? .1 : .06;
  qYPR(_q, Math.atan2(dx, dz), Math.asin(Math.max(-1, Math.min(1, dy))), 0);
  const c = space ? [.75, .88, 1] : [.9, .93, 1], k = strength * (space ? 1 : .55);
  for (let i = 0; i < N; i++) {
    const o = i * 3; let rx = P[o] - cx, ry = P[o + 1] - cy, rz = P[o + 2] - cz;
    let along = rx * dx + ry * dy + rz * dz;
    const lat = Math.hypot(rx - dx * along, ry - dy * along, rz - dz * along);
    if (!ready || along < -30 || along > far * 1.1 || lat > rad * 1.15) {                  // gone past or out of the volume: a new one ahead, in a ring round the line of flight
      along = ready ? 30 + rnd() * (far - 30) : rnd() * far; const r = 6 + rnd() * (rad - 6), a = rnd() * 6.2832, ca = Math.cos(a) * r, sa = Math.sin(a) * r;
      P[o] = cx + dx * along + ax * ca + bx * sa; P[o + 1] = cy + dy * along + ay * ca + by * sa; P[o + 2] = cz + dz * along + az * ca + bz * sa;
    }
    const fade = k * (.5 + .5 * ((i * 37) % 10) / 10);
    buf.box(P[o], P[o + 1], P[o + 2], M.EMIT, thick, thick, len, _q, c[0] * fade, c[1] * fade, c[2] * fade);
  }
  ready = true;
}
