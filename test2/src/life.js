// Street life: civilians on the pavements, traffic on the road graph, the ferry and other boats, planes overhead.
// Only what is near the player is simulated and drawn in full; the rest is recycled around them.
import { M, BLOCK } from './world.js';
import { S, SH, Frame, part, limb, qYaw, qYPR, qAxis, qMul, qRot, clamp, rr, pick, wrapA, damp, groundAt, water, cityAt, pushTrunks } from './common.js';
import { hooks, hitPoint, splash, raycast } from './city.js';
import { Car, Boat, Plane } from './vehicles.js';
import { env } from './env.js';
import { addBody } from './body.js';
import { trafficBlock, walkOK } from './traffic.js';

const F = new Frame(), H = new Frame(), _q3 = [0, 0, 0, 1], _q4 = [0, 0, 0, 1], _hp = [0, 0, 0], _ts = [0, 0, 0], _dk = [0, 0, 0];
const _q = [0, 0, 0, 1], _q2 = [0, 0, 0, 1];

// ═══════════════════════════════ people (shared with interiors) ═══════════════════════════════
export const POSE = { WALK: 0, RUN: 1, IDLE: 2, SIT: 3, PHONE: 4, TALK: 5, RAG: 6, LIE: 7, COWER: 8, TYPE: 9, FLEE: 10, SWIM: 11, HANG: 12, WAVE: 13, RIDE: 14, PUNCH: 15, JUMP: 16 };
// leg cadence: walking steps scale with speed, running settles near 3 steps a second whatever the speed
export const stride = (sp, dt) => dt * (sp > 3.4 ? 7 + sp * .45 : sp * 3.2);
const SKIN = [[.96, .8, .66], [.86, .66, .5], [.64, .45, .32], [.45, .3, .2], [.98, .86, .74]];
const GREY = [[.72, .72, .74], [.86, .86, .86], [.6, .6, .62]];
const HAIR = [[.1, .07, .05], [.3, .2, .12], [.6, .45, .25], [.85, .75, .5], [.5, .5, .5], [.55, .2, .1]];
const SHIRT = [[.85, .2, .2], [.2, .4, .8], [.95, .95, .92], [.2, .6, .35], [.95, .75, .2], [.5, .3, .6], [.15, .15, .18], [.9, .5, .6], [.3, .7, .8], [.7, .45, .3]];
const PANTS = [[.15, .2, .35], [.2, .2, .22], [.34, .37, .22], [.3, .3, .32], [.1, .1, .12], [.24, .34, .54], [.14, .22, .16]];      // no skin-coloured trousers: navy, charcoal, olive, grey, black, denim, dark green
const SHOE = [[.1, .1, .12], [.9, .9, .9], [.35, .22, .12], [.16, .2, .35], [.5, .1, .1]];
export function randomLook(o = {}, adult = false) {
  o.skin = pick(SKIN); o.hair = pick(HAIR); o.shirt = pick(SHIRT); o.pants = pick(PANTS); o.long = Math.random() < .45; o.h = rr(.92, 1.08); o.shoe = pick(SHOE); o.slv = Math.random() < .55; o.hs = Math.random() < .12 ? 3 : Math.random() < .25 ? 2 : o.long ? 1 : 0; o.belt = Math.random() < .7; o.top = pick([0, 0, 1, 1, 2, 3, 4, 5]); o.pack = Math.random() < .16; o.specs = Math.random() < .14; o.cap = o.hs !== 1 && o.hs !== 2 && Math.random() < .1;
  // age and sex: 0 child, 1 adult, 2 elder. Women: long hair or a bun, dresses, bags, a narrower build. Elders: grey or bald, stooped, slower, sometimes a cane.
  const ra = Math.random();
  o.age = adult ? (ra < .8 ? 1 : 2) : ra < .13 ? 0 : ra < .8 ? 1 : 2; o.fem = Math.random() < .5;
  o.dress = false; o.beard = false; o.cane = false; o.bag = false; o.stoop = 0; o.spd = 1;
  if (o.age === 0) { o.h = rr(.58, .76); o.belt = false; o.specs = Math.random() < .08; o.top = pick([0, 0, 3, 4]); o.pack = Math.random() < .55; }
  else if (o.age === 2) { o.h = rr(.9, 1); o.hair = pick(GREY); o.stoop = rr(.07, .16); o.spd = rr(.6, .8); o.specs = Math.random() < .5; o.cane = Math.random() < .4; o.pack = false; o.top = pick([0, 1, 2, 2]); }
  else o.h *= o.fem ? .97 : 1.02;
  if (o.fem) {
    o.hs = o.age === 2 ? pick([2, 2, 0]) : o.age === 0 && Math.random() < .6 ? 5 : pick([1, 1, 4, 4, 2, 0]); o.belt = false; o.dress = Math.random() < (o.age === 0 ? .55 : .4);
    o.bag = o.age !== 0 && Math.random() < .5; if (o.top === 1 || o.top === 2) o.top = 0;
  } else {
    o.hs = o.age === 2 && Math.random() < .3 ? 3 : o.age && Math.random() < .1 ? 1 : 0;
    o.beard = o.age > 0 && Math.random() < (o.age === 2 ? .3 : .16);
  }
  o.cap = o.cap && o.hs !== 1 && o.hs !== 2 && o.hs !== 3;
  o.cop = false; o.gang = -1; o.hold = null; o.aim = 0; o.brolly = Math.random() < .6 ? pick([[.1, .1, .12], [.75, .1, .12], [.15, .3, .6], [.9, .75, .1], [.2, .5, .3]]) : null;
  return o;
}
// two-piece leg with a knee, and a shoe; two-piece arm with an elbow and a hand (used close up)
function leg(buf, x, h, a, bend, p, sh) {
  limb(buf, F, x, .9 * h, 0, a, 0, -.22 * h, 0, .205, .54 * h, .205, M.SOLID, p[0], p[1], p[2], SH.ELL);                          // thigh: widest near the hip, tapering to the knee
  const ky = .9 * h - .44 * h * Math.cos(a), kz = -.44 * h * Math.sin(a), b = a + bend;
  limb(buf, F, x, ky, kz, b, 0, 0, 0, .15, .15, .15, M.SOLID, p[0] * .96, p[1] * .96, p[2] * .96, SH.ELL);                          // the knee
  limb(buf, F, x, ky, kz, b, 0, -.23 * h, 0, .16, .52 * h, .16, M.SOLID, p[0] * .94, p[1] * .94, p[2] * .94, SH.ELL);          // calf: fullest below the knee, slim at the ankle
  limb(buf, F, x, ky, kz, b, 0, -.45 * h, .06, .16, .1, .32, M.SOLID, sh[0], sh[1], sh[2], SH.ELL);
  limb(buf, F, x, ky, kz, b, 0, -.5 * h, .07, .16, .04, .33, M.SOLID, .09, .09, .1, SH.ELL);                       // sole
  limb(buf, F, x, ky, kz, b, 0, -.46 * h, .2, .14, .075, .12, M.SOLID, Math.min(1, sh[0] * 1.2 + .05), Math.min(1, sh[1] * 1.2 + .05), Math.min(1, sh[2] * 1.2 + .05), SH.ELL);   // toe cap
}
const bendOf = pose => pose === POSE.RUN || pose === POSE.FLEE ? 1.6 : pose === POSE.PHONE ? 1.9 : pose === POSE.TALK ? .8 : pose === POSE.COWER ? 1.3 : pose === POSE.SIT || pose === POSE.TYPE ? 1 : pose === POSE.WAVE ? .6 : pose === POSE.WALK ? .35 : pose === POSE.HANG ? 0 : .2;
const _hd = [0, 0, 0], _J = new Float32Array(42);
// joint positions for the skinned body, written into J (shoulder, elbow, hand / hip, knee, ankle) from the same angles the primitive limbs use
function armJoints(J, o, sd, a, e2, h, sxs, cT, sT) {
  const x0 = sd * sxs * cT, z0 = -sd * sxs * sT, ey = 1.47 * h - .3 * h * Math.cos(a), ez = z0 - .3 * h * Math.sin(a), b = a - e2;
  J[o] = x0; J[o + 1] = 1.47 * h; J[o + 2] = z0; J[o + 3] = x0; J[o + 4] = ey; J[o + 5] = ez; J[o + 6] = x0; J[o + 7] = ey - .38 * h * Math.cos(b); J[o + 8] = ez - .38 * h * Math.sin(b);
}
function legJoints(J, o, sd, a, bd, h, sit) {
  const x = sd * .1 * h; J[o] = x; J[o + 1] = .9 * h; J[o + 2] = 0;
  if (sit) { J[o + 3] = x; J[o + 4] = .9 * h; J[o + 5] = .44 * h; J[o + 6] = x; J[o + 7] = .44 * h; J[o + 8] = .46 * h; return; }
  const ky = .9 * h - .44 * h * Math.cos(a), kz = -.44 * h * Math.sin(a), b = a + bd;
  J[o + 3] = x; J[o + 4] = ky; J[o + 5] = kz; J[o + 6] = x; J[o + 7] = ky - .46 * h * Math.cos(b); J[o + 8] = kz - .46 * h * Math.sin(b);
}
// where the hand ends up (same maths as arm()), so held things are in it, not beside it
function handPos(sx, h, a, eb, tw, o) {
  const x0 = sx * Math.cos(tw), z0 = -sx * Math.sin(tw), ey = 1.47 * h - .3 * h * Math.cos(a), ez = z0 - .3 * h * Math.sin(a), b = a - eb;
  o[0] = x0; o[1] = ey - .38 * h * Math.cos(b); o[2] = ez - .38 * h * Math.sin(b); return o;
}
// A weapon in the hand: arms are posed to hold it (see the arm override in drawPerson) and it is built from the hand position, so it is
// gripped rather than floating beside the body. Forward is +z in the body frame; `up` is aimed or ready, otherwise carried low.
const _qh = [0, 0, 0, 1];
function heldPart(buf, hx, hy, hz, ax, ay, az, bx, by, bz, thick, c, shape = SH.CAPZ) {          // a rod from a to b relative to the hand
  const dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dy, dz) || 1;
  qYPR(_qh, Math.atan2(dx, dz), Math.asin(clamp(dy / l, -1, 1)), 0);
  part(buf, F, hx + (ax + bx) / 2, hy + (ay + by) / 2, hz + (az + bz) / 2, thick, thick, l + thick, M.SOLID, c[0], c[1], c[2], _qh, 0, shape);
}
const GUNMETAL = [.13, .13, .15], WOOD = [.42, .27, .14], BATWOOD = [.62, .44, .25];
export function drawHeld(buf, kind, hx, hy, hz) {
  if (kind === 'pistol') { part(buf, F, hx, hy - .045, hz - .02, .05, .12, .06, M.METAL, .12, .12, .13); heldPart(buf, hx, hy, hz, 0, .02, -.04, 0, .02, .2, .06, GUNMETAL); }
  else if (kind === 'shotgun') { heldPart(buf, hx, hy, hz, 0, .03, -.12, 0, .04, .7, .05, GUNMETAL); heldPart(buf, hx, hy, hz, 0, -.01, -.3, 0, .0, -.05, .09, WOOD); heldPart(buf, hx, hy, hz, 0, -.03, .3, 0, -.03, .5, .07, WOOD); }
  else if (kind === 'smg') { heldPart(buf, hx, hy, hz, 0, .04, -.2, 0, .04, .32, .07, GUNMETAL); part(buf, F, hx, hy - .1, hz + .07, .045, .2, .07, M.METAL, .1, .1, .1); heldPart(buf, hx, hy, hz, 0, .02, -.2, 0, -.02, -.32, .05, GUNMETAL); }
  else if (kind === 'rifle') { heldPart(buf, hx, hy, hz, 0, .04, -.3, 0, .04, .6, .055, GUNMETAL); heldPart(buf, hx, hy, hz, 0, .02, -.34, 0, -.03, -.42, .07, WOOD); part(buf, F, hx, hy - .09, hz + .1, .04, .17, .06, M.METAL, .1, .1, .1); part(buf, F, hx, hy + .085, hz + .04, .035, .045, .22, M.METAL, .08, .08, .09); }
  else if (kind === 'bat') heldPart(buf, hx, hy, hz, 0, -.06, -.1, 0, .6, .42, .07, BATWOOD);
  else if (kind === 'launcher') { heldPart(buf, hx, hy, hz, 0, .12, -.8, 0, .12, .35, .18, [.22, .26, .2], SH.CYLZ); part(buf, F, hx, hy + .12, hz + .38, .24, .24, .1, M.SOLID, .1, .1, .1, null, 0, SH.CYLZ); }
}
function arm(buf, sx, h, a, eb, s, k, slv, phone, tw = 0) {
  const x0 = sx * Math.cos(tw), z0 = -sx * Math.sin(tw);                       // the shoulder turns with the chest
  limb(buf, F, x0, 1.47 * h, z0, a, 0, -.15 * h, 0, .15, .4 * h, .15, M.SOLID, s[0] * .92, s[1] * .92, s[2] * .92, SH.ELL);                // upper arm: one tapered piece from the shoulder
  const ey = 1.47 * h - .3 * h * Math.cos(a), ez = z0 - .3 * h * Math.sin(a), b = a - eb, fc = slv ? s : k, m = slv ? .92 : 1;
  limb(buf, F, x0, ey, ez, b, 0, 0, 0, .12, .12, .12, M.SOLID, s[0] * .92, s[1] * .92, s[2] * .92, SH.ELL);                                    // the elbow joins the two halves
  limb(buf, F, x0, ey, ez, b, 0, -.17 * h, 0, .122, .4 * h, .122, M.SOLID, fc[0] * m, fc[1] * m, fc[2] * m, SH.ELL);                        // forearm: fullest below the elbow, slim at the wrist
  limb(buf, F, x0, ey, ez, b, 0, -.36 * h, 0, .092, .12, .095, M.SOLID, k[0], k[1], k[2], SH.ELL);
  limb(buf, F, x0, ey, ez, b, 0, -.43 * h, .015, .08, .08, .05, M.SOLID, k[0] * .96, k[1] * .94, k[2] * .94, SH.ELL);                   // fingers
  limb(buf, F, x0, ey, ez, b, -Math.sign(sx) * .055, -.38 * h, .04, .035, .07, .04, M.SOLID, k[0], k[1], k[2], SH.ELL);                  // thumb
  if (phone) limb(buf, F, x0 + .02, ey, ez, b, 0, -.36 * h, .05, .05, .13, .03, M.SOLID, .1, .1, .1);
}
export function drawPerson(buf, sh, x, y, z, yaw, pose, ph, L, dist, q = null) {
  const s = L.shirt, p = L.pants, k = L.skin, shoe = L.shoe || SHOE[0], lc = L.dress ? k : p, sx0 = L.fem ? .245 : .27;
  if (dist > 85) {
    if (dist < 260) { qYaw(_q, yaw); buf.box(x, y + .87 * L.h, z, M.SOLID, .42, 1.75 * L.h, .3, _q, s[0], s[1], s[2], 0, SH.CAPY); }
    return;
  }
  if (q) F.set(x, y, z, q); else { qYaw(_q, yaw); F.set(x, y, z, _q); }
  let legA = 0, legB = 0, armA = 0, armB = 0, lean = 0, dy = 0;
  const h0 = L.h || 1;
  switch (pose) {
    case POSE.WALK: { const s = Math.sin(ph); legA = s * .5; legB = -legA; armA = -legA * .6; armB = legA * .6; lean = .03; dy = -.03 * Math.abs(s); break; }
    case POSE.RUN: case POSE.FLEE: {                 // a real stride: the leg reaches forward more than it trails, the knee folds on the swing, arms pump bent, the body bobs
      const s = Math.sin(ph), a = pose === POSE.FLEE ? 1 : .85;
      legA = -.22 + s * .72 * a; legB = -.22 - s * .72 * a;
      armA = -.15 - s * .85 * a; armB = -.15 + s * .85 * a;
      lean = .27; dy = -.07 + .07 * Math.abs(s); break;
    }
    case POSE.IDLE: armA = .05 + Math.sin(ph * .3) * .04; armB = -armA; break;
    case POSE.TALK: armA = -.5 + Math.sin(ph * 2.1) * .5; armB = -.2 + Math.sin(ph * 1.7 + 1) * .3; break;
    case POSE.PHONE: armA = -2.7; armB = .05; break;
    case POSE.WAVE: armA = -2.9 + Math.sin(ph * 6) * .4; armB = .05; break;
    case POSE.JUMP: legA = -.75; legB = .3; armA = -1.1; armB = -.5; lean = .06; break;
    case POSE.COWER: legA = legB = -.55; armA = armB = -2.3; dy = -.2; break;
    case POSE.RIDE: dy = -.38; armA = armB = -1.15; break;
    case POSE.SIT: case POSE.TYPE: dy = -.38; armA = armB = pose === POSE.TYPE ? -1.2 + Math.sin(ph * 9) * .12 : -.5; if (pose === POSE.TYPE) armB = -1.2 + Math.sin(ph * 9 + 2) * .12; break;
    case POSE.SWIM: lean = 1.35; armA = Math.sin(ph) * 2.5 - 1.5; armB = Math.sin(ph + 3.1) * 2.5 - 1.5; legA = Math.sin(ph * 2) * .3; legB = -legA; dy = .2; break;
    case POSE.HANG: armA = armB = -2.9; legA = Math.sin(ph) * .1; legB = -legA; break;
    case POSE.RAG: { const f = Math.min(1, Math.hypot(L.vx || 0, L.vy || 0, L.vz || 0) / 9), w = Math.sin(S.t * 14 + h0 * 9); legA = .6 + w * .8 * f; legB = -.4 - w * .8 * f; armA = -2.4 + Math.sin(S.t * 11 + h0 * 5) * .9 * f; armB = 2 - Math.sin(S.t * 12 + h0 * 7) * .9 * f; break; }
    case POSE.LIE: armA = -.3; armB = .3; break;
    case POSE.PUNCH: { const w = L.sw ? Math.sin(Math.min(1, L.sw) * Math.PI) : 0; legA = .3; legB = -.3; armA = -1.15 - w * .6; armB = -1.0; lean = .1 + w * .12; break; }
  }
  if (L.stoop && (pose === POSE.WALK || pose === POSE.IDLE || pose === POSE.TALK || pose === POSE.PHONE)) lean += L.stoop;
  if (L.drunk && (pose === POSE.WALK || pose === POSE.IDLE)) { const w = Math.sin(S.t * 1.7 + L.h * 11); lean += .08 + .1 * w; armA += w * .5; armB -= w * .5; legA *= .7; legB *= .7; }
  if (!q && dist < 30 && pose !== POSE.RAG && pose !== POSE.LIE) {                // blend between poses: legs, arms, lean and drop ease toward the target instead of snapping
    const m = L._s || (L._s = new Float32Array(7));
    if (!m[6]) { m[0] = legA; m[1] = legB; m[2] = armA; m[3] = armB; m[4] = lean; m[5] = dy; m[6] = 1; }
    else { const k = 1 - Math.exp(-24 * (S.dt || .016)); m[0] += (legA - m[0]) * k; m[1] += (legB - m[1]) * k; m[2] += (armA - m[2]) * k; m[3] += (armB - m[3]) * k; m[4] += (lean - m[4]) * k; m[5] += (dy - m[5]) * k; }
    legA = m[0]; legB = m[1]; armA = m[2]; armB = m[3]; lean = m[4]; dy = m[5];
  } else if (L._s) L._s[6] = 0;
  const h = L.h, mv = pose === POSE.WALK ? .13 : pose === POSE.RUN || pose === POSE.FLEE ? .3 : 0, tw = mv * Math.sin(ph);
  let look = pose === POSE.RUN || pose === POSE.FLEE ? 0 : -tw * .25, pitch = -lean * .75;                                         // head counters the chest twist and stays level over a forward lean
  if (pose === POSE.IDLE || pose === POSE.TALK) look = Math.sin(S.t * .4 + h * 40) * .6 * Math.max(0, Math.sin(S.t * .13 + h * 9) + .25);
  else if (pose === POSE.PHONE) pitch = .18;
  if (lean || dy) {               // lean forward about the hips (local pitch), drop for sitting
    if (!q) { qAxis(_q2, 1, 0, 0, lean); qMul(_q2, F.q, _q2); F.set(x, y + dy * h, z, _q2); } else F.y += dy * h;
  }
  const near = dist < 30, sit = pose === POSE.SIT || pose === POSE.TYPE || pose === POSE.RIDE;
  const showBr = !!L.brolly && S.wet > .3 && dist < 90 && (pose === POSE.WALK || pose === POSE.IDLE || pose === POSE.TALK || pose === POSE.SIT);
  let ebA = -1, ebB = -1;
  if (showBr) { if (L.cane) { armA = -.9; ebA = 1.2; } else { armB = -.9; ebB = 1.2; } }       // the arm holding an umbrella is raised
  // holding a weapon (L.hold): the arms take up a grip. Raised and level when L.aim, otherwise carried low; two hands for long guns.
  const hk = L.hold && !showBr && !sit && pose !== POSE.RAG && pose !== POSE.LIE && pose !== POSE.SWIM && (pose !== POSE.PUNCH || L.hold === 'bat') && pose !== POSE.COWER && pose !== POSE.HANG ? L.hold : null;
  if (hk) {
    const two = hk === 'shotgun' || hk === 'smg' || hk === 'rifle', up = L.aim > 0;
    if (hk === 'launcher') { armB = -1.3; ebB = .2; }                                           // on the shoulder, steadied by the raised arm
    else if (hk === 'bat') { if (pose !== POSE.PUNCH) { armA = -.75; ebA = 1.5; } }
    else if (up) { armA = two ? -1.3 : -1.4; ebA = two ? .3 : .12; if (two) { armB = -1.1; ebB = .8; } }
    else { armA = two ? -.55 : -.45; ebA = 1.1; if (two) { armB = -.6; ebB = 1.0; } }
  }
  // The smooth body: people within 45 m are skinned onto one shared human mesh from joint positions worked out here (same maths as the
  // primitive limbs below, which stay as the fallback when the pool is full and for far people).
  let skinned = false;
  if (dist < 34) {
    const J = _J, sxs = sx0 * .8, cT = Math.cos(tw), sT = Math.sin(tw), ebase = bendOf(pose);
    const eA = pose === POSE.PUNCH ? (L.sw ? .1 : 1.2) : ebA >= 0 ? ebA : ebase, eB = pose === POSE.PUNCH ? 1.45 : ebB >= 0 ? ebB : ebase;
    const kbS = pose === POSE.RUN || pose === POSE.FLEE ? 2 : pose === POSE.WALK ? .65 : pose === POSE.COWER ? 2.2 : pose === POSE.JUMP ? 1.2 : pose === POSE.RAG ? .5 : pose === POSE.SWIM ? .3 : pose === POSE.PUNCH ? .3 : 0;
    const rn = pose === POSE.RUN || pose === POSE.FLEE ? .3 : 0, still = pose === POSE.COWER || pose === POSE.PUNCH || pose === POSE.RAG || pose === POSE.JUMP;
    const bAs = still ? kbS : kbS * Math.max(0, -Math.cos(ph)) + rn, bBs = still ? kbS : kbS * Math.max(0, Math.cos(ph)) + rn;
    J[0] = 0; J[1] = .9 * h; J[2] = 0; J[3] = 0; J[4] = 1.5 * h; J[5] = 0;
    armJoints(J, 6, 1, armA, eA, h, sxs, cT, sT); armJoints(J, 15, -1, armB, eB, h, sxs, cT, sT);
    legJoints(J, 24, 1, legA, bAs, h, sit); legJoints(J, 33, -1, legB, bBs, h, sit);
    skinned = addBody(J, F, L, h);
  }
  if (skinned) {}
  else if (sit) {
    for (const sx of [-.1, .1]) {
      part(buf, F, sx * h, .9 * h, .22 * h, .17, .18, .52 * h, M.SOLID, lc[0], lc[1], lc[2], null, 0, SH.CAPZ);
      part(buf, F, sx * h, .68 * h, .44 * h, .16, .46 * h, .16, M.SOLID, lc[0], lc[1], lc[2], null, 0, SH.CAPY);
      if (near) part(buf, F, sx * h, .2 * h, .5 * h, .15, .09, .3, M.SOLID, shoe[0], shoe[1], shoe[2], null, .03);
    }
  } else if (near) {
    const kb = pose === POSE.RUN || pose === POSE.FLEE ? 2 : pose === POSE.WALK ? .65 : pose === POSE.COWER ? 2.2 : pose === POSE.JUMP ? 1.2 : pose === POSE.RAG ? .5 : pose === POSE.SWIM ? .3 : pose === POSE.PUNCH ? .3 : 0;
    const bA = kb * Math.max(0, -Math.cos(ph)) + (pose === POSE.RUN || pose === POSE.FLEE ? .3 : 0), bB = kb * Math.max(0, Math.cos(ph)) + (pose === POSE.RUN || pose === POSE.FLEE ? .3 : 0);
    leg(buf, .1 * h, h, legA, pose === POSE.COWER || pose === POSE.PUNCH || pose === POSE.RAG || pose === POSE.JUMP ? kb : bA, lc, shoe);
    leg(buf, -.1 * h, h, legB, pose === POSE.COWER || pose === POSE.PUNCH || pose === POSE.RAG || pose === POSE.JUMP ? kb : bB, lc, shoe);
  } else {
    limb(buf, F, .1 * h, .9 * h, 0, legA, 0, -.44 * h, 0, .18, .9 * h, .18, M.SOLID, lc[0], lc[1], lc[2], SH.CAPY);
    limb(buf, F, -.1 * h, .9 * h, 0, legB, 0, -.44 * h, 0, .18, .9 * h, .18, M.SOLID, lc[0], lc[1], lc[2], SH.CAPY);
  }
  if (L.dress && !sit) part(buf, F, 0, .74 * h, 0, .47, .5 * h, .33, M.SOLID, p[0], p[1], p[2], null, 0, SH.CYLY);       // skirt
  if (near || skinned) {            // chest, belly, belt and shoulders, so the body tapers instead of being one box
    qAxis(_q3, 0, 1, 0, tw); qAxis(_q4, 0, 1, 0, tw * .5);
    const br = 1;
    if (!skinned) part(buf, F, 0, 1.3 * h, 0, (L.fem ? .41 : .47) * br, .46 * h, .27 * br, M.SOLID, s[0], s[1], s[2], _q3, 0, SH.ELL);
    if (!skinned) part(buf, F, 0, 1.47 * h, 0, L.fem ? .46 : .52, .14, .19, M.SOLID, s[0] * .96, s[1] * .96, s[2] * .96, _q3, 0, SH.CAPX);          // rounded shoulder line
    if (!skinned) part(buf, F, 0, 1.02 * h, 0, L.fem ? .35 : .38, .34 * h, .235, M.SOLID, s[0] * .96, s[1] * .96, s[2] * .96, _q4, 0, SH.ELL);
    if (L.belt && !skinned) part(buf, F, 0, .9 * h, 0, .385, .05 * h, .235, M.SOLID, .1, .08, .07, null, 0, SH.CYLY);
    if (L.cop) {                                                         // uniform kit
      part(buf, F, 0, .93 * h, 0, .43, .08 * h, .255, M.SOLID, .06, .06, .07, null, 0, SH.CYLY);              // duty belt
      part(buf, F, 0, .93 * h, .125, .07, .06, .02, M.METAL, .8, .7, .25);                                      // buckle
      part(buf, F, -.2, .8 * h, .04, .09, .24 * h, .13, M.SOLID, .06, .06, .07, null, .02);                   // holster
      part(buf, F, .22, .86 * h, .06, .06, .14 * h, .1, M.SOLID, .08, .08, .09, null, .02);                    // cuffs pouch
    }
    if (!skinned) part(buf, F, 0, .88 * h, 0, L.fem ? .43 : .4, .26 * h, .25, M.SOLID, p[0], p[1], p[2], null, 0, SH.ELL);
    if (L.top === 3 && skinned) part(buf, F, 0, 1.52 * h, -.12, .3, .2, .15, M.SOLID, s[0] * .9, s[1] * .9, s[2] * .9, _q3, 0, SH.ELL);           // a hood
    if (L.top && !skinned) {
      const tp = L.top, ts = _ts, dk = _dk; ts[0] = Math.min(1, s[0] * 1.15); ts[1] = Math.min(1, s[1] * 1.15); ts[2] = Math.min(1, s[2] * 1.15); dk[0] = s[0] * .72; dk[1] = s[1] * .72; dk[2] = s[2] * .72;
      if (tp === 1) { part(buf, F, 0, 1.5 * h, .03, .22, .05, .2, M.SOLID, ts[0], ts[1], ts[2], _q3); part(buf, F, 0, 1.36 * h, .122, .02, .26 * h, .012, M.SOLID, dk[0], dk[1], dk[2], _q3); }
      else if (tp === 2) { part(buf, F, 0, 1.3 * h, .125, .025, .4 * h, .012, M.METAL, .75, .75, .78, _q3); part(buf, F, 0, 1.5 * h, .02, .24, .06, .22, M.SOLID, dk[0], dk[1], dk[2], _q3); part(buf, F, 0, .99 * h, 0, .385, .05 * h, .235, M.SOLID, dk[0], dk[1], dk[2], _q4); }
      else if (tp === 3) { part(buf, F, 0, 1.52 * h, -.12, .34, .22, .16, M.SOLID, s[0] * .9, s[1] * .9, s[2] * .9, _q3, 0, SH.ELL); part(buf, F, 0, 1.02 * h, .115, .3, .1, .02, M.SOLID, dk[0], dk[1], dk[2], _q4); }
      else if (tp === 5) {                                                   // an open jacket: lapels, a lighter shirt between them, pocket flaps
        part(buf, F, 0, 1.3 * h, .124, .05, .42 * h, .012, M.SOLID, .9, .9, .88, _q3);
        for (const sx of [-.1, .1]) part(buf, F, sx, 1.36 * h, .13, .06, .32 * h, .014, M.SOLID, dk[0], dk[1], dk[2], _q3);
        for (const sx of [-.13, .13]) part(buf, F, sx, 1.08 * h, .125, .1, .03, .02, M.SOLID, dk[0], dk[1], dk[2], _q4);
      }
      else if (tp === 4) for (let k2 = 0; k2 < 3; k2++) part(buf, F, 0, (1.2 + k2 * .12) * h, .127, .445, .045, .014, M.SOLID, .93, .93, .9, _q3);
    }
    if (L.pack) { part(buf, F, 0, 1.28 * h, -.22, .32, .42 * h, .17, M.SOLID, .16, .3, .34, _q3, .05); part(buf, F, 0, 1.12 * h, -.31, .24, .14, .06, M.SOLID, .12, .24, .28, _q3, .02); if (!skinned) for (const sx of [-.13, .13]) part(buf, F, sx, 1.4 * h, .02, .045, .08, .27, M.SOLID, .1, .1, .12, _q3); }
    if (!skinned) part(buf, F, 0, 1.55 * h, 0, .2, .07, .18, M.SOLID, s[0] * .88, s[1] * .88, s[2] * .88, _q3, 0, SH.CYLY);                                      // collar
    if (!skinned) part(buf, F, 0, 1.51 * h, -.01, .36, .11, .2, M.SOLID, s[0] * .96, s[1] * .96, s[2] * .96, _q3, 0, SH.ELL);                                    // trapezius: neck flows into the shoulders
    if (L.cop) {
      part(buf, F, .17, 1.38 * h, .135, .06, .07, .02, M.METAL, .9, .78, .25, _q3);                            // badge
      part(buf, F, 0, 1.3 * h, .14, .045, .28 * h, .014, M.SOLID, .04, .04, .06, _q3);                          // tie
      part(buf, F, -.2, 1.44 * h, .11, .06, .1, .04, M.SOLID, .06, .06, .07, _q3);                             // shoulder radio
      part(buf, F, 0, 1.3 * h, -.135, .32, .08, .012, M.SOLID, .95, .85, .1, _q3);                              // yellow POLICE strip across the back
      for (const sx of [-sx0, sx0]) part(buf, F, sx * .82 * Math.cos(tw), 1.525 * h, -sx * .82 * Math.sin(tw), .11, .03, .13, M.SOLID, .05, .07, .15);   // epaulettes
    }
    if (!skinned) for (const sx of [-sx0, sx0]) part(buf, F, sx * Math.cos(tw), 1.47 * h, -sx * Math.sin(tw), .17, .16, .17, M.SOLID, s[0] * .92, s[1] * .92, s[2] * .92, null, 0, SH.ELL);
    const eb = bendOf(pose);
    const sw = pose === POSE.PUNCH && L.sw ? 0 : 1;
    if (!skinned) arm(buf, sx0, h, armA, pose === POSE.PUNCH ? (L.sw ? .1 : 1.2) : ebA >= 0 ? ebA : eb, s, k, L.slv, pose === POSE.PHONE, tw);
    if (!skinned) arm(buf, -sx0, h, armB, pose === POSE.PUNCH ? 1.45 : ebB >= 0 ? ebB : eb, s, k, L.slv, false, tw);
  } else {
    part(buf, F, 0, 1.2 * h, 0, .44, .68 * h, .26, M.SOLID, s[0], s[1], s[2], null, 0, SH.ELL);
    if (dist < 60) part(buf, F, 0, 1.47 * h, 0, .5, .14, .24, M.SOLID, s[0], s[1], s[2], null, 0, SH.CAPX);
    limb(buf, F, .27, 1.47 * h, 0, armA, 0, -.3 * h, 0, .13, .64 * h, .13, M.SOLID, s[0] * .92, s[1] * .92, s[2] * .92, SH.CAPY);
    limb(buf, F, -.27, 1.47 * h, 0, armB, 0, -.3 * h, 0, .13, .64 * h, .13, M.SOLID, s[0] * .92, s[1] * .92, s[2] * .92, SH.CAPY);
    if (dist < 45) {
      limb(buf, F, .27, 1.47 * h, 0, armA, 0, -.65 * h, 0, .11, .13, .11, M.SOLID, k[0], k[1], k[2], SH.ELL);
      limb(buf, F, -.27, 1.47 * h, 0, armB, 0, -.65 * h, 0, .11, .13, .11, M.SOLID, k[0], k[1], k[2], SH.ELL);
    }
  }
  part(buf, F, 0, 1.58 * h, 0, .13, .17, .13, M.SOLID, k[0], k[1], k[2], null, 0, SH.CYLY);                                                   // a proper neck
  qAxis(_q3, 0, 1, 0, look); qAxis(_q4, 1, 0, 0, pitch); qMul(_q3, _q3, _q4); qMul(_q3, F.q, _q3);
  qRot(F.q, 0, 1.58 * h, 0, _hp); H.set(F.x + _hp[0], F.y + _hp[1], F.z + _hp[2], _q3);              // the head turns about the neck
  const blink = false;
  part(buf, H, 0, 0.110 * h, .01, .22, .27, .24, M.SOLID, k[0], k[1], k[2], null, 0, SH.ELL);
  const r = L.hair;
  if (L.hs !== 3) part(buf, H, 0, 0.170 * h, -.025, .245, .2, .26, M.SOLID, r[0], r[1], r[2], null, 0, SH.ELL);
  if (L.hs === 1 && dist < 50) part(buf, H, 0, 0.020 * h, -.1, .24, .38, .1, M.SOLID, r[0], r[1], r[2], null, 0, SH.ELL);
  if (L.hs === 2 && dist < 40) part(buf, H, 0, 0.200 * h, -.17, .1, .1, .1, M.SOLID, r[0], r[1], r[2], null, 0, SH.ELL);       // a bun
  if (L.hs === 4 && dist < 40) { part(buf, H, 0, 0.160 * h, -.15, .09, .09, .09, M.SOLID, r[0] * .8, r[1] * .8, r[2] * .8, null, 0, SH.ELL); part(buf, H, 0, 0.060 * h, -.2, .1, .3, .1, M.SOLID, r[0], r[1], r[2], null, 0, SH.CAPY); }   // ponytail
  if (L.hs === 5 && dist < 40) for (const sx of [-.15, .15]) part(buf, H, sx, 0.060 * h, -.05, .09, .28, .09, M.SOLID, r[0], r[1], r[2], null, 0, SH.CAPY);   // pigtails
  if (L.hs !== 3 && dist < 25) part(buf, H, 0, 0.215 * h, .095, .21, .06, .12, M.SOLID, r[0], r[1], r[2], null, 0, SH.ELL);                 // a fringe
  if (dist < 16) {       // a face: eyes, brows, nose, ears
    for (const sx of [-.056, .056]) {
      part(buf, H, sx, 0.120 * h, .108, .05, blink ? .01 : .035, .03, M.SOLID, .96, .96, .96, null, 0, SH.ELL);
      part(buf, H, sx, 0.120 * h, .12, .026, blink ? .004 : .026, .02, M.SOLID, .08, .06, .05, null, 0, SH.ELL);
      part(buf, H, sx, 0.138 * h, .112, .056, .014, .03, M.SOLID, k[0] * .82, k[1] * .78, k[2] * .76, null, 0, SH.ELL);                                   // eyelid
      part(buf, H, sx, 0.155 * h, .105, .06, .014, .03, M.SOLID, r[0] * .8, r[1] * .8, r[2] * .8);
      part(buf, H, sx * 2.1, 0.110 * h, 0, .03, .07, .05, M.SOLID, k[0] * .94, k[1] * .94, k[2] * .94, null, 0, SH.ELL);
    }
    part(buf, H, 0, 0.085 * h, .125, .04, .06, .05, M.SOLID, k[0] * .9, k[1] * .86, k[2] * .84, null, 0, SH.ELL);
    part(buf, H, 0, 0.045 * h, .115, .07, .014, .03, M.SOLID, L.fem ? .75 : k[0] * .72, L.fem ? .28 : k[1] * .5, L.fem ? .3 : k[2] * .46);
  }
  if (L.cop) {
    part(buf, H, 0, .205 * h, -.005, .285, .11, .3, M.SOLID, .07, .09, .2, null, 0, SH.ELL);                   // cap crown
    part(buf, H, 0, .165 * h, .01, .275, .035, .27, M.SOLID, .06, .08, .18);                                    // band
    part(buf, H, 0, .16 * h, .2, .23, .018, .13, M.SOLID, .03, .03, .04);                                       // peak
    part(buf, H, 0, .2 * h, .153, .05, .05, .015, M.METAL, .9, .78, .25);                                       // cap badge
  }
  if (dist < 30) part(buf, H, 0, .035 * h, .04, .19, .1, .18, M.SOLID, k[0], k[1], k[2], null, 0, SH.ELL);       // jaw and chin
  if (L.beard && dist < 30) part(buf, H, 0, .03 * h, .07, .2, .12, .15, M.SOLID, r[0], r[1], r[2], null, 0, SH.ELL);
  if (L.cap) { part(buf, H, 0, .22 * h, .0, .27, .08, .29, M.SOLID, .7, .15, .15, null, 0, SH.ELL); part(buf, H, 0, .17 * h, .16, .22, .02, .14, M.SOLID, .62, .12, .12); }
  if (L.suit) {                                                                                       // the space suit: a glass helmet with a collar ring, and a pack with two tanks
    part(buf, H, 0, .06 * h, .01, .52, .52, .54, M.GLASS, .5, .66, .82, null, 0, SH.ELL);
    part(buf, H, 0, -.15 * h, 0, .46, .09, .46, M.SOLID, .85, .85, .9, null, 0, SH.ELL);
    part(buf, F, 0, 1.22 * h, -.27 * h, .42, .6, .2, M.SOLID, .86, .86, .9);
    part(buf, F, -.12, 1.25 * h, -.42 * h, .13, .5, .13, M.METAL, .55, .62, .7, null, 0, SH.CYLY); part(buf, F, .12, 1.25 * h, -.42 * h, .13, .5, .13, M.METAL, .55, .62, .7, null, 0, SH.CYLY);
  }
  if (L.specs && dist < 14) { for (const sx of [-.056, .056]) part(buf, H, sx, .12 * h, .128, .075, .06, .012, M.SOLID, .1, .1, .12); part(buf, H, 0, .125 * h, .128, .03, .012, .012, M.SOLID, .1, .1, .12); }
  // things in the hands: umbrella (raised arm), cane (left hand), bag (right hand), each placed at the real hand position
  const twh = near ? tw : 0, ebs = bendOf(pose);
  if (showBr) {
    const right = !!L.cane, u = L.brolly; handPos(right ? sx0 : -sx0, h, right ? armA : armB, near ? (right ? ebA : ebB) : 0, twh, _hd);
    part(buf, F, _hd[0], _hd[1] + .3, _hd[2], .03, .66, .03, M.METAL, .2, .2, .2, null, 0, SH.CYLY);
    part(buf, F, _hd[0], _hd[1] + .62, _hd[2], 1.15, .32, 1.15, M.SOLID, u[0], u[1], u[2], null, 0, SH.ELL);
  }
  if (L.cane && dist < 40 && !sit) {
    handPos(-sx0, h, armB, near ? (pose === POSE.PUNCH ? 1.45 : ebs) : 0, twh, _hd);
    const top = Math.max(.35, _hd[1] + .05);
    part(buf, F, _hd[0], top / 2, _hd[2] + .02, .035, top, .035, M.SOLID, .35, .22, .1, null, 0, SH.CYLY);
    part(buf, F, _hd[0], top, _hd[2] + .02, .07, .05, .05, M.SOLID, .3, .18, .08, null, 0, SH.ELL);
  }
  if (hk && dist < 60) {                                    // the weapon sits in the gripping hand (launcher: the raised one)
    const lh = hk === 'launcher';
    handPos(lh ? -sx0 : sx0, h, lh ? armB : armA, near ? (lh ? ebB : ebA) : 0, twh, _hd);
    drawHeld(buf, hk, _hd[0], _hd[1], _hd[2]);
  }
  if (L.bag && dist < 40 && !(showBr && L.cane) && pose !== POSE.PUNCH && !hk) {
    handPos(sx0, h, armA, near ? ebs : 0, twh, _hd);
    part(buf, F, _hd[0], _hd[1] - .17, _hd[2], .1, .22, .28, M.SOLID, .5, .2, .16, null, 0, SH.ELL);
    part(buf, F, _hd[0], _hd[1] - .03, _hd[2], .025, .12, .16, M.SOLID, .22, .1, .08, null, 0, SH.CYLX);
  }
  if (pose === POSE.PHONE && dist >= 30 && dist < 40) limb(buf, F, .29, 1.47 * h, 0, armA, .02, -.66 * h, .06, .06, .14, .03, M.SOLID, .1, .1, .1);
  if (sh && pose !== POSE.SWIM && pose !== POSE.HANG) sh.add(x, y, z, yaw, .38, .3, .45);
}
function drawDog(buf, sh, x, y, z, yaw, ph, col, dist) {
  if (dist > 70) return;
  qYaw(_q, yaw); F.set(x, y, z, _q);
  part(buf, F, 0, .42, 0, .28, .28, .7, M.SOLID, col[0], col[1], col[2], null, 0, SH.CAPZ);
  part(buf, F, 0, .6, .4, .22, .22, .28, M.SOLID, col[0], col[1], col[2], null, 0, SH.ELL);
  part(buf, F, 0, .56, .56, .1, .1, .1, M.SOLID, .1, .08, .07, null, 0, SH.ELL);
  for (const s of [-1, 1]) {
    limb(buf, F, s * .09, .32, .24, Math.sin(ph) * .5 * s, 0, -.15, 0, .08, .34, .08, M.SOLID, col[0], col[1], col[2], SH.CAPY);
    limb(buf, F, s * .09, .32, -.24, -Math.sin(ph) * .5 * s, 0, -.15, 0, .08, .34, .08, M.SOLID, col[0], col[1], col[2], SH.CAPY);
    part(buf, F, s * .08, .74, .36, .05, .1, .06, M.SOLID, col[0] * .7, col[1] * .7, col[2] * .7);
  }
  qAxis(_q2, 0, 1, 0, Math.sin(ph * 3) * .6);
  part(buf, F, 0, .55, -.42, .07, .07, .3, M.SOLID, col[0], col[1], col[2], _q2, 0, SH.CAPZ);
  sh.add(x, y, z, yaw, .2, .4, .35);
}

