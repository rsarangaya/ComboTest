// Buildings: collision, destruction (voxels on first damage), collapse, meshing.
// Effects: one particle pool (debris, fire, smoke, spray), rockets and explosions.
import { V, M, STYLE } from './world.js';
import { S, SH, Inst, Q0, clamp, rr, qAxis, qYaw, groundAt, water, toast } from './common.js';

const CELL = 48;
const grid = new Map();
const key = (cx, cz) => (cx + 512) * 1024 + cz + 512;
export const hooks = { explosion: [], rocketHit: [] };      // life.js listens for blasts (civilians, cars)

export function initCity(buildings) {
  S.buildings = buildings;
  for (const b of buildings) {
    b.vox = null; b.falling = []; b.dirty = true; b.cache = null; b.hp = 0;
    b.x1 = b.x + b.nx * V; b.z1 = b.z + b.nz * V; b.top = b.y0 + b.ny * V;
    for (let cx = Math.floor(b.x / CELL); cx <= Math.floor((b.x1 - .01) / CELL); cx++)
      for (let cz = Math.floor(b.z / CELL); cz <= Math.floor((b.z1 - .01) / CELL); cz++) {
        const k = key(cx, cz); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(b);
      }
  }
}
const _near = [];
export function buildingsNear(x0, z0, x1, z1) {
  _near.length = 0;
  for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
    for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
      const l = grid.get(key(cx, cz)); if (!l) continue;
      for (const b of l) if (!_near.includes(b)) _near.push(b);
    }
  return _near;
}

