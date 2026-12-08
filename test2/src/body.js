// A smooth human body. The mesh is built once at start-up from blended shapes (an SDF of tapering limbs, a torso, a neck, hands and feet)
// and turned into triangles with surface nets, then every person near the camera is skinned onto it each frame from their joint positions.
// People far away keep the cheap instanced primitives. Everything is in body space: +x their left, +y up, +z forward, 1 unit = 1 m.

// ── the shape ──
const cap = (px, py, pz, ax, ay, az, bx, by, bz, ra, rb) => {          // a limb whose radius changes along it
  const dx = bx - ax, dy = by - ay, dz = bz - az, qx = px - ax, qy = py - ay, qz = pz - az;
  const t = Math.max(0, Math.min(1, (qx * dx + qy * dy + qz * dz) / (dx * dx + dy * dy + dz * dz)));
  return Math.hypot(qx - dx * t, qy - dy * t, qz - dz * t) - (ra + (rb - ra) * t);
};
const ell = (px, py, pz, cx, cy, cz, rx, ry, rz) => (Math.hypot((px - cx) / rx, (py - cy) / ry, (pz - cz) / rz) - 1) * Math.min(rx, ry, rz);
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };

// joint positions of the base pose (arms a little out from the body so hands do not fuse with the hips)
export const BP = {
  pelvis: [0, .9, 0], neck: [0, 1.5, 0],
  sh: [.215, 1.47, 0], el: [.3, 1.19, -.01], wr: [.355, .92, .005], hand: [.37, .845, .02],
  hip: [.095, .9, 0], knee: [.098, .5, .01], ank: [.1, .085, -.005],
};
const _P = [0, 0, 0];
// torso, arms and legs are kept apart so the weights can tell them apart (no webbing between an arm and the body)
function parts(x, y, z, o) {
  const ax = Math.abs(x), B = BP;
  let d = cap(ax, y, z, 0, 1.5, 0, 0, 1.66, .012, .062, .056);                                              // neck
  d = smin(d, ell(ax, y, z, 0, 1.32, .0, .2, .24, .132), .05);                                           // chest
  d = smin(d, cap(ax, y, z, 0, 1.465, 0, B.sh[0], 1.46, 0, .074, .068), .06);                              // shoulder line and trapezius
  d = smin(d, ell(ax, y, z, 0, 1.10, .0, .168, .17, .112), .06);                                              // waist
  d = smin(d, ell(ax, y, z, 0, .93, .0, .182, .14, .12), .06);                                              // hips
  d = smin(d, ell(ax, y, z, 0, .87, -.03, .165, .1, .115), .05);                                            // seat
  let a = cap(ax, y, z, B.sh[0], B.sh[1], B.sh[2], B.el[0], B.el[1], B.el[2], .066, .052);                    // upper arm
  a = smin(a, cap(ax, y, z, B.el[0], B.el[1], B.el[2], B.wr[0], B.wr[1], B.wr[2], .05, .037), .03);         // forearm
  a = smin(a, ell(ax, y, z, B.hand[0], B.hand[1], B.hand[2], .034, .08, .05), .02);                        // hand
  a = smin(a, cap(ax, y, z, B.hand[0] - .03, B.hand[1] + .02, B.hand[2] + .035, B.hand[0] - .035, B.hand[1] - .03, B.hand[2] + .06, .014, .011), .02);   // thumb
  let l = cap(ax, y, z, B.hip[0], B.hip[1], B.hip[2], B.knee[0], B.knee[1], B.knee[2], .098, .068);          // thigh
  l = smin(l, cap(ax, y, z, B.knee[0], B.knee[1], B.knee[2], B.ank[0], B.ank[1], B.ank[2], .07, .042), .04);  // calf
  l = smin(l, ell(ax, y, z, B.knee[0], B.knee[1] + .03, B.knee[2] + .035, .052, .06, .045), .03);           // knee cap
  l = smin(l, cap(ax, y, z, B.ank[0], .062, -.02, B.ank[0], .042, .155, .052, .04), .03);                     // foot, shoe
  l = Math.max(l, .014 - ax);                                                                                   // a real gap between the thighs, so no web forms in the crotch when the legs swing
  o[0] = d; o[1] = a; o[2] = l;
}
function body(x, y, z) { parts(x, y, z, _P); return smin(smin(_P[0], _P[1], .03), _P[2], .035); }