// ═══════════════════════════════ civilians ═══════════════════════════════
const ST = { WALK: 0, IDLE: 1, CHAT: 2, SIT: 3, TOBENCH: 4, TODOOR: 5, FLEE: 6, RAG: 7, DOWN: 8, COWER: 9, LEAVEBENCH: 10, SWIM: 11, WAIT: 12, BOARD: 13, FIGHT: 14, DRAG: 15, COP: 16, GANG: 17, GETUP: 18 };
const civs = [];
let benches = [];
const CIV_CAP = [90, 190, 330];

// pavement lattice of a city: x/z index → coordinate (block corner, 7 m off the road centre)
const latX = (c, i) => c.x0 + (i >> 1) * BLOCK + (i & 1 ? 41 : 7);
const latZ = (c, j) => c.z0 + (j >> 1) * BLOCK + (j & 1 ? 41 : 7);
function latN(c) { return c.R * 4; }

function placeOnLattice(v, c, i, j) { v.city = c; v.i = i; v.j = j; v.x = latX(c, i); v.z = latZ(c, j); v.y = c.y + .1; }
function nextNode(v, away = null) {
  const c = v.city, n = latN(c);
  let opts = [];
  if (v.i > 0) opts.push(v.i - 1, v.j); if (v.i < n - 1) opts.push(v.i + 1, v.j);
  if (v.j > 0) opts.push(v.i, v.j - 1); if (v.j < n - 1) opts.push(v.i, v.j + 1);
  if (v.lod === 0 && opts.length > 2) {                               // prefer a way that is not blocked by a wall or prop
    const clr = []; for (let k = 0; k < opts.length; k += 2) if (clearPath(v.x, v.z, latX(c, opts[k]), latZ(c, opts[k + 1]), v.y)) clr.push(opts[k], opts[k + 1]);
    if (clr.length >= 2) opts = clr;
  }
  let bi = 0;
  if (away) {
    let bd = -1;
    for (let k = 0; k < opts.length; k += 2) { const d = Math.hypot(latX(c, opts[k]) - away[0], latZ(c, opts[k + 1]) - away[1]) + rr(0, 8); if (d > bd) { bd = d; bi = k; } }
  } else {
    // keep going straight more often than turning back
    const back = v.pi === undefined ? -1 : opts.findIndex((_, k) => k % 2 === 0 && opts[k] === v.pi && opts[k + 1] === v.pj);
    do { bi = (Math.random() * opts.length / 2 | 0) * 2; } while (bi === back && opts.length > 2 && Math.random() < .85);
  }
  v.pi = v.i; v.pj = v.j; v.i = opts[bi]; v.j = opts[bi + 1];
  v.tx = latX(c, v.i); v.tz = latZ(c, v.j);
}

