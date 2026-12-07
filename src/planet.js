// The planet: pure math, shared by the main thread, the terrain worker and node tests (no DOM, no renderer).
// A sphere of radius R whose centre sits R below the origin, so the game's flat island is the tangent patch at the origin.
// The island and its streets stay exactly flat: the sphere is "lifted" to the tangent plane out to 4 km and lets go of it by 12 km
// (lift below), so everything built on flat coordinates keeps working, while beyond the island the world curves away for real:
// radial gravity, a horizon, continents and oceans from 3D noise, a moon. Ideas and noise from the user's airtest repo.
export const PLANET = { R: 150000, g0: 9.81, name: 'Skyhaven' };
PLANET.mu = PLANET.g0 * PLANET.R * PLANET.R;
export const CENTRE = [0, -PLANET.R, 0];
export const MOON = { name: 'Luna', R: 35000, dist: 900000, g0: 1.6, dir: [.55, .35, -.75] };
MOON.mu = MOON.g0 * MOON.R * MOON.R; MOON.soi = MOON.R + 90000;
{ const l = Math.hypot(...MOON.dir); MOON.dir = MOON.dir.map(v => v / l); MOON.pos = [CENTRE[0] + MOON.dir[0] * MOON.dist, CENTRE[1] + MOON.dir[1] * MOON.dist, CENTRE[2] + MOON.dir[2] * MOON.dist]; }
const R = PLANET.R, CX = CENTRE[0], CY = CENTRE[1], CZ = CENTRE[2];
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- 3D noise
function hash3(ix, iy, iz) { let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 1274126177)) | 0; h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function vnoise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10), w = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(hash3(ix, iy, iz), hash3(ix + 1, iy, iz), u), l(hash3(ix, iy + 1, iz), hash3(ix + 1, iy + 1, iz), u), v),
    l(l(hash3(ix, iy, iz + 1), hash3(ix + 1, iy, iz + 1), u), l(hash3(ix, iy + 1, iz + 1), hash3(ix + 1, iy + 1, iz + 1), u), v), w) * 2 - 1;
}
function fbm3(dx, dy, dz, freq, minWave, maxOct) {          // freq = features per radius; octaves stop at wavelength minWave (metres)
  const wave0 = 2 * Math.PI * R / freq, n = Math.max(1, Math.min(maxOct, 1 + Math.floor(Math.log2(wave0 / minWave))));
  let f = freq, a = 1, s = 0, ox = 17.3, oy = -9.1, oz = 4.7;
  for (let i = 0; i < n; i++) { s += a * vnoise3(dx * f + ox, dy * f + oy, dz * f + oz); a *= .5; f *= 2.03; ox += 31.7; oy -= 13.1; oz += 7.3; }
  return s * .55;
}
function ridged3(dx, dy, dz, freq, minWave, maxOct) {
  const wave0 = 2 * Math.PI * R / freq, n = Math.max(1, Math.min(maxOct, 1 + Math.floor(Math.log2(wave0 / minWave))));
  let f = freq, a = .5, s = 0;
  for (let i = 0; i < n; i++) { let v = 1 - Math.abs(vnoise3(dx * f + 5.7, dy * f + 2.3, dz * f - 8.1)); v *= v; s += v * a; a *= .5; f *= 2.03; }
  return s;
}
/** Planet-scale terrain on the unit direction (dx,dy,dz): oceans, continents, mountain ranges (metres above sea level). */
export function farHeight(dx, dy, dz, minWave = 20) {
  let h = -260 + 1500 * fbm3(dx, dy, dz, 2.2, minWave, 6);
  const mm = smooth(-.1, .3, fbm3(dx + 3, dy, dz, 3.5, Math.max(minWave, 2000), 3));
  const r = minWave > 2500 ? .3 : ridged3(dx, dy, dz, 14, minWave, 6);
  h += mm * 2800 * Math.pow(r, 1.7) * smooth(0, 300, h + 200);
  if (minWave < 600) h += 40 * fbm3(dx, dy, dz, 900, minWave, 4);
  if (minWave <= 30) h += 2.2 * vnoise3(dx * 6200, dy * 6200, dz * 6200);
  return h;
}