// Does an axis-aligned box touch anything solid?
export function hit(x0, y0, z0, x1, y1, z1) {
  for (const b of buildingsNear(x0, z0, x1, z1)) {
    if (x1 <= b.x || x0 >= b.x1 || z1 <= b.z || z0 >= b.z1 || y0 >= b.top || y1 <= b.y0) continue;
    if (!b.vox) return b;
    const i0 = Math.max(0, Math.floor((x0 - b.x) / V)), i1 = Math.min(b.nx - 1, Math.floor((x1 - b.x) / V));
    const j0 = Math.max(0, Math.floor((y0 - b.y0) / V)), j1 = Math.min(b.ny - 1, Math.floor((y1 - b.y0) / V));
    const k0 = Math.max(0, Math.floor((z0 - b.z) / V)), k1 = Math.min(b.nz - 1, Math.floor((z1 - b.z) / V));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++)
      if (b.vox[i + b.nx * (j + b.ny * k)] === 1) return b;
  }
  return null;
}
export const hitPoint = (x, y, z, r = .15) => hit(x - r, y - r, z - r, x + r, y + r, z + r);
// first solid along a ray (buildings + ground + sea): distance, or max
export function raycast(ox, oy, oz, dx, dy, dz, max, step = .5, sea = true) {
  for (let t = step; t < max; t += step) {
    const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
    if (y < groundAt(x, z, y) || (sea && y < -.3) || hitPoint(x, y, z, .05)) return t;
    if (t > 40) step = Math.min(step * 1.04, 2);
  }
  return max;
}
// the highest solid surface under a point (roofs, rubble), for things standing on buildings
export function supportBelow(x, z, y, r) {
  let best = -1e9;
  for (const b of buildingsNear(x - r, z - r, x + r, z + r)) {
    if (x + r <= b.x || x - r >= b.x1 || z + r <= b.z || z - r >= b.z1 || y < b.y0) continue;
    if (!b.vox) { if (b.top <= y + .6) best = Math.max(best, b.top); continue; }
    const i0 = Math.max(0, Math.floor((x - r - b.x) / V)), i1 = Math.min(b.nx - 1, Math.floor((x + r - b.x) / V));
    const k0 = Math.max(0, Math.floor((z - r - b.z) / V)), k1 = Math.min(b.nz - 1, Math.floor((z + r - b.z) / V));
    const jTop = Math.min(b.ny - 1, Math.floor((y + .6 - b.y0) / V) - 1);
    for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++)
      for (let j = jTop; j >= 0; j--) if (b.vox[i + b.nx * (j + b.ny * k)] === 1) { best = Math.max(best, b.y0 + (j + 1) * V); break; }
  }
  return best;
}
export function doorNear(x, z, r = 3) {
  let best = null, bd = r;
  for (const b of buildingsNear(x - 4, z - 4, x + 4, z + 4)) {
    if (!b.door) continue;
    const d = Math.hypot(b.door.x - x, b.door.z - z);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

// ───────────────────────── destruction ─────────────────────────
export let cityDirty = true;
let damaged = [];                    // buildings that have been voxelised, in order
let firstDirty = 0;
export function carve(x, y, z, r, push = 14) {
  let removed = 0;
  for (const b of buildingsNear(x - r, z - r, x + r, z + r)) {
    if (x + r <= b.x || x - r >= b.x1 || z + r <= b.z || z - r >= b.z1 || y - r >= b.top || y + r <= b.y0) continue;
    let touched = false;
    const i0 = Math.max(0, Math.floor((x - r - b.x) / V)), i1 = Math.min(b.nx - 1, Math.floor((x + r - b.x) / V));
    const j0 = Math.max(0, Math.floor((y - r - b.y0) / V)), j1 = Math.min(b.ny - 1, Math.floor((y + r - b.y0) / V));
    const k0 = Math.max(0, Math.floor((z - r - b.z) / V)), k1 = Math.min(b.nz - 1, Math.floor((z + r - b.z) / V));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) {
      const cx = b.x + (i + .5) * V, cy = b.y0 + (j + .5) * V, cz = b.z + (k + .5) * V;
      const dx = cx - x, dy = cy - y, dz = cz - z, d = Math.hypot(dx, dy, dz);
      if (d > r) continue;
      if (!b.vox) voxelise(b);
      const id = i + b.nx * (j + b.ny * k);
      if (b.vox[id] !== 1) continue;
      b.vox[id] = 0; removed++; touched = true;
      const inv = push / (d + 1), n = removed < 50 ? 3 : 1;
      for (let p = 0; p < n; p++)
        debris(cx + rr(-1, 1), cy + rr(-1, 1), cz + rr(-1, 1), rr(.4, 1.3), b.color, dx * inv + rr(-6, 6), dy * inv + rr(0, 12), dz * inv + rr(-6, 6), rr(2, 4.5));
    }
    if (touched) { markDirty(b); checkSupport(b); }
  }
  return removed;
}
// loading a save: put a damaged building back the way it was
export function restoreVox(b, vox) { if (!b.vox) voxelise(b); b.vox = vox; b.repHit = true; markDirty(b); }
function voxelise(b) {
  b.vox = new Uint8Array(b.nx * b.ny * b.nz).fill(1);
  damaged.push(b);
  intactDirty = true;
  if (S.onDamage) S.onDamage(b);
}
// how much of a damaged building is gone (0 to 1), counted lazily and cached until it changes again
export function damageOf(b) {
  if (!b.vox) return 0;
  if (b.dmgC >= 0 && b.dmgC !== undefined) return b.dmgC;
  let n = 0; const v = b.vox; for (let i = 0; i < v.length; i++) if (v[i] !== 1) n++;
  return b.dmgC = n / v.length;
}
function markDirty(b) { b.dmgC = -1; b.dirty = cityDirty = true; const i = damaged.indexOf(b); if (i >= 0 && i < firstDirty) firstDirty = i; }

// Anything not connected to the ground, or resting on a floor that is too thin, comes down.
function checkSupport(b) {
  const { nx, ny, nz, vox } = b, n = vox.length, layer = nx * ny;
  const seen = new Uint8Array(n), stack = [];
  const visit = id => { if (vox[id] === 1 && !seen[id]) { seen[id] = 1; stack.push(id); } };
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) visit(i + layer * k);
  while (stack.length) {
    const id = stack.pop(), i = id % nx, j = (id / nx | 0) % ny;
    if (i > 0) visit(id - 1); if (i < nx - 1) visit(id + 1);
    if (j > 0) visit(id - nx); if (j < ny - 1) visit(id + nx);
    if (id >= layer) visit(id - layer); if (id + layer < n) visit(id + layer);
  }
  let cut = ny;
  for (let j = 0; j < ny - 1; j++) {
    let c = 0;
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) if (vox[i + nx * j + layer * k] === 1) c++;
    if (c < nx * nz * .3) { cut = j + 1; break; }
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    const id = i + nx * j + layer * k;
    if (vox[id] === 1 && (!seen[id] || j >= cut)) { vox[id] = 2; b.falling.push(id); }
  }
  if (b.falling.length > 40) { S.shake = Math.max(S.shake, .6); if (S.sound) S.sound.rumble(b); }
}
export function updateCollapse(dt) {
  for (const b of damaged) {
    if (!b.falling.length) continue;
    const { nx, ny } = b;
    const count = Math.max(1, Math.ceil(dt * Math.max(90, b.falling.length * 2.2)));
    for (const id of b.falling.splice(0, count)) {
      if (!b.vox[id]) continue;
      b.vox[id] = 0;
      const x = b.x + (id % nx + .5) * V, y = b.y0 + (((id / nx | 0) % ny) + .5) * V, z = b.z + ((id / (nx * ny) | 0) + .5) * V;
      if (Math.random() < .55) debris(x, y, z, rr(1.2, 2.6), b.color, rr(-5, 5), rr(-8, 1), rr(-5, 5), rr(2.5, 5));
      if (y < b.y0 + V * 2 && Math.random() < .2) dust(x, b.y0, z, 5, 10);
    }
    markDirty(b); S.shake = Math.max(S.shake, .25);
  }
}

