// The world as src/flight.js sees it: a flat tangent patch (up is +y, gravity constant), with the real terrain, pavement, sea and buildings under it.
// Written against the same questions airtest's spherical planet answers (frame, gravity, ground height and normal, surface kind, collisions), so a
// planet can replace this file without touching the flight model.
import { S, groundAt, onRoad, cityAt, qRot } from './common.js';
import { hitPoint } from './city.js';

const GV = { g: 9.81, x: 0, y: -1, z: 0 };
const _p = [0, 0, 0];
const paved = (x, z) => {
  if (cityAt(x, z, 5)) return true;
  const A = S.world.airport, ap = A.apron;
  if (Math.abs(z - A.z) < A.wid / 2 && Math.abs(x - A.x) < A.len / 2) return true;
  if (x > ap.x0 && x < ap.x1 && z > ap.z0 && z < ap.z1 + 42) return true;
  return onRoad(x, z);
};
export const flatWorld = {
  sea: 0, G: { kind: 0 },
  frameAt(pos, F) { F.up.set(0, 1, 0); F.east.set(1, 0, 0); F.north.set(0, 0, -1); F.alt = pos.y; },
  gravityAt() { return GV; },
  groundR(px, py, pz) { this.G.kind = paved(px, pz) ? 1 : 0; return groundAt(px, pz, py); },       // ground height (G.kind: 1 pavement, 0 grass)
  groundRs(px, py, pz) { return Math.max(groundAt(px, pz, py), 0); },                              // ground or sea, whichever is higher
  groundNormal(px, py, pz, out) {
    out[0] = 0; out[1] = 1; out[2] = 0;
    if (!paved(px, pz)) { const e = 3, hx = groundAt(px + e, pz, py) - groundAt(px - e, pz, py), hz = groundAt(px, pz + e, py) - groundAt(px, pz - e, py), l = Math.hypot(hx / (2 * e), 1, hz / (2 * e)); out[0] = -hx / (2 * e) / l; out[1] = 1 / l; out[2] = -hz / (2 * e) / l; }
    return out;
  },
  // buildings: the hard points of the airframe (nose, wingtips, belly) against the building boxes; low and slow near hangars is allowed to scrape past
  collide(f) {
    if (f.onGround && f.groundSpeed < 10) return null;
    const P = f.spec, q = f.quat;
    for (let i = 0; i < P.hard.length - (f.onGround ? 1 : 0); i++) {
      const hp = P.hard[i];
      _p[0] = hp.x; _p[1] = hp.y; _p[2] = hp.z;
      // body axes: +x right, +y up, forward -z, into world with the flight model's own quaternion
      const x = hp.x, y = hp.y, z = hp.z, qx = q.x, qy = q.y, qz = q.z, qw = q.w;
      const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
      const wx = ix * qw + iw * -qx + iy * -qz - iz * -qy, wy = iy * qw + iw * -qy + iz * -qx - ix * -qz, wz = iz * qw + iw * -qz + ix * -qy - iy * -qx;
      if (hitPoint(f.pos.x + wx, f.pos.y + wy, f.pos.z + wz, .4)) return { solid: true };
    }
    return null;
  },
};