function spawnCiv(v, c, px, pz) {
  const n = latN(c);
  let bi = -1, bj = -1, room = -1e9;                                    // of a few candidate spots, take the one with the most elbow room, so the crowd spreads out
  for (let tries = 0, got = 0; tries < 30 && got < 6; tries++) {
    const i = Math.random() * n | 0, j = Math.random() * n | 0;
    const x = latX(c, i), z = latZ(c, j), d = Math.hypot(x - px, z - pz);
    if (d < 25 || d > 230 || (d > 70 && Math.random() < (d > 120 ? .35 : .15))) continue;
    got++; let nd = 40; for (const o of civs) if (o.active && o !== v) { const q = Math.hypot(o.x - x, o.z - z); if (q < nd) nd = q; }
    const score = Math.min(nd, 30) - d * .1;                         // roomy, but still weighted toward where the player can see
    if (score > room) { room = score; bi = i; bj = j; }
  }
  if (bi >= 0) placeOnLattice(v, c, bi, bj);
  if (!v.city) placeOnLattice(v, c, Math.random() * n | 0, Math.random() * n | 0);
  randomLook(v); v.hp = undefined;                                   // a recycled person starts unhurt, with a fresh nerve
  for (let t = 0; c.elder && t < 8 && v.age !== 2 && Math.random() < c.elder; t++) randomLook(v);      // an old town: more grey heads
  if (c.coat) { v.slv = false; v.long = true; v.brolly = null; }     // the cold places: always long sleeves
  v.watch = 0; v.dodge = 0; v.cw = 0; v.lastD = undefined; v.stallT = 0; v.blk = 0; v.lunge = 0; v.tk = 0; v.gu = 0; v.stk = 0;
  v.state = ST.WALK; v.t = rr(5, 30); v.speed = rr(1.1, 1.6) * (v.spd || 1); v.ph = rr(0, 6); v.jog = v.age !== 2 && Math.random() < .08;
  v.drunk = S.night > .5 && !c.coat && Math.random() < .12; if (v.drunk) { v.jog = false; v.speed = rr(.7, 1); v.dog = null; }
  if (v.jog) v.speed = rr(3, 3.8);
  v.dog = !v.jog && Math.random() < .08 ? { x: v.x, z: v.z, yaw: 0, ph: 0, col: pick([[.6, .4, .2], [.9, .85, .7], [.15, .12, .1], [.75, .6, .35]]) } : null;
  v.pi = undefined; v.bench = -1; v.partner = null; v.active = true; v.vx = v.vy = v.vz = 0; v.lod = 0;
  v.pose = POSE.WALK; v.yaw = rr(0, 6.28); v.q = v.q || [0, 0, 0, 1];
  nextNode(v);
  maybeGang(v, c);
  if (v.gang < 0 && Math.random() < .08) {             // waiting for a bus
    const k = stops.findIndex(st => st.city === c && st.wait < 3 && Math.hypot(st.x - v.x, st.z - v.z) < 120 && Math.hypot(st.x - px, st.z - pz) > 25);
    if (k >= 0) { const st = stops[k]; v.x = st.x - 1.2 + st.wait * 1.1; v.z = st.z + .3; v.yaw = Math.PI; v.state = ST.WAIT; v.stop = k; st.wait++; v.pose = Math.random() < .4 ? POSE.PHONE : POSE.IDLE; v.t = rr(40, 120); }
  }
}
// ── gangs: crews of three to five hang about on their own turf in their colours. Hurt one and the crew comes for you, armed with bats
// and pistols; the whole gang then stays hostile for a while wherever you meet them. ──
export const GANGS = [{ name: 'Crimson Kings', c: [.72, .08, .1] }, { name: 'Vipers', c: [.1, .55, .22] }, { name: 'Blue Jackals', c: [.12, .28, .85] }];
S.gangHate = [0, 0, 0];
// a town belongs to the gang its record names (Crimson Kings on the docks side, Vipers on Mesa, Blue Jackals by the airport); half its districts are their turf
const turfOf = (c, i, j) => { if (!(c.gang >= 0)) return -1; const z = Math.abs((((i >> 3) * 31 + (j >> 3) * 17 + ((c.x0 / BLOCK) | 0) * 7) | 0)) % 6; return z < 3 ? c.gang : -1; };
function gangLook(o, g) {
  const c = GANGS[g].c;
  o.shirt = [c[0], c[1], c[2]]; o.top = 3; o.pants = [.12, .12, .15]; o.age = 1; o.h = rr(.98, 1.05); o.stoop = 0; o.cane = false; o.bag = false; o.brolly = null; o.dress = false; o.slv = false; o.cap = false;
  o.gang = g; o.hp = rr(38, 52); o.brave = true; o.hits = 0; o.hold = null; o.aim = 0; o.arm = pick(['bat', 'bat', 'pistol', null]);
}
function maybeGang(v, c) {
  const g = turfOf(c, v.i, v.j);
  if (g < 0 || v.age === 0 || Math.random() > .1 || v.state !== ST.WALK) return;
  let gm = 0; for (const o of civs) if (o.active && o.gang >= 0) gm++;
  const free = civs.filter(o => !o.active && o !== v), k = 2 + (Math.random() * 3 | 0);
  if (gm > 22 || free.length < k + 20) return;                      // a few crews at a time, never starving the street of ordinary people
  const crew = { x: v.x, z: v.z, list: [v] };
  gangLook(v, g); v.dog = null; v.state = ST.GANG; v.t = 99; v.crew = crew; v.pose = POSE.TALK; v.jog = false; v.drunk = false;
  for (let n = 0; n < k; n++) {
    const o = free[n]; o.city = c; randomLook(o); gangLook(o, g);
    Object.assign(o, { x: v.x + rr(-1.7, 1.7), z: v.z + rr(-1.7, 1.7), y: v.y, yaw: rr(0, 6.28), active: true, dog: null, bench: -1, partner: null, lod: 0, ph: rr(0, 6), speed: 1.3, jog: false, drunk: false, vx: 0, vy: 0, vz: 0, state: ST.GANG, t: 99, pose: n & 1 ? POSE.IDLE : POSE.TALK, crew });
    o.q = o.q || [0, 0, 0, 1]; crew.list.push(o);
  }
}
function startGangFight(v) { v.state = ST.FIGHT; v.t = 18; v.cd = rr(.2, .7); v.sw = 0; v.hit = false; v.hold = v.arm; v.aim = 0; }
function provokeGang(v) {
  S.gangHate[v.gang] = 90;
  if (v.crew) for (const m of v.crew.list) if (m.active && m.gang === v.gang && m.state === ST.GANG) startGangFight(m);
}
function fleeFrom(v, x, z, t = rr(7, 12)) {
  if (v.city && v.city.noFlee) return;                                 // the loud workplaces: a bang is just Tuesday
  if (v.state === ST.RAG || v.state === ST.DOWN || v.state === ST.FIGHT || v.state === ST.DRAG || v.state === ST.GANG || v.state === ST.GETUP || v.cop) return;
  if (v.state === ST.WAIT) stops[v.stop].wait--;
  if (v.bench >= 0) { benches[v.bench].used--; v.bench = -1; }
  if (v.partner) { v.partner.partner = null; v.partner = null; }
  v.state = Math.random() < .05 ? ST.COWER : ST.FLEE; v.t = v.state === ST.COWER ? rr(1, 2) : t; v.danger = [x, z]; v.speed = rr(5, 6.5);
  if (v.state === ST.FLEE) { if (!v.city) return; snapToLattice(v); nextNode(v, v.danger); }
}
// move a person on the ground, sliding along walls and props instead of through them (near people only); false if it could not move
function slide(v, mx, mz) {
  if (!(mx === mx && mz === mz)) return false;                                  // never move by NaN
  if (v.lod === 0) {
    const y = v.y + .9;
    if (hitPoint(v.x + mx, y, v.z + mz, .28)) { if (!hitPoint(v.x + mx, y, v.z, .28)) mz = 0; else if (!hitPoint(v.x, y, v.z + mz, .28)) mx = 0; else return false; }
  }
  v.x += mx; v.z += mz; return true;
}
// a moving car heading toward this person within about 22 m
function carComing(v) {
  for (const o of S.vehicles) {
    if (o.kind !== 'car' || o.gone || o.speed < 2) continue;
    const dx = v.x - o.x, dz = v.z - o.z; if (Math.abs(dx) > 22 || Math.abs(dz) > 22) continue;
    const fx = Math.sin(o.yaw), fz = Math.cos(o.yaw);
    if (dx * fx + dz * fz > 0 && dx * fx + dz * fz < 22 && Math.abs(dx * fz - dz * fx) < 6) return true;
  }
  return false;
}
function clearPath(x0, z0, x1, z1, y) { for (let k = 1; k <= 6; k++) if (hitPoint(x0 + (x1 - x0) * k / 6, y + .9, z0 + (z1 - z0) * k / 6, .3)) return false; return true; }
function snapToLattice(v) {
  const c = v.city, n = latN(c);
  let bi = 0, bj = 0, bd = 1e9;
  for (let i = 0; i < n; i++) { const d = Math.abs(latX(c, i) - v.x); if (d < bd) { bd = d; bi = i; } }
  bd = 1e9; for (let j = 0; j < n; j++) { const d = Math.abs(latZ(c, j) - v.z); if (d < bd) { bd = d; bj = j; } }
  if (!clearPath(v.x, v.z, latX(c, bi), latZ(c, bj), v.y)) {                // the nearest path point is behind a wall: take the nearest one that is not
    let best = 1e9;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const i = bi + di, j = bj + dj; if ((!di && !dj) || i < 0 || j < 0 || i >= n || j >= n) continue;
      const d = Math.hypot(latX(c, i) - v.x, latZ(c, j) - v.z);
      if (d < best && clearPath(v.x, v.z, latX(c, i), latZ(c, j), v.y)) { best = d; bi = i; bj = j; }
    }
  }
  v.i = bi; v.j = bj; v.tx = latX(c, bi); v.tz = latZ(c, bj);
}
export function knock(v, vx, vy, vz) {
  if (v.state === ST.WAIT) stops[v.stop].wait--;
  if (v.bench >= 0) { benches[v.bench].used--; v.bench = -1; }
  if (v.partner) { v.partner.partner = null; v.partner = null; }
  v.state = ST.RAG; v.vx = vx; v.vy = vy; v.vz = vz; v.t = 0; v.spin = [rr(-6, 6), rr(-3, 3), rr(-6, 6)];
  qYaw(v.q, v.yaw);
  if (S.sound) S.sound.oof();
}

