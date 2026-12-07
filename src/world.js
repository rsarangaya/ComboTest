// World generator: island, three cities, highways, harbour, airport, scenery.
// Pure and deterministic. The main thread imports the constants; the heavy work runs in a worker
// (this same file, started with { type: 'module' }) so the loading bar keeps moving.

export const HALF = 2400;          // terrain covers [-HALF, HALF]²
export const GRID = 12;            // terrain vertex spacing (m)
export const N = HALF * 2 / GRID + 1;
export const V = 3;                // building voxel / storey size (m)
export const BLOCK = 48;           // city block pitch (m)
export const BATHY = 256, BHALF = 3200;   // seabed depth texture: BATHY² texels over [-BHALF, BHALF]²
export const INST = 16;            // floats per box instance

// Material numbers shared with the shaders (gfx.js)
export const M = { SOLID: 0, FACADE: 1, EMIT: 2, CITY: 3, ROAD: 4, GLASS: 5, LEAF: 6, TILE: 7, RUNWAY: 8, WOOD: 9,
  METAL: 10, FOUNTAIN: 11, SCREEN: 12, RIBBED: 13, GRASS: 14, CARPET: 15, VOXEL: 16, SMOKE: 17, GLOW: 18 };
// Facade styles (instance extra)
export const STYLE = { OFFICE: 0, HOME: 1, PLAIN: 2, STRIPE: 3 };

// ───────────────────────── noise ─────────────────────────
function hash(ix, iz) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
function fbm(x, z, oct) {
  let s = 0, a = .5, t = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x, z); t += a; a *= .5; const nx = x * 1.7 - z * 1.1 + 17.3; z = x * 1.1 + z * 1.7 - 9.1; x = nx; }
  return s / t;
}
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const round3 = v => Math.round(v / 3) * 3;
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// The island before roads and cities are cut into it.
export function rawHeight(x, z) {
  const warp = (fbm(x * .0008 + 11, z * .0008 - 7, 4) - .5) * .45;
  // main island (west) and Mesa island (east), a deep strait between them
  const dm = Math.hypot((x + 700) / 1260, z / 1900) + warp;
  const de = Math.hypot((x - 1520) / 560, (z - 380) / 820) + warp * .8;
  const main = 1 - dm, east = (1 - de) * .9;
  const land = Math.max(main, east);
  let h = Math.max(main * 120 - 16, east * 52 - 9);                  // Mesa island is low and rolling
  h += (fbm(x * .0021, z * .0021, 5) - .45) * (main > east ? 70 : 26) * smooth(.05, .35, land);
  const mx = (x + 800) / 480, mz = (z - 200) / 520;             // the mountain on the main island
  h += 230 * Math.exp(-(mx * mx + mz * mz) * 1.6) * (.75 + .5 * fbm(x * .006, z * .006, 3)) * smooth(0, .3, 1 - dm);
  const ix = (x - 2000) / 230, iz = (z - 1750) / 200;           // lighthouse islet
  h = Math.max(h, 26 * (1 - ix * ix - iz * iz) - 4 + fbm(x * .02, z * .02, 2) * 6);
  return h < -2 ? Math.max(-55, -2 + (h + 2) * 1.6) : h;
}

// ───────────────────────── layout ─────────────────────────
export const CITIES = [
  { name: 'Port Calder', cx: 240, cz: 336, R: 5, y: 3, harbour: 'E', tall: 1, gang: 0, palette: [[.62,.64,.7],[.74,.66,.56],[.48,.57,.66],[.7,.5,.44],[.83,.8,.74],[.42,.46,.56]] },
  { name: 'Mesa Ridge', cx: 1200, cz: 432, R: 3, y: 9, harbour: 'W', tall: .3, gang: 1, palette: [[.85,.72,.55],[.78,.56,.42],[.9,.85,.72],[.66,.6,.5],[.82,.68,.6]] },
  { name: 'Northfield', cx: -720, cz: -1056, R: 3, y: 0, tall: .5, palette: [[.7,.7,.72],[.6,.66,.62],[.76,.7,.62],[.55,.6,.7],[.8,.76,.7]], gang: 2 },
  // the towns of the World Expansion workbook (sites checked against the real terrain; the quirks are read by life.js, police.js and quests.js).
  // pop: crowd density · noFlee: loud work, nobody bolts at gunfire · elder: share of old people · coat: always dressed for the cold · noWork: no job givers · gang: whose turf
  { name: 'Brackwater', cx: 408, cz: -144, R: 2, y: 0, tall: .4, pop: .8, noFlee: true, gang: 0, palette: [[.46,.48,.52],[.58,.5,.42],[.4,.44,.5],[.62,.42,.36],[.7,.68,.64],[.36,.4,.46]] },
  { name: 'Thistledown', cx: -312, cz: 1200, R: 2, y: 0, tall: .1, pop: .3, elder: .5, palette: [[.84,.8,.66],[.76,.74,.6],[.9,.88,.8],[.66,.7,.52],[.8,.72,.56],[.6,.62,.48]] },
  { name: 'Dray Quarry', cx: -1368, cz: 528, R: 1, y: 0, tall: .1, pop: .5, noFlee: true, coat: true, palette: [[.58,.56,.5],[.66,.64,.58],[.48,.48,.44],[.72,.7,.62],[.5,.5,.46],[.4,.42,.4]] },
  { name: 'Cindermoor', cx: -1320, cz: -240, R: 2, y: 0, tall: .2, pop: .25, elder: .7, coat: true, noWork: true, palette: [[.42,.4,.38],[.5,.46,.42],[.36,.36,.34],[.46,.42,.38],[.54,.5,.44],[.32,.32,.32]] },
  { name: 'Oldcast', cx: -240, cz: -312, R: 2, y: 0, tall: .3, pop: 1.2, gang: 2, palette: [[.6,.58,.54],[.52,.54,.52],[.7,.66,.58],[.46,.5,.5],[.64,.56,.46],[.42,.44,.44]] },
  { name: 'Gullwick', cx: -200, cz: -1000, R: 2, y: 0, tall: .25, pop: .7, gang: 2, palette: [[.56,.58,.56],[.64,.62,.56],[.48,.52,.52],[.7,.64,.5],[.5,.54,.5],[.4,.44,.46]] },
  { name: 'Lowmoor', cx: 1248, cz: 0, R: 2, y: 0, tall: .2, pop: .6, gang: 1, palette: [[.8,.72,.58],[.74,.64,.5],[.86,.8,.68],[.68,.58,.46],[.78,.7,.56],[.6,.54,.44]] },
  { name: 'Tolliver', cx: 1680, cz: 672, R: 2, y: 0, tall: .3, pop: .8, gang: 1, palette: [[.82,.74,.6],[.7,.6,.5],[.88,.82,.7],[.64,.66,.66],[.76,.66,.52],[.56,.6,.62]] },
  { name: 'Stonecross', cx: 1536, cz: 192, R: 1, y: 0, tall: .1, pop: .5, gang: 1, palette: [[.76,.7,.58],[.68,.62,.5],[.84,.78,.66],[.6,.56,.46],[.72,.64,.52],[.54,.52,.44]] },
];
// runway along x, north of Northfield
export const AIRPORT = { x: -780, z: -1440, len: 1080, wid: 36, apron: { x0: -1040, x1: -540, z0: -1385, z1: -1265 } };
export const LIGHTHOUSE = { x: 2010, z: 1760 };

