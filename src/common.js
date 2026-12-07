// Shared state and small helpers. Nothing in here allocates per frame.
import { HALF, GRID, N, BLOCK } from './world.js';
import { waveHeight } from './gfx.js';
import { setIsland } from './planet.js';

export const S = {
  t: 0, dt: 0, world: null, gfx: null,
  mode: 'foot',            // foot | swim | car | boat | plane | inside
  player: null, vehicle: null, inside: null,
  vehicles: [], buildings: [], cities: [],
  quality: 1,              // 0 low, 1 medium, 2 high
  shake: 0, msg: null, rough: 1,
};

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const rr = (a, b) => a + Math.random() * (b - a);
export const pick = a => a[Math.random() * a.length | 0];
export const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
export const damp = (k, dt) => 1 - Math.exp(-k * dt);
// round obstacles (tree trunks, the plaza fountain) in an 8 m grid; pushTrunks nudges anything with x, z out of them
let tGrid = null, tArr = null;
const tKey = (cx, cz) => (cx + 4096) * 8192 + cz + 4096;
export function initTrunks(arr) {
  tGrid = new Map(); tArr = arr;
  for (let i = 0; i < arr.length; i += 3) {
    const x = arr[i], z = arr[i + 1], r = arr[i + 2];
    const q = r + 1.6;      // margin: a wide body in a neighbouring cell still finds it
    for (let cx = Math.floor((x - q) / 8); cx <= Math.floor((x + q) / 8); cx++) for (let cz = Math.floor((z - q) / 8); cz <= Math.floor((z + q) / 8); cz++) {
      const k = tKey(cx, cz); let l = tGrid.get(k); if (!l) tGrid.set(k, l = []); l.push(i);
    }
  }
}
export function pushTrunks(o, rad) {
  if (!tGrid) return;
  const l = tGrid.get(tKey(Math.floor(o.x / 8), Math.floor(o.z / 8))); if (!l) return;
  for (let j = 0; j < l.length; j++) {
    const i = l[j], dx = o.x - tArr[i], dz = o.z - tArr[i + 1], m = tArr[i + 2] + rad, d2 = dx * dx + dz * dz;
    if (d2 < m * m) { const d = Math.sqrt(d2) || .001; o.x += dx / d * (m - d); o.z += dz / d * (m - d); }
  }
}

// ───────────────────────── quaternions: [x, y, z, w] ─────────────────────────
export function qYaw(o, a) { o[0] = 0; o[1] = Math.sin(a / 2); o[2] = 0; o[3] = Math.cos(a / 2); return o; }
export function qAxis(o, x, y, z, a) { const s = Math.sin(a / 2); o[0] = x * s; o[1] = y * s; o[2] = z * s; o[3] = Math.cos(a / 2); return o; }
export function qMul(o, a, b) {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3], bx = b[0], by = b[1], bz = b[2], bw = b[3];
  o[0] = aw * bx + ax * bw + ay * bz - az * by; o[1] = aw * by - ax * bz + ay * bw + az * bx;
  o[2] = aw * bz + ax * by - ay * bx + az * bw; o[3] = aw * bw - ax * bx - ay * by - az * bz; return o;
}
export function qNorm(q) { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; q[0] /= l; q[1] /= l; q[2] /= l; q[3] /= l; return q; }
export function qRot(q, x, y, z, o) {     // o = q · v
  const tx = 2 * (q[1] * z - q[2] * y), ty = 2 * (q[2] * x - q[0] * z), tz = 2 * (q[0] * y - q[1] * x);
  o[0] = x + q[3] * tx + q[1] * tz - q[2] * ty; o[1] = y + q[3] * ty + q[2] * tx - q[0] * tz; o[2] = z + q[3] * tz + q[0] * ty - q[1] * tx; return o;
}
// yaw (about y, +z → +x), pitch (nose up), roll (left wing up)
const _a = [0, 0, 0, 1], _b = [0, 0, 0, 1];
export function qYPR(o, yaw, pitch, roll) {
  qYaw(o, yaw); qAxis(_a, 1, 0, 0, -pitch); qMul(o, o, _a); qAxis(_b, 0, 0, 1, roll); return qMul(o, o, _b);
}