// A blow lands: civilians have hit points. Most flee when hurt, some stand and fight back; a kick or the last hit puts them down.
export function hurtCiv(v, dmg, dx, dz, down) {
  if (v.state === ST.RAG) return;
  if (v.state === ST.DOWN || v.state === ST.GETUP) {                  // lying or getting up: you can still be hit, and a rising person goes down again
    if (v.cop) return;
    if (v.hp === undefined) { v.hp = rr(30, 46); v.brave = true; v.hits = 0; }
    v.hp -= dmg * .6; if (S.crime) S.crime(3, v);
    if (v.state === ST.GETUP) knock(v, dx * 4 + rr(-1, 1), 2.5, dz * 4 + rr(-1, 1)); else v.t = Math.max(v.t, 1.5);
    if (v.hp <= 0) v.hp = 14;
    return;
  }
  if (v.hp === undefined) { v.hp = rr(30, 46); v.brave = true; v.hits = 0; }
  if (v.cop) { v.tk = 0; if (!(v.lunge > 0)) v.lunge = .4; if (S.crime) S.crime(4, v); return; }          // an officer you hit comes straight for you
  if (v.gang >= 0) provokeGang(v);
  v.hp -= dmg;
  if (S.crime) S.crime(v.hp <= 0 || down ? 6 : 3, v.hp <= 0 || down ? v : null);
  if (v.hp <= 0 || down) { knock(v, dx * (down ? 9 : 6) + rr(-1, 1), down ? 4 : 3, dz * (down ? 9 : 6) + rr(-1, 1)); if (v.hp <= 0) v.hp = 14; return; }
  v.x += dx * .3; v.z += dz * .3;                                    // a stagger, not a launch
  if (v.state === ST.FIGHT) return;
  v.hits = (v.hits || 0) + 1;
  if (v.brave || (v.hits >= 2 && Math.random() < .5)) {                // brave ones swing at once; anyone hit twice may turn on you
    const q = v.partner;                                                // a friend joins in
    if (q && q.active && q.state !== ST.FIGHT && !q.cop) { if (q.bench >= 0) { benches[q.bench].used--; q.bench = -1; } q.state = ST.FIGHT; q.t = 14; q.cd = .5; q.sw = 0; q.hit = false; q.partner = null; v.partner = null; }
    if (v.state === ST.WAIT) stops[v.stop].wait--;
    if (v.bench >= 0) { benches[v.bench].used--; v.bench = -1; }
    if (v.partner) { v.partner.partner = null; v.partner = null; }
    v.state = ST.FIGHT; v.t = 14; v.cd = .4; v.sw = 0; v.hit = false;
    if (S.sound) S.sound.oof();
  }
}
function stepCiv(v, dt, px, pz) {
  if (!isFinite(v.x + v.y + v.z)) { v.active = false; v.state = ST.WALK; v.cop = false; return; }      // a person whose position went bad is dropped, not left invisible and still acting
  v.t -= dt;
  if (v.lod === 0 && (v.state === ST.WALK || v.state === ST.IDLE || v.state === ST.WAIT || v.state === ST.CHAT || v.state === ST.FLEE)) {
    if (v.dodge > 0) {                                                 // jumping clear of a car
      v.dodge -= dt; v.pose = POSE.RUN; v.ph += stride(5, dt); slide(v, v.dx * 5 * dt, v.dz * 5 * dt);
      v.yaw += wrapA(Math.atan2(v.dx, v.dz) - v.yaw) * damp(14, dt); return;
    }
    if ((v.dchk = (v.dchk || 0) - dt) <= 0) {
      v.dchk = .15;
      for (const o of S.vehicles) {
        if (o.kind !== 'car' || o.gone || o.speed < 4) continue;
        const rx = v.x - o.x, rz = v.z - o.z; if (Math.abs(rx) > 18 || Math.abs(rz) > 18) continue;
        const fx = Math.sin(o.yaw), fz = Math.cos(o.yaw), along = rx * fx + rz * fz, lat = -rx * fz + rz * fx;
        if (along > 0 && along < o.speed * 1.4 + 2.5 && Math.abs(lat) < 2.4 && Math.abs(v.y - o.y) < 2) {
          const sd = lat === 0 ? (Math.random() < .5 ? 1 : -1) : Math.sign(lat);                  // away from the car's line
          v.dx = -fz * sd; v.dz = fx * sd; v.dodge = .7; if (v.state === ST.WAIT) { stops[v.stop].wait--; v.state = ST.WALK; v.t = 5; if (v.city) { snapToLattice(v); nextNode(v); } } break;
        }
      }
    }
  }
  if (v.watch > 0) {                                                  // watching a fight: face it, stand still, then carry on
    if (v.state === ST.WALK || v.state === ST.IDLE || v.state === ST.WAIT) { v.watch -= dt; v.yaw += wrapA(Math.atan2(v.wx - v.x, v.wz - v.z) - v.yaw) * damp(6, dt); v.pose = POSE.IDLE; v.ph += dt; return; }
    v.watch = 0;
  }
  const moveTo = (tx, tz, sp) => {
    const dx = tx - v.x, dz = tz - v.z, d = Math.hypot(dx, dz);
    if (d < .05) return true;
    const st = Math.min(d, sp * dt);
    let mx = dx / d * st, mz = dz / d * st;
    if (v.lod === 0 && v.state !== ST.RAG) {                         // people near you do not cut through walls or props: slide along them, and if boxed in, snap on to the path
      const y = v.y + .9;
      if (hitPoint(v.x + mx, y, v.z + mz, .28)) {
        if (!hitPoint(v.x + mx, y, v.z, .28)) mz = 0; else if (!hitPoint(v.x, y, v.z + mz, .28)) mx = 0; else { mx = mz = 0; v.stk = (v.stk || 0) + dt; if (v.stk > .5) { v.x = tx; v.z = tz; v.stk = 0; } }
      } else v.stk = 0;
    }
    v.x += mx; v.z += mz;
    const prog = v.lastD === undefined ? 1 : v.lastD - d; v.lastD = d;
    if (prog < sp * dt * .2 && d > .3) { if ((v.stallT = (v.stallT || 0) + dt) > .9) { v.stallT = 0; v.lastD = undefined; v.x = tx; v.z = tz; } } else v.stallT = 0;      // making no headway (a tree, a corner): hop on to the path
    v.yaw += wrapA(Math.atan2(dx, dz) - v.yaw) * damp(10, dt);
    v.ph += stride(sp, dt);
    return d < sp * dt + .02;
  };
  switch (v.state) {
    case ST.WALK: {
      if (v.lod === 0 && v.city && v.pi !== undefined) {                 // at the kerb with a car coming: wait for it to pass
        const cross = (v.i !== v.pi && (Math.max(v.i, v.pi) & 1) === 0) || (v.j !== v.pj && (Math.max(v.j, v.pj) & 1) === 0);
        let wait = false;
        if (cross && Math.hypot(v.x - latX(v.city, v.pi), v.z - latZ(v.city, v.pj)) < 3) {
          const crossX = v.i !== v.pi;                                    // walking along x: crossing a road that runs along z
          const kk = crossX ? Math.max(v.i, v.pi) >> 1 : (v.i & 1) ? (v.i >> 1) + 1 : v.i >> 1, ll = crossX ? ((v.j & 1) ? (v.j >> 1) + 1 : v.j >> 1) : Math.max(v.j, v.pj) >> 1;
          wait = carComing(v) || !walkOK(kk, ll, crossX);                  // wait for a car to pass, and for the signal
        }
        if (wait && (v.cw = (v.cw || 0) + dt) < 26) { v.pose = POSE.IDLE; v.ph += dt; break; }
        if (!cross) v.cw = 0;
      }
      const hurry = S.wet > .5 && !v.brolly && !v.dog;                       // caught in the rain without an umbrella: pick up the pace
      v.pose = v.jog || (hurry && S.wet > .75) ? POSE.RUN : POSE.WALK;
      if (moveTo(v.tx, v.tz, hurry ? Math.max(v.speed * 1.5, 2.2) : v.speed)) {
        const r = Math.random();
        if (v.t < 0 && r < .25) { v.state = ST.IDLE; v.t = rr(3, 10); v.pose = Math.random() < .4 ? POSE.PHONE : POSE.IDLE; }
        else if (v.t < 0 && r < .45 && !v.jog) {          // a bench nearby?
          let best = -1, bd = 45;
          for (let b = 0; b < benches.length; b++) { const B = benches[b]; if (B.used >= 2) continue; const d = Math.hypot(B.x - v.x, B.z - v.z); if (d < bd) { bd = d; best = b; } }
          if (best >= 0) { const B = benches[best]; v.bench = best; v.seat = B.used++; v.state = ST.TOBENCH; break; }
          nextNode(v);
        } else if (v.t < 0 && r < .55 && !v.jog && !v.dog) {
          let best = null, bd = 30;
          for (const b of S.buildings) { if (!b.door || b.vox || Math.abs(b.door.x - v.x) > bd || Math.abs(b.door.z - v.z) > bd) continue; const d = Math.hypot(b.door.x - v.x, b.door.z - v.z); if (d < bd) { bd = d; best = b; } }
          if (best) { v.state = ST.TODOOR; v.door = best.door; break; }
          nextNode(v);
        } else nextNode(v);
      }
      // say hello: two idle-ish walkers stop and chat
      if (!v.partner && !v.jog && Math.random() < dt * .04) {
        for (const o of civs) if (o !== v && o.active && o.state === ST.WALK && !o.jog && Math.abs(o.x - v.x) < 2.5 && Math.abs(o.z - v.z) < 2.5) {
          v.partner = o; o.partner = v; v.state = o.state = ST.CHAT; v.t = o.t = rr(6, 16); break;
        }
      }
      break;
    }
    case ST.IDLE: if (v.t < 0) { v.state = ST.WALK; v.t = rr(10, 40); nextNode(v); } v.ph += dt; break;
    case ST.CHAT: {
      const o = v.partner;
      if (!o || v.t < 0) { if (o) { o.partner = null; o.state = ST.WALK; o.t = rr(10, 40); nextNode(o); } v.partner = null; v.state = ST.WALK; v.t = rr(10, 40); nextNode(v); break; }
      v.yaw += wrapA(Math.atan2(o.x - v.x, o.z - v.z) - v.yaw) * damp(5, dt);
      v.pose = POSE.TALK; v.ph += dt;
      break;
    }
    case ST.TOBENCH: {
      const B = benches[v.bench], off = (v.seat ? .45 : -.45);
      const sx = B.x + Math.cos(B.yaw) * off + Math.sin(B.yaw) * .1, sz = B.z - Math.sin(B.yaw) * off + Math.cos(B.yaw) * .1;
      v.pose = POSE.WALK;
      if (moveTo(sx, sz, v.speed)) { v.state = ST.SIT; v.t = rr(15, 50); v.yaw = B.yaw; v.y = B.y; }
      break;
    }
    case ST.SIT: v.pose = Math.random() < .002 ? POSE.PHONE : POSE.SIT; v.ph += dt; if (v.t < 0 || (S.wet > .6 && !v.brolly)) { benches[v.bench].used--; v.bench = -1; v.state = ST.LEAVEBENCH; snapToLattice(v); } break;
    case ST.LEAVEBENCH: v.pose = POSE.WALK; if (moveTo(v.tx, v.tz, v.speed)) { v.state = ST.WALK; v.t = rr(10, 30); nextNode(v); } break;
    case ST.TODOOR: v.pose = POSE.WALK; if (moveTo(v.door.x, v.door.z, v.speed)) { v.active = false; } break;
    case ST.FLEE: {
      v.pose = POSE.FLEE;
      if (moveTo(v.tx, v.tz, v.speed)) { if (v.t < 0) { v.state = ST.WALK; v.speed = rr(1.1, 1.6) * (v.spd || 1); v.t = rr(10, 30); nextNode(v); } else nextNode(v, v.danger); }
      break;
    }
    case ST.DRAG: {                                                  // hauled out through the door: slides from the seat to the kerb, then hits the ground
      const D = v.drag, c = D.car, u = clamp(1 - v.t / D.dur, 0, 1), e = u * u * (3 - 2 * u), fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      const sd = c.st.w * .22 + e * (c.st.w * .5 + .5 - c.st.w * .22), fw = .3 * (1 - e);
      v.x = c.x + D.lx * sd + fx * fw; v.z = c.z + D.lz * sd + fz * fw; v.y = c.y + (c.st.body === 'bus' ? 1 : .15) * (1 - e) + .02;
      v.yaw = c.yaw + D.side * e * 1.2; v.pose = u < .45 ? POSE.RIDE : POSE.COWER; v.ph += dt * 6;
      if (v.t < 0) { const d = v.drag; v.drag = null; knock(v, d.lx * 5 - fx * 1.5, 2.5, d.lz * 5 - fz * 1.5); }
      break;
    }
    case ST.GANG: {                                                  // hanging about, facing each other; hostile on sight if their gang is angry with you
      const dx = S.player.x - v.x, dz = S.player.z - v.z, d = Math.hypot(dx, dz);
      if (S.gangHate[v.gang] > 0 && d < 28 && S.player && S.player.hp > 0) { startGangFight(v); break; }
      if (v.crew) v.yaw += wrapA(Math.atan2(v.crew.x - v.x, v.crew.z - v.z) - v.yaw) * damp(4, dt);
      v.ph += dt;
      break;
    }
    case ST.FIGHT: {
      const dx = S.player.x - v.x, dz = S.player.z - v.z, d = Math.hypot(dx, dz);          // the player, not the camera behind them
      v.yaw += wrapA(Math.atan2(dx, dz) - v.yaw) * damp(12, dt);
      if (v.hp < 3 || v.t < 0 || d > 25 || (S.player && S.player.hp <= 0)) { v.sw = 0; v.hold = null; v.aim = 0; v.state = ST.WALK; v.t = 10; if (v.hp < 3 && v.city) { snapToLattice(v); fleeFrom(v, px, pz); } else if (v.city) { snapToLattice(v); nextNode(v); } break; }
      if (v.hold === 'pistol') {                                     // a gunman keeps his distance and shoots
        if (d > 11) { v.aim = 0; v.pose = POSE.RUN; const st = Math.min(d - 10, 4 * dt); v.x += dx / d * st; v.z += dz / d * st; v.ph += stride(5, dt); break; }
        v.aim = 1; v.pose = POSE.IDLE; v.cd -= dt;
        if (v.cd <= 0) { v.cd = rr(1.1, 1.8); if (S.sound) S.sound.shot?.('pistol'); if (Math.random() < .3 && S.hurtPlayer) S.hurtPlayer(rr(4, 7), v.x, v.z); }
        break;
      }
      if (v.sw > 0) {                                                // mid-swing: the fist lands halfway
        v.pose = POSE.PUNCH; v.sw += dt / .42;
        if (!v.hit && v.sw > .5) { v.hit = true; if (d < 1.7 && S.hurtPlayer) S.hurtPlayer(v.hold === 'bat' ? rr(6, 9) : v.gang >= 0 ? rr(4, 7) : rr(3, 6), v.x, v.z); }
        if (v.sw >= 1) v.sw = 0;
      } else if (d > 1.25) {
        v.pose = POSE.RUN; const st = Math.min(d - 1.1, 4.2 * dt); v.ph += stride(5, dt);
        if (slide(v, dx / d * st, dz / d * st)) v.blk = 0;
        else if ((v.blk = (v.blk || 0) + dt) > 1.2) { v.blk = 0; v.sw = 0; v.hold = null; v.aim = 0; v.state = ST.WALK; v.t = 10; if (v.city) { snapToLattice(v); nextNode(v); } }      // cannot get at you: give up
      }
      else { v.pose = POSE.PUNCH; v.cd -= dt; if (v.cd <= 0) { v.sw = .001; v.hit = false; v.cd = v.gang >= 0 ? rr(1, 1.5) : rr(.8, 1.3); } }
      break;
    }
    case ST.COP: {
      const dx = S.player.x - v.x, dz = S.player.z - v.z, d = Math.hypot(dx, dz);
      if (!(S.wanted > 0) || d > 90) { v.active = false; v.state = ST.WALK; break; }
      v.yaw += wrapA(Math.atan2(dx, dz) - v.yaw) * damp(12, dt);
      // Officers do not just touch you: on foot one lunges and tackles you to the ground, then kneels and cuffs you (only a player who is
      // down can be arrested). A stopped car gets its driver hauled out and put on the ground the same way.
      const Pl = S.player, inCar = !!S.vehicle, reach = inCar ? 3.3 : 1.3;
      v.tk = (v.tk || 0) - dt;
      const run = (rch, sp) => { v.pose = POSE.RUN; const st = Math.min(d - rch + .1, sp * dt), inv = d > .001 ? 1 / d : 0;
        if (slide(v, dx * inv * st, dz * inv * st)) v.blk = 0;
        else {                                                           // blocked by a wall or prop: sidestep along it, and if that fails too, hop past it
          v.blk = (v.blk || 0) + dt; v.side = v.side || (Math.random() < .5 ? 1 : -1);
          if (!slide(v, -dz * inv * st * v.side, dx * inv * st * v.side)) v.side = -v.side;
          if (v.blk > 1.5) { const hx = v.x + dx * inv * 2, hz = v.z + dz * inv * 2; if (!hitPoint(hx, v.y + .9, hz, .28)) { v.x = hx; v.z = hz; } v.blk = 0; }
        } v.ph += stride(sp, dt); if (v.y > Pl.y + .5 || v.y < Pl.y - .5) v.y += (Pl.y - v.y) * Math.min(1, dt * 6); };
      if (Pl.downT > 0 && !inCar) {                                  // you are down: kneel on you and cuff
        v.lunge = 0;
        if (d > 1.05) run(.9, 5.5); else { v.pose = POSE.COWER; S.copTouch = (S.copTouch || 0) + dt; }
      } else if (v.lunge > 0) {                                      // the tackle: a fast dive at you
        v.lunge -= dt; run(.7, 8);
        if (d < 1.1 || v.lunge <= 0) { v.lunge = 0; v.tk = S.floorPlayer(v.x, v.z) ? 7 : 1.5; }
      } else if (d > reach) run(reach, 5.2);
      else if (inCar) {
        v.pose = POSE.PUNCH;                                         // hammering on the window; a car that is stopped gets opened
        if ((S.vehicle.speed || 0) < 4 && v.tk <= 0) v.tk = S.copPull(v.x, v.z) ? 7 : 1.5;
      } else if (v.tk <= 0) v.lunge = .45;
      else v.pose = POSE.IDLE;                                       // they let go: a moment to get away before the next tackle
      break;
    }
    case ST.COWER: v.pose = POSE.COWER; if (v.t < 0) { v.state = ST.WALK; v.t = 20; snapToLattice(v); } break;
    case ST.RAG: {
      v.vy -= 24 * dt;
      const nx = v.x + v.vx * dt, nz = v.z + v.vz * dt, ny = v.y + v.vy * dt;
      if (hitPoint(nx, ny + .8, nz, .3)) { v.vx *= -.3; v.vz *= -.3; } else { v.x = nx; v.z = nz; }
      v.y = ny;
      qAxis(_q2, v.spin[0], v.spin[1], v.spin[2], 0);
      const sp = Math.hypot(v.spin[0], v.spin[1], v.spin[2]);
      if (sp > .01) { qAxis(_q2, v.spin[0] / sp, v.spin[1] / sp, v.spin[2] / sp, sp * dt); qMul(v.q, _q2, v.q); }
      const g = groundAt(v.x, v.z, v.y + .5);
      if (v.y < g) {
        v.y = g;
        if (Math.abs(v.vy) < 3) { v.state = ST.DOWN; v.t = rr(2, 4); qYPR(v.q, v.yaw, -1.5, 0); }
        else { v.vy *= -.3; v.vx *= .6; v.vz *= .6; v.spin[0] *= .6; v.spin[2] *= .6; }
      }
      if (v.y < water(v.x, v.z) - .5 && g < -1) { v.state = ST.SWIM; v.t = 8; }
      v.pose = POSE.RAG;
      break;
    }
    case ST.DOWN: v.pose = POSE.LIE; if (v.t < 0) { if (v.city && cityAt(v.x, v.z)) { v.state = ST.GETUP; v.gu = 0; } else v.active = false; } break;
    case ST.GETUP: {                                                 // push up off the ground, squat, stand; then fight back or run
      v.gu += dt / 1.8; const u = Math.min(1, v.gu);
      const pitch = u < .45 ? -1.5 + (u / .45) * .8 : u < .75 ? -.7 + ((u - .45) / .3) * .55 : -.15 * (1 - (u - .75) / .25);
      qYPR(v.q, v.yaw, pitch, 0); v.pose = u < .4 ? POSE.LIE : u < .78 ? POSE.COWER : POSE.IDLE; v.ph += dt;
      if (u >= 1) {
        qYaw(v.q, v.yaw); v.pose = POSE.IDLE;
        if (v.brave && v.hp >= 3 && !v.cop) { v.state = ST.FIGHT; v.t = 14; v.cd = .4; v.sw = 0; v.hit = false; }          // got up angry
        else { v.state = ST.WALK; v.t = 5; if (v.city) fleeFrom(v, px, pz); }
      }
      break;
    }
    case ST.WAIT: {
      const st = stops[v.stop];
      v.ph += dt;
      if (st.bus && st.bus.ai && st.bus.ai.dwell > .8) { v.state = ST.BOARD; st.wait--; break; }
      if (v.t < 0) { st.wait--; v.state = ST.WALK; v.t = rr(10, 30); nextNode(v); }
      break;
    }
    case ST.BOARD: {
      const st = stops[v.stop], d = st.door || [st.x, st.z - 3];
      v.pose = POSE.WALK;
      if (moveTo(d[0], d[1], 1.8) || !st.bus) v.active = false;
      break;
    }
    case ST.SWIM: v.pose = POSE.SWIM; v.y = water(v.x, v.z) - 1.1; v.ph += dt * 3; if (v.t < 0) v.active = false; break;
  }
  // the dog trots along behind
  if (v.dog) {
    const d = v.dog, bx = v.x - Math.sin(v.yaw) * 1.6 + Math.cos(v.yaw) * .6, bz = v.z - Math.cos(v.yaw) * 1.6 - Math.sin(v.yaw) * .6;
    const dx = bx - d.x, dz = bz - d.z, dd = Math.hypot(dx, dz);
    if (dd > .3) { const sp = Math.min(dd * 3, 7) * dt; d.x += dx / dd * sp; d.z += dz / dd * sp; d.yaw += wrapA(Math.atan2(dx, dz) - d.yaw) * damp(8, dt); d.ph += sp * 6; }
  }
}