// ---------------------------------------------------------------- the island patch
let ISL = null;
export function setIsland(H, N, HALF, GRID) { ISL = { H, N, HALF, GRID }; }
export const ISLAND_HALF = 2400;
/** The game's own terrain at plane coordinates (x, z): the bilinear heightfield, -55 (seabed) outside its square. */
export function islandH(x, z) {
  if (!ISL) return -55;
  const { H, N, HALF, GRID } = ISL;
  if (x <= -HALF || z <= -HALF || x >= HALF - 1 || z >= HALF - 1) return -55;
  const fx = (x + HALF) / GRID, fz = (z + HALF) / GRID, i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = j * N + i;
  return (H[o] * (1 - u) + H[o + 1] * u) * (1 - v) + (H[o + N] * (1 - u) + H[o + N + 1] * u) * v;
}

// ---------------------------------------------------------------- the lift: flat island, true sphere beyond
const A0 = 4000 / R, A1 = 12000 / R;
/** How far the flat plane stands above the sphere along a ray at angle a from the tangent point (it is R/cos a - R at 4 km, fading to nothing by 12 km). */
export function lift(a) { if (a >= A1) return 0; return (1 / Math.cos(a) - 1) * R * (1 - smooth(A0, A1, a)); }
/** Terrain height above local sea level in direction d. */
export function surfaceH(dx, dy, dz, minWave = 20) {
  const a = Math.acos(clamp(dy, -1, 1)), dist = a * R;
  const w = dy > 0 ? smooth(25000, 70000, dist) : 1;
  let local = -55;
  if (dy > .9 && dist < 3500) local = islandH(dx * R / dy, dz * R / dy);
  if (w <= 0) return local;
  return local * (1 - w) + farHeight(dx, dy, dz, minWave) * w;
}
/** Is direction d over the flat island square (the real island mesh draws there)? */
export function overIsland(dx, dy, dz) { return dy > .9 && Math.abs(dx * R / dy) < ISLAND_HALF && Math.abs(dz * R / dy) < ISLAND_HALF; }