// ───────────────────────── meshing ─────────────────────────
// Intact buildings are one box each (plus a door, a sign and roof clutter); damaged ones become voxels.
export const intactInst = new Inst(6000);
export const voxInst = new Inst(160000);
let intactDirty = true;
const _yawQ = [[0, 0, 0, 1], [0, Math.SQRT1_2, 0, Math.SQRT1_2]];
function meshIntact() {
  const o = intactInst; o.n = 0;
  for (const b of S.buildings) {
    if (b.vox) continue;
    const W = b.nx * V, D = b.nz * V, Hh = b.ny * V, cx = b.x + W / 2, cz = b.z + D / 2, c = b.color;
    o.axis(cx, b.y0 + Hh / 2, cz, b.mat, W, Hh, D, c[0], c[1], c[2], b.style);
    if (b.mat === M.FACADE && b.style !== STYLE.STRIPE) {            // parapet + rooftop units
      o.axis(cx, b.top + .5, cz, M.SOLID, W - 1, 1, D - 1, c[0] * .7, c[1] * .7, c[2] * .7);
      const h = (b.x * 7 + b.z * 13) % 5;
      if (W > 9) o.axis(cx + (h - 2) * 1.5, b.top + 1.4, cz - D * .2, M.METAL, 3, 1.8, 2.2, .6, .62, .64);
      if (Hh > 30) o.axis(cx - W * .25, b.top + 2.5, cz + D * .2, M.SOLID, 2.5, 4, 2.5, .45, .35, .28);
    }
    if (b.door) {
      const d = b.door, along = d.nx !== 0 ? 1 : 0, q = _yawQ[along];
      const ox = d.x + d.nx * .12, oz = d.z + d.nz * .12;
      o.box(ox, b.y0 + 1.35, oz, M.GLASS, 2.4, 2.7, .3, q, .25, .3, .35);
      o.box(ox + d.nx * .1, b.y0 + 3.1, oz + d.nz * .1, M.EMIT, 3.6, .55, .25, q, b.sign[0], b.sign[1], b.sign[2]);
      if (b.type === 'Café' || b.type === 'Diner' || b.type === 'Shop' || b.type === 'Bookstore') {
        o.box(ox + d.nx * 1.2, b.y0 + 2.75, oz + d.nz * 1.2, M.SOLID, 5, .2, 2.4, q, b.sign[0] * .8, b.sign[1] * .6, b.sign[2] * .6);
      }
    }
  }
  intactDirty = false;
}
function meshVoxels(b) {
  const { nx, ny, nz, vox, color } = b;
  const out = new Float32Array(vox.length * 16);
  let o = 0;
  const solid = (i, j, k) => j < 0 || (i >= 0 && j < ny && k >= 0 && i < nx && k < nz && vox[i + nx * (j + ny * k)] > 0);
  const mat = b.mat === M.FACADE ? 1 : 0, style = b.mat === M.FACADE ? b.style : STYLE.PLAIN;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!vox[i + nx * (j + ny * k)]) continue;
    if (solid(i - 1, j, k) && solid(i + 1, j, k) && solid(i, j - 1, k) && solid(i, j + 1, k) && solid(i, j, k - 1) && solid(i, j, k + 1)) continue;
    const outer = mat ? (i === 0) | (i === nx - 1) << 1 | (j === ny - 1) << 3 | (k === 0) << 4 | (k === nz - 1) << 5 : 0;
    out[o] = b.x + (i + .5) * V; out[o + 1] = b.y0 + (j + .5) * V; out[o + 2] = b.z + (k + .5) * V; out[o + 3] = M.VOXEL + outer;
    out[o + 4] = V; out[o + 5] = V; out[o + 6] = V; out[o + 7] = style;
    out[o + 11] = 1; out[o + 12] = color[0]; out[o + 13] = color[1]; out[o + 14] = color[2];
    o += 16;
  }
  return out.subarray(0, o);
}
// → which GPU ranges changed: { intact: bool, voxFrom: instance index or -1 }
let meshAge = 0;
export function remesh(dt) {
  meshAge += dt;
  const res = { intact: false, voxFrom: -1 };
  if (intactDirty) { meshIntact(); res.intact = true; }
  if (cityDirty && meshAge > .05) {
    meshAge = 0;
    let o = 0;
    for (let i = 0; i < damaged.length; i++) {
      const b = damaged[i];
      if (b.dirty) { b.cache = meshVoxels(b); b.dirty = false; }
      if (i >= firstDirty) { if (res.voxFrom < 0) res.voxFrom = o / 16; if (o + b.cache.length <= voxInst.d.length) voxInst.d.set(b.cache, o); }
      o += b.cache.length;
    }
    voxInst.n = Math.min(o / 16, voxInst.cap);
    if (res.voxFrom < 0) res.voxFrom = voxInst.n;
    firstDirty = damaged.length; cityDirty = false;
  }
  return res;
}