const TYPES = ['Café', 'Shop', 'Office', 'Apartments', 'Bank', 'Gym', 'Diner', 'Bookstore'];
const SIGN = { 'Café': [1, .55, .2], 'Shop': [.3, .8, 1], 'Office': [.7, .8, 1], 'Apartments': [1, .85, .5], 'Bank': [.4, 1, .5], 'Gym': [1, .3, .35],
  'Diner': [1, .3, .7], 'Bookstore': [.75, .55, 1], 'Terminal': [.3, .75, 1], 'Hangar': [1, .8, .3], 'Lighthouse': [1, .95, .7], 'Warehouse': [1, .7, .3] };

export function generate(progress = () => {}) {
  const rnd = mulberry(90210);
  const rr = (a, b) => a + rnd() * (b - a);
  const pick = a => a[rnd() * a.length | 0];

  // raw heightfield
  const H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = rawHeight(-HALF + i * GRID, -HALF + j * GRID);
  progress(.15, 'Raising the island');
  const rawAt = (x, z) => {
    const fx = clamp((x + HALF) / GRID, 0, N - 1.001), fz = clamp((z + HALF) / GRID, 0, N - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = j * N + i;
    return (H[o] * (1 - u) + H[o + 1] * u) * (1 - v) + (H[o + N] * (1 - u) + H[o + N + 1] * u) * v;
  };

  // city plateaus sit on whole storeys so windows line up with floors
  for (const c of CITIES) {
    if (!c.y) { let s = 0; for (let k = 0; k < 9; k++) s += rawAt(c.cx + (k % 3 - 1) * c.R * 40, c.cz + ((k / 3 | 0) - 1) * c.R * 40); c.y = Math.max(3, round3(s / 9)); }
    c.x0 = c.cx - c.R * BLOCK; c.x1 = c.cx + c.R * BLOCK; c.z0 = c.cz - c.R * BLOCK; c.z1 = c.cz + c.R * BLOCK;
  }
  // a highway can only climb so much: where two linked towns sit at heights a road cannot join (Port Calder at 3 m, Oldcast at 66 m, 800 m apart),
  // ease the towns' plateaus towards each other until every link is under a drivable grade over its (slightly winding) length. Port Calder, the harbour, stays put.
  for (const c of CITIES) c.y0 = c.y;
  const LINKS = [[0, 7, 90], [7, 2, 90], [0, 3, 50], [0, 4, 100], [7, 6, 100], [6, 5, 70], [2, 8, 90], [1, 9, 50], [1, 11, 50], [11, 10, 50]];
  for (let it = 0; it < 60; it++) for (const [i, j] of LINKS) {
    const a = CITIES[i], b = CITIES[j], EA = exitNode(a, b.cx, b.cz), EB = exitNode(b, a.cx, a.cz), ok = Math.max(60, Math.hypot(EA.x - EB.x, EA.z - EB.z)) * 1.05 * .036, dy = b.y - a.y;
    if (Math.abs(dy) <= ok) continue;
    const ex = Math.abs(dy) - ok, sg = Math.sign(dy);
    if (i === 0) b.y -= sg * ex; else if (j === 0) a.y += sg * ex; else { a.y += sg * ex / 2; b.y -= sg * ex / 2; }
  }
  for (const c of CITIES) c.y = Math.max(3, round3(c.y));
  AIRPORT.y = CITIES[2].y;
  // flat zones: [x0, z0, x1, z1, surfaceY, blend]
  // how far the land rises above the town just outside it: the plateau meets it over about 5 m of run per metre of rise, not the old fixed 70 m (a 50 degree wall beside Port Calder)
  const rise = c => { let r = 0; for (let t = 0; t <= 24; t++) { const u = t / 24; for (const [x, z] of [[c.x0 - 40 + u * (c.x1 - c.x0 + 80), c.z0 - 40], [c.x0 - 40 + u * (c.x1 - c.x0 + 80), c.z1 + 40], [c.x0 - 40, c.z0 - 40 + u * (c.z1 - c.z0 + 80)], [c.x1 + 40, c.z0 - 40 + u * (c.z1 - c.z0 + 80)]]) r = Math.max(r, rawAt(x, z) - c.y); } return r; };
  const zones = CITIES.map(c => [c.x0 - 6, c.z0 - 6, c.x1 + 6, c.z1 + 6, c.y, Math.min(360, Math.max(70, Math.abs(c.y - c.y0) * 8, rise(c) * 5))]);   // a town moved a long way gets a long, gentle cut or fill, not a canyon wall
  zones.push([AIRPORT.x - AIRPORT.len / 2 - 40, AIRPORT.z - 60, AIRPORT.x + AIRPORT.len / 2 + 40, AIRPORT.apron.z1 + 42, AIRPORT.y - .4, 90, 1]);     // the land sits a little under the runway and apron slabs, so they never z-fight with it   // includes the terminal and hangars

  // ── highways: Catmull-Rom through the city exits and a wobble in the middle ──
  const highways = [];
  function exitNode(c, tx, tz) {          // the city's boundary intersection nearest the target
    let best = null, bd = 1e18;
    for (let i = -c.R; i <= c.R; i++) for (let j = -c.R; j <= c.R; j++) {
      if (Math.abs(i) !== c.R && Math.abs(j) !== c.R) continue;
      if (Math.abs(i) === c.R && Math.abs(j) === c.R) continue;      // not the corners
      const x = c.cx + i * BLOCK, z = c.cz + j * BLOCK, d = Math.hypot(x - tx, z - tz);
      if (d < bd) { bd = d; best = { x, z, nx: Math.abs(i) === c.R ? Math.sign(i) : 0, nz: Math.abs(j) === c.R ? Math.sign(j) : 0 }; }
    }
    return best;
  }
  function road(a, b, wob) {
    const A = exitNode(a, b.cx, b.cz), B = exitNode(b, a.cx, a.cz);
    const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, dx = B.x - A.x, dz = B.z - A.z, L = Math.hypot(dx, dz);
    const ctrl = [[A.x - A.nx * 60, A.z - A.nz * 60], [A.x, A.z], [A.x + A.nx * 140, A.z + A.nz * 140],
      [mx - dz / L * wob, mz + dx / L * wob], [B.x + B.nx * 140, B.z + B.nz * 140], [B.x, B.z], [B.x - B.nx * 60, B.z - B.nz * 60]];
    const pts = [];
    for (let s = 1; s < ctrl.length - 2; s++) {
      const p0 = ctrl[s - 1], p1 = ctrl[s], p2 = ctrl[s + 1], p3 = ctrl[s + 2];
      const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 24));
      for (let k = 0; k < n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t;
        const f = (i) => .5 * (2 * p1[i] + (-p0[i] + p2[i]) * t + (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2 + (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t3);
        pts.push([f(0), f(1)]);
      }
    }
    pts.push([B.x, B.z]);
    // the spline can double back into a hairpin where the exit direction points away from the other town: even the points out, then relax the bends
    // (stronger away from the city ends, which keep leaving at right angles) until nothing is tighter than a real road could take
    { const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
      const tot = cum[cum.length - 1], m = Math.max(4, Math.round(tot / 12)), ev = [];
      for (let q = 0, k = 1; q <= m; q++) { const d = tot * q / m; while (k < cum.length - 1 && cum[k] < d) k++; const u = (d - cum[k - 1]) / ((cum[k] - cum[k - 1]) || 1); ev.push([pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * u, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * u]); }
      for (let it = 0; it < 1500; it++) for (let k = 1; k < m; k++) { const d = Math.min(tot * k / m, tot - tot * k / m), wt = smooth(20, 320, d) * .5; ev[k][0] += ((ev[k - 1][0] + ev[k + 1][0]) / 2 - ev[k][0]) * wt; ev[k][1] += ((ev[k - 1][1] + ev[k + 1][1]) / 2 - ev[k][1]) * wt; }
      pts.length = 0; for (const e of ev) pts.push(e);
      // then cut every 12 m piece into three along the curve itself (Catmull-Rom), so the slabs laid along it turn by small angles and leave no wedge-shaped gaps on the outside of a bend
      const sm = ev.slice(); pts.length = 0;
      for (let q = 0; q + 1 < sm.length; q++) {
        const p0 = sm[Math.max(0, q - 1)], p1 = sm[q], p2 = sm[q + 1], p3 = sm[Math.min(sm.length - 1, q + 2)];
        for (let r = 0; r < 3; r++) { const t = r / 3, t2 = t * t, t3 = t2 * t; pts.push([0, 1].map(i => .5 * (2 * p1[i] + (-p0[i] + p2[i]) * t + (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2 + (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t3))); }
      }
      pts.push(sm[sm.length - 1].slice()); }
    // height profile: smoothed terrain, never below the shore, max 7% grade, pinned to both cities
    const n = pts.length, y = new Float64Array(n), len = new Float64Array(n);
    for (let k = 0; k < n; k++) { y[k] = Math.max(4, rawAt(pts[k][0], pts[k][1])); if (k) len[k] = len[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); }
    for (let pass = 0; pass < 3; pass++) { const c = y.slice(); for (let k = 0; k < n; k++) { let s = 0, w = 0; for (let m = -18; m <= 18; m++) { const q = clamp(k + m, 0, n - 1); s += c[q]; w++; } y[k] = s / w; } }
    const total = len[n - 1];
    for (let k = 0; k < n; k++) {
      const ta = smooth(220, 0, len[k]), tb = smooth(total - 220, total, len[k]);
      y[k] = y[k] * (1 - ta) + (a.y + .1) * ta; y[k] = y[k] * (1 - tb) + (b.y + .1) * tb;
    }
    // pin both ends to the cities first, then hold every grade under 7% without moving the ends (no step at the city edge)
    y[0] = a.y + .1; y[n - 1] = b.y + .1;
    const GR = .045;                       // 4.5% at most: gentle enough to drive at speed without launching off the crest
    for (let k = 1; k < n - 1; k++) {      // first stay inside the band both ends can reach, so the two pinned ends never fight the grade limit
      const lo = Math.max(y[0] - GR * len[k], y[n - 1] - GR * (total - len[k])), hi = Math.min(y[0] + GR * len[k], y[n - 1] + GR * (total - len[k]));
      y[k] = lo <= hi ? clamp(y[k], lo, hi) : (lo + hi) / 2;
    }
    for (let it = 0; it < 240; it++) {
      for (let k = 1; k < n - 1; k++) { const g = (len[k] - len[k - 1]) * GR; y[k] = clamp(y[k], y[k - 1] - g, y[k - 1] + g); }
      for (let k = n - 2; k > 0; k--) { const g = (len[k + 1] - len[k]) * GR; y[k] = clamp(y[k], y[k + 1] - g, y[k + 1] + g); }
    }
    highways.push({ pts: pts.map((p, k) => [p[0], y[k], p[1]]), a: CITIES.indexOf(a), b: CITIES.indexOf(b), A, B, name: 'H' + (highways.length + 1) + ' ' + a.name + ' – ' + b.name + ' Highway' });
  }
  // Port Calder to Northfield now runs through Oldcast; Mesa Ridge is across the water (boats, the ferry or a plane) and has its own roads
  for (const [i, j, wob] of LINKS) road(CITIES[i], CITIES[j], wob);
  progress(.25, 'Surveying highways');

  // segment list + spatial bins for "how far is the nearest road"
  const segs = [];                 // x0,y0,z0,x1,y1,z1
  const segRoad = [];              // which highway each segment belongs to, so the game can name the road you are on
  highways.forEach((h, hi) => { for (let k = 0; k + 1 < h.pts.length; k++) { segs.push(...h.pts[k], ...h.pts[k + 1]); segRoad.push(hi); } });
  const SEG = new Float32Array(segs), NS = SEG.length / 6, BIN = 64, NB = Math.ceil(HALF * 2 / BIN);
  const bins = Array.from({ length: NB * NB }, () => []);
  for (let s = 0; s < NS; s++) {
    const o = s * 6, x0 = Math.min(SEG[o], SEG[o + 3]) - 100, x1 = Math.max(SEG[o], SEG[o + 3]) + 100;
    const z0 = Math.min(SEG[o + 2], SEG[o + 5]) - 60, z1 = Math.max(SEG[o + 2], SEG[o + 5]) + 60;
    for (let bx = Math.max(0, (x0 + HALF) / BIN | 0); bx <= Math.min(NB - 1, (x1 + HALF) / BIN | 0); bx++)
      for (let bz = Math.max(0, (z0 + HALF) / BIN | 0); bz <= Math.min(NB - 1, (z1 + HALF) / BIN | 0); bz++) bins[bz * NB + bx].push(s);
  }
  function nearestRoad(x, z) {        // → [distance, road height]
    const bx = (x + HALF) / BIN | 0, bz = (z + HALF) / BIN | 0;
    if (bx < 0 || bz < 0 || bx >= NB || bz >= NB) return [1e9, 0];
    let bd = 1e9, by = 0;
    for (const s of bins[bz * NB + bx]) {
      const o = s * 6, ax = SEG[o], az = SEG[o + 2], dx = SEG[o + 3] - ax, dz = SEG[o + 5] - az;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < bd) { bd = d; by = SEG[o + 1] + (SEG[o + 4] - SEG[o + 1]) * t; }
    }
    return [bd, by];
  }

  // ── cut roads and plateaus into the terrain ──
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -HALF + i * GRID, z = -HALF + j * GRID, o = j * N + i;
    let h = H[o];
    for (const Z of zones) {
      const dx = Math.max(Z[0] - x, 0, x - Z[2]), dz = Math.max(Z[1] - z, 0, z - Z[3]), dd = Math.hypot(dx, dz);
      const bl = h < Z[4] - 1 ? Math.min(Z[5], 70) : Z[5];                        // the long gentle shoulders are for cutting into hills; a seabed below the town is filled over 70 m only, so harbours and boats keep their depth
      if (dd < bl) { const w = smooth(bl, 0, dd); h = h + (Z[4] - .45 - h) * w; }
    }
    // the road wins: the ground meets its edges, so leaving the tarmac never means a drop you cannot drive back up
    const [d, ry] = nearestRoad(x, z);
    if (d < 100 && !zones.some(Z => x > Z[0] && x < Z[2] && z > Z[1] && z < Z[3])) { const w = smooth(95, 9, d); h = h + (ry - .45 - h) * w; }
    H[o] = h;
  }
  progress(.35, 'Flattening the cities');

  // ── terrain mesh: one big static mesh; quads hidden under the sea or under paving are dropped ──
  const verts = new Float32Array(N * N * 6);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const o = j * N + i, hl = H[j * N + Math.max(0, i - 1)], hr = H[j * N + Math.min(N - 1, i + 1)];
    const hd = H[Math.max(0, j - 1) * N + i], hu = H[Math.min(N - 1, j + 1) * N + i];
    let nx = hl - hr, ny = 2 * GRID, nz = hd - hu; const l = Math.hypot(nx, ny, nz);
    verts.set([-HALF + i * GRID, H[o], -HALF + j * GRID, nx / l, ny / l, nz / l], o * 6);
  }
  const covered = (x, z) => zones.some(Z => !Z[6] && x > Z[0] + 2 && x < Z[2] - 2 && z > Z[1] + 2 && z < Z[3] - 2);
  const idx = [];
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
    const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
    if (Math.max(H[a], H[b], H[c], H[d]) < -26) continue;
    const x = -HALF + i * GRID, z = -HALF + j * GRID;
    if (covered(x, z) && covered(x + GRID, z + GRID)) continue;
    idx.push(a, c, b, b, c, d);
  }
  const index = new Uint32Array(idx);

  // ── seabed depth texture for the water shader (r = depth/40, g = distance-to-shore fade) ──
  const bathy = new Uint8Array(BATHY * BATHY * 4);
  for (let j = 0; j < BATHY; j++) for (let i = 0; i < BATHY; i++) {
    const x = -BHALF + (i + .5) / BATHY * BHALF * 2, z = -BHALF + (j + .5) / BATHY * BHALF * 2;
    const inside = Math.abs(x) < HALF - GRID && Math.abs(z) < HALF - GRID;
    const h = inside ? rawAtFinal(x, z) : -55;
    const o = (j * BATHY + i) * 4;
    bathy[o] = clamp(-h / 40, 0, 1) * 255; bathy[o + 1] = 0; bathy[o + 2] = 0; bathy[o + 3] = 255;
  }
  function rawAtFinal(x, z) {
    const fx = clamp((x + HALF) / GRID, 0, N - 1.001), fz = clamp((z + HALF) / GRID, 0, N - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = j * N + i;
    return (H[o] * (1 - u) + H[o + 1] * u) * (1 - v) + (H[o + N] * (1 - u) + H[o + N + 1] * u) * v;
  }
  progress(.45, 'Pouring the sea');

  // ───────────────────────── instances ─────────────────────────
  const S = [], SR = [];                     // static scenery instances: boxes, and rounded shapes (SH codes in common.js)
  const box = (arr, x, y, z, m, sx, sy, sz, yaw, c, extra = 0, pitch = 0, shape = 0) => {
    const cy = Math.cos(yaw / 2), sy_ = Math.sin(yaw / 2), cp = Math.cos(-pitch / 2), sp = Math.sin(-pitch / 2);
    // q = qYaw * qPitch(-pitch): pitch > 0 raises local +z
    (shape ? SR : arr).push(x, y, z, m, sx, sy, sz, extra, cy * sp, sy_ * cp, -sy_ * sp, cy * cp, c[0], c[1], c[2], shape);
  };
  const ELL = 1, CYLY = 5;
  const plat = [];                           // walkable non-terrain surfaces: x0,y0,z0,x1,y1,z1
  const benches = [];                        // x,y,z,yaw
  const trunks = [];                         // tree colliders: x,z,r
  const buildings = [];
  const parks = [];                          // x0,z0,x1,z1,y per park lot
  const stops = [];                          // bus stops: x,y,z,yaw (people wait on the -z side, facing the road)

  const tree = (x, y, z, kind, s = 1) => {
    if (kind === 0) {           // broadleaf: a trunk and three overlapping crowns
      const g = [.2 + rnd() * .1, .42 + rnd() * .12, .16];
      box(S, x, y + 1.8 * s, z, M.SOLID, .5 * s, 3.6 * s, .5 * s, 0, [.36, .26, .18], 0, 0, CYLY);
      box(S, x, y + 4.6 * s, z, M.LEAF, 4.8 * s, 3.8 * s, 4.8 * s, 0, g, 0, 0, ELL);
      box(S, x + .9 * s, y + 5.6 * s, z - .6 * s, M.LEAF, 3.4 * s, 2.8 * s, 3.4 * s, 0, [g[0] * 1.1, g[1] * 1.08, g[2]], 0, 0, ELL);
      box(S, x - .8 * s, y + 5.2 * s, z + .8 * s, M.LEAF, 3 * s, 2.6 * s, 3 * s, 0, [g[0] * .9, g[1] * .95, g[2]], 0, 0, ELL);
    } else {                    // pine: stacked, narrowing crowns
      const g = [.12, .3 + rnd() * .08, .16];
      box(S, x, y + 2 * s, z, M.SOLID, .42 * s, 4 * s, .42 * s, 0, [.32, .22, .15], 0, 0, CYLY);
      box(S, x, y + 3.2 * s, z, M.LEAF, 4 * s, 2.6 * s, 4 * s, 0, g, 0, 0, ELL);
      box(S, x, y + 5 * s, z, M.LEAF, 3 * s, 2.4 * s, 3 * s, 0, g, 0, 0, ELL);
      box(S, x, y + 6.7 * s, z, M.LEAF, 2 * s, 2.2 * s, 2 * s, 0, g, 0, 0, ELL);
      box(S, x, y + 8.1 * s, z, M.LEAF, 1 * s, 1.6 * s, 1 * s, 0, g, 0, 0, ELL);
    }
    trunks.push(x, z, .5 * s);
  };
  const bench = (x, y, z, yaw) => {
    box(S, x, y + .45, z, M.WOOD, 1.8, .12, .5, yaw, [.5, .34, .2]);
    box(S, x - Math.cos(yaw) * 0 + Math.sin(yaw) * -.24, y + .75, z + Math.cos(yaw) * -.24, M.WOOD, 1.8, .5, .08, yaw, [.5, .34, .2]);
    box(S, x, y + .2, z, M.METAL, 1.6, .4, .3, yaw, [.2, .2, .22]);
    benches.push(x, y, z, yaw);
  };
  const lamp = (x, y, z) => {
    box(S, x, y + 3, z, M.METAL, .2, 6, .2, 0, [.25, .26, .28], 0, 0, CYLY);
    box(S, x, y + 6.1, z, M.METAL, .8, .22, .8, 0, [.25, .26, .28], .1);
    box(S, x, y + 5.97, z, M.EMIT, .6, .05, .6, 0, [1, .9, .7]);
  };

  // ── cities ──
  CITIES.forEach((c, ci) => {
    const y = c.y;
    // the whole city floor is one painted slab (roads, kerbs and crossings are drawn by the shader)
    const w = c.x1 - c.x0 + 10, d = c.z1 - c.z0 + 10;
    box(S, c.cx, y - 1.4, c.cz, M.CITY, w, 3, d, 0, [.5, .5, .5]);
    plat; // city ground is handled by groundAt()
    c.blocks = [];
    for (let bx = -c.R; bx < c.R; bx++) for (let bz = -c.R; bz < c.R; bz++) {
      const ox = c.cx + bx * BLOCK, oz = c.cz + bz * BLOCK;
      const dist = Math.hypot(bx + .5, bz + .5) / c.R;
      const downtown = 1 - Math.min(1, dist);
      let kind = 'build';
      if (c.R < 2 ? bx === 0 && bz === 0 : (bx === 0 || bx === -1) && (bz === 0 || bz === -1)) kind = 'plaza';       // a hamlet gets one square, not four
      else if ((c.harbour === 'W' && bx === -c.R) || (c.harbour === 'E' && bx === c.R - 1)) kind = 'port';
      else if (rnd() < .12) kind = 'park';
      c.blocks.push({ bx, bz, kind });
      const lx0 = ox + 9, lz0 = oz + 9, lx1 = ox + 39, lz1 = oz + 39;   // lot inside the pavement
      // street lamps at the block corners
      lamp(ox + 7.5, y, oz + 7.5); if (rnd() < .5) lamp(ox + 40.5, y, oz + 24);
      // a bus stop on the block's north pavement, every few blocks
      if ((bx + bz * 3 + ci) % 3 === 0) {
        const sx = ox + 24, sz = oz + 7.6;
        box(S, sx, y + 2.6, sz + .2, M.GLASS, 4.2, .12, 1.8, 0, [.3, .4, .45]);
        box(S, sx, y + 1.35, sz + 1.05, M.GLASS, 4, 2.4, .08, 0, [.35, .45, .5]);
        for (const e of [-2, 2]) box(S, sx + e, y + 1.3, sz + .4, M.METAL, .1, 2.6, .1, 0, [.25, .26, .28], 0, 0, CYLY);
        box(S, sx, y + .45, sz + .7, M.WOOD, 3, .1, .45, 0, [.5, .34, .2]);
        box(S, sx - 2.6, y + 1.3, sz - .9, M.METAL, .08, 2.6, .08, 0, [.25, .26, .28], 0, 0, CYLY);
        box(S, sx - 2.6, y + 2.5, sz - .9, M.EMIT, .5, .5, .06, 0, [.2, .55, 1]);
        stops.push(sx, y + .1, sz, 0);
      }
      if (kind === 'plaza' || kind === 'park') {
        box(S, ox + 24, y + .05, oz + 24, kind === 'park' ? M.GRASS : M.TILE, 30, .2, 30, 0, kind === 'park' ? [.3, .5, .22] : [.72, .68, .6]);
        parks.push(lx0, lz0, lx1, lz1, y);
        const fountain = kind === 'plaza' && bx === 0 && bz === 0, fx = ox + 24, fz = oz + 24;
        if (fountain) {                                       // the fountain stands in the middle of the plaza square, not on the road crossing beside it
          box(S, fx, y + .45, fz, M.SOLID, 12, .9, 12, 0, [.75, .72, .66], 0, 0, CYLY);
          box(S, fx, y + .83, fz, M.FOUNTAIN, 10.6, .2, 10.6, 0, [.25, .55, .7], 0, 0, CYLY);   // water top 3 cm above the rim top: no z-fighting, still visible
          box(S, fx, y + 2, fz, M.SOLID, 1.2, 4, 1.2, 0, [.8, .78, .72], 0, 0, CYLY);
          box(S, fx, y + 4.1, fz, M.SOLID, 2.6, .4, 2.6, 0, [.75, .72, .66], 0, 0, CYLY);
          trunks.push(fx, fz, 6.2);
        }
        const nt = kind === 'park' ? 5 : 2;
        for (let t = 0; t < nt; t++) { const tx = rr(lx0 + 3, lx1 - 3), tz = rr(lz0 + 3, lz1 - 3); if (fountain && Math.hypot(tx - fx, tz - fz) < 9.5) continue; tree(tx, y + .15, tz, 0, rr(.8, 1.2)); }
        bench(ox + 24, y + .15, lz0 + 1, Math.PI); bench(ox + 24, y + .15, lz1 - 1, 0);
        bench(lx0 + 1, y + .15, oz + 24, -Math.PI / 2); bench(lx1 - 1, y + .15, oz + 24, Math.PI / 2);
        continue;
      }
      if (kind === 'port') {               // quay: containers, a crane, warehouses
        for (let r = 0; r < 4; r++) {
          const cx = ox + 12 + r * 7, cz = oz + rr(10, 30), stack = 1 + (rnd() * 3 | 0);
          addBuilding(c, cx - 3, cz - 6, y, 2, stack, 4, pick([[.75, .3, .2], [.2, .45, .7], [.85, .65, .2], [.3, .6, .35], [.6, .6, .62]]), STYLE.PLAIN, null, M.RIBBED);
        }
        if (bz % 2 === 0) {
          const sd = c.harbour === 'W' ? -1 : 1, kx = ox + (sd < 0 ? 2 : 46), kz = oz + 24;      // crane on the quay edge
          for (const s of [-1, 1]) box(S, kx, y + 14, kz + s * 5, M.METAL, 1, 28, 1, 0, [.85, .6, .15]);
          box(S, kx + sd * 10, y + 28.5, kz, M.METAL, 40, 1.4, 1.4, 0, [.85, .6, .15]);
          box(S, kx - sd * 4, y + 26, kz, M.METAL, 4, 3, 11, 0, [.8, .55, .15]);
          box(S, kx + sd * 22, y + 18, kz, M.METAL, .15, 20, .15, 0, [.15, .15, .15]);
        }
        continue;
      }
      // buildings: like the original city leveller, one big tower or four smaller ones
      const tallness = c.tall * (.35 + downtown * .65);
      const storeys = () => 2 + (rnd() * (2 + tallness * 46) | 0);
      if (rnd() < .4) addBuilding(c, lx0, lz0, y, 10, storeys(), 10, pick(c.palette), rnd() < .6 ? STYLE.OFFICE : STYLE.HOME, null);
      else for (const dx of [0, 18]) for (const dz of [0, 18])
        if (rnd() < .82) addBuilding(c, lx0 + dx, lz0 + dz, y, 4, Math.max(2, storeys() * .6 | 0), 4, pick(c.palette), rnd() < .7 ? STYLE.HOME : STYLE.OFFICE, null);
        else if (rnd() < .5) { tree(lx0 + dx + 6, y + .1, lz0 + dz + 6, 0); }
    }
  });
  progress(.55, 'Building the cities');

  function addBuilding(c, x, z, y0, nx, ny, nz, color, style, type, mat = M.FACADE, enterable = true) {
    const b = { x, z, y0, nx, ny, nz, color, style, mat, city: c ? CITIES.indexOf(c) : -1, enterable: enterable && mat === M.FACADE };
    if (b.enterable) {
      b.type = type || (ny > 12 ? pick(['Office', 'Apartments', 'Bank', 'Office']) : pick(TYPES));
      b.name = (c ? c.name.split(' ').pop() : 'Island') + ' ' + b.type;
      // the door faces the nearest street
      const W = nx * V, D = nz * V, cxm = x + W / 2, czm = z + D / 2;
      const gx = ((cxm % BLOCK) + BLOCK) % BLOCK, gz = ((czm % BLOCK) + BLOCK) % BLOCK;
      const opts = [[-1, 0, gx], [1, 0, BLOCK - gx], [0, -1, gz], [0, 1, BLOCK - gz]].sort((a, b2) => a[2] - b2[2]);
      const [sx, sz] = opts[rnd() < .75 ? 0 : 1];
      b.door = { x: cxm + sx * W / 2, z: czm + sz * D / 2, nx: sx, nz: sz };
      b.sign = SIGN[b.type] || [1, 1, 1];
    }
    buildings.push(b);
    return b;
  }

  // ── airport ──
  {
    const A = AIRPORT, y = A.y;
    box(S, A.x, y - .4, A.z, M.RUNWAY, A.wid, 1, A.len, Math.PI / 2, [.2, .2, .22]);       // the runway shader wants the length on local z; the quarter turn lays it along world x like the physics and the apron
    const ap = A.apron;
    box(S, (ap.x0 + ap.x1) / 2, y - .45, (ap.z0 + ap.z1) / 2, M.TILE, ap.x1 - ap.x0, 1, ap.z1 - ap.z0, 0, [.42, .42, .44]);
    box(S, (ap.x0 + ap.x1) / 2, y - .45, ap.z1 + 21, M.TILE, ap.x1 - ap.x0, 1, 42, 0, [.6, .6, .58]);      // landside paving under the terminal and hangars
    box(S, A.x - 80, y - .45, (A.z + ap.z0) / 2, M.SOLID, 20, 1, ap.z0 - A.z, 0, [.3, .3, .32]);          // taxiway
    box(S, A.x + 180, y - .45, (A.z + ap.z0) / 2, M.SOLID, 20, 1, ap.z0 - A.z, 0, [.3, .3, .32]);
    for (let k = -10; k <= 10; k++) box(S, A.x + k * 50, y + .2, A.z + A.wid / 2 + 3, M.EMIT, .5, .3, .5, 0, k % 2 ? [1, .9, .5] : [.4, .7, 1]);
    for (let k = -10; k <= 10; k++) box(S, A.x + k * 50, y + .2, A.z - A.wid / 2 - 3, M.EMIT, .5, .3, .5, 0, k % 2 ? [1, .9, .5] : [.4, .7, 1]);
    const ny = CITIES[2];
    // the terminal's entrance faces the town (landside); hangars open onto the apron
    const term = addBuilding(ny, A.x - 30, ap.z1 + 2, y, 26, 4, 10, [.82, .84, .86], STYLE.OFFICE, 'Terminal');
    term.door = { x: term.x + 39, z: term.z + 30, nx: 0, nz: 1 };
    term.door2 = { x: term.x + 39, z: term.z, nx: 0, nz: -1 };                         // the airside door at the back, onto the apron where the trainer waits
    for (let h = 0; h < 3; h++) { const hg = addBuilding(ny, ap.x0 + 20 + h * 54, ap.z1 + 2, y, 15, 5, 12, [.6, .62, .58], STYLE.PLAIN, 'Hangar'); hg.door = { x: hg.x + 22.5, z: hg.z, nx: 0, nz: -1 }; }
    addBuilding(ny, ap.x1, ap.z1 + 4, y, 3, 11, 3, [.85, .85, .82], STYLE.STRIPE, null, M.FACADE, false);       // tower
    box(S, ap.x1 + 4.5, y + 34.5, ap.z1 + 8.5, M.GLASS, 8, 3, 8, 0, [.2, .3, .35]);
    box(S, ap.x1 + 4.5, y + 36.3, ap.z1 + 8.5, M.SOLID, 8.6, .6, 8.6, 0, [.8, .8, .8]);
    // windsock + fence posts are not worth their instances; the runway lights do the job
  }

  // ── harbour piers: Port Calder and Mesa Ridge face each other across the strait ──
  const piers = [];               // x of the pier tip, z, direction (+1 east), city
  for (const c of CITIES) {
    if (!c.harbour) continue;
    const sd = c.harbour === 'W' ? -1 : 1, edge = sd < 0 ? c.x0 - 8 : c.x1 + 8;
    for (let p = 0; p < 3; p++) {
      const z = c.z0 + 48 + p * ((c.z1 - c.z0 - 96) / 2), len = 90, deck = 1.8, tip = edge + sd * len;
      box(S, edge + sd * len / 2, deck - .3, z, M.WOOD, len + 4, .6, 7, 0, [.45, .33, .22]);
      plat.push(Math.min(edge, tip) - 2, deck - .6, z - 3.5, Math.max(edge, tip) + 2, deck, z + 3.5);
      for (let k = 0; k < 9; k++) for (const s2 of [-3, 3]) box(S, edge + sd * (5 + k * 10.5), -8 + deck / 2, z + s2, M.WOOD, .5, 16 + deck, .5, 0, [.32, .24, .17], 0, 0, CYLY);
      for (let k = 0; k < 6; k++) box(S, edge + sd * (8 + k * 15), deck + .3, z + 3.2, M.METAL, .4, .6, .4, 0, [.2, .2, .2], 0, 0, CYLY);
      lamp(tip - sd * 2, deck, z - 3); lamp(edge + sd * len / 2, deck, z - 3);
      piers.push([tip, z, sd, CITIES.indexOf(c)]);
    }
  }

  // ── lighthouse islet ──
  {
    const L = LIGHTHOUSE, y = round3(rawAtFinal(L.x, L.z));
    L.y = y;
    const b = addBuilding(null, L.x - 4.5, L.z - 4.5, y, 3, 9, 3, [.95, .95, .92], STYLE.STRIPE, 'Lighthouse');
    b.name = 'Lighthouse';
    box(S, L.x, y + 28.5, L.z, M.EMIT, 5, 3, 5, 0, [1, .95, .7], 0, 0, CYLY);
    box(S, L.x, y + 31.2, L.z, M.SOLID, 6, 2.4, 6, 0, [.75, .15, .12], 0, 0, ELL);
    box(S, L.x, y + .1, L.z, M.TILE, 22, .4, 22, 0, [.7, .7, .68]);
    plat.push(L.x - 11, y - 2, L.z - 11, L.x + 11, y + .3, L.z + 11);
    // a jetty for the ferry
    box(S, L.x - 30, 1.5, L.z - 8, M.WOOD, 50, .6, 6, 0, [.45, .33, .22]);
    plat.push(L.x - 55, 1.2, L.z - 11, L.x - 5, 1.8, L.z - 5);
  }

  // ── highways: one tilted slab per segment, with lamps ──
  for (const h of highways) for (let k = 0; k + 1 < h.pts.length; k++) {
    const [x0, y0, z0] = h.pts[k], [x1, y1, z1] = h.pts[k + 1];
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz), pitch = Math.atan2(y1 - y0, L);
    box(S, (x0 + x1) / 2, (y0 + y1) / 2 - .45 + (k & 1) * .04, (z0 + z1) / 2, M.ROAD, 12, .9, Math.hypot(L, y1 - y0) + 1.2, yaw, [.17, .17, .19], 0, pitch);
    if (k % 18 === 9) { const s = (k % 36 === 9) ? 1 : -1; lamp(x0 + Math.cos(yaw) * 7 * s, y0, z0 - Math.sin(yaw) * 7 * s); }
  }
  progress(.65, 'Paving roads');

  // ── countryside: trees on a jittered grid, thinned by noise ──
  const blocked = (x, z, m) => zones.some(Z => x > Z[0] - m && x < Z[2] + m && z > Z[1] - m && z < Z[3] + m) || nearestRoad(x, z)[0] < 14;
  for (let gz = -HALF + 30; gz < HALF - 30; gz += 34) for (let gx = -HALF + 30; gx < HALF - 30; gx += 34) {
    const x = gx + rr(-14, 14), z = gz + rr(-14, 14);
    const h = rawAtFinal(x, z);
    if (h < 4 || h > 200) continue;
    const dens = fbm(x * .004 + 3, z * .004 - 2, 3);
    if (dens < .5 + rnd() * .15) continue;
    if (blocked(x, z, 12)) continue;
    const sl = Math.abs(rawAtFinal(x + 4, z) - h) + Math.abs(rawAtFinal(x, z + 4) - h);
    if (sl > 4) continue;
    tree(x, h - .3, z, h > 70 ? 1 : (rnd() < .3 ? 1 : 0), rr(.8, 1.4));
  }
  // rocks on the steep slopes and the shore
  for (let k = 0; k < 500; k++) {
    const x = rr(-HALF, HALF), z = rr(-HALF, HALF), h = rawAtFinal(x, z);
    if (h < -1 || h > 260 || blocked(x, z, 8)) continue;
    const s = rr(1, 4);
    box(S, x, h + s * .15, z, M.SOLID, s * rr(1, 1.8), s, s * rr(1, 1.6), rr(0, 3), [.48, .46, .43], 0, 0, ELL);
  }
  progress(.75, 'Planting trees');

  // ── road graph for traffic: city grids + highway chains ──
  const nodes = [], edges = [];
  const nodeAt = new Map();
  const addNode = (x, y, z, key) => { if (key && nodeAt.has(key)) return nodeAt.get(key); nodes.push(x, y, z); const id = nodes.length / 3 - 1; if (key) nodeAt.set(key, id); return id; };
  CITIES.forEach((c, ci) => {
    for (let i = -c.R; i <= c.R; i++) for (let j = -c.R; j <= c.R; j++) addNode(c.cx + i * BLOCK, c.y + .1, c.cz + j * BLOCK, ci + ':' + i + ':' + j);
    for (let i = -c.R; i <= c.R; i++) for (let j = -c.R; j <= c.R; j++) {
      const a = nodeAt.get(ci + ':' + i + ':' + j);
      if (i < c.R) edges.push(a, nodeAt.get(ci + ':' + (i + 1) + ':' + j));
      if (j < c.R) edges.push(a, nodeAt.get(ci + ':' + i + ':' + (j + 1)));
    }
  });
  for (const h of highways) {
    const ca = CITIES[h.a], cb = CITIES[h.b];
    let prev = nodeAt.get(h.a + ':' + Math.round((h.A.x - ca.cx) / BLOCK) + ':' + Math.round((h.A.z - ca.cz) / BLOCK));
    const last = nodeAt.get(h.b + ':' + Math.round((h.B.x - cb.cx) / BLOCK) + ':' + Math.round((h.B.z - cb.cz) / BLOCK));
    for (let k = 1; k + 1 < h.pts.length; k++) {
      const p = h.pts[k];
      if (k % 6 && k + 6 < h.pts.length) continue;               // every other point is plenty for steering
      const id = addNode(p[0], p[1], p[2]);
      edges.push(prev, id); prev = id;
    }
    edges.push(prev, last);
  }

  // ── one police station per town: the low-rise building nearest the middle ──
  CITIES.forEach((c, ci) => {
    let best = null, bd = 1e9;
    for (const b of buildings) {
      if (b.city !== ci || !b.enterable || b.ny > 12 || !b.type || b.type === 'Terminal' || b.type === 'Hangar') continue;
      const d = Math.hypot(b.x - c.cx, b.z - c.cz); if (d < bd) { bd = d; best = b; }
    }
    let gun = null; bd = 1e9;
    for (const b of buildings) {
      if (b.city !== ci || !b.enterable || b.ny > 12 || !b.type || b.type === 'Terminal' || b.type === 'Hangar' || b === best) continue;
      const d = Math.hypot(b.x - c.cx, b.z - c.cz); if (d < bd) { bd = d; gun = b; }
    }
    if (gun && ci < 3) { gun.type = 'Gun Shop'; gun.name = c.name.split(' ').pop() + ' Gun Shop'; gun.sign = [1, .6, .15]; gun.color = [.45, .36, .3]; }
    if (best) { best.type = 'Police Station'; best.name = c.name.split(' ').pop() + ' Police Station'; best.sign = [.25, .45, 1]; best.color = [.5, .56, .72]; best.police = true; }
  });
  // ── spawn points ──
  const C0 = CITIES[0];
  const spawns = {
    player: [C0.cx + 6, C0.y + .1, C0.cz + 14, Math.PI],
    planes: [[-900, AIRPORT.y, -1330, Math.PI, 'ship'], [-771, AIRPORT.y, -1292, Math.PI, 'trainer'], [-470, AIRPORT.y, -1330, Math.PI, 'trainer'], [-415, AIRPORT.y, -1330, Math.PI, 'stunt'], [-360, AIRPORT.y, -1330, Math.PI, 'jet']],
    boats: [],
  };
  piers.forEach(([x, z, sd], k) => spawns.boats.push([x - sd * 30, z - 9.5, sd > 0 ? Math.PI / 2 : -Math.PI / 2, k % 3 === 1 ? 'fishing' : 'speed']));
  progress(.85, 'Placing vehicles');

  return {
    heights: H, verts, index, bathy, statics: new Float32Array(S), staticsRound: new Float32Array(SR),
    buildings, cities: CITIES.map(c => ({ gang: c.gang ?? -1, pop: c.pop ?? 1, noFlee: !!c.noFlee, elder: c.elder || 0, coat: !!c.coat, noWork: !!c.noWork, isle: c.cx > 900 ? 1 : 0, name: c.name, cx: c.cx, cz: c.cz, R: c.R, y: c.y, x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1, harbour: c.harbour || '', blocks: c.blocks })),
    zones, segs: SEG, segRoad: Uint8Array.from(segRoad), roadNames: highways.map(h => h.name), roadNodes: new Float32Array(nodes), roadEdges: new Uint32Array(edges),
    platforms: new Float32Array(plat), busStops: new Float32Array(stops), benches: new Float32Array(benches), trunks: new Float32Array(trunks), parks: new Float32Array(parks),
    spawns, piers, airport: AIRPORT, lighthouse: LIGHTHOUSE,
  };
}

// running as a worker: build and hand everything back without copying the big arrays
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = () => {
    const t0 = performance.now();
    const w = generate((p, label) => self.postMessage({ progress: p, label }));
    w.genMs = performance.now() - t0;
    self.postMessage({ world: w }, [w.heights.buffer, w.verts.buffer, w.index.buffer, w.bathy.buffer, w.statics.buffer, w.staticsRound.buffer]);
  };
}