// ---------------------------------------------------------------- frames, ground and gravity for the flight model (positions are in game coordinates)
const _d = [0, 0, 0], _fr = { ex: 1, ey: 0, ez: 0, nx: 0, ny: 0, nz: -1 };
export function dirOf(px, py, pz, out = _d) { const vx = px - CX, vy = py - CY, vz = pz - CZ, r = Math.hypot(vx, vy, vz); out[0] = vx / r; out[1] = vy / r; out[2] = vz / r; return r; }
/** East and north at a direction (east = N x d with N = (0,0,-1), north = d x east). */
export function frameDir(dx, dy, dz) {
  let ex = dy, ey = -dx, ez = 0, l = Math.hypot(ex, ey, ez);
  if (l < 1e-6) { ex = 1; ey = 0; ez = 0; l = 1; }
  ex /= l; ey /= l; ez /= l; _fr.ex = ex; _fr.ey = ey; _fr.ez = ez;
  _fr.nx = dy * ez - dz * ey; _fr.ny = dz * ex - dx * ez; _fr.nz = dx * ey - dy * ex; return _fr;
}
/** Height above local sea level of a point. */
export function pointAlt(px, py, pz) { const r = dirOf(px, py, pz); return r - R - lift(Math.acos(clamp(_d[1], -1, 1))); }
/** Ground height above local sea level below/above a point (the real island is flat and exact; elsewhere the planet's terrain). */
export function groundAlt(px, py, pz, minWave = 20) { dirOf(px, py, pz); return surfaceH(_d[0], _d[1], _d[2], minWave); }
const surfPoint = (dx, dy, dz, minWave, out) => { const a = Math.acos(clamp(dy, -1, 1)), h = Math.max(surfaceH(dx, dy, dz, minWave), 0), r = R + lift(a) + h; out[0] = CX + dx * r; out[1] = CY + dy * r; out[2] = CZ + dz * r; return out; };
/** Surface normal at a point: radial, tilted by the slope of the terrain (central differences 6 m either side). */
export function groundNormal(px, py, pz, out) {
  const r = dirOf(px, py, pz), dx = _d[0], dy = _d[1], dz = _d[2];
  if (dy > .99 && Math.abs(px) < ISLAND_HALF && Math.abs(pz) < ISLAND_HALF) {          // the flat island: slope from the heightfield
    const e = 3, hx = islandH(px + e, pz) - islandH(px - e, pz), hz = islandH(px, pz + e) - islandH(px, pz - e), l = Math.hypot(hx / (2 * e), 1, hz / (2 * e));
    out[0] = -hx / (2 * e) / l; out[1] = 1 / l; out[2] = -hz / (2 * e) / l; return out;
  }
  frameDir(dx, dy, dz); const e = 6 / r, F = _fr, a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0], d2 = [0, 0, 0];
  const n = (x, y, z) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
  const pE1 = n(dx + F.ex * e, dy + F.ey * e, dz + F.ez * e), pE0 = n(dx - F.ex * e, dy - F.ey * e, dz - F.ez * e), pN1 = n(dx + F.nx * e, dy + F.ny * e, dz + F.nz * e), pN0 = n(dx - F.nx * e, dy - F.ny * e, dz - F.nz * e);
  surfPoint(pE1[0], pE1[1], pE1[2], 20, a); surfPoint(pE0[0], pE0[1], pE0[2], 20, b); surfPoint(pN1[0], pN1[1], pN1[2], 20, c); surfPoint(pN0[0], pN0[1], pN0[2], 20, d2);
  const tx = a[0] - b[0], ty = a[1] - b[1], tz = a[2] - b[2], sx = c[0] - d2[0], sy = c[1] - d2[1], sz = c[2] - d2[2];
  let nx = ty * sz - tz * sy, ny = tz * sx - tx * sz, nz = tx * sy - ty * sx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  if (nx * dx + ny * dy + nz * dz < 0) { nx = -nx; ny = -ny; nz = -nz; }
  out[0] = nx; out[1] = ny; out[2] = nz; return out;
}
const GV = { g: PLANET.g0, x: 0, y: -1, z: 0 };
/** Gravity: radial toward the centre, falling with the square of the distance above the surface. */
export function gravityAt(x, y, z) {
  const vx = x - CX, vy = y - CY, vz = z - CZ, r = Math.hypot(vx, vy, vz), gp = r > R ? PLANET.mu / (r * r) : PLANET.g0;
  let gx = -vx / r * gp, gy = -vy / r * gp, gz = -vz / r * gp;
  const mx = x - MOON.pos[0], my = y - MOON.pos[1], mz = z - MOON.pos[2], rm = Math.hypot(mx, my, mz);
  if (rm < 6e5) { const gm = rm > MOON.R ? MOON.mu / (rm * rm) : MOON.g0; gx -= mx / rm * gm; gy -= my / rm * gm; gz -= mz / rm * gm; }          // the moon pulls too, once you are anywhere near it
  const g = Math.hypot(gx, gy, gz) || 1e-9; GV.g = g; GV.x = gx / g; GV.y = gy / g; GV.z = gz / g; return GV;
}
/** Which body is the local one: 0 the planet, 1 the moon (inside its sphere of influence). */
export function bodyAt(x, y, z) { return Math.hypot(x - MOON.pos[0], y - MOON.pos[1], z - MOON.pos[2]) < MOON.soi ? 1 : 0; }
/** The centre of the local body (planet, or the moon inside its sphere of influence). */
export const centreFor = (x, y, z) => (bodyAt(x, y, z) ? MOON.pos : CENTRE);
/** Orbit round the local body: apoapsis and periapsis heights above its surface, eccentricity, period; escape when the orbit is open. */
export function orbitOf(px, py, pz, vx, vy, vz) {
  const moon = bodyAt(px, py, pz), c = moon ? MOON.pos : CENTRE, mu = moon ? MOON.mu : PLANET.mu, Rb = moon ? MOON.R : R;
  const rx = px - c[0], ry = py - c[1], rz = pz - c[2], r = Math.hypot(rx, ry, rz), v2 = vx * vx + vy * vy + vz * vz;
  const hx = ry * vz - rz * vy, hy = rz * vx - rx * vz, hz = rx * vy - ry * vx, h2 = hx * hx + hy * hy + hz * hz, eps = v2 / 2 - mu / r;
  const e = Math.sqrt(Math.max(0, 1 + 2 * eps * h2 / (mu * mu)));
  if (eps >= 0) return { moon, escape: true, e, pe: h2 / (mu * (1 + e)) - Rb };
  const a = -mu / (2 * eps);
  return { moon, escape: false, e, ap: a * (1 + e) - Rb, pe: a * (1 - e) - Rb, period: 2 * Math.PI * Math.sqrt(a * a * a / mu) };
}
/** Height above the nearest body's surface (for depth ranges and the camera). */
export function nearestAlt(x, y, z) { const a = Math.hypot(x - CX, y - CY, z - CZ) - R, b = Math.hypot(x - MOON.pos[0], y - MOON.pos[1], z - MOON.pos[2]) - MOON.R; return Math.min(a, b); }
/** A point at plane coordinates (x, z) and height h above sea level: on the island this is just (x, h, z). */
export function surfacePoint(x, z, h = 0, out = [0, 0, 0]) {
  const dx = x, dy = R, dz = z, l = Math.hypot(dx, dy, dz), a = Math.atan2(Math.hypot(x, z), R), r = R + lift(a) + h;
  out[0] = CX + dx / l * r; out[1] = CY + dy / l * r; out[2] = CZ + dz / l * r; return out;
}