// ───────────────────────── particles ─────────────────────────
const NP = 3000;
const P = { x: new Float32Array(NP), y: new Float32Array(NP), z: new Float32Array(NP), vx: new Float32Array(NP), vy: new Float32Array(NP), vz: new Float32Array(NP),
  s: new Float32Array(NP), life: new Float32Array(NP), max: new Float32Array(NP), r: new Float32Array(NP), g: new Float32Array(NP), b: new Float32Array(NP),
  k: new Uint8Array(NP), a: new Float32Array(NP) };
let head = 0, live = 0;
export function particle(kind, x, y, z, size, r, g, b, vx, vy, vz, life) {
  const i = head; head = (head + 1) % NP;
  P.x[i] = x; P.y[i] = y; P.z[i] = z; P.vx[i] = vx; P.vy[i] = vy; P.vz[i] = vz; P.s[i] = size; P.life[i] = life; P.max[i] = life;
  P.r[i] = r; P.g[i] = g; P.b[i] = b; P.k[i] = kind; P.a[i] = Math.random() * 6;
  live = Math.max(live, 1);
}
export const debris = (x, y, z, s, c, vx, vy, vz, life) => particle(0, x, y, z, s, c[0], c[1], c[2], vx, vy, vz, life);
export function dust(x, y, z, n, speed) {
  for (let i = 0; i < n; i++) { const a = i / n * 6.283 + rr(0, .3), s = speed * rr(.6, 1.2); particle(2, x, y + .3, z, rr(.6, 1.4), .62, .6, .57, Math.cos(a) * s, rr(1, 4), Math.sin(a) * s, rr(.8, 1.6)); }
}
export function splash(x, z, n, power) {
  for (let i = 0; i < n; i++) { const a = rr(0, 6.283), s = rr(.2, 1) * power; particle(3, x, .3, z, rr(.2, .55), .85, .93, .97, Math.cos(a) * s, rr(.6, 1.4) * power * 1.6, Math.sin(a) * s, rr(.6, 1.4)); }
}
// smoke is drawn as solid blobs (no translucency in the renderer), so "less opaque" means 80% fewer puffs, half the size
export function smoke(x, y, z, size, dark = .3) { if (Math.random() > .5) return; size *= .5; particle(2, x, y, z, size, dark, dark, dark * 1.02, rr(-.4, .4), rr(1.6, 3), rr(-.4, .4), rr(2, 3.8)); }
export function fire(x, y, z, size) { particle(1, x, y, z, size, 1, rr(.35, .7), .1, rr(-1.5, 1.5), rr(2, 6), rr(-1.5, 1.5), rr(.3, .8)); }