// ── surface nets: one vertex in every cell the surface passes through, joined into quads across sign changes ──
function build(vox) {
  const x0 = -.42, y0 = -.02, z0 = -.18, nx = Math.ceil(.84 / vox), ny = Math.ceil(1.74 / vox), nz = Math.ceil(.46 / vox);
  const sx = nx + 1, sy = ny + 1, sz = nz + 1, D = new Float32Array(sx * sy * sz), at = (i, j, k) => (k * sy + j) * sx + i;
  for (let k = 0; k < sz; k++) for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) D[at(i, j, k)] = body(x0 + i * vox, y0 + j * vox, z0 + k * vox);
  const cell = new Int32Array(nx * ny * nz).fill(-1), cidx = (i, j, k) => (k * ny + j) * nx + i, pts = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v = [D[at(i, j, k)], D[at(i + 1, j, k)], D[at(i, j + 1, k)], D[at(i + 1, j + 1, k)], D[at(i, j, k + 1)], D[at(i + 1, j, k + 1)], D[at(i, j + 1, k + 1)], D[at(i + 1, j + 1, k + 1)]];
    let neg = 0; for (let c = 0; c < 8; c++) if (v[c] < 0) neg++;
    if (neg === 0 || neg === 8) continue;
    let px = 0, py = 0, pz = 0, n = 0;
    for (const [a, b] of E) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]);
      const ax = a & 1, ay = (a >> 1) & 1, az = (a >> 2) & 1, bx = b & 1, by = (b >> 1) & 1, bz = (b >> 2) & 1;
      px += ax + (bx - ax) * t; py += ay + (by - ay) * t; pz += az + (bz - az) * t; n++;
    }
    cell[cidx(i, j, k)] = pts.length / 3;
    pts.push(x0 + (i + px / n) * vox, y0 + (j + py / n) * vox, z0 + (k + pz / n) * vox);
  }
  const idx = [], quad = (a, b, c, d) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; idx.push(a, b, c, a, c, d); };
  for (let k = 0; k < sz; k++) for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) {
    const d0 = D[at(i, j, k)] < 0;
    if (i < nx && j > 0 && k > 0 && j < ny && k < nz && d0 !== (D[at(i + 1, j, k)] < 0)) { const q = [cell[cidx(i, j - 1, k - 1)], cell[cidx(i, j, k - 1)], cell[cidx(i, j, k)], cell[cidx(i, j - 1, k)]]; d0 ? quad(q[0], q[1], q[2], q[3]) : quad(q[3], q[2], q[1], q[0]); }
    if (j < ny && i > 0 && k > 0 && i < nx && k < nz && d0 !== (D[at(i, j + 1, k)] < 0)) { const q = [cell[cidx(i - 1, j, k - 1)], cell[cidx(i - 1, j, k)], cell[cidx(i, j, k)], cell[cidx(i, j, k - 1)]]; d0 ? quad(q[0], q[1], q[2], q[3]) : quad(q[3], q[2], q[1], q[0]); }
    if (k < nz && i > 0 && j > 0 && i < nx && j < ny && d0 !== (D[at(i, j, k + 1)] < 0)) { const q = [cell[cidx(i - 1, j - 1, k)], cell[cidx(i, j - 1, k)], cell[cidx(i, j, k)], cell[cidx(i - 1, j, k)]]; d0 ? quad(q[0], q[1], q[2], q[3]) : quad(q[3], q[2], q[1], q[0]); }
  }
  return { pts, idx };
}