// ═══════════════════════════════ traffic ═══════════════════════════════
let NODES, adj;
const traffic = [];
const near = [], pedList = [], emerg = []; let pedN = 0, emN = 0;                 // people in view and emergency vehicles, gathered once a frame for the drivers
const CAR_CAP = [16, 30, 46];
const COLORS = [[.75, .08, .08], [.1, .2, .5], [.9, .9, .9], [.12, .12, .14], [.55, .58, .6], [.15, .4, .25], [.85, .55, .1], [.35, .15, .4], [.6, .75, .85]];
// what drives where: buses and taxis in town, trucks and coaches on the highway, a bit of everything everywhere
const MIX_TOWN = [['sedan', 16], ['hatch', 12], ['wagon', 5], ['suv', 9], ['coupe', 4], ['sport', 3], ['muscle', 3], ['pickup', 5], ['van', 6], ['truck', 3],
  ['moto', 6], ['scooter', 5], ['bus', 6], ['police', 3], ['ambulance', 1], ['limo', 1]];
const MIX_ROAD = [['sedan', 14], ['suv', 10], ['wagon', 5], ['sport', 4], ['muscle', 4], ['pickup', 8], ['van', 6], ['truck', 12], ['coach', 6], ['moto', 7], ['police', 2]];
function styleFor(city) {
  const mix = city < 0 ? MIX_ROAD : MIX_TOWN;
  let r = Math.random() * mix.reduce((a, m) => a + m[1], 0);
  for (const [s, w] of mix) if ((r -= w) < 0) {
    if (city === 0 && s === 'sedan' && Math.random() < .45) return 'taxi';
    if (city === 0 && s === 'bus' && Math.random() < .5) return 'double';
    return s;
  }
  return 'sedan';
}
const FIXED = { taxi: [.95, .78, .1], police: [.92, .92, .95], ambulance: [.95, .95, .93], limo: [.05, .05, .06], bus: [.2, .45, .75], double: [.78, .1, .1], coach: [.93, .93, .9], truck: [.85, .86, .88] };
const BRIGHT = [[.85, .1, .1], [.95, .55, .05], [.1, .35, .8], [.1, .1, .1], [.95, .85, .1], [.2, .6, .3], [.6, .1, .6]];
const colorFor = st => FIXED[st] || (st === 'sport' || st === 'muscle' || st === 'moto' || st === 'scooter' || st === 'coupe' ? pick(BRIGHT) : pick(COLORS));
function laneAt(a, b, t, off, out) {
  const ax = NODES[a * 3], az = NODES[a * 3 + 2], bx = NODES[b * 3], bz = NODES[b * 3 + 2];
  const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
  out[0] = ax + dx * t - dz / L * off; out[1] = az + dz * t + dx / L * off; out[2] = L;
  return out;
}
const _lane = [0, 0, 0];
let carSeq = 0;
function spawnCar(px, pz, parked = false, force = null) {
  const nE = S.world.roadEdges.length / 2;
  for (let tries = 0; tries < 40; tries++) {
    const e = Math.random() * nE | 0;
    let a = S.world.roadEdges[e * 2], b = S.world.roadEdges[e * 2 + 1];
    if (Math.random() < .5) [a, b] = [b, a];
    const t = rr(.15, .85);
    laneAt(a, b, t, parked ? 4.9 : 2.3, _lane);
    const d = Math.hypot(_lane[0] - px, _lane[1] - pz);
    if (d < (force ? 100 : 70) || d > (force ? 190 : 360)) continue;
    if (traffic.some(c => Math.hypot(c.x - _lane[0], c.z - _lane[1]) < 12)) continue;
    const yaw = Math.atan2(NODES[b * 3] - NODES[a * 3], NODES[b * 3 + 2] - NODES[a * 3 + 2]);
    const city = cityAt(_lane[0], _lane[1]);
    const style = force || (parked ? pick(['sedan', 'hatch', 'van', 'sedan', 'suv', 'wagon', 'pickup', 'moto', 'scooter', 'coupe', 'muscle']) : styleFor(city ? S.world.cities.indexOf(city) : -1));
    if (parked && !city) continue;
    const big = style === 'bus' || style === 'double' || style === 'coach' || style === 'truck';
    if (big && traffic.some(c => Math.hypot(c.x - _lane[0], c.z - _lane[1]) < 25)) continue;
    const car = new Car(_lane[0], _lane[1], yaw, style, colorFor(style));
    car.ai = { a, b, t, parked, stuck: 0, ignore: 0, rx: _lane[0], rz: _lane[1], speed: 0, id: ++carSeq };
    car.driver = parked ? null : 'ai';
    car.look = randomLook({}, true);
    traffic.push(car); S.vehicles.push(car);
    return car;
  }
  return null;
}
function advanceRabbit(car, dist) {
  const ai = car.ai;
  while (dist > 0) {
    laneAt(ai.a, ai.b, ai.t, 2.3, _lane);
    const L = _lane[2], left = (1 - ai.t) * L;
    if (dist < left) { ai.t += dist / L; break; }
    dist -= left;
    const opts = adj[ai.b];
    let next = opts.length > 1 ? opts[Math.random() * opts.length | 0] : opts[0];
    if (ai.chase && opts.length > 1) {                                   // police: the way that gets closest to the target
      let bd = 1e9; for (const o of opts) { if (o === ai.a) continue; const dd = Math.hypot(NODES[o * 3] - ai.tx, NODES[o * 3 + 2] - ai.tz); if (dd < bd) { bd = dd; next = o; } }
    }
    if (!ai.chase && next === ai.a && opts.length > 1) next = opts[(opts.indexOf(next) + 1 + (Math.random() * (opts.length - 1) | 0)) % opts.length];
    ai.a = ai.b; ai.b = next; ai.t = 0;
  }
  laneAt(ai.a, ai.b, ai.t, 2.3, _lane);
  ai.rx = _lane[0]; ai.rz = _lane[1];
}
const ctl = { throttle: 0, steer: 0, brake: false };
function driveAI(car, dt) {
  const ai = car.ai;
  if (car.wrecked) { car.step(dt, ctl0); return; }
  if (ai.parked) { if (car.speed > .05 || car.air) car.step(dt, ctl0); return; }
  if (ai.jacked) { car.step(dt, ctl0); return; }                     // someone is hauling the driver out
  if (ai.scared > 0) ai.scared -= dt;
  if (ai.hold) { car.step(dt, ctl0); return; }                       // officers are out of this one
  let direct = false;
  if (ai.chase) {                                                     // pursuit: aim the graph search at the player, and when close just drive at them
    const tv = S.vehicle || S.player; ai.tx = tv.x; ai.tz = tv.z;
    direct = Math.hypot(ai.tx - car.x, ai.tz - car.z) < 38 && Math.abs(tv.y - car.y) < 6;
    if (direct) { ai.rx = ai.tx; ai.rz = ai.tz; }
  }
  // keep the rabbit a little ahead
  const look = 7 + car.speed * .45;
  if (!direct) for (let k = 0; k < 4 && Math.hypot(ai.rx - car.x, ai.rz - car.z) < look; k++) advanceRabbit(car, 3);
  const want = Math.atan2(ai.rx - car.x, ai.rz - car.z);
  const err = wrapA(car.yaw - want);
  const cc0 = cityAt(car.x, car.z, 8), hw = !cc0;
  let target = (hw ? 24 : 12.5) * (ai.chase ? (hw ? 1.5 : 1.9) : ai.scared > 0 ? 1.6 : 1) * clamp(1.15 - Math.abs(err) * 1.2, .3, 1);
  // anything in the way? cars, the player, people on the road
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw), reach = 9 + car.speed * 2;
  let block = 1e9;
  const check = (x, z, w, hl = 0) => {                                  // hl: half the other car's length, so the gap is measured bumper to bumper
    const rx = x - car.x, rz = z - car.z, along = rx * fx + rz * fz;
    if (along < 1 || along > reach + car.st.l / 2 + hl) return;
    if (Math.abs(-rx * fz + rz * fx) < w) block = Math.min(block, along - hl);
  };
  for (const o of S.vehicles) if (o !== car && !o.gone && o.kind === 'car' && Math.abs(o.x - car.x) < 60 && Math.abs(o.z - car.z) < 60) check(o.x, o.z, car.st.w / 2 + o.st.w / 2 + .35, o.st.l / 2);     // other cars always count, even for a driver who has run out of patience
  if (ai.ignore > 0) ai.ignore -= dt;
  else {
    const P = S.player;
    if (P && S.mode === 'foot') check(P.x, P.z, 1.6);
  }
  // people: look where each one will be when the car gets there (a person stepping off the kerb counts), and always give way to them
  for (let ci = 0; ci < pedN; ci++) {
    const v = pedList[ci];
    if (ai.ignore > 0 || !v.active || v.lod > 1 || v.state === ST.SIT) continue;                   // (after 5 s stuck a car pushes on slowly rather than wait for ever)
    const rx = v.x - car.x, rz = v.z - car.z; if (Math.abs(rx) > 38 || Math.abs(rz) > 38) continue;
    const along = rx * fx + rz * fz; if (along < 1 || along > reach + 14) continue;
    const lat = -rx * fz + rz * fx;
    let vlat = 0;
    if (v.state === ST.WALK || v.state === ST.FLEE || v.state === ST.FIGHT || v.state === ST.TODOOR) {
      const dx = (v.tx ?? v.x) - v.x, dz = (v.tz ?? v.z) - v.z, dl = Math.hypot(dx, dz) || 1, sp = v.speed || 1.4;
      vlat = (-dx * fz + dz * fx) / dl * sp;
    }
    const t = along / Math.max(car.speed, 4), latP = lat + vlat * t;
    if (Math.abs(lat) < 2 || Math.abs(latP) < 2.2) block = Math.min(block, along);
  }
  // and along the way it is about to turn (corners cut across the pavement where people stand)
  { const gx = ai.rx - car.x, gz = ai.rz - car.z, gl = Math.hypot(gx, gz) || 1, ux = gx / gl, uz = gz / gl;
    if (ai.ignore <= 0 && Math.abs(ux * fz - uz * fx) > .2) for (let ci = 0; ci < pedN; ci++) {
      const v = pedList[ci];
      if (!v.active || v.lod > 1 || v.state === ST.SIT) continue;
      const rx = v.x - car.x, rz = v.z - car.z; if (Math.abs(rx) > 24 || Math.abs(rz) > 24) continue;
      const along = rx * ux + rz * uz; if (along < 1 || along > Math.min(reach, gl + 4)) continue;
      if (Math.abs(-rx * uz + rz * ux) < 2.4) block = Math.min(block, along * .9 + 1);
    } }
  // static obstacles ahead: probe straight and a little to each side, slow for what is in the way and steer off it
  let bias = 0;
  if (ai.ignore <= 0 && !ai.chase) {
    const probe = ang => { const sx = Math.sin(car.yaw + ang), sz = Math.cos(car.yaw + ang); for (let d = 3; d <= reach + 2; d += 3) if (hitPoint(car.x + sx * d, car.y + .9, car.z + sz * d, .5)) return d; return 1e9; };
    const wc = probe(0), wl = probe(.45), wr = probe(-.45);
    if (wc < 1e9) block = Math.min(block, wc);
    if (wl < 1e9 && wr >= 1e9) bias = .7; else if (wr < 1e9 && wl >= 1e9) bias = -.7; else if (wl < 1e9 && wr < 1e9) block = Math.min(block, Math.min(wl, wr));
    if (wl < 1e9 || wr < 1e9) target = Math.min(target, 8);
  }
  for (let ei = 0; ei < emN; ei++) {                                    // a siren behind: pull to the side and slow right down
    const o = emerg[ei]; if (o === car) continue;
    const rx = car.x - o.x, rz = car.z - o.z; if (Math.abs(rx) > 50 || Math.abs(rz) > 50) continue;
    const ofx = Math.sin(o.yaw), ofz = Math.cos(o.yaw), ahead = rx * ofx + rz * ofz;
    if (ahead > 3 && ahead < 45 && Math.abs(-rx * ofz + rz * ofx) < 6 && fx * ofx + fz * ofz > .6) { target = Math.min(target, 3.5); bias += .45; break; }
  }
  let waitingLight = false, stopDist = 1e9;                                          // signals and stop signs: everyone obeys them (except pursuit and ambulances)
  if (!hw && !ai.chase && car.style !== 'ambulance') {
    const cc = cc0;
    if (cc) { const tb = trafficBlock(car, cc, fx, fz, ai, dt); if (tb < 1e9) { waitingLight = true; stopDist = Math.max(0, tb - .3); } }
  }
  if (block < 1e9) { const gap = Math.max(0, block - car.st.l / 2 - 3); target = Math.min(target, gap * .9, Math.sqrt(11 * gap)); }       // slow down along a braking curve that ends at the gap, so a fast car on the highway stops behind a slow one instead of in it
  if (stopDist < 1e9) target = Math.min(target, Math.sqrt(9 * stopDist));                // a comfortable braking curve that ends at the line
  if (car.st.body === 'bus' && !hw) target = busStop(car, ai, dt, target, fx, fz);
  if (car.speed < .5 && target < .5 && !waitingLight) { ai.stuck += dt; if (ai.stuck > (ai.chase ? 2 : 14)) { ai.ignore = ai.chase ? 3 : 2.5; ai.stuck = 0; car.horn = .4; } } else ai.stuck = 0;
  // a deadlock (two cars nose to nose, a car wedged by a shove) is broken, not waited out for ever: back off for a moment, and a car that has been jammed for a long while where nobody is looking is simply taken away
  if (car.speed < .5 && target < .5 && !waitingLight && !ai.chase) ai.jam = (ai.jam || 0) + dt; else if (car.speed > 1.5) ai.jam = 0;
  if (ai.jam > 30) { const pl = S.vehicle || S.player; if (Math.hypot(car.x - pl.x, car.z - pl.z) > 60) { car.gone = true; const ti = traffic.indexOf(car); if (ti >= 0) traffic.splice(ti, 1); return; } ai.back = 1.6; ai.jam = 18; }
  if (ai.back > 0) { ai.back -= dt; ctl.throttle = -.8; ctl.steer = ai.id % 2 ? .6 : -.6; ctl.brake = false; car.step(dt, ctl); return; }
  const vf = car.vx * fx + car.vz * fz;
  ctl.throttle = clamp((target - vf) * .6, -1, 1);
  ctl.steer = clamp(err * 2.4 + bias, -1, 1);
  ctl.brake = target < .3 && vf < 1.5;                                          // (brake is the handbrake: it only holds a stopped car; slowing is done with negative throttle)
  car.step(dt, ctl);
}
const ctl0 = { throttle: 0, steer: 0, brake: true };

