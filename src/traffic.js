// Traffic control: every junction in the city grid is either a signal (a 38 s cycle, shifted per junction) or an all-way stop. Cars stop at
// the line for a red light or a stop sign; pedestrians cross only when the traffic they would cross is stopped. Signals and signs are drawn
// at the four corners of junctions near the camera.
import { S } from './common.js';
import { BLOCK, M } from './world.js';

const CYCLE = 30, GREEN = 11, YELLOW = 2.5;
// junction types by a hash: a third have signals, a sixth are all-way stops, the rest are open (cars and people still give way to each other)
const kind = (k, l) => (k * 7 + l * 13 + (k * l) % 5) % 6;
export const isStop = (k, l) => kind(k, l) === 3;
export const hasSignal = (k, l) => kind(k, l) < 2;
const off = (k, l) => ((k + l) * 4.8) % CYCLE;                                    // a green wave: neighbouring signals are offset by the time to drive a block
// signal for one axis: s 0 green, 1 yellow, 2 red; left = seconds until it changes. axisZ = traffic running along z.
export function signal(k, l, axisZ, t) {
  const u = (t + off(k, l) + (axisZ ? 0 : CYCLE / 2)) % CYCLE;
  if (u < GREEN) return { s: 0, left: GREEN - u };
  if (u < GREEN + YELLOW) return { s: 1, left: GREEN + YELLOW - u };
  return { s: 2, left: CYCLE - u };
}
const STOP_LINE = 9;      // metres from the junction centre

// Distance from the car's front to the stop line when it must stop there (red light, yellow it can stop for, stop sign), or 1e9 for no need. Handles the stop sign's wait itself.
export function trafficBlock(car, c, fx, fz, ai, dt) {
  const k = Math.round((car.x + fx * 12 - c.x0) / BLOCK), l = Math.round((car.z + fz * 12 - c.z0) / BLOCK), kmax = c.R * 2;
  if (k < 0 || l < 0 || k > kmax || l > kmax) return 1e9;
  const cx = c.x0 + k * BLOCK, cz = c.z0 + l * BLOCK, rx = cx - car.x, rz = cz - car.z, along = rx * fx + rz * fz, lat = -rx * fz + rz * fx;
  if (along < 0 || along > 28 || Math.abs(lat) > 5.5) return 1e9;
  const front = along - car.st.l / 2;
  if (front < STOP_LINE - .4) return 1e9;                                    // already over the line: carry on through
  const key = k + ',' + l;
  if (ai.clear && ai.clear !== key) ai.clear = null;
  if (!isStop(k, l) && !hasSignal(k, l)) return boxFree(car, cx, cz, fx, fz, ai, true) ? 1e9 : front - STOP_LINE;       // an open junction: give way to anything crossing it, lowest car number first when two arrive together
  if (isStop(k, l)) {
    if (ai.clear === key) return 1e9;
    if (front < STOP_LINE + 3 && car.speed < .6) {
      ai.stopT = (ai.stopT || 0) + dt;
      if (ai.stopT > 1.0 && junctionFree(car, cx, cz) && boxFree(car, cx, cz, fx, fz, ai, true)) { ai.clear = key; ai.stopT = 0; return 1e9; }
    } else if (front > STOP_LINE + 6) ai.stopT = 0;
    return front - STOP_LINE;
  }
  const sg = signal(k, l, Math.abs(fz) > Math.abs(fx), S.t);
  if (sg.s === 2 || (sg.s === 1 && front > 5 + car.speed * car.speed / 9)) return front - STOP_LINE;
  return boxFree(car, cx, cz, fx, fz, ai, false) ? 1e9 : front - STOP_LINE;                  // green: still wait for a car left in the middle (a turn across oncoming traffic)
}
// Is the middle of the junction clear of anything that crosses my path? Cars going my way do not count (they are in front or behind and the following rule handles them).
// withPriority: also give way to a car that is arriving at the same time with a lower number, so two cars meeting at an open junction never both go.
function boxFree(me, cx, cz, fx, fz, ai, withPriority) {
  const mine = ai && ai.id !== undefined ? ai.id : 1e9;
  for (const o of S.vehicles) {
    if (o === me || o.kind !== 'car' || o.gone || o.wrecked || Math.abs(o.x - cx) > 16 || Math.abs(o.z - cz) > 16) continue;
    const ofx = Math.sin(o.yaw), ofz = Math.cos(o.yaw);
    if (fx * ofx + fz * ofz > .7) continue;                                   // same direction
    const inBox = Math.abs(o.x - cx) < 11 && Math.abs(o.z - cz) < 11;                  // inside, or already past its stop line and too late to stop
    if (o.ai && o.ai.parked) continue;
    if (inBox && o.speed > .3) return false;
    if (withPriority && o.speed > .5 && (!o.ai || o.ai.id < mine)) {
      const toX = cx - o.x, toZ = cz - o.z;
      if (toX * ofx + toZ * ofz > 0) return false;                            // it is heading into the junction and has the right of way
    }
  }
  return true;
}
function junctionFree(me, cx, cz) {
  for (const o of S.vehicles) if (o !== me && o.kind === 'car' && !o.gone && o.speed > .6 && Math.abs(o.x - cx) < 9 && Math.abs(o.z - cz) < 9) return false;
  return true;
}
// May this pedestrian start crossing? crossingX: they walk along x (so they cross traffic running along z). Stop junctions: yes, they still look for cars.
export function walkOK(k, l, crossingX) {
  if (!hasSignal(k, l)) return true;
  const sg = signal(k, l, crossingX, S.t);                                    // the signal of the traffic they would cross
  return sg.s === 2 && sg.left > 8;
}