const _pq = [0, 0, 0, 1];
export function stepParticles(dt, out) {
  if (!live) return;
  let any = 0;
  for (let i = 0; i < NP; i++) {
    if (P.life[i] <= 0) continue;
    any++;
    const k = P.k[i];
    P.life[i] -= dt;
    if (k === 0 || k === 3) {
      P.vy[i] -= 26 * dt;
      P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.z[i] += P.vz[i] * dt;
      if (k === 0) {
        const fl = groundAt(P.x[i], P.z[i], P.y[i]) + P.s[i] * .4;
        if (P.y[i] < fl) {
          if (fl < 0) { if (P.vy[i] < -6) splash(P.x[i], P.z[i], 2, 3); P.life[i] = 0; continue; }
          P.y[i] = fl; P.vx[i] *= .55; P.vz[i] *= .55; P.vy[i] = -P.vy[i] * .25; if (P.vy[i] < 2) P.vy[i] = 0;
        }
      } else if (P.y[i] < 0 && P.vy[i] < 0) P.life[i] = 0;
      P.a[i] += Math.hypot(P.vx[i], P.vz[i]) * dt * .3;
    } else {
      const drag = Math.exp(-dt * 1.5);
      P.vx[i] *= drag; P.vz[i] *= drag; P.vy[i] *= k === 1 ? 1 : Math.exp(-dt * .6);
      P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.z[i] += P.vz[i] * dt;
      if (k === 2) {                                        // puffs billow fast, then slow down; a gentle swirl and buoyancy carry them
        const u = P.life[i] / P.max[i], sw = P.a[i] * 1.7 + i;
        P.s[i] += dt * (.5 + 2.4 * u);
        P.vx[i] += Math.sin(sw) * dt * .9; P.vz[i] += Math.cos(sw * .8) * dt * .9; P.vy[i] += dt * .8 * u;
      }
      P.a[i] += dt;
    }
    const f = P.life[i] / P.max[i];
    let s = P.s[i];
    if (k === 0) s *= clamp(P.life[i] * 1.5, 0, 1); else if (k === 1) s *= f; else if (k === 2) s *= Math.min(1, f * 2.5) * Math.min(1, (1 - f) * 5 + .2); else s *= clamp(f * 3, 0, 1);
    qAxis(_pq, .6, .53, .6, P.a[i]);
    out.box(P.x[i], P.y[i], P.z[i], k === 1 ? M.EMIT : k === 2 ? M.SMOKE : M.SOLID, s, s, s, _pq,
      k === 1 ? P.r[i] * (1 + f) : k === 2 ? P.r[i] + (1 - f) * .2 : P.r[i], k === 1 ? P.g[i] * f + .1 : k === 2 ? P.g[i] + (1 - f) * .2 : P.g[i], k === 2 ? P.b[i] + (1 - f) * .21 : P.b[i],
      k === 0 ? .06 : k === 2 ? .85 * Math.min(1, f * 2) * Math.min(1, (1 - f) * 6 + .15) : 0, k === 0 ? 0 : SH.ELL);
  }
  if (!any) live = 0;
}