// ═══════════════════════════════ buses and their stops ═══════════════════════════════
let stops = [];
function busStop(car, ai, dt, target, fx, fz) {
  if (ai.dwell > 0) {
    ai.dwell -= dt;
    if (ai.dwell <= 0) { ai.last = ai.at; stops[ai.at].bus = null; }
    return 0;
  }
  for (let k = 0; k < stops.length; k++) {
    if (k === ai.last) continue;
    const st = stops[k], rx = st.x - car.x, rz = st.z - car.z;
    if (Math.abs(rx) > 40 || Math.abs(rz) > 40) continue;
    const along = rx * fx + rz * fz, lat = rx * -fz + rz * fx;         // + is the bus's right, where the kerb is
    if (lat < 3.5 || lat > 6.5 || along < -2 || along > 32) continue;
    if (along < 1.5 && car.speed < 1) {
      ai.dwell = 6; ai.at = k; st.bus = car; st.door = [car.x + -fz * 1.6 + fx * car.st.l * .3, car.z + fx * 1.6 + fz * car.st.l * .3];
      // a couple of people get off
      for (let n = (Math.random() * 3) | 0; n > 0; n--) { const v = civs.find(c => !c.active); if (!v || !st.city) break; v.city = st.city; spawnAt(v, st.door[0] + rr(-1, 1), st.door[1] + rr(-1, 1)); }
      return 0;
    }
    return Math.min(target, Math.max(.6, (along - 1) * .5));
  }
  return target;
}
function spawnAt(v, x, z) {
  randomLook(v); v.x = x; v.z = z; v.y = v.city.y + .1; v.yaw = rr(0, 6.28);
  v.watch = 0; v.dodge = 0; v.cw = 0; v.lastD = undefined; v.stallT = 0; v.blk = 0; v.lunge = 0; v.tk = 0; v.gu = 0; v.stk = 0;
  v.active = true; v.hp = undefined; v.sw = 0; v.dog = null; v.bench = -1; v.partner = null; v.lod = 0; v.ph = 0; v.speed = rr(1.1, 1.6) * (v.spd || 1); v.jog = false; v.state = ST.WALK; v.t = rr(10, 30); v.pi = undefined;
  snapToLattice(v); nextNode(v);
}
// a motorbike went into something hard: the rider comes off
export function throwRider(bike, impact) {
  if (bike.driver !== 'ai') return;
  const v = civs.find(c => !c.active); bike.driver = null; if (bike.ai) bike.ai.parked = true;
  if (!v) return;
  v.city = cityAt(bike.x, bike.z, 10); Object.assign(v, randomLook({}, true), bike.look || {});
  v.x = bike.x; v.z = bike.z; v.y = bike.y + .8; v.yaw = bike.yaw; v.active = true; v.dog = null; v.bench = -1; v.partner = null; v.lod = 0; v.ph = 0;
  knock(v, bike.vx * .9 + rr(-2, 2), 5 + impact * .2, bike.vz * .9 + rr(-2, 2));
}

// ═══════════════════════════════ boats and planes ═══════════════════════════════
const fleet = [];
let ferry = null;
function deepPoint(cx, cz, r) {
  for (let k = 0; k < 40; k++) {
    const a = rr(0, 6.28), d = rr(0, r), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (groundAt(x, z, 0) < -10 && groundAt(x + 40, z, 0) < -8 && groundAt(x - 40, z, 0) < -8 && groundAt(x, z + 40, 0) < -8 && groundAt(x, z - 40, 0) < -8) return [x, z];
  }
  return [cx, cz];
}
function steerBoat(b, tx, tz, speed, dt) {
  const want = Math.atan2(tx - b.x, tz - b.z);
  const err = wrapA(b.yaw - want);
  ctl.steer = clamp(err * 2, -1, 1);
  ctl.throttle = clamp((speed * clamp(1.2 - Math.abs(err) * .5, .3, 1) - b.v) * .5, -1, 1);
  ctl.brake = false;
  b.step(dt, ctl);
  return Math.hypot(tx - b.x, tz - b.z);
}
function makeFerry() {
  const P = S.world.piers;
  const a = P.find(p => p[3] === 0 && Math.abs(p[1] - 336) < 50) || P[1], b = P.find(p => p[3] === 1 && Math.abs(p[1] - 432) < 50) || P[4];
  const dock = p => [p[0] - p[2] * 25, p[1] + 8.5, -p[2] * Math.PI / 2];
  const appr = p => [p[0] + p[2] * 75, p[1] + 8.5];
  const D = [dock(a), dock(b)], A = [appr(a), appr(b)];
  const f = new Boat(D[0][0], D[0][1], D[0][2], 'ferry');
  f.ai = { kind: 'ferry', D, A, leg: 0, state: 'dock', t: 15 };
  f.y = water(f.x, f.z) - f.bt.draft + .15;
  return f;
}
function stepFerry(f, dt) {
  const ai = f.ai, from = ai.leg, to = 1 - ai.leg, D = ai.D, A = ai.A;
  ai.t -= dt;
  switch (ai.state) {
    case 'dock': {
      const d = D[from];
      f.x += (d[0] - f.x) * damp(1, dt); f.z += (d[1] - f.z) * damp(1, dt); f.yaw += wrapA(d[2] - f.yaw) * damp(1, dt); f.v = 0; f.vx = f.vz = 0;
      ctl.throttle = 0; ctl.steer = 0; ctl.brake = true; f.step(dt, ctl);
      f.x += (d[0] - f.x) * damp(1, dt); f.z += (d[1] - f.z) * damp(1, dt);
      if (ai.t < 3 && ai.t + dt >= 3 && S.sound) S.sound.horn(f);
      if (ai.t < 0) { ai.state = 'reverse'; }
      break;
    }
    case 'reverse': {
      ctl.throttle = -.8; ctl.steer = 0; ctl.brake = false; f.step(dt, ctl);
      if (Math.hypot(f.x - D[from][0], f.z - D[from][1]) > 55) ai.state = 'sail';
      break;
    }
    case 'sail': if (steerBoat(f, A[to][0], A[to][1], 9, dt) < 25) ai.state = 'approach'; break;
    case 'approach': {
      const d = D[to];
      const dist = steerBoat(f, d[0], d[1], clamp(Math.hypot(d[0] - f.x, d[1] - f.z) * .12, 1.2, 6), dt);
      if (dist < 4) { ai.state = 'dock'; ai.t = 25; ai.leg = to; }
      break;
    }
  }
}
const SKY = [];
function makeSkyPlane(type, r, alt, speed, phase) {
  const p = new Plane(0, 0, 0, 0, type);
  p.ai = { kind: 'circle', r, alt, speed, a: phase, cx: -100, cz: 200 };
  p.onGround = false; p.throttle = .7;
  return p;
}
function stepSkyPlane(p, dt) {
  const ai = p.ai;
  if (p.wrecked || p.driver === 'player') { p.step(dt, null); return; }
  ai.a += ai.speed / ai.r * dt;
  const x = ai.cx + Math.cos(ai.a) * ai.r, z = ai.cz + Math.sin(ai.a) * ai.r * .8, y = ai.alt + Math.sin(ai.a * 2) * 30;
  p.vx = (x - p.x) / Math.max(dt, 1e-3); p.vy = (y - p.y) / Math.max(dt, 1e-3); p.vz = (z - p.z) / Math.max(dt, 1e-3);
  p.x = x; p.y = y; p.z = z;
  const yaw = Math.atan2(-Math.sin(ai.a), Math.cos(ai.a) * .8);
  p.yaw = yaw; qYPR(p.q, yaw, .03, .35); p.prop += dt * 50; p.throttle = .7;
}