// ── drawing ──
const ON = [[1, .12, .08], [1, .78, .1], [.15, 1, .3]], OFF = [[.17, .05, .04], [.16, .13, .04], [.05, .13, .07]];      // lamps top to bottom: red, yellow, green
const CORNER_X = [1, 1, -1, -1], CORNER_Z = [1, -1, 1, -1];
export function drawTraffic(buf, cx, cz) {
  const cities = S.world && S.world.cities; if (!cities) return;
  for (const c of cities) {
    const kmax = c.R * 2;
    if (cx < c.x0 - 200 || cz < c.z0 - 200 || cx > c.x0 + kmax * BLOCK + 200 || cz > c.z0 + kmax * BLOCK + 200) continue;
    const k0 = Math.max(0, Math.floor((cx - 130 - c.x0) / BLOCK)), k1 = Math.min(kmax, Math.ceil((cx + 130 - c.x0) / BLOCK));
    const l0 = Math.max(0, Math.floor((cz - 130 - c.z0) / BLOCK)), l1 = Math.min(kmax, Math.ceil((cz + 130 - c.z0) / BLOCK));
    for (let k = k0; k <= k1; k++) for (let l = l0; l <= l1; l++) {
      if (!isStop(k, l) && !hasSignal(k, l)) continue;
      const jx = c.x0 + k * BLOCK, jz = c.z0 + l * BLOCK, y = c.y, stop = isStop(k, l);
      const near = Math.hypot(jx - cx, jz - cz) < 70;
      const sz = stop ? null : signal(k, l, true, S.t), sx = stop ? null : signal(k, l, false, S.t);
      for (let q = 0; q < 4; q++) {
        const px = CORNER_X[q], pz = CORNER_Z[q];
        const x = jx + px * 8.7, z = jz + pz * 8.7;
        buf.axis(x, y + 2.1, z, M.SOLID, .16, 4.2, .16, .22, .23, .25);                                      // pole
        if (stop) {                                                                                         // a red sign facing each approach
          buf.axis(x, y + 3.2, z + pz * .12, M.SOLID, .8, .8, .06, .75, .08, .08);
          buf.axis(x + px * .12, y + 3.2, z, M.SOLID, .06, .8, .8, .75, .08, .08);
          if (near) { buf.axis(x, y + 3.2, z + pz * .16, M.SOLID, .55, .08, .03, .95, .95, .95); buf.axis(x + px * .16, y + 3.2, z, M.SOLID, .03, .08, .55, .95, .95, .95); }
          continue;
        }
        buf.axis(x, y + 4.5, z, M.SOLID, .5, 1.3, .5, .08, .08, .09);                                      // signal head, a lamp column on each face
        for (let i = 0; i < 3; i++) {
          const ly = y + 4.95 - i * .42, az = 2 - sz.s === i, ax = 2 - sx.s === i, kz = az ? ON[i] : OFF[i], kx = ax ? ON[i] : OFF[i];
          buf.axis(x, ly, z + pz * .27, az ? M.EMIT : M.SOLID, .28, .28, .06, kz[0], kz[1], kz[2]);
          buf.axis(x + px * .27, ly, z, ax ? M.EMIT : M.SOLID, .06, .28, .28, kx[0], kx[1], kx[2]);
        }
      }
    }
  }
}