// ───────────────────────── explosions ─────────────────────────
export function explode(x, y, z, power = 6, from = null) {
  const wet = y < water(x, z) + 1 && groundAt(x, z, y) < -.5;
  if (wet) splash(x, z, 40, power * 2.2);
  else carve(x, y, z, power * .9, 16);
  for (let i = 0; i < 14 + power * 3; i++) fire(x + rr(-1, 1) * power * .3, y + rr(-.5, 1) * power * .3, z + rr(-1, 1) * power * .3, rr(.8, 2) * power * .35);
  for (let i = 0; i < 8 + power; i++) smoke(x + rr(-2, 2), y + rr(0, 2), z + rr(-2, 2), rr(1.2, 2.4) * power * .3, rr(.32, .55));
  for (let i = 0; i < 12; i++) particle(1, x, y, z, rr(.2, .4), 1, .85, .4, rr(-20, 20), rr(5, 25), rr(-20, 20), rr(.3, .7));
  const d = S.player ? Math.hypot(S.player.x - x, S.player.y - y, S.player.z - z) : 999;
  S.shake = Math.max(S.shake, clamp(power * 2 / (d + 5), 0, 1.4));
  if (S.sound) S.sound.boom(d, power);
  for (const h of hooks.explosion) h(x, y, z, power, from);
}

// ───────────────────────── rockets ─────────────────────────
const rockets = [];
export function fireRocket(x, y, z, dx, dy, dz, owner, speed = 110) {
  rockets.push({ x, y, z, vx: dx * speed, vy: dy * speed, vz: dz * speed, life: 4, owner });
  if (S.sound) S.sound.whoosh();
}
const _rq = [0, 0, 0, 1];
export function stepRockets(dt, out) {
  for (let r = rockets.length - 1; r >= 0; r--) {
    const k = rockets[r];
    k.life -= dt;
    const sub = Math.max(1, Math.ceil(Math.hypot(k.vx, k.vy, k.vz) * dt / 1.5));
    let boom = k.life <= 0;
    for (let s = 0; s < sub && !boom; s++) {
      k.x += k.vx * dt / sub; k.y += k.vy * dt / sub; k.z += k.vz * dt / sub;
      if (k.y < groundAt(k.x, k.z, k.y) || k.y < water(k.x, k.z) - .2 || hitPoint(k.x, k.y, k.z, .2)) boom = true;
      for (const v of S.vehicles) if (v !== k.owner && !v.gone && (k.x - v.x) ** 2 + (k.y - v.y - 1) ** 2 + (k.z - v.z) ** 2 < v.radius * v.radius) boom = true;
      for (const h of hooks.rocketHit) if (h(k.x, k.y, k.z)) boom = true;
    }
    if (Math.random() < .9) smoke(k.x, k.y, k.z, .5, .75);
    if (boom) { rockets.splice(r, 1); explode(k.x, k.y, k.z, 6, k.owner); continue; }
    const yaw = Math.atan2(k.vx, k.vz), pitch = Math.atan2(k.vy, Math.hypot(k.vx, k.vz));
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(-pitch / 2), sp = Math.sin(-pitch / 2);
    _rq[0] = cy * sp; _rq[1] = sy * cp; _rq[2] = -sy * sp; _rq[3] = cy * cp;
    out.box(k.x, k.y, k.z, M.METAL, .24, .24, 1.2, _rq, .3, .32, .3, 0, SH.CAPZ);
    out.box(k.x - k.vx * .009, k.y - k.vy * .009, k.z - k.vz * .009, M.EMIT, .35, .35, .7, _rq, 1, .7, .2, 0, SH.ELL);
  }
}
export function clearRockets() { rockets.length = 0; }