// ═══════════════════════════════ setup, update, draw ═══════════════════════════════
export function initLife(w) {
  NODES = w.roadNodes;
  const n = NODES.length / 3;
  adj = Array.from({ length: n }, () => []);
  for (let e = 0; e < w.roadEdges.length; e += 2) { const a = w.roadEdges[e], b = w.roadEdges[e + 1]; adj[a].push(b); adj[b].push(a); }
  const B = w.benches;
  benches = [];
  for (let o = 0; o < B.length; o += 4) benches.push({ x: B[o], y: B[o + 1], z: B[o + 2], yaw: B[o + 3], used: 0 });
  for (let i = 0; i < CIV_CAP[2]; i++) civs.push({ active: false, q: [0, 0, 0, 1] });
  const BS = w.busStops; stops = [];
  for (let o = 0; o < BS.length; o += 4) stops.push({ x: BS[o], y: BS[o + 1], z: BS[o + 2], city: cityAt(BS[o], BS[o + 2]), wait: 0, bus: null });
  // boats: the player's at the piers, the ferry, the strait and open-sea traffic
  for (const [x, z, yaw, type] of w.spawns.boats) { const b = new Boat(x, z, yaw, type); b.parked = true; S.vehicles.push(b); }
  ferry = makeFerry(); S.vehicles.push(ferry); fleet.push(ferry);
  const ring = []; for (let k = 0; k < 16; k++) { const a = k / 16 * 6.283; ring.push([-250 + Math.cos(a) * 2750, 100 + Math.sin(a) * 2600]); }
  const cargo = new Boat(ring[0][0], ring[0][1], 0, 'cargo'); cargo.ai = { kind: 'loop', pts: ring, k: 1, speed: 8 }; fleet.push(cargo); S.vehicles.push(cargo);
  const zones = [[760, 900, 300], [760, -300, 300], [600, 1800, 500], [-700, 2200, 400], [2200, 300, 400]];
  for (let k = 0; k < 7; k++) {
    const zn = zones[k % zones.length], type = k < 3 ? 'sail' : k < 5 ? 'fishing' : 'speed';
    const [x, z] = deepPoint(zn[0], zn[1], zn[2]);
    const b = new Boat(x, z, rr(0, 6), type);
    b.ai = { kind: 'wander', zone: zn, tgt: deepPoint(zn[0], zn[1], zn[2]), speed: b.bt.max * (type === 'speed' ? .8 : .7) };
    fleet.push(b); S.vehicles.push(b);
  }
  for (const [x, y, z, yaw, type] of w.spawns.planes) { const p = new Plane(x, y, z, yaw, type); p.parked = true; S.vehicles.push(p); }
  SKY.push(makeSkyPlane('trainer', 1500, 380, 45, 0), makeSkyPlane('jet', 2100, 700, 110, 3));
  for (const p of SKY) S.vehicles.push(p);
  hooks.explosion.push(onBlast);
  hooks.rocketHit.push((x, y, z) => {
    for (const v of civs) if (v.active && Math.abs(v.x - x) < .8 && Math.abs(v.z - z) < .8 && y > v.y && y < v.y + 1.9) return true;
    return false;
  });
}
function onBlast(x, y, z, power) {
  const R = power * 3.2;
  for (const v of civs) {
    if (!v.active) continue;
    const dx = v.x - x, dz = v.z - z, dy = v.y + 1 - y, d = Math.hypot(dx, dy, dz);
    if (d < R) { const f = (1 - d / R) * 26 + 4; knock(v, dx / (d + .1) * f, 6 + f * .5, dz / (d + .1) * f); }
    else if (d < 110) fleeFrom(v, x, z);
  }
  for (const c of S.vehicles) {
    if (c.gone || c.kind === 'plane' && !c.onGround) continue;
    const dx = c.x - x, dz = c.z - z, d = Math.hypot(dx, c.y + 1 - y, dz);
    if (d < power * 2.4) {
      c.hurt((1 - d / (power * 2.4)) * 120 + 10);
      if (c.kind === 'car') { const f = (1 - d / (power * 2.4)) * 14; c.vx += dx / (d + .1) * f; c.vz += dz / (d + .1) * f; c.vy = f * .8; c.air = true; c.y += .3; }
    } else if (c.ai && c.kind === 'car' && d < 80) c.ai.scared = 8;
  }
}
// someone fired near these people
export function alarm(x, z, r = 35, melee = false) {
  for (const v of civs) {
    if (!v.active || Math.abs(v.x - x) > r || Math.abs(v.z - z) > r || v.state === ST.RAG || v.state === ST.FIGHT || v.state === ST.DRAG) continue;
    if (melee) {                                        // fists: whoever you swing at fights back; people nearby stop and watch, then carry on; nobody joins in
      const d = Math.hypot(v.x - x, v.z - z);
      if (v.cop || v.state === ST.DOWN || v.state === ST.GETUP || v.state === ST.GANG) continue;
      if (d < 2.6) {
        if (v.hp === undefined || v.hp < 14) v.hp = rr(24, 40); v.brave = true;
        if (v.state === ST.WAIT) stops[v.stop].wait--;
        if (v.bench >= 0) { benches[v.bench].used--; v.bench = -1; }
        if (v.partner) { v.partner.partner = null; v.partner = null; }
        v.state = ST.FIGHT; v.t = 14; v.cd = rr(.3, .8); v.sw = 0; v.hit = false;
      } else if (v.state === ST.WALK || v.state === ST.IDLE || v.state === ST.WAIT) { v.watch = rr(3, 6); v.wx = x; v.wz = z; }
      continue;
    }
    fleeFrom(v, x, z);                                  // guns, explosions, crashes: run
  }
}

let frame = 0;
export function updateLife(dt) {
  frame++;
  const P = S.player, px = S.camX ?? P.x, pz = S.camZ ?? P.z;
  // civilians: only in the city the player is in or near
  const city = cityAt(P.x, P.z, 160);
  const rush = Math.exp(-((env.hour - 8.5) ** 2) / 2) + Math.exp(-((env.hour - 17.5) ** 2) / 2);                // commuters swell the streets twice a day
  const cap = Math.round(CIV_CAP[S.quality] * (S.night > .6 ? .4 : 1) * (S.wet > .5 ? .7 : 1) * (1 + .18 * Math.min(1, rush)) * (city ? city.pop : 1));
  let n = 0, nn = 0; pedN = 0;
  for (let g = 0; g < 3; g++) if (S.gangHate[g] > 0) S.gangHate[g] -= dt;
  for (let i = 0; i < civs.length; i++) {
    const v = civs[i];
    if (!v.active) {
      if (i < cap && city && frame % 3 === i % 3) { v.city = null; spawnCiv(v, city, P.x, P.z); }
      continue;
    }
    const d = Math.hypot(v.x - px, v.z - pz);
    if (d > 260 || i >= cap || (v.city !== city && d > 120)) { v.active = false; if (v.bench >= 0) { benches[v.bench].used--; v.bench = -1; } if (v.state === ST.WAIT) stops[v.stop].wait--; v.state = ST.WALK; continue; }
    v.lod = d < 85 ? 0 : d < 170 ? 1 : 2;
    if (v.lod < 2 && v.state !== ST.SIT) pedList[pedN++] = v;
    // far ones think less often
    if (v.lod === 0 || v.state === ST.RAG || (frame + i) % (v.lod === 1 ? 2 : 4) === 0) stepCiv(v, v.lod === 0 || v.state === ST.RAG ? dt : dt * (v.lod === 1 ? 2 : 4), px, pz);
    if (v.lod === 0 && v.state !== ST.RAG && v.state !== ST.DOWN && v.state !== ST.SIT && v.state !== ST.DRAG) {
      pushTrunks(v, .35);
      if (v.state !== ST.COP && v.state !== ST.FIGHT) for (let k = 0; k < nn; k++) {          // soft personal space: nobody runs through anybody
        const o = near[k]; if (o.state === ST.COP || o.state === ST.FIGHT || o.state === ST.GANG && v.state === ST.GANG) continue;
        const ex = v.x - o.x, ez = v.z - o.z, ed = Math.hypot(ex, ez);
        if (ed < .5 && ed > .001 && Math.abs(v.y - o.y) < 1.2) { const push = (.5 - ed) * .5; v.x += ex / ed * push; v.z += ez / ed * push; o.x -= ex / ed * push; o.z -= ez / ed * push; }
      }
      near[nn++] = v;
    }
    n++;
  }
  // near people don't walk through each other
  for (let i = 0; i < nn; i++) for (let j = i + 1; j < nn; j++) {
    const a = near[i], b = near[j], dx = b.x - a.x, dz = b.z - a.z;
    if (Math.abs(dx) > .6 || Math.abs(dz) > .6 || Math.abs(a.y - b.y) > 1) continue;
    const d = Math.hypot(dx, dz) || .01; if (d >= .6) continue;
    const m = (.6 - d) * .5; a.x -= dx / d * m; a.z -= dz / d * m; b.x += dx / d * m; b.z += dz / d * m;
  }
  // vehicles run people over
  for (const c of S.vehicles) {
    if (c.gone || c.kind !== 'car' || Math.abs(c.x - px) > (c.speed < 3 ? 90 : 200) || Math.abs(c.z - pz) > (c.speed < 3 ? 90 : 200)) continue;
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), hl = c.st.l / 2 + .3, hw = c.st.w / 2 + .35;
    if (c.speed < 3) {                              // parked, stopped or crawling cars are solid: people are pushed out of the body, not through it
      for (let i = 0; i < nn; i++) {
        const v = near[i], rx = v.x - c.x, rz = v.z - c.z; if (Math.abs(rx) > 6 || Math.abs(rz) > 6 || v.y > c.y + 2) continue;
        const al = rx * fx + rz * fz, ac = -rx * fz + rz * fx, ph = c.st.l / 2 + .25 - Math.abs(al), pw = c.st.w / 2 + .3 - Math.abs(ac);
        if (ph <= 0 || pw <= 0) continue;
        const a2 = ph < pw ? Math.sign(al || 1) * (c.st.l / 2 + .25) : al, c2 = ph < pw ? ac : Math.sign(ac || 1) * (c.st.w / 2 + .3);
        v.x = c.x + a2 * fx - c2 * fz; v.z = c.z + a2 * fz + c2 * fx;
      }
      continue;
    }
    for (const v of civs) {
      if (!v.active || v.state === ST.RAG || v.state === ST.DOWN || Math.abs(v.x - c.x) > 7 || Math.abs(v.z - c.z) > 7 || v.y > c.y + 2) continue;
      const rx = v.x - c.x, rz = v.z - c.z;
      if (Math.abs(rx * fx + rz * fz) < hl && Math.abs(-rx * fz + rz * fx) < hw) { knock(v, c.vx * .9 + rr(-2, 2), 4 + c.speed * .25, c.vz * .9 + rr(-2, 2)); if (c.driver === 'player' && S.crime) S.crime(12, v); }
    }
  }
  // traffic around the player
  const carCap = CAR_CAP[S.quality];
  let moving = 0, parked = 0;
  emN = 0; for (const c of S.vehicles) if (c.kind === 'car' && !c.gone && ((c.style === 'police' && c.ai && c.ai.chase) || (c.style === 'ambulance' && c.speed > 7))) emerg[emN++] = c;     // a chasing police car counts even when it is held up
  for (let i = traffic.length - 1; i >= 0; i--) {
    const c = traffic[i];
    if (c.driver === 'player') { traffic.splice(i, 1); continue; }
    const d = Math.hypot(c.x - px, c.z - pz);
    if (d > 430 || (c.wrecked && d > 250) || (c.sink && c.y < water(c.x, c.z) - 3)) { c.gone = true; traffic.splice(i, 1); continue; }
    if (c.ai && !c.ai.parked) moving++; else parked++;
    if (c.ai) driveAI(c, dt); else c.step(dt, ctl0);
  }
  if (S.mode !== 'plane' || P.y < 200) {
    if (moving < carCap && frame % 7 === 0) spawnCar(px, pz, false);
    if (parked < carCap / 3 && frame % 11 === 0) spawnCar(px, pz, true);
  }
  // boats
  for (const b of fleet) {
    if (b.driver === 'player') continue;
    if (b.wrecked) { b.step(dt, ctl0); continue; }
    const ai = b.ai;
    if (ai.kind === 'ferry') stepFerry(b, dt);
    else if (ai.kind === 'loop') { if (steerBoat(b, ai.pts[ai.k][0], ai.pts[ai.k][1], ai.speed, dt) < 120) ai.k = (ai.k + 1) % ai.pts.length; }
    else if (ai.kind === 'wander') { if (steerBoat(b, ai.tgt[0], ai.tgt[1], ai.speed, dt) < 30) ai.tgt = deepPoint(ai.zone[0], ai.zone[1], ai.zone[2]); }
  }
  for (const p of SKY) if (!p.gone) stepSkyPlane(p, dt);
  let j = 0; for (let i = 0; i < S.vehicles.length; i++) if (!S.vehicles[i].gone) S.vehicles[j++] = S.vehicles[i]; S.vehicles.length = j;
  return n;
}

