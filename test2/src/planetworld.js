// The world as src/flight.js sees it, now round: radial gravity and frames from the planet's centre, ground height from the real island
// (cities, runway, roads and piers exactly as before) inside the island square and from the planet's terrain everywhere else.
// Heights are altitudes above local sea level, so the flight model never needs to know it is flying round a planet.
import { S, groundAt, onRoad, cityAt } from './common.js';
import { hitPoint } from './city.js';
import { PLANET, CENTRE, MOON, lift, dirOf, frameDir, groundAlt, pointAlt, groundNormal, gravityAt, bodyAt, ISLAND_HALF } from './planet.js';

const R = PLANET.R, _d = [0, 0, 0];
const paved = (x, z) => {
  if (cityAt(x, z, 5)) return true;
  const A = S.world.airport, ap = A.apron;
  if (Math.abs(z - A.z) < A.wid / 2 && Math.abs(x - A.x) < A.len / 2) return true;
  if (x > ap.x0 && x < ap.x1 && z > ap.z0 && z < ap.z1 + 42) return true;
  return onRoad(x, z);
};
// plane coordinates of a point when it is over the island square, else null
const onIsland = (px, py, pz) => {
  const r = dirOf(px, py, pz, _d); if (_d[1] < .9) return null;
  const x = _d[0] * R / _d[1], z = _d[2] * R / _d[1];
  return Math.abs(x) < ISLAND_HALF && Math.abs(z) < ISLAND_HALF ? [x, z] : null;
};
const _m = [0, 0, 0];
const moonDir = (px, py, pz) => { const vx = px - MOON.pos[0], vy = py - MOON.pos[1], vz = pz - MOON.pos[2], r = Math.hypot(vx, vy, vz); _m[0] = vx / r; _m[1] = vy / r; _m[2] = vz / r; return r; };
export const planetWorld = {
  sea: 0, G: { kind: 0 },
  frameAt(pos, F) {
    this.sea = bodyAt(pos.x, pos.y, pos.z) ? -1e9 : 0;                                // the moon has no sea to ditch in
    if (this.sea < 0) {                                            // near the moon: its centre, its up, its surface (smooth ground, no sea)
      const r = moonDir(pos.x, pos.y, pos.z); F.up.set(_m[0], _m[1], _m[2]); const E = frameDir(_m[0], _m[1], _m[2]); F.east.set(E.ex, E.ey, E.ez); F.north.set(E.nx, E.ny, E.nz); F.alt = r - MOON.R; return;
    }
    const r = dirOf(pos.x, pos.y, pos.z, _d); F.up.set(_d[0], _d[1], _d[2]);
    const E = frameDir(_d[0], _d[1], _d[2]); F.east.set(E.ex, E.ey, E.ez); F.north.set(E.nx, E.ny, E.nz);
    F.alt = r - R - lift(Math.acos(Math.max(-1, Math.min(1, _d[1]))));
  },
  gravityAt,
  pointAlt(px, py, pz) { return bodyAt(px, py, pz) ? moonDir(px, py, pz) - MOON.R : pointAlt(px, py, pz); },
  groundR(px, py, pz) {
    if (bodyAt(px, py, pz)) { this.G.kind = 2; return 0; }
    const p = onIsland(px, py, pz);
    if (p) { this.G.kind = paved(p[0], p[1]) ? 1 : 0; return groundAt(p[0], p[1], pointAlt(px, py, pz)); }
    this.G.kind = 2; return groundAlt(px, py, pz);
  },
  groundRs(px, py, pz) { if (bodyAt(px, py, pz)) return 0; const p = onIsland(px, py, pz); return Math.max(p ? groundAt(p[0], p[1], pointAlt(px, py, pz)) : groundAlt(px, py, pz), 0); },
  groundNormal(px, py, pz, out) {
    if (bodyAt(px, py, pz)) { moonDir(px, py, pz); out[0] = _m[0]; out[1] = _m[1]; out[2] = _m[2]; return out; }
    const p = onIsland(px, py, pz);
    if (p && paved(p[0], p[1])) { out[0] = 0; out[1] = 1; out[2] = 0; return out; }
    return groundNormal(px, py, pz, out);
  },
  collide(f) {                                                         // buildings only exist on the island
    if (bodyAt(f.pos.x, f.pos.y, f.pos.z) || !onIsland(f.pos.x, f.pos.y, f.pos.z)) return null;
    if (f.onGround && f.groundSpeed < 10) return null;
    const P = f.spec, q = f.quat;
    for (let i = 0; i < P.hard.length - (f.onGround ? 1 : 0); i++) {
      const hp = P.hard[i], x = hp.x, y = hp.y, z = hp.z, qx = q.x, qy = q.y, qz = q.z, qw = q.w;
      const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
      const wx = ix * qw + iw * -qx + iy * -qz - iz * -qy, wy = iy * qw + iw * -qy + iz * -qx - ix * -qz, wz = iz * qw + iw * -qz + ix * -qy - iy * -qx;
      if (hitPoint(f.pos.x + wx, f.pos.y + wy, f.pos.z + wz, .4)) return { solid: true };
    }
    return null;
  },
};