// ───────────────────────── box instances ─────────────────────────
// shapes traced inside the box by the round pipeline (0 = plain box)
export const SH = { BOX: 0, ELL: 1, CAPY: 2, CAPZ: 3, CAPX: 4, CYLY: 5, CYLZ: 6, CYLX: 7 };
export class Inst {
  constructor(cap, roundCap = 0) { this.cap = cap; this.d = new Float32Array(cap * 16); this.n = 0; this.r = roundCap ? new Inst(roundCap) : null; }
  reset() { this.n = 0; if (this.r) this.r.n = 0; }
  box(x, y, z, m, sx, sy, sz, q, r, g, b, extra = 0, shape = 0) {
    const t = shape && this.r ? this.r : this;
    if (t.n >= t.cap) return;
    const d = t.d, o = t.n++ * 16;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = m; d[o + 4] = sx; d[o + 5] = sy; d[o + 6] = sz; d[o + 7] = extra;
    d[o + 8] = q[0]; d[o + 9] = q[1]; d[o + 10] = q[2]; d[o + 11] = q[3]; d[o + 12] = r; d[o + 13] = g; d[o + 14] = b; d[o + 15] = shape;
  }
  axis(x, y, z, m, sx, sy, sz, r, g, b, extra = 0, shape = 0) { this.box(x, y, z, m, sx, sy, sz, Q0, r, g, b, extra, shape); }
}
export const Q0 = [0, 0, 0, 1];

// A rigid frame (position + orientation). part() places a box in that frame, optionally turned by a local rotation.
export class Frame {
  constructor() { this.x = 0; this.y = 0; this.z = 0; this.q = [0, 0, 0, 1]; }
  set(x, y, z, q) { this.x = x; this.y = y; this.z = z; this.q[0] = q[0]; this.q[1] = q[1]; this.q[2] = q[2]; this.q[3] = q[3]; return this; }
}
const _p = [0, 0, 0], _pq = [0, 0, 0, 1], _lq = [0, 0, 0, 1];
// pivot (px,py,pz) in the frame, rotated by angle a about local x, then the box hangs at offset (ox,oy,oz) from the pivot
export function limb(buf, f, px, py, pz, a, ox, oy, oz, sx, sy, sz, m, r, g, b, shape = 0) {
  qAxis(_lq, 1, 0, 0, a);
  const c = Math.cos(a), s = Math.sin(a);
  const ly = oy * c - oz * s, lz = oy * s + oz * c;   // rotate offset about x
  qRot(f.q, px + ox, py + ly, pz + lz, _p);
  qMul(_pq, f.q, _lq);
  buf.box(f.x + _p[0], f.y + _p[1], f.z + _p[2], m, sx, sy, sz, _pq, r, g, b, 0, shape);
}
export function part(buf, f, lx, ly, lz, sx, sy, sz, m, r, g, b, lq = null, extra = 0, shape = 0) {
  qRot(f.q, lx, ly, lz, _p);
  if (lq) qMul(_pq, f.q, lq); else { _pq[0] = f.q[0]; _pq[1] = f.q[1]; _pq[2] = f.q[2]; _pq[3] = f.q[3]; }
  buf.box(f.x + _p[0], f.y + _p[1], f.z + _p[2], m, sx, sy, sz, _pq, r, g, b, extra, shape);
}

// blob shadows: x, y, z, yaw, sx, sz, alpha, -
export class Shadows {
  constructor(cap) { this.cap = cap; this.d = new Float32Array(cap * 8); this.n = 0; }
  add(x, y, z, yaw, sx, sz, a) { if (this.n >= this.cap) return; const d = this.d, o = this.n++ * 8; d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = yaw; d[o + 4] = sx; d[o + 5] = sz; d[o + 6] = a; d[o + 7] = 0; }
}