// ---------------------------------------------------------------- colours
const mix3 = (a, b, t, o) => { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; return o; };
const C = { deep: [.04, .16, .34], shallow: [.1, .42, .52], grass: [.28, .45, .2], dry: [.5, .5, .28], forest: [.11, .29, .14], tundra: [.45, .5, .4], rock: [.45, .42, .4], snow: [.95, .96, .98], sand: [.78, .72, .52], island: [.3, .45, .2] };
export function planetColor(dx, dy, dz, h, ny, out) {
  const t = [0, 0, 0];
  if (h < 0) { mix3(C.deep, C.shallow, smooth(-90, 0, h), out); }
  else {
    const n1 = vnoise3(dx * 90 + 3, dy * 90, dz * 90) * .5 + .5, n2 = vnoise3(dx * 700, dy * 700, dz * 700);
    const f = smooth(0, .5, fbm3(dx + 5, dy, dz, 60, 2500, 3)) * (1 - smooth(500, 900, h));
    mix3(C.grass, C.dry, n1, out); mix3(out, C.forest, f * .85, out); mix3(out, C.tundra, smooth(650, 1000, h), out);
    mix3(out, C.rock, Math.max(smooth(.22, .5, 1 - ny), smooth(950, 1500, h) * .8), out);
    mix3(out, C.snow, smooth(1250, 1450, h + n1 * 120) * (1 - smooth(.35, .6, 1 - ny)), out);
    mix3(out, C.sand, 1 - smooth(1.5, 7, h + n1 * 3), out);
    const k = 1 + .14 * n2; out[0] *= k; out[1] *= k; out[2] *= k;
  }
  const ice = smooth(.8, .92, Math.abs(dz)); if (ice > 0) mix3(out, C.snow, ice, out);        // polar caps
  return out;
}