// ── regions and bone weights, decided once on the base pose ──
const REG = { SKIN: 0, SHIRT: 1, PANTS: 2, SHOE: 3, BELT: 4, FORE: 5, LEG: 6, SLEEVE: 7 };
const SEG = [   // bone, side-specific?, start, end
  [0, 0, [0, .84, 0], [0, .95, 0]], [1, 0, [0, 1.15, 0], [0, 1.5, 0]],
  [2, 1, BP.sh, BP.el], [3, 1, BP.el, BP.hand],
  [4, 1, BP.hip, BP.knee], [5, 1, BP.knee, BP.ank],
];
// bone ids: 0 pelvis, 1 chest, 2/3 upper/fore arm L, 4/5 thigh/shin L, 6/7 upper/fore arm R, 8/9 thigh/shin R
const ptSeg = (px, py, pz, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], qx = px - a[0], qy = py - a[1], qz = pz - a[2];
  const t = Math.max(0, Math.min(1, (qx * dx + qy * dy + qz * dz) / (dx * dx + dy * dy + dz * dz)));
  return Math.hypot(qx - dx * t, qy - dy * t, qz - dz * t);
};

export let MESH = null;       // { n, pos, nrm, b0, b1, w0, reg, idx }
export function initBody(vox = .036) {
  const { pts, idx } = build(vox), n = pts.length / 3;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), b0 = new Uint8Array(n), b1 = new Uint8Array(n), w0 = new Float32Array(n), reg = new Uint8Array(n);
  const e = .004;
  for (let v = 0; v < n; v++) {
    let x = pts[v * 3], y = pts[v * 3 + 1], z = pts[v * 3 + 2];
    for (let it = 0; it < 2; it++) {                                                  // settle the vertex on the true surface
      const g0 = body(x, y, z), gx = body(x + e, y, z) - body(x - e, y, z), gy = body(x, y + e, z) - body(x, y - e, z), gz = body(x, y, z + e) - body(x, y, z - e), gl = Math.hypot(gx, gy, gz) || 1;
      x -= gx / gl * g0 * .8; y -= gy / gl * g0 * .8; z -= gz / gl * g0 * .8;
    }
    const gx = body(x + e, y, z) - body(x - e, y, z), gy = body(x, y + e, z) - body(x, y - e, z), gz = body(x, y, z + e) - body(x, y, z - e), gl = Math.hypot(gx, gy, gz) || 1;
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; nrm[v * 3] = gx / gl; nrm[v * 3 + 1] = gy / gl; nrm[v * 3 + 2] = gz / gl;
    // bone weights: nearest two bones on this side, inverse-square falloff so joints bend smoothly
    const left = x >= 0, ax = Math.abs(x), cand = [];
    for (const [bone, sided, a, b] of SEG) {
      const id = sided && !left ? bone + 4 : bone, d = ptSeg(ax, y, z, a, b);
      cand.push([id, 1 / Math.pow(d * d + .0006, 2)]);
    }
    parts(x, y, z, _P);
    const dT = _P[0], dA = _P[1];
    for (const c of cand) { const arm = c[0] === 2 || c[0] === 3 || c[0] === 6 || c[0] === 7, tor = c[0] === 0 || c[0] === 1; if (arm && dA > dT + .03) c[1] *= .02; else if (tor && dT > dA + .03) c[1] *= .02; }
    cand.sort((p, q) => q[1] - p[1]);
    const tot = cand[0][1] + cand[1][1];
    b0[v] = cand[0][0]; b1[v] = cand[1][0]; w0[v] = cand[0][1] / tot;
    // region
    const top = cand[0][0] % 4 === 2 || cand[0][0] === 2 || cand[0][0] === 6, fore = cand[0][0] === 3 || cand[0][0] === 7 || (cand[0][0] === 2 || cand[0][0] === 6) && cand[1][0] % 4 === 3;
    const bone = cand[0][0];
    let r;
    if (y > 1.53 && ax < .09) r = REG.SKIN;                                           // only the neck is bare: the shoulder tops are covered
    else if (bone === 2 || bone === 6) r = REG.SLEEVE;
    else if (bone === 3 || bone === 7) r = y < .9 ? REG.SKIN : REG.FORE;
    else if (y > .96) r = REG.SHIRT;                                                  // by height, so the hem and the waist are crisp lines
    else if (y > .9 && ax < .22) r = REG.BELT;
    else r = y < .085 || (y < .12 && z > .02) ? REG.SHOE : (y > .84 ? REG.PANTS : REG.LEG);
    reg[v] = r;
  }
  // clothing: the clothed regions get a second layer a little way out from the skin, with open edges at hems, cuffs and the collar
  const CLOTH = new Uint8Array(8); for (const r of [REG.SHIRT, REG.PANTS, REG.SHOE, REG.BELT, REG.FORE, REG.LEG, REG.SLEEVE]) CLOTH[r] = 1;
  const shellMap = new Int32Array(n).fill(-1), edge = new Uint8Array(n), sidx = []; let m = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    if (CLOTH[reg[a]] && CLOTH[reg[b]] && CLOTH[reg[c]]) { for (const x of [a, b, c]) if (shellMap[x] < 0) shellMap[x] = m++; sidx.push(shellMap[a], shellMap[b], shellMap[c]); }
    else for (const x of [a, b, c]) if (CLOTH[reg[x]]) edge[x] = 1;
  }
  // fabric detail painted into the vertex colours: side seams down trousers, darker cuffs and a crease at the knee
  const tone = new Float32Array(n).fill(1);
  for (let v = 0; v < n; v++) {
    const r = reg[v], y = pos[v * 3 + 1], ax = Math.abs(pos[v * 3]), nx = Math.abs(nrm[v * 3]);
    if (r === REG.PANTS || r === REG.LEG) { if (nx > .8 && ax > .06) tone[v] *= .86; if (y < .17) tone[v] *= .8; else if (y > .43 && y < .56) tone[v] *= .93; }
    else if (r === REG.SHIRT && y > .96 && y < 1.02) tone[v] *= .9;
    else if (r === REG.SLEEVE && ax > .27) tone[v] *= .94;
  }
  MESH = { n, m, V: n + m, pos, nrm, b0, b1, w0, reg, idx: new Uint32Array(idx), shellMap, edge, tone, shellIdx: new Uint32Array(sidx) };
  return MESH;
}