// ── floating shop signs: a small board with a picture of what the shop sells, hovering over the door, drawn only for shops within a short walk (nothing is baked into the buildings) ──
// icon boxes are [across, up, width, height, shade] on a 1 x 1 board
const W_ = [1, 1, 1], DK = [.25, .25, .27];
const ICON = {
  'Café': [[0, -.22, .62, .06, W_], [0, -.05, .4, .3, W_], [.27, -.05, .12, .18, W_], [.27, -.05, .05, .1, DK], [-.1, .2, .05, .16, [.85, .85, .9]], [.1, .22, .05, .16, [.85, .85, .9]]],
  'Diner': [[-.2, -.18, .06, .5, W_], [-.2, .16, .26, .07, W_], [-.31, .27, .04, .14, W_], [-.2, .27, .04, .14, W_], [-.09, .27, .04, .14, W_], [.2, -.2, .08, .3, W_], [.19, .12, .12, .42, [.85, .88, .92]]],
  'Shop': [[0, -.1, .56, .44, W_], [0, -.1, .56, .06, DK], [-.12, .22, .05, .2, W_], [.12, .22, .05, .2, W_], [0, .32, .29, .05, W_]],
  'Bookstore': [[0, -.2, .6, .2, [.9, .35, .3]], [0, -.2, .5, .06, W_], [0, .02, .54, .22, [.35, .6, .95]], [0, .02, .44, .06, W_], [.02, .22, .46, .18, [.95, .8, .3]]],
  'Gym': [[0, 0, .72, .07, W_], [-.3, 0, .1, .4, W_], [.3, 0, .1, .4, W_], [-.2, 0, .08, .28, W_], [.2, 0, .08, .28, W_]],
  'Gun Shop': [[0, .12, .62, .15, W_], [-.2, -.09, .15, .3, W_], [.04, -.04, .22, .06, W_], [-.28, .12, .12, .18, DK]],
  'Police Station': [[0, .1, .5, .34, W_], [0, -.14, .36, .22, W_], [0, -.3, .16, .12, W_], [0, .02, .14, .14, [.25, .45, 1]]],
};
const SIGN_RANGE = 32, _sq = [0, 0, 0, 1];
export function drawShopSigns(buf, cx, cz, t) {
  for (const b of S.buildings) {
    const ic = ICON[b.type]; if (!ic || !b.door) continue;
    const d = b.door, x = d.x + d.nx * .9, z = d.z + d.nz * .9, dist = Math.hypot(x - cx, z - cz); if (dist > SIGN_RANGE) continue;
    const y = b.y0 + 4.1 + Math.sin(t * 1.6 + b.x * .1) * .08, k = dist > SIGN_RANGE - 6 ? (SIGN_RANGE - dist) / 6 : 1, sg = b.sign || W_, sz = 1.15 * k;   // it shrinks away at the edge of range
    qYaw(_sq, Math.atan2(cx - x, cz - z));
    const fx = Math.cos(Math.atan2(cx - x, cz - z)), fz = -Math.sin(Math.atan2(cx - x, cz - z));      // the board's own "across" direction
    const at = (a, up, w, h, th, m, r, g, bl, o = 0) => buf.box(x + fx * a * sz + Math.sin(Math.atan2(cx - x, cz - z)) * o, y + up * sz, z + fz * a * sz + Math.cos(Math.atan2(cx - x, cz - z)) * o, m, w * sz, h * sz, th, _sq, r, g, bl);
    at(0, 0, 1, 1, .08, M.SOLID, sg[0] * .3, sg[1] * .3, sg[2] * .3);                    // the board
    at(0, -.53, 1.04, .07, .1, M.EMIT, sg[0], sg[1], sg[2]);                               // a lit rim under it
    for (const [a, up, w, h, c] of ic) at(a * .8, up * .8, w * .8, h * .8, .03, M.SOLID, c[0], c[1], c[2], .06);
  }
}
