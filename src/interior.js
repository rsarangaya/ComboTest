// Interiors: entering a building swaps the scene for a furnished ground floor built from its type.
// The room sits at the origin with the door in the middle of the -z wall; people inside have jobs.
import { M, V } from './world.js';
import { S, SH, Inst, Q0, clamp, rr, pick, wrapA, damp, qYPR } from './common.js';
import { drawPerson, randomLook, POSE } from './life.js';
import { Plane } from './vehicles.js';

export const room = { inst: new Inst(6000, 3000), solids: [], people: [], W: 0, D: 0, H: 4.4, b: null, plane: null };
let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const rrs = (a, b) => a + rnd() * (b - a);
const picks = a => a[rnd() * a.length | 0];

export function buildInterior(b) {
  const r = room, I = r.inst; I.reset(); r.solids.length = 0; r.people.length = 0; r.plane = null; r.shop = null; r.b = b;
  seed = (Math.abs(b.x * 73 + b.z * 31) | 0) % 2147483646 + 1;
  const along = b.door.nx !== 0;      // the door wall runs along z when the door faces ±x
  r.W = Math.min(34, (along ? b.nz : b.nx) * V - .6); r.D = Math.min(30, (along ? b.nx : b.nz) * V - .6);
  if (b.type === 'Hangar') { r.W = Math.max(r.W, 40); r.D = Math.max(r.D, 32); r.H = 11; }
  else if (b.type === 'Terminal') { r.H = 6; } else r.H = 4.4;
  const { W, D, H } = r, hw = W / 2, hd = D / 2;
  const box = (x, y, z, m, sx, sy, sz, c, solid = true, extra = 0) => {
    I.axis(x, y, z, m, sx, sy, sz, c[0], c[1], c[2], extra);
    if (solid) r.solids.push([x - sx / 2, z - sz / 2, x + sx / 2, z + sz / 2, y + sy / 2]);
  };
  const person = (x, z, yaw, act, extra = {}) => r.people.push(Object.assign(randomLook({ x, z, yaw, act, ph: rnd() * 6, t: rrs(2, 8), y: 0 }, true), extra));
  const floors = { 'Café': [M.WOOD, [.55, .38, .24]], 'Diner': [M.TILE, [.85, .85, .82]], 'Shop': [M.TILE, [.82, .82, .8]], 'Bookstore': [M.WOOD, [.5, .34, .22]],
    'Office': [M.CARPET, [.35, .4, .48]], 'Apartments': [M.TILE, [.7, .64, .55]], 'Bank': [M.TILE, [.85, .82, .76]], 'Police Station': [M.TILE, [.62, .66, .72]], 'Gun Shop': [M.WOOD, [.4, .3, .22]], 'Gym': [M.CARPET, [.25, .25, .28]],
    'Terminal': [M.TILE, [.78, .78, .76]], 'Hangar': [M.SOLID, [.45, .45, .46]], 'Lighthouse': [M.WOOD, [.5, .36, .25]] };
  const [fm, fc] = floors[b.type] || [M.TILE, [.75, .74, .7]];
  const wall = b.type === 'Hangar' ? [.6, .62, .6] : b.type === 'Café' || b.type === 'Diner' ? [.85, .78, .66] : b.type === 'Gym' ? [.8, .82, .84] : [.88, .87, .84];
  // shell
  I.axis(0, -.1, 0, fm, W, .2, D, fc[0], fc[1], fc[2]);
  I.axis(0, H + .1, 0, M.SOLID, W, .2, D, .92, .92, .9);
  for (const s of [-1, 1]) {
    I.axis(s * (hw + .15), H / 2, 0, M.SOLID, .3, H, D, wall[0], wall[1], wall[2]);
    I.axis(0, H / 2, s * (hd + .15), M.SOLID, W + .6, H, .3, wall[0], wall[1], wall[2]);
    I.axis(s * (hw - .02), .15, 0, M.SOLID, .06, .3, D, wall[0] * .6, wall[1] * .6, wall[2] * .6);
  }
  // windows: daylight panels on the side walls, the street door
  for (let z = -hd + 3; z < hd - 2; z += 4) for (const s of [-1, 1]) I.axis(s * (hw - .01), H * .55, z, M.EMIT, .04, H * .4, 2.4, .7, .82, .95);
  I.axis(0, 1.4, -hd + .02, M.EMIT, 2.4, 2.8, .05, .85, .92, 1);
  I.axis(0, 1.4, -hd + .05, M.SOLID, 2.8, 3, .04, .2, .2, .22);
  I.axis(0, 1.4, -hd + .08, M.EMIT, 2.3, 2.7, .02, .8, .9, 1);
  r.door = { x: 0, z: -hd + .6 };
  r.door2 = null;
  if (b.type === 'Terminal' && b.door2) {                                          // the airside door in the far wall, past the check-in desks, onto the apron
    r.door2 = { x: 0, z: hd - .6 };
    I.axis(0, 1.4, hd - .02, M.EMIT, 2.4, 2.8, .05, .5, 1, .6); I.axis(0, 1.4, hd - .05, M.SOLID, 2.8, 3, .04, .2, .2, .22); I.axis(0, 1.4, hd - .08, M.EMIT, 2.3, 2.7, .02, .55, 1, .65);
    I.axis(0, 3.4, hd - .1, M.EMIT, 3.6, .5, .05, .5, 1, .6);
  }
  // ceiling lights
  for (let x = -hw + 3; x < hw - 1; x += 5) for (let z = -hd + 3; z < hd - 1; z += 5) I.axis(x, H - .02, z, M.EMIT, 1.4, .05, .6, 1, .96, .85);
  const plant = (x, z) => { I.axis(x, .3, z, M.SOLID, .6, .6, .6, .55, .3, .2, 0, SH.CYLY); r.solids.push([x - .3, z - .3, x + .3, z + .3, .6]); I.axis(x, 1.1, z, M.LEAF, 1, 1.1, 1, .2, .5, .22, 0, SH.ELL); I.axis(x + .15, 1.6, z - .1, M.LEAF, .7, .7, .7, .25, .55, .25, 0, SH.ELL); };
  plant(-hw + 1, -hd + 1); plant(hw - 1, -hd + 1);
  const chair = (x, z, yaw, c = [.35, .22, .15]) => {
    I.axis(x, .45, z, M.SOLID, .5, .08, .5, c[0], c[1], c[2]);
    I.axis(x - Math.sin(yaw) * .23, .75, z - Math.cos(yaw) * .23, M.SOLID, Math.abs(Math.cos(yaw)) * .45 + .06, .55, Math.abs(Math.sin(yaw)) * .45 + .06, c[0], c[1], c[2]);
    for (const a of [-.2, .2]) for (const bb of [-.2, .2]) I.axis(x + a, .22, z + bb, M.METAL, .04, .44, .04, .2, .2, .2, 0, SH.CYLY);
  };
  const walkers = [];
  switch (b.type) {
    case 'Café': case 'Diner': {
      const diner = b.type === 'Diner';
      r.shop = { x: 0, z: hd - 3.2, w: W * .28 };                                    // the counter sells coffee or a hot meal
      box(0, .55, hd - 2.2, M.WOOD, W * .6, 1.1, .9, diner ? [.8, .15, .2] : [.4, .26, .16]);
      I.axis(0, 1.12, hd - 2.2, M.SOLID, W * .6 + .1, .05, 1, .9, .88, .84);
      I.axis(-W * .15, 1.45, hd - 2.3, M.METAL, .8, .6, .5, .7, .7, .72);
      I.axis(W * .1, 1.3, hd - 2.3, M.GLASS, 1.4, .3, .5, .6, .4, .3);
      I.axis(0, H * .62, hd - .02, M.SCREEN, W * .4, 1, .05, .95, .8, .45);
      person(rrs(-2, 2), hd - 1.2, Math.PI, 'serve');
      for (let x = -hw + 2.5; x < hw - 2; x += 3.4) for (let z = -hd + 3.5; z < hd - 4.5; z += 3.2) {
        I.axis(x, .72, z, diner ? M.SOLID : M.WOOD, 1.1, .06, 1.1, ...(diner ? [.9, .9, .9] : [.5, .35, .2]), 0, SH.CYLY); r.solids.push([x - .55, z - .55, x + .55, z + .55, .75]);
        I.axis(x, .36, z, M.METAL, .1, .72, .1, .2, .2, .2, 0, SH.CYLY);
        chair(x - .85, z, Math.PI / 2); chair(x + .85, z, -Math.PI / 2);
        if (rnd() < .6) person(x - .85, z, Math.PI / 2, 'sit');
        if (rnd() < .5) person(x + .85, z, -Math.PI / 2, rnd() < .5 ? 'sit' : 'talk');
        I.axis(x, .8, z, M.SOLID, .1, .12, .1, .95, .95, .95, 0, SH.CYLY);
      }
      for (let k = 0; k < 2; k++) walkers.push([rrs(-hw + 1, hw - 1), hd - 3.5]);
      break;
    }
    case 'Shop': case 'Bookstore': {
      const book = b.type === 'Bookstore';
      if (book) r.shop = { x: -hw + 3, z: -hd + 4.3, w: 2 };                         // the till by the door sells guide books; the other shops have no stock yet
      box(-hw + 3, .55, -hd + 3, M.SOLID, 3, 1.1, 1, [.3, .32, .36]);
      I.axis(-hw + 3, 1.2, -hd + 3, M.SCREEN, .4, .3, .05, .3, .9, .5);
      person(-hw + 3, -hd + 2, 0, 'stand');
      for (let x = -hw + 6; x < hw - 2; x += 3.6) {
        box(x, 1, 1, M.SOLID, 1, 2, D * .55, [.85, .85, .85]);
        for (let lv = 0; lv < 4; lv++) for (let z = 1 - D * .26; z < 1 + D * .26; z += book ? .25 : .6) {
          const c = book ? picks([[.7, .2, .15], [.15, .3, .6], [.2, .5, .3], [.85, .7, .2], [.4, .2, .45], [.9, .9, .85]]) : picks([[.9, .3, .2], [.2, .6, .9], [.95, .85, .2], [.3, .75, .35], [.95, .95, .95], [.8, .4, .7]]);
          for (const s of [-1, 1]) I.axis(x + s * .45, .35 + lv * .5, z, M.SOLID, .2, book ? .32 : .3, book ? .18 : .45, c[0], c[1], c[2]);
        }
        walkers.push([x + 1.8, rrs(-hd + 4, hd - 3)]);
      }
      walkers.push([hw - 2, -hd + 4]);
      for (let k = 0; k < 4; k++) person(0, 0, 0, 'walk', { path: true });
      break;
    }
    case 'Office': case 'Terminal': {
      if (b.type === 'Terminal') {
        for (let k = 0; k < 4; k++) { const x = -hw + 4 + k * (W - 8) / 3; box(x, .55, hd - 3, M.SOLID, 2.6, 1.1, 1, [.75, .78, .82]); I.axis(x, 1.3, hd - 3, M.SCREEN, .5, .35, .05, .4, .8, 1); person(x, hd - 2, Math.PI, 'stand'); }
        for (const s of [-1, 1]) I.axis(s * W * .25, H - 1.2, hd - .05, M.SCREEN, W * .3, 1.4, .05, 1, .75, .25);
        for (let x = -hw + 3; x < hw - 3; x += 5) for (let z = -hd + 4; z < hd - 6; z += 3) {
          box(x, .25, z, M.METAL, 4, .1, .6, [.3, .3, .32], false);
          for (let k = 0; k < 5; k++) { chair(x - 1.6 + k * .8, z, 0, [.2, .35, .6]); if (rnd() < .3) person(x - 1.6 + k * .8, z, 0, rnd() < .3 ? 'phone' : 'sit'); }
          r.solids.push([x - 2, z - .4, x + 2, z + .4, .9]);
        }
        for (let k = 0; k < 6; k++) person(0, 0, 0, 'walk', { path: true, bag: true });
        for (let x = -hw + 2; x < hw - 1; x += 4) walkers.push([x, hd - 5], [x, -hd + 2.5]);
        break;
      }
      for (let x = -hw + 3; x < hw - 2; x += 4.2) for (let z = -hd + 4; z < hd - 2; z += 3.6) {
        box(x, .74, z, M.WOOD, 1.8, .06, .9, [.75, .7, .62]);
        I.axis(x, .37, z + .4, M.SOLID, 1.7, .74, .06, .4, .4, .42);
        I.axis(x, 1.05, z + .25, M.SCREEN, .7, .45, .04, .3, .55, .9);
        I.axis(x, .79, z - .05, M.SOLID, .5, .03, .18, .15, .15, .15);
        chair(x, z - .9, 0, [.15, .15, .18]);
        if (rnd() < .75) person(x, z - .9, 0, 'type');
      }
      box(hw - 1, .6, hd - 1.2, M.SOLID, .5, 1.2, .5, [.85, .9, .95]);
      I.axis(hw - 1, 1.4, hd - 1.2, M.GLASS, .35, .45, .35, .4, .6, .9, 0, SH.CYLY);
      I.axis(-hw + .05, 1.8, 0, M.SOLID, .04, 1.2, 3, .97, .97, .97);
      walkers.push([0, -hd + 2.5], [hw - 1.6, hd - 2.5], [-hw + 1.5, 0]);
      person(0, 0, 0, 'walk', { path: true });
      break;
    }
    case 'Gun Shop': {
      box(0, .55, hd - 4, M.WOOD, W * .55, 1.1, .9, [.28, .2, .14]);                  // counter with a glass top
      I.axis(0, 1.15, hd - 4, M.GLASS, W * .55, .06, 1, .6, .7, .75);
      r.shop = { x: 0, z: hd - 3 };
      person(0, hd - 5.2, Math.PI, 'stand', { shirt: [.5, .22, .15] });
      for (let k = 0; k < 5; k++) {                                                   // guns on the back wall
        const gx = -hw + 4 + k * ((W - 8) / 4);
        I.axis(gx, 2, hd - .3, M.SOLID, .8, .12, .5, .2, .16, .12);
        I.axis(gx, 2.2, hd - .3, M.METAL, .12, .12, .9, .2, .2, .22);
        I.axis(gx - .15, 2, hd - .3, M.WOOD, .14, .18, .35, .4, .26, .15);
      }
      box(-hw + 1.5, .5, -hd + 6, M.SOLID, 1.2, 1, 1.2, [.2, .3, .2]);               // ammo crates
      box(hw - 1.5, .5, -hd + 6, M.SOLID, 1.2, 1, 1.2, [.2, .3, .2]);
      walkers.push([-hw + 2, 0], [hw - 2, 0]);
      break;
    }
    case 'Police Station': {
      box(0, .55, hd - 4, M.WOOD, W * .5, 1.1, .9, [.3, .32, .4]);                  // front desk
      I.axis(0, 1.15, hd - 4, M.SOLID, W * .5 + .1, .05, 1, .85, .85, .88);
      person(0, hd - 5, Math.PI, 'stand', { cop: true, shirt: [.14, .22, .5], pants: [.08, .1, .18], hair: [.1, .08, .06] });
      for (const s of [-1, 1]) {                                                     // two holding cells at the back
        const cx = s * (hw - 4.5);
        for (let k = -2; k <= 2; k++) I.axis(cx + k * 1.6, 1.4, hd - 7, M.METAL, .08, 2.8, .08, .25, .25, .28, 0, SH.CYLY);
        I.axis(cx, 2.8, hd - 7, M.METAL, 7, .1, .1, .25, .25, .28);
        box(cx, .3, hd - 1.8, M.SOLID, 2.6, .6, 1, [.45, .4, .35]);
      }
      I.axis(0, 1.5, -hd + 6, M.SCREEN, 3, 1.6, .06, .2, .35, .7);                    // wanted board
      for (let k = 0; k < 6; k++) I.axis(-1.2 + (k % 3) * 1.2, 1.5 + (k >> 2) * .8, -hd + 5.9, M.SOLID, .8, .6, .02, .9, .9, .85);
      person(-hw + 3, 0, .5, 'stand', { cop: true, shirt: [.14, .22, .5], pants: [.08, .1, .18], hair: [.1, .08, .06] });
      for (let k = 0; k < 2; k++) person(hw - 3, -3 + k * 3, -1.5, 'stand');
      walkers.push([-hw + 2, 0], [hw - 2, 0]);
      break;
    }
    case 'Bank': {
      box(0, .6, hd - 4, M.WOOD, W - 4, 1.2, .8, [.45, .3, .2]);
      I.axis(0, 1.7, hd - 4, M.GLASS, W - 4, 1, .05, .5, .6, .65);
      for (let x = -hw + 4; x < hw - 3; x += 3) person(x, hd - 3, Math.PI, 'stand');
      I.axis(0, 1.6, hd - .1, M.METAL, 3, 3, .3, .55, .56, .58);
      I.axis(0, 1.6, hd - .3, M.METAL, .9, .9, .2, .8, .7, .3, 0, SH.CYLZ);
      for (let k = 0; k < 6; k++) { I.axis(-2 + (k % 2) * 4, .45, -hd + 4 + (k >> 1) * 2.2, M.METAL, .1, .9, .1, .8, .7, .3, 0, SH.CYLY); }
      for (let k = 0; k < 5; k++) person(0, hd - 5.5 - k * 1.1, 0, 'queue', { slot: k });
      walkers.push([-hw + 2, 0], [hw - 2, 0]);
      break;
    }
    case 'Gym': {
      r.shop = { x: -hw + 3, z: -hd + 4.3, w: 2 };                                   // a pass at the front desk
      box(-hw + 3, .55, -hd + 3, M.SOLID, 3, 1.1, 1, [.3, .32, .36]);
      person(-hw + 3, -hd + 2, 0, 'stand');
      for (let x = -hw + 2; x < hw - 1; x += 2.2) {
        box(x, .25, hd - 2.5, M.SOLID, 1, .3, 2.2, [.2, .2, .22]);
        I.axis(x, 1.2, hd - 1.6, M.SCREEN, .6, .4, .1, .3, .8, .5);
        if (rnd() < .7) person(x, hd - 2.6, 0, 'run', { y: .4 });
      }
      I.axis(0, H / 2, hd - .02, M.GLASS, W - 1, H - 1, .03, .55, .6, .65);
      box(-hw + 2.5, .3, -1, M.SOLID, .6, .6, 2, [.15, .15, .15]);
      box(hw - 2, .7, -1, M.METAL, .5, 1.4, 3, [.3, .3, .32]);
      for (let k = 0; k < 6; k++) I.axis(hw - 2, .4 + (k % 3) * .4, -2 + (k >> 1) * 1, M.SOLID, .7, .2, .2, .1, .1, .1, 0, SH.CAPX);
      I.axis(0, .02, -2, M.SOLID, 6, .04, 4, .2, .45, .7);
      person(-1, -2, 0, 'cower');
      person(1.5, -2.5, 0, 'wave');
      walkers.push([0, 0], [-hw + 2, hd - 5], [hw - 3, hd - 5]);
      break;
    }
    case 'Hangar': {
      const plane = new Plane(0, 0, 0, Math.PI, picks(['trainer', 'stunt']));
      plane.y = plane.sp.gear; r.plane = plane;
      r.solids.push([-4, -4, 4, 4, 2]);
      for (let k = 0; k < 8; k++) box(rrs(-hw + 2, hw - 2), .6, rrs(hd - 6, hd - 1.5), M.WOOD, 1.2, 1.2, 1.2, [.6, .45, .28]);
      box(-hw + 2, .7, 0, M.SOLID, 1, 1.4, 3, [.75, .15, .12]);
      person(3, 2, -1.2, 'stand'); person(-5, 6, 1, 'walk', { path: true });
      walkers.push([-8, 6], [8, 6], [8, -6], [-8, -6]);
      break;
    }
    case 'Apartments': case 'Lighthouse': default: {
      for (let k = 0; k < 8; k++) I.axis(-hw + .1, 1.2 + (k % 4) * .35, -2 + (k >> 2) * .6, M.METAL, .1, .3, .5, .7, .65, .45);
      box(hw - 2.2, .4, 0, M.SOLID, 1.4, .8, 3.2, [.25, .35, .55]);
      I.axis(hw - 1.6, .9, 0, M.SOLID, .3, .9, 3.2, .25, .35, .55);
      box(hw - 4, .25, 0, M.WOOD, 1, .5, 1.6, [.45, .3, .2]);
      person(hw - 2.3, 0, -Math.PI / 2, 'sit');
      for (const s of [-1, 1]) I.axis(s * 1.5, 1.5, hd - .05, M.METAL, 1.3, 2.9, .08, .7, .72, .75);
      I.axis(0, 1.4, hd - .05, M.EMIT, .12, .12, .1, 1, .7, .2);
      person(0, hd - 2, Math.PI, 'phone');
      walkers.push([0, 0], [-hw + 2, hd - 2], [hw - 2, -hd + 3]);
      if (b.type === 'Lighthouse') for (let k = 0; k < 10; k++) box(-hw + 1 + (k % 5) * .8, .1 + k * .35, hd - 1.2, M.WOOD, .8, .2, 1.2, [.5, .35, .2]);
      break;
    }
  }
  if (walkers.length) for (let k = 0; k < 2; k++) person(0, 0, 0, 'walk', { path: true });
  r.walkers = walkers.length ? walkers : [[0, 0]];
  for (const p of r.people) if (p.path) { const w = picks(r.walkers); p.x = w[0]; p.z = w[1]; p.tgt = picks(r.walkers); }
  // the character this part of the story needs you to meet stands in the front of the room, facing the door
  const qn = S.questNpcFor && S.questNpcFor(b);
  if (qn) {
    let spot = null;
    for (const [sx, sz] of [[0, -hd + 5], [3, -hd + 5], [-3, -hd + 5], [0, -hd + 7], [4, -hd + 7], [-4, -hd + 7], [2, -hd + 9], [-2, -hd + 9], [0, 0]]) {
      const free = !r.solids.some(s => s[4] > .3 && sx > s[0] - .9 && sx < s[2] + .9 && sz > s[1] - .9 && sz < s[3] + .9) && !r.people.some(q => Math.hypot(q.x - sx, q.z - sz) < 1.3);
      if (free) { spot = [sx, sz]; break; }
    }
    spot = spot || [0, -hd + 5];
    person(spot[0], spot[1], Math.PI, 'stand', { quest: qn.id, name: qn.name, ...qn.look });
  }
  return r;
}