// ── per-frame skinning ──
export const MAX_PEOPLE = 32;
let vtx = null, people = 0;
export const bodyData = () => vtx;
export const bodyPeople = () => people;
export function bodyReset() { people = 0; }
export function bodyReady() { return !!MESH; }
export function bodyIndex() {                                 // the index buffer for MAX_PEOPLE copies of body and clothing
  const nb = MESH.idx.length, ns = MESH.shellIdx.length, per = nb + ns, out = new Uint32Array(per * MAX_PEOPLE);
  for (let p = 0; p < MAX_PEOPLE; p++) { const o = p * per, vb = p * MESH.V; for (let i = 0; i < nb; i++) out[o + i] = MESH.idx[i] + vb; for (let i = 0; i < ns; i++) out[o + nb + i] = MESH.shellIdx[i] + MESH.n + vb; }
  return out;
}
export const bodyIndexCount = () => (MESH.idx.length + MESH.shellIdx.length) * people;
export const bodyVertexCapacity = () => MESH.V * MAX_PEOPLE;
export const bodyVertexCount = () => MESH.V * people;

const M = new Float32Array(10 * 12), tmp = [0, 0, 0], col = new Float32Array(8 * 3), ccol = new Float32Array(8 * 3), coff = new Float32Array(8), clothed = new Uint8Array(8);
const arc = (ax, ay, az, bx, by, bz, o, k) => {          // rotation taking unit vector a to unit vector b, into o[k..k+8]
  const vx = ay * bz - az * by, vy = az * bx - ax * bz, vz = ax * by - ay * bx, c = ax * bx + ay * by + az * bz;
  if (c < -.9999) { o[k] = -1; o[k + 1] = 0; o[k + 2] = 0; o[k + 3] = 0; o[k + 4] = -1; o[k + 5] = 0; o[k + 6] = 0; o[k + 7] = 0; o[k + 8] = 1; return; }
  const f = 1 / (1 + c);
  o[k] = 1 - (vy * vy + vz * vz) * f; o[k + 1] = -vz + vx * vy * f; o[k + 2] = vy + vx * vz * f;
  o[k + 3] = vz + vx * vy * f; o[k + 4] = 1 - (vx * vx + vz * vz) * f; o[k + 5] = -vx + vy * vz * f;
  o[k + 6] = -vy + vx * vz * f; o[k + 7] = vx + vy * vz * f; o[k + 8] = 1 - (vx * vx + vy * vy) * f;
};
const unit = (a, b, o) => { const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], l = Math.hypot(x, y, z) || 1; o[0] = x / l; o[1] = y / l; o[2] = z / l; };
const _u = [0, 0, 0], _v = [0, 0, 0];
// matrix for a bone that rotates the base direction a0->b0 onto the pose direction a->b and moves its start a0 to a (all scaled by h)
function limbBone(bone, a0, b0, ja, jb, h) {
  const k = bone * 12; unit(a0, b0, _u); unit(ja, jb, _v);
  arc(_u[0], _u[1], _u[2], _v[0], _v[1], _v[2], M, k);
  const sx = a0[0] * h, sy = a0[1] * h, sz = a0[2] * h;
  M[k + 9] = ja[0] - (M[k] * sx + M[k + 1] * sy + M[k + 2] * sz); M[k + 10] = ja[1] - (M[k + 3] * sx + M[k + 4] * sy + M[k + 5] * sz); M[k + 11] = ja[2] - (M[k + 6] * sx + M[k + 7] * sy + M[k + 8] * sz);
}
// trunk bone from a frame: up = pelvis to neck, side = across the given line
function trunkBone(bone, p0, P, up, sidex, sidey, sidez, h) {
  let ux = up[0], uy = up[1], uz = up[2]; const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
  const dp = sidex * ux + sidey * uy + sidez * uz; let sx = sidex - ux * dp, sy = sidey - uy * dp, sz = sidez - uz * dp; const sl = Math.hypot(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
  const fx = sy * uz - sz * uy, fy = sz * ux - sx * uz, fz = sx * uy - sy * ux;               // forward = side x up
  const k = bone * 12;
  M[k] = sx; M[k + 1] = ux; M[k + 2] = fx; M[k + 3] = sy; M[k + 4] = uy; M[k + 5] = fy; M[k + 6] = sz; M[k + 7] = uz; M[k + 8] = fz;
  const bx = p0[0] * h, by = p0[1] * h, bz = p0[2] * h;
  M[k + 9] = P[0] - (M[k] * bx + M[k + 1] * by + M[k + 2] * bz); M[k + 10] = P[1] - (M[k + 3] * bx + M[k + 4] * by + M[k + 5] * bz); M[k + 11] = P[2] - (M[k + 6] * bx + M[k + 7] * by + M[k + 8] * bz);
}
const JP = Array.from({ length: 14 }, () => [0, 0, 0]), _up = [0, 0, 0];
const mirror = p => [-p[0], p[1], p[2]];
const BPR = { sh: mirror(BP.sh), el: mirror(BP.el), hand: mirror(BP.hand), hip: mirror(BP.hip), knee: mirror(BP.knee), ank: mirror(BP.ank) };

// J: 14 joints in the person's local frame: pelvis, neck, shL, elL, handL, shR, elR, handR, hipL, kneeL, ankL, hipR, kneeR, ankR (+x = their left).
// F is the person's frame (position and rotation quaternion). L is their look. Returns false if the pool is full.
export function addBody(J, F, L, h) {
  if (!MESH || people >= MAX_PEOPLE) return false;
  if (!vtx) vtx = new Float32Array(MESH.V * MAX_PEOPLE * 9);
  for (let i = 0; i < 14; i++) { const p = JP[i]; p[0] = J[i * 3]; p[1] = J[i * 3 + 1]; p[2] = J[i * 3 + 2]; }      // reused arrays: nothing is allocated per person
  const P = JP[0], N = JP[1], sL = JP[2], eL = JP[3], hL = JP[4], sR = JP[5], eR = JP[6], hR = JP[7], hpL = JP[8], kL = JP[9], aL = JP[10], hpR = JP[11], kR = JP[12], aR = JP[13];
  const up = _up; up[0] = N[0] - P[0]; up[1] = N[1] - P[1]; up[2] = N[2] - P[2];
  trunkBone(1, BP.pelvis, P, up, sL[0] - sR[0], sL[1] - sR[1], sL[2] - sR[2], h);
  trunkBone(0, BP.pelvis, P, up, hpL[0] - hpR[0], hpL[1] - hpR[1], hpL[2] - hpR[2], h);
  limbBone(2, BP.sh, BP.el, sL, eL, h); limbBone(3, BP.el, BP.hand, eL, hL, h);
  limbBone(6, BPR.sh, BPR.el, sR, eR, h); limbBone(7, BPR.el, BPR.hand, eR, hR, h);
  limbBone(4, BP.hip, BP.knee, hpL, kL, h); limbBone(5, BP.knee, BP.ank, kL, aL, h);
  limbBone(8, BPR.hip, BPR.knee, hpR, kR, h); limbBone(9, BPR.knee, BPR.ank, kR, aR, h);
  // the clothes: one colour per region
  const sk = L.skin, sh = L.shirt, pa = L.pants, shoe = L.shoe || [.1, .1, .12], dress = !!L.dress, slv = !!L.slv, belt = L.belt ? [.1, .08, .07] : pa;
  const set = (r, c, m = 1) => { col[r * 3] = c[0] * m; col[r * 3 + 1] = c[1] * m; col[r * 3 + 2] = c[2] * m; };
  set(REG.SKIN, sk); set(REG.SHIRT, sh); set(REG.PANTS, pa); set(REG.SHOE, shoe); set(REG.BELT, belt); set(REG.FORE, slv ? sh : sk, slv ? .95 : 1);
  set(REG.LEG, dress ? sk : pa); set(REG.SLEEVE, sh, .95);
  // the cloth layer: colour and how far it stands off the skin (a hoodie or jacket is looser, trousers and sleeves lie closer, shoes are chunky)
  const loose = L.top === 3 ? .034 : L.top === 5 ? .028 : .02;
  const setC = (r, c, o, on, mul = 1) => { ccol[r * 3] = c[0] * mul; ccol[r * 3 + 1] = c[1] * mul; ccol[r * 3 + 2] = c[2] * mul; coff[r] = on ? o : 0; clothed[r] = on ? 1 : 0; };
  setC(REG.SHIRT, sh, loose, true); setC(REG.SLEEVE, sh, loose * .75, true, .96); setC(REG.FORE, slv ? sh : sk, slv ? loose * .6 : 0, slv, slv ? .96 : 1);
  setC(REG.PANTS, pa, .02, true); setC(REG.LEG, dress ? sk : pa, dress ? 0 : .019, !dress); setC(REG.SHOE, shoe, .022, true); setC(REG.BELT, belt, L.belt ? .028 : .016, true);
  setC(REG.SKIN, sk, 0, false);
  const q = F.q, qx = q[0], qy = q[1], qz = q[2], qw = q[3], fx = F.x, fy = F.y, fz = F.z;
  const base = people * MESH.V * 9, { n, pos, nrm, b0, b1, w0, reg, shellMap, edge, tone } = MESH;
  for (let v = 0; v < n; v++) {
    const px = pos[v * 3] * h, py = pos[v * 3 + 1] * h, pz = pos[v * 3 + 2] * h, nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
    const wa = w0[v], ka = b0[v] * 12;
    let X, Y, Z, NX, NY, NZ;
    if (wa > .9) {                                                              // most vertices follow one bone: skip the blend
      X = M[ka] * px + M[ka + 1] * py + M[ka + 2] * pz + M[ka + 9]; Y = M[ka + 3] * px + M[ka + 4] * py + M[ka + 5] * pz + M[ka + 10]; Z = M[ka + 6] * px + M[ka + 7] * py + M[ka + 8] * pz + M[ka + 11];
      NX = M[ka] * nx + M[ka + 1] * ny + M[ka + 2] * nz; NY = M[ka + 3] * nx + M[ka + 4] * ny + M[ka + 5] * nz; NZ = M[ka + 6] * nx + M[ka + 7] * ny + M[ka + 8] * nz;
    } else {
      const wb = 1 - wa, kb = b1[v] * 12;
      X = wa * (M[ka] * px + M[ka + 1] * py + M[ka + 2] * pz + M[ka + 9]) + wb * (M[kb] * px + M[kb + 1] * py + M[kb + 2] * pz + M[kb + 9]);
      Y = wa * (M[ka + 3] * px + M[ka + 4] * py + M[ka + 5] * pz + M[ka + 10]) + wb * (M[kb + 3] * px + M[kb + 4] * py + M[kb + 5] * pz + M[kb + 10]);
      Z = wa * (M[ka + 6] * px + M[ka + 7] * py + M[ka + 8] * pz + M[ka + 11]) + wb * (M[kb + 6] * px + M[kb + 7] * py + M[kb + 8] * pz + M[kb + 11]);
      NX = wa * (M[ka] * nx + M[ka + 1] * ny + M[ka + 2] * nz) + wb * (M[kb] * nx + M[kb + 1] * ny + M[kb + 2] * nz);
      NY = wa * (M[ka + 3] * nx + M[ka + 4] * ny + M[ka + 5] * nz) + wb * (M[kb + 3] * nx + M[kb + 4] * ny + M[kb + 5] * nz);
      NZ = wa * (M[ka + 6] * nx + M[ka + 7] * ny + M[ka + 8] * nz) + wb * (M[kb + 6] * nx + M[kb + 7] * ny + M[kb + 8] * nz);
    }
    // rotate by the person's frame and place it in the world
    let tx = 2 * (qy * Z - qz * Y), ty = 2 * (qz * X - qx * Z), tz = 2 * (qx * Y - qy * X);
    const WX = X + qw * tx + (qy * tz - qz * ty) + fx, WY = Y + qw * ty + (qz * tx - qx * tz) + fy, WZ = Z + qw * tz + (qx * ty - qy * tx) + fz;
    tx = 2 * (qy * NZ - qz * NY); ty = 2 * (qz * NX - qx * NZ); tz = 2 * (qx * NY - qy * NX);
    let RX = NX + qw * tx + (qy * tz - qz * ty), RY = NY + qw * ty + (qz * tx - qx * tz), RZ = NZ + qw * tz + (qx * ty - qy * tx);
    const rl = Math.sqrt(RX * RX + RY * RY + RZ * RZ) || 1, o = base + v * 9, r = reg[v] * 3;
    vtx[o] = WX; vtx[o + 1] = WY; vtx[o + 2] = WZ; vtx[o + 3] = RX / rl; vtx[o + 4] = RY / rl; vtx[o + 5] = RZ / rl; vtx[o + 6] = col[r]; vtx[o + 7] = col[r + 1]; vtx[o + 8] = col[r + 2];
    const sm = shellMap[v];
    if (sm >= 0) {                                                                 // the same vertex again, pushed out along its normal, in the cloth colour
      const rg = reg[v], o2 = base + (n + sm) * 9, off = coff[rg] * h, dk = (edge[v] && clothed[rg] ? .8 : 1) * (clothed[rg] ? tone[v] : 1), cc = rg * 3;
      vtx[o2] = WX + RX / rl * off; vtx[o2 + 1] = WY + RY / rl * off; vtx[o2 + 2] = WZ + RZ / rl * off; vtx[o2 + 3] = RX / rl; vtx[o2 + 4] = RY / rl; vtx[o2 + 5] = RZ / rl;
      vtx[o2 + 6] = ccol[cc] * dk; vtx[o2 + 7] = ccol[cc + 1] * dk; vtx[o2 + 8] = ccol[cc + 2] * dk;     // hems, cuffs and the collar edge a shade darker
    }
  }
  people++;
  return true;
}