// ── getting up, keyed like the fighting rig: joints at body-space positions [across, up, forward], blended between poses and drawn as
// capsules between them. Order: pelvis, chest, head, L hand, L elbow, R hand, R elbow, L knee, L foot, R knee, R foot. Facing +z. ──
const GU_T = [0, .14, .32, .5, .66, .84, 1];
const GU = [
  // 0 face down, arms folded by the head, legs straight back
  [0, .11, -.05,  0, .14, .45,  0, .15, .72,   .22, .06, .58,  .38, .12, .32,   -.22, .06, .58,  -.38, .12, .32,   .12, .1, -.5,  .12, .07, -.98,   -.12, .1, -.5,  -.12, .07, -.98],
  // 1 hands slide under the shoulders, head lifts
  [0, .14, -.08,  0, .22, .42,  0, .3, .68,    .27, .04, .46,  .36, .13, .36,   -.27, .04, .46,  -.36, .13, .36,   .12, .1, -.5,  .12, .07, -.98,   -.12, .1, -.5,  -.12, .07, -.98],
  // 2 the push-up: arms straight, body a plank
  [0, .32, -.08,  0, .5, .42,   0, .62, .68,   .28, .04, .5,   .3, .3, .46,     -.28, .04, .5,   -.3, .3, .46,     .12, .22, -.45, .12, .07, -.9,    -.12, .22, -.45, -.12, .07, -.9],
  // 3 knees drawn in under the hips, on all fours
  [0, .4, -.18,   0, .55, .3,   0, .68, .55,   .28, .04, .45,  .3, .28, .4,     -.28, .04, .45,  -.3, .28, .4,     .14, .12, .12, .14, .07, -.3,     -.14, .12, .1,  -.14, .07, -.32],
  // 4 one foot planted, the other knee down; hands push on the raised knee
  [0, .55, 0,     0, .98, .2,   0, 1.2, .3,    .3, .52, .4,    .32, .8, .26,    -.25, .55, .44,  -.34, .82, .28,    .14, .1, -.05, .14, .08, -.5,     -.14, .5, .38,  -.14, .05, .42],
  // 5 rising, hands coming off the knee, weight over the front foot
  [0, .82, .05,   0, 1.38, .12, 0, 1.62, .15,  .3, .8, .14,    .34, 1.1, .08,   -.3, .8, .16,    -.34, 1.1, .1,     .12, .42, 0,   .12, .05, -.15,    -.12, .46, .2,  -.12, .05, .25],
  // 6 standing, arms hanging
  [0, .9, 0,      0, 1.45, .02, 0, 1.68, .02,  .3, .82, .02,   .32, 1.12, 0,    -.3, .82, .02,   -.32, 1.12, 0,     .1, .46, .02,  .1, .05, .04,      -.1, .46, .02,  -.1, .05, .04],
];
const _gj = new Array(33).fill(0), _gl = [0, 0, 0, 1], _gm = [0, 0, 0], _JG = new Float32Array(42);
// the middle joint of a two-bone limb from start S to end E, bent toward the hint M; bone lengths l1, l2
function twoBone(sx, sy, sz, ex, ey, ez, mx, my, mz, l1, l2, o) {
  let dx = ex - sx, dy = ey - sy, dz = ez - sz, d = Math.hypot(dx, dz, dy) || 1e-3;
  const reach = (l1 + l2) * .999; const dd = Math.min(d, reach); dx /= d; dy /= d; dz /= d;
  const a = (l1 * l1 - l2 * l2 + dd * dd) / (2 * dd), hh = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  let px = mx - sx, py = my - sy, pz = mz - sz; const dot = px * dx + py * dy + pz * dz; px -= dx * dot; py -= dy * dot; pz -= dz * dot;
  let pl = Math.hypot(px, py, pz); if (pl < 1e-3) { px = 0; py = 1; pz = 0; pl = 1; }
  o[0] = sx + dx * a + px / pl * hh; o[1] = sy + dy * a + py / pl * hh; o[2] = sz + dz * a + pz / pl * hh;
}
const _SH = [.1, .1, .12];
function gSeg(buf, a, b, thick, c) {
  const dx = _gj[b * 3] - _gj[a * 3], dy = _gj[b * 3 + 1] - _gj[a * 3 + 1], dz = _gj[b * 3 + 2] - _gj[a * 3 + 2], l = Math.hypot(dx, dy, dz) || 1e-3;
  qYPR(_gl, Math.atan2(dx, dz), Math.asin(clamp(dy / l, -1, 1)), 0);
  part(buf, F, (_gj[a * 3] + _gj[b * 3]) / 2, (_gj[a * 3 + 1] + _gj[b * 3 + 1]) / 2, (_gj[a * 3 + 2] + _gj[b * 3 + 2]) / 2, thick, thick, l + thick, M.SOLID, c[0], c[1], c[2], _gl, 0, SH.CAPZ);
}
const gBall = (buf, i, r, c) => part(buf, F, _gj[i * 3], _gj[i * 3 + 1], _gj[i * 3 + 2], r, r, r, M.SOLID, c[0], c[1], c[2], null, 0, SH.ELL);
// u: 0 lying face down ... 1 standing. Draws a whole person, clothes included, so callers skip drawPerson.
export function drawGetUp(buf, sh, L, x, y, z, yaw, u, dist) {
  qYaw(_q, yaw); F.set(x, y, z, _q);
  let i = 1; while (i < GU_T.length - 1 && u > GU_T[i]) i++;
  const m = clamp((u - GU_T[i - 1]) / (GU_T[i] - GU_T[i - 1]), 0, 1), e = m * m * (3 - 2 * m), A = GU[i - 1], B = GU[i], h = L.h || 1;
  for (let j = 0; j < 33; j++) _gj[j] = (A[j] + (B[j] - A[j]) * e) * h;
  const s = L.shirt, p = L.pants, k = L.skin, r = L.hair, shoe = L.shoe || _SH, slv = !!L.slv;
  const sx = .25 * h;
  // the smooth body, from the same joints (elbows and knees solved as below)
  {
    const J2 = _JG, Cx = _gj[3], Cy = _gj[4], Cz = _gj[5], Px = _gj[0], Py = _gj[1], Pz = _gj[2];
    let ux = Cx - Px, uy = Cy - Py, uz = Cz - Pz; const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
    J2[0] = Px; J2[1] = Py; J2[2] = Pz; J2[3] = Cx + ux * .06 * h; J2[4] = Cy + uy * .06 * h; J2[5] = Cz + uz * .06 * h;
    for (const [o, sd, hand, elb] of [[6, 1, 9, 12], [15, -1, 15, 18]]) {
      const shx = Cx + sd * .215 * h - ux * .03 * h * 0, shy = Cy - uy * .03 * h, shz = Cz - uz * .03 * h;
      J2[o] = shx; J2[o + 1] = shy; J2[o + 2] = shz;
      twoBone(shx, shy, shz, _gj[hand], _gj[hand + 1], _gj[hand + 2], _gj[elb], _gj[elb + 1], _gj[elb + 2], .3 * h, .3 * h, _gm);
      J2[o + 3] = _gm[0]; J2[o + 4] = _gm[1]; J2[o + 5] = _gm[2]; J2[o + 6] = _gj[hand]; J2[o + 7] = _gj[hand + 1]; J2[o + 8] = _gj[hand + 2];
    }
    for (const [o, sd, knee, foot] of [[24, 1, 21, 24], [33, -1, 27, 30]]) {
      const hx = Px + sd * .1 * h, hy = Py, hz = Pz; J2[o] = hx; J2[o + 1] = hy; J2[o + 2] = hz;
      twoBone(hx, hy, hz, _gj[foot], _gj[foot + 1], _gj[foot + 2], _gj[knee], _gj[knee + 1], _gj[knee + 2], .45 * h, .47 * h, _gm);
      J2[o + 3] = _gm[0]; J2[o + 4] = _gm[1]; J2[o + 5] = _gm[2]; J2[o + 6] = _gj[foot]; J2[o + 7] = _gj[foot + 1] + .02 * h; J2[o + 8] = _gj[foot + 2];
    }
    if (addBody(J2, F, L, h)) {
      part(buf, F, _gj[6], _gj[7], _gj[8], .23 * h, .27 * h, .24 * h, M.SOLID, k[0], k[1], k[2], null, 0, SH.ELL);                                  // head
      if (L.hs !== 3) part(buf, F, _gj[6], _gj[7] + .045 * h, _gj[8] - .015, .25 * h, .21 * h, .26 * h, M.SOLID, r[0], r[1], r[2], null, 0, SH.ELL);   // hair
      if (sh) sh.add(x, y, z, yaw, .5 + (1 - u) * .4, .3, .5 + (1 - u) * .5);
      return;
    }
  }
  // shoulder and hip girdles are extra joints derived from chest and pelvis (indices 11..14 of a scratch tail)
  const J = _gj, cx = J[3], cy = J[4], cz = J[5], px = J[0], py = J[1], pz = J[2];
  { const dx = cx - px, dy = cy - py, dz = cz - pz, l = Math.hypot(dx, dy, dz) || 1e-3;                   // trunk: wider than deep, tilted with the spine
    qYPR(_gl, Math.atan2(dx, dz), Math.asin(clamp(dy / l, -1, 1)), 0);
    part(buf, F, (cx + px) / 2, (cy + py) / 2, (cz + pz) / 2, .4 * h, .23 * h, l + .1 * h, M.SOLID, s[0], s[1], s[2], _gl, 0, SH.CAPZ);
    part(buf, F, px + dx * .08, py + dy * .08, pz + dz * .08, .36 * h, .24 * h, .22 * h, M.SOLID, p[0], p[1], p[2], _gl, 0, SH.ELL);        // hips in trousers
    part(buf, F, cx - dx * .1, cy - dy * .1, cz - dz * .1, .42 * h, .24 * h, .26 * h, M.SOLID, s[0] * .98, s[1] * .98, s[2] * .98, _gl, 0, SH.ELL);   // chest
  }
  gSeg(buf, 1, 2, .13 * h, k);                                                                      // neck
  part(buf, F, J[6], J[7], J[8], .23 * h, .27 * h, .24 * h, M.SOLID, k[0], k[1], k[2], null, 0, SH.ELL);   // head
  if (L.hs !== 3) part(buf, F, J[6], J[7] + .045 * h, J[8] - .015, .25 * h, .21 * h, .26 * h, M.SOLID, r[0], r[1], r[2], null, 0, SH.ELL);   // hair
  const _m = _gm;
  // two-bone limbs: the key poses give the hand/foot and a hint where the elbow/knee points; the middle joint is solved so bone lengths stay human
  for (const [hand, elb, sd] of [[9, 12, 1], [15, 18, -1]]) {
    const shx = cx + sd * sx, shy = cy - .03 * h, shz = cz;
    twoBone(shx, shy, shz, J[hand * 3], J[hand * 3 + 1], J[hand * 3 + 2], J[elb * 3], J[elb * 3 + 1], J[elb * 3 + 2], .3 * h, .3 * h, _m);
    qYPR(_gl, Math.atan2(_m[0] - shx, _m[2] - shz), Math.asin(clamp((_m[1] - shy) / (Math.hypot(_m[0] - shx, _m[1] - shy, _m[2] - shz) || 1e-3), -1, 1)), 0);
    part(buf, F, (shx + _m[0]) / 2, (shy + _m[1]) / 2, (shz + _m[2]) / 2, .14 * h, .14 * h, Math.hypot(_m[0] - shx, _m[1] - shy, _m[2] - shz) + .14 * h, M.SOLID, s[0] * .92, s[1] * .92, s[2] * .92, _gl, 0, SH.CAPZ);
    part(buf, F, shx, shy, shz, .18 * h, .18 * h, .18 * h, M.SOLID, s[0] * .92, s[1] * .92, s[2] * .92, null, 0, SH.ELL);
    part(buf, F, _m[0], _m[1], _m[2], .13 * h, .13 * h, .13 * h, M.SOLID, s[0] * .92, s[1] * .92, s[2] * .92, null, 0, SH.ELL);
    const fc = slv ? s : k, dx = J[hand * 3] - _m[0], dy = J[hand * 3 + 1] - _m[1], dz = J[hand * 3 + 2] - _m[2], fl = Math.hypot(dx, dy, dz) || 1e-3;
    qYPR(_gl, Math.atan2(dx, dz), Math.asin(clamp(dy / fl, -1, 1)), 0);
    part(buf, F, (_m[0] + J[hand * 3]) / 2, (_m[1] + J[hand * 3 + 1]) / 2, (_m[2] + J[hand * 3 + 2]) / 2, .115 * h, .115 * h, fl + .115 * h, M.SOLID, fc[0], fc[1], fc[2], _gl, 0, SH.CAPZ);
    gBall(buf, hand, .12 * h, k);
  }
  for (const [knee, foot, sd] of [[21, 24, 1], [27, 30, -1]]) {
    const hx = px + sd * .1 * h, hy = py, hz = pz;
    twoBone(hx, hy, hz, J[foot * 3], J[foot * 3 + 1], J[foot * 3 + 2], J[knee * 3], J[knee * 3 + 1], J[knee * 3 + 2], .45 * h, .47 * h, _m);
    let dx = _m[0] - hx, dy = _m[1] - hy, dz = _m[2] - hz, l1 = Math.hypot(dx, dy, dz) || 1e-3;
    qYPR(_gl, Math.atan2(dx, dz), Math.asin(clamp(dy / l1, -1, 1)), 0);
    part(buf, F, (hx + _m[0]) / 2, (hy + _m[1]) / 2, (hz + _m[2]) / 2, .2 * h, .2 * h, l1 + .2 * h, M.SOLID, p[0], p[1], p[2], _gl, 0, SH.CAPZ);
    part(buf, F, _m[0], _m[1], _m[2], .175 * h, .175 * h, .175 * h, M.SOLID, p[0], p[1], p[2], null, 0, SH.ELL);
    dx = J[foot * 3] - _m[0]; dy = J[foot * 3 + 1] - _m[1]; dz = J[foot * 3 + 2] - _m[2]; l1 = Math.hypot(dx, dy, dz) || 1e-3;
    qYPR(_gl, Math.atan2(dx, dz), Math.asin(clamp(dy / l1, -1, 1)), 0);
    part(buf, F, (_m[0] + J[foot * 3]) / 2, (_m[1] + J[foot * 3 + 1]) / 2, (_m[2] + J[foot * 3 + 2]) / 2, .15 * h, .15 * h, l1 + .15 * h, M.SOLID, p[0], p[1], p[2], _gl, 0, SH.CAPZ);
    part(buf, F, J[foot * 3], J[foot * 3 + 1] + .02, J[foot * 3 + 2] + .08, .16 * h, .11 * h, .32 * h, M.SOLID, shoe[0], shoe[1], shoe[2], null, 0, SH.ELL);   // shoe
  }
  if (sh) sh.add(x, y, z, yaw, .5 + (1 - u) * .4, .3, .5 + (1 - u) * .5);
}
export function drawLife(buf, sh, cx, cy, cz) {
  for (const v of civs) {
    if (!v.active) continue;
    const d = Math.hypot(v.x - cx, v.y - cy, v.z - cz);
    if (d > 260) continue;
    if (v.state === ST.DOWN || v.state === ST.GETUP) { drawGetUp(buf, d < 60 ? sh : null, v, v.x, v.y, v.z, v.yaw, v.state === ST.DOWN ? 0 : Math.min(1, v.gu), d); continue; }
    const q = v.state === ST.RAG ? v.q : null;
    drawPerson(buf, d < 60 ? sh : null, v.x, v.y, v.z, v.yaw, v.pose, v.ph, v, d, q);
    if (v.dog) drawDog(buf, sh, v.dog.x, v.y, v.dog.z, v.dog.yaw, v.dog.ph, v.dog.col, d);
  }
}
// pop a driver out of a hijacked car: they run off
export function ejectDriver(car) {
  let v = civs.find(c => !c.active);
  if (!v && car.ai) {                      // every civilian is out on the street: recycle the one farthest from this car
    let bd = -1;
    for (const c of civs) { if (c.state === ST.RAG || c.state === ST.DOWN || c.state === ST.FIGHT || c.state === ST.DRAG) continue; const d = Math.hypot(c.x - car.x, c.z - car.z); if (d > bd) { bd = d; v = c; } }
    if (v) { if (v.state === ST.WAIT) stops[v.stop].wait--; if (v.bench >= 0) { benches[v.bench].used--; v.bench = -1; } if (v.partner) { v.partner.partner = null; v.partner = null; } }
  }
  if (!v || !car.ai) return null;
  const city = cityAt(car.x, car.z, 10);
  v.city = city; randomLook(v); if (car.look) Object.assign(v, car.look);
  v.x = car.x + Math.cos(car.yaw) * 1.8; v.z = car.z - Math.sin(car.yaw) * 1.8; v.y = car.y; v.yaw = car.yaw + 1.6;
  v.active = true; v.dog = null; v.bench = -1; v.partner = null; v.lod = 0; v.ph = 0; v.speed = 6; v.jog = false;
  if (city) { v.state = ST.FLEE; v.t = 10; v.danger = [car.x, car.z]; snapToLattice(v); nextNode(v, v.danger); }
  else { v.state = ST.COWER; v.t = 6; }
  return v;
}
// people close to a point (for fists and for bumping into them)
export function civsNear(x, z, r, fn) {
  for (const v of civs) if (v.active && Math.abs(v.x - x) < r + 1 && Math.abs(v.z - z) < r + 1 && v.state !== ST.SWIM) fn(v);
}
// the driver comes out of the door and lands on the road, then runs
export function pullDriver(car, lx, lz) {
  if (!car.ai || car.ai.parked || car.driver !== 'ai') return;
  if (car.st.body === 'moto') { throwRider(car, 6); return; }
  const d = ejectDriver(car); car.driver = null;
  if (!d) return;
  if (d.bench >= 0) d.bench = -1;
  if (S.crime) S.crime(car.st.siren ? 30 : 14);
  d.state = ST.DRAG; d.t = .5; d.drag = { car, lx, lz, dur: .5, side: lx * Math.cos(car.yaw) - lz * Math.sin(car.yaw) > 0 ? 1 : -1 }; d.pose = POSE.RIDE;
}
// people who can see a point: awake civilians with a clear line, and drivers
export function witnessCount(x, y, z, r, skip) {
  let n = 0;
  for (const v of civs) {
    if (!v.active || v === skip || v.state === ST.RAG || v.state === ST.DOWN || v.state === ST.SWIM) continue;
    const dx = v.x - x, dz = v.z - z; if (Math.abs(dx) > r || Math.abs(dz) > r) continue;
    const dy = v.y + 1.6 - y, L = Math.hypot(dx, dy, dz); if (L > r) continue;
    if (L > 3 && raycast(x, y, z, dx / L, dy / L, dz / L, L, 1) < L - 1.5) continue;
    n++;
  }
  for (const c of traffic) if (c.driver === 'ai' && !c.ai.parked && !c.wrecked && Math.hypot(c.x - x, c.z - z) < r * .8) n++;
  return n;
}
// the nearest person along a ray (a bullet), within maxT
export function rayCiv(ox, oy, oz, dx, dy, dz, maxT) {
  let best = null, bt = maxT;
  for (const v of civs) {
    if (!v.active || v.state === ST.SWIM || v.state === ST.SIT) continue;
    for (const h of v.state === ST.RAG || v.state === ST.DOWN ? [.3] : [.4, 1, 1.55]) {
      const rx = v.x - ox, ry = v.y + h - oy, rz = v.z - oz, t = rx * dx + ry * dy + rz * dz;
      if (t < 0 || t > bt) continue;
      if (rx * rx + ry * ry + rz * rz - t * t < .17) { bt = t; best = v; }
    }
  }
  return best ? { v: best, t: bt } : null;
}
// the cheat console's summons: a parked, empty car of the given style appears where it is told to
export function summonCar(style, x, z, yaw) {
  const car = new Car(x, z, yaw, style, colorFor(style)); car.ai = null; car.driver = null; car.look = randomLook({}, true);
  S.vehicles.push(car); return car;
}
// police: a patrol car out of sight, and an officer stepping out of one
export function spawnPatrol(px, pz) {
  const c = spawnCar(px, pz, false, 'police');
  if (c) { c.ai.chase = true; c.ai.tx = px; c.ai.tz = pz; }
  return c;
}
export function spawnOfficer(car) {
  let v = civs.find(c => !c.active);
  if (!v) { let bd = -1; for (const c of civs) { if (c.state === ST.RAG || c.state === ST.DOWN || c.state === ST.FIGHT || c.state === ST.DRAG || c.state === ST.COP) continue; const d = Math.hypot(c.x - car.x, c.z - car.z); if (d > bd) { bd = d; v = c; } } if (v) { if (v.state === ST.WAIT) stops[v.stop].wait--; if (v.bench >= 0) { benches[v.bench].used--; v.bench = -1; } if (v.partner) { v.partner.partner = null; v.partner = null; } } }
  if (!v) return null;
  randomLook(v); Object.assign(v, { shirt: [.14, .22, .5], pants: [.08, .1, .18], hair: [.1, .08, .06], brolly: null, cop: true, gang: -1, hold: null, aim: 0, shoe: [.04, .04, .05], top: 0, belt: true, pack: false, specs: false, age: 1, dress: false, bag: false, cane: false, beard: false, stoop: 0, spd: 1, h: rr(.96, 1.02), cap: false, hs: v.fem ? 2 : 0, tk: 0, lunge: 0 });
  v.x = car.x + Math.cos(car.yaw) * 2.2; v.z = car.z - Math.sin(car.yaw) * 2.2; v.y = car.y; v.yaw = car.yaw;
  v.active = true; v.dog = null; v.bench = -1; v.partner = null; v.lod = 0; v.ph = 0; v.speed = 5; v.jog = false; v.city = cityAt(car.x, car.z, 10); v.hp = 200; v.state = ST.COP; v.t = 99;
  return v;
}
export function stepPatrolCars() { return S.vehicles.filter(c => c.ai && c.style === 'police' && !c.gone && !c.wrecked && c.driver === 'ai' && !c.ai.parked); }
export const lifeStats = () => ({ civs: civs.filter(c => c.active).length, cars: traffic.length });