// ---------------------------------------------------------------- cube-sphere terrain patches
export const PATCH_N = 16;                     // cells per patch edge (17 x 17 vertices)
export const MAX_LEVEL = 11;                   // level 11 patches are about 115 m wide (7 m cells)
const FACE = [(a, b) => [1, b, -a], (a, b) => [-1, b, a], (a, b) => [a, 1, -b], (a, b) => [a, -1, b], (a, b) => [a, b, 1], (a, b) => [-a, b, -1]];
export function cubeDir(face, u, v, out) { const p = FACE[face](Math.tan(u * Math.PI / 4), Math.tan(v * Math.PI / 4)), l = Math.hypot(p[0], p[1], p[2]); out[0] = p[0] / l; out[1] = p[1] / l; out[2] = p[2] / l; return out; }
export const patchArc = level => (Math.PI / 2) * R / (1 << level);
export const PATCH_VERTS = (PATCH_N + 1) * (PATCH_N + 1) + 4 * (PATCH_N + 1);
const _ix = { 0: null, 1: null };
/** Index list for one patch (vertex numbers local to the patch): the grid, then four skirts hiding the cracks between levels. */
export function patchIndices(flip) {
  if (_ix[flip ? 1 : 0]) return _ix[flip ? 1 : 0];
  const N = PATCH_N, V = (N + 1) * (N + 1), idx = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c); }
  const edge = (a0, da, s0) => { for (let i = 0; i < N; i++) { const a = a0 + da * i, b = a + da, s = s0 + i, t = s + 1; idx.push(a, b, s, b, t, s, a, s, b, b, s, t); } };       // skirts drawn both ways round
  edge(0, 1, V); edge(N * (N + 1), 1, V + (N + 1)); edge(0, N + 1, V + 2 * (N + 1)); edge(N, N + 1, V + 3 * (N + 1));
  return (_ix[flip ? 1 : 0] = Uint32Array.from(idx));
}
/** Everything the renderer needs for one patch: vertices as position(3) normal(3) colour(3) in game coordinates, plus which vertices are over the real island. */
export function patchData(face, level, pi, pj) {
  const n = 1 << level, u0 = -1 + 2 * pi / n, v0 = -1 + 2 * pj / n, N = PATCH_N, du = 2 / n / N, W1 = N + 3, spacing = patchArc(level) / N, minWave = Math.max(20, spacing * 2.5), d = [0, 0, 0];
  const cd = cubeDir(face, u0 + 1 / n, v0 + 1 / n, [0, 0, 0]);
  const hs = new Float32Array(W1 * W1), dirs = new Float32Array(W1 * W1 * 3), rr = new Float32Array(W1 * W1);
  for (let j = -1; j <= N + 1; j++) for (let i = -1; i <= N + 1; i++) {
    const k = (j + 1) * W1 + (i + 1); cubeDir(face, u0 + i * du, v0 + j * du, d);
    dirs[k * 3] = d[0]; dirs[k * 3 + 1] = d[1]; dirs[k * 3 + 2] = d[2];
    const h = surfaceH(d[0], d[1], d[2], minWave); hs[k] = h;
    rr[k] = R + lift(Math.acos(clamp(d[1], -1, 1))) + Math.max(h, 0);              // the sea is a flat surface at sea level
  }
  const P = k => [CX + dirs[k * 3] * rr[k], CY + dirs[k * 3 + 1] * rr[k], CZ + dirs[k * 3 + 2] * rr[k]];
  const V = (N + 1) * (N + 1), T = V + 4 * (N + 1), verts = new Float32Array(T * 9), flags = new Uint8Array(T), c3 = [0, 0, 0], skirt = spacing * 3 + patchArc(level) * .01;
  const put = (idx, k, drop) => {
    const p = P(k), dx = dirs[k * 3], dy = dirs[k * 3 + 1], dz = dirs[k * 3 + 2];
    const a = P(k + 1), b = P(k - 1), c = P(k + W1), e = P(k - W1);
    const tx = a[0] - b[0], ty = a[1] - b[1], tz = a[2] - b[2], sx = c[0] - e[0], sy = c[1] - e[1], sz = c[2] - e[2];
    let nx = ty * sz - tz * sy, ny = tz * sx - tx * sz, nz = tx * sy - ty * sx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    if (nx * dx + ny * dy + nz * dz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    planetColor(dx, dy, dz, hs[k], nx * dx + ny * dy + nz * dz, c3);
    const o = idx * 9; verts[o] = p[0] - dx * drop; verts[o + 1] = p[1] - dy * drop; verts[o + 2] = p[2] - dz * drop; verts[o + 3] = nx; verts[o + 4] = ny; verts[o + 5] = nz; verts[o + 6] = c3[0]; verts[o + 7] = c3[1]; verts[o + 8] = c3[2];
    flags[idx] = overIsland(dx, dy, dz) ? 1 : 0;
  };
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) put(j * (N + 1) + i, (j + 1) * W1 + (i + 1), 0);
  let s = V;
  for (let i = 0; i <= N; i++) put(s++, 1 * W1 + (i + 1), skirt);
  for (let i = 0; i <= N; i++) put(s++, (N + 1) * W1 + (i + 1), skirt);
  for (let j = 0; j <= N; j++) put(s++, (j + 1) * W1 + 1, skirt);
  for (let j = 0; j <= N; j++) put(s++, (j + 1) * W1 + (N + 1), skirt);
  const kc = (N / 2 + 1) * W1 + N / 2 + 1, tu = P(kc + 1), tv = P(kc + W1), tb = P(kc - 1), tw = P(kc - W1);
  const ux = tu[0] - tb[0], uy = tu[1] - tb[1], uz = tu[2] - tb[2], vx = tv[0] - tw[0], vy = tv[1] - tw[1], vz = tv[2] - tw[2];
  const flip = ((uy * vz - uz * vy) * cd[0] + (uz * vx - ux * vz) * cd[1] + (ux * vy - uy * vx) * cd[2]) < 0;
  return { face, level, i: pi, j: pj, verts, flags, flip, cd: [cd[0], cd[1], cd[2]], radius: patchArc(level) * .8 };
}