// push a circle at (x, z) out of the furniture; returns adjusted [x, z]
export function collideRoom(x, z, rad, out) {
  const r = room;
  x = clamp(x, -r.W / 2 + rad, r.W / 2 - rad); z = clamp(z, -r.D / 2 + rad, r.D / 2 - rad);
  for (const s of r.solids) {
    if (s[4] < .3) continue;
    const cx = clamp(x, s[0], s[2]), cz = clamp(z, s[1], s[3]), dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
    if (d < rad) {
      if (d > 1e-4) { x = cx + dx / d * rad; z = cz + dz / d * rad; }
      else { const l = x - s[0], rr2 = s[2] - x, f = z - s[1], b = s[3] - z, m = Math.min(l, rr2, f, b); if (m === l) x = s[0] - rad; else if (m === rr2) x = s[2] + rad; else if (m === f) z = s[1] - rad; else z = s[3] + rad; }
    }
  }
  out[0] = x; out[1] = z; return out;
}

const _o = [0, 0];
// a blow lands on someone inside: most cower, some fight back, a kick or the last hit puts them down for a few seconds
export function hurtPerson(p, dmg, dx, dz, down) {
  if (p.act === 'down') return;
  if (p.hp === undefined) { p.hp = rrs(30, 46); p.brave = true; }
  if (p.act0 === undefined) p.act0 = p.act;
  p.hp -= dmg;
  if (p.hp <= 0 || down) { p.act = 'down'; p.dt = rrs(2.5, 4); p.pose = POSE.LIE; p.q = qYPR([0, 0, 0, 1], p.yaw, -1.5, 0); p.hp = Math.max(p.hp, 14); return; }
  collideRoom(p.x + dx * .3, p.z + dz * .3, .3, _o); p.x = _o[0]; p.z = _o[1];
  if (p.act === 'fight') return;
  if (p.brave) { p.act = 'fight'; p.ft = 14; p.cd = .4; p.sw = 0; p.hit = false; } else { p.act = 'cower'; p.back = 9; }
}
export function stepRoom(dt, px, pz) {
  for (const p of room.people) {
    p.t -= dt; p.ph += dt;
    if (p.act === 'down') { p.pose = POSE.LIE; p.dt -= dt; if (p.dt < 0) { p.q = null; p.act = 'cower'; p.back = 6; } continue; }
    if (p.act === 'cower' && p.back !== undefined && (p.back -= dt) < 0) { p.act = p.act0 || 'stand'; p.back = undefined; }
    if (p.act === 'fight') {
      const dx = px - p.x, dz = pz - p.z, d = Math.hypot(dx, dz);
      p.yaw += wrapA(Math.atan2(dx, dz) - p.yaw) * damp(12, dt); p.ft -= dt;
      if (p.hp < 12 || p.ft < 0) { p.sw = 0; p.act = 'cower'; p.back = 8; continue; }
      if (p.sw > 0) { p.pose = POSE.PUNCH; p.sw += dt / .42; if (!p.hit && p.sw > .5) { p.hit = true; if (d < 1.7 && S.hurtPlayer) S.hurtPlayer(rrs(4, 7), p.x, p.z); } if (p.sw >= 1) p.sw = 0; }
      else if (d > 1.25) { p.pose = POSE.RUN; const st = Math.min(d - 1.1, 3 * dt); collideRoom(p.x + dx / d * st, p.z + dz / d * st, .3, _o); p.x = _o[0]; p.z = _o[1]; p.ph += st * 3.4; }
      else { p.pose = POSE.PUNCH; p.cd -= dt; if (p.cd <= 0) { p.sw = .001; p.hit = false; p.cd = rrs(.9, 1.5); } }
      continue;
    }
    if (p.act === 'walk') {
      const dx = p.tgt[0] - p.x, dz = p.tgt[1] - p.z, d = Math.hypot(dx, dz);
      if (d < .3 || p.t < -20) { if (p.t < 0) { p.tgt = picks(room.walkers); p.t = rrs(1, 4); p.wait = rrs(1, 3); } }
      if (p.wait > 0) { p.wait -= dt; p.pose = POSE.IDLE; continue; }
      if (d > .3) {
        const sp = 1.2 * dt;
        collideRoom(p.x + dx / d * sp, p.z + dz / d * sp, .3, _o); p.x = _o[0]; p.z = _o[1];
        p.yaw += wrapA(Math.atan2(dx, dz) - p.yaw) * damp(8, dt); p.ph += sp * 3; p.pose = POSE.WALK;
      }
    } else if (p.act === 'queue') {
      p.pose = POSE.IDLE;
      if (p.t < 0) { p.t = rrs(6, 12); p.yaw = rrs(-.3, .3); }
    } else p.pose = { sit: POSE.SIT, type: POSE.TYPE, talk: POSE.SIT, run: POSE.RUN, stand: POSE.IDLE, serve: POSE.TALK, phone: POSE.PHONE, cower: POSE.COWER, wave: POSE.WAVE }[p.act] ?? POSE.IDLE;
    if (p.act === 'talk') p.pose = POSE.SIT;
    if (p.act === 'run') p.ph += dt * 8;
    // step aside for the player
    const dx = p.x - px, dz = p.z - pz, d = Math.hypot(dx, dz);
    if (d < .7 && (p.act === 'walk' || p.act === 'stand' || p.act === 'queue')) { p.x += dx / (d + .01) * (.7 - d); p.z += dz / (d + .01) * (.7 - d); }
  }
}
export function drawRoom(buf, sh, cx, cz) {
  for (const p of room.people) {
    const d = Math.hypot(p.x - cx, p.z - cz);
    drawPerson(buf, sh, p.x, p.act === 'down' ? .25 : (p.y || 0), p.z, p.yaw, p.pose ?? POSE.IDLE, p.ph, p, Math.min(d, 40), p.act === 'down' ? p.q : null);
    if (p.quest && S.questMarker && S.questMarker(p)) {                       // a yellow mark over the person you need to talk to
      const bob = Math.sin(p.ph * 3) * .1;
      buf.axis(p.x, 2.62 + bob, p.z, M.EMIT, .16, .5, .16, 1, .82, .15, 0, SH.CAPY); buf.axis(p.x, 2.2 + bob, p.z, M.EMIT, .16, .16, .16, 1, .82, .15, 0, SH.ELL);
    }
    if (p.bag) buf.axis(p.x + Math.cos(p.yaw) * .5, .35, p.z - Math.sin(p.yaw) * .5, M.SOLID, .35, .55, .2, .2, .25, .35, .06);
  }
  if (room.plane) room.plane.draw(buf, sh, 10);
}