// ───────────────────────── ground queries ─────────────────────────
let H = null, segBins = null, SEG = null, NB = 0;
const BIN = 64;
export function initGround(w) {
  H = w.heights; SEG = w.segs;
  NB = Math.ceil(HALF * 2 / BIN);
  segBins = Array.from({ length: NB * NB }, () => []);
  for (let s = 0; s < SEG.length / 6; s++) {
    const o = s * 6, x0 = Math.min(SEG[o], SEG[o + 3]) - 10, x1 = Math.max(SEG[o], SEG[o + 3]) + 10;
    const z0 = Math.min(SEG[o + 2], SEG[o + 5]) - 10, z1 = Math.max(SEG[o + 2], SEG[o + 5]) + 10;
    for (let bx = Math.max(0, (x0 + HALF) / BIN | 0); bx <= Math.min(NB - 1, (x1 + HALF) / BIN | 0); bx++)
      for (let bz = Math.max(0, (z0 + HALF) / BIN | 0); bz <= Math.min(NB - 1, (z1 + HALF) / BIN | 0); bz++) segBins[bz * NB + bx].push(s);
  }
}
export function terrainAt(x, z) {
  if (x < -HALF || z < -HALF || x > HALF || z > HALF) return -55;
  const fx = Math.min((x + HALF) / GRID, N - 1.001), fz = Math.min((z + HALF) / GRID, N - 1.001);
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = j * N + i;
  // match the mesh's triangle split (a,c,b / b,c,d)
  if (u + v < 1) return H[o] + (H[o + 1] - H[o]) * u + (H[o + N] - H[o]) * v;
  return H[o + N + 1] + (H[o + N] - H[o + N + 1]) * (1 - u) + (H[o + 1] - H[o + N + 1]) * (1 - v);
}
export function roadAt(x, z) {        // highway surface height, or -1e9
  const bx = (x + HALF) / BIN | 0, bz = (z + HALF) / BIN | 0;
  if (bx < 0 || bz < 0 || bx >= NB || bz >= NB) return -1e9;
  let best = -1e9, bd = 6.3;
  for (const s of segBins[bz * NB + bx]) {
    const o = s * 6, ax = SEG[o], az = SEG[o + 2], dx = SEG[o + 3] - ax, dz = SEG[o + 5] - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < bd) { bd = d; best = SEG[o + 1] + (SEG[o + 4] - SEG[o + 1]) * t; }
  }
  return best;
}
// The surface something standing at (x, z) rests on. yRef keeps swimmers from snapping onto piers above them.
export function groundAt(x, z, yRef = 1e9) {
  const w = S.world;
  for (const c of w.cities) if (x > c.x0 - 5 && x < c.x1 + 5 && z > c.z0 - 5 && z < c.z1 + 5) return c.y + .1;
  const A = w.airport;
  if (Math.abs(z - A.z) < A.wid / 2 && Math.abs(x - A.x) < A.len / 2) return A.y + .1;
  const ap = A.apron;
  if (x > ap.x0 && x < ap.x1 && z > ap.z0 && z < ap.z1 + 42) return A.y + .05;
  if (z > A.z && z < ap.z0 && (Math.abs(x - (A.x - 80)) < 10 || Math.abs(x - (A.x + 180)) < 10)) return A.y + .05;
  let h = terrainAt(x, z);
  const r = roadAt(x, z); if (r > h - 1) h = Math.max(h, r);
  const P = w.platforms;
  for (let o = 0; o < P.length; o += 6) if (x > P[o] && x < P[o + 3] && z > P[o + 2] && z < P[o + 5] && yRef > P[o + 4] - 1.2) h = Math.max(h, P[o + 4]);
  return h;
}
export function onRoad(x, z) {        // paved? (cars grip, civilians avoid)
  for (const c of S.world.cities) if (x > c.x0 - 5 && x < c.x1 + 5 && z > c.z0 - 5 && z < c.z1 + 5) {
    const gx = ((x % BLOCK) + BLOCK) % BLOCK, gz = ((z % BLOCK) + BLOCK) % BLOCK;
    return Math.min(gx, BLOCK - gx) < 5 || Math.min(gz, BLOCK - gz) < 5;
  }
  return roadAt(x, z) > -1e8;
}
export const water = (x, z) => waveHeight(x, z, S.t) * S.rough;
export function cityAt(x, z, m = 0) {
  for (const c of S.world.cities) if (x > c.x0 - m && x < c.x1 + m && z > c.z0 - m && z < c.z1 + m) return c;
  return null;
}

// ───────────────────────── messages ─────────────────────────
export function toast(text, t = 2.5, kind = '') { S.msg = { text, t, kind }; }
